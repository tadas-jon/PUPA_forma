// ---------- PUPA colour styles ----------
let delPending = null;
function renderStyles(key) {
  const s = state.g[key], box = $(key + "_styles");
  if (!box) return;
  const kind = kindOf(key);
  const own = styleStore.filter(x => (x.kind || "bld") === kind);
  const ownNames = new Set(own.map(x => x.name)), builtNames = new Set(Object.values(kind === "veg" ? VEG_PALETTES : PALETTES).map(p => p.name));
  const list = [...Object.entries(kind === "veg" ? VEG_PALETTES : PALETTES).filter(([, p]) => !ownNames.has(p.name)).map(([id, p]) => ({ id, name: p.name, cols: p.cols, own: false })),
                ...own.map(x => ({ id: savedId(x), name: x.name, cols: x.cols, own: true }))];
  box.innerHTML = list.map(x => `<button data-id="${esc(x.id)}" class="${s.palette === x.id ? "on" : ""}">` +
    `<span class="sw" style="width:18px;border-radius:4px;background:linear-gradient(90deg,${x.cols.slice(0, 4).map(esc).join(",")})"></span>${esc(x.name)}</button>`).join("");
  box.querySelectorAll("button").forEach(b => b.onclick = () => {
    const x = list.find(y => y.id === b.dataset.id);
    onLayerChange(key, { palette: x.id, base: x.id, cols: x.cols.slice(), n: x.cols.length, con: 0, fromA: x.cols[0], fromB: x.cols[x.cols.length - 1] });
  });
  const mine = $(key + "_mine");
  mine.classList.toggle("hidden", !own.length);
  mine.innerHTML = own.map(x => `<div class="row"><span class="lbl">${esc(x.name)} <span class="sub">saved${x.saved ? " " + new Date(x.saved).toLocaleDateString("lt-LT") : ""}</span></span>
    <button class="btn st-del" data-id="${esc(savedId(x))}">${delPending === savedId(x) ? "Tap again" : builtNames.has(x.name) ? "Back to built in" : "Delete"}</button></div>`).join("");
  mine.querySelectorAll(".st-del").forEach(b => b.onclick = async () => {
    const id = b.dataset.id, x = own.find(y => savedId(y) === id);
    if (delPending !== id) { delPending = id; renderStyles(key); return; }       // second tap deletes
    delPending = null;
    await deleteStyle(x).catch(err => status("Could not delete: " + err.message));
  });
}
async function loadStyles() {
  try {
    const res = await Forma.extensions.storage.getTextObject({ key: STYLE_KEY, authcontext: await storageCtx("studio") });
    styleStore = res?.data ? (JSON.parse(res.data).styles || []) : [];
  } catch (e) { styleStore = []; console.warn("styles", e); }
}
async function storeStyles() {
  if (!(await Forma.getCanEditHub())) throw new Error("you need edit access to the PUPA hub");
  await Forma.extensions.storage.setObject({ key: STYLE_KEY, data: JSON.stringify({ styles: styleStore }), authcontext: await storageCtx("studio") });
}
async function saveStyle(key) {
  const name = $(key + "_stName").value.trim();
  if (!name) { status("Type a name for the colours first."); return; }
  const cols = colsOf(state.g[key]);
  await loadStyles();
  const kind = kindOf(key);
  styleStore = styleStore.filter(x => !(x.name === name && (x.kind || "bld") === kind)).concat([{ name, kind, cols, saved: Date.now() }]);
  try { await storeStyles(); }
  catch (e) { await loadStyles(); LAYERS.forEach(l => renderStyles(l.key)); throw e; }
  $(key + "_stName").value = "";
  const id = (kind === "veg" ? "sv:" : "s:") + name;
  onLayerChange(key, { palette: id, base: id, cols: cols.slice(), n: cols.length, con: 0 });
  LAYERS.forEach(l => renderStyles(l.key));
  status(`"${name}" saved to PUPA styles.`);
}
async function deleteStyle(st) {
  const name = st.name, kind = st.kind || "bld";
  await loadStyles();
  styleStore = styleStore.filter(x => !(x.name === name && (x.kind || "bld") === kind));
  await storeStyles();
  LAYERS.forEach(l => syncCard(l.key));
  status(`"${name}" deleted from PUPA styles.`);
}

for (const { key } of LAYERS) {
  document.querySelectorAll(`#${key}_mode button`).forEach(b => b.onclick = e => { e.stopPropagation(); if (state.g[key].mode !== b.dataset.mode && !state.g[key].open) { state.g[key].open = true; } onLayerChange(key, "mode", b.dataset.mode); });
  $(key + "_head").onclick = e => {
    if (e.target.closest(".seg, .switch")) return;
    state.g[key].open = !state.g[key].open; syncCard(key); saveState();
  };
  $(key + "_visible").onchange = e => onLayerChange(key, "visible", e.target.checked);
  $(key + "_colHead").onclick = () => { state.g[key].colOpen = !state.g[key].colOpen; syncCard(key); saveState(); };
  const nStep = d => { const s = state.g[key], n = colsOf(s).length; onLayerChange(key, "n", Math.min(16, Math.max(2, n + d))); };
  $(key + "_nMinus").onclick = () => nStep(-1);
  $(key + "_nPlus").onclick = () => nStep(1);
  $(key + "_con").oninput = e => { $(key + "_conVal").textContent = Math.round(e.target.value * 100) + " %"; };
  $(key + "_con").onchange = e => onLayerChange(key, "con", parseFloat(e.target.value));
  const makeRange = () => { const s = state.g[key], cols = rangeCols(s.fromA, s.fromB, 7); onLayerChange(key, { cols, n: 7, con: 0, palette: "own" }); };
  $(key + "_fromA").onchange = e => { state.g[key].fromA = e.target.value; makeRange(); };
  $(key + "_fromB").onchange = e => { state.g[key].fromB = e.target.value; makeRange(); };
  $(key + "_stSave").onclick = () => saveStyle(key).catch(err => status("Could not save: " + err.message));
  $(key + "_stUndo").onclick = () => {                       // back to the style as it was picked
    const st = styleById(state.g[key].base); if (!st) return;
    $(key + "_stName").value = "";
    onLayerChange(key, { palette: state.g[key].base, cols: st.cols.slice(), n: st.cols.length, con: 0, fromA: st.cols[0], fromB: st.cols[st.cols.length - 1] });
  };
  $(key + "_shuffle").onclick = () => onLayerChange(key, "seed", Math.floor(Math.random() * 1e6));
  $(key + "_faces").onchange = e => onLayerChange(key, "faces", e.target.checked);
  if (key !== "veg") {
    $(key + "_edges").onchange = e => onLayerChange(key, "edgesOff", !e.target.checked);
    $(key + "_formaCol").oninput = e => onLayerChange(key, "formaCol", e.target.value);
  }
  $(key + "_faceCol").oninput = e => onLayerChange(key, "faceCol", e.target.value);
  for (const k of ["lines", "outline"]) {
    $(`${key}_${k}`).onchange = e => onLayerChange(key, k, e.target.checked);
    $(`${key}_${k}Col`).oninput = e => onLayerChange(key, k + "Col", e.target.value);
    $(`${key}_${k}W`).onchange = e => {
      const v = Math.max(0.05, parseFloat(String(e.target.value).replace(",", ".")) || (k === "outline" ? 0.3 : 0.1));
      onLayerChange(key, k + "W", Math.round(v * 100) / 100);
    };
  }
}
$("pr_head").onclick = () => { $("pr_body").classList.toggle("hidden"); $("pr_chev").classList.toggle("open"); };
$("set_head").onclick = () => { $("set_body").classList.toggle("hidden"); $("set_chev").classList.toggle("open"); };
for (const key of ["opt", "base"]) {
  $(key + "_fnHead").onclick = () => {
    const s = state.g[key];
    s.fnOpen = !s.fnOpen; syncFn(key); saveState();
    if (s.fnOpen) openFunctions(key).catch(e => { console.error(e); status("Could not read floor plans: " + e.message); });
  };
  $(key + "_fnOn").onchange = e => { state.g[key].fnOn = e.target.checked; syncFn(key); renderFnList(key); schedule(key); };
}
const ds = (field, v) => { state.dist[field] = v; syncDist(); schedule("dist"); };
const num = (v, d) => { const x = parseFloat(String(v).replace(",", ".")); return isNaN(x) ? d : Math.max(0, x); };
$("ds_on").onchange = e => ds("on", e.target.checked);
$("ds_from").onchange = e => ds("from", num(e.target.value, 2));
$("ds_to").onchange = e => ds("to", num(e.target.value, 8));
$("ds_col").oninput = e => ds("col", e.target.value);
$("ds_grad").onchange = e => ds("grad", e.target.checked);
$("ds_farCol").oninput = e => ds("farCol", e.target.value);
$("ds_labels").onchange = e => ds("labels", e.target.checked);
$("ds_labelCol").oninput = e => ds("labelCol", e.target.value);
$("ds_labelSize").onchange = e => ds("labelSize", Math.max(0.3, num(e.target.value, 1.2)));
$("ds_base").onchange = e => ds("base", e.target.checked);
document.querySelectorAll("#ab_quick button").forEach(b => b.onclick = () => ab("floor", +b.dataset.f));
document.querySelectorAll("#ds_quick button").forEach(b => b.onclick = () => {
  const [a, c] = b.dataset.r.split("-").map(Number);
  state.dist.from = a; state.dist.to = c; syncDist(); schedule("dist");
});
$("ds_hoverCol").oninput = e => { state.dist.hoverCol = e.target.value; saveState(); showUnits(); };
$("ds_units").onchange = e => { state.dist.showUnits = e.target.checked; pickedRow = null; renderDistList(); showUnits(); saveState(); };
$("ds_head").onclick = () => { state.dist.open = !state.dist.open; renderDistList(); saveState(); };
$("ds_csv").onclick = () => distCsv().catch(e => status("Copy failed: " + e.message));
// mark the vegetation selected in Forma as trees or as areas/lines; remembered for this project
function markVeg(kind) {
  const tops = new Set();
  for (const p of selPaths) {
    const top = groups.vegAll.find(v => p === v || p.startsWith(v + "/"));
    if (top) tops.add(top);
    else if (kind && !groups.opt.concat(groups.base).some(b => p === b || p.startsWith(b + "/"))) tops.add(p);   // not seen as vegetation yet: take it as it is
  }
  if (!tops.size) { status("Select trees, tree areas or tree lines in Forma first (buildings cannot be marked)."); return; }
  for (const p of tops) { if (kind) vegMarks[p] = kind; else delete vegMarks[p]; }
  try { localStorage.setItem(VEG_MARK_KEY, JSON.stringify(vegMarks)); } catch {}
  groupsLoaded = false; vegSorted = false;
  status(`${tops.size} item${tops.size > 1 ? "s" : ""} ${kind === "tree" ? "marked as trees" : kind ? "marked as areas/lines" : "set back to automatic"}.`);
  schedule("veg", "sel");
}
$("veg_opacity").oninput = e => { $("veg_opacityVal").textContent = Math.round(e.target.value * 100) + " %"; };
$("veg_opacity").onchange = e => onLayerChange("veg", "opacity", parseFloat(e.target.value));
const setTol = (field, v) => { state.tol[field] = v; syncTol(); schedule("opt", "base", "veg", "gen"); };
$("tol_gap").onchange = e => setTol("gap", Math.min(2, Math.max(0, parseFloat(String(e.target.value).replace(",", ".")) || 0)));
$("tol_angle").onchange = e => setTol("angle", Math.min(30, Math.max(0.1, parseFloat(String(e.target.value).replace(",", ".")) || 3)));
function syncTol() { $("tol_gap").value = state.tol.gap; $("tol_angle").value = state.tol.angle; }
function syncAo() { $("ao_on").checked = state.ao.on; $("ao_k").value = state.ao.k; $("ao_kVal").textContent = Math.round(state.ao.k * 100) + " %"; $("ao_row").classList.toggle("hidden", !state.ao.on);
  $("ao_layers").classList.toggle("hidden", !state.ao.on); $("ao_opt").classList.toggle("on", state.ao.opt !== false); $("ao_base").classList.toggle("on", state.ao.base !== false); syncFx(); }
function syncFx() {
  const F = state.fx, on = [state.ao.on && "soft shadows", F.win && "windows", F.bal && "balconies"].filter(Boolean);
  $("fx_sub").textContent = on.length ? on.join(", ").replace(/^./, c => c.toUpperCase()) : "Off";
  $("fx_body").classList.toggle("hidden", !F.open); $("fx_chev").classList.toggle("open", !!F.open);
  $("fx_win").checked = F.win; $("fx_bal").checked = F.bal;
  $("fx_layers").classList.toggle("hidden", !F.win && !F.bal);
  $("fx_moreHead").classList.toggle("hidden", !F.win && !F.bal);
  $("fx_more").classList.toggle("hidden", !(F.win || F.bal) || !F.moreOpen); $("fx_moreChev").classList.toggle("open", !!F.moreOpen);
  $("fx_moreSub").textContent = [F.win && `tint ${shadeText(F.shade ?? 0.1)}`, F.bal && `balconies ${fmt1(F.balL ?? 3)} × ${fmt1(F.balD ?? 2)} m${F.rand ? ", random" : ""}`, `${fxTypes().length} section type${fxTypes().length > 1 ? "s" : ""}`].filter(Boolean).join(" · ");
  $("fx_varyRow").classList.toggle("hidden", !F.win);
  $("fx_vary").value = F.vary ?? 0.15; $("fx_varyVal").textContent = "±" + Math.round((F.vary ?? 0.15) * 100) + " %";
  $("ao_more").classList.toggle("hidden", !F.aoOpen || !state.ao.on); $("ao_chev").classList.toggle("open", !!F.aoOpen);
  $("fx_opt").classList.toggle("on", F.opt !== false); $("fx_base").classList.toggle("on", F.base !== false); $("fx_gen").classList.toggle("on", F.gen !== false);
  $("fx_randRow").classList.toggle("hidden", !F.bal); $("fx_rand").checked = !!F.rand;
  $("fx_balRow").classList.toggle("hidden", !F.bal);
  for (const k of ["balL", "balD", "balH"]) if (document.activeElement !== $("fx_" + k)) $("fx_" + k).value = F[k] ?? { balL: 3, balD: 2, balH: 1.2 }[k];
  $("fx_balShuffle").classList.toggle("hidden", !F.rand);
  $("fx_typesBox").classList.toggle("hidden", !F.win && !F.bal);
  $("fx_shuffle").classList.toggle("hidden", fxTypes().length < 2);
  $("fx_tintRow").classList.toggle("hidden", !F.win);
  $("fx_tint").value = F.shade ?? 0.1; $("fx_tintVal").textContent = shadeText(F.shade ?? 0.1);
  const nT = fxTypes().length;
  $("fx_typesSub").textContent = nT === 1 ? "1 type, used on every building" : `${nT} types, spread at random over the buildings`;
  $("fx_typesBody").classList.toggle("hidden", !F.typesOpen); $("fx_typesChev").classList.toggle("open", !!F.typesOpen);
  renderFxTypes();
}
// section types: a summary line with a small elevation sketch; tap to open the fields
const FX_ROWS = [
  ["Section width", "where the floor plan does not divide the facade", [["secW", "m"]]],
  ["Windows per section", "", [["winCount", ""]]],
  ["Window", "width × height", [["winW", "×"], ["winH", "m"]]],
  ["Ground floor windows", "how many per section", [["gCount", ""]]],
  ["Ground floor window", "width × height", [["gW", "×"], ["gH", "m"]]],
  ["Balcony", "on every Nth window", [["balEvery", ""]]],
];
const FX_INT = new Set(["gCount", "balEvery", "winCount"]);
const fxOpenType = new Set();
const fmt1 = v => String(Math.round(v * 10) / 10).replace(".", ",");
// three sections, two upper floors and the ground floor, to scale (floors 3 m, ground 3.5 m)
function typeSketch(T) {
  const n = 3, W = n * T.secW, H = 3.5 + 2 * 3, s = 30 / H, w = W * s;
  const r = (x, y, ww, hh, c) => `<rect x="${(x * s).toFixed(1)}" y="${(30 - (y + hh) * s).toFixed(1)}" width="${(ww * s).toFixed(1)}" height="${(hh * s).toFixed(1)}" fill="${c}"/>`;
  let out = r(0, 0, W, H, "#d8d8dc");
  for (let i = 0; i < n; i++) {
    const s0 = i * T.secW, k = Math.max(1, Math.round(T.gCount)), slot = T.secW / k, gw = Math.min(T.gW, slot - 0.5, T.secW - 0.2), gh = Math.min(T.gH, 3);
    for (let j = 0; j < k; j++) out += r(s0 + (j + 0.5) * slot - gw / 2, 0, gw, gh, "#ffffff");
    for (const z of [3.5, 6.5]) { const kk = Math.max(1, Math.round(T.winCount)), sl = T.secW / kk, ww = Math.min(T.winW, kk > 1 ? sl - 0.5 : T.secW - 0.2, T.secW - 0.2), wh = Math.min(T.winH, 2.5);
      for (let j = 0; j < kk; j++) out += r(s0 + (j + 0.5) * sl - ww / 2, z, ww, wh, "#ffffff"); }
  }
  return `<svg width="${w.toFixed(0)}" height="30" style="flex:none;border-radius:3px">${out}</svg>`;
}
function renderFxTypes() {
  const types = fxTypes(), box = $("fx_types");
  if (box.contains(document.activeElement) && document.activeElement.tagName === "INPUT") return;    // do not redraw while typing
  box.innerHTML = types.map((T, i) => {
    const open = fxOpenType.has(i);
    const sum = `${fmt1(T.secW)} m · ${T.winCount > 1 ? T.winCount + " × " : ""}window ${fmt1(T.winW)} × ${fmt1(T.winH)} · ground ${T.gCount} × ${fmt1(T.gW)} × ${fmt1(T.gH)} · balcony 1/${T.balEvery}` + (T.coreMode === "own" ? ` · core glass ${fmt1(T.coreW)}, gap ${fmt1(T.coreGap)}` : "");
    return `<div class="row disclosure group-head fx-head" data-i="${i}">${typeSketch(T)}<span class="lbl"><b>${esc(T.name)}</b><div class="sub">${sum}</div></span><span class="chev ${open ? "open" : ""}">›</span></div>` +
      (!open ? "" : `<div class="row"><span class="lbl">Name</span><input type="text" class="txt" style="max-width:150px" data-i="${i}" data-f="name" value="${esc(T.name)}"></div>` +
        FX_ROWS.map(([lbl, sub, fields]) => `<div class="row"><span class="lbl">${lbl} <div class="sub">${sub}</div></span><span class="inline">` +
          fields.map(([f, unit]) => `<input type="number" class="num" data-i="${i}" data-f="${f}" value="${T[f]}" min="${FX_INT.has(f) ? 1 : 0.1}" step="${FX_INT.has(f) ? 1 : 0.1}">` +
            (unit ? `<span class="unit">${unit}</span>` : "")).join("") + `</span></div>`).join("") +
        `<div class="row"><span class="lbl">Core <div class="sub">Stairs and lifts, from the floor plan. No balconies</div></span>
          <div class="seg mini" style="width:130px"><button class="fx-core ${T.coreMode !== "own" ? "on" : ""}" data-i="${i}" data-m="same">Same</button><button class="fx-core ${T.coreMode === "own" ? "on" : ""}" data-i="${i}" data-m="own">Own</button></div></div>` +
        (T.coreMode === "own" ? `<div class="row"><span class="lbl">Core curtain wall <div class="sub">gap, pane width (at least). Height as the floor's windows</div></span><span class="inline">` +
          [["coreGap", ","], ["coreW", "m"]].map(([f, unit]) => `<input type="number" class="num" data-i="${i}" data-f="${f}" value="${T[f]}" min="${FX_INT.has(f) ? 1 : 0.1}" step="${FX_INT.has(f) ? 1 : 0.1}">` + (unit ? `<span class="unit">${unit}</span>` : "")).join("") + `</span></div>` : "") +
        (types.length > 1 ? `<div class="row"><span class="lbl"></span><button class="btn fx-del" data-i="${i}">Delete ${esc(T.name)}</button></div>` : ""));
  }).join("");
  box.querySelectorAll(".fx-head").forEach(h => h.onclick = () => { const i = +h.dataset.i; fxOpenType.has(i) ? fxOpenType.delete(i) : fxOpenType.add(i); renderFxTypes(); });
  box.querySelectorAll("input").forEach(inp => inp.onchange = () => {
    const types = fxTypes(), T = types[+inp.dataset.i], f = inp.dataset.f;
    if (f === "name") T.name = inp.value.trim() || T.name;
    else {
      let v = parseFloat(String(inp.value).replace(",", "."));
      if (isNaN(v)) v = FX_TYPE[f];
      T[f] = FX_INT.has(f) ? Math.max(1, Math.round(v)) : Math.max(0.1, Math.round(v * 10) / 10);
    }
    state.fx.types = types; inp.blur(); syncFx(); schedule("fx");
  });
  box.querySelectorAll(".fx-core").forEach(b => b.onclick = () => {
    const types = fxTypes(); types[+b.dataset.i].coreMode = b.dataset.m; state.fx.types = types; syncFx(); schedule("fx");
  });
  box.querySelectorAll(".fx-del").forEach(b => b.onclick = () => {
    const types = fxTypes(); types.splice(+b.dataset.i, 1); fxOpenType.clear(); state.fx.types = types; syncFx(); schedule("fx");
  });
}
$("fx_moreHead").onclick = () => { state.fx.moreOpen = !state.fx.moreOpen; syncFx(); saveState(); };
$("ao_open").onclick = () => { state.fx.aoOpen = !state.fx.aoOpen; syncFx(); saveState(); };
$("fx_vary").oninput = e => { $("fx_varyVal").textContent = "±" + Math.round(e.target.value * 100) + " %"; };
$("fx_vary").onchange = e => { state.fx.vary = parseFloat(e.target.value); syncFx(); schedule("fx"); };
$("fx_tintShuffle").onclick = () => { state.fx.tintSeed = Math.floor(Math.random() * 1e6); schedule("fx"); };
$("fx_typesHead").onclick = () => { state.fx.typesOpen = !state.fx.typesOpen; syncFx(); saveState(); };
$("fx_tint").oninput = e => { $("fx_tintVal").textContent = shadeText(+e.target.value); };
$("fx_tint").onchange = e => { state.fx.shade = parseFloat(e.target.value); syncFx(); schedule("fx"); };
$("fx_add").onclick = () => {
  const types = fxTypes(), last = types[types.length - 1];
  types.push({ ...last, name: "Section " + String.fromCharCode(65 + types.length % 26) });
  fxOpenType.clear(); fxOpenType.add(types.length - 1);
  state.fx.types = types; syncFx(); schedule("fx");
};
$("fx_shuffle").onclick = () => { state.fx.seed = Math.floor(Math.random() * 1e6); schedule("fx"); };
$("fx_balShuffle").onclick = () => { state.fx.balSeed = Math.floor(Math.random() * 1e6); schedule("fx"); };
for (const k of ["balL", "balD", "balH"]) $("fx_" + k).onchange = e => {
  const v = parseFloat(String(e.target.value).replace(",", "."));
  state.fx[k] = isNaN(v) ? { balL: 3, balD: 2, balH: 1.2 }[k] : Math.max(0.1, Math.round(v * 10) / 10); syncFx(); schedule("fx");
};
$("fx_rand").onchange = e => { state.fx.rand = e.target.checked; syncFx(); schedule("fx"); };
for (const key of ["opt", "base"]) {
  $(key + "_genHead").onclick = () => {
    const G = GS(key); G.open = !G.open; renderGen(key); saveState();
    if (G.open && !genSearched) { groupsLoaded = false; status("Looking for generic models…"); schedule("gen"); }
  };
  $(key + "_genOn").onchange = e => { GS(key).on = e.target.checked; genChanged(key); };
  $(key + "_genInfo").onclick = async () => {
    try {
      const list = genOf(key).slice(0, 8); await pool(list, 4, genColourOf);
      const out = list.map(p => ({ name: treeInfo?.get(p)?.name, category: treeInfo?.get(p)?.cat, triangles: (triCache.get(p)?.length || 0) / 9, inFile: genCol.get(p)?.tris, main: genCol.get(p)?.main, ...genCol.get(p)?.info }));
      await navigator.clipboard.writeText(JSON.stringify(out, null, 1)); status("Model colour info copied. Paste it to Claude.");
    } catch (err) { status("Could not copy: " + err.message); }
  };
  $(key + "_genKeep").onchange = e => { GS(key).keepCol = e.target.checked; genChanged(key); };
  $(key + "_genOwn").onchange = e => { GS(key).own = e.target.checked; genChanged(key); };
  $(key + "_genFaceCol").oninput = e => { GS(key).faceCol = e.target.value; genChanged(key); };
  for (const L of ["Lines", "Outline"]) { const k = L.toLowerCase();
    $(key + "_gen" + L).onchange = e => { GS(key)[k] = e.target.checked; genChanged(key); };
    $(key + "_gen" + L + "Col").oninput = e => { GS(key)[k + "Col"] = e.target.value; genChanged(key); };
    $(key + "_gen" + L + "W").onchange = e => { const v = parseFloat(String(e.target.value).replace(",", ".")); GS(key)[k + "W"] = Math.max(0.05, Math.round((isNaN(v) ? (k === "outline" ? 0.3 : 0.1) : v) * 100) / 100); genChanged(key); };
  }
}
$("fx_head").onclick = () => { state.fx.open = !state.fx.open; syncFx(); saveState(); };
$("fx_win").onchange = e => { state.fx.win = e.target.checked; if (!genSearched && genWanted()) groupsLoaded = false; syncFx(); schedule("fx"); };
$("fx_bal").onchange = e => { state.fx.bal = e.target.checked; if (!genSearched && genWanted()) groupsLoaded = false; syncFx(); schedule("fx"); };
$("fx_opt").onclick = () => { state.fx.opt = state.fx.opt === false; syncFx(); schedule("fx"); };
$("fx_base").onclick = () => { state.fx.base = state.fx.base === false; syncFx(); schedule("fx"); };
$("fx_gen").onclick = () => { state.fx.gen = state.fx.gen === false; if (state.fx.gen && !genSearched) groupsLoaded = false; syncFx(); schedule("fx"); };
$("ao_opt").onclick = () => { state.ao.opt = state.ao.opt === false; syncAo(); schedule("ao"); };
$("ao_base").onclick = () => { state.ao.base = state.ao.base === false; syncAo(); schedule("ao"); };
$("ao_on").onchange = e => { state.ao.on = e.target.checked; syncAo(); schedule("ao"); };
$("ao_k").oninput = e => { $("ao_kVal").textContent = Math.round(e.target.value * 100) + " %"; };
$("ao_k").onchange = e => { state.ao.k = parseFloat(e.target.value); syncAo(); if (state.ao.on) schedule("ao"); };
$("g_on").onchange = e => {
  state.on = e.target.checked; syncMaster();
  // off: wipe everything the panel drew, coloured or hid in one go, then redraw only the analysis that is switched on
  if (!state.on) schedule("off", "opt", "base", "veg", "sel", "above", "dist", "cut");
  else schedule("opt", "base", "veg", "sel", "above", "ao", "fx");
};
$("sel_on").onchange = e => { state.sel.on = e.target.checked; syncSel(); schedule("sel"); };
$("sel_col").oninput = e => { state.sel.col = e.target.value; schedule("sel"); };
function syncSel() { setTimeout(refreshSwatches); $("sel_on").checked = state.sel.on; $("sel_col").value = state.sel.col; $("sel_col").classList.toggle("dim", !state.sel.on); $("g_click").checked = state.selectable; $("g_auto").checked = state.auto; }
$("g_click").onchange = e => { state.selectable = e.target.checked; syncCard("veg"); schedule("opt", "base", "veg", "sel"); };
$("pr_saveBtn").onclick = async () => {
  const name = $("pr_name").value.trim();
  if (!name) { status("Type a name for the preset first."); return; }
  const scope = $("pr_where").value;
  await loadPresets(scope);
  presetStore[scope] = presetStore[scope].filter(p => p.name !== name).concat([{ name, saved: Date.now(), p: snapshot() }]);
  try { await savePresets(scope); state.preset = name; status(`"${name}" saved for ${scope === "studio" ? "PUPA" : "this project"}.`); $("pr_name").value = ""; }
  catch (e) { status("Could not save: " + e.message); await loadPresets(scope); }
  renderPresets();
};
Promise.all([loadPresets("studio"), loadPresets("project")]).then(renderPresets);
loadStyles().then(() => LAYERS.forEach(l => syncCard(l.key)));
const ct = (field, v) => { state.cut[field] = v; if (state.cut.on && !genSearched) groupsLoaded = false; syncCut(); schedule("opt", "base", "gen", "cut", "fx", "ao", "sel"); };
const ctNum = (e, dflt, min) => { const v = parseFloat(String(e.target.value).replace(",", ".")); return Math.max(min, Math.round((isNaN(v) ? dflt : v) * 100) / 100); };
$("ct_on").onchange = e => ct("on", e.target.checked);
$("ct_minus").onclick = () => ct("floor", Math.max(1, state.cut.floor - 1));
$("ct_plus").onclick = () => ct("floor", state.cut.floor + 1);
$("ct_h").onchange = e => ct("h", ctNum(e, 1.8, 0.5));
$("ct_ext").onchange = e => ct("ext", ctNum(e, 0.4, 0.05));
$("ct_int").onchange = e => ct("int", ctNum(e, 0.15, 0.05));
$("ct_col").oninput = e => ct("col", e.target.value);
$("ct_fn").onchange = e => ct("fn", e.target.checked);
document.querySelectorAll("#ct_mode button").forEach(b => b.onclick = () => ct("mode", b.dataset.m));
document.querySelectorAll("#ct_gMode button").forEach(b => b.onclick = () => { if (b.dataset.g === "1" && !state.cut.groundOn && cutAuto != null) state.cut.ground = Math.round(cutAuto * 10) / 10; ct("groundOn", b.dataset.g === "1"); });
$("ct_ground").onchange = e => { const v = parseFloat(String(e.target.value).replace(",", ".")); ct("ground", isNaN(v) ? 0 : Math.round(v * 100) / 100); };
document.querySelectorAll("#ct_wall button").forEach(b => b.onclick = () => ct("wallFn", b.dataset.w === "1"));
document.querySelectorAll("#ct_scope button").forEach(b => b.onclick = () => ct("base", b.dataset.b === "1"));
const ab = (field, v) => { state.above[field] = v; syncAbove(); schedule("above"); if (field === "fh" && fxOn()) schedule("fx"); };
$("ab_on").onchange = e => ab("on", e.target.checked);
$("ab_minus").onclick = () => ab("floor", Math.max(0, state.above.floor - 1));
$("ab_plus").onclick = () => ab("floor", state.above.floor + 1);
$("ab_col").oninput = e => ab("col", e.target.value);
$("ab_base").onchange = e => ab("base", e.target.checked);
$("ab_fh").onchange = e => ab("fh", Math.max(1, parseFloat(e.target.value) || 3));

// remove everything this panel has drawn or coloured, and show again what it has hidden.
// hard = also show everything hidden in the scene (Refresh button); otherwise only what this panel hid itself,
// so nothing that was hidden in Forma's own menus is switched back on
async function wipeScene(hard) {
  try { await Forma.render.cleanup(); } catch (e) { console.warn(e); }
  try { await Forma.render.elementColors.clearAll(); } catch (e) { console.warn(e); }
  try {
    let left = null;                                             // hidden by an earlier panel (before a reload)
    try { left = JSON.parse(localStorage.getItem(HIDDEN_KEY)); } catch {}
    const mine = [...new Set([...Object.values(layerState).flatMap(l => l.hidden || []), ...(Array.isArray(left) ? left : [])])];
    if (hard || !Array.isArray(left)) await Forma.render.unhideAllElements();
    else if (mine.length) await Forma.render.unhideElementsBatch({ paths: mine });
  } catch (e) { console.warn(e); }
  for (const k in layerState) layerState[k] = { hidden: [], meshIds: [], colored: [] };
  aboveMeshId = null; selMeshId = null; aoMeshIds = []; gcMeshIds = []; cutMeshIds = []; fxMeshIds = []; genMeshIds = { opt: [], base: [] }; distMeshIds = []; hoverMeshId = null; extraHoverIds = [];
  rememberHidden();
}
// forget everything read from Forma, so the next drawing reads the whole model again (Refresh button)
function forgetGeometry() {
  triEpoch++;
  for (const cache of [triCache, floorCache, wallCache, treeCache, edgeCache, planCache, genClean, genCol, liftCache]) cache.clear();
  genGeo = {};
  for (const k in geo) delete geo[k];
  for (const k in fnData) delete fnData[k];
  for (const k in outlineCache) delete outlineCache[k];
  try { localStorage.removeItem(TREE_KEY); } catch {}
  memo.clear(); chCache.clear();
  groupsLoaded = false; vegSorted = false; sigs = null; sigsFailed = false;
}
// the model changed: find which top-level elements changed, forget only what was read from those,
// and return the layers that have to be drawn again. Everything else stays as it is.
async function modelChanged() {
  const before = { opt: groups.opt, base: drawList("base"), veg: groups.vegAll };
  rootSeen = null;
  triEpoch++;                                                    // answers still on their way belong to the old model
  let changed = null;                                            // null = not known: then the option buildings count as changed
  const diff = now => { if (!(sigs && now)) return null; const c = new Set(); for (const [k, v] of now) if (sigs.get(k) !== v) c.add(k); for (const k of sigs.keys()) if (!now.has(k)) c.add(k); return c; };
  // what changed is asked first: when only existing proposal buildings changed, the element tree is not read again
  let now = sigMode === "tree" && sigs ? await readSigs(lastRootUrn).catch(() => null) : null;
  const early = !!now && sigMode === "tree";
  if (early) changed = diff(now);
  const optBefore = new Set(before.opt.map(rootKey));
  await loadGroups(!!(early && changed && [...changed].every(k => optBefore.has(k) && now.has(k))));
  if (!early) { now = await readSigs(lastRootUrn).catch(() => null); changed = diff(now); }
  sigs = now; sigsFailed = !now; chCache.clear(); showSigMode();
  const optKeys = new Set([...before.opt, ...groups.opt].map(rootKey));
  const isChanged = p => changed ? changed.has(rootKey(p)) : optKeys.has(rootKey(p));
  for (const cache of [triCache, floorCache, wallCache, treeCache, edgeCache, planCache, genCol])
    for (const p of [...cache.keys()]) if (isChanged(p)) cache.delete(p);
  if (vegSorted && groups.vegAll.some(p => !treeCache.has(p))) { vegSorted = false; setVegGroups(); }
  const redo = [], touched = new Set();
  for (const k of ["opt", "base", "veg"]) {
    const was = before[k], cur = k === "veg" ? groups.vegAll : drawList(k);
    if (was.length === cur.length && !cur.some((p, i) => p !== was[i] || isChanged(p))) continue;
    touched.add(k);
    delete geo[k]; delete fnData[k]; if (k === "veg") delete geo.vegArea;
    const ls = layerState[k] ||= { hidden: [], meshIds: [], colored: [] };
    ls.changed = true;
    if (layerActive(k) || ls.hidden.length || ls.colored.length || ls.meshIds.length) redo.push(k);
  }
  if (state.above.on && (touched.has("opt") || (state.above.base && touched.has("base")))) redo.push("above");
  if (state.cut.on && (touched.has("opt") || touched.has("base"))) redo.push("opt", "base", "cut");
  if (state.dist.on && (touched.has("opt") || (state.dist.base && touched.has("base")))) redo.push("dist");
  if (touched.size) redo.push("sel");
  if (state.ao.on && (touched.has("opt") || touched.has("base"))) redo.push("ao");
  if (fxOn() && (touched.has("opt") || touched.has("base"))) redo.push("fx");
  if (groups.gen.length || genWanted()) redo.push("gen");
  if (redo.length > 1) status("Model changed, updating…");
  return redo;
}
$("btnTiming").onclick = async () => {
  try {
    const n = k => groups[k]?.length || 0, tris = [...triCache.values()].reduce((a, t) => a + (t ? t.length / 9 : 0), 0);
    const out = { model: { proposal: n("opt"), base: n("base"), vegetation: n("vegAll"), generic: n("gen"), triangles: Math.round(tris) }, versions: sigMode,
      on: { graphics: state.on, modes: Object.fromEntries(LAYERS.map(l => [l.key, state.g[l.key].visible ? state.g[l.key].mode : "hidden"])), lines: LAYERS.filter(l => state.g[l.key].lines).map(l => l.key), outline: LAYERS.filter(l => state.g[l.key].outline).map(l => l.key),
        selectable: state.selectable, shadows: state.ao.on, windows: state.fx.win, balconies: state.fx.bal, cut: state.cut.on, above: state.above.on, distance: state.dist.on },
      runs: perf.log };
    await navigator.clipboard.writeText(JSON.stringify(out));
    status("Timing copied. Paste it to Claude.");
  } catch (e) { status("Could not copy: " + e.message); }
};
$("btnRefresh").onclick = () => {
  status("Reloading geometry…");
  schedule("reset", "opt", "base", "veg", "above", "dist", "sel", "ao", "fx", "cut");
};
// redraw after a change to the model (move, edit, add, delete); waits until Forma has saved the change
let editTimer = null, lastRootUrn = null;
function onModelEdit(e) {
  editSeq++; memo.drop();                                        // what was read in the last seconds may already be the new model: not kept
  if (e?.rootUrn) lastRootUrn = e.rootUrn;
  if (!state.auto) { stale = true; return; }
  clearTimeout(editTimer);
  editTimer = setTimeout(() => schedule("edit"), 400);
}
(Forma.udm?.subscribe ? Forma.udm.subscribe(onModelEdit, { debouncedPersistedOnly: true })
                      : Forma.proposal.subscribe(onModelEdit, { debouncedPersistedOnly: true })).catch(e => console.warn("no model updates", e));
$("g_auto").onchange = e => { state.auto = e.target.checked; saveState(); };
// PUPA defaults: a look saved for the whole studio (Forma hub); Reset goes back to it
const DEF_KEY = "pupa-defaults-v1";
let pupaDefault = null;
async function loadDefault() {
  try { const r = await Forma.extensions.storage.getTextObject({ key: DEF_KEY, authcontext: await storageCtx("studio") }); pupaDefault = r?.data ? JSON.parse(r.data) : null; }
  catch (e) { pupaDefault = null; console.warn("defaults", e); }
  $("def_sub").textContent = pupaDefault ? `Saved ${new Date(pupaDefault.saved).toLocaleDateString("lt-LT")}; Reset goes back to it` : "Not set: Reset uses the built-in look";
}
async function storeDefault(v) {
  if (!(await Forma.getCanEditHub())) throw new Error("you need edit access to the PUPA hub");
  await Forma.extensions.storage.setObject({ key: DEF_KEY, data: JSON.stringify(v), authcontext: await storageCtx("studio") });
}
$("def_save").onclick = async () => {
  try { const v = { saved: Date.now(), g: snapshot().g }; await storeDefault(v); pupaDefault = v; await loadDefault(); status("Current look saved as the PUPA default."); }
  catch (e) { status("Could not save: " + e.message); }
};
$("def_clear").onclick = async () => {
  try { await storeDefault(null); pupaDefault = null; await loadDefault(); status("PUPA default removed: Reset uses the built-in look."); }
  catch (e) { status("Could not change: " + e.message); }
};
loadDefault();
loadSwatches();
$("sw_head").onclick = () => { $("sw_body").classList.toggle("hidden"); $("sw_chev").classList.toggle("open"); };
$("sw_save").onclick = async () => {
  try {
    if (!(await Forma.getCanEditHub())) throw new Error("you need edit access to the PUPA hub");
    await Forma.extensions.storage.setObject({ key: SWATCH_KEY, data: JSON.stringify(swatches), authcontext: await storageCtx("studio") });
    status("Colour choices saved for PUPA.");
  } catch (e) { status("Could not save: " + e.message); }
};
$("sw_reset").onclick = () => {
  swatches = Object.fromEntries(Object.entries(SWATCH_SETS).map(([k, v]) => [k, v.cols.slice()]));
  renderSwatchSettings(); refreshSwatches();
  status("Built-in colour choices back. Press Save for PUPA to keep them for everyone.");
};
$("btnReset").onclick = () => {
  state.g = JSON.parse(JSON.stringify(DEFAULTS));
  if (pupaDefault?.g) for (const k of Object.keys(DEFAULTS)) state.g[k] = { ...state.g[k], ...JSON.parse(JSON.stringify(pupaDefault.g[k] || {})) };
  state.on = true; state.preset = null;
  LAYERS.forEach(l => syncCard(l.key)); syncMaster(); renderPresets();
  schedule("opt", "base", "veg", "sel", "ao", "fx");
  status(pupaDefault ? "Back to the PUPA default." : "Back to the built-in look.");
};

// =====================================================================
// METRICS
// =====================================================================
let data = [], csvRows = [];
const NOTES = {
  facade: "m². Facade = faces within the wall tolerance of vertical. N 315–45°, E 45–135°, S 135–225°, W 225–315°. Assumes project +Y = north (use North offset). Walls between touching buildings are counted.",
  func: "m² GFA by function, from Forma Area metrics (same numbers as Forma's own panel).",
  floors: "m² per floor. 'units' = floor plans with units and functions; 'floors' = floor outlines only (no function per floor). Elevation is relative to the building base.",
};

async function scopePaths() {
  if (!groupsLoaded) await loadGroups();
  return state.scope === "option" ? groups.opt : state.scope === "base" ? groups.base : [...groups.opt, ...groups.base];
}

async function run(paths) {
  const north = parseFloat($("north").value) || 0;
  const tol = parseFloat($("tol").value) || 5;
  if (!paths.length) { status("No buildings found."); data = []; renderMetrics(); return; }
  status(`Calculating ${paths.length} building(s)…`);
  const out = [];
  for (let i = 0; i < paths.length; i++) {
    const path = paths[i];
    if (i % 10 === 9) status(`Calculating ${i + 1}/${paths.length}…`);
    await breathe();
    try {
      const [tri] = await trianglesFor([path]);
      const fac = tri ? analyseTriangles(tri, north, tol) : null;
      const [name, met, fl] = await Promise.all([nameOf(path, i), metricsOf(path), floorsOf(path)]);
      if (!fac && met.gfa == null && !fl.floors.length) continue;
      out.push({ path, name, ...(fac || {}), ...met, ...fl });
    } catch (e) { console.warn("Failed for", path, e); }
  }
  data = out;
  renderMetrics();
  status(`${out.length} building(s) calculated, ${new Date().toLocaleTimeString("lt-LT")}.`);
}

function fnInfo() {
  const m = {};
  for (const b of data) for (const fn of b.fns || []) m[fn.id] = { name: fn.name, color: fn.color };
  return id => m[id] || { name: id === "unassigned" ? "Unassigned" : id, color: "#c7c7cc" };
}
function table(head, rows, totalRow) {
  const h = `<tr>${head.map(c => `<th>${c}</th>`).join("")}</tr>`;
  const b = rows.map(r => `<tr>${r.map(c => `<td>${c}</td>`).join("")}</tr>`).join("");
  const t = totalRow ? `<tr class="total">${totalRow.map(c => `<td>${c}</td>`).join("")}</tr>` : "";
  return `<div class="tablecard"><table>${h}${b}${t}</table></div>`;
}
const dot = c => `<span class="sw" style="background:${esc(c)}"></span>`;

function renderMetrics() {
  const tab = state.tab;
  $("note").textContent = NOTES[tab];
  $("facadeOpts").classList.toggle("hidden", tab !== "facade");
  if (!data.length) { $("out").innerHTML = ""; csvRows = []; return; }
  const s = k => data.reduce((a, r) => a + (r[k] || 0), 0);

  if (tab === "facade") {
    const head = ["Building", "Facade", "N", "E", "S", "W", "Roof", "GFA", "F/GFA"];
    const rows = data.map(r => [r.name, r.facade, r.N, r.E, r.S, r.W, r.roof, r.gfa, r.gfa ? r.facade / r.gfa : null]);
    const gfa = data.every(r => r.gfa == null) ? null : s("gfa");
    const tot = ["Total", s("facade"), s("N"), s("E"), s("S"), s("W"), s("roof"), gfa, gfa ? s("facade") / gfa : null];
    csvRows = [head, ...rows, tot];
    const fmt = r => r.map((v, i) => i === 0 ? esc(v) : i === 8 ? (v == null ? "–" : v.toFixed(2)) : f(v));
    $("out").innerHTML = table(head, rows.map(fmt), fmt(tot));
  }

  if (tab === "func") {
    const site = {};
    for (const b of data) for (const fn of b.fns) {
      site[fn.id] ??= { name: fn.name, color: fn.color, value: 0 };
      site[fn.id].value += fn.value;
    }
    const gfa = s("gfa");
    const list = Object.entries(site).map(([id, x]) => ({ id, ...x })).sort((a, b) => b.value - a.value);
    let html = `<h2>Site</h2>` + table(["Function", "GFA", "Share"],
      list.map(x => [dot(x.color) + esc(x.name), f(x.value), pct(x.value, gfa)]), ["Total", f(gfa), ""]);
    csvRows = [["Building", "Function", "GFA m2", "Share"]];
    list.forEach(x => csvRows.push(["Site", x.name, x.value, gfa ? x.value / gfa : null]));
    html += `<h2>By building</h2>`;
    const head = ["Building", ...list.map(x => dot(x.color) + esc(x.name)), "Total"];
    const rows = data.map(b => {
      const byId = Object.fromEntries(b.fns.map(fn => [fn.id, fn.value]));
      b.fns.forEach(fn => csvRows.push([b.name, fn.name, fn.value, b.gfa ? fn.value / b.gfa : null]));
      return [esc(b.name), ...list.map(x => f(byId[x.id] || 0)), f(b.gfa)];
    });
    html += table(head, rows, ["Total", ...list.map(x => f(x.value)), f(gfa)]);
    if (!list.length) html += `<div class="foot">No functions found. Assign functions to buildings or units in Forma.</div>`;
    $("out").innerHTML = html;
  }

  if (tab === "floors") {
    const info = fnInfo();
    let html = "";
    csvRows = [["Building", "Floor", "Elevation m", "Function", "Area m2"]];
    for (const b of data) {
      html += `<h2>${esc(b.name)} <span class="src">(${b.source})</span></h2>`;
      if (!b.floors.length) { html += `<div class="foot">No floor data. Imported model or plain mass.</div>`; continue; }
      const fnIds = [...new Set(b.floors.flatMap(fl => fl.byFn ? Object.keys(fl.byFn) : []))];
      const head = ["Floor", "Elev.", ...fnIds.map(id => dot(info(id).color) + esc(info(id).name)), "Total"];
      const rows = b.floors.map(fl => {
        if (fl.byFn) fnIds.forEach(id => fl.byFn[id] && csvRows.push([b.name, fl.no, fl.elevation, info(id).name, fl.byFn[id]]));
        else csvRows.push([b.name, fl.no, fl.elevation, "", fl.total]);
        return [fl.no, fl.elevation.toFixed(1), ...fnIds.map(id => f(fl.byFn?.[id] || 0)), f(fl.total)];
      });
      const tot = ["Total", "", ...fnIds.map(id => f(b.floors.reduce((a, fl) => a + (fl.byFn?.[id] || 0), 0))),
        f(b.floors.reduce((a, fl) => a + fl.total, 0))];
      html += table(head, rows, tot);
    }
    $("out").innerHTML = html;
  }
}

$("btnAll").onclick = async () => run(await scopePaths());
$("btnSel").onclick = async () => {
  const sel = await Forma.selection.getSelection();
  const ok = new Set(await scopePaths());
  run(sel.filter(p => ok.has(p)));
};
$("btnCsv").onclick = async () => {
  const cell = v => typeof v === "number" ? v.toFixed(2).replace(".", ",") : String(v ?? "").replace(/<[^>]*>/g, "");
  await navigator.clipboard.writeText(csvRows.map(r => r.map(cell).join(";")).join("\n"));
  status("CSV copied (semicolon, decimal comma).");
};
$("scope").onchange = e => { state.scope = e.target.value; saveState(); };
let unsub = null;
$("live").onchange = async e => {
  if (e.target.checked) {
    const s = await Forma.selection.subscribe(async ({ paths }) => {
      const ok = new Set(await scopePaths());
      run(paths.filter(p => ok.has(p)));
    });
    unsub = s.unsubscribe;
  } else if (unsub) { unsub(); unsub = null; }
};
document.querySelectorAll("#subSeg button").forEach(b => b.onclick = () => {
  state.tab = b.dataset.tab;
  document.querySelectorAll("#subSeg button").forEach(x => x.classList.toggle("on", x === b));
  renderMetrics(); saveState();
});

// =====================================================================
// pages, saved settings, start
// =====================================================================
function showPage(p) {
  state.page = p;
  document.querySelectorAll("#mainSeg button").forEach(b => b.classList.toggle("on", b.dataset.page === p));
  $("page-graphics").classList.toggle("hidden", p !== "graphics");
  $("page-metrics").classList.toggle("hidden", p !== "metrics");
  $("page-tools").classList.toggle("hidden", p !== "tools");
  $("page-analysis").classList.toggle("hidden", p !== "analysis");
  saveState();
}
document.querySelectorAll("#mainSeg button").forEach(b => b.onclick = () => showPage(b.dataset.page));

const KEY = "pupa-forma-v3";   // same key: settings carry over
function saveState() { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch {} }
function loadState() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || "null");
    if (!s) return;
    for (const k of Object.keys(DEFAULTS)) {
      state.g[k] = { ...JSON.parse(JSON.stringify(DEFAULTS[k])), ...(s.g?.[k] || {}), fnOpen: false };
      if (state.g[k].mode === "hidden") { state.g[k].mode = "original"; state.g[k].visible = false; }
    }
    state.above = { ...state.above, ...(s.above || {}) };
    state.cut = { ...state.cut, ...(s.cut || {}) };
    if (typeof s.on === "boolean") state.on = s.on;
    state.tol = { ...state.tol, ...(s.tol || {}) };
    state.dist = { ...state.dist, ...(s.dist || {}) };
    if (state.dist.col === "#ff3b30" && state.dist.farCol === "#ffcc00") { state.dist.col = "#c4001a"; state.dist.farCol = "#ffe58a"; }   // old defaults
    state.sel = { ...state.sel, ...(s.sel || {}) };
    state.ao = { ...state.ao, ...(s.ao || {}) };
    state.fx = { ...state.fx, ...(s.fx || {}) };
    state.gen = { ...state.gen, ...(s.gen || {}) }; state.gen.hidden ||= {};
    state.genOpt = { ...state.genOpt, ...(s.genOpt || {}) }; state.genOpt.hidden ||= {};
    if (Array.isArray(state.fx.types) && state.fx.types.some(x => x.secW == null)) state.fx.types = null;
    if (typeof s.selectable === "boolean") state.selectable = s.selectable;
    if ((s.v || 0) < 4) {                       // one-off update: follow Forma's layer menu, lines 0.1 m, outline 0.3 m
      state.selectable = true;
      for (const k of Object.keys(DEFAULTS)) { state.g[k].linesW = 0.1; state.g[k].outlineW = 0.3; }
    }
    if (typeof s.auto === "boolean") state.auto = s.auto;
    state.g.veg.treesOnly = false;                     // option removed
    ["page", "tab", "scope"].forEach(k => { if (s[k]) state[k] = s[k]; });
  } catch {}
}

loadState();
LAYERS.forEach(l => syncCard(l.key));
syncAbove();
syncCut();
syncMaster();
syncTol();
syncDist();
syncSel();
syncAo();
renderGen();
renderPresets();
Forma.selection.subscribe(({ paths }) => { selPaths = paths || []; schedule("sel"); }).catch(console.warn);
$("scope").value = state.scope;
document.querySelectorAll("#subSeg button").forEach(x => x.classList.toggle("on", x.dataset.tab === state.tab));
showPage(state.page);
renderMetrics();

// DEV only: reload the panel by itself when index.html changes on the local test server
if (location.hostname === "localhost" || location.hostname === "127.0.0.1") {
  $("devTag").classList.remove("hidden");
  let ver = null;
  setInterval(async () => {
    try {
      const t = await (await fetch("/__version", { cache: "no-store" })).text();
      if (ver && t !== ver) location.reload();
      ver = t;
    } catch {}
  }, 1000);
}

status(`Connected to ${Forma.getProjectId()}.`);
// first clean up what an earlier panel may have left in the scene (after a reload), then draw what is switched on
schedule("start", "opt", "base", "veg", "above", "dist", "ao", "fx", "gen", "cut");
