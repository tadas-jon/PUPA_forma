  // classes: one colour (line col, fill col at 35 %), or the original colours with the user's changes on top
  const cls = byData(st, style) ? style.classes.map(x => ({ ...x, ...(st.cls?.[x.key] || {}) })) : [{ fill: st.col, fa: 0.35, line: st.col }];
  const which = byData(st, style) ? f => classOf(style, f.v) : () => 0;
  const paths = cls.map(() => ({ fill: new Path2D(), line: new Path2D(), pts: [] }));
  for (const f of feats) {
    const i = which(f); if (i < 0) continue;
    const P = paths[i];
    if (f.g === "A") {
      const p = new Path2D();
      for (const r of f.r) { for (let j = 0; j < r.length; j += 2) j ? p.lineTo(X(r[j]), Y(r[j + 1])) : p.moveTo(X(r[j]), Y(r[j + 1])); p.closePath(); }
      P.fill.addPath(p); P.line.addPath(p);
    } else if (f.g === "L") { const a = f.p; for (let j = 0; j < a.length; j += 2) j ? P.line.lineTo(X(a[j]), Y(a[j + 1])) : P.line.moveTo(X(a[j]), Y(a[j + 1])); }
    else P.pts.push(f.p);
  }
  if (st.fill) cls.forEach((x, i) => { if (x.fill) { ctx.fillStyle = withA(x.fill, x.fa ?? 1); ctx.fill(paths[i].fill, "evenodd"); } });
  cls.forEach((x, i) => { if (x.line) { ctx.strokeStyle = x.line; ctx.stroke(paths[i].line); } });
  const rad = Math.max(2, 1.2 * k);
  cls.forEach((x, i) => { if (!paths[i].pts.length) return; ctx.fillStyle = x.fill || x.line || "#000"; for (const p of paths[i].pts) { ctx.beginPath(); ctx.arc(X(p[0]), Y(p[1]), rad, 0, 7); ctx.fill(); } });
}
const gisImg = url => new Promise((res, rej) => { const i = new Image(); i.crossOrigin = "anonymous"; i.onload = () => res(i); i.onerror = () => rej(new Error("picture not loaded (no access, or the server cannot draw in this coordinate system)")); i.src = url; });
// ArcGIS export, in pieces no larger than the server allows; the server turns it into the project's coordinate system
// ArcGIS export of the sublayers `ids` (first = on top), in pieces no larger than the server allows; the server turns it into the project's coordinate system
async function gisArcImage(ctx, src, ids, area, svc) {
  const { srid, ref } = area.prj, mw = svc.maxW || 2048, mh = svc.maxH || 2048, scale = area.mpp / (0.0254 / 96);
  // a layer is drawn by the server only between its scales (e.g. plots only closer than 1:5000): the dpi sent sets the scale the server sees
  const dpiOf = info => info?.min && scale > info.min * 0.9 ? Math.max(10, Math.floor(96 * info.min * 0.9 / scale))
    : info?.max && scale < info.max * 1.1 ? Math.min(1000, Math.ceil(96 * info.max * 1.1 / scale)) : 96;
  const groups = new Map();
  for (const id of ids) { const d = src.raster ? 96 : dpiOf(svc.leaves[id]); if (!groups.has(d)) groups.set(d, []); groups.get(d).push(id); }
  // sublayers that need another dpi come in separate pictures; the one holding the top sublayer is drawn last
  const list = [...groups.entries()].sort((a, b) => ids.indexOf(b[1][0]) - ids.indexOf(a[1][0]));
  for (const [dpi, g] of list) {
    const tgt = list.length > 1 ? gisCanvas(area.W, area.H) : ctx.canvas, tc = tgt.getContext("2d"), jobs = [];
    for (let py = 0; py < area.H; py += mh) for (let px = 0; px < area.W; px += mw) {
      const w = Math.min(mw, area.W - px), h = Math.min(mh, area.H - py);
      const x0 = area.x0 + px * area.mpp + ref[0], y1 = area.y1 - py * area.mpp + ref[1], x1 = x0 + w * area.mpp, y0 = y1 - h * area.mpp;
      const u = `${src.url}/export?bbox=${[x0, y0, x1, y1].map(v => v.toFixed(2)).join(",")}&bboxSR=${srid}&imageSR=${srid}&size=${w},${h}&dpi=${dpi}` +
        (src.raster ? "&format=jpg" : `&format=png32&transparent=true&layers=show:${g.join(",")}`) + "&f=image";
      jobs.push(gisImg(u).then(img => tc.drawImage(img, px, py, w, h)));
    }
    await Promise.all(jobs);
    if (tgt !== ctx.canvas) ctx.drawImage(tgt, 0, 0);
  }
}
// a picture in another coordinate system, drawn with a straight (affine) fit through three corners; fine for a few km
async function gisWarp(ctx, area, srcCrs, bboxSrc, img, iw, ih) {
  const f = await gisFromLocal(srcCrs, area.prj);
  const toPix = ([x, y]) => { const q = f([x, y]); return [(q[0] - bboxSrc[0]) / (bboxSrc[2] - bboxSrc[0]) * iw, (bboxSrc[3] - q[1]) / (bboxSrc[3] - bboxSrc[1]) * ih]; };
  const p0 = toPix([area.x0, area.y1]), p1 = toPix([area.x1, area.y1]), p2 = toPix([area.x0, area.y0]);
  // target pixel (u, v) -> source pixel: p0 + u * a + v * b
  const a = [(p1[0] - p0[0]) / area.W, (p1[1] - p0[1]) / area.W], b = [(p2[0] - p0[0]) / area.H, (p2[1] - p0[1]) / area.H], det = a[0] * b[1] - b[0] * a[1];
  const ia = [b[1] / det, -a[1] / det], ib = [-b[0] / det, a[0] / det];        // inverse of [a b]
  ctx.save(); ctx.setTransform(ia[0], ia[1], ib[0], ib[1], -(ia[0] * p0[0] + ib[0] * p0[1]), -(ia[1] * p0[0] + ib[1] * p0[1]));
  ctx.drawImage(img, 0, 0); ctx.restore();
}
async function gisOsmTiles(ctx, area) {
  const toW = await gisFromLocal("EPSG:4326", area.prj);
  const c = [[area.x0, area.y0], [area.x1, area.y0], [area.x0, area.y1], [area.x1, area.y1]].map(toW);
  const lat = c.reduce((s, p) => s + p[1], 0) / 4, R = 6378137, E = Math.PI * R;
  const merc = ([lon, la]) => [lon * E / 180, Math.log(Math.tan((90 + la) * Math.PI / 360)) * R];
  let z = Math.min(18, Math.ceil(Math.log2(156543.03 * Math.cos(lat * Math.PI / 180) / area.mpp)));
  const mc = c.map(merc), mx0 = Math.min(...mc.map(p => p[0])), mx1 = Math.max(...mc.map(p => p[0])), my0 = Math.min(...mc.map(p => p[1])), my1 = Math.max(...mc.map(p => p[1]));
  let t; for (;; z--) { const ts = 2 * E / 2 ** z; t = { ts, c0: Math.floor((mx0 + E) / ts), c1: Math.floor((mx1 + E) / ts), r0: Math.floor((E - my1) / ts), r1: Math.floor((E - my0) / ts) }; if ((t.c1 - t.c0 + 1) * (t.r1 - t.r0 + 1) <= 120 || z < 10) break; }
  const nx = t.c1 - t.c0 + 1, ny = t.r1 - t.r0 + 1, tmp = gisCanvas(nx * 256, ny * 256), tc = tmp.getContext("2d");
  const jobs = [];
  for (let r = t.r0; r <= t.r1; r++) for (let q = t.c0; q <= t.c1; q++) jobs.push(gisImg(`https://tile.openstreetmap.org/${z}/${q}/${r}.png`).then(img => tc.drawImage(img, (q - t.c0) * 256, (r - t.r0) * 256)));
  await Promise.all(jobs);
  const bbox = [t.c0 * t.ts - E, E - (t.r1 + 1) * t.ts, (t.c1 + 1) * t.ts - E, E - t.r0 * t.ts];
  await gisWarp(ctx, area, "EPSG:3857", bbox, tmp, tmp.width, tmp.height);
}
async function gisWmsImage(ctx, src, names, area, svc) {
  const { srid, ref } = area.prj, has = c => (svc.crs || []).includes(c);
  // WMS draws the first name at the bottom: the list is turned round so the top sublayer is on top
  const base = src.url + (src.url.includes("?") ? "&" : "?") + "service=WMS&request=GetMap&version=1.1.1&styles=&format=image/png&transparent=true&layers=" + encodeURIComponent(names.slice().reverse().join(","));
  if (has("EPSG:" + srid)) {
    const W = Math.min(area.W, 4096), H = Math.min(area.H, 4096);
    const img = await gisImg(`${base}&srs=EPSG:${srid}&bbox=${[area.x0 + ref[0], area.y0 + ref[1], area.x1 + ref[0], area.y1 + ref[1]].map(v => v.toFixed(2)).join(",")}&width=${W}&height=${H}`);
    ctx.drawImage(img, 0, 0, area.W, area.H); return;
  }
  const crs = has("EPSG:3346") ? "EPSG:3346" : "EPSG:4326", f = await gisFromLocal(crs, area.prj);
  const c = [[area.x0, area.y0], [area.x1, area.y0], [area.x0, area.y1], [area.x1, area.y1]].map(f);
  const bb = [Math.min(...c.map(p => p[0])), Math.min(...c.map(p => p[1])), Math.max(...c.map(p => p[0])), Math.max(...c.map(p => p[1]))];
  const W = Math.min(area.W, 4096), H = Math.min(area.H, 4096);
  const img = await gisImg(`${base}&srs=${crs}&bbox=${bb.join(",")}&width=${W}&height=${H}`);
  await gisWarp(ctx, area, crs, bb, img, W, H);
}
const gisOnKeys = sid => gisSvc[sid]?.tree ? gisLeafKeys(sid, { kids: gisSvc[sid].tree }).filter(k => LS(k).on) : [];
const gisItemKeys = it => (it.t === "map" ? gisOnKeys(it.s) : [it.k]).filter(k => !(LS(k).snap?.length && LS(k).snapHow === "mesh"));
// one picture per picked item: the server's map of its sublayers first, then shapes, the first sublayer on top
// ---------- offsets (Tadas 11 Dec: 25 and 50 m around natural slopes): outward buffers of areas, both sides of lines ----------
// Clipper (clipper-lib 6.4.2), planar, in local metres x 100. The input is thinned to 0.5 m and arcs are kept within 0.5 m:
// a 4 km area of Vilnius slopes (486,000 points) takes about 2 s (measured 11 Dec). The result is cached per layer, area and distances.
// two offsets per layer, each on or off, distances changeable; slopes (šlaitai) start at 25 and 50 m, everything else at 3 and 10 m
const offDefault = k => /slait/.test(fold(leafInfo(k)?.name || "")) ? [25, 50] : [3, 10];
const offDs = k => { const l = LS(k), d = l.offD || (l.off?.length ? [l.off[0], l.off[1] ?? offDefault(k)[1]] : offDefault(k)); return [d[0] ?? offDefault(k)[0], d[1] ?? offDefault(k)[1]]; };
const offIsOn = (k, i) => { const l = LS(k); return l.offOn ? !!l.offOn[i] : !!l.off?.includes(offDs(k)[i]); };   // offOn: new; off alone: saved by the 12:20 version
function offSync(k) { const l = LS(k), d = offDs(k), on = [0, 1].map(i => offIsOn(k, i)); l.offD = d; l.offOn = on; l.off = d.filter((x, i) => on[i] && x > 0); if (!l.off.length) delete l.off; }
const gisOffCache = new Map();
const offCol = (k, style) => { const l = LS(k); if (!byData(l, style)) return l.col; const c = style.classes[0], o = l.cls?.[c.key] || {}; return o.line || c.line || o.fill || c.fill || l.col; };
async function gisOffsets(k, feats, area) {
  const ds = [...new Set(LS(k).off || [])].filter(d => d > 0).sort((a, b) => a - b); if (!ds.length) return [];
  const ck = k + "@" + area.sig + "@" + ds.join(",") + "@" + (LS(k).offDir || "out");
  if (gisOffCache.has(ck)) return gisOffCache.get(ck);
  status(`GIS: making the ${ds.join(" and ")} m offsets of ${leafInfo(k)?.name || "the layer"}…`);
  const C = await gisLib("clipper"), S = 100, ox = area.cx, oy = area.cy;
  const path = (a, n) => { const o = []; for (let i = 0; i + 1 < n; i += 2) o.push({ X: Math.round((a[i] - ox) * S), Y: Math.round((a[i + 1] - oy) * S) }); return o; };
  const polys = [], lines = [];
  for (const f of feats) {
    if (f.g === "A") f.r.forEach((r, i) => { const n = r.length >= 4 && r[0] === r[r.length - 2] && r[1] === r[r.length - 1] ? r.length - 2 : r.length, q = path(r, n);
      if (q.length < 3) return; if (C.Clipper.Orientation(q) !== (i === 0)) q.reverse(); polys.push(q); });   // outer ring positive, holes negative
    else if (f.g === "L") { const q = path(f.p, f.p.length); if (q.length > 1) lines.push(q); }
    else if (f.g === "P") lines.push(path(f.p, 2));                                    // a point: one-point open path = a circle
  }
  const T = 0.5 * S, P = polys.length ? C.JS.Lighten(C.Clipper.CleanPolygons(polys, T), T) : [], out = [];
  // areas: outside, inside or both (offDir); lines always on both sides and points as circles, so only with "outside" passes
  const dir = LS(k).offDir || "out", sides = dir === "both" ? [1, -1] : dir === "in" ? [-1] : [1];
  for (const d of ds) for (const sd of sides) {
    if (sd < 0 && !P.length) continue;
    const o = new C.ClipperOffset(2, 0.5 * S);
    if (P.length) o.AddPaths(P, C.JoinType.jtRound, C.EndType.etClosedPolygon);
    if (lines.length && sd > 0) o.AddPaths(lines, C.JoinType.jtRound, C.EndType.etOpenRound);
    const sol = new C.Paths(); o.Execute(sol, sd * d * S);
    for (const q of sol) { if (q.length < 3) continue; const a = []; for (const v of q) a.push(v.X / S + ox, v.Y / S + oy); a.push(a[0], a[1]); out.push({ g: "L", p: a, off: d, side: sd }); }
  }
  gisOffCache.set(ck, out); if (gisOffCache.size > 30) gisOffCache.delete(gisOffCache.keys().next().value);
  return out;
}
// offsets as dashed lines: the nearer one long dashes, the farther one short dashes
function gisDrawOffsets(c, offs, col, w, area) {
  const ctx = c.getContext("2d"), k = 1 / area.mpp, X = x => (x - area.x0) * k, Y = y => (area.y1 - y) * k, ds = [...new Set(offs.map(o => o.off))];
  ctx.save(); ctx.strokeStyle = col; ctx.lineWidth = Math.max(1.5, w * k); ctx.lineJoin = "round";
  ds.forEach((d, i) => {
    const p = new Path2D();
    for (const o of offs) if (o.off === d) for (let j = 0; j < o.p.length; j += 2) j ? p.lineTo(X(o.p[j]), Y(o.p[j + 1])) : p.moveTo(X(o.p[j]), Y(o.p[j + 1]));
    const u = Math.max(2, 1.5 * k); ctx.setLineDash(i ? [3 * u, 2 * u] : [8 * u, 3 * u]); ctx.stroke(p);
  });
  ctx.restore();
}
async function gisItemCanvas(it, area, op) {
  const sid = itemSrc(it), src = gisSrc(sid), svc = gisSvc[sid], on = gisItemKeys(it);
  const c = gisCanvas(area.W, area.H), ctx = c.getContext("2d");
  const img = on.filter(k => !isVec(k)).map(k => lsplit(k)[1]), vec = on.filter(isVec);
  let photo = false;
  for (const k of on) delete gisErr[k];
  if (img.length) {
    if (src.kind === "osm") { await gisOsmTiles(ctx, area); photo = true; }
    else if (src.kind === "wms") await gisWmsImage(ctx, src, img, area, svc);
    else { await gisArcImage(ctx, src, img, area, svc); photo = !!src.raster; }
  }
  for (const k of vec.slice().reverse()) {
    try { const f = await gisFeatures(k, area); gisDrawVec(c, f, LS(k), area, await gisLeafStyle(k)); }
    catch (e) { gisErr[k] = e.message; if (vec.length === 1 && !img.length) throw e; }
  }
  // offsets, over the map picture or the shapes
  for (const k of on) {
    if (!LS(k).off?.length || !leafInfo(k)?.vec) continue;
    try { const style = await gisLeafStyle(k); gisDrawOffsets(c, await gisOffsets(k, await gisFeatures(k, area), area), offCol(k, style), LS(k).w, area); }
    catch (e) { gisErr[k] = "offsets: " + e.message; }
  }
  if (vec.length) photo = false;
  let out = c;
  if (op < 1) { out = gisCanvas(area.W, area.H); const o = out.getContext("2d"); o.globalAlpha = op; o.drawImage(c, 0, 0); photo = false; }
  // Forma reads the picture with toDataURL(): photos as JPEG (much smaller than PNG), the rest as PNG (sharp lines, see-through)
  if (photo) out.toDataURL = () => HTMLCanvasElement.prototype.toDataURL.call(out, "image/jpeg", 0.85);
  return out;
}

// ---------- applying to Forma: one picked item = one ground texture ----------
let gisBusy = false, gisAgain = false, gisTimer = null;
function gisSchedule() { gisSave(); clearTimeout(gisTimer); gisTimer = setTimeout(gisFlush, 150); }
async function gisFlush() {
  gisLog("flush", { visible: gisVisible().length, off: !!gis.off });
  if (gisBusy) { gisAgain = true; return; }
  gisBusy = true;
  try { do { gisAgain = false; await gisApply(); await gisSnapShow(); } while (gisAgain); }
  catch (e) { status("GIS: " + e.message); console.warn("gis", e); }
  finally { gisBusy = false; renderGis(); }
}
function gisTexSave() { try { localStorage.setItem(GIS_TEX_KEY, JSON.stringify([...gisTex.values()].map(t => t.name))); } catch {} }
async function gisDrop(id) { const t = gisTex.get(id); if (!t) return; try { await Forma.terrain.groundTexture.remove({ name: t.name }); } catch {} gisTex.delete(id); gisTexSave(); }
const itemName = it => it.t === "group" ? (it.name || "Group") : it.t === "map" ? (gisSrc(it.s)?.name || it.s) : (leafInfo(it.k)?.name || lsplit(it.k)[1]);
async function gisApply() {
  const want = gis.off ? [] : gisVisible(), ids = want.map(w => w.it.id), GT = Forma.terrain.groundTexture;
  for (const id of [...gisTex.keys()]) if (!ids.includes(id)) await gisDrop(id);
  if (!want.length) { if (gis.off) status("GIS: all off."); return; }
  const area = await gisArea(); let shown = 0;
  for (let i = 0; i < want.length; i++) {
    if (gisAgain) return;
    const { it, op } = want[i], id = it.id, sid = itemSrc(it), z = want.length - i;
    await gisLoadSvc(sid);
    if (!gisSvc[sid]?.leaves) { gisErr[id] = gisSvc[sid]?.err || "source not loaded"; await gisDrop(id); continue; }
    const on = gisItemKeys(it);
    if (!on.length) { await gisDrop(id); continue; }
    const sig = JSON.stringify([area.sig, op, SS(sid).crs || "", on.map(k => { const l = LS(k); return [k, l.mode, isVec(k) ? [l.col, l.w, l.fill, byData(l, leafInfo(k)?.style), l.cls || 0] : 0, l.off?.length ? [l.off, l.offDir || "out", l.col, l.w, l.cls || 0] : 0]; })]);
    const t = gisTex.get(id), pos = { x: area.cx, y: area.cy, z };
    if (t && t.sig === sig) { if (t.z !== z) { await GT.updatePosition({ name: t.name, position: pos }); t.z = z; } shown++; continue; }
    status(`GIS: drawing ${itemName(it)}…`);
    let c;
    try { c = await gisItemCanvas(it, area, op); delete gisErr[id]; }
    catch (e) { gisErr[id] = e.message; status(`GIS: ${itemName(it)}: ${e.message}`); continue; }
    if (gisAgain) return;
    const name = t?.name || "pupa-gis-" + gisHash(id);
    if (t && t.areaSig === area.sig) { await GT.updateTextureData({ name, canvas: c }); if (t.z !== z) await GT.updatePosition({ name, position: pos }); }
    else { if (t) { try { await GT.remove({ name }); } catch {} } await GT.add({ name, canvas: c, position: pos, scale: { x: area.mpp, y: area.mpp } }); }
    gisTex.set(id, { name, sig, z, areaSig: area.sig }); gisTexSave(); shown++;
  }
  const bad = want.filter(({ it }) => gisErr[it.id] || gisItemKeys(it).some(k => gisErr[k])).length;
  status(`GIS: ${shown} layer${shown === 1 ? "" : "s"} on the terrain${bad ? `, ${bad} with problems (see the red mark)` : ""}.`);
  gisLog("drawn", { shown, bad, errors: Object.fromEntries(Object.entries(gisErr).slice(0, 10)), mpp: area.mpp, size: [area.W, area.H] });
}

// ---------- snapping: a copy of a vector sublayer as real elements in the proposal ----------
// 11 Dec 09:32: elements with terrainShape + footprint were made, but Forma's tools did not snap to them. Now the copy also gets a
// volumeMesh (thin flat plates and strips), as buildings and imported models have; whether Forma snaps to that: not tested in real Forma.
// Real Forma answered "Failed to fetch: 400" (11 December, DEV probe) to properties.geometry with inline GeoJSON (that form belongs to the
// older createElementHierarchy). The element specification (forma-elements 2.4.0) has two GeoJSON representations instead:
// terrainShape (2D shapes drawn on the terrain, with fill and stroke per feature: "roads, parking, zoning") and footprint (Polygon or
// LineString). The copy gets both, in the colours of the layer, and Forma draws it; our own picture then leaves that layer out.
// Embedded JSON is limited to about 100 KiB per element, so large layers become several elements. Not tested in real Forma.
const snapSig = k => { const l = LS(k); return JSON.stringify([l.col, l.w, l.fill, l.by || "", l.cls || 0, l.off || [], l.offDir || "out"]); };
// one job per layer at a time: the DEV log of 11 Dec 10:36 showed every part made twice by two runs at once (the second run's list
// replaced the first one's, so those copies were left behind when snapping went off)
const gisSnapBusy = new Set();
async function gisSnap(k, on) {
  if (gisSnapBusy.has(k)) { gisLog("snap-busy", { k, on }); return; }
  gisSnapBusy.add(k);
  try { await gisSnap1(k, on); } finally { gisSnapBusy.delete(k); }
}
async function gisSnap1(k, on) {
  const st = LS(k);
  if (!(await Forma.getCanEdit())) throw new Error("you need edit access to this proposal");
  if (!on) {
    for (const p of st.snap || []) { try { await ask(Forma.elements.remove({ path: p })); } catch (e) { gisLog("snap-remove", { path: p, error: String(e?.message || e) }); } }
    st.snap = []; delete st.snapSig; delete st.snapHow; gisSave();
    const base = "GIS " + (leafInfo(k)?.name || "layer"), kept = gisSnapPaths();
    const left = (await gisCopies()).filter(c => !kept.has(c.path) && (c.name === base || new RegExp("^" + base.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + " \\d+$").test(c.name)));
    for (const c of left) { try { await ask(Forma.elements.remove({ path: c.path })); } catch {} }
    if (left.length) gisLog("snap-sweep", { layer: base, removed: left.map(c => c.path) });
    return;
  }
  const area = await gisArea(), style = await gisLeafStyle(k), data = byData(st, style);
  const all = await gisFeatures(k, area), offs = await gisOffsets(k, all, area), oc = offs.length ? offCol(k, style) : "";
  const feats = [...featsInArea(all, area).filter(f => f.g !== "P"), ...featsInArea(offs, area)];
  if (!feats.length) throw new Error("no lines or areas in the area");
  const cls = data ? style.classes.map(x => ({ ...x, ...(st.cls?.[x.key] || {}) })) : [{ fill: st.col, fa: 0.35, line: st.col }];
  const r2 = a => { const o = []; for (let i = 0; i < a.length; i += 2) o.push([Math.round(a[i] * 100) / 100, Math.round(a[i + 1] * 100) / 100]); return o; };
  const close = r => (r.length && (r[0][0] !== r[r.length - 1][0] || r[0][1] !== r[r.length - 1][1]) ? [...r, r[0]] : r);
  const shapes = [], prints = [];
  for (const f of feats) {
    const c = f.off ? { line: oc } : cls[data ? classOf(style, f.v) : 0]; if (!c) continue;
    const geometry = f.g === "A" ? { type: "Polygon", coordinates: f.r.map(r => close(r2(r))) } : { type: "LineString", coordinates: r2(f.p) };
    const props = {};
    if (f.g === "A" && st.fill && c.fill) props.fill = { color: c.fill, opacity: c.fa ?? 1 };
    if (c.line || f.g === "L") props.stroke = { color: c.line || c.fill || "#000000", lineWidth: Math.max(0.05, st.w) };
    shapes.push({ type: "Feature", properties: props, geometry }); prints.push({ type: "Feature", properties: {}, geometry });
  }
  if (!shapes.length) throw new Error("none of the shapes in the area has a colour class");
  // one height for the copy: the middle of the terrain heights at 9 points of the area
  const hs = [];
  for (const fx of [0.2, 0.5, 0.8]) for (const fy of [0.2, 0.5, 0.8]) { try { hs.push(await Forma.terrain.getElevationAt({ x: area.x0 + fx * area.w, y: area.y0 + fy * area.h })); } catch {} }
  hs.sort((a, b) => a - b); const zh = hs.length ? hs[hs.length >> 1] : 0;
  const chunks = []; let cur = [], size = 0;
  shapes.forEach((f, i) => { const n = JSON.stringify(f).length + JSON.stringify(prints[i]).length; if (cur.length && size + n > 85000) { chunks.push(cur); cur = []; size = 0; } cur.push(i); size += n; });
  if (cur.length) chunks.push(cur);
  // the old copy goes first
  for (const p of st.snap || []) { try { await ask(Forma.elements.remove({ path: p })); } catch {} }
  st.snap = [];
  const name = "GIS " + (leafInfo(k)?.name || "layer"), paths = [];
  // 1st way: as Forma's own DXF/GeoJSON import makes them (Tadas, 10:11: an imported DXF lies on the terrain and can be snapped to):
  // one element per shape with a GeoJSON geometry from an uploaded file (createElementHierarchy), georeferenced to the project.
  try {
    const got = await gisSnapImport(prints, name, area.prj, done => { st.snap = done.slice(); });
    st.snap = got; st.snapHow = "import"; st.snapSig = snapSig(k); gisSave(); return;
  } catch (e) {
    gisLog("snap-import-error", { name, error: String(e?.message || e) });
    for (const p of st.snap || []) { try { await ask(Forma.elements.remove({ path: p })); } catch {} }
    st.snap = [];
    status(`GIS: the import way was refused (${e?.message || e}); trying flat shapes…`);
  }
  // 2nd way: one element per piece with terrainShape, footprint and a flat mesh at one height (does not follow the terrain)
  for (let i = 0; i < chunks.length; i++) {
    status(`GIS: copying into the proposal ${i + 1}/${chunks.length}…`);
    const nm = chunks.length > 1 ? `${name} ${i + 1}` : name, ix = chunks[i];
    const reps = {
      terrainShape: { type: "embedded-json", data: { type: "FeatureCollection", features: ix.map(j => shapes[j]) } },
      footprint: { type: "embedded-json", data: { type: "FeatureCollection", features: ix.map(j => prints[j]) } },
    };
    // a thin flat mesh of the same shapes: areas as plates, lines as strips, 5 cm above the element's height
    const tri = await gisFlatMesh(ix.map(j => prints[j].geometry), Math.max(0.2, st.w));
    // a .glb is Y-up and Forma turns it to Z-up (CLAUDE.md): written as (x, z, -y), or the plates stand upright (seen 11 Dec 09:52)
    if (tri.length) { const yup = new Float32Array(tri.length); for (let i = 0; i < tri.length; i += 3) { yup[i] = tri[i]; yup[i + 1] = tri[i + 2]; yup[i + 2] = -tri[i + 1]; }
      const up = await ask(Forma.integrateElements.uploadFile({ data: glbFromTriangles(yup) }), 120000); reps.volumeMesh = { type: "linked", blobId: up.blobId }; }
    const req = { properties: { name: nm, category: "pupa-gis", noiseIgnore: true }, representations: reps };
    gisLog("snap-request", { name: nm, features: ix.length, triangles: tri.length / 9, bytes: JSON.stringify(reps.terrainShape).length + JSON.stringify(reps.footprint).length });
    let urn;
    try { ({ urn } = await ask(Forma.integrateElements.createElementV2(req), 60000)); }
    catch (e) { gisLog("snap-error", { name: nm, error: String(e?.message || e) }); throw e; }
    const { path } = await ask(Forma.elements.add({ urn, name: nm, transform: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, zh, 1] }), 60000);
    gisLog("snap-ok", { name: nm, urn, path, z: zh });
    paths.push(path); st.snap = paths.slice(); st.snapHow = "mesh"; st.snapSig = snapSig(k); gisSave();
  }
}
const gisSnapGeo = new Map();     // element name of a snapped shape -> its GeoJSON geometry (local metres), for site limits from a selection
// elements like an imported GeoJSON: per up to 400 shapes one root element (georeferenced) with one child per shape
async function gisSnapImport(prints, name, prj, onPart) {
  const paths = [], N = 400, parts = Math.ceil(prints.length / N);
  for (let c = 0, n = 1; c < prints.length; c += N, n++) {
    status(`GIS: putting shapes into the proposal ${n}/${parts}…`);
    const nm = parts > 1 ? `${name} ${n}` : name;
    const part = prints.slice(c, c + N).map((f, i) => ({ type: "Feature", id: "f" + i, properties: {}, geometry: f.geometry }));
    const up = await ask(Forma.integrateElements.uploadFile({ data: JSON.stringify({ type: "FeatureCollection", features: part }) }), 120000);
    const elements = { root: { id: "root", properties: { name: nm, category: "pupa-gis", geoReference: { srid: prj.srid, refPoint: prj.ref } }, children: part.map(f => ({ id: f.id })) } };
    for (const f of part) { elements[f.id] = { id: f.id, properties: { category: "pupa-gis", name: nm + " " + f.id, geometry: { type: "File", format: "GeoJSON", s3Id: up.fileId, nodeId: f.id } } }; gisSnapGeo.set(nm + " " + f.id, f.geometry); }
    gisLog("snap-import-request", { name: nm, shapes: part.length, bytes: JSON.stringify(part).length });
    const { urn } = await ask(Forma.integrateElements.createElementHierarchy({ data: { rootElement: "root", elements } }), 120000);
    const { path } = await ask(Forma.elements.add({ urn, name: nm }), 60000);
    gisLog("snap-import-ok", { name: nm, urn, path });
    paths.push(path); onPart?.(paths);
  }
  return paths;
}
// triangles (x, y, z) of plates for polygons (earcut, holes kept) and strips for lines; z = 0.05 m
async function gisFlatMesh(geoms, width) {
  const earcut = await gisLib("earcut"), out = [], z = 0.05;
  for (const g of geoms) {
    if (g.type === "Polygon") {
      const flat = [], holes = [];
      g.coordinates.forEach((r, i) => { if (i) holes.push(flat.length / 2); for (let j = 0; j < r.length - 1; j++) flat.push(r[j][0], r[j][1]); });
      const t = earcut(flat, holes, 2);
      for (let i = 0; i < t.length; i += 3) for (const v of [t[i], t[i + 1], t[i + 2]]) out.push(flat[2 * v], flat[2 * v + 1], z);
    } else if (g.type === "LineString") {
      const c = g.coordinates, h = width / 2;
      for (let i = 0; i + 1 < c.length; i++) {
        const [x1, y1] = c[i], [x2, y2] = c[i + 1], dx = x2 - x1, dy = y2 - y1, l = Math.hypot(dx, dy); if (!l) continue;
        const nx = -dy / l * h, ny = dx / l * h;
        out.push(x1 + nx, y1 + ny, z, x1 - nx, y1 - ny, z, x2 - nx, y2 - ny, z, x1 + nx, y1 + ny, z, x2 - nx, y2 - ny, z, x2 + nx, y2 + ny, z);
      }
    }
  }
  return new Float32Array(out);
}
// what Tadas switched on or off is shown at once (wanted state); a worker makes or removes the copies in the background, one layer at a time
const gisSnapWant = new Map();                      // leaf key -> wanted on/off, until the copies match
let gisSnapRun = false;
const snapOn = k => gisSnapWant.has(k) ? gisSnapWant.get(k) : !!LS(k).snap?.length;
const snapBusy = k => gisSnapWant.has(k);
function gisSnapSet(keys, on) {
  for (const k of keys) { if (on && !leafInfo(k)?.vecOnly) LS(k).mode = "vec"; if (!!LS(k).snap?.length === on && !gisSnapBusy.has(k)) gisSnapWant.delete(k); else gisSnapWant.set(k, on); }
  gisSave(); renderGis(); gisSchedule();
  const left = keys.filter(k => gisSnapWant.has(k)).length;
  if (left) status(`GIS: snapping ${on ? "on" : "off"} for ${left} layer${left === 1 ? "" : "s"}, working in the background…`);
  gisSnapWork();
}
async function gisSnapWork() {
  if (gisSnapRun) return; gisSnapRun = true;
  let done = 0, bad = 0, last = "", guard = 0;
  try {
    for (;;) {
      const next = [...gisSnapWant].find(([k, on]) => !!LS(k).snap?.length !== on);
      for (const [k, on] of [...gisSnapWant]) if (!!LS(k).snap?.length === on) gisSnapWant.delete(k);
      if (!next || ++guard > 500) break;
      const [k, on] = next;
      try { await gisSnap(k, on); done++; delete gisErr[k]; }
      catch (e) { bad++; last = e.message; gisErr[k] = e.message; gisSnapWant.delete(k); }
      renderGis();
      if (gisSnapWant.size) status(`GIS: snapping… ${gisSnapWant.size} layer${gisSnapWant.size === 1 ? "" : "s"} still to do`);
    }
  } finally { gisSnapRun = false; gisSave(); renderGis(); gisSchedule(); }
  if (done || bad) status(`GIS: snapping done for ${done} layer${done === 1 ? "" : "s"}${bad ? `, ${bad} failed (${last})` : ""}.`);
}
// copies in the proposal are shown only while their layer is shown (master switch, eyes, groups); hidden in the view, not deleted
const gisSnapHidden = new Set();
async function gisSnapShow() {
  const shown = new Set(gis.off ? [] : gisVisible().flatMap(({ it }) => it.t === "map" ? gisOnKeys(it.s) : [it.k]));
  const hide = [], show = [];
  for (const [sid, src] of Object.entries(gis.src)) for (const [l, v] of Object.entries(src.l || {})) for (const p of v.snap || []) {
    if (shown.has(lkey(sid, l))) { if (gisSnapHidden.has(p)) show.push(p); } else if (!gisSnapHidden.has(p)) hide.push(p);
  }
  try {
    if (hide.length) { await Forma.render.hideElementsBatch({ paths: hide }); hide.forEach(p => gisSnapHidden.add(p)); }
    if (show.length) { await Forma.render.unhideElementsBatch({ paths: show }); show.forEach(p => gisSnapHidden.delete(p)); }
  } catch (e) { gisLog("snap-show", String(e?.message || e)); }
}
// every copy in the proposal: top elements with category "pupa-gis" (also from earlier panels, or lost from the list)
const gisSnapPaths = () => new Set(Object.values(gis.src).flatMap(s => Object.values(s.l || {}).flatMap(v => v.snap || [])));
async function gisCopies() {
  const tree = await readTree(), out = [];
  if (tree) for (const [p, x] of tree) {
    if (x.cat !== "pupa-gis") continue;
    const parent = p.slice(0, p.lastIndexOf("/")); if (tree.get(parent)?.cat === "pupa-gis") continue;
    out.push({ path: p, name: x.name });
  }
  return out;
}
// everything of ours out of the proposal
async function gisRemoveAllCopies() {
  if (!(await Forma.getCanEdit())) { status("GIS: you need edit access to this proposal."); return; }
  status("GIS: taking every snapping copy out of the proposal…");
  const paths = new Set([...gisSnapPaths(), ...(await gisCopies()).map(c => c.path)]); let n = 0;
  for (const p of paths) { try { await ask(Forma.elements.remove({ path: p })); n++; } catch {} }
  gisSnapWant.clear();
  for (const s of Object.values(gis.src)) for (const v of Object.values(s.l || {})) { v.snap = []; delete v.snapSig; delete v.snapHow; }
  gisSnapHidden.clear(); gisSave(); renderGis(); gisSchedule();
  gisLog("snap-remove-all", { removed: n });
  status(`GIS: ${n} snapping cop${n === 1 ? "y" : "ies"} taken out of the proposal.`);
}
// a copy that no longer matches the colours of its layer is made again
let gisSnapTimer = null;
function gisSnapFollow(k) {
  if (!LS(k).snap?.length) return;
  clearTimeout(gisSnapTimer);
  gisSnapTimer = setTimeout(async () => { if (LS(k).snapSig === snapSig(k)) return; if (gisSnapBusy.has(k)) { gisSnapFollow(k); return; } try { await gisSnap(k, true); status("GIS: the copy in the proposal follows the new colours."); } catch (e) { status("GIS: copy not updated: " + e.message); } renderGis(); }, 800);
}

// ---------- uploaded files ----------
async function gisReadFile(file) {
  const ext = (file.name.split(".").pop() || "").toLowerCase(), base = file.name.replace(/\.[^.]+$/, "");
  const layers = [];   // { name, feats }
  const byGeom = (feats, prefix) => { const n = { A: "areas", L: "lines", P: "points" };
    for (const g of ["A", "L", "P"]) { const f = feats.filter(x => x.g === g); if (f.length) layers.push({ name: (prefix ? prefix + " " : "") + n[g], feats: f, g }); } };
  let crs = null;
  if (ext === "json" || ext === "geojson") {
    const gj = JSON.parse(await file.text());
    const cn = gj.crs?.properties?.name || ""; const m = cn.match(/EPSG:{1,2}(\d+)/i); if (m) crs = m[1] === "4326" || /CRS84/i.test(cn) ? "EPSG:4326" : "EPSG:" + m[1];
    const fs = gj.type === "FeatureCollection" ? gj.features : [gj], key = ["layer", "Layer", "LAYER", "sluoksnis"].find(k => fs.some(f => f.properties?.[k] != null));
    if (key) { const groups = {}; for (const f of fs) (groups[f.properties?.[key] ?? "–"] ||= []).push(f); for (const [n, list] of Object.entries(groups)) { const feats = gjToFeats({ type: "FeatureCollection", features: list }, [], undefined, pickAll); layers.push({ name: n, feats, g: feats[0]?.g }); } }
    else byGeom(gjToFeats(gj, [], undefined, pickAll), "");
  } else if (ext === "zip") {
    const shp = await gisLib("shp"); let r = await shp(await file.arrayBuffer()); if (!Array.isArray(r)) r = [r];
    for (const fc of r) { const feats = gjToFeats(fc); layers.push({ name: fc.fileName || base, feats, g: feats[0]?.g }); }
  } else if (ext === "kml") {
    const tg = await gisLib("kml"); byGeom(gjToFeats(tg.kml(new DOMParser().parseFromString(await file.text(), "text/xml")), [], undefined, pickAll), ""); crs = "EPSG:4326";
  } else if (ext === "csv" || ext === "txt") layers.push(gisCsv(await file.text()));
  else if (ext === "dxf") {
    const P = await gisLib("dxf"), d = new P().parseSync(await file.text()), groups = {}; let skipped = 0;
    const hex = n => typeof n === "number" && n >= 0 ? "#" + n.toString(16).padStart(6, "0") : null;
    const layCol = n => hex(d.tables?.layer?.layers?.[n]?.color);
    const arc = (c, r, a0, a1) => { const o = [], n = Math.max(8, Math.ceil(Math.abs(a1 - a0) / (Math.PI / 24))); for (let i = 0; i <= n; i++) { const a = a0 + (a1 - a0) * i / n; o.push(c.x + r * Math.cos(a), c.y + r * Math.sin(a)); } return o; };
    for (const e of d.entities || []) {
      const L = (groups[e.layer || "0"] ||= []), v = e.vertices, col = hex(e.color) || layCol(e.layer || "0"), sv = { layer: e.layer || "0", type: e.type, ...(col ? { stroke: col, fill: col } : {}) };
      const n0 = L.length;
      if ((e.type === "LINE" || e.type === "LWPOLYLINE" || e.type === "POLYLINE") && v?.length > 1) { const p = v.flatMap(q => [q.x, q.y]); if (e.shape || e.closed) p.push(v[0].x, v[0].y); L.push({ g: "L", p }); }
      else if (e.type === "POINT" && e.position) L.push({ g: "P", p: [e.position.x, e.position.y] });
      else if (e.type === "CIRCLE") L.push({ g: "L", p: arc(e.center, e.radius, 0, 2 * Math.PI) });
      else if (e.type === "ARC") { let a1 = e.endAngle; if (a1 < e.startAngle) a1 += 2 * Math.PI; L.push({ g: "L", p: arc(e.center, e.radius, e.startAngle, a1) }); }
      else if (e.type === "SPLINE" && (e.fitPoints || e.controlPoints)?.length > 1) L.push({ g: "L", p: (e.fitPoints || e.controlPoints).flatMap(q => [q.x, q.y]) });
      else skipped++;
      if (sv) for (let i = n0; i < L.length; i++) L[i].v = sv;
    }
