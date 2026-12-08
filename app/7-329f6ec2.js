// ---------- check geometry ----------
// Finds elements that are not closed solids: edges with only one face (open) or more than two (faces meeting badly).
let gcMeshIds = [], gcRes = [], gcPending = null;
const gc = { opt: true, base: false, gen: true };
function badEdges(tri) {
  const ids = new Map(), vid = (x, y, z) => { const k = Math.round(x * 1000) + "," + Math.round(y * 1000) + "," + Math.round(z * 1000); let i = ids.get(k); if (i === undefined) ids.set(k, i = ids.size); return i; };
  const edges = new Map();
  for (let i = 0; i + 8 < tri.length; i += 9) {
    const v = [0, 3, 6].map(o => vid(tri[i + o], tri[i + o + 1], tri[i + o + 2]));
    if (v[0] === v[1] || v[1] === v[2] || v[0] === v[2]) continue;                   // a triangle with no area
    for (let k = 0; k < 3; k++) {
      const a = v[k], b = v[(k + 1) % 3], key = a < b ? a * 4194304 + b : b * 4194304 + a;
      let e = edges.get(key);
      if (!e) edges.set(key, e = { n: 0, p: [tri[i + 3 * k], tri[i + 3 * k + 1], tri[i + 3 * k + 2]], q: [tri[i + 3 * ((k + 1) % 3)], tri[i + 3 * ((k + 1) % 3) + 1], tri[i + 3 * ((k + 1) % 3) + 2]] });
      e.n++;
    }
  }
  const open = [], many = [];
  for (const e of edges.values()) if (e.n === 1) open.push([e.p, e.q]); else if (e.n % 2) many.push([e.p, e.q]);   // an even number = closed solids touching: fine
  return { open, many };
}
// ---------- fix geometry ----------
// Joins points closer than 1 mm, drops faces without area and doubled faces, and closes holes with a flat cap.
// It cannot merge volumes that cross each other.
function repairMesh(tri) {
  const ids = new Map(), V = [];
  const vid = (x, y, z) => { const k = Math.round(x * 1000) + "," + Math.round(y * 1000) + "," + Math.round(z * 1000); let i = ids.get(k); if (i === undefined) { ids.set(k, i = V.length); V.push([x, y, z]); } return i; };
  const F = [], seen = new Set();
  for (let i = 0; i + 8 < tri.length; i += 9) {
    const a = vid(tri[i], tri[i+1], tri[i+2]), b = vid(tri[i+3], tri[i+4], tri[i+5]), c = vid(tri[i+6], tri[i+7], tri[i+8]);
    if (a === b || b === c || a === c) continue;
    const m = Math.min(a, b, c), key = m === a ? a + "," + b + "," + c : m === b ? b + "," + c + "," + a : c + "," + a + "," + b;
    if (seen.has(key)) continue; seen.add(key);
    F.push([a, b, c]);
  }
  const E = 4194304, cnt = new Map();
  for (const f of F) for (let k = 0; k < 3; k++) { const a = f[k], b = f[(k + 1) % 3], u = a < b ? a * E + b : b * E + a; cnt.set(u, (cnt.get(u) || 0) + 1); }
  // edges with one face, turned round: the cap has to run the other way along them
  const next = new Map();
  for (const f of F) for (let k = 0; k < 3; k++) { const a = f[k], b = f[(k + 1) % 3], u = a < b ? a * E + b : b * E + a; if (cnt.get(u) === 1) (next.get(b) || next.set(b, []).get(b)).push(a); }
  let caps = 0;
  for (const start of [...next.keys()]) {
    while (next.get(start)?.length) {
      const loop = [start]; let v = next.get(start).pop(), ok = false;
      for (let guard = 0; guard < 20000; guard++) {
        if (v === start) { ok = true; break; }
        loop.push(v);
        const out = next.get(v); if (!out?.length) break;
        v = out.pop();
      }
      if (!ok || loop.length < 3) continue;
      // flat cap in the best plane through the loop
      const P = loop.map(i => V[i]); let n = [0, 0, 0];
      for (let i = 0; i < P.length; i++) { const p = P[i], q = P[(i + 1) % P.length]; n[0] += (p[1] - q[1]) * (p[2] + q[2]); n[1] += (p[2] - q[2]) * (p[0] + q[0]); n[2] += (p[0] - q[0]) * (p[1] + q[1]); }
      const nl = Math.hypot(...n); if (nl < 1e-9) continue; n = n.map(x => x / nl);
      let u = Math.abs(n[2]) < 0.9 ? [-n[1], n[0], 0] : [0, -n[2], n[1]]; const ul = Math.hypot(...u); u = u.map(x => x / ul);
      const w = [n[1]*u[2] - n[2]*u[1], n[2]*u[0] - n[0]*u[2], n[0]*u[1] - n[1]*u[0]];
      const pts = P.map(p => [p[0]*u[0] + p[1]*u[1] + p[2]*u[2], p[0]*w[0] + p[1]*w[1] + p[2]*w[2]]);
      for (const [a, b, c] of triangulate(pts)) F.push([loop[a], loop[b], loop[c]]);
      caps++;
    }
  }
  const out = new Float32Array(F.length * 9);
  F.forEach((f, i) => { for (let k = 0; k < 3; k++) out.set(V[f[k]], i * 9 + k * 3); });
  return { tri: out, caps };
}
// a model file (binary glTF) from triangles, in Forma's coordinates (metres, Z up)
function glbFromTriangles(tri) {
  const { pos, nor } = faceGeometry([tri]), n = pos.length / 3;
  const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < pos.length; i += 3) for (let k = 0; k < 3; k++) { if (pos[i + k] < mn[k]) mn[k] = pos[i + k]; if (pos[i + k] > mx[k]) mx[k] = pos[i + k]; }
  const json = { asset: { version: "2.0", generator: "PUPA Forma" }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0, NORMAL: 1 }, mode: 4 }] }],
    accessors: [{ bufferView: 0, componentType: 5126, count: n, type: "VEC3", min: mn, max: mx }, { bufferView: 1, componentType: 5126, count: n, type: "VEC3" }],
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: pos.byteLength, target: 34962 }, { buffer: 0, byteOffset: pos.byteLength, byteLength: nor.byteLength, target: 34962 }],
    buffers: [{ byteLength: pos.byteLength + nor.byteLength }] };
  let txt = JSON.stringify(json); while (txt.length % 4) txt += " ";
  const jb = new TextEncoder().encode(txt), binLen = pos.byteLength + nor.byteLength, total = 12 + 8 + jb.length + 8 + binLen;
  const buf = new ArrayBuffer(total), dv = new DataView(buf), u8 = new Uint8Array(buf);
  dv.setUint32(0, 0x46546c67, true); dv.setUint32(4, 2, true); dv.setUint32(8, total, true);
  dv.setUint32(12, jb.length, true); dv.setUint32(16, 0x4e4f534a, true); u8.set(jb, 20);
  const o = 20 + jb.length; dv.setUint32(o, binLen, true); dv.setUint32(o + 4, 0x004e4942, true);
  u8.set(new Uint8Array(pos.buffer, pos.byteOffset, pos.byteLength), o + 8); u8.set(new Uint8Array(nor.buffer, nor.byteOffset, nor.byteLength), o + 8 + pos.byteLength);
  return buf;
}
// adds a repaired copy next to the original; the original is never changed or removed
async function fixGeometry(r) {
  if (!(await Forma.getCanEdit())) throw new Error("you need edit access to this proposal");
  const tri = await triOf(r.path); if (!tri) throw new Error("no geometry");
  const fixed = repairMesh(tri), left = badEdges(fixed.tri);
  const len = es => es.reduce((s, [p, q]) => s + Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]), 0);
  const still = len(left.open) + len(left.many);
  if (still > 0.05) return { ok: false, still };
  // a closed solid has a volume; a sheet closed with its own back has none
  let vol = 0; const T = fixed.tri;
  for (let i = 0; i < T.length; i += 9) vol += (T[i] * (T[i+4] * T[i+8] - T[i+5] * T[i+7]) - T[i+1] * (T[i+3] * T[i+8] - T[i+5] * T[i+6]) + T[i+2] * (T[i+3] * T[i+7] - T[i+4] * T[i+6])) / 6;
  if (Math.abs(vol) < 0.5) return { ok: false, flat: true };
  if (vol < 0) for (let i = 0; i < T.length; i += 9) for (let k = 0; k < 3; k++) { const x = T[i + 3 + k]; T[i + 3 + k] = T[i + 6 + k]; T[i + 6 + k] = x; }   // inside out: turned
  const up = await ask(Forma.integrateElements.uploadFile({ data: glbFromTriangles(fixed.tri) }), 120000);
  const { urn } = await ask(Forma.integrateElements.createElementV2({ properties: { category: r.kind === "generic" ? "generic" : "building", name: r.name + " (fixed)" }, representations: { volumeMesh: { type: "linked", blobId: up.blobId } } }), 60000);
  const { path } = await ask(Forma.elements.add({ urn, name: r.name + " (fixed)" }), 60000);
  return { ok: true, path, caps: fixed.caps };
}
async function clearGeometryCheck() {
  for (const id of gcMeshIds) { try { await Forma.render.remove({ id }); } catch {} }
  gcMeshIds = [];
}
async function checkGeometry() {
  if (!groupsLoaded || (gc.gen && !genSearched)) { groupsLoaded = false; await loadGroups(); }
  await clearGeometryCheck();
  const list = [...(gc.opt ? groups.opt : []), ...(gc.base ? groups.base : []), ...(gc.gen ? groups.gen.filter(p => (gc.opt && genLayer(p) === "opt") || (gc.base && genLayer(p) === "base")) : [])];
  const len = es => es.reduce((s, [p, q]) => s + Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]), 0);
  const open = [], many = []; gcRes = [];
  let done = 0;
  await primeTris(list);
  await pool(list, TRI_POOL, async p => {
    const tri = await triOf(p);
    if (++done % 100 === 0) status(`Checking geometry ${done}/${list.length}…`);
    if (!tri) return;
    const r = badEdges(tri);
    if (!r.open.length && !r.many.length) return;
    for (const e of r.open) open.push(e); for (const e of r.many) many.push(e);
    gcRes.push({ path: p, name: treeInfo?.get(p)?.name || (await nameOf(p, 0).catch(() => "")) || p.split("/").pop(), kind: genInfo.has(p) ? "generic" : p.split("/").length <= 2 ? "proposal" : "base", open: len(r.open), many: len(r.many), box: boxOf(tri) });
    await breathe();
  });
  gcRes.sort((a, b) => b.open + b.many - a.open - a.many);
  for (const [es, col] of [[open, "#ff3b30"], [many, "#ff9500"]]) {
    if (!es.length) continue;
    const bars = barsFromEdges(es, 0.15);
    for (const c of toChunks(bars.pos, bars.nor, col)) gcMeshIds.push(await sendMesh(c));
  }
  renderGeometryCheck(list.length);
  status(gcRes.length ? `${gcRes.length} of ${list.length} elements are not closed.` : `All ${list.length} elements are closed.`);
}
function renderGeometryCheck(total) {
  $("gc_count").textContent = total == null ? "" : `${gcRes.length} of ${total}`;
  const f1 = v => (Math.round(v * 10) / 10).toString().replace(".", ",");
  $("gc_list").innerHTML = total == null ? "" : !gcRes.length ? `<div class="row"><span class="sub">Nothing found: all checked elements are closed.</span></div>` :
    gcRes.slice(0, 100).map((r, i) => `<div class="row hoverable" data-i="${i}"><span class="lbl">${esc(r.name)} <span class="sub">${r.kind}</span>
      <div class="sub">${r.open ? `open edges ${f1(r.open)} m` : ""}${r.open && r.many ? " · " : ""}${r.many ? `uneven edges ${f1(r.many)} m` : ""}</div></span><button class="btn gc-fix" data-i="${i}">${r.fixed ? "Added" : gcPending === i ? "Tap again" : "Fix"}</button><span class="chev">›</span></div>`).join("") +
    (gcRes.length > 100 ? `<div class="row"><span class="sub">+ ${gcRes.length - 100} more</span></div>` : "");
  $("gc_list").querySelectorAll(".gc-fix").forEach(btn => btn.onclick = async e => {
    e.stopPropagation();
    const i = +btn.dataset.i, r = gcRes[i];
    if (r.fixed) return;
    if (gcPending !== i) { gcPending = i; renderGeometryCheck(total); status(`Fix adds a repaired copy of "${r.name}" to the proposal; the original stays. Tap again to add it.`); return; }
    gcPending = null; btn.textContent = "Fixing…";
    try {
      const res = await fixGeometry(r);
      if (res.ok) { r.fixed = true; status(`Added "${r.name} (fixed)" on top of the original (${res.caps} hole${res.caps === 1 ? "" : "s"} closed). Check it, then delete the original in Forma.`); }
      else if (res.flat) status(`"${r.name}" is a surface without volume, not a solid, so it cannot be closed. Nothing was added.`);
      else status(`Could not close "${r.name}": ${f1(res.still)} m of edges stay open after the repair (crossing volumes or faces inside). Nothing was added.`);
    } catch (err) { console.error(err); status("Fix failed: " + (err.message || err)); }
    renderGeometryCheck(total);
  });
  $("gc_list").querySelectorAll(".hoverable").forEach(row => row.onclick = async () => {
    const b = gcRes[+row.dataset.i].box, c = { x: (b[0] + b[3]) / 2, y: (b[1] + b[4]) / 2, z: (b[2] + b[5]) / 2 }, d = Math.max(25, 1.6 * Math.hypot(b[3] - b[0], b[4] - b[1], b[5] - b[2]));
    try { await Forma.camera.move({ position: { x: c.x - d * 0.55, y: c.y - d * 0.55, z: c.z + d * 0.6 }, target: c, transitionTimeMs: 600 }); } catch (e) { status("Could not move the camera: " + e.message); }
  });
}
$("gc_go").onclick = () => { status("Checking geometry…"); checkGeometry().catch(e => { console.error(e); status("Check failed: " + e.message); }); };
$("gc_clear").onclick = async () => { await clearGeometryCheck(); gcRes = []; renderGeometryCheck(null); status("Cleared."); };
for (const k of ["opt", "base", "gen"]) $("gc_" + k).onclick = () => { gc[k] = !gc[k]; $("gc_" + k).classList.toggle("on", gc[k]); };

// ---------- export to OBJ ----------
// One object per element, grouped by layer (g = layer, o = element); one material per colour (.mtl), see-through
// vegetation keeps its opacity. Coordinates in metres, as in Forma. Only what is visible is exported.
const ex = { lines: true, fx: true, terrain: false, up: "y" };
function crc32(bytes) {
  let c, crc = 0xffffffff;
  const tbl = crc32.t ||= Array.from({ length: 256 }, (_, n) => { c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  for (let i = 0; i < bytes.length; i++) crc = tbl[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}
function zipStore(files) {                         // files: [{ name, data: Uint8Array }] -> Blob (no compression)
  const enc = new TextEncoder(), parts = [], central = [];
  let off = 0;
  for (const f of files) {
    const name = enc.encode(f.name), crc = crc32(f.data), h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint32(14, crc, true); h.setUint32(18, f.data.length, true); h.setUint32(22, f.data.length, true); h.setUint16(26, name.length, true);
    parts.push(h.buffer, name, f.data);
    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint32(16, crc, true); c.setUint32(20, f.data.length, true); c.setUint32(24, f.data.length, true); c.setUint16(28, name.length, true); c.setUint32(42, off, true);
    central.push(c.buffer, name);
    off += 30 + name.length + f.data.length;
  }
  const size = central.reduce((a, x) => a + (x.byteLength ?? x.length), 0), e = new DataView(new ArrayBuffer(22));
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, size, true); e.setUint32(16, off, true);
  return new Blob([...parts, ...central, e.buffer], { type: "application/zip" });
}
async function exportObj() {
  if (!groupsLoaded) await loadGroups();
  const obj = ["# PUPA Forma export, " + new Date().toISOString().slice(0, 10), "# units: metres, " + (ex.up === "y" ? "Y up" : "Z up"), "mtllib pupa-forma.mtl"];
  const mats = new Map();                          // material name -> { rgb, d }
  let vCount = 0, objects = 0;
  const safe = s => String(s).replace(/[^\p{L}\p{N}_.-]+/gu, "_").slice(0, 60) || "element";
  const mat = (hex, d = 1) => { const name = "c_" + hex.slice(1) + (d < 1 ? "_" + Math.round(d * 100) : ""); if (!mats.has(name)) mats.set(name, { rgb: hex2rgb(hex), d }); return name; };
  const fmt = v => (Math.round(v * 1000) / 1000).toString();
  const put = (layer, name, tri, hex, d = 1) => {
    if (!tri || tri.length < 9) return;
    obj.push(`g ${safe(layer)}`, `o ${safe(layer)}__${safe(name)}`, `usemtl ${mat(hex, d)}`);
    const n = tri.length - tri.length % 9;
    for (let i = 0; i < n; i += 3) obj.push(ex.up === "y" ? `v ${fmt(tri[i])} ${fmt(tri[i + 2])} ${fmt(-tri[i + 1])}` : `v ${fmt(tri[i])} ${fmt(tri[i + 1])} ${fmt(tri[i + 2])}`);
    for (let i = 0; i < n / 3; i += 3) obj.push(`f ${vCount + i + 1} ${vCount + i + 2} ${vCount + i + 3}`);
    vCount += n / 3; objects++;
  };
  const nameIn = p => treeInfo?.get(p)?.name || p.split("/").pop();
  const titles = { opt: "Proposal buildings", base: "Base buildings", veg: "Vegetation" };
  let done = 0;
  const say = () => { if (++done % 200 === 0) status(`Exporting ${done}…`); };
  // buildings, vegetation and generic models, each in its colour as shown
  for (const k of ["opt", "base", "veg"]) {
    const s = state.g[k];
    if (!s.visible) continue;
    const list = k === "veg" ? groups.vegAll : groups[k];
    const d = k === "veg" ? (s.opacity ?? 1) : 1;
    const colour = p => !state.on || s.mode === "original" ? (k === "veg" ? "#b6c9a6" : "#eeeeee")
      : s.mode === "random" ? colsOf(s)[hashStr(p + "#" + s.seed) % colsOf(s).length] : s.faceCol;
    for (const p of list) { put(titles[k], nameIn(p), await triOf(p), colour(p), d); say(); await breathe(); }
    if (k !== "veg") for (const p of genOf(k).filter(p => !genHidden(p))) {
      const c = genClean.get(p), styled = genStyled(k);
      const gt = styled && c ? c.tri : await triOf(p);
      if (gt) genParts(k, p, gt, styled && c ? c.src : null, styled && c ? c.keep : null).forEach(([hex, part], i) => put(titles[k] + " generic", nameIn(p) + (i ? "_" + i : ""), part, hex || (styled ? (GS(k).own ? GS(k).faceCol : colour(p)) : "#eeeeee")));
      say(); await breathe();
    }
    // lines and outline as thin bars, as drawn
    if (ex.lines && state.on && s.mode !== "original") {
      const g = await geometryOf(k, { lines: s.lines, outline: s.outline });
      for (const l of ["lines", "outline"]) if (s[l] && g[l]?.length) put(titles[k] + " " + l, l, barsFromEdges(g[l], Math.max(0.01, s[l + "W"])).pos, s[l + "Col"]);
    }
    if (ex.lines && genStyled(k) && genGeo[k]) { const e = genStyle(k), gg = genGeo[k];
      for (const l of ["lines", "outline"]) if (e[l] && gg[l]?.length) put(titles[k] + " generic " + l, l, barsFromEdges(gg[l], Math.max(0.01, e[l + "W"])).pos, e[l + "Col"]);
    }
  }
  // windows and balconies
  if (ex.fx && fxOn() && fxCache) for (const it of fxCache.items) {
    const fc = facadeColour(it.k, it.path), nm = nameIn(it.path);
    if (state.fx.win) for (const [fk, w] of it.winsBy) put("Windows", nm + "_" + fk, w, windowColour(fc, facadeShade(it.path, fk)));
    if (state.fx.bal && it.bals.length) put("Balconies", nm, it.bals, fc);
  }
  // terrain, if Forma gives it
  if (ex.terrain) {
    const tp = await Forma.geometry.getPathsByCategory({ category: "terrain" }).catch(() => []);
    for (const p of tp) put("Terrain", nameIn(p), await triOf(p), "#d9dccf");
    if (!tp.length) status("No terrain found; exporting without it.");
  }
  const mtl = ["# PUPA Forma export"];
  for (const [name, m] of mats) mtl.push(`newmtl ${name}`, `Kd ${m.rgb.map(v => v.toFixed(4)).join(" ")}`, `Ka ${m.rgb.map(v => (v * 0.2).toFixed(4)).join(" ")}`, "Ks 0 0 0", `d ${m.d}`, "illum 1", "");
  const enc = new TextEncoder();
  const blob = zipStore([{ name: "pupa-forma.obj", data: enc.encode(obj.join("\n") + "\n") }, { name: "pupa-forma.mtl", data: enc.encode(mtl.join("\n")) }]);
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `PUPA Forma ${new Date().toISOString().slice(0, 10)}.zip`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  status(`Exported ${objects} objects, ${mats.size} colours (${(blob.size / 1048576).toFixed(1)} MB).`);
}
$("ex_head").onclick = () => { $("ex_body").classList.toggle("hidden"); $("ex_chev").classList.toggle("open"); };
for (const k of ["lines", "fx", "terrain"]) $("ex_" + k).onclick = () => { ex[k] = !ex[k]; $("ex_" + k).classList.toggle("on", ex[k]); };
document.querySelectorAll("#ex_up button").forEach(b => b.onclick = () => { ex.up = b.dataset.u; document.querySelectorAll("#ex_up button").forEach(x => x.classList.toggle("on", x === b)); });
$("ex_go").onclick = () => { status("Exporting…"); exportObj().catch(e => { console.error(e); status("Export failed: " + e.message); }); };

// ---------- presets ----------
// Graphics only. PUPA = built-in looks plus looks saved for the whole studio (Forma hub, every project).
// "This project" = looks saved in the Forma project (everyone in the project sees them).
const PRESET_KEY = "pupa-presets-v1";
const veg = { visible: true, mode: "custom", faces: true, faceCol: "#c9dcc0", opacity: 0.7, lines: false, outline: false };
const PUPA_PRESETS = [
  { name: "White with outline", p: { g: {
      opt: { visible: true, mode: "custom", faces: true, faceCol: "#ffffff", lines: true, linesCol: "#c7c7cc", linesW: 0.1, outline: true, outlineCol: "#1c1c1e", outlineW: 0.3 },
      base: { visible: true, mode: "custom", faces: true, faceCol: "#ececf0", lines: false, outline: true, outlineCol: "#8e8e93", outlineW: 0.3 },
      veg } } },
  { name: "Faces only", p: { g: {
      opt: { visible: true, mode: "custom", faces: true, faceCol: "#ffffff", lines: false, outline: false },
      base: { visible: true, mode: "custom", faces: true, faceCol: "#ececf0", lines: false, outline: false },
      veg } } },
  { name: "Pastel buildings", p: { g: {
      opt: { visible: true, mode: "random", palette: "light", lines: true, linesCol: "#aeaeb2", linesW: 0.1, outline: true, outlineCol: "#3a3a3c", outlineW: 0.3 },
      base: { visible: true, mode: "custom", faces: true, faceCol: "#ececf0", lines: false, outline: true, outlineCol: "#aeaeb2", outlineW: 0.3 },
      veg } } },
];
function snapshot() {
  const g = JSON.parse(JSON.stringify(state.g));
  for (const k in g) { delete g[k].open; delete g[k].fnOpen; delete g[k].colOpen; }
  return { g, tol: { ...state.tol }, on: state.on, selectable: state.selectable, sel: { ...state.sel }, ao: { ...state.ao }, fx: JSON.parse(JSON.stringify({ ...state.fx, open: undefined, typesOpen: undefined, moreOpen: undefined, aoOpen: undefined })), gen: JSON.parse(JSON.stringify({ ...state.gen, open: undefined })), genOpt: JSON.parse(JSON.stringify({ ...state.genOpt, open: undefined })),
           cut: { ...state.cut }, above: { ...state.above }, dist: { ...state.dist, open: undefined } };
}
function applyPreset(p, name) {
  for (const k of Object.keys(DEFAULTS)) state.g[k] = { ...JSON.parse(JSON.stringify(DEFAULTS[k])), ...JSON.parse(JSON.stringify(p.g?.[k] || {})), open: state.g[k].open, fnOpen: state.g[k].fnOpen, colOpen: state.g[k].colOpen };
  state.g.veg.treesOnly = false;
  if (p.tol) state.tol = { ...state.tol, ...p.tol };
  if (p.sel) state.sel = { ...state.sel, ...p.sel };
  if (p.ao) state.ao = { ...state.ao, ...p.ao };
  for (const k of ["gen", "genOpt"]) if (p[k]) state[k] = { ...state[k], ...JSON.parse(JSON.stringify(p[k])), open: state[k].open };
  if (genWanted() && !genSearched) groupsLoaded = false;
  if (p.fx) { const { open, typesOpen, moreOpen, aoOpen } = state.fx; state.fx = { ...state.fx, ...JSON.parse(JSON.stringify(p.fx)), open, typesOpen, moreOpen, aoOpen };
    if (Array.isArray(state.fx.types) && state.fx.types.some(x => x.secW == null)) state.fx.types = null; }
  if (p.above) state.above = { ...state.above, ...p.above };
  if (p.cut) state.cut = { ...state.cut, ...p.cut };
  if (p.dist) { const open = state.dist.open; state.dist = { ...state.dist, ...p.dist, open }; }
  if (typeof p.selectable === "boolean") state.selectable = p.selectable;
  state.on = typeof p.on === "boolean" ? p.on : true;
  state.preset = name;
  LAYERS.forEach(l => syncCard(l.key)); syncMaster(); syncTol(); syncSel(); syncAo(); syncAbove(); syncCut(); syncDist();
  if (!state.on) schedule("off", "opt", "base", "veg", "sel", "above", "dist", "cut");
  else schedule("opt", "base", "veg", "sel", "above", "dist", "ao", "fx", "gen");
  renderPresets();
  status(`"${name}" applied.`);
}
let presetStore = { project: [], studio: [] }, overPending = null;
async function storageCtx(scope) { return scope === "studio" ? (await Forma.project.get()).hubId : undefined; }
async function loadPresets(scope) {
  try {
    const res = await Forma.extensions.storage.getTextObject({ key: PRESET_KEY, authcontext: await storageCtx(scope) });
    presetStore[scope] = res?.data ? (JSON.parse(res.data).presets || []) : [];
  } catch (e) { presetStore[scope] = []; console.warn("presets", scope, e); }
}
async function savePresets(scope) {
  const can = scope === "studio" ? await Forma.getCanEditHub() : await Forma.getCanEdit();
  if (!can) throw new Error(scope === "studio" ? "you need edit access to the PUPA hub" : "you need edit access to this project");
  await Forma.extensions.storage.setObject({ key: PRESET_KEY, data: JSON.stringify({ presets: presetStore[scope] }), authcontext: await storageCtx(scope) });
}
function allPresets() {
  const mine = new Set(presetStore.studio.map(p => p.name));
  return [
    ...PUPA_PRESETS.filter(p => !mine.has(p.name)).map(p => ({ ...p, src: "pupa" })),
    ...presetStore.studio.map(p => ({ ...p, src: "studio" })),
    ...presetStore.project.map(p => ({ ...p, src: "project" })),
  ];
}
function renderPresets() {
  const list = allPresets();
  $("pr_chips").innerHTML = list.map((p, i) =>
    `<button data-i="${i}" class="${state.preset === p.name ? "on" : ""}" title="${p.src === "project" ? "This project" : "PUPA"}">${esc(p.name)}${p.src === "project" ? " ·P" : ""}</button>`).join("");
  document.querySelectorAll("#pr_chips button").forEach(b => b.onclick = () => { const p = list[+b.dataset.i]; applyPreset(p.p, p.name); });
  const own = list.filter(p => p.src !== "pupa");
  const builtIn = new Set(PUPA_PRESETS.map(p => p.name));
  $("pr_sub").textContent = own.length ? `${own.length} saved` : "";
  $("pr_list").innerHTML = list.map(p => `
    <div class="row"><span class="lbl">${esc(p.name)} <span class="sub">${p.src === "project" ? "This project" : p.src === "pupa" ? "PUPA, built in" : "PUPA"}${p.saved ? " · " + new Date(p.saved).toLocaleDateString("lt-LT") : ""}</span></span>
      <span class="inline"><button class="btn pr-over" data-src="${p.src}" data-name="${esc(p.name)}">${overPending === p.src + "|" + p.name ? "Tap again" : "Save over"}</button>
      ${p.src === "pupa" ? "" : `<button class="btn pr-del" data-src="${p.src}" data-name="${esc(p.name)}">${builtIn.has(p.name) && p.src === "studio" ? "Back to built in" : "Delete"}</button>`}</span></div>`).join("");
  document.querySelectorAll("#pr_list .pr-over").forEach(b => b.onclick = async () => {
    const scope = b.dataset.src === "pupa" ? "studio" : b.dataset.src, name = b.dataset.name, id = b.dataset.src + "|" + name;
    if (overPending !== id) { overPending = id; renderPresets(); return; }         // second tap saves over
    overPending = null;
    await loadPresets(scope);
    presetStore[scope] = presetStore[scope].filter(p => p.name !== name).concat([{ name, saved: Date.now(), p: snapshot() }]);
    try { await savePresets(scope); state.preset = name; status(`"${name}" saved over with the current look and settings.`); }
    catch (err) { status("Could not save: " + err.message); await loadPresets(scope); }
    renderPresets();
  });
  document.querySelectorAll("#pr_list .pr-del").forEach(b => b.onclick = async () => {
    const scope = b.dataset.src, name = b.dataset.name;
    presetStore[scope] = presetStore[scope].filter(p => p.name !== name);
    try { await savePresets(scope); status(`"${name}" deleted.`); } catch (err) { status("Could not delete: " + err.message); await loadPresets(scope); }
    renderPresets();
  });
}

// ---------- apply queue (debounced, one at a time) ----------
let pending = new Set(), timer = null, busy = false;
function schedule(...keys) {
  keys.forEach(k => pending.add(k));
  clearTimeout(timer);
  timer = setTimeout(flush, 150);
}
let stale = false;        // the model changed while "Update after edits" was off
let sigsFailed = false;
async function flush() {
  if (busy) { timer = setTimeout(flush, 150); return; }
  busy = true;
  let keys = [...pending]; pending.clear();
  rootSeen = null;
  const run = perf.run = { at: new Date().toISOString(), keys: keys.slice(), steps: [], meshes: 0, bytes: 0, sendMs: 0, calls: {} }, t0 = performance.now();
  const step = perfStep;
  try {
    if (keys.includes("start")) await step("clean", () => wipeScene(false));          // leftovers of an earlier panel, after a reload
    if (keys.includes("reset")) { await step("clean", () => wipeScene(true)); forgetGeometry(); stale = false; }
    if (keys.includes("off")) await step("clean", () => wipeScene(false));
    if (keys.includes("edit") || (stale && keys.some(k => k !== "sel"))) { stale = false; keys = keys.concat(await step("changes", modelChanged)); }
    if (!groupsLoaded) await step("groups", () => loadGroups());
    if (!sigs && !sigsFailed) await step("versions", async () => { sigs = await readSigs(lastRootUrn).catch(() => null); sigsFailed = !sigs; showSigMode(); });
    for (const k of ["opt", "base", "veg"]) {
      if (!keys.includes(k)) continue;
      status(`Updating ${LAYERS.find(l => l.key === k)?.title.toLowerCase() || k}…`);
      await step(k, () => applyLayer(k));
    }
    if (keys.some(k => ["gen", "opt", "base", "off"].includes(k)) && (groups.gen.length || layerState.gen_opt?.hidden?.length || layerState.gen_base?.hidden?.length || keys.includes("gen"))) await step("generic", applyGen);
    // soft shadows go back on top after any graphics change, so they always sit over the newest drawing (cached: no new calculation)
    if (keys.includes("fx") || (fxOn() && keys.some(k => ["opt", "base", "off"].includes(k)))) await step("windows", applyFx);
    if (keys.includes("ao") || (state.ao.on && keys.some(k => ["opt", "base", "veg", "off"].includes(k)))) await step("shadows", applyAO);
    if (keys.includes("cut") || (state.cut.on && keys.some(k => ["opt", "base", "off"].includes(k)))) await step("cut", applyCut);
    if (keys.includes("fx") && state.above.on && !keys.includes("above")) keys.push("above");   // balconies changed: recolour them
    if (keys.includes("above")) await step("above", applyAbove);
    if (!state.above.on) status("Up to date.");
    else if (!keys.includes("above")) status(status_above());
    if (keys.includes("dist")) await step("distance", applyDist);
    if (keys.some(k => ["opt", "base", "veg", "sel"].includes(k))) await step("selection", applySel);
    if (keys.includes("start") && !["opt", "base", "veg"].some(layerActive) && !state.above.on && !state.dist.on)
      status(`Connected. ${groups.opt.length} proposal, ${groups.base.length} base buildings, ${groups.vegAll.length} vegetation.`);
  } catch (e) { console.error(e); status("Something went wrong: " + e.message); run.error = String(e?.message || e); }
  run.ms = Math.round(performance.now() - t0); run.sendMs = Math.round(run.sendMs);
  for (const k in run.calls) run.calls[k][1] = Math.round(run.calls[k][1]);
  perf.run = null; perf.log.push(run); if (perf.log.length > 8) perf.log.shift();
  if (run.ms >= 1500 && !$("status").textContent.endsWith("…")) status($("status").textContent.replace(/\s*\(\d+,\d s\)$/, "") + ` (${(run.ms / 1000).toFixed(1).replace(".", ",")} s)`);
  busy = false;
  saveState();
}
const status_above = () => `Up to date. Highlighting floors above ${state.above.floor}.`;

// ---------- controls ----------
function onLayerChange(key, field, value) {
  if (state.preset) { state.preset = null; renderPresets(); }
  const targets = [key];
  const fields = typeof field === "object" ? field : { [field]: value };
  for (const t of targets) { Object.assign(state.g[t], JSON.parse(JSON.stringify(fields))); syncCard(t); }
  field = Object.keys(fields)[0];
  const layers = targets;
  if (!state.on) { saveState(); return; }          // graphics switched off: keep the setting, draw nothing
  schedule(...layers);
  if (field === "mode" || field === "faces" || field === "visible" || field === "edgesOff") schedule("above");
  if ((field === "edgesOff" || field === "formaCol") && fxOn()) schedule("fx");
  if (field === "visible" && state.ao.on) schedule("ao");   // keep highlight on top of new copies
}
