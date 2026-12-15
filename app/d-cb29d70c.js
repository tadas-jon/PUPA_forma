const LD_COL = { cafe: "#e4dccd", lawn: "#b7c995", meadow: "#cdd4a2", planting: "#98a77a", paving: "#dddbd4", joint: "#cfccc3", terrace: "#d8c4a1", path: "#e7e2d6",
let LD_PLAYCOL = "#e6d2ad";
      ctx.fillStyle = ldGfxPick("green", R.P, LD_GCOL[R.s] || LD_GCOL.park); ctx.fill();
    ctx.fillStyle = cafe ? ldGfxPick("cafe", P, LD_COL.cafe) : ldGfxPick("terrace", P, LD_COL.terrace); ctx.fill();
// ---------- landscape graphics: one switch and colour per kind of thing, over all elements (land.gfx) ----------
// Off hides that kind everywhere (only where an element shows it: what an element has switched off stays off). A colour replaces
// the own colours of that kind. Ground kinds change the ground pictures (fill and its lines), the others the 3D entourage.
const LD_GFX_GROUND = [["paving", "Paving", "#dddbd4"], ["paths", "Paths", "#e7e2d6"], ["green", "Green", "#b7c995"], ["water", "Water", "#a6c9db"], ["terrace", "Terraces", "#d8c4a1"], ["cafe", "Cafes", "#e4dccd"], ["playsurf", "Play areas", "#e6d2ad"], ["roads", "Roads", "#bdbdbd"]];
const LD_GFX_ENT = [["tree", "Trees", "#6e9a4c"], ["bush", "Shrubs", "#6f8f50"], ["hedge", "Hedges", "#6f8a52"], ["person", "People", "#e0675f"], ["bike", "Cyclists", "#3f6fa8"], ["car", "Cars", "#c9dbef"], ["bench", "Benches", "#b89a74"], ["play", "Playground", "#e99c8a"], ["cafe", "Cafe furniture", "#efe9dd"], ["stand", "Bike stands", "#6b6b6e"]];
const LD_GFX_OF = { tree: "tree", bush: "bush", hedge: "hedge", person: "person", bike: "bike", car: "car", bench: "bench", play: "play", table: "cafe", umbrella: "cafe", stand: "stand" };
let LD_COL0 = null, LD_GCOL0 = null, LD_TERLINE0 = null, ldGfxApplied = "";
const ldShade = (hex, f) => { const c = ldHex(hex); return "#" + c.map(v => Math.max(0, Math.min(255, Math.round(v * f))).toString(16).padStart(2, "0")).join(""); };
const ldGfxG = () => land?.gfx?.g || {}, ldGfxE = () => land?.gfx?.e || {};
function ldApplyGfx() {                                            // the ground colours from land.gfx.g (kept as the built-in ones when nothing is set)
  const G = ldGfxG(), sg = JSON.stringify(G); if (sg === ldGfxApplied) return; ldGfxApplied = sg;
  LD_COL0 ||= { ...LD_COL }; LD_GCOL0 ||= { ...LD_GCOL }; LD_TERLINE0 ||= { ...LD_TERLINE };
  Object.assign(LD_COL, LD_COL0); Object.assign(LD_GCOL, LD_GCOL0); Object.assign(LD_TERLINE, LD_TERLINE0); LD_PLAYCOL = "#e6d2ad";
  const NONE = "rgba(0,0,0,0)", val = (k, base) => G[k]?.off ? NONE : G[k]?.col ? G[k].col : base, line = (k, base, f) => G[k]?.off ? NONE : G[k]?.col ? ldShade(G[k].col, f) : base;
  LD_COL.paving = val("paving", LD_COL0.paving); LD_COL.joint = line("paving", LD_COL0.joint, 0.93);
  LD_COL.path = val("paths", LD_COL0.path);
  for (const k of ["lawn", "meadow"]) LD_COL[k] = val("green", LD_COL0[k]); LD_COL.planting = line("green", LD_COL0.planting, 0.85);
  for (const k in LD_GCOL) LD_GCOL[k] = k === "lush" ? line("green", LD_GCOL0[k], 0.85) : k === "meadow" ? line("green", LD_GCOL0[k], 1.05) : val("green", LD_GCOL0[k]);
  LD_COL.water = val("water", LD_COL0.water);
  LD_COL.terrace = val("terrace", LD_COL0.terrace); LD_TERLINE.deck = line("terrace", LD_TERLINE0.deck, 0.82);
  LD_COL.cafe = val("cafe", LD_COL0.cafe); LD_TERLINE.cafe = line("cafe", LD_TERLINE0.cafe, 0.85);
  LD_PLAYCOL = val("playsurf", "#e6d2ad");
  LD_COL.asphalt = val("roads", LD_COL0.asphalt); if (LD_COL0.mark) LD_COL.mark = G.roads?.off ? NONE : LD_COL0.mark;
}
const ldGfxSig = () => JSON.stringify(land?.gfx || null);
// a mix (land.gfx.g[kind].mix): each shape takes one of the mix's colours, by where it is (stays the same between redraws)
const LD_GFX_MIXABLE = { green: 1, water: 1, terrace: 1, cafe: 1, playsurf: 1 };
function ldGfxPick(kind, P, base) {
  const o = land?.gfx?.g?.[kind]; if (!o?.mix?.length || o.off) return base;
  const p = P?.[0] || [0, 0]; return o.mix[Math.floor(ldH(Math.round(p[0] * 3), Math.round(p[1] * 3), 77) * o.mix.length) % o.mix.length];
}
// ready mixes per kind (the first is the kind's own colours a little varied) and for all
const LD_GFX_MIXES = {
  green: [["Greens", ["#b7c995", "#a9c08a", "#c4d3a3", "#9fb77f", "#cbd9ad"]], ["Meadow", ["#c9cf98", "#b9c48a", "#d8d6a6", "#a8b67e"]]],
  water: [["Blues", ["#a6c9db", "#93bcd2", "#b9d6e4", "#7fb0cb"]]],
  terrace: [["Woods", ["#d8c4a1", "#cdb48c", "#e2d2b4", "#bfa27a"]]],
  cafe: [["Stone", ["#e4dccd", "#d9cdb8", "#ece5d8", "#cfc2aa"]]],
  playsurf: [["Play", ["#e6d2ad", "#e99c8a", "#9fc2d6", "#c9d98e"]]],
  tree: [["Greens", ["#6e9a4c", "#7fa75b", "#5e8944", "#8db466", "#9c9466"]], ["Autumn", ["#c98b3c", "#b5653a", "#d9b04a", "#8a9a4c", "#a8743a"]]],
  bush: [["Greens", ["#6f8f50", "#7d9c5a", "#5f8146", "#8aa865"]]], hedge: [["Greens", ["#6f8a52", "#7d9a5c", "#5f7a46"]]],
  _all: [["Pastel", ["#f4c9c2", "#c8e3dc", "#c9dbef", "#f5e2a8", "#dccbe9"]], ["Bright", ["#e0675f", "#3f6fa8", "#e3b64e", "#5b9a7a", "#8c6bb0"]], ["Greys", ["#f2f2f0", "#d9d9d6", "#bfbfbc", "#a5a5a2", "#7c7c7a"]]],
};
const ldMixesOf = k => [...(LD_GFX_MIXES[k] || []), ...LD_GFX_MIXES._all];
  ldApplyGfx();                                                     // Landscape graphics: the ground colours
      fillRing(ctx, R.pts, ldGfxPick("cafe", R.pts, LD_COL.cafe), LD_COL.edge);
      fillRing(ctx, R.pts, ldGfxPick("terrace", R.pts, LD_COL.terrace), LD_COL.edge);
      for (const s of play) if (s.s === "play") fillRing(ctx, s.P, ldGfxPick("playsurf", s.P, LD_PLAYCOL), LD_COL.edge);
      for (const s of S) if (s.t === "water") fillRing(ctx, s.P, ldGfxPick("water", s.P, LD_COL.water), LD_COL.edge); else if (s.t === "green") G.draw(ctx, s); else if (s.t === "play") fillRing(ctx, s.P, ldGfxPick("playsurf", s.P, LD_PLAYCOL), LD_COL.edge); else if (s.t === "terrace") terrDraw.get(s)(ctx);
  const GE = ldGfxE();
  for (const q of inst) {
    const veg = !!LD_VEG[q.k], gk = GE[LD_GFX_OF[q.k]];
    if (veg && V?.hide) continue;
    if (gk?.off) continue;                                           // Landscape graphics: this kind switched off
    const over = gk?.mix?.length ? ldHex(gk.mix[Math.floor(ldH(Math.round(q.x * 10), Math.round(q.y * 10), 79) * gk.mix.length) % gk.mix.length]) : gk?.col ? ldHex(gk.col) : veg && V && (V.col || V.cols) ? ldHex(V.col || V.cols[(q.v || 0) % V.cols.length]) : null, alpha = veg && V ? V.alpha : 255;   // Landscape graphics colour first
    const above = ldAbove(want, idx), texSig = (it.kind === "courtyard" ? geo + JSON.stringify(above) : geo) + JSON.stringify(land.gfx?.g || null), meshSig = JSON.stringify([geo, it.ent, land.style, above, ldVegSig, land.gfx?.e || null]);
  land = { on: s.on !== false, items: Array.isArray(s.items) ? s.items : [], groups: Array.isArray(s.groups) ? s.groups.filter(g => g?.id) : [], profiles: Array.isArray(s.profiles) && s.profiles.length ? s.profiles : LD_PROFILES(), style: s.style === "white" ? "white" : "colour", ...(s.gfx && typeof s.gfx === "object" ? { gfx: s.gfx } : {}) };   // gfx: Landscape graphics (switch and colour per kind)
  const sig = JSON.stringify([it, it.kind === "street" ? land.profiles : 0, ldBldRev, !!ldBld, ldCoreRev, above, ldGfxSig()]), c = ldPv.cache.get(it.id);
  g.lineWidth = 0.8 / k; const GE = ldGfxE();
  for (const q of inst) {
    if (q.x < vx0 - 5 || q.x > vx1 + 5 || q.y < vy0 - 5 || q.y > vy1 + 5) continue;
    if (GE[LD_GFX_OF[q.k]]?.off) continue;                             // Landscape graphics: switched off
    { const T = ldGfxE().tree; if (!T?.off) for (const q of plan.inst) { if (q.k !== "tree") continue; const tc = T?.mix?.length ? T.mix[Math.floor(ldH(Math.round(q.x * 10), Math.round(q.y * 10), 79) * T.mix.length) % T.mix.length] : T?.col; g.beginPath(); g.arc(q.x, q.y, q.d / 2, 0, 7); g.fillStyle = tc || "#7fa75b"; g.fill(); g.strokeStyle = tc ? ldShade(tc, 0.8) : "#5e8944"; g.stroke(); } }
  try { ldGfxWire(); ldGfxRender(); } catch (e) { console.warn("landscape graphics", e); }
}
// the Graphics card of the Landscape page: a switch per kind of ground and entourage (on = shown where elements show it), its colour
// in the dot (own colours: the built-in look); the dot opens a few colours, a picker and "Own"
let ldGfxPopKey = null;
function ldGfxSet(grp, k, f) { ldSnap(); land.gfx ||= {}; land.gfx[grp] ||= {}; const o = { ...(land.gfx[grp][k] || {}) }; f(o); if (!o.off) delete o.off; if (!o.col) delete o.col; if (!o.mix?.length) delete o.mix;
  if (Object.keys(o).length) land.gfx[grp][k] = o; else delete land.gfx[grp][k]; ldCommit(); }
function ldGfxRender() {
  const box = $("ld_gfxG"); if (!box) return;
  for (const [grp, list, el] of [["g", LD_GFX_GROUND, "ld_gfxG"], ["e", LD_GFX_ENT, "ld_gfxE"]]) {
    const S = land.gfx?.[grp] || {};
    $(el).innerHTML = list.map(([k, n, base]) => { const o = S[k] || {}, on = !o.off;
      const bg = o.mix?.length ? `conic-gradient(${o.mix.map((c, i) => `${c} ${i / o.mix.length * 360}deg ${(i + 1) / o.mix.length * 360}deg`).join(",")})` : o.col || base;
      return `<span class="tg${on ? " on" : ""}${o.col || o.mix ? "" : " own"}"><button class="tgb" data-gk="${grp}:${k}" title="${on ? `Shown where an element shows it. Click to hide ${n.toLowerCase()} everywhere` : `Hidden everywhere. Click to show`}">${n}</button><button class="dot${ldGfxPopKey === grp + ":" + k ? " open" : ""}" data-gd="${grp}:${k}" style="background:${bg}" title="${o.mix ? "A mix of colours (click to change)" : o.col ? "Colour (click to change)" : "Own colours (click to choose)"}"></button></span>`; }).join("");
  }
  const any = !!(land.gfx && (Object.keys(land.gfx.g || {}).length || Object.keys(land.gfx.e || {}).length));
  $("ld_gfxReset").classList.toggle("hidden", !any);
  const pop = $("ld_gfxPop"); pop.classList.toggle("hidden", !ldGfxPopKey);
  if (ldGfxPopKey) {
    const [grp, k] = ldGfxPopKey.split(":"), base = (grp === "g" ? LD_GFX_GROUND : LD_GFX_ENT).find(q => q[0] === k)?.[2] || "#cccccc", cur = land.gfx?.[grp]?.[k]?.col || null;
    const cols = [base, "#ffffff", "#ececea", "#d1d1d6", "#a1a1a6", "#5f5f63", "#2c2c2e"];
    $("ld_gfxSw").innerHTML = cols.map(c => `<button data-gc="${c}" class="${cur === c ? "on" : ""}" style="background:${c}" title="${c === base ? "The usual colour, one for all" : c}"></button>`).join("") +
      `<span class="ownwrap"><input type="color" id="ld_gfxPick" value="${cur || base}" title="Any colour"></span><button class="ownc${cur || land.gfx?.[grp]?.[k]?.mix ? "" : " on"}" data-gc="" title="Their own colours (each thing a little different)">Own</button>`;
    const mixable = grp === "e" || LD_GFX_MIXABLE[k], mx = land.gfx?.[grp]?.[k]?.mix || null, eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    $("ld_gfxMix").classList.toggle("hidden", !mixable);
    if (mixable) {
      const M = ldMixesOf(k), A = mx?.[0] || base, B = mx?.[mx.length - 1] || ldShade(base, 0.7);
      $("ld_gfxMix").innerHTML = `<span class="mixlbl">Mix</span>` + M.map(([n, cols], i) => `<button class="mixb${mx && eq(mx, cols) ? " on" : ""}" data-gm="${i}" title="${n}">${cols.map(c => `<i style="background:${c}"></i>`).join("")}</button>`).join("") +
        `<span class="mixft" title="Your own mix: first and last colour, five colours between"><input type="color" id="ld_gfxA" value="${A}"><input type="color" id="ld_gfxB" value="${B}"></span>`;
    }
  }
}
function ldGfxWire() {
  const card = $("ld_gfxCard"); if (!card || card.dataset.w) return; card.dataset.w = 1;
  card.addEventListener("click", ev => {
    const t = ev.target.closest("button"); if (!t) return;
    if (t.dataset.gk) { const [grp, k] = t.dataset.gk.split(":"); ldGfxSet(grp, k, o => { o.off = !o.off; }); return; }
    if (t.dataset.gd) { ldGfxPopKey = ldGfxPopKey === t.dataset.gd ? null : t.dataset.gd; ldGfxRender(); return; }
    if (t.dataset.gc != null && ldGfxPopKey) { const [grp, k] = ldGfxPopKey.split(":"); ldGfxSet(grp, k, o => { o.col = t.dataset.gc || null; delete o.mix; }); return; }
    if (t.dataset.gm != null && ldGfxPopKey) { const [grp, k] = ldGfxPopKey.split(":"), cols = ldMixesOf(k)[+t.dataset.gm]?.[1]; if (cols) ldGfxSet(grp, k, o => { o.mix = cols.slice(); delete o.col; }); return; }
    if (t.id === "ld_gfxReset") { ldSnap(); delete land.gfx; ldGfxPopKey = null; ldCommit(); }
  });
  card.addEventListener("change", ev => {
    if (!ldGfxPopKey) return; const [grp, k] = ldGfxPopKey.split(":");
    if (ev.target.id === "ld_gfxPick") { const v = ev.target.value; ldGfxSet(grp, k, o => { o.col = v; delete o.mix; }); }
    if (ev.target.id === "ld_gfxA" || ev.target.id === "ld_gfxB") {          // own mix: five colours from the first to the last
      const A = $("ld_gfxA").value, B = $("ld_gfxB").value, cols = typeof rangeCols === "function" ? rangeCols(A, B, 5) : [A, B];
      ldGfxSet(grp, k, o => { o.mix = cols; delete o.col; });
    }
  });
function ldExpose() { if (location.hostname === "localhost" || location.hostname === "127.0.0.1") window.__ld = { ldMeshes, ldApplyGfx, ldKeepOff, ldPgrid, ldCommit, ldIslSet, ldIslAdd, ldPlayModel, ldBushModel, ldTerSet, ldTerAdd, ldTerShape, ldFaceAt, ldAdd, lists: ldLists, ldCoverOf, ldPvPlan, ldItemCentre, ldPartCentre, ldPartNames, ldFillet, ldVegStyle, get part() { return ldPv.part; }, get ground() { return ldGround; }, get planAlive() { return ldPlanAlive; }, get planAck() { return ldPlanAck; }, get land() { return land; }, get open() { return ldOpen; }, get scene() { return ldScene; }, get bld() { return ldBld; }, get cores() { return ldCoreList; }, get coreInfo() { return ldCoreInfo; }, get edits() { return ldEdits; }, ldDrawn, ldPv, ldPvS, ldEd, ldUndo, ldHandles, ldBuilder, ldPlan, ldMeshes, ldTreeModel, ldPersonModel, ldBikeModel, ldCarModel }; }   // tests
// ---------- Export DXF (Tools page) ----------
// The model as clean lines in an AutoCAD .dxf (R2000): a layer per kind of thing, 1 unit = 1 m (or 1 mm), in the project's
// coordinates (Forma's local metres + the project's refPoint; LKS94 when the project is in EPSG:3346) or local ones.
// Plan = closed polylines seen from above at height 0 (contours at their own height); 3D = the edges of buildings at their heights.
// The user picks the layers (chips). Nothing is drawn in Forma and nothing is kept in the project; the choices stay in the browser.
const DX_KEY = "pupa-dxf-v2";
const DX_CHIPS = [
  ["opt", "Proposal", "Proposal buildings: outline seen from above; roof lines on their own layer"],
  ["base", "Base", "Base buildings: outline seen from above; roof lines on their own layer"],
  ["gen", "Generic", "Generic models (context, imported models): outline seen from above"],
  ["veg", "Trees", "Vegetation: a circle per tree, as wide as its crown; larger planting as its outline"],
  ["site", "Site limits", "Site limits"],
  ["road", "Roads", "Roads"],
  ["zone", "Zones", "Zones"],
  ["cont", "Contours", "Terrain contour lines, each at its own height; every fifth on its own layer"],
  ["land", "Landscape", "Landscape elements of this panel: zones, green, paths, play, terraces, water, trees"],
  ["cs", "Constraints", "Building constraints: boundary, split lines, edges of the volume"],
  ["gis", "GIS", "GIS vector layers that are shown: a DXF layer each, offsets on their own layer"],
];
const DX_DEF = () => ({ on: { opt: true, base: true, gen: true, veg: true, site: true, road: true, zone: false, cont: false, land: true, cs: true, gis: false }, view: "plan", crs: "lks", unit: "m", ci: 1, fmt: "r12" });
let dx = DX_DEF(), dxBusy = false, dxLast = null;
const DX_DEV = location.hostname === "localhost" || location.hostname === "127.0.0.1";
try { const s = JSON.parse(localStorage.getItem(sKey(DX_KEY)) || "null"); if (s) dx = { ...dx, ...s, on: { ...dx.on, ...(s.on || {}) } }; } catch {}
const dxSave = () => { try { localStorage.setItem(sKey(DX_KEY), JSON.stringify(dx)); } catch {} };
// a layer name AutoCAD takes anywhere: letters without accents, digits, - and _
const dxName = s => String(s).normalize("NFD").replace(/\p{M}/gu, "").replace(/[^A-Za-z0-9$-]+/g, "_").replace(/^_+|_+$/g, "").toUpperCase().slice(0, 60) || "LAYER";

// points that repeat or lie on the straight line between their neighbours are dropped (5 mm)
function dxClean(pts, closed) {
  const P = [];
  for (const p of pts) { const q = P[P.length - 1]; if (!q || Math.hypot(p[0] - q[0], p[1] - q[1]) > 0.005) P.push(p); }
  if (closed && P.length > 1 && Math.hypot(P[0][0] - P[P.length - 1][0], P[0][1] - P[P.length - 1][1]) <= 0.005) P.pop();
  const n = P.length; if (n < 3) return P;
  const out = [];
  for (let i = 0; i < n; i++) {
    const b = P[i], a = out.length ? out[out.length - 1] : closed ? P[n - 1] : null, c = i + 1 < n ? P[i + 1] : closed ? (out[0] || P[0]) : null;
    if (a && c) {
      const L = Math.hypot(c[0] - a[0], c[1] - a[1]), dot = (b[0] - a[0]) * (c[0] - b[0]) + (b[1] - a[1]) * (c[1] - b[1]);
      if (L > 1e-9 && dot > 0 && Math.abs((c[0] - a[0]) * (a[1] - b[1]) - (a[0] - b[0]) * (c[1] - a[1])) / L < 0.005) continue;
    }
    out.push(b);
  }
  return out;
}
// loose segments [[a, b], …] joined into lines; a line stops where three or more meet; the same segment twice counts once
function dxChain(segs) {
  const K = p => Math.round(p[0] * 100) + "," + Math.round(p[1] * 100), adj = new Map(), seen = new Set(), list = [];
  for (const [a, b] of segs) {
    const ka = K(a), kb = K(b); if (ka === kb) continue;
    const id = ka < kb ? ka + "|" + kb : kb + "|" + ka; if (seen.has(id)) continue; seen.add(id);
    const e = { a, b, ka, kb, u: false }; list.push(e);
    for (const k of [ka, kb]) (adj.get(k) || adj.set(k, []).get(k)).push(e);
  }
  const out = [];
  const grow = e0 => {
    e0.u = true; const line = [e0.a, e0.b], ends = [e0.ka, e0.kb];
    for (const d of [1, 0]) for (;;) {
      const k = ends[d], c = adj.get(k); if (c.length !== 2) break;
      const nx = c.find(x => !x.u); if (!nx) break; nx.u = true;
      const far = nx.ka === k ? [nx.b, nx.kb] : [nx.a, nx.ka];
      if (d) line.push(far[0]); else line.unshift(far[0]); ends[d] = far[1];
    }
    const closed = line.length > 3 && ends[0] === ends[1]; if (closed) line.pop();
    out.push({ pts: line, closed });
  };
  for (const e of list) if (!e.u && (adj.get(e.ka).length !== 2 || adj.get(e.kb).length !== 2)) grow(e);   // from ends and junctions first
  for (const e of list) if (!e.u) grow(e);                                                                 // what is left are rings
  return out;
}
// lines inside a building's outline seen from above (ridges, valleys, edges of leaning walls): its geometry edges, flat,
// without the upright ones and without those that lie on the outline
function dxRoof(t, O) {
  const S = []; for (const o of O) { const n = o.pts.length; for (let i = 0; i < (o.closed ? n : n - 1); i++) S.push([o.pts[i], o.pts[(i + 1) % n]]); }
  const fe = featureEdges(t).outline; if (fe.length * S.length > 1e6) return [];
  const near = (p, s) => { const [a, b] = s, vx = b[0] - a[0], vy = b[1] - a[1], L2 = vx * vx + vy * vy, u = L2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * vx + (p[1] - a[1]) * vy) / L2)) : 0;
    return Math.hypot(p[0] - a[0] - u * vx, p[1] - a[1] - u * vy) < 0.03; };
  return dxChain(fe.filter(([p, r]) => Math.hypot(r[0] - p[0], r[1] - p[1]) > 0.03 && ![0, 0.25, 0.5, 0.75, 1].every(u => { const m = [p[0] + (r[0] - p[0]) * u, p[1] + (r[1] - p[1]) * u]; return S.some(s => near(m, s)); })));
}

// everything that goes into the file: E = [{ t: "pl" | "ln" | "ci" | "pt", l: layer, … }] in Forma's local metres, LY = layer -> colour number
async function dxCollect() {
  const E = [], LY = new Map(), D3 = dx.view === "3d", on = dx.on;
  const lay = (name, aci) => { if (!LY.has(name)) LY.set(name, aci); return name; };
  const pl = (name, aci, pts, closed, z = 0) => { pts = dxClean((pts || []).filter(q => q && isFinite(q[0]) && isFinite(q[1])), closed); if (pts.length < 2) return; E.push({ t: "pl", l: lay(name, aci), pts, closed: closed && pts.length > 2, z }); };
  const ln = (name, aci, a, b) => { if (Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) > 0.005) E.push({ t: "ln", l: lay(name, aci), a, b }); };
  const ci = (name, aci, c, r) => { if (isFinite(c[0]) && isFinite(c[1]) && r > 0) E.push({ t: "ci", l: lay(name, aci), c, r }); };
  const say = t => status("DXF: " + t);
  const cat = async c => { try { return await ask(Forma.geometry.getPathsByCategory({ category: c }), 15000); } catch { return []; } };
  const flat = a => { const o = []; for (let i = 0; i + 1 < a.length; i += 2) o.push([a[i], a[i + 1]]); return o; };
  say("reading the model…");
  try { if (!groupsLoaded) await loadGroups(true); } catch (e) { console.warn("dxf groups", e); }
  // buildings and generic models from their own triangles
  const solids = async (paths, pre, aci, roof, what) => {
    const list = [...new Set(paths || [])]; let done = 0;
    await pool(list, TRI_POOL, async p => {
      const t = await triOf(p); if (++done % 50 === 0) { say(`${what} ${done}/${list.length}…`); await breathe(); }
      if (!t) return;
      if (D3) { for (const [a, b] of featureEdges(t).outline) ln(pre + "-EDGES", aci, a, b); return; }
      const O = csOutline(t); for (const o of O) pl(pre + "-OUTLINE", aci, o.pts, o.closed);
      if (roof) for (const o of dxRoof(t, O)) pl(pre + "-ROOF", 9, o.pts, o.closed);
    });
  };
  // things Forma keeps as a shape on the ground: footprint, else the outline of the model
  const foot = async (paths, name, aci) => pool([...new Set(paths || [])], 8, async p => {
    const f = await ask(Forma.geometry.getFootprint({ path: p }), 8000).catch(() => null);
    const rings = f?.type === "MultiPolygon" ? f.coordinates.flat() : f?.type === "Polygon" ? f.coordinates.length && Array.isArray(f.coordinates[0][0]) ? f.coordinates : [f.coordinates] : f?.type === "LineString" ? [f.coordinates] : [];
    if (rings.length) { for (const c of rings) pl(name, aci, (c || []).map(q => [q[0], q[1]]), f.type !== "LineString"); return; }
    const t = await triOf(p); if (t) for (const o of csOutline(t)) pl(name, aci, o.pts, o.closed);
  });
  if (on.opt) await solids(groups.opt, "FORMA-PROPOSAL", 7, true, "proposal buildings");
  if (on.base) await solids(groups.base, "FORMA-BASE", 8, true, "base buildings");
  if (on.gen) {
    try {
      const tree = treeInfo || await readTree(), own = new Set(cs.items.map(i => i.el).filter(Boolean));
      const gen = (groups.gen.length ? groups.gen : genericPaths(tree, await cat("generic"), [...groupsAll.opt, ...groupsAll.base], groups.vegAll)).filter(p => !own.has(p));
      await solids(gen, "FORMA-GENERIC", 8, false, "generic models");
    } catch (e) { console.warn("dxf generic", e); }
  }
  if (on.veg) {
    try {
      const vp = [...new Set([...(groups.vegAll || []), ...[...(vegKids?.values?.() || [])].flat()])];
      const par = new Set(); for (const p of vp) for (let i = p.lastIndexOf("/"); i > 0; i = p.lastIndexOf("/", i - 1)) par.add(p.slice(0, i));
      const leaf = vp.filter(p => !par.has(p)); let done = 0;
      // a tree = a circle as wide as its crown; larger vegetation (areas, hedges) = its outline
      await pool(leaf, TRI_POOL, async p => {
        const t = await triOf(p); if (++done % 200 === 0) { say(`trees ${done}/${leaf.length}…`); await breathe(); }
        if (!t) return;
        let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (let i = 0; i + 2 < t.length; i += 3) { if (t[i] < x0) x0 = t[i]; if (t[i] > x1) x1 = t[i]; if (t[i + 1] < y0) y0 = t[i + 1]; if (t[i + 1] > y1) y1 = t[i + 1]; }
        if (Math.max(x1 - x0, y1 - y0) > 25) { for (const o of csOutline(t)) pl("FORMA-VEGETATION", 3, o.pts, o.closed); return; }
        ci("FORMA-VEGETATION", 3, [(x0 + x1) / 2, (y0 + y1) / 2], Math.max(0.5, (x1 - x0 + y1 - y0) / 4));
      });
    } catch (e) { console.warn("dxf trees", e); }
  }
  if (on.site) await foot(await cat("site_limit"), "FORMA-SITE-LIMIT", 1);
  if (on.road) await foot(await cat("road"), "FORMA-ROAD", 252);
  if (on.zone) await foot(await cat("zone"), "FORMA-ZONE", 6);
  // terrain contour lines, each at its height
  if (on.cont) {
    say("terrain…");
    const step = +dx.ci > 0 ? +dx.ci : 1, out = [];
    for (const t of (await trisOf(await cat("terrain"))).filter(Boolean)) {
      for (let i = 0; i + 8 < t.length; i += 9) tpSlice(t[i], t[i + 1], t[i + 2], t[i + 3], t[i + 4], t[i + 5], t[i + 6], t[i + 7], t[i + 8], step, out);
      await breathe();
      if (out.length > 5 * 1.2e6) throw new Error(`more than 1.2 million contour pieces: choose a larger contour step than ${step} m`);
    }
    const by = new Map();
    for (let i = 0; i < out.length; i += 5) { const k = out[i + 4]; (by.get(k) || by.set(k, []).get(k)).push([[out[i], out[i + 1]], [out[i + 2], out[i + 3]]]); }
    let done = 0;
    for (const [k, segs] of by) {
      const major = ((k % 5) + 5) % 5 === 0;
      for (const o of dxChain(segs)) pl(major ? "FORMA-TERRAIN-CONTOUR-MAJOR" : "FORMA-TERRAIN-CONTOUR", major ? 32 : 33, o.pts, o.closed, Math.round(k * step * 1000) / 1000);
      if (++done % 10 === 0) { say(`contour lines ${done}/${by.size}…`); await breathe(); }
    }
  }
  // the Landscape page's elements
  if (on.land && land.on !== false) {
    const ring = o => { const r = Array.isArray(o) ? o : o?.P || o?.pts || o?.C; return Array.isArray(r) && r.length > 1 && Array.isArray(r[0]) && typeof r[0][0] === "number" ? r : null; };
    const KIND = { greens: ["GREEN", 82], islands: ["GREEN", 82], planting: ["GREEN", 82], play: ["PLAY", 30], terraces: ["TERRACE", 40], water: ["WATER", 5] };
    for (const it of land.items) {
      try {
        if (!ldVis(it)) continue; const R = ldPlanRaw(it), G = R?.geo; if (!G) continue;
        if (ring(G.Z)) pl("FORMA-LANDSCAPE-ZONE", 2, G.Z, true);
        for (const [k, [nm, aci]] of Object.entries(KIND)) for (const o of G[k] || []) { const r = ring(o); if (r) pl("FORMA-LANDSCAPE-" + nm, aci, r, true); }
        for (const p of G.paths || []) { const r = ring(p); if (r) pl("FORMA-LANDSCAPE-PATH-AXIS", 9, r, false); }
        for (const i of R.inst || []) if (i.k === "tree") ci("FORMA-LANDSCAPE-TREE", 92, [i.x, i.y], Math.max(0.5, (+i.d || 4) / 2));
      } catch (e) { console.warn("dxf landscape", e); }
    }
  }
  // building constraints: boundary and split lines; the volume's edges when it has been built in this panel
  if (on.cs) for (const it of cs.items) {
    if (it.on === false || !it.pts?.length) continue;
    pl("FORMA-CONSTRAINT-BOUNDARY", 6, it.pts, true);
    for (const l of it.lines || []) pl("FORMA-CONSTRAINT-SPLIT", 6, l.pts, false);
    let L = null; try { L = csBuilt.get(csSig(it))?.lines; } catch {}
    if (L && D3) for (const [a, b] of L) ln("FORMA-CONSTRAINT-VOLUME", 210, a, b);
    else if (L) for (const o of dxChain(L.filter(([a, b]) => Math.hypot(b[0] - a[0], b[1] - a[1]) > 0.03))) pl("FORMA-CONSTRAINT-VOLUME", 210, o.pts, o.closed);
  }
  // GIS vector layers that are shown
  if (on.gis && !gis.off) {
    try {
      const area = await gisArea(), seen = new Set();
      for (const { it } of gisVisible()) for (const k of (it.t === "map" ? gisOnKeys(it.s) : [it.k]).filter(isVec)) {
        if (seen.has(k)) continue; seen.add(k);
        const nm = "GIS-" + dxName(leafInfo(k)?.name || k); say(`${leafInfo(k)?.name || "GIS layer"}…`);
        let fs = []; try { fs = await gisFeatures(k, area); } catch (e) { console.warn("dxf gis", k, e); continue; }
        for (const f of fs) {
          if (f.g === "A") for (const r of f.r) pl(nm, 4, flat(r), true);
          else if (f.g === "L") pl(nm, 4, flat(f.p), false);
          else if (f.g === "P" && isFinite(f.p[0]) && isFinite(f.p[1])) E.push({ t: "pt", l: lay(nm, 4), p: [f.p[0], f.p[1]] });
        }
        try { for (const o of await gisOffsets(k, fs, area)) pl(nm + "-OFFSET", 140, flat(o.p), true); } catch {}
      }
    } catch (e) { console.warn("dxf gis", e); }
  }
  return { E, LY };
}

// the file. o = { tf: local [x, y] -> file [x, y] in metres (null = as they are), f: 1 = m, 1000 = mm, fmt: "r12" | "2000" }
// "r12": DXF R12 (AC1009), the oldest and simplest form, which every CAD program reads: layers with colours, POLYLINE / LINE / CIRCLE / POINT;
//        no unit in the file. "2000": DXF 2000 (AC1015) inside the frame of an empty drawing written by ezdxf (DX_SKEL, made by
//        dev/make_dxf_skeleton.py), with LWPOLYLINE and the unit ($INSUNITS). The first 2000 file, with a frame written by hand,
//        did not open (Tadas, 14 Dec 14:23); that frame is gone.
function dxWrite(E, LY, o) {
  const f = o.f || 1, dec = f === 1 ? 4 : 1, N = v => String(+v.toFixed(dec)), R12 = o.fmt !== "2000";
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, h = 0x100, skipped = 0;
  const XY = (p, r = 0) => { const q = o.tf ? o.tf(p) : p, x = q[0] * f, y = q[1] * f; if (!isFinite(x) || !isFinite(y)) return null; r *= f;
    if (x - r < x0) x0 = x - r; if (x + r > x1) x1 = x + r; if (y - r < y0) y0 = y - r; if (y + r > y1) y1 = y + r; return [N(x), N(y)]; };
  const Z = v => N((isFinite(v) ? v : 0) * f), H = () => (h++).toString(16).toUpperCase();
  const B = [];
  if (R12) { const short = new Map(); let i = 0; for (const n of [...LY.keys()]) if (n.length > 31) short.set(n, n.slice(0, 27) + "-" + (++i));   // R12 layer names: 31 characters
    if (short.size) { E = E.map(e => short.has(e.l) ? { ...e, l: short.get(e.l) } : e); LY = new Map([...LY].map(([n, c]) => [short.get(n) || n, c])); } }
  for (const e of E) {
    const head = (t, sub) => R12 ? `  0\n${t}\n  8\n${e.l}\n` : `  0\n${t}\n  5\n${H()}\n330\n17\n100\nAcDbEntity\n  8\n${e.l}\n100\n${sub}\n`;
    if (e.t === "pl") {
      const P = e.pts.map(p => XY(p)); if (P.includes(null) || P.length < 2) { skipped++; continue; }
      if (R12) { let s = head("POLYLINE") + ` 66\n1\n 10\n0\n 20\n0\n 30\n${Z(e.z)}\n 70\n${e.closed ? 1 : 0}\n`; for (const q of P) s += `  0\nVERTEX\n  8\n${e.l}\n 10\n${q[0]}\n 20\n${q[1]}\n 30\n${Z(e.z)}\n`; B.push(s + `  0\nSEQEND\n  8\n${e.l}\n`); }
      else { let s = head("LWPOLYLINE", "AcDbPolyline") + ` 90\n${P.length}\n 70\n${e.closed ? 1 : 0}\n 38\n${Z(e.z)}\n`; for (const q of P) s += ` 10\n${q[0]}\n 20\n${q[1]}\n`; B.push(s); }
    } else if (e.t === "ln") { const a = XY(e.a), b = XY(e.b); if (!a || !b) { skipped++; continue; } B.push(head("LINE", "AcDbLine") + ` 10\n${a[0]}\n 20\n${a[1]}\n 30\n${Z(e.a[2])}\n 11\n${b[0]}\n 21\n${b[1]}\n 31\n${Z(e.b[2])}\n`); }
    else if (e.t === "ci") { const c = XY(e.c, e.r); if (!c || !isFinite(e.r)) { skipped++; continue; } B.push(head("CIRCLE", "AcDbCircle") + ` 10\n${c[0]}\n 20\n${c[1]}\n 30\n0\n 40\n${N(e.r * f)}\n`); }
    else if (e.t === "pt") { const c = XY(e.p); if (!c) { skipped++; continue; } B.push(head("POINT", "AcDbPoint") + ` 10\n${c[0]}\n 20\n${c[1]}\n 30\n0\n`); }
  }
  if (!isFinite(x0)) { x0 = y0 = 0; x1 = y1 = 1; }
  const names = [...LY.keys()].sort();
  if (R12) {
    const head = ["  0\nSECTION\n  2\nHEADER\n  9\n$ACADVER\n  1\nAC1009\n  9\n$INSBASE\n 10\n0\n 20\n0\n 30\n0\n",
      `  9\n$EXTMIN\n 10\n${N(x0)}\n 20\n${N(y0)}\n 30\n0\n  9\n$EXTMAX\n 10\n${N(x1)}\n 20\n${N(y1)}\n 30\n0\n  0\nENDSEC\n`,
      `  0\nSECTION\n  2\nTABLES\n  0\nTABLE\n  2\nLTYPE\n 70\n1\n  0\nLTYPE\n  2\nCONTINUOUS\n 70\n0\n  3\nSolid line\n 72\n65\n 73\n0\n 40\n0\n  0\nENDTAB\n`,
      `  0\nTABLE\n  2\nLAYER\n 70\n${names.length + 1}\n  0\nLAYER\n  2\n0\n 70\n0\n 62\n7\n  6\nCONTINUOUS\n`,
      ...names.map(n => `  0\nLAYER\n  2\n${n}\n 70\n0\n 62\n${LY.get(n)}\n  6\nCONTINUOUS\n`),
      "  0\nENDTAB\n  0\nENDSEC\n  0\nSECTION\n  2\nBLOCKS\n  0\nENDSEC\n  0\nSECTION\n  2\nENTITIES\n"];
    return { parts: [...head, ...B, "  0\nENDSEC\n  0\nEOF\n"], skipped };
  }
  const lay = names.map(n => `  0\nLAYER\n  5\n${H()}\n330\n1\n100\nAcDbSymbolTableRecord\n100\nAcDbLayerTableRecord\n  2\n${n}\n 70\n0\n 62\n${LY.get(n)}\n  6\nContinuous\n370\n-3\n390\n13\n`).join("");
  const V = { X0: N(x0), Y0: N(y0), X1: N(x1), Y1: N(y1), UNITS: f === 1 ? 6 : 4, SEED: H(), NLAY: names.length + 2, LAYERS: lay, CX: N((x0 + x1) / 2), CY: N((y0 + y1) / 2), VH: N(Math.max(y1 - y0, (x1 - x0) / 1.34, 1) * 1.1) };
  const [a, b] = DX_SKEL.split("@ENTS@");
  return { parts: [a.replace(/@([A-Z0-9]+)@/g, (m, k) => V[k] ?? m), ...B, b], skipped };
}
const DX_SKEL = "  0\nSECTION\n  2\nHEADER\n  9\n$ACADVER\n  1\nAC1015\n  9\n$ACADMAINTVER\n 70\n6\n  9\n$DWGCODEPAGE\n  3\nANSI_1252\n  9\n$INSBASE\n 10\n0.0\n 20\n0.0\n 30\n0.0\n  9\n$EXTMIN\n 10\n@X0@\n 20\n@Y0@\n 30\n0.0\n  9\n$EXTMAX\n 10\n@X1@\n 20\n@Y1@\n 30\n0.0\n  9\n$LIMMIN\n 10\n0.0\n 20\n0.0\n  9\n$LIMMAX\n 10\n420.0\n 20\n297.0\n  9\n$ORTHOMODE\n 70\n0\n  9\n$REGENMODE\n 70\n1\n  9\n$FILLMODE\n 70\n1\n  9\n$QTEXTMODE\n 70\n0\n  9\n$MIRRTEXT\n 70\n1\n  9\n$LTSCALE\n 40\n1.0\n  9\n$ATTMODE\n 70\n1\n  9\n$TEXTSIZE\n 40\n2.5\n  9\n$TRACEWID\n 40\n1.0\n  9\n$TEXTSTYLE\n  7\nStandard\n  9\n$CLAYER\n  8\n0\n  9\n$CELTYPE\n  6\nByLayer\n  9\n$CECOLOR\n 62\n256\n  9\n$CELTSCALE\n 40\n1.0\n  9\n$DISPSILH\n 70\n0\n  9\n$DIMSCALE\n 40\n1.0\n  9\n$DIMASZ\n 40\n2.5\n  9\n$DIMEXO\n 40\n0.625\n  9\n$DIMDLI\n 40\n3.75\n  9\n$DIMRND\n 40\n0.0\n  9\n$DIMDLE\n 40\n0.0\n  9\n$DIMEXE\n 40\n1.25\n  9\n$DIMTP\n 40\n0.0\n  9\n$DIMTM\n 40\n0.0\n  9\n$DIMTXT\n 40\n2.5\n  9\n$DIMCEN\n 40\n2.5\n  9\n$DIMTSZ\n 40\n0.0\n  9\n$DIMTOL\n 70\n0\n  9\n$DIMLIM\n 70\n0\n  9\n$DIMTIH\n 70\n0\n  9\n$DIMTOH\n 70\n0\n  9\n$DIMSE1\n 70\n0\n  9\n$DIMSE2\n 70\n0\n  9\n$DIMTAD\n 70\n1\n  9\n$DIMZIN\n 70\n8\n  9\n$DIMBLK\n  1\n\n  9\n$DIMASO\n 70\n1\n  9\n$DIMSHO\n 70\n1\n  9\n$DIMPOST\n  1\n\n  9\n$DIMAPOST\n  1\n\n  9\n$DIMALT\n 70\n0\n  9\n$DIMALTD\n 70\n3\n  9\n$DIMALTF\n 40\n0.03937007874\n  9\n$DIMLFAC\n 40\n1.0\n  9\n$DIMTOFL\n 70\n1\n  9\n$DIMTVP\n 40\n0.0\n  9\n$DIMTIX\n 70\n0\n  9\n$DIMSOXD\n 70\n0\n  9\n$DIMSAH\n 70\n0\n  9\n$DIMBLK1\n  1\n\n  9\n$DIMBLK2\n  1\n\n  9\n$DIMSTYLE\n  2\nISO-25\n  9\n$DIMCLRD\n 70\n0\n  9\n$DIMCLRE\n 70\n0\n  9\n$DIMCLRT\n 70\n0\n  9\n$DIMTFAC\n 40\n1.0\n  9\n$DIMGAP\n 40\n0.625\n  9\n$DIMJUST\n 70\n0\n  9\n$DIMSD1\n 70\n0\n  9\n$DIMSD2\n 70\n0\n  9\n$DIMTOLJ\n 70\n0\n  9\n$DIMTZIN\n 70\n8\n  9\n$DIMALTZ\n 70\n0\n  9\n$DIMALTTZ\n 70\n0\n  9\n$DIMUPT\n 70\n0\n  9\n$DIMDEC\n 70\n2\n  9\n$DIMTDEC\n 70\n2\n  9\n$DIMALTU\n 70\n2\n  9\n$DIMALTTD\n 70\n3\n  9\n$DIMTXSTY\n  7\nStandard\n  9\n$DIMAUNIT\n 70\n0\n  9\n$DIMADEC\n 70\n0\n  9\n$DIMALTRND\n 40\n0.0\n  9\n$DIMAZIN\n 70\n0\n  9\n$DIMDSEP\n 70\n44\n  9\n$DIMATFIT\n 70\n3\n  9\n$DIMFRAC\n 70\n0\n  9\n$DIMLDRBLK\n  1\n\n  9\n$DIMLUNIT\n 70\n2\n  9\n$DIMLWD\n 70\n-2\n  9\n$DIMLWE\n 70\n-2\n  9\n$DIMTMOVE\n 70\n0\n  9\n$LUNITS\n 70\n2\n  9\n$LUPREC\n 70\n4\n  9\n$SKETCHINC\n 40\n1.0\n  9\n$FILLETRAD\n 40\n10.0\n  9\n$AUNITS\n 70\n0\n  9\n$AUPREC\n 70\n2\n  9\n$MENU\n  1\n.\n  9\n$ELEVATION\n 40\n0.0\n  9\n$PELEVATION\n 40\n0.0\n  9\n$THICKNESS\n 40\n0.0\n  9\n$LIMCHECK\n 70\n0\n  9\n$CHAMFERA\n 40\n0.0\n  9\n$CHAMFERB\n 40\n0.0\n  9\n$CHAMFERC\n 40\n0.0\n  9\n$CHAMFERD\n 40\n0.0\n  9\n$SKPOLY\n 70\n0\n  9\n$TDCREATE\n 40\n2461389.601215278\n  9\n$TDUCREATE\n 40\n2458532.153996898\n  9\n$TDUPDATE\n 40\n2461389.601215278\n  9\n$TDUUPDATE\n 40\n2458532.1544311\n  9\n$TDINDWG\n 40\n0.0\n  9\n$TDUSRTIMER\n 40\n0.0\n  9\n$USRTIMER\n 70\n1\n  9\n$ANGBASE\n 50\n0.0\n  9\n$ANGDIR\n 70\n0\n  9\n$PDMODE\n 70\n0\n  9\n$PDSIZE\n 40\n0.0\n  9\n$PLINEWID\n 40\n0.0\n  9\n$SPLFRAME\n 70\n0\n  9\n$SPLINETYPE\n 70\n6\n  9\n$SPLINESEGS\n 70\n8\n  9\n$HANDSEED\n  5\n@SEED@\n  9\n$SURFTAB1\n 70\n6\n  9\n$SURFTAB2\n 70\n6\n  9\n$SURFTYPE\n 70\n6\n  9\n$SURFU\n 70\n6\n  9\n$SURFV\n 70\n6\n  9\n$UCSBASE\n  2\n\n  9\n$UCSNAME\n  2\n\n  9\n$UCSORG\n 10\n0.0\n 20\n0.0\n 30\n0.0\n  9\n$UCSXDIR\n 10\n1.0\n 20\n0.0\n 30\n0.0\n  9\n$UCSYDIR\n 10\n0.0\n 20\n1.0\n 30\n0.0\n  9\n$UCSORTHOREF\n  2\n\n  9\n$UCSORTHOVIEW\n 70\n0\n  9\n$UCSORGTOP\n 10\n0.0\n 20\n0.0\n 30\n0.0\n  9\n$UCSORGBOTTOM\n 10\n0.0\n 20\n0.0\n 30\n0.0\n  9\n$UCSORGLEFT\n 10\n0.0\n 20\n0.0\n 30\n0.0\n  9\n$UCSORGRIGHT\n 10\n0.0\n 20\n0.0\n 30\n0.0\n  9\n$UCSORGFRONT\n 10\n0.0\n 20\n0.0\n 30\n0.0\n  9\n$UCSORGBACK\n 10\n0.0\n 20\n0.0\n 30\n0.0\n  9\n$PUCSBASE\n  2\n\n  9\n$PUCSNAME\n  2\n\n  9\n$PUCSORG\n 10\n0.0\n 20\n0.0\n 30\n0.0\n  9\n$PUCSXDIR\n 10\n1.0\n 20\n0.0\n 30\n0.0\n  9\n$PUCSYDIR\n 10\n0.0\n 20\n1.0\n 30\n0.0\n  9\n$PUCSORTHOREF\n  2\n\n  9\n$PUCSORTHOVIEW\n 70\n0\n  9\n$PUCSORGTOP\n 10\n0.0\n 20\n0.0\n 30\n0.0\n  9\n$PUCSORGBOTTOM\n 10\n0.0\n 20\n0.0\n 30\n0.0\n  9\n$PUCSORGLEFT\n 10\n0.0\n 20\n0.0\n 30\n0.0\n  9\n$PUCSORGRIGHT\n 10\n0.0\n 20\n0.0\n 30\n0.0\n  9\n$PUCSORGFRONT\n 10\n0.0\n 20\n0.0\n 30\n0.0\n  9\n$PUCSORGBACK\n 10\n0.0\n 20\n0.0\n 30\n0.0\n  9\n$USERI1\n 70\n0\n  9\n$USERI2\n 70\n0\n  9\n$USERI3\n 70\n0\n  9\n$USERI4\n 70\n0\n  9\n$USERI5\n 70\n0\n  9\n$USERR1\n 40\n0.0\n  9\n$USERR2\n 40\n0.0\n  9\n$USERR3\n 40\n0.0\n  9\n$USERR4\n 40\n0.0\n  9\n$USERR5\n 40\n0.0\n  9\n$WORLDVIEW\n 70\n1\n  9\n$SHADEDGE\n 70\n3\n  9\n$SHADEDIF\n 70\n70\n  9\n$TILEMODE\n 70\n1\n  9\n$MAXACTVP\n 70\n64\n  9\n$PINSBASE\n 10\n0.0\n 20\n0.0\n 30\n0.0\n  9\n$PLIMCHECK\n 70\n0\n  9\n$PEXTMIN\n 10\n1e+20\n 20\n1e+20\n 30\n1e+20\n  9\n$PEXTMAX\n 10\n-1e+20\n 20\n-1e+20\n 30\n-1e+20\n  9\n$PLIMMIN\n 10\n0.0\n 20\n0.0\n  9\n$PLIMMAX\n 10\n420.0\n 20\n297.0\n  9\n$UNITMODE\n 70\n0\n  9\n$VISRETAIN\n 70\n1\n  9\n$PLINEGEN\n 70\n0\n  9\n$PSLTSCALE\n 70\n1\n  9\n$TREEDEPTH\n 70\n3020\n  9\n$CMLSTYLE\n  2\nStandard\n  9\n$CMLJUST\n 70\n0\n  9\n$CMLSCALE\n 40\n20.0\n  9\n$PROXYGRAPHICS\n 70\n1\n  9\n$MEASUREMENT\n 70\n1\n  9\n$CELWEIGHT\n370\n-1\n  9\n$ENDCAPS\n280\n0\n  9\n$JOINSTYLE\n280\n0\n  9\n$LWDISPLAY\n290\n0\n  9\n$INSUNITS\n 70\n@UNITS@\n  9\n$HYPERLINKBASE\n  1\n\n  9\n$STYLESHEET\n  1\n\n  9\n$XEDIT\n290\n1\n  9\n$CEPSNTYPE\n380\n0\n  9\n$PSTYLEMODE\n290\n1\n  9\n$FINGERPRINTGUID\n  2\n{07453C47-618A-4883-9E22-14A99E90638A}\n  9\n$VERSIONGUID\n  2\n{53981797-5315-4466-AFFA-03C4651A800F}\n  9\n$EXTNAMES\n290\n1\n  9\n$PSVPSCALE\n 40\n0.0\n  9\n$OLESTARTUP\n290\n0\n  0\nENDSEC\n  0\nSECTION\n  2\nCLASSES\n  0\nCLASS\n  1\nACDBDICTIONARYWDFLT\n  2\nAcDbDictionaryWithDefault\n  3\nObjectDBX Classes\n 90\n0\n280\n0\n281\n0\n  0\nCLASS\n  1\nSUN\n  2\nAcDbSun\n  3\nSCENEOE\n 90\n1153\n280\n0\n281\n0\n  0\nCLASS\n  1\nVISUALSTYLE\n  2\nAcDbVisualStyle\n  3\nObjectDBX Classes\n 90\n4095\n280\n0\n281\n0\n  0\nCLASS\n  1\nMATERIAL\n  2\nAcDbMaterial\n  3\nObjectDBX Classes\n 90\n1153\n280\n0\n281\n0\n  0\nCLASS\n  1\nSCALE\n  2\nAcDbScale\n  3\nObjectDBX Classes\n 90\n1153\n280\n0\n281\n0\n  0\nCLASS\n  1\nTABLESTYLE\n  2\nAcDbTableStyle\n  3\nObjectDBX Classes\n 90\n4095\n280\n0\n281\n0\n  0\nCLASS\n  1\nMLEADERSTYLE\n  2\nAcDbMLeaderStyle\n  3\nACDB_MLEADERSTYLE_CLASS\n 90\n4095\n280\n0\n281\n0\n  0\nCLASS\n  1\nDICTIONARYVAR\n  2\nAcDbDictionaryVar\n  3\nObjectDBX Classes\n 90\n0\n280\n0\n281\n0\n  0\nCLASS\n  1\nCELLSTYLEMAP\n  2\nAcDbCellStyleMap\n  3\nObjectDBX Classes\n 90\n1152\n280\n0\n281\n0\n  0\nCLASS\n  1\nMENTALRAYRENDERSETTINGS\n  2\nAcDbMentalRayRenderSettings\n  3\nSCENEOE\n 90\n1024\n280\n0\n281\n0\n  0\nCLASS\n  1\nACDBDETAILVIEWSTYLE\n  2\nAcDbDetailViewStyle\n  3\nObjectDBX Classes\n 90\n1025\n280\n0\n281\n0\n  0\nCLASS\n  1\nACDBSECTIONVIEWSTYLE\n  2\nAcDbSectionViewStyle\n  3\nObjectDBX Classes\n 90\n1025\n280\n0\n281\n0\n  0\nCLASS\n  1\nRASTERVARIABLES\n  2\nAcDbRasterVariables\n  3\nISM\n 90\n0\n280\n0\n281\n0\n  0\nCLASS\n  1\nACDBPLACEHOLDER\n  2\nAcDbPlaceHolder\n  3\nObjectDBX Classes\n 90\n0\n280\n0\n281\n0\n  0\nCLASS\n  1\nLAYOUT\n  2\nAcDbLayout\n  3\nObjectDBX Classes\n 90\n0\n280\n0\n281\n0\n  0\nENDSEC\n  0\nSECTION\n  2\nTABLES\n  0\nTABLE\n  2\nVPORT\n  5\n8\n330\n0\n100\nAcDbSymbolTable\n 70\n1\n  0\nVPORT\n  5\n23\n330\n8\n100\nAcDbSymbolTableRecord\n100\nAcDbViewportTableRecord\n  2\n*Active\n 70\n0\n 10\n0.0\n 20\n0.0\n 11\n1.0\n 21\n1.0\n 12\n@CX@\n 22\n@CY@\n 13\n0.0\n 23\n0.0\n 14\n0.5\n 24\n0.5\n 15\n0.5\n 25\n0.5\n 16\n0.0\n 26\n0.0\n 36\n1.0\n 17\n0.0\n 27\n0.0\n 37\n0.0\n 40\n@VH@\n 41\n1.34\n 42\n50.0\n 43\n0.0\n 44\n0.0\n 50\n0.0\n 51\n0.0\n 71\n0\n 72\n1000\n 73\n1\n 74\n3\n 75\n0\n 76\n0\n 77\n0\n 78\n0\n281\n0\n 65\n0\n146\n0.0\n  0\nENDTAB\n  0\nTABLE\n  2\nLTYPE\n  5\n2\n330\n0\n100\nAcDbSymbolTable\n 70\n3\n  0\nLTYPE\n  5\n24\n330\n2\n100\nAcDbSymbolTableRecord\n100\nAcDbLinetypeTableRecord\n  2\nByBlock\n 70\n0\n  3\n\n 72\n65\n 73\n0\n 40\n0.0\n  0\nLTYPE\n  5\n25\n330\n2\n100\nAcDbSymbolTableRecord\n100\nAcDbLinetypeTableRecord\n  2\nByLayer\n 70\n0\n  3\n\n 72\n65\n 73\n0\n 40\n0.0\n  0\nLTYPE\n  5\n26\n330\n2\n100\nAcDbSymbolTableRecord\n100\nAcDbLinetypeTableRecord\n  2\nContinuous\n 70\n0\n  3\n\n 72\n65\n 73\n0\n 40\n0.0\n  0\nENDTAB\n  0\nTABLE\n  2\nLAYER\n  5\n1\n330\n0\n100\nAcDbSymbolTable\n 70\n@NLAY@\n  0\nLAYER\n  5\n27\n330\n1\n100\nAcDbSymbolTableRecord\n100\nAcDbLayerTableRecord\n  2\n0\n 70\n0\n 62\n7\n  6\nContinuous\n370\n-3\n390\n13\n  0\nLAYER\n  5\n28\n330\n1\n100\nAcDbSymbolTableRecord\n100\nAcDbLayerTableRecord\n  2\nDefpoints\n 70\n0\n 62\n7\n  6\nContinuous\n290\n0\n370\n-3\n390\n13\n@LAYERS@  0\nENDTAB\n  0\nTABLE\n  2\nSTYLE\n  5\n5\n330\n0\n100\nAcDbSymbolTable\n 70\n1\n  0\nSTYLE\n  5\n29\n330\n5\n100\nAcDbSymbolTableRecord\n100\nAcDbTextStyleTableRecord\n  2\nStandard\n 70\n0\n 40\n0.0\n 41\n1.0\n 50\n0.0\n 71\n0\n 42\n2.5\n  3\ntxt\n  4\n\n  0\nENDTAB\n  0\nTABLE\n  2\nVIEW\n  5\n7\n330\n0\n100\nAcDbSymbolTable\n 70\n0\n  0\nENDTAB\n  0\nTABLE\n  2\nUCS\n  5\n6\n330\n0\n100\nAcDbSymbolTable\n 70\n0\n  0\nENDTAB\n  0\nTABLE\n  2\nAPPID\n  5\n3\n330\n0\n100\nAcDbSymbolTable\n 70\n3\n  0\nAPPID\n  5\n2A\n330\n3\n100\nAcDbSymbolTableRecord\n100\nAcDbRegAppTableRecord\n  2\nACAD\n 70\n0\n  0\nAPPID\n  5\n2F\n330\n3\n100\nAcDbSymbolTableRecord\n100\nAcDbRegAppTableRecord\n  2\nHATCHBACKGROUNDCOLOR\n 70\n0\n  0\nAPPID\n  5\n30\n330\n3\n100\nAcDbSymbolTableRecord\n100\nAcDbRegAppTableRecord\n  2\nEZDXF\n 70\n0\n  0\nENDTAB\n  0\nTABLE\n  2\nDIMSTYLE\n  5\n4\n330\n0\n100\nAcDbSymbolTable\n 70\n1\n100\nAcDbDimStyleTable\n  0\nDIMSTYLE\n105\n2B\n330\n4\n100\nAcDbSymbolTableRecord\n100\nAcDbDimStyleTableRecord\n  2\nStandard\n 70\n0\n  3\n\n  4\n\n 40\n1.0\n 41\n2.5\n 42\n0.625\n 43\n3.75\n 44\n1.25\n 45\n0.0\n 46\n0.0\n 47\n0.0\n 48\n0.0\n140\n2.5\n141\n2.5\n142\n0.0\n143\n0.03937007874\n144\n1.0\n145\n0.0\n146\n1.0\n147\n0.625\n148\n0.0\n 71\n0\n 72\n0\n 73\n0\n 74\n0\n 75\n0\n 76\n0\n 77\n1\n 78\n8\n 79\n3\n170\n0\n171\n3\n172\n1\n173\n0\n174\n0\n175\n0\n176\n0\n177\n0\n178\n0\n179\n2\n271\n2\n272\n2\n273\n2\n274\n3\n275\n0\n276\n0\n277\n2\n278\n44\n279\n0\n280\n0\n281\n0\n282\n0\n283\n0\n284\n8\n285\n0\n286\n0\n288\n0\n289\n3\n371\n-2\n372\n-2\n  0\nENDTAB\n  0\nTABLE\n  2\nBLOCK_RECORD\n  5\n9\n330\n0\n100\nAcDbSymbolTable\n 70\n2\n  0\nBLOCK_RECORD\n  5\n17\n330\n9\n100\nAcDbSymbolTableRecord\n100\nAcDbBlockTableRecord\n  2\n*Model_Space\n340\n1A\n  0\nBLOCK_RECORD\n  5\n1B\n330\n9\n100\nAcDbSymbolTableRecord\n100\nAcDbBlockTableRecord\n  2\n*Paper_Space\n340\n1E\n  0\nENDTAB\n  0\nENDSEC\n  0\nSECTION\n  2\nBLOCKS\n  0\nBLOCK\n  5\n18\n330\n17\n100\nAcDbEntity\n  8\n0\n100\nAcDbBlockBegin\n  2\n*Model_Space\n 70\n0\n 10\n0.0\n 20\n0.0\n 30\n0.0\n  3\n*Model_Space\n  1\n\n  0\nENDBLK\n  5\n19\n330\n17\n100\nAcDbEntity\n  8\n0\n100\nAcDbBlockEnd\n  0\nBLOCK\n  5\n1C\n330\n1B\n100\nAcDbEntity\n  8\n0\n100\nAcDbBlockBegin\n  2\n*Paper_Space\n 70\n0\n 10\n0.0\n 20\n0.0\n 30\n0.0\n  3\n*Paper_Space\n  1\n\n  0\nENDBLK\n  5\n1D\n330\n1B\n100\nAcDbEntity\n  8\n0\n100\nAcDbBlockEnd\n  0\nENDSEC\n  0\nSECTION\n  2\nENTITIES\n@ENTS@  0\nENDSEC\n  0\nSECTION\n  2\nOBJECTS\n  0\nDICTIONARY\n  5\nA\n330\n0\n100\nAcDbDictionary\n281\n1\n  3\nACAD_COLOR\n350\nB\n  3\nACAD_GROUP\n350\nC\n  3\nACAD_LAYOUT\n350\nD\n  3\nACAD_MATERIAL\n350\nE\n  3\nACAD_MLEADERSTYLE\n350\nF\n  3\nACAD_MLINESTYLE\n350\n10\n  3\nACAD_PLOTSETTINGS\n350\n11\n  3\nACAD_PLOTSTYLENAME\n350\n12\n  3\nACAD_SCALELIST\n350\n14\n  3\nACAD_TABLESTYLE\n350\n15\n  3\nACAD_VISUALSTYLE\n350\n16\n  3\nEZDXF_META\n350\n2D\n  0\nDICTIONARY\n  5\nB\n330\nA\n100\nAcDbDictionary\n281\n1\n  0\nDICTIONARY\n  5\nC\n330\nA\n100\nAcDbDictionary\n281\n1\n  0\nDICTIONARY\n  5\nD\n330\nA\n100\nAcDbDictionary\n281\n1\n  3\nModel\n350\n1A\n  3\nLayout1\n350\n1E\n  0\nDICTIONARY\n  5\nE\n330\nA\n100\nAcDbDictionary\n281\n1\n  3\nByBlock\n350\n1F\n  3\nByLayer\n350\n20\n  3\nGlobal\n350\n21\n  0\nDICTIONARY\n  5\nF\n330\nA\n100\nAcDbDictionary\n281\n1\n  3\nStandard\n350\n2C\n  0\nDICTIONARY\n  5\n10\n330\nA\n100\nAcDbDictionary\n281\n1\n  3\nStandard\n350\n22\n  0\nDICTIONARY\n  5\n11\n330\nA\n100\nAcDbDictionary\n281\n1\n  0\nACDBDICTIONARYWDFLT\n  5\n12\n330\nA\n100\nAcDbDictionary\n281\n1\n  3\nNormal\n350\n13\n100\nAcDbDictionaryWithDefault\n340\n13\n  0\nACDBPLACEHOLDER\n  5\n13\n330\n12\n  0\nDICTIONARY\n  5\n14\n330\nA\n100\nAcDbDictionary\n281\n1\n  0\nDICTIONARY\n  5\n15\n330\nA\n100\nAcDbDictionary\n281\n1\n  0\nDICTIONARY\n  5\n16\n330\nA\n100\nAcDbDictionary\n281\n1\n  0\nLAYOUT\n  5\n1A\n330\nD\n100\nAcDbPlotSettings\n  1\n\n  4\nA3\n  6\n\n 40\n7.5\n 41\n20.0\n 42\n7.5\n 43\n20.0\n 44\n420.0\n 45\n297.0\n 46\n0.0\n 47\n0.0\n 48\n0.0\n 49\n0.0\n140\n0.0\n141\n0.0\n142\n1.0\n143\n1.0\n 70\n1024\n 72\n1\n 73\n0\n 74\n5\n  7\n\n 75\n16\n 76\n0\n 77\n2\n 78\n300\n147\n1.0\n148\n0.0\n149\n0.0\n100\nAcDbLayout\n  1\nModel\n 70\n1\n 71\n0\n 10\n0.0\n 20\n0.0\n 11\n420.0\n 21\n297.0\n 12\n0.0\n 22\n0.0\n 32\n0.0\n 14\n1e+20\n 24\n1e+20\n 34\n1e+20\n 15\n-1e+20\n 25\n-1e+20\n 35\n-1e+20\n146\n0.0\n 13\n0.0\n 23\n0.0\n 33\n0.0\n 16\n1.0\n 26\n0.0\n 36\n0.0\n 17\n0.0\n 27\n1.0\n 37\n0.0\n 76\n1\n330\n17\n  0\nLAYOUT\n  5\n1E\n330\nD\n100\nAcDbPlotSettings\n  1\n\n  4\nA3\n  6\n\n 40\n7.5\n 41\n20.0\n 42\n7.5\n 43\n20.0\n 44\n420.0\n 45\n297.0\n 46\n0.0\n 47\n0.0\n 48\n0.0\n 49\n0.0\n140\n0.0\n141\n0.0\n142\n1.0\n143\n1.0\n 70\n0\n 72\n1\n 73\n0\n 74\n5\n  7\n\n 75\n16\n 76\n0\n 77\n2\n 78\n300\n147\n1.0\n148\n0.0\n149\n0.0\n100\nAcDbLayout\n  1\nLayout1\n 70\n1\n 71\n1\n 10\n0.0\n 20\n0.0\n 11\n420.0\n 21\n297.0\n 12\n0.0\n 22\n0.0\n 32\n0.0\n 14\n1e+20\n 24\n1e+20\n 34\n1e+20\n 15\n-1e+20\n 25\n-1e+20\n 35\n-1e+20\n146\n0.0\n 13\n0.0\n 23\n0.0\n 33\n0.0\n 16\n1.0\n 26\n0.0\n 36\n0.0\n 17\n0.0\n 27\n1.0\n 37\n0.0\n 76\n1\n330\n1B\n  0\nMATERIAL\n  5\n1F\n102\n{ACAD_REACTORS\n330\nE\n102\n}\n330\nE\n100\nAcDbMaterial\n  1\nByBlock\n  2\n\n 70\n0\n 40\n1.0\n 71\n1\n 41\n1.0\n 91\n-1023410177\n 42\n1.0\n 72\n1\n  3\n\n 73\n1\n 74\n1\n 75\n1\n 44\n0.5\n 73\n0\n 45\n1.0\n 46\n1.0\n 77\n1\n  4\n\n 78\n1\n 79\n1\n170\n1\n 48\n1.0\n171\n1\n  6\n\n172\n1\n173\n1\n174\n1\n140\n1.0\n141\n1.0\n175\n1\n  7\n\n176\n1\n177\n1\n178\n1\n143\n1.0\n179\n1\n  8\n\n270\n1\n271\n1\n272\n1\n145\n1.0\n146\n1.0\n273\n1\n  9\n\n274\n1\n275\n1\n276\n1\n 42\n1.0\n 72\n1\n  3\n\n 73\n1\n 74\n1\n 75\n1\n 94\n63\n  0\nMATERIAL\n  5\n20\n102\n{ACAD_REACTORS\n330\nE\n102\n}\n330\nE\n100\nAcDbMaterial\n  1\nByLayer\n  2\n\n 70\n0\n 40\n1.0\n 71\n1\n 41\n1.0\n 91\n-1023410177\n 42\n1.0\n 72\n1\n  3\n\n 73\n1\n 74\n1\n 75\n1\n 44\n0.5\n 73\n0\n 45\n1.0\n 46\n1.0\n 77\n1\n  4\n\n 78\n1\n 79\n1\n170\n1\n 48\n1.0\n171\n1\n  6\n\n172\n1\n173\n1\n174\n1\n140\n1.0\n141\n1.0\n175\n1\n  7\n\n176\n1\n177\n1\n178\n1\n143\n1.0\n179\n1\n  8\n\n270\n1\n271\n1\n272\n1\n145\n1.0\n146\n1.0\n273\n1\n  9\n\n274\n1\n275\n1\n276\n1\n 42\n1.0\n 72\n1\n  3\n\n 73\n1\n 74\n1\n 75\n1\n 94\n63\n  0\nMATERIAL\n  5\n21\n102\n{ACAD_REACTORS\n330\nE\n102\n}\n330\nE\n100\nAcDbMaterial\n  1\nGlobal\n  2\n\n 70\n0\n 40\n1.0\n 71\n1\n 41\n1.0\n 91\n-1023410177\n 42\n1.0\n 72\n1\n  3\n\n 73\n1\n 74\n1\n 75\n1\n 44\n0.5\n 73\n0\n 45\n1.0\n 46\n1.0\n 77\n1\n  4\n\n 78\n1\n 79\n1\n170\n1\n 48\n1.0\n171\n1\n  6\n\n172\n1\n173\n1\n174\n1\n140\n1.0\n141\n1.0\n175\n1\n  7\n\n176\n1\n177\n1\n178\n1\n143\n1.0\n179\n1\n  8\n\n270\n1\n271\n1\n272\n1\n145\n1.0\n146\n1.0\n273\n1\n  9\n\n274\n1\n275\n1\n276\n1\n 42\n1.0\n 72\n1\n  3\n\n 73\n1\n 74\n1\n 75\n1\n 94\n63\n  0\nMLINESTYLE\n  5\n22\n102\n{ACAD_REACTORS\n330\n10\n102\n}\n330\n10\n100\nAcDbMlineStyle\n  2\nStandard\n 70\n0\n  3\n\n 62\n256\n 51\n90.0\n 52\n90.0\n 71\n2\n 49\n0.5\n 62\n256\n  6\nBYLAYER\n 49\n-0.5\n 62\n256\n  6\nBYLAYER\n  0\nMLEADERSTYLE\n  5\n2C\n102\n{ACAD_REACTORS\n330\nF\n102\n}\n330\nF\n100\nAcDbMLeaderStyle\n179\n2\n170\n2\n171\n1\n172\n0\n 90\n2\n 40\n0.0\n 41\n0.0\n173\n1\n 91\n-1056964608\n 92\n-2\n290\n1\n 42\n2.0\n291\n1\n 43\n8.0\n  3\nStandard\n 44\n4.0\n300\n\n342\n29\n174\n1\n175\n1\n176\n0\n178\n1\n 93\n-1056964608\n 45\n4.0\n292\n0\n297\n0\n 46\n4.0\n 94\n-1056964608\n 47\n1.0\n 49\n1.0\n140\n1.0\n294\n1\n141\n0.0\n177\n0\n142\n1.0\n295\n0\n296\n0\n143\n3.75\n271\n0\n272\n9\n273\n9\n  0\nDICTIONARY\n  5\n2D\n330\nA\n100\nAcDbDictionary\n280\n1\n281\n1\n  3\nCREATED_BY_EZDXF\n350\n2E\n  3\nWRITTEN_BY_EZDXF\n350\n31\n  0\nDICTIONARYVAR\n  5\n2E\n330\n2D\n100\nDictionaryVariables\n280\n0\n  1\n1.4.5 @ 2026-12-14T12:25:45.536853+00:00\n  0\nDICTIONARYVAR\n  5\n31\n330\n2D\n100\nDictionaryVariables\n280\n0\n  1\n1.4.5 @ 2026-12-14T12:25:45.537345+00:00\n  0\nENDSEC\n  0\nEOF\n";

// the system the file's coordinates are in: "lks" = LKS94 (EPSG:3346; worked out point by point when the project is in another
// system, so the drawing lands on Lithuanian surveys), "project" = Forma's project system, "local" = Forma's own zero point
async function dxCrs(prj) {
  const ref = prj?.ref || [0, 0], add = ([x, y]) => [x + (+ref[0] || 0), y + (+ref[1] || 0)];
  if (dx.crs === "local") return { tf: null, name: "local" };
  if (dx.crs === "lks" && prj?.srid && prj.srid !== 3346) {
    const u = prj.srid - 32600, def = /^EPSG:/.test(prj.def) && u >= 1 && u <= 60 ? `+proj=utm +zone=${u} +datum=WGS84 +units=m +no_defs` : u > 100 && u <= 160 && /^EPSG:/.test(prj.def) ? `+proj=utm +zone=${u - 100} +south +datum=WGS84 +units=m +no_defs` : prj.def;
    const proj4 = await gisLib("proj4"), t = proj4(def, LKS94);
    return { tf: p => t.forward(add(p)), name: "LKS94" };
  }
  return { tf: add, name: prj?.srid === 3346 ? "LKS94" : prj?.srid ? "EPSG" + prj.srid : "project" };
}

async function dxExport() {
  if (dxBusy) return; dxBusy = true; $("dx_go").disabled = true;
  try {
    if (!DX_CHIPS.some(([k]) => dx.on[k])) { status("DXF: choose at least one layer."); return; }
    const prj = await gisProject().catch(() => null), crs = await dxCrs(prj);
    const { E, LY } = await dxCollect();
    if (!E.length) { status("DXF: nothing found in the chosen layers."); return; }
    status("DXF: writing the file…"); await breathe();
    const { parts, skipped } = dxWrite(E, LY, { tf: crs.tf, f: dx.unit === "mm" ? 1000 : 1, fmt: dx.fmt });
    const blob = new Blob(parts, { type: "application/dxf" });
    const name = `PUPA Forma ${new Date().toISOString().slice(0, 10)} ${dx.view === "3d" ? "3D" : "plan"} ${crs.name} ${dx.unit}.dxf`;
    dxLast = { parts, layers: [...LY.keys()].sort(), n: E.length, crs: crs.name, name };
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    status(`DXF: exported ${E.length - skipped} lines and shapes on ${LY.size} layers (${(blob.size / 1048576).toFixed(1)} MB), ${crs.name} coordinates, 1 unit = 1 ${dx.unit}.`);
    // DEV only: what was exported, and the file itself, go to the test folder's debug/ (dxf.json, dxf-file.json = the .dxf text)
    if (DX_DEV) { const cnt = {}; for (const e of E) cnt[e.l] = (cnt[e.l] || 0) + 1;
      fetch("/__dump?name=dxf", { method: "POST", body: JSON.stringify({ t: new Date().toISOString(), name, fmt: dx.fmt, view: dx.view, unit: dx.unit, crs: crs.name, srid: prj?.srid, ref: prj?.ref, def: prj?.def, layers: cnt, skipped, bytes: blob.size }) }).catch(() => {});
      if (blob.size < 4e7) fetch("/__dump?name=dxf-file", { method: "POST", body: blob }).catch(() => {}); }
  } finally { dxBusy = false; $("dx_go").disabled = false; }
}

function dxRender() {
  $("dx_layers").innerHTML = DX_CHIPS.map(([k, n, tip]) => `<button data-k="${k}" class="${dx.on[k] ? "on" : ""}" title="${tip}">${n}</button>`).join("");
  for (const [id, key] of [["dx_view", "view"], ["dx_crs", "crs"], ["dx_unit", "unit"], ["dx_fmt", "fmt"]]) document.querySelectorAll(`#${id} button`).forEach(b => b.classList.toggle("on", b.dataset.v === dx[key]));
  $("dx_ci").value = String(dx.ci); $("dx_ciRow").classList.toggle("hidden", !dx.on.cont);
}
(function dxInit() {
  if (/[?&]view=/.test(location.search) || !$("dx_go")) return;
  $("dx_head").onclick = () => { $("dx_body").classList.toggle("hidden"); $("dx_chev").classList.toggle("open");
    gisProject().then(p => { if (!p?.srid) return; const same = p.srid === 3346, b = $("dx_crsP"); b.classList.toggle("hidden", same); b.textContent = "EPSG:" + p.srid; b.title = `Forma's project system (EPSG:${p.srid})`;
      if (same && dx.crs === "project") { dx.crs = "lks"; dxRender(); } }).catch(() => {}); };
  $("dx_layers").onclick = e => { const k = e.target.closest("button")?.dataset.k; if (!k) return; dx.on[k] = !dx.on[k]; dxSave(); dxRender(); };
  $("dx_all").onclick = () => { const all = DX_CHIPS.every(([k]) => dx.on[k]); for (const [k] of DX_CHIPS) dx.on[k] = !all; dxSave(); dxRender(); };
  for (const [id, key] of [["dx_view", "view"], ["dx_crs", "crs"], ["dx_unit", "unit"], ["dx_fmt", "fmt"]]) document.querySelectorAll(`#${id} button`).forEach(b => b.onclick = () => { dx[key] = b.dataset.v; dxSave(); dxRender(); });
  $("dx_ci").onchange = () => { dx.ci = +$("dx_ci").value || 1; dxSave(); };
  $("dx_go").onclick = () => { status("DXF: exporting…"); dxExport().catch(e => { console.error(e); status("DXF: export failed: " + (e?.message || e)); }); };
  dxRender();
  if (DX_DEV) window.__dx = { get dx() { return dx; }, get last() { return dxLast; }, dxCollect, dxWrite, dxChain, dxClean, dxName, planOf: t => { const O = csOutline(t); return { O: O.map(o => ({ pts: dxClean(o.pts, o.closed), closed: o.closed })), R: dxRoof(t, O) }; } };
})();


