// ---------- colour choice: 7 preset colours, the 8th is a free colour picker ----------
// four sets, changed in Settings and kept for the whole studio
const SWATCH_KEY = "pupa-swatches-v1";
const SWATCH_SETS = {
  bld:  { name: "Buildings",  cols: ["#ffffff", "#f2f2f2", "#e5e5ea", "#d1d1d6", "#e9dfd3", "#dfe6da", "#d8dee9"] },
  line: { name: "Lines",      cols: ["#1c1c1e", "#3a3a3c", "#636366", "#8e8e93", "#aeaeb2", "#c7c7cc", "#ffffff"] },
  veg:  { name: "Vegetation", cols: ["#a8c69a", "#8fb581", "#c9dcc0", "#6e9a62", "#4e6a46", "#b9c9ad", "#d4ddca"] },
  wall: { name: "Cut walls",  cols: ["#3a3a3c", "#636366", "#8e8e93", "#9a9a9e", "#aeaeb2", "#c7c7cc", "#e5e5ea"] },
  hl:   { name: "Highlights", cols: ["#007aff", "#34c759", "#ff9500", "#ff3b30", "#5e5ce6", "#c4001a", "#ffe58a"] },
};
let swatches = JSON.parse(JSON.stringify(Object.fromEntries(Object.entries(SWATCH_SETS).map(([k, v]) => [k, v.cols]))));
const setOfInput = id =>
  /^veg_faceCol$/.test(id) ? "veg" : /_(faceCol|formaCol|genFaceCol)$/.test(id) ? "bld" : /_(lines|outline|genLines|genOutline)Col$/.test(id) ? "line" :
  /^ct_col$/.test(id) ? "wall" : /_fc_|^sel_col$|^ab_col$|^ds_(col|farCol|hoverCol|labelCol)$/.test(id) ? "hl" : null;
function enhanceColours() {
  document.querySelectorAll('input[type=color]').forEach(inp => {
    if (inp.dataset.enh || !inp.id) return;
    const set = setOfInput(inp.id);
    if (!set) return;
    inp.dataset.enh = set;
    const box = document.createElement("span");
    box.className = "cbub";
    inp.replaceWith(box);
    const bub = document.createElement("button");
    bub.className = "bubble";
    bub.title = "Colour";
    bub.onclick = e => { e.stopPropagation(); openColours(inp, bub); };
    box.append(bub, inp);
    inp.addEventListener("input", refreshSwatches);
  });
  refreshSwatches();
}
let cpop = null;
function closeColours() { if (cpop) { cpop.remove(); cpop = null; } }
function openColours(inp, bub) {
  if (cpop && cpop.dataset.for === inp.id) { closeColours(); return; }
  closeColours();
  const set = inp.dataset.enh, v = inp.value.toLowerCase();
  cpop = document.createElement("div");
  cpop.id = "cpop"; cpop.dataset.for = inp.id;
  const pick = c => {
    inp.value = c;
    inp.dispatchEvent(new Event("input", { bubbles: true }));
    inp.dispatchEvent(new Event("change", { bubbles: true }));
    refreshSwatches(); closeColours();
  };
  let hit = false;
  for (const c of swatches[set]) {
    const b = document.createElement("button");
    b.style.background = c; b.title = c;
    if (c.toLowerCase() === v) { b.classList.add("on"); hit = true; }
    b.onclick = e => { e.stopPropagation(); pick(c); };
    cpop.appendChild(b);
  }
  const own = document.createElement("button");
  own.className = "own" + (hit ? "" : " on"); own.title = "Own colour";
  own.onclick = e => { e.stopPropagation(); closeColours(); inp.click(); };     // the system colour picker
  cpop.appendChild(own);
  cpop.onclick = e => e.stopPropagation();
  document.body.appendChild(cpop);
  const r = bub.getBoundingClientRect(), w = cpop.offsetWidth, h = cpop.offsetHeight;
  const left = Math.max(6, Math.min(window.innerWidth - w - 6, r.right - w));
  const top = r.bottom + 6 + h < window.innerHeight ? r.bottom + 6 : Math.max(6, r.top - h - 6);
  cpop.style.left = left + "px"; cpop.style.top = top + "px";
}
document.addEventListener("click", closeColours);
document.addEventListener("keydown", e => { if (e.key === "Escape") closeColours(); });
window.addEventListener("scroll", closeColours, true);
function refreshSwatches() {
  document.querySelectorAll(".cbub").forEach(box => {
    const inp = box.querySelector("input"), bub = box.querySelector(".bubble");
    bub.style.background = inp.value; bub.title = inp.value;
  });
}
async function loadSwatches() {
  try {
    const r = await Forma.extensions.storage.getTextObject({ key: SWATCH_KEY, authcontext: await storageCtx("studio") });
    const s = r?.data ? JSON.parse(r.data) : null;
    if (s) for (const k of Object.keys(SWATCH_SETS)) if (Array.isArray(s[k]) && s[k].length === 7) swatches[k] = s[k];
  } catch (e) { console.warn("swatches", e); }
  renderSwatchSettings(); refreshSwatches();
}
function renderSwatchSettings() {
  $("sw_list").innerHTML = Object.entries(SWATCH_SETS).map(([k, v]) => `<div class="row"><span class="lbl">${v.name}</span>
    <span class="wells">${swatches[k].map((c, i) => `<input type="color" data-set="${k}" data-i="${i}" value="${c}">`).join("")}</span></div>`).join("");
  $("sw_list").querySelectorAll("input").forEach(w => w.oninput = e => { swatches[w.dataset.set][+w.dataset.i] = e.target.value; refreshSwatches(); });
}
enhanceColours();

// write state into the controls
function syncCard(key) {
  setTimeout(refreshSwatches);
  const s = state.g[key];
  if (key === "veg" && PALETTES[s.palette]) { s.palette = "vfresh"; s.cols = null; }
  for (const f of ["palette", "base"]) if (s[f] && /^sv?:/.test(s[f]) && !styleById(s[f])) {      // saved style gone: back to the built-in one of that name
    const nm = s[f].replace(/^sv?:/, ""), hit = Object.entries(key === "veg" ? VEG_PALETTES : PALETTES).find(([, p]) => p.name === nm);
    if (hit) { s[f] = hit[0]; if (f === "palette") { s.cols = hit[1].cols.slice(); s.n = s.cols.length; s.con = 0; s.fromA = s.cols[0]; s.fromB = s.cols[s.cols.length - 1]; } }
  }
  if (!styleById(s.palette) && !(s.cols && s.cols.length)) s.palette = key === "veg" ? "vfresh" : "light";
  document.querySelectorAll(`#${key}_mode button`).forEach(b => b.classList.toggle("on", b.dataset.mode === s.mode));
  $(key + "_faces").checked = s.faces;
  $(key + "_faceCol").value = s.faceCol;
  for (const k of ["lines", "outline"]) {
    $(`${key}_${k}`).checked = s[k];
    $(`${key}_${k}Col`).value = s[k + "Col"];
    $(`${key}_${k}W`).value = s[k + "W"];
  }
  if (key === "veg") { $("veg_opSub").textContent = s.opacity < 1 ? "Trees are drawn as copies while see-through" : ""; $("veg_opacity").value = s.opacity; $("veg_opacityVal").textContent = Math.round(s.opacity * 100) + " %"; }
  $(key + "_visible").checked = s.visible;
  if (s.fnItems) syncFn(key);
  const custom = s.mode === "custom", random = s.mode === "random";
  document.querySelectorAll(`.${key}-c`).forEach(r => r.classList.toggle("hidden", !custom));
  document.querySelectorAll(`.${key}-f`).forEach(r => r.classList.toggle("hidden", custom || random));
  if (key !== "veg") {
    $(key + "_edges").checked = !s.edgesOff; $(key + "_formaCol").value = s.formaCol || "#ffffff";
    document.querySelectorAll(`.${key}-fcol`).forEach(r => r.classList.toggle("hidden", !s.edgesOff));
    $(key + "_edgeSub").textContent = s.edgesOff ? "Off: faces only, in the colour you pick" : "On: as Forma draws them";
  }
  document.querySelectorAll(`.${key}-r`).forEach(r => r.classList.toggle("hidden", !random));
  document.querySelectorAll(`.${key}-cr`).forEach(r => r.classList.toggle("hidden", !custom && !random));
  document.querySelectorAll(`.${key}-o`).forEach(r => r.classList.toggle("hidden", custom || random || key === "opt" || key === "base"));
  $(key + "_body").classList.toggle("off", !s.visible);
  $(key + "_mode").classList.toggle("off", !s.visible);
  $(key + "_chev").classList.toggle("open", !!s.open);
  $(key + "_body").classList.toggle("hidden", !s.open);
  renderStyles(key);
  const st = styleById(s.palette);
  $(key + "_palName").textContent = (st ? (st.name) : "Own colours") + (s.con ? " · more contrast" : "");
  $(key + "_fromA").value = s.fromA || "#c9b298"; $(key + "_fromB").value = s.fromB || "#9a9a9e";
  // changed since a style was picked? then offer to save
  const baseSt = styleById(s.base || s.palette), baseLen = baseSt ? baseSt.cols.length : 0;
  const changed = !!baseSt && (s.palette === "own" || (s.con || 0) > 0 || (s.n && s.n !== baseLen));
  for (const id of ["_chg", "_chg2"]) $(key + id).classList.toggle("hidden", !changed || s.mode !== "random");
  if (changed) {
    $(key + "_chgSub").textContent = `From "${baseSt.name}". Save over it, or type a new name.`;
    if (document.activeElement !== $(key + "_stName") && !$(key + "_stName").value) $(key + "_stName").value = baseSt.name;
  }
  $(key + "_range").innerHTML = rangeCols(s.fromA || "#c9b298", s.fromB || "#9a9a9e", 7).map(c => `<i style="background:${c}"></i>`).join("");
  const cols = colsOf(s);
  $(key + "_prev").innerHTML = cols.map(c => `<i style="background:${c}"></i>`).join("");
  $(key + "_colBody").classList.toggle("hidden", !s.colOpen);
  $(key + "_colChev").classList.toggle("open", !!s.colOpen);
  $(key + "_n").textContent = cols.length;
  $(key + "_con").value = s.con || 0; $(key + "_conVal").textContent = Math.round((s.con || 0) * 100) + " %";
  const wells = $(key + "_wells");
  if (wells.children.length !== cols.length) {
    wells.innerHTML = cols.map((_, i) => `<input type="color" data-i="${i}">`).join("");
    wells.querySelectorAll("input").forEach(w => w.onchange = e => {     // edit one colour: what you see becomes the new set
      const c = colsOf(state.g[key]).slice(); c[+w.dataset.i] = e.target.value;
      onLayerChange(key, { cols: c, n: c.length, con: 0, palette: "own" });
    });
  }
  wells.querySelectorAll("input").forEach((w, i) => { w.value = cols[i]; });
  document.querySelectorAll(`.${key}-faces`).forEach(r => r.classList.toggle("dim", !s.faces));
  document.querySelectorAll(`.${key}-lines`).forEach(r => r.classList.toggle("dim", !s.lines));
  document.querySelectorAll(`.${key}-outline`).forEach(r => r.classList.toggle("dim", !s.outline));
}
function syncMaster() {
  $("g_on").checked = state.on;
  $("cards").classList.toggle("off", !state.on);
  $("tolSection").classList.toggle("off", !state.on);
  $("g_selRows").classList.toggle("off", !state.on);
  $("pr_chips").classList.toggle("off", false);
}
function syncAbove() {
  setTimeout(refreshSwatches);
  const a = state.above;
  $("ab_on").checked = a.on; $("ab_floor").textContent = a.floor; $("ab_col").value = a.col;
  document.querySelectorAll("#ab_quick button").forEach(b => b.classList.toggle("on", +b.dataset.f === a.floor));
  $("ab_base").checked = a.base; $("ab_fh").value = a.fh;
  document.querySelectorAll(".ab-dep").forEach(r => r.classList.toggle("hidden", !a.on));
  $("ab_foot").textContent = `Colours floor ${a.floor + 1} and up. Proposal buildings use their own floor heights from Forma` +
    (a.base ? `; base buildings use ${a.fh} m per floor.` : ".");
}

// ---------- scene layers ----------
const groups = { opt: [], base: [], veg: [], vegOther: [], vegAll: [], gen: [] };   // element paths per layer (veg = trees once sorted)
const groupsAll = { opt: [], base: [], veg: [] };  // the same, plus every child element (for Forma's own colouring)
const kids = new Map();                            // building -> itself and its child elements
const geo = {};                                    // layer -> geometry put together from the caches below
const layerState = {};                             // layer -> { hidden:[], meshIds:[], colored:[] }
let aboveMeshId = null;
let groupsLoaded = false;

// edits are tracked per top-level element (a child of the model root): only what changed is read again
const rootKey = p => p.split("/", 2)[1];
let sigs = null;                                   // top-level element -> version and position; null = not known
let sigMode = "";                                  // how changes are found: "tree", "paths" or "none"
const sigOf = (urn, m) => urn + "|" + (m ? Array.from(m, v => Math.round(v * 1000)).join(",") : "");
async function readSigs(rootUrn) {
  // 1. Forma's element tree: every child of the root with its version and position, in one request
  let el = rootSeen && performance.now() - rootSeen.at < 3000 ? rootSeen.el : null;
  rootSeen = null;
  if (!el?.children?.length) try { el = (await ask(Forma.elements.getByPath({ path: "root" }))).element; } catch (e) { console.warn("root by path", e); }
  if (!el?.children?.length) {
    try {
      const urn = rootUrn || await ask((Forma.udm?.getRootUrn ? Forma.udm : Forma.proposal).getRootUrn());
      el = (await ask(Forma.elements.get({ urn }))).element;
    } catch (e) { console.warn("root by urn", e); }
  }
  const m = new Map();
  if (el?.children?.length) {
    for (const c of el.children) m.set(c.key, sigOf(c.urn, c.transform));
    sigMode = "tree";
    return m;
  }
  // 2. no tree: ask for each option building; base layers and vegetation then count as unchanged
  try {
    await pool(groups.opt, 6, async p => {
      const [e, w] = await Promise.all([ask(Forma.elements.getByPath({ path: p })), ask(Forma.elements.getWorldTransform({ path: p }))]);
      m.set(rootKey(p), sigOf(e.element.urn, w.transform));
    });
  } catch (e) { console.warn("option buildings one by one", e); m.clear(); }
  sigMode = m.size ? "paths" : "none";
  return m.size ? m : null;
}
function showSigMode() {
  $("g_autoSub").textContent = { tree: "Only what changed is read again", paths: "Only changed proposal buildings are read again. After changing a base layer press Refresh geometry",
    none: "Forma does not say what changed: all proposal buildings are read again after each edit. After changing a base layer or vegetation press Refresh geometry" }[sigMode] || "";
}

async function loadGroups(keepTree = false) {
  const needTree = layerActive("veg") || !!vegReportWanted || genWanted();
  const [allB, vegTagged, tree, genTagged] = await Promise.all([Forma.geometry.getPathsByCategory({ category: "building" }),
                                                     Forma.geometry.getPathsByCategory({ category: "vegetation" }),
                                                     needTree ? (keepTree && treeInfo ? Promise.resolve(treeInfo) : readTree()) : Promise.resolve(null),
                                                     Forma.geometry.getPathsByCategory({ category: "generic" }).catch(() => [])]);
  genSearched = !!tree;
  treeInfo = tree;
  const vegAll = vegetationPaths(vegTagged, tree, allB);
  const { option, base } = await buildingGroups(allB);
  groups.opt = option; groups.base = base;
  // every building with its child elements
  const where = new Map();
  for (const p of option) where.set(p, "opt");
  for (const p of base) where.set(p, "base");
  kids.clear(); groupsAll.opt = []; groupsAll.base = [];
  for (const p of allB) {
    for (let i = p.length; i > 0; i = p.lastIndexOf("/", i - 1)) {
      const top = p.slice(0, i), k = where.get(top);
      if (!k) continue;
      groupsAll[k].push(p);
      (kids.get(top) || kids.set(top, []).get(top)).push(p);
      break;
    }
  }
  // vegetation: the top-most items. An item with more vegetation inside it (Forma's tree areas and tree lines
  // make their trees as children) is an area or a line; hiding it hides its trees too.
  const vset = new Set(vegAll), hasKids = new Set();
  const topOf = p => { let top = p; for (let i = p.lastIndexOf("/"); i > 0; i = p.lastIndexOf("/", i - 1)) if (vset.has(p.slice(0, i))) top = p.slice(0, i); return top; };
  const tops = [];
  vegKids.clear();
  for (const p of vegAll) { const top = topOf(p); if (top !== p) hasKids.add(top); (vegKids.get(top) || vegKids.set(top, []).get(top)).push(p); }
  for (const p of vegAll) if (topOf(p) === p) tops.push(p);
  vegGroupsWithKids = hasKids;
  if (tops.length !== groups.vegAll.length || tops.some((p, i) => p !== groups.vegAll[i])) vegSorted = false;
  groups.vegAll = tops;
  setVegGroups();
  // generic models: top-most items, each with the elements inside it
  const gAll = genericPaths(tree, genTagged || [], allB, vegAll), gset = new Set(gAll);
  const gTop = p => { let top = p; for (let i = p.lastIndexOf("/"); i > 0; i = p.lastIndexOf("/", i - 1)) if (gset.has(p.slice(0, i))) top = p.slice(0, i); return top; };
  groups.gen = []; genInfo.clear();
  for (const p of gAll) { const top = gTop(p); if (top === p) groups.gen.push(p); (kids.get(top) || kids.set(top, []).get(top)).push(p); }
  for (const p of groups.gen) {
    const x = tree?.get(p), name = genName(x?.name), cat = x?.cat || "";
    genInfo.set(p, { name, cat, key: name.toLowerCase() + "|" + cat.toLowerCase() });
  }
  genCount();
  groupsLoaded = true;
}

// ---------- generic models ----------
// Forma's generic elements (imported models and the like): category "generic", or no category at all, with a mesh of their own.
// They are listed in groups by name, each group can be hidden, and they can be styled together with base buildings.
const genInfo = new Map();                         // top-most generic item -> { name, cat, key }
let genSearched = false;
const GS = key => key === "opt" ? state.genOpt : state.gen;                // settings of generic models in a layer
const genLayer = p => p.split("/").length <= 2 ? "opt" : "base";          // directly under the proposal = proposal
const genOf = key => groups.gen.filter(p => genLayer(p) === key);
const genWanted = () => state.cut.on || (fxOn() && state.fx.gen !== false) || ["opt", "base"].some(k => GS(k).on || GS(k).open || Object.keys(GS(k).hidden || {}).length > 0);
const GEN_SKIP = /building|veg|tree|forest|terrain|site|zone|boundary|limit|road|street|rail|water|parking|proposal|ground|surface/i;
const genName = n => { n = String(n || "").trim(); if (!n) return "Unnamed"; return n.replace(/[\s_#.(-]*\d+\)?$/, "").replace(/[\s_-]+$/, "") || n; };
function genericPaths(tree, tagged, allB, vegAll) {
  const set = new Set(tagged);
  if (tree) for (const [p, x] of tree) {
    if (p === "root" || !x.reps.length) continue;
    if (/generic/i.test(x.cat) || (!x.cat && !GEN_SKIP.test(x.name))) set.add(p);
  }
  const taken = new Set([...allB, ...vegAll]), holds = new Set();
  for (const b of taken) for (let i = b.lastIndexOf("/"); i > 0; i = b.lastIndexOf("/", i - 1)) holds.add(b.slice(0, i));
  const insideTaken = p => { for (let i = p.lastIndexOf("/"); i > 0; i = p.lastIndexOf("/", i - 1)) if (taken.has(p.slice(0, i))) return true; return false; };
  return [...set].filter(p => !taken.has(p) && !holds.has(p) && !insideTaken(p)).sort();
}
const genKey = p => genInfo.get(p)?.key || "";
const genHidden = p => !!GS(genLayer(p)).hidden?.[genKey(p)];
// what the base buildings layer draws: base buildings, plus the shown generic models when they are styled with it
// (generic models are drawn by applyGen, not as part of the base buildings layer)
const drawList = key => groups[key];
// Generic models styled with base buildings are always drawn as copies (originals hidden), so Forma's own edges go
// and only the base buildings' lines and outline show. Faces that lie on a building face (a model copying a building)
// are left out, so nothing is drawn twice.
let genMeshIds = { opt: [], base: [] }, genGeo = {};
const genClean = new Map();                         // triangles -> { tri, dup }   faces not on a building
function onTriangle(p, t, tol) {
  if (Math.abs(t.n[0]*p[0] + t.n[1]*p[1] + t.n[2]*p[2] - t.d) > tol) return false;
  const v0 = [t.c[0]-t.a[0], t.c[1]-t.a[1], t.c[2]-t.a[2]], v1 = [t.b[0]-t.a[0], t.b[1]-t.a[1], t.b[2]-t.a[2]], v2 = [p[0]-t.a[0], p[1]-t.a[1], p[2]-t.a[2]];
  const d00 = v0[0]*v0[0]+v0[1]*v0[1]+v0[2]*v0[2], d01 = v0[0]*v1[0]+v0[1]*v1[1]+v0[2]*v1[2], d02 = v0[0]*v2[0]+v0[1]*v2[1]+v0[2]*v2[2];
  const d11 = v1[0]*v1[0]+v1[1]*v1[1]+v1[2]*v1[2], d12 = v1[0]*v2[0]+v1[1]*v2[1]+v1[2]*v2[2], den = d00 * d11 - d01 * d01;
  if (!den) return false;
  const s = (d11 * d02 - d01 * d12) / den, r = (d00 * d12 - d01 * d02) / den, e = 1e-3;
  return s >= -e && r >= -e && s + r <= 1 + e;
}
async function withoutBuildingFaces(tri, bTris) {
  const box = boxOf(tri), CELL = 4, grid = new Map(), ck = (x, y, z) => x + "," + y + "," + z;
  for (const bt of bTris) {
    const bb = boxOf(bt);
    if (bb[0] > box[3] + 0.2 || bb[3] < box[0] - 0.2 || bb[1] > box[4] + 0.2 || bb[4] < box[1] - 0.2 || bb[2] > box[5] + 0.2 || bb[5] < box[2] - 0.2) continue;
    for (let i = 0; i + 8 < bt.length; i += 9) {
      const a = [bt[i], bt[i+1], bt[i+2]], b = [bt[i+3], bt[i+4], bt[i+5]], c = [bt[i+6], bt[i+7], bt[i+8]];
      let n = [(b[1]-a[1])*(c[2]-a[2]) - (b[2]-a[2])*(c[1]-a[1]), (b[2]-a[2])*(c[0]-a[0]) - (b[0]-a[0])*(c[2]-a[2]), (b[0]-a[0])*(c[1]-a[1]) - (b[1]-a[1])*(c[0]-a[0])];
      const len = Math.hypot(...n); if (len < 1e-9) continue; n = n.map(x => x / len);
      const T = { a, b, c, n, d: n[0]*a[0] + n[1]*a[1] + n[2]*a[2] };
      const lo = [0, 1, 2].map(k => Math.floor(Math.min(a[k], b[k], c[k]) / CELL)), hi = [0, 1, 2].map(k => Math.floor(Math.max(a[k], b[k], c[k]) / CELL));
      if ((hi[0]-lo[0]+1) * (hi[1]-lo[1]+1) * (hi[2]-lo[2]+1) > 2000) continue;
      for (let x = lo[0]; x <= hi[0]; x++) for (let y = lo[1]; y <= hi[1]; y++) for (let z = lo[2]; z <= hi[2]; z++) { const k = ck(x, y, z); (grid.get(k) || grid.set(k, []).get(k)).push(T); }
    }
    await breathe();
  }
  if (!grid.size) return { tri, dup: 0 };
  const out = [], keep = [];                       // keep = which triangles of the model stay, for their colours
  let all = 0, cut = 0;
  for (let i = 0; i + 8 < tri.length; i += 9) {
    const a = [tri[i], tri[i+1], tri[i+2]], b = [tri[i+3], tri[i+4], tri[i+5]], c = [tri[i+6], tri[i+7], tri[i+8]];
    let n = [(b[1]-a[1])*(c[2]-a[2]) - (b[2]-a[2])*(c[1]-a[1]), (b[2]-a[2])*(c[0]-a[0]) - (b[0]-a[0])*(c[2]-a[2]), (b[0]-a[0])*(c[1]-a[1]) - (b[1]-a[1])*(c[0]-a[0])];
    const len = Math.hypot(...n); if (len < 1e-9) continue; n = n.map(x => x / len);
    const m = [(a[0]+b[0]+c[0])/3, (a[1]+b[1]+c[1])/3, (a[2]+b[2]+c[2])/3];
    const pts = [m, ...[a, b, c].map(v => v.map((x, k) => x + (m[k] - x) * 0.1))];
    const onBuilding = pts.every(p => (grid.get(ck(...p.map(x => Math.floor(x / CELL)))) || []).some(T => Math.abs(T.n[0]*n[0] + T.n[1]*n[1] + T.n[2]*n[2]) > 0.98 && onTriangle(p, T, 0.15)));
    all += len; if (onBuilding) { cut += len; continue; }
    keep.push(i / 9);
    for (let k = 0; k < 9; k++) out.push(tri[i + k]);
    if ((i & 2047) === 0) await breathe();
  }
  return { tri: out.length ? new Float32Array(out) : null, dup: all ? cut / all : 0, keep };
}
// work out, once per model version, which parts of these generic models copy a building
async function genCleanFor(paths) {
  const bTris = (await trisOf([...groups.opt, ...groups.base])).filter(Boolean);
  for (const p of paths) {
    const tri = await triOf(p); if (!tri) continue;
    const c = genClean.get(p);
    if (!c || c.src !== tri || c.nB !== bTris.length) genClean.set(p, { src: tri, nB: bTris.length, ...await withoutBuildingFaces(tri, bTris) });
  }
}
// ---------- a generic model's own colours ----------
// Read from the model file Forma keeps for the element (glTF): for each part of the model its material colour,
// multiplied by its vertex colours when it has them. Textures are not read.
const genCol = new Map();                          // path -> { main, parts: [[triangles, hex], ...], tris, info } or null
function gltfColours(buf, id) {
  let json = null, bin = null;
  try {
    const dv = new DataView(buf);
    if (dv.byteLength > 20 && dv.getUint32(0, true) === 0x46546c67) {
      const jl = dv.getUint32(12, true);
      json = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 20, jl)));
      if (20 + jl + 8 <= dv.byteLength) bin = new DataView(buf, 20 + jl + 8, Math.min(dv.getUint32(20 + jl, true), dv.byteLength - 20 - jl - 8));
    } else json = JSON.parse(new TextDecoder().decode(new Uint8Array(buf)));
  } catch { return null; }
  const lin2s = v => v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055;
  // mean vertex colour of a primitive (linear), or null
  const vertexColour = acc => {
    try {
      const a = json.accessors[acc], bv = json.bufferViews?.[a.bufferView];
      if (!bin || !bv || bv.buffer) return null;
      const n = a.type === "VEC4" ? 4 : 3, size = a.componentType === 5126 ? 4 : a.componentType === 5123 ? 2 : 1;
      const stride = bv.byteStride || n * size, base = (bv.byteOffset || 0) + (a.byteOffset || 0), step = Math.max(1, Math.floor(a.count / 500));
      const sum = [0, 0, 0]; let cnt = 0;
      for (let i = 0; i < a.count; i += step, cnt++) for (let k = 0; k < 3; k++) {
        const o = base + i * stride + k * size;
        sum[k] += size === 4 ? bin.getFloat32(o, true) : size === 2 ? bin.getUint16(o, true) / 65535 : bin.getUint8(o) / 255;
      }
      return cnt ? sum.map(v => v / cnt) : null;
    } catch { return null; }
  };
  let meshes = json.meshes || [];
  if (id != null && meshes.some(m => m.name === id)) meshes = meshes.filter(m => m.name === id);
  const parts = [], weight = new Map(), info = { used: json.extensionsUsed || [], prims: [] };
  let tris = 0, found = false;
  for (const m of meshes) for (const p of m.primitives || []) {
    const mat = json.materials?.[p.material] || {}, pbr = mat.pbrMetallicRoughness || {}, sg = mat.extensions?.KHR_materials_pbrSpecularGlossiness;
    let f = (pbr.baseColorFactor || sg?.diffuseFactor || [1, 1, 1, 1]).slice(0, 3), has = !!(pbr.baseColorFactor || sg?.diffuseFactor);
    const vc = p.attributes?.COLOR_0 != null ? vertexColour(p.attributes.COLOR_0) : null;
    if (vc) { f = f.map((v, k) => v * vc[k]); has = true; }
    const textured = !!(pbr.baseColorTexture || sg?.diffuseTexture) && f.every(v => v > 0.98);
    const n = Math.floor((json.accessors?.[p.indices ?? p.attributes?.POSITION]?.count || 0) / 3);
    const hex = has && !textured ? rgb2hex(f.map(lin2s)) : null;
    if (info.prims.length < 6) info.prims.push({ tris: n, material: mat.name, factor: pbr.baseColorFactor, vertexColours: !!vc || p.attributes?.COLOR_0 != null, texture: !!pbr.baseColorTexture, ext: Object.keys(mat.extensions || {}), mode: p.mode, hex });
    if (p.mode != null && p.mode !== 4) continue;                 // only triangle lists count
    parts.push([n, hex]); tris += n;
    if (hex) { found = true; weight.set(hex, (weight.get(hex) || 0) + n); }
  }
  let main = null, bn = -1;
  for (const [hex, n] of weight) if (n > bn) { main = hex; bn = n; }
  return { main: found ? main : null, parts, tris, info };
}
async function genColourOf(path) {
  if (genCol.has(path)) return genCol.get(path);
  let col = null;
  try {
    const { element } = await ask(Forma.elements.getByPath({ path }), 20000);
    if (element?.representations?.volumeMesh) {
      const vm = await ask(Forma.elements.representations.volumeMesh({ urn: element.urn }), 30000);
      if (vm?.data) col = gltfColours(vm.data, vm.id);
      if (col) col.info.rep = element.representations.volumeMesh;
    } else col = { main: null, parts: [], tris: 0, info: { noVolumeMesh: Object.keys(element?.representations || {}) } };
  } catch (e) { console.warn("model colour", path, e); col = { main: null, parts: [], tris: 0, info: { error: String(e?.message || e) } }; }
  genCol.set(path, col);
  return col;
}
// main colour a generic model has of its own, when "Keep model colours" is on
const genOwn = (k, p) => GS(k).keepCol !== false ? genCol.get(p)?.main || null : null;
// a model's triangles split by its own colours: [[hex or null, triangles], ...]. The parts in the model file are
// matched to the triangles Forma gives by their order; when the counts do not agree, the main colour is used for all.
function genParts(k, p, tri, src, keep) {
  const g = GS(k).keepCol !== false ? genCol.get(p) : null;
  if (!g || !g.main) return [[null, tri]];
  const total = (src || tri).length / 9;
  if (g.parts.length < 2 || g.tris !== total || new Set(g.parts.map(x => x[1])).size < 2) return [[g.main, tri]];
  const ends = []; let acc = 0; for (const [n, hex] of g.parts) { acc += n; ends.push([acc, hex]); }
  const by = new Map(); let pi = 0;
  const n = tri.length / 9;
  for (let j = 0; j < n; j++) {
    const s = keep ? keep[j] : j;
    while (pi < ends.length - 1 && s >= ends[pi][0]) pi++;
    if (keep && pi > 0 && s < ends[pi - 1][0]) { pi = 0; while (pi < ends.length - 1 && s >= ends[pi][0]) pi++; }
    const hex = ends[pi][1];
    (by.get(hex) || by.set(hex, []).get(hex)).push(j);
  }
  return [...by].map(([hex, list]) => { const out = new Float32Array(list.length * 9); list.forEach((j, i) => out.set(tri.subarray(j * 9, j * 9 + 9), i * 9)); return [hex, out]; });
}
// how styled generic models of a layer are drawn: their own colour and lines, or the layer's
function genStyle(key) {
  const G = GS(key);
  return G.own ? { mode: "custom", faces: true, faceCol: G.faceCol, lines: !!G.lines, linesCol: G.linesCol, linesW: G.linesW, outline: !!G.outline, outlineCol: G.outlineCol, outlineW: G.outlineW, seed: 0 } : state.g[key];
}
const genStyled = key => state.on && GS(key).on && state.g[key].visible && (GS(key).own || state.g[key].mode !== "original");
async function applyGen() { for (const key of ["opt", "base"]) await applyGenLayer(key); }
async function applyGenLayer(key) {
  for (const id of genMeshIds[key]) { try { await Forma.render.remove({ id }); } catch {} }
  genMeshIds[key] = [];
  const s = state.g[key], G = GS(key), mine = genOf(key);
  const cutting = cutHides(key), styled = genStyled(key) && !cutting, e = genStyle(key);
  const shown = mine.filter(p => !genHidden(p));
  if (styled && shown.length) {
    const tris = await trisOf(shown), bTris = (await trisOf([...groups.opt, ...groups.base])).filter(Boolean);
    const items = [];
    let done = 0;
    for (let i = 0; i < shown.length; i++) {
      const tri = tris[i]; if (!tri) continue;
      let c = genClean.get(shown[i]);
      if (!c || c.src !== tri || c.nB !== bTris.length) { c = { src: tri, nB: bTris.length, ...await withoutBuildingFaces(tri, bTris) }; genClean.set(shown[i], c); }
      if (++done % 50 === 0) status(`Checking generic models ${done}/${shown.length}…`);
      if (c.tri) items.push({ p: shown[i], tri: c.tri, src: c.src, keep: c.keep });
    }
    const add = async c => genMeshIds[key].push(await sendMesh(c));
    const cols = colsOf(s), random = e.mode === "random";
    if (G.keepCol !== false) { await pool(items.map(it => it.p), 4, genColourOf); const n = items.filter(it => genCol.get(it.p)?.main).length; G.colNote = `colour read for ${n} of ${items.length}`; } else G.colNote = "";
    const byCol = {};
    if (random || e.faces) for (const it of items) for (const [hex, part] of genParts(key, it.p, it.tri, it.src, it.keep))
      (byCol[hex || (random ? cols[hashStr(it.p + "#" + e.seed) % cols.length] : e.faceCol)] ||= []).push(part);
    for (const [col, list] of Object.entries(byCol)) { const fg = faceGeometry(list); for (const c of toChunks(fg.pos, fg.nor, col)) await add(c); await breathe(); }
    const tol = state.tol.gap + "|" + state.tol.angle, sig = items.map(it => idOfTri(it.tri)).join(",");
    let gg = genGeo[key];
    if (!gg || gg.sig !== sig) gg = genGeo[key] = { sig };
    if (e.lines && !gg.lines) { const L = []; for (const it of items) { for (const l of mergeCollinear(featureEdges(it.tri).lines)) L.push(l); await breathe(); } gg.lines = L; }
    if (e.outline && gg.tol !== tol) {
      const E = [];
      for (const set of touchingGroups(items.map(it => it.tri), 2 * state.tol.gap + 0.05)) { for (const l of mergeCollinear(await outlineEdges(set.map(i => items[i].tri), state.tol.gap, state.tol.angle, breathe))) E.push(l); }
      gg.outline = E; gg.tol = tol;
    }
    for (const k of ["lines", "outline"]) {
      if (!e[k] || !gg[k]?.length) continue;
      const bars = barsFromEdges(gg[k], Math.max(0.01, e[k + "W"]));
      for (const c of toChunks(bars.pos, bars.nor, e[k + "Col"])) await add(c);
    }
  }
  // hidden groups, plus the originals of styled models; with the layer switched off, styled models go too
  const off = state.on && G.on && !s.visible;
  await setHidden("gen_" + key, cutting ? mine.slice() : !state.on ? [] : off ? mine.slice() : mine.filter(genHidden).concat(styled ? shown : []));
  renderGen(key);
}
function renderGen(key) {
  if (!key) { renderGen("opt"); renderGen("base"); return; }
  const G = GS(key), mine = genOf(key), by = new Map(), id = s => $(key + "_gen" + s);
  for (const p of mine) { const i = genInfo.get(p); let g = by.get(i.key); if (!g) by.set(i.key, g = { key: i.key, name: i.name, cat: i.cat, n: 0 }); g.n++; }
  const list = [...by.values()].sort((a, b) => b.n - a.n || (a.name < b.name ? -1 : 1));
  const hid = list.filter(g => G.hidden[g.key]).length;
  id("Sub").textContent = !mine.length ? (genSearched ? "None found" : "Tap to find them")
    : `${mine.length} in ${list.length} group${list.length > 1 ? "s" : ""}` + (hid ? ` · ${hid} hidden` : "") + (G.on ? " · styled" : "");
  id("Chev").classList.toggle("open", !!G.open); id("Body").classList.toggle("hidden", !G.open);
  id("StyleRows").classList.toggle("hidden", !G.on); id("Own").checked = !!G.own; id("OwnRows").classList.toggle("hidden", !G.own);
  id("FaceCol").value = G.faceCol;
  for (const L of ["Lines", "Outline"]) { const k = L.toLowerCase(); id(L).checked = !!G[k]; id(L + "Col").value = G[k + "Col"]; if (document.activeElement !== id(L + "W")) id(L + "W").value = G[k + "W"]; id(L + "Box").classList.toggle("dim", !G[k]); }
  setTimeout(refreshSwatches);
  id("ColNote").textContent = G.on && G.keepCol !== false && G.colNote ? "Now: " + G.colNote + "." : "";
  id("On").checked = !!G.on; id("Keep").checked = G.keepCol !== false; id("KeepRow").classList.toggle("hidden", !G.on);
  if (!G.open) return;
  id("List").innerHTML = (list.length > 1 ? `<div class="row"><span class="lbl"><b>Groups</b> <div class="sub">Grouped by name. Switch off to hide</div></span>
      <span class="inline"><button class="btn" id="${key}_genAll">Show all</button><button class="btn" id="${key}_genNone">Hide all</button></span></div>` : "") +
    (list.length ? list.map((g, i) => `<div class="row"><span class="lbl">${esc(g.name)} <span class="sub">${g.n}${g.cat ? " · " + esc(g.cat) : ""}</span></span>
      <label class="switch"><input type="checkbox" data-g="${i}" ${G.hidden[g.key] ? "" : "checked"}><span></span></label></div>`).join("")
      : `<div class="row"><span class="sub">${genSearched ? "No generic models found here." : "Looking…"}</span></div>`);
  id("List").querySelectorAll("input[data-g]").forEach(inp => inp.onchange = () => {
    const g = list[+inp.dataset.g];
    if (inp.checked) delete G.hidden[g.key]; else G.hidden[g.key] = true;
    genChanged(key);
  });
  if (id("All")) id("All").onclick = () => { G.hidden = {}; genChanged(key); };
  if (id("None")) id("None").onclick = () => { G.hidden = Object.fromEntries(list.map(g => [g.key, true])); genChanged(key); };
}
function genChanged(key) {
  renderGen(key);
  schedule("gen", "sel", ...(fxOn() ? ["fx"] : []));
}
function genCount() {
  for (const key of ["opt", "base"]) { const n = genOf(key).length; $(key + "_count").textContent = `${groups[key].length}` + (n ? ` + ${n} generic` : ""); }
}

