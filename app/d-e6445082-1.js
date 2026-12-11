import { Forma } from "https://esm.sh/forma-embedded-view-sdk/auto";

const $ = id => document.getElementById(id);
const PLAN_VIEW = new URLSearchParams(location.search).get("view") === "plan";   // the landscape plan in its own window: draws nothing in the scene
const f = v => v == null ? "–" : Math.round(v).toLocaleString("lt-LT");
const pct = (a, b) => b ? (100 * a / b).toFixed(1) + "%" : "–";
const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const status = t => { $("status").textContent = t; };
// GIS info in its own window (floating panel): only that view is drawn, nothing else of the panel runs
if (new URLSearchParams(location.search).get("view") === "gisinfo") { gisInfoWindowMain(); await new Promise(() => {}); }
// Site metrics in its own window: shows what the panel computes, nothing else runs
  F.b.base = false;                                              // balconies are for proposal buildings only
const partsOf = key => PARTS.concat(key === "opt" ? ["Fn"] : []);       // the proposal can also be coloured by function
    <div class="ghd"><b id="${key}_name">${title}</b><button class="eye" id="${key}_eye" title="Show or hide">${EYE}</button>${bld ? `<button class="eye" id="${key}_gear" title="Settings">${GEAR}</button>` : ""}</div>
    <div class="tgs">
      ${tg(key + "_tOne", "One colour", key + "_dOne")}${tg(key + "_tMixed", "Mixed", key + "_dMixed")}${key === "opt" ? tg("opt_tFn", "Function", "opt_dFn") : ""}
      <span class="brk"></span>${tg(key + "_tLines", "Lines", key + "_dLines")}${tg(key + "_tOutline", "Outline", key + "_dOutline")}
      ${bld ? tg("e_ao_" + key, "Shadows") + tg("e_win_" + key, "Windows") + (key === "opt" ? tg("e_bal_opt", "Balconies") : "") : ""}
      ${key === "opt" ? `<div class="hidden" id="opt_pFn"><div id="opt_fnList"></div></div>` : ""}
    </div>
    ${key === "veg" ? `<div class="row inl" id="veg_opRow" title="Needs styled faces: sliding it switches One colour on if no faces are styled"><span class="lbl">Transparency</span>
      <div class="slider"><input type="range" id="veg_opacity" min="0" max="0.9" step="0.05"><span class="val" id="veg_opacityVal"></span></div></div>` : ""}
    ${bld ? `<div class="det hidden" id="${key}_set">
      ${key === "base" ? `<div class="row" title="Units of the chosen functions are painted in their colour, over the faces"><span class="lbl">Colour by function</span>${sw("base_fn")}</div>
      <div class="hidden" id="base_fnBody"><div id="base_fnList"></div></div>` : ""}
      <div id="${key}_fxSlot"></div>
    </div>` : ""}
  $(key + "_eye").classList.toggle("shut", !s.visible);      // not "off": that class also blocks clicks
  const isOn = { One: on && s.fill === "one", Mixed: on && s.fill === "mixed", Lines: !!s.lines, Outline: !!s.outline, Fn: !!s.fn };
  if (pop && pop.key === key && (!isOn[pop.part] || !s.visible)) pop = null;         // switched off: its choices close
  const P = pop && pop.key === key ? pop.part : null;
  for (const part of partsOf(key)) {
  if (key === "veg") { const t = 1 - (s.opacity ?? 1); $("veg_opacity").value = t; $("veg_opacityVal").textContent = Math.round(t * 100) + " %"; $("veg_opRow").classList.toggle("faint", !on); }
  if (key === "base") { $("base_fn").checked = !!s.fn; $("base_fnBody").classList.toggle("hidden", !s.fn); }
  if (bld) { $(key + "_set").classList.toggle("hidden", setOpen !== key); $(key + "_gear").classList.toggle("act", setOpen === key); }
  if (key === "opt") {                                             // the colours of the functions that are on
    const f = Object.values(s.fnItems || {}).filter(x => x.on && !x.none).map(x => x.col).slice(0, 6);
    $("opt_dFn").style.background = f.length > 1 ? `conic-gradient(${f.map((x, i) => `${x} ${Math.round(360 * i / f.length)}deg ${Math.round(360 * (i + 1) / f.length)}deg`).join(", ")})` : f[0] || "#c7c7cc";
  }
  const F = state.fx, keys = ["opt", "base"].filter(k => F[k] !== false && state.g[k].visible && (groups[k].length || genOf(k).length));
  paintDot(key);
  if (PLAN_VIEW) return;
  if (key !== "veg") $(key + "_gear").onclick = () => {
  for (const part of partsOf(key)) $(`${key}_d${part}`).onclick = () => {                                  // the colour opens its choices, one at a time
    pop = pop && pop.key === key && pop.part === part ? null : { key, part };
    LAYERS.forEach(l => syncCard(l.key));
    if (pop && part === "Fn") openFn(key);
  };
  if (key === "opt") $("opt_tFn").onclick = () => { const on = !state.g.opt.fn; onLayerChange("opt", "fn", on); if (on) openFn("opt"); };
  if (key === "base") $("base_fn").onchange = e => { onLayerChange("base", "fn", e.target.checked); if (e.target.checked) openFn("base"); };
function placeFx() { (setOpen && setOpen !== "veg" ? $(setOpen + "_fxSlot") : $("fx_home")).appendChild($("fx_l2")); syncFx(); }
$("veg_opacity").onchange = e => {                               // see-through needs styled faces: Forma's own trees cannot be made transparent
  const opacity = Math.round((1 - parseFloat(e.target.value)) * 100) / 100;
  onLayerChange("veg", opacity < 1 && !state.g.veg.facesOn ? { opacity, facesOn: true } : { opacity });
};
  for (const k of ["opt", "base"]) $("e_win_" + k + "W").classList.toggle("on", !!F.w?.[k]);
  $("e_bal_optW").classList.toggle("on", !!F.b?.opt);
  $("fx_tintRow").classList.toggle("hidden", !F.win);
  $("fx_tint").value = F.shade ?? 0.1; $("fx_tintVal").textContent = shadeText(F.shade ?? 0.1);
  $("fx_balRow").classList.toggle("hidden", !F.bal || setOpen === "base");       // balconies are a matter of the proposal only
  $("fx_randRow").classList.toggle("hidden", !F.bal || setOpen === "base"); $("fx_rand").checked = !!F.rand;
  for (const [id, f] of [["e_win_", "w"], ["e_bal_", "b"]]) if ($(id + k)) $(id + k).onclick = () => {
  try { await Forma.render.glb?.cleanup(); } catch {}                // lines left by the pixel-width trial of 2026-12-10, should any still be in the view
  try { ldAfterWipe(); } catch {}                               // landscape entourage was taken away too: drawn again
  try { csAfterWipe(); } catch {}                               // constraint previews too
  try { tpAfterWipe(); } catch {}                               // terrain pad preview too
  try { ldModelChanged(); } catch (e) { console.warn("landscape", e); }
  try { smModelChanged(); } catch (e) { console.warn("site metrics", e); }    // terraces, trees and the plan follow the buildings
  if (PLAN_VIEW) { try { ldPlanEdit(); } catch {} return; }
  editSeq++; memo.drop();                                        // what was read in the last seconds may already be the new model: not kept
  if (e?.rootUrn) lastRootUrn = e.rootUrn;
  if (!state.auto) { stale = true; return; }
  clearTimeout(editTimer);
  editTimer = setTimeout(() => schedule("edit"), 400);
}
// both kinds of change event are listened to (a session may send only one of them); two events for one edit become one redraw (editTimer)
{ let n = 0; const fail = e => { if (++n === 2) console.warn("no model updates", e); };
  (Forma.udm?.subscribe ? Forma.udm.subscribe(onModelEdit, { debouncedPersistedOnly: true }) : Promise.reject(new Error("no udm"))).catch(fail);
  (Forma.proposal?.subscribe ? Forma.proposal.subscribe(onModelEdit, { debouncedPersistedOnly: true }) : Promise.reject(new Error("no proposal events"))).catch(fail); }
  if (p === "tools") try { renderCs(); renderTp(); } catch {}                // the plan needs the card's width
  $("page-gis").classList.toggle("hidden", p !== "gis");
  $("page-analysis").classList.toggle("hidden", p !== "analysis");
  $("page-land").classList.toggle("hidden", p !== "land");
  if (p === "land") { try { renderLand(); } catch {} }      // before the landscape code has started: it draws itself then
  saveState();
}
document.querySelectorAll("#mainSeg button").forEach(b => b.onclick = () => showPage(b.dataset.page));

const KEY = "pupa-forma-v3";   // same key: settings carry over
function saveState() { if (PLAN_VIEW) return; try { ldVegChanged(); } catch {} try { localStorage.setItem(KEY, JSON.stringify(state)); } catch {} }
// =====================================================================
// GIS layers (Tools page): web sources and uploaded files, each with sublayers, drawn on the terrain
// =====================================================================
// The sources are a catalogue. The user picks whole maps or single sublayers into an own list ("My layers"), with own groups,
// and drags them into any order. Every visible picked item is one ground texture (Forma.terrain.groundTexture): a picture of
// the area draped on the terrain. The order of the list sets z (top = on top); opacity is drawn into the picture.
// Web sources must allow access from the panel (CORS). Checked on 2026-12-10 from the live page's address:
// gis.vplanas.lt (Vilnius) and maps.planuojustatau.lt (cadastre) do; geoportal.lt and inspire-geoportal.lt do not.
const GIS_LIBS = { earcut: "https://esm.sh/earcut@3.2.4", proj4: "https://esm.sh/proj4@2.23.0", shp: "https://esm.sh/shpjs@6.2.0", dxf: "https://esm.sh/dxf-parser@1.1.2", kml: "https://esm.sh/@tmcw/togeojson@7.1.4", clipper: "https://esm.sh/clipper-lib@6.4.2" };
const gisLibs = {};
const gisLib = k => gisLibs[k] ||= import(GIS_LIBS[k]).then(m => k === "kml" ? m : (m.default ?? m));
const GIS_STATE_KEY = () => "pupa-gis-v1:" + Forma.getProjectId();
const GIS_SRC_KEY = "pupa-gis-sources-v1";      // added web sources (whole studio, or this project)
const GIS_FILES_KEY = "pupa-gis-files-v1";      // list of uploaded files (this project)
const GIS_FILE_KEY = id => "pupa-gis-file-" + id;
const GIS_PRESET_KEY = "pupa-gis-presets-v1";   // saved views (this project, or whole studio)
const GIS_TEX_KEY = "pupa-gis-tex";             // names of the textures on the terrain, to clean up after a reload
const LKS94 = "+proj=tmerc +lat_0=0 +lon_0=24 +k=0.9998 +x_0=500000 +y_0=0 +ellps=GRS80 +towgs84=0,0,0,0,0,0,0 +units=m +no_defs";
const GIS_COLS = ["#ff3b30", "#ff9500", "#ffcc00", "#34c759", "#007aff", "#5e5ce6", "#1c1c1e"];
const VP = "https://gis.vplanas.lt/arcgis/rest/services/";
const VNO = "Vilniaus miesto savivaldybė, gis.vplanas.lt";
const GIS_BUILTIN = [
  { id: "kad", name: "Kadastro sklypai", kind: "arcgis", url: "https://maps.planuojustatau.lt/arcgis/rest/services/map/sklypai/MapServer", credit: "Registrų centras, atviri duomenys; paslauga maps.planuojustatau.lt" },
  { id: "osm", name: "OpenStreetMap", kind: "osm", credit: "© OpenStreetMap contributors" },
  { id: "vno_bp", name: "Vilnius: bendrasis planas 2021", kind: "arcgis", url: VP + "Interaktyvus_zemelapis2/Bendrasis_planas_2021_public/MapServer", credit: VNO },
  { id: "vno_ps", name: "Vilnius: planavimas ir statyba", kind: "arcgis", url: VP + "Interaktyvus_zemelapis2/Planavimas_ir_statyba_public/MapServer", credit: VNO },
  { id: "vno_kp", name: "Vilnius: kultūros paveldas", kind: "arcgis", url: VP + "Interaktyvus_zemelapis2/Kulturos_paveldas_public/MapServer", credit: VNO },
  { id: "vno_zv", name: "Vilnius: žaliasis Vilnius", kind: "arcgis", url: VP + "Interaktyvus_zemelapis2/Zaliasis_Vilnius_public/MapServer", credit: VNO },
  { id: "vno_tr", name: "Vilnius: transportas", kind: "arcgis", url: VP + "Interaktyvus_zemelapis2/Transportas_public/MapServer", credit: VNO },
  { id: "vno_orto", name: "Vilnius: ortofoto 2024", kind: "arcgis", raster: true, url: VP + "Baziniai_zemelapiai/ORTO_2024_LKS/MapServer", credit: VNO },
  { id: "vno_base", name: "Vilnius: bazinis žemėlapis", kind: "arcgis", url: VP + "Baziniai_zemelapiai/Vilnius_basemap_LKS_su_rajonu/MapServer", credit: VNO },
];
const OSM_LAYERS = [
  { id: "map", name: "Map", raster: true },
  { id: "bld", name: "Buildings", g: "A", col: "#8e8e93", q: 'way["building"];relation["building"]["type"="multipolygon"];' },
  { id: "road", name: "Roads", g: "L", col: "#636366", q: 'way["highway"];' },
  { id: "green", name: "Green areas", g: "A", col: "#34c759", q: 'way["leisure"~"^(park|garden|playground|pitch)$"];way["landuse"~"^(grass|forest|meadow|recreation_ground|village_green|allotments)$"];way["natural"~"^(wood|scrub|grassland)$"];relation["leisure"="park"];relation["landuse"~"^(grass|forest|meadow)$"];relation["natural"="wood"];' },
  { id: "water", name: "Water", g: "A", col: "#5ac8fa", q: 'way["natural"="water"];relation["natural"="water"];way["waterway"~"^(river|stream|canal)$"];' },
  { id: "rail", name: "Railways", g: "L", col: "#3a3a3c", q: 'way["railway"~"^(rail|tram|light_rail|subway)$"];' },
];
const OVERPASS = ["https://overpass-api.de/api/interpreter", "https://overpass.private.coffee/api/interpreter", "https://maps.mail.ru/osm/tools/overpass/api/interpreter"];

let gis = { my: [], src: {}, area: "terrain" };   // my: picked items (this project, this browser); src: per source the looks of its sublayers
// item: { id, t: "map" | "leaf" | "group", s (map), k (leaf), name (group), kids (group), on, op, open }
let gisAdded = [], gisFiles = [];                   // added web sources, uploaded files
const gisSvc = {};                                  // source id -> { tree, leaves, maxW, maxH, err, loading }
const gisFeat = new Map();                          // leaf key + area -> features (local metres)
const gisFileData = new Map();                      // file id -> { layers: { id: feats } } (coordinates as in the file)
const gisTex = new Map();                           // item id -> { name, sig, z, areaSig }
const gisErr = {};                                  // item id or leaf key -> error text
let gisAskRm = null, gisMpp = 0, gisPrj = null, gisOpenLeaf = null, gisPr = { project: [], studio: [] }, gisPrOpen = false, gisRemove = null, gisDragging = false, gisRename = null;

const gisSources = () => [...GIS_BUILTIN, ...gisAdded, ...gisFiles.map(f => ({ ...f, kind: "file" }))];
const gisSrc = id => gisSources().find(s => s.id === id);
const lkey = (s, l) => s + "|" + l;
const lsplit = k => { const i = k.indexOf("|"); return [k.slice(0, i), k.slice(i + 1)]; };
const gisHash = s => { let h = 5381; for (let i = 0; i < s.length; i++) h = (h * 33 + s.charCodeAt(i)) >>> 0; return h.toString(36); };
let gisSeq = 0;
const gisNewId = () => "i" + Date.now().toString(36) + (gisSeq++).toString(36);
// DEV only: GIS events go to debug/gis.json through the test server, to see what happens in real Forma
const GIS_DEV = typeof location !== "undefined" && location.hostname === "localhost";   // the DEV test server (tests run on 127.0.0.1)
const gisHist = [];
function gisLog(kind, data) {
  if (!GIS_DEV) return;
  gisHist.push({ t: new Date().toISOString().slice(11, 19), kind, data }); if (gisHist.length > 120) gisHist.shift();
  clearTimeout(gisLog.t); gisLog.t = setTimeout(() => fetch("/__dump?name=gis", { method: "POST", body: JSON.stringify({ project: Forma.getProjectId(), history: gisHist }) }).catch(() => {}), 500);
}
// kept in the browser, and in the Forma project (so a closed and reopened panel, or another browser, finds the same layers)
const GIS_PSTATE_KEY = "pupa-gis-state-v1", GIS_LAST_KEY = "pupa-gis-last";
let gisPSaveTimer = null;
function gisSave() {
  try { const j = JSON.stringify(gis); localStorage.setItem(GIS_STATE_KEY(), j); localStorage.setItem(GIS_LAST_KEY, j); } catch {}
  clearTimeout(gisPSaveTimer);
  gisPSaveTimer = setTimeout(async () => { try { if (await Forma.getCanEdit()) await Forma.extensions.storage.setObject({ key: GIS_PSTATE_KEY, data: JSON.stringify(gis) }); } catch (e) { gisLog("save-project", String(e?.message || e)); } }, 2000);
}
function gisLoadState(text) {
  try {
    const s = JSON.parse(text ?? localStorage.getItem(GIS_STATE_KEY()) ?? "null"); if (!s || typeof s !== "object") return false;
    if (Array.isArray(s.my)) gis = { my: s.my, src: s.src || {}, area: s.area || "terrain", off: !!s.off };
    else if (Array.isArray(s.order)) gis = { my: s.order.filter(id => s.src?.[id]?.on).map(id => ({ id: gisNewId(), t: "map", s: id, on: true, op: s.src[id].op ?? 1 })), src: s.src || {}, area: s.area || "terrain" };   // earlier test build: maps that were on become picked maps
    else gis = { my: [], src: {}, area: s.area || "terrain" };
    return true;
  } catch { return false; }
}
// looks of a source's sublayers; a sublayer of a picked whole map is on until switched off
const SS = id => gis.src[id] ||= { open: false, l: {}, g: {} };
function LS(k) {
  const [s, l] = lsplit(k), st = SS(s);
  if (!st.l[l]) {
    const leaf = gisSvc[s]?.leaves?.[l], n = Object.keys(st.l).length;
    st.l[l] = { on: true, op: 1, col: leaf?.col || GIS_COLS[n % GIS_COLS.length], w: 0.3, fill: true, mode: leaf?.vecOnly || gisSrc(s)?.kind === "file" || (gisSrc(s)?.kind === "osm" && l !== "map") ? "vec" : "img" };
  }
  return st.l[l];
}
// the own list
function gisFindItem(id, list = gis.my, parent = null) {
  for (let i = 0; i < list.length; i++) { const it = list[i]; if (it.id === id) return { item: it, list, idx: i, parent }; if (it.kids) { const f = gisFindItem(id, it.kids, it); if (f) return f; } }
  return null;
}
const gisAllItems = (list = gis.my) => list.flatMap(it => [it, ...(it.kids ? gisAllItems(it.kids) : [])]);
const gisContains = (it, id) => !!it.kids?.some(k => k.id === id || gisContains(k, id));
const itemSrc = it => it.t === "map" ? it.s : it.t === "leaf" ? lsplit(it.k)[0] : null;
// what is drawn, top first: picked maps and sublayers that are on, in groups that are on
function gisVisible(list = gis.my, op = 1, out = []) {
  for (const it of list) {
    if (it.on === false || (itemSrc(it) && !gisSrc(itemSrc(it)))) continue;
    const o = op * (it.op ?? 1);
    if (it.t === "group") gisVisible(it.kids || [], o, out); else out.push({ it, op: o });
  }
  return out;
}
const gisPickedLeaf = k => gisAllItems().some(it => it.t === "leaf" && it.k === k);
const gisPickedMap = sid => gisAllItems().some(it => it.t === "map" && it.s === sid);
function gisAddItems(items) { gis.my.unshift(...items); renderGis(); gisSchedule(); }

// ---------- project, area and coordinates ----------
async function gisProject() {
  if (!gisPrj) { const p = await Forma.project.get(); gisPrj = { srid: p.srid, ref: p.refPoint || [0, 0], def: p.projString || (p.srid === 3346 ? LKS94 : "EPSG:" + p.srid) }; }
  return gisPrj;
}
// the area drawn: the terrain (at most 4 km a side) or a square around the project's reference point
async function gisArea() {
  const prj = await gisProject();
  let cx = 0, cy = 0, w = +gis.area || 0, h = w;
  if (!w) {
    const bb = await Forma.terrain.getBbox();
    cx = (bb.min.x + bb.max.x) / 2; cy = (bb.min.y + bb.max.y) / 2;
    w = Math.min(4000, bb.max.x - bb.min.x); h = Math.min(4000, bb.max.y - bb.min.y);
  }
  const mpp = Math.max(0.2, Math.max(w, h) / 4096); gisMpp = mpp; const W = Math.max(1, Math.round(w / mpp)), H = Math.max(1, Math.round(h / mpp));
  w = W * mpp; h = H * mpp;
  return { cx, cy, w, h, x0: cx - w / 2, x1: cx + w / 2, y0: cy - h / 2, y1: cy + h / 2, mpp, W, H, prj, sig: [cx, cy, w, h].map(v => v.toFixed(1)).join(",") };
}
const crsDef = c => c === "EPSG:3346" ? LKS94 : c === "EPSG:4326" ? "WGS84" : c;
// a function from coordinates in `crs` to local metres (project reference point = 0, 0)
async function gisToLocal(crs, prj) {
  const [rx, ry] = prj.ref;
  if (crs === "local") return ([x, y]) => [x, y];
  if (crs === "project" || crs === "EPSG:" + prj.srid) return ([x, y]) => [x - rx, y - ry];
  const proj4 = await gisLib("proj4"), t = proj4(crsDef(crs), prj.def);
  return p => { const q = t.forward([p[0], p[1]]); return [q[0] - rx, q[1] - ry]; };
}
async function gisFromLocal(crs, prj) {
  const [rx, ry] = prj.ref;
  if (crs === "project" || crs === "EPSG:" + prj.srid) return ([x, y]) => [x + rx, y + ry];
  const proj4 = await gisLib("proj4"), t = proj4(prj.def, crsDef(crs));
  return ([x, y]) => t.forward([x + rx, y + ry]);
}
// coordinates in a file: degrees, LKS94 or small local numbers
function gisDetectCrs(pts) {
  if (!pts.length) return "project";
  const all = f => pts.every(f);
  if (all(([x, y]) => Math.abs(x) <= 180 && Math.abs(y) <= 90)) return "EPSG:4326";
  if (all(([x, y]) => x > 100000 && x < 900000 && y > 5700000 && y < 6500000)) return "EPSG:3346";
  if (all(([x, y]) => Math.abs(x) < 100000 && Math.abs(y) < 100000)) return "local";
  return "project";
}

// ---------- features: { g: "A", r: [[x, y, x, y, ...], ...] } area, { g: "L", p: [...] } line, { g: "P", p: [x, y] } point ----------
// pick: properties -> what a feature keeps (v), for colouring by data
function gjToFeats(gj, out = [], v, pick) {
  if (!gj) return out;
  if (gj.type === "FeatureCollection") { for (const f of gj.features || []) gjToFeats(f, out, undefined, pick); return out; }
  if (gj.type === "Feature") return gjToFeats(gj.geometry, out, pick ? pick(gj.properties || {}) : undefined, pick);
  const flat = cs => cs.flatMap(c => [c[0], c[1]]);
  const c = gj.coordinates, add = o => { if (v) o.v = v; out.push(o); };
  switch (gj.type) {
    case "Point": add({ g: "P", p: [c[0], c[1]] }); break;
    case "MultiPoint": for (const q of c) add({ g: "P", p: [q[0], q[1]] }); break;
    case "LineString": add({ g: "L", p: flat(c) }); break;
    case "MultiLineString": for (const l of c) add({ g: "L", p: flat(l) }); break;
    case "Polygon": add({ g: "A", r: c.map(flat) }); break;
    case "MultiPolygon": for (const pg of c) add({ g: "A", r: pg.map(flat) }); break;
    case "GeometryCollection": for (const g of gj.geometries || []) gjToFeats(g, out, v); break;
  }
  return out;
}
// colours written in GeoJSON or KML (simplestyle: fill, stroke, fill-opacity)
const pickAll = p => { const o = {}; for (const k in p) if (p[k] != null && p[k] !== "" && typeof p[k] !== "object") o[k] = p[k]; return Object.keys(o).length ? o : undefined; };
function mapFeats(feats, f) {
  const m = a => { const o = new Array(a.length); for (let i = 0; i < a.length; i += 2) { const q = f([a[i], a[i + 1]]); o[i] = q[0]; o[i + 1] = q[1]; } return o; };
  return feats.map(x => { const o = x.g === "A" ? { g: "A", r: x.r.map(m) } : { g: x.g, p: m(x.p) }; if (x.v) o.v = x.v; return o; });
}
const featPts = (feats, n = 200) => { const out = []; for (const f of feats) { const a = f.g === "A" ? f.r[0] : f.p; if (a?.length) out.push([a[0], a[1]]); if (out.length >= n) break; } return out; };
function featsInArea(feats, a) {
  return feats.filter(f => { const arr = f.g === "A" ? f.r[0] : f.p; let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let i = 0; i < arr.length; i += 2) { x0 = Math.min(x0, arr[i]); x1 = Math.max(x1, arr[i]); y0 = Math.min(y0, arr[i + 1]); y1 = Math.max(y1, arr[i + 1]); }
    return x1 >= a.x0 && x0 <= a.x1 && y1 >= a.y0 && y0 <= a.y1; });
}

// ---------- sources: what sublayers they have ----------
async function gisJson(url) {
  let r;
  try { r = await fetch(url); } catch { throw new Error("no access (the server may not allow Forma to read it)"); }
  if (!r.ok) throw new Error("server answered " + r.status);
  const j = await r.json();
  if (j.error) throw new Error(j.error.message || "server error");
  return j;
}
const gisSvcP = {};
function gisLoadSvc(id) {
  if (gisSvc[id]?.tree) return Promise.resolve();
  if (gisSvcP[id] && gisSvc[id]?.loading) return gisSvcP[id];
  return gisSvcP[id] = gisLoadSvc1(id);
}
async function gisLoadSvc1(id) {
  const s = gisSrc(id); if (!s) return;
  gisSvc[id] = { loading: true };
  try {
    let svc;
    if (s.kind === "osm") svc = { tree: OSM_LAYERS.map(l => ({ id: l.id, name: l.name })), leaves: Object.fromEntries(OSM_LAYERS.map(l => [l.id, { name: l.name, raster: !!l.raster, vec: !l.raster, vecOnly: !l.raster, img: !!l.raster, g: l.g, col: l.col }])) };
    else if (s.kind === "file") svc = { tree: s.layers.map(l => ({ id: l.id, name: l.name })), leaves: Object.fromEntries(s.layers.map((l, i) => [l.id, { name: l.name, vec: true, vecOnly: true, g: l.g, col: GIS_COLS[i % GIS_COLS.length] }])) };
    else if (s.kind === "wms") svc = await gisWmsCaps(s);
    else {
      const j = await gisJson(s.url + "?f=json");
      const feature = /FeatureServer/i.test(s.url);
      if (s.raster) svc = { tree: [{ id: "all", name: "Ortofoto" }], leaves: { all: { name: "Ortofoto", raster: true, img: true } } };
      else {
        const byId = {}, leaves = {};
        for (const l of j.layers || []) byId[l.id] = { id: String(l.id), name: l.name, kids: (l.subLayerIds || []).map(String), parent: l.parentLayerId ?? -1, min: l.minScale || 0, max: l.maxScale || 0, g: /Polygon/.test(l.geometryType || "") ? "A" : /Polyline/.test(l.geometryType || "") ? "L" : /Point/.test(l.geometryType || "") ? "P" : null };
        const build = l => l.kids.length ? { id: l.id, name: l.name, kids: l.kids.map(k => byId[k]).filter(Boolean).map(build) } : (leaves[l.id] = { name: l.name, img: !feature, vec: true, vecOnly: feature, g: l.g, min: l.min, max: l.max }, { id: l.id, name: l.name });
        svc = { tree: Object.values(byId).filter(l => l.parent === -1 || l.parent == null).map(build), leaves };
      }
      svc.maxW = j.maxImageWidth || 2048; svc.maxH = j.maxImageHeight || 2048;
      if (!s.name) s.name = j.documentInfo?.Title || j.mapName || s.url;
    }
    gisSvc[id] = svc;
  } catch (e) { gisSvc[id] = { err: e.message }; }
  renderGis();
}
async function gisWmsCaps(s) {
  let r; try { r = await fetch(s.url + (s.url.includes("?") ? "&" : "?") + "service=WMS&request=GetCapabilities&version=1.1.1"); } catch { throw new Error("no access (the server does not allow Forma to read it)"); }
  const x = new DOMParser().parseFromString(await r.text(), "text/xml"), leaves = {};
  const kid = (el, tag) => [...el.children].filter(c => c.localName === tag);
  const txt = (el, tag) => kid(el, tag)[0]?.textContent?.trim() || "";
  let n = 0;
  const walk = el => {
    const name = txt(el, "Name"), title = txt(el, "Title") || name, kids = kid(el, "Layer").map(walk).filter(Boolean);
    const crs = [...kid(el, "SRS"), ...kid(el, "CRS")].map(c => c.textContent.trim());
    if (kids.length) return { id: "g" + (n++), name: title, kids, crs };
    if (!name) return null;
    leaves[name] = { name: title, img: true, raster: true };
    return { id: name, name: title, crs };
  };
  const cap = [...x.getElementsByTagName("Capability")][0]; if (!cap) throw new Error("not a WMS service");
  const top = kid(cap, "Layer").map(walk).filter(Boolean);
  const crs = new Set(); [...x.getElementsByTagName("SRS"), ...x.getElementsByTagName("CRS")].forEach(c => c.textContent.split(/\s+/).forEach(v => v && crs.add(v.toUpperCase())));
  return { tree: top.length === 1 && top[0].kids ? top[0].kids : top, leaves, crs: [...crs] };
}
const leafInfo = k => { const [s, l] = lsplit(k); return gisSvc[s]?.leaves?.[l]; };
const leafName = k => { const [s] = lsplit(k); return (gisSrc(s)?.name || s) + " · " + (leafInfo(k)?.name || lsplit(k)[1]); };
const isVec = k => { const i = leafInfo(k); return !!i && (i.vecOnly || (i.vec && LS(k).mode === "vec")); };

// ---------- getting features ----------
async function gisFeatures(k, area) {
  const ck = k + "@" + area.sig + (gisSrc(lsplit(k)[0])?.kind === "file" ? "@" + (SS(lsplit(k)[0]).crs || "") : "");
  if (gisFeat.has(ck)) return gisFeat.get(ck);
  const [s, l] = lsplit(k), src = gisSrc(s); let feats;
  if (src.kind === "file") {
    const d = await gisLoadFile(s), raw = d.layers[l] || [];
    const crs = SS(s).crs || src.crs || "project";
    feats = mapFeats(raw, await gisToLocal(crs, area.prj));
  } else if (src.kind === "osm") feats = await gisOverpass(OSM_LAYERS.find(x => x.id === l), area);
  else feats = await gisArcQuery(src, l, area, (await gisLeafStyle(k))?.fields || []);
  for (const key of [...gisFeat.keys()]) if (key.startsWith(k + "@")) gisFeat.delete(key);
  gisFeat.set(ck, feats);
  return feats;
}
// Checked 2026-12-11 on the Vilnius services: about half of the BP layers fail with an empty field list ("Failed to execute query"),
// all work with outFields=*; a few fail as GeoJSON but work as Esri JSON; some do not take resultOffset ("Pagination is not supported").
async function gisArcQuery(src, l, area, fields) {
  const { srid, ref } = area.prj, env = [area.x0 + ref[0], area.y0 + ref[1], area.x1 + ref[0], area.y1 + ref[1]].map(v => v.toFixed(2)).join(",");
  // the renderer's fields, found whatever their case in the answer
  const pick = fields.length ? p => { const low = {}; for (const k in p) low[k.toLowerCase()] = p[k]; return Object.fromEntries(fields.map(f => [f, p[f] ?? low[f.toLowerCase()]])); } : null;
  const out = []; let off = 0, fmt = "geojson";
  for (let page = 0; page < 15; page++) {
    const u = f => `${src.url}/${l}/query?where=1%3D1&geometry=${env}&geometryType=esriGeometryEnvelope&inSR=${srid}&spatialRel=esriSpatialRelIntersects&outFields=*&returnGeometry=true&outSR=${srid}${off ? "&resultOffset=" + off : ""}&f=${f}`;
    let j;
    try { j = await gisJson(u(fmt)); }
    catch (e) { if (fmt !== "geojson") throw e; fmt = "json"; j = await gisJson(u(fmt)); }
    const n = (j.features || []).length;
    if (fmt === "json") for (const f of j.features || []) gjToFeats(esriToGj(f), out, undefined, pick);
    else gjToFeats(j, out, undefined, pick);
    if (!(j.exceededTransferLimit || j.properties?.exceededTransferLimit) || !n) break;
    off += n;
    status(`GIS: ${out.length} features…`);
  }
  return mapFeats(out, ([x, y]) => [x - ref[0], y - ref[1]]);
}
// an Esri JSON feature as GeoJSON (rings are kept together: holes are drawn even-odd)
function esriToGj(f) {
  const g = f.geometry || {};
  const geometry = g.rings ? { type: "Polygon", coordinates: g.rings } : g.paths ? { type: "MultiLineString", coordinates: g.paths }
    : g.points ? { type: "MultiPoint", coordinates: g.points } : g.x != null ? { type: "Point", coordinates: [g.x, g.y] } : null;
  return { type: "Feature", properties: f.attributes || {}, geometry };
}
async function gisOverpass(L, area) {
  const toW = await gisFromLocal("EPSG:4326", area.prj);
  const c = [[area.x0, area.y0], [area.x1, area.y0], [area.x0, area.y1], [area.x1, area.y1]].map(toW);
  const s = Math.min(...c.map(p => p[1])), w = Math.min(...c.map(p => p[0])), n = Math.max(...c.map(p => p[1])), e = Math.max(...c.map(p => p[0]));
  const q = `[out:json][timeout:60][bbox:${s.toFixed(6)},${w.toFixed(6)},${n.toFixed(6)},${e.toFixed(6)}];(${L.q});out geom;`;
  let j = null, last = "";
  for (const u of OVERPASS) {
    try { const r = await fetch(u + "?data=" + encodeURIComponent(q)); if (r.ok) { j = await r.json(); break; } last = "server busy (" + r.status + ")"; } catch (e) { last = "no access"; }
  }
  if (!j) throw new Error("OpenStreetMap: " + last + ", try again later");
  const feats = [], ring = g => g.flatMap(p => [p.lon, p.lat]);
  for (const el of j.elements || []) {
    if (el.type === "way" && el.geometry?.length > 1) {
      const a = ring(el.geometry), closed = a.length > 4 && a[0] === a[a.length - 2] && a[1] === a[a.length - 1];
      const o = L.g === "A" && closed && !el.tags?.waterway ? { g: "A", r: [a] } : { g: "L", p: a }; if (el.tags) o.v = el.tags; feats.push(o);
    } else if (el.type === "relation") {
      for (const m of el.members || []) if (m.role === "outer" && m.geometry?.length > 2) { const a = ring(m.geometry), o = a[0] === a[a.length - 2] && a[1] === a[a.length - 1] ? { g: "A", r: [a] } : { g: "L", p: a }; if (el.tags) o.v = el.tags; feats.push(o); }
    }
  }
  return mapFeats(feats, await gisToLocal("EPSG:4326", area.prj));
}

// ---------- drawing a sublayer into a picture of the area ----------
function gisCanvas(W, H) { const c = document.createElement("canvas"); c.width = W; c.height = H; return c; }
// ---------- colours by data: the original layer's style (ArcGIS renderer, or colours written in the file) ----------
const rgbHex = c => "#" + c.slice(0, 3).map(v => (v | 0).toString(16).padStart(2, "0")).join("");
function symStyle(sym) {
  if (!sym) return { fill: "#8e8e93", fa: 0.6, line: "#636366" };
  const t = sym.type, o = sym.outline;
  if (t === "esriSFS") return { fill: sym.color && sym.style !== "esriSFSNull" ? rgbHex(sym.color) : null, fa: sym.color ? +(sym.color[3] / 255).toFixed(2) : 1, line: o?.color && o.style !== "esriSLSNull" && o.width > 0 ? rgbHex(o.color) : null };
  if (t === "esriSLS") return { fill: null, fa: 1, line: sym.color && sym.style !== "esriSLSNull" ? rgbHex(sym.color) : null };
  if (t === "esriSMS") return { fill: sym.color ? rgbHex(sym.color) : null, fa: sym.color ? +(sym.color[3] / 255).toFixed(2) : 1, line: o?.color ? rgbHex(o.color) : null };
  return { fill: "#8e8e93", fa: 0.6, line: "#636366" };   // picture symbols: plain grey
}
function rendererStyle(r) {
  if (!r) return null;
  const def = r.defaultSymbol ? [{ key: "*", label: r.defaultLabel || "Other", ...symStyle(r.defaultSymbol) }] : [];
  if (r.type === "simple") return { by: "simple", fields: [], classes: [{ key: "all", label: r.label || "All", ...symStyle(r.symbol) }] };
  if (r.type === "uniqueValue") return { by: "unique", fields: [r.field1, r.field2, r.field3].filter(Boolean), delim: r.fieldDelimiter || ",",
    classes: [...(r.uniqueValueInfos || []).map(u => ({ key: String(u.value), label: u.label || String(u.value), ...symStyle(u.symbol) })), ...def] };
  if (r.type === "classBreaks") return { by: "breaks", fields: [r.field],
    classes: [...(r.classBreakInfos || []).map((b, i) => ({ key: "b" + i, max: b.classMaxValue, label: b.label || "≤ " + b.classMaxValue, ...symStyle(b.symbol) })), ...def] };
  return null;
}
function ownStyle(feats) {
  const m = new Map();
  for (const f of feats) { const v = f.v; if (!v || (!v.fill && !v.stroke)) continue; const key = (v.stroke || "") + "|" + (v.fill || "");
    if (!m.has(key)) m.set(key, { key, label: [v.fill && "fill " + v.fill, v.stroke && "line " + v.stroke].filter(Boolean).join(", "), fill: v.fill || null, fa: v["fill-opacity"] != null ? +v["fill-opacity"] : 0.35, line: v.stroke || null }); }
  return m.size ? { by: "own", fields: [], classes: [...m.values()] } : null;
}
function classOf(style, v) {
  const dflt = () => style.classes.findIndex(c => c.key === "*");
  if (style.by === "simple") return 0;
  if (style.by === "own") return style.classes.findIndex(c => c.key === (v?.stroke || "") + "|" + (v?.fill || ""));
  if (style.by === "unique") { const key = style.fields.map(f => v?.[f] ?? "").join(style.delim), i = style.classes.findIndex(c => c.key === key); return i >= 0 ? i : dflt(); }
  if (style.by === "breaks") { const x = +v?.[style.fields[0]]; if (v?.[style.fields[0]] == null || !isFinite(x)) return dflt(); const i = style.classes.findIndex(c => c.max != null && x <= c.max); return i >= 0 ? i : dflt(); }
  return -1;
}
// the style of a sublayer, loaded once: ArcGIS layer description, or the colours in an uploaded file; null when there is none
async function gisLeafStyle(k) {
  const [sid, l] = lsplit(k), info = leafInfo(k), src = gisSrc(sid);
  if (!info) return null;
  if (info.style !== undefined) return info.style;
  try {
    if (src.kind === "arcgis") { const j = await gisJson(`${src.url}/${l}?f=json`); info.style = rendererStyle(j.drawingInfo?.renderer);
      info.alias = Object.fromEntries((j.fields || []).map(f => [f.name, f.alias || f.name])); info.disp = j.displayField || ""; }
    else if (src.kind === "file") info.style = ownStyle((await gisLoadFile(sid)).layers[l] || []);
    else info.style = null;
  } catch { info.style = null; }
  return info.style;
}
const byData = (st, style) => !!style?.classes?.length && (st.by || "data") === "data";
const withA = (hex, a) => hex + Math.round(Math.max(0, Math.min(1, a)) * 255).toString(16).padStart(2, "0");
function gisDrawVec(c, feats, st, area, style) {
  const ctx = c.getContext("2d"), k = 1 / area.mpp, X = x => (x - area.x0) * k, Y = y => (area.y1 - y) * k;
  ctx.lineJoin = "round"; ctx.lineCap = "round"; ctx.lineWidth = Math.max(1, st.w * k);
