    for (const [n, feats] of Object.entries(groups)) if (feats.length) layers.push({ name: n, feats, g: feats.some(f => f.g === "L") ? "L" : "P" });
    if (skipped) status(`GIS: ${skipped} DXF objects skipped (blocks, texts, hatches).`);
  } else throw new Error("file type not supported: ." + ext);
  const all = layers.flatMap(l => l.feats);
  if (!all.length) throw new Error("no shapes found in the file");
  return { name: base, crs: crs || gisDetectCrs(featPts(all)), layers };
}
function gisCsv(text) {
  const lines = text.split(/\r?\n/).filter(l => l.trim()), sep = [";", "\t", ","].find(s => lines[0].includes(s)) || ",";
  const head = lines[0].split(sep).map(h => h.trim().replace(/^"|"$/g, "").toLowerCase());
  const find = names => head.findIndex(h => names.includes(h));
  let xi = find(["x", "e", "easting", "lon", "lng", "long", "longitude", "ilguma"]), yi = find(["y", "n", "northing", "lat", "latitude", "platuma"]);
  if (xi < 0 || yi < 0) { xi = 0; yi = 1; }
  const num = s => parseFloat(String(s).trim().replace(/^"|"$/g, "").replace(/\s/g, "").replace(",", "."));
  const feats = [];
  for (const l of lines.slice(1)) { const c = l.split(sep), x = num(c[xi]), y = num(c[yi]); if (isFinite(x) && isFinite(y)) feats.push({ g: "P", p: [x, y] }); }
  // Lithuanian surveyors write X = north, Y = east; numbers above a million are the north value
  if (feats.length && feats[0].p[0] > 1e6 && feats[0].p[1] < 1e6) for (const f of feats) f.p = [f.p[1], f.p[0]];
  return { name: "points", feats, g: "P" };
}
const gisRound = (feats, crs) => { const k = crs === "EPSG:4326" ? 1e7 : 1e3, r = a => a.map(v => Math.round(v * k) / k); return feats.map(f => { const o = f.g === "A" ? { g: "A", r: f.r.map(r) } : { g: f.g, p: r(f.p) }; if (f.v) o.v = f.v; return o; }); };
async function gisUpload(file) {
  status(`GIS: reading ${file.name}…`);
  const r = await gisReadFile(file), id = "f" + Date.now().toString(36);
  const meta = { id, name: r.name, crs: r.crs, layers: r.layers.map((l, i) => ({ id: "l" + i, name: l.name, g: l.g, n: l.feats.length })) };
  const data = { layers: Object.fromEntries(r.layers.map((l, i) => ["l" + i, gisRound(l.feats, r.crs)])) };
  gisFileData.set(id, data);
  gisFiles.push(meta);
  let kept = "";
  try {
    if (!(await Forma.getCanEdit())) throw new Error("no edit access");
    await Forma.extensions.storage.setObject({ key: GIS_FILE_KEY(id), data: JSON.stringify(data) });
    await Forma.extensions.storage.setObject({ key: GIS_FILES_KEY, data: JSON.stringify(gisFiles) });
  } catch (e) { kept = " Not saved in the project (" + e.message + "): it is gone after a reload."; meta.temp = true; }
  delete gisSvc[id]; await gisLoadSvc(id);
  gis.my.unshift({ id: gisNewId(), t: "map", s: id, on: true, op: 1 });
  const crsName = { "EPSG:4326": "WGS84", "EPSG:3346": "LKS94", local: "project local", project: "the project's system" }[r.crs] || r.crs;
  status(`GIS: ${file.name}: ${meta.layers.reduce((s, l) => s + l.n, 0)} shapes in ${meta.layers.length} layer${meta.layers.length === 1 ? "" : "s"}, coordinates read as ${crsName}.${kept}`);
  renderGis(); gisSchedule();
}
async function gisLoadFile(id) {
  if (gisFileData.has(id)) return gisFileData.get(id);
  const r = await Forma.extensions.storage.getTextObject({ key: GIS_FILE_KEY(id) });
  if (!r?.data) throw new Error("file data not found in the project");
  const d = JSON.parse(r.data); gisFileData.set(id, d); return d;
}

// ---------- added web sources ----------
async function gisAddUrl(raw) {
  let url = raw.trim(); if (!/^https?:\/\//i.test(url)) throw new Error("give a full web address (https://…)");
  let kind, name = "";
  const m = url.match(/^(.*?\/(MapServer|FeatureServer))/i);
  if (m) { url = m[1]; kind = "arcgis"; }
  else if (/wms/i.test(url)) { url = url.replace(/\?.*$/, ""); kind = "wms"; }
  else {
    try { await gisJson(url.replace(/\/$/, "") + "?f=json"); kind = "arcgis"; url = url.replace(/\/$/, ""); } catch { kind = "wms"; url = url.replace(/\?.*$/, ""); }
  }
  const s = { id: "u" + gisHash(url), name, kind, url, credit: new URL(url).host };
  if (gisSources().some(x => x.id === s.id)) throw new Error("this source is already in the list");
  gisAdded.push(s);
  await gisLoadSvc(s.id);
  if (gisSvc[s.id]?.err) { gisAdded = gisAdded.filter(x => x !== s); const e = gisSvc[s.id].err; delete gisSvc[s.id]; renderGis(); throw new Error(e); }
  if (!s.name) s.name = new URL(url).pathname.split("/").filter(x => !/^(rest|services|arcgis|MapServer|FeatureServer|wms)$/i.test(x)).pop() || s.credit;
  await gisSaveAdded();
  SS(s.id).open = true; gisCatOpen = true;
  renderGis();
  status(`GIS: "${s.name}" added to the catalogue for the whole studio. Pick its layers with +.`);
}
async function gisSaveAdded() {
  try { await Forma.extensions.storage.setObject({ key: GIS_SRC_KEY, data: JSON.stringify(gisAdded.map(({ id, name, kind, url, credit }) => ({ id, name, kind, url, credit }))), authcontext: await storageCtx("studio") }); }
  catch (e) { status("GIS: could not save the source list: " + e.message); }
}
async function gisRemoveSource(id) {
  for (const [l, st] of Object.entries(gis.src[id]?.l || {})) if (st.snap?.length) { try { await gisSnap(lkey(id, l), false); } catch {} }
  const drop = list => { for (let i = list.length - 1; i >= 0; i--) { const it = list[i]; if (itemSrc(it) === id) list.splice(i, 1); else if (it.kids) drop(it.kids); } };
  drop(gis.my); delete gis.src[id]; delete gisSvc[id];
  if (gisFiles.some(f => f.id === id)) {
    gisFiles = gisFiles.filter(f => f.id !== id); gisFileData.delete(id);
    try { await Forma.extensions.storage.setObject({ key: GIS_FILES_KEY, data: JSON.stringify(gisFiles) }); await Forma.extensions.storage.setObject({ key: GIS_FILE_KEY(id), data: "" }); } catch {}
  } else { gisAdded = gisAdded.filter(s => s.id !== id); await gisSaveAdded(); }
  gisSchedule(); renderGis();
}

// ---------- views (saved visibility and looks) ----------
const gisSnapshot = () => ({ my: JSON.parse(JSON.stringify(gis.my)), area: gis.area, src: Object.fromEntries(Object.entries(gis.src).map(([id, s]) => [id, { crs: s.crs, l: Object.fromEntries(Object.entries(s.l).map(([l, v]) => [l, { on: v.on, col: v.col, w: v.w, fill: v.fill, mode: v.mode }])) }])) });
function gisApplyView(v, name) {
  if (Array.isArray(v.my)) gis.my = JSON.parse(JSON.stringify(v.my));
  for (const [id, s] of Object.entries(v.src || {})) { const t = SS(id); if (s.crs) t.crs = s.crs; for (const [l, x] of Object.entries(s.l || {})) Object.assign(LS(lkey(id, l)), x); }
  if (v.area) gis.area = v.area; gis.view = name;
  renderGis(); gisSchedule(); status(`GIS: view "${name}" applied.`);
}
async function gisLoadViews() {
  for (const scope of ["project", "studio"]) {
    try { const r = await Forma.extensions.storage.getTextObject({ key: GIS_PRESET_KEY, authcontext: await storageCtx(scope) }); gisPr[scope] = r?.data ? JSON.parse(r.data).views || [] : []; }
    catch { gisPr[scope] = []; }
  }
}
async function gisSaveViews(scope) {
  await Forma.extensions.storage.setObject({ key: GIS_PRESET_KEY, data: JSON.stringify({ views: gisPr[scope] }), authcontext: await storageCtx(scope) });
}

// ---------- data at a spot: a button, then a click in the model; grouped by the groups of My layers ----------
const GIS_SKIP = /^(shape|shape\..*|shape_.*|objectid(_\d+)?|fid|globalid|st_area\(shape\)|st_length\(shape\)|oid)$/i;
let gisInfo = null;
function gisPointIn(f, x, y, tol) {
  const segD = (a, i) => { const x1 = a[i], y1 = a[i + 1], x2 = a[i + 2], y2 = a[i + 3], dx = x2 - x1, dy = y2 - y1, l = dx * dx + dy * dy, t = l ? Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / l)) : 0; return Math.hypot(x - x1 - t * dx, y - y1 - t * dy); };
  if (f.g === "P") return Math.hypot(f.p[0] - x, f.p[1] - y) <= tol * 2;
  if (f.g === "L") { for (let i = 0; i + 3 < f.p.length; i += 2) if (segD(f.p, i) <= tol) return true; return false; }
  let inside = false;
  for (const r of f.r) for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) { const xi = r[i], yi = r[i + 1], xj = r[j], yj = r[j + 1]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside; }
  return inside;
}
function gisTopic(id) {     // the top group an item sits in, or none
  for (const top of gis.my) if (top.id === id) return null; else if (top.t === "group" && gisContains(top, id)) return top;
  return null;
}
// ---------- site limits from GIS shapes (Tadas 11 Dec 17:17: "use selection tool for gis layers when creating site limits in snap mode") ----------
// Forma's own site limit tool cannot be taught to pick our copies, so the panel makes the site limit itself: an element with category
// "site_limit" and a footprint (forma-elements 2.4.0: footprint = FeatureCollection of Polygon), which is what Forma.geometry.getPathsByCategory
// finds as a site limit. Two ways: shapes of snapped layers selected in Forma, or clicks inside shapes (the smallest shape around the click,
// offset rings included). The first site limit of the proposal made by Forma is logged on DEV as a pattern. Not tested in real Forma.
let gisSlPattern;
async function gisSlNative() {
  if (gisSlPattern !== undefined) return gisSlPattern;
  gisSlPattern = null;
  try {
    const paths = await ask(Forma.geometry.getPathsByCategory({ category: "site_limit" }), 20000);
    for (const p of paths || []) {
      const { element } = await ask(Forma.elements.getByPath({ path: p, recursive: false }), 20000);
      if (!element || element.properties?.pupaGis) continue;
      const reps = element.representations || {};
      gisSlPattern = { properties: element.properties || {}, reps: Object.fromEntries(Object.entries(reps).map(([k, v]) => [k, { type: v?.type, sample: JSON.stringify(v?.data ?? v).slice(0, 600) }])) };
      gisLog("sitelimit-native", { path: p, urn: element.urn, ...gisSlPattern });
      break;
    }
  } catch (e) { gisLog("sitelimit-native-error", { error: String(e?.message || e) }); }
  return gisSlPattern;
}
const gisRingArea = r => { let a = 0; for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += (r[j][0] + r[i][0]) * (r[j][1] - r[i][1]); return Math.abs(a / 2); };
async function gisMakeSiteLimit(geom, from) {
  let rings = geom.type === "Polygon" ? geom.coordinates : geom.type === "LineString" ? [geom.coordinates] : null;
  if (!rings?.[0] || rings[0].length < 3) throw new Error("not an area or a closed line");
  rings = rings.map(r => { const c = r.map(q => [Math.round(q[0] * 100) / 100, Math.round(q[1] * 100) / 100]); const a = c[0], b = c[c.length - 1]; return a[0] === b[0] && a[1] === b[1] ? c : [...c, a]; });
  if (geom.type === "LineString" && Math.hypot(geom.coordinates[0][0] - geom.coordinates.at(-1)[0], geom.coordinates[0][1] - geom.coordinates.at(-1)[1]) > 0.05) throw new Error("the line is not closed");
  await gisSlNative();
  const polygon = { type: "Polygon", coordinates: rings }, name = "Site limit";
  const req = { properties: { name, category: "site_limit", pupaGis: from }, representations: { footprint: { type: "embedded-json", data: { type: "FeatureCollection", features: [{ type: "Feature", properties: {}, geometry: polygon }] } } } };
  gisLog("sitelimit-request", { from, points: rings.reduce((n, r) => n + r.length, 0), area: Math.round(gisRingArea(rings[0])) });
  const { urn } = await ask(Forma.integrateElements.createElementV2(req), 60000);
  const { path } = await ask(Forma.elements.add({ urn, name }), 60000);
  let counted = null; try { counted = (await ask(Forma.geometry.getPathsByCategory({ category: "site_limit" }), 20000)).includes(path); } catch {}
  gisLog("sitelimit-ok", { from, urn, path, counted });
  return { path, area: gisRingArea(rings[0]), counted };
}
async function gisSiteLimit() {
  const btn = $("gis_slBtn");
  if (gis.off) { status("GIS: switched off."); return; }
  if (!(await Forma.getCanEdit())) { status("GIS: you need edit access to this proposal to make site limits."); return; }
  const made = [], fail = [];
  // 1. shapes of snapped layers selected in Forma
  let sel = []; try { sel = await ask(Forma.selection.getSelection(), 10000); } catch {}
  const mine = [];
  for (const p of sel || []) {
    try { const { element } = await ask(Forma.elements.getByPath({ path: p, recursive: false }), 20000); const nm = element?.properties?.name || "";
      if (element?.properties?.category === "pupa-gis") mine.push({ p, nm, g: gisSnapGeo.get(nm) }); } catch {}
  }
  if (mine.length) {
    for (const m of mine) {
      try {
        let g = m.g;
        if (!g) { const f = await ask(Forma.geometry.getFootprint({ path: m.p }), 20000); if (f?.coordinates?.length > 2) g = { type: "Polygon", coordinates: [f.coordinates] }; }
        if (!g) throw new Error("its shape is not known (snap the layer again)");
        made.push(await gisMakeSiteLimit(g, m.nm));
      } catch (e) { fail.push(`${m.nm}: ${e.message}`); }
    }
    status(`GIS: ${made.length} site limit${made.length === 1 ? "" : "s"} made from the selection${fail.length ? `; ${fail.length} not: ${fail[0]}` : ""}.`);
    return;
  }
  // 2. clicks inside shapes of the visible layers
  if (!Forma.designTool?.getPoint) { status("GIS: this Forma does not offer picking a point."); return; }
  const area = await gisArea(), keys = [];
  for (const { it } of gisVisible()) for (const k of gisItemKeys(it)) { const i = leafInfo(k); if (i?.vec && i.g !== "L" && i.g !== "P" && !keys.includes(k)) keys.push(k); }
  for (const { it } of gisVisible()) for (const k of gisItemKeys(it)) { const i = leafInfo(k); if (i?.vec && LS(k).off?.length && !keys.includes(k)) keys.push(k); }   // lines and points: their offset rings
  if (!keys.length) { status("GIS: no visible layer with areas. Select snapped shapes in Forma first, or show an area layer."); return; }
  btn.classList.add("on");
  try {
    for (;;) {
      status(`GIS: click inside a shape to make a site limit of it (Esc to stop)… ${made.length ? made.length + " made" : ""}`);
      let p; try { p = await Forma.designTool.getPoint(); } catch { p = null; }
      if (!p) break;
      let best = null;
      for (const k of keys) {
        const all = await gisFeatures(k, area), offs = await gisOffsets(k, all, area).catch(() => []);
        for (const f of all) if (f.g === "A" && gisPointIn(f, p.x, p.y, 0)) {
          const rings = f.r.map(r => { const c = []; for (let i = 0; i < r.length; i += 2) c.push([r[i], r[i + 1]]); return c; }), a = gisRingArea(rings[0]);
          if (!best || a < best.a) best = { a, g: { type: "Polygon", coordinates: rings }, from: leafInfo(k)?.name };
        }
        for (const o of offs) if (gisPointIn({ g: "A", r: [o.p] }, p.x, p.y, 0)) {
          const c = []; for (let i = 0; i < o.p.length; i += 2) c.push([o.p[i], o.p[i + 1]]); const a = gisRingArea(c);
          if (!best || a < best.a) best = { a, g: { type: "Polygon", coordinates: [c] }, from: `${leafInfo(k)?.name} ${o.side < 0 ? "−" : "+"}${o.off} m` };
        }
      }
      if (!best) { status("GIS: no area of the visible layers there. Click inside a shape, or Esc."); await new Promise(r => setTimeout(r, 900)); continue; }
      try { const r = await gisMakeSiteLimit(best.g, best.from); made.push(r);
        status(`GIS: site limit made from ${best.from}, ${Math.round(r.area).toLocaleString("lt-LT")} m²${r.counted === false ? " (Forma does not list it as a site limit yet)" : ""}.`); await new Promise(r => setTimeout(r, 900)); }
      catch (e) { status("GIS: site limit not made: " + e.message); await new Promise(r => setTimeout(r, 1500)); }
    }
  } finally { btn.classList.remove("on"); }
  status(made.length ? `GIS: ${made.length} site limit${made.length === 1 ? "" : "s"} made.` : "GIS: stopped, no site limit made.");
}
// what a layer shows now: the fields its colours come from (and the class this item falls in). A layer in one colour, or with
// plain colours, shows no field: then its name field (ArcGIS displayField) if it has one. null = nothing to pick, show all data.
async function gisAspect(k, a) {
  const info = leafInfo(k); if (!info) return null;
  const style = await gisLeafStyle(k), st = LS(k), shows = !!style?.classes?.length && (!isVec(k) || byData(st, style));
  const al = info.alias || {}, get = f => a[f] ?? a[al[f]];
  const fields = shows && style.by !== "own" ? style.fields.filter(Boolean) : [];
  let cls = null;
  if (shows && style.by !== "simple" && style.by !== "own") {
    const i = classOf(style, Object.fromEntries(fields.map(f => [f, get(f)])));
    if (i >= 0) { const c = { ...style.classes[i], ...(isVec(k) ? st.cls?.[style.classes[i].key] || {} : {}) }; cls = { label: c.label, col: c.fill || c.line || "" }; }
  }
  if (!fields.length && info.disp) fields.push(info.disp);
  const rows = fields.map(f => [al[f] || f, get(f)]).filter(([, v]) => v != null && v !== "" && v !== "Null" && typeof v !== "object");
  return rows.length || cls ? { rows, cls } : null;
}
async function gisIdentify(all = false) {
  const btn = $(all ? "gis_infoAll" : "gis_infoBtn");
  if (!all && gis.off) { status("GIS: switched off."); return; }
  const vis = gisVisible(); if (!all && !vis.length) { status("GIS: no visible layers to read."); return; }
  if (!Forma.designTool?.getPoint) { status("GIS: this Forma does not offer picking a point."); return; }
  status(`GIS: click a spot in the model (Esc to stop)… ${all ? "every layer of the catalogue is read" : ""}`); btn.classList.add("on");
  let p; try { p = await Forma.designTool.getPoint(); } catch { p = null; } finally { btn.classList.remove("on"); }
  if (!p) { status("GIS: stopped."); return; }
  status("GIS: reading the data at this spot…");
  const area = await gisArea(), { srid, ref } = area.prj, X = p.x + ref[0], Y = p.y + ref[1], tol = Math.max(1, 3 * area.mpp);
  const ext = [area.x0 + ref[0], area.y0 + ref[1], area.x1 + ref[0], area.y1 + ref[1]].map(v => v.toFixed(2)).join(",");
  const sections = [];
  if (all) { await gisIdentifyAll(p, X, Y, ext, area, tol, sections); gisInfo = { x: p.x, y: p.y, sections, all: true }; await gisShowInfo();
    status(sections.length ? `GIS: data from ${sections.reduce((n, s) => n + s.res.length, 0)} layer answers in ${sections.length} source${sections.length === 1 ? "" : "s"} at this spot.` : "GIS: nothing in the catalogue at this spot."); return; }
  await Promise.all(vis.map(async ({ it }, order) => {
    const sid = itemSrc(it), src = gisSrc(sid); await gisLoadSvc(sid); if (!gisSvc[sid]?.leaves) return;
    const keys = gisItemKeys(it), res = [];
    try {
      if (src.kind === "arcgis" && !src.raster) {
        const j = await gisJson(`${src.url}/identify?geometry=${X.toFixed(2)},${Y.toFixed(2)}&geometryType=esriGeometryPoint&sr=${srid}&layers=all:${keys.map(k => lsplit(k)[1]).join(",")}&tolerance=4&mapExtent=${ext}&imageDisplay=${area.W},${area.H},96&returnGeometry=false&f=json`);
        for (const r of j.results || []) { const a = r.attributes || {}; res.push({ name: r.layerName, a, asp: await gisAspect(lkey(sid, r.layerId), a).catch(() => null) }); }
      } else if (src.kind === "file" || src.kind === "osm") {
        for (const k of keys) { if (src.kind === "osm" && lsplit(k)[1] === "map") continue; for (const f of await gisFeatures(k, area)) if (gisPointIn(f, p.x, p.y, tol)) res.push({ name: leafInfo(k)?.name, a: f.v || {}, asp: await gisAspect(k, f.v || {}).catch(() => null) }); }
      } else res.push({ name: itemName(it), note: "a picture only, no data" });
    } catch (e) { res.push({ name: itemName(it), note: e.message }); }
    if (res.length) sections.push({ order, topic: gisTopic(it.id), name: itemName(it), res: res.slice(0, 40) });
  }));
  sections.sort((a, b) => a.order - b.order);
  for (const sc of sections) if (sc.topic) sc.topicLabel = itemName(sc.topic);
  gisInfo = { x: p.x, y: p.y, sections };
  await gisShowInfo();
  status(sections.length ? `GIS: data from ${sections.length} layer${sections.length === 1 ? "" : "s"} at this spot.` : "GIS: nothing in the visible layers at this spot.");
}
// every source of the catalogue at one spot: ArcGIS identify on all its layers, files from their shapes, OpenStreetMap by an Overpass "around" query
async function gisIdentifyAll(p, X, Y, ext, area, tol, sections) {
  const { srid } = area.prj;
  await Promise.all(gisSources().map(async (src, order) => {
    const res = [];
    try {
      if (src.kind === "arcgis" && !src.raster) {
        const j = await gisJson(`${src.url}/identify?geometry=${X.toFixed(2)},${Y.toFixed(2)}&geometryType=esriGeometryPoint&sr=${srid}&layers=all&tolerance=4&mapExtent=${ext}&imageDisplay=${area.W},${area.H},96&returnGeometry=false&f=json`);
        for (const r of j.results || []) res.push({ name: r.layerName, a: r.attributes || {} });
      } else if (src.kind === "file") {
        await gisLoadSvc(src.id);
        for (const l of src.layers || []) for (const f of await gisFeatures(lkey(src.id, l.id), area)) if (gisPointIn(f, p.x, p.y, tol)) res.push({ name: l.name, a: f.v || {} });
      } else if (src.kind === "osm") {
        const [lon, lat] = (await gisFromLocal("EPSG:4326", area.prj))([p.x, p.y]);
        const q = `[out:json][timeout:25];(way(around:3,${lat.toFixed(7)},${lon.toFixed(7)});relation(around:3,${lat.toFixed(7)},${lon.toFixed(7)}););out tags;`;
        let j = null; for (const u of OVERPASS) { try { const r = await fetch(u + "?data=" + encodeURIComponent(q)); if (r.ok) { j = await r.json(); break; } } catch {} }
        if (!j) throw new Error("OpenStreetMap servers busy");
        for (const e of j.elements || []) if (e.tags) res.push({ name: e.tags.name || e.tags.building && "building" || e.tags.highway && "road: " + e.tags.highway || e.tags.landuse || e.tags.leisure || e.tags.natural || e.type, a: e.tags });
      }
    } catch (e) { res.push({ name: src.name, note: e.message }); }
    if (res.length) sections.push({ order, topicName: src.name, name: "", res: res.slice(0, 60) });
  }));
  sections.sort((a, b) => a.order - b.order);
}
// info in its own window (Forma.openFloatingPanel, the same page with ?view=gisinfo): grouped by layer, then each found item's data.
// The answer goes through localStorage (same page address, so the window sees it; a storage event redraws it). Without the floating
// panel (older Forma, or it fails) the card in the panel is used.
// function declarations, not consts: the window runs gisInfoWindowMain early in the page, before this file's consts exist
function GIS_INFO_K() { return "pupa-gis-info"; }
function GIS_AGAIN_K() { return "pupa-gis-info-again"; }
let gisInfoWin = false;
async function gisShowInfo() {
  try { localStorage.setItem(GIS_INFO_K(), JSON.stringify({ ...gisInfo, at: Date.now() })); } catch {}
  if (typeof Forma.openFloatingPanel === "function") {
    if (gisInfoWin) { gisInfo.inWindow = true; renderGisInfo(); return; }
    try {
      const u = new URL(location.href); u.search = "?view=gisinfo";
      try { Forma.onEmbeddedViewStateChange?.(e => { if (e?.embeddedViewId === "pupa-gis-info" && /close/i.test(e.state || "")) gisInfoWin = false; }); } catch {}
      await Forma.openFloatingPanel({ embeddedViewId: "pupa-gis-info", url: u.toString(), title: "GIS info", preferredSize: { width: 440, height: 680 }, placement: { type: "right" } });
      gisInfoWin = true; gisInfo.inWindow = true; renderGisInfo(); return;
    } catch (e) { gisLog("info-window", String(e?.message || e)); }
  }
  renderGisInfo();
}
// what the window and the card show: every layer with what was found in it
function gisInfoHtml(info) {
  const row = (k, v) => `<div class="girow"><span class="gik" title="${esc(k)}">${esc(k)}</span><span class="giv">${esc(v)}</span></div>`;
  const rows = a => Object.entries(a).filter(([k, v]) => !/^(shape|shape\..*|shape_.*|objectid(_\d+)?|fid|globalid|st_area\(shape\)|st_length\(shape\)|oid)$/i.test(k) && v != null && v !== "" && v !== "Null" && typeof v !== "object")
    .map(([k, v]) => row(k, v)).join("");
  const groups = new Map();
  for (const sct of info.sections || []) for (const r of sct.res) {
    const layer = r.name || sct.name, where = sct.topicName || sct.topicLabel || (sct.name !== layer ? sct.name : "");
    const key = where + "|" + layer; if (!groups.has(key)) groups.set(key, { layer, where, items: [] });
    groups.get(key).items.push(r);
  }
  return [...groups.values()].map(g => `<details class="gigroup" open><summary><b>${esc(g.layer)}</b>${g.where ? ` <span class="src">${esc(g.where)}</span>` : ""} <span class="gicount">${g.items.length}</span></summary>` +
    g.items.map((r, i) => `<div class="gires">${g.items.length > 1 ? `<div class="gilayer">${i + 1}</div>` : ""}${r.note ? `<div class="girow"><span class="src">${esc(r.note)}</span></div>` : item(r)}</div>`).join("") + `</details>`).join("");
  // what the map shows first (its colour class and fields); everything else folded under "All data"
  function item(r) {
    const all = rows(r.a) || `<div class="girow"><span class="src">no data</span></div>`;
    if (!r.asp) return all;
    const cl = r.asp.cls ? `<div class="giasp"><span class="gisw" style="background:${esc(r.asp.cls.col || "transparent")}"></span>${esc(r.asp.cls.label)}</div>` : "";
    return cl + r.asp.rows.map(([k, v]) => row(k, v)).join("") + `<details class="giall"><summary>All data</summary>${all}</details>`;
  }
}
// the window: draws the last answer, and again whenever the panel writes a new one
function gisInfoWindowMain() {
  document.documentElement.classList.add("gisinfo");
  const box = document.getElementById("gis_infowin");
  const draw = () => {
    let info = null; try { info = JSON.parse(localStorage.getItem(GIS_INFO_K()) || "null"); } catch {}
    if (!info) { box.innerHTML = `<div class="girow"><span class="src">No spot read yet.</span></div>`; return; }
    const n = (info.sections || []).reduce((a, s) => a + s.res.length, 0);
    box.innerHTML = `<div class="giwhead"><b>${info.all ? "All layers" : "Visible layers"} at ${info.x.toFixed(1)}, ${info.y.toFixed(1)} m</b><span class="src">${n} found · ${new Date(info.at).toLocaleTimeString("lt-LT")}</span>` +
      `<button class="btn" id="giw_again" title="Pick another spot in the model">Again</button><button class="btn" id="giw_fold" title="Open or close all">Fold</button></div>` + (gisInfoHtml(info) || `<div class="girow"><span class="src">Nothing here.</span></div>`);
    document.getElementById("giw_again").onclick = () => { try { localStorage.setItem(GIS_AGAIN_K(), JSON.stringify({ all: !!info.all, at: Date.now() })); } catch {} };
    document.getElementById("giw_fold").onclick = () => { const ds = box.querySelectorAll("details.gigroup"), open = [...ds].some(d => d.open); ds.forEach(d => d.open = !open); };
  };
  window.addEventListener("storage", e => { if (e.key === GIS_INFO_K()) draw(); });
  draw();
}
function renderGisInfo() {
  const box = $("gis_info"); box.classList.toggle("hidden", !gisInfo); if (!gisInfo) return;
  const html = gisInfo.inWindow ? `<div class="girow"><span class="src">Shown in the GIS info window.</span></div>` : gisInfoHtml(gisInfo);
  box.innerHTML = `<div class="ghd"><b>${gisInfo.all ? "At this spot, all layers" : "At this spot"}</b><span class="src">${gisInfo.x.toFixed(1)}, ${gisInfo.y.toFixed(1)} m</span><button class="btn" id="gis_infoAgain" title="Pick another spot">Again</button><button class="gx" id="gis_infoX" title="Close">×</button></div>` +
    (html || `<div class="girow"><span class="src">Nothing in the visible layers here.</span></div>`);
  $("gis_infoX").onclick = () => { gisInfo = null; renderGisInfo(); };
  $("gis_infoAgain").onclick = () => gisIdentify(!!gisInfo?.all);
}

// everything loaded again from the servers and drawn again
async function gisReload() {
  const GT = Forma.terrain.groundTexture;
  status("GIS: reloading all layers…");
  for (const t of gisTex.values()) { try { await GT.remove({ name: t.name }); } catch {} }
  try { for (const n of JSON.parse(localStorage.getItem(GIS_TEX_KEY) || "[]")) { try { await GT.remove({ name: n }); } catch {} } } catch {}
  gisTex.clear(); gisTexSave(); gisFeat.clear(); gisPrj = null;
  for (const k of Object.keys(gisSvc)) delete gisSvc[k]; for (const k of Object.keys(gisSvcP)) delete gisSvcP[k]; for (const k of Object.keys(gisErr)) delete gisErr[k];
  try { const r = await Forma.extensions.storage.getTextObject({ key: GIS_SRC_KEY, authcontext: await storageCtx("studio") }); gisAdded = r?.data ? JSON.parse(r.data) : gisAdded; } catch {}
  try { const r = await Forma.extensions.storage.getTextObject({ key: GIS_FILES_KEY }); gisFiles = r?.data ? JSON.parse(r.data) : gisFiles; } catch {}
  gisLog("reload", { items: gisAllItems().length, visible: gisVisible().length });
  renderGis(); gisSchedule();
}

// ---------- the panel ----------
let gisCatOpen = false, gisCatQuery = "";
let gisAddOpen = (() => { try { return !!localStorage.getItem("pupa-gis-addopen"); } catch { return false; } })();   // Add: closed unless opened before
const fold = t => String(t || "").normalize("NFD").replace(/[\\u0300-\\u036f]/g, "").toLowerCase();
// layers and groups of every source whose name holds all the words of the search (accents ignored)
function gisCatSearchRows() {
  const words = fold(gisCatQuery).split(/\s+/).filter(Boolean), out = []; let n = 0, loading = 0;
  for (const s of gisSources()) {
    const svc = gisSvc[s.id]; if (!svc?.tree) { if (!svc?.err) loading++; continue; }
    const walk = (nodes, path) => { for (const nd of nodes) {
      if (n >= 150) return;
      const hay = fold([s.name, ...path, nd.name].join(" ")), hit = words.every(w => hay.includes(w)) && words.some(w => fold(nd.name).includes(w));
      const where = [s.name.replace(/^Vilnius: /, ""), ...path].join(" › ");
      if (nd.kids) {
        if (hit) { n++; out.push(`<div class="gl catrow grow"><span class="gln"><span class="gfold">${FOLDER}</span> ${esc(nd.name)} <span class="src">${esc(where)}</span></span><button class="gpick" data-act="pgroup" data-s="${esc(s.id)}" data-g="${esc(nd.id)}" title="Pick this group">${PLUS}</button></div>`); }
        walk(nd.kids, [...path, nd.name]);
      } else if (hit) {
        n++; const k = lkey(s.id, nd.id), got = gisPickedLeaf(k);
        out.push(`<div class="gl catrow catleaf ${got ? "picked" : ""}"><span class="gln" title="${esc(nd.name)}">${esc(nd.name)} <span class="src">${esc(where)}</span></span>` +
          (got ? `<button class="gpick got" data-act="punleaf" data-k="${esc(k)}" title="In my layers: take it out">${MINUS}</button>` : `<button class="gpick" data-act="pleaf" data-k="${esc(k)}" title="Pick this layer">${PLUS}</button>`) + `</div>`);
      }
    } };
    walk(svc.tree, []);
  }
  return `<div class="card grp gsrc gsearch"><div class="ghd"><b>${n ? `${n}${n >= 150 ? "+" : ""} found` : loading ? "Searching…" : "Nothing found"}</b>${loading ? `<span class="src">${loading} source${loading === 1 ? "" : "s"} still loading</span>` : ""}</div>${out.length ? `<div class="gtree">${out.join("")}</div>` : ""}</div>`;
}
const GRIP = `<svg viewBox="0 0 24 24" fill="currentColor"><circle cx="9" cy="6" r="1.6"/><circle cx="15" cy="6" r="1.6"/><circle cx="9" cy="12" r="1.6"/><circle cx="15" cy="12" r="1.6"/><circle cx="9" cy="18" r="1.6"/><circle cx="15" cy="18" r="1.6"/></svg>`;
const PLUS = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M12 6v12M6 12h12"/></svg>`;
const MINUS = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M6 12h12"/></svg>`;
const TICK = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M6 12.5l4 4 8-9"/></svg>`;
const srcShort = sid => (gisSrc(sid)?.name || sid).replace(/^Vilnius: /, "");
function gisLeafKeys(sid, n) { return n.kids ? n.kids.flatMap(c => gisLeafKeys(sid, c)) : [lkey(sid, n.id)]; }
function gisFind(ns, id) { for (const n of ns) { if (n.id === id && n.kids) return n; const f = n.kids && gisFind(n.kids, id); if (f) return f; } }
// sublayers of a picked whole map: eyes, and the looks of each
function gisLeafRows(sid, nodes, depth, out, itemId) {
  const st = SS(sid), grip = (a, v) => itemId ? `<span class="ghand" data-split="${itemId}" data-${a}="${esc(v)}" title="Drag to change the order. The map is then split into its layers.">${GRIP}</span>` : "";
  for (const n of nodes) {
    const pad = `style="padding-left:${8 + depth * 14}px"`;
    if (n.kids) {
      const keys = gisLeafKeys(sid, n), on = keys.filter(k => LS(k).on).length, open = !!st.g[n.id];
      out.push(`<div class="gl grow" ${pad}>${grip("g", n.id)}<button class="eye ${on ? "" : "shut"}" data-act="geye" data-s="${esc(sid)}" data-g="${esc(n.id)}" title="${on ? "Hide all in this group" : "Show all in this group"}">${EYE}</button>` +
        `<span class="gln gtog" data-act="gopen" data-s="${esc(sid)}" data-g="${esc(n.id)}"><span class="chev ${open ? "open" : ""}">›</span> ${esc(n.name)} <span class="src">${on}/${keys.length}</span></span></div>`);
      if (open) gisLeafRows(sid, n.kids, depth + 1, out, itemId);
      continue;
    }
    const k = lkey(sid, n.id), s = LS(k), info = gisSvc[sid].leaves[n.id] || {}, vec = isVec(k), err = gisErr[k], more = vec || (info.vec && info.img && !info.vecOnly);
    out.push(`<div class="gl" ${pad}>${grip("k", k)}<button class="eye ${s.on ? "" : "shut"}" data-act="leye" data-k="${esc(k)}" title="${s.on ? "Hide" : "Show"}">${EYE}</button>` +
      `<span class="gln ${more ? "" : "plain"}" ${more ? `data-act="ldet" data-k="${esc(k)}"` : ""} title="${esc(n.name)}">${esc(n.name)}</span>` +
      (err ? `<span class="gerr" title="${esc(err)}">!</span>` : "") + (s.snap?.length ? `<span class="gsnap" title="Copied into the proposal for snapping">snap</span>` : "") +
      (vec && !byData(s, info.style) ? `<i class="gsw" style="background:${s.col}"></i>` : "") + `</div>`);
    if (gisOpenLeaf === k && more) out.push(`<div class="gdet">${gisLooks(k, info)}</div>`);
  }
}
// looks of one sublayer: map or shapes, colour, width, fill, snapping
function gisLooks(k, info) {
  const s = LS(k), vec = isVec(k), canBoth = info.vec && info.img && !info.vecOnly;
  if (vec && info.style === undefined) gisLeafStyle(k).then(() => renderGis());
  const style = info.style, data = byData(s, style);
  const dot = (act, c, key, col, title) => `<label class="cdot ${act === "cline" ? "ring" : ""} ${col ? "" : "none"}" style="${act === "cline" ? `border-color:${col || "#c7c7cc"}` : `background:${col || "transparent"}`}" title="${title}${col ? "" : " (none in the original)"}"><input type="color" value="${col || "#888888"}" data-act="${act}" data-k="${esc(k)}" data-c="${esc(key)}"></label>`;
  const classes = data ? style.classes.map(x => ({ ...x, ...(s.cls?.[x.key] || {}) })) : [];
  const offArea = info.g !== "L" && info.g !== "P", dir = s.offDir || "out";
  const offRow = info.vec || vec ? `<div class="row"><span class="lbl">Offset <span class="sub">${s.off?.length ? "dashed" + (s.snap?.length || snapBusy(k) ? ", snapped" : "") : ""}</span></span>${offArea ? `<div class="seg mini">${[["out", "Outside", "Lines outside the areas"], ["in", "Inside", "Lines inside the areas"], ["both", "Both", "Lines outside and inside"]].map(([v, t, h]) => `<button class="${dir === v ? "on" : ""}" data-act="offdir" data-v="${v}" data-k="${esc(k)}" title="${h}. Lines are always offset on both sides, points as circles.">${t}</button>`).join("")}</div>` : ""}</div>
