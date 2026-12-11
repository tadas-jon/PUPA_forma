    <div class="row goffrow">${offDs(k).map((d, i) => `<span class="goff ${offIsOn(k, i) ? "on" : ""}"><button class="gotg" data-act="off" data-i="${i}" data-k="${esc(k)}" title="${offIsOn(k, i) ? "Hide" : "Show"} a line this far from every shape. With snapping on it goes into the proposal too."></button><input type="number" class="num" min="1" max="1000" step="1" value="${d}" data-act="offd" data-i="${i}" data-k="${esc(k)}" title="Distance in metres; the arrows step 1 m"><span class="unit">m</span></span>`).join("")}</div>` : "";
  return `${canBoth ? `<div class="row"><span class="lbl">Draw</span><div class="seg mini"><button class="${vec ? "" : "on"}" data-act="mode" data-v="img" data-k="${esc(k)}" title="The server's own picture">Map</button><button class="${vec ? "on" : ""}" data-act="mode" data-v="vec" data-k="${esc(k)}" title="Shapes drawn here: your colours and strokes; needed for snapping">Shapes</button></div></div>` : ""}${offRow}
    ${vec ? `${style?.classes?.length ? `<div class="row"><span class="lbl">Colour</span><div class="seg mini"><button class="${data ? "" : "on"}" data-act="by" data-v="one" data-k="${esc(k)}">One</button><button class="${data ? "on" : ""}" data-act="by" data-v="data" data-k="${esc(k)}" title="Colours by data, as in the original layer">By data</button></div></div>` : ""}
    ${data ? `<div class="gcls">${classes.map(x => `<div class="gcl">${dot("cfill", x, x.key, x.fill, "Fill")}${dot("cline", x, x.key, x.line, "Stroke")}<span class="gcll" title="${esc(x.label)}">${esc(x.label)}</span></div>`).join("")}</div>
      ${s.cls && Object.keys(s.cls).length ? `<div class="row"><span class="lbl"></span><button class="btn" data-act="creset" data-k="${esc(k)}" title="Back to the colours of the original layer">Original colours</button></div>` : ""}`
    : `<div class="swrow">${GIS_COLS.map(c => `<button style="background:${c}" class="${c === s.col ? "on" : ""}" data-act="col" data-v="${c}" data-k="${esc(k)}"></button>`).join("")}<button class="own" data-act="own" data-k="${esc(k)}" title="Own colour"></button><span class="ownwrap"><input type="color" value="${s.col}" data-act="owncol" data-k="${esc(k)}"></span></div>`}
    <div class="row"><span class="lbl">Stroke ${gisMpp ? `<span class="sub" title="The picture on the terrain has one pixel per ${gisMpp.toFixed(2)} m: thinner strokes look the same. A smaller Area gives finer lines.">1 px = ${gisMpp.toFixed(2)} m</span>` : ""}</span><span class="inline gstep"><button class="icon" data-act="wstep" data-v="-1" data-k="${esc(k)}" title="Thinner">−</button><input type="text" inputmode="decimal" class="num" value="${String(s.w).replace(".", ",")}" data-act="w" data-k="${esc(k)}"><button class="icon" data-act="wstep" data-v="1" data-k="${esc(k)}" title="Thicker">+</button><span class="unit">m</span></span></div>
    ${info.g !== "L" && info.g !== "P" ? `<div class="row"><span class="lbl">Fill areas</span><label class="switch"><input type="checkbox" ${s.fill ? "checked" : ""} data-act="fill" data-k="${esc(k)}"><span></span></label></div>` : ""}
    <div class="row"><span class="lbl">Snapping <span class="sub">${snapBusy(k) ? (snapOn(k) ? "on, being made…" : "off, being taken out…") : s.snap?.length ? (s.snapHow === "mesh" ? "on, flat at one height" : "on, on the terrain") : "off"}</span></span><label class="switch" title="On: these shapes go into the proposal as Forma elements, so Forma's tools can snap to them. Off: they are taken out."><input type="checkbox" data-act="snap" data-k="${esc(k)}" ${snapOn(k) ? "checked" : ""}><span></span></label></div>` : ""}`;
}
// right in the row: Map | Shapes and a snapping toggle, for one layer, a whole map or a group (marked as all, some or none)
const FOLDER = `<svg viewBox="0 0 24 24" fill="currentColor"><path d="M3 6.5A1.5 1.5 0 0 1 4.5 5h5l2 2h8A1.5 1.5 0 0 1 21 8.5v9a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 17.5z"/></svg>`;
const MAGNET = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 4v8a6 6 0 0 0 12 0V4"/><path d="M6 8h4M14 8h4"/></svg>`;
function rowCtl(it) {
  const ks = gisVecKeys(it); if (!ks.length) return "";
  const both = ks.filter(k => !leafInfo(k)?.vecOnly), vec = both.filter(isVec).length, n = both.length, snap = ks.filter(snapOn).length, busy = ks.some(snapBusy);
  const mode = !n ? "" : vec === 0 ? "img" : vec === n ? "vec" : "mixed", sn = snap === 0 ? "" : snap === ks.length ? "on" : "some";
  const many = ks.length > 1 ? ` (${ks.length} layers)` : "";
  return (n ? `<span class="gmini ${mode}" title="${mode === "mixed" ? `${vec} of ${n} as shapes` : ""}"><button class="${mode === "img" ? "on" : ""}" data-act="rmode" data-v="img" data-id="${it.id}" title="Server's picture${many}">Map</button><button class="${mode === "vec" ? "on" : ""}" data-act="rmode" data-v="vec" data-id="${it.id}" title="Shapes in the original colours${many}">Shapes</button></span>` : "") +
    `<button class="gsnapb ${sn} ${busy ? "busy" : ""}" data-act="rsnap" data-id="${it.id}" title="${sn === "on" ? "Snapping on" : sn === "some" ? `Snapping on for ${snap} of ${ks.length}` : "Snapping off"}${many}: tap to turn ${sn ? "off" : "on"}">${MAGNET}</button>`;
}
// every vector-capable sublayer shown by an item (a group: all its layers and maps; a map: its sublayers that are on)
const gisVecKeys = it => [...new Set(gisAllItems([it]).flatMap(x => x.t === "leaf" ? [x.k] : x.t === "map" ? gisOnKeys(x.s) : []))].filter(k => leafInfo(k)?.vec);
function allBar(it) {
  const ks = gisVecKeys(it); if (!ks.length) return "";
  const vec = ks.filter(isVec).length, snap = ks.filter(snapOn).length, busy = ks.some(snapBusy);
  const n = ks.length, mode = vec === 0 ? "img" : vec === n ? "vec" : "mixed", sn = snap === 0 ? "off" : snap === n ? "on" : "some";
  return `<div class="row"><span class="lbl">All ${n} layers <span class="sub">${mode === "mixed" ? `${vec} of ${n} as shapes` : mode === "vec" ? "all as shapes" : "all as map"}</span></span>` +
    `<div class="seg mini"><button class="${mode === "img" ? "on" : ""}" data-act="allmode" data-v="img" data-id="${it.id}" title="All as the server's picture">Map</button><button class="${mode === "vec" ? "on" : ""}" data-act="allmode" data-v="vec" data-id="${it.id}" title="All as shapes in their original colours">Shapes</button></div></div>` +
    `<div class="row"><span class="lbl">Snapping <span class="sub">${sn === "on" ? "all on" : sn === "some" ? `${snap} of ${n} on` : "off"}${busy ? " · working…" : ""}</span></span>` +
    `<label class="switch ${sn === "some" ? "part" : ""}" title="${sn === "off" ? "Put all into the proposal, so Forma's tools can snap to them" : "Take all out of the proposal"}"><input type="checkbox" data-act="allsnap" data-id="${it.id}" ${sn !== "off" ? "checked" : ""}><span></span></label></div>`;
}
const opRow = it => `<div class="row"><span class="lbl">Opacity</span><div class="slider"><input type="range" min="0.1" max="1" step="0.05" value="${it.op ?? 1}" data-act="iop" data-id="${it.id}"><span class="val">${Math.round((it.op ?? 1) * 100)} %</span></div></div>`;
// the own list: one row per picked item, groups open into their items
function gisMyRows(list, depth, out, shown) {
  for (const it of list) {
    const sid = itemSrc(it), on = it.on !== false, vis = shown && on, pad = 2 + depth * 16;
    const keys = it.t === "map" && gisSvc[sid]?.tree ? gisLeafKeys(sid, { kids: gisSvc[sid].tree }) : [];
    const err = gisErr[it.id] || (it.t === "leaf" && gisErr[it.k]) || (it.t === "map" && keys.map(k => gisErr[k]).find(Boolean));
    let sub = it.t === "leaf" ? srcShort(sid) : it.t === "map" ? (keys.length > 1 ? `${keys.filter(k => LS(k).on).length}/${keys.length}` : "") : `${gisAllItems(it.kids || []).filter(x => x.t !== "group").length}`;
    if ((it.op ?? 1) < 1) sub += ` · ${Math.round(it.op * 100)}%`;
    const vec = it.t === "leaf" && gisSvc[sid]?.leaves && isVec(it.k);
    const sw = vec ? (byData(LS(it.k), leafInfo(it.k)?.style) ? leafInfo(it.k).style.classes.slice(0, 4).map(c => (LS(it.k).cls?.[c.key]?.fill) || c.fill || c.line || "#ccc") : [LS(it.k).col]) : [];
    out.push(`<div class="gl myrow ${it.t === "group" ? "grow" : ""} ${depth ? "kid" : ""} ${depth === 0 && it.t === "group" ? "gtop" : ""} ${vis ? "" : "dimrow"}" data-id="${it.id}" data-depth="${depth}" style="padding-left:${pad}px;--d:${depth}">` +
      `<span class="ghand" title="Drag to move. Drop on a group to put it inside.">${GRIP}</span>` +
      `<button class="eye ${on ? "" : "shut"}" data-act="ieye" data-id="${it.id}" title="${on ? "Hide" : "Show"}">${EYE}</button>` +
      (it.t === "group" ? `<span class="chev gtog ${it.open ? "open" : ""}" data-act="iopen" data-id="${it.id}">›</span><span class="gfold" data-act="iopen" data-id="${it.id}">${FOLDER}</span>` : "") +
      (gisRename === it.id ? `<input class="txt gren" value="${esc(it.name || "Group")}" data-act="iname" data-id="${it.id}">` :
        `<span class="gln" data-act="${it.t === "group" ? "iopen" : "idet"}" data-id="${it.id}" ${it.t === "group" ? `title="Double-click to rename"` : ""}>${esc(itemName(it))}${sub ? ` <span class="src">${esc(sub)}</span>` : ""}</span>`) +
      (err ? `<span class="gerr" title="${esc(err)}">!</span>` : "") +
      (sw.length ? `<i class="gsw" style="background:${sw.length > 1 ? `linear-gradient(90deg,${sw.map((c, i) => `${c} ${i * 100 / sw.length}% ${(i + 1) * 100 / sw.length}%`).join(",")})` : sw[0]}"></i>` : "") +
      rowCtl(it) +
      `<button class="gx" data-act="irm" data-id="${it.id}" title="${it.t === "group" ? "Remove the group with everything in it" : "Take out of my layers"}">×</button></div>`);
    if (gisAskRm === it.id) { const n = gisAllItems(it.kids || []).filter(x => x.t !== "group").length;
      out.push(`<div class="gask" style="padding-left:${pad + 20}px"><span>Remove "${esc(itemName(it))}" and its ${n} layer${n === 1 ? "" : "s"}?</span><button class="btn danger" data-act="irmyes" data-id="${it.id}">Remove all</button><button class="btn" data-act="irmkeep" data-id="${it.id}" title="Remove only the group; its layers move up">Keep layers</button><button class="btn" data-act="irmno">Cancel</button></div>`); }
    if (it.t === "group") { if (it.open) { if (it.kids?.length) out.push(`<div class="gdet gallbar" style="margin-left:${pad + 20}px">${allBar(it)}</div>`); if (!it.kids?.length) out.push(`<div class="gl gempty" style="padding-left:${pad + 40}px"><span class="src">Empty: drag layers here</span></div>`); gisMyRows(it.kids || [], depth + 1, out, vis); } continue; }
    if (!it.open) continue;
    const rows = [opRow(it)];
    if (it.t === "map" && keys.length > 1) rows.push(allBar(it));
    if (it.t === "map") {
      const svc = gisSvc[sid];
      if (!svc || svc.loading) rows.push(`<div class="gl"><span class="gln src">Loading…</span></div>`);
      else if (svc.err) rows.push(`<div class="gl"><span class="gln gerrt">${esc(svc.err)}</span></div>`);
      else if (keys.length > 1 || gisOpenLeaf) { const r = []; gisLeafRows(sid, svc.tree, 0, r, it.id); rows.push(...r); }
      if (keys.length === 1 && svc?.leaves) rows.push(gisLooks(keys[0], svc.leaves[lsplit(keys[0])[1]]));
      rows.push(`<div class="gfoot"><span class="src">${esc(gisSrc(sid)?.credit || "")}</span></div>`);
    } else if (gisSvc[sid]?.leaves) rows.push(gisLooks(it.k, gisSvc[sid].leaves[lsplit(it.k)[1]] || {}), `<div class="gfoot"><span class="src">${esc(gisSrc(sid)?.name || "")} · ${esc(gisSrc(sid)?.credit || "")}</span></div>`);
    out.push(`<div class="gdet" style="margin-left:${pad + 20}px">${rows.join("")}</div>`);
  }
}
// the catalogue: every source with + to pick it whole, a group, or one sublayer
function gisCatRows(sid, nodes, depth, out) {
  const st = SS(sid);
  for (const n of nodes) {
    const pad = `style="padding-left:${8 + depth * 16}px"`;
    if (n.kids) {
      const open = !!st.g[n.id], keys = gisLeafKeys(sid, n), picked = keys.filter(gisPickedLeaf).length;
      out.push(`<div class="gl grow catrow ${depth ? "kid" : ""} ${open ? "isopen" : ""}" ${pad.replace('"', `"--d:${depth};`)}><span class="gln gtog" data-act="gopen" data-s="${esc(sid)}" data-g="${esc(n.id)}"><span class="chev ${open ? "open" : ""}">›</span> ${esc(n.name)} <span class="src" title="${picked ? picked + " picked of " : ""}${keys.length} layers">${picked ? picked + "/" : ""}${keys.length}</span></span>` +
        `<button class="gpick" data-act="pgroup" data-s="${esc(sid)}" data-g="${esc(n.id)}" title="Pick this group (as a group in my layers)">${PLUS}</button></div>`);
      if (open) gisCatRows(sid, n.kids, depth + 1, out);
      continue;
    }
    const k = lkey(sid, n.id), got = gisPickedLeaf(k);
    out.push(`<div class="gl catrow catleaf ${depth ? "kid" : ""} ${got ? "picked" : ""}" ${pad.replace('"', `"--d:${depth};`)}><span class="gln plain" title="${esc(n.name)}">${esc(n.name)}</span>` +
      (got ? `<button class="gpick got" data-act="punleaf" data-k="${esc(k)}" title="In my layers: take it out">${MINUS}</button>` : `<button class="gpick" data-act="pleaf" data-k="${esc(k)}" title="Pick this layer">${PLUS}</button>`) + `</div>`);
  }
}
let gisRenderLater = false;
function renderGis() {
  const my = $("gis_my"); if (!my || gisDragging) return;
  // while a colour picker of the panel is open, drawing the panel again would close it: done when it closes
  const ae = document.activeElement; if (ae?.type === "color" && $("gis_sec")?.contains(ae)) { if (!gisRenderLater) { gisRenderLater = true; ae.addEventListener("blur", () => { gisRenderLater = false; renderGis(); }, { once: true }); } return; }
  // a number field in use (offset distance, stroke) keeps its focus and what is typed when the panel is drawn again
  const keep = ae && my.contains(ae) && ae.tagName === "INPUT" && /^(offd|w)$/.test(ae.dataset.act || "") ? { act: ae.dataset.act, k: ae.dataset.k, i: ae.dataset.i, v: ae.value } : null;
  const vis = gisVisible();
  $("gis_count").textContent = gis.off ? "all off" : vis.length ? `${vis.length} on` : "";
  $("gis_on").checked = !gis.off; $("gis_sec").classList.toggle("gisoff", !!gis.off);
  const rows = []; gisMyRows(gis.my, 0, rows, true);
  my.innerHTML = (rows.length ? rows.join("") : `<div class="gl"><span class="gln src">Nothing picked. Pick maps or layers in the catalogue with +.</span></div>`) +
    `<div class="gmyfoot"><button class="btn" data-act="rmcopies" title="Takes every snapping copy made by this panel out of the proposal, also old ones">Remove all copies</button><button class="btn" data-act="newgroup">New group</button></div>`;
  // catalogue
  $("gis_catChev").classList.toggle("open", gisCatOpen);
  $("gis_addChev").classList.toggle("open", gisAddOpen); $("gis_addCard").classList.toggle("hidden", !gisAddOpen);
  $("gis_cat").classList.toggle("hidden", !gisCatOpen);
  $("gis_catSearchRow").classList.toggle("hidden", !gisCatOpen);
  $("gis_cat").innerHTML = !gisCatOpen ? "" : gisCatQuery.trim() ? gisCatSearchRows() : gisSources().map(s => {
    const st = SS(s.id), svc = gisSvc[s.id], got = gisPickedMap(s.id);
    let body = "";
    if (st.open) {
      const rows = [];
      if (svc?.loading || !svc) rows.push(`<div class="gl"><span class="gln src">Loading…</span></div>`);
      else if (svc.err) rows.push(`<div class="gl"><span class="gln gerrt">${esc(svc.err)}</span></div>`);
      else gisCatRows(s.id, svc.tree, 0, rows);
      const isFile = s.kind === "file", removable = isFile || gisAdded.includes(s);
      body = `<div class="gtree">${rows.join("")}</div><div class="gfoot"><span class="src">${esc(s.credit || (isFile ? "Uploaded file" : ""))}</span>` +
        (isFile ? `<select data-act="crs" data-s="${esc(s.id)}" title="Coordinates in the file">${[["", "Auto: " + ({ "EPSG:4326": "WGS84", "EPSG:3346": "LKS94", local: "local", project: "project" }[s.crs] || s.crs)], ["EPSG:3346", "LKS94"], ["EPSG:4326", "WGS84"], ["project", "Project system"], ["local", "Project local"]].map(([v, n]) => `<option value="${v}" ${(st.crs || "") === v ? "selected" : ""}>${n}</option>`).join("")}</select>` : "") +
        (removable ? `<button class="btn" data-act="rm" data-s="${esc(s.id)}">${gisRemove === s.id ? "Tap again" : "Remove"}</button>` : "") + `</div>`;
    }
    return `<div class="card grp gsrc ${st.open ? "isopen" : ""} ${got ? "picked" : ""}" data-s="${esc(s.id)}"><div class="ghd"><b class="gtog" data-act="sopen" data-s="${esc(s.id)}"><span class="chev ${st.open ? "open" : ""}">›</span> ${esc(s.name || s.url)}${s.temp ? ` <span class="src">not saved</span>` : ""}</b>` +
      (got ? `<button class="gpick got" data-act="punmap" data-s="${esc(s.id)}" title="The whole map is in my layers: take it out">${MINUS}</button>` : `<button class="gpick" data-act="padd" data-s="${esc(s.id)}" title="Pick the whole map">${PLUS}</button>`) + `</div>${body}</div>`;
  }).join("");
  // views
  const all = [...gisPr.studio.map(v => ({ ...v, src: "studio" })), ...gisPr.project.map(v => ({ ...v, src: "project" }))];
  $("gis_prChips").innerHTML = all.length ? all.map((v, i) => `<button data-i="${i}" class="${gis.view === v.name ? "on" : ""}" title="${v.src === "project" ? "This project" : "PUPA"}">${esc(v.name)}${v.src === "project" ? " ·P" : ""}</button>`).join("") : `<span class="src">No saved views</span>`;
  $("gis_prChips").querySelectorAll("button").forEach(b => b.onclick = () => { const v = all[+b.dataset.i]; gisApplyView(v.v, v.name); });
  $("gis_prBody").classList.toggle("hidden", !gisPrOpen);
  $("gis_prList").innerHTML = all.map(v => `<div class="row"><span class="lbl">${esc(v.name)} <span class="sub">${v.src === "project" ? "This project" : "PUPA"}</span></span><button class="btn" data-del="${v.src}|${esc(v.name)}">Delete</button></div>`).join("");
  $("gis_prList").querySelectorAll("[data-del]").forEach(b => b.onclick = async () => {
    const [scope, ...n] = b.dataset.del.split("|"), name = n.join("|");
    gisPr[scope] = gisPr[scope].filter(v => v.name !== name);
    try { await gisSaveViews(scope); status(`GIS: view "${name}" deleted.`); } catch (e) { status("GIS: could not delete: " + e.message); await gisLoadViews(); }
    renderGis();
  });
  document.querySelectorAll("#gis_area button").forEach(b => b.classList.toggle("on", String(gis.area) === b.dataset.a));
  const ren = my.querySelector(".gren"); if (ren) { ren.focus(); ren.select(); }
  if (keep) { const el = [...my.querySelectorAll(`input[data-act="${keep.act}"]`)].find(x => x.dataset.k === keep.k && (x.dataset.i ?? "") === (keep.i ?? "")); if (el) { el.value = keep.v; el.focus(); } }
}
// dragging an item by its grip: a blue line shows where it goes; on the middle of a group row it goes inside the group
// a picked whole map becomes a group of its layers (same tree, same on/off), so each layer can be ordered; returns the new id of the dragged one
function gisSplitMap(itemId, k, g) {
  const f = gisFindItem(itemId); if (!f || f.item.t !== "map") return null;
  const it = f.item, sid = it.s, svc = gisSvc[sid]; if (!svc?.tree) return null;
  let found = null;
  const mirror = nodes => nodes.map(n => {
    if (n.kids) { const x = { id: gisNewId(), t: "group", name: n.name, kids: mirror(n.kids), on: true, op: 1, open: !!SS(sid).g[n.id] }; if (g === n.id) found = x.id; return x; }
    const lk = lkey(sid, n.id), x = { id: gisNewId(), t: "leaf", k: lk, on: LS(lk).on, op: 1 }; if (k === lk) found = x.id; return x;
  });
  const grp = { id: gisNewId(), t: "group", name: gisSrc(sid)?.name || sid, kids: mirror(svc.tree), on: it.on !== false, op: it.op ?? 1, open: true };
  f.list.splice(f.idx, 1, grp);
  return found;
}
function gisDragStart(e) {
  const h = e.target.closest(".ghand"); if (!h) return;
  e.preventDefault();
  const my = $("gis_my");
  let row = h.closest(".myrow");
  if (h.dataset.split) {
    const nid = gisSplitMap(h.dataset.split, h.dataset.k, h.dataset.g); if (!nid) return;
    gisOpenLeaf = null; renderGis(); gisSchedule();
    row = my.querySelector(`.myrow[data-id="${nid}"]`); if (!row) return;
    status("GIS: the map is now a group of its layers, so each can be ordered.");
  }
  const id = row.dataset.id, dragged = gisFindItem(id)?.item; if (!dragged) return;
  gisDragging = true; row.classList.add("drag");
  const ind = document.createElement("div"); ind.className = "gind"; my.appendChild(ind);
  let drop = null;
  const move = ev => {
    const rows = [...my.querySelectorAll(".myrow")].filter(r => r.dataset.id !== id && !gisContains(dragged, r.dataset.id));
    my.querySelectorAll(".dropin").forEach(r => r.classList.remove("dropin"));
    drop = null; ind.style.display = "none";
    if (!rows.length) return;
    const last = rows[rows.length - 1], lr = last.getBoundingClientRect();
    let r = rows.find(x => { const b = x.getBoundingClientRect(); return ev.clientY >= b.top && ev.clientY < b.bottom; });
    let mode;
    if (!r) {
      if (ev.clientY >= lr.bottom) { const top = gis.my.filter(x => x.id !== id); if (!top.length) return; r = my.querySelector(`.myrow[data-id="${top[top.length - 1].id}"]`) || last; mode = "after"; }
      else { r = rows.find(x => x.getBoundingClientRect().top > ev.clientY) || last; mode = "before"; }
    } else {
      const b = r.getBoundingClientRect(), f = (ev.clientY - b.top) / b.height, grp = r.classList.contains("grow");
      mode = grp && f > 0.3 && f < 0.7 ? "in" : f < 0.5 ? "before" : "after";
    }
    drop = { id: r.dataset.id, mode };
    if (mode === "in") { r.classList.add("dropin"); return; }
    const b = r.getBoundingClientRect(), mb = my.getBoundingClientRect();
    ind.style.display = "block"; ind.style.left = (parseFloat(r.style.paddingLeft) || 0) + 18 + "px";
    ind.style.top = (mode === "before" ? b.top : b.bottom) - mb.top - 1 + "px";
  };
  const up = () => {
    window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); window.removeEventListener("pointercancel", up);
    ind.remove(); gisDragging = false;
    if (drop && drop.id !== id) {
      const f = gisFindItem(id); f.list.splice(f.idx, 1);
      const t = gisFindItem(drop.id);
      if (drop.mode === "in") { (t.item.kids ||= []).unshift(dragged); t.item.open = true; }
      else t.list.splice(drop.mode === "before" ? t.idx : t.idx + 1, 0, dragged);
      gisSchedule();
    }
    renderGis();
  };
  window.addEventListener("pointermove", move); window.addEventListener("pointerup", up); window.addEventListener("pointercancel", up);
}
function gisPickTree(sid, nodes) {
  const out = [];
  for (const n of nodes) {
    if (n.kids) { const kids = gisPickTree(sid, n.kids); if (kids.length) out.push({ id: gisNewId(), t: "group", name: n.name, kids, on: true, op: 1, open: false }); }
    else { const k = lkey(sid, n.id); if (!gisPickedLeaf(k)) { LS(k); out.push({ id: gisNewId(), t: "leaf", k, on: true, op: 1 }); } }
  }
  return out;
}
async function gisClick(e) {
  const el = e.target.closest("[data-act]"); if (!el) return;
  const act = el.dataset.act, k = el.dataset.k, sid = el.dataset.s, id = el.dataset.id, f = id ? gisFindItem(id) : null;
  if (act !== "rm") gisRemove = null;
  // own list
  if (act === "ieye") { f.item.on = f.item.on === false; renderGis(); gisSchedule(); return; }
  if (act === "iopen" || act === "idet") { f.item.open = !f.item.open; if (f.item.open && itemSrc(f.item)) gisLoadSvc(itemSrc(f.item)); gisSave(); renderGis(); return; }
  if (act === "irm") {
    const it = f.item;
    if (it.t === "group" && gisAllItems(it.kids || []).length) { gisAskRm = it.id; renderGis(); return; }
    f.list.splice(f.idx, 1); renderGis(); gisSchedule(); status(`GIS: ${itemName(it)} taken out of my layers.`); return;
  }
  if (act === "irmyes" || act === "irmkeep") {
    const it = f.item; gisAskRm = null;
    if (act === "irmkeep") { f.list.splice(f.idx, 1, ...(it.kids || [])); status(`GIS: group "${itemName(it)}" removed, its layers kept.`); }
    if (act === "irmyes") { for (const x of gisAllItems([it])) if (x.t === "leaf" && LS(x.k).snap?.length && !gisAllItems().some(y => y !== x && !gisContains(it, y.id) && y.t === "leaf" && y.k === x.k)) { try { await gisSnap(x.k, false); } catch {} }
      f.list.splice(f.idx, 1); status(`GIS: group "${itemName(it)}" and everything in it taken out of my layers.`); }
    renderGis(); gisSchedule(); return;
  }
  if (act === "irmno") { gisAskRm = null; renderGis(); return; }
  if (act === "rmode") { for (const x of gisVecKeys(f.item)) if (!leafInfo(x).vecOnly) LS(x).mode = el.dataset.v; renderGis(); gisSchedule(); return; }
  if (act === "allmode") { for (const x of gisVecKeys(f.item)) if (!leafInfo(x).vecOnly) LS(x).mode = el.dataset.v; renderGis(); gisSchedule(); return; }
  if (act === "allsnap" || act === "rsnap") { const ks = gisVecKeys(f.item); gisSnapSet(ks, !ks.some(snapOn)); return; }
  if (act === "rmcopies") { el.disabled = true; await gisRemoveAllCopies(); return; }
  if (act === "newgroup") { const g = { id: gisNewId(), t: "group", name: "Group", kids: [], on: true, op: 1, open: true }; gis.my.unshift(g); gisRename = g.id; gisSave(); renderGis(); return; }
  // catalogue
  if (act === "padd") { await gisLoadSvc(sid); gisAddItems([{ id: gisNewId(), t: "map", s: sid, on: true, op: 1 }]); status(`GIS: ${gisSrc(sid).name} added to my layers.`); return; }
  if (act === "pleaf") { LS(k); gisAddItems([{ id: gisNewId(), t: "leaf", k, on: true, op: 1 }]); status(`GIS: ${leafInfo(k)?.name} added to my layers.`); return; }
  if (act === "punleaf" || act === "punmap") {
    const hit = it => act === "punleaf" ? it.t === "leaf" && it.k === k : it.t === "map" && it.s === sid;
    const drop = list => { for (let i = list.length - 1; i >= 0; i--) { if (hit(list[i])) list.splice(i, 1); else if (list[i].kids) drop(list[i].kids); } };
    drop(gis.my);
    if (act === "punleaf" && LS(k).snap?.length) { try { await gisSnap(k, false); } catch {} }
    renderGis(); gisSchedule(); status(`GIS: ${act === "punleaf" ? leafInfo(k)?.name : gisSrc(sid)?.name} taken out of my layers.`); return;
  }
  if (act === "pgroup") {
    const n = gisFind(gisSvc[sid].tree, el.dataset.g), kids = gisPickTree(sid, n.kids);
    if (!kids.length) { status("GIS: everything in this group is already in my layers."); return; }
    gisAddItems([{ id: gisNewId(), t: "group", name: n.name, kids, on: true, op: 1, open: true }]); status(`GIS: group "${n.name}" added to my layers.`); return;
  }
  if (act === "sopen") { const st = SS(sid); st.open = !st.open; if (st.open) gisLoadSvc(sid); gisSave(); renderGis(); return; }
  if (act === "gopen") { const st = SS(sid); st.g[el.dataset.g] = !st.g[el.dataset.g]; gisSave(); renderGis(); return; }
  // sublayers of a picked map, and looks
  if (act === "geye") {
    const keys = gisLeafKeys(sid, gisFind(gisSvc[sid].tree, el.dataset.g)), on = !keys.some(x => LS(x).on);
    for (const x of keys) LS(x).on = on;
    renderGis(); gisSchedule(); return;
  }
  if (act === "leye") { LS(k).on = !LS(k).on; renderGis(); gisSchedule(); return; }
  if (act === "ldet") { gisOpenLeaf = gisOpenLeaf === k ? null : k; renderGis(); return; }
  if (act === "mode") { LS(k).mode = el.dataset.v; renderGis(); gisSchedule(); return; }
  if (act === "col") { LS(k).col = el.dataset.v; renderGis(); gisSchedule(); gisSnapFollow(k); return; }
  if (act === "wstep") {
    const s = LS(k), up = +el.dataset.v > 0, step = (up ? s.w >= 1 : s.w > 1) ? 0.5 : (up ? s.w >= 0.2 : s.w > 0.2) ? 0.1 : 0.05;
    s.w = Math.max(0, Math.round((s.w + (up ? step : -step)) * 100) / 100);
    const inp = el.parentElement.querySelector('input[data-act="w"]'); if (inp) inp.value = String(s.w).replace(".", ",");
    gisSave(); gisSchedule(); gisSnapFollow(k); return;
  }
  if (act === "by") { LS(k).by = el.dataset.v; renderGis(); gisSchedule(); gisSnapFollow(k); return; }
  if (act === "creset") { delete LS(k).cls; renderGis(); gisSchedule(); gisSnapFollow(k); return; }
  if (act === "own") { el.parentElement.querySelector("input[type=color]").click(); return; }
  if (act === "snap") { gisSnapSet([k], !snapOn(k)); return; }
  if (act === "offdir") { LS(k).offDir = el.dataset.v; renderGis(); gisSchedule(); gisSnapFollow(k); return; }
  if (act === "off") { const l = LS(k), i = +el.dataset.i; offSync(k); l.offOn[i] = !l.offOn[i]; offSync(k); renderGis(); gisSchedule(); gisSnapFollow(k); return; }
  if (act === "rm") { if (gisRemove !== sid) { gisRemove = sid; renderGis(); return; } gisRemove = null; await gisRemoveSource(sid); status("GIS: removed from the catalogue and from my layers."); return; }
}
function gisDbl(e) { const el = e.target.closest('[data-act="iopen"].gln'); if (!el) return; gisRename = el.dataset.id; renderGis(); }
let gisOffT = null;
function gisChange(e) {
  const el = e.target, act = el.dataset.act, k = el.dataset.k; if (!act) return;
  if ((act === "cfill" || act === "cline" || act === "owncol") && e.type === "input") {
    const st = LS(k);
    if (act === "owncol") st.col = el.value;
    else { st.cls ||= {}; st.cls[el.dataset.c] = { ...(st.cls[el.dataset.c] || {}), [act === "cfill" ? "fill" : "line"]: el.value }; const d = el.parentElement; d.classList.remove("none"); if (act === "cfill") d.style.background = el.value; else d.style.borderColor = el.value; }
    gisSchedule(); return;                                   // the panel is not drawn again, so the picker stays open
  }
  if (act === "iop") {
    gisFindItem(el.dataset.id).item.op = +el.value; el.nextElementSibling.textContent = Math.round(el.value * 100) + " %";
    if (e.type === "change") { renderGis(); gisSchedule(); }
    return;
  }
  // offset distance: the arrows (and typing) apply after a short pause, without drawing the panel again (keeps the field and its arrows)
  if (act === "offd" && e.type === "input") {
    const v = parseFloat(String(el.value).replace(",", ".")), i = +el.dataset.i; if (!(v > 0 && v <= 1000)) return;
    clearTimeout(gisOffT); gisOffT = setTimeout(() => { offSync(k); const l = LS(k); l.offD[i] = Math.round(v * 100) / 100; l.offOn[i] = true; offSync(k);
      el.closest(".goff")?.classList.add("on"); gisSave(); gisSchedule(); gisSnapFollow(k); }, 400);
    return;
  }
  if (act === "w" && e.type === "input") { const v = parseFloat(String(el.value).replace(",", ".")); if (isFinite(v)) { LS(k).w = Math.max(0, v); gisSchedule(); gisSnapFollow(k); } return; }
  if (e.type !== "change") return;
  if (act === "owncol") LS(k).col = el.value;
  else if (act === "cfill" || act === "cline") { const st = LS(k); st.cls ||= {}; st.cls[el.dataset.c] = { ...(st.cls[el.dataset.c] || {}), [act === "cfill" ? "fill" : "line"]: el.value }; }
  else if (act === "w") { const v = parseFloat(String(el.value).replace(",", ".")); if (!isFinite(v)) return; LS(k).w = Math.max(0, v); gisSave(); gisSchedule(); return; }
  else if (act === "fill") LS(k).fill = el.checked;
  else if (act === "offd") { clearTimeout(gisOffT); const v = parseFloat(String(el.value).replace(",", ".")), i = +el.dataset.i; if (!(v > 0 && v <= 1000)) { renderGis(); return; }
    offSync(k); const l = LS(k); l.offD[i] = Math.round(v * 100) / 100; if (!l.offOn[i]) l.offOn[i] = true; offSync(k); }
  else if (act === "crs") { SS(el.dataset.s).crs = el.value || undefined; }
  else return;
  renderGis(); gisSchedule(); if (k) gisSnapFollow(k);
}
async function gisInit() {
  let from = "browser";
  if (!gisLoadState()) {
    let r = null; try { r = await Forma.extensions.storage.getTextObject({ key: GIS_PSTATE_KEY }); } catch {}
    if (r?.data && gisLoadState(r.data)) from = "project";
    else { let last = null; try { last = localStorage.getItem(GIS_LAST_KEY); } catch {} from = last && gisLoadState(last) ? "last used" : "none"; }
  }
  gisLog("init", { from, items: gisAllItems().length, visible: gisVisible().length, off: !!gis.off, mpp: gisMpp });
  for (const id of ["gis_my", "gis_cat"]) { const b = $(id); b.addEventListener("click", gisClick); b.addEventListener("input", gisChange); b.addEventListener("change", gisChange); }
  $("gis_my").addEventListener("pointerdown", gisDragStart); $("gis_my").addEventListener("dblclick", gisDbl);
  $("gis_my").addEventListener("keydown", e => { if (e.key === "Enter" && e.target.classList.contains("gren")) e.target.blur(); });
  $("gis_my").addEventListener("focusout", e => { const el = e.target; if (!el.classList.contains("gren")) return; const f = gisFindItem(el.dataset.id); if (f) f.item.name = el.value.trim() || "Group"; gisRename = null; gisSave(); setTimeout(renderGis, 0); });
  $("gis_catHead").onclick = () => { gisCatOpen = !gisCatOpen; renderGis(); };
  $("gis_addHead").onclick = () => { gisAddOpen = !gisAddOpen; try { localStorage.setItem("pupa-gis-addopen", gisAddOpen ? "1" : ""); } catch {} renderGis(); };
  $("gis_on").onchange = () => { gis.off = !$("gis_on").checked; renderGis(); gisSchedule(); };
  $("gis_infoBtn").onclick = () => gisIdentify();
  $("gis_slBtn").onclick = () => gisSiteLimit().catch(e => status("GIS: site limit: " + e.message));
  $("gis_infoAll").onclick = () => gisIdentify(true);
  window.addEventListener("storage", e => { if (e.key === GIS_AGAIN_K() && e.newValue) { try { gisIdentify(!!JSON.parse(e.newValue).all); } catch {} } });
  $("gis_catSearch").addEventListener("input", () => { gisCatQuery = $("gis_catSearch").value; if (gisCatQuery.trim()) { gisCatOpen = true; for (const s of gisSources()) gisLoadSvc(s.id); } renderGis(); });
  $("gis_reload").onclick = () => gisReload();
  $("gis_upload").onclick = () => $("gis_file").click();
  $("gis_file").onchange = async () => { const f = $("gis_file").files[0]; $("gis_file").value = ""; if (!f) return; try { await gisUpload(f); } catch (e) { status("GIS: " + e.message); } };
  $("gis_addUrl").onclick = async () => { const u = $("gis_url").value; if (!u.trim()) return; $("gis_addUrl").disabled = true; try { await gisAddUrl(u); $("gis_url").value = ""; } catch (e) { status("GIS: " + e.message); } $("gis_addUrl").disabled = false; };
  document.querySelectorAll("#gis_area button").forEach(b => b.onclick = () => { gis.area = b.dataset.a === "terrain" ? "terrain" : +b.dataset.a; renderGis(); gisSchedule(); });
  $("gis_prMore").onclick = () => { gisPrOpen = !gisPrOpen; renderGis(); };
  $("gis_prSave").onclick = async () => {
    const name = $("gis_prName").value.trim(), scope = $("gis_prWhere").value; if (!name) { status("GIS: give the view a name."); return; }
    await gisLoadViews();
    gisPr[scope] = gisPr[scope].filter(v => v.name !== name).concat([{ name, saved: Date.now(), v: gisSnapshot() }]);
    try { await gisSaveViews(scope); gis.view = name; $("gis_prName").value = ""; status(`GIS: view "${name}" saved${scope === "studio" ? " for the whole studio" : " in this project"}.`); }
    catch (e) { status("GIS: could not save: " + e.message); await gisLoadViews(); }
    renderGis();
  };
  gisCatOpen = !gis.my.length;
  renderGis();
  // textures left by an earlier panel (after a reload) are taken away, then what is on is drawn again
  try { const left = JSON.parse(localStorage.getItem(GIS_TEX_KEY) || "[]"); for (const n of left) { try { await Forma.terrain.groundTexture.remove({ name: n }); } catch {} } localStorage.removeItem(GIS_TEX_KEY); } catch {}
  try { const r = await Forma.extensions.storage.getTextObject({ key: GIS_SRC_KEY, authcontext: await storageCtx("studio") }); gisAdded = r?.data ? JSON.parse(r.data) : []; } catch { gisAdded = []; }
  try { const r = await Forma.extensions.storage.getTextObject({ key: GIS_FILES_KEY }); gisFiles = r?.data ? JSON.parse(r.data) : []; } catch { gisFiles = []; }
  await gisLoadViews();
  for (const sid of new Set(gisAllItems().map(itemSrc).filter(Boolean))) gisLoadSvc(sid);
  renderGis();
  if (!gis.off && gisVisible().length) gisSchedule();
}











