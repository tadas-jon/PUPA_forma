  opt:  { visible: true, palette: "light", cols: null, n: 8, con: 0, fromA: "#c9b298", fromB: "#9a9a9e", useB: false, open: false, seed: 0, ui: 2, facesOn: false, fill: "one", fn: false, mode: "original", edgesOff: false, formaCol: "#ffffff", fnOn: false, fnOpen: false, fnItems: {}, faces: false, faceCol: "#ffffff", lines: false, linesCol: "#8e8e93", linesW: 0.1, outline: false, outlineCol: "#1c1c1e", outlineW: 0.3 },
  base: { visible: true, palette: "light", cols: null, n: 8, con: 0, fromA: "#c9b298", fromB: "#9a9a9e", useB: false, open: false, seed: 0, ui: 2, facesOn: false, fill: "one", fn: false, mode: "original", edgesOff: false, formaCol: "#eeeeee", fnOn: false, fnOpen: false, fnItems: {}, faces: false, faceCol: "#e5e5ea", lines: false, linesCol: "#aeaeb2", linesW: 0.1, outline: false, outlineCol: "#8e8e93", outlineW: 0.3 },
  veg:  { visible: true, palette: "vfresh", cols: null, n: 8, con: 0, fromA: "#8fb581", fromB: "#c9b27a", useB: false, open: false, seed: 0, ui: 2, facesOn: false, fill: "one", mode: "original", faces: false, faceCol: "#a8c69a", opacity: 1, treesOnly: false, lines: false, linesCol: "#7a9a6e", linesW: 0.1, outline: false, outlineCol: "#5b7f4f", outlineW: 0.3 },
};
const LAYERS = [
  { key: "opt",  title: "Proposal buildings", short: "Proposal" },
  { key: "base", title: "Base buildings",   short: "Base" },
  { key: "veg",  title: "Vegetation",       short: "Vegetation" },
];
// A layer is set by its buttons: faces in one colour or mixed (one colour per building), lines, outline.
// Faces not styled: Forma's own faces stay, and lines or an outline are drawn over them.
// Colour by function is a setting of its own: units of the chosen functions are painted over whatever the faces are.
function deriveLayer(s, key) {
  if (s.fill === "fn") { s.fill = "one"; s.fn = true; }          // saved by the previous window, where Function was a third kind of faces
  if (!["one", "mixed"].includes(s.fill)) s.fill = "one";
  if (key === "veg") s.fn = false;
  s.faces = !!s.facesOn;
  s.mode = s.facesOn ? (s.fill === "mixed" ? "random" : "custom") : (s.lines || s.outline) ? "custom" : "original";
  s.fnOn = !!s.fn; s.fnOpen = s.fnOn;
  s.edgesOff = false;
  return s;
}
// a layer saved by an earlier version of the panel (Forma / Custom / Random, Forma's lines, Colour by function)
function upgradeLayer(s, key) {
  if (s.ui !== 2) {
    const orig = s.mode === "original";
    if (orig && s.edgesOff) { s.facesOn = true; s.faceCol = s.formaCol || "#ffffff"; }
    else s.facesOn = s.mode === "random" || (s.mode === "custom" && s.faces !== false);
    s.fill = s.mode === "random" ? "mixed" : "one";
    s.fn = !!s.fnOn;
    if (orig) { s.lines = false; s.outline = false; }
    s.ui = 2;
  }
  return deriveLayer(s, key);
}
const mergeLayer = (key, saved) => {
  const m = { ...JSON.parse(JSON.stringify(DEFAULTS[key])), ...JSON.parse(JSON.stringify(saved || {})) };
  if (saved && saved.ui !== 2) { m.ui = 0; if (saved.faces === undefined) m.faces = true; }
  return upgradeLayer(m, key);
};
// effects are set per layer; generic models always go with the buildings of their layer
function upgradeFx() {
  const F = state.fx, A = state.ao;
  if (!F.w || !F.b) { F.w = { opt: !!F.win && F.opt !== false, base: !!F.win && F.base === true }; F.b = { opt: !!F.bal && F.opt !== false, base: !!F.bal && F.base === true }; }
  F.win = !!(F.w.opt || F.w.base); F.bal = !!(F.b.opt || F.b.base); F.opt = !!(F.w.opt || F.b.opt); F.base = !!(F.w.base || F.b.base); F.gen = true;
  const a = { opt: !!A.on && A.opt !== false, base: !!A.on && A.base !== false };
  A.opt = a.opt; A.base = a.base; A.on = a.opt || a.base;
  for (const k of ["gen", "genOpt"]) Object.assign(state[k], { on: true, own: false, keepCol: false, hidden: {}, open: false });
}
const EYE = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>`;
// One card per topic. Its buttons switch a part on or off; a part that is on shows its colour next to the name, and the colour opens the choices:
// ready colours or mixes first, your own last. The settings button opens everything else about the group.
const GEAR = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 7h9M19 7h1M4 17h1M11 17h9"/><circle cx="16" cy="7" r="2.6"/><circle cx="8" cy="17" r="2.6"/></svg>`;
const tg = (id, label, dot) => `<span class="tg" id="${id}W"><button class="tgb" id="${id}">${label}</button>${dot ? `<button class="dot hidden" id="${dot}" title="Colour"></button>` : ""}</span>`;
const PARTS = ["One", "Mixed", "Lines", "Outline"];
let pop = null;          // the colour choice that is open: { key, part }
let setOpen = null;      // the group whose settings are open
function cardHtml({ key, title }) {
  const bld = key !== "veg";
  const linePop = (k, K) => `<div class="hidden" id="${key}_p${K}"><div class="swrow" id="${key}_${k}Sw"></div><span class="ownwrap"><input type="color" id="${key}_${k}Col" data-enh="inline"></span>
        <div class="row"><span class="lbl">Width</span><span class="inline"><input type="number" class="num" id="${key}_${k}W" min="0.05" step="0.05"><span class="unit">m</span></span></div></div>`;
  return `
  <div class="card grp" id="${key}_row">
    <div class="ghd"><b id="${key}_name">${title}</b><button class="eye" id="${key}_eye" title="Show or hide">${EYE}</button><button class="eye" id="${key}_gear" title="Settings">${GEAR}</button></div>
    <div class="tgs">
      ${tg(key + "_tOne", "One colour", key + "_dOne")}${tg(key + "_tMixed", "Mixed", key + "_dMixed")}${tg(key + "_tLines", "Lines", key + "_dLines")}${tg(key + "_tOutline", "Outline", key + "_dOutline")}
      ${bld ? `<span class="brk"></span>` + tg("e_ao_" + key, "Shadows") + tg("e_win_" + key, "Windows") + tg("e_bal_" + key, "Balconies") : ""}
    </div>
    <div class="pop hidden" id="${key}_pop">
      <div class="hidden" id="${key}_pOne"><div class="swrow" id="${key}_faceSw"></div><span class="ownwrap"><input type="color" id="${key}_faceCol" data-enh="inline"></span></div>
      <div class="hidden" id="${key}_pMixed">
        <div class="row"><div class="chips left" id="${key}_styles"></div></div>
        <div class="row"><span class="wells" id="${key}_wells"></span><button class="btn" id="${key}_shuffle" title="Deal the colours to the buildings again">Shuffle</button></div>
        <div id="${key}_colBody">
          <div class="row" title="Pick the first and last colour: 7 colours are made between them"><span class="lbl">From – to</span>
            <span class="inline"><input type="color" id="${key}_fromA"><span class="prev" id="${key}_range" style="width:56px"></span><input type="color" id="${key}_fromB"></span></div>
          <div class="row"><span class="lbl">Colours</span>
            <div class="stepper"><button id="${key}_nMinus">−</button><span id="${key}_n"></span><button id="${key}_nPlus">+</button></div></div>
          <div class="row"><span class="lbl">Contrast</span>
            <div class="slider"><input type="range" id="${key}_con" min="0" max="1" step="0.05"><span class="val" id="${key}_conVal"></span></div></div>
          <div class="fnbody" id="${key}_mine"></div>
        </div>
        <div class="row hidden" id="${key}_chg2" style="background:#fff8e6" title="The colours changed: save them as a PUPA style"><input type="text" class="txt" id="${key}_stName" placeholder="Style name">
          <button class="btn" id="${key}_stSave">Save</button><button class="btn" id="${key}_stUndo">Undo</button></div>
      </div>
      ${linePop("lines", "Lines")}${linePop("outline", "Outline")}
    </div>
    <div class="det hidden" id="${key}_set">
      ${bld ? `<div class="row" title="Units of the chosen functions are painted in their colour, over the faces"><span class="lbl">Colour by function</span>${sw(key + "_fn")}</div>
      <div class="hidden" id="${key}_fnBody"><div id="${key}_fnList"></div></div>
      <div id="${key}_fxSlot"></div>` : `<div class="row" id="veg_opRow"><span class="lbl">Opacity</span>
      <div class="slider"><input type="range" id="veg_opacity" min="0.1" max="1" step="0.05"><span class="val" id="veg_opacityVal"></span></div></div>`}
    </div>
  </div>`;
}
$("cards").innerHTML = LAYERS.map(cardHtml).join("");
// Explanations are kept out of sight: a row's help text becomes its tooltip, a section's note opens from a small "i".
(function tidyHelp() {
  document.querySelectorAll(".row .sub").forEach(el => {
    if (el.id || el.querySelector("[id]")) return;
    const row = el.closest(".row");
    if (row && !row.title) row.title = el.textContent.trim().replace(/\s+/g, " ");
    el.remove();
  });
  document.querySelectorAll(".foot").forEach(el => {
    el.classList.add("tucked");
    const b = document.createElement("button");
    b.className = "info"; b.textContent = "i"; b.title = "About this";
    b.onclick = () => el.classList.toggle("tucked");
    const head = el.parentElement.querySelector(":scope > .section-head > span");
    if (head) head.appendChild(b); else el.before(b);
  });
})();
function inlineSwatches(box, inp, set) {
  const v = inp.value.toLowerCase(), pick = c => { inp.value = c; inp.dispatchEvent(new Event("input", { bubbles: true })); inp.dispatchEvent(new Event("change", { bubbles: true })); };
  box.innerHTML = "";
  let hit = false;
  for (const c of swatches[set]) {
    const b = document.createElement("button");
    b.style.background = c; b.title = c;
    if (c.toLowerCase() === v) { b.classList.add("on"); hit = true; }
    b.onclick = () => pick(c);
    box.appendChild(b);
  }
  const own = document.createElement("button");
  own.className = "own" + (hit ? "" : " on"); own.title = "Own colour";
  if (!hit) own.style.background = v;
  own.onclick = () => inp.click();
  box.appendChild(own);
}
  deriveLayer(s, key);
  const on = !!s.facesOn, bld = key !== "veg", cols = colsOf(s);
  $(key + "_row").classList.toggle("offrow", !s.visible);
  $(key + "_eye").classList.toggle("off", !s.visible);
  const isOn = { One: on && s.fill === "one", Mixed: on && s.fill === "mixed", Lines: !!s.lines, Outline: !!s.outline };
  if (pop && pop.key === key && (!isOn[pop.part] || !s.visible)) pop = null;         // switched off: its choices close
  const P = pop && pop.key === key ? pop.part : null;
  for (const part of PARTS) {
    $(`${key}_t${part}W`).classList.toggle("on", isOn[part]);
    $(`${key}_d${part}`).classList.toggle("hidden", !isOn[part]);                    // the colour shows once the part is on
    $(`${key}_d${part}`).classList.toggle("open", P === part);
    $(`${key}_p${part}`).classList.toggle("hidden", P !== part);
  }
  $(key + "_pop").classList.toggle("hidden", !P);
  paintDot(key);
  $(key + "_faceCol").value = s.faceCol;
  inlineSwatches($(key + "_faceSw"), $(key + "_faceCol"), bld ? "bld" : "veg");
  for (const k of ["lines", "outline"]) {
    $(`${key}_${k}Col`).value = s[k + "Col"];
    if (document.activeElement !== $(`${key}_${k}W`)) $(`${key}_${k}W`).value = s[k + "W"];
    inlineSwatches($(`${key}_${k}Sw`), $(`${key}_${k}Col`), "line");
  }
  if (key === "veg") { $("veg_opacity").value = s.opacity; $("veg_opacityVal").textContent = Math.round(s.opacity * 100) + " %"; }
  else { $(key + "_fn").checked = !!s.fn; $(key + "_fnBody").classList.toggle("hidden", !s.fn); }
  $(key + "_set").classList.toggle("hidden", setOpen !== key);
  $(key + "_gear").classList.toggle("act", setOpen === key);
  renderStyles(key);
  $(key + "_fromA").value = s.fromA || "#c9b298"; $(key + "_fromB").value = s.fromB || "#9a9a9e";
  // changed since a style was picked? then offer to save
  const baseSt = styleById(s.base || s.palette), baseLen = baseSt ? baseSt.cols.length : 0;
  const changed = !!baseSt && (s.palette === "own" || (s.con || 0) > 0 || (s.n && s.n !== baseLen));
  $(key + "_chg2").classList.toggle("hidden", !changed);
  if (changed && document.activeElement !== $(key + "_stName") && !$(key + "_stName").value) $(key + "_stName").value = baseSt.name;
  $(key + "_range").innerHTML = rangeCols(s.fromA || "#c9b298", s.fromB || "#9a9a9e", 7).map(c => `<i style="background:${c}"></i>`).join("");
  $(key + "_colBody").classList.toggle("hidden", !s.colOpen);
}
// the colour shown next to each part that is on
function paintDot(key) {
  const s = state.g[key], c = colsOf(s).slice(0, 6);
  $(key + "_dOne").style.background = s.faceCol;
  $(key + "_dMixed").style.background = c.length > 1 ? `conic-gradient(${c.map((x, i) => `${x} ${Math.round(360 * i / c.length)}deg ${Math.round(360 * (i + 1) / c.length)}deg`).join(", ")})` : c[0];
  $(key + "_dLines").style.background = s.linesCol;
  $(key + "_dOutline").style.background = s.outlineCol;
  genSearched = !!tree; if (needTree) genTried = true;
let genSearched = false, genTried = false;        // genTried: the search was run and Forma gave no tree, so it is not repeated on every update
const GS = key => key === "opt" ? state.genOpt : state.gen;                // settings of generic models in a layer
const genLayer = p => p.split("/").length <= 2 ? "opt" : "base";          // directly under the proposal = proposal
const genOf = key => groups.gen.filter(p => genLayer(p) === key);
const genWanted = () => state.cut.on || (fxOn() && state.fx.gen !== false) || ["opt", "base"].some(k => (GS(k).on && layerActive(k)) || Object.keys(GS(k).hidden || {}).length > 0);
  await setHidden("gen_" + key, cutting ? mine.slice() : !state.on ? [] : off ? mine.slice() : mine.filter(genHidden).concat(styled && (e.mode === "random" || e.faces) ? shown : []));
}
function renderGen() {}                                        // generic models have no settings of their own any more
function genChanged(key) {
  renderGen(key);
  schedule("gen", "sel", ...(fxOn() ? ["fx"] : []));
}
function genCount() {
  for (const key of ["opt", "base"]) { const n = genOf(key).length; $(key + "_name").title = `${groups[key].length} buildings` + (n ? ` + ${n} generic models` : ""); }
  $("veg_name").title = `${groups.vegAll.length} items`;
    if (!state.on || !s.fnOn || mode === "hidden") return;
    const d = await loadFunctions(key);
    if (mergeFnItems(key, d)) { renderFnList(key); paintDot(key); }
    const enabled = {};
    for (const [id, it] of Object.entries(s.fnItems)) if (it.on) enabled[id] = it.col;
    if (!Object.keys(enabled).length) return;
  // hide originals after the copy is drawn, so nothing flickers; with faces not styled Forma's own stay and only lines are added
  await setHidden(key, hide(mode === "random" || !!s.faces), again);
    if (F.win && F.w?.[it.k] !== false) for (const [fk, w] of it.winsBy) (byCol[windowColour(fc, facadeShade(it.path, fk))] ||= []).push(w);
    if (F.bal && F.b?.[it.k] !== false && it.bals.length) (byCol[fc] ||= []).push(it.bals);
// Short texts found in an object's own data, as [name, text] pairs (geometry left out). A function is recognised later
// by its id or name, wherever Forma keeps it: on a unit, a floor, a part of the building or the building itself.
function shortTexts(obj, skip = null, out = [], key = "", depth = 0) {
  if (obj == null || depth > 3 || out.length >= 40) return out;
  if (typeof obj === "string") { if (obj.length && obj.length <= 80) out.push([key, obj]); return out; }
  if (typeof obj !== "object") return out;
  if (Array.isArray(obj)) { for (const v of obj.slice(0, 8)) shortTexts(v, null, out, key, depth + 1); return out; }
  for (const [k, v] of Object.entries(obj)) { if (skip && skip.includes(k)) continue; shortTexts(v, null, out, k, depth + 1); }
  return out;
}
        if (gb) out.push({ gb, fn, p, M: (await ask(Forma.elements.getWorldTransform({ path: p }))).transform });
      }
      // what this part says about itself, and (without a floor plan) its floors: a function may be kept there
      const texts = shortTexts(el.properties);
      let floors = null, M = null;
      if (el.representations?.grossFloorAreaPolygons && !el.representations.graphBuilding) {
        try {
          const g = (await ask(Forma.elements.representations.grossFloorAreaPolygons({ urn: el.urn })))?.data;
          if (Array.isArray(g)) floors = g.slice(0, 300).map(q => ({ ring: (q?.grossFloorPolygon?.[0] || []).slice(0, 400).map(v => [v[0], v[1]]), elev: q?.elevation || 0, texts: shortTexts(q, ["grossFloorPolygon"]) })).filter(q => q.ring.length >= 3 && q.texts.length);
          if (floors?.length) M = (await ask(Forma.elements.getWorldTransform({ path: p }))).transform; else floors = null;
        } catch (e) { console.warn("floors of", p, e); floors = null; }
      }
      const geo = !!el.representations && Object.keys(el.representations).length > 0;     // has a shape of its own
      if (texts.length || floors || geo) (out.els ||= []).push({ p, texts, floors, M, geo });
    const planKey = p => { const ch = chOf(p); return ch && "P3:" + ch; };
    const kept = todo.length ? await memo.getMany(todo.map(planKey).filter(Boolean)) : new Map();
    await pool(todo, 4, async path => {
      const k = planKey(path), r = k ? kept.get(k) : null;
      let plans;
      if (r?.list) { plans = r.list; if (r.fn) plans.fn = r.fn; if (r.kids) plans.kids = r.kids; if (r.els) plans.els = r.els; }
      else {
        plans = await readPlans(path);
        if (k && !plans.failed && epoch === triEpoch) memo.put(k, { list: plans.slice(), fn: plans.fn || null, kids: plans.kids || null, els: plans.els || null });
      }
      if (epoch === triEpoch) planCache.set(path, plans);
      if (++done % 20 === 0) status(`Reading floor plans ${done}/${todo.length}…`);
    });
    const wholes = [];
    const metaKey = hash2(JSON.stringify(meta));       // names and colours of the project's functions: when they change, buildings are asked again
    const fnsOf = async p => {
      const ch = chOf(p), k = ch && "M2:" + ch + ":" + metaKey;
      if (k) { const got = await memo.getMany([k]); if (got.get(k)?.all) return got.get(k); }
      try {
        const m = await ask(Forma.areaMetrics.calculate({ paths: [p] }), 20000);
        const all = (m?.builtInMetrics?.grossFloorArea?.functionBreakdown || []).map(b => ({ functionId: b.functionId, functionName: b.functionName, functionColor: b.functionColor, value: b.value }));
        const r = { all, area: all.filter(b => typeof b.value === "number" && b.value > 0) };      // all it lists, and those with floor area
        if (k && epoch === triEpoch) memo.put(k, r);
        return r;
      } catch { return { all: [], area: [] }; }
    };
    // the one function of a building or part: the one with floor area, or (a volume without floors has no area) the one listed
    const oneFn = r => { const c = r.area.length ? r.area : r.all; return c.length === 1 ? c[0] : null; };
    // a function named in a list of [name, text] pairs: by its id anywhere, by its name only where the pair is about a function
    const fnText = pairs => { for (const [k, t] of pairs || []) if ((meta[t] && !t.startsWith("n:")) || (/function/i.test(k) && meta["n:" + norm(t)])) return t; return null; };
    const itemOf = t => { const m = meta[t] || meta["n:" + norm(t)], name = m?.name || pretty(t), id = "f:" + norm(name); items[id] ||= { name, col: m?.col || "#34c759", forma: !!m?.forma }; return id; };
    const itemFor = b => { const name = b.functionName || pretty(b.functionId), id = "f:" + norm(name); items[id] ||= { name, col: b.functionColor || "#34c759", forma: !!b.functionColor }; return id; };
    const whole = async (p, id) => { const tri = await triOf(p); if (tri) wholes.push({ keys: [id], tri, path: p }); };
    const unsolved = new Set();
    const idFor = b => "f:" + norm(b.functionName || pretty(b.functionId));
    // on a part or a floor: a function Forma knows, else whatever is filed there as its function
    const fnNamed = pairs => fnText(pairs) || ((pairs || []).find(([k]) => k === "functionId" || k === "function") || [])[1] || null;
    // of the functions Forma counts for a part, the one it must be: the only one, or the only one not shown on its units yet
    const pick = (r, shown) => { const one = oneFn(r); if (one) return one; for (const list of [r.area, r.all]) { const c = list.filter(b => !shown.has(idFor(b))); if (c.length === 1) return c[0]; if (c.length > 1) return null; } return null; };
    let asked = 0;
    for (const path of paths) {
      const plans = planCache.get(path) || [], els = plans.els || [], n0 = spaces.length, w0 = wholes.length;
      // 1. floor plans: units with their functions, kept per part of the building
      const byPart = new Map();
      for (const pl of plans) { const n = spaces.length, at = pl.p || path; collectSpaces(pl.gb, pl.M, items, spaces, meta, path, pl.fn, fnText); byPart.set(at, (byPart.get(at) || []).concat(spaces.slice(n))); }
      // 2. every part of the building with a shape of its own is looked at (the innermost ones; the building itself when
      // it has no parts). A building can mix parts with floor plans and plain volumes: each gets its own function.
      let parts = els.filter(e => e.geo);
      parts = parts.filter(e => !parts.some(o => o !== e && o.p.startsWith(e.p + "/")));
      if (!parts.length) parts = [{ p: path, texts: [], floors: null }];
      const named = p => { let best = null, len = -1; for (const e of els) if ((p === e.p || p.startsWith(e.p + "/")) && e.p.length > len) { const t = fnNamed(e.texts); if (t) { best = t; len = e.p.length; } } return best; };
      const left = [];                                           // parts still without a function
      for (const e of parts) {
        const sp = byPart.get(e.p) || [], open = sp.filter(x => !x.keys.length);
        if (sp.length && !open.length) continue;                 // every unit has its function
        const give = async id => { if (sp.length) for (const x of open) x.keys = [id]; else await whole(e.p, id); };
        if (!sp.length && e.floors) {                            // kept floor by floor
          const elevs = [...new Set(e.floors.map(q => q.elev))].sort((a, b) => a - b), step = elevs.length > 1 ? elevs[1] - elevs[0] : 3;
          let any = false;
          for (const q of e.floors) {
            const t = fnNamed(q.texts); if (!t) continue;
            const up = elevs.find(z => z > q.elev + 0.05), id = itemOf(t);
            spaces.push({ keys: [id], ring: q.ring, z0: q.elev, z1: up ?? q.elev + step, M: e.M, path, unit: e.p + "@" + q.elev, level: elevs.indexOf(q.elev), name: items[id].name });
            any = true;
          }
          if (any) continue;
        }
        const t = named(e.p);                                    // named on the part, or on what it sits in
        if (t) { await give(itemOf(t)); continue; }
        left.push({ e, sp, give });
      }
      // 3. the rest: Forma's Area metrics tell which functions a part counts as
      if (left.length && Object.keys(meta).length && asked <= 600) {
        for (const L of left.slice(0, 80)) {
          const b = pick(await fnsOf(L.e.p), new Set(L.sp.flatMap(x => x.keys)));
          if (b) { await L.give(itemFor(b)); L.done = true; }
          if (++asked % 20 === 0) status(`Finding functions ${asked}…`);
          await breathe();
        }
        const rest = left.filter(L => !L.done);
        if (rest.length && !(left.length === 1 && left[0].e.p === path)) {   // then the building as a whole: the function its parts do not show yet
          const shown = new Set();
          for (let i = n0; i < spaces.length; i++) for (const k of spaces[i].keys) shown.add(k);
          for (let i = w0; i < wholes.length; i++) shown.add(wholes[i].keys[0]);
          const b = pick(await fnsOf(path), shown); asked++;
          if (b) for (const L of rest) { await L.give(itemFor(b)); L.done = true; }
        }
      }
      if (left.some(L => !L.done)) unsolved.add(path);           // a part of it is left without a function
    }
    // functions Forma counts in Area metrics that were not found on any unit or building: listed, so nothing seems lost
    for (const [k, m] of Object.entries(meta)) { if (k.startsWith("n:")) continue; const id = "f:" + norm(m.name || k); items[id] ||= { name: m.name || pretty(k), col: m.col, forma: m.forma, none: true }; }
    const d = { items, spaces, wholes, unsolved };
function collectSpaces(gb, M, items, spaces, meta, path, elFn, fnText = null) {
      if (!props.function && fnText) {                           // kept under another name on the unit, or on the space or the floor
        const t = fnText(shortTexts(props)) || fnText(shortTexts(sp, ["outerLoop", "innerLoops", "id"])) || fnText(shortTexts(lv, ["points", "surfaces", "spaces", "id"]));
        if (t) props = { ...props, function: t };
      }
  if ($(key + "_fnBody")) $(key + "_fnBody").classList.toggle("hidden", !state.g[key].fn);
}
// the functions found in the model, into the layer's list: a new one starts switched on, in Forma's colour
function mergeFnItems(key, d) {
  const s = state.g[key]; s.fnItems ||= {};
  let changed = 0;
  for (const [id, it] of Object.entries(d.items)) {
    let mine = s.fnItems[id];
    if (!mine) { mine = s.fnItems[id] = { name: it.name, col: it.col, on: true }; changed++; }
    if (mine.none !== !!it.none) { mine.none = !!it.none; changed++; }
    if (!mine.custom && mine.col !== it.col) { mine.col = it.col; changed++; }     // follows Forma's colour until you pick your own
  }
  for (const id of Object.keys(s.fnItems)) if (!d.items[id]) { delete s.fnItems[id]; changed++; }   // gone from the model
  return changed;
}

function renderFnList(key) {
  const s = state.g[key], list = $(key + "_fnList");
  const ids = Object.keys(s.fnItems);
  const infoBtn = `<button class="btn" id="${key}_fnInfo" title="A building left without its colour? Select it in Forma, press this and paste the result to Claude.">Copy info</button>`;
  const infoRow = `<div class="row"><span class="lbl"></span>${infoBtn}</div>`;
  const wireInfo = () => { const b = $(key + "_fnInfo"); if (b) b.onclick = () => copyFnInfo(key).catch(e => status("Could not copy: " + e.message)); };
  if (!ids.length) {
    list.innerHTML = `<div class="row"><span class="sub">${fnData[key] ? "No functions found." : "Reading…"}</span></div>` + (fnData[key] ? infoRow : "");
    wireInfo();
    return;
  }
  list.innerHTML = `<div class="row"><span class="lbl">${infoBtn}</span><button class="btn" id="${key}_fnAll">${ids.every(id => s.fnItems[id].on) ? "None" : "All"}</button><button class="btn" id="${key}_fnReset" title="Back to the colours set in Forma">Forma's colours</button></div>` + ids.map(id => `
    <div class="row"${s.fnItems[id].none ? ` title="Counted in Forma's metrics, but not found on a unit or building"` : ""}><span class="lbl fnitem">${sw(`${key}_fi_${id.replace(/[^a-z0-9]/gi, "_")}`)}${esc(s.fnItems[id].name)}${s.fnItems[id].none ? ` <span class="sub">not found</span>` : ""}</span>
      <input type="color" id="${key}_fc_${id.replace(/[^a-z0-9]/gi, "_")}" value="${esc(s.fnItems[id].col)}"></div>`).join("");
  enhanceColours();
  wireInfo();
  $(key + "_fnAll").onclick = () => { const all = ids.every(id => s.fnItems[id].on); for (const id of ids) s.fnItems[id].on = !all; syncFn(key); renderFnList(key); schedule(key); };
  $(key + "_fnReset").onclick = () => { const d = fnData[key]; for (const id of ids) { delete s.fnItems[id].custom; if (d?.items[id]) s.fnItems[id].col = d.items[id].col; } renderFnList(key); refreshSwatches(); schedule(key); };
  for (const id of ids) {
    const safe = id.replace(/[^a-z0-9]/gi, "_");
    $(`${key}_fi_${safe}`).checked = !!s.fnItems[id].on;
    $(`${key}_fi_${safe}`).onchange = e => { s.fnItems[id].on = e.target.checked; $(key + "_fnAll").textContent = ids.every(i => s.fnItems[i].on) ? "None" : "All"; syncFn(key); schedule(key); };
    $(`${key}_fc_${safe}`).oninput = e => { s.fnItems[id].col = e.target.value; s.fnItems[id].custom = true; paintDot(key); schedule(key); };
  }
}

// What Forma stores about functions on the buildings selected in Forma (with none selected: on those left without a colour),
// copied as text. Used to find out why a building does not get its function colour.
async function copyFnInfo(key) {
  const out = await fnReport(key);
  if (!out) { status("Nothing to copy: select a building in Forma first."); return; }
  await navigator.clipboard.writeText(JSON.stringify(out));
  status(`Info on ${out.buildings.length} building${out.buildings.length > 1 ? "s" : ""} copied. Paste it to Claude.`);
}
async function fnReport(key, most = 4, everything = false) {
  if (!groupsLoaded) await loadGroups();
  const d = fnData[key] || await loadFunctions(key);
  const all = groups[key], topOf = p => all.find(b => p === b || p.startsWith(b + "/"));
  let paths = [...new Set(selPaths.map(topOf).filter(Boolean))];
  const coloured = new Set([...d.spaces.filter(sp => sp.keys.length).map(sp => sp.path), ...d.wholes.map(w => topOf(w.path))]);
  const picked = paths.length > 0;
  if (everything) paths = all.slice();
  else if (!picked) paths = all.filter(p => !coloured.has(p) || d.unsolved?.has(p));
  paths = paths.slice(0, picked && !everything ? 6 : most);
  if (!paths.length) return null;
  const was = $("status").textContent;
  status("Reading what Forma stores…");
  const cut = (v, n = 700) => { let t; try { t = JSON.stringify(v); } catch { t = String(v); } return t && t.length > n ? t.slice(0, n) + "…" : t; };
  const metrics = async p => { try { const m = await ask(Forma.areaMetrics.calculate({ paths: [p] }), 20000); return (m?.builtInMetrics?.grossFloorArea?.functionBreakdown || []).map(b => [b.functionId, b.functionName, b.value]); } catch (e) { return "failed: " + e.message; } };
  const out = { layer: key, selected: picked, allFunctions: await metrics0(all), found: Object.fromEntries(Object.entries(d.items).map(([id, it]) => [id, it.none ? "not found" : "found"])), buildings: [] };
  for (const path of paths) {
    const B = { path, coloured: coloured.has(path), metrics: await metrics(path), elements: [] };
    try {
      const { element, elements } = await ask(Forma.elements.getByPath({ path, recursive: true }));
      const walk = async (el, p, depth) => {
        if (!el || depth > 6 || B.elements.length >= 30) return;
        const reps = Object.keys(el.representations || {}), E = { path: p.slice(path.length) || "/", props: cut(el.properties), reps, children: (el.children || []).length };
        if (depth > 0 && reps.length && B.elements.length < 12) E.metrics = await metrics(p);
        if (reps.includes("graphBuilding")) {
          try { const gb = (await ask(Forma.elements.representations.graphBuilding({ urn: el.urn })))?.data;
            E.graph = { levels: gb?.levels?.length, level0: cut(Object.fromEntries(Object.entries(gb?.levels?.[0] || {}).map(([k, v]) => [k, Array.isArray(v) ? v.length + " items" : v]))), space0: cut(gb?.levels?.[0]?.spaces?.[0], 300),
              units: gb?.units?.length, unitProps: (gb?.units || []).slice(0, 6).map(u => cut(u.properties, 300)), other: Object.keys(gb || {}) };
            // how many units carry which function, and how many spaces belong to no unit
            const count = {}, inUnit = new Set();
            for (const u of gb?.units || []) { const f = u.properties?.function ?? "(none)"; count[f] = (count[f] || 0) + 1; for (const id of u.spaceIds || []) inUnit.add(id); }
            E.graph.unitFunctions = count; E.graph.spacesWithoutUnit = (gb?.levels || []).reduce((n, lv) => n + (lv.spaces || []).filter(x => !inUnit.has(x.id)).length, 0);
          } catch (e) { E.graph = "failed: " + e.message; }
        }
        if (reps.includes("grossFloorAreaPolygons")) {
          try { const g = (await ask(Forma.elements.representations.grossFloorAreaPolygons({ urn: el.urn })))?.data;
            E.floors = { n: g?.length, first: (g || []).slice(0, 4).map(q => cut({ ...q, grossFloorPolygon: (q.grossFloorPolygon?.[0]?.length || 0) + " points" }, 300)) }; } catch (e) { E.floors = "failed: " + e.message; }
        }
        B.elements.push(E);
        for (const c of el.children || []) await walk(elements?.[c.urn], p + "/" + c.key, depth + 1);
      };
      await walk(element, path, 0);
    } catch (e) { B.error = e.message; }
    out.buildings.push(B);
  }
  out.notColoured = all.filter(p => !coloured.has(p)).length; out.partly = [...(d.unsolved || [])].filter(p => coloured.has(p)).length;
  status(was);
  return out;
}
async function metrics0(paths) {
  try { const m = await ask(Forma.areaMetrics.calculate({ paths }), 30000); return (m?.builtInMetrics?.grossFloorArea?.functionBreakdown || []).map(b => [b.functionId, b.functionName, b.value]); } catch (e) { return "failed: " + e.message; }
}
async function openFunctions(key) {
  const s = state.g[key];
  renderFnList(key);
  if (!groupsLoaded) await loadGroups();
  const d = await loadFunctions(key);
  const changed = mergeFnItems(key, d);
  renderFnList(key); syncFn(key); saveState();
  if (changed && s.fnOn) schedule(key);
  const balconiesOf = new Map(fxOn() && state.fx.bal && fxCache ? fxCache.items.filter(it => it.bals.length && state.fx.b?.[it.k] !== false).map(it => [it.path, it.bals]) : []);
    if (state.fx.win && state.fx.w?.[it.k] !== false) for (const [fk, w] of it.winsBy) put("Windows", nm + "_" + fk, w, windowColour(fc, facadeShade(it.path, fk)));
    if (state.fx.bal && state.fx.b?.[it.k] !== false && it.bals.length) put("Balconies", nm, it.bals, fc);
  for (const k of Object.keys(DEFAULTS)) state.g[k] = { ...mergeLayer(k, p.g?.[k]), open: state.g[k].open, colOpen: state.g[k].colOpen };
  state.g.veg.treesOnly = false;
  if (p.tol) state.tol = { ...state.tol, ...p.tol };
  if (p.sel) state.sel = { ...state.sel, ...p.sel };
  if (p.ao) state.ao = { ...state.ao, ...p.ao };
  for (const k of ["gen", "genOpt"]) if (p[k]) state[k] = { ...state[k], ...JSON.parse(JSON.stringify(p[k])), open: state[k].open };
  if (genWanted() && !genSearched) groupsLoaded = false;
  if (p.fx) { const { open, typesOpen, moreOpen, aoOpen } = state.fx; state.fx = { ...state.fx, w: undefined, b: undefined, ...JSON.parse(JSON.stringify(p.fx)), open, typesOpen, moreOpen, aoOpen };
    if (Array.isArray(state.fx.types) && state.fx.types.some(x => x.secW == null)) state.fx.types = null; }
  upgradeFx();
    if (!genSearched && !genTried && genWanted()) groupsLoaded = false;
  for (const t of targets) { Object.assign(state.g[t], JSON.parse(JSON.stringify(fields))); deriveLayer(state.g[t], t); syncCard(t); }
  field = Object.keys(fields)[0];
  const layers = targets;
  if (!state.on) { saveState(); return; }          // graphics switched off: keep the setting, draw nothing
  schedule(...layers);
  if (field === "facesOn" || field === "fill" || field === "fn" || field === "visible") schedule("above");
    `<span class="sw" style="width:18px;border-radius:4px;background:linear-gradient(90deg,${x.cols.slice(0, 4).map(esc).join(",")})"></span>${esc(x.name)}</button>`).join("") +
    `<button class="mk ${s.colOpen ? "on" : ""}" id="${key}_colHead" title="Make your own mix">Your own</button>`;
  $(key + "_colHead").onclick = () => { s.colOpen = !s.colOpen; syncCard(key); saveState(); };
  box.querySelectorAll("button[data-id]").forEach(b => b.onclick = () => {
  $(key + "_eye").onclick = () => onLayerChange(key, "visible", !state.g[key].visible);
  $(key + "_gear").onclick = () => {
    setOpen = setOpen === key ? null : key; placeFx();
    LAYERS.forEach(l => syncCard(l.key));
    if (setOpen === key && state.g[key].fnOn) openFn(key);
  };
  for (const [part, f] of [["One", "one"], ["Mixed", "mixed"]]) $(`${key}_t${part}`).onclick = () => {
    const s = state.g[key];
    onLayerChange(key, s.facesOn && s.fill === f ? { facesOn: false } : { facesOn: true, fill: f });       // the one that is on switches the faces off
  };
  $(key + "_tLines").onclick = () => onLayerChange(key, "lines", !state.g[key].lines);
  $(key + "_tOutline").onclick = () => onLayerChange(key, "outline", !state.g[key].outline);
  for (const part of PARTS) $(`${key}_d${part}`).onclick = () => {                                         // the colour opens its choices, one at a time
    pop = pop && pop.key === key && pop.part === part ? null : { key, part };
    LAYERS.forEach(l => syncCard(l.key));
  };
  if (key !== "veg") $(key + "_fn").onchange = e => { onLayerChange(key, "fn", e.target.checked); if (e.target.checked) openFn(key); };
  $(key + "_faceCol").oninput = e => onLayerChange(key, "faceCol", e.target.value);
  for (const k of ["lines", "outline"]) {
    $(`${key}_${k}Col`).oninput = e => onLayerChange(key, k + "Col", e.target.value);
    $(`${key}_${k}W`).onchange = e => {
      const v = Math.max(0.05, parseFloat(String(e.target.value).replace(",", ".")) || (k === "outline" ? 0.3 : 0.1));
      onLayerChange(key, k + "W", Math.round(v * 100) / 100);
    };
  }
}
// the settings of shadows, windows and balconies sit in the settings of the building group that is open
function placeFx() { (setOpen && setOpen !== "veg" ? $(setOpen + "_fxSlot") : $("fx_home")).appendChild($("fx_l2")); }
// a click anywhere else closes the colour choices
let popClick = false;
document.addEventListener("click", e => { popClick = !!(e.target.closest && e.target.closest(".pop, .tg, #cpop")); }, true);
document.addEventListener("click", () => { if (pop && !popClick) { pop = null; LAYERS.forEach(l => syncCard(l.key)); } });
document.addEventListener("keydown", e => { if (e.key === "Escape" && pop) { pop = null; LAYERS.forEach(l => syncCard(l.key)); } });
$("pr_head").onclick = () => { $("pr_body").classList.toggle("hidden"); $("pr_chev").classList.toggle("open"); };
$("set_head").onclick = () => { $("set_body").classList.toggle("hidden"); $("set_chev").classList.toggle("open"); };
function openFn(key) { openFunctions(key).catch(e => { console.error(e); status("Could not read floor plans: " + e.message); }); }
  groupsLoaded = false; vegSorted = false; genTried = false;
// effects: one switch per layer; an effect that is on shows its main setting, and More opens the rest
function syncAo() {
  const A = state.ao;
  for (const k of ["opt", "base"]) $("e_ao_" + k + "W").classList.toggle("on", !!A.on && A[k] !== false);
  $("ao_k").value = A.k; $("ao_kVal").textContent = Math.round(A.k * 100) + " %";
  $("ao_row").classList.toggle("hidden", !A.on);
  syncFx();
}
function syncFx() {
  const F = state.fx, any = F.win || F.bal;
  for (const k of ["opt", "base"]) { $("e_win_" + k + "W").classList.toggle("on", !!F.w?.[k]); $("e_bal_" + k + "W").classList.toggle("on", !!F.b?.[k]); }
  $("fx_tintRow").classList.toggle("hidden", !F.win);
  $("fx_tint").value = F.shade ?? 0.1; $("fx_tintVal").textContent = shadeText(F.shade ?? 0.1);
  $("fx_balRow").classList.toggle("hidden", !F.bal);
  for (const k of ["balL", "balD", "balH"]) if (document.activeElement !== $("fx_" + k)) $("fx_" + k).value = F[k] ?? { balL: 3, balD: 2, balH: 1.2 }[k];
  $("fx_moreHead").classList.toggle("hidden", !any);
  $("fx_more").classList.toggle("hidden", !any || !F.moreOpen); $("fx_moreChev").classList.toggle("open", !!F.moreOpen);
  $("fx_varyRow").classList.toggle("hidden", !F.win);
  $("fx_vary").value = F.vary ?? 0.15; $("fx_varyVal").textContent = "±" + Math.round((F.vary ?? 0.15) * 100) + " %";
  $("fx_randRow").classList.toggle("hidden", !F.bal); $("fx_rand").checked = !!F.rand;
  $("fx_balShuffle").classList.toggle("hidden", !F.rand);
  $("fx_typesBox").classList.toggle("hidden", !any);
  $("fx_shuffle").classList.toggle("hidden", fxTypes().length < 2);
  $("fx_typesSub").textContent = fxTypes().length;
for (const k of ["opt", "base"]) {
  $("e_ao_" + k).onclick = () => { const A = state.ao; A[k] = !(A.on && A[k] !== false); A.on = !!(A.opt || A.base); syncAo(); schedule("ao"); };
  for (const [id, f] of [["e_win_", "w"], ["e_bal_", "b"]]) $(id + k).onclick = () => {
    state.fx[f][k] = !state.fx[f][k]; upgradeFx();
    if (!genSearched && genWanted()) groupsLoaded = false;
    syncFx(); schedule("fx");
  };
}
  groupsLoaded = false; vegSorted = false; genTried = false; sigs = null; sigsFailed = false;
  $("def_sub").textContent = pupaDefault ? new Date(pupaDefault.saved).toLocaleDateString("lt-LT") : "";
  for (const k of Object.keys(DEFAULTS)) state.g[k] = mergeLayer(k, pupaDefault?.g?.[k]);
      const old = s.g?.[k];
      if (old?.mode === "hidden") { old.mode = "original"; old.visible = false; }
      state.g[k] = mergeLayer(k, old);
upgradeFx();
  // DEV only: debug/probe.js in the test folder, when there is one, is run with access to Forma and the panel's data;
  // what it finds is saved by the test server into the same debug folder. Nothing leaves this computer.
  const send = (name, data) => fetch("/__dump?name=" + encodeURIComponent(name), { method: "POST", body: typeof data === "string" ? data : JSON.stringify(data) }).then(r => r.ok, () => false);
  import("/debug/probe.js?" + Date.now()).then(m => m.default?.({ Forma, send, fnReport, loadFunctions, loadGroups, triOf, get state() { return state; }, get groups() { return groups; }, get selPaths() { return selPaths; } }))
    .catch(e => { if (!/Failed to fetch|import|404/i.test(String(e))) console.warn("probe", e); });
