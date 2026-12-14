// ---------- what is kept per project, and what per design option (Forma proposal) ----------
// Tadas, 13 Dec 17:00: Landscape, Terrain pads and Floor plans are different in every design option. Everything else is the same
// for the whole project: Graphics and Analysis settings (also the main switch), GIS layers, constraints, dimensions, Site metrics.
// PID is read once, before anything else. When Forma shows another design option in the same panel, the panel takes away at
// once what it drew, saves what is pending and loads itself again: the project's settings stay, the option's own data change.
const pidOf = urn => { const p = String(urn || "").split(":"); return p[2] === "proposal" && p[4] ? p[4].replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 80) : ""; };   // urn:adsk-forma-elements:proposal:<project>:<proposal>:<rev>
// Forma may answer late or not at all while it is changing the design option: no request is waited for longer than 1.5 s
// (null = no answer). The panel must never hang on this: nothing in it works before this line is passed.
const pidLate = (p, ms = 1500) => Promise.race([Promise.resolve(p).catch(() => undefined), new Promise(r => setTimeout(() => r(null), ms))]);
const pidLog = [];                                                  // DEV: what happened around design options, kept over the reloads (debug/switch.json)
function pidNote(kind, data) {
  if (location.hostname !== "localhost") return;
  try { const all = JSON.parse(sessionStorage.getItem("pupa-switch-log") || "[]"); all.push({ t: new Date().toISOString().slice(11, 23), view: new URLSearchParams(location.search).get("view") || "panel", kind, data }); while (all.length > 80) all.shift();
    sessionStorage.setItem("pupa-switch-log", JSON.stringify(all)); fetch("/__dump?name=switch", { method: "POST", body: JSON.stringify(all) }).catch(() => {}); } catch {}
}
async function proposalId() {                                       // "" = Forma answered and there is none; null = no answer in time
  let late = false;
  const u = await pidLate((async () => Forma.udm.getRootUrn())()); if (u === null) late = true; else { const id = pidOf(u); if (id) return id; }
  if (Forma.proposal?.getId) { const g = await pidLate((async () => Forma.proposal.getId())()); if (g === null) late = true; else if (g) return String(g).replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 80); }
  return late ? null : "";
}
// Seen in real Forma (DEV log, 13 Dec 17:54): a panel that loads while Forma is changing the design option never gets an
// answer, to any request, until it is opened again. So a start without an answer loads the panel again by itself (up to 4 times
// in two minutes, a little later each time); only then does it start without the id.
const PID = await (async () => {
  const t0 = performance.now(), K = "pupa-start-retry";
  for (let i = 0; i < 2; i++) { const id = await proposalId(); if (id !== null) { try { sessionStorage.removeItem(K); } catch {} pidNote("start", { pid: id, ms: Math.round(performance.now() - t0), tries: i + 1 }); return id; } try { document.getElementById("status").textContent = "Waiting for Forma…"; } catch {} }
  let r = null; try { r = JSON.parse(sessionStorage.getItem(K) || "null"); } catch {}
  if (!r || Date.now() - r.t > 120000) r = { n: 0, t: Date.now() };
  if (r.n < 4) {
    r.n++; let kept = false; try { sessionStorage.setItem(K, JSON.stringify(r)); kept = true; } catch {}
    if (kept) { pidNote("start-no-answer-reload", { ms: Math.round(performance.now() - t0), n: r.n }); await new Promise(res => setTimeout(res, 1000 * r.n)); location.reload(); await new Promise(() => {}); }
  }
  pidNote("start-no-answer", { ms: Math.round(performance.now() - t0) }); return "";
})();
const SCOPE = Forma.getProjectId() + (PID ? ":" + PID : "");       // project and design option: channels between the panel and its windows
const pKey = k => PID ? k + "-" + PID : k;                          // per design option: key in the Forma project's extension storage
const lKey = k => k + ":" + SCOPE;                                  // per design option: key in this browser
const sKey = k => k + ":" + Forma.getProjectId();                   // per project: key in this browser (in the Forma project the plain key)
const storeGet = async key => { try { const r = await Forma.extensions.storage.getTextObject({ key }); return r?.data || null; } catch { return null; } };
const storePut = async (key, data) => { try { if (await Forma.getCanEdit()) { await Forma.extensions.storage.setObject({ key, data }); return true; } } catch (e) { console.warn("save", key, e); } return false; };
const localGet = k => { try { return localStorage.getItem(k); } catch { return null; } };
const localPut = (k, v) => { try { localStorage.setItem(k, v); } catch {} };
const dataGone = t => !t || /^\{"(moved|back)":/.test(t);            // a note left where data was taken to another key
// data kept PER DESIGN OPTION (landscape, terrain pads): the Forma project first, then this browser. Data from before design
// options had their own (one for the whole project) go to the first design option that opens them; the others start empty.
async function loadScoped(key, use, take) {
  const tryUse = t => { try { return !!t && !!use(JSON.parse(t)); } catch { return false; } };
  if (tryUse(await storeGet(pKey(key)))) return "project";
  if (tryUse(localGet(lKey(key)))) return "browser";
  if (!PID) return "";
  let old = await storeGet(key); if (dataGone(old)) old = localGet(sKey(key));
  if (dataGone(old) || !tryUse(old)) return "";
  if (take) { const mark = JSON.stringify({ moved: PID }); localPut(sKey(key), mark); await storePut(key, mark); }
  return "old";
}
// data kept PER PROJECT (GIS layers, constraints, dimensions): the Forma project first, then this browser. On 13 Dec (15:00 to
// 17:00) these were kept per design option: the copy of the design option opened first after that is taken back once, and a
// set that was given to one design option is brought back from it. "option" / "moved" = the caller saves it as the project's.
async function loadShared(key, use) {
  const tryUse = t => { try { return !dataGone(t) && !!use(JSON.parse(t)); } catch { return false; } };
  const flag = sKey("pupa-back:" + key), back = JSON.stringify({ back: 1 });
  if (PID && !localGet(flag)) {
    localPut(flag, "1");
    for (const k of [key + "-" + PID, key + ":" + PID]) { if (tryUse(await storeGet(k))) { await storePut(k, back); localPut(lKey(key), back); return "option"; } }
    for (const k of [lKey(key), key + ":" + PID + ":" + Forma.getProjectId()]) { if (tryUse(localGet(k))) { localPut(k, back); return "option"; } }
  }
  const t = await storeGet(key); if (tryUse(t)) return "project";
  const l = localGet(sKey(key)); if (tryUse(l)) return "browser";
  let m = ""; try { m = String(JSON.parse(t || l || "null")?.moved || "").replace(/[^A-Za-z0-9_-]/g, "_"); } catch {}
  if (m && (tryUse(await storeGet(key + "-" + m)) || tryUse(localGet(sKey(key) + ":" + m)))) return "moved";
  return "";
}
const beforeSwitch = [];                                            // what each tool still has to save before the panel loads again
let pidBusy = false;
// another design option is shown: nothing more is drawn for the old one; everything this panel drew goes in one request each
// (not shape by shape), the pending saves are written, then the panel loads again
async function proposalSwitch(to, how) {
  if (pidBusy) return; pidBusy = true;
  pidNote("switch", { from: PID, to, how });
  try { $("status").textContent = "Another design option…"; } catch {}
  const jobs = [() => Forma.render.cleanup(), () => Forma.render.glb?.cleanup?.(), () => Forma.render.elementColors.clearAll(), ...beforeSwitch].map(f => { try { return Promise.resolve(f()).catch(() => {}); } catch { return null; } });
  await Promise.race([Promise.allSettled(jobs), new Promise(r => setTimeout(r, 3000))]);
  // not before Forma has finished changing the option: a panel loaded in between gets no answers (see PID). This panel, loaded
  // before, still does: it waits until Forma names the same option twice in a row (at most 30 s), then loads again.
  const t0 = Date.now(), nap = ms => new Promise(r => setTimeout(r, ms)); let same = 0, last = null;
  await nap(1500);
  while (same < 2 && Date.now() - t0 < 30000) { const id = await proposalId(); if (id) { same = id === last ? same + 1 : 1; last = id; } else same = 0; await nap(700); }
  pidNote("reload", { waited: Date.now() - t0, id: last, sure: same >= 2 });
  location.reload();
}
// true when the design option changed (from the model event's own root URN when it has one: no waiting for an answer)
function proposalChanged(urn) { const id = pidOf(urn); if (!id || id === PID || !PID) return false; proposalSwitch(id, "event"); return true; }
// no answer = no change. A panel that started without an id (Forma did not answer then) loads again once, when the id is known.
async function proposalCheck() {
  if (pidBusy) return; const id = await proposalId(); if (!id || id === PID) return;
  if (!PID) { const k = "pupa-pid-retry:" + Forma.getProjectId(), last = +(sessionStorage.getItem(k) || 0); if (Date.now() - last < 60000) return; try { sessionStorage.setItem(k, String(Date.now())); } catch { return; } }
  proposalSwitch(id, "check");
}
setInterval(() => { if (!document.hidden) proposalCheck(); }, 4000);   // a switch may come without a model change event
// the status line shows only the messages of the page that is open; a tool's message waits for its page
const ST_WIN = /[?&]view=/.test(location.search);
const stLast = {}; let stCur = "graphics";
const stPage = t => /^(Landscape|Plan)\b/.test(t) ? "land" : /^(Terrain pads|Constraint|Dimensions|Floor plans)\b/.test(t) ? "tools" : /^GIS\b/.test(t) ? "gis" : null;
const status = t => { const pg = ST_WIN ? null : stPage(String(t ?? "")); if (pg) stLast[pg] = t; if (!pg || pg === stCur) $("status").textContent = t; };
function statusPage(p) { stCur = p; const now = $("status").textContent, own = stPage(now); if (own && own !== p) $("status").textContent = stLast[p] ?? ""; else if (!own && stLast[p] != null) $("status").textContent = stLast[p]; }
// GIS info in its own window (floating panel): only that view is drawn, nothing else of the panel runs
if (new URLSearchParams(location.search).get("view") === "gisinfo") { gisInfoWindowMain(); await new Promise(() => {}); }
// Site metrics in its own window: shows what the panel computes, nothing else runs
if (smIsWin()) { smWindowMain(); await new Promise(() => {}); }
// Terrain pads (functions and state only; their own window runs from here and nothing else of the panel)
// ================= TERRAIN PADS (Tools page) =================
// A pad is a polygon drawn on the ground. Each corner has its own height (absolute, metres as Forma gives them); an edge runs
// straight between its two corners. Inside the pad:
//  - flat zones (for buildings): one height;
//  - streets: a line with a width; the height changes evenly from its start to its end, level across;
//  - the rest is filled smoothly between these and the edges (a harmonic surface: no bumps, the gentlest way between them).
// Outside the pad the ground meets the old terrain at a set slope (cut or fill), then stays as it was.
// Worked on a regular grid (0.5 to 8 m). Preview: the new surface over the changed area, coloured by cut (red) and fill (blue).
// Apply: the terrain is rebuilt from the original one: old triangles outside the grid area kept (clipped at its edge), the grid
// inside; points where the old triangles meet the grid's edge are put into the grid's edge cells, so there are no gaps.
// Forma.terrain.replace({ glb }) then swaps it. The original terrain is kept in this browser (IndexedDB) on the first apply;
// every apply starts again from it, and Reset puts it back.
const TP_KEY = "pupa-terrain-pads-v1";                  // kept per design option: pKey(TP_KEY) in the Forma project, lKey(TP_KEY) in this browser
const TP_LKEY = () => lKey(TP_KEY);
const TP_DEV = location.hostname === "localhost" || location.hostname === "127.0.0.1";
const TP_COL = "#8a5a2b", TP_FLAT = "#7d3cff", TP_ST = "#2f6fff", TP_LN = "#0a8a6a";
// parts of a pad, each { id, pts, z (one per point), on }: f zones (closed), s streets (open, width, radius), l lines (open: heights
// along a line, no width), x points (one point with a height)
const TP_PARTS = { f: "flats", s: "streets", l: "lines", x: "spots" };
const tpPartList = (it, k) => it[TP_PARTS[k]] || [];
const TP_WIN = /[?&]view=terrain/.test(location.search);   // the pads in their own window (Forma floating panel): plan and settings; the panel keeps, draws and applies
let tp = { items: [], slope: 30 }, tpOpen = null, tpBusy = false, tpDel = null, tpSel = null, tpOpts = false;
let tpSrc = null, tpSrcBusy = null, tpRes = null, tpMeshIds = [], tpApplied = null, tpHasOrig = false;
const tpUid = () => Math.random().toString(36).slice(2, 9);
const tpR = v => Math.round(v * 100) / 100;
const tpEsc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const tpHist = [];
function tpLog(kind, data) {
  if (!TP_DEV) return;
  tpHist.push({ t: new Date().toISOString().slice(11, 19), kind, data }); if (tpHist.length > 80) tpHist.shift();
  clearTimeout(tpLog.t); tpLog.t = setTimeout(() => fetch("/__dump?name=terrainpads", { method: "POST", body: JSON.stringify({ project: Forma.getProjectId(), history: tpHist }) }).catch(() => {}), 500);
}

// ---------- keeping ----------
let tpSaveT = null;
const tpJson = () => JSON.stringify(tp, (k, v) => k.startsWith("_") ? undefined : v);
function tpSave(opts) {
  if (TP_WIN) { tpPost({ t: "state", tp: JSON.parse(tpJson()), reapply: !!opts?.reapply }); return; }
  tpPost({ t: "state", tp: JSON.parse(tpJson()) });
  try { localStorage.setItem(TP_LKEY(), tpJson()); } catch {}
  clearTimeout(tpSaveT);
  tpSaveT = setTimeout(tpSaveNow, 1000);
}
async function tpSaveNow() {                              // the project copy, now (also before the panel loads again for another design option)
  if (!tpSaveT) return; clearTimeout(tpSaveT); tpSaveT = null;
  try { if (await Forma.getCanEdit()) await Forma.extensions.storage.setObject({ key: pKey(TP_KEY), data: tpJson() }); } catch (e) { tpLog("save", String(e?.message || e)); }
}
// a height per point: older saves had one height per flat zone and start / end heights per street
function tpZFix(pts, z) {
  if (!Array.isArray(z)) return pts.map(() => +z || 0);
  if (z.length === pts.length) return z.map(v => +v || 0);
  const a = +z[0] || 0, b = +z[z.length - 1] || 0, s = tpAcc(pts), L = s[s.length - 1] || 1;
  return pts.map((_, i) => tpR(a + (b - a) * s[i] / L));
}
function tpUse(d) {
  if (!d || !Array.isArray(d.items)) return false;
  tp = { slope: 30, ci: 0, ...d, items: d.items.filter(i => Array.isArray(i.pts) && i.pts.length > (i.kind === "street" ? 1 : 2)).map(i => {
    const o = { on: true, flats: [], streets: [], lines: [], spots: [], ...i, z: tpZFix(i.pts, i.z) };
    o.lines = o.lines.map(l => ({ ...l, z: tpZFix(l.pts, l.z) })); o.spots = o.spots.map(q => ({ ...q, z: tpZFix(q.pts, q.z) }));
    if (o.kind === "street") { o.w = +o.w || 7; o.r = o.r ?? 10; o.fall = o.fall ?? 10; }
    o.flats = o.flats.map(f => ({ ...f, z: tpZFix(f.pts, f.z) }));
    o.streets = o.streets.map(s => ({ r: 0, ...s, z: tpZFix(s.pts, s.z) }));
    return o; }) };
  return true;
}
async function tpLoad() {
  // pads drawn before design options had their own go to the first design option that opens them (its terrain is the one they changed)
  if (await loadScoped(TP_KEY, tpUse, true) === "old") { localPut(TP_LKEY(), tpJson()); await storePut(pKey(TP_KEY), tpJson()); }
}
const tpItem = id => tp.items.find(i => i.id === id);
// the settings that shape the surface, in a fixed key order (the panel and the window build their objects in different orders)
const tpStable = v => Array.isArray(v) ? "[" + v.map(tpStable).join(",") + "]" : v && typeof v === "object" ? "{" + Object.keys(v).filter(k => !k.startsWith("_")).sort().map(k => JSON.stringify(k) + ":" + tpStable(v[k])).join(",") + "}" : JSON.stringify(v ?? null);
const tpSig = () => tpStable([tp.slope, tp.items.filter(i => i.on !== false).map(({ name, on, ...r }) => r)]);
const tpIsSt = it => it?.kind === "street";

// ---------- the original terrain: kept in this browser (IndexedDB), one per project and proposal ----------
let tpDb = null;
function tpIdb() {
  return tpDb ||= new Promise(res => {
    try { const rq = indexedDB.open("pupa-forma-terrain", 1);
      rq.onupgradeneeded = () => rq.result.createObjectStore("orig");
      rq.onsuccess = () => res(rq.result); rq.onerror = rq.onblocked = () => res(null);
    } catch { res(null); }
  });
}
const tpOrigKey = () => Forma.getProjectId() + ":" + PID;   // one original terrain per project and design option
async function tpOrigGet() {
  const db = await tpIdb(); if (!db) return null; const key = tpOrigKey();
  return new Promise(res => { try { const r = db.transaction("orig").objectStore("orig").get(key); r.onsuccess = () => res(r.result || null); r.onerror = () => res(null); } catch { res(null); } });
}
async function tpOrigPut(v) {
  const db = await tpIdb(); if (!db) throw new Error("this browser cannot keep the original terrain (IndexedDB)"); const key = tpOrigKey();
  return new Promise((res, rej) => { try { const t = db.transaction("orig", "readwrite"); t.objectStore("orig").put(v, key); t.oncomplete = () => res(); t.onerror = () => rej(t.error); } catch (e) { rej(e); } });
}

// ---------- the terrain to work from: the kept original, else the current terrain ----------
async function tpReadForma() {
  const paths = await ask(Forma.geometry.getPathsByCategory({ category: "terrain" }), 20000).catch(() => []);
  if (!paths?.length) throw new Error("no terrain found in this proposal");
  const parts = [];
  for (const p of paths) { const t = await ask(Forma.geometry.getTriangles({ path: p }), 120000); if (t?.length) parts.push(t instanceof Float32Array ? t : new Float32Array(t)); }
  const n = parts.reduce((s, t) => s + t.length - t.length % 9, 0); if (!n) throw new Error("the terrain has no triangles");
  const tri = new Float32Array(n); let o = 0; for (const t of parts) { tri.set(t.subarray(0, t.length - t.length % 9), o); o += t.length - t.length % 9; }
  tpLog("terrain-read", { paths, triangles: n / 9 });
  return tri;
}
function tpIndex(tri) {                                // triangles in 10 m buckets, for heights at points
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i < tri.length; i += 3) { const x = tri[i], y = tri[i + 1]; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  const B = Math.max(5, Math.sqrt((x1 - x0) * (y1 - y0) / Math.max(1, tri.length / 9 / 4))), bx = Math.max(1, Math.ceil((x1 - x0) / B)), by = Math.max(1, Math.ceil((y1 - y0) / B));
  const cnt = new Uint32Array(bx * by + 1), cell = (x, y) => Math.min(bx - 1, Math.max(0, Math.floor((x - x0) / B))) * by + Math.min(by - 1, Math.max(0, Math.floor((y - y0) / B)));
  const span = i => { let a = Infinity, b = -Infinity, c = Infinity, d = -Infinity; for (let k = 0; k < 9; k += 3) { a = Math.min(a, tri[i + k]); b = Math.max(b, tri[i + k]); c = Math.min(c, tri[i + k + 1]); d = Math.max(d, tri[i + k + 1]); }
    const i0 = Math.max(0, Math.floor((a - x0) / B)), i1 = Math.min(bx - 1, Math.floor((b - x0) / B)), j0 = Math.max(0, Math.floor((c - y0) / B)), j1 = Math.min(by - 1, Math.floor((d - y0) / B)); return [i0, i1, j0, j1]; };
  for (let i = 0; i < tri.length; i += 9) { const [i0, i1, j0, j1] = span(i); for (let a = i0; a <= i1; a++) for (let b = j0; b <= j1; b++) cnt[a * by + b + 1]++; }
  for (let k = 1; k < cnt.length; k++) cnt[k] += cnt[k - 1];
  const fill = cnt.slice(), list = new Uint32Array(cnt[cnt.length - 1]);
  for (let i = 0; i < tri.length; i += 9) { const [i0, i1, j0, j1] = span(i); for (let a = i0; a <= i1; a++) for (let b = j0; b <= j1; b++) list[fill[a * by + b]++] = i; }
  let zmin = Infinity; for (let i = 2; i < tri.length; i += 3) if (tri[i] < zmin) zmin = tri[i];
  const T = (x, y) => {                                // NaN outside the terrain
    if (x < x0 - 1e-6 || x > x1 + 1e-6 || y < y0 - 1e-6 || y > y1 + 1e-6) return NaN;
    const c = cell(x, y);
    for (let k = cnt[c]; k < cnt[c + 1]; k++) { const i = list[k];
      const ax = tri[i], ay = tri[i + 1], bx2 = tri[i + 3], by2 = tri[i + 4], cx = tri[i + 6], cy = tri[i + 7];
      const d = (by2 - cy) * (ax - cx) + (cx - bx2) * (ay - cy); if (Math.abs(d) < 1e-12) continue;
      const l1 = ((by2 - cy) * (x - cx) + (cx - bx2) * (y - cy)) / d, l2 = ((cy - ay) * (x - cx) + (ax - cx) * (y - cy)) / d, l3 = 1 - l1 - l2;
      if (l1 < -1e-7 || l2 < -1e-7 || l3 < -1e-7) continue;
      return l1 * tri[i + 2] + l2 * tri[i + 5] + l3 * tri[i + 8];
    }
    return NaN;
  };
  return { tri, T, x0, y0, x1, y1, zmin };
}
// the original terrain is kept from the first time it is read: in this browser (IndexedDB) and in the Forma project (extension
// storage, binary), so another browser finds it too. Every calculation and every Apply starts from it; Reset puts it back.
const tpProjKey = () => ("pupa-terrain-orig-v1-" + PID).replace(/[^a-zA-Z0-9!\-_.*'()]/g, "_").slice(0, 200);
async function tpOrigProjGet() {
  try { const r = await Forma.extensions.storage.getBinaryObject({ key: await tpProjKey() }); if (r?.data?.byteLength) return { tri: r.data, t: +JSON.parse(r.metadata || "{}").t || 0 }; } catch {}
  return null;
}
async function tpOrigProjPut(tri, when) {
  try { if (!(await Forma.getCanEdit())) return false;
    await Forma.extensions.storage.setObject({ key: await tpProjKey(), data: tri.buffer.slice(tri.byteOffset, tri.byteOffset + tri.byteLength), metadata: JSON.stringify({ t: when }) });
    tpLog("orig-project", { mb: tpR(tri.byteLength / 1048576) }); return true;
  } catch (e) { tpLog("orig-project-error", String(e?.message || e)); return false; }
}
let tpOrigWhen = 0;
async function tpSource(force) {
  if (tpSrc && !force) return tpSrc;
  if (tpSrcBusy) return tpSrcBusy;
  tpSrcBusy = (async () => {
    let o = await tpOrigGet();
    if (!o?.tri) { const pj = await tpOrigProjGet(); if (pj) { o = { tri: pj.tri, t: pj.t, applied: tp.applied || null }; try { await tpOrigPut(o); } catch {} } }
    tpSay(o?.tri ? "Terrain pads: original terrain from memory…" : "Terrain pads: reading the terrain…");
    let tri;
    if (o?.tri) tri = new Float32Array(o.tri);
    else {
      tri = await tpReadForma();
      if (!TP_WIN) {                                       // keep it from now on (the window leaves that to the panel)
        const when = Date.now();
        try { await tpOrigPut({ tri: tri.buffer.slice(0), t: when, applied: null }); } catch (e) { tpLog("orig-browser-error", String(e?.message || e)); }
        tpOrigProjPut(tri, when);
        o = { t: when };
      }
    }
    tpHasOrig = !!o?.t || !!o?.tri; tpOrigWhen = o?.t || 0;
    tpApplied = o?.applied ?? tp.applied ?? null;
    return tpSrc = tpIndex(tri);
  })().finally(() => { tpSrcBusy = null; });
  return tpSrcBusy;
}

// ---------- plain geometry ----------
const tpArea = p => { let a = 0; for (let i = 0, n = p.length; i < n; i++) { const q = p[i], r = p[(i + 1) % n]; a += q[0] * r[1] - r[0] * q[1]; } return a / 2; };
function tpClean(pts) {
  const o = [];
  for (const p of pts) { const q = [tpR(p[0]), tpR(p[1])], l = o[o.length - 1]; if (!l || Math.hypot(l[0] - q[0], l[1] - q[1]) > 0.01) o.push(q); }
  while (o.length > 2 && Math.hypot(o[0][0] - o[o.length - 1][0], o[0][1] - o[o.length - 1][1]) <= 0.01) o.pop();
  return o;
}
function tpIn(r, x, y) {
  let inside = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [xi, yi] = r[i], [xj, yj] = r[j]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside; }
  return inside;
}
const tpSegD = (p, a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy, t = l2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2)) : 0;
  return [Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy), t]; };
function tpPolyAt(pts, z, p, closed) {                 // nearest point on a line through points with heights: [distance, height there]
  let bd = Infinity, bz = 0; const n = pts.length;
  for (let i = 0; i < (closed ? n : n - 1); i++) { const j = (i + 1) % n, [d, t] = tpSegD(p, pts[i], pts[j]); if (d < bd) { bd = d; bz = +z[i] + (z[j] - z[i]) * t; } }
  return [bd, bz];
}
const tpEdgeAt = (it, p) => tpPolyAt(it.pts, it.z, p, true);   // the pad's edge
function tpAcc(pts) { const a = [0]; for (let i = 0; i + 1 < pts.length; i++) a.push(a[i] + Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1])); return a; }
function tpEven(pts, z) { const s = tpAcc(pts), L = s[s.length - 1] || 1, a = +z[0], b = +z[z.length - 1]; return pts.map((_, i) => tpR(a + (b - a) * s[i] / L)); }
// a street's centre line with its bends rounded (radius r, smaller where the segments are short), heights on every point:
// [[x, y, z], ...]; at a bend the arc passes the point's height at its middle
function tpFillet(pts, z, r) {
  const n = pts.length, out = [[pts[0][0], pts[0][1], +z[0]]];
  for (let i = 1; i < n - 1; i++) {
    const a = pts[i - 1], b = pts[i], c = pts[i + 1], la = Math.hypot(a[0] - b[0], a[1] - b[1]), lc = Math.hypot(c[0] - b[0], c[1] - b[1]);
    const u = [(a[0] - b[0]) / la, (a[1] - b[1]) / la], v = [(c[0] - b[0]) / lc, (c[1] - b[1]) / lc], cosp = Math.max(-1, Math.min(1, u[0] * v[0] + u[1] * v[1])), phi = Math.acos(cosp);
    if (!(r > 0) || !la || !lc || phi > Math.PI - 0.01) { out.push([b[0], b[1], +z[i]]); continue; }
    const tt = Math.min(r / Math.tan(phi / 2), la / 2, lc / 2), re = tt * Math.tan(phi / 2);
    const za = +z[i] + (z[i - 1] - z[i]) * tt / la, zc = +z[i] + (z[i + 1] - z[i]) * tt / lc;
    const T1 = [b[0] + u[0] * tt, b[1] + u[1] * tt], T2 = [b[0] + v[0] * tt, b[1] + v[1] * tt];
    const bl = Math.hypot(u[0] + v[0], u[1] + v[1]), dc = re / Math.sin(phi / 2), C = [b[0] + (u[0] + v[0]) / bl * dc, b[1] + (u[1] + v[1]) / bl * dc];
    let a1 = Math.atan2(T1[1] - C[1], T1[0] - C[0]), a2 = Math.atan2(T2[1] - C[1], T2[0] - C[0]), da = a2 - a1;
    while (da > Math.PI) da -= 2 * Math.PI; while (da < -Math.PI) da += 2 * Math.PI;
    const m = Math.max(2, Math.ceil(Math.abs(da) / (Math.PI / 36)));
    for (let k = 0; k <= m; k++) { const f = k / m, an = a1 + da * f, zz = f < 0.5 ? za + (+z[i] - za) * f * 2 : +z[i] + (zc - z[i]) * (f - 0.5) * 2;
      out.push([C[0] + re * Math.cos(an), C[1] + re * Math.sin(an), zz]); }
  }
  out.push([pts[n - 1][0], pts[n - 1][1], +z[n - 1]]);
  return out;
}
const tpDenseOf = s => tpFillet(s.pts, s.z, +s.r || 0);
function tpDenseAt(D, p) {                              // [distance to the centre line, height there]
  let bd = Infinity, bz = 0;
  for (let i = 0; i + 1 < D.length; i++) { const [d, t] = tpSegD(p, D[i], D[i + 1]); if (d < bd) { bd = d; bz = D[i][2] + (D[i + 1][2] - D[i][2]) * t; } }
  return [bd, bz];
}

// ---------- the surface ----------
function tpGridStep(w, h, padArea) {
  return [0.5, 1, 2, 3, 4, 6, 8].find(g => (w / g + 1) * (h / g + 1) <= 260000 && padArea / (g * g) <= 90000) || 10;
}
async function tpCompute() {
  const src = await tpSource(), T = src.T, on = tp.items.filter(i => i.on !== false && i.pts.length > (tpIsSt(i) ? 1 : 2));
  if (!on.length) return null;
  const tan = Math.tan(Math.max(5, Math.min(80, +tp.slope || 30)) * Math.PI / 180);
  // how far each item reaches: a pad's slopes (largest difference on its edges, at the set slope), a street's half width and fall-off
  let bx0 = Infinity, by0 = Infinity, bx1 = -Infinity, by1 = -Infinity, area = 0, band = 4;
  const ext = new Map();
  for (const it of on) {
    let e, P;
    if (tpIsSt(it)) { P = tpDenseOf(it); e = (+it.w || 7) / 2 + Math.max(0, +it.fall || 0) + 2; const s = tpAcc(P); area += s[s.length - 1] * 2 * e; }
    else {
      area += Math.abs(tpArea(it.pts)); P = it.pts;
      let reach = 0; const n = it.pts.length;
      for (let i = 0; i < n; i++) { const a = it.pts[i], b = it.pts[(i + 1) % n], m = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 2));
        for (let k = 0; k <= m; k++) { const x = a[0] + (b[0] - a[0]) * k / m, y = a[1] + (b[1] - a[1]) * k / m, gz = T(x, y); if (isFinite(gz)) reach = Math.max(reach, Math.abs(it.z[i] + (it.z[(i + 1) % n] - it.z[i]) * k / m - gz)); } }
      e = Math.min(150, reach / tan + 4); band = Math.max(band, e);
    }
    let ax = Infinity, ay = Infinity, cx = -Infinity, cy = -Infinity; for (const p of P) { ax = Math.min(ax, p[0]); ay = Math.min(ay, p[1]); cx = Math.max(cx, p[0]); cy = Math.max(cy, p[1]); }
    ext.set(it, { e, P, ax, ay, cx, cy });
    bx0 = Math.min(bx0, ax - e); by0 = Math.min(by0, ay - e); bx1 = Math.max(bx1, cx + e); by1 = Math.max(by1, cy + e);
  }
  let g = tpGridStep(bx1 - bx0, by1 - by0, area);
  const gx0 = Math.floor(bx0 / g) * g, gy0 = Math.floor(by0 / g) * g;
  const nx = Math.max(2, Math.ceil((bx1 - gx0) / g)), ny = Math.max(2, Math.ceil((by1 - gy0) / g));
  if (gx0 < src.x0 - 0.01 || gy0 < src.y0 - 0.01 || gx0 + nx * g > src.x1 + 0.01 || gy0 + ny * g > src.y1 + 0.01) throw new Error("the pad and its slopes reach past the edge of the terrain");
  const NN = (nx + 1) * (ny + 1), id = (i, j) => i * (ny + 1) + j, X = i => gx0 + i * g, Y = j => gy0 + j * g;
  const Z0 = new Float64Array(NN);
  for (let i = 0; i <= nx; i++) for (let j = 0; j <= ny; j++) { const z = T(X(i), Y(j)); Z0[id(i, j)] = isFinite(z) ? z : src.zmin; }
  let Z = Z0.slice();
  const where = new Uint8Array(NN);                     // 0 old ground, 1 slope, 2 pad, 3 flat, 4 street
  const owner = new Int16Array(NN).fill(-1);            // the item that last changed each point (volumes per item)
  for (const [oi, it] of on.entries()) {
    if (tpIsSt(it)) {                                   // a street on its own: level across its width, then blends into the ground over the fall-off
      const { e, P, ax, ay, cx, cy } = ext.get(it), half = (+it.w || 7) / 2, fall = Math.max(0, +it.fall || 0);
      const i0 = Math.max(1, Math.floor((ax - e - gx0) / g)), i1 = Math.min(nx - 1, Math.ceil((cx + e - gx0) / g)), j0 = Math.max(1, Math.floor((ay - e - gy0) / g)), j1 = Math.min(ny - 1, Math.ceil((cy + e - gy0) / g));
      for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
        const k = id(i, j), [d, zc] = tpDenseAt(P, [X(i), Y(j)]);
        if (d <= half) { Z[k] = zc; where[k] = 4; owner[k] = oi; }
        else if (d < half + fall) { const q = (d - half) / fall, s = q * q * (3 - 2 * q); Z[k] = zc + (Z[k] - zc) * s; if (!where[k]) where[k] = 1; owner[k] = oi; }
      }
      continue;
    }
    const inside = new Uint8Array(NN), fixed = new Float64Array(NN).fill(NaN);
    const flats = it.flats.filter(f => f.on !== false);   // parts switched off are left out
    const lns = (it.lines || []).filter(l => l.on !== false && l.pts.length > 1), spts = (it.spots || []).filter(q => q.on !== false && q.pts.length);
    const dens = it.streets.filter(s => s.on !== false).map(s => [tpDenseOf(s), (+s.w || 6) / 2]), level = flats.map(f => f.z.every(v => Math.abs(v - f.z[0]) < 1e-6));
    let i0 = Math.max(0, Math.floor((Math.min(...it.pts.map(p => p[0])) - gx0) / g)), i1 = Math.min(nx, Math.ceil((Math.max(...it.pts.map(p => p[0])) - gx0) / g));
    let j0 = Math.max(0, Math.floor((Math.min(...it.pts.map(p => p[1])) - gy0) / g)), j1 = Math.min(ny, Math.ceil((Math.max(...it.pts.map(p => p[1])) - gy0) / g));
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
      const k = id(i, j), p = [X(i), Y(j)], [de, ze] = tpEdgeAt(it, p);
      if (de < 1e-6) { inside[k] = 1; fixed[k] = ze; where[k] = 2; continue; }   // a point on the edge: the edge's height
      if (!tpIn(it.pts, p[0], p[1])) continue;
      inside[k] = 1;
      // flat zones: their outline fixed at its heights (a closed ring of points), inside one height or, with different heights, smooth
      flats.forEach((f, fi) => { const [d, z] = tpPolyAt(f.pts, f.z, p, true), inF = tpIn(f.pts, p[0], p[1]);
        if (d <= g * 0.71) { fixed[k] = z; where[k] = 3; } else if (inF) { fixed[k] = level[fi] ? +f.z[0] : NaN; where[k] = 3; } });
      for (const [D, half] of dens) { const [d, z] = tpDenseAt(D, p); if (d <= half) { fixed[k] = z; where[k] = 4; } }
      // lines with heights and single points: the grid points next to them (within 0.71 cell) take their heights
      for (const l of lns) { const [d, z] = tpPolyAt(l.pts, l.z, p, false); if (d <= g * 0.71) { fixed[k] = z; where[k] = 5; } }
      for (const q of spts) if (Math.hypot(q.pts[0][0] - p[0], q.pts[0][1] - p[1]) <= g * 0.71) { fixed[k] = +q.z[0]; where[k] = 5; }
      if (where[k] < 3) where[k] = 2;
    }
    // the free points inside: smooth between the fixed ones and the edges (Gauss-Seidel with over-relaxation)
    const free = [], slot = new Int32Array(NN).fill(-1), vals = [];
    for (let k = 0; k < NN; k++) if (inside[k] && isNaN(fixed[k])) { slot[k] = free.length; free.push(k); }
    const F = free.length, nb = new Int32Array(F * 4), V = new Float64Array(F + 4 * F + 1);
    let nv = F;
    const fixedVal = new Map();
    const valueOf = (k, i, j) => {                      // a neighbour that is not free: its fixed height, or the edge height near it
      if (fixedVal.has(k)) return fixedVal.get(k);
      const v = inside[k] ? fixed[k] : tpEdgeAt(it, [X(i), Y(j)])[1];
      const s = nv++; V[s] = v; fixedVal.set(k, s); return s;
    };
    free.forEach((k, f) => { const i = Math.floor(k / (ny + 1)), j = k % (ny + 1);
      [[i - 1, j], [i + 1, j], [i, j - 1], [i, j + 1]].forEach(([a, b], q) => {
        const kk = id(Math.max(0, Math.min(nx, a)), Math.max(0, Math.min(ny, b)));
        nb[f * 4 + q] = slot[kk] >= 0 ? slot[kk] : valueOf(kk, Math.max(0, Math.min(nx, a)), Math.max(0, Math.min(ny, b))); });
      V[f] = tpEdgeAt(it, [X(i), Y(j)])[1]; });
    const w = F > 4 ? 2 / (1 + Math.sin(Math.PI / Math.sqrt(F))) : 1;
    for (let it2 = 0; it2 < 4000; it2++) {
      let mx = 0;
      for (let f = 0; f < F; f++) { const v = (V[nb[4 * f]] + V[nb[4 * f + 1]] + V[nb[4 * f + 2]] + V[nb[4 * f + 3]]) / 4, d = (v - V[f]) * w; V[f] += d; if (Math.abs(d) > mx) mx = Math.abs(d); }
      if (mx < 2e-4) break;
      if (it2 % 200 === 199) await new Promise(r => setTimeout(r, 0));
    }
    for (let k = 0; k < NN; k++) if (inside[k]) { Z[k] = isNaN(fixed[k]) ? V[slot[k]] : fixed[k]; owner[k] = oi; }
    // outside: from the edge at the set slope down (fill) or up (cut) until it meets the old ground
    const pb = ext.get(it).e, ri0 = Math.max(0, i0 - Math.ceil(pb / g)), ri1 = Math.min(nx, i1 + Math.ceil(pb / g)), rj0 = Math.max(0, j0 - Math.ceil(pb / g)), rj1 = Math.min(ny, j1 + Math.ceil(pb / g));
    for (let i = ri0; i <= ri1; i++) for (let j = rj0; j <= rj1; j++) {
      const k = id(i, j); if (inside[k] || i === 0 || j === 0 || i === nx || j === ny) continue;
      const [d, hb] = tpEdgeAt(it, [X(i), Y(j)]), o = Z[k];
      const z = hb > o ? Math.max(o, hb - tan * d) : Math.min(o, hb + tan * d);
      if (Math.abs(z - o) > 1e-4) { Z[k] = z; if (!where[k]) where[k] = 1; owner[k] = oi; }
    }
  }
  // volumes against the original terrain (each grid point stands for g x g m), in total and per item
  let cut = 0, fill = 0, most = 0, chg = 0; const vol = {};
  for (const it of on) vol[it.id] = { cut: 0, fill: 0 };
  for (let k = 0; k < NN; k++) { const d = Z[k] - Z0[k]; if (Math.abs(d) < 1e-4) continue;
    const v = d * g * g, o = owner[k] >= 0 ? vol[on[owner[k]].id] : null;
    if (d > 0) { fill += v; if (o) o.fill += v; } else { cut -= v; if (o) o.cut -= v; }
    if (Math.abs(d) >= 0.02) chg += g * g; most = Math.max(most, Math.abs(d)); }
  tpLog("computed", { g, nx, ny, band: tpR(band), cut: Math.round(cut), fill: Math.round(fill), most: tpR(most) });
  return { sig: tpSig(), g, gx0, gy0, nx, ny, Z0, Z, where, cut, fill, most, area: chg, vol, src };
}

// ---------- the preview ----------
async function tpClearPreview() { for (const id of tpMeshIds) { try { await Forma.render.remove({ id }); } catch {} } tpMeshIds = []; }
function tpColour(d, w) {                                // cut red, fill blue, unchanged pad grey
  const a = Math.min(1, Math.abs(d) / 2);
  if (Math.abs(d) < 0.02) return w === 3 ? [190, 170, 230] : w === 4 ? [170, 195, 240] : [215, 212, 200];
  return d > 0 ? [Math.round(215 - 150 * a), Math.round(212 - 100 * a), Math.round(200 + 50 * a)] : [Math.round(215 + 40 * a), Math.round(212 - 140 * a), Math.round(200 - 140 * a)];
}
async function tpPreview(r) {
  await tpClearPreview();
  if (!r) return;
  const { g, gx0, gy0, nx, ny, Z0, Z, where } = r, id = (i, j) => i * (ny + 1) + j, pos = [], col = [];
  for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) {
    const c = [id(i, j), id(i + 1, j), id(i + 1, j + 1), id(i, j + 1)];
    if (!c.some(k => where[k] || Math.abs(Z[k] - Z0[k]) > 0.01)) continue;
    const P = k => [gx0 + Math.floor(k / (ny + 1)) * g, gy0 + (k % (ny + 1)) * g, Z[k] + 0.04];
    for (const k of [c[0], c[1], c[2], c[0], c[2], c[3]]) { pos.push(...P(k)); col.push(...tpColour(Z[k] - Z0[k], where[k]), 235); }
  }
  if (pos.length) {
    const tri = new Float32Array(pos), f = faceGeometry([tri]);
    const step = 600000 * 3;
    for (let s = 0; s < f.pos.length; s += step) tpMeshIds.push(await sendMesh({ position: f.pos.slice(s, s + step), normal: f.nor.slice(s, s + step), color: new Uint8Array(col.slice(s / 3 * 4, (s + step) / 3 * 4)) }));
  }
  // outlines on the new surface
  const H = (x, y) => { const u = Math.max(0, Math.min(nx - 1e-9, (x - gx0) / g)), v = Math.max(0, Math.min(ny - 1e-9, (y - gy0) / g)), i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j;
    return (Z[id(i, j)] * (1 - a) + Z[id(i + 1, j)] * a) * (1 - b) + (Z[id(i, j + 1)] * (1 - a) + Z[id(i + 1, j + 1)] * a) * b + 0.12; };
  const drape = (pts, closed) => { const o = [], n = pts.length; for (let i = 0; i < (closed ? n : n - 1); i++) { const a = pts[i], b = pts[(i + 1) % n], m = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / g));
    for (let k = 0; k < m; k++) { const x1 = a[0] + (b[0] - a[0]) * k / m, y1 = a[1] + (b[1] - a[1]) * k / m, x2 = a[0] + (b[0] - a[0]) * (k + 1) / m, y2 = a[1] + (b[1] - a[1]) * (k + 1) / m; o.push([[x1, y1, H(x1, y1)], [x2, y2, H(x2, y2)]]); } } return o; };
  for (const it of tp.items) { if (it.on === false) continue;
    const lines = tpIsSt(it) ? [[drape(tpDenseOf(it), false), TP_ST, 0.15]] : [[drape(it.pts, true), TP_COL, 0.12], [it.flats.flatMap(f => drape(f.pts, true)), TP_FLAT, 0.1], [it.streets.flatMap(s => drape(tpDenseOf(s), false)), TP_ST, 0.15], [(it.lines || []).flatMap(l => drape(l.pts, false)), TP_LN, 0.1]];
    for (const [e, c, w] of lines) {
      if (!e.length) continue; const L = barsFromEdges(e, w); for (const ch of toChunks(L.pos, L.nor, c)) tpMeshIds.push(await sendMesh(ch)); } }
}
let tpSchedT = null, tpRunning = false, tpAgain = false;
function tpSchedule() { clearTimeout(tpSchedT); tpSchedT = setTimeout(tpFlush, 300); }
async function tpFlush() {
  if (tpRunning) { tpAgain = true; return; }
  tpRunning = true;
  try {
    if (!tp.items.some(i => i.on !== false)) { tpRes = null; await tpClearPreview(); return; }
    if (!tpRes || tpRes.sig !== tpSig()) { tpSay("Terrain pads: working out the surface…"); tpRes = await tpCompute(); }
    if (!TP_WIN) await tpPreview(tpPrevOn ? tpRes : null);
    if (tpRes) tpSay(`Terrain pads: cut ${Math.round(tpRes.cut)} m³, fill ${Math.round(tpRes.fill)} m³, grid ${tpRes.g} m.`);
  } catch (e) { console.warn("terrain pads", e); tpLog("error", String(e?.message || e)); tpSay("Terrain pads: " + e.message); tpRes = null; }
  finally { tpRunning = false; renderTp(); tpPlanDraw(); if (tpAgain) { tpAgain = false; tpSchedule(); }
    else if (tpWantApply && !TP_WIN && !tpBusy) { tpWantApply = false;
      if (tpApplied) { if (tp.items.some(i => i.on !== false)) { tpSay("Terrain pads: rebuilding the terrain without the deleted part…"); tpApply(); } else tpReset(); } } }
}
let tpPrevOn = true;
function tpAfterWipe() { tpMeshIds = []; tpSchedule(); }

// ---------- the new terrain ----------
// the old triangles outside the rectangle [x0, x1] x [y0, y1] (clipped at it), and the grid inside it
function tpClipPoly(P, ax, ay, c) {                    // keep the side where ax*x + ay*y <= c (z follows the plane)
  const out = [];
  for (let i = 0; i < P.length; i++) { const p = P[i], q = P[(i + 1) % P.length], fp = ax * p[0] + ay * p[1] - c, fq = ax * q[0] + ay * q[1] - c;
    if (fp <= 0) out.push(p);
    if ((fp < 0 && fq > 0) || (fp > 0 && fq < 0)) { const t = fp / (fp - fq); out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, p[2] + (q[2] - p[2]) * t]); } }
  return out;
}
function tpBuildMesh(r) {
  const { g, gx0, gy0, nx, ny, Z, src } = r, x0 = gx0, y0 = gy0, x1 = gx0 + nx * g, y1 = gy0 + ny * g, t = src.tri, e = 1e-6;
  const out = [], seam = [];
  const onEdge = p => (Math.abs(p[0] - x0) < 1e-4 || Math.abs(p[0] - x1) < 1e-4) && p[1] > y0 - 1e-4 && p[1] < y1 + 1e-4 || (Math.abs(p[1] - y0) < 1e-4 || Math.abs(p[1] - y1) < 1e-4) && p[0] > x0 - 1e-4 && p[0] < x1 + 1e-4;
  const regions = [[[1, 0, x0]], [[-1, 0, -x1]], [[-1, 0, -x0], [1, 0, x1], [0, 1, y0]], [[-1, 0, -x0], [1, 0, x1], [0, -1, -y1]]];   // left, right, below, above
  for (let i = 0; i < t.length; i += 9) {
    const P = [[t[i], t[i + 1], t[i + 2]], [t[i + 3], t[i + 4], t[i + 5]], [t[i + 6], t[i + 7], t[i + 8]]];
    const mnx = Math.min(P[0][0], P[1][0], P[2][0]), mxx = Math.max(P[0][0], P[1][0], P[2][0]), mny = Math.min(P[0][1], P[1][1], P[2][1]), mxy = Math.max(P[0][1], P[1][1], P[2][1]);
    if (mxx <= x0 + e || mnx >= x1 - e || mxy <= y0 + e || mny >= y1 - e) { out.push(...P); for (const p of P) if (onEdge(p)) seam.push(p); continue; }   // wholly outside
    if (mnx >= x0 - e && mxx <= x1 + e && mny >= y0 - e && mxy <= y1 + e) continue;                                                                  // wholly inside
    for (const reg of regions) {
      let Q = P; for (const [a, b, c] of reg) { Q = tpClipPoly(Q, a, b, c); if (Q.length < 3) break; }
      if (Q.length < 3 || Math.abs(tpArea(Q)) < 1e-8) continue;
      for (let k = 1; k + 1 < Q.length; k++) out.push(Q[0], Q[k], Q[k + 1]);
      for (const p of Q) if (onEdge(p)) seam.push(p);
    }
  }
  // the grid; the edge cells take the seam points, so old and new meet without gaps
  const id = (i, j) => i * (ny + 1) + j, N = (i, j) => [gx0 + i * g, gy0 + j * g, Z[id(i, j)]];
  const side = { b: new Map(), r: new Map(), t: new Map(), l: new Map() };
  const put = (m, k, p) => (m.get(k) || m.set(k, []).get(k)).push(p);
  for (const p of seam) {
    const u = (p[0] - x0) / g, v = (p[1] - y0) / g, iu = Math.min(nx - 1, Math.max(0, Math.floor(u))), jv = Math.min(ny - 1, Math.max(0, Math.floor(v)));
    const inner = (f, c) => Math.abs(f - Math.round(f)) > 1e-4 || false;
    if (Math.abs(p[1] - y0) < 1e-4 && inner(u)) put(side.b, iu, p);
    else if (Math.abs(p[1] - y1) < 1e-4 && inner(u)) put(side.t, iu, p);
    else if (Math.abs(p[0] - x0) < 1e-4 && inner(v)) put(side.l, jv, p);
    else if (Math.abs(p[0] - x1) < 1e-4 && inner(v)) put(side.r, jv, p);
  }
  const uniq = (L, key, dir) => { const s = new Map(); for (const p of L || []) s.set(Math.round(key(p) * 1000), p); return [...s.values()].sort((a, b) => dir * (key(a) - key(b))); };
  for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) {
    const B = j === 0 ? uniq(side.b.get(i), p => p[0], 1) : [], R = i === nx - 1 ? uniq(side.r.get(j), p => p[1], 1) : [];
    const Tt = j === ny - 1 ? uniq(side.t.get(i), p => p[0], -1) : [], L = i === 0 ? uniq(side.l.get(j), p => p[1], -1) : [];
    const a = N(i, j), b = N(i + 1, j), c = N(i + 1, j + 1), d = N(i, j + 1);
    if (!B.length && !R.length && !Tt.length && !L.length) { out.push(a, b, c, a, c, d); continue; }
    const P = [a, ...B, b, ...R, c, ...Tt, d, ...L];
    // fan from a corner that touches no edge with extra points
    const s = !Tt.length && !L.length && !(B.length && R.length) ? P.indexOf(d) : !Tt.length && !R.length ? P.indexOf(a) : !B.length && !L.length ? P.indexOf(c) : P.indexOf(b);
    const m = P.length; for (let k = 1; k + 1 < m; k++) out.push(P[s], P[(s + k) % m], P[(s + k + 1) % m]);
  }
  return out;
}
function tpGlb(pts) {                                    // indexed, Y-up (Forma turns it to Z-up): (x, z, -y)
  const map = new Map(), V = [], I = new Uint32Array(pts.length);
  for (let k = 0; k < pts.length; k++) { const p = pts[k], key = Math.round(p[0] * 1000) + "," + Math.round(p[1] * 1000) + "," + Math.round(p[2] * 1000);
    let v = map.get(key); if (v === undefined) { v = V.length / 3; V.push(p[0], p[2], -p[1]); map.set(key, v); } I[k] = v; }
  // drop triangles that collapsed to a line
  const keep = []; for (let k = 0; k < I.length; k += 3) if (I[k] !== I[k + 1] && I[k + 1] !== I[k + 2] && I[k] !== I[k + 2]) keep.push(I[k], I[k + 1], I[k + 2]);
  const pos = new Float32Array(V), idx = new Uint32Array(keep), n = pos.length / 3;
  const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < pos.length; i += 3) for (let k = 0; k < 3; k++) { if (pos[i + k] < mn[k]) mn[k] = pos[i + k]; if (pos[i + k] > mx[k]) mx[k] = pos[i + k]; }
  const json = { asset: { version: "2.0", generator: "PUPA Forma terrain pads" }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1, mode: 4 }] }],
    accessors: [{ bufferView: 0, componentType: 5126, count: n, type: "VEC3", min: mn, max: mx }, { bufferView: 1, componentType: 5125, count: idx.length, type: "SCALAR" }],
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: pos.byteLength, target: 34962 }, { buffer: 0, byteOffset: pos.byteLength, byteLength: idx.byteLength, target: 34963 }],
    buffers: [{ byteLength: pos.byteLength + idx.byteLength }] };
  let txt = JSON.stringify(json); while (txt.length % 4) txt += " ";
  const jb = new TextEncoder().encode(txt), binLen = pos.byteLength + idx.byteLength, total = 12 + 8 + jb.length + 8 + binLen;
  const buf = new ArrayBuffer(total), dv = new DataView(buf), u8 = new Uint8Array(buf);
  dv.setUint32(0, 0x46546c67, true); dv.setUint32(4, 2, true); dv.setUint32(8, total, true);
  dv.setUint32(12, jb.length, true); dv.setUint32(16, 0x4e4f534a, true); u8.set(jb, 20);
  const o = 20 + jb.length; dv.setUint32(o, binLen, true); dv.setUint32(o + 4, 0x004e4942, true);
  u8.set(new Uint8Array(pos.buffer), o + 8); u8.set(new Uint8Array(idx.buffer), o + 8 + pos.byteLength);
  return { glb: buf, vertices: n, triangles: idx.length / 3 };
}
async function tpCheckForma() {
  if (!(await Forma.getCanEdit())) throw new Error("you need edit access to this proposal");
  let internal = true; try { internal = await Forma.terrain.isInternal(); } catch {}
  if (internal === false) throw new Error("this terrain comes from another application; Forma only lets an extension replace its own terrain");
}
async function tpApply() {
  if (tpBusy) return;
  tpBusy = true; renderTp(); tpInfoOut();
  try {
    await tpCheckForma();
    const r = tpRes && tpRes.sig === tpSig() ? tpRes : await tpCompute();
    if (!r) throw new Error("no pad is switched on");
    if (!(await tpOrigGet())?.tri) { tpSay("Terrain pads: keeping the original terrain…"); const when = Date.now(); await tpOrigPut({ tri: r.src.tri.buffer.slice(0), t: when, applied: null }); tpOrigProjPut(r.src.tri, when); tpHasOrig = true; tpOrigWhen = when; }
    tpSay("Terrain pads: building the new terrain…");
    const m = tpGlb(tpBuildMesh(r));
    tpLog("apply", { vertices: m.vertices, triangles: m.triangles, mb: tpR(m.glb.byteLength / 1048576) });
    tpSay(`Terrain pads: sending the new terrain to Forma (${(m.glb.byteLength / 1048576).toFixed(1)} MB)…`);
    await ask(Forma.terrain.replace({ glb: m.glb }), 300000);
    tpApplied = r.sig; tp.applied = r.sig; tpSave();
    const o = await tpOrigGet(); if (o) { o.applied = r.sig; await tpOrigPut(o); }
    tpPrevOn = false; await tpClearPreview();
    tpSay(`Terrain pads: terrain replaced (cut ${Math.round(r.cut)} m³, fill ${Math.round(r.fill)} m³).`);
  } catch (e) { console.warn("terrain apply", e); tpLog("apply-error", String(e?.message || e)); tpSay("Terrain pads: could not replace the terrain: " + e.message); }
  finally { tpBusy = false; renderTp(); tpInfoOut(); }
}
async function tpReset() {
  if (tpBusy) return;
  tpBusy = true; renderTp(); tpInfoOut();
  try {
    await tpCheckForma();
    let o = await tpOrigGet(); if (!o?.tri) { const pj = await tpOrigProjGet(); if (pj) { o = { tri: pj.tri, t: pj.t }; await tpOrigPut(o); } }
    if (!o?.tri) throw new Error("no original terrain kept");
    const tri = new Float32Array(o.tri), pts = [];
    for (let i = 0; i < tri.length; i += 3) pts.push([tri[i], tri[i + 1], tri[i + 2]]);
    tpSay("Terrain pads: putting the original terrain back…");
    await ask(Forma.terrain.replace({ glb: tpGlb(pts).glb }), 300000);
    o.applied = null; await tpOrigPut(o); tpApplied = null; tp.applied = null; tpSave();
    tpLog("reset", { triangles: tri.length / 9 });
    tpSay("Terrain pads: original terrain back.");
  } catch (e) { console.warn("terrain reset", e); tpLog("reset-error", String(e?.message || e)); tpSay("Terrain pads: could not reset: " + e.message); }
  finally { tpBusy = false; renderTp(); tpInfoOut(); }
}
async function tpForget() {                              // the current Forma terrain becomes the original (browser and project)
  try {
    const tri = await tpReadForma(), when = Date.now();
    await tpOrigPut({ tri: tri.buffer.slice(0), t: when, applied: null }); await tpOrigProjPut(tri, when);
    tpSrc = tpIndex(tri); tpHasOrig = true; tpOrigWhen = when; tpApplied = null; tp.applied = null; tpRes = null; tpCont = null; tpSave();
    tpSay("Terrain pads: the terrain as it is now is the original.");
  } catch (e) { tpSay("Terrain pads: " + e.message); }
  renderTp(); tpSchedule(); tpInfoOut(true);
}

// ---------- the panel and the window talk over a BroadcastChannel ----------
let tpBC = null, tpWinInfo = { busy: false, applied: null, hasOrig: false, prevOn: true };
function tpChan() {
  if (!tpBC) try { tpBC = new BroadcastChannel("pupa-tp:" + SCOPE); tpBC.onmessage = ev => tpOnMsg(ev.data || {}); } catch (e) { console.warn("terrain pads channel", e); }
  return tpBC;
}
function tpPost(m) { try { tpChan()?.postMessage(m); } catch {} }
function tpSay(t) { try { status(t); } catch {} if (TP_WIN) { const e = $("tp_wstat"); if (e) e.textContent = t; } else tpPost({ t: "msg", text: t }); }
function tpInfoOut(fresh) { if (!TP_WIN) tpPost({ t: "info", busy: tpBusy, applied: tpApplied, hasOrig: tpHasOrig, origWhen: tpOrigWhen, prevOn: tpPrevOn, fresh: !!fresh }); }
let tpWinSeen = 0, tpPendPen = null;                    // the panel: when the window last said it is open; a drawing to start there
function tpOnMsg(m) {
  if (TP_WIN) {
    if (m.t === "state") { tpUse(m.tp); tpTrack(); tpFixSel(); renderTp(); tpSchedule(); }
    else if (m.t === "pen") { if (m.open) { tpOpen = m.open; tpSel = m.sel || null; tpV = null; } if (m.kind) tpPenStart(m.kind); else { renderTp(); tpPlanDraw(); } }
    else if (m.t === "img") { if (!m.url) tpShow.img = false; tpImg = m.url ? { b: m.b, im: Object.assign(new Image(), { src: m.url, onload: () => tpPlanDraw() }) } : null; tpImgBusy = false; tpPlanBar(); }
    else if (m.t === "info") { tpBusy = m.busy; tpApplied = m.applied; tpHasOrig = m.hasOrig; tpOrigWhen = m.origWhen || 0; tpPrevOn = m.prevOn; if (m.fresh) { tpSrc = null; tpCont = null; tpRes = null; tpSchedule(); } renderTp(); }
    else if (m.t === "msg") { const e = $("tp_wstat"); if (e) e.textContent = m.text; }
    return;
  }
  if (m.t === "hello" || m.t === "alive") { tpWinSeen = Date.now(); if (m.t === "hello") { tpPost({ t: "state", tp: JSON.parse(tpJson()) }); tpInfoOut(); }
    if (tpPendPen) { tpPost({ t: "pen", ...tpPendPen }); tpPendPen = null; } }
  else if (m.t === "state") { tpUse(m.tp); tpTrack(); try { localStorage.setItem(TP_LKEY(), tpJson()); } catch {} clearTimeout(tpSaveT);
    tpSaveT = setTimeout(tpSaveNow, 1000);
    if (m.reapply) tpWantApply = true;
    tpFixSel(); renderTp(); tpSchedule(); }
  else if (m.t === "draw3d") tpNew3D(m.kind);
  else if (m.t === "img?") tpCapture(m.b, m.px).then(r => tpPost({ t: "img", ...r })).catch(e => { tpSay("Terrain pads: no picture: " + e.message); tpPost({ t: "img", url: null }); });
  else if (m.t === "apply") tpApply();
  else if (m.t === "reset") tpReset();
  else if (m.t === "forget") tpForget();
  else if (m.t === "prev") { tpPrevOn = !tpPrevOn; renderTp(); tpSchedule(); tpInfoOut(); }
}
const tpFloat = () => !TP_WIN && typeof Forma.openFloatingPanel === "function";
// opens the window, or tells an open one what to do (draw something new in the plan, open an item)
async function tpOpenWindow(pen) {
  tpChan();
  if (tpFloat() && Date.now() - tpWinSeen < 3500) { if (pen) tpPost({ t: "pen", ...pen }); tpSay("Terrain pads: see the terrain pads window."); return; }
  if (tpFloat()) tpPendPen = pen || null;
  if (tpFloat()) {
    try {
      const u = new URL(location.href); u.search = "?view=terrain";
      await Forma.openFloatingPanel({ embeddedViewId: "pupa-terrain-pads", url: u.toString(), title: "PUPA terrain pads", preferredSize: { width: 1100, height: 760 } });
      tpSay("Terrain pads: window opened."); return;
    } catch (e) { console.warn("terrain pads window", e); tpLog("window-error", String(e?.message || e)); }
  }
  tpBig = !tpBig; renderTp(); tpPlanDraw();                // no floating window: a bigger plan here
}

// ---------- drawing in the 3D view (panel only) and new items ----------
async function tpDraw(kind) {
  if (tpBusy) return null;
  tpBusy = true; renderTp();
  try {
    tpSay(kind === "line" ? "Terrain pads: click the points of the street's centre line in the 3D view (Esc cancels)." : "Terrain pads: draw the shape in the 3D view (Esc cancels).");
    const r = kind === "line" ? (await Forma.designTool.getLine())?.coordinates : await Forma.designTool.getPolygon();
    const pts = tpClean((r || []).map(p => [p.x, p.y]));
    if (pts.length < (kind === "line" ? 2 : 3)) { tpSay("Terrain pads: cancelled."); return null; }
    if (kind !== "line" && tpArea(pts) < 0) pts.reverse();
    return pts;
  } catch (e) { tpSay("Terrain pads: drawing tool failed: " + e.message); return null; }
  finally { tpBusy = false; renderTp(); }
}
async function tpNew3D(kind) {
  const pts = await tpDraw(kind === "road" ? "line" : "polygon"); if (!pts) return;
  if (kind === "road") await tpNewStreet(pts); else await tpNew(pts);
  tpV = null; tpPlanDraw(); showInWinAfterNew();
}
function showInWinAfterNew() { if (!TP_WIN && Date.now() - tpWinSeen < 3500) tpPost({ t: "pen", open: tpOpen }); }
// the picture under the plan: the GIS tab's pictures that are on the terrain now (visible layers, lowest first, so the top one is on
// top), cut to the asked area. Forma's own map and image layers cannot be read by an extension (SDK 0.96: terrain pictures can only
// be added, not read). Only the panel has the GIS pictures; the window asks with "img?".
async function tpCapture(b, px) {
  let tex = []; try { tex = [...gisTex.values()].filter(q => q.canvas && q.area); } catch {}
  if (!tex.length) throw new Error("no GIS picture on the terrain: turn one on in the GIS tab (an orthophoto, for example)");
  tex.sort((p, q) => p.z - q.z);
  const W = Math.max(200, Math.min(2048, Math.round(px?.[0] || 1600)));
  let w = b.x1 - b.x0, h = b.y1 - b.y0; const H = Math.max(150, Math.min(2048, Math.round(W * h / w)));
  const c = document.createElement("canvas"); c.width = W; c.height = H; const x = c.getContext("2d");
  x.fillStyle = "#f7f6f2"; x.fillRect(0, 0, W, H);
  for (const q of tex) { const A = q.area, sx = W / w, sy = H / h;            // the texture covers A.x0..x1, A.y0..y1 (north up)
    x.drawImage(q.canvas, (A.x0 - b.x0) * sx, (b.y1 - A.y1) * sy, A.w * sx, A.h * sy); }
  tpLog("image", { W, H, layers: tex.length });
  return { url: c.toDataURL("image/jpeg", 0.85), b: { ...b } };
}
function tpReqImg() {
  const g = tpPlanGeo(); if (!g) return;
  const [x0, y1] = g.W2([0, 0]), [x1, y0] = g.W2([g.W, g.H]), dpr = Math.min(2, window.devicePixelRatio || 1), b = { x0, y0, x1, y1 }, px = [g.W * dpr, g.H * dpr];
  tpImgBusy = true; tpPlanBar();
  // a little more than the view, so a small pan keeps the picture
  const mx = (x1 - x0) * 0.25, my = (y1 - y0) * 0.25; b.x0 -= mx; b.x1 += mx; b.y0 -= my; b.y1 += my; px[0] *= 1.5; px[1] *= 1.5;
  if (TP_WIN) { tpPost({ t: "img?", b, px }); return; }
  tpCapture(b, px).then(r => { tpImg = { b: r.b, im: Object.assign(new Image(), { src: r.url, onload: () => tpPlanDraw() }) }; })
    .catch(e => { tpShow.img = false; tpSay("Terrain pads: no picture: " + e.message); }).finally(() => { tpImgBusy = false; tpPlanBar(); });
}
async function tpGround(x, y) { try { const s = await tpSource(); const z = s.T(x, y); if (isFinite(z)) return tpR(z); } catch {} return 0; }
function tpSurf(x, y) {                                   // the designed surface at a point (null outside the grid)
  const r = tpRes; if (!r) return null;
  const u = (x - r.gx0) / r.g, v = (y - r.gy0) / r.g; if (u < 0 || v < 0 || u > r.nx || v > r.ny) return null;
  const i = Math.min(r.nx - 1, Math.floor(u)), j = Math.min(r.ny - 1, Math.floor(v)), a = u - i, b = v - j, id = (p, q) => p * (r.ny + 1) + q;
  return tpR((r.Z[id(i, j)] * (1 - a) + r.Z[id(i + 1, j)] * a) * (1 - b) + (r.Z[id(i, j + 1)] * (1 - a) + r.Z[id(i + 1, j + 1)] * a) * b);
}
async function tpNew(pts) {
  if (tpArea(pts) < 0) pts.reverse();
  const z = []; for (const p of pts) z.push(await tpGround(p[0], p[1]));
  const it = { id: tpUid(), name: `Pad ${tp.items.length + 1}`, pts, z, flats: [], streets: [], lines: [], spots: [], on: true };
  tp.items.push(it); tpOpen = it.id; tpSel = null; tpPrevOn = true; tpChanged();
}
async function tpFlatZ(pts) { let s = 0; for (const p of pts) s += await tpGround(p[0], p[1]); return tpR(s / pts.length); }   // original terrain, average
async function tpAddFlat(it, pts) {
  if (tpArea(pts) < 0) pts.reverse();
  const z = await tpFlatZ(pts);
  it.flats.push({ id: tpUid(), pts, z: pts.map(() => z) }); tpSel = { t: "f", id: it.flats[it.flats.length - 1].id }; tpChanged();
}
const tpHere = (x, y) => tpGround(x, y);                // new parts start at the original terrain under them
async function tpAddLine(it, pts) {
  const z = []; for (const p of pts) z.push(await tpHere(p[0], p[1]));
  it.lines.push({ id: tpUid(), pts, z }); tpSel = { t: "l", id: it.lines[it.lines.length - 1].id }; tpChanged();
}
async function tpAddSpot(it, p) {
  it.spots.push({ id: tpUid(), pts: [p], z: [await tpHere(p[0], p[1])] }); tpSel = { t: "p", w: "x:" + it.spots[it.spots.length - 1].id, i: 0 }; tpChanged();
}
async function tpAddStreet(it, pts) {
  const a = pts[0], b = pts[pts.length - 1];
  const z = tpEven(pts, [await tpGround(a[0], a[1]), await tpGround(b[0], b[1])]);
  it.streets.push({ id: tpUid(), pts, z, w: 7, r: 6 });
  tpSel = { t: "s", id: it.streets[it.streets.length - 1].id }; tpChanged();
}
// a street on its own (no pad): heights from the ground at its ends, even between; level across its width, blends out over the fall-off
async function tpNewStreet(pts) {
  const a = pts[0], b = pts[pts.length - 1];
  const z = tpEven(pts, [await tpGround(a[0], a[1]), await tpGround(b[0], b[1])]);
  const n = tp.items.filter(tpIsSt).length + 1;
  const it = { id: tpUid(), kind: "street", name: `Street ${n}`, pts, z, w: 7, r: 10, fall: 10, flats: [], streets: [], on: true };
  tp.items.push(it); tpOpen = it.id; tpSel = null; tpPrevOn = true; tpChanged();
}
// undo / redo: the whole state before each change (Ctrl+Z, Ctrl+Shift+Z or Ctrl+Y)
let tpUndoS = [], tpRedoS = [], tpLastJ = null, tpWantApply = false;
function tpTrack() { const j = tpJson(); if (tpLastJ !== null && j !== tpLastJ) { tpUndoS.push(tpLastJ); if (tpUndoS.length > 60) tpUndoS.shift(); tpRedoS = []; } tpLastJ = j; }
function tpUndo(redo) {
  const from = redo ? tpRedoS : tpUndoS, to = redo ? tpUndoS : tpRedoS; if (!from.length) return;
  to.push(tpJson()); const j = from.pop(); tpUse(JSON.parse(j)); tpLastJ = j; tpFixSel(); tpPen = null;
  tpSave(); renderTp(); tpPlanDraw(); tpSchedule(); tpSay(redo ? "Terrain pads: redone." : "Terrain pads: undone.");
}
// opts.reapply: something was deleted; if the terrain in Forma has pads applied, it is rebuilt without it
function tpChanged(opts) { tpTrack(); if (opts?.reapply && !TP_WIN) tpWantApply = true; tpSave(opts); renderTp(); tpPlanDraw(); tpSchedule(); }
function tpFixSel() {
  const it = tpItem(tpOpen); if (!it) { tpOpen = tp.items[0]?.id || null; tpSel = null; return; }
  if (TP_PARTS[tpSel?.t] && !tpPartList(it, tpSel.t).some(o => o.id === tpSel.id) || (tpSel?.t === "c" || tpSel?.t === "e") && tpSel.i >= it.pts.length
    || tpSel?.t === "p" && !(tpList(it, tpSel.w)?.length > tpSel.i)) tpSel = null;
}

// ---------- point lists: "b" = the pad's edge (closed), "f:<id>" = a flat zone (closed), "s:<id>" = a street (open) ----------
function tpLists(it) {
  if (tpIsSt(it)) return [["b", it.pts, false]];
  return [["b", it.pts, true], ...it.flats.map(f => ["f:" + f.id, f.pts, true]), ...it.streets.map(s => ["s:" + s.id, s.pts, false]),
    ...(it.lines || []).map(l => ["l:" + l.id, l.pts, false]), ...(it.spots || []).map(q => ["x:" + q.id, q.pts, false])];
}
const tpShape = (it, w) => w === "b" ? it : tpPartList(it, w[0]).find(o => o.id === w.slice(2));
const tpList = (it, w) => tpShape(it, w)?.pts;
const tpZs = (it, w) => tpShape(it, w)?.z;
function tpSelShape(it) { const s = tpSel; if (!s) return null; if (s.t === "p") return tpShape(it, s.w); if (TP_PARTS[s.t]) return tpPartList(it, s.t).find(q => q.id === s.id); return null; }
const tpSelOf = w => w === "b" ? null : { t: w[0], id: w.slice(2) };

// ---------- what is around, from Forma: buildings, site limits, roads (shown and snapped to) ----------
let tpCtx = null, tpCtxBusy = null;
// Forma's elements in the plan, by layer: shown, snapped to and (buildings, imported models) picked for zones. A layer is read
// from Forma the first time it is switched on. Which layers are on: kept in this browser.
const TP_CTX = [["building", "building", "Buildings"], ["generic", "generic", "Imported models"], ["vegetation", "veg", "Vegetation"], ["site_limit", "site", "Site limits"], ["road", "road", "Roads"]];
let tpCtxOn = (() => { try { return { building: true, generic: true, veg: false, site: true, road: true, ...JSON.parse(localStorage.getItem("pupa-tp-layers") || "{}") }; } catch { return { building: true, generic: true, veg: false, site: true, road: true }; } })();
let tpLayersOpen = false;
const tpCtxShown = p => tpCtxOn[p.kind] !== false;
async function tpLoadCtx(force) {
  if (tpCtxBusy) return tpCtxBusy;
  const want = TP_CTX.filter(([, kind]) => tpCtxOn[kind] && (force || !tpCtx?.loaded.has(kind)));
  if (tpCtx && !want.length) return tpCtx;
  tpCtxBusy = (async () => {
    const ctx = force || !tpCtx ? { polys: [], loaded: new Set() } : tpCtx, n = {}, seen = new Set(ctx.polys.map(p => p.path));
    if (force && tpCtx) for (const k of tpCtx.loaded) if (!want.some(w => w[1] === k)) { ctx.polys.push(...tpCtx.polys.filter(p => p.kind === k)); ctx.loaded.add(k); }
    const cat = async c => { try { return await ask(Forma.geometry.getPathsByCategory({ category: c }), 15000); } catch { return []; } };
    // footprints (Polygon, MultiPolygon, rings flat or nested); buildings, imported models and vegetation without one: the outline of
    // their own triangles seen from above
    let checks = 0;
    for (const [c, kind, label] of want) {
      let all = [...new Set(await cat(c))];
      if (kind === "building" || kind === "generic") { const set = new Set(all); all = all.filter(p => { for (let i = p.lastIndexOf("/"); i > 0; i = p.lastIndexOf("/", i - 1)) if (set.has(p.slice(0, i))) return false; return true; }); }   // a building once, not its parts again
      const paths = all.filter(p => !seen.has(p)).slice(0, kind === "veg" ? 3000 : 2000); paths.forEach(p => seen.add(p));
      tpSay(`Terrain pads: reading ${label.toLowerCase()} (${paths.length})…`);
      await pool(paths, 6, async p => {
        // buildings and imported models: always the outline of their own triangles (world positions, as the Graphics page draws
        // them); Forma's footprint was not right for them in real Forma (13 Dec). The DEV log compares the two for a few.
        if (kind === "building" || kind === "generic") {
          const rings = await tpOutlineOf(p);
          if (TP_DEV && checks < 6) { checks++; const f = await ask(Forma.geometry.getFootprint({ path: p }), 8000).catch(() => null), bb = P => { const a = P.flat(4).filter(Number.isFinite); const xs = a.filter((_, i) => i % 2 === 0), ys = a.filter((_, i) => i % 2 === 1); return xs.length ? [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)].map(v => tpR(v)) : null; };
            tpLog("footprint-check", { path: p, kind, type: f?.type || null, fp: f?.coordinates ? bb(f.coordinates) : null, outline: rings.length ? bb(rings) : null, fpFirst: JSON.stringify(f?.coordinates || null).slice(0, 160) }); }
          for (const r of rings) if (r.length > 2) { ctx.polys.push({ kind, pts: r, closed: true, path: p }); n[kind] = (n[kind] || 0) + 1; }
          return;
        }
        const f = await ask(Forma.geometry.getFootprint({ path: p }), 8000).catch(() => null);
        let rings = f?.type === "MultiPolygon" ? f.coordinates.flat() : f?.type === "Polygon" ? (f.coordinates.length && Array.isArray(f.coordinates[0][0]) ? f.coordinates : [f.coordinates]) : f?.type === "LineString" ? [f.coordinates] : [];
        let closed = f?.type !== "LineString";
        if (!rings.length && kind === "veg") { rings = await tpOutlineOf(p, 0.25); closed = true; if (rings.length) n.outline = (n.outline || 0) + 1; }
        for (const c2 of rings) { const r = (c2 || []).map(q => [q[0], q[1]]).filter(q => isFinite(q[0]) && isFinite(q[1]));
          if (closed && r.length > 2 && Math.hypot(r[0][0] - r[r.length - 1][0], r[0][1] - r[r.length - 1][1]) < 1e-6) r.pop();
          if (r.length > (closed ? 2 : 1)) { ctx.polys.push({ kind, pts: r, closed, path: p }); n[kind] = (n[kind] || 0) + 1; } }
      });
      ctx.loaded.add(kind);
    }
    tpLog("ctx", n);
    tpSay(`Terrain pads: ${TP_CTX.filter(([, k]) => n[k]).map(([, k, l]) => `${n[k]} ${l.toLowerCase()}`).join(", ") || "nothing new"} read${n.outline ? ` (${n.outline} outlines from the model)` : ""}.`);
    return tpCtx = ctx;
  })().finally(() => { tpCtxBusy = null; });
  return tpCtxBusy;
}
// the outline of a model seen from above, for one without a footprint: its triangles that face up or down (walls add no area),
// joined with Clipper (clipper-lib 6.4.2, cm); the outer rings of 4 m² or more
let tpClip = null;
async function tpOutlineOf(path, minArea = 4) {
  try {
    const tri = await ask(Forma.geometry.getTriangles({ path }), 20000); if (!tri?.length) return [];
    const C = (tpClip ||= import(window.__tpClipUrl || "https://esm.sh/clipper-lib@6.4.2").then(m => m.default || m)), CL = await C, S = 100, paths = [];
    let zmin = Infinity; for (let i = 2; i < tri.length; i += 3) if (tri[i] < zmin) zmin = tri[i];
    for (let i = 0; i + 8 < tri.length && paths.length < 60000; i += 9) {
      const ux = tri[i + 3] - tri[i], uy = tri[i + 4] - tri[i + 1], vx = tri[i + 6] - tri[i], vy = tri[i + 7] - tri[i + 1], cr = Math.abs(ux * vy - uy * vx);
      if (cr < 0.01) continue;                                   // seen from above it has (almost) no area
      // a large flat face at the lowest level is a ground plate (imported models often have one); roofs cover the buildings anyway
      if (cr / 2 > 25 && tri[i + 2] < zmin + 0.5 && tri[i + 5] < zmin + 0.5 && tri[i + 8] < zmin + 0.5) {
        const uz = tri[i + 5] - tri[i + 2], vz = tri[i + 8] - tri[i + 2], L = Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx);
        if (L && cr / L > 0.8) continue; }
      paths.push([0, 3, 6].map(k => ({ X: Math.round(tri[i + k] * S), Y: Math.round(tri[i + k + 1] * S) })));
    }
    if (!paths.length) return [];
    const c = new CL.Clipper(), out = new CL.Paths();
    c.AddPaths(paths, CL.PolyType.ptSubject, true);
    c.Execute(CL.ClipType.ctUnion, out, CL.PolyFillType.pftNonZero, CL.PolyFillType.pftNonZero);
    return out.filter(r => CL.Clipper.Orientation(r) && Math.abs(CL.Clipper.Area(r)) / (S * S) >= minArea).map(r => CL.JS.Lighten(r, 5)).map(r => r.map(q => [q.X / S, q.Y / S]));
  } catch (e) { tpLog("outline-error", String(e?.message || e)); return []; }
}
// corners and edges to snap to; ex = { w, i } leaves out that corner and its edges, ex = { w } the whole list
function tpTargets(it, ex) {
  const pts = [], segs = [];
  const add = (L, closed, skipI) => {
    L.forEach((q, i) => { if (i !== skipI) pts.push(q); });
    for (let i = 0; i < (closed ? L.length : L.length - 1); i++) { const j = (i + 1) % L.length; if (i !== skipI && j !== skipI) segs.push([L[i], L[j]]); }
  };
  if (tpSnapOn) for (const p of tpCtx?.polys || []) if (tpCtxShown(p)) add(p.pts, p.closed);
  for (const o of tp.items) for (const [w, L, closed] of tpLists(o)) {
    if (o === it && ex && w === ex.w) { if (ex.i == null) continue; add(L, closed, ex.i); } else add(L, closed);
  }
  return { pts, segs };
}
function tpSnapTo(T, p, r) {                             // nearest corner within r, else nearest point on an edge within 0.75 r
  let best = null, bd = r;
  for (const q of T.pts) { const d = Math.hypot(q[0] - p[0], q[1] - p[1]); if (d < bd) { bd = d; best = q; } }
  if (best) return [[best[0], best[1]], "corner"];
  bd = r * 0.75;
  for (const [a, b] of T.segs) { const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy, t = l2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2)) : 0, f = [a[0] + t * dx, a[1] + t * dy], d = Math.hypot(p[0] - f[0], p[1] - f[1]);
    if (d < bd) { bd = d; best = f; } }
  return best ? [best, "edge"] : [p, null];
}

// ---------- contour lines (isohypses): the existing terrain, and the new surface where it changes ----------
let tpCont = null;
const TP_STEPS = [0.25, 0.5, 1, 2, 5, 10];
function tpSlice(ax, ay, az, bx, by, bz, cx, cy, cz, step, out) {
  const lo = Math.min(az, bz, cz), hi = Math.max(az, bz, cz);
  for (let k = Math.ceil(lo / step); k * step < hi; k++) {
    const L = k * step, P = [];
    const cut = (x1, y1, z1, x2, y2, z2) => { if ((z1 < L) !== (z2 < L)) { const t = (L - z1) / (z2 - z1); P.push(x1 + (x2 - x1) * t, y1 + (y2 - y1) * t); } };
    cut(ax, ay, az, bx, by, bz); cut(bx, by, bz, cx, cy, cz); cut(cx, cy, cz, ax, ay, az);
    if (P.length === 4) out.push(P[0], P[1], P[2], P[3], k);
  }
}
function tpStep(zmin, zmax) { return tp.ci > 0 ? Math.max(0.05, +tp.ci) : TP_STEPS.find(s => (zmax - zmin) / s <= 70) || 20; }
let tpCiOwn = false;
function tpCiHtml(cls) {                                  // contour step: the list (Auto, 0.1 … 10 m, Own…) and a box for your own step
  const ci = +tp.ci || 0, own = tpCiOwn || (ci > 0 && !TP_CI.includes(ci)), step = tpCont ? tpCont.step : null;
  return `<select class="${cls}" data-f="ci" title="Contour step">${TP_CI.map(v => `<option value="${v}"${!own && ci === v ? " selected" : ""}>${v ? v + " m" : "Auto" + (step && !ci ? ` (${step} m)` : "")}</option>`).join("")}<option value="own"${own ? " selected" : ""}>Own…</option></select>${own ? `<input type="text" inputmode="decimal" class="ciown" data-f="ciown" value="${ci > 0 ? ci : ""}" placeholder="m" title="Your own contour step in metres (at least 0.05)">` : ""}`;
}
function tpSetCi(v) {                                     // from the list or the own box
  if (v === "own") { tpCiOwn = true; renderTp(); tpPlanBar(); const e = document.querySelector("input.ciown"); if (e) { e.focus(); e.select(); } return; }
  const n = parseFloat(String(v).replace(",", ".")); if (!isFinite(n) || n < 0) return;
  tp.ci = n > 0 ? Math.max(0.05, tpR(n)) : 0; if (TP_CI.includes(+tp.ci)) tpCiOwn = false;
  tpCont = null; tpSave(); renderTp(); tpEnsureCont();
}
const TP_CI = [0, 0.1, 0.25, 0.5, 1, 2, 5, 10];        // contour steps offered; any other step can be typed
// a small step over a whole terrain makes millions of lines: above about 3 million segments only the area of the elements (+150 m) is
// done (rounded to 50 m, so small edits do not start it again); without elements, 500 m round the terrain's middle
function tpContArea(src) {
  const P = tp.items.flatMap(i => i.pts); let x0, y0, x1, y1;
  if (P.length) { x0 = Math.min(...P.map(p => p[0])) - 150; x1 = Math.max(...P.map(p => p[0])) + 150; y0 = Math.min(...P.map(p => p[1])) - 150; y1 = Math.max(...P.map(p => p[1])) + 150; }
  else { const cx = (src.x0 + src.x1) / 2, cy = (src.y0 + src.y1) / 2; x0 = cx - 250; x1 = cx + 250; y0 = cy - 250; y1 = cy + 250; }
  const r = v => Math.round(v / 50) * 50; return [r(x0) - 50, r(y0) - 50, r(x1) + 50, r(y1) + 50];
}
function tpContours(src) {
  const t = src.tri; let zmin = Infinity, zmax = -Infinity;
  for (let i = 2; i < t.length; i += 3) { if (t[i] < zmin) zmin = t[i]; if (t[i] > zmax) zmax = t[i]; }
  const step = tpStep(zmin, zmax);
  let est = 0; for (let i = 0; i < t.length; i += 9) est += (Math.max(t[i + 2], t[i + 5], t[i + 8]) - Math.min(t[i + 2], t[i + 5], t[i + 8])) / step;
  const part = est > 3e6 ? tpContArea(src) : null, key = part ? part.join(",") : "all";   // about 3 million segments: only round the elements
  if (tpCont && tpCont.src === src && tpCont.step === step && tpCont.key === key) return tpCont;
  const out = [];
  for (let i = 0; i < t.length; i += 9) {
    if (part) { const a = Math.min(t[i], t[i + 3], t[i + 6]), b = Math.max(t[i], t[i + 3], t[i + 6]), c = Math.min(t[i + 1], t[i + 4], t[i + 7]), d = Math.max(t[i + 1], t[i + 4], t[i + 7]);
      if (b < part[0] || a > part[2] || d < part[1] || c > part[3]) continue; }
    tpSlice(t[i], t[i + 1], t[i + 2], t[i + 3], t[i + 4], t[i + 5], t[i + 6], t[i + 7], t[i + 8], step, out);
  }
  tpLog("contours", { step, part, segments: out.length / 5 });
  return tpCont = { src, step, key, part, seg: new Float32Array(out), zmin, zmax, newSig: null, newSeg: null };
}
function tpNewContours(r, step) {                         // the designed surface, only in cells that change
  if (tpCont.newSig === r.sig + "|" + step) return tpCont.newSeg;
  const { g, gx0, gy0, nx, ny, Z, Z0, where } = r, id = (i, j) => i * (ny + 1) + j, out = [];
  for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) {
    const c = [id(i, j), id(i + 1, j), id(i + 1, j + 1), id(i, j + 1)];
    if (!c.some(k => where[k] || Math.abs(Z[k] - Z0[k]) > 0.01)) continue;
    const x0 = gx0 + i * g, y0 = gy0 + j * g, x1 = x0 + g, y1 = y0 + g;
    tpSlice(x0, y0, Z[c[0]], x1, y0, Z[c[1]], x1, y1, Z[c[2]], step, out);
    tpSlice(x0, y0, Z[c[0]], x1, y1, Z[c[2]], x0, y1, Z[c[3]], step, out);
  }
  tpCont.newSig = r.sig + "|" + step; return tpCont.newSeg = new Float32Array(out);
}

// ---------- the panel / window ----------
let tpContBusy = false, tpBig = false, tpSnapOn = true, tpShow = { cont: true, newc: true, cf: true, img: false }, tpPen = null, tpPick = null, tpMark = null, tpHover = null, tpDrag = null, tpV = null, tpMouse = null;
// what is selected, in words: "Corner 3", "Zone 1 › point 2", "Whole pad"
function tpPartName(it, w) { const k = w[0], L = tpPartList(it, k), i = L.findIndex(o => o.id === w.slice(2)); return `${{ f: "Zone", s: "Street", l: "Line", x: "Point" }[k]} ${i + 1}`; }
function tpSelName(it) {
  const s = tpSel; if (!s || !it) return ""; const st = tpIsSt(it), n = it.pts.length;
  if (s.t === "pad") return st ? "whole street" : "whole pad";
  if (s.t === "c") return `${st ? "point" : "corner"} ${s.i + 1}`;
  if (s.t === "e") return `${st ? "segment" : "edge"} ${s.i + 1}–${(s.i + 1) % n + 1}`;
  if (s.t === "p") return s.w[0] === "x" ? tpPartName(it, s.w) : `${tpPartName(it, s.w)} › point ${s.i + 1}`;
  if (TP_PARTS[s.t]) return tpPartName(it, s.t + ":" + s.id);
  return "";
}
// the height of what is selected (a point, an edge = its two ends, a part or the whole element = their average) and moving it
function tpSelZ(it) {
  const s = tpSel; if (!s || !it) return null; const n = it.pts.length;
  if (s.t === "c") return +it.z[s.i];
  if (s.t === "e") return (+it.z[s.i] + +it.z[(s.i + 1) % n]) / 2;
  if (s.t === "p") return +(tpZs(it, s.w)?.[s.i]);
  if (s.t === "pad") return tpAvg(it.z);
  const o = tpSelShape(it); return o ? tpAvg(o.z) : null;
}
function tpSelMove(it, d) {
  const s = tpSel; if (!s || !it || !d) return; const n = it.pts.length, up = a => a.map(q => tpR(+q + d));
  if (s.t === "c") it.z[s.i] = tpR(+it.z[s.i] + d);
  else if (s.t === "e") { it.z[s.i] = tpR(+it.z[s.i] + d); const j = (s.i + 1) % n; it.z[j] = tpR(+it.z[j] + d); }
  else if (s.t === "p") { const Z = tpZs(it, s.w); if (Z) Z[s.i] = tpR(+Z[s.i] + d); }
  else if (s.t === "pad") { it.z = up(it.z); if (!tpIsSt(it)) for (const o of [...it.flats, ...it.streets, ...(it.lines || []), ...(it.spots || [])]) o.z = up(o.z); }
  else { const o = tpSelShape(it); if (o) o.z = up(o.z); }
  tpChanged();
}
// the selection at the original terrain: a point, both ends of an edge, every point of a part, all corners of the element
async function tpSelGround(it) {
  const s = tpSel; if (!s || !it) return; const src = await tpSource(), at = (L, Z, i) => { const z = src.T(L[i][0], L[i][1]); if (isFinite(z)) Z[i] = tpR(z); };
  if (s.t === "c") at(it.pts, it.z, s.i);
  else if (s.t === "e") { at(it.pts, it.z, s.i); at(it.pts, it.z, (s.i + 1) % it.pts.length); }
  else if (s.t === "p") { const L = tpList(it, s.w), Z = tpZs(it, s.w); if (L && Z) at(L, Z, s.i); }
  else if (s.t === "pad") it.pts.forEach((_, i) => at(it.pts, it.z, i));
  else { const o = tpSelShape(it); if (o) o.pts.forEach((_, i) => at(o.pts, o.z, i)); }
  tpChanged();
}
function tpSelAnchor(it) {                               // where the height control sits: the point, the edge's middle, the part's middle
  const s = tpSel; if (!s || !it) return null; const n = it.pts.length, mid = P => [P.reduce((a, q) => a + q[0], 0) / P.length, P.reduce((a, q) => a + q[1], 0) / P.length];
  if (s.t === "c") return it.pts[s.i];
  if (s.t === "e") return mid([it.pts[s.i], it.pts[(s.i + 1) % n]]);
  if (s.t === "p") return tpList(it, s.w)?.[s.i];
  if (s.t === "pad") return tpIsSt(it) ? it.pts[Math.floor(n / 2)] : mid(it.pts);
  const o = tpSelShape(it); return o ? mid(o.pts) : null;
}
function tpHctl(g) {                                     // the small height box with arrows next to the selection in the plan
  const host = $("tp_planhost"); if (!host) return;
  let el = $("tp_hctl"); const it = tpItem(tpOpen), z = tpSelZ(it), a = tpSelAnchor(it);
  if (!g || z == null || !a || tpPen || tpDrag?.moved) { if (el) el.style.display = "none"; return; }
  if (!el) { el = document.createElement("div"); el.id = "tp_hctl"; host.appendChild(el);
    el.innerHTML = `<button data-d="-1" title="−1 m">⇊</button><button data-d="-0.1" title="−0.1 m (Shift: −0.01)">▼</button><input type="text" inputmode="decimal" data-f="hz" title="Height (m). Enter to set"><button data-d="0.1" title="+0.1 m (Shift: +0.01)">▲</button><button data-d="1" title="+1 m">⇈</button><button data-g="1" title="From the existing (original) terrain: the point, both ends of an edge, or every point of the part / all corners">⊥</button>`;
    el.addEventListener("mousedown", e => e.stopPropagation());
    el.onclick = e => { if (e.target.closest("button[data-g]")) { tpSelGround(tpItem(tpOpen)); return; } const b = e.target.closest("button[data-d]"); if (!b) return; const it2 = tpItem(tpOpen); let d = +b.dataset.d; if (e.shiftKey && Math.abs(d) < 1) d /= 10; tpSelMove(it2, d); };
    el.onchange = e => { const it2 = tpItem(tpOpen), v = parseFloat(String(e.target.value).replace(",", ".")), cur = tpSelZ(it2); if (isFinite(v) && cur != null) tpSelMove(it2, tpR(v - cur)); };
    el.onkeydown = e => e.stopPropagation(); }
  const q = g.S(a), c = g.c, inp = el.querySelector("input");
  el.style.display = "flex";
  el.style.left = Math.max(4, Math.min(c.offsetLeft + q[0] + 14, c.offsetLeft + g.W - 240)) + "px";
  el.style.top = Math.max(c.offsetTop + 4, Math.min(c.offsetTop + q[1] - 34, c.offsetTop + g.H - 30)) + "px";
  if (document.activeElement !== inp) inp.value = tpR(z).toFixed(2);
}
function tpAvg(z) { return z.length ? z.reduce((s, v) => s + +v, 0) / z.length : 0; }
const tpFmt = v => Math.round(v).toLocaleString("en-GB").replace(/,/g, " ");
let tpExp = new Set(), tpNewOpen = false, tpImg = null, tpImgBusy = false;
const tpCompact = () => !TP_WIN && tpFloat() && !tpBig;   // the panel with a window: the list of elements; editing in the window
function tpVolHtml() {
  const r = tpRes; if (!r) return `<div class="tpvol"><span class="tpinfo">${tp.items.length ? "Working out the volumes…" : ""}</span></div>`;
  const net = r.fill - r.cut;
  return `<div class="tpvol" title="Against the original terrain (kept from the first time it was read), all elements that are on">
    <div class="vcut"><span>Cut · remove</span><b>${tpFmt(r.cut)} m³</b></div>
    <div class="vfill"><span>Fill · add</span><b>${tpFmt(r.fill)} m³</b></div>
    <div class="vnet"><span>${Math.abs(net) < 0.5 ? "Balanced" : net > 0 ? "To bring in" : "To take away"}</span><b>${tpFmt(Math.abs(net))} m³</b></div>
    <div class="varea"><span>Area changed · deepest</span><b>${tpFmt(r.area)} m² · ${tpR(r.most)} m</b></div></div>`;
}
function tpTreeHtml() {
  const vol = id => { const v = tpRes?.vol?.[id]; return v && (v.cut > 0.5 || v.fill > 0.5) ? `<span class="tpv"><i class="c">−${tpFmt(v.cut)}</i> <i class="f">+${tpFmt(v.fill)}</i></span>` : ""; };
  const eye = (on, act, title) => `<button class="icon eye${on ? " on" : ""}" data-act="${act}" title="${title}">${on ? "●" : "○"}</button>`;
  const del = (id, act) => `<button class="icon${tpDel === id ? " danger" : ""}" data-act="${act}" title="${tpDel === id ? "Click again: delete it" : "Delete"}">×</button>`;
  return tp.items.map(it => {
    const st = tpIsSt(it), kids = st ? [] : [...it.flats.map((f, i) => ["f", f, `Zone ${i + 1}`]), ...it.streets.map((s, i) => ["s", s, `Street ${i + 1}`]), ...(it.lines || []).map((l, i) => ["l", l, `Line ${i + 1}`]), ...(it.spots || []).map((q, i) => ["x", q, `Point ${i + 1} · ${(+q.z[0]).toFixed(2)} m`])];
    const open = tpExp.has(it.id) || it.id === tpOpen;
    let h = `<div class="lrow tprow${it.id === tpOpen ? " open" : ""}${it.on === false ? " dim" : ""}" data-id="${it.id}"><span class="chev${open && kids.length ? " down" : ""}${kids.length ? "" : " none"}" data-act="exp">›</span>
      <i class="tpk ${st ? "st" : "pad"}"></i><span class="lname" data-act="open" title="${st ? "Street on its own" : "Pad"}">${tpEsc(it.name)}</span>${vol(it.id)}
      ${eye(it.on !== false, "eye", `Use this ${st ? "street" : "pad"}`)}${del(it.id, "del")}</div>`;
    if (open) for (const [k, o, nm] of kids) h += `<div class="lrow tpkid${o.on === false || it.on === false ? " dim" : ""}${tpSel?.id === o.id && it.id === tpOpen ? " sel" : ""}" data-id="${it.id}" data-kid="${k}:${o.id}">
      <i class="zdot" style="background:${{ f: TP_FLAT, s: TP_ST, l: TP_LN, x: TP_LN }[k]}"></i><span class="lname" data-act="kid">${nm}</span>${eye(o.on !== false, "keye", "Use this part")}${del(o.id, "kdel")}</div>`;
    return h;
  }).join("");
}
function tpNewHtml() {
  if (!tpNewOpen) return "";
  const b = (kind, where, label, title) => `<button data-act="new" data-kind="${kind}" data-where="${where}"${tpBusy || tpPen ? " disabled" : ""} title="${title}">${label}</button>`;
  return `<div class="row inl tpnew"><span class="lbl">Pad</span><div class="chips">${b("pad", "forma", "In Forma view", "Draw the outline in the 3D view")}${b("pad", "plan", "In plan", "Draw the outline in the plan, with snapping and contour lines")}</div></div>
    <div class="row inl tpnew"><span class="lbl">Street</span><div class="chips">${b("road", "forma", "In Forma view", "Click the centre line in the 3D view")}${b("road", "plan", "In plan", "Draw the centre line in the plan, with snapping and contour lines")}</div></div>`;
}
function renderTp() {
  if (!$("tp_list")) return;
  if ($("tp_count")) $("tp_count").textContent = tp.items.length ? String(tp.items.length) : "";
  if (!TP_WIN && tp.items.length && !tpSrc && !tpSrcBusy && !$("page-tools")?.classList.contains("hidden")) tpSource().then(() => tpSchedule()).catch(() => {});   // the original terrain is kept before anything is applied; with no pads, the terrain is not read at all
  for (const b of ["tp_newbtn", "tp_edit"]) if ($(b)) $(b).classList.toggle("on", b === "tp_newbtn" && tpNewOpen);
  if ($("tp_edit")) $("tp_edit").classList.toggle("hidden", !tpFloat());
  if ($("tp_undo")) { $("tp_undo").disabled = !tpUndoS.length; $("tp_redo").disabled = !tpRedoS.length; }
  if ($("tp_newrow")) $("tp_newrow").innerHTML = tpNewHtml();
  const oi = tpItem(tpOpen);
  $("tp_list").innerHTML = tpTreeHtml() + (tpCompact() && oi ? `<div class="tphint"><span>✎ <b>${tpEsc(oi.name)}</b>${tpSel ? " · " + tpSelName(oi) : ""}: edit it in the editor window</span><button class="btn primary" data-act="openEd">Open editor</button></div>` : "");
  const compact = tpCompact(), it = compact ? null : tpItem(tpOpen), body = $("tp_body"), dis = tpBusy || tpPen ? " disabled" : "";
  const st = tpApplied ? (tpApplied === tpSig() ? "in" : "changed") : "draft";
  $("tp_foot").innerHTML = tp.items.length || tpHasOrig ? `<div class="tph tpfh">All elements · earth against the original terrain</div>${tp.items.length ? tpVolHtml() : ""}<div class="row inl"><span class="lbl tpinfo">${tpHasOrig ? `Original terrain kept${tpOrigWhen ? " · " + new Date(tpOrigWhen).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : ""}` : ""}</span>
      <span class="inline"><button class="icon${tpPrevOn ? " on" : ""}" data-act="prev" title="Preview in the 3D view (red cut, blue fill)">◐</button>
      ${tpHasOrig ? `<button class="btn" data-act="reset"${tpBusy ? " disabled" : ""} title="Put the original terrain back in Forma (the elements stay; Apply brings them back)">Reset terrain</button>` : ""}
      ${tp.items.length ? `<button class="btn primary" data-act="apply"${tpBusy || st === "in" || !tpRes ? " disabled" : ""} title="Replace Forma's terrain with the original plus all elements that are on">${tpBusy ? "Working…" : st === "in" ? "Applied" : "Apply to terrain"}</button>` : ""}</span></div>` : "";
  const host = $("tp_planhost"), shown = !compact && (TP_WIN || !!it || !!tpPen); if (host) host.classList.toggle("hidden", !shown);
  if (shown && (TP_WIN || !$("page-tools")?.classList.contains("hidden"))) {
    if (!tpCtx && !tpCtxBusy && tpSnapOn) tpLoadCtx().then(() => tpPlanDraw()).catch(() => {});
    if (!tpCont && !tpContBusy && tpShow.cont) { tpContBusy = true; tpEnsureCont().finally(() => { tpContBusy = false; }); }
  }
  tpPlanBar();
  body.classList.toggle("hidden", !it);
  if (!it) return;
  const num = (f, v, title, extra = "") => `<input type="number" class="num" data-f="${f}"${extra} value="${tpR(v)}" step="0.1" title="${tpEsc(title)}">`;
  const sel = tpSel, n = it.pts.length;
  const isSt = tpIsSt(it);
  const ptRow = (lbl, w, i) => `<div class="row inl"><span class="lbl">${lbl} ${i + 1}</span><span class="inline">${num("pz", tpZs(it, w)[i], "Height of this point (m, as in Forma)")}<span class="unit">m</span><button class="icon" data-act="pGround" title="Height from the original terrain under this point${tpSrc && isFinite(tpSrc.T(...tpList(it, w)[i])) ? ": " + tpSrc.T(...tpList(it, w)[i]).toFixed(2) + " m" : ""}">⊥</button></span></div>`;
  const flatRow = f => `<div class="row inl"><span class="lbl"><i class="zdot" style="background:${TP_FLAT}"></i>Zone</span><span class="inline"><span class="unit">avg</span>${num("fz", tpAvg(f.z), "Average height: changing it moves every point up or down by the same amount")}<span class="unit">m</span><button class="icon" data-act="partGround" title="From ground: every point at the original terrain under it">⊥</button><button class="icon" data-act="fLevel" title="Level: every point at the average">═</button><button class="icon" data-act="fDel" title="Delete this flat zone">×</button></span></div>`;
  const stRow = s => `<div class="row inl"><span class="lbl"><i class="zdot" style="background:${TP_ST}"></i>Street</span><span class="inline"><span class="unit">w</span>${num("sw", s.w, "Width: level across", ' min="1"')}<span class="unit">r</span>${num("sr", s.r || 0, "Radius of the bends (smaller where segments are short)", ' min="0" step="1"')}<button class="icon" data-act="partGround" title="From ground: every point at the original terrain under it">⊥</button><button class="icon" data-act="sEven" title="Even: heights between the ends change evenly">⟋</button><button class="icon" data-act="sFlip" title="Reverse the heights">⇄</button><button class="icon" data-act="sDel" title="Delete this street">×</button></span></div>`;
  const lnRow = l => `<div class="row inl"><span class="lbl"><i class="zdot" style="background:${TP_LN}"></i>Line</span><span class="inline"><span class="unit">avg</span>${num("lz", tpAvg(l.z), "Average height: changing it moves every point up or down by the same amount")}<span class="unit">m</span><button class="icon" data-act="partGround" title="From ground: every point at the original terrain under it">⊥</button><button class="icon" data-act="lEven" title="Even: heights between the ends change evenly">⟋</button><button class="icon" data-act="lFlip" title="Reverse the heights">⇄</button><button class="icon" data-act="lDel" title="Delete this line">×</button></span></div>`;
  let selRow = "";
  if (sel?.t === "pad") selRow = `<div class="row inl"><span class="lbl"><i class="zdot" style="background:${isSt ? TP_ST : TP_COL}"></i>${isSt ? "Street" : "Pad"} · average</span><span class="inline">${num("avg", tpAvg(it.z), isSt ? "Average height of the street: changing it moves every point up or down by the same amount" : "Average height of the pad corners: changing it moves the whole pad (corners, flat zones, streets) up or down by the same amount")}<span class="unit">m</span></span></div>`;
  else if (sel?.t === "c" && sel.i < n) selRow = ptRow(isSt ? "Point" : "Corner", "b", sel.i);
  else if (sel?.t === "e" && sel.i < n) { const j = (sel.i + 1) % n;
    selRow = `<div class="row inl"><span class="lbl">${isSt ? "Segment" : "Edge"} ${sel.i + 1}–${j + 1}</span><span class="inline">${num("ez0", it.z[sel.i], "Height at its start")}<span class="unit">→</span>${num("ez1", it.z[j], "Height at its end")}<span class="unit">m</span><button class="icon" data-act="eGround" title="Both ends at the original terrain under them">⊥</button><button class="icon" data-act="level" title="Make it level (both ends at their average)">═</button></span></div>`; }
  else if (sel?.t === "p" && tpList(it, sel.w)?.length > sel.i) { const sh = tpShape(it, sel.w), k = sel.w[0];
    selRow = k === "x" ? ptRow("Point", sel.w, 0).replace("Point 1", `<i class="zdot" style="background:${TP_LN}"></i>Point`).replace("</span></div>", `<button class="icon" data-act="xDel" title="Delete this point">×</button></span></div>`)
      : ptRow("Point", sel.w, sel.i) + (k === "f" ? flatRow(sh) : k === "l" ? lnRow(sh) : stRow(sh)); }
  else if (sel?.t === "l") { const l = (it.lines || []).find(q => q.id === sel.id); if (l) selRow = lnRow(l); }
  else if (sel?.t === "f") { const f = it.flats.find(q => q.id === sel.id); if (f) selRow = flatRow(f); }
  else if (sel?.t === "s") { const s = it.streets.find(q => q.id === sel.id); if (s) selRow = stRow(s); }
  // the editor in sections: the element, what is selected in the plan, the element's general settings, parts to add, settings for all
  const sec = (title, inner, cls = "") => `<div class="tpsec ${cls}"><div class="tph">${title}</div>${inner}</div>`;
  const selName = tpSelName(it);
  body.innerHTML = `<div class="tptitle"><i class="tpk ${isSt ? "st" : "pad"}"></i><b>${tpEsc(it.name)}</b><span class="tpkind">${isSt ? "street on its own" : "pad"} · editing</span></div>`
    + sec(selName ? `Selected in the plan · ${selName}` : "Selected in the plan", selRow || `<div class="row inl"><span class="lbl tpinfo">Nothing selected. Click ${isSt ? "a point or a segment" : "a corner, an edge, a part, or inside the pad"} in the plan.</span></div>`, "tpselsec" + (selRow ? " on" : ""))
    + (isSt ? sec("Street · general", `
    <div class="row inl"><input class="txt" data-f="name" value="${tpEsc(it.name)}" title="Name"><button class="icon" data-act="penPad"${dis} title="Draw the street again in the plan, with snapping (heights from the ground)">✎</button></div>
    <div class="row inl"><span class="lbl">Width</span><span class="inline">${num("iw", it.w, "Width: level across the street", ' min="1"')}<span class="unit">m</span></span></div>
    <div class="row inl"><span class="lbl">Radius</span><span class="inline">${num("ir", it.r, "Radius of the bends (smaller where segments are short); 0 = sharp", ' min="0" step="1"')}<span class="unit">m</span></span></div>
    <div class="row inl"><span class="lbl">Fall-off</span><span class="inline">${num("ifall", it.fall, "Distance from the street's edge over which it blends into the existing ground", ' min="0" step="1"')}<span class="unit">m</span></span></div>
    <div class="row inl"><span class="lbl">All heights</span><div class="chips"><button data-act="ground" title="Every point at the original ground under it">From ground</button><button data-act="even" title="Points between the ends change evenly">Even</button><button data-act="levelAll" title="Every point at the average height">Level all</button><button data-act="flip" title="Reverse the heights">Reverse</button></div></div>`)
    : sec("Pad · general", `
    <div class="row inl"><input class="txt" data-f="name" value="${tpEsc(it.name)}" title="Name">${TP_WIN ? "" : `<button class="btn" data-act="redraw"${dis} title="Draw the pad again in the 3D view (heights from the ground)">Redraw</button>`}<button class="icon" data-act="penPad"${dis} title="Draw the pad again in the plan, with snapping (heights from the ground)">✎</button></div>
    <div class="row inl"><span class="lbl">All corners</span><div class="chips"><button data-act="ground" title="Every corner at the original ground under it">From ground</button><button data-act="levelAll" title="Every corner at the average height: one flat pad">Level all</button></div></div>`)
    + sec("Add to the pad", `
    <div class="row inl"><span class="lbl">Point</span><div class="chips"><button data-act="xPen"${dis} title="Click points in the plan (snaps); each gets the height there, then type your own">✎ Add</button></div></div>
    <div class="row inl"><span class="lbl">Line</span><div class="chips"><button data-act="lPen"${dis} title="Draw a line in the plan (snaps): the ground follows its heights along it (no width); heights per point">✎ Draw</button></div></div>
    <div class="row inl"><span class="lbl">Zone</span><div class="chips"><button data-act="fPen"${dis} title="Draw an area in the plan (snaps); it gets one height (flat), each point can then get its own">✎ Draw</button><button data-act="fBld"${dis} class="${tpPick === "flat" ? "on" : ""}" title="Click buildings in the plan: each becomes a flat zone">From building</button>${TP_WIN ? "" : `<button data-act="fAdd"${dis} title="Draw a flat area in the 3D view">3D</button>`}</div></div>
    <div class="row inl"><span class="lbl">Street</span><div class="chips"><button data-act="sPen"${dis} title="Draw a street's centre line in the plan (snaps); heights per point, even between">✎ Draw</button>${TP_WIN ? "" : `<button data-act="sAdd"${dis} title="Draw the centre line in the 3D view">3D</button>`}</div></div>`))
    + `<div class="tpsec"><div class="row disclosure tph" data-act="opts"><span>Settings · all elements</span><span class="chev${tpOpts ? " open" : ""}">›</span></div>
    <div class="${tpOpts ? "" : "hidden"}">
      <div class="row inl"><span class="lbl">Slope to the old ground</span><span class="inline">${num("slope", tp.slope, "Angle of the cut and fill slopes outside the pads (all pads)", ' min="5" max="80" step="1"')}<span class="unit">°</span></span></div>
      <div class="row inl"><span class="lbl">Contour step</span><span class="inline tpci">${tpCiHtml("sel")}</span></div>
      <div class="row inl"><span class="lbl">Original terrain</span><span class="inline"><button class="btn" data-act="forget"${tpBusy ? " disabled" : ""} title="Take the terrain as it is in Forma now as the original (forget the kept one)">Use current</button></span></div>
    </div></div>`;
}
function tpPlanBar() {
  const bar = $("tp_pbar"); if (!bar) return;
  const pen = tpPen ? `<div class="tppen">${{ pad: "New pad", redo: "Outline", flat: "Zone", street: "Street", road: "New street", line: "Line", spot: "Points" }[tpPen.kind]}: ${tpPen.pts.length} · <button class="icon" data-act="penOk" title="Finish (Enter, or double-click)">✓</button><button class="icon" data-act="penNo" title="Cancel (Esc)">×</button></div>`
    : tpPick ? `<div class="tppen">Click buildings · <button class="icon" data-act="pickNo" title="Done (Esc)">✓</button></div>` : "";
  const step = tpCont ? tpCont.step : null;
  bar.innerHTML = `${pen}<div class="tpptools">
    <button class="chip${tpShow.cont ? " on" : ""}" data-act="vCont" title="Contour lines of the existing terrain (thicker every fifth line)">Contours</button>
    ${tpCiHtml("chipsel")}
    <button class="chip${tpShow.newc ? " on" : ""}" data-act="vNew" title="Contour lines of the new surface where it changes">New</button>
    <button class="chip${tpShow.cf ? " on" : ""}" data-act="vCf" title="Cut (red) and fill (blue)">Cut/fill</button>
    <button class="chip${tpShow.img ? " on" : ""}" data-act="vImg" title="The GIS tab's pictures that are on the terrain (orthophoto, maps), under the plan">${tpImgBusy ? "Image…" : "Image"}</button>${tpShow.img ? `<button class="icon" data-act="pImg" title="Take the picture again for this view">↻</button>` : ""}
    <button class="chip${tpSnapOn ? " on" : ""}" data-act="vSnap" title="Snap to buildings, site limits, roads and the elements">Snap</button>
    <button class="chip${tpLayersOpen ? " on" : ""}" data-act="vLay" title="Forma elements shown in the plan (and snapped to)">Layers</button>
    <button class="icon" data-act="pCtx" title="Read the Forma elements that are on again">⟳</button>
    <button class="icon" data-act="pFit" title="Fit">⌖</button>
    ${tpLayersOpen ? `<div class="tplay">${TP_CTX.map(([, k, l]) => `<button class="chip${tpCtxOn[k] ? " on" : ""}" data-act="lay" data-k="${k}" title="${l}: show in the plan and snap to${k === "building" || k === "generic" ? "; can be picked for zones" : ""}">${l}${tpCtxOn[k] && tpCtx?.loaded.has(k) ? ` ${tpCtx.polys.filter(p => p.kind === k).length}` : ""}</button>`).join("")}</div>` : ""}
    ${TP_WIN || tpFloat() ? "" : `<button class="icon" data-act="pBig" title="${tpBig ? "Smaller plan" : "Bigger plan"}">⤢</button>`}</div>`;
}

// ---------- the plan ----------
function tpPlanGeo() {
  const c = $("tp_plan"); if (!c || c.offsetParent === null) return null;
  const W = c.clientWidth || 400, Hh = TP_WIN ? Math.max(300, c.clientHeight || 600) : tpBig ? 460 : 260;
  if (!tpV) tpV = tpFitView(W, Hh);
  const v = tpV;
  return { c, W, H: Hh, k: v.k, v, S: p => [W / 2 + (p[0] - v.cx) * v.k, Hh / 2 - (p[1] - v.cy) * v.k], W2: q => [v.cx + (q[0] - W / 2) / v.k, v.cy - (q[1] - Hh / 2) / v.k] };
}
function tpFitView(W, H) {
  const it = tpItem(tpOpen); let all = it ? it.pts : tp.items.flatMap(i => i.pts);
  if (!all.length && tpCtx?.polys.length) all = tpCtx.polys.filter(p => p.kind === "building" || p.kind === "generic").flatMap(p => p.pts);
  if (!all.length && tpSrc) { const cx = (tpSrc.x0 + tpSrc.x1) / 2, cy = (tpSrc.y0 + tpSrc.y1) / 2, h = Math.min(250, (tpSrc.x1 - tpSrc.x0) / 2); all = [[cx - h, cy - h], [cx + h, cy + h]]; }
  if (!all.length) return { cx: 0, cy: 0, k: 2 };
  const xs = all.map(p => p[0]), ys = all.map(p => p[1]), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const k = Math.min((W - 60) / Math.max(x1 - x0, 1), (H - 80) / Math.max(y1 - y0, 1));
  return { cx: (x0 + x1) / 2, cy: (y0 + y1) / 2 + 12 / k, k };
}
let tpDrawQ = false;
function tpPlanDraw() { if (tpDrawQ) return; tpDrawQ = true; requestAnimationFrame(() => { tpDrawQ = false; tpPlanPaint(); }); }
function tpPlanPaint() {
  const g = tpPlanGeo(); if (!g) return;
  const { c, W, H: Hh, S, k } = g, dpr = window.devicePixelRatio || 1;
  if (c.width !== Math.round(W * dpr) || c.height !== Math.round(Hh * dpr)) { c.width = Math.round(W * dpr); c.height = Math.round(Hh * dpr); }
  if (!TP_WIN) c.style.height = Hh + "px";
  const x = c.getContext("2d"); x.setTransform(dpr, 0, 0, dpr, 0, 0); x.clearRect(0, 0, W, Hh);
  const [vx0, vy1] = g.W2([0, 0]), [vx1, vy0] = g.W2([W, Hh]);
  const inView = (ax, ay, bx, by) => !(Math.max(ax, bx) < vx0 || Math.min(ax, bx) > vx1 || Math.max(ay, by) < vy0 || Math.min(ay, by) > vy1);
  const path = (pts, closed = true) => { x.beginPath(); pts.forEach((p, i) => { const q = S(p); i ? x.lineTo(q[0], q[1]) : x.moveTo(q[0], q[1]); }); if (closed) x.closePath(); };
  // the picture of the Forma view, under everything
  if (tpShow.img && tpImg?.im?.complete && tpImg.im.naturalWidth) { const a = S([tpImg.b.x0, tpImg.b.y1]), b2 = S([tpImg.b.x1, tpImg.b.y0]); x.globalAlpha = 0.9; x.drawImage(tpImg.im, a[0], a[1], b2[0] - a[0], b2[1] - a[1]); x.globalAlpha = 1; }
  // cut and fill
  const r = tpRes;
  if (r && tpShow.cf) { const cs = Math.max(1, r.g * k);
    for (let i = 0; i <= r.nx; i++) for (let j = 0; j <= r.ny; j++) { const kk = i * (r.ny + 1) + j, d = r.Z[kk] - r.Z0[kk]; if (Math.abs(d) < 0.02 && !r.where[kk]) continue;
      const q = S([r.gx0 + i * r.g, r.gy0 + j * r.g]); if (q[0] < -cs || q[1] < -cs || q[0] > W + cs || q[1] > Hh + cs) continue;
      const [cr, cg, cb] = tpColour(d, r.where[kk]); x.fillStyle = `rgba(${cr},${cg},${cb},${tpShow.img && tpImg ? .55 : .85})`; x.fillRect(q[0] - cs / 2, q[1] - cs / 2, cs + 0.5, cs + 0.5); } }
  // what is around
  const sty = { road: [null, "#aeaeb2", []], veg: ["rgba(76,175,80,.30)", "rgba(46,125,50,.55)", []], generic: ["rgba(190,200,215,.75)", "#7f8a99", []], building: ["rgba(209,209,214,.85)", "#8e8e93", []], site: [null, "#2fb36d", [5, 3]] };
  for (const kind of ["road", "veg", "generic", "building", "site"]) for (const p of tpCtx?.polys || []) {
    if (p.kind !== kind || tpCtxOn[kind] === false) continue;
    let ax = Infinity, ay = Infinity, bx = -Infinity, by = -Infinity; for (const q of p.pts) { ax = Math.min(ax, q[0]); bx = Math.max(bx, q[0]); ay = Math.min(ay, q[1]); by = Math.max(by, q[1]); }
    if (!inView(ax, ay, bx, by)) continue;
    const [f, st, dash] = sty[kind]; path(p.pts, p.closed);
    if (f && p.closed) { x.fillStyle = tpPick === "flat" && tpHover?.t === "bld" && tpHover.p === p ? "rgba(125,60,255,.35)" : f; x.fill(); }
    x.strokeStyle = st; x.lineWidth = 1; x.setLineDash(dash); x.stroke(); x.setLineDash([]);
  }
  // contours: existing (grey, thicker every fifth), new (brown) where the surface changes
  if (tpCont && tpShow.cont) {
    const s = tpCont.seg, minor = new Path2D(), major = new Path2D(), labels = [];
    const thin = tpCont.step * k < 1;                     // closer than a pixel: only every fifth line
    for (let i = 0; i < s.length; i += 5) {
      if (!inView(s[i], s[i + 1], s[i + 2], s[i + 3])) continue;
      const isMaj = s[i + 4] % 5 === 0; if (thin && !isMaj) continue;
      const a = S([s[i], s[i + 1]]), b = S([s[i + 2], s[i + 3]]), P = isMaj ? major : minor; P.moveTo(a[0], a[1]); P.lineTo(b[0], b[1]);
      if (isMaj && labels.length < 400 && (i / 5) % 23 === 0) labels.push([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, s[i + 4] * tpCont.step]);
    }
    x.strokeStyle = "rgba(110,100,85,.45)"; x.lineWidth = 0.6; x.stroke(minor);
    x.strokeStyle = "rgba(90,80,65,.75)"; x.lineWidth = 1.1; x.stroke(major);
    x.font = "9px -apple-system, system-ui, sans-serif"; x.textAlign = "center"; x.fillStyle = "rgba(90,80,65,.9)";
    const placed = []; for (const [lx, ly, z] of labels) { if (placed.some(([px, py]) => Math.abs(px - lx) < 60 && Math.abs(py - ly) < 20)) continue; placed.push([lx, ly]); x.fillText(String(tpR(z)), lx, ly - 2); }
  }
  if (r && tpCont && tpShow.newc) {
    const s = tpNewContours(r, tpCont.step), P = new Path2D(), Pm = new Path2D();
    const thinN = tpCont.step * k < 1;                    // the same rule as for the existing terrain
    for (let i = 0; i < s.length; i += 5) { if (!inView(s[i], s[i + 1], s[i + 2], s[i + 3])) continue; if (thinN && s[i + 4] % 5 !== 0) continue; const a = S([s[i], s[i + 1]]), b = S([s[i + 2], s[i + 3]]), Q = s[i + 4] % 5 === 0 ? Pm : P; Q.moveTo(a[0], a[1]); Q.lineTo(b[0], b[1]); }
    x.strokeStyle = "rgba(160,70,0,.8)"; x.lineWidth = 0.8; x.stroke(P); x.lineWidth = 1.6; x.stroke(Pm);
  }
  // the pads
  const it = tpItem(tpOpen), sel = tpSel, hv = tpHover;
  const xyz = D => D.map(q => [q[0], q[1]]);
  // a street drawn with its rounded bends: fall-off band, width, centre line
  const street = (s, w, selected, full) => {
    const D = xyz(tpDenseOf(s)), half = (+s.w || 6) / 2;
    if (full && +s.fall > 0) { path(D, false); x.strokeStyle = "rgba(47,111,255,.08)"; x.lineWidth = Math.max(2, (2 * half + 2 * s.fall) * k); x.lineCap = x.lineJoin = "round"; x.stroke(); }
    path(D, false); x.strokeStyle = full ? "rgba(47,111,255,.28)" : "rgba(47,111,255,.18)"; x.lineWidth = Math.max(2, 2 * half * k); x.lineCap = x.lineJoin = "round"; x.stroke(); x.lineCap = "butt"; x.lineJoin = "miter";
    path(D, false); x.strokeStyle = TP_ST; x.lineWidth = selected ? 3 : 1.5; x.stroke();
    if (+s.r > 0) { path(s.pts, false); x.strokeStyle = "rgba(47,111,255,.35)"; x.lineWidth = 0.8; x.setLineDash([3, 3]); x.stroke(); x.setLineDash([]); }   // the drawn points' line
  };
  for (const o of tp.items) if (o !== it && o.on !== false) {
    if (tpIsSt(o)) street(o, "b", false, false); else { path(o.pts); x.strokeStyle = "rgba(138,90,43,.5)"; x.lineWidth = 1.5; x.stroke(); } }
  x.font = "600 10px -apple-system, system-ui, sans-serif"; x.textAlign = "center";
  const label = (p, t, col) => { const q = S(p); x.lineWidth = 3; x.strokeStyle = "rgba(255,255,255,.9)"; x.strokeText(t, q[0], q[1] - 7); x.fillStyle = col; x.fillText(t, q[0], q[1] - 7); };
  const dot = (p, col, big) => { const q = S(p); x.beginPath(); x.arc(q[0], q[1], big ? 5 : 3.5, 0, 7); x.fillStyle = col; x.fill(); if (big) { x.strokeStyle = "#fff"; x.lineWidth = 1.5; x.stroke(); } };
  const hot = (w, t, i) => hv && hv.w === w && hv.t === t && hv.i === i;
  const selP = (w, i) => sel?.t === "p" && sel.w === w && sel.i === i;
  const hiEdge = (L, i, closed, col) => { const a = S(L[i]), b = S(L[(i + 1) % L.length]); x.beginPath(); x.moveTo(a[0], a[1]); x.lineTo(b[0], b[1]); x.strokeStyle = col; x.lineWidth = 4; x.stroke(); };
  if (it && tpIsSt(it)) {
    street(it, "b", false, true);
    for (let i = 0; i + 1 < it.pts.length; i++) if (sel?.t === "e" && sel.i === i || hot("b", "e", i)) hiEdge(it.pts, i, false, TP_ST);
    it.pts.forEach((p, i) => { dot(p, TP_ST, sel?.t === "c" && sel.i === i || hot("b", "c", i)); label(p, tpR(it.z[i]).toFixed(1), TP_ST); });
  } else if (it) {
    const n = it.pts.length;
    for (const f of it.flats) { const w = "f:" + f.id; path(f.pts); x.fillStyle = "rgba(125,60,255,.08)"; x.fill();
      x.strokeStyle = TP_FLAT; x.lineWidth = sel?.t === "f" && sel.id === f.id || sel?.t === "p" && sel.w === w ? 3 : 1.5; x.stroke();
      f.pts.forEach((p, i) => { if (hot(w, "e", i)) hiEdge(f.pts, i, true, TP_FLAT); }); }
    for (const s of it.streets) { const w = "s:" + s.id; street(s, w, sel?.t === "s" && sel.id === s.id || sel?.t === "p" && sel.w === w, false);
      for (let i = 0; i + 1 < s.pts.length; i++) if (hot(w, "e", i)) hiEdge(s.pts, i, false, TP_ST); }
    for (let i = 0; i < n; i++) { const a = S(it.pts[i]), b = S(it.pts[(i + 1) % n]); x.beginPath(); x.moveTo(a[0], a[1]); x.lineTo(b[0], b[1]);
      x.strokeStyle = TP_COL; x.lineWidth = sel?.t === "e" && sel.i === i || hot("b", "e", i) ? 4 : 2; x.stroke(); }
    // every point with its height
    for (const f of it.flats) f.pts.forEach((p, i) => { const w = "f:" + f.id; dot(p, TP_FLAT, hot(w, "c", i) || selP(w, i)); label(p, (+f.z[i]).toFixed(1), TP_FLAT); });
    for (const s of it.streets) s.pts.forEach((p, i) => { const w = "s:" + s.id; dot(p, TP_ST, hot(w, "c", i) || selP(w, i)); label(p, (+s.z[i]).toFixed(1), TP_ST); });
    for (const l of it.lines || []) { const w = "l:" + l.id; path(l.pts, false); x.strokeStyle = TP_LN; x.lineWidth = sel?.t === "l" && sel.id === l.id || sel?.t === "p" && sel.w === w ? 3 : 1.8; x.setLineDash(l.on === false ? [4, 4] : []); x.stroke(); x.setLineDash([]);
      for (let i = 0; i + 1 < l.pts.length; i++) if (hot(w, "e", i)) hiEdge(l.pts, i, false, TP_LN);
      l.pts.forEach((p, i) => { dot(p, TP_LN, hot(w, "c", i) || selP(w, i)); label(p, (+l.z[i]).toFixed(2), TP_LN); }); }
    for (const q of it.spots || []) { const w = "x:" + q.id, p = q.pts[0], s2 = S(p);
      x.beginPath(); x.moveTo(s2[0] - 5, s2[1]); x.lineTo(s2[0] + 5, s2[1]); x.moveTo(s2[0], s2[1] - 5); x.lineTo(s2[0], s2[1] + 5); x.strokeStyle = TP_LN; x.lineWidth = 1.5; x.stroke();
      dot(p, TP_LN, hot(w, "c", 0) || selP(w, 0)); label(p, (+q.z[0]).toFixed(2), TP_LN); }
    it.pts.forEach((p, i) => { dot(p, "#1c1c1e", sel?.t === "c" && sel.i === i || hot("b", "c", i)); label(p, tpR(it.z[i]).toFixed(1), "#1c1c1e"); });
  }
  // what is selected: an orange halo, and its name in the corner of the plan
  if (it && sel) {
    const HL = "rgba(255,149,0,.9)", halo = (pts, closed) => { path(pts, closed); x.strokeStyle = "rgba(255,149,0,.35)"; x.lineWidth = 9; x.lineJoin = x.lineCap = "round"; x.stroke(); path(pts, closed); x.strokeStyle = HL; x.lineWidth = 2.5; x.stroke(); x.lineJoin = "miter"; x.lineCap = "butt"; };
    const ring = p => { const q = S(p); x.beginPath(); x.arc(q[0], q[1], 9, 0, 7); x.fillStyle = "rgba(255,149,0,.25)"; x.fill(); x.lineWidth = 2.5; x.strokeStyle = HL; x.stroke(); };
    const L = it.pts, n = L.length, st = tpIsSt(it);
    if (sel.t === "pad") { if (st) halo(xyz(tpDenseOf(it)), false); else { path(L); x.fillStyle = "rgba(255,149,0,.10)"; x.fill(); halo(L, true); } }
    else if (sel.t === "c" && L[sel.i]) ring(L[sel.i]);
    else if (sel.t === "e" && L[sel.i]) halo([L[sel.i], L[(sel.i + 1) % n]], false);
    else if (sel.t === "p") { const P = tpList(it, sel.w); if (P?.[sel.i]) { if (sel.w[0] !== "x") halo(sel.w[0] === "s" ? xyz(tpDenseOf(tpShape(it, sel.w))) : P, sel.w[0] === "f"); ring(P[sel.i]); } }
    else if (TP_PARTS[sel.t]) { const o = tpPartList(it, sel.t).find(q => q.id === sel.id); if (o) halo(sel.t === "s" ? xyz(tpDenseOf(o)) : o.pts, sel.t === "f"); }
    const tag = `${it.name} › ${tpSelName(it)}`; x.font = "600 11px -apple-system, system-ui, sans-serif"; x.textAlign = "left";
    const tw = x.measureText(tag).width; x.fillStyle = "rgba(255,149,0,.95)"; x.beginPath(); x.roundRect ? x.roundRect(10, 10, tw + 16, 20, 10) : x.rect(10, 10, tw + 16, 20); x.fill();
    x.fillStyle = "#fff"; x.fillText(tag, 18, 24);
  } else if (it) { const tag = `${it.name}`; x.font = "600 11px -apple-system, system-ui, sans-serif"; x.textAlign = "left"; const tw = x.measureText(tag).width;
    x.fillStyle = "rgba(28,28,30,.7)"; x.beginPath(); x.roundRect ? x.roundRect(10, 10, tw + 16, 20, 10) : x.rect(10, 10, tw + 16, 20); x.fill(); x.fillStyle = "#fff"; x.fillText(tag, 18, 24); }
  if (tpPen) {
    const col = tpPen.kind === "flat" ? TP_FLAT : tpPen.kind === "line" || tpPen.kind === "spot" ? TP_LN : tpPen.kind === "street" || tpPen.kind === "road" || tpPen.kind === "redo" && tpIsSt(tpItem(tpOpen)) ? TP_ST : TP_COL, pts = tpPen.hover ? [...tpPen.pts, tpPen.hover] : tpPen.pts;
    if (pts.length > 1) { path(pts, false); x.strokeStyle = col; x.lineWidth = 2; x.setLineDash([6, 3]); x.stroke(); x.setLineDash([]); }
    tpPen.pts.forEach(p => dot(p, col, false));
  }
  if (tpMark) { const q = S(tpMark[0]); x.strokeStyle = "#ff2d55"; x.lineWidth = 1.5; x.beginPath();
    if (tpMark[1] === "corner") x.rect(q[0] - 5, q[1] - 5, 10, 10); else { x.moveTo(q[0] - 5, q[1] - 5); x.lineTo(q[0] + 5, q[1] + 5); x.moveTo(q[0] + 5, q[1] - 5); x.lineTo(q[0] - 5, q[1] + 5); }
    x.stroke(); }
  tpHctl(g);
  // scale bar
  const m = [1, 2, 5, 10, 20, 50, 100, 200, 500].find(v => v * k >= 60) || 1000; x.fillStyle = "#1c1c1e"; x.fillRect(12, Hh - 14, m * k, 3); x.textAlign = "left"; x.font = "10px -apple-system, system-ui, sans-serif"; x.fillText(m + " m", 12, Hh - 18);
  tpReadout();
}
function tpReadout() {
  const e = $("tp_read"); if (!e) return;
  if (!tpMouse || !tpSrc) { e.textContent = ""; return; }
  const z0 = tpSrc.T(tpMouse[0], tpMouse[1]), z1 = tpSurf(tpMouse[0], tpMouse[1]);
  e.textContent = isFinite(z0) ? `ground ${z0.toFixed(2)}${z1 != null && Math.abs(z1 - z0) > 0.01 ? ` → ${z1.toFixed(2)} (${z1 > z0 ? "+" : ""}${(z1 - z0).toFixed(2)})` : ""}` : "";
}
function tpHit(ev) {                                      // corner, edge (of the pad, a flat or a street), inside a flat, a building (pick)
  const it = tpItem(tpOpen), g = tpPlanGeo(); if (!g) return null;
  const rc = g.c.getBoundingClientRect(), mp = [ev.clientX - rc.left, ev.clientY - rc.top], wp = g.W2(mp);
  if (tpPick === "flat") { const p = (tpCtx?.polys || []).find(q => (q.kind === "building" || q.kind === "generic") && tpCtxShown(q) && q.closed && tpIn(q.pts, wp[0], wp[1])); return p ? { t: "bld", p } : null; }
  if (!it) { const inItem = o => tpIsSt(o) ? tpDenseAt(tpDenseOf(o), wp)[0] <= (+o.w || 7) / 2 : tpIn(o.pts, wp[0], wp[1]);
    const o = [...tp.items].reverse().find(q => q.on !== false && inItem(q)); return o ? { t: "other", id: o.id } : null; }
  const lists = tpLists(it);
  let best = null, bd = 7;
  for (const [w, L] of lists) L.forEach((p, i) => { const q = g.S(p), d = Math.hypot(q[0] - mp[0], q[1] - mp[1]); if (d < bd) { bd = d; best = { w, t: "c", i }; } });
  if (best) return best;
  bd = 6;
  for (const [w, L, closed] of lists) for (let i = 0; i < (closed ? L.length : L.length - 1); i++) { const [d] = tpSegD(mp, g.S(L[i]), g.S(L[(i + 1) % L.length])); if (d < bd) { bd = d; best = { w, t: "e", i, at: wp }; } }
  if (best) return best;
  const f = [...it.flats].reverse().find(q => tpIn(q.pts, wp[0], wp[1]));
  if (f) return { w: "f:" + f.id, t: "in" };
  const inItem = o => tpIsSt(o) ? tpDenseAt(tpDenseOf(o), wp)[0] <= (+o.w || 7) / 2 : tpIn(o.pts, wp[0], wp[1]);
  if (inItem(it)) return { w: "b", t: "pad" };          // inside the pad (or on the street): the whole element, its average height
  const o = [...tp.items].reverse().find(q => q !== it && q.on !== false && inItem(q));
  return o ? { t: "other", id: o.id } : null;
}
function tpSelFromHit(h) {
  if (!h) return null;
  if (h.t === "pad") return { t: "pad" };
  if (h.w === "b") return { t: h.t === "c" ? "c" : "e", i: h.i };
  if (h.t === "c") return { t: "p", w: h.w, i: h.i };   // a point of a flat zone or a street: its own height
  return tpSelOf(h.w);
}
function tpPenStart(kind) { tpPen = { kind, pts: [], hover: null }; tpPick = null; tpMark = null; renderTp(); tpPlanDraw();
  tpSay("Plan: click the points (they snap). Double-click or Enter ends, Backspace takes the last back, Esc cancels."); }
async function tpPenEnd(ok) {
  const pen = tpPen; tpPen = null; tpMark = null; const it = tpItem(tpOpen);
  if (ok && pen) {
    const pts = tpClean(pen.pts);
    if (pen.kind === "spot") { tpSay("Plan: points added."); renderTp(); tpPlanDraw(); return; }
    const open = pen.kind === "street" || pen.kind === "road" || pen.kind === "line" || pen.kind === "redo" && tpIsSt(it);
    if (open ? pts.length > 1 : pts.length > 2) {
      if (pen.kind === "pad") { await tpNew(pts); tpV = null; tpSay("Plan: pad drawn."); return; }
      if (pen.kind === "road") { await tpNewStreet(pts); tpV = null; tpSay("Plan: street drawn."); return; }
      if (pen.kind === "redo" && it) { if (!tpIsSt(it) && tpArea(pts) < 0) pts.reverse(); it.pts = pts; it.z = []; for (const p of pts) it.z.push(await tpGround(p[0], p[1])); tpSel = null; tpChanged(); tpSay("Plan: pad outline drawn."); return; }
      if (pen.kind === "flat" && it) { await tpAddFlat(it, pts); tpSay("Plan: flat zone drawn."); return; }
      if (pen.kind === "street" && it) { await tpAddStreet(it, pts); tpSay("Plan: street drawn."); return; }
      if (pen.kind === "line" && it) { await tpAddLine(it, pts); tpSay("Plan: line drawn."); return; }
    }
  }
  tpSay(ok ? "Plan: too few points, nothing drawn." : "Plan: cancelled."); renderTp(); tpPlanDraw();
}
async function tpPickBuilding(p) {
  const it = tpItem(tpOpen); if (!it) return;
  const pts = tpClean(p.pts); if (pts.length < 3) return;
  await tpAddFlat(it, pts); tpSay("Terrain pads: flat zone from a building. Click more buildings, or Esc.");
}
function tpWire() {
  if ($("tp_newbtn")) $("tp_newbtn").onclick = () => { tpNewOpen = !tpNewOpen; renderTp(); };
  if ($("tp_edit")) $("tp_edit").onclick = () => tpOpenWindow(tpOpen ? { open: tpOpen } : null);
  if ($("tp_undo")) $("tp_undo").onclick = () => tpUndo(false);
  if ($("tp_redo")) $("tp_redo").onclick = () => tpUndo(true);
  if ($("tp_newrow")) $("tp_newrow").onclick = e => {
    const el = e.target.closest("[data-act=new]"); if (!el || el.disabled) return;
    const kind = el.dataset.kind; tpNewOpen = false;
    if (el.dataset.where === "forma") { if (TP_WIN) { tpPost({ t: "draw3d", kind }); tpSay("Terrain pads: draw in the Forma view."); } else tpNew3D(kind); }
    else if (tpCompact()) tpOpenWindow({ kind });          // drawing in the plan happens in the window
    else tpPenStart(kind);
    renderTp();
  };
  const showInWin = (id, sel) => { if (!TP_WIN && tpCompact() && Date.now() - tpWinSeen < 3500) tpPost({ t: "pen", open: id, sel }); };
  $("tp_list").onclick = e => {
    if (e.target.closest("[data-act=openEd]")) { tpOpenWindow(tpOpen ? { open: tpOpen, sel: tpSel } : null); return; }
    const row = e.target.closest(".lrow"); if (!row) return;
    const it = tpItem(row.dataset.id), act = e.target.closest("[data-act]")?.dataset.act; if (!it) return;
    if (row.dataset.kid) {                                 // a part of a pad: flat zone or street
      const [k, id] = row.dataset.kid.split(":"), L = tpPartList(it, k), o = L.find(q => q.id === id); if (!o) return;
      if (act === "keye") { o.on = o.on === false; tpDel = null; tpChanged(); return; }
      if (act === "kdel") { if (tpDel === id) { tpDel = null; L.splice(L.indexOf(o), 1); if (tpSel?.id === id) tpSel = null; tpChanged({ reapply: true }); } else { tpDel = id; renderTp(); } return; }
      tpDel = null; tpOpen = it.id; tpSel = k === "x" ? { t: "p", w: "x:" + id, i: 0 } : { t: k, id }; renderTp(); tpPlanDraw(); showInWin(it.id, tpSel); return;
    }
    if (act === "eye") { it.on = it.on === false; tpDel = null; tpChanged(); return; }
    if (act === "del") { if (tpDel === it.id) { tpDel = null; tp.items = tp.items.filter(i => i !== it); if (tpOpen === it.id) tpOpen = null; tpChanged({ reapply: true }); } else { tpDel = it.id; renderTp(); } return; }
    tpDel = null;
    if (act === "exp") { tpExp.has(it.id) ? tpExp.delete(it.id) : tpExp.add(it.id); renderTp(); return; }
    tpSel = null; tpOpen = tpOpen === it.id && !TP_WIN && !tpCompact() ? null : it.id; tpV = null; renderTp(); tpPlanDraw(); showInWin(it.id, null);
  };
  $("tp_foot").onclick = e => {
    const el = e.target.closest("[data-act]"), act = el?.dataset.act; if (!act || el.disabled) return;
    if (TP_WIN) { tpPost({ t: act }); return; }                 // the panel applies, resets and draws the preview
    if (act === "apply") tpApply();
    else if (act === "reset") tpReset();
    else if (act === "prev") { tpPrevOn = !tpPrevOn; renderTp(); tpSchedule(); tpInfoOut(); }
  };
  const body = $("tp_body");
  body.onclick = async e => {
    const it = tpItem(tpOpen); if (!it) return;
    const el = e.target.closest("[data-act]"), act = el?.dataset.act; if (!act || el.disabled) return;
    const n = it.pts.length;
    if (act === "opts") { tpOpts = !tpOpts; renderTp(); }
    else if (act === "redraw") { const pts = await tpDraw("polygon"); if (pts) { it.pts = pts; it.z = []; for (const p of pts) it.z.push(await tpGround(p[0], p[1])); tpSel = null; tpV = null; tpChanged(); } }
    else if (act === "penPad") tpPenStart("redo");
    else if (act === "ground") { const s = await tpSource(); it.z = it.pts.map(p => { const z = s.T(p[0], p[1]); return isFinite(z) ? tpR(z) : 0; }); tpChanged(); }
    else if (act === "levelAll") { const a = tpR(it.z.reduce((s, v) => s + +v, 0) / n); it.z = it.z.map(() => a); tpChanged(); }
    else if (act === "level" && tpSel?.t === "e") { const j = (tpSel.i + 1) % n, a = tpR((+it.z[tpSel.i] + +it.z[j]) / 2); it.z[tpSel.i] = it.z[j] = a; tpChanged(); }
    else if (act === "fPen") tpPenStart("flat");
    else if (act === "lPen") tpPenStart("line");
    else if (act === "xPen") tpPenStart("spot");
    else if (act === "lEven") { const l = tpSelShape(it); if (l) { l.z = tpEven(l.pts, l.z); tpChanged(); } }
    else if (act === "lFlip") { const l = tpSelShape(it); if (l) { l.z = l.z.slice().reverse(); tpChanged(); } }
    else if (act === "lDel" || act === "xDel") { const o = tpSelShape(it); it.lines = it.lines.filter(q => q !== o); it.spots = it.spots.filter(q => q !== o); tpSel = null; tpChanged({ reapply: true }); }
    else if (act === "sPen") tpPenStart("street");
    else if (act === "fBld") { tpPick = tpPick === "flat" ? null : "flat"; if (tpPick) { await tpLoadCtx(); tpSay("Terrain pads: click buildings in the plan; each becomes a flat zone. Esc ends."); } renderTp(); tpPlanDraw(); }
    else if (act === "fAdd") { const pts = await tpDraw("polygon"); if (pts) await tpAddFlat(it, pts); }
    else if (act === "sAdd") { const pts = await tpDraw("line"); if (pts) await tpAddStreet(it, pts); }
    else if (act === "fDel") { const f = tpSelShape(it); it.flats = it.flats.filter(q => q !== f); tpSel = null; tpChanged({ reapply: true }); }
    else if (act === "sDel") { const s = tpSelShape(it); it.streets = it.streets.filter(q => q !== s); tpSel = null; tpChanged({ reapply: true }); }
    else if (act === "partGround") {                     // the chosen part: every point at the original terrain under it
      const s = await tpSource(), o = tpSelShape(it); if (o) { o.z = o.pts.map((q, i) => { const z = s.T(q[0], q[1]); return isFinite(z) ? tpR(z) : o.z[i]; }); tpChanged(); }
    }
    else if (act === "pGround" || act === "eGround") {   // heights from the original terrain under the chosen point(s)
      const s = await tpSource(), at = (L, Z, i) => { const z = s.T(L[i][0], L[i][1]); if (isFinite(z)) Z[i] = tpR(z); };
      if (tpSel?.t === "c") at(it.pts, it.z, tpSel.i);
      else if (tpSel?.t === "p") at(tpList(it, tpSel.w), tpZs(it, tpSel.w), tpSel.i);
      else if (tpSel?.t === "e") { at(it.pts, it.z, tpSel.i); at(it.pts, it.z, (tpSel.i + 1) % n); }
      tpChanged();
    }
    else if (act === "fLevel") { const f = tpSelShape(it); if (f) { const a = tpR(tpAvg(f.z)); f.z = f.z.map(() => a); tpChanged(); } }
    else if (act === "sFlip") { const s = tpSelShape(it); if (s) { s.z = s.z.slice().reverse(); tpChanged(); } }
    else if (act === "sEven") { const s = tpSelShape(it); if (s) { s.z = tpEven(s.pts, s.z); tpChanged(); } }
    else if (act === "even") { it.z = tpEven(it.pts, it.z); tpChanged(); }
    else if (act === "flip") { it.z = it.z.slice().reverse(); tpChanged(); }
    else if (act === "ci") { tp.ci = +el.dataset.v || 0; tpCont = null; tpChanged(); tpEnsureCont(); }
    else if (act === "forget") { if (TP_WIN) tpPost({ t: "forget" }); else tpForget(); }
  };
  body.onchange = e => {
    const it = tpItem(tpOpen), f = e.target.dataset?.f; if (!it || !f) return;
    if (f === "ci" || f === "ciown") { tpSetCi(e.target.value); return; }
    if (f === "name") { it.name = e.target.value.trim() || it.name; tpChanged(); return; }
    const v = parseFloat(String(e.target.value).replace(",", ".")); if (!isFinite(v)) { renderTp(); return; }
    const n = it.pts.length, sh = tpSelShape(it), s = it.streets.includes(sh) ? sh : null, fl = it.flats.includes(sh) ? sh : null;
    if ((f === "cz" || f === "pz") && tpSel?.t === "c") it.z[tpSel.i] = tpR(v);
    else if (f === "pz" && tpSel?.t === "p") { const z = tpZs(it, tpSel.w); if (z) z[tpSel.i] = tpR(v); }
    else if (f === "iw") it.w = Math.max(1, tpR(v));
    else if (f === "ir") it.r = Math.max(0, tpR(v));
    else if (f === "ifall") it.fall = Math.max(0, tpR(v));
    else if (f === "sr" && s) s.r = Math.max(0, tpR(v));
    else if (f === "ez0" && tpSel?.t === "e") it.z[tpSel.i] = tpR(v);
    else if (f === "ez1" && tpSel?.t === "e") it.z[(tpSel.i + 1) % n] = tpR(v);
    else if (f === "lz" && sh && (it.lines || []).includes(sh)) { const d = v - tpAvg(sh.z); sh.z = sh.z.map(q => tpR(+q + d)); }
    else if (f === "fz" && fl) { const d = v - tpAvg(fl.z); fl.z = fl.z.map(q => tpR(+q + d)); }   // average: every point up or down
    else if (f === "avg") { const d = v - tpAvg(it.z), up = a => a.map(q => tpR(+q + d)); it.z = up(it.z); for (const o of [...it.flats, ...it.streets, ...(it.lines || []), ...(it.spots || [])]) o.z = up(o.z); }
    else if (f === "sw" && s) s.w = Math.max(1, tpR(v));
    else if (f === "slope") tp.slope = Math.max(5, Math.min(80, v));
    tpChanged();
  };
  // the plan
  const host = $("tp_planhost");
  host.onclick = async e => {
    const el = e.target.closest("[data-act]"), act = el?.dataset.act; if (!act || el.disabled) return;
    if (act === "vCont") { tpShow.cont = !tpShow.cont; tpEnsureCont(); }
    else if (act === "vNew") tpShow.newc = !tpShow.newc;
    else if (act === "vCf") tpShow.cf = !tpShow.cf;
    else if (act === "vImg") { tpShow.img = !tpShow.img; if (tpShow.img && !tpImg) tpReqImg(); }
    else if (act === "pImg") tpReqImg();
    else if (act === "vSnap") { tpSnapOn = !tpSnapOn; if (tpSnapOn) tpLoadCtx().then(tpPlanDraw).catch(() => {}); }
    else if (act === "pCtx") { await tpLoadCtx(true); }
    else if (act === "vLay") tpLayersOpen = !tpLayersOpen;
    else if (act === "lay") { const k = el.dataset.k; tpCtxOn[k] = !tpCtxOn[k]; try { localStorage.setItem("pupa-tp-layers", JSON.stringify(tpCtxOn)); } catch {}
      if (tpCtxOn[k] && !tpCtx?.loaded.has(k)) { tpPlanBar(); await tpLoadCtx(); } }
    else if (act === "pFit") tpV = null;
    else if (act === "pBig") { tpOpenWindow(); return; }
    else if (act === "penOk") { tpPenEnd(true); return; }
    else if (act === "penNo") { tpPenEnd(false); return; }
    else if (act === "pickNo") { tpPick = null; }
    tpPlanBar(); tpPlanDraw();
  };
  host.onchange = e => { const f = e.target.dataset?.f; if (f === "ci" || f === "ciown") tpSetCi(e.target.value); };
  const mouseW = e => { const g = tpPlanGeo(), rc = g.c.getBoundingClientRect(); return [g, g.W2([e.clientX - rc.left, e.clientY - rc.top])]; };
  host.onmousedown = e => {
    if (e.target.id !== "tp_plan" || e.button !== 0) return;
    e.preventDefault();
    const it = tpItem(tpOpen), h = tpPen || tpPick ? null : tpHit(e), [, wp] = mouseW(e);
    tpDrag = { h, x: e.clientX, y: e.clientY, lx: e.clientX, ly: e.clientY, moved: false, start: wp };
    if (it && h && (h.t === "e" || h.t === "in")) tpDrag.orig = tpList(it, h.w).map(q => q.slice());
  };
  window.addEventListener("mousemove", e => {
    if (!$("tp_plan")) return;
    const d = tpDrag, it = tpItem(tpOpen);
    if (d) {
      if (!d.moved && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 3) return;
      d.moved = true; const [g, wp] = mouseW(e), r = 9 / g.k;
      if (it && d.h?.t === "c") {                          // a corner, snapped
        const [t, kind] = tpSnapTo(tpTargets(it, { w: d.h.w, i: d.h.i }), wp, r); tpMark = kind ? [t, kind] : null;
        tpList(it, d.h.w)[d.h.i] = [tpR(t[0]), tpR(t[1])]; tpPlanDraw(); return;
      }
      if (it && d.orig) {                                  // an edge (its two ends) or a whole flat zone; the end that comes nearest to something snaps
        const L = tpList(it, d.h.w), n = L.length, idx = d.h.t === "e" ? [d.h.i, (d.h.i + 1) % n] : L.map((_, i) => i);
        let dx = wp[0] - d.start[0], dy = wp[1] - d.start[1], best = null, bd = Infinity; const T = tpTargets(it, { w: d.h.w });
        for (const i of idx) { const c2 = [d.orig[i][0] + dx, d.orig[i][1] + dy], [t, kind] = tpSnapTo(T, c2, r); if (kind) { const dd = Math.hypot(t[0] - c2[0], t[1] - c2[1]); if (dd < bd) { bd = dd; best = [t[0] - c2[0], t[1] - c2[1], t, kind]; } } }
        if (best) { dx += best[0]; dy += best[1]; tpMark = [best[2], best[3]]; } else tpMark = null;
        for (const i of idx) L[i] = [tpR(d.orig[i][0] + dx), tpR(d.orig[i][1] + dy)]; tpPlanDraw(); return;
      }
      g.v.cx -= (e.clientX - d.lx) / g.k; g.v.cy += (e.clientY - d.ly) / g.k; d.lx = e.clientX; d.ly = e.clientY; tpPlanDraw(); return;   // pan
    }
    if (e.target.id !== "tp_plan") { if (tpMouse) { tpMouse = null; tpReadout(); } return; }
    const [g, wp] = mouseW(e); tpMouse = wp;
    if (tpPen) { const [t, kind] = tpSnapTo(tpTargets(it, tpPen.kind === "redo" ? { w: "b" } : null), wp, 9 / g.k); tpPen.hover = t; tpMark = kind ? [t, kind] : null; tpPlanDraw(); return; }
    const h = tpHit(e);
    if (JSON.stringify(h?.p ? { p: h.p.pts[0] } : h) !== JSON.stringify(tpHover?.p ? { p: tpHover.p.pts[0] } : tpHover)) { tpHover = h; e.target.style.cursor = h?.t === "c" || h?.t === "e" || h?.t === "in" ? "move" : h ? "pointer" : "grab"; tpPlanDraw(); }
    else tpReadout();
  });
  window.addEventListener("mouseup", async e => {
    const d = tpDrag; tpDrag = null; const it = tpItem(tpOpen); if (!d) return;
    if (d.moved) { tpMark = null; if (it && (d.h?.t === "c" || d.orig)) { if (d.h.w === "b" && !tpIsSt(it) && tpArea(it.pts) < 0) { it.pts.reverse(); it.z.reverse(); tpSel = null; } for (const f of it.flats) if (tpArea(f.pts) < 0) { f.pts.reverse(); f.z.reverse(); } tpChanged(); } else tpPlanDraw(); return; }
    if (e.target.id !== "tp_plan" || e.detail > 1) return;
    if (tpPen) { if (tpPen.hover) {
      const q = [tpR(tpPen.hover[0]), tpR(tpPen.hover[1])];
      if (tpPen.kind === "spot") { const it2 = tpItem(tpOpen); if (it2 && !tpIsSt(it2)) { tpPen.pts.push(q); await tpAddSpot(it2, q); } }   // each click: a point, the drawing goes on
      else tpPen.pts.push(q);
      tpPlanBar(); tpPlanDraw(); } return; }
    if (tpPick === "flat") { const h = tpHit(e); if (h?.t === "bld") await tpPickBuilding(h.p); return; }
    if (d.h?.t === "other") { tpOpen = d.h.id; tpSel = { t: "pad" }; renderTp(); tpPlanDraw(); return; }
    tpSel = tpSelFromHit(d.h); renderTp(); tpPlanDraw();
    const inp = document.querySelector("#tp_body input.num"); if (inp && tpSel) { inp.focus(); inp.select(); }
  });
  host.addEventListener("wheel", e => {
    if (e.target.id !== "tp_plan") return;
    e.preventDefault();
    const [g, wp] = mouseW(e), k = Math.max(0.02, Math.min(200, g.v.k * Math.exp(-e.deltaY * 0.0015)));
    g.v.cx = wp[0] - (wp[0] - g.v.cx) * g.v.k / k; g.v.cy = wp[1] - (wp[1] - g.v.cy) * g.v.k / k; g.v.k = k; tpPlanDraw();
  }, { passive: false });
  host.ondblclick = e => {
    if (e.target.id !== "tp_plan") return;
    if (tpPen) { tpPenEnd(true); return; }
    const it = tpItem(tpOpen), h = it && !tpPick ? tpHit(e) : null; if (!h) return;
    const L = tpList(it, h.w), Z = tpZs(it, h.w), closed = h.w.startsWith("f:") || h.w === "b" && !tpIsSt(it);
    if (h.t === "c") {
      if (L.length <= (closed ? 3 : 2)) return;
      L.splice(h.i, 1); Z.splice(h.i, 1); tpSel = null; tpChanged();
    } else if (h.t === "e") {                             // a new point on the edge, its height on the line between
      const n = L.length, a = L[h.i], b = L[(h.i + 1) % n], [, t] = tpSegD(h.at, a, b);
      L.splice(h.i + 1, 0, [tpR(h.at[0]), tpR(h.at[1])]);
      Z.splice(h.i + 1, 0, tpR(+Z[h.i] + (Z[(h.i + 1) % n] - Z[h.i]) * t));
      tpSel = h.w === "b" ? { t: "c", i: h.i + 1 } : { t: "p", w: h.w, i: h.i + 1 };
      tpChanged();
    }
  };
  host.onmouseleave = () => { if (!tpDrag) { tpHover = null; tpMouse = null; if (tpPen) tpPen.hover = null; tpMark = null; tpPlanDraw(); } };
  window.addEventListener("keydown", e => {
    if (/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName)) return;
    if (!$("tp_list") || !TP_WIN && $("page-tools")?.classList.contains("hidden")) return;
    if ((e.ctrlKey || e.metaKey) && (e.key === "z" || e.key === "Z" || e.key === "y")) { e.preventDefault(); if (!tpPen) tpUndo(e.key === "y" || e.shiftKey); return; }
    if (tpPen) {
      if (e.key === "Enter") { e.preventDefault(); tpPenEnd(true); }
      else if (e.key === "Escape") { e.preventDefault(); tpPenEnd(false); }
      else if (e.key === "Backspace") { e.preventDefault(); tpPen.pts.pop(); tpPlanBar(); tpPlanDraw(); }
      return;
    }
    if (tpPick && e.key === "Escape") { tpPick = null; renderTp(); tpPlanDraw(); return; }
    const it = tpItem(tpOpen); if (!it || !tpSel || !$("tp_plan") || $("tp_plan").offsetParent === null) return;
    if (e.key === "ArrowUp" || e.key === "ArrowDown") { e.preventDefault(); tpSelMove(it, (e.key === "ArrowUp" ? 1 : -1) * (e.shiftKey ? 1 : e.altKey ? 0.01 : 0.1)); return; }
    if (e.key === "Delete" || e.key === "Backspace") {
      if (tpSel.t === "c" && it.pts.length > (tpIsSt(it) ? 2 : 3)) { it.pts.splice(tpSel.i, 1); it.z.splice(tpSel.i, 1); }
      else if (tpSel.t === "p" && tpSel.w.startsWith("x:")) it.spots = it.spots.filter(s => "x:" + s.id !== tpSel.w);
      else if (tpSel.t === "p") { const L = tpList(it, tpSel.w), Z = tpZs(it, tpSel.w); if (!L || L.length <= (tpSel.w.startsWith("f:") ? 3 : 2)) return; L.splice(tpSel.i, 1); Z.splice(tpSel.i, 1); }
      else if (tpSel.t === "f") it.flats = it.flats.filter(f => f.id !== tpSel.id);
      else if (tpSel.t === "s") it.streets = it.streets.filter(s => s.id !== tpSel.id);
      else if (tpSel.t === "l") it.lines = it.lines.filter(s => s.id !== tpSel.id);
      else return;
      e.preventDefault(); const whole = !!TP_PARTS[tpSel.t] || tpSel.t === "p" && tpSel.w?.startsWith("x:"); tpSel = null; tpChanged(whole ? { reapply: true } : undefined);
    }
  });
  if (typeof ResizeObserver === "function") new ResizeObserver(() => tpPlanDraw()).observe(host);
  // a click that cannot be carried out (no terrain in the proposal, Forma not answering) says so in the status line
  for (const el of [body, host]) { const f = el.onclick; el.onclick = e => Promise.resolve(f(e)).catch(err => { console.warn("terrain pads", err); tpSay("Terrain pads: " + (err?.message || err)); }); }
}
async function tpEnsureCont() {
  if (!tpShow.cont && !tpShow.newc) return;
  try { const s = await tpSource(); if (!tpCont || tpCont.src !== s || tpCont.step !== tpStep(tpCont.zmin, tpCont.zmax)) { tpSay("Terrain pads: drawing contour lines…"); await new Promise(r => setTimeout(r, 0)); tpContours(s); tpSay(`Terrain pads: contours every ${tpCont.step} m.`); } }
  catch (e) { tpSay("Terrain pads: " + e.message); }
  tpPlanBar(); tpPlanDraw();
}
// the window: only the pads, a big plan on the left, the settings on the right
function tpWindowMain() {
  document.documentElement.classList.add("tpwin");
  const win = document.createElement("div"); win.id = "tp_winbox";
  win.innerHTML = `<div class="tpwhead"><b>Terrain pads</b><span class="tpwstat" id="tp_wstat"></span></div><div class="tpwgrid"><div class="tpwplan"></div><div class="tpwside"></div></div>`;
  document.body.appendChild(win);
  const host = $("tp_planhost"), side = win.querySelector(".tpwside"), card = $("tp_list").closest(".card");
  win.querySelector(".tpwplan").appendChild(host);
  { const hd = $("tp_newbtn").closest(".row, .ghd"); side.appendChild(hd); const b = hd.querySelector("b"); if (b?.firstChild?.nodeType === 3) b.firstChild.textContent = "Elements "; } side.appendChild($("tp_newrow"));
  for (const id of ["tp_list", "tp_body", "tp_foot"]) side.appendChild($(id));
  card?.closest(".section")?.remove();
  tpInit();
}
async function tpInit() {
  if (PLAN_VIEW || (!TP_WIN && /[?&]view=/.test(location.search)) || !$("tp_list")) return;
  tpWire(); tpChan();
  if (TP_WIN) {
    try { tpUse(JSON.parse(localStorage.getItem(TP_LKEY()) || "null")); } catch {}
    tpOpen = tp.items[0]?.id || null;
    tpPost({ t: "hello" });
    setInterval(() => tpPost({ t: "alive" }), 2000);
  } else { beforeSwitch.push(tpSaveNow); await tpLoad(); }
  try { const o = await tpOrigGet(); tpHasOrig = !!o?.tri; tpOrigWhen = o?.t || 0; tpApplied = o?.applied ?? tp.applied ?? null; } catch {}
  tpLastJ = tpJson();
  renderTp(); if (tp.items.length) tpSchedule();
  if (TP_WIN) { tpLoadCtx().then(() => { tpV = null; tpPlanDraw(); }).catch(() => {}); tpEnsureCont(); }
  else if (tp.items.length) tpEnsureCont();
  if (TP_DEV) window.__tp = { tpSelZ: () => tpSelZ(tpItem(tpOpen)), get layers() { return tpCtxOn; }, tpTargets, gisTexMap: () => { try { return gisTex; } catch { return null; } }, tpFillet, tpDenseAt, renderTp, get img() { return tpImg; }, get tp() { return tp; }, get res() { return tpRes; }, tpCompute, tpBuildMesh, tpGlb, tpSource, tpApply, tpReset, tpChanged, tpOrigGet, get sel() { return tpSel; },
    get view() { return tpPlanGeo(); }, get cont() { return tpCont; }, get ctx() { return tpCtx; }, tpLoadCtx, get pen() { return tpPen; } };
}

if (TP_WIN) { tpWindowMain(); await new Promise(() => {}); }
// Floor plans (functions and state only; the editor window runs from here and nothing else of the panel)
// ---------- Floor plans (Tools page; the editor is its own window, ?view=floorplans) ----------
// A building (a bar, a row of houses or a tower: a rectangle in plan) is divided into sections of 20 to 40 m, each with a staircase
// at a facade, a 2 m corridor and units on a 6.5 m structural grid. The window edits (plan, options, functions, templates, numbers);
// the panel reads Forma (footprint, floors, existing unit plans, sun on the facades), keeps everything and makes the Forma buildings.
// They talk over BroadcastChannel "pupa-fp:<project>". Coordinates of a plan: x along the building, y across (0 = side "f", D = side "b").
const FP_WIN = new URLSearchParams(location.search).get("view") === "floorplans";
const FP_KEY = "pupa-floorplans-v1", FP_LIBKEY = "pupa-fp-library-v1";
const FP_DEV = location.hostname === "localhost" || location.hostname === "127.0.0.1";
// sizes in metres. a2 / a3 / a4: least net area for a 2 / 3 / 4 room flat (PUPA's own choice, change in Settings; not a norm)
const FP_DEF = { bay: 6.5, stW: 4, stD: 5, corW: 2, wOut: 0.5, wApt: 0.3, wIn: 0.15, minLiv: 3.3, minBed: 2.4, sunH: 2, sunDay: "03-22", minLen: 20, maxLen: 40, a2: 38, a3: 55, a4: 75, maxDep: 8, snap: 0.5, minFac: 4.5, aMax: 110, maxNorth: 35 };
// staircase types the library starts with (placeholders: change them or add your own in the window)
const FP_STAIRS = [{ kind: "stair", id: "s-std", name: "Standard 4 × 5", w: 4, d: 5 }, { kind: "stair", id: "s-lift", name: "With lift 5.5 × 5", w: 5.5, d: 5 }];
const FP_FN = {
  st: { name: "Laiptinė", short: "L", col: "#dedee3", re: /laiptin/i, prog: "CORE" },
  co: { name: "Koridorius", short: "K", col: "#efeff2", re: /koridor/i, prog: "CORE" },
  kom: { name: "Komercija", short: "Kom", col: "#f6cdc5", re: /komerc/i, prog: null },
  a1: { name: "1 kamb. butas", short: "1k", col: "#fdf6d9", re: /^\s*1\s*kamb/i, prog: "LIVING_UNIT" },
  a2: { name: "2 kamb. butas", short: "2k", col: "#fbe8c4", re: /^\s*2\s*kamb/i, prog: "LIVING_UNIT" },
  a3: { name: "3 kamb. butas", short: "3k", col: "#dcebc9", re: /^\s*3\s*kamb/i, prog: "LIVING_UNIT" },
  a4: { name: "4 kamb. butas", short: "4k", col: "#cfe0f0", re: /^\s*4\s*kamb/i, prog: "LIVING_UNIT" } };
const FP_TYPES = { north: "North facing", ew: "East–west", row: "Row houses", tower: "Tower", copy: "Forma plan" };
let fp = { set: { ...FP_DEF }, lay: {}, map: {} };      // lay: key (element paths joined by |) -> layout; map: our function -> Forma functionId
let fpLib = [], fpFns = [];                              // templates; the project's functions [{ id, name, col }]
const fpIsApt = k => /^a\d$/.test(k);
const fpCore = k => k === "st" ? "st" : /^co\d*$/.test(k) ? "co" : null;          // staircase or a piece of corridor (co, co2, …)
const fpFnInfo = k => FP_FN[k] || (() => { const q = fpFns.find(x => "x:" + x.id === k); return { name: q?.name || String(k).slice(2), short: (q?.name || "?").slice(0, 4), col: q?.col || "#dfe8f5", prog: null }; })();
const fpR = v => Math.round(v * 1000) / 1000;
const fpArea = P => { let a = 0; for (let i = 0; i < P.length; i++) { const p = P[i], q = P[(i + 1) % P.length]; a += p[0] * q[1] - q[0] * p[1]; } return a / 2; };
const fpIn = (P, x, y) => { let c = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const a = P[i], b = P[j]; if ((a[1] > y) !== (b[1] > y) && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]) c = !c; } return c; };

// outline of a set of rectangles cut from one grid: outer loop first (counter-clockwise), then holes
function fpTrace(rects) {
  const E = new Map(), q = v => Math.round(v * 1000), key = (a, b, c, d) => q(a) + "," + q(b) + ">" + q(c) + "," + q(d);
  const add = (a, b, c, d) => { const r = key(c, d, a, b); if (E.has(r)) E.delete(r); else E.set(key(a, b, c, d), [a, b, c, d]); };
  for (const [x0, y0, x1, y1] of rects) { add(x0, y0, x1, y0); add(x1, y0, x1, y1); add(x1, y1, x0, y1); add(x0, y1, x0, y0); }
  const from = new Map(); for (const e of E.values()) { const k = q(e[0]) + "," + q(e[1]); (from.get(k) || from.set(k, []).get(k)).push(e); }
  const loops = [];
  for (const e0 of E.values()) {
    if (e0.used) continue; const L = []; let e = e0;
    while (e && !e.used) { e.used = true; L.push([e[0], e[1]]); e = (from.get(q(e[2]) + "," + q(e[3])) || []).find(n => !n.used) || null; }
    const S = L.filter((p, i) => { const a = L[(i + L.length - 1) % L.length], b = L[(i + 1) % L.length]; return Math.abs((p[0] - a[0]) * (b[1] - p[1]) - (p[1] - a[1]) * (b[0] - p[0])) > 1e-9; });
    if (S.length >= 3) loops.push(S);
  }
  return loops.sort((a, b) => Math.abs(fpArea(b)) - Math.abs(fpArea(a)));
}

// the corridor band across the depth [from, to] (stair side = D). No flat is deeper than maxDep from its facade: in a deeper building
// the corridor takes what is left (flats through the whole depth have two facades, so they may be twice as deep)
// p.c0 / p.c1: the band's edges moved by hand
// geo (a building whose shape is not its box): { dep: the section's mean depth, yc: where its middle lies } - the corridor is 2 m
// and widens only when the flats would get deeper than maxDep, measured on the building itself, not on its box
function fpCor(p, D, set, geo) { let a, b; if (p.mode === "edge") { const w = Math.max(set.corW, D - set.maxDep); a = D - w; b = D; } else { const dep = geo?.dep ?? D, yc = geo ? (p.side === "f" ? D - geo.yc : geo.yc) : D / 2, w = Math.max(set.corW, dep - 2 * set.maxDep); a = Math.max(2.4, yc - w / 2); b = Math.min(D - 2.4, a + w); }
  if (p.c0 > 0) a = Math.min(Math.max(p.c0, 2.4), D - 1.2); if (p.mode !== "edge") { if (p.c1 > 0) b = Math.min(p.c1, D - 2.4); b = Math.max(a + 1, b); } return [a, b]; }
// the cells of one section: key -> rectangles. Keys: st stair, co corridor, f<i> / b<i> units of the row opposite / beside the stair,
// tl / tr units through the whole depth at the ends, t<i> row houses. p: { type, mode: mid | edge, side: f | b (stair side), xs0, xs1,
// df, db (division lines, x), tl, tr, mg (joined pairs), fn, gfn (functions set by hand: typical, ground) }
function fpGeom(p, S, D, set, ground, ends) {
  const R = {}, put = (k, r) => (R[k] ||= []).push(r), u = a => [...new Set(a.map(fpR))].sort((a, b) => a - b);
  if (p.type === "row") { const xb = u([0, S, ...(p.df || []).filter(v => v > 0.5 && v < S - 0.5)]); for (let i = 0; i + 1 < xb.length; i++) put("t" + i, [xb[i], 0, xb[i + 1], D]); return fpJoin(R, p.mg); }
  const edge = p.mode === "edge", geo = ends?.geo || null, [c0, c1] = fpCor(p, D, set, geo), ym = p.ym > 0 ? Math.min(Math.max(p.ym, 2.4), D - 2.4) : ((p.c0 > 0 || p.c1 > 0) && !edge) || geo ? (c0 + c1) / 2 : D / 2, deep = (geo?.dep ?? D) > 2 * set.maxDep + 1e-6, tl = p.tl && !deep, tr = p.tr && !deep;
  const sd = p.sd > 0 ? (edge ? Math.max(Math.min(p.sd, D - 2.5), D - c0) : Math.max(2, Math.min(p.sd, D - c1))) : edge ? Math.max(Math.min(set.stD, D - 2.5), D - c0) : geo ? D - c1 : Math.min(D - c1, set.stD + 1.5), xs0 = p.xs0, xs1 = p.xs1;      // geo: the stair runs to the box's edge and is cut at the real facade
  const df = u(p.df || []).filter(v => v > 0.5 && v < S - 0.5), db = u(p.db || []).filter(v => v > 0.5 && v < S - 0.5 && (v < xs0 - 0.5 || v > xs1 + 0.5)), dbAll = u([...db, xs0, xs1]);
  const lo = [...df, ...(edge ? [] : db)].filter(v => v < xs0 + 1e-6), hi = [...df, ...(edge ? [] : db)].filter(v => v > xs1 - 1e-6);
  let cx0 = Math.min(xs0, ...lo), cx1 = Math.max(xs1, ...hi);
  const exL = ends?.l !== false, exR = ends?.r !== false;                                      // is the section's end an outer wall?
  if (!edge) { if (p.cxL != null) cx0 = Math.max(exL ? Math.min(2.4, xs0) : 0, Math.min(xs0, p.cxL)); if (p.cxR != null) cx1 = Math.min(exR ? Math.max(S - 2.4, xs1) : S, Math.max(xs1, p.cxR)); }   // corridor ends moved or held by hand; never on a facade
  if (edge) { if (!tl) cx0 = 0; if (!tr) cx1 = S; }
  // too deep for flats through the depth: an end flat may still look out of the end wall when it is no wider than maxDep; else the corridor runs on
  // the corridor never reaches a facade: at an outer end wall an end flat (no wider than maxDep) takes the whole end; only at a wall against a neighbour the corridor may run on
  let tlD = false, trD = false;
  if (deep) { if (exL) { if (!(cx0 > 0.5 && cx0 <= set.maxDep + 1e-6)) cx0 = Math.min(set.maxDep, xs0); tlD = cx0 > 0.5; } else if (!(p.tl && cx0 > 0.5 && cx0 <= set.maxDep + 1e-6)) cx0 = 0; else tlD = true;
    if (exR) { if (!(S - cx1 > 0.5 && S - cx1 <= set.maxDep + 1e-6)) cx1 = Math.max(S - set.maxDep, xs1); trD = S - cx1 > 0.5; } else if (!(p.tr && S - cx1 > 0.5 && S - cx1 <= set.maxDep + 1e-6)) cx1 = S; else trD = true; }
  const idx = (a, x) => a.filter(v => v < x).length, inSt = x => x > xs0 && x < xs1;
  const dep = edge ? {} : p.dep || {}, d0 = v => Math.max(2.4, Math.min(c1 - 1, v)), d1 = v => Math.min(D - 2.4, Math.max(c0 + 1, v));
  const Lf = Math.min(cx0, ...df.filter(v => v < cx0)), Lb = Math.min(cx0, ...db.filter(v => v < cx0)), Rf = Math.max(cx1, ...df.filter(v => v > cx1)), Rb = Math.max(cx1, ...db.filter(v => v > cx1));
  const owner = (x, y) => {
    if (inSt(x) && y > D - sd) return "st";
    if (edge) { if (x < cx0) return "tl"; if (x > cx1) return "tr"; if (y > c0) return "co"; return ground && inSt(x) ? "co" : "f" + idx(df, x); }
    // past the corridor's end: a flat through the depth starts at the last wall of each row (a wall moved into it takes that row's part)
    if (x < cx0) { if (!(tl || tlD)) return y < ym ? "f" + idx(df, x) : "b" + idx(dbAll, x); return y < c0 && x > Lf ? "f" + idx(df, x) : y > c1 && x > Lb ? "b" + idx(dbAll, x) : "tl"; }
    if (x > cx1) { if (!(tr || trD)) return y < ym ? "f" + idx(df, x) : "b" + idx(dbAll, x); return y < c0 && x < Rf ? "f" + idx(df, x) : y > c1 && x < Rb ? "b" + idx(dbAll, x) : "tr"; }
    const fk = "f" + idx(df, x); if (y < (dep[fk] != null ? d0(dep[fk]) : c0)) return ground && inSt(x) ? "co" : fk;
    if (inSt(x)) return "co"; const bk = "b" + idx(dbAll, x); if (y <= (dep[bk] != null ? d1(dep[bk]) : c1)) return "co";
    return "b" + idx(dbAll, x);
  };
  const xb = u([0, S, xs0, xs1, cx0, cx1, ...df, ...db]), yb = u([0, c0, ym, c1, D - sd, D, ...Object.keys(dep).map(k => k[0] === "f" ? d0(dep[k]) : d1(dep[k]))]).filter(v => v >= 0 && v <= D);
  for (let i = 0; i + 1 < xb.length; i++) for (let j = 0; j + 1 < yb.length; j++) {
    if (xb[i + 1] - xb[i] < 1e-6 || yb[j + 1] - yb[j] < 1e-6) continue;
    const k = owner((xb[i] + xb[i + 1]) / 2, (yb[j] + yb[j + 1]) / 2);
    put(k, p.side === "f" ? [xb[i], D - yb[j + 1], xb[i + 1], D - yb[j]] : [xb[i], yb[j], xb[i + 1], yb[j + 1]]);
  }
  Object.defineProperty(R, "meta", { value: { c0, c1, ym, sd, cx0, cx1, edge, tl, tr }, enumerable: false });
  return fpJoin(R, p.mg);
}
function fpJoin(R, mg) {
  for (const [a, b] of mg || []) {
    if (!R[a] || !R[b] || a === b) continue;
    const [k, o] = a < b ? [a, b] : [b, a]; R[k].push(...R[o]); delete R[o];
    for (const m of mg) for (let i = 0; i < 2; i++) if (m[i] === o) m[i] = k;       // later pairs follow the joined unit
  }
  // pieces that do not touch are units of their own (a gallery cut in two by the staircase: co, co2)
  for (const k of Object.keys(R)) { const left = R[k].slice(), parts = [];
    while (left.length) { const c = [left.pop()]; for (let grew = true; grew;) { grew = false; for (let i = left.length - 1; i >= 0; i--) if (fpShare(c, [left[i]]) > 1e-6) { c.push(left.splice(i, 1)[0]); grew = true; } } parts.push(c); }
    if (parts.length > 1) { parts.sort((a, b) => Math.min(...a.map(r => r[0])) - Math.min(...b.map(r => r[0]))); R[k] = parts[0]; parts.slice(1).forEach((c, i) => { R[k + (i + 2)] = c; }); } }
  return R;
}
const fpShare = (A, B) => { let s = 0; for (const a of A) for (const b of B) {
  if (Math.abs(a[2] - b[0]) < 1e-6 || Math.abs(b[2] - a[0]) < 1e-6) s += Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));
  if (Math.abs(a[3] - b[1]) < 1e-6 || Math.abs(b[3] - a[1]) < 1e-6) s += Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0])); } return s; };

// sun and exposure along a side of the building. cx: { S, D, x0 (section start in the building), B (building info), endL, endR, set }
const FP_SUNLEV = "g";                                  // sun is shown and checked at the lowest floor (1.5 m above the ground), on every floor
function fpSamples(cx, side, a, b, lev) {
  const B = cx.B, arr = (B?.sun?.[FP_SUNLEV] || B?.sun?.[lev])?.[side], out = [];          // hours of the lowest floor: the worst in the building
  if ((side === "l" && !cx.endL) || (side === "r" && !cx.endR)) return [-1];
  if (!arr) return [null];
  const o = side === "f" || side === "b" ? cx.x0 : 0;
  for (let i = Math.floor(a + o + 1e-6); i < b + o - 1e-6; i++) { const m = Math.min(Math.max(i + 0.5, a + o), b + o); const v = arr[Math.min(arr.length - 1, Math.max(0, Math.floor(m)))]; out.push(v == null ? null : v); }
  return out.length ? out : [arr[Math.min(arr.length - 1, Math.max(0, Math.floor((a + b) / 2 + o)))] ?? null];
}
// one unit measured: gross and net area (walls taken off: outer wall whole, half of the wall to a neighbour), facade runs, rooms, sun
function fpMeasure(k, loops, cx, lev, fnSet, rects) {
  const set = cx.set, P = loops[0], n = P.length, S = cx.S, D = cx.D, E = [];
  const OL = fpNeedsClip(cx.B) ? cx.B.out : null, onOut = (p, q) => { const mx = (p[0] + q[0]) / 2 + cx.x0, my = (p[1] + q[1]) / 2; for (let i = 0; i < OL.length; i++) { const a = OL[i], b = OL[(i + 1) % OL.length], dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy || 1, t = Math.max(0, Math.min(1, ((mx - a[0]) * dx + (my - a[1]) * dy) / l2)); if (Math.hypot(mx - a[0] - dx * t, my - a[1] - dy * t) < 0.12) return i + 1; } return 0; };
  // sun of the stretch of outline edge i an edge of the unit lies on (B.sunO: hours per metre of every outline edge)
  const outSmp = (i, p, q) => { const arr = (cx.B.sunO?.[FP_SUNLEV] || cx.B.sunO?.[lev])?.[i]; if (!arr) return null; const a = OL[i], b = OL[(i + 1) % OL.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, pr = v => ((v[0] + cx.x0 - a[0]) * (b[0] - a[0]) + (v[1] - a[1]) * (b[1] - a[1])) / l, s0 = Math.max(0, Math.min(pr(p), pr(q))), s1 = Math.min(l, Math.max(pr(p), pr(q))), out = [];
    for (let k = Math.floor(s0 + 1e-6); k < s1 - 1e-6; k++) out.push(arr[Math.min(arr.length - 1, Math.max(0, k))]); return out.length ? out : [arr[Math.min(arr.length - 1, Math.max(0, Math.floor((s0 + s1) / 2)))]]; };
  const sideOL = (p, q) => { if (!onOut(p, q)) return null; const nx = q[1] - p[1], ny = -(q[0] - p[0]); return Math.abs(ny) >= Math.abs(nx) ? (ny < 0 ? "f" : "b") : nx < 0 ? "l" : "r"; };
  const sideOf = OL ? sideOL : (p, q) => Math.abs(p[1] - q[1]) < 1e-6 ? (Math.abs(p[1]) < 0.05 ? "f" : Math.abs(p[1] - D) < 0.05 ? "b" : null) : Math.abs(p[0] - q[0]) < 1e-6 ? (Math.abs(p[0]) < 0.05 ? "l" : Math.abs(p[0] - S) < 0.05 ? "r" : null) : null;
  for (let i = 0; i < n; i++) {
    const p = P[i], q = P[(i + 1) % n], len = Math.hypot(q[0] - p[0], q[1] - p[1]), side = sideOf(p, q);
    let smp = null, open = 0; const oi = OL && side ? onOut(p, q) - 1 : -1, os = oi >= 0 ? outSmp(oi, p, q) : null;
    if (os) { smp = os; open = smp.filter(v => v == null || v >= 0).length / smp.length; }
    else if (side) { const h = side === "f" || side === "b", cl = (v, m) => Math.max(0, Math.min(m, v)); smp = fpSamples(cx, side, cl(Math.min(h ? p[0] : p[1], h ? q[0] : q[1]), h ? S : D), cl(Math.max(h ? p[0] : p[1], h ? q[0] : q[1]), h ? S : D), lev); open = smp.filter(v => v == null || v >= 0).length / smp.length; }
    E.push({ len, side, smp, open, t: side && open > 0.5 ? set.wOut : set.wApt / 2 });
  }
  let gross = Math.abs(fpArea(P)), net = gross; for (const h of loops.slice(1)) { gross -= Math.abs(fpArea(h)); net -= Math.abs(fpArea(h)); }
  for (let i = 0; i < n; i++) { const e = E[i], f = E[(i + 1) % n], a = P[i], b = P[(i + 1) % n], c = P[(i + 2) % n];
    net -= e.len * e.t; const turn = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]); net += (turn > 0 ? 1 : -1) * e.t * f.t; }
  const runs = []; let sun = null, sunKnown = false, facMax = 0, any = 0;
  for (let i = 0; i < n; i++) { const e = E[i]; if (!e.side || e.open <= 0) continue;
    const clear = e.len * e.open - E[(i + n - 1) % n].t - E[(i + 1) % n].t; if (clear > 0.6) runs.push(clear); facMax = Math.max(facMax, e.len * e.open);
    // sun of the flat = the sun of its best room: a stretch of one facade as wide as a bedroom, by its least sunny metre
    { const win = Math.max(1, Math.round(set.minBed)), V = e.smp.map(v => v != null && v >= 0 ? v : null); if (V.some(v => v != null)) { sunKnown = true; any = Math.max(any, ...V.filter(v => v != null)); }
      if (V.length < win) { if (V.length && V.every(v => v != null) && e.len * e.open >= set.minBed - 0.6) sun = Math.max(sun ?? 0, Math.min(...V)); }
      else for (let j = 0; j + win <= V.length; j++) { const w = V.slice(j, j + win); if (w.every(v => v != null)) sun = Math.max(sun ?? 0, Math.min(...w)); } } }
  if (sunKnown && sun == null) sun = runs.length ? any : 0;                     // no stretch long enough was measured: the best metre stands in
  runs.sort((a, b) => b - a);
  let rooms = 0;
  if (runs[0] >= set.minLiv) { rooms = 1 + Math.floor((runs[0] - set.minLiv) / (set.minBed + set.wIn) + 1e-6); for (const r of runs.slice(1)) rooms += Math.floor((r + set.wIn) / (set.minBed + set.wIn) + 1e-6);
    while (rooms > 1 && net < set["a" + Math.min(rooms, 4)]) rooms--; }
  const auto = fpCore(k) || "a" + Math.max(1, Math.min(4, rooms)), fn = (!fpCore(k) && fnSet?.[k]) || auto, bad = [];
  // a flat needs one clear rectangle wide enough for a living room
  // (the flat's pieces count together: two pieces side by side or one above the other give the rectangle they share)
  let wide = 99; if (rects) { const C = rects.map(r => r.slice()); for (let pass = 0; pass < 2; pass++) for (const c of C.slice()) for (const r of rects) { const ox0 = Math.max(c[0], r[0]), ox1 = Math.min(c[2], r[2]), oy0 = Math.max(c[1], r[1]), oy1 = Math.min(c[3], r[3]);
        if (ox1 - ox0 > 0.3 && (Math.abs(c[3] - r[1]) < 0.02 || Math.abs(r[3] - c[1]) < 0.02)) C.push([ox0, Math.min(c[1], r[1]), ox1, Math.max(c[3], r[3])]); else if (oy1 - oy0 > 0.3 && (Math.abs(c[2] - r[0]) < 0.02 || Math.abs(r[2] - c[0]) < 0.02)) C.push([Math.min(c[0], r[0]), oy0, Math.max(c[2], r[2]), oy1]); if (C.length > 400) break; }
    wide = Math.max(...C.map(r => Math.min(r[2] - r[0], r[3] - r[1]))); }
  // what a flat must meet: a living room fits, facade at least minFac, sun, not deeper than maxDep from its facade, not over aMax
  const sides = new Set(E.filter(e => e.side && e.open > 0.5).map(e => e.side)), ys = P.map(q => q[1]), dep = Math.max(...ys) - Math.min(...ys);
  if (fpIsApt(fn)) { if (!rooms || wide < set.minLiv + set.wApt - 1e-6) bad.push("narrow"); else if (facMax < (set.minFac || 0) - 1e-6) bad.push("facade");
    if (!sides.has("l") && !sides.has("r") && dep > (sides.has("f") && sides.has("b") ? 2 : 1) * set.maxDep + 0.01) bad.push("deep"); if (net > (set.aMax || 1e9)) bad.push("big"); if (sunKnown ? sun < set.sunH - 1e-6 : runs.length === 0) bad.push("sun"); }
  return { k, poly: P, holes: loops.slice(1), facMax, dep, gross, net: Math.max(0, net), fac: runs.reduce((a, b) => a + b, 0), runs, rooms, sun: sunKnown ? sun : null, auto, fn, bad };
}
// a polygon cut by a line: the part where (q - p) . n >= 0 stays
function fpClipHP(P, px, py, nx, ny) { const O = [], n = P.length; for (let i = 0; i < n; i++) { const a = P[i], b = P[(i + 1) % n], da = (a[0] - px) * nx + (a[1] - py) * ny, db = (b[0] - px) * nx + (b[1] - py) * ny;
    if (da >= -1e-9) O.push(a); if ((da > 1e-9 && db < -1e-9) || (da < -1e-9 && db > 1e-9)) { const k = da / (da - db); O.push([a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k]); } } return O; }
// several outlines that share edges become one (the largest loop)
function fpUnionPolys(L) { if (L.length === 1) return fpwTidy(L[0]); const pts = L.flat(), E = new Map(), q = v => Math.round(v * 1000), key = (a, b) => q(a[0]) + "," + q(a[1]) + ">" + q(b[0]) + "," + q(b[1]);
  for (const P0 of L) { const P = fpwDense(P0, pts); P.forEach((a, i) => { const b = P[(i + 1) % P.length]; if (q(a[0]) === q(b[0]) && q(a[1]) === q(b[1])) return; const r = key(b, a); if (E.has(r)) E.delete(r); else E.set(key(a, b), [a, b]); }); }
  const from = new Map(); for (const e of E.values()) from.set(q(e[0][0]) + "," + q(e[0][1]), e); let best = null; const used = new Set();
  for (const e0 of E.values()) { if (used.has(e0)) continue; const loop = []; let e = e0, n = 0; while (e && !used.has(e) && n++ < 2000) { used.add(e); loop.push(e[0]); e = from.get(q(e[1][0]) + "," + q(e[1][1])); } if (loop.length >= 3 && (!best || Math.abs(fpArea(loop)) > Math.abs(fpArea(best)))) best = loop; }
  return best ? fpwTidy(best) : null; }
// the building keeps its own shape: every cell of the plan is cut to the true outline (B.out) and to the walls of the wings that
// stand before this one (B.clip). Only when the outline is not simply the plan's box
const fpNeedsClip = B => !!(B?.out && B.out.length > 2 && ((B.fit ?? 1) < 0.995 || B.clip?.length));
function fpClipCells(rects, cx) { const B = cx.B, out = B.out.map(p => [p[0] - cx.x0, p[1]]), parts = [];
  for (const r of rects) { let P = out; for (const [px, py, nx, ny] of [[r[0], 0, 1, 0], [r[2], 0, -1, 0], [0, r[1], 0, 1], [0, r[3], 0, -1]]) { P = fpClipHP(P, px, py, nx, ny); if (P.length < 3) break; }
    for (const c of B.clip || []) { if (P.length < 3) break; P = fpClipHP(P, c.p[0] - cx.x0, c.p[1], c.n[0], c.n[1]); }
    if (P.length >= 3) { P = fpwTidy(P); if (P.length >= 3 && Math.abs(fpArea(P)) > 0.3) parts.push(P); } }
  if (!parts.length) return null; const U = fpUnionPolys(parts); return U && U.length >= 3 && Math.abs(fpArea(U)) > 0.5 ? (fpArea(U) < 0 ? U.reverse() : U) : null; }
// ---- a section whose two long facades are not parallel: the flats of each side stand square to their own facade (on its grid lines,
// or where the building's axes meet it); the corridor takes the shape left between the two rows, at least corW wide
function fpPolyShare(P, Q) { let s = 0; for (let i = 0; i < P.length; i++) { const a = P[i], b = P[(i + 1) % P.length], dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy); if (l < 1e-6) continue; const ux = dx / l, uy = dy / l;
    for (let j = 0; j < Q.length; j++) { const c = Q[j], e = Q[(j + 1) % Q.length]; if (Math.abs((c[0] - a[0]) * uy - (c[1] - a[1]) * ux) > 0.03 || Math.abs((e[0] - a[0]) * uy - (e[1] - a[1]) * ux) > 0.03) continue;
      const t0 = (c[0] - a[0]) * ux + (c[1] - a[1]) * uy, t1 = (e[0] - a[0]) * ux + (e[1] - a[1]) * uy; s += Math.max(0, Math.min(l, Math.max(t0, t1)) - Math.max(0, Math.min(t0, t1))); } } return s; }
function fpPolyFac(cx) { const B = cx.B; if (!fpNeedsClip(B)) return null; let R = fpClipHP(fpClipHP(fpRegion(B), cx.x0, 0, 1, 0), cx.x0 + cx.S, 0, -1, 0); if (R.length < 3) return null; R = fpwTidy(R.map(([x, y]) => [x - cx.x0, y])); if (R.length < 3) return null; if (fpArea(R) < 0) R.reverse();
  const OL = B.out, onOut = (a, b) => { const mx = (a[0] + b[0]) / 2 + cx.x0, my = (a[1] + b[1]) / 2; return OL.some((c, i) => { const e = OL[(i + 1) % OL.length], dx = e[0] - c[0], dy = e[1] - c[1], l2 = dx * dx + dy * dy || 1, t = Math.max(0, Math.min(1, ((mx - c[0]) * dx + (my - c[1]) * dy) / l2)); return Math.hypot(mx - c[0] - dx * t, my - c[1] - dy * t) < 0.12; }); };
  let F = null, K = null; R.forEach((a, i) => { const b = R[(i + 1) % R.length], dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy); if (l < 2 || !onOut(a, b)) return; const oy = -dx / l; if (oy < -0.5 && (!F || l > F.l)) F = { a, b, l }; if (oy > 0.5 && (!K || l > K.l)) K = { a, b, l }; });
  if (!F || !K) return null; for (const E of [F, K]) { E.e = [(E.b[0] - E.a[0]) / E.l, (E.b[1] - E.a[1]) / E.l]; E.n = [-E.e[1], E.e[0]]; }       // n: into the building
  return { R, F, K, slant: Math.abs(F.e[1]) > 0.03 || Math.abs(K.e[1]) > 0.03 }; }
// where walls stand along facade E (distance from its start): its own grid lines (lay.fg), else where the building's axes meet it
function fpPolyTs(E, cx, cur) { const out = [];
  for (const g of cx.fg || []) { const a = [g.a[0] - cx.x0, g.a[1]], b = [g.b[0] - cx.x0, g.b[1]], l = Math.hypot(b[0] - a[0], b[1] - a[1]); if (l < 0.5) continue; const ge = [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
    if (Math.abs(ge[0] * E.e[1] - ge[1] * E.e[0]) > 0.02 || Math.abs((a[0] - E.a[0]) * E.e[1] - (a[1] - E.a[1]) * E.e[0]) > 0.15) continue; const st = Math.max(0.5, +g.step || cx.set.bay);
    for (let v = 0; v < l - 0.3; v += st) out.push((a[0] + ge[0] * v - E.a[0]) * E.e[0] + (a[1] + ge[1] * v - E.a[1]) * E.e[1]); out.push((b[0] - E.a[0]) * E.e[0] + (b[1] - E.a[1]) * E.e[1]); }
  if (!out.length && Math.abs(E.e[0]) > 0.3) { const G = cur && cur.mode !== "poly" && cur.G ? cur.G : fpGrids(cx.S, cx.set)[0]?.G || []; for (const x of G) out.push((x - E.a[0]) / E.e[0]); }
  return [...new Set(out.map(fpR))].filter(t => t > 0.3 && t < E.l - 0.3).sort((m, n) => m - n); }
// the walls of one row: k = every k-th line (going away from the staircase), half = bays halved; no flat narrower than minW along the facade
function fpPolyCuts(T, len, st, k, half, minW) { const ev = L => L.filter((_, i) => (i + 1) % k === 0); let L;
  if (st) L = [...ev(T.filter(t => t < st[0] - 0.01).reverse()), ...ev(T.filter(t => t > st[1] + 0.01))]; else L = ev(T); L.sort((m, n) => m - n);
  if (half) { const b = [0, ...(st ? [...L, ...st] : L).sort((m, n) => m - n), len], M = []; for (let i = 0; i + 1 < b.length; i++) { if (st && Math.abs(b[i] - st[0]) < 1e-6 && Math.abs(b[i + 1] - st[1]) < 1e-6) continue; if ((b[i + 1] - b[i]) / 2 >= minW - 1e-6) M.push(fpR((b[i] + b[i + 1]) / 2)); } L = [...L, ...M].sort((m, n) => m - n); }
  let C = [...new Set([...L, ...(st || [])].map(fpR))].sort((m, n) => m - n), isSt = t => st && st.some(v => Math.abs(v - t) < 1e-6);
  for (let it = 0; it < 60; it++) { const b = [0, ...C, len]; let w = -1; for (let i = 0; i + 1 < b.length; i++) { if (st && Math.abs(b[i] - st[0]) < 1e-6) continue; if (b[i + 1] - b[i] < minW - 1e-6) { w = i; break; } } if (w < 0) break;
    const left = w > 0 && !isSt(b[w]) ? b[w] : null, right = w + 1 < b.length - 1 && !isSt(b[w + 1]) ? b[w + 1] : null; const drop = left != null && (right == null || b[w] - b[w - 1] < b[w + 2] - b[w + 1]) ? left : right; if (drop == null) return null; C = C.filter(t => t !== drop); }
  return C; }
function fpPolyOpts(type, cx, cur, sides) {
  if (type === "row" || type === "tower") return []; const P = fpPolyFac(cx); if (!P || !P.slant) return [];
  const { R, F, K } = P, set = cx.set, minW = Math.max(set.minFac || 0, set.minLiv + set.wOut), cw = set.corW || 2, out = [];
  const clip = (Q, pt, n) => Q.length >= 3 ? fpClipHP(Q, pt[0], pt[1], n[0], n[1]) : [], at = (E, t, d) => [E.a[0] + E.e[0] * t + E.n[0] * d, E.a[1] + E.e[1] * t + E.n[1] * d], neg = v => [-v[0], -v[1]];
  const dist = (E, v) => (v[0] - E.a[0]) * E.n[0] + (v[1] - E.a[1]) * E.n[1];
  let d = set.maxDep, C0 = null; for (; d >= 4 - 1e-6; d -= 0.25) { C0 = clip(clip(R, at(F, 0, d), F.n), at(K, 0, d), K.n); if (C0.length >= 3 && Math.abs(fpArea(C0)) > 2 && Math.min(...C0.map(v => dist(F, v) + dist(K, v) - 2 * d)) >= cw - 0.02) break; }
  if (d < 4 - 1e-6) return []; d = fpR(d);
  const strip = E => clip(R, at(E, 0, d), neg(E.n)), piece = (S0, E, lo, hi) => { let Q = S0; if (lo != null) Q = clip(Q, at(E, lo, 0), E.e); if (hi != null) Q = clip(Q, at(E, hi, 0), neg(E.e)); Q = Q.length >= 3 ? fpwTidy(Q) : []; return Q.length >= 3 && Math.abs(fpArea(Q)) > 0.3 ? Q : null; };
  const ccw = Q => fpArea(Q) < 0 ? Q.slice().reverse() : Q, inner = (E, Q) => Q.filter(v => Math.abs(dist(E, v) - d) < 0.03).map(v => v[0]);
  for (const s of sides) { const E = s === "f" ? F : K, O = s === "f" ? K : F, TE = fpPolyTs(E, cx, cur), TO = fpPolyTs(O, cx, cur);
    let cands = [...new Set([...TE, ...TE.map(t => fpR(t - set.stW))])].filter(t => t >= minW - 1e-6 && t + set.stW <= E.l - minW + 1e-6).sort((a, b) => Math.abs(a + set.stW / 2 - E.l / 2) - Math.abs(b + set.stW / 2 - E.l / 2)).slice(0, 3);
    if (!cands.length && E.l >= set.stW + 2 * minW) cands = [fpR((E.l - set.stW) / 2)];
    for (const t0 of cands) for (const [k, half] of [[1, false], [2, false], [1, true]]) {
      const st = [t0, fpR(t0 + set.stW)], cE = fpPolyCuts(TE, E.l, st, k, half, minW), cO = fpPolyCuts(TO, O.l, null, k, half, minW); if (!cE || !cO) continue;
      const rows = [[E, cE, st], [O, cO, null]].map(([E2, cuts, sc]) => { const S0 = strip(E2), b = [null, ...cuts, null], res = []; for (let i = 0; i + 1 < b.length; i++) { const Q = piece(S0, E2, b[i], b[i + 1]); if (Q) res.push({ Q, E: E2, st: !!sc && b[i] === sc[0] && b[i + 1] === sc[1] }); } return res; });
      const stp = rows[0].find(q => q.st); if (!stp) continue; let stair = stp.Q, lobby = null; if (set.stD < d - 0.3) { stair = piece(clip(stp.Q, at(E, 0, set.stD), neg(E.n)), E, null, null); lobby = piece(clip(stp.Q, at(E, 0, set.stD), E.n), E, null, null); if (!stair) continue; }
      const flats = { F: rows[s === "f" ? 0 : 1].filter(q => !q.st), K: rows[s === "f" ? 1 : 0].filter(q => !q.st) }; if (!flats.F.length || !flats.K.length) continue;
      // the corridor stops before the ends: past the last doors its ends go to the end flats, split between the two rows
      let C = C0.slice(); const cx0 = Math.min(...C.map(v => v[0])), cx1 = Math.max(...C.map(v => v[0])), byX = L => L.slice().sort((a, b) => Math.min(...a.Q.map(v => v[0])) - Math.min(...b.Q.map(v => v[0])));
      const lF = byX(flats.F), lK = byX(flats.K), A = [K.n[0] - F.n[0], K.n[1] - F.n[1]], c0 = -(K.a[0] * K.n[0] + K.a[1] * K.n[1]) + (F.a[0] * F.n[0] + F.a[1] * F.n[1]), aa = A[0] * A[0] + A[1] * A[1], mid = [-c0 * A[0] / aa, -c0 * A[1] / aa];
      let ok = true; const give = (Cp, fF, fK) => { if (!Cp || Cp.length < 3 || Math.abs(fpArea(Cp)) < 0.05) return; for (const [f, sg] of [[fF, 1], [fK, -1]]) { const H = clip(Cp, mid, [A[0] * sg, A[1] * sg]); if (H.length < 3 || Math.abs(fpArea(H)) < 0.05) continue; const U = fpUnionPolys([ccw(f.Q), ccw(fpwTidy(H))]);
          if (!U || Math.abs(Math.abs(fpArea(U)) - Math.abs(fpArea(f.Q)) - Math.abs(fpArea(H))) > 0.3) { ok = false; return; } f.Q = U; f.end = true; } };
      const xL = Math.min(Math.max(...inner(F, lF[0].Q)), Math.max(...inner(K, lK[0].Q))) - 1.2, xR = Math.max(Math.min(...inner(F, lF[lF.length - 1].Q)), Math.min(...inner(K, lK[lK.length - 1].Q))) + 1.2;
      if (!(xR - xL > set.stW)) continue;
      if (xL > cx0 + 0.05) { give(clip(C, [xL, 0], [-1, 0]), lF[0], lK[0]); C = clip(C, [xL, 0], [1, 0]); }
      if (xR < cx1 - 0.05) { give(clip(C, [xR, 0], [1, 0]), lF[lF.length - 1], lK[lK.length - 1]); C = clip(C, [xR, 0], [-1, 0]); }
      if (!ok || C.length < 3) continue; C = fpwTidy(C); if (lobby) { const U = fpUnionPolys([ccw(C), ccw(lobby)]); if (!U || Math.abs(Math.abs(fpArea(U)) - Math.abs(fpArea(C)) - Math.abs(fpArea(lobby))) > 0.3) continue; C = U; }
      const U = [{ k: "st", poly: ccw(stair) }, { k: "co", poly: ccw(C) }, ...flats.F.map((f, i) => ({ k: "pf" + i, poly: ccw(f.Q), dep: d, ...(f.end ? { end: true } : {}) })), ...flats.K.map((f, i) => ({ k: "pb" + i, poly: ccw(f.Q), dep: d, ...(f.end ? { end: true } : {}) }))];
      const xs = stair.map(v => v[0]); out.push({ type, mode: "poly", side: s, xs0: fpR(Math.min(...xs)), xs1: fpR(Math.max(...xs)), G: [0, fpR(cx.S)], df: [], db: [], mg: [], pk: [s, t0, k, half ? 1 : 0, d].join("|"), units: { t: U, g: U } }); } }
  return out; }
// all units of a section on one level ("t" typical, "g" ground)
// lev: "g" ground, "t" the typical floor, or a floor number (1 = first above ground): that floor's own plan when it has one
// (p.own[n] for a typical plan, p.units.fl[n] for a plan copied from Forma), else the typical one
const fpHasOwn = (p, n) => !!(p.type === "copy" ? p.units?.fl?.[n] : p.own?.[n]);
function fpSecUnits(p, cx, lev) {
  const num = typeof lev === "number", sl = lev === "g" ? "g" : "t";
  if (p.type === "copy") { const own = num && p.units?.fl?.[lev]; return (own || p.units?.[sl] || p.units?.t || []).map((q, i) => { const k = q.k || "c" + i, m = fpMeasure(k, [q.poly], cx, sl, null);
    // a flat whose shape was changed here (q.au) is named again from its facade and area; one from Forma keeps Forma's name
    m.auto = q.au && fpIsApt(q.fn) ? "a" + Math.max(1, Math.min(4, m.rooms || 1)) : q.fn; m.fn = (own ? p.ffn?.[lev] : lev === "g" ? p.gfn : p.fn)?.[k] || m.auto; m.rects = null; if (!fpIsApt(m.fn)) m.bad = []; return m; }); }
  if (p.mode === "poly") { const sl = lev === "g" ? "g" : "t", L = p.units?.[sl] || p.units?.t || [];
    const out = L.map(q => { const m = fpMeasure(q.k, [q.poly], cx, sl, sl === "g" ? p.gfn : p.fn, null); m.rects = null; m.bad = m.bad.filter(b => b !== "deep"); if (q.dep != null) m.dep = q.dep;
      if (fpIsApt(m.fn) && !q.end && q.dep > cx.set.maxDep + 0.01) m.bad.push("deep"); if (!fpIsApt(m.fn)) m.bad = []; return m; });
    const core = out.filter(u => fpCore(u.k)); for (const u of out) if (fpIsApt(u.fn) && core.reduce((a, c) => a + fpPolyShare(u.poly, c.poly), 0) < 0.9) u.bad.push("access"); out.meta = null; return out; }
  if (num) { p = p.own?.[lev] || p; lev = "t"; }
  let geo = null; if (fpNeedsClip(cx.B)) { let Q = fpRegion(cx.B); Q = fpClipHP(fpClipHP(Q, cx.x0, 0, 1, 0), cx.x0 + cx.S, 0, -1, 0); const A = Math.abs(fpArea(Q)); if (Q.length >= 3 && A > 4) { let cy = 0, a6 = 0; for (let i = 0; i < Q.length; i++) { const a = Q[i], b = Q[(i + 1) % Q.length], cr = a[0] * b[1] - b[0] * a[1]; cy += (a[1] + b[1]) * cr; a6 += cr; } geo = { dep: A / cx.S, yc: Math.max(3.4, Math.min(cx.D - 3.4, cy / (3 * a6))) }; } }
  const R = fpGeom({ ...p, mg: (p.mg || []).map(m => m.slice()) }, cx.S, cx.D, cx.set, lev === "g", { l: cx.endL, r: cx.endR, geo });
  const clip = fpNeedsClip(cx.B), out = Object.keys(R).sort().map(k => { let loops = fpTrace(R[k]); if (clip) { const P = fpClipCells(R[k], cx); if (!P) return null; loops = [P]; }
    const m = fpMeasure(k, loops, cx, lev, lev === "g" ? p.gfn : p.fn, R[k]); m.rects = R[k]; return m; }).filter(Boolean); out.meta = R.meta || null;
  // a flat must touch the corridor or the staircase (a door)
  if (p.type !== "row") { const core = out.filter(u => fpCore(u.k)).flatMap(u => u.rects); for (const u of out) if (!fpCore(u.k) && u.fn !== "st" && u.fn !== "co" && fpShare(u.rects, core) < 0.9) u.bad.push("access"); }
  return out;
}
// joins flats that cannot be flats on their own (no 2 h of sun, no room for a living room) with a neighbour; returns how many joins
function fpAutoJoin(p, cx) {
  if (p.mode === "poly") return 0; let n = 0;
  for (let it = 0; it < 8; it++) {
    const U = fpSecUnits(p, cx, "t"), bad = U.find(u => u.bad.some(b => b !== "deep" && b !== "big" && b !== "access") && fpIsApt(u.fn)); if (!bad) break;
    let best = null; for (const v of U) { if (v === bad || fpCore(v.k) || !fpIsApt(v.fn)) continue; const s = fpShare(bad.rects, v.rects); if (s < 1) continue;
      const sc = (v.bad.some(b => b !== "deep" && b !== "big" && b !== "access") ? 0 : 100) + (v.k[0] !== bad.k[0] ? 20 : 0) + s; if (!best || sc > best.sc) best = { v, sc }; }
    if (!best) break; (p.mg ||= []).push([bad.k, best.v.k]); n++;
  }
  return n;
}
// floor heights of a section, ground first: Forma's unless the number of floors or a height was set by hand (p.nf, p.gh, p.fh)
function fpFloors(B, p) { const n = Math.max(1, Math.round(p?.nf || B.floors || 1)), gh = p?.gh > 0 ? p.gh : B.hts?.[0] || 3, fh = p?.fh > 0 ? p.fh : B.hts?.[1] || B.hts?.[0] || 3; return [gh, ...Array(n - 1).fill(fh)]; }
// what a section holds: for the option list and the numbers
function fpSecStats(p, cx, floors) {
  const out = { units: 0, types: {}, net: 0, kom: 0, cor: 0, stair: 0, gross: cx.S * cx.D * floors, bad: 0 };
  const cnts = new Map([["g", Math.min(1, floors)]]); for (let i = 1; i < floors; i++) { const k = fpHasOwn(p, i) ? i : "t"; cnts.set(k, (cnts.get(k) || 0) + 1); }
  for (const [lev, cnt] of cnts) { if (!cnt) continue;
    for (const u of fpSecUnits(p, cx, lev)) {
      if (u.fn === "st") { out.stair += u.gross * cnt; continue; }
      if (u.fn === "co") { out.cor += u.net * cnt; continue; }
      if (fpIsApt(u.fn)) { out.units += cnt; out.net += u.net * cnt; if (u.bad.length) out.bad += cnt; }
      else if (u.fn === "kom") out.kom += u.net * cnt; else out.net += 0;
      out.types[u.fn] = (out.types[u.fn] || 0) + cnt; (out.areas ||= {})[u.fn] = (out.areas[u.fn] || 0) + u.net * cnt; } }
  return out;
}

// ---------- suggestions ----------
// structural grids of a section: 6.5 m bays, a 4 m stair bay near the middle, what is left over at an end, beside the stair or spread
function fpGrids(S, set) {
  const out = [], seen = new Set(), n = Math.max(0, Math.floor((S - set.stW) / set.bay + 1e-6)), r = S - set.stW - n * set.bay;
  const push = (bays, si, note) => { const G = [0]; for (const b of bays) G.push(fpR(G[G.length - 1] + b)); G[G.length - 1] = fpR(S); const k = G.join(",") + "|" + si; if (!seen.has(k)) { seen.add(k); out.push({ G, xs0: G[si], xs1: G[si + 1], note }); } };
  for (const j of [...new Set([Math.floor(n / 2), Math.ceil(n / 2)])]) {
    const A = Array(j).fill(set.bay), C = Array(n - j).fill(set.bay);
    if (r < 0.05) { push([...A, set.stW, ...C], j, "6.5 m grid"); continue; }
    if (n > 0) { const b = (S - set.stW) / n; push([...Array(j).fill(b), set.stW, ...Array(n - j).fill(b)], j, `even bays ${b.toFixed(2)} m`); }
    if (r >= 2) { push([r, ...A, set.stW, ...C], j + 1, `${r.toFixed(2)} m bay at the start`); push([...A, set.stW, ...C, r], j, `${r.toFixed(2)} m bay at the end`);
      push([...A, r, set.stW, ...C], j + 1, `${r.toFixed(2)} m bay beside the stair`); }
    else if (n === 0) push([r / 2, set.stW, r / 2].filter(v => v > 0.01), r > 0.02 ? 1 : 0, "stair only");
    else push([...A, set.stW + r, ...C], j, `wider stair bay ${(set.stW + r).toFixed(2)} m`);
  }
  return out;
}
// which side is more to the north: B.nf = compass bearing (degrees) the "f" side looks at
const fpNorthSide = B => Math.cos((B?.nf ?? 180) * Math.PI / 180) > 0 ? "f" : "b";
function fpAutoType(B) { if (!B) return "ew"; if (B.L / B.D < 1.45 && B.D >= 16 && B.L <= 32) return "tower"; const c = Math.abs(Math.cos((B.nf ?? 180) * Math.PI / 180)); return c > 0.7 ? "north" : "ew"; }
function fpStairOk(cx, side, a, b) { const s = fpSamples(cx, side, a, b, "t"); return s.filter(v => v == null || v >= 0).length >= s.length * 0.75; }
// every k-th grid line going away from the stair
const fpEvery = (lines, k) => lines.filter((_, i) => (i + 1) % k === 0);
// walls between flats go through the whole depth: the row beside the stair has the same lines as the row opposite it
const fpSync = p => { if (p.type !== "row" && p.type !== "copy") p.db = (p.df || []).filter(x => x < p.xs0 - 0.5 || x > p.xs1 + 0.5); return p; };
// division lines thinned so no unit is narrower than a living room needs; the lines in keep (the stair bay) stay
function fpThin(d, S, keep, minW) { const out = keep.filter(x => x > minW - 1e-6 && x < S - minW + 1e-6);
  for (const x of [...new Set(d.map(fpR))].sort((a, b) => a - b)) if (x > minW - 1e-6 && x < S - minW + 1e-6 && out.every(o => Math.abs(o - x) > minW - 1e-6)) out.push(x); return out.sort((a, b) => a - b); }
// the options for one section, best first. pin: { st, df, db } keeps what the user set by hand
function fpOptions(type, cx, pin, cur) {
  const set = cx.set, S = cx.S, D = cx.D, out = [], seen = new Set();
  let want = null; if (fpNeedsClip(cx.B)) { const Q = fpClipHP(fpClipHP(fpRegion(cx.B), cx.x0, 0, 1, 0), cx.x0 + S, 0, -1, 0); if (Q.length >= 3) want = Math.abs(fpArea(Q)); }
  const push = (p, note) => {
    p = { type, mode: "mid", side: "b", df: [], db: [], tl: false, tr: false, mg: [], fn: {}, gfn: {}, ...p }; p.df = [...new Set(p.df.map(fpR))].sort((a, b) => a - b); p.db = [...new Set(p.db.map(fpR))].sort((a, b) => a - b);
    if (cur) { p.fn = { ...cur.fn }; p.gfn = { ...cur.gfn }; for (const k of ["c0", "c1", "ym", "sd", "stn", "cxL", "cxR", "nf", "gh", "fh", "stFix"]) if (cur[k] != null) p[k] = cur[k]; }
    const joined = fpAutoJoin(p, cx), sig = JSON.stringify([p.mode, p.side, p.xs0, p.xs1, p.df, p.db, p.tl, p.tr, p.mg, p.pk || ""]); if (seen.has(sig)) return; seen.add(sig);
    const U = fpSecUnits(p, cx, "t"), apts = U.filter(u => fpIsApt(u.fn)), bad = apts.filter(u => u.bad.length).length;
    if (want != null && Math.abs(U.reduce((a, u) => a + Math.abs(fpArea(u.poly)), 0) - want) > 1) return;      // in a building cut to its outline: a division that leaves a part without a unit is not offered
    const mix = {}; for (const u of apts) mix[u.fn] = (mix[u.fn] || 0) + 1;
    out.push({ p, note, joined, bad, thin: apts.filter(u => u.facMax < (set.minFac || 0) - 1e-6).length, sun: apts.filter(u => u.bad.includes("sun")).length, n: apts.length, mix, net: apts.reduce((a, u) => a + u.net, 0), score: bad * 1000 + joined * 5 - 100 * apts.reduce((a, u) => a + u.net, 0) / (S * D) - 0.3 * apts.length + 30 * apts.filter(u => u.net > (set.aMax || 1e9)).length + (/even bays|wider stair/.test(note || "") ? 0.5 : 0) });
  };
  if (type === "row") {
    for (const w of [set.bay, S / Math.max(1, Math.round(S / set.bay)), set.bay * 1.25, set.bay * 0.85]) { const n = Math.max(1, Math.round(S / w)), df = pin?.df || []; if (!pin?.df) { if (Math.abs(w - set.bay) < 1e-6) for (let x = w; x < S - 2.4; x += w) df.push(x); else for (let i = 1; i < n; i++) df.push(S * i / n); }
      push({ df, G: [0, ...df, S] }, `${df.length + 1} houses`); }
    { const t = out.filter(o => !o.thin); if (t.length) { out.length = 0; out.push(...t); } }
    { const ok = out.filter(o => !o.sun); if (ok.length) return ok.sort((a, b) => a.score - b.score); }
    return out.sort((a, b) => a.score - b.score);
  }
  const north = fpNorthSide(cx.B), sides = type === "north" || type === "tower" ? [north] : ["b", "f"];
  let grids = fpGrids(S, set); if (pin?.st) grids = [{ G: pin.G || grids[0].G, xs0: pin.st[0], xs1: pin.st[1], note: "stair set by hand" }];
  const fine = new Set();
  const FG = cx.fgx || [], fgMid = (A) => { const M = []; for (let i = 0; i + 1 < A.length; i++) M.push(fpR((A[i] + A[i + 1]) / 2)); return M; };
  if (FG.length && !pin?.df) { const minW = Math.max(set.minLiv + set.wOut, set.minFac || 0), F = [0, ...FG, S];        // grid lines added along a facade: the staircase starts on one of them and the walls stand on them
    const st0 = pin?.st ? [pin.st] : F.filter(x => x + set.stW <= S + 1e-6).map(x => [x, fpR(x + set.stW)]).sort((m, k) => Math.abs(m[0] + set.stW / 2 - S / 2) - Math.abs(k[0] + set.stW / 2 - S / 2)).slice(0, 4);
    for (const [xs0, xs1] of st0) for (const side of (pin?.side ? [pin.side] : sides)) { if (!fpStairOk(cx, side, xs0, xs1)) continue;
      const out1 = FG.filter(x => x < xs0 - minW + 1e-6 || x > xs1 + minW - 1e-6), G = [...new Set([0, fpR(S), xs0, xs1, ...FG])].sort((m, k) => m - k);
      const sets = [fpThin(out1, S, [xs0, xs1], minW), fpThin(out1, S, [xs1], minW), fpThin(fpEvery(out1, 2), S, [xs0, xs1], minW), fpThin([...out1, ...fgMid([0, ...out1, xs0]), ...fgMid([xs1, ...out1, S])].filter(x => x < xs0 - minW + 1e-6 || x > xs1 + minW - 1e-6), S, [xs0, xs1], minW)];
      for (const df of sets) for (const ends of [false, true]) push(fpSync({ G, xs0, xs1, side, type, mode: "mid", df, tl: ends, tr: ends }), "facade grid"); } }
  for (const g of grids) for (const side of (pin?.side ? [pin.side] : sides)) {
    if (!fpStairOk(cx, side, g.xs0, g.xs1)) continue;
    const L = g.G.filter(v => v > 0.01 && v < g.xs0 - 0.01).reverse(), Rr = g.G.filter(v => v > g.xs1 + 0.01 && v < S - 0.01), base = { G: g.G, xs0: g.xs0, xs1: g.xs1, side };
    const fronts = pin?.df ? [pin.df] : [], backs = pin?.db ? [pin.db] : [];
    const minW = Math.max(set.minLiv + set.wOut, set.minFac || 0);
    if (!pin?.df) for (const k of [1, 2, 3]) for (const slot of ["own", "left", "none"]) { if ((k === 3 && slot !== "none") || (slot === "own" && g.xs1 - g.xs0 < minW - 1e-6)) continue; fronts.push(fpThin([...fpEvery(L, k), ...fpEvery(Rr, k)], S, slot === "own" ? [g.xs0, g.xs1] : slot === "left" ? [g.xs1] : [], minW)); }
    if (!pin?.db) for (const k of [1, 2, 3, 9]) backs.push(fpThin([...fpEvery(L, k), ...fpEvery(Rr, k)], S, [], minW).filter(x => x < g.xs0 - minW + 1e-6 || x > g.xs1 + minW - 1e-6));
    if (type === "north") {
      // stair in the north, flats through the depth or to the south: two per landing, or a gallery along the north facade
      push(fpSync({ ...base, type, mode: "mid", df: pin?.df || [], tl: true, tr: true, mg: [["f0", "tl"]] }), "2 flats per landing · " + g.note);
    }
    // corridors stay inside: the facade is for the units (no galleries along a facade)
    for (const d of fronts) for (const ends of [false, true]) push(fpSync({ ...base, type, mode: "mid", df: d, tl: ends, tr: ends }), g.note);
    // the facade divided by flat width, not by the grid: as many flats as fit at the smallest width (1 room), then at one bay (2 rooms); the axes follow these walls
    if (!pin?.df) for (const w of [...new Set([minW, Math.max(minW, set.bay)])]) for (const keep of [[g.xs0, g.xs1], [g.xs1], [g.xs0], []]) {
      if (keep.length === 2 && g.xs1 - g.xs0 < minW - 1e-6) continue; const kk = keep.filter(x => x > minW - 1e-6 && x < S - minW + 1e-6), cuts = [0, ...kk, S], df = kk.slice();
      for (let i = 0; i + 1 < cuts.length; i++) { const a = cuts[i], sp = cuts[i + 1] - a; if (keep.length === 2 && kk.length === 2 && i === 1) continue; const n = Math.floor(sp / w + 1e-6); for (let j = 1; j < n; j++) df.push(fpR(a + sp * j / n)); }
      for (let j = 0; j < df.length; j++) for (const e of [g.xs0, g.xs1]) if (Math.abs(df[j] - e) < 1.2 && e > 0.5 && e < S - 0.5) df[j] = e;      // a wall next to a staircase wall stands on it: no sliver between the two
      { const u = [...new Set(df.map(fpR))].sort((a, b) => a - b); df.length = 0; df.push(...u); } const key = side + "|" + g.xs0 + "|" + g.xs1 + "|" + df.join(","); if (fine.has(key)) continue; fine.add(key);
      for (const ends of [false, true]) push(fpSync({ ...base, G: [...new Set([0, fpR(S), g.xs0, g.xs1, ...df])].sort((a, b) => a - b), type, mode: "mid", df, tl: ends, tr: ends }), `flats of ${w} m`); }
  }
  if (!pin?.df && !pin?.st) for (const q of fpPolyOpts(type, cx, cur, pin?.side ? [pin.side] : sides)) push(q, "square to each facade");      // two facades that are not parallel: flats square to each, corridor between
  if (!out.length && !pin?.side && sides.length === 1) return fpOptions(type, cx, { ...(pin || {}), side: north === "f" ? "b" : "f" }, cur);      // no place for the stair in the north: the other side
  if (FG.length) { const ok = out.filter(o => { const A = [...new Set([0, S, o.p.xs0, o.p.xs1, ...FG])].sort((m, k) => m - k), Al = [...A, ...fgMid(A)]; return [...(o.p.df || []), ...(o.p.db || [])].every(x => Al.some(a => Math.abs(a - x) < 0.06)); });      // with facade grid lines: only divisions that follow them
    if (ok.length) { out.length = 0; out.push(...ok); } }
  { const ok = out.filter(o => !o.thin); if (ok.length) { out.length = 0; out.push(...ok); } }      // never a flat with less facade than set.minFac (4.5 m)
  { const ok = out.filter(o => !o.sun); if (ok.length && ok.length < out.length) { out.length = 0; out.push(...ok); } }      // a division that leaves a flat without its hours of sun is not offered (unless nothing else is possible)
  out.sort((a, b) => a.score - b.score || b.net - a.net); const res = out.slice(0, 60), per = {}; for (const o of res) per[o.n] = (per[o.n] || 0) + 1;
  for (const o of out.slice(60)) if ((per[o.n] || 0) < 2) { res.push(o); per[o.n] = (per[o.n] || 0) + 1; }      // every number of flats stays in the list, also beyond the best 60
  return res;
}
// a building as sections: equal lengths; n from the length (20 to 40 m each)
const fpMaxLen = (type, set) => type === "north" ? Math.min(set.maxLen, set.maxNorth || set.maxLen) : set.maxLen;      // north-facing sections are shorter
const fpSecRange = (L, set, type) => { const lo = Math.max(1, Math.ceil(L / fpMaxLen(type, set) - 1e-6)), hi = Math.max(lo, Math.floor(L / set.minLen + 1e-6)); return [lo, hi]; };
// where the sections of a building start and end: equal lengths, or lay.cut when the lines between them were moved by hand
const fpBounds = (B, lay) => { const n = lay.type === "copy" ? 1 : lay.n || 1; return n > 1 && lay.cut && lay.cut.length === n - 1 ? [0, ...lay.cut, B.L] : Array.from({ length: n + 1 }, (_, i) => B.L * i / n); };
function fpShift(p, d) { for (const k of ["xs0", "xs1", "cxL", "cxR"]) if (p[k] != null) p[k] = fpR(p[k] + d); for (const k of ["df", "db", "G"]) if (p[k]) p[k] = p[k].map(v => fpR(v + d)); if (p.mode === "poly" && p.units) for (const lv of ["t", "g"]) if (p.units[lv]) p.units[lv] = p.units[lv].map(q => ({ ...q, poly: q.poly.map(([x, y]) => [fpR(x + d), y]) })); }
// grid lines added along a facade (lay.fg) that run across the building (the facade lies along its length): their x in the plan
function fpFacX(B, lay) { const out = []; for (const g of lay?.fg || []) { const dx = g.b[0] - g.a[0], dy = g.b[1] - g.a[1], l = Math.hypot(dx, dy); if (l < 0.5 || Math.abs(dy) / l > 0.02) continue;
    const st = Math.max(0.5, +g.step || fp.set.bay), sg = Math.sign(dx); for (let v = 0; v < l - 0.3; v += st) out.push(fpR(g.a[0] + sg * v)); out.push(fpR(g.b[0])); } return [...new Set(out)].sort((m, n) => m - n); }
function fpCtx(B, lay, i) { const n = lay.n || 1, b = fpBounds(B, lay), j = Math.min(i, b.length - 2), cp = lay.type === "copy", S = cp ? B.L : b[j + 1] - b[j], x0 = cp ? 0 : b[j];
  return { S, D: B.D, x0, B, endL: i === 0 && B.ex?.l !== false, endR: (cp || i === n - 1) && B.ex?.r !== false, set: fp.set, fg: cp ? [] : lay.fg || [], fgx: cp ? [] : fpFacX(B, lay).map(x => fpR(x - x0)).filter(x => x > 0.5 && x < S - 0.5) }; }
// a plan copied from Forma may leave parts of the building without a unit: every such part becomes a unit of its own
function fpRegion(B) { let R = fpNeedsClip(B) ? B.out.map(p => p.slice()) : [[0, 0], [B.L, 0], [B.L, B.D], [0, B.D]];
  for (const [px, py, nx, ny] of [[0, 0, 1, 0], [B.L, 0, -1, 0], [0, 0, 0, 1], [0, B.D, 0, -1], ...(B.clip || []).map(c => [c.p[0], c.p[1], c.n[0], c.n[1]])]) { R = fpClipHP(R, px, py, nx, ny); if (R.length < 3) return [[0, 0], [B.L, 0], [B.L, B.D], [0, B.D]]; }
  R = fpwTidy(R); if (R.length < 3) return [[0, 0], [B.L, 0], [B.L, B.D], [0, B.D]]; return fpArea(R) < 0 ? R.reverse() : R; }
function fpCutUnits(B, U) { const cl = [[0, 0, 1, 0], [B.L, 0, -1, 0], [0, 0, 0, 1], [0, B.D, 0, -1], ...(B.clip || []).map(c => [c.p[0], c.p[1], c.n[0], c.n[1]])];
  return (U || []).map(q => { let P = q.poly; for (const [px, py, nx, ny] of cl) { P = fpClipHP(P, px, py, nx, ny); if (P.length < 3) return null; } P = fpwTidy(P); return P.length >= 3 && Math.abs(fpArea(P)) > 1 ? { ...q, poly: fpArea(P) < 0 ? P.reverse() : P } : null; }).filter(Boolean); }
function fpFillGaps(B, ex) { if (!ex) return ex; const R = fpRegion(B);
  const one = (U, tag) => { if (!U) return U; const W = U.flatMap(q => q.poly.map((a, i) => { const b = q.poly[(i + 1) % q.poly.length]; return [a[0], a[1], b[0], b[1]]; })), out = U.slice(); let n = 0;
    for (const F of fpwFaces(R, W)) { let cx = 0, cy = 0; for (const v of F) { cx += v[0]; cy += v[1]; } cx /= F.length; cy /= F.length; if (!fpIn(F, cx, cy)) { cx = (F[0][0] + F[1][0] + F[2][0]) / 3; cy = (F[0][1] + F[1][1] + F[2][1]) / 3; }
      if (Math.abs(fpArea(F)) < 2 || U.some(q => fpIn(q.poly, cx, cy))) continue; out.push({ k: "gap" + tag + (n++), poly: F, fn: "a2", prog: "LIVING_UNIT", gap: true, au: true }); } return out; };
  const res = { ...ex, g: one(ex.g, "g"), t: one(ex.t, "t") }; if (ex.fl) { res.fl = {}; for (const k in ex.fl) res.fl[k] = one(ex.fl[k], "f" + k); } return res; }
// a plan read from Forma, found again as a typical one (staircases, sections, axes, options), so it can be changed like one made here.
// src = the copied layout. Returns { lay, exact } or null (no staircase at a facade). exact = every flat is where Forma has it, same size.
const fpMid = P => { let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; for (const q of P) { x0 = Math.min(x0, q[0]); y0 = Math.min(y0, q[1]); x1 = Math.max(x1, q[0]); y1 = Math.max(y1, q[1]); } return [x0, y0, x1, y1]; };
const fpUMid = (u, ox) => { const r = u.rects && u.rects.length ? u.rects.reduce((a, r) => (r[2] - r[0]) * (r[3] - r[1]) > (a[2] - a[0]) * (a[3] - a[1]) ? r : a) : fpMid(u.poly); return [(r[0] + r[2]) / 2 + ox, (r[1] + r[3]) / 2]; };
function fpSameU(U, ox, F, used) { let same = 0, mine = 0; for (const u of U) { if (!fpIsApt(u.fn)) continue; mine++; const c = fpUMid(u, ox), a = Math.abs(fpArea(u.poly)), j = F.findIndex((q, k) => !used.has(k) && fpIn(q.poly, c[0], c[1]) && Math.abs(Math.abs(fpArea(q.poly)) - a) < Math.max(1, a * 0.04)); if (j >= 0) { used.add(j); same++; } } return [same, mine]; }
function fpSame(B, lay, T) {            // how many of Forma's flats (T) the layout has in the same place with the same area: [same, flats in Forma, flats in the layout]
  const F = (T || []).filter(q => fpIsApt(q.fn) && !q.gap), used = new Set(); let same = 0, mine = 0;
  lay.secs.forEach((p, i) => { const cx = fpCtx(B, lay, i), r = fpSameU(fpSecUnits(p, cx, "t"), cx.x0, F, used); same += r[0]; mine += r[1]; }); return [same, F.length, mine]; }
function fpAdopt(B, src) {
  const c0 = src?.secs?.[0]; if (!c0 || c0.type !== "copy" || !c0.units?.t) return null; const set = fp.set, T = c0.units.t.filter(q => !q.gap), D = B.D;
  const st = T.filter(q => q.fn === "st").map(q => fpMid(q.poly)).sort((a, b) => a[0] - b[0]); if (!st.length || st.some(r => r[1] > 0.8 && r[3] < D - 0.8)) return null;
  let type = fpAutoType(B); if (type === "tower" && st.length > 1) type = "ew"; const n = type === "tower" ? 1 : st.length, bbs = T.map(q => fpMid(q.poly)), cut = [];
  for (let i = 1; i < n; i++) { const lo = st[i - 1][2], hi = st[i][0], mid = (lo + hi) / 2; let best = null; for (const r of bbs) for (const x of [r[0], r[2]]) if (x > lo + 1 && x < hi - 1 && bbs.every(q => q[2] <= x + 0.05 || q[0] >= x - 0.05) && (best == null || Math.abs(x - mid) < Math.abs(best - mid))) best = x; cut.push(fpR(best ?? mid)); }
  const lay = { ...src, type, n, secs: [], cut: n > 1 ? cut : undefined, L: B.L, D, made: true, forma: c0 }; if (!lay.cut) delete lay.cut; const b = [0, ...cut, B.L];
  for (let i = 0; i < n; i++) lay.secs.push({ type, mode: "mid", side: "b", xs0: 0, xs1: set.stW, df: [], db: [], mg: [], fn: {}, gfn: {} });
  for (let i = 0; i < n; i++) { const cx = fpCtx(B, lay, i), x0 = b[i], S = b[i + 1] - b[i], r = type === "tower" ? st[0] : st[i], side = r[1] <= 0.8 ? "f" : "b", xs0 = fpR(Math.max(0, r[0] - x0)), xs1 = fpR(Math.min(S, r[2] - x0));
    const G = [...new Set([0, fpR(S), xs0, xs1, ...bbs.flatMap(q => [q[0], q[2]]).filter(x => x > x0 + 0.5 && x < x0 + S - 0.5).map(x => fpR(Math.round((x - x0) * 20) / 20))])].sort((m, k) => m - k);
    const F = T.filter(q => { const m = fpMid(q.poly), c = (m[0] + m[2]) / 2; return c >= x0 && c < x0 + S; }), O = fpOptions(type, cx, { st: [xs0, xs1], side, G }, null); if (!O.length) return null;
    const FA = F.filter(q => fpIsApt(q.fn)); let bp = null, bs = -1e9; for (const o of O) { const [same, mine] = fpSameU(fpSecUnits(o.p, cx, "t"), x0, FA, new Set()), sc = same * 10 - Math.abs(mine - FA.length); if (sc > bs) { bs = sc; bp = o.p; } }
    const p = JSON.parse(JSON.stringify(bp)), sd = r[3] - r[1]; if (Math.abs(sd - set.stD) > 0.05 && sd > 2 && sd < D - 1) p.sd = fpR(sd); p.stFix = true; lay.secs[i] = p;
    for (const [lev, key] of [["t", "fn"], ["g", "gfn"]]) { const src2 = c0.units[lev]; if (!src2) continue; for (const u of fpSecUnits(p, cx, lev)) { if (fpCore(u.k) || u.fn === "st" || u.fn === "co") continue; const c = fpUMid(u, x0), q = src2.find(q => !q.gap && fpIn(q.poly, c[0], c[1])); if (q && q.fn !== u.fn && q.fn !== "st" && q.fn !== "co") p[key][u.k] = q.fn; } } }
  const [same, forma, mine] = fpSame(B, lay, T); return { lay, exact: same === forma && mine === forma && forma > 0 && !Object.keys(c0.units.fl || {}).length, same, forma };
}
// the layout a building gets when it is read: Forma's own plan, as a typical one when it is one
function fpFirstLayout(B) { const lay = fpNewLayout(B); if (lay.type !== "copy") return lay; let A = null; try { A = fpAdopt(B, lay); } catch (e) { console.warn("fp adopt", e); } return A?.exact ? A.lay : lay; }
// a layout sent to Forma and read back in the new building's own frame: when it no longer lies on Forma's flats, it is found again from them
function fpRecheck(B, lay) { if (!lay?.chk) return lay; delete lay.chk; if (lay.type === "copy" || !B.exist?.t) return lay; try { const [same, forma] = fpSame(B, lay, B.exist.t); if (same === forma) return lay; const A = fpAdopt(B, fpNewLayout(B)); if (A?.exact) return { ...A.lay, name: lay.name, made: true }; } catch (e) { console.warn("fp recheck", e); } return lay; }
// a first layout for a building: its Forma unit plan when it has one, else the typical one for its shape and direction
function fpNewLayout(B, type, n) {
  const key = B.id, lay = { ids: B.ids || [B.id], name: B.name, type: type || (B.exist ? "copy" : fpAutoType(B)), n: 1, secs: [], L: B.L, D: B.D };
  if (lay.type === "copy") { lay.secs = [{ type: "copy", units: fpFillGaps(B, B.exist), fn: {}, gfn: {} }]; return lay; }
  const [lo, hi] = fpSecRange(B.L, fp.set, lay.type); lay.n = lay.type === "tower" ? 1 : Math.min(Math.max(n || lo, 1), Math.max(hi, lo, n || 1));
  for (let i = 0; i < lay.n; i++) { const o = fpOptions(lay.type, fpCtx(B, lay, i)); lay.secs.push(o[0] ? JSON.parse(JSON.stringify(o[0].p)) : { type: lay.type, mode: "mid", side: "b", xs0: 0, xs1: Math.min(fp.set.stW, B.L / lay.n), df: [], db: [], mg: [], fn: {}, gfn: {} }); }
  return lay;
}
function fpLayStats(B, lay) {
  const floors = Math.max(...lay.secs.map(p => fpFloors(B, p).length)), T = { units: 0, types: {}, areas: {}, net: 0, kom: 0, cor: 0, stair: 0, gross: 0, bad: 0, floors };
  lay.secs.forEach((p, i) => { const s = fpSecStats(p, fpCtx(B, lay, i), fpFloors(B, p).length); for (const k of ["units", "net", "kom", "cor", "stair", "gross", "bad"]) T[k] += s[k]; for (const k in s.types) T.types[k] = (T.types[k] || 0) + s.types[k]; for (const k in s.areas || {}) T.areas[k] = (T.areas[k] || 0) + s.areas[k]; });
  return T;
}
// does a plan copied from Forma follow the typical rules? a list of what does not
function fpCheckCopy(B, lay) {
  const why = [], cx = fpCtx(B, lay, 0), U = fpSecUnits(lay.secs[0], cx, "t"), set = fp.set;
  if (B.L > set.maxLen + 0.5) why.push(`${B.L.toFixed(1)} m long (over ${set.maxLen} m)`); else if (B.L < set.minLen - 0.5 && fpAutoType(B) !== "tower") why.push(`${B.L.toFixed(1)} m long (under ${set.minLen} m)`);
  const st = U.filter(u => u.fn === "st"); if (!st.length) why.push("no staircase"); else if (st.some(u => !u.runs.length)) why.push("staircase without a window");
  const bs = U.filter(u => fpIsApt(u.fn) && u.bad.includes("sun")).length, bf = U.filter(u => fpIsApt(u.fn) && (u.bad.includes("facade") || u.bad.includes("narrow"))).length;
  if (bs) why.push(`${bs} flat${bs > 1 ? "s" : ""} under ${set.sunH} h of sun`); if (bf) why.push(`${bf} flat${bf > 1 ? "s" : ""} without ${set.minLiv} m of facade`);
  return why;
}
// the function of a Forma unit as one of ours
function fpFnKey(id, prog) { const q = fpFns.find(x => x.id === id), nm = q?.name || String(id || "");
  for (const k in fp.map) if (fp.map[k] && fp.map[k] === id) return k;
  for (const k in FP_FN) if (FP_FN[k].re.test(nm)) return k;
  if (prog === "CORE") return "st"; if (prog === "CORRIDOR") return "co"; return id && q ? "x:" + id : "a2"; }
function fpAutoMap() { for (const k in FP_FN) if (!fp.map[k] || !fpFns.some(x => x.id === fp.map[k])) { const q = fpFns.find(x => FP_FN[k].re.test(x.name || "")); if (q) fp.map[k] = q.id; else delete fp.map[k]; } }
const fpPale = c => { const m = /^#?([0-9a-f]{6})$/i.exec(c || ""); if (!m) return true; const n = parseInt(m[1], 16); return (n >> 16) > 240 && ((n >> 8) & 255) > 240 && (n & 255) > 240; };
// colour of a function: Forma's own when the project has one that is not white, else ours
// Forma's own colours are softened towards white so the plan stays pastel
const fpSoft = c => { const m = /^#?([0-9a-f]{6})$/i.exec(c || ""); if (!m) return c; const n = parseInt(m[1], 16), ch = [n >> 16, (n >> 8) & 255, n & 255], t = (ch[0] + ch[1] + ch[2]) / 3 < 225 ? 0.55 : 0.2; return "#" + ch.map(v => Math.round(v + (255 - v) * t).toString(16).padStart(2, "0")).join(""); };
const fpCol = k => { const id = FP_FN[k] ? fp.map[k] : String(k).slice(2), c = id && fpFns.find(x => x.id === id)?.col; return c && !fpPale(c) ? fpSoft(c) : FP_FN[k]?.col || "#e6edf6"; };

// ---------- talking, keeping ----------
let fpBC = null, fpWinSeen = 0, fpSaveT = 0, fpLibScope = "studio", fpHist = [];
function fpChan() { if (!fpBC) try { fpBC = new BroadcastChannel("pupa-fp:" + Forma.getProjectId()); fpBC.onmessage = ev => (FP_WIN ? fpWinMsg : fpPanelMsg)(ev.data || {}); } catch (e) { console.warn("floor plans channel", e); } return fpBC; }
function fpPost(m) { try { fpChan()?.postMessage(m); } catch (e) { console.warn("floor plans post", e); } }
function fpSay(t) { if (FP_WIN) { const e = $("fpw_stat"); if (e) e.textContent = t.replace(/^Floor plans: /, ""); } else { try { status(t); } catch {} fpPost({ t: "msg", text: t }); } }
function fpLog(kind, data) { if (!FP_DEV || FP_WIN) return; fpHist.push({ t: new Date().toISOString().slice(11, 19), kind, data }); if (fpHist.length > 60) fpHist.shift();
  clearTimeout(fpLog.t); fpLog.t = setTimeout(() => fetch("/__dump?name=floorplans", { method: "POST", body: JSON.stringify({ project: Forma.getProjectId(), history: fpHist }) }).catch(() => {}), 500); }
async function fpPropKey() { return FP_KEY + (PID ? ":" + PID : ""); }   // per design option: the shared PID (template), also where Forma.proposal.getId is missing
function fpUse(d) { if (!d || typeof d !== "object") return; fp = { set: { ...FP_DEF, ...(d.set || {}) }, lay: d.lay || {}, map: d.map || {} }; }
async function fpLoad() {
  const key = await fpPropKey(); let d = null;
  try { const r = await ask(Forma.extensions.storage.getTextObject({ key }), 20000); if (r?.data) d = JSON.parse(r.data); } catch {}
  if (!d) try { d = JSON.parse(localStorage.getItem(key + ":" + Forma.getProjectId()) || "null"); } catch {}
  fpUse(d);
  for (const scope of ["studio", "project"]) { try { const r = await ask(Forma.extensions.storage.getTextObject({ key: FP_LIBKEY, authcontext: await storageCtx(scope) }), 20000); if (r?.data) { fpLib = JSON.parse(r.data).items || []; fpLibScope = scope; break; } } catch {} }
}
function fpSave() {
  clearTimeout(fpSaveT);
  fpSaveT = setTimeout(fpSaveNow, 800);
}
async function fpSaveNow() {                            // also before the panel loads again for another design option
  if (!fpSaveT) return; clearTimeout(fpSaveT); fpSaveT = 0;
  const key = await fpPropKey(), data = JSON.stringify(fp);
  try { localStorage.setItem(key + ":" + Forma.getProjectId(), data); } catch {}
  try { if (await Forma.getCanEdit()) await Forma.extensions.storage.setObject({ key, data }); } catch (e) { fpLog("save", String(e?.message || e)); }
}
async function fpSaveLib() {
  const data = JSON.stringify({ items: fpLib });
  try { await Forma.extensions.storage.setObject({ key: FP_LIBKEY, data, authcontext: await storageCtx("studio") }); fpLibScope = "studio"; }
  catch (e) { try { await Forma.extensions.storage.setObject({ key: FP_LIBKEY, data }); fpLibScope = "project"; fpSay("Floor plans: library kept in this project only (the studio store refused it)."); } catch (e2) { fpSay("Floor plans: the library could not be saved: " + e2.message); } }
}

// ---------- reading a building (panel) ----------
let fpRectCache = new Map(), fpInfoCache = new Map(), fpObst = null, fpLat = null;
function fpHull(P) { P.sort((a, b) => a[0] - b[0] || a[1] - b[1]); const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]), H = [];
  for (const p of P) { while (H.length >= 2 && cr(H[H.length - 2], H[H.length - 1], p) <= 0) H.pop(); H.push(p); } const t = H.length + 1;
  for (let i = P.length - 2; i >= 0; i--) { const p = P[i]; while (H.length >= t && cr(H[H.length - 2], H[H.length - 1], p) <= 0) H.pop(); H.push(p); } H.pop(); return H; }
// the smallest rectangle round the plan of some elements: origin, direction of the long side, length, depth
async function fpRect(paths) {
  const key = paths.join("|"); if (fpRectCache.has(key)) return fpRectCache.get(key);
  const seen = new Set(), P = []; let z0 = Infinity, z1 = -Infinity;
  for (const t of await trisOf(paths)) { if (!t) continue; for (let i = 0; i < t.length; i += 3) { const k = Math.round(t[i] * 50) + "," + Math.round(t[i + 1] * 50); if (!seen.has(k)) { seen.add(k); P.push([t[i], t[i + 1]]); } if (t[i + 2] < z0) z0 = t[i + 2]; if (t[i + 2] > z1) z1 = t[i + 2]; } }
  if (P.length < 3) { fpRectCache.set(key, null); return null; }
  const H = fpHull(P); let best = null;
  for (let i = 0; i < H.length; i++) { const a = H[i], b = H[(i + 1) % H.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]); if (l < 0.05) continue;
    const ux = (b[0] - a[0]) / l, uy = (b[1] - a[1]) / l; let s0 = Infinity, s1 = -Infinity, t0 = Infinity, t1 = -Infinity;
    for (const p of H) { const s = p[0] * ux + p[1] * uy, t = -p[0] * uy + p[1] * ux; if (s < s0) s0 = s; if (s > s1) s1 = s; if (t < t0) t0 = t; if (t > t1) t1 = t; }
    const A = (s1 - s0) * (t1 - t0); if (!best || A < best.A - 1e-6) best = { A, ux, uy, s0, s1, t0, t1 }; }
  let { ux, uy, s0, s1, t0, t1 } = best;
  if (t1 - t0 > s1 - s0 + 1e-6) { [ux, uy] = [-uy, ux]; [s0, s1, t0, t1] = [t0, t1, -s1, -s0]; }          // x along the longer side
  if (ux < -1e-9 || (Math.abs(ux) < 1e-9 && uy < 0)) { ux = -ux; uy = -uy; [s0, s1, t0, t1] = [-s1, -s0, -t1, -t0]; }
  const r = { o: [s0 * ux - t0 * uy, s0 * uy + t0 * ux], u: [ux, uy], a: Math.atan2(uy, ux), L: s1 - s0, D: t1 - t0, z0, H: z1 - z0, fit: Math.abs(fpArea(H)) / best.A };
  fpRectCache.set(key, r); return r;
}
// the outline of a building in plan and its straight wings. Roofs and floors are drawn into a 0.25 m grid (in the box's axes), the
// grid's edge is traced, straightened (0.45 m) and its corners put on the model's own corners. A wing = two long walls facing each
// other 5 to 26 m apart (any angle to the other wings); where wings overlap (corners) the longer one keeps the corner. A shape with
// no such walls (a blob) stays one box. Returns the wings, longest first; .outline = the outline (world coordinates)
let fpWingCache = new Map();
function fpOutlineOf(tris, r) {
  const C = 0.25, nx = Math.ceil(r.L / C) + 2, ny = Math.ceil(r.D / C) + 2, occ = new Uint8Array(nx * ny), top = new Float32Array(nx * ny), [ux, uy] = r.u, V = new Map();
  const loc = (x, y) => { const dx = x - r.o[0], dy = y - r.o[1]; return [(dx * ux + dy * uy) / C + 1, (-dx * uy + dy * ux) / C + 1]; };
  for (const t of tris) { if (!t) continue; for (let i = 0; i < t.length; i += 9) {
    const a = loc(t[i], t[i + 1]), b = loc(t[i + 3], t[i + 4]), c = loc(t[i + 6], t[i + 7]); for (const q of [a, b, c]) V.set(Math.round(q[0] * 8) + "," + Math.round(q[1] * 8), q);
    const det = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]); if (Math.abs(det) < 1e-4) continue;
    const z = Math.max(t[i + 2], t[i + 5], t[i + 8]), x0 = Math.max(0, Math.floor(Math.min(a[0], b[0], c[0]))), x1 = Math.min(nx - 1, Math.floor(Math.max(a[0], b[0], c[0]))), y0 = Math.max(0, Math.floor(Math.min(a[1], b[1], c[1]))), y1 = Math.min(ny - 1, Math.floor(Math.max(a[1], b[1], c[1])));
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) { const px = x + 0.5, py = y + 0.5, w0 = ((b[0] - a[0]) * (py - a[1]) - (b[1] - a[1]) * (px - a[0])) / det, w1 = ((px - a[0]) * (c[1] - a[1]) - (py - a[1]) * (c[0] - a[0])) / det;
      if (w0 >= -1e-6 && w1 >= -1e-6 && w0 + w1 <= 1 + 1e-6) { occ[y * nx + x] = 1; if (z > top[y * nx + x]) top[y * nx + x] = z; } } } }
  // the walls too: every upright triangle is a line in plan; what those lines enclose is filled as well
  try { const Wl = new Map(); for (const t of tris) { if (!t) continue; for (let i = 0; i < t.length; i += 9) { const a = loc(t[i], t[i + 1]), b = loc(t[i + 3], t[i + 4]), c = loc(t[i + 6], t[i + 7]); if (Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) >= 1e-4) continue;
        let P2 = [a, b, c], best2 = null; for (let k = 0; k < 3; k++) { const p = P2[k], q = P2[(k + 1) % 3], l = Math.hypot(q[0] - p[0], q[1] - p[1]); if (!best2 || l > best2.l) best2 = { l, p, q }; } if (best2.l < 1) continue;
        const fw = best2.p[0] < best2.q[0] || (best2.p[0] === best2.q[0] && best2.p[1] < best2.q[1]), p = fw ? best2.p : best2.q, q = fw ? best2.q : best2.p; Wl.set(Math.round(p[0] * 4) + "," + Math.round(p[1] * 4) + ">" + Math.round(q[0] * 4) + "," + Math.round(q[1] * 4), [p[0], p[1], q[0], q[1]]); } }
    if (Wl.size >= 3 && Wl.size < 4000) { const box = [[0.2, 0.2], [nx - 0.2, 0.2], [nx - 0.2, ny - 0.2], [0.2, ny - 0.2]]; let added = 0;
      for (const F of fpwFaces(box, [...Wl.values()])) { if (F.some(v => v[0] < 0.5 && v[1] < 0.5)) continue; let x0 = nx, x1 = 0, y0 = ny, y1 = 0; for (const v of F) { x0 = Math.min(x0, v[0]); x1 = Math.max(x1, v[0]); y0 = Math.min(y0, v[1]); y1 = Math.max(y1, v[1]); }
        for (let y = Math.max(0, Math.floor(y0)); y <= Math.min(ny - 1, Math.floor(y1)); y++) for (let x = Math.max(0, Math.floor(x0)); x <= Math.min(nx - 1, Math.floor(x1)); x++) if (!occ[y * nx + x] && fpIn(F, x + 0.5, y + 0.5)) { occ[y * nx + x] = 1; added++; } }
      fpOutlineOf.added = added * C * C; } } catch (e) { console.warn("floor plans: walls outline", e); }
  // the grid's edge, the filled side on the left
  const E = new Map(), O = (x, y) => x >= 0 && y >= 0 && x < nx && y < ny && occ[y * nx + x], add = (a, b, c, d) => { const k = a + "," + b; (E.get(k) || E.set(k, []).get(k)).push([a, b, c, d]); };
  for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) { if (!occ[y * nx + x]) continue; if (!O(x, y - 1)) add(x, y, x + 1, y); if (!O(x + 1, y)) add(x + 1, y, x + 1, y + 1); if (!O(x, y + 1)) add(x + 1, y + 1, x, y + 1); if (!O(x - 1, y)) add(x, y + 1, x, y); }
  let best = null;
  for (const list of E.values()) for (const e0 of list) { if (e0.used) continue; const L = []; let e = e0;
    while (e && !e.used) { e.used = true; L.push([e[0], e[1]]); const nx2 = (E.get(e[2] + "," + e[3]) || []).filter(q => !q.used), dx = e[2] - e[0], dy = e[3] - e[1];
      e = nx2.length < 2 ? nx2[0] : nx2.reduce((a, b) => (dx * (b[3] - b[1]) - dy * (b[2] - b[0])) > (dx * (a[3] - a[1]) - dy * (a[2] - a[0])) ? b : a); }
    if (L.length >= 4 && (!best || Math.abs(fpArea(L)) > Math.abs(fpArea(best)))) best = L; }
  if (!best || best.length < 4) return null;
  // straightened (Douglas-Peucker on the closed line), then each corner on the nearest corner of the model
  const dp = (P, i0, i1, tol, keep) => { let m = -1, md = tol; const a = P[i0], b = P[i1], dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1; for (let i = i0 + 1; i < i1; i++) { const d = Math.abs((P[i][0] - a[0]) * dy - (P[i][1] - a[1]) * dx) / l; if (d > md) { md = d; m = i; } } if (m >= 0) { dp(P, i0, m, tol, keep); keep.add(m); dp(P, m, i1, tol, keep); } };
  let far = 0, fd = -1; for (let i = 0; i < best.length; i++) { const d = Math.hypot(best[i][0] - best[0][0], best[i][1] - best[0][1]); if (d > fd) { fd = d; far = i; } }
  const keep = new Set([0, far]); dp(best, 0, far, 0.45 / C, keep); const B2 = [...best, best[0]]; dp(B2, far, B2.length - 1, 0.45 / C, keep);
  let P = [...keep].sort((a, b) => a - b).map(i => best[i]); const Vs = [...V.values()];
  P = P.map(p => { let b = null, bd = 0.9 / C; for (const q of Vs) { const d = Math.hypot(q[0] - p[0], q[1] - p[1]); if (d < bd) { bd = d; b = q; } } return b ? [b[0], b[1]] : p; });
  // two corners of the grid's edge can land on one corner of the model: first the doubles go (seen 13 Dec: both went, and with them
  // the corner), then, one at a time, points that lie on the line between their neighbours
  P = P.filter((p, i) => { const a = P[(i + P.length - 1) % P.length]; return Math.hypot(p[0] - a[0], p[1] - a[1]) > 0.3 / C; });
  for (let again = true; again && P.length > 3;) { again = false; for (let i = 0; i < P.length; i++) { const p = P[i], a = P[(i + P.length - 1) % P.length], b = P[(i + 1) % P.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]); if (l < 1e-6 || Math.abs((p[0] - a[0]) * (b[1] - a[1]) - (p[1] - a[1]) * (b[0] - a[0])) / l <= 0.2 / C) { P.splice(i, 1); again = true; break; } } }
  const W = p => { const x = (p[0] - 1) * C, y = (p[1] - 1) * C; return [r.o[0] + ux * x - uy * y, r.o[1] + uy * x + ux * y]; }; let out = P.map(W); if (fpArea(out) < 0) out.reverse();
  return { poly: out, topAt: (wx, wy) => { const q = loc(wx, wy), x = Math.floor(q[0]), y = Math.floor(q[1]); return x >= 0 && y >= 0 && x < nx && y < ny ? top[y * nx + x] : 0; } };
}
function fpWingsFrom(tris, r) { const O = fpOutlineOf(tris, r); return O ? fpWingsOfPoly(O.poly, r, O.topAt) : [r]; }
function fpWingsOfPoly(P, r, topAt) {
  const O = { poly: P, topAt: topAt || (() => r.z0 + r.H) }, n = P.length, ed = [];
  for (let i = 0; i < n; i++) { const a = P[i], b = P[(i + 1) % n], l = Math.hypot(b[0] - a[0], b[1] - a[1]); if (l > 0.3) ed.push({ a, b, l, d: [(b[0] - a[0]) / l, (b[1] - a[1]) / l] }); }
  const inside = (x, y) => fpIn(P, x, y), cov = w => { let k = 0, m = 0; for (let s = 0.5; s < w.L; s += 1) for (let t = 0.5; t < w.D; t += 1) { m++; if (inside(w.o[0] + w.u[0] * s - w.u[1] * t, w.o[1] + w.u[1] * s + w.u[0] * t)) k++; } return m ? k / m : 0; };
  let C = [];
  for (const e of ed) { if (e.l < 6) continue; const nx = -e.d[1], ny = e.d[0]; let best = null;            // (nx, ny): to the inside (left of the wall)
    for (const f of ed) { if (f === e || e.d[0] * f.d[0] + e.d[1] * f.d[1] > -0.975) continue; const da = (f.a[0] - e.a[0]) * nx + (f.a[1] - e.a[1]) * ny, db = (f.b[0] - e.a[0]) * nx + (f.b[1] - e.a[1]) * ny, dist = (da + db) / 2, dmax = Math.max(da, db); if (dist < 5 || dist > 26) continue;
      const sa = (f.a[0] - e.a[0]) * e.d[0] + (f.a[1] - e.a[1]) * e.d[1], sb = (f.b[0] - e.a[0]) * e.d[0] + (f.b[1] - e.a[1]) * e.d[1], f0 = Math.min(sa, sb), f1 = Math.max(sa, sb), ov = Math.min(e.l, f1) - Math.max(0, f0); if (ov < 4) continue;
      // nothing of the outline between the two walls in the middle of their shared stretch
      const ms = (Math.max(0, f0) + Math.min(e.l, f1)) / 2, mx = e.a[0] + e.d[0] * ms, my = e.a[1] + e.d[1] * ms; let clear = true; for (let t = 0.6; t < dist - 0.5; t += 0.6) if (!inside(mx + nx * t, my + ny * t)) { clear = false; break; } if (!clear) continue;
      if (!best || ov > best.ov + 2 || (Math.abs(ov - best.ov) <= 2 && dist < best.dist)) best = { dist, dmax, ov, f0, f1 }; }                // the wall it faces longest; of two alike, the nearer
    if (!best) continue;
    for (const [s0, s1] of [[Math.min(0, best.f0), Math.max(e.l, best.f1)], [Math.max(0, best.f0), Math.min(e.l, best.f1)]]) { const w = { o: [e.a[0] + e.d[0] * s0, e.a[1] + e.d[1] * s0], u: e.d.slice(), a: Math.atan2(e.d[1], e.d[0]), L: s1 - s0, D: best.dmax, z0: r.z0 }; w.fit = cov(w); if (w.L >= 6 && w.fit >= 0.6) { C.push(w); break; } } }
  // the same bar found from its other wall: one stays
  const ctr = w => [w.o[0] + w.u[0] * w.L / 2 - w.u[1] * w.D / 2, w.o[1] + w.u[1] * w.L / 2 + w.u[0] * w.D / 2]; C.sort((a, b) => b.L * b.D * b.fit - a.L * a.D * a.fit); const U = [];
  for (const w of C) { const c = ctr(w); if (!U.some(q => { const k = ctr(q); return Math.hypot(k[0] - c[0], k[1] - c[1]) < Math.max(3, 0.25 * Math.min(w.L, q.L)) && Math.abs(Math.abs(q.u[0] * w.u[0] + q.u[1] * w.u[1]) - 1) < 0.03; })) U.push(w); }
  // corners: a wing gives way where a longer one already stands
  const inW = (q, x, y) => { const dx = x - q.o[0], dy = y - q.o[1], s = dx * q.u[0] + dy * q.u[1], t = -dx * q.u[1] + dy * q.u[0]; return s > 0.2 && s < q.L - 0.2 && t > 0.2 && t < q.D - 0.2; }, out = [];
  for (const w of U) { let run = null, cur = null; for (let s = 0.25; s < w.L; s += 0.5) { const free = ![0.12, 0.5, 0.88].every(k => { const x = w.o[0] + w.u[0] * s - w.u[1] * w.D * k, y = w.o[1] + w.u[1] * s + w.u[0] * w.D * k; return out.some(q => inW(q, x, y)); });
      if (free) { cur = cur || [s - 0.25, s + 0.25]; cur[1] = s + 0.25; if (!run || cur[1] - cur[0] > run[1] - run[0]) run = cur; } else cur = null; }
    if (!run || run[1] - run[0] < 6 || run[1] - run[0] < w.D * 0.75) continue; const L = Math.min(w.L, run[1]) - run[0], o = [w.o[0] + w.u[0] * run[0], w.o[1] + w.u[1] * run[0]];
    // x to the east or north where it can be, the origin still the corner the plan starts from
    let q = { ...w, o, L }; if (q.u[0] < -1e-9 || (Math.abs(q.u[0]) < 1e-9 && q.u[1] < 0)) q = { ...q, o: [o[0] + q.u[0] * L - q.u[1] * q.D, o[1] + q.u[1] * L + q.u[0] * q.D], u: [-q.u[0], -q.u[1]], a: Math.atan2(-q.u[1], -q.u[0]) };
    let zt = 0; for (let s = 1; s < q.L; s += 2) for (let t = 1; t < q.D; t += 2) zt = Math.max(zt, O.topAt(q.o[0] + q.u[0] * s - q.u[1] * t, q.o[1] + q.u[1] * s + q.u[0] * t)); q.H = (zt || r.z0 + r.H) - r.z0; q.L = fpR(q.L); q.D = fpR(q.D); q.fit = cov(q);
    out.push(q); }
  // the boxes must hold the whole building: one wing = the outline's box in the wing's own axes; several = each grows over what lies beside it
  const grow = (q, pts) => { let s0 = 0, s1 = q.L, t0 = 0, t1 = q.D; for (const [x, y] of pts) { const dx = x - q.o[0], dy = y - q.o[1], s2 = dx * q.u[0] + dy * q.u[1], t2 = -dx * q.u[1] + dy * q.u[0]; s0 = Math.min(s0, s2); s1 = Math.max(s1, s2); t0 = Math.min(t0, t2); t1 = Math.max(t1, t2); }
    q.o = [q.o[0] + q.u[0] * s0 - q.u[1] * t0, q.o[1] + q.u[1] * s0 + q.u[0] * t0]; q.L = fpR(s1 - s0); q.D = fpR(t1 - t0); };
  if (out.length === 1) grow(out[0], P);
  else if (out.length > 1) { let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (const [x, y] of P) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    const dist = (q, x, y) => { const dx = x - q.o[0], dy = y - q.o[1], s2 = dx * q.u[0] + dy * q.u[1], t2 = -dx * q.u[1] + dy * q.u[0]; return Math.hypot(Math.max(0, -s2, s2 - q.L), Math.max(0, -t2, t2 - q.D)); }, add = out.map(() => []);
    for (let x = x0 + 0.25; x < x1; x += 0.5) for (let y = y0 + 0.25; y < y1; y += 0.5) { if (!inside(x, y)) continue; let bi = -1, bd = 6; out.forEach((q, i) => { const d = dist(q, x, y); if (d < bd) { bd = d; bi = i; } }); if (bi >= 0 && bd > 1e-6) add[bi].push([x, y]); }
    out.forEach((q, i) => { if (add[i].length) grow(q, add[i].flatMap(([x, y]) => [[x - 0.25, y - 0.25], [x + 0.25, y + 0.25], [x - 0.25, y + 0.25], [x + 0.25, y - 0.25]])); }); }
  // where a wing reaches into one standing before it, that wing's wall is its end (world coordinates: a point and the side to keep)
  out.forEach((q, qi) => { q.clip = []; const qc = ctr(q); for (const e of out.slice(0, qi)) { let touch = false; for (let s2 = 0.1; s2 < q.L && !touch; s2 += 0.2) for (let t2 = 0.1; t2 < q.D; t2 += 0.2) { const x = q.o[0] + q.u[0] * s2 - q.u[1] * t2, y = q.o[1] + q.u[1] * s2 + q.u[0] * t2; const dx = x - e.o[0], dy = y - e.o[1], se = dx * e.u[0] + dy * e.u[1], te = -dx * e.u[1] + dy * e.u[0]; if (se > 0.01 && se < e.L - 0.01 && te > 0.01 && te < e.D - 0.01 && inside(x, y)) { touch = true; break; } } if (!touch) continue;
      const C4 = [[e.o, [e.u[1], -e.u[0]]], [[e.o[0] - e.u[1] * e.D, e.o[1] + e.u[0] * e.D], [-e.u[1], e.u[0]]], [e.o, [-e.u[0], -e.u[1]]], [[e.o[0] + e.u[0] * e.L, e.o[1] + e.u[1] * e.L], e.u]]; let b2 = null;
      for (const [pt, nn] of C4) { const d = (qc[0] - pt[0]) * nn[0] + (qc[1] - pt[1]) * nn[1]; if (d > 0 && (!b2 || d > b2.d)) b2 = { d, p: pt, n: nn }; } if (b2) q.clip.push({ p: b2.p, n: b2.n }); } });
  for (const q of out) q.fit = cov(q);
  const res = out.length ? out : [r]; res.outline = P; return res;
}
async function fpWings(path) { if (fpWingCache.has(path)) return fpWingCache.get(path); const r = await fpRect([path]); const w = r ? fpWingsFrom(await trisOf([path]), r) : []; fpWingCache.set(path, w);
  // DEV: the raw shape of a building whose plan does not fill its box, to see what Forma gives (debug/fp-mesh.json)
  if (FP_DEV && w.length === 1 && (w[0].fit ?? 1) < 0.8) try { const T = (await trisOf([path])).filter(Boolean), pts = new Map(), roof = []; let n = 0, walls = 0;
    for (const t of T) for (let i = 0; i < t.length; i += 9) { n++; const A = [0, 3, 6].map(k => [t[i + k], t[i + k + 1], t[i + k + 2]]), ar = Math.abs((A[1][0] - A[0][0]) * (A[2][1] - A[0][1]) - (A[1][1] - A[0][1]) * (A[2][0] - A[0][0])) / 2;
      for (const q of A) { const k = Math.round(q[0] * 20) + "," + Math.round(q[1] * 20), e = pts.get(k) || [+q[0].toFixed(2), +q[1].toFixed(2), q[2], q[2]]; e[2] = Math.min(e[2], q[2]); e[3] = Math.max(e[3], q[2]); pts.set(k, e); }
      if (ar > 1) { if (roof.length < 250) roof.push(A.map(q => [+q[0].toFixed(2), +q[1].toFixed(2), +q[2].toFixed(2)])); } else walls++; }
    let el = null; try { const g = await ask(Forma.elements.getByPath({ path, recursive: true }), 20000); el = { reps: Object.keys(g.element?.representations || {}), props: Object.keys(g.element?.properties || {}), kids: (g.element?.children || []).length, urn: String(g.element?.urn || "").slice(0, 90) }; } catch {}
    fetch("/__dump?name=fp-mesh", { method: "POST", body: JSON.stringify({ path, triangles: n, walls, box: r, el, points: [...pts.values()].slice(0, 500).map(e => [e[0], e[1], +e[2].toFixed(2), +e[3].toFixed(2)]), roof }) }).catch(() => {}); } catch (e) { console.warn("fp mesh dump", e); }
  fpLog("wings", { path, fromWalls: Math.round(fpOutlineOf.added || 0), box: r && [+r.L.toFixed(2), +r.D.toFixed(2)], outline: (w.outline || []).map(p => [+p[0].toFixed(2), +p[1].toFixed(2)]), wings: w.map(q => ({ o: q.o.map(v => +v.toFixed(2)), u: q.u.map(v => +v.toFixed(3)), L: q.L, D: q.D, fit: +(q.fit ?? 1).toFixed(2), clip: (q.clip || []).length })) }); return w; }
const fpPathOf = id => String(id).split("#")[0];
// everything that can throw a shadow: triangles of proposal and base buildings and imported models, in a 12 m grid
async function fpObstacles() {
  if (fpObst && fpObst.epoch === triEpoch) return fpObst;
  const paths = [...groups.opt, ...groups.base, ...(groups.gen || [])], T = (await trisOf(paths)).filter(Boolean), C = 12, cells = new Map(); let zmax = 0, n = 0;
  T.forEach((t, ti) => { for (let i = 0; i < t.length; i += 9) { n++;
    const x0 = Math.floor(Math.min(t[i], t[i + 3], t[i + 6]) / C), x1 = Math.floor(Math.max(t[i], t[i + 3], t[i + 6]) / C), y0 = Math.floor(Math.min(t[i + 1], t[i + 4], t[i + 7]) / C), y1 = Math.floor(Math.max(t[i + 1], t[i + 4], t[i + 7]) / C);
    zmax = Math.max(zmax, t[i + 2], t[i + 5], t[i + 8]);
    if ((x1 - x0 + 1) * (y1 - y0 + 1) > 400) continue;                         // a huge flat triangle (a ground plate): left out
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) { const k = x + "," + y; let c = cells.get(k); if (!c) cells.set(k, c = []); c.push(ti, i); } } });
  fpObst = { T, C, cells, zmax, n, epoch: triEpoch }; return fpObst;
}
// does a ray from o along d meet anything? walks the grid cells under the ray
function fpCellHit(O, c, o, d) {
  for (let j = 0; j < c.length; j += 2) { const t = O.T[c[j]], i = c[j + 1];
    const e1x = t[i + 3] - t[i], e1y = t[i + 4] - t[i + 1], e1z = t[i + 5] - t[i + 2], e2x = t[i + 6] - t[i], e2y = t[i + 7] - t[i + 1], e2z = t[i + 8] - t[i + 2];
    const px = d[1] * e2z - d[2] * e2y, py = d[2] * e2x - d[0] * e2z, pz = d[0] * e2y - d[1] * e2x, det = e1x * px + e1y * py + e1z * pz; if (det > -1e-9 && det < 1e-9) continue;
    const inv = 1 / det, sx = o[0] - t[i], sy = o[1] - t[i + 1], sz = o[2] - t[i + 2], uu = (sx * px + sy * py + sz * pz) * inv; if (uu < 0 || uu > 1) continue;
    const qx = sy * e1z - sz * e1y, qy = sz * e1x - sx * e1z, qz = sx * e1y - sy * e1x, vv = (d[0] * qx + d[1] * qy + d[2] * qz) * inv; if (vv < 0 || uu + vv > 1) continue;
    if ((e2x * qx + e2y * qy + e2z * qz) * inv > 0.02) return true; }
  return false;
}
function fpRayHit(O, o, d) {
  const C = O.C, tMax = Math.min(900, d[2] > 1e-6 ? (O.zmax - o[2]) / d[2] : 900), sx = d[0] > 0 ? 1 : -1, sy = d[1] > 0 ? 1 : -1;
  let ix = Math.floor(o[0] / C), iy = Math.floor(o[1] / C);
  let tx = Math.abs(d[0]) > 1e-9 ? ((ix + (sx > 0 ? 1 : 0)) * C - o[0]) / d[0] : Infinity, ty = Math.abs(d[1]) > 1e-9 ? ((iy + (sy > 0 ? 1 : 0)) * C - o[1]) / d[1] : Infinity;
  const dtx = Math.abs(d[0]) > 1e-9 ? C / Math.abs(d[0]) : Infinity, dty = Math.abs(d[1]) > 1e-9 ? C / Math.abs(d[1]) : Infinity;
  for (let n = 0; n < 400; n++) { const c = O.cells.get(ix + "," + iy); if (c && fpCellHit(O, c, o, d)) return true;
    if (Math.min(tx, ty) > tMax) break; if (tx < ty) { ix += sx; tx += dtx; } else { iy += sy; ty += dty; } }
  return false;
}
// where the sun stands on a day, every 10 minutes (x east, y north, z up). Forma's y axis is taken as north
function fpSunDirs(lat, day) {
  const [mo, da] = String(day || "03-22").split("-").map(Number), N = Math.round((Date.UTC(2025, (mo || 3) - 1, da || 22) - Date.UTC(2025, 0, 0)) / 864e5);
  const dec = 23.44 * Math.PI / 180 * Math.sin(2 * Math.PI * (284 + N) / 365), ph = lat * Math.PI / 180, out = [];
  for (let m = 5; m < 1440; m += 10) { const H = (m / 4 - 180) * Math.PI / 180, up = Math.sin(ph) * Math.sin(dec) + Math.cos(ph) * Math.cos(dec) * Math.cos(H); if (up <= 0.0175) continue;
    out.push([-Math.cos(dec) * Math.sin(H), Math.cos(ph) * Math.sin(dec) - Math.sin(ph) * Math.cos(dec) * Math.cos(H), up]); }
  return out;
}
// hours of sun per metre of each side, on the ground floor and the first floor above it; -1 = a wall against another building
async function fpSun(r, hts) {
  const O = await fpObstacles(); if (fpLat == null) { try { fpLat = (await ask(Forma.project.getGeoLocation(), 8000))?.[0] ?? 54.7; } catch { fpLat = 54.7; } }
  const dirs = fpSunDirs(fpLat, fp.set.sunDay), [ux, uy] = r.u, vx = -uy, vy = ux, out = { g: {}, t: {} };
  const sides = { f: [r.L, s => [s, 0], [-vx, -vy]], b: [r.L, s => [s, r.D], [vx, vy]], l: [r.D, s => [0, s], [-ux, -uy]], r: [r.D, s => [r.L, s], [ux, uy]] };
  for (const [lev, z] of [["g", r.z0 + Math.min(1.5, hts[0] / 2)], ["t", r.z0 + (hts.length > 1 ? hts[0] + Math.min(1.5, hts[1] / 2) : Math.min(1.5, hts[0] / 2))]])
    for (const k in sides) { const [len, at, nrm] = sides[k], A = [];
      for (let i = 0; i < Math.ceil(len - 1e-6); i++) { const [lx, ly] = at(Math.min(i + 0.5, len - 0.05)), o = [r.o[0] + lx * ux + ly * vx + nrm[0] * 0.25, r.o[1] + lx * uy + ly * vy + nrm[1] * 0.25, z];
        if (fpRayHit(O, o, [0, 0, 1])) { A.push(-1); continue; }
        let h = 0; for (const d of dirs) if (d[0] * nrm[0] + d[1] * nrm[1] > 0.05 && !fpRayHit(O, o, d)) h++;
        A.push(Math.round(h / 6 * 10) / 10); await breathe(); }
      out[lev][k] = A; }
  return out;
}
// sun per metre along every edge of a building's true outline (world coordinates, counter-clockwise), ground floor and first above
let fpSunOCache = new Map();
async function fpSunOutline(path, P, z0, hts) { const hit = fpSunOCache.get(path); if (hit && hit.epoch === triEpoch && hit.day === fp.set.sunDay) return hit.v;
  const O = await fpObstacles(); if (fpLat == null) { try { fpLat = (await ask(Forma.project.getGeoLocation(), 8000))?.[0] ?? 54.7; } catch { fpLat = 54.7; } } const dirs = fpSunDirs(fpLat, fp.set.sunDay), v = { g: [], t: [] };
  for (const [lev, z] of [["g", z0 + Math.min(1.5, hts[0] / 2)], ["t", z0 + (hts.length > 1 ? hts[0] + Math.min(1.5, hts[1] / 2) : Math.min(1.5, hts[0] / 2))]])
    for (let i = 0; i < P.length; i++) { const a = P[i], b = P[(i + 1) % P.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, dx = (b[0] - a[0]) / l, dy = (b[1] - a[1]) / l, nrm = [dy, -dx], A = [];
      for (let k = 0; k < Math.ceil(l - 1e-6); k++) { const s2 = Math.min(k + 0.5, l - 0.05), o = [a[0] + dx * s2 + nrm[0] * 0.25, a[1] + dy * s2 + nrm[1] * 0.25, z];
        if (fpRayHit(O, o, [0, 0, 1])) { A.push(-1); continue; } let h = 0; for (const d of dirs) if (d[0] * nrm[0] + d[1] * nrm[1] > 0.05 && !fpRayHit(O, o, d)) h++; A.push(Math.round(h / 6 * 10) / 10); await breathe(); }
      v[lev].push(A); }
  fpSunOCache.set(path, { v, epoch: triEpoch, day: fp.set.sunDay }); return v; }
// the unit plan a Forma building already has (graphBuilding): ground level and the level above, in the rectangle's own coordinates
async function fpExisting(path, r) {
  try {
    const { element, elements } = await ask(Forma.elements.getByPath({ path, recursive: true }), 30000); let found = null;
    const walk = async (el, p, depth) => { if (!el || found || depth > 5) return; if (el.representations?.graphBuilding) { const gb = (await ask(Forma.elements.representations.graphBuilding({ urn: el.urn })))?.data; if (gb?.levels?.length) { found = { gb, p }; return; } }
      for (const c of el.children || []) await walk(elements?.[c.urn], p + "/" + c.key, depth + 1); };
    await walk(element, path, 0); if (!found) return null;
    const M = (await ask(Forma.elements.getWorldTransform({ path: found.p }))).transform, gb = found.gb, uOf = {};
    for (const u of gb.units || []) for (const s of u.spaceIds || []) uOf[s] = u;
    const level = lv => { const surf = Object.fromEntries((lv.surfaces || []).map(s => [s.id, s])), out = [];
      for (const sp of lv.spaces || []) { let P = (sp.outerLoop || []).map(cs => { const s = surf[cs.surfaceId]; return s && lv.points[cs.directionAToB ? s.pointA : s.pointB]; }).filter(Boolean)
          .map(([x, y]) => { const wx = M[0] * x + M[4] * y + M[12] - r.o[0], wy = M[1] * x + M[5] * y + M[13] - r.o[1]; return [fpR(wx * r.u[0] + wy * r.u[1]), fpR(-wx * r.u[1] + wy * r.u[0])]; });
        if (P.length < 3) continue; if (fpArea(P) < 0) P.reverse(); const u = uOf[sp.id], pr = u?.properties || {}, prog = pr.program || u?.program || null;
        out.push({ poly: P, fn: fpFnKey(pr.function || pr.functionId || null, prog), prog }); }
      return out; };
    const all = gb.levels.map(level), sig = L => JSON.stringify(L.map(q => [q.fn, q.poly.map(v => [Math.round(v[0] * 10), Math.round(v[1] * 10)])]).sort()), g = all[0], cnt = new Map();
    for (let i = 1; i < all.length; i++) { const k = sig(all[i]), c = cnt.get(k) || { n: 0, i }; c.n++; cnt.set(k, c); }
    let top = null; for (const c of cnt.values()) if (!top || c.n > top.n) top = c; const t = top ? all[top.i] : g, ts = sig(t), fl = {};
    for (let i = 1; i < all.length; i++) if (sig(all[i]) !== ts) fl[i] = all[i];                      // floors that differ from the most used plan
    return { g, t, fl, typ: top ? top.i : 0, hts: gb.levels.map(l => l.height || 3), plain: t.length < 2 && g.length < 2 };
  } catch (e) { console.warn("floor plans: existing plan", e); return null; }
}
async function fpFunctions() {
  try { const m = await ask(Forma.areaMetrics.calculate({ paths: groups.opt.slice(0, 200) }), 30000);
    fpFns = (m?.builtInMetrics?.grossFloorArea?.functionBreakdown || []).filter(b => b.functionId).map(b => ({ id: b.functionId, name: b.functionName || b.functionId, col: b.functionColor || null })); } catch { }
  fpAutoMap();
}
async function fpInfo(ids, ext) {
  const key = ids.join("|"), ek = JSON.stringify(ext || null), hit = fpInfoCache.get(key); if (hit && hit.epoch === triEpoch && hit.day === fp.set.sunDay && hit.ek === ek) return hit.B;
  const paths = ids.map(fpPathOf), wing = ids.length === 1 && ids[0].includes("#"), wi = wing ? +ids[0].split("#")[1] : 0;
  const wings = ids.length === 1 ? await fpWings(paths[0]) : null;
  let r = wing ? wings[wi] : ids.length === 1 && wings.length === 1 ? wings[0] : await fpRect(paths); if (!r) return { id: key, ids, err: "no shape" };
  if (ext && (ext[0] || ext[1])) r = { ...r, o: [r.o[0] - r.u[0] * ext[0], r.o[1] - r.u[1] * ext[0]], L: Math.max(6, r.L + ext[0] + ext[1]) };      // lengthened into a corner, or cut back
  const ex0 = ids.length === 1 ? await fpExisting(paths[0], r) : null; let hts = ex0?.hts;
  // a wing takes the Forma units whose middle lies in it
  // a wing takes the part of every Forma unit that lies in it (a large unit reaching over several wings is shared out)
  if (ex0 && wing) { const cl = (r.clip || []).map(c => { const dx = c.p[0] - r.o[0], dy = c.p[1] - r.o[1]; return [dx * r.u[0] + dy * r.u[1], -dx * r.u[1] + dy * r.u[0], c.n[0] * r.u[0] + c.n[1] * r.u[1], -c.n[0] * r.u[1] + c.n[1] * r.u[0]]; });
    const inW = Ls => Ls.map(q => { let P = q.poly; for (const [px, py, nx, ny] of [[0, 0, 1, 0], [r.L, 0, -1, 0], [0, 0, 0, 1], [0, r.D, 0, -1], ...cl]) { P = fpClipHP(P, px, py, nx, ny); if (P.length < 3) return null; } P = fpwTidy(P); return P.length >= 3 && Math.abs(fpArea(P)) > 1 ? { ...q, poly: fpArea(P) < 0 ? P.reverse() : P } : null; }).filter(Boolean);
    for (const k in ex0.fl || {}) ex0.fl[k] = inW(ex0.fl[k]); for (const lv of ["g", "t"]) ex0[lv] = inW(ex0[lv]); ex0.plain = ex0.t.length < 2 && ex0.g.length < 2; }
  if (!hts) { let fl = null; try { fl = await floorsOf(paths[0]); } catch {} hts = fl?.floors?.length ? fl.floors.map(q => q.height || 3) : null; }
  if (!hts || Math.abs(hts.reduce((a, b) => a + b, 0) - r.H) > 1.5) { const n = Math.max(1, Math.round(r.H / 3)); hts = Array(n).fill(Math.round(r.H / n * 100) / 100); }
  const B = { id: key, ids, name: (await nameOf(paths[0], groups.opt.indexOf(paths[0]))) + (wing ? " · wing " + (wi + 1) : ""), o: r.o, u: r.u, a: r.a, L: fpR(r.L), D: fpR(r.D), z0: r.z0, fit: r.fit, floors: hts.length, hts,
    nf: (Math.atan2(r.u[1], -r.u[0]) * 180 / Math.PI + 360) % 360, exist: ex0 && !ex0.plain ? { g: ex0.g, t: ex0.t, ...(Object.keys(ex0.fl || {}).length ? { fl: ex0.fl } : {}), typ: ex0.typ } : null, neigh: [] };
  if (!fpNeedQ.length) fpSay(`Floor plans: sun on the facades of ${B.name}…`);
  try { if (wings?.outline && (r.fit < 0.995 || r.clip?.length)) B.sunO = await fpSunOutline(paths[0], wings.outline, r.z0, hts); } catch (e) { console.warn("floor plans: outline sun", e); }
  try { B.sun = await fpSun(r, hts); B.ex = { l: B.sun.t.l.filter(v => v >= 0).length > B.sun.t.l.length / 2, r: B.sun.t.r.filter(v => v >= 0).length > B.sun.t.r.length / 2 }; } catch (e) { console.warn("floor plans: sun", e); B.sunErr = String(e?.message || e); }
  // buildings standing in the same line, end to end: they can be joined into one
  if (ids.length === 1 && !wing) for (const p of groups.opt) { if (ids.includes(p)) continue; if ((await fpWings(p)).length > 1) continue; const q = await fpRect([p]); if (!q) continue;
    let da = Math.abs(q.a - r.a) % Math.PI; da = Math.min(da, Math.PI - da); if (da > 0.09 || Math.abs(q.D - r.D) > 1.5) continue;
    const cx = q.o[0] + q.u[0] * q.L / 2 - q.u[1] * q.D / 2 - r.o[0], cy = q.o[1] + q.u[1] * q.L / 2 + q.u[0] * q.D / 2 - r.o[1], s = cx * r.u[0] + cy * r.u[1], t = -cx * r.u[1] + cy * r.u[0];
    if (Math.abs(t - r.D / 2) > 1.5) continue; const gap = s < 0 ? -(s + q.L / 2) : s - q.L / 2 - r.L; if (gap > 1 || gap < -1) continue;
    B.neigh.push({ id: p, name: await nameOf(p, groups.opt.indexOf(p)), L: fpR(q.L) }); }
  if (r.clip?.length) B.clip = r.clip.map(c => { const dx = c.p[0] - r.o[0], dy = c.p[1] - r.o[1]; return { p: [fpR(dx * r.u[0] + dy * r.u[1]), fpR(-dx * r.u[1] + dy * r.u[0])], n: [c.n[0] * r.u[0] + c.n[1] * r.u[1], -c.n[0] * r.u[1] + c.n[1] * r.u[0]] }; });
  if (wings?.outline) B.out = wings.outline.map(([x, y]) => { const dx = x - r.o[0], dy = y - r.o[1]; return [fpR(dx * r.u[0] + dy * r.u[1]), fpR(-dx * r.u[1] + dy * r.u[0])]; });      // the true outline, in the plan's coordinates
  B.ext = ext || null; fpInfoCache.set(key, { B, epoch: triEpoch, day: fp.set.sunDay, ek }); fpLog("info", { id: key, L: B.L, D: B.D, fit: +B.fit.toFixed(3), floors: B.floors, nf: Math.round(B.nf), exist: B.exist ? [B.exist.g.length, B.exist.t.length] : null, neigh: B.neigh.length, sun: B.sun ? "ok" : B.sunErr });
  if (!fpNeedQ.length) fpSay(`Floor plans: ${B.name} read.`); return B;
}

// ---------- the panel's side ----------
// what can get a floor plan: the proposal's buildings, and imported 3D models standing in the proposal that are the size of a building
let fpGenOk = new Map();
async function fpPaths() { const out = groups.opt.slice(0, 400); let gen = []; try { gen = genOf("opt"); } catch {}
  for (const p of gen.slice(0, 300)) { if (!fpGenOk.has(p)) { let ok = false; try { const r = await fpRect([p]); ok = !!r && r.L >= 8 && r.D >= 5 && r.H >= 5 && r.L * r.D >= 60; } catch {} fpGenOk.set(p, ok); } if (fpGenOk.get(p)) out.push(p); } return out; }
const fpIsOurs = p => groups.opt.includes(p) || fpGenOk.get(p) === true;
const fpTop = p => { const k = String(p || "").split("/"); return k.length >= 2 ? k[0] + "/" + k[1] : null; };
function fpSelNow() { const w = p => fpWingCache.get(p)?.length > 1 ? p + "#0" : p; for (const p of selPaths || []) { const t = fpTop(p); if (fpIsOurs(p)) return w(p); if (t && fpIsOurs(t)) return w(t); } return null; }
async function fpStateOut() {
  const list = []; for (const [i, p] of (await fpPaths()).entries()) { const nm = await nameOf(p, i); let w = []; try { w = await fpWings(p); } catch {}
    if (w.length > 1) w.forEach((_, j) => list.push({ id: p + "#" + j, name: nm + " · wing " + (j + 1) })); else list.push({ id: p, name: nm }); }
  fpLog("list", list.map(q => q.id));
  let can = false; try { can = await Forma.getCanEdit(); } catch {}
  fpPost({ t: "state", fp, lib: fpLib, fns: fpFns, list, sel: fpSelNow(), can });
}
let fpLastSel = null, fpMaking = false, fpNeedQ = [], fpNeedBusy = false;
// buildings are read one after another; the one the user opened goes first
async function fpNeedWork() { if (fpNeedBusy) return; fpNeedBusy = true;
  try { while (fpNeedQ.length) { const it = fpNeedQ.shift(); await fpPanelMsg({ t: "need1", ids: it.ids, ext: it.ext }); if (fpNeedQ.length) fpSay(`Floor plans: reading buildings, ${fpNeedQ.length} to go…`); } } finally { fpNeedBusy = false; } }
async function fpPanelMsg(m) {
  if (m.t === "hello") { fpWinSeen = Date.now(); await fpFunctions(); await fpStateOut(); }
  else if (m.t === "alive") { fpWinSeen = Date.now(); const s = fpSelNow(); if (s !== fpLastSel) { fpLastSel = s; fpPost({ t: "sel", sel: s }); } }
  else if (m.t === "need") { fpNeedQ = fpNeedQ.filter(q => q.ids.join("|") !== m.ids.join("|")); const it = { ids: m.ids, ext: m.ext || null }; if (m.first) fpNeedQ.unshift(it); else fpNeedQ.push(it); fpNeedWork(); }
  else if (m.t === "need1") { try { fpPost({ t: "info", key: m.ids.join("|"), B: await fpInfo(m.ids, m.ext) }); } catch (e) { fpSay("Floor plans: could not read the building: " + e.message); fpPost({ t: "info", key: m.ids.join("|"), B: { id: m.ids.join("|"), ids: m.ids, err: e.message } }); } }
  else if (m.t === "save") { const day = fp.set.sunDay; fpUse(m.fp); if (day !== fp.set.sunDay) fpInfoCache.clear(); fpSave(); fpRenderCard(); }
  else if (m.t === "lib") { fpLib = m.lib || []; await fpSaveLib(); }
  else if (m.t === "make") await fpMake(m);
}
// makes the Forma buildings: one per section, floors from two plans (ground, typical), units with program and function
async function fpMake(m) {
  if (fpMaking) return; fpMaking = true;
  try {
    if (!(await Forma.getCanEdit())) { fpSay("Floor plans: you cannot edit this project."); return; }
    if (typeof Forma.elements?.floorStack?.createFromFloors !== "function") { fpSay("Floor plans: this Forma cannot make buildings from floor plans."); return; }
    let made = 0; const done = [], wingsMade = {}, repl = (m.jobs || []).some(j => j.replace);
    for (const job of m.jobs || []) {
      const paths = [];
      for (const s of job.secs) {
        fpSay(`Floor plans: making ${job.name}${job.secs.length > 1 ? " " + (paths.length + 1) + "/" + job.secs.length : ""}…`);
        const { urn } = await ask(Forma.elements.floorStack.createFromFloors({ floors: s.floors, plans: s.plans }), 120000), c = Math.cos(s.a), sn = Math.sin(s.a);
        const r = await ask(Forma.proposal.addElement({ urn, transform: [c, sn, 0, 0, -sn, c, 0, 0, 0, 0, 1, 0, s.o[0], s.o[1], s.z0, 1], name: s.name }), 60000);
        paths.push(r?.path || null); made++; fpLog("made", { name: s.name, urn, path: r?.path, floors: s.floors.length, units: s.plans.map(p => p.units.length) });
      }
      for (const id of job.ids) if (id.includes("#")) wingsMade[fpPathOf(id)] = (wingsMade[fpPathOf(id)] || 0) + 1;
      if (job.replace) for (const id of job.ids) { if (id.includes("#")) continue; try { await ask(Forma.proposal.removeElement({ path: id }), 60000); } catch (e) { fpLog("remove-error", { id, e: String(e?.message || e) }); fpSay("Floor plans: the old building could not be taken away: " + e.message); } }
      done.push({ key: job.key, paths });
    }
    // a building cut into wings goes only when every wing was made
    let kept = 0; if (repl) for (const p in wingsMade) { if (wingsMade[p] >= (fpWingCache.get(p)?.length || 99)) { try { await ask(Forma.proposal.removeElement({ path: p }), 60000); } catch (e) { fpLog("remove-error", { p, e: String(e?.message || e) }); } } else kept++; }
    fpPost({ t: "made", done }); fpSay(`Floor plans: ${made} building${made === 1 ? "" : "s"} made in Forma.` + (kept ? " The old building stays until all its wings are made (Make all)." : ""));
  } catch (e) { console.warn("floor plans make", e); fpLog("make-error", { e: String(e?.message || e), sent: (m.jobs || []).slice(0, 1).map(j => j.secs.slice(0, 1).map(q => ({ floors: q.floors, plans: q.plans.map(pl => ({ id: pl.id, vertices: pl.vertices.length, v0: pl.vertices[0], units: pl.units.slice(0, 3) })) }))) }); fpSay("Floor plans: Forma refused the building: " + (e?.message || e)); fpPost({ t: "made", done: [], err: String(e?.message || e) }); }
  finally { fpMaking = false; }
}
function fpModelChanged() { if (FP_WIN) return; fpSunOCache.clear(); fpGenOk.clear(); fpWingCache.clear(); fpRectCache.clear(); fpInfoCache.clear(); fpObst = null; if (Date.now() - fpWinSeen < 4000) fpStateOut().then(() => fpPost({ t: "model" })); }
async function fpOpen() {
  fpChan();
  if (Date.now() - fpWinSeen < 3500) { fpSay("Floor plans: see the floor plans window."); fpStateOut(); return; }
  if (typeof Forma.openFloatingPanel !== "function") { fpSay("Floor plans: this Forma cannot open a window for extensions."); return; }
  try { const u = new URL(location.href); u.search = "?view=floorplans";
    await Forma.openFloatingPanel({ embeddedViewId: "pupa-floor-plans", url: u.toString(), title: "PUPA floor plans", preferredSize: { width: 1180, height: 780 } }); fpSay("Floor plans: window opened. Select a building in Forma."); }
  catch (e) { fpSay("Floor plans: the window did not open: " + e.message); }
}
function fpRenderCard() {
  const host = $("fp_list"); if (!host) return; const L = Object.values(fp.lay), T = { u: 0, n: 0 };
  $("fp_count").textContent = L.length ? L.length : "";
  host.innerHTML = L.map(l => { const s = l.stats || {}; T.u += s.units || 0; T.n += s.net || 0; return `<div class="fprow"><span class="nm">${esc(l.name || "Building")}</span><span class="v">${s.units ?? "–"} fl. · ${f(s.net)} m²</span></div>`; }).join("")
    + (L.length > 1 ? `<div class="fprow tot"><span class="nm">All</span><span class="v">${T.u} fl. · ${f(T.n)} m²</span></div>` : "");
}
async function fpInit() {
  if (FP_WIN || PLAN_VIEW || /[?&]view=/.test(location.search) || !$("fp_open")) return;
  fpChan(); $("fp_open").onclick = fpOpen; beforeSwitch.push(fpSaveNow);
  await fpLoad(); fpRenderCard();
  if (FP_DEV) window.__fp = { get fp() { return fp; }, fpInfo, fpRect, fpWingsFrom, fpWingsOfPoly, fpOutlineOf, fpSunDirs, fpOptions, fpGeom, fpTrace, fpSecUnits, fpGrids, fpPanelMsg, get lib() { return fpLib; } };
}

// ---------- the window: plan, options, functions, numbers ----------
const fpw = { ready: false, list: [], cur: null, B: {}, lev: "t", tool: "sel", paint: null, sec: 0, unit: null, opts: [], oi: 0, pins: {}, can: false, view: null, autoFit: null, gear: false, U: [], UU: {}, undo: [], repl: true, drag: null, busy: false, saveT: 0 };
const fpwLay = () => fp.lay[fpw.cur] || null, fpwB = () => fpw.B[fpw.cur] || null, fpwClone = o => JSON.parse(JSON.stringify(o));
const fpwPinKey = () => fpw.cur + ":" + fpw.sec;
// the floor shown: "g", "t", "r" or a number; the section's plan that is edited on it (a floor's own plan, else the section's)
const fpwFloorNo = () => typeof fpw.lev === "number" ? fpw.lev : null;
const fpwP = si => { const p = fpwLay()?.secs[si], n = fpwFloorNo(); return p && n && p.type !== "copy" && p.own?.[n] ? p.own[n] : p; };
const fpwFnSet = p => { const n = fpwFloorNo(); if (p.type === "copy" && n && p.units?.fl?.[n]) return ((p.ffn ||= {})[n] ||= {}); return fpw.lev === "g" ? (p.gfn ||= {}) : (p.fn ||= {}); };
const fpwNeed = (key, first) => fpPost({ t: "need", ids: key.split("|"), ext: fp.lay[key]?.ext || null, first: !!first });
function fpwRecalc() {
  const B = fpwB(), lay = fpwLay(); fpw.U = []; delete fpw.UU[fpw.cur];
  if (!B || B.err || !lay) return;
  if (fpw.sec >= lay.secs.length) fpw.sec = 0;
  // the axes follow the section: first on its start, last on its end
  if (lay.type !== "copy") { const b = fpBounds(B, lay); lay.secs.forEach((p, i) => { const S = b[i + 1] - b[i]; if (p.G) p.G = [0, ...[...new Set(p.G.map(fpR))].filter(g => g > 0.5 && g < S - 0.5).sort((m, n) => m - n), fpR(S)]; }); }
  fpw.U = fpwUnitsOf(fpw.cur) || [];
}
function fpwTrack() { const l = fpwLay(); if (l) l.user = true; fpw.undo.push(JSON.stringify(fp.lay)); if (fpw.undo.length > 40) fpw.undo.shift(); }
function fpwSave() { const B = fpwB(), lay = fpwLay(); if (B && !B.err && lay) { lay.stats = fpLayStats(B, lay); lay.L = B.L; lay.D = B.D; lay.at = [B.o[0], B.o[1], B.a]; } fpPost({ t: "save", fp }); }
function fpwChanged(opts) { if (opts?.all) for (const k of fpwKeys()) { delete fpw.UU[k]; if (k !== fpw.cur) fp.lay[k].stats = fpLayStats(fpw.B[k], fp.lay[k]); } fpwRecalc(); if (opts?.options !== false) fpwOptions(); fpwSave(); fpwRender(); fpwDraw(); }
const fpwSig = p => JSON.stringify([p.mode, p.side, p.xs0, p.xs1, p.df, p.db, !!p.tl, !!p.tr, p.mg || [], p.pk || ""]);
const fpwStairs = () => { const own = fpLib.filter(t => t.kind === "stair"); return own.length ? own : FP_STAIRS; };
function fpwMeta(p, cx, note) { const U = fpSecUnits(p, cx, "t"), apts = U.filter(u => fpIsApt(u.fn)), mix = {}; for (const u of apts) mix[u.fn] = (mix[u.fn] || 0) + 1;
  return { p, note, joined: 0, bad: apts.filter(u => u.bad.length).length, n: apts.length, mix, net: apts.reduce((a, u) => a + u.net, 0) }; }
function fpwOptions() {
  const B = fpwB(), lay = fpwLay(); fpw.opts = []; fpw.oi = 0;
  if (!B || B.err || !lay || lay.type === "copy") return;
  const cx = fpCtx(B, lay, fpw.sec), cur = lay.secs[fpw.sec], pin = fpwPinOf(fpw.cur, fpw.sec, cur);
  fpw.opts = fpOptions(lay.type, cx, pin ? { ...pin, G: cur.G } : null, cur);
  const s = fpwSig(cur), i = fpw.opts.findIndex(o => fpwSig(o.p) === s);
  const mine = i >= 0 ? fpw.opts[i] : fpwMeta(cur, cx, "yours"); if (i < 0) fpw.opts.unshift(mine);
  fpw.opts.sort((a, b) => (a.n || 0) - (b.n || 0) || (a.score ?? 0) - (b.score ?? 0)); fpw.oi = fpw.opts.indexOf(mine);          // left = fewer flats, right = more; the best of an equal number first
}
function fpwOpenId(id, force) {
  if (!id) return;
  if (!fpw.list.some(b => b.id === id) && fpw.list.some(b => b.id === id + "#0")) id += "#0";
  const key = Object.keys(fp.lay).find(k => k.split("|").includes(id)) || id;
  if (fpw.cur === key && !force) return;
  fpw.cur = key; fpw.sec = 0; fpw.unit = null; fpw.opts = []; fpw.U = []; fpw.fac = null;
  if (!fpw.B[key]) { fpwNeed(key, true); fpSay("Reading the building…"); }
  else fpwGot(key);
  fpwRender(); fpwDraw();
}
function fpwGot(key) {
  const B = fpw.B[key]; if (!B || B.err || fpw.cur !== key) { fpwRender(); fpwDraw(); return; }
  let lay = fp.lay[key];
  if (lay && lay.type !== "copy" && (Math.abs((lay.L ?? B.L) - B.L) > 0.3 || Math.abs((lay.D ?? B.D) - B.D) > 0.3)) { fp.lay[key] = lay = Object.assign(fpNewLayout(B, lay.type, lay.n), { made: lay.made }); fpSay("The building changed size: divided again."); }
  if (lay && lay.type === "copy" && !lay.made && !lay.user && B.exist) lay.secs[0].units = fpFillGaps(B, B.exist);
  if (lay && lay.type === "copy" && lay.secs[0].units) { const u = lay.secs[0].units; for (const k of ["g", "t"]) if (u[k]) u[k] = fpCutUnits(B, u[k]); for (const k in u.fl || {}) u.fl[k] = fpCutUnits(B, u.fl[k]); }      // a copied plan stays inside its wing
  if (lay && lay.secs.some(q => q.mode === "edge")) lay = null;                      // galleries along the facade are no longer made
  if (lay && key.includes("#") && lay.at && (Math.hypot(lay.at[0] - B.o[0], lay.at[1] - B.o[1]) > 1.5 || Math.abs(Math.cos(lay.at[2] - B.a)) < 0.99)) lay = null;      // this number is another wing now
  if (lay && key.includes("#") && !lay.at && lay.type === "copy") lay = null;
  if (lay && lay.type !== "copy" && B.exist && !lay.user && !lay.made) lay = null;   // units already in Forma are shown first
  if (lay?.chk) fp.lay[key] = lay = fpRecheck(B, lay);
  if (!lay) fp.lay[key] = lay = fpFirstLayout(B);
  fpwChanged();
}
// every building of the proposal is read (one after another) and gets its plan, so the whole site can be worked on
function fpwReadAll(again) { const have = new Set(fpw.list.map(b => b.id)); let gone = 0; if (have.size) for (const k of Object.keys(fp.lay)) if (!k.split("|").some(id => have.has(id))) { delete fp.lay[k]; delete fpw.B[k]; gone++; }
  if (gone) fpPost({ t: "save", fp }); const joined = new Set(); for (const k of Object.keys(fp.lay)) if (k.includes("|")) { for (const id of k.split("|")) joined.add(id); if (again || !fpw.B[k]) fpwNeed(k, k === fpw.cur); }
  for (const b of fpw.list) if (!joined.has(b.id) && (again || !fpw.B[b.id])) fpwNeed(b.id, b.id === fpw.cur); }
function fpwInfo(key, B) {
  if (B && !B.err && JSON.stringify(B.ext || null) !== JSON.stringify(fp.lay[key]?.ext || null) && fp.lay[key]) return;       // an answer for a length that was changed since
  fpw.B[key] = B; delete fpw.UU[key];
  if (key === fpw.cur) { fpwGot(key); return; }
  if (B && !B.err && !Object.keys(fp.lay).some(k => k !== key && key.split("|").some(id => k.split("|").includes(id)))) {
    let lay = fp.lay[key];
    if (lay && key.includes("#") && (lay.at ? Math.hypot(lay.at[0] - B.o[0], lay.at[1] - B.o[1]) > 1.5 || Math.abs(Math.cos(lay.at[2] - B.a)) < 0.99 : lay.type === "copy")) lay = null;
    if (lay && lay.type !== "copy" && (Math.abs((lay.L ?? B.L) - B.L) > 0.3 || Math.abs((lay.D ?? B.D) - B.D) > 0.3 || lay.secs.some(q => q.mode === "edge") || (B.exist && !lay.user && !lay.made))) lay = null;
    if (lay?.chk) lay = fp.lay[key] = fpRecheck(B, lay);
    if (!lay) lay = fp.lay[key] = fpFirstLayout(B); else if (lay.type === "copy" && !lay.made && !lay.user && B.exist) lay.secs[0].units = fpFillGaps(B, B.exist);
    lay.stats = fpLayStats(B, lay); lay.L = B.L; lay.D = B.D; lay.at = [B.o[0], B.o[1], B.a]; clearTimeout(fpw.saveT); fpw.saveT = setTimeout(() => { fpPost({ t: "save", fp }); fpwRender(); }, 600); }
  fpwDraw();
}
function fpWinMsg(m) {
  if (m.t === "state") { if (!fpw.ready) { fpUse(m.fp); fpw.ready = true; } fpLib = m.lib || []; fpFns = m.fns || []; fpAutoMap(); fpw.list = m.list || []; fpw.can = !!m.can; if (m.sel && !fpw.cur) fpwOpenId(m.sel); fpwReadAll(); fpwRender(); fpwDraw(); }
  else if (m.t === "sel") { if (m.sel) fpwOpenId(m.sel); }
  else if (m.t === "info") fpwInfo(m.key, m.B);
  else if (m.t === "msg") fpSay(m.text);
  else if (m.t === "model") { fpSay("The model changed: reading the buildings and the sun again…"); fpwReadAll(true); }
  else if (m.t === "made") { fpw.busy = false;
    for (const d of m.done || []) { const lay = fp.lay[d.key]; if (!lay || d.paths.some(p => !p)) continue; const rep = lay.wasRepl; if (rep) { delete fp.lay[d.key]; delete fpw.B[d.key]; }
      d.paths.forEach((p, i) => { fp.lay[p] = { ids: [p], name: lay.name + (d.paths.length > 1 ? " " + (i + 1) : ""), type: lay.type, n: 1, secs: [lay.secs[lay.type === "copy" ? 0 : i]], made: true, chk: true, ...(lay.forma && lay.secs.length === 1 ? { forma: lay.forma } : {}), L: lay.type === "copy" ? lay.L : (lay.cut && lay.cut.length === lay.n - 1 ? [0, ...lay.cut, lay.L] : Array.from({ length: lay.n + 1 }, (_, j) => lay.L * j / lay.n)).slice(i, i + 2).reduce((a, b) => b - a), D: lay.D, stats: null }; });
      if (rep && fpw.cur === d.key) { fpw.cur = null; fpwOpenId(d.paths[0]); } }
    fpPost({ t: "save", fp }); fpwRender(); }
}

// ---------- drawing the site plan: every building with its typical floor, north up ----------
function fpwUnitsOf(key) {
  const hit = fpw.UU[key]; if (hit) return hit; const B = fpw.B[key], lay = fp.lay[key]; if (!B || B.err || !lay) return null;
  const n = fpwFloorNo();
  return fpw.UU[key] = lay.secs.map((p, i) => { const cx = fpCtx(B, lay, i), over = n != null && n >= fpFloors(B, p).length, eff = n && p.type !== "copy" && p.own?.[n] ? p.own[n] : p, units = over ? Object.assign([], { meta: null }) : fpSecUnits(p, cx, fpw.lev === "g" ? "g" : n != null ? n : "t"); return { cx, p: eff, units, over }; });
}
const fpwKeys = () => Object.keys(fp.lay).filter(k => fpw.B[k] && !fpw.B[k].err);
const fpwL2W = (B, x, y) => [B.o[0] + B.u[0] * x - B.u[1] * y, B.o[1] + B.u[1] * x + B.u[0] * y];
const fpwW2L = (B, wx, wy) => { const dx = wx - B.o[0], dy = wy - B.o[1]; return [dx * B.u[0] + dy * B.u[1], -dx * B.u[1] + dy * B.u[0]]; };
function fpwFit(keys) {
  const cv = $("fpw_cv"); let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const k of keys) { const B = fpw.B[k]; if (!B || B.err) continue; for (const [x, y] of [[0, 0], [B.L, 0], [B.L, B.D], [0, B.D]]) { const w = fpwL2W(B, x, y); x0 = Math.min(x0, w[0]); x1 = Math.max(x1, w[0]); y0 = Math.min(y0, w[1]); y1 = Math.max(y1, w[1]); } }
  if (!cv || x0 === Infinity) return null;
  return { cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, s: Math.max(0.3, Math.min(60, (cv.clientWidth - 90) / Math.max(1, x1 - x0), (cv.clientHeight - 90) / Math.max(1, y1 - y0))) };
}
function fpwGeo() {
  const cv = $("fpw_cv"); if (!cv) return null; const W = cv.clientWidth, H = cv.clientHeight;
  if (!fpw.view || fpw.autoFit) { const v = fpwFit(fpwKeys()); if (v) { fpw.view = v; if (fpw.autoFit == null) fpw.autoFit = true; } }
  const v = fpw.view; if (!v) return null;
  const S = (wx, wy) => [W / 2 + (wx - v.cx) * v.s, H / 2 - (wy - v.cy) * v.s], iS = (px, py) => [(px - W / 2) / v.s + v.cx, (H / 2 - py) / v.s + v.cy];
  return { W, H, v, S, iS, M: B => (x, y) => { const w = fpwL2W(B, x, y); return S(w[0], w[1]); }, L: (B, px, py) => { const w = iS(px, py); return fpwW2L(B, w[0], w[1]); } };
}
// why a flat is marked red, in words
function fpwWhy(u, set) { const n = v => String(Math.round(v * 10) / 10).replace(".", ","), W = { sun: `sun ${n(u.sun ?? 0)} h, needs ${n(set.sunH)}`, facade: `facade ${n(u.facMax)} m, needs ${n(set.minFac)}`, narrow: u.rooms ? "no room for a living room" : `no facade for a living room (${n(set.minLiv)} m)`, deep: `${n(u.dep)} m deep, at most ${n(set.maxDep)}`, big: `${Math.round(u.net)} m², at most ${set.aMax}`, access: "no door to the corridor" }; return u.bad.map(b => W[b] || b); }
// sun view: hours as colour. Under the least hours: cool blues; from there up to 8 h: yellow to orange
function fpwRamp(h, set) { if (h == null) return "#e5e5ea"; if (h < 0) return "#3a3a3c"; const mix = (a, b, t) => "rgb(" + a.map((v, i) => Math.round(v + (b[i] - v) * Math.max(0, Math.min(1, t)))).join(",") + ")";
  return h < set.sunH ? mix([72, 88, 130], [233, 232, 224], h / Math.max(0.1, set.sunH)) : mix([233, 232, 224], [250, 168, 78], (h - set.sunH) / Math.max(0.1, 8 - set.sunH)); }      // one run: dark blue (no sun) - pale (just enough) - orange (8 h)
const fpwSunCol = fpwRamp;
// hours per metre made into a smooth run: [from, to, hours] in quarter metres, in between two metres the hours are blended
function fpwSm(arr, len) { const out = [], n = arr.length, ok = v => v != null && v >= 0; for (let i = 0; i < n; i++) { const e = Math.min(i + 1, len ?? n); for (let k = 0; k < 4; k++) { const a = i + k / 4, b = Math.min(i + (k + 1) / 4 + 0.02, e + 0.02); if (a >= e) break; const t = (k + 0.5) / 4 - 0.5, j = t < 0 ? i - 1 : i + 1, v = arr[i];
      out.push([a, Math.min(b, (len ?? n) + 0.0), ok(v) && j >= 0 && j < n && ok(arr[j]) ? v + (arr[j] - v) * Math.abs(t) : v]); } } return out; }
const FPW_LENS = 13;                                   // px per metre from which wall lengths are written
const FPW_DIMS = 7.5;                                  // px per metre up to which the outer sizes stay
function fpwDrawB(c, g, key, cur) {
  const B = fpw.B[key], lay = fp.lay[key], U = fpwUnitsOf(key); if (!U) return;
  const m = g.M(B), v = g.v, set = fp.set, roof = fpw.lev === "r", sv = fpw.sunView && !roof, D = B.D, FONT = "-apple-system, system-ui, sans-serif";
  const path = P => { c.beginPath(); P.forEach((p, i) => { const q = m(p[0], p[1]); i ? c.lineTo(q[0], q[1]) : c.moveTo(q[0], q[1]); }); c.closePath(); }, line = (a, b) => { const p = m(a[0], a[1]), q = m(b[0], b[1]); c.beginPath(); c.moveTo(p[0], p[1]); c.lineTo(q[0], q[1]); c.stroke(); };
  const sh = (P, ox) => P.map(p => [p[0] + ox, p[1]]);
  for (const s of U) for (const u of s.units) { const stair = u.fn === "st"; path(sh(u.poly, s.cx.x0)); c.fillStyle = roof ? (stair ? "#cfcfd4" : "#fff") : sv ? (fpIsApt(u.fn) ? fpwRamp(u.sun, set) : "#f1f1f3") : fpCol(u.fn); c.fill();
    if (roof && !stair) continue; c.strokeStyle = "#77777d"; c.lineWidth = Math.max(0.6, Math.min(4, set.wApt * v.s * 0.5)); c.stroke();
    if (stair) { c.strokeStyle = "rgba(0,0,0,.35)"; c.lineWidth = 1; const xs = u.poly.map(p => p[0]), ys = u.poly.map(p => p[1]), x0 = Math.min(...xs) + s.cx.x0, x1 = Math.max(...xs) + s.cx.x0, y0 = Math.min(...ys), y1 = Math.max(...ys);
      line([x0, y0], [x1, y1]); line([x0, y1], [x1, y0]); } }
  // grids over the units
  // the snap grid, along this building's own axes (shown when a step is at least 5 px)
  { const st = set.snap > 0 ? set.snap : 0.5; if (cur && st * v.s >= 5 && !roof) { c.lineWidth = 1; const e = 2;
      for (let i = Math.ceil(-e / st); i * st <= B.L + e + 1e-6; i++) { const x = i * st, whole = Math.abs(x - Math.round(x)) < 1e-6; c.strokeStyle = whole ? "rgba(0,0,0,.085)" : "rgba(0,0,0,.04)"; line([x, -e], [x, D + e]); }
      for (let i = Math.ceil(-e / st); i * st <= D + e + 1e-6; i++) { const y = i * st, whole = Math.abs(y - Math.round(y)) < 1e-6; c.strokeStyle = whole ? "rgba(0,0,0,.085)" : "rgba(0,0,0,.04)"; line([-e, y], [B.L + e, y]); } } }
  const sib = !cur && !roof && fpw.cur && key.includes("#") && fpw.cur.includes("#") && key.split("#")[0] === fpw.cur.split("#")[0];      // another wing of the chosen building: its axes show too, along its own walls
  if (cur || sib) { let no = 0; c.font = "600 10px " + FONT; if (sib) c.globalAlpha = 0.6;
    for (const s of U.filter((_, i) => sib || U.length < 2 || i === fpw.sec)) { const G = s.p.type === "copy" ? fpwCopyG(s.units, s.cx.S).filter(x => !(s.p.gHide || []).some(h => Math.abs(h - x) < 0.05)) : s.p.G || [0, s.cx.S]; G.forEach((x, i) => { no++; c.lineWidth = 1; c.setLineDash([12, 3, 2, 3]); c.strokeStyle = "rgba(60,110,190,.38)"; line([x + s.cx.x0, 0], [x + s.cx.x0, D]); c.strokeStyle = "#5b86c9"; line([x + s.cx.x0, -2.6], [x + s.cx.x0, 0]); line([x + s.cx.x0, D], [x + s.cx.x0, D + 2.6]); c.setLineDash([]);
        if (v.s > 3.5) { const q = m(x + s.cx.x0, D + 2.6 + 8 / v.s); c.beginPath(); c.arc(q[0], q[1], 8, 0, 6.3); c.fillStyle = "#fff"; c.fill(); c.strokeStyle = "#5b86c9"; c.lineWidth = 1; c.stroke(); c.fillStyle = "#3d6bb3"; c.font = "600 10px " + FONT; c.fillText(String(no), q[0], q[1] + 0.5); }
        if (i && (x - G[i - 1]) * v.s > 26) { const q = m((x + G[i - 1]) / 2 + s.cx.x0, D + 2.6 + 8 / v.s); c.font = "10px " + FONT; c.fillStyle = "#3d6bb3"; const tx = (x - G[i - 1]).toFixed(2).replace(/\.?0+$/, ""); c.fillText(tx, q[0], q[1]); c.fillRect(q[0] - c.measureText(tx).width / 2, q[1] + 6, c.measureText(tx).width, 0.7);
          if (cur && i < G.length - 1) (fpw.dimHits ||= []).push({ x: q[0], y: q[1], si: U.indexOf(s), i, val: x - G[i - 1], copy: s.p.type === "copy" }); } }); }  c.globalAlpha = 1; }
  if ((cur || sib) && !roof) { const FLn = fpwFacLines(key); if (FLn.length) { if (sib) c.globalAlpha = 0.6; for (const q of FLn) { const [x0, y0, x1, y1] = q.seg, [nx, ny] = q.nrm; c.lineWidth = 1; c.setLineDash([12, 3, 2, 3]); c.strokeStyle = "rgba(150,90,190,.45)"; line([x0, y0], [x1, y1]); c.strokeStyle = "#9a5fc0"; line([x0 - nx * 2.6, y0 - ny * 2.6], [x0, y0]); c.setLineDash([]);
        if (v.s > 3.5) { const p = m(x0 - nx * (2.6 + 8 / v.s), y0 - ny * (2.6 + 8 / v.s)); c.beginPath(); c.arc(p[0], p[1], 8, 0, 6.3); c.fillStyle = "#fff"; c.fill(); c.strokeStyle = "#9a5fc0"; c.lineWidth = 1; c.stroke(); c.fillStyle = "#7d45a6"; c.font = "600 10px " + FONT; c.fillText(String.fromCharCode(65 + q.gi % 26) + (q.n + 1), p[0], p[1] + 0.5); } } c.globalAlpha = 1; } }
  for (const s of U) if (s.over && !roof) { path([[s.cx.x0, 0], [s.cx.x0 + s.cx.S, 0], [s.cx.x0 + s.cx.S, D], [s.cx.x0, D]]); c.fillStyle = "#fff"; c.fill(); if (v.s > 2) { const q = m(s.cx.x0 + s.cx.S / 2, D / 2); c.fillStyle = "#aeaeb2"; c.font = "11px " + FONT; c.fillText("no floor " + (fpwFloorNo() + 1), q[0], q[1]); } }
  if (roof && v.s > 2) { const q = m(B.L / 2, D / 2); c.fillStyle = "#8e8e93"; c.font = "12px " + FONT; c.fillText("Roof · " + Math.round(B.L * D) + " m²", q[0], q[1]); }
  if (fpNeedsClip(B)) { path(B.out); c.strokeStyle = "#4b4b50"; c.lineWidth = Math.max(1.5, Math.min(9, set.wOut * v.s * 0.7)); c.stroke(); }                  // the building keeps its own shape
  else { path([[0, 0], [B.L, 0], [B.L, D], [0, D]]); c.strokeStyle = "#4b4b50"; c.lineWidth = Math.max(1.5, Math.min(9, set.wOut * v.s * 0.7)); c.stroke(); }
  { // where one building ends and the next starts (sections, wings): a double line as heavy as the outer wall, with marks past the facade
    const W = Math.max(3, Math.min(11, set.wOut * v.s * 0.9)), J = [], R = fpRegion(B), e = Math.min(1.6, 14 / v.s);
    for (const s of U.slice(1)) { if (!fpNeedsClip(B)) { J.push([[s.cx.x0, 0], [s.cx.x0, D], 1]); continue; }                 // only where the building is
      let y0 = null; for (let y = 0; y <= D + 0.26; y += 0.25) { const ins = y <= D && fpIn(R, s.cx.x0, Math.min(D - 0.01, y + 0.01)); if (ins && y0 == null) y0 = y; if (!ins && y0 != null) { J.push([[s.cx.x0, y0], [s.cx.x0, y], 1]); y0 = null; } } }
    if (key.includes("#") && fpNeedsClip(B)) R.forEach((p, i) => { const q = R[(i + 1) % R.length], l = Math.hypot(q[0] - p[0], q[1] - p[1]); if (l < 0.5) return; const nx = (q[1] - p[1]) / l * 0.3, ny = -(q[0] - p[0]) / l * 0.3, mx = (p[0] + q[0]) / 2, my = (p[1] + q[1]) / 2;
      if (fpIn(B.out, mx + nx, my + ny) && fpIn(B.out, mx - nx, my - ny)) J.push([p, q, 0]); });                              // a side of this wing that lies inside the building = the join to the next wing
    for (const [p, q, ext] of J) { const l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1, dx = (q[0] - p[0]) / l, dy = (q[1] - p[1]) / l;
      c.lineCap = "butt"; c.strokeStyle = "#2c2c2e"; c.lineWidth = W; line(p, q); c.strokeStyle = "#fff"; c.lineWidth = Math.max(1, W * 0.3); line(p, q);
      if (ext && v.s > 1.2) { c.strokeStyle = "#2c2c2e"; c.lineWidth = 1.5; line([p[0] - dx * e, p[1] - dy * e], p); line(q, [q[0] + dx * e, q[1] + dy * e]); } } }
  if (B.sunO && fpNeedsClip(B) && !roof && (sv || v.s >= 3)) { const SO = B.sunO[FP_SUNLEV] || B.sunO.t, o = set.wOut / 2 + (sv ? 0 : 0.15), t = sv ? Math.max(1.6, 7 / v.s) : Math.max(0.3, 3 / v.s); c.globalAlpha = sv ? 1 : 0.75;
    B.out.forEach((a, i) => { const b = B.out[(i + 1) % B.out.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, dx = (b[0] - a[0]) / l, dy = (b[1] - a[1]) / l, nx = dy, ny = -dx; for (const [s0, s1, h] of fpwSm(SO[i] || [], l)) { const P4 = [[a[0] + dx * s0 + nx * o, a[1] + dy * s0 + ny * o], [a[0] + dx * s1 + nx * o, a[1] + dy * s1 + ny * o], [a[0] + dx * s1 + nx * (o + t), a[1] + dy * s1 + ny * (o + t)], [a[0] + dx * s0 + nx * (o + t), a[1] + dy * s0 + ny * (o + t)]];
        c.fillStyle = fpwRamp(h, set); path(P4); c.fill(); } }); c.globalAlpha = 1; }
  else if (B.sun && !roof && (sv || v.s >= 3)) { const S = B.sun[FP_SUNLEV] || B.sun.t, o = set.wOut / 2 + (sv ? 0 : 0.15), t = sv ? Math.max(1.6, 7 / v.s) : Math.max(0.3, 3 / v.s), q = (h, P) => { c.fillStyle = fpwRamp(h, set); path(P); c.fill(); };
    c.globalAlpha = sv ? 1 : 0.75;                                                             // outside the Sun view a thin band only
    for (const [a, b, h] of fpwSm(S.f, B.L)) q(h, [[a, -o], [b, -o], [b, -o - t], [a, -o - t]]); for (const [a, b, h] of fpwSm(S.b, B.L)) q(h, [[a, D + o], [b, D + o], [b, D + o + t], [a, D + o + t]]);
    for (const [a, b, h] of fpwSm(S.l, D)) q(h, [[-o, a], [-o, b], [-o - t, b], [-o - t, a]]); for (const [a, b, h] of fpwSm(S.r, D)) q(h, [[B.L + o, a], [B.L + o, b], [B.L + o + t, b], [B.L + o + t, a]]); c.globalAlpha = 1; }
  if (!roof) for (const [si, s] of U.entries()) for (const u of s.units) {
    const big = (u.rects || [[Math.min(...u.poly.map(p => p[0])), Math.min(...u.poly.map(p => p[1])), Math.max(...u.poly.map(p => p[0])), Math.max(...u.poly.map(p => p[1]))]]).reduce((a, r) => (r[2] - r[0]) * (r[3] - r[1]) > (a[2] - a[0]) * (a[3] - a[1]) ? r : a);
    const q = m((big[0] + big[2]) / 2 + s.cx.x0, (big[1] + big[3]) / 2), info = fpFnInfo(u.fn), wpx = Math.min(big[2] - big[0], big[3] - big[1]) * v.s, small = wpx < 46;
    if (sv && u.bad.includes("sun")) { path(sh(u.poly, s.cx.x0)); c.strokeStyle = "#ff3b30"; c.lineWidth = 2.5; c.stroke(); }
    else if (u.bad.length && !sv && fpw.prob !== false) { path(sh(u.poly, s.cx.x0)); c.fillStyle = "rgba(235,87,87,.16)"; c.fill(); c.strokeStyle = "#e5686a"; c.lineWidth = v.s > 3 ? 1.6 : 1; c.setLineDash([5, 4]); c.stroke(); c.setLineDash([]); }
    if (cur && fpw.unit && fpw.unit.sec === si && fpw.unit.k === u.k) { path(sh(u.poly, s.cx.x0)); c.strokeStyle = "#007aff"; c.lineWidth = 3; c.stroke(); }
    if (wpx < 16) continue;
    if (sv) { if (fpIsApt(u.fn)) { const dark = u.sun != null && u.sun < set.sunH * 0.6; c.fillStyle = dark ? "#fff" : "#1c1c1e"; c.font = "600 " + (small ? 10 : 13) + "px " + FONT; c.fillText(u.sun == null ? "–" : String(u.sun).replace(".", ",") + (small ? "" : " h"), q[0], q[1] - (small ? 0 : 5)); if (!small) { c.font = "10px " + FONT; c.fillText(info.short, q[0], q[1] + 9); } } continue; }
    const ub = fpw.prob !== false && u.bad.length;
    c.fillStyle = ub ? "#b8322e" : "#2c2c2e"; c.font = "600 11px " + FONT; c.fillText(small ? info.short : info.short + (u.fn === "st" ? "" : " · " + Math.round(u.net) + " m²"), q[0], q[1] - (small || u.fn === "st" || u.fn === "co" ? 0 : 7));
    if (!small && fpIsApt(u.fn)) { c.font = "10px " + FONT; c.fillStyle = ub ? "#b8322e" : "#77777d"; c.fillText(ub ? fpwWhy(u, set)[0] + (u.bad.length > 1 ? " +" + (u.bad.length - 1) : "") : u.sun == null ? "" : "sun " + String(u.sun).replace(".", ",") + " h", q[0], q[1] + 8); } }
  if (fpw.lev === "g" && v.s > 2) { c.fillStyle = "#1c1c1e"; const tri = (x, y, d) => { path([[x, y], [x - 0.8, y + d], [x + 0.8, y + d]]); c.fill(); };
    for (const s of U) { if (s.p.type === "copy") continue; const xs = s.p.type === "row" ? s.units.map(u => (Math.min(...u.poly.map(p => p[0])) + Math.max(...u.poly.map(p => p[0]))) / 2) : [(s.p.xs0 + s.p.xs1) / 2];
      for (const x of xs) { tri(x + s.cx.x0, D + 1.1, 1.4); tri(x + s.cx.x0, -1.1, -1.4); } } }
  if (v.s > 0.5 && v.s < (cur ? 4.2 : FPW_DIMS)) {              // the outer sizes, section by section (a wing: its own part of the outline); kept until rooms are well readable; the chosen one shows its axes instead
    const wing = key.includes("#") && fpNeedsClip(B), O2 = wing ? fpRegion(B) : fpNeedsClip(B) ? B.out : [[0, 0], [B.L, 0], [B.L, D], [0, D]], cuts = U.slice(1).map(s => s.cx.x0); c.font = "700 12px " + FONT;
    O2.forEach((a0, i) => { const b0 = O2[(i + 1) % O2.length], l0 = Math.hypot(b0[0] - a0[0], b0[1] - a0[1]); if (l0 < 0.3) return; const nx = (b0[1] - a0[1]) / l0, ny = -(b0[0] - a0[0]) / l0;
      if (wing) { const mx = (a0[0] + b0[0]) / 2, my = (a0[1] + b0[1]) / 2; if (fpIn(B.out, mx + nx * 0.3, my + ny * 0.3) && fpIn(B.out, mx - nx * 0.3, my - ny * 0.3)) return; }       // a join to the next wing: no size
      const ts = [0, 1]; for (const x of cuts) { const t = (x - a0[0]) / (b0[0] - a0[0]); if (isFinite(t) && t > 0.01 && t < 0.99) ts.push(t); } ts.sort((p, q) => p - q);
      for (let k = 0; k + 1 < ts.length; k++) { const a = [a0[0] + (b0[0] - a0[0]) * ts[k], a0[1] + (b0[1] - a0[1]) * ts[k]], b = [a0[0] + (b0[0] - a0[0]) * ts[k + 1], a0[1] + (b0[1] - a0[1]) * ts[k + 1]], l = l0 * (ts[k + 1] - ts[k]); if (l * v.s < 30) continue;
        const off = 1.2 + 11 / v.s, q = m((a[0] + b[0]) / 2 + nx * off, (a[1] + b[1]) / 2 + ny * off);
        c.strokeStyle = "#1c1c1e"; c.lineWidth = 1; const o1 = off - 3 / v.s, o2 = off + 3 / v.s; line([a[0] + nx * off, a[1] + ny * off], [b[0] + nx * off, b[1] + ny * off]); line([a[0] + nx * o1, a[1] + ny * o1], [a[0] + nx * o2, a[1] + ny * o2]); line([b[0] + nx * o1, b[1] + ny * o1], [b[0] + nx * o2, b[1] + ny * o2]);
        const t = String(Math.round(l * 10) / 10).replace(".", ","), w = c.measureText(t).width + 8; c.fillStyle = "#fff"; c.fillRect(q[0] - w / 2, q[1] - 8, w, 16); c.fillStyle = "#1c1c1e"; c.fillText(t, q[0], q[1] + 0.5); } }); }
  if (v.s >= FPW_LENS && !roof) { c.font = "9px " + FONT;                                                   // close up: the length of every wall line, written inside its room
    for (const s of U) for (const u of s.units) { const P0 = sh(u.poly, s.cx.x0), P = P0.filter((p, i) => { const a = P0[(i + P0.length - 1) % P0.length], b = P0[(i + 1) % P0.length]; return Math.abs((p[0] - a[0]) * (b[1] - p[1]) - (p[1] - a[1]) * (b[0] - p[0])) > 0.01 * (Math.hypot(p[0] - a[0], p[1] - a[1]) + Math.hypot(b[0] - p[0], b[1] - p[1])); });
      P.forEach((a, i) => { const b = P[(i + 1) % P.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]); if (l * v.s < 36) return; let nx = (b[1] - a[1]) / l, ny = -(b[0] - a[0]) / l; const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2; if (!fpIn(P, mx + nx * 0.1, my + ny * 0.1)) { nx = -nx; ny = -ny; }
        const o = 8 / v.s + set.wIn / 2, q = m(mx + nx * o, my + ny * o), A = m(a[0], a[1]), Bq = m(b[0], b[1]); let an = Math.atan2(Bq[1] - A[1], Bq[0] - A[0]); if (an > Math.PI / 2 + 1e-3 || an <= -Math.PI / 2 + 1e-3) an += Math.PI;
        c.save(); c.translate(q[0], q[1]); c.rotate(an); c.fillStyle = "rgba(60,60,67,.75)"; c.fillText(l.toFixed(2).replace(/\.?0+$/, "").replace(".", ","), 0, 0); c.restore(); }); } }
  if (cur && fpw.fac && !roof) { c.strokeStyle = "#007aff"; c.lineWidth = 4; c.lineCap = "round"; line(fpw.fac.a, fpw.fac.b); c.lineCap = "butt"; }
  if (cur && fpw.tool === "lines" && !roof) { const Ln = fpwLines(); if (Ln) { c.lineCap = "round"; Ln.W.forEach((w, i) => { c.strokeStyle = i === Ln.sel ? "#f0961e" : "#2882f0"; c.lineWidth = i === Ln.sel ? 3.5 : 2; line([w[0], w[1]], [w[2], w[3]]);
        for (const e of [0, 2]) { const q = m(w[e], w[e + 1]); c.beginPath(); c.arc(q[0], q[1], i === Ln.sel ? 5 : 3, 0, 6.3); c.fillStyle = "#fff"; c.fill(); c.lineWidth = i === Ln.sel ? 3.5 : 1.5; c.stroke(); } });      // every point of every wall
      { const R = fpwLinesOutline(); c.strokeStyle = "rgba(40,130,240,.45)"; c.lineWidth = 1.5; R.forEach((a, i) => line(a, R[(i + 1) % R.length])); }
      if (fpw.rub) { c.strokeStyle = "#2882f0"; c.lineWidth = 2; c.setLineDash([5, 4]); line(fpw.rub.slice(0, 2), fpw.rub.slice(2)); c.setLineDash([]); const q = m(fpw.rub[2], fpw.rub[3]), len = Math.hypot(fpw.rub[2] - fpw.rub[0], fpw.rub[3] - fpw.rub[1]); c.fillStyle = "#1c1c1e"; c.font = "11px " + FONT; c.fillText(String(Math.round(len * 100) / 100).replace(".", ",") + " m", q[0] + 26, q[1] - 10); }
      c.lineCap = "butt"; } }
  if (cur) { if (fpw.tool === "sel" && !roof) { c.strokeStyle = "#007aff"; c.lineWidth = 4; c.lineCap = "round"; for (const h of fpwHandles()) { if (h.ax === "w") { c.strokeStyle = "rgba(0,122,255,.6)"; c.lineWidth = 1.5; if (h.o === "v") line([h.x, h.y0], [h.x, h.y1]); else line([h.x0, h.y], [h.x1, h.y]); continue; } if (h.ax === "g") continue; const hc = h.ax === "cx" ? [175, 82, 222] : h.ax === "sec" || h.ax === "end" ? [240, 150, 40] : [40, 130, 240]; c.lineWidth = 1; c.strokeStyle = `rgba(${hc},.45)`; if (h.ax === "y") line([h.x0 + h.ox, h.y], [h.x1 + h.ox, h.y]); else line([h.x + h.ox, h.y0], [h.x + h.ox, h.y1]); c.lineWidth = 3; c.strokeStyle = `rgba(${hc},.9)`;
      if (h.ax === "y") { const d = Math.min((h.x1 - h.x0) / 2 - 0.1, 6 / v.s); line([h.x + h.ox - d, h.y], [h.x + h.ox + d, h.y]); continue; } const ym = (h.y0 + h.y1) / 2, d = Math.min((h.y1 - h.y0) / 2 - 0.2, 6 / v.s); line([h.x + h.ox, ym - d], [h.x + h.ox, ym + d]); } c.lineCap = "butt"; }
    if (fpw.ghostPoly) { path(fpw.ghostPoly); c.fillStyle = "rgba(0,122,255,.15)"; c.fill(); c.strokeStyle = "#007aff"; c.lineWidth = 2; c.setLineDash([5, 4]); c.stroke(); c.setLineDash([]); }
    if (fpw.ghost != null) { c.strokeStyle = "#ff9500"; c.lineWidth = 2; c.setLineDash([6, 4]); line([fpw.ghost, -1], [fpw.ghost, D + 1]); c.setLineDash([]); }
    const sc = U.length > 1 ? U[fpw.sec]?.cx : null, fx0 = sc ? sc.x0 : 0, fx1 = sc ? sc.x0 + sc.S : B.L;           // the frame: the chosen section, or the building when it is one
    path([[fx0 - 1.4, -1.4], [fx1 + 1.4, -1.4], [fx1 + 1.4, D + 1.4], [fx0 - 1.4, D + 1.4]]); c.strokeStyle = "rgba(0,122,255,.45)"; c.lineWidth = 1; c.setLineDash([3, 3]); c.stroke(); c.setLineDash([]); }
  else if (v.s > 1.2) { const q = m(B.L / 2, D + 1.2 + 9 / v.s); c.fillStyle = "#8e8e93"; c.font = "10px " + FONT; c.fillText(lay.name || B.name || "", q[0], q[1]); }
}
function fpwDraw() {
  const cv = $("fpw_cv"); if (!cv) return; const dpr = Math.min(2, window.devicePixelRatio || 1), W = cv.clientWidth, H = cv.clientHeight;
  if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
  const c = cv.getContext("2d"); c.setTransform(dpr, 0, 0, dpr, 0, 0); c.fillStyle = "#fafaf7"; c.fillRect(0, 0, W, H);
  c.font = "12px -apple-system, system-ui, sans-serif"; c.textAlign = "center"; c.textBaseline = "middle";
  const g = fpwGeo(), keys = fpwKeys();
  if (!g || !keys.length) { c.fillStyle = "#8e8e93"; c.fillText(fpw.ready ? "Reading the buildings…" : "Waiting for the panel…", W / 2, H / 2); return; }
  fpw.dimHits = [];
  for (const k of keys) if (k !== fpw.cur) fpwDrawB(c, g, k, false);
  if (fpw.cur && keys.includes(fpw.cur)) fpwDrawB(c, g, fpw.cur, true);
  c.strokeStyle = "#1c1c1e"; c.lineWidth = 1.5; c.beginPath(); c.moveTo(W - 34, 52); c.lineTo(W - 34, 24); c.lineTo(W - 39, 32); c.stroke(); c.fillStyle = "#1c1c1e"; c.font = "600 10px -apple-system, system-ui, sans-serif"; c.fillText("N", W - 34, 14);
  if (fpw.sunView && fpw.lev !== "r") { const x0 = W - 236, y0 = H - 40, w = 200, set = fp.set; c.fillStyle = "rgba(255,255,255,.92)"; c.fillRect(x0 - 12, y0 - 24, w + 24, 56);
    for (let i = 0; i < w; i++) { c.fillStyle = fpwRamp(i / w * 8, set); c.fillRect(x0 + i, y0, 1.5, 10); } c.fillStyle = "#1c1c1e"; c.font = "10px -apple-system, system-ui, sans-serif";
    c.fillText("0", x0, y0 + 20); c.fillText(String(set.sunH).replace(".", ",") + " h", x0 + w * set.sunH / 8, y0 + 20); c.fillText("8 h +", x0 + w, y0 + 20); c.fillRect(x0 + w * set.sunH / 8, y0 - 3, 1, 16);
    c.fillText("Sun on the facade · " + set.sunDay.split("-").reverse().join(".") + " · lowest floor", x0 + w / 2, y0 - 12); }
  const bar = [100, 50, 20, 10, 5, 2, 1].find(b => b * g.v.s < 140) || 1; c.fillRect(16, H - 18, bar * g.v.s, 2); c.fillText(bar + " m", 16 + bar * g.v.s / 2, H - 27);
}
// every wall of the chosen building's sections that can be moved: lines between flats (through the depth), the stair's side walls
// (ax "sx"), and the walls along the building (ax "y": corridor edges c0 / c1, the front / back split ym, the stair's depth sd)
function fpwHandles() {
  const out = [], B = fpwB(); if (!B) return out;
  const lay0 = fpwLay(); if (lay0 && lay0.type !== "copy") { const b = fpBounds(B, lay0); for (let i = 1; i < b.length - 1; i++) out.push({ si: i, ax: "sec", i, x: b[i], ox: 0, y0: 0, y1: B.D }); out.push({ si: 0, ax: "end", w: 0, x: 0, ox: 0, y0: 0, y1: B.D }, { si: b.length - 2, ax: "end", w: 1, x: B.L, ox: 0, y0: 0, y1: B.D }); }
  if (lay0?.type === "copy" && fpw.U[0] && fpw.lev !== "r") { for (const w of fpwCopyWalls(fpw.U[0].units.map(u => ({ k: u.k, poly: u.poly })))) out.push(w.o === "v" ? { ...w, si: 0, x: w.c, ox: 0, y0: w.a0, y1: w.a1 } : { ...w, si: 0, y: w.c, x: (w.a0 + w.a1) / 2, x0: w.a0, x1: w.a1, ox: 0 });
    const G = fpwCopyG(fpw.U[0].units, B.L).filter(x => !(lay0.secs[0].gHide || []).some(h => Math.abs(h - x) < 0.05)); G.forEach((x, i) => { if (i > 0 && i < G.length - 1) out.push({ si: 0, ax: "g", copy: true, i, G, x, ox: 0, y0: -2.6, y1: B.D + 2.6 }); }); return out; }
  fpw.U.forEach((s, si) => { const p = s.p, D = B.D, ox = s.cx.x0, S = s.cx.S; if (p.type === "copy" || (fpw.U.length > 1 && si !== fpw.sec)) return;      // only the chosen section shows its walls and axes
    if (p.type === "row") { (p.df || []).forEach((x, i) => out.push({ si, i, x, ox, y0: 0, y1: D })); return; }
    const m = s.units.meta; if (!m) return; const Y = yy => p.side === "f" ? D - yy : yy, rng = (a, b) => [Math.min(Y(a), Y(b)), Math.max(Y(a), Y(b))];
    const thr = x => !m.edge && ((x < m.cx0 - 1e-6 && !m.tl) || (x > m.cx1 + 1e-6 && !m.tr));          // past the corridor the rows meet at ym
    (p.df || []).forEach((x, i) => { const [y0, y1] = m.edge ? rng(0, m.c0) : rng(0, thr(x) ? m.ym : m.c0); out.push({ si, row: "f", i, x, ox, y0, y1 }); });
    if (!m.edge) (p.db || []).forEach((x, i) => { const [y0, y1] = rng(thr(x) ? m.ym : m.c1, D); out.push({ si, row: "b", i, x, ox, y0, y1 }); });
    if (!m.edge) { const [cy0, cy1] = rng(m.c0, m.c1); out.push({ si, ax: "cx", w: "cxL", x: m.cx0, ox, y0: cy0, y1: cy1 }, { si, ax: "cx", w: "cxR", x: m.cx1, ox, y0: cy0, y1: cy1 }); }
    const [sy0, sy1] = rng(D - m.sd, D); out.push({ si, ax: "sx", w: 0, x: p.xs0, ox, y0: sy0, y1: sy1 }, { si, ax: "sx", w: 1, x: p.xs1, ox, y0: sy0, y1: sy1 });
    const add = (name, yy, x0, x1) => { if (x1 - x0 > 0.4) out.push({ si, ax: "y", name, y: Y(yy), x: (x0 + x1) / 2, x0, x1, ox }); };
    if (m.edge) add("c0", m.c0, Math.max(m.cx0, 0), Math.min(m.cx1, S));
    else { const dep = p.dep || {}, seg = (key, yy, a, b) => { a = Math.max(a, m.cx0); b = Math.min(b, m.cx1); if (b - a > 0.4) out.push({ si, ax: "y", name: "dep", key, y: Y(yy), x: (a + b) / 2, x0: a, x1: b, ox }); };
      const fb = [0, ...(p.df || []), S]; for (let i = 0; i + 1 < fb.length; i++) seg("f" + i, dep["f" + i] != null ? Math.max(2.4, Math.min(m.c1 - 1, dep["f" + i])) : m.c0, fb[i], fb[i + 1]);
      const ba = [...new Set([...(p.db || []), p.xs0, p.xs1].map(fpR))].sort((a, b) => a - b), bb = [0, ...ba, S]; for (let i = 0; i + 1 < bb.length; i++) { if (bb[i] > p.xs0 - 0.01 && bb[i + 1] < p.xs1 + 0.01) continue; seg("b" + i, dep["b" + i] != null ? Math.min(D - 2.4, Math.max(m.c0 + 1, dep["b" + i])) : m.c1, bb[i], bb[i + 1]); } }
    // the structural axes: caught outside the building; they take every wall standing on them along
    (p.G || []).forEach((x, i) => { if (i > 0 && i < p.G.length - 1) out.push({ si, ax: "g", i, x, ox, y0: -2.6, y1: D + 2.6 }); });
    add("sd", D - m.sd, p.xs0, p.xs1);
    if (!m.edge) { if (m.cx0 > 1 && !m.tl) add("ym", m.ym, 0, m.cx0); if (m.cx1 < S - 1 && !m.tr) add("ym", m.ym, m.cx1, S); } });
  return out;
}
// the building under the mouse; the unit of the chosen building under the mouse
// ---- facades: the outline edges of a building. One can be chosen (a click on the outer wall) and given grid lines of its own:
// square to that facade, at a step along it, kept beside the building's other axes (lay.fg = [{ a, b, step }], plan coordinates)
function fpwFacPoly(key) { const B = fpw.B[key]; if (!B || B.err) return []; return fpNeedsClip(B) ? (key.includes("#") ? fpRegion(B) : B.out) : [[0, 0], [B.L, 0], [B.L, B.D], [0, B.D]]; }
const fpwFacSame = (g, f) => g && f && Math.hypot(g.a[0] - f.a[0], g.a[1] - f.a[1]) < 0.06 && Math.hypot(g.b[0] - f.b[0], g.b[1] - f.b[1]) < 0.06;
function fpwFacAt(px, py) { const g = fpwGeo(), B = fpwB(); if (!g || !B || B.err) return null; const [x, y] = g.L(B, px, py), O = fpwFacPoly(fpw.cur); let best = null, bd = Math.max(0.3, 5 / g.v.s);
  O.forEach((a, i) => { const b = O[(i + 1) % O.length], dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy; if (l2 < 0.25) return; const t = ((x - a[0]) * dx + (y - a[1]) * dy) / l2; if (t < 0.02 || t > 0.98) return; const d = Math.hypot(a[0] + dx * t - x, a[1] + dy * t - y); if (d < bd) { bd = d; best = { a: [fpR(a[0]), fpR(a[1])], b: [fpR(b[0]), fpR(b[1])] }; } }); return best; }
function fpwFacLines(key) { const B = fpw.B[key], lay = fp.lay[key], out = []; if (!B || B.err || !lay?.fg?.length) return out; const O = fpwFacPoly(key);
  lay.fg.forEach((g, gi) => { const dx0 = g.b[0] - g.a[0], dy0 = g.b[1] - g.a[1], l = Math.hypot(dx0, dy0); if (l < 0.5) return; const dx = dx0 / l, dy = dy0 / l; let nx = -dy, ny = dx; if (!fpIn(O, (g.a[0] + g.b[0]) / 2 + nx * 0.2, (g.a[1] + g.b[1]) / 2 + ny * 0.2)) { nx = -nx; ny = -ny; }
    const st = Math.max(0.5, +g.step || fp.set.bay), S = []; for (let v = 0; v < l - 0.3; v += st) S.push(v); S.push(l);
    S.forEach((v, n) => { const p = [g.a[0] + dx * v, g.a[1] + dy * v]; let t = 1e9; O.forEach((c, i) => { const e = O[(i + 1) % O.length], ex = e[0] - c[0], ey = e[1] - c[1], den = nx * ey - ny * ex; if (Math.abs(den) < 1e-9) return; const tt = ((c[0] - p[0]) * ey - (c[1] - p[1]) * ex) / den, u = ((c[0] - p[0]) * ny - (c[1] - p[1]) * nx) / den; if (tt > 0.3 && u > -1e-6 && u < 1 + 1e-6 && tt < t) t = tt; });
      if (t > 1e8) t = Math.min(B.D, 20); out.push({ gi, n, seg: [fpR(p[0]), fpR(p[1]), fpR(p[0] + nx * t), fpR(p[1] + ny * t)], nrm: [nx, ny] }); }); }); return out; }
function fpwHitB(px, py) { const g = fpwGeo(); if (!g) return null; const keys = fpwKeys(); if (fpw.cur) keys.sort((a, b) => (b === fpw.cur) - (a === fpw.cur));
  for (const k of keys) { const B = fpw.B[k], [x, y] = g.L(B, px, py); if (x >= -0.3 && x <= B.L + 0.3 && y >= -0.3 && y <= B.D + 0.3) return { key: k, x, y }; } return null; }
function fpwHit(px, py) {
  const g = fpwGeo(), B = fpwB(); if (!g || !B || B.err) return null; const [x, y] = g.L(B, px, py);
  for (const [si, s] of fpw.U.entries()) for (const u of s.units) if (fpIn(u.poly, x - s.cx.x0, y) && !u.holes.some(h => fpIn(h, x - s.cx.x0, y))) return { si, u, x: x - s.cx.x0, y };
  return null;
}
function fpwHandleAt(px, py) { const g = fpwGeo(), B = fpwB(); if (!g || !B || B.err || fpw.tool !== "sel" || fpw.lev === "r") return null; const [x, y] = g.L(B, px, py), tol = 7 / g.v.s;
  const H = fpwHandles(), vx = h => Math.abs(h.x + h.ox - x) < tol && y > h.y0 - tol && y < h.y1 + tol;
  if (y < -0.35 || y > B.D + 0.35) { const gh = H.find(h => h.ax === "g" && vx(h)); if (gh) return gh; }
  { const w = H.find(h => h.ax === "w" && (h.o === "v" ? vx(h) : Math.abs(h.y - y) < tol && x > h.x0 - tol && x < h.x1 + tol)); if (w) return w; }
  return H.find(h => h.ax === "cx" && vx(h)) || H.find(h => h.ax === "sx" && vx(h)) || H.find(h => h.ax === "sec" && vx(h)) || H.find(h => h.ax === "end" && vx(h)) || H.find(h => !h.ax && vx(h)) || H.find(h => h.ax === "y" && Math.abs(h.y - y) < tol && x > h.x0 + h.ox + tol && x < h.x1 + h.ox - tol) || null; }
// positions snap to the structural grid when very near, else to the step (0.5 m unless changed)
function fpwSnap(p, x) { for (const gx of p.G || []) if (Math.abs(gx - x) < 0.2) return gx; const st = fp.set.snap > 0 ? fp.set.snap : 0.5; return fpR(Math.round(x / st) * st); }
const fpwPinOf = (key, i, p) => fpw.pins[key + ":" + i] || (p?.stFix && p.type !== "row" && p.type !== "copy" ? { st: [p.xs0, p.xs1], side: p.side } : null);
function fpwPin(si) { const p = fpwP(si), k = fpw.cur + ":" + si; fpw.pins[k] = p.type === "row" ? { df: p.df.slice() } : { df: p.df.slice(), db: (p.db || []).slice(), st: [p.xs0, p.xs1], side: p.side }; }
function fpwWirePlan() {
  const cv = $("fpw_cv"); let down = null;
  const pos = e => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }, lx = (px, py) => fpwGeo().L(fpwB(), px, py)[0];
  cv.addEventListener("mousedown", e => { const [px, py] = pos(e), g = fpwGeo(); if (!g) return; down = { px, py, moved: false, v: { ...g.v } };
    if (fpw.tool === "lines" && fpwLines() && fpw.lev !== "r") { const B = fpwB(), [x, y] = g.L(B, px, py), hb = fpwHitB(px, py); if (hb && hb.key !== fpw.cur) return; const h = fpw.rub || e.shiftKey ? null : fpwLineHit(x, y);
      if (h && h.end == null && h.i === fpwLines().sel) down.again = true;                                  // a second click on the chosen wall (no drag): a new wall starts there
      if (h) { const W = fpwLines().W, w = W[h.i], att = [], near = (a, b, c, d) => Math.hypot(a - c, b - d) < 0.06;
        // what hangs on it goes along: a dragged point takes the ends of other walls at that point; a dragged wall takes every end that lies on it
        W.forEach((o, j) => { if (j === h.i) return; for (const e of [0, 1]) { const ox = o[e * 2], oy = o[e * 2 + 1];
            if (h.end != null) { if (near(ox, oy, w[h.end * 2], w[h.end * 2 + 1])) att.push([j, e]); continue; }
            const dx = w[2] - w[0], dy = w[3] - w[1], l2 = dx * dx + dy * dy || 1, t = ((ox - w[0]) * dx + (oy - w[1]) * dy) / l2; if (t > -0.01 && t < 1.01 && Math.abs((ox - w[0]) * dy - (oy - w[1]) * dx) / Math.sqrt(l2) < 0.06) att.push([j, e]); } });
        down.ln = { ...h, x, y, w0: w.slice(), W0: W.map(q => q.slice()), att }; fpwLines().sel = h.i; fpwDraw(); } else down.lnew = true; return; }
    const h = fpwHandleAt(px, py); if (h) { fpwTrack(); down.h = h; down.shift = e.shiftKey; fpw.sec = h.si;
      // a wall moved by hand does not drag the corridor along: its ends stay where they are
      if (h.ax === "w" || (h.ax === "g" && h.copy)) { down.cu = fpwClone(fpwCU()); return; }
      if (h.ax === "sec") { const l = fpwLay(), b = fpBounds(fpwB(), l); l.cut = b.slice(1, -1).map(fpR); return; } if (h.ax === "end") return;
      const p = fpwP(h.si), m = fpw.U[h.si].units.meta; if (m && !m.edge && p.type !== "row") { if (p.cxL == null) p.cxL = fpR(m.cx0); if (p.cxR == null) p.cxR = fpR(m.cx1); } return; }
    // a free plan: its staircase and corridor are dragged as they are
    if (fpw.tool === "sel" && fpw.lev !== "r" && fpwLay()?.type === "copy") { const t = fpwHit(px, py); if (t && (t.u.fn === "st" || t.u.fn === "co")) { down.mv = { k: t.u.k, x: t.x, y: t.y, poly: t.u.poly }; return; } }
    // the staircase: dragged along the building, and across it to the other facade (it always stands at a wall)
    if (fpw.tool === "sel" && fpw.lev !== "r") { const t = fpwHit(px, py), p = t && fpwP(t.si); if (t && t.u.k === "st" && p.type !== "copy" && p.type !== "row" && p.mode !== "poly") { fpwTrack(); down.st = { si: t.si, dx: t.x - p.xs0 }; fpw.sec = t.si; return; } }
    // the corridor itself: dragged across the building (its length: the purple ends)
    if (fpw.tool === "sel" && fpw.lev !== "r") { const t = fpwHit(px, py), m = t && fpw.U[t.si].units.meta; if (t && fpCore(t.u.k) === "co" && m && !m.edge && fpwP(t.si).type !== "row") { fpwTrack(); down.cor = { si: t.si, y: t.y, c0: m.c0, c1: m.c1, dep: fpwP(t.si).dep ? { ...fpwP(t.si).dep } : null }; fpw.sec = t.si; } }
  });   // the staircase moves only by its own walls: dragging a wall between flats never moves it
  window.addEventListener("mousemove", e => { const [px, py] = pos(e);
    if (fpw.tool === "lines" && fpwLines() && fpw.lev !== "r") { const g = fpwGeo(), B = fpwB(), Ln = fpwLines(), [x, y] = g.L(B, px, py);
      if (!down) { if (fpw.rub) { const q = fpwLineSnap(x, y, -1); fpw.rub[2] = q[0]; fpw.rub[3] = q[1]; fpwDraw(); } cv.style.cursor = fpw.rub ? "crosshair" : fpwLineHit(x, y) ? "move" : "crosshair"; return; }
      if (Math.hypot(px - down.px, py - down.py) > 4) down.moved = true; if (!down.moved) return;
      if (down.ln) { const w = Ln.W[down.ln.i], w0 = down.ln.w0, W0 = down.ln.W0; if (down.ln.end != null) { for (const [j] of down.ln.att) Ln.W[j] = W0[j].slice(); const q = fpwLineSnap(x, y, down.ln.i); w[down.ln.end * 2] = q[0]; w[down.ln.end * 2 + 1] = q[1]; for (const [j, e] of down.ln.att) { Ln.W[j][e * 2] = q[0]; Ln.W[j][e * 2 + 1] = q[1]; } }
        else { const st = fp.set.snap > 0 ? fp.set.snap : 0.5, dx = Math.round((x - down.ln.x) / st) * st, dy = Math.round((y - down.ln.y) / st) * st; Ln.W[down.ln.i] = [fpR(w0[0] + dx), fpR(w0[1] + dy), fpR(w0[2] + dx), fpR(w0[3] + dy)];
          for (const [j, e] of down.ln.att) { Ln.W[j][e * 2] = fpR(W0[j][e * 2] + dx); Ln.W[j][e * 2 + 1] = fpR(W0[j][e * 2 + 1] + dy); } } fpwDraw(); return; }
      if (!down.lnew || fpw.rub) return; fpw.autoFit = false; g.v.cx = down.v.cx - (px - down.px) / g.v.s; g.v.cy = down.v.cy + (py - down.py) / g.v.s; fpwDraw(); return; }
    if (!down) { const hh = fpwHandleAt(px, py), tc = !hh && fpw.tool === "sel" ? fpwHit(px, py) : null; cv.style.cursor = hh ? (hh.ax === "y" ? "ns-resize" : "ew-resize") : tc && (fpCore(tc.u.k) || tc.u.fn === "st" || tc.u.fn === "co") ? "move" : fpw.tool === "kom" || fpw.tool === "wall" || fpw.tool === "split" ? "crosshair" : "default"; return; }
    const g = fpwGeo(); if (!g) return; if (Math.hypot(px - down.px, py - down.py) > 4) down.moved = true; if (!down.moved) return;
    const lay = fpwLay();
    if (down.mv) { const st = fp.set.snap > 0 ? fp.set.snap : 0.5, L2 = g.L(fpwB(), px, py); down.mv.dx = Math.round((L2[0] - down.mv.x) / st) * st; down.mv.dy = Math.round((L2[1] - down.mv.y) / st) * st; fpw.ghostPoly = down.mv.poly.map(([x, y]) => [x + down.mv.dx, y + down.mv.dy]); fpwDraw(); }
    else if (down.h && down.h.ax === "w") { const st = fp.set.snap > 0 ? fp.set.snap : 0.5, L = g.L(fpwB(), px, py), d = Math.round(((down.h.o === "v" ? L[0] : L[1]) - down.h.c) / st) * st, N = Math.abs(d) < 1e-6 ? down.cu : fpwCopyMove(down.cu, down.h, d);
      if (N) { fpwCUset(fpwClone(N)); fpwRecalc(); fpwDraw(); } }
    else if (down.h && down.h.ax === "sec") { const l = lay, B = fpwB(), i = down.h.i, b = [0, ...l.cut, B.L], st = fp.set.snap > 0 ? fp.set.snap : 0.5, L = l.secs[i - 1], R = l.secs[i]; let x = Math.round(lx(px, py) / st) * st;
      const lo = b[i - 1] + (L.type === "row" ? 4 : L.xs1 + 0.5), hi = b[i] + (R.type === "row" ? -4 + (b[i + 1] - b[i]) : R.xs0 - 0.5); x = fpR(Math.max(lo, Math.min(hi, x))); const d = x - l.cut[i - 1]; if (Math.abs(d) < 1e-6) return;
      l.cut[i - 1] = x; fpShift(R, -d); fpw.pins = {}; fpwRecalc(); fpwDraw(); }
    else if (down.h && down.h.ax === "end") { const st = fp.set.snap > 0 ? fp.set.snap : 0.5; fpw.ghost = Math.round(lx(px, py) / st) * st; fpwDraw(); }
    else if (down.cor) { const p = fpwP(down.cor.si), D = fpwB().D, st = fp.set.snap > 0 ? fp.set.snap : 0.5, y = g.L(fpwB(), px, py)[1], w = down.cor.c1 - down.cor.c0; let dy = Math.round((p.side === "f" ? down.cor.y - y : y - down.cor.y) / st) * st;
      dy = Math.max(2.4 - down.cor.c0, Math.min(D - 2.4 - down.cor.c1, dy)); p.c0 = fpR(down.cor.c0 + dy); p.c1 = fpR(p.c0 + w); if (down.cor.dep) { p.dep = {}; for (const k in down.cor.dep) p.dep[k] = fpR(down.cor.dep[k] + dy); } fpwRecalc(); fpwDraw(); }
    else if (down.h && down.h.ax === "y") { const p = fpwP(down.h.si), D = fpwB().D, st = fp.set.snap > 0 ? fp.set.snap : 0.5, y = Math.round(g.L(fpwB(), px, py)[1] / st) * st, yy = p.side === "f" ? D - y : y;
      if (down.h.name === "dep") { const m = fpw.U[down.h.si].units.meta; (p.dep ||= {})[down.h.key] = down.h.key[0] === "f" ? fpR(Math.max(2.4, Math.min(m.c1 - 1, yy))) : fpR(Math.min(D - 2.4, Math.max(m.c0 + 1, yy))); }
      else if (down.h.name === "sd") p.sd = fpR(Math.max(2, D - yy)); else p[down.h.name] = fpR(Math.max(2.4, Math.min(D - 1.2, yy))); if (p.c0 > 0 && p.c1 > 0 && p.c1 < p.c0 + 1) p.c1 = p.c0 + 1; fpwRecalc(); fpwDraw(); }
    else if (down.h && down.h.ax === "sx") { const p = fpwP(down.h.si), S = fpw.U[down.h.si].cx.S; let x = fpwSnap(p, lx(px, py) - down.h.ox);
      if (down.h.w === 0) p.xs0 = fpR(Math.max(0, Math.min(p.xs1 - 2, x))); else p.xs1 = fpR(Math.min(S, Math.max(p.xs0 + 2, x))); delete p.stn; p.db = (p.db || []).filter(d => d < p.xs0 - 0.5 || d > p.xs1 + 0.5); fpwRecalc(); fpwDraw(); }
    else if (down.h && down.h.ax === "g" && down.h.copy) { const h = down.h, st = fp.set.snap > 0 ? fp.set.snap : 0.5; let x = fpR(Math.round(lx(px, py) / st) * st); x = Math.max(h.G[h.i - 1] + 1, Math.min(h.G[h.i + 1] - 1, x));
      const N = down.cu.map(q => ({ ...q, poly: fpwTidy(q.poly.map(v => Math.abs(v[0] - h.x) < 0.02 ? [x, v[1]] : v)) })); if (N.every(q => q.poly.length >= 3 && fpArea(q.poly) > 1)) { fpwCUset(N); fpwRecalc(); fpwDraw(); } }
    else if (down.h && down.h.ax === "g") { const p = fpwP(down.h.si), G = p.G, i = down.h.i, st = fp.set.snap > 0 ? fp.set.snap : 0.5, old = G[i]; let x = fpR(Math.round((lx(px, py) - down.h.ox) / st) * st);
      x = Math.max(G[i - 1] + 1, Math.min(G[i + 1] - 1, x)); if (Math.abs(x - old) < 1e-6) return; G[i] = x; for (const k of ["df", "db"]) p[k] = (p[k] || []).map(v => Math.abs(v - old) < 0.01 ? x : v); for (const k of ["xs0", "xs1", "cxL", "cxR"]) if (p[k] != null && Math.abs(p[k] - old) < 0.01) p[k] = x; fpwRecalc(); fpwDraw(); }
    else if (down.h && down.h.ax === "cx") { const p = fpwP(down.h.si), S = fpw.U[down.h.si].cx.S, x = fpwSnap(p, lx(px, py) - down.h.ox); if (down.h.w === "cxL") p.cxL = fpR(Math.max(0, Math.min(p.xs0, x))); else p.cxR = fpR(Math.min(S, Math.max(p.xs1, x))); fpwRecalc(); fpwDraw(); }
    else if (down.h) { const p = fpwP(down.h.si), a = down.h.row === "b" ? p.db : p.df, o = down.h.row === "b" ? p.df : p.db, old = a[down.h.i], S = fpw.U[down.h.si].cx.S, mf = Math.max(2.4, fp.set.minFac || 0); let x = fpwSnap(p, lx(px, py) - down.h.ox);
      x = Math.max(0.5, Math.min(S - 0.5, x));                                               // free along the whole section: past the next axis and the next wall too
      if (down.thin0 == null) down.thin0 = fpwThinN(); const pa = a.slice(), po = o ? o.slice() : null, pi = down.h.i, pmg = fpwClone(p.mg || []), pdep = p.dep ? { ...p.dep } : null;
      if (down.h.row === "b" && x > p.xs0 - 0.5 && x < p.xs1 + 0.5) return;
      if (a.some((v, j) => j !== down.h.i && Math.abs(v - x) < 0.3)) return;                 // not on top of another wall: it jumps over it
      a[down.h.i] = fpR(x); if (a.some((v, j) => j && v < a[j - 1])) { a.sort((m, n) => m - n); down.h.i = a.indexOf(fpR(x)); p.mg = []; delete p.dep; } if (down.shift && o) { const j = o.findIndex(d => Math.abs(d - old) < 0.01); if (j >= 0 && !(down.h.row !== "b" && x > p.xs0 - 0.5 && x < p.xs1 + 0.5)) o[j] = fpR(x); } fpwRecalc();
      if (fpwThinN() > down.thin0) { a.splice(0, a.length, ...pa); if (o) o.splice(0, o.length, ...po); down.h.i = pi; p.mg = pmg; if (pdep) p.dep = pdep; fpwRecalc(); if (!down.thinSaid) { down.thinSaid = 1; fpSay(`A flat cannot get less than ${String(fp.set.minFac).replace(".", ",")} m of facade.`); } }      // the wall stops where a flat would get too little facade
      fpwDraw(); }
    else if (down.st) { const p = fpwP(down.st.si), B = fpwB(), S = fpw.U[down.st.si].cx.S, w = p.xs1 - p.xs0, L = g.L(B, px, py); let x = fpwSnap(p, L[0] - fpw.U[down.st.si].cx.x0 - down.st.dx); x = Math.max(0, Math.min(S - w, x));
      const side = L[1] < B.D * 0.4 ? "f" : L[1] > B.D * 0.6 ? "b" : p.side;                     // pulled to the other facade: it turns over, the rows change places
      if (side !== p.side && p.mode !== "edge") { p.side = side; [p.df, p.db] = [p.db || [], p.df || []]; for (const k of ["c0", "c1", "ym", "dep"]) delete p[k]; p.mg = []; }
      p.xs0 = fpR(x); p.xs1 = fpR(x + w); p.db = (p.db || []).filter(d => d < p.xs0 - 0.5 || d > p.xs1 + 0.5); for (const k of ["cxL", "cxR"]) delete p[k]; fpwRecalc(); fpwDraw(); }
    else { fpw.autoFit = false; g.v.cx = down.v.cx - (px - down.px) / g.v.s; g.v.cy = down.v.cy + (py - down.py) / g.v.s; fpwDraw(); } });
  window.addEventListener("mouseup", e => { if (!down) return; const d = down; down = null; const [px, py] = pos(e);
    if (fpw.tool === "lines" && fpwLines() && fpw.lev !== "r" && (d.ln || d.lnew)) { const g = fpwGeo(), B = fpwB(), Ln = fpwLines(), [x, y] = g.L(B, px, py);
      if (d.ln && d.moved) { const W = fpw.lines.W; fpw.lines.W = W.map((w, i) => i === d.ln.i ? d.ln.w0 : w); fpwTrack(); fpw.lines.W = W; fpwFree(); fpwLinesApply(); fpSay("Wall moved."); return; }
      if (d.ln && !d.again) { fpSay("Wall chosen: drag it or its ends, Delete takes it away. Click it again (or Shift+click anywhere) to start a new wall from there."); fpwRender(); fpwDraw(); return; }
      if (d.moved) return; const hb = fpwHitB(px, py); if (!fpw.rub && !d.ln && (!hb || hb.key !== fpw.cur)) { if (hb) fpwOpenId(hb.key.split("|")[0]); else { Ln.sel = -1; fpwDraw(); } return; }
      const q = fpwLineSnap(x, y, -1); if (!fpw.rub) { fpw.rub = [q[0], q[1], q[0], q[1]]; Ln.sel = -1; fpSay("Click where the wall ends (Esc: stop)."); fpwDraw(); return; }
      const w = [fpw.rub[0], fpw.rub[1], q[0], q[1]]; fpw.rub = null; if (Math.hypot(w[2] - w[0], w[3] - w[1]) < 0.3) { fpwDraw(); return; }
      fpwTrack(); fpwFree(); Ln.W.push(w); Ln.sel = Ln.W.length - 1; fpwLinesApply(); fpSay("Wall drawn. Click it to select: drag it or its ends, Delete takes it away."); return; }
    if (d.moved && d.h && d.h.ax === "end") { const lay = fpwLay(), B = fpwB(), x = fpw.ghost; fpw.ghost = null; if (x == null) { fpwDraw(); return; }
      const e = (lay.ext || [0, 0]).slice(), b = fpBounds(B, lay), s0 = lay.secs[0], sn = lay.secs[lay.secs.length - 1]; let dd;
      if (d.h.w === 0) { dd = -Math.min(x, b[1] - 0 - 6, lay.secs[0].type === "row" ? 1e9 : s0.xs0 - 0.5); e[0] = fpR(e[0] + dd); for (let i = 0; i < 1; i++) fpShift(lay.secs[0], dd); lay.cut = b.slice(1, -1).map(v => fpR(v + dd)); }
      else { dd = Math.max(x, b[b.length - 2] + (sn.type === "row" ? 6 : sn.xs1 + 0.5)) - B.L; e[1] = fpR(e[1] + dd); lay.cut = b.slice(1, -1).map(fpR); }
      if (Math.abs(dd) < 1e-6) { fpwDraw(); return; } lay.ext = e; lay.L = fpR(B.L + dd); fpw.pins = {}; delete fpw.B[fpw.cur]; fpw.U = []; fpwNeed(fpw.cur, true); fpPost({ t: "save", fp }); fpSay(`Building ${dd > 0 ? "lengthened" : "shortened"} by ${String(Math.abs(fpR(dd))).replace(".", ",")} m: reading it again…`); fpwRender(); fpwDraw(); return; }
    if (d.moved && d.h && (d.h.ax === "w" || (d.h.ax === "g" && d.h.copy))) { fpwChanged({ options: false }); fpSay(d.h.ax === "g" ? "Axis moved with its walls." : "Wall moved."); return; }
    if (d.mv) { fpw.ghostPoly = null; if (d.moved && (d.mv.dx || d.mv.dy)) { fpwTrack(); if (fpwCopyMoveUnit(d.mv.k, d.mv.dx, d.mv.dy)) { fpwChanged({ options: false }); fpSay("Moved. The rooms around it took its old place."); } else { fpw.undo.pop(); fpwDraw(); fpSay("It does not fit there."); } return; } }
    if (d.moved && d.cor) { fpwChanged(); return; }
    if (d.moved && d.h && d.h.ax === "sec") { fpwChanged(); fpSay("Section line moved."); return; }
    if (d.moved && d.h && !d.h.ax) { const p = fpwP(d.h.si), S = fpw.U[d.h.si].cx.S; let merged = 0;                 // walls that touch or overlap become one
      for (const k of ["df", "db"]) { const a = (p[k] || []).slice().sort((m, n) => m - n), o = []; for (const x of a) { if (x < 0.6 || x > S - 0.6 || (o.length && x - o[o.length - 1] < 0.3)) { merged++; continue; } o.push(x); } p[k] = o; }
      if (merged) { p.mg = []; delete p.dep; fpwPin(d.h.si); fpwChanged(); fpSay("Walls that met became one."); return; } }
    if (d.moved && d.st) { const p = fpwP(d.st.si), k = fpw.cur + ":" + d.st.si; fpw.pins[k] = { ...(fpw.pins[k] || {}), st: [p.xs0, p.xs1], side: p.side }; p.stFix = true; fpwChanged(); fpSay("Staircase moved. Every option now keeps it there."); return; }
    if (d.moved && d.h) { fpwPin(d.h.si); fpwChanged(); fpSay("Line moved. Options now keep your lines."); return; }
    if (d.moved) return; if (d.h || d.st || d.cor) fpw.undo.pop();
    { const dh = fpw.tool === "sel" && (fpw.dimHits || []).find(q => Math.hypot(q.x - px, q.y - py) < 14); if (dh) { fpwDimEdit(dh); return; } }
    if ((!d.h || d.h.ax === "end") && fpw.tool === "sel" && fpw.cur && fpw.lev !== "r") { const fc = fpwFacAt(px, py); if (fc) { fpw.fac = fc; fpw.unit = null; fpwRender(); fpwDraw(); return; } }      // a click on the outer wall: that facade is chosen
    fpw.fac = null;
    const hb = fpwHitB(px, py); if (!hb && d.h) return; if (!hb) { if (fpw.cur) fpSay("Nothing chosen."); fpw.cur = null; fpw.sec = 0; fpw.unit = null; fpw.opts = []; fpw.U = []; fpw.lines = null; fpw.rub = null; if (fpw.tool !== "sel") fpw.tool = "sel"; fpwRender(); fpwDraw(); return; }      // a click on white: nothing is chosen
    if (hb.key !== fpw.cur) { fpwOpenId(hb.key.split("|")[0]); return; }                      // a click on another building opens its menu
    if (fpw.tool === "split") { fpwSplitAt(hb.x); return; }
    if (fpw.tool === "wall") { fpwAddLine(fpwHit(px, py)); return; }
    const t = fpwHit(px, py); if (!t) { fpw.unit = null; fpwRender(); fpwDraw(); return; }
    const lay = fpwLay(), p = fpwP(t.si); if (fpw.sec !== t.si) { fpw.sec = t.si; fpwOptions(); }
    if (fpw.tool === "kom" && fpw.lev !== "r") { if (fpCore(t.u.k) && p.type !== "copy") { fpSay("Staircase and corridor keep their function."); return; } fpwTrack(); const F = fpwFnSet(p); if (t.u.fn === "kom") delete F[t.u.k]; else F[t.u.k] = "kom"; fpwChanged({ options: false }); return; }
    if (fpw.tool === "join" && p.type === "copy") { const a = fpw.unit; if (a && a.k !== t.u.k) { if (fpwCopyJoin(a.k, t.u.k)) return; } else fpSay("Now click the neighbour to join with."); }
    if (fpw.tool === "join" && p.type !== "copy") { const a = fpw.unit; if (a && a.sec === t.si && a.k !== t.u.k && ![a.k, t.u.k].some(fpCore)) { const ua = fpw.U[t.si].units.find(u => u.k === a.k);
        if (ua && fpShare(ua.rects, t.u.rects) > 0.5) { fpwTrack(); (p.mg ||= []).push([a.k, t.u.k]); fpw.unit = null; fpwPin(t.si); fpwChanged(); fpSay("Joined."); return; } fpSay("These two do not touch."); } else fpSay("Now click the neighbour to join with."); }
    fpw.unit = { sec: t.si, k: t.u.k }; fpwRender(); fpwDraw(); });
  // double-click in a unit: a new division line there; on a line: the line goes
  cv.addEventListener("dblclick", e => { const [px, py] = pos(e), lay = fpwLay(), B = fpwB(); if (!lay || !B || fpw.lev === "r") return;
    if (fpw.tool === "lines") { fpw.tool = "sel"; fpw.rub = null; fpw.lines = null; fpwRender(); fpwDraw(); fpSay("Rooms: click a room to see and change it; drag walls, the staircase or the corridor. Double-click: lines."); return; }
    if (fpw.tool !== "sel") return;
    const h = fpwHandleAt(px, py);
    if (h && h.ax === "w") { fpw.undo.pop(); fpwCopyJoin(h.ks[0], h.ks[1]); return; }
    if (h && h.ax === "g") { fpwTrack(); const p = fpwP(h.si); if (h.copy) (p.gHide ||= []).push(fpR(h.x)); else p.G = p.G.filter((_, i) => i !== h.i); fpwChanged({ options: false }); fpSay("Axis taken away. The walls stay."); return; }      // a double-click on an axis (outside the building): the axis goes
    if (h && h.ax === "y" && h.name === "dep") { fpwTrack(); delete fpwP(h.si).dep?.[h.key]; fpwChanged(); fpSay("Wall back in line with the corridor."); return; }
    if (h && h.ax === "y") { fpwTrack(); delete fpwP(h.si)[h.name]; fpwChanged(); fpSay("Line back to its own place."); return; }
    if (h && h.ax === "sec") { fpwUnsplit(h.i); return; }
    if (h && h.ax === "sx") return;
    if (h && h.ax === "end") { if (!lay.ext) return; fpwTrack(); const d0 = lay.ext[0]; fpShift(lay.secs[0], -d0); if (lay.cut) lay.cut = lay.cut.map(v => fpR(v - d0)); lay.L = fpR(lay.L - lay.ext[0] - lay.ext[1]); delete lay.ext; delete fpw.B[fpw.cur]; fpw.U = []; fpwNeed(fpw.cur, true); fpPost({ t: "save", fp }); fpSay("Building back to its own length."); fpwRender(); fpwDraw(); return; }
    if (h && h.ax === "cx") { fpwTrack(); delete fpwP(h.si)[h.w]; fpwChanged(); fpSay("Corridor end back to its own place."); return; }
    if (h) { fpwTrack(); const p = fpwP(h.si), a = h.row === "b" ? p.db : p.df, o = h.row === "b" ? p.df : p.db, x = a[h.i]; a.splice(h.i, 1); if (e.shiftKey && o) { const j = o.findIndex(d => Math.abs(d - x) < 0.01); if (j >= 0) o.splice(j, 1); } p.mg = []; delete p.dep; fpwPin(h.si); fpwChanged(); fpSay("Line taken away."); return; }
    // a double-click in the chosen building: rooms <-> lines
    const hb = fpwHitB(px, py); if (hb && hb.key === fpw.cur) { fpw.tool = "lines"; fpw.rub = null; fpw.lines = null; fpw.unit = null; fpwRender(); fpwDraw(); fpSay("Lines: click two points to draw a wall; click a wall to select it (drag it or its ends, Delete takes it away). Double-click: back to rooms."); } });
  cv.addEventListener("wheel", e => { e.preventDefault(); const g = fpwGeo(); if (!g) return; fpw.autoFit = false; const [px, py] = pos(e), [wx, wy] = g.iS(px, py), k = Math.exp(-e.deltaY * 0.0015); g.v.s = Math.max(0.2, Math.min(150, g.v.s * k)); g.v.cx = wx - (px - g.W / 2) / g.v.s; g.v.cy = wy + (py - g.H / 2) / g.v.s; fpwDraw(); }, { passive: false });
  window.addEventListener("resize", () => { fpwDraw(); });
  window.addEventListener("keydown", e => { if (/INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") { e.preventDefault(); fpwUndo(); } else if ((e.key === "Delete" || e.key === "Backspace") && fpw.tool === "lines" && fpw.lines?.sel >= 0) { e.preventDefault(); fpwTrack(); fpwFree(); fpw.lines.W.splice(fpw.lines.sel, 1); fpw.lines.sel = -1; fpwLinesApply(); fpSay("Wall deleted."); }
    else if (e.key === "Escape" && fpw.rub) { fpw.rub = null; fpwDraw(); } else if (e.key === "Escape") { fpw.tool = "sel"; fpwRender(); fpwDraw(); } else if (e.key === "ArrowRight" || e.key === "ArrowLeft") fpwStep(e.key === "ArrowRight" ? 1 : -1); });
}
// an axis put at a typed distance from the one before it; every wall on it goes along
function fpwAxisTo(si, i, x) { const lay = fpwLay(), p = lay.secs[si]; if (p.type === "copy") { const U = fpwCU(), G = fpwCopyG(fpw.U[0].units, fpwB().L), old = G[i]; x = Math.max(G[i - 1] + 1, Math.min(G[i + 1] - 1, x));
    const N = U.map(q => ({ ...q, poly: fpwTidy(q.poly.map(v => Math.abs(v[0] - old) < 0.02 ? [x, v[1]] : v)), au: true })); if (N.every(q => q.poly.length >= 3 && fpArea(q.poly) > 1)) fpwCUset(N); return; }
  const G = p.G, old = G[i]; x = fpR(Math.max(G[i - 1] + 1, Math.min(G[i + 1] - 1, x))); G[i] = x; for (const k of ["df", "db"]) p[k] = (p[k] || []).map(v => Math.abs(v - old) < 0.01 ? x : v); for (const k of ["xs0", "xs1", "cxL", "cxR"]) if (p[k] != null && Math.abs(p[k] - old) < 0.01) p[k] = x; fpwPin(si); }
function fpwDimEdit(h) { let el = $("fpw_dim"); if (!el) { el = document.createElement("input"); el.id = "fpw_dim"; el.type = "text"; $("fpw_cv").parentElement.appendChild(el); }
  const cv = $("fpw_cv"); el.style.cssText = `position:absolute;left:${cv.offsetLeft + h.x - 30}px;top:${cv.offsetTop + h.y - 12}px;width:60px;font:12px -apple-system,system-ui,sans-serif;text-align:center;border:1.5px solid #007aff;border-radius:6px;padding:2px;z-index:5;background:#fff`;
  el.value = String(Math.round(h.val * 100) / 100).replace(".", ","); el.style.display = "block"; el.focus(); el.select(); let done = false;
  const end = ok => { if (done) return; done = true; el.style.display = "none"; const v = parseFloat(el.value.replace(",", ".")); if (ok && v > 0 && Math.abs(v - h.val) > 1e-3) { fpwTrack(); const G = fpw.U[h.si].p.type === "copy" ? fpwCopyG(fpw.U[0].units, fpwB().L) : fpw.U[h.si].p.G; fpwAxisTo(h.si, h.i, G[h.i - 1] + v); fpwChanged(); fpSay(`Distance set to ${String(v).replace(".", ",")} m.`); } };
  el.onkeydown = e => { e.stopPropagation(); if (e.key === "Enter") end(true); else if (e.key === "Escape") end(false); }; el.onblur = () => end(true); }
// a new wall between flats where the plan was clicked (both sides of the corridor)
function fpwAddLine(t) { const lay = fpwLay(); if (!t || !lay) return; if (fpwP(t.si).type === "copy") { fpwCopySplit(t); return; } if (fpCore(t.u.k)) return; const p = fpwP(t.si);
  const a = p.df, x = fpwSnap(p, t.x), S = fpw.U[t.si].cx.S, mf = Math.max(2.4, fp.set.minFac || 0);
  if (x < mf || x > S - mf || a.some(d => Math.abs(d - x) < mf)) { fpSay(`Too close to another wall or the end (a flat needs ${String(mf).replace(".", ",")} m of facade).`); return; }
  fpwTrack(); a.push(fpR(x)); a.sort((m, n) => m - n); if (p.type !== "row" && (x < p.xs0 - 0.5 || x > p.xs1 + 0.5) && !(p.db ||= []).some(d => Math.abs(d - x) < 0.5)) { p.db.push(fpR(x)); p.db.sort((m, n) => m - n); } p.mg = []; delete p.dep; fpw.sec = t.si; fpwPin(t.si); fpwChanged(); fpSay(`Wall added at ${String(fpR(x)).replace(".", ",")} m. Drag it to move, double-click it to take it away.`); }
// axes of a plan copied from Forma: where its walls across the building stand (the ends included)
function fpwCopyG(units, L) { const xs = []; for (const u of units) u.poly.forEach((a, i) => { const b = u.poly[(i + 1) % u.poly.length]; if (Math.abs(a[0] - b[0]) < 1e-3 && Math.abs(a[1] - b[1]) > 0.5) xs.push(a[0]); });
  const G = [0]; for (const x of xs.sort((m, n) => m - n)) if (x - G[G.length - 1] > 0.3 && x < L - 0.3) G.push(fpR(x)); G.push(fpR(L)); return G; }
// ---------- reshaping a plan copied from Forma: its units are free outlines; walls are the edges two units share ----------
const fpwCU = () => { const p = fpwLay()?.secs[0]; if (!p || p.type !== "copy" || fpw.lev === "r") return null; const lev = fpw.lev === "g" ? "g" : "t", n = fpwFloorNo(); if (!p.units[lev]) p.units[lev] = fpwClone(p.units.t || []);
  for (const L of [p.units.g, p.units.t, ...Object.values(p.units.fl || {})]) (L || []).forEach((q, i) => { if (!q.k) q.k = "c" + i; }); return n && p.units.fl?.[n] ? p.units.fl[n] : p.units[lev]; };
const fpwCUset = N => { const p = fpwLay().secs[0], n = fpwFloorNo(); if (n && p.units.fl?.[n]) p.units.fl[n] = N; else p.units[fpw.lev === "g" ? "g" : "t"] = N; };
// points of other outlines that lie on an edge are put into it, so neighbours meet point to point
function fpwDense(P, pts) { const out = []; for (let i = 0; i < P.length; i++) { const a = P[i], b = P[(i + 1) % P.length], dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy, mid = []; if (l2 < 1e-9) continue;
    for (const q of pts) { const t = ((q[0] - a[0]) * dx + (q[1] - a[1]) * dy) / l2; if (t > 1e-4 && t < 1 - 1e-4 && Math.abs((q[0] - a[0]) * dy - (q[1] - a[1]) * dx) / Math.sqrt(l2) < 2e-3) mid.push([t, q]); }
    mid.sort((m, n) => m[0] - n[0]); out.push(a); let last = -1; for (const [t, q] of mid) { if (t - last > 1e-4) out.push([q[0], q[1]]); last = t; } } return out; }
const fpwTidy = P => { let Q = P.filter((p, i) => { const a = P[(i + P.length - 1) % P.length]; return Math.hypot(p[0] - a[0], p[1] - a[1]) > 1e-4; }); for (let again = true; again && Q.length > 3;) { again = false; Q = Q.filter((p, i) => { const a = Q[(i + Q.length - 1) % Q.length], b = Q[(i + 1) % Q.length], k = Math.abs((p[0] - a[0]) * (b[1] - p[1]) - (p[1] - a[1]) * (b[0] - p[0])) > 1e-6; if (!k) again = true; return k; }); } return Q.map(p => [fpR(p[0]), fpR(p[1])]); };
// the walls of a copied plan: straight pieces (along or across the building) that two units share, from point to point
function fpwCopyWalls(U) { const pts = U.flatMap(q => q.poly), seen = new Map();
  U.forEach(q => { const D = fpwDense(q.poly, pts); D.forEach((a, i) => { const b = D[(i + 1) % D.length], v = Math.abs(a[0] - b[0]) < 1e-4, h = Math.abs(a[1] - b[1]) < 1e-4; if (!v && !h) return;
    const lo = v ? Math.min(a[1], b[1]) : Math.min(a[0], b[0]), hi = v ? Math.max(a[1], b[1]) : Math.max(a[0], b[0]), c = v ? a[0] : a[1], k = (v ? "v" : "h") + Math.round(c * 100) + ":" + Math.round(lo * 100) + ":" + Math.round(hi * 100); const e = seen.get(k) || { ax: "w", o: v ? "v" : "h", c, a0: lo, a1: hi, n: 0, ks: [] }; e.n++; e.ks.push(q.k); seen.set(k, e); }); });
  return [...seen.values()].filter(e => e.n === 2 && e.a1 - e.a0 > 0.3); }
// one wall moved by d: its points move; a wall running on in the same line keeps its place (a step appears)
function fpwCopyMove(U0, h, d) { const iv = h.o === "v", on = p => Math.abs((iv ? p[0] : p[1]) - h.c) < 2e-3, inSpan = p => { const t = iv ? p[1] : p[0]; return t > h.a0 - 2e-3 && t < h.a1 + 2e-3; }, ends = iv ? [[h.c, h.a0], [h.c, h.a1]] : [[h.a0, h.c], [h.a1, h.c]];
  const mv = p => iv ? [p[0] + d, p[1]] : [p[0], p[1] + d], wallEdge = (a, b) => on(a) && on(b) && inSpan(a) && inSpan(b);
  const out = U0.map(q => { const P = fpwDense(q.poly, ends), n = P.length, N = []; for (let i = 0; i < n; i++) { const v = P[i], pr = P[(i + n - 1) % n], nx = P[(i + 1) % n], ein = wallEdge(pr, v), eout = wallEdge(v, nx);
      if (ein && eout) N.push(mv(v)); else if (eout) { if (on(pr)) N.push(v); N.push(mv(v)); } else if (ein) { N.push(mv(v)); if (on(nx)) N.push(v); } else N.push(v); }
    const NP = fpwTidy(N); return { ...q, poly: NP, ...(Math.abs(Math.abs(fpArea(NP)) - Math.abs(fpArea(q.poly))) > 0.05 ? { au: true } : {}) }; });
  const A = L => L.reduce((a, q) => a + Math.abs(fpArea(q.poly)), 0); return out.every(q => q.poly.length >= 3 && Math.abs(fpArea(q.poly)) > 2 && fpArea(q.poly) > 0) && Math.abs(A(out) - A(U0)) < 0.05 ? out : null; }
// two outlines that share a wall become one
function fpwCopyUnion(A, B) { const pts = [...A, ...B], E = new Map(), q = v => Math.round(v * 1000), key = (a, b) => q(a[0]) + "," + q(a[1]) + ">" + q(b[0]) + "," + q(b[1]);
  for (const P of [fpwDense(A, pts), fpwDense(B, pts)]) P.forEach((a, i) => { const b = P[(i + 1) % P.length], r = key(b, a); if (E.has(r)) E.delete(r); else E.set(key(a, b), [a, b]); });
  if (E.size === A.length + B.length) return null; const from = new Map(); for (const e of E.values()) from.set(q(e[0][0]) + "," + q(e[0][1]), e);
  const e0 = E.values().next().value, L = []; let e = e0, n = 0; while (e && n++ < 500) { L.push(e[0]); e = from.get(q(e[1][0]) + "," + q(e[1][1])); if (e === e0) break; }
  return L.length === E.size ? fpwTidy(L) : null; }
// a staircase or corridor of a free plan moved by (dx, dy): it cuts its new place out of the rooms there; the place it leaves goes to
// the neighbour it shares the longest wall with
function fpwCopyMoveUnit(k, dx, dy) { const U = fpwCU(), u = U?.find(q => q.k === k); if (!u || (!dx && !dy)) return false; const R = fpRegion(fpwB()), P2 = u.poly.map(([x, y]) => [fpR(x + dx), fpR(y + dy)]), ed = P => P.map((a, i) => { const b = P[(i + 1) % P.length]; return [a[0], a[1], b[0], b[1]]; });
  const others = U.filter(q => q !== u), F = fpwFaces(R, [...others.flatMap(q => ed(q.poly)), ...ed(P2)]), per = P => P.reduce((a, v, i) => a + Math.hypot(P[(i + 1) % P.length][0] - v[0], P[(i + 1) % P.length][1] - v[1]), 0), N = [], gaps = [], used = new Set(); let moved = null;
  for (const P of F) { let cx = 0, cy = 0; for (const v of P) { cx += v[0]; cy += v[1]; } cx /= P.length; cy /= P.length; if (!fpIn(P, cx, cy)) { cx = (P[0][0] + P[1][0] + P[2][0]) / 3; cy = (P[0][1] + P[1][1] + P[2][1]) / 3; }
    if (fpIn(P2, cx, cy)) { if (!moved || Math.abs(fpArea(P)) > Math.abs(fpArea(moved.poly))) { if (moved) gaps.push(moved.poly); moved = { ...u, poly: P }; } else gaps.push(P); continue; }
    const o = others.find(q => fpIn(q.poly, cx, cy)); if (!o) { gaps.push(P); continue; } const same = Math.abs(Math.abs(fpArea(o.poly)) - Math.abs(fpArea(P))) < 0.05; N.push({ ...o, poly: P, k: used.has(o.k) ? "c" + Date.now().toString(36) + N.length : o.k, ...(same ? {} : { au: true }) }); used.add(o.k); }
  if (!moved || Math.abs(fpArea(moved.poly)) < 0.6 * Math.abs(fpArea(u.poly))) return false; N.push(moved);
  for (const G of gaps) { let best = null; for (const n of N) { if (n === moved || fpCore(n.k) || !fpIsApt(n.fn)) continue; const Un = fpwCopyUnion(n.poly, G); if (!Un || Un.length < 3) continue; const sh = (per(n.poly) + per(G) - per(Un)) / 2; if (sh > 0.5 && (!best || sh > best.sh)) best = { n, Un, sh }; }
    if (best) { best.n.poly = fpArea(best.Un) < 0 ? best.Un.reverse() : best.Un; best.n.au = true; } else if (Math.abs(fpArea(G)) > 1) N.push({ k: "c" + Date.now().toString(36) + "g" + N.length, poly: G, fn: "a2", prog: "LIVING_UNIT", au: true }); }
  fpwCUset(N); return true; }
// a unit of a copied plan cut in two where it was clicked, across its longer side
function fpwCopySplit(t) { const U = fpwCU(); if (!U || !t) return; const i = U.findIndex(q => q.k === t.u.k); if (i < 0) return; const P = U[i].poly, xs = P.map(p => p[0]), ys = P.map(p => p[1]), st = fp.set.snap > 0 ? fp.set.snap : 0.5;
  const iv = Math.max(...xs) - Math.min(...xs) >= Math.max(...ys) - Math.min(...ys), c = fpR(Math.round((iv ? t.x : t.y) / st) * st), side = s => { const O = []; for (let j = 0; j < P.length; j++) { const a = P[j], b = P[(j + 1) % P.length], da = ((iv ? a[0] : a[1]) - c) * s, db = ((iv ? b[0] : b[1]) - c) * s;
      if (da <= 1e-9) O.push(a); if ((da < -1e-9 && db > 1e-9) || (da > 1e-9 && db < -1e-9)) { const k = da / (da - db); O.push([a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k]); } } return fpwTidy(O); };
  const A = side(1), B = side(-1); if (A.length < 3 || B.length < 3 || Math.abs(fpArea(A)) < 4 || Math.abs(fpArea(B)) < 4) { fpSay("Too close to the unit's edge."); return; }
  fpwTrack(); const lev = fpw.lev === "g" ? "g" : "t", p = fpwLay().secs[0], nk = "c" + Date.now().toString(36); U.splice(i, 1, { ...U[i], poly: A, au: true }, { ...U[i], poly: B, k: nk, au: true }); const F = fpwFnSet(p); if (F?.[t.u.k]) F[nk] = F[t.u.k];
  fpwChanged({ options: false }); fpSay("Unit cut in two. Drag the new wall to move it, double-click it to take it away."); }
function fpwCopyJoin(ka, kb) { const U = fpwCU(); if (!U) return false; const a = U.find(q => q.k === ka), b = U.find(q => q.k === kb); if (!a || !b || a === b) return false; const P = fpwCopyUnion(a.poly, b.poly); if (!P || P.length < 3) { fpSay("These two do not share a wall."); return false; }
  fpwTrack(); a.poly = fpArea(P) < 0 ? P.reverse() : P; a.au = true; U.splice(U.indexOf(b), 1); fpw.unit = null; fpwChanged({ options: false }); fpSay("Joined."); return true; }
// ---------- lines: the plan as walls that are drawn, selected, moved and deleted; the units are what the walls enclose ----------
// rooms enclosed by an outline O and walls W ([x1, y1, x2, y2]): all lines cut where they meet, then every closed loop is walked
function fpwFaces(O, W) {
  const S = []; O.forEach((a, i) => { const b = O[(i + 1) % O.length]; S.push([a[0], a[1], b[0], b[1]]); }); for (const w of W) if (Math.hypot(w[2] - w[0], w[3] - w[1]) > 0.05) S.push(w.slice(0, 4));
  const cuts = S.map(() => [0, 1]);
  for (let i = 0; i < S.length; i++) for (let j = i + 1; j < S.length; j++) { const a = S[i], b = S[j], rx = a[2] - a[0], ry = a[3] - a[1], sx = b[2] - b[0], sy = b[3] - b[1], den = rx * sy - ry * sx, qx = b[0] - a[0], qy = b[1] - a[1];
    if (Math.abs(den) > 1e-9) { const t = (qx * sy - qy * sx) / den, u = (qx * ry - qy * rx) / den, et = 0.02 / Math.hypot(rx, ry), eu = 0.02 / Math.hypot(sx, sy); if (t > -et && t < 1 + et && u > -eu && u < 1 + eu) { cuts[i].push(Math.max(0, Math.min(1, t))); cuts[j].push(Math.max(0, Math.min(1, u))); } }
    else if (Math.abs(qx * ry - qy * rx) / Math.hypot(rx, ry) < 0.02) { const l2 = rx * rx + ry * ry, m2 = sx * sx + sy * sy;                          // on one line: each other's ends cut
      for (const [px, py] of [[b[0], b[1]], [b[2], b[3]]]) { const t = ((px - a[0]) * rx + (py - a[1]) * ry) / l2; if (t > 0 && t < 1) cuts[i].push(t); }
      for (const [px, py] of [[a[0], a[1]], [a[2], a[3]]]) { const u = ((px - b[0]) * sx + (py - b[1]) * sy) / m2; if (u > 0 && u < 1) cuts[j].push(u); } } }
  const key = (x, y) => Math.round(x * 50) + "," + Math.round(y * 50), N = new Map(), node = (x, y) => { const k = key(x, y); if (!N.has(k)) N.set(k, { x, y, nb: new Set(), k }); return N.get(k); };
  S.forEach((a, i) => { const ts = [...new Set(cuts[i].map(t => Math.round(t * 1e5) / 1e5))].sort((m, n) => m - n); for (let k = 0; k + 1 < ts.length; k++) { const p = node(a[0] + (a[2] - a[0]) * ts[k], a[1] + (a[3] - a[1]) * ts[k]), q = node(a[0] + (a[2] - a[0]) * ts[k + 1], a[1] + (a[3] - a[1]) * ts[k + 1]); if (p !== q) { p.nb.add(q.k); q.nb.add(p.k); } } });
  for (const n of N.values()) n.nb = [...n.nb].sort((a, b) => Math.atan2(N.get(a).y - n.y, N.get(a).x - n.x) - Math.atan2(N.get(b).y - n.y, N.get(b).x - n.x));
  const used = new Set(), out = [];
  for (const u0 of N.values()) for (const v0 of u0.nb) { if (used.has(u0.k + ">" + v0)) continue; const L = []; let u = u0.k, v = v0, n = 0;
    while (!used.has(u + ">" + v) && n++ < 4000) { used.add(u + ">" + v); L.push([N.get(u).x, N.get(u).y]); const nb = N.get(v).nb, w = nb[(nb.indexOf(u) - 1 + nb.length) % nb.length]; u = v; v = w; }
    // a wall that ends in the room is walked there and back: taken out of the loop
    const St = []; for (const p of L) { if (St.length >= 2 && Math.hypot(St[St.length - 2][0] - p[0], St[St.length - 2][1] - p[1]) < 0.03) St.pop(); else St.push(p); }
    while (St.length > 3 && Math.hypot(St[St.length - 2][0] - St[0][0], St[St.length - 2][1] - St[0][1]) < 0.03) { St.pop(); St.shift(); }
    while (St.length > 3 && Math.hypot(St[St.length - 1][0] - St[1][0], St[St.length - 1][1] - St[1][1]) < 0.03) { St.shift(); St.pop(); }
    if (St.length >= 3 && fpArea(St) > 0.5) { const P = fpwTidy(St); if (P.length >= 3 && fpArea(P) > 0.5) out.push(P); } }
  return out;
}
// the walls of a list of units: what two units share, joined into straight runs
function fpwWallsOf(U) { const pts = U.flatMap(q => q.poly), seen = new Map(), k = v => Math.round(v * 100);
  for (const q of U) { const D = fpwDense(q.poly, pts); D.forEach((a, i) => { const b = D[(i + 1) % D.length], fwd = a[0] < b[0] - 1e-6 || (Math.abs(a[0] - b[0]) < 1e-6 && a[1] < b[1]), p = fwd ? a : b, r = fwd ? b : a, id = k(p[0]) + "," + k(p[1]) + ">" + k(r[0]) + "," + k(r[1]); const e = seen.get(id) || { s: [p[0], p[1], r[0], r[1]], n: 0 }; e.n++; seen.set(id, e); }); }
  let W = [...seen.values()].filter(e => e.n === 2).map(e => e.s);
  for (let again = true; again;) { again = false; outer: for (let i = 0; i < W.length; i++) for (let j = i + 1; j < W.length; j++) { const a = W[i], b = W[j], ax = a[2] - a[0], ay = a[3] - a[1], bx = b[2] - b[0], by = b[3] - b[1]; if (Math.abs(ax * by - ay * bx) > 1e-3 * Math.hypot(ax, ay) * Math.hypot(bx, by)) continue;
      for (const [p, q, r] of [[[a[0], a[1]], [a[2], a[3]], [b[2], b[3]]], [[a[2], a[3]], [a[0], a[1]], [b[0], b[1]]]]) { const jn = Math.hypot(q[0] - b[0], q[1] - b[1]) < 0.02 ? [b[2], b[3]] : Math.hypot(q[0] - b[2], q[1] - b[3]) < 0.02 ? [b[0], b[1]] : null; if (!jn) continue; W[i] = [p[0], p[1], jn[0], jn[1]]; W.splice(j, 1); again = true; break outer; } } }
  return W.map(w => w.map(fpR)); }
// a plan with a grid of its own becomes a free plan (walls and units as drawn): needed before lines can be edited
function fpwToFree() { const lay = fpwLay(), B = fpwB(); if (!lay || !B || lay.type === "copy") return !!lay;
  const lv = l => lay.secs.flatMap((p, i) => { const cx = fpCtx(B, lay, i); return fpSecUnits(p, cx, l).map(u => ({ k: "s" + i + u.k, poly: u.poly.map(([x, y]) => [fpR(x + cx.x0), fpR(y)]), fn: u.fn, prog: fpFnInfo(u.fn).prog, ...(u.fn === u.auto ? { au: true } : {}) })); });
  const fl = {}; for (let n = 1; n < 40; n++) if (lay.secs.some(p => p.own?.[n])) fl[n] = lv(n); const p0 = lay.secs[0], sec = { type: "copy", units: { g: lv("g"), t: lv("t"), ...(Object.keys(fl).length ? { fl } : {}) }, fn: {}, gfn: {} };
  for (const k of ["nf", "gh", "fh"]) if (p0[k] != null) sec[k] = p0[k]; fp.lay[fpw.cur] = { ...lay, type: "copy", n: 1, secs: [sec], made: true, user: true }; delete fp.lay[fpw.cur].cut; fpw.sec = 0; fpw.unit = null; fpw.pins = {}; return true; }
// the walls being edited (kept while the Lines tool is on this floor of this building)
// (a plan made from options shows its walls too; it becomes a free plan only when a wall is really changed: fpwFree)
function fpwLines() { const lay = fpwLay(), B = fpwB(); if (!lay || !B || B.err || fpw.lev === "r") return null; const id = fpw.cur + "|" + fpw.lev;
  if (!fpw.lines || fpw.lines.id !== id) { const U = lay.type === "copy" ? fpwCU() : fpw.U.flatMap((s2, i) => s2.units.map(u => ({ k: "s" + i + u.k, poly: u.poly.map(([x, y]) => [fpR(x + s2.cx.x0), fpR(y)]) }))); if (!U) return null; fpw.lines = { id, W: fpwWallsOf(U), sel: -1 }; } return fpw.lines; }
function fpwFree() { const lay = fpwLay(); if (!lay || lay.type === "copy") return; const keep = fpw.lines; fpwToFree(); fpwRecalc(); fpw.lines = keep; fpSay("This plan is now free walls: options and the grid no longer drive it (Undo goes back)."); }
const fpwLinesOutline = () => fpRegion(fpwB());
// units again from the walls; a new room keeps the function of the unit its middle lies in
const fpwThinN = () => fpw.U.flatMap(q => q.units).filter(u => fpIsApt(u.fn) && u.facMax < (fp.set.minFac || 0) - 1e-6).length;      // flats with less facade than allowed
function fpwLinesApply() { const Ln = fpwLines(), U0 = fpwCU(); if (!Ln || !U0) return; const F = fpwFaces(fpwLinesOutline(), Ln.W), usedK = new Set(), N = [];
  for (const P of F) { let cx = 0, cy = 0; for (const v of P) { cx += v[0]; cy += v[1]; } cx /= P.length; cy /= P.length; if (!fpIn(P, cx, cy)) { const a = P[0], b = P[1], c = P[2]; cx = (a[0] + b[0] + c[0]) / 3; cy = (a[1] + b[1] + c[1]) / 3; }
    const old = U0.find(q => fpIn(q.poly, cx, cy)) || U0.slice().sort((a, b) => Math.hypot(a.poly[0][0] - cx, a.poly[0][1] - cy) - Math.hypot(b.poly[0][0] - cx, b.poly[0][1] - cy))[0], k = old && !usedK.has(old.k) ? old.k : "c" + Date.now().toString(36) + N.length; usedK.add(k);
    const fn = old ? (fpwFnSet(fpwLay().secs[0])[old.k] || old.fn) : "a2"; const same = old && Math.abs(Math.abs(fpArea(old.poly)) - Math.abs(fpArea(P))) < 0.05; N.push({ k, poly: P, fn: fpCore(old?.k) && usedK.size && k !== old.k ? fn : old?.fn || "a2", prog: old?.prog || null, ...(old?.au || !same ? { au: true } : {}) }); if (old && k !== old.k) { const Fs = fpwFnSet(fpwLay().secs[0]); if (Fs[old.k]) Fs[k] = Fs[old.k]; } }
  if (!N.length) return; const thin0 = fpwThinN(); fpwCUset(N); fpwRecalc(); if (fpwThinN() > thin0) { fpwUndo(); fpSay(`Not done: a flat would get less than ${String(fp.set.minFac).replace(".", ",")} m of facade. Make that part a corridor or join it first.`); return; }
  const keep = fpw.lines; fpwChanged({ options: false }); fpw.lines = keep; fpwDraw(); }
function fpwLineSnap(x, y, skip) { const Ln = fpwLines(), B = fpwB(), g = fpwGeo(), tol = Math.max(0.25, 8 / g.v.s), st = fp.set.snap > 0 ? fp.set.snap : 0.5, O = fpwLinesOutline(); let best = null, bd = tol;
  const pts = [...O, ...Ln.W.flatMap((w, i) => i === skip ? [] : [[w[0], w[1]], [w[2], w[3]]]), ...fpwFacLines(fpw.cur).flatMap(q => [[q.seg[0], q.seg[1]], [q.seg[2], q.seg[3]]])]; for (const p of pts) { const d = Math.hypot(p[0] - x, p[1] - y); if (d < bd) { bd = d; best = [p[0], p[1]]; } } if (best) return best;
  const sx = Math.round(x / st) * st, sy = Math.round(y / st) * st, segs = [...O.map((a, i) => [a[0], a[1], O[(i + 1) % O.length][0], O[(i + 1) % O.length][1]]), ...Ln.W.filter((_, i) => i !== skip), ...fpwFacLines(fpw.cur).map(q => q.seg)]; bd = tol * 0.7;      // also on a facade's own grid lines
  for (const s of segs) { const dx = s[2] - s[0], dy = s[3] - s[1], l2 = dx * dx + dy * dy || 1, t = Math.max(0, Math.min(1, ((x - s[0]) * dx + (y - s[1]) * dy) / l2)), px = s[0] + dx * t, py = s[1] + dy * t, d = Math.hypot(px - x, py - y);
    if (d < bd) { bd = d; const t2 = Math.max(0, Math.min(1, ((sx - s[0]) * dx + (sy - s[1]) * dy) / l2)); best = [fpR(s[0] + dx * t2), fpR(s[1] + dy * t2)]; } }       // on a wall, at the grid step along it
  return best || [fpR(sx), fpR(sy)]; }
function fpwLineHit(x, y) { const Ln = fpwLines(), g = fpwGeo(), tol = Math.max(0.2, 7 / g.v.s); if (!Ln) return null;
  for (let i = 0; i < Ln.W.length; i++) for (const e of [0, 1]) if (Math.hypot(Ln.W[i][e * 2] - x, Ln.W[i][e * 2 + 1] - y) < tol && i === Ln.sel) return { i, end: e };
  for (let i = 0; i < Ln.W.length; i++) for (const e of [0, 1]) if (Math.hypot(Ln.W[i][e * 2] - x, Ln.W[i][e * 2 + 1] - y) < tol * 0.7) return { i, end: e };          // any point of any wall can be caught
  let best = null, bd = tol; Ln.W.forEach((s, i) => { const dx = s[2] - s[0], dy = s[3] - s[1], l2 = dx * dx + dy * dy || 1, t = Math.max(0, Math.min(1, ((x - s[0]) * dx + (y - s[1]) * dy) / l2)), d = Math.hypot(s[0] + dx * t - x, s[1] + dy * t - y); if (d < bd) { bd = d; best = { i, end: null }; } }); return best; }
function fpwUndo() { const s = fpw.undo.pop(); if (!s) return; fpw.lines = null; fpw.rub = null; fp.lay = JSON.parse(s); fpw.unit = null; delete fpw.pins[fpwPinKey()]; fpwChanged(); }
function fpwStep(d) { const lay = fpwLay(); if (!lay || fpw.opts.length < 2) return; const ni = fpw.oi + d; if (ni < 0 || ni >= fpw.opts.length) return; fpwTrack(); fpw.oi = ni; lay.secs[fpw.sec] = fpwClone(fpw.opts[fpw.oi].p); fpw.unit = null; fpwRecalc(); fpwSave(); fpwRender(); fpwDraw(); }

// ---------- the side: building, type, options, unit, numbers, library, settings ----------
const fpwNum = v => v == null ? "–" : (Math.round(v * 10) / 10).toLocaleString("lt-LT");
const fpwMix = mix => Object.keys(mix).sort().map(k => mix[k] + "×" + fpFnInfo(k).short).join(" ") || "no flats";
function fpwStatsHtml(T) {
  if (!T) return ""; const rows = Object.keys(T.types || {}).sort().map(k => `<tr><td><i class="fpdot" style="background:${fpCol(k)}"></i>${esc(fpFnInfo(k).name)}</td><td>${T.types[k]}${fpIsApt(k) && T.units ? ` <span class="fppc" data-pc="${k}">${Math.round(100 * T.types[k] / T.units)} %</span>` : ""}</td><td>${f(T.areas?.[k])} m²</td></tr>`).join("");
  return `<table class="fptab"><tr><td>Flats</td><td>${T.units}</td><td>${f(T.net)} m²</td></tr>${rows}
    <tr><td>Corridors</td><td></td><td>${f(T.cor)} m²</td></tr><tr class="dimr" title="Not counted in the areas"><td>Staircases</td><td></td><td>${f(T.stair)} m²</td></tr>
    <tr title="With walls"><td>Gross</td><td></td><td>${f(T.gross)} m²</td></tr><tr><td>Flats / gross</td><td></td><td>${pct(T.net, T.gross)}</td></tr>${T.bad ? `<tr class="badr"><td>Problems</td><td>${T.bad}</td><td></td></tr>` : ""}</table>`;
}
// one Stats block: Section | Building | All
function fpwStatsBox(secT, layT) { const all = fpwAllT(), tabs = [["s", "Section", secT], ["b", "Building", layT], ["a", "All", all]].filter(t => t[2]); if (!tabs.length) return "";
  const cur = tabs.find(t => t[0] === fpw.stab) || tabs.find(t => t[0] === "b") || tabs[0];
  return `<div class="fpsec"><h4>Stats${tabs.length > 1 ? `<span class="seg fpseg">${tabs.map(t => `<button data-act="stab" data-v="${t[0]}" class="${t === cur ? "on" : ""}">${t[1]}</button>`).join("")}</span>` : ""}</h4>${fpwStatsHtml(cur[2])}</div>`; }
function fpwRender() {
  const side = $("fpw_side"); if (!side) return; const B = fpwB(), lay = fpwLay(), set = fp.set;
  $("fpw_pick").innerHTML = `<option value="">Building…</option>` + fpw.list.map(b => `<option value="${esc(b.id)}" ${fpw.cur?.split("|").includes(b.id) ? "selected" : ""}>${esc(b.name)}${(() => { const k = Object.keys(fp.lay).find(k => k.split("|").includes(b.id)), l = k && fp.lay[k]; return l ? (l.n > 1 && l.type !== "copy" ? " · " + l.n + " sections" : "") : ""; })()}</option>`).join("");
  for (const b of document.querySelectorAll("#fpw_bar [data-lev]")) b.classList.toggle("on", b.dataset.lev === String(fpw.lev));
  { const n = fpwFloorNo(), e = $("fpw_flno"); e.textContent = fpw.lev === "g" ? "Floor 1" : n ? "Floor " + (n + 1) : "Floor"; e.parentElement.classList.toggle("on", fpw.lev === "g" || n != null); }
  if (document.activeElement !== $("fpw_snap")) $("fpw_snap").value = fp.set.snap;
  for (const b of document.querySelectorAll("#fpw_bar [data-tool]")) b.classList.toggle("on", b.dataset.tool === fpw.tool);
  const keys = [...Object.keys(FP_FN).filter(k => k !== "st" && k !== "co"), ...fpFns.filter(x => !Object.values(fp.map).includes(x.id)).map(x => "x:" + x.id)];
  $("fpw_probb").classList.toggle("primary", fpw.prob !== false); $("fpw_sunb").classList.toggle("primary", !!fpw.sunView);
  if (!B || !lay || B.err) { side.innerHTML = `<div class="fpsec"><p class="fpnote">${B?.err ? "This element has no shape to read." : fpw.cur ? "Reading the building…" : "Click a building."}</p></div>` + fpwStatsBox(null, null) + fpwMixHtml() + fpwGearHtml(); { const nb = fpw.prob !== false ? fpwAllT()?.bad || Object.values(fp.lay).reduce((a, l) => a + (l.stats?.bad || 0), 0) : 0; $("fpw_err").innerHTML = nb ? `<span class="fperr">${nb} flats with a problem</span>` : ""; } return; }
  const u = fpw.unit && fpw.U[fpw.unit.sec]?.units.find(q => q.k === fpw.unit.k), p = lay.secs[fpw.sec], S = fpw.U[0]?.cx.S || B.L, [lo, hi] = fpSecRange(B.L, set, lay.type), mxl = fpMaxLen(lay.type, set), warn = [];
  { const ctr = Q => fpwL2W(Q, Q.L / 2, Q.D / 2), c0 = ctr(B), dup = fpwKeys().find(k => { if (k === fpw.cur || k.split("#")[0] === fpw.cur.split("#")[0]) return false; const Q = fpw.B[k], a = fpwW2L(Q, c0[0], c0[1]), cq = ctr(Q), b = fpwW2L(B, cq[0], cq[1]); return a[0] > 0 && a[0] < Q.L && a[1] > 0 && a[1] < Q.D && b[0] > 0 && b[0] < B.L && b[1] > 0 && b[1] < B.D; });
    if (dup) warn.push(`<div class="fpwarn" title="Most likely a copy left by an earlier send. Delete one of the two in Forma">Same place as ${esc(fp.lay[dup]?.name || fpw.B[dup].name)}: delete one in Forma.</div>`); }
  if (!B.sun) warn.push(`<div class="fpwarn">No sun data${B.sunErr ? ": " + esc(B.sunErr) : ""}.</div>`);
  if (lay.type === "copy") { const why = fpCheckCopy(B, lay); if (why.length) warn.push(`<div class="fpwarn">Not typical: ${esc(why.join("; "))}. <button class="btn" data-act="typical">Replace</button></div>`); }
  else if (lay.type !== "tower" && lay.type !== "row") {
    if (S > mxl + 0.05) warn.push(`<div class="fpwarn">${fpwNum(S)} m per staircase, max ${mxl}. <button class="btn" data-act="n" data-n="${Math.max(lo, lay.n + 1)}">Divide into ${Math.max(lo, lay.n + 1)}</button></div>`);
    { const big = fpw.U.flatMap(q => q.units).filter(q => fpIsApt(q.fn) && q.net > (set.aMax || 1e9)).length;
      if (big) warn.push(`<div class="fpwarn" title="More staircases make the flats smaller">${big} flat${big > 1 ? "s" : ""} over ${set.aMax} m². <button class="btn" data-act="n" data-n="${lay.n + 1}">${lay.n + 1} sections</button></div>`); }
    if (S < set.minLen - 0.05) warn.push(`<div class="fpwarn">${fpwNum(S)} m, min ${set.minLen}.${lay.n > 1 ? ` <button class="btn" data-act="n" data-n="${lay.n - 1}">${lay.n - 1} section${lay.n > 2 ? "s" : ""}</button>` : ""}${(B.neigh || []).map(n => ` <button class="btn" data-act="join" data-id="${esc(n.id)}">Join ${esc(n.name)}</button>`).join("")}</div>`);
  }
  { // errors sit on the plan, along its top: what is wrong with the building (with the way out) and the flats that miss a rule, by kind
    const kinds = { sun: "sun", facade: "facade", narrow: "narrow", deep: "too deep", big: "too big", access: "no door" }, cnt = {};
    if (fpw.prob !== false) for (const q of fpw.U) for (const v of q.units) if (fpIsApt(v.fn)) for (const b of v.bad) cnt[b] = (cnt[b] || 0) + 1;
    $("fpw_err").innerHTML = warn.join("") + Object.keys(cnt).map(k => `<button class="fperr" data-act="goerr" data-k="${k}" title="Shows the next flat with this problem">${cnt[k]} × ${kinds[k] || k}</button>`).join(""); }
  const o = fpw.opts[fpw.oi], pinned = !!fpwPinOf(fpw.cur, fpw.sec, p), multi = lay.n > 1 && lay.type !== "copy", stairs = lay.type !== "copy" && lay.type !== "row";
  const FL = fpFloors(B, p), secT = multi ? fpSecStats(p, fpw.U[fpw.sec].cx, FL.length) : null, fn = fpwFloorNo(), own = fn && fn < FL.length ? fpHasOwn(p, fn) : false, tpls = fpLib.filter(t => t.kind !== "stair");
  side.innerHTML = `<div class="fpsec"><h3>${esc(lay.name || B.name)}${secT ? " · " + (fpw.sec + 1) : ""}<span class="fpnote">${secT ? fpwNum(fpw.U[fpw.sec].cx.S) + " of " : ""}${fpwNum(B.L)} × ${fpwNum(B.D)} m${lay.made ? " · in Forma" : ""}</span></h3></div>
  <div class="fpsec"><div class="fpline"><span>Type</span><select data-ch="type">${Object.keys(FP_TYPES).filter(k => k !== "copy" || B.exist || lay.type === "copy").map(k => `<option value="${k}" ${lay.type === k ? "selected" : ""}>${FP_TYPES[k]}</option>`).join("")}</select></div>
    ${lay.type !== "copy" && lay.type !== "tower" ? `<div class="fpline"><span>Sections</span><span class="fpnote">${fpwNum(S)} m</span><span class="fpstep"><button data-act="n" data-n="${lay.n - 1}" ${lay.n <= 1 ? "disabled" : ""}>−</button><b id="fpw_n">${lay.n}</b><button data-act="n" data-n="${lay.n + 1}">+</button></span></div>` : ""}
    <div class="fpline"><span>Template</span><select data-ch="tpl"><option value="">–</option>${tpls.map(t => `<option value="${esc(t.id)}">${esc(t.name)} · ${FP_TYPES[t.type] || t.type}</option>`).join("")}</select><button class="btn${fpw.libOpen ? " primary" : ""}" data-act="lib" title="Save this section or this staircase as a template; take templates out of the PUPA library">Library</button></div>
    ${fpw.libOpen ? `<div class="fpline"><input id="fpw_tname" placeholder="New template" value=""><button class="btn" data-act="savetpl" title="Keeps this section (type, stair, lines, joins, functions) in the PUPA library">Save</button></div>
      ${tpls.length ? `<div class="fplib">${tpls.map(t => `<span>${esc(t.name)}<button data-act="deltpl" data-id="${esc(t.id)}" title="Take out of the library">×</button></span>`).join("")}</div>` : ""}
      ${stairs ? `<div class="fpline"><input id="fpw_sname" placeholder="New staircase type" value="${esc(p.stn || "")}"><button class="btn" data-act="savestair" title="Keeps this width and depth as a staircase type. The same name = that type is changed">Save</button></div>
      <div class="fplib">${fpwStairs().map(t => `<span>${esc(t.name)}<button data-act="delstair" data-id="${esc(t.id)}" title="Take out of the library">×</button></span>`).join("")}</div>` : ""}` : ""}</div>
  <div class="fpsec">${multi ? `<h4>Section ${fpw.sec + 1}</h4>` : ""}
    <div class="fpline"><span title="${fpwNum(FL.reduce((a, b) => a + b, 0))} m high">Floors</span><input type="number" step="0.05" min="2.2" data-ch="gh" id="fpw_gh" class="fpn" title="Ground floor height, m" value="${fpR(FL[0])}"><input type="number" step="0.05" min="2.2" data-ch="fh" id="fpw_fh" class="fpn" title="Floor height, m" value="${fpR(FL[1] ?? (p.fh || B.hts?.[1] || B.hts?.[0] || 3))}"><span class="fpstep"><button data-act="nf" data-d="-1" ${FL.length <= 1 ? "disabled" : ""}>−</button><b id="fpw_nf">${FL.length}</b><button data-act="nf" data-d="1">+</button></span></div>
    ${stairs ? `<div class="fpline"><span>Staircase</span><select data-ch="stair" class="fpsel"><option value="">${p.stn ? esc(p.stn) : "own"}</option>${fpwStairs().map(t => `<option value="${esc(t.id)}">${esc(t.name)}</option>`).join("")}</select><input type="number" step="0.1" min="2" data-ch="stw" id="fpw_stw" class="fpn" title="Width, m" value="${fpR(p.xs1 - p.xs0)}"><input type="number" step="0.1" min="2" data-ch="std" id="fpw_std" class="fpn" title="Depth, m" value="${fpR(fpw.U[fpw.sec]?.units.meta?.sd ?? set.stD)}"></div>` : ""}
    ${lay.type !== "copy" ? `<div class="fpline"><span>Option</span><span class="fpnote" id="fpw_onote" title="${o ? esc((o.note || "") + (o.joined ? " · " + o.joined + " joined for sun or facade" : "") + (o.bad ? " · " + o.bad + " with a problem" : "")) : ""}">${o ? esc(fpwMix(o.mix)) : ""}</span><span class="fpstep"><button data-act="prev" title="Fewer flats (←)" ${fpw.oi <= 0 ? "disabled" : ""}>◀</button><b id="fpw_oi">${fpw.opts.length ? fpw.oi + 1 : 0} / ${fpw.opts.length}</b><button data-act="next" title="More flats (→)" ${fpw.oi >= fpw.opts.length - 1 ? "disabled" : ""}>▶</button></span></div>` : ""}
    ${lay.type === "copy" ? `<div class="fpline"><span>Option</span><span class="fpnote">Forma plan</span><span class="fpstep"><button data-act="adopt" title="Fewer flats: the plan becomes a typical one with options (←)">◀</button><b id="fpw_oi">–</b><button data-act="adopt" title="More flats: the plan becomes a typical one with options (→)">▶</button></span></div>` : ""}
    ${fn && fn < FL.length ? `<div class="fpline"><span>Floor ${fn + 1}</span><button class="btn" data-act="${own ? "unown" : "own"}" title="${own ? "This floor follows the typical plan again" : "Without its own plan a change here changes every typical floor"}">${own ? "Back to typical" : "Own plan"}</button></div>` : ""}
    ${pinned || multi || (lay.forma && lay.type !== "copy") ? `<div class="fpline fpend">${lay.forma && lay.type !== "copy" ? `<button class="btn" data-act="toforma" title="Back to the plan as it was read from Forma">Forma plan</button>` : ""}${pinned ? `<button class="btn" data-act="free" title="Your lines and the staircase place are kept in every option. Free lets the options move them again">Free lines</button>` : ""}${multi ? `<button class="btn" data-act="fltoall" title="The same number and heights of floors in every section">Floors to all</button><button class="btn" data-act="toall" title="The same division in every section">Plan to all</button>` : ""}</div>` : ""}</div>
  ${u ? `<div class="fpsec"><div class="fpline"><span><b>Unit</b></span><select data-ch="fn" ${fpCore(u.k) && lay.type !== "copy" ? "disabled" : ""}>${[...new Set([u.fn, ...keys])].map(k => `<option value="${esc(k)}" ${u.fn === k ? "selected" : ""}>${esc(fpFnInfo(k).name)}</option>`).join("")}</select>${u.fn !== u.auto ? `<button class="btn" data-act="fnauto" title="Back to the function found from the facade length">Auto</button>` : ""}</div>
    <table class="fptab"><tr class="${u.bad.includes("big") ? "badr" : ""}" title="With walls: ${fpwNum(u.gross)} m²"><td>Area</td><td>${fpwNum(u.net)} m²</td></tr>${u.fn === "st" || u.fn === "co" ? "" : `<tr class="${u.bad.includes("facade") || u.bad.includes("narrow") ? "badr" : ""}"><td>Facade · rooms</td><td>${fpwNum(u.facMax)} m · ${u.rooms}</td></tr><tr class="${u.bad.includes("deep") ? "badr" : ""}"><td>Depth</td><td>${fpwNum(u.dep)} m</td></tr><tr class="${u.bad.includes("sun") ? "badr" : ""}" title="${esc(set.sunDay)}"><td>Sun</td><td>${u.sun == null ? "–" : fpwNum(u.sun) + " h"}</td></tr>`}</table>
    ${u.bad.length ? `<div class="fpwarn" id="fpw_why">${esc(fpwWhy(u, set).join("; "))}</div>` : ""}
    ${(p.mg || []).length && p.type !== "copy" ? `<div class="fpline fpend"><button class="btn" data-act="unjoin">Split joined units</button></div>` : ""}</div>` : ""}
  ${fpw.fac ? (() => { const g = (lay.fg || []).find(q => fpwFacSame(q, fpw.fac)); return `<div class="fpsec"><div class="fpline"><span><b>Facade</b></span><span class="fpnote">${fpwNum(Math.hypot(fpw.fac.b[0] - fpw.fac.a[0], fpw.fac.b[1] - fpw.fac.a[1]))} m</span></div>
    <label class="fpline" title="Grid lines square to this facade, at this step along it. The building's other grid lines stay"><span>Grid lines along it</span><input type="number" step="0.5" min="0.5" class="fpn" data-ch="fgstep" id="fpw_fgstep" title="Step, m" value="${g?.step || set.bay}"><input type="checkbox" data-ch="fg" id="fpw_fg" ${g ? "checked" : ""}></label></div>`; })() : ""}
  ` + fpwStatsBox(secT, lay.stats) + fpwMixHtml() + `<div class="fpsec"><div class="fpline"><button class="btn primary" data-act="make" ${fpw.busy || !fpw.can ? "disabled" : ""} title="Sends the whole chosen building to Forma in one go: all its wings and sections, with their unit plans (one Forma building per section)">Send to Forma</button><button class="btn" data-act="makeall" ${fpw.busy || !fpw.can ? "disabled" : ""} title="Sends every building of the site plan to Forma">Send all</button>
    <label class="fpchk" title="Takes the old building away when the new one is in"><input type="checkbox" data-ch="repl" ${fpw.repl ? "checked" : ""}>Replace</label></div>${fpw.can ? "" : `<p class="fpnote">You cannot edit this project.</p>`}</div>` + fpwGearHtml();
}
function fpwAllT() { const L = Object.values(fp.lay).filter(l => l.stats); if (L.length < 2) return null; const T = { units: 0, types: {}, areas: {}, net: 0, kom: 0, cor: 0, stair: 0, gross: 0, bad: 0 };
  for (const l of L) { for (const k of ["units", "net", "kom", "cor", "stair", "gross", "bad"]) T[k] += l.stats[k] || 0; for (const k in l.stats.types) T.types[k] = (T.types[k] || 0) + l.stats.types[k]; for (const k in l.stats.areas || {}) T.areas[k] = (T.areas[k] || 0) + l.stats.areas[k]; }
  return T; }
// the mix asked for (per cent of flats by rooms) and a button that picks other options to come near it
function fpwMixHtml() { const m = fp.set.mix || {}, T = fpwMixNow(), n = Object.values(T).reduce((a, b) => a + b, 0);
  return `<div class="fpsec"><h4 title="Per cent of flats by rooms, all buildings">Mix target, %<button class="btn" data-act="shuffle" title="A building chosen: another option for its chosen section. Nothing chosen (click on white): another option in every section of every building. Your own lines are kept. So the share of 1, 2, 3 and 4 room flats comes as near to the target as the options allow">${fpw.cur && fpwLay() ? "Reshuffle section" : "Reshuffle all"}</button></h4><div class="fpmix">${["a1", "a2", "a3", "a4"].map(k => `<label title="Now ${n ? Math.round(100 * (T[k] || 0) / n) : 0} %"><i class="fpdot" style="background:${fpCol(k)}"></i>${FP_FN[k].short}<input type="number" min="0" max="100" step="5" data-mix="${k}" value="${m[k] ?? ""}" placeholder="${n ? Math.round(100 * (T[k] || 0) / n) : 0}"></label>`).join("")}</div>
    ${fpw.mixNote ? `<p class="fpnote" id="fpw_mixnote">${fpw.mixNote}</p>` : ""}</div>`; }
function fpwMixNow() { const T = {}; for (const k of fpwKeys()) { const st = fp.lay[k].stats; for (const t in st?.types || {}) if (fpIsApt(t)) T[t] = (T[t] || 0) + st.types[t]; } return T; }
function fpwShuffle() {
  const tg = fp.set.mix || {}, sum = ["a1", "a2", "a3", "a4"].reduce((a, k) => a + (+tg[k] || 0), 0); if (!sum) { fpSay("Set the target first (per cent of 1, 2, 3 and 4 room flats)."); return; }
  const T = Object.fromEntries(["a1", "a2", "a3", "a4"].map(k => [k, (+tg[k] || 0) / sum])), S = [], one = !!(fpw.cur && fpwLay() && fpwB());      // a building is chosen: only its chosen section; nothing chosen: the whole project
  if (one && fpwLay().type === "copy") { fpSay("This is the Forma plan: step to an option first (Option arrows)."); return; }
  for (const key of fpwKeys()) { const lay = fp.lay[key], B = fpw.B[key]; if (lay.type === "copy" || !B || B.err || (one && key !== fpw.cur)) continue;
    lay.secs.forEach((p, i) => { if (one && i !== fpw.sec) return; const cx = fpCtx(B, lay, i), pin = fpwPinOf(key, i, p), O = fpOptions(lay.type, cx, pin ? { ...pin, G: p.G } : null, p).filter((o, j, A) => o.bad <= A[0].bad); if (O.length) S.push({ lay, i, O, w: B.floors || 1, pick: Math.max(0, O.findIndex(o => fpwSig(o.p) === fpwSig(p))) }); }); }
  if (!S.length) return; const tot = { a1: 0, a2: 0, a3: 0, a4: 0 }; for (const q of S) for (const k in q.O[q.pick].mix) tot[k] = (tot[k] || 0) + q.O[q.pick].mix[k] * q.w;
  const err = t => { const n = t.a1 + t.a2 + t.a3 + t.a4 || 1; return ["a1", "a2", "a3", "a4"].reduce((a, k) => a + (t[k] / n - T[k]) ** 2, 0); }; let moved = 0;
  for (let pass = 0; pass < 4; pass++) { let any = false; for (const q of S) { const base = { ...tot }; for (const k in q.O[q.pick].mix) base[k] -= q.O[q.pick].mix[k] * q.w; let best = q.pick, be = err(tot);
      q.O.forEach((o, j) => { const t = { ...base }; for (const k in o.mix) t[k] = (t[k] || 0) + o.mix[k] * q.w; const e = err(t) + o.joined * 1e-4; if (e < be - 1e-9) { be = e; best = j; } });
      if (best !== q.pick) { for (const k in q.O[q.pick].mix) tot[k] -= q.O[q.pick].mix[k] * q.w; q.pick = best; for (const k in q.O[best].mix) tot[k] = (tot[k] || 0) + q.O[best].mix[k] * q.w; any = true; moved++; } } if (!any) break; }
  fpwTrack(); for (const q of S) q.lay.secs[q.i] = fpwClone(q.O[q.pick].p); fpw.unit = null; fpw.UU = {};
  for (const k of fpwKeys()) fp.lay[k].stats = fpLayStats(fpw.B[k], fp.lay[k]);
  const N = one ? S[0].O[S[0].pick].mix : fpwMixNow(), n = Object.values(N).reduce((a, b) => a + b, 0) || 1; fpw.mixNote = "now " + ["a1", "a2", "a3", "a4"].map(k => Math.round(100 * (N[k] || 0) / n)).join(" / ") + " %" + (one ? " in this section" : "");
  fpwChanged(); fpSay(one ? `This section reshuffled${moved ? "" : " (it was the nearest already)"}. ${fpw.mixNote}; target ${["a1", "a2", "a3", "a4"].map(k => Math.round(100 * T[k])).join(" / ")} %. Click on white to reshuffle the whole project.` : `Reshuffled ${S.length} sections (${moved} changed). ${fpw.mixNote}; target ${["a1", "a2", "a3", "a4"].map(k => Math.round(100 * T[k])).join(" / ")} %.`);
}
// a building cut into one more section at x (metres along it); the two new parts get their best option
function fpwSplitAt(x) {
  const lay = fpwLay(), B = fpwB(); if (!lay || !B) return; if (lay.type === "copy") { fpSay("A plan copied from Forma is not cut into sections. Reshape its walls, or use a typical one first."); return; }
  const st = fp.set.snap > 0 ? fp.set.snap : 0.5, b = fpBounds(B, lay); x = fpR(Math.round(x / st) * st); const i = b.findIndex((v, j) => j < b.length - 1 && x > v && x < b[j + 1]);
  if (i < 0 || x - b[i] < 8 || b[i + 1] - x < 8) { fpSay("A section needs at least 8 m."); return; }
  fpwTrack(); lay.cut = [...b.slice(1, -1), x].sort((m, n) => m - n).map(fpR); lay.n = lay.cut.length + 1; lay.secs.splice(i, 1, {}, {}); fpw.pins = {};
  for (const j of [i, i + 1]) { const o = fpOptions(lay.type, fpCtx(B, lay, j)); lay.secs[j] = o[0] ? fpwClone(o[0].p) : { type: lay.type, mode: "mid", side: "b", xs0: 0, xs1: fp.set.stW, df: [], db: [], mg: [], fn: {}, gfn: {} }; }
  fpw.sec = i; fpw.unit = null; fpw.tool = "sel"; fpwChanged(); fpSay(`Cut at ${String(x).replace(".", ",")} m: ${lay.n} sections. Drag the orange line to move it, double-click it to join the two again.`);
}
function fpwUnsplit(i) { const lay = fpwLay(), B = fpwB(); if (!lay || !lay.cut || lay.n < 2) return; fpwTrack(); lay.cut.splice(i - 1, 1); lay.n--; lay.secs.splice(i - 1, 2, {}); fpw.pins = {}; if (!lay.cut.length) delete lay.cut;
  const o = fpOptions(lay.type, fpCtx(B, lay, i - 1)); lay.secs[i - 1] = o[0] ? fpwClone(o[0].p) : lay.secs[i - 1]; fpw.sec = i - 1; fpw.unit = null; fpwChanged(); fpSay(`Sections joined: ${lay.n} left.`); }
const FPW_SET = [["bay", "Grid", "m"], ["stW", "Stair width", "m"], ["stD", "Stair depth", "m"], ["corW", "Corridor", "m"], ["wOut", "Outer wall", "m"], ["wApt", "Wall between flats", "m"], ["wIn", "Inner wall", "m"], ["minFac", "Flat facade at least", "m"], ["minLiv", "Living room facade", "m"], ["minBed", "Bedroom facade", "m"],
  ["maxDep", "Flat depth at most", "m"], ["minLen", "Section from", "m"], ["maxLen", "Section to", "m"], ["maxNorth", "North-facing section to", "m"], ["sunH", "Sun at least", "h"], ["a2", "2 rooms from", "m²"], ["a3", "3 rooms from", "m²"], ["a4", "4 rooms from", "m²"], ["aMax", "Flat at most", "m²"]];
function fpwGearHtml() {
  if (!fpw.gear) return `<div class="fpsec"><div class="fpline fpend"><button class="btn" data-act="gear">Settings</button></div></div>`;
  return `<div class="fpsec"><h4>Settings <button class="btn" data-act="gear">Close</button></h4>${FPW_SET.map(([k, n, un]) => `<div class="fpline"><span>${n}</span><input type="number" step="0.05" data-set="${k}" value="${fp.set[k]}"><span class="fpnote">${un}</span></div>`).join("")}
    <div class="fpline"><span>Sun on (month-day)</span><input data-set="sunDay" value="${esc(fp.set.sunDay)}" style="width:70px"></div>
    <h4>Forma functions</h4>${Object.keys(FP_FN).map(k => `<div class="fpline"><span><i class="fpdot" style="background:${fpCol(k)}"></i>${FP_FN[k].name}</span><select data-map="${k}"><option value="">not in the project</option>${fpFns.map(x => `<option value="${esc(x.id)}" ${fp.map[k] === x.id ? "selected" : ""}>${esc(x.name)}</option>`).join("")}</select></div>`).join("")}</div>`;
}
// a template: one section kept without its place. S, D = the size it was made for; north = the stair is on the north side
function fpwTplFrom(lay, B, p, S, name) { const t = { id: "t" + Date.now().toString(36), name, type: lay.type, S, D: B.D, p: fpwClone(p) }; if (p.type !== "copy" && p.type !== "row") t.north = p.side === fpNorthSide(B); return t; }
function fpwTplApply(t) {
  const B = fpwB(); let lay = fpwLay(); if (!B || !lay) return;
  if (t.type === "copy") { const kx = B.L / t.S, ky = B.D / t.D; if (kx < 0.8 || kx > 1.25 || ky < 0.8 || ky > 1.25) { fpSay(`This template is for ${fpwNum(t.S)} × ${fpwNum(t.D)} m; the building is ${fpwNum(B.L)} × ${fpwNum(B.D)} m.`); return; }
    const sc = L => (L || []).map(q => ({ ...q, poly: q.poly.map(([x, y]) => [fpR(x * kx), fpR(y * ky)]) })); fpwTrack();
    fp.lay[fpw.cur] = { ...lay, type: "copy", n: 1, made: true, secs: [{ type: "copy", units: { g: sc(t.p.units.g), t: sc(t.p.units.t) }, fn: { ...t.p.fn }, gfn: { ...t.p.gfn } }] }; fpw.sec = 0; fpw.unit = null; fpwChanged(); return; }
  fpwTrack(); if (lay.type !== t.type || lay.type === "copy") { fp.lay[fpw.cur] = lay = Object.assign(fpNewLayout({ ...B, exist: null }, t.type, lay.type === "copy" ? 0 : lay.n), { made: lay.made }); }
  lay.secs = lay.secs.map((old, i) => { const cx = fpCtx(B, lay, i), S = cx.S, k = S / t.S, G = t.type === "row" ? null : (fpGrids(S, fp.set)[0]?.G || [0, S]), sn = x => { if (!G) return fpR(x); let b = x, d = 1.6; for (const g of G) if (Math.abs(g - x) < d) { d = Math.abs(g - x); b = g; } return fpR(b); };
    const p = fpwClone(t.p); p.df = [...new Set((p.df || []).map(x => sn(x * k)))].filter(x => x > 2 && x < S - 2); p.db = [...new Set((p.db || []).map(x => sn(x * k)))].filter(x => x > 2 && x < S - 2);
    if (t.type !== "row") { const w = p.xs1 - p.xs0, c = (p.xs0 + p.xs1) / 2 * k; p.xs0 = fpR(Math.max(0, Math.min(S - w, sn(c - w / 2)))); p.xs1 = fpR(p.xs0 + w); p.G = [...new Set([...G, p.xs0, p.xs1])].sort((a, b) => a - b); p.side = t.north === false ? (fpNorthSide(B) === "f" ? "b" : "f") : fpNorthSide(B); p.db = p.db.filter(d => d < p.xs0 - 2.3 || d > p.xs1 + 2.3); }
    else p.G = [0, ...p.df, S];
    fpSync(p); fpAutoJoin(p, cx); fpw.pins[fpw.cur + ":" + i] = { df: p.df.slice(), db: p.db.slice(), ...(t.type === "row" ? {} : { st: [p.xs0, p.xs1], side: p.side }) }; return p; });
  fpw.unit = null; fpwChanged(); fpSay(`Template "${t.name}" applied.`);
}
// what Forma needs for one level: vertices used once, units as lists of vertex ids (points of neighbours on an edge are put in)
// plan ids as in Forma's own example ("planId-1"): Forma answered "planId Invalid" to the one-letter ids "g" and "t" (seen 13 Dec 17:48)
const FP_PLANID = { g: "planId-1", t: "planId-2" };
function fpwPlan(id, units) {
  const V = new Map(), vid = p => { const k = Math.round(p[0] * 1000) + "_" + Math.round(p[1] * 1000); if (!V.has(k)) V.set(k, { id: id + "v" + V.size, x: fpR(p[0]), y: fpR(p[1]) }); return V.get(k).id; };
  const all = []; for (const u of units) for (const L of [u.poly, ...u.holes]) for (const p of L) all.push(p);
  const dense = L => { const out = []; for (let i = 0; i < L.length; i++) { const a = L[i], b = L[(i + 1) % L.length], dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy, mid = [];
      for (const q of all) { const t = ((q[0] - a[0]) * dx + (q[1] - a[1]) * dy) / l2; if (t > 1e-4 && t < 1 - 1e-4 && Math.abs((q[0] - a[0]) * dy - (q[1] - a[1]) * dx) / Math.sqrt(l2) < 1e-3) mid.push([t, q]); }
      mid.sort((m, n) => m[0] - n[0]); out.push(a); let last = -1; for (const [t, q] of mid) { if (t - last > 1e-4) out.push(q); last = t; } } return out; };
  const ccw = L => fpArea(L) < 0 ? L.slice().reverse() : L;
  return { id, vertices: null, units: units.map(u => { const info = fpFnInfo(u.fn), fid = FP_FN[u.fn] ? fp.map[u.fn] : String(u.fn).slice(2), o = { polygon: dense(ccw(u.poly)).map(vid), holes: u.holes.map(h => dense(ccw(h)).map(vid)) };
    if (info.prog) o.program = info.prog; if (fid) o.functionId = fid; return o; }), get v() { return [...V.values()]; } };
}
function fpwJob(key) {
  const lay = fp.lay[key], B = fpw.B[key]; if (!lay || !B || B.err) return null;
  const secs = lay.secs.map((p, i) => { const cx = fpCtx(B, lay, i), plans = [];
    const FL = fpFloors(B, p), levOf = j => j === 0 ? "g" : fpHasOwn(p, j) ? j : "t", idOf = l => typeof l === "number" ? "planId-" + (l + 2) : FP_PLANID[l];
    for (const lev of [...new Set(FL.map((_, j) => levOf(j)))]) { const pl = fpwPlan(String(lev), fpSecUnits(p, cx, lev)); plans.push({ id: idOf(lev), vertices: pl.v, units: pl.units }); }
    return { name: (lay.name || B.name) + (lay.secs.length > 1 ? " " + (i + 1) : ""), o: [B.o[0] + B.u[0] * cx.x0, B.o[1] + B.u[1] * cx.x0], a: B.a, z0: B.z0, floors: FL.map((h, j) => ({ planId: idOf(levOf(j)), height: fpR(h) })), plans }; });
  lay.wasRepl = fpw.repl; return { key, name: lay.name || B.name, ids: lay.ids, replace: fpw.repl, secs };
}
function fpwSetType(type, n) { const B = fpwB(), lay = fpwLay(); if (!B || !lay) return; fpwTrack(); for (const k in fpw.pins) if (k.startsWith(fpw.cur + ":")) delete fpw.pins[k];
  fp.lay[fpw.cur] = Object.assign(fpNewLayout(type === "copy" ? B : { ...B, exist: null }, type, n), { made: type === "copy" ? false : lay.made }); fpw.sec = 0; fpw.unit = null; fpwChanged(); }
function fpwWireSide() {
  const box = $("fp_winbox");
  box.addEventListener("click", e => { const b = e.target.closest("button"); if (!b) return; const lay = fpwLay(), B = fpwB();
    if (b.dataset.lev || b.dataset.fl) { fpw.lines = null; fpw.rub = null; }
    if (b.dataset.lev) { fpw.lev = b.dataset.lev; fpw.unit = null; fpw.UU = {}; fpwRecalc(); fpwRender(); fpwDraw(); return; }
    if (b.dataset.fl) { const max = Math.max(1, ...fpwKeys().map(k => Math.max(...fp.lay[k].secs.map(q => fpFloors(fpw.B[k], q).length)))), cur = fpw.lev === "g" ? 0 : fpwFloorNo() ?? (b.dataset.fl > 0 ? -1 : 1), n = Math.max(0, Math.min(max - 1, cur + (+b.dataset.fl)));
      fpw.lev = n === 0 ? "g" : n; fpw.unit = null; fpw.UU = {}; fpwRecalc(); fpwRender(); fpwDraw(); return; }
    if (b.dataset.tool) { fpw.tool = b.dataset.tool; fpw.rub = null; fpw.lines = null;
      if (fpw.tool === "lines") { const l0 = fpwLay(); if (!l0 || !fpwB() || fpwB().err) { fpw.tool = "sel"; fpSay("Choose a building first."); } else fpSay("Lines: click two points to draw a wall; click a wall to select it, drag it or its ends, Delete takes it away."); }
      fpwRender(); fpwDraw(); return; }
    if (b.dataset.paint) { const k = b.dataset.paint; if (fpw.tool === "paint" && fpw.paint === k) fpw.tool = "sel"; else { fpw.tool = "paint"; fpw.paint = k; } fpwRender(); fpwDraw(); return; }
    const a = b.dataset.act; if (!a) return;
    if (a === "gear") { fpw.gear = !fpw.gear; fpwRender(); return; }
    if (a === "lib") { fpw.libOpen = !fpw.libOpen; fpwRender(); return; }
    if (a === "goerr") { const L = []; fpw.U.forEach((q, si) => { for (const v of q.units) if (fpIsApt(v.fn) && v.bad.includes(b.dataset.k)) L.push({ sec: si, k: v.k }); }); if (!L.length) return;
      const i = L.findIndex(q => fpw.unit && q.sec === fpw.unit.sec && q.k === fpw.unit.k), nx = L[(i + 1) % L.length]; if (fpw.sec !== nx.sec) { fpw.sec = nx.sec; fpwOptions(); } fpw.unit = nx; fpw.fac = null; fpwRender(); fpwDraw(); return; }
    if (a === "stab") { fpw.stab = b.dataset.v; fpwRender(); return; }
    if (a === "shuffle") { fpSay("Reshuffling…"); setTimeout(fpwShuffle, 30); return; }
    if (a === "sun") { fpw.sunView = !fpw.sunView; fpwRender(); fpwDraw(); return; }
    if (a === "prob") { fpw.prob = fpw.prob === false; fpwRender(); fpwDraw(); return; }
    if (a === "fit") { fpw.view = null; fpw.autoFit = true; fpwDraw(); return; }
    if (a === "zoomb") { const v = fpwFit([fpw.cur]); if (v) { v.s *= 0.8; fpw.view = v; fpw.autoFit = false; fpwDraw(); } return; }
    if (a === "undo") { fpwUndo(); return; }
    if (a === "deltpl") { fpLib = fpLib.filter(t => t.id !== b.dataset.id); fpPost({ t: "lib", lib: fpLib }); fpwRender(); return; }
    if (!lay || !B) return;
    if (a === "adopt") { if (lay.type !== "copy") return; fpwTrack(); const A = fpAdopt(B, lay); if (A) { fp.lay[fpw.cur] = { ...A.lay, user: true }; fpw.sec = 0; fpw.unit = null; fpw.lines = null; fpwChanged(); fpSay(A.exact ? "The Forma plan as a typical one: step through the options." : `Nearest typical plan (${A.same} of ${A.forma} flats as in Forma). "Forma plan" goes back.`); }
      else { const keep = lay.secs[0]; fpwSetType(fpAutoType(B)); fp.lay[fpw.cur].forma = keep; fpwSave(); fpwRender(); fpSay('No staircase at a facade in the Forma plan: a typical plan made. "Forma plan" goes back.'); } }
    else if (a === "toforma") { if (!lay.forma) return; fpwTrack(); const L2 = { ...lay, type: "copy", n: 1, secs: [lay.forma] }; delete L2.cut; fp.lay[fpw.cur] = L2; for (const k in fpw.pins) if (k.startsWith(fpw.cur + ":")) delete fpw.pins[k]; fpw.sec = 0; fpw.unit = null; fpwChanged(); }
    else if (a === "prev" || a === "next") fpwStep(a === "next" ? 1 : -1);
    else if (a === "n") fpwSetType(lay.type, Math.max(1, +b.dataset.n));
    else if (a === "typical") fpwSetType(fpAutoType(B));
    else if (a === "own" || a === "unown") { const n = fpwFloorNo(), p = lay.secs[fpw.sec]; if (!n) return; fpwTrack();
      if (p.type === "copy") { if (a === "own") { (p.units.fl ||= {})[n] = fpwClone(p.units.t); (p.ffn ||= {})[n] = { ...p.fn }; } else { delete p.units.fl?.[n]; delete p.ffn?.[n]; } }
      else if (a === "own") { const c = fpwClone(p); delete c.own; (p.own ||= {})[n] = c; } else delete p.own?.[n];
      fpw.unit = null; fpwChanged({ options: false }); }
    else if (a === "nf") { fpwTrack(); const p = lay.secs[fpw.sec]; p.nf = Math.max(1, fpFloors(B, p).length + (+b.dataset.d)); fpwChanged({ options: false }); }
    else if (a === "fltoall") { fpwTrack(); const p = lay.secs[fpw.sec]; for (const q of lay.secs) for (const k of ["nf", "gh", "fh"]) { if (p[k] != null) q[k] = p[k]; else delete q[k]; } fpwChanged({ options: false }); }
    else if (a === "free") { fpwTrack(); delete fpw.pins[fpwPinKey()]; for (const k of ["c0", "c1", "ym", "sd", "cxL", "cxR", "dep", "stFix"]) delete lay.secs[fpw.sec][k]; fpwChanged(); }
    else if (a === "savestair") { const p = lay.secs[fpw.sec], name = $("fpw_sname").value.trim() || p.stn; if (!name) { fpSay("Give the staircase type a name first."); $("fpw_sname").focus(); return; }
      const d = fpw.U[fpw.sec].units.meta?.sd || fp.set.stD, it = { kind: "stair", id: "s" + Date.now().toString(36), name, w: fpR(p.xs1 - p.xs0), d: fpR(d) };
      fpLib = [...fpLib.filter(t => !(t.kind === "stair" && t.name === name)), ...(fpLib.some(t => t.kind === "stair") ? [] : FP_STAIRS.filter(t => t.name !== name)), it]; p.stn = name; fpPost({ t: "lib", lib: fpLib }); fpwSave(); fpwRender(); fpSay(`Staircase type "${name}" saved.`); }
    else if (a === "delstair") { const base = fpLib.some(t => t.kind === "stair") ? fpLib : [...fpLib, ...FP_STAIRS]; fpLib = base.filter(t => !(t.kind === "stair" && t.id === b.dataset.id)); fpPost({ t: "lib", lib: fpLib }); fpwRender(); }
    else if (a === "toall") { fpwTrack(); const p = lay.secs[fpw.sec]; lay.secs = lay.secs.map((q, i) => { if (i === fpw.sec) return q; const c = fpwClone(p); fpAutoJoin(c, fpCtx(B, lay, i)); return c; }); fpwChanged(); }
    else if (a === "join") { fpwTrack(); const ids = [...lay.ids, b.dataset.id]; delete fp.lay[fpw.cur]; delete fp.lay[b.dataset.id]; delete fpw.B[b.dataset.id]; fpw.cur = ids.join("|"); fpw.sec = 0; fpw.unit = null; fpw.view = null; fpw.U = []; fpw.opts = []; fpPost({ t: "need", ids, ext: null, first: true }); fpPost({ t: "save", fp }); fpwRender(); fpwDraw(); }
    else if (a === "fnauto" && fpw.unit) { fpwTrack(); const p = fpwP(fpw.unit.sec); delete fpwFnSet(p)[fpw.unit.k]; fpwChanged({ options: false }); }
    else if (a === "unjoin") { fpwTrack(); lay.secs[fpw.sec].mg = []; fpw.unit = null; fpwPin(fpw.sec); fpwChanged(); }
    else if (a === "savetpl") { const name = $("fpw_tname").value.trim(); if (!name) { fpSay("Give the template a name first."); $("fpw_tname").focus(); return; }
      fpLib = [...fpLib.filter(t => t.kind === "stair" || t.name !== name), fpwTplFrom(lay, B, lay.secs[fpw.sec], fpw.U[fpw.sec].cx.S, name)]; fpPost({ t: "lib", lib: fpLib }); fpwRender(); fpSay(`Template "${name}" saved to the PUPA library.`); }
    else if (a === "make" || a === "makeall") { // a building cut into wings is made whole (all its wings), so the old one can go and nothing stands twice
      const sib = k => k.includes("#") && !k.includes("|") ? Object.keys(fp.lay).filter(q => q.split("#")[0] === k.split("#")[0] && q.includes("#") && fpw.B[q] && !fpw.B[q].err) : [k];
      const keys = a === "make" ? [...new Set([fpw.cur, ...sib(fpw.cur)])] : Object.keys(fp.lay).filter(k => fpw.B[k] && !fpw.B[k].err), jobs = keys.map(fpwJob).filter(Boolean); if (!jobs.length) return;
      const miss = Object.keys(FP_FN).filter(k => !fp.map[k]).map(k => FP_FN[k].name); fpw.busy = true; fpwRender(); fpPost({ t: "make", jobs });
      fpSay(`Making ${jobs.reduce((n, j) => n + j.secs.length, 0)} building(s)…` + (miss.length ? ` Not in the project, left without a function: ${miss.join(", ")}.` : "")); setTimeout(() => { if (fpw.busy) { fpw.busy = false; fpwRender(); } }, 240000); }
  });
  box.addEventListener("change", e => { const el = e.target, lay = fpwLay(), B = fpwB();
    if (el.id === "fpw_pick") { if (el.value) fpwOpenId(el.value, true); return; }
    if (el.dataset.set) { const k = el.dataset.set, v = k === "sunDay" ? (/^\d\d-\d\d$/.test(el.value) ? el.value : fp.set.sunDay) : parseFloat(String(el.value).replace(",", ".")); if (k !== "sunDay" && !(v > 0)) return; fp.set[k] = v; fpw.UU = {}; if (k === "snap") { fpPost({ t: "save", fp }); return; }
      if (k === "sunDay") { fpw.B = {}; fpPost({ t: "save", fp }); const c = fpw.cur; fpw.cur = null; if (c) fpwOpenId(c.split("|")[0]); fpwReadAll(); return; } fpwChanged({ all: true }); return; }
    if (el.dataset.mix) { const v = parseFloat(String(el.value).replace(",", ".")); (fp.set.mix ||= {})[el.dataset.mix] = v >= 0 ? v : 0; fpPost({ t: "save", fp }); return; }
    if (el.dataset.map) { if (el.value) fp.map[el.dataset.map] = el.value; else delete fp.map[el.dataset.map]; fpwChanged({ options: false }); return; }
    if (el.dataset.ch === "repl") { fpw.repl = el.checked; return; }
    if (!lay || !B) return;
    if (el.dataset.ch === "fg" || el.dataset.ch === "fgstep") { if (!fpw.fac) return; fpwTrack(); const st = Math.max(0.5, parseFloat(String($("fpw_fgstep").value).replace(",", ".")) || fp.set.bay), on = el.dataset.ch === "fgstep" ? true : el.checked;
      lay.fg = (lay.fg || []).filter(q => !fpwFacSame(q, fpw.fac)); if (on) lay.fg.push({ a: fpw.fac.a, b: fpw.fac.b, step: st }); if (!lay.fg.length) delete lay.fg;
      if (on && lay.type !== "copy" && lay.type !== "row") { let n = 0; lay.secs.forEach((p, i) => { const k = fpw.cur + ":" + i, pin = fpw.pins[k]; if (pin) fpw.pins[k] = pin.st ? { st: pin.st, side: pin.side } : undefined; if (!fpw.pins[k]) delete fpw.pins[k];       // your own walls give way to the new lines; the staircase stays
          const cx = fpCtx(B, lay, i); if (!cx.fgx.length) return; const pn = fpwPinOf(fpw.cur, i, p), O = fpOptions(lay.type, cx, pn ? { ...pn, G: p.G } : null, p); if (O[0]) { lay.secs[i] = fpwClone(O[0].p); n++; } });
        fpw.unit = null; fpwChanged(); fpSay(n ? `${n} section${n > 1 ? "s" : ""} divided along the facade grid. The options follow it too.` : "This facade does not run along the building: its lines are drawn, the options keep the building's grid."); return; }
      fpwChanged(); return; }
    if (el.dataset.ch === "type") fpwSetType(el.value, lay.n);
    else if (el.dataset.ch === "tpl") { const t = fpLib.find(q => q.id === el.value); if (t) fpwTplApply(t); }
    else if (el.dataset.ch === "stair" || el.dataset.ch === "stw" || el.dataset.ch === "std") { const p = lay.secs[fpw.sec], S = fpw.U[fpw.sec].cx.S, num = v => parseFloat(String(v).replace(",", ".")); fpwTrack();
      let w = p.xs1 - p.xs0, d = null; if (el.dataset.ch === "stair") { const t = fpwStairs().find(q => q.id === el.value); if (!t) return; w = t.w; d = t.d; p.stn = t.name; } else if (el.dataset.ch === "stw") { if (!(num(el.value) >= 2)) return; w = num(el.value); delete p.stn; } else { if (!(num(el.value) >= 2)) return; d = num(el.value); delete p.stn; }
      const c = (p.xs0 + p.xs1) / 2; w = Math.min(w, S); p.xs0 = fpR(Math.max(0, Math.min(S - w, c - w / 2))); p.xs1 = fpR(p.xs0 + w); if (d) p.sd = d; p.db = (p.db || []).filter(x => x < p.xs0 - 2.3 || x > p.xs1 + 2.3); fpwPin(fpw.sec); fpwChanged(); }
    else if (el.dataset.ch === "fh" || el.dataset.ch === "gh") { const v = parseFloat(String(el.value).replace(",", ".")); if (!(v >= 2.2)) return; fpwTrack(); lay.secs[fpw.sec][el.dataset.ch] = v; fpwChanged({ options: false }); }
    else if (el.dataset.ch === "fn" && fpw.unit) { fpwTrack(); const p = fpwP(fpw.unit.sec); fpwFnSet(p)[fpw.unit.k] = el.value; fpwChanged({ options: false }); }
  });
}
function fpWindowMain() {
  document.documentElement.classList.add("fpwin");
  const win = document.createElement("div"); win.id = "fp_winbox";
  win.innerHTML = `<div class="fpwhead"><b>Floor plans</b><select id="fpw_pick"></select><span class="fpwstat" id="fpw_stat">Waiting for the panel…</span></div>
    <div class="fpwgrid"><div class="fpwplan"><div id="fpw_bar"><span class="seg small"><button data-lev="t" title="Typical floor: in every building the plan most of its floors have (it can be a different floor in each building)">Typical</button><button data-lev="g" title="Ground floor: entrances on both sides">Ground</button><span class="fpfl" title="Floor by floor: every building's plan on that floor"><button data-fl="-1">−</button><b id="fpw_flno">Floor</b><button data-fl="1">+</button></span><button data-lev="r" title="Roof">Roof</button></span>
      <span class="seg small"><button data-tool="sel" title="Click a building or a section to open its menu, a unit to see and change it. Drag any wall from point to point: between flats (Shift: the wall opposite too), a flat's wall to the corridor, the staircase's walls, the corridor's ends (purple), section lines and building ends (orange). Drag a grid axis outside the building: every wall on it moves along. Drag the corridor to move it. Double-click a wall: it goes (or returns to its own place)">Select</button><button data-tool="split" title="Split building: click in the chosen building, it is cut into one more section there (a new staircase). Double-click an orange section line: joined again">Split building</button><button data-tool="lines" title="Lines: the walls as lines. Click two points to draw a wall (any direction, it catches corners, walls and the grid step). Click a wall to select it; drag it, or drag its ends; Delete takes it away. The rooms are what the walls enclose. A plan made from options becomes a free plan first">Lines</button><button data-tool="join" title="Click a unit, then its neighbour: they become one">Join</button><button data-tool="kom" title="Commerce: click units to make them Komercija (click again: back to a flat). On the floor that is shown">Commerce</button></span>
      <button class="btn fpsunb primary" data-act="prob" id="fpw_probb" title="Highlight flats that do not meet the rules (sun, facade, depth, size, door)">Problems</button><button class="btn fpsunb" data-act="sun" id="fpw_sunb" title="Sun view: flats and facades coloured by hours of sun">Sun</button><button class="icon" data-act="undo" title="Undo (Ctrl+Z)">↶</button><button class="icon" data-act="fit" title="Whole site">⤢</button><button class="icon" data-act="zoomb" title="Zoom to the chosen building">◎</button>
      <label class="fpsnap" title="Walls move in steps of this size (the structural grid still catches them when very near)">Snap <input type="number" id="fpw_snap" data-set="snap" min="0.05" step="0.05" value="0.5"> m</label></div><div class="fpwcvw"><div id="fpw_err"></div><canvas id="fpw_cv"></canvas></div></div><div class="fpwside" id="fpw_side"></div></div>`;
  document.body.appendChild(win);
  fpChan(); fpwWirePlan(); fpwWireSide(); fpwRender(); fpwDraw();
  fpPost({ t: "hello" }); setInterval(() => fpPost({ t: "alive" }), 1200); setTimeout(() => { if (!fpw.ready) fpPost({ t: "hello" }); }, 1500);
  if (FP_DEV) window.__fpw = { fpw, get fp() { return fp; }, fpwGeo, fpwHandles, fpwJob, fpwAddLine, fpwHit, fpwCopyMoveUnit, fpwFaces, fpwWallsOf, fpwLines, scr: (x, y) => { const g = fpwGeo(), B = fpwB(); return g && B ? g.M(B)(x, y) : null; }, fpwKeys, fpwFacLines, fpwThinN, fpCor, fpAdopt, fpSame, fpNewLayout, fpFirstLayout, fpOptions, fpSecUnits, fpCtx, fpGeom, fpTrace, fpGrids, get lib() { return fpLib; } };
}

if (FP_WIN) { fpWindowMain(); await new Promise(() => {}); }
    const head = el.closest(".grp")?.querySelector(":scope > .ghd > b");
    if (head) head.after(b); else el.before(b);
  });
  // settings buttons in card headings: open the card's settings
  document.querySelectorAll(".ghd [data-set]").forEach(b => {
    b.innerHTML = GEAR;
    b.onclick = () => { const d = $(b.dataset.set); d.classList.toggle("hidden"); b.classList.toggle("act", !d.classList.contains("hidden")); };
const WIN_GAP = 0.5;                                  // windows in one section at least this far apart
    if (done >= 20 && !busy && /^Reading floor plans/.test($("status").textContent)) status("");   // asked for by a tool, not by a redraw: nothing follows to replace the line
  $("ct_mode").title = $("ct_modeSub").textContent = C.mode === "own" ? "Every building is cut at its own floor of that number, also with different floor heights" : "One level for all: + goes to the next floor level found in any building; a building with tall floors stays on its floor";
  document.querySelectorAll("#ct_gMode button").forEach(b => b.classList.toggle("on", (b.dataset.g === "1") === !!C.groundOn));
  $("ct_gBox").classList.toggle("hidden", !C.groundOn);
  if (document.activeElement !== $("ct_ground")) $("ct_ground").value = C.ground;
  const au = cutAuto == null ? "" : (Math.round(cutAuto * 10) / 10).toString().replace(".", ",") + " m";
  $("ct_gSub").parentElement.parentElement.title = $("ct_gSub").textContent = C.groundOn ? `Floor 1 starts here. Height in Forma's model${au ? "; lowest proposal building is at " + au : ""}` : `Auto: the lowest proposal building${au ? ", at " + au : ""}`;
  document.querySelectorAll("#ct_wall button").forEach(b => b.classList.toggle("on", (b.dataset.w === "1") === !!C.wallFn));
  $("ct_colBox").classList.toggle("hidden", !!C.wallFn);
  document.querySelectorAll(".ct-dep").forEach(r => r.classList.toggle("hidden", !C.on));
}

// ---------- distance between buildings ----------
  $("ds_col").title = $("ds_colLbl").textContent = D.grad ? "Colour at the near limit" : "Colour";
  if (PLAN_VIEW || pidBusy) return;
  keys.forEach(k => pending.add(k));
  clearTimeout(timer);
  timer = setTimeout(flush, 150);
}
let stale = false;        // the model changed while "Update after edits" was off
let sigsFailed = false;
async function flush() {
  if (pidBusy) return;                                           // another design option is being loaded
  try { dmAfterWipe(); } catch {}                               // dimensions too
  try { smModelChanged(); } catch (e) { console.warn("site metrics", e); }
  try { dmModelChanged().catch(e => console.warn("dimensions", e)); } catch (e) { console.warn("dimensions", e); }   // points follow the elements they snapped to    // terraces, trees and the plan follow the buildings
  try { fpModelChanged(); } catch (e) { console.warn("floor plans", e); }
  if (pidBusy || proposalChanged(e?.rootUrn)) return;            // another design option: nothing is redrawn, the panel loads again
  proposalCheck();                                               // a switch also comes as a model change without the option's id
  if (p === "metrics") p = "analysis";     // Metrics is part of Analysis since 13 Dec
  state.page = p; statusPage(p);
  document.querySelectorAll("#mainSeg button").forEach(b => b.classList.toggle("on", b.dataset.page === p));
  $("page-graphics").classList.toggle("hidden", p !== "graphics");
  $("page-metrics").classList.toggle("hidden", p !== "analysis");
  $("page-tools").classList.toggle("hidden", p !== "tools");
  if (p === "tools") try { renderCs(); renderTp(); tpPlanDraw(); } catch {}                // the plan needs the card's width
  $("page-gis").classList.toggle("hidden", p !== "gis");
  if (p === "gis") { try { gisPageShown(); } catch {} }
  $("page-analysis").classList.toggle("hidden", p !== "analysis");
  $("page-land").classList.toggle("hidden", p !== "land");
  if (p === "land") { try { renderLand(); if (ldPlanSeen() && !ldScene) { ldSceneLoad(); ldPvDraw(); } } catch {} }      // before the landscape code has started: it draws itself then
  saveState();
}
document.querySelectorAll("#mainSeg button").forEach(b => b.onclick = () => showPage(b.dataset.page));
// ---- topic switches in the tabs: Graphics, Analysis, Tools, GIS, Landscape on / off at once (13 Dec) ----
const TOPIC_K = "pupa-topics-v1";
let topicMem = {}; try { topicMem = JSON.parse(localStorage.getItem(TOPIC_K) || "{}"); } catch {}
const topicSave = () => { try { localStorage.setItem(TOPIC_K, JSON.stringify(topicMem)); } catch {} };
const topicFlip = (id, v) => { const el = $(id); if (!el || el.checked === v) return; el.checked = v; el.dispatchEvent(new Event("change", { bubbles: true })); };
const TOPIC_AN = ["ab_on", "ds_on", "ct_on"];
const TOPICS = {
  graphics: { get: () => !!$("g_on")?.checked, set: v => topicFlip("g_on", v), tip: "Graphics style on / off" },
  analysis: {
    get: () => TOPIC_AN.some(id => $(id)?.checked),
    set: v => {
      if (!v) { topicMem.an = TOPIC_AN.filter(id => $(id)?.checked); TOPIC_AN.forEach(id => topicFlip(id, false)); }
      else { const ids = topicMem.an?.length ? topicMem.an : ["ab_on"]; ids.forEach(id => topicFlip(id, true)); }
    }, tip: "All analyses on / off (on brings back the ones that were on)" },
  tools: {
    get: () => !topicMem.toolsOff,
    set: v => {
      if (!v) { topicMem.dm = $("dm_on") ? $("dm_on").checked : true; topicFlip("dm_on", false); }
      else topicFlip("dm_on", topicMem.dm !== false);
      topicMem.toolsOff = !v; try { csSetOff(!v); } catch {}
    }, tip: "Dimensions and building constraints shown / hidden in the view" },
  gis: { get: () => !!$("gis_on")?.checked, set: v => topicFlip("gis_on", v), tip: "All GIS layers on / off" },
  land: { get: () => !!$("ld_on")?.checked, set: v => topicFlip("ld_on", v), tip: "All landscape on / off" },
};
function topicDots() { document.querySelectorAll("#mainSeg .tsw").forEach(d => { let on = false; try { on = TOPICS[d.dataset.t].get(); } catch {} d.classList.toggle("on", on); }); }
document.querySelectorAll("#mainSeg .tsw").forEach(d => {
  d.title = TOPICS[d.dataset.t].tip;
  d.onclick = e => { e.stopPropagation(); const t = TOPICS[d.dataset.t]; let on = false; try { on = t.get(); } catch {} try { t.set(!on); } catch (err) { console.warn(err); } topicSave(); topicDots(); };
});
document.addEventListener("change", () => setTimeout(topicDots, 0));
setInterval(topicDots, 1000);
setTimeout(() => { if (topicMem.toolsOff) try { csSetOff(true); } catch {} topicDots(); }, 0);


// settings: one set per project, the same in every design option (KEY_OWN); KEY holds the last used ones, which a new project
// starts from. lKey(KEY): the per-option copy of 13 Dec 15:00 to 17:00, read once when the project has none yet
const KEY = "pupa-forma-v3", KEY_OWN = sKey(KEY);
function saveState() { if (PLAN_VIEW || pidBusy) return; try { ldVegChanged(); } catch {} const j = JSON.stringify(state); localPut(KEY_OWN, j); localPut(KEY, j); }
function loadState() {
  try {
    const s = JSON.parse(localGet(KEY_OWN) || (PID && localGet(lKey(KEY))) || localGet(KEY) || "null");
if (!/[?&]view=constraint/.test(location.search)) Forma.selection.subscribe(({ paths }) => { selPaths = paths || []; schedule("sel"); }).catch(console.warn);
const GIS_STATE_KEY = () => sKey("pupa-gis-v1");   // My layers of this project (the same in every design option), in this browser
const GIS_SRC_KEY = "pupa-gis-sources-v1";      // added web sources (whole studio, or this project)
const GIS_FILES_KEY = "pupa-gis-files-v1";      // list of uploaded files (this project)
const GIS_FILE_KEY = id => "pupa-gis-file-" + id;
const GIS_PRESET_KEY = "pupa-gis-presets-v1";   // saved views (this project, or whole studio)
const GIS_TEX_KEY = "pupa-gis-tex:" + Forma.getProjectId();   // names of the textures on the terrain, to clean up after a reload (per project: another project open in another tab keeps its own list)
  gisPSaveTimer = setTimeout(gisFlushSave, 2000);
}
async function gisFlushSave() {                        // the project copy, now (also before the panel loads again for another design option)
  if (!gisPSaveTimer) return; clearTimeout(gisPSaveTimer); gisPSaveTimer = null;
  try { if (await Forma.getCanEdit()) await Forma.extensions.storage.setObject({ key: GIS_PSTATE_KEY, data: JSON.stringify(gis) }); } catch (e) { gisLog("save-project", String(e?.message || e)); }
const GIS_CRS_NAME = { "EPSG:4326": "WGS84", "EPSG:3346": "LKS94", "LKS94:XY": "LKS94 (X north)", local: "project local", project: "the project's system" };
const crsDef = c => c === "EPSG:3346" ? LKS94 : c === "EPSG:4326" ? "WGS84" : c;
// a function from coordinates in `crs` to local metres (project reference point = 0, 0)
async function gisToLocal(crs, prj) {
  const [rx, ry] = prj.ref;
  if (crs === "LKS94:XY") { const f = await gisToLocal("EPSG:3346", prj); return p => f([p[1], p[0]]); }
  if (all(([x, y]) => y > 100000 && y < 900000 && x > 5700000 && x < 6500000)) return "LKS94:XY";   // LKS94 with X = north (surveyors' order)
    gisTex.set(id, { name, sig, z, areaSig: area.sig, canvas: c, area }); gisTexSave(); shown++;   // canvas and area kept for the terrain pads plan
  else if (ext === "gpkg") { const g = await gisGpkg(file); layers.push(...g.layers); crs = g.crs; }
// ---------- GeoPackage (.gpkg): an SQLite file, read with sql.js (WebAssembly). Every feature table becomes a layer, with its columns as data.
// Geometries: GeoPackage header + WKB (2D, Z, M, ZM). Coordinates: the table's srs; LKS94 and WGS84 are kept, any other system with an
// EPSG code or a WKT definition is turned into LKS94 (proj4). Checked on a test file only; not tested with a real project file.
let gisSqlP = null;
function gisSqlJs() {
  const V = "1.13.0", base = `https://cdn.jsdelivr.net/npm/sql.js@${V}/dist/`;
  return gisSqlP ||= new Promise((res, rej) => {
    if (window.initSqlJs) return res(window.initSqlJs({ locateFile: f => base + f }));
    const sc = document.createElement("script"); sc.src = base + "sql-wasm.js";
    sc.onload = () => window.initSqlJs({ locateFile: f => base + f }).then(res, rej);
    sc.onerror = () => { gisSqlP = null; rej(new Error("the GeoPackage reader (sql.js) could not be loaded")); };
    document.head.appendChild(sc);
  });
}
function gisWkb(bytes, off = 0) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength); let o = off;
  const read = () => {
    const le = dv.getUint8(o) === 1; let t = dv.getUint32(o + 1, le); o += 5;
    let z = !!(t & 0x80000000), m = !!(t & 0x40000000); if (t & 0x20000000) o += 4; t &= 0x0fffffff;
    if (t >= 3000) { z = m = true; t -= 3000; } else if (t >= 2000) { m = true; t -= 2000; } else if (t >= 1000) { z = true; t -= 1000; }
    const dim = 2 + z + m, pt = () => { const q = [dv.getFloat64(o, le), dv.getFloat64(o + 8, le)]; o += 8 * dim; return q; };
    const pts = () => { const n = dv.getUint32(o, le); o += 4; const a = []; for (let i = 0; i < n; i++) a.push(pt()); return a; };
    const many = () => { const n = dv.getUint32(o, le); o += 4; const a = []; for (let i = 0; i < n; i++) a.push(read()); return a; };
    if (t === 1) { const q = pt(); return isNaN(q[0]) ? null : { type: "Point", coordinates: q }; }
    if (t === 2) return { type: "LineString", coordinates: pts() };
    if (t === 3) { const n = dv.getUint32(o, le); o += 4; const r = []; for (let i = 0; i < n; i++) r.push(pts()); return { type: "Polygon", coordinates: r }; }
    if (t === 4) return { type: "MultiPoint", coordinates: many().filter(Boolean).map(g => g.coordinates) };
    if (t === 5) return { type: "MultiLineString", coordinates: many().map(g => g.coordinates) };
    if (t === 6) return { type: "MultiPolygon", coordinates: many().map(g => g.coordinates) };
    if (t === 7) return { type: "GeometryCollection", geometries: many().filter(Boolean) };
    throw new Error("geometry type " + t + " not supported");
  };
  return read();
}
function gisGpkgGeom(b) {
  if (!b || b.length < 8 || b[0] !== 0x47 || b[1] !== 0x50) return null;              // "GP"
  const flags = b[3], env = [0, 32, 48, 48, 64][(flags >> 1) & 7] ?? 0;
  if (flags & 0x10) return null;                                                       // empty geometry
  return gisWkb(b, 8 + env);
}
async function gisGpkg(file) {
  const SQL = await gisSqlJs(), db = new SQL.Database(new Uint8Array(await file.arrayBuffer()));
  try {
    const rows = sql => { const r = db.exec(sql)[0]; return r ? r.values.map(v => Object.fromEntries(r.columns.map((c, i) => [c, v[i]]))) : []; };
    const cols = rows("SELECT c.table_name AS t, c.column_name AS g, c.srs_id AS srs, COALESCE(n.identifier, c.table_name) AS name FROM gpkg_geometry_columns c LEFT JOIN gpkg_contents n ON n.table_name = c.table_name");
    if (!cols.length) throw new Error("no feature tables in this GeoPackage");
    const srs = Object.fromEntries(rows("SELECT * FROM gpkg_spatial_ref_sys").map(r => [r.srs_id, r]));
    const proj4 = await gisLib("proj4"), layers = [], used = new Set();
    for (const c of cols) {
      const sr = srs[c.srs], code = sr && /epsg/i.test(sr.organization || "") ? +sr.organization_coordsys_id : null;
      let crs = code === 3346 ? "EPSG:3346" : code === 4326 ? "EPSG:4326" : null, tr = null;
      if (!crs && sr && (code || (sr.definition && sr.definition !== "undefined"))) {
        try { const t = proj4(sr.definition && sr.definition !== "undefined" ? sr.definition : "EPSG:" + code, LKS94); tr = q => t.forward([q[0], q[1]]); crs = "EPSG:3346"; }
        catch { crs = null; }                                                          // unknown system: found from the numbers below
      }
      const fs = [], stmt = db.prepare(`SELECT * FROM "${String(c.t).replace(/"/g, '""')}"`);
      while (stmt.step()) {
        const r = stmt.getAsObject(); let g = null;
        try { g = gisGpkgGeom(r[c.g]); } catch {}
        if (!g) continue;
        const props = {}; for (const k in r) if (k !== c.g && !(r[k] instanceof Uint8Array)) props[k] = r[k];
        fs.push({ type: "Feature", properties: props, geometry: g });
      }
      stmt.free();
      let feats = gjToFeats({ type: "FeatureCollection", features: fs }, [], undefined, pickAll);
      if (tr) feats = mapFeats(feats, tr);
      if (!feats.length) continue;
      used.add(crs || gisDetectCrs(featPts(feats)));
      const g = ["A", "L", "P"].map(x => [x, feats.filter(f => f.g === x).length]).sort((a, b) => b[1] - a[1])[0][0];
      layers.push({ name: c.name, feats, g, crs });
    }
    if (!layers.length) throw new Error("no shapes found in the GeoPackage");
    // one system for the file: LKS94 when the tables differ (WGS84 tables are turned into LKS94)
    let crs = used.size === 1 ? [...used][0] : "EPSG:3346";
    if (used.size > 1) for (const l of layers) if (l.crs === "EPSG:4326") { const t = proj4("WGS84", LKS94); l.feats = mapFeats(l.feats, q => t.forward([q[0], q[1]])); }
    return { crs, layers };
  } finally { db.close(); }
}
  gisLog("upload-start", { name: file.name, size: file.size });
  const t0 = Date.now(), r = await gisReadFile(file), id = "f" + Date.now().toString(36);
  const meta = { id, name: r.name, crs: r.crs, layers: r.layers.map((l, i) => ({ id: "l" + i, name: l.name, g: l.g, n: l.feats.length })) };
  const data = { layers: Object.fromEntries(r.layers.map((l, i) => ["l" + i, gisRound(l.feats, r.crs)])) };
  gisLog("upload-read", { name: file.name, crs: r.crs, layers: meta.layers.map(l => [l.name, l.g, l.n]), ms: Date.now() - t0 });
  gisFileData.set(id, data);
  gisFiles.push(meta);
  // shown at once, like any other map: in the catalogue and on top of My layers
  delete gisSvc[id]; await gisLoadSvc(id);
  gis.my.unshift({ id: gisNewId(), t: "map", s: id, on: true, op: 1 });
  const crsName = GIS_CRS_NAME[r.crs] || r.crs, n = meta.layers.reduce((s, l) => s + l.n, 0);
  status(`GIS: ${file.name}: ${n} shapes in ${meta.layers.length} layer${meta.layers.length === 1 ? "" : "s"}, coordinates read as ${crsName}. Saving in the project…`);
  renderGis(); gisSchedule();
  // kept in the project (Forma extension storage), in the background
  try {
    if (!(await Forma.getCanEdit())) throw new Error("no edit access");
    const text = JSON.stringify(data);
    await ask(Forma.extensions.storage.setObject({ key: GIS_FILE_KEY(id), data: text }), 120000);
    await ask(Forma.extensions.storage.setObject({ key: GIS_FILES_KEY, data: JSON.stringify(gisFiles) }), 30000);
    gisLog("upload-saved", { id, bytes: text.length });
    status(`GIS: ${file.name}: ${n} shapes in ${meta.layers.length} layer${meta.layers.length === 1 ? "" : "s"}, coordinates read as ${crsName}, saved in the project.`);
  } catch (e) {
    meta.temp = true; renderGis(); gisLog("upload-save-error", { id, error: String(e?.message || e) });
    status(`GIS: ${file.name} is shown, but not saved in the project (${e?.message || e}): it is gone after a reload.`);
  }
}
async function gisUploadAll(files) {
  for (const f of files) { try { await gisUpload(f); } catch (e) { gisLog("upload-error", { name: f.name, error: String(e?.message || e) }); status(`GIS: ${f.name}: ${e.message}`); } }
function GIS_INFO_K() { return lKey("pupa-gis-info"); }       // per project and design option: the window shows only its own panel's answer
function GIS_AGAIN_K() { return lKey("pupa-gis-info-again"); }
        (isFile ? `<select data-act="crs" data-s="${esc(s.id)}" title="Coordinates in the file">${[["", "Auto: " + (GIS_CRS_NAME[s.crs] || s.crs)], ["EPSG:3346", "LKS94"], ["LKS94:XY", "LKS94, X north"], ["EPSG:4326", "WGS84"], ["project", "Project system"], ["local", "Project local"]].map(([v, n]) => `<option value="${v}" ${(st.crs || "") === v ? "selected" : ""}>${n}</option>`).join("")}</select>` : "") +
// the lists of the sources in My layers (names of their sublayers) are asked from their servers when the GIS page is first
// opened; what is drawn on the terrain asks for its own source when drawn
let gisSvcAll = false;
function gisPageShown() { if (gisSvcAll) return; gisSvcAll = true; for (const sid of new Set(gisAllItems().map(itemSrc).filter(Boolean))) gisLoadSvc(sid); }
async function gisInit() {
  let from = "browser";
  // the project's layers, the same in every design option: this browser's copy, else the Forma project's, else the last used.
  // 13 Dec 15:00 to 17:00 they were kept per design option: that copy (of the option opened first) is taken back once.
  const backFlag = sKey("pupa-back:gis");
  if (PID && !localGet(backFlag)) { localPut(backFlag, "1"); const own = localGet(lKey("pupa-gis-v1")) || await storeGet(pKey(GIS_PSTATE_KEY)); if (own && gisLoadState(own)) { from = "design option copy"; gisSave(); } }
  if (from === "browser" && !gisLoadState()) {
    const pr = await storeGet(GIS_PSTATE_KEY);
    if (pr && gisLoadState(pr)) from = "project";
    else { const last = localGet(GIS_LAST_KEY); from = last && gisLoadState(last) ? "last used" : "none"; }
    if (from !== "none") localPut(GIS_STATE_KEY(), JSON.stringify(gis));
  }
  beforeSwitch.push(gisFlushSave);
  // the file field sits inside the Upload button (a label), so a real click opens the file chooser (no script click, which an embedded
  // page may not be allowed to do); files can also be dropped anywhere on the GIS page
  $("gis_file").onchange = async () => { const fs = [...$("gis_file").files]; $("gis_file").value = ""; if (fs.length) await gisUploadAll(fs); };
  const pg = $("page-gis");
  pg.addEventListener("dragover", e => { if ([...(e.dataTransfer?.types || [])].includes("Files")) { e.preventDefault(); pg.classList.add("gdrop"); } });
  pg.addEventListener("dragleave", e => { if (e.target === pg) pg.classList.remove("gdrop"); });
  pg.addEventListener("drop", e => { if (!e.dataTransfer?.files?.length) return; e.preventDefault(); pg.classList.remove("gdrop"); gisUploadAll([...e.dataTransfer.files]); });
  try { const left = JSON.parse(localStorage.getItem(GIS_TEX_KEY) || "[]"); await Promise.all(left.map(n => Forma.terrain.groundTexture.remove({ name: n }).catch(() => {}))); localStorage.removeItem(GIS_TEX_KEY); } catch {}   // all at once
  try { const r = await Forma.extensions.storage.getTextObject({ key: GIS_SRC_KEY, authcontext: await storageCtx("studio") }); gisAdded = r?.data ? JSON.parse(r.data) : []; } catch { gisAdded = []; }
  try { const r = await Forma.extensions.storage.getTextObject({ key: GIS_FILES_KEY }); gisFiles = r?.data ? JSON.parse(r.data) : []; } catch { gisFiles = []; }
  await gisLoadViews();
  if (!$("page-gis").classList.contains("hidden")) gisPageShown();
  renderGis();
  if (!gis.off && gisVisible().length) gisSchedule();
}


// =====================================================================
// Landscape (Landscape page): courtyards, plazas, streets and parking drawn in Forma, with entourage
// =====================================================================
// Shapes and lines are drawn with Forma's own drawing tools (Forma.designTool). From them the panel makes:
//  - the ground: one picture per item draped on the terrain (Forma.terrain.groundTexture), like the GIS layers;
//  - the entourage: trees, people, cyclists and cars as simple meshes (Forma.render.addMesh), one set per item.
// Everything is regenerated when a shape, a setting, a street profile or a building changes.
// The items are kept in the project (Forma extension storage), so the team sees the same landscape.
const LD_KEY = "pupa-landscape-v1";                       // project storage: items and street profiles
// each design option has its own landscape: the keys carry the proposal's id (PID, template). LD_PKEY_OLD: the key used on
// 11 to 13 December (with a colon), still read
const ldPid = PID;
const LD_PKEY = () => pKey(LD_KEY), LD_PKEY_OLD = () => ldPid ? LD_KEY + ":" + ldPid : LD_KEY;
const LD_LOCAL = () => lKey(LD_KEY);
const LD_TEX_KEY = "pupa-land-tex:" + Forma.getProjectId();                       // texture names on the terrain, to clean up after a reload
const LD_Z = 500;                                         // ground pictures lie over the GIS layers
const LD_KINDS = { courtyard: "Courtyard", plaza: "Plaza", street: "Street", parking: "Parking" };
const LD_COL = { lawn: "#b7c995", meadow: "#cdd4a2", planting: "#98a77a", paving: "#dddbd4", joint: "#cfccc3", terrace: "#d8c4a1", path: "#e7e2d6",
  edge: "#a9a396", water: "#a6c9db", asphalt: "#bdbdbd", mark: "#ffffff", island: "#a9b98a", kerb: "#77736b" };
// street profile fields (left to right); w = width in metres, kerb = kerb height in metres
const LD_FT = {
  pavement:  { n: "Pavement",       col: "#d9d7d0", kerb: 0.12 },
  planting:  { n: "Planting",       col: "#9fac80", kerb: 0.12 },
  furniture: { n: "Furniture zone", col: "#cbc6b8", kerb: 0.12 },
  parking:   { n: "Parking",        col: "#c6c6c6", kerb: 0 },
  safety:    { n: "Safety zone",    col: "#d0d0cc", kerb: 0 },
  traffic:   { n: "Traffic lanes",  col: "#b3b3b3", kerb: 0 },
  bike:      { n: "Bike lane",      col: "#c1c7d4", kerb: 0 },
  setback:   { n: "Plot setback",   col: "#eeeee8", kerb: 0.12 },
};
const ldTree = (on, sp = 8, h = 8, d = 5) => ({ on, rows: 1, sp, h, d });
const LD_PROFILES = () => [
  { id: "p1", name: "Main street 20.3 m", centre: "road", fields: [
    { t: "pavement", w: 2.5, kerb: 0.12 }, { t: "parking", w: 2, kerb: 0, tree: ldTree(true, 12, 8, 5) }, { t: "safety", w: 0.4, kerb: 0 },
    { t: "traffic", w: 6.3, kerb: 0, lanes: 2 }, { t: "bike", w: 3, kerb: 0 }, { t: "planting", w: 3.1, kerb: 0.12, tree: ldTree(true, 8, 9, 6) }, { t: "pavement", w: 3, kerb: 0.12 }] },
  { id: "p2", name: "Local street 12 m", centre: "road", fields: [
    { t: "pavement", w: 2, kerb: 0.12 }, { t: "planting", w: 1.5, kerb: 0.12, tree: ldTree(true, 10, 7, 4) }, { t: "traffic", w: 5.5, kerb: 0, lanes: 2 },
    { t: "parking", w: 2, kerb: 0 }, { t: "pavement", w: 1, kerb: 0.12 }] },
  { id: "p3", name: "Shared street 8 m", centre: "road", fields: [
    { t: "pavement", w: 1.5, kerb: 0.06 }, { t: "traffic", w: 5, kerb: 0, lanes: 1 }, { t: "pavement", w: 1.5, kerb: 0.06 }] },
];
const LD_ENT = () => ({ trees: true, people: true, bikes: true, cars: true, benches: true, groups: true, sp: 8, h: 9, d: 6, ppl: 1, occ: 0.6 });

let land = { on: true, items: [], profiles: LD_PROFILES(), style: "colour" };
let ldOpen = null, ldMore = null, ldProf = null, ldField = 0, ldTool = false, ldSure = null;
const ldDrawn = new Map();          // item id -> { tex, texSig, z, mesh: [ids], meshSig }
let ldBld = null, ldBldRev = 0;     // building footprints (horizontal faces seen from above), read when needed
const ldZc = new Map();             // terrain height per 1 m cell
let ldBusy = false, ldAgain = false, ldTimer = null, ldSaveTimer = null;

const ldUid = () => Math.random().toString(36).slice(2, 9);
const ldIt = id => land.items.find(i => i.id === id);
const ldPf = id => land.profiles.find(p => p.id === id) || land.profiles[0];
const ldR = v => Math.round(v * 100) / 100;
const ldFmt = v => (Math.round(v * 10) / 10).toLocaleString("en-GB") + " m";
const ldSeed = s => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; };
// a number 0..1 that is always the same for the same inputs (so trees and people keep their places between redraws)
const ldH = (a, b, c = 0) => { let h = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263) ^ Math.imul(c | 0, 1442695041); h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16; return (h >>> 0) / 4294967296; };
const ldPick = (arr, r) => arr[Math.min(arr.length - 1, Math.floor(r * arr.length))];

// ---------- plane geometry (points are [x, y] in the project's local metres) ----------
function ldInPoly(x, y, P) {
  let c = false;
  for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
    const [xi, yi] = P[i], [xj, yj] = P[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c;
  }
  return c;
}
function ldSegD(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy;
  let t = L ? ((px - ax) * dx + (py - ay) * dy) / L : 0; t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - ax - t * dx, py - ay - t * dy);
}
function ldLineD(x, y, P, closed) {             // distance to a polyline (or a ring)
  let d = Infinity; const n = P.length;
  for (let i = 0; i + (closed ? 0 : 1) < n; i++) { const a = P[i], b = P[(i + 1) % n]; d = Math.min(d, ldSegD(x, y, a[0], a[1], b[0], b[1])); }
  return d;
}
const ldLen = P => { let s = 0; for (let i = 1; i < P.length; i++) s += Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]); return s; };
function ldBB(lists, pad = 0) {
  const b = [Infinity, Infinity, -Infinity, -Infinity];
  for (const P of lists) for (const p of P) { b[0] = Math.min(b[0], p[0]); b[1] = Math.min(b[1], p[1]); b[2] = Math.max(b[2], p[0]); b[3] = Math.max(b[3], p[1]); }
  return [b[0] - pad, b[1] - pad, b[2] + pad, b[3] + pad];
}
// a line moved sideways by o metres (left of the direction of drawing is positive), with mitred corners.
// i0..i1: the part of the line wanted; corners use the whole line, so parts with different profiles meet cleanly
function ldOffset(P, o, i0 = 0, i1 = P.length - 1) {
  const out = [], n = P.length;
  const nrm = (a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) || 1; return [-dy / L, dx / L]; };
  for (let k = i0; k <= i1; k++) {
    let m;
    if (k === 0) m = nrm(P[0], P[1]);
    else if (k === n - 1) m = nrm(P[n - 2], P[n - 1]);
    else {
      const a = nrm(P[k - 1], P[k]), b = nrm(P[k], P[k + 1]);
      let mx = a[0] + b[0], my = a[1] + b[1]; const L = Math.hypot(mx, my) || 1; mx /= L; my /= L;
      const s = 1 / Math.max(0.35, mx * a[0] + my * a[1]); m = [mx * s, my * s];
    }
    out.push([P[k][0] + m[0] * o, P[k][1] + m[1] * o]);
  }
  return out;
}
// points along a polyline every `step` metres, starting at `start`: fn(x, y, dirX, dirY, s)
function ldAlong(P, step, start, fn) {
  let s0 = 0, next = start;
  for (let i = 1; i < P.length; i++) {
    const a = P[i - 1], b = P[i], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (!L) continue;
    const dx = (b[0] - a[0]) / L, dy = (b[1] - a[1]) / L;
    while (next <= s0 + L) { const t = next - s0; fn(a[0] + dx * t, a[1] + dy * t, dx, dy, next); next += step; }
    s0 += L;
  }
}
// points on a loose grid fixed to the project (jittered per cell), so they stay put when a shape changes
function ldGrid(bb, step, seed, fn, jit = 0.5) {
  while (((bb[2] - bb[0]) / step) * ((bb[3] - bb[1]) / step) > 160000) step *= 1.5;
  for (let i = Math.floor(bb[0] / step); i <= Math.ceil(bb[2] / step); i++)
    for (let j = Math.floor(bb[1] / step); j <= Math.ceil(bb[3] / step); j++) {
      const x = (i + 0.5 + (ldH(i, j, seed) - 0.5) * jit) * step, y = (j + 0.5 + (ldH(j, i, seed + 7) - 0.5) * jit) * step;
      if (x >= bb[0] && x <= bb[2] && y >= bb[1] && y <= bb[3]) fn(x, y, ldH(i, j, seed + 13), ldH(i, j, seed + 29));
    }
}
const ld2 = P => (P || []).map(p => [p[0], p[1]]);

// ---------- buildings: footprints seen from above, and their faces at the ground ----------
// B = { path, opt (a proposal building), t (horizontal triangles, x y only), b (box), fac: [{ a, b, n, len }] (faces at the ground, n = outward) }
function ldFoot(t) {
  const xy = [], bot = [], b = [Infinity, Infinity, -Infinity, -Infinity];
  let zmin = Infinity; for (let i = 2; i < t.length; i += 3) if (t[i] < zmin) zmin = t[i];
  for (let i = 0; i + 8 < t.length; i += 9) {
    const ux = t[i + 3] - t[i], uy = t[i + 4] - t[i + 1], uz = t[i + 5] - t[i + 2], vx = t[i + 6] - t[i], vy = t[i + 7] - t[i + 1], vz = t[i + 8] - t[i + 2];
    const nz = ux * vy - uy * vx, L = Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, nz);
    if (!L || Math.abs(nz) / L < 0.3) continue;                    // walls: not needed for the outline seen from above
    for (let k = 0; k < 9; k += 3) { const x = t[i + k], y = t[i + k + 1]; xy.push(x, y); if (x < b[0]) b[0] = x; if (y < b[1]) b[1] = y; if (x > b[2]) b[2] = x; if (y > b[3]) b[3] = y; }
    if (t[i + 2] < zmin + 0.3 && t[i + 5] < zmin + 0.3 && t[i + 8] < zmin + 0.3) bot.push(t[i], t[i + 1], t[i + 3], t[i + 4], t[i + 6], t[i + 7]);
  }
  if (!xy.length) return null;
  let zmax = -Infinity; for (let i = 2; i < t.length; i += 3) if (t[i] > zmax) zmax = t[i];
  let area = 0; for (let i = 0; i < bot.length; i += 6) area += Math.abs((bot[i + 2] - bot[i]) * (bot[i + 5] - bot[i + 1]) - (bot[i + 4] - bot[i]) * (bot[i + 3] - bot[i + 1])) / 2;
  return { t: new Float32Array(xy), b, fac: ldFacades(bot), h: zmax - zmin, area };   // h: height, area: footprint (m2)
}
// the outline of the floor at the ground: edges used by one ground triangle only, joined where they run straight on
function ldFacades(bot) {
  const key = (x, y) => Math.round(x * 50) + "," + Math.round(y * 50), cnt = new Map(), E = [];
  for (let i = 0; i < bot.length; i += 6) for (let k = 0; k < 3; k++) {
    const ax = bot[i + k * 2], ay = bot[i + k * 2 + 1], bx = bot[i + ((k + 1) % 3) * 2], by = bot[i + ((k + 1) % 3) * 2 + 1], ka = key(ax, ay), kb = key(bx, by);
    if (ka === kb) continue;
    const ek = ka < kb ? ka + "|" + kb : kb + "|" + ka, c = cnt.get(ek);
    if (c) c.n++; else { const e = { a: [ax, ay], b: [bx, by], ka, kb, n: 1 }; cnt.set(ek, e); E.push(e); }
  }
  let edges = E.filter(e => e.n === 1);
  for (let pass = 0; pass < 4; pass++) {                           // join edges that meet at a point and run on straight
    const at = new Map(); for (const e of edges) for (const k of [e.ka, e.kb]) (at.get(k) || at.set(k, []).get(k)).push(e);
    let merged = false;
    for (const [k, list] of at) {
      if (list.length !== 2) continue;
      const [e1, e2] = list; if (e1.dead || e2.dead || e1 === e2) continue;
      const far1 = e1.ka === k ? [e1.b, e1.kb] : [e1.a, e1.ka], far2 = e2.ka === k ? [e2.b, e2.kb] : [e2.a, e2.ka], mid = e1.ka === k ? e1.a : e1.b;
      const d1x = mid[0] - far1[0][0], d1y = mid[1] - far1[0][1], d2x = far2[0][0] - mid[0], d2y = far2[0][1] - mid[1];
      const l1 = Math.hypot(d1x, d1y), l2 = Math.hypot(d2x, d2y); if (!l1 || !l2) continue;
      if (Math.abs(d1x * d2y - d1y * d2x) / (l1 * l2) > 0.035 || d1x * d2x + d1y * d2y < 0) continue;     // bends more than 2 degrees
      e1.dead = e2.dead = true; edges.push({ a: far1[0], ka: far1[1], b: far2[0], kb: far2[1], n: 1 }); merged = true;
    }
    edges = edges.filter(e => !e.dead);
    if (!merged) break;
  }
  const inside = (x, y) => { for (let i = 0; i < bot.length; i += 6) if (ldTriD(x, y, bot, i) === 0) return true; return false; };
  const out = [];
  for (const e of edges) {
    const dx = e.b[0] - e.a[0], dy = e.b[1] - e.a[1], len = Math.hypot(dx, dy); if (len < 0.8) continue;
    let n = [-dy / len, dx / len];
    const mx = (e.a[0] + e.b[0]) / 2, my = (e.a[1] + e.b[1]) / 2;
    if (inside(mx + n[0] * 0.25, my + n[1] * 0.25)) n = [-n[0], -n[1]];
    out.push({ a: e.a, b: e.b, n, len });
  }
  return out;
}
const ldIsOpt = p => { try { const R = groups?.opt; if (!R?.length) return true; return R.some(q => p === q || p.startsWith(q + "/") || q.startsWith(p + "/")); } catch { return true; } };
async function ldBuildings() {
  if (ldBld) return ldBld;
  let paths = [];
  try { paths = await ask(Forma.geometry.getPathsByCategory({ category: "building" })); } catch { paths = []; }
  const set = new Set(paths), top = paths.filter(p => { for (let i = p.lastIndexOf("/"); i > 0; i = p.lastIndexOf("/", i - 1)) if (set.has(p.slice(0, i))) return false; return true; });
  const out = [];
  await pool(top, 8, async p => { const t = await triOf(p); if (!t) return; const B = ldFoot(t); if (B) { B.path = p; B.opt = ldIsOpt(p); out.push(B); } });
  ldBld = out;
  return out;
}
// cores (stairs, lifts) at the ground floor of the proposal buildings, from Forma's floor plans (the same reading as colour by function)
let ldCoreList = null, ldShopList = [], ldGround = [], ldCoreRev = 0, ldGroundSig = "";
const LD_CORE = /core|stair|laipt|lift|elevat|vertical/i;
const LD_NOTUNIT = /korid|corridor|hall|lobby|techn|sandėl|storage|parking|įvaž|dvirat|bicycle|bike/i;   // ground-floor spaces that get no terrace of their own
let ldCoreInfo = null;                                   // what the ground floors gave (for the DEV probe)
const LD_SHOP = /komerc|commerc|retail|shop|store|cafe|kavin|restor|restaur|prekyb|paslaug|service/i;      // ground floors that get a cafe terrace
async function ldCores() {
  if (ldCoreList) return ldCoreList;
  const list = [], shops = [], ground = [];
  if (typeof loadFunctions !== "function" || !groups?.opt?.length) return [];   // the model is not read yet: nothing kept, asked again later
  try {
    {
      const d = await ask(loadFunctions("opt"), 60000), items = d?.items || {}, sp = d?.spaces || [];
      // the ground floor of each building: the floor nearest the terrain (not a basement or an underground car park below it)
      const wz = s => s.M ? applyM(s.M, [s.ring[0][0], s.ring[0][1], s.z0])[2] : s.z0;       // a floor's height in the world (z0 is the building's own)
      const lv = new Map(); for (const s of sp) if (typeof s.z0 === "number") { const L = lv.get(s.path) || { z: new Map(), s }; if (!L.z.has(s.z0)) L.z.set(s.z0, wz(s)); lv.set(s.path, L); }
      const low = new Map();
      await Promise.all([...lv].map(async ([path, L]) => {
        const zs = [...L.z.keys()].sort((a, b) => a - b); if (zs.length === 1) { low.set(path, zs[0]); return; }
        const r = L.s.ring.map(p => L.s.M ? applyM(L.s.M, [p[0], p[1], L.s.z0 || 0]) : p), cx = r.reduce((a, p) => a + p[0], 0) / r.length, cy = r.reduce((a, p) => a + p[1], 0) / r.length;
        let g = null; try { g = await ask(Forma.terrain.getElevationAt({ x: cx, y: cy }), 4000); } catch {}
        // a floor is a basement only when the floor above it starts at or below the ground (the whole storey is under the terrain);
        // a building set a little into a slope keeps its lowest floor as the ground floor (seen in a real model: 206.7 m, ground ~208.5 m)
        let k = 0; if (typeof g === "number" && isFinite(g) && L.z.get(zs[zs.length - 1]) >= g - 1.5) while (k + 1 < zs.length && L.z.get(zs[k + 1]) <= g + 0.3) k++;
        low.set(path, zs[k]);
      }));
      ldCoreInfo = { spaces: sp.length, buildings: lv.size, levels: [...lv].slice(0, 6).map(([path, L]) => ({ path, z: [...L.z.values()].sort((a, b) => a - b).slice(0, 8).map(v => Math.round(v * 10) / 10), ground: low.get(path) })) };
      for (const s of sp) {
        if (s.z0 !== low.get(s.path)) continue;                      // the ground floor of each building only
        const names = [...(s.keys || []).map(k => items[k]?.name || k), s.name || ""];
        const core = names.some(n => LD_CORE.test(n)), shop = !core && names.some(n => LD_SHOP.test(n));
        const ring = s.ring.map(p => s.M ? applyM(s.M, [p[0], p[1], s.z0 || 0]) : p).map(p => [p[0], p[1]]);
        const k0 = (s.keys || [])[0]; if (ring.length > 2) ground.push({ ring, core, shop, name: items[k0]?.name || s.name || "Unit", col: items[k0]?.col || "#d1d1d6", path: s.path });
        if (!core && !shop) continue;
        if (ring.length > 2) (core ? list : shops).push(ring);
      }
    }
  } catch (e) { console.warn("landscape cores", e); }
  // buildings with no floor plan in Forma: the ground floor drawn in the Floor plans tool, if it has one for them
  try { const have = new Set(ground.map(g => g.path)); for (const g of await ldFpGround(have)) { ground.push(g); if (g.core) list.push(g.ring); else if (g.shop) shops.push(g.ring); } } catch (e) { console.warn("landscape: floor plans tool", e); }
  const sig = JSON.stringify(ground.map(g => [g.core, g.shop, g.name, g.ring.map(q => [Math.round(q[0] * 10), Math.round(q[1] * 10)])]));
  ldCoreList = list; ldShopList = shops; ldGround = ground; if (sig !== ldGroundSig) { ldGroundSig = sig; ldCoreRev++; }   // redrawn only when the ground floors changed
  if (ldCoreInfo) Object.assign(ldCoreInfo, { cores: list.length, shops: shops.length, ground: ground.length, names: [...new Set(ground.map(g => g.name))].slice(0, 20) });
  return list;
}
// the Floor plans tool's ground floors (layouts in fp.lay, src/floorplans.js) for proposal buildings that Forma has no floor plan for
// (have = paths Forma gave ground floor spaces for). A layout is worked out again here from its parameters (fpSecUnits, no sun) and
// put into the world with the building's box (fpRect / fpWings, as the tool does); "copy" layouts are Forma's own plans: skipped
let ldFpLoaded = false;
async function ldFpGround(have) {
  if (typeof fp === "undefined" || typeof fpSecUnits !== "function") return [];
  if (PLAN_VIEW && !ldFpLoaded && typeof fpLoad === "function") { ldFpLoaded = true; try { await fpLoad(); } catch {} }   // the plan window keeps no floor plans of its own
  const out = [], opt = new Set([...(groups?.opt || []), ...(typeof genOf === "function" ? (() => { try { return genOf("opt"); } catch { return []; } })() : [])]);
  for (const [key, lay] of Object.entries(fp?.lay || {})) {
    if (!lay?.secs?.length || lay.type === "copy") continue;
    const ids = key.split("|"), paths = ids.map(fpPathOf);
    if (paths.some(p => have.has(p)) || !paths.every(p => opt.has(p))) continue;      // Forma has a plan for it, or it is no longer in the proposal
    const wing = ids.length === 1 && ids[0].includes("#"), wi = wing ? +ids[0].split("#")[1] : 0, wings = ids.length === 1 ? await fpWings(paths[0]) : null;
    let r = wing ? wings?.[wi] : ids.length === 1 && wings?.length === 1 ? wings[0] : await fpRect(paths); if (!r) continue;
    const ext = lay.ext; if (ext && (ext[0] || ext[1])) r = { ...r, o: [r.o[0] - r.u[0] * ext[0], r.o[1] - r.u[1] * ext[0]], L: Math.max(6, r.L + ext[0] + ext[1]) };
    const B = { o: r.o, u: r.u, a: r.a, L: fpR(r.L), D: fpR(r.D) }, U = r.u, N = [-r.u[1], r.u[0]];
    lay.secs.forEach((p, i) => {
      const cx = fpCtx(B, lay, i);
      for (const u of fpSecUnits(p, cx, "g")) {
        const ring = u.poly.map(([x, y]) => [B.o[0] + U[0] * (cx.x0 + x) + N[0] * y, B.o[1] + U[1] * (cx.x0 + x) + N[1] * y]); if (ring.length < 3) continue;
        const info = fpFnInfo(u.fn), name = info?.name || String(u.fn), core = u.fn === "st" || LD_CORE.test(name), shop = !core && (u.fn === "kom" || LD_SHOP.test(name));
        out.push({ ring, core, shop, name, col: (typeof fpCol === "function" && fpCol(u.fn)) || info?.col || "#d1d1d6", path: paths[0], fp: true });
      }
    });
  }
  return out;
}
// the Floor plans tool saved a change: ground floors, cores and terraces are read again (the plan window gets the layouts with it)
let ldFpT = 0;
function ldFloorPlansChanged() {
  if (PLAN_VIEW) return;
  clearTimeout(ldFpT); ldFpT = setTimeout(() => {                   // once the editing pauses (the tool saves on every change)
    ldCoreList = null;
    ldPost({ t: "fp", fp });
    if (land.items.some(ldAptOn)) ldSchedule();
  }, 1200);
}
function ldTriD(x, y, t, i) {                // distance from a point to one triangle (0 inside)
  const ax = t[i], ay = t[i + 1], bx = t[i + 2], by = t[i + 3], cx = t[i + 4], cy = t[i + 5];
  const s1 = (bx - ax) * (y - ay) - (by - ay) * (x - ax), s2 = (cx - bx) * (y - by) - (cy - by) * (x - bx), s3 = (ax - cx) * (y - cy) - (ay - cy) * (x - cx);
  if ((s1 >= 0 && s2 >= 0 && s3 >= 0) || (s1 <= 0 && s2 <= 0 && s3 <= 0)) return 0;
  return Math.min(ldSegD(x, y, ax, ay, bx, by), ldSegD(x, y, bx, by, cx, cy), ldSegD(x, y, cx, cy, ax, ay));
}
function ldNearBld(x, y, r, list = ldBld || []) {   // is a building closer than r?
  for (const B of list) {
    if (x < B.b[0] - r || x > B.b[2] + r || y < B.b[1] - r || y > B.b[3] + r) continue;
    for (let i = 0; i < B.t.length; i += 6) if (ldTriD(x, y, B.t, i) < r) return true;
  }
  return false;
}
// buildings that touch a ring (within tol metres of its edge, or inside it)
function ldTouching(ring, tol) {
  const bb = ldBB([ring], tol), hit = [];
  for (const B of ldBld || []) {
    if (B.b[2] < bb[0] || B.b[0] > bb[2] || B.b[3] < bb[1] || B.b[1] > bb[3]) continue;
    let near = false;
    for (let i = 0; i < ring.length && !near; i++) {
      const a = ring[i], b = ring[(i + 1) % ring.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.ceil(L / 0.5));
      for (let k = 0; k <= n && !near; k++) { const x = a[0] + (b[0] - a[0]) * k / n, y = a[1] + (b[1] - a[1]) * k / n; if (ldNearBld(x, y, tol, [B])) near = true; }
    }
    if (near) hit.push(B);
  }
  return hit;
}

// ---------- green areas: strategies ----------
// Every green area (a courtyard, its sub zones, a plaza's green shapes) has a strategy:
//  lawn = open grass, no trees; park = grass with trees; meadow = long grass, few trees; lush = shrubs and small trees;
//  auto = open lawn in the middle, lush planting along the edge, in front of terraces and where paths meet.
const LD_STRAT = { lawn: "Lawn", park: "Park", meadow: "Meadow", lush: "Lush", auto: "Auto" };
const LD_GCOL = { lawn: "#b7c995", park: "#b7c995", meadow: "#cdd4a2", lush: "#98a77a", auto: "#b7c995" };
const LD_PLAYCOL = "#e6d2ad";
// where paths meet or cross (and where one ends on another): lush planting gathers there in "auto"
// regions: [{ P, s }] bottom to top (a later one wins where they overlap); o: { terr: terrace rects, junc, avoid(x, y, m), clip }
function ldGreen(regions, o, seed, e, add) {
  const regAt = (x, y) => { for (let i = regions.length - 1; i >= 0; i--) if (ldInPoly(x, y, regions[i].P)) return regions[i]; return null; };
  // in front of each terrace a planted band for privacy: 2.5 to 5.5 m deep (each terrace its own), a little wider than the terrace
  const bandSz = T => { const r = ldH(Math.round(T.c[0] * 10), Math.round(T.c[1] * 10), 77), r2 = ldH(Math.round(T.c[1] * 10), Math.round(T.c[0] * 10), 78); return { q1: T.d / 2 + 2.5 + 3 * r, W: T.w / 2 + 0.8 + 1.4 * r2 }; };
  const band = (T, x, y) => { const dx = x - T.c[0], dy = y - T.c[1], s = dx * T.u[0] + dy * T.u[1], q = dx * T.n[0] + dy * T.n[1], b = bandSz(T); return Math.abs(s) < b.W && q > T.d / 2 && q < b.q1; };
  const lushAt = (R, x, y) => R.s === "lush" || (R.s === "auto" && (ldLineD(x, y, R.P, true) < 3 || (o.junc || []).some(j => Math.hypot(j[0] - x, j[1] - y) < (o.jr || 6)) || (o.terr || []).some(T => band(T, x, y))));
  const draw = ctx => {
    for (const R of regions) {
      ctx.beginPath(); R.P.forEach((p, i) => i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])); ctx.closePath();
      ctx.fillStyle = LD_GCOL[R.s] || LD_GCOL.park; ctx.fill(); ctx.strokeStyle = LD_COL.edge; ctx.lineWidth = 0.12; ctx.stroke();
      if (R.s !== "auto") continue;
      ctx.save(); ctx.clip(); ctx.fillStyle = ctx.strokeStyle = LD_GCOL.lush; ctx.lineJoin = "round";
      ctx.beginPath(); R.P.forEach((p, i) => i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])); ctx.closePath(); ctx.lineWidth = 6; ctx.stroke();
      for (const j of o.junc || []) { ctx.beginPath(); ctx.arc(j[0], j[1], o.jr || 6, 0, 7); ctx.fill(); }
      for (const T of o.terr || []) { const A = (s, q) => [T.c[0] + T.u[0] * s + T.n[0] * q, T.c[1] + T.u[1] * s + T.n[1] * q], { W, q1 } = bandSz(T), q0 = T.d / 2;
        ctx.beginPath(); [A(-W, q0), A(W, q0), A(W, q1), A(-W, q1)].forEach((p, i) => i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])); ctx.closePath(); ctx.fill(); }
      ctx.restore();
    }
  };
  if (!regions.length) return { draw, regAt, lushAt };
  const bb = ldBB(regions.map(R => R.P)), sp = e.sp || 8, ok = (x, y, m) => !(o.clip && !o.clip(x, y)) && !o.avoid(x, y, m);
  if (e.trees !== false) {
    ldGrid(bb, sp, seed, (x, y, r, s) => { const R = regAt(x, y); if (R && R.s === "park" && !lushAt(R, x, y) && ldLineD(x, y, R.P, true) > 1.5 && ok(x, y, 1.5) && !ldNearBld(x, y, Math.max(3, (e.d || 6) / 2))) add.tree(x, y, e.h || 9, e.d || 6, s); });
    ldGrid(bb, sp * 1.7, seed + 31, (x, y, r, s) => { const R = regAt(x, y); if (R && R.s === "meadow" && r < 0.7 && ldLineD(x, y, R.P, true) > 2 && ok(x, y, 1.5) && !ldNearBld(x, y, 3)) add.tree(x, y, (e.h || 9) * 0.9, (e.d || 6) * 0.9, s); });
    ldGrid(bb, 3.8, seed + 37, (x, y, r, s) => { const R = regAt(x, y); if (R && lushAt(R, x, y) && r < 0.62 && ok(x, y, 1) && !ldNearBld(x, y, 2.2)) add.tree(x, y, 4 + 2.5 * s, 2.5 + 1.8 * r, Math.min(s, 0.71)); });
  }
  for (const R of regions) {                                         // lush: a row of shrubs along the edge, 0.6 m in
    if (R.s !== "lush" && R.s !== "auto") continue;
    for (let i = 0; i < R.P.length; i++) {
      const a = R.P[i], b = R.P[(i + 1) % R.P.length], len = Math.hypot(b[0] - a[0], b[1] - a[1]); if (len < 0.5) continue;
      let nx = -(b[1] - a[1]) / len, ny = (b[0] - a[0]) / len; const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
      if (!ldInPoly(mx + nx * 0.6, my + ny * 0.6, R.P)) { nx = -nx; ny = -ny; }
      ldAlong([a, b], 1.4, 0.7, (x, y, dx, dy, s) => { const X = x + nx * 0.6, Y = y + ny * 0.6, r = ldH(X * 10, Y * 10, seed + 43); if (regAt(X, Y) === R && lushAt(R, X, Y) && ok(X, Y, 0.3) && !ldNearBld(X, Y, 0.6)) add.bush(X, Y, 0.5 + 0.35 * r, r); });
    }
  }
  ldGrid(bb, 1.35, seed + 41, (x, y, r, s) => { const R = regAt(x, y); if (R && lushAt(R, x, y) && r < 0.86 && ldLineD(x, y, R.P, true) > 1.1 && ok(x, y, 0.4) && !ldNearBld(x, y, 0.8)) add.bush(x, y, 0.5 + 0.6 * s, r); }, 0.9);   // lush: dense
  return { draw, regAt, lushAt };
}
// a playground: soft surface, play objects placed one by one where there is most room
function ldPlayground(P, seed, add) {
  let best = 0, ang = 0;
  for (let i = 0; i < P.length; i++) { const a = P[i], b = P[(i + 1) % P.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]); if (l > best) { best = l; ang = Math.atan2(b[1] - a[1], b[0] - a[0]); } }
  const cand = []; ldGrid(ldBB([P]), 0.8, seed, (x, y, r) => { if (ldInPoly(x, y, P)) cand.push([x, y, ldLineD(x, y, P, true), r]); }, 0.6);
  const placed = [];
  const room = cand.reduce((m, c) => Math.max(m, c[2]), 0), area = Math.abs(ringArea(P));
  // a frame never takes more than about half the room, so small playgrounds still get two or three things
  const kit = LD_PLAY.filter(([, rad]) => rad <= Math.max(1.1, room * (area < 150 ? 0.55 : 0.8)));
  for (const [t, rad] of kit) {
    if (rad * 0.85 > room) continue;
    let pick = null;
    for (const c of cand) {
      if (c[2] < rad * 0.85) continue;
      if (placed.some(q => Math.hypot(q.x - c[0], q.y - c[1]) < q.r + rad)) continue;
      const score = c[2] + c[3] * 0.8 - placed.reduce((a, q) => a + 2 / Math.max(1, Math.hypot(q.x - c[0], q.y - c[1]) - q.r - rad + 1), 0);
      if (!pick || score > pick.s) pick = { x: c[0], y: c[1], s: score };
    }
    if (!pick) continue;
    placed.push({ x: pick.x, y: pick.y, r: rad });
    add.play(t, pick.x, pick.y, ang + (placed.length % 2 ? 0 : Math.PI / 2));
  }
  placed.forEach((q, k) => { const n = 1 + Math.floor(ldH(k, 3, seed) * 2.2); for (let j = 0; j < n; j++) { const a = ldH(k, j, seed + 1) * 6.283, d = q.r * (0.55 + 0.3 * ldH(j, k, seed)); add.child(q.x + Math.cos(a) * d, q.y + Math.sin(a) * d, a + Math.PI, ldH(k, j, seed + 2)); } });
  return placed;
}
// rounded corners: each corner replaced by an arc of radius r (smaller where the sides are short)
function ldFillet(P, r, closed) {
  if (!(r > 0) || P.length < 3) return P;
  const n = P.length, out = [];
  for (let i = 0; i < n; i++) {
    const a = P[(i - 1 + n) % n], b = P[i], c = P[(i + 1) % n];
    if (!closed && (i === 0 || i === n - 1)) { out.push(b); continue; }
    const u = [a[0] - b[0], a[1] - b[1]], v = [c[0] - b[0], c[1] - b[1]], lu = Math.hypot(...u), lv = Math.hypot(...v);
    if (lu < 1e-6 || lv < 1e-6) { out.push(b); continue; }
    const cos = Math.max(-1, Math.min(1, (u[0] * v[0] + u[1] * v[1]) / (lu * lv))), th = Math.acos(cos);
    if (th > Math.PI - 0.02) { out.push(b); continue; }                // straight on: nothing to round
    const t = Math.min(r / Math.tan(th / 2), lu * (closed || i > 1 ? 0.5 : 0.95), lv * (closed || i < n - 2 ? 0.5 : 0.95)), rr = t * Math.tan(th / 2);
    const p1 = [b[0] + u[0] / lu * t, b[1] + u[1] / lu * t], p2 = [b[0] + v[0] / lv * t, b[1] + v[1] / lv * t];
    const bis = [u[0] / lu + v[0] / lv, u[1] / lu + v[1] / lv], bl = Math.hypot(...bis), dc = rr / Math.sin(th / 2), C = [b[0] + bis[0] / bl * dc, b[1] + bis[1] / bl * dc];
    let a1 = Math.atan2(p1[1] - C[1], p1[0] - C[0]), a2 = Math.atan2(p2[1] - C[1], p2[0] - C[0]), da = a2 - a1;
    while (da > Math.PI) da -= 2 * Math.PI; while (da < -Math.PI) da += 2 * Math.PI;
    const k = Math.max(2, Math.ceil(Math.abs(da) / 0.2));
    for (let q = 0; q <= k; q++) { const an = a1 + da * q / k; out.push([C[0] + rr * Math.cos(an), C[1] + rr * Math.sin(an)]); }
  }
  return out;
}
// benches along a drawn line, every 2.6 m (1.8 m bench), people sit facing the right of the drawing direction
// (simple: 1.8 m with a back, every 2.6 m; long: 3 m without a back, every 3.6 m; flip: sitting towards the other side)
function ldBenchLine(P, add, o = {}) {
  const long = o.t === "long", step = long ? 3.6 : 2.6, len = ldLen(P), n = Math.max(1, Math.floor((len + step - (long ? 3 : 1.8)) / step)), st = (len - (n - 1) * step) / 2;
  ldAlong(P, step, st, (x, y, dx, dy, s) => { if (s <= len + 1e-6) add.bench(x, y, Math.atan2(dy, dx) + (o.flip ? Math.PI : 0), long ? "long" : undefined); });
}

// a drawn hedge: pieces of at most 4 m along the line, height from the hedge's type
const LD_HEDGE_H = { low: 0.6, mid: 1.0, high: 1.6 };
function ldHedgeLine(P, inst, o = {}) {
  const hh = LD_HEDGE_H[o.h] || LD_HEDGE_H.mid, w = hh > 1.2 ? 0.7 : 0.5;
  for (let i = 0; i + 1 < P.length; i++) {
    const a = P[i], b = P[i + 1], len = Math.hypot(b[0] - a[0], b[1] - a[1]); if (len < 0.3) continue;
    const n = Math.ceil(len / 4), l = len / n, ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
    for (let k = 0; k < n; k++) { const t = (k + 0.5) / n; inst.push({ k: "hedge", x: a[0] + (b[0] - a[0]) * t, y: a[1] + (b[1] - a[1]) * t, a: ang, l, hh, hw: w, dl: 1, v: 0 }); }
  }
}

// a shape made a terrace: residential (deck boards, a few tables) or commercial (cafe paving, tables in rows, umbrellas, guests)
function ldTerrArea(P, tt, seed, inst, person, e, ppl) {
  const cafe = tt === "cafe"; let best = 0, ang = 0;
  for (let i = 0; i < P.length; i++) { const a = P[i], b = P[(i + 1) % P.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]); if (l > best) { best = l; ang = Math.atan2(b[1] - a[1], b[0] - a[0]); } }
  const ca = Math.cos(ang), sa = Math.sin(ang), bb = ldBB([P]), cx = (bb[0] + bb[2]) / 2, cy = (bb[1] + bb[3]) / 2, H = Math.hypot(bb[2] - bb[0], bb[3] - bb[1]) / 2 + 1;
  const step = cafe ? 2.4 : 3, m = cafe ? 0.9 : 0.9, n0 = inst.length;
  for (let u = -H; u <= H; u += step) for (let v = -H; v <= H; v += step) {
    const x = cx + u * ca - v * sa, y = cy + u * sa + v * ca; if (!ldInPoly(x, y, P) || ldLineD(x, y, P, true) < m) continue;
    const r = ldH(Math.round(u * 10), Math.round(v * 10), seed);
    if (!cafe && r > 0.7) continue;
    inst.push({ k: "table", x, y, a: ang + (r - 0.5) * 0.4, v: 0 });
    if (cafe && (Math.round(u / step) + Math.round(v / step)) % 2 === 0) inst.push({ k: "umbrella", x, y, a: 0, v: 0 });
    if (e.people && r < (cafe ? 0.6 : 0.35) * ppl) { person(x + ca * 0.6, y + sa * 0.6, ang + Math.PI, r * 97); if (r < 0.25 * ppl) person(x - ca * 0.6, y - sa * 0.6, ang, r * 53); }
  }
  if (inst.length === n0 && ldInPoly(cx, cy, P)) inst.push({ k: "table", x: cx, y: cy, a: ang, v: 0 });   // a small terrace still gets its table
  return ctx => {
    ctx.beginPath(); P.forEach((p, i) => i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])); ctx.closePath();
    ctx.fillStyle = cafe ? "#e4dccd" : LD_COL.terrace; ctx.fill(); ctx.strokeStyle = LD_COL.edge; ctx.lineWidth = 0.06; ctx.stroke();
    ctx.save(); ctx.clip(); ctx.strokeStyle = cafe ? "#d8cfbe" : "#d0ba97"; ctx.lineWidth = cafe ? 0.04 : 0.03; ctx.beginPath();
    const g = cafe ? 0.8 : 0.15;
    for (let v = -H; v <= H; v += g) { ctx.moveTo(cx - H * ca - v * sa, cy - H * sa + v * ca); ctx.lineTo(cx + H * ca - v * sa, cy + H * sa + v * ca); }
    if (cafe) for (let u = -H; u <= H; u += g) { ctx.moveTo(cx + u * ca + H * sa, cy + u * sa - H * ca); ctx.lineTo(cx + u * ca - H * sa, cy + u * sa + H * ca); }
    ctx.stroke(); ctx.restore();
  };
}

// ---------- terraces per apartment, entrances at the cores ----------
// Along every face of a proposal building that the zone lies in front of: a terrace (w along x d out) every `p` metres
// (one per apartment). Where a core (stairs, lift) reaches the face, or where the user put an entrance: an entrance zone instead.
const LD_TER = () => ({ on: true, mode: "apt", d: 3, w: 5, p: 6.5, hedge: true });
function ldRect(f, ux, uy, s0, s1, o0, o1) {                // a rectangle on a face: s along it, o outwards
  const P = (s, o) => [f.a[0] + ux * s + f.n[0] * o, f.a[1] + uy * s + f.n[1] * o];
  return { pts: [P(s0, o0), P(s1, o0), P(s1, o1), P(s0, o1)], c: P((s0 + s1) / 2, (o0 + o1) / 2), front: P((s0 + s1) / 2, o1), u: [ux, uy], n: f.n, w: s1 - s0, d: o1 - o0 };
}
function ldTerraces(it, Z, near, paths = []) {
  const T = { ...LD_TER(), ...(it.terrace || {}) }, d = Math.max(1, T.d), w = Math.max(1.5, T.w), pitch = Math.max(w + 0.4, T.p);
  const doors = it.doors || { add: [], del: [] }, ter = [], ent = [], hedge = [], cafe = [], seed = ldSeed(it.id);
  const placedBy = new Map();                                // terraces already on each face (this pass)
  const spare = [];
  const inZ = (x, y) => ldInPoly(x, y, Z) || ldLineD(x, y, Z, true) < 0.25;
  const cf = new Map(), coreFace = ring => {                   // the face (of the buildings here, facing the zone) a core lies along most
    if (cf.has(ring)) return cf.get(ring);
    let best = null, bs = -Infinity;
    for (const B of near) if (B.opt) for (const f of B.fac) {
      const ux = (f.b[0] - f.a[0]) / f.len, uy = (f.b[1] - f.a[1]) / f.len;
      let s0 = Infinity, s1 = -Infinity, od = 0, n = 0;
      for (let i = 0; i < ring.length; i++) { const a = ring[i], c = ring[(i + 1) % ring.length]; for (let q = 0; q <= 4; q++) {
        const x = a[0] + (c[0] - a[0]) * q / 4, y = a[1] + (c[1] - a[1]) * q / 4, s = (x - f.a[0]) * ux + (y - f.a[1]) * uy, o = (x - f.a[0]) * f.n[0] + (y - f.a[1]) * f.n[1];
        if (o > -2 && o < 2 && s > -0.5 && s < f.len + 0.5) { s0 = Math.min(s0, s); s1 = Math.max(s1, s); od += Math.abs(o); n++; } } }
      if (s1 - s0 <= 0.5) continue;
      const m = Math.max(0, Math.min(f.len, (s0 + s1) / 2)), fx = f.a[0] + ux * m + f.n[0] * 1.5, fy = f.a[1] + uy * m + f.n[1] * 1.5;
      if (!ldInPoly(fx, fy, Z) || ldNearBld(fx, fy, 0.3)) continue;   // the door must open onto this zone
      const sc = (s1 - s0) - od / n;
      if (sc > bs) { bs = sc; best = f; }
    }
    cf.set(ring, best); return best;
  };
  for (const B of near) {
    if (!B.opt) continue;
    const ends = [];                                         // cafe terraces that reach a corner of the building: the corner is filled too
    for (const f of B.fac) {
      const ux = (f.b[0] - f.a[0]) / f.len, uy = (f.b[1] - f.a[1]) / f.len, at = (s, o) => [f.a[0] + ux * s + f.n[0] * o, f.a[1] + uy * s + f.n[1] * o];
      // where along the face the zone lies in front of it
      const runs = []; let r0 = null;
      for (let s = 0; s <= f.len + 1e-6; s += 0.5) {
        const [x, y] = at(Math.min(s, f.len), 1.2), ok = ldInPoly(x, y, Z) && !ldNearBld(x, y, 0.3);
        if (ok && r0 == null) r0 = s; if (!ok && r0 != null) { runs.push([r0, s - 0.5]); r0 = null; }
      }
      if (r0 != null) runs.push([r0, f.len]);
      if (!runs.length) continue;
      // entrances on this face: cores that reach it, and the user's own
      const span = ring => {                                     // where a ground-floor space reaches this face: [s0, s1] or null
        let s0 = Infinity, s1 = -Infinity;
        for (let i = 0; i < ring.length; i++) {
          const a = ring[i], b = ring[(i + 1) % ring.length];
          for (let q = 0; q <= 4; q++) {
            const x = a[0] + (b[0] - a[0]) * q / 4, y = a[1] + (b[1] - a[1]) * q / 4, s = (x - f.a[0]) * ux + (y - f.a[1]) * uy, o = (x - f.a[0]) * f.n[0] + (y - f.a[1]) * f.n[1];
            if (o > -2 && o < 1.2 && s > -0.5 && s < f.len + 0.5) { s0 = Math.min(s0, s); s1 = Math.max(s1, s); }   // walls and recesses: up to 2 m behind the face
          }
        }
        return s1 - s0 > 0.5 ? [Math.max(0, s0), Math.min(f.len, s1)] : null;
      };
      const cut = [];
      for (const ring of ldCoreList || []) {
        if (coreFace(ring) !== f) continue;                       // a core in a corner touches two faces: its entrance goes on one, the one it lies along most
        let s0 = Infinity, s1 = -Infinity;
        for (let i = 0; i < ring.length; i++) {
          const a = ring[i], b = ring[(i + 1) % ring.length];
          for (let q = 0; q <= 4; q++) {
            const x = a[0] + (b[0] - a[0]) * q / 4, y = a[1] + (b[1] - a[1]) * q / 4, s = (x - f.a[0]) * ux + (y - f.a[1]) * uy, o = (x - f.a[0]) * f.n[0] + (y - f.a[1]) * f.n[1];
            if (o > -2 && o < 2 && s > -0.5 && s < f.len + 0.5) { s0 = Math.min(s0, s); s1 = Math.max(s1, s); }   // a core up to 2 m behind the face (walls, a vestibule) still counts
          }
        }
        if (s1 - s0 > 0.5) cut.push({ s0, s1, auto: true, h: 2 });           // an entrance square 4 m wide in front of the core
      }
      for (const pp of paths) {                                  // a path that runs up to this face: no terraces there, an entrance zone instead
        let s0 = Infinity, s1 = -Infinity;
        for (let i = 0; i + 1 < pp.P.length; i++) {
          const a = pp.P[i], b = pp.P[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 0.01) continue;
          if (Math.abs(((b[0] - a[0]) * f.n[0] + (b[1] - a[1]) * f.n[1]) / L) < 0.5) continue;   // running along the face, not up to it
          for (let q = 0, n = Math.ceil(L / 0.25); q <= n; q++) {
            const x = a[0] + (b[0] - a[0]) * q / n, y = a[1] + (b[1] - a[1]) * q / n, ss = (x - f.a[0]) * ux + (y - f.a[1]) * uy, o = (x - f.a[0]) * f.n[0] + (y - f.a[1]) * f.n[1];
            if (o > -0.5 && o < 1.5 && ss > -0.5 && ss < f.len + 0.5) { s0 = Math.min(s0, ss); s1 = Math.max(s1, ss); }
          }
        }
        if (s1 >= s0) cut.push({ s0: s0 - pp.w / 2, s1: s1 + pp.w / 2, auto: true, path: true, h: Math.max(2, (s1 - s0) / 2 + pp.w / 2 + 0.5) });
      }
      for (const p of doors.add || []) { const s = (p[0] - f.a[0]) * ux + (p[1] - f.a[1]) * uy, o = (p[0] - f.a[0]) * f.n[0] + (p[1] - f.a[1]) * f.n[1]; const hw = Math.max(1.5, (p[2] || 4) / 2); if (Math.abs(o) < 3 && s > 0 && s < f.len) cut.push({ s0: s - hw, s1: s + hw, h: hw }); }   // p[2]: the square's width (4 m)
      const gone = c => (doors.del || []).some(p => { const s = (p[0] - f.a[0]) * ux + (p[1] - f.a[1]) * uy, o = (p[0] - f.a[0]) * f.n[0] + (p[1] - f.a[1]) * f.n[1]; return Math.abs(o) < 4 && s > c.s0 - 3 && s < c.s1 + 3; });
      const E = cut.filter(c => !(c.auto && gone(c))).map(c => { const m = (c.s0 + c.s1) / 2, h = c.h ?? Math.max(2, (c.s1 - c.s0) / 2 + 1); return [Math.max(0, m - h), Math.min(f.len, m + h)]; }).sort((a, b) => a[0] - b[0])
        .reduce((M, q) => { const l = M[M.length - 1]; if (l && q[0] <= l[1]) l[1] = Math.max(l[1], q[1]); else M.push([...q]); return M; }, []);   // overlapping ones become one
      for (const [e0, e1] of E) { const R = ldRect(f, ux, uy, e0, e1, 0, 3); if (inZ(...R.front)) ent.push(R); }   // entrance square: 3 m deep
      // cafe terraces in front of commercial ground floors (what is left of them beside the entrances)
      let shops = T.cafe === false ? [] : (ldShopList || []).map(span).filter(Boolean).map(([p0, p1]) => [p0 < 1.2 ? 0 : p0, p1 > f.len - 1.2 ? f.len : p1]).sort((a, b) => a[0] - b[0]);   // a shop reaching a corner (behind its walls) goes to the corner
      shops = shops.reduce((m, q) => { const l = m[m.length - 1]; if (l && q[0] <= l[1] + 0.5) l[1] = Math.max(l[1], q[1]); else m.push([...q]); return m; }, []);
      for (const [e0, e1] of E) shops = shops.flatMap(([p0, p1]) => e1 <= p0 || e0 >= p1 ? [[p0, p1]] : [[p0, e0 - 0.3], [e1 + 0.3, p1]]).filter(q => q[1] - q[0] > 0);
      const CS = [];
      for (const [r0, r1] of runs) for (const [p0, p1] of shops) {
        const c0 = Math.max(r0, p0), c1 = Math.min(r1, p1); if (c1 - c0 < 3) continue;
        const R = ldRect(f, ux, uy, c0, c1, 0, d + 1.5); if (!inZ(...R.pts[2]) || !inZ(...R.pts[3])) continue;
        cafe.push(R); CS.push([c0, c1]);
        const D = d + 1.5;
        if (c0 < 0.01) ends.push({ v: f.a, n: f.n, D }); if (c1 > f.len - 0.01) ends.push({ v: f.b, n: f.n, D });
      }
      // terraces: one per ground-floor unit that reaches this face (a corner unit reaches two faces: a terrace on each); a long unit (or no
      // unit data) gets one every `pitch` metres. They go in what is left of the zone's run beside entrances and cafes. Random: some of them.
      let parts = runs.map(r => [...r]);
      for (const [e0, e1] of [...E, ...CS]) parts = parts.flatMap(([p0, p1]) => e1 <= p0 || e0 >= p1 ? [[p0, p1]] : [[p0, e0 - 0.3], [e1 + 0.3, p1]].filter(q => q[1] - q[0] > 0));
      const known = (ldGround || []).map(g => ({ g, sp: span(g.ring) })).filter(q => q.sp);
      const units = known.filter(({ g }) => !g.core && !g.shop && !LD_NOTUNIT.test(g.name || "")).map(q => q.sp).filter(q => q[1] - q[0] > 1.5);
      const cand = [];
      // stretches of the face that no ground-floor space reaches (no space data there): terraces at the usual spacing
      let free = parts.map(q => [...q]);
      for (const { sp: [k0, k1] } of known) free = free.flatMap(([p0, p1]) => k1 <= p0 || k0 >= p1 ? [[p0, p1]] : [[p0, k0], [k1, p1]].filter(q => q[1] - q[0] > 0.5));
      if (units.length || known.length) for (const [p0, p1] of free) { const L = p1 - p0; let n = Math.floor(L / pitch); if (!n && L >= w + 0.3) n = 1; const st = p0 + (L - n * pitch) / 2; for (let k = 0; k < n; k++) cand.push([st + pitch * (k + 0.5), w]); }
      if (units.length) for (const [u0, u1] of units) { const L = u1 - u0, n = Math.max(1, Math.round(L / pitch - 0.4)); for (let k = 0; k < n; k++) cand.push([u0 + L * (k + 0.5) / n, Math.min(w, L / n - 0.4)]); }   // one per unit; a long one (a whole floor): one per apartment spacing
      else if (!known.length) for (const [p0, p1] of parts) { const L = p1 - p0; let n = Math.floor(L / pitch); if (!n && L >= w + 0.3) n = 1; const st = p0 + (L - n * pitch) / 2; for (let k = 0; k < n; k++) cand.push([st + pitch * (k + 0.5), w]); }
      const fk = Math.round((f.a[0] + f.a[1]) * 10), keep = cand.map((_, k) => T.mode !== "rand" || ldH(k, fk, seed) < 0.55);
      if (!keep.some(Boolean) && cand.length >= 3) keep[Math.floor(ldH(fk, 1, seed) * cand.length)] = true;   // Random: a long face never left with none
      for (let ci = 0; ci < cand.length; ci++) {
        let [c, ww] = cand[ci];
        // the part holding the centre; else (an entrance or a cafe took the middle of the unit) the part that overlaps the terrace most
        let pt = parts.find(([p0, p1]) => c >= p0 && c <= p1);
        if (!pt) { let best = 0; for (const q of parts) { const ov = Math.min(q[1], c + ww / 2) - Math.max(q[0], c - ww / 2); if (ov > best) { best = ov; pt = q; } } }
        if (!pt) continue;
        const placed = placedBy.get(f) || placedBy.set(f, []).get(f);
        ww = Math.min(ww, pt[1] - pt[0]); if (ww < 1.5) continue;
        c = Math.min(Math.max(c, pt[0] + ww / 2), pt[1] - ww / 2);
        if (placed.some(([a, b]) => c - ww / 2 < b - 0.1 && c + ww / 2 > a + 0.1)) continue; placed.push([c - ww / 2, c + ww / 2]);   // no two on one stretch
        const R = ldRect(f, ux, uy, c - ww / 2, c + ww / 2, 0, d);
        if (!inZ(...R.pts[2]) || !inZ(...R.pts[3]) || !inZ(...R.front) || ldNearBld(...R.pts[2], 0.2) || ldNearBld(...R.pts[3], 0.2)) continue;
        if (ter.some(Q => Math.hypot(Q.c[0] - R.c[0], Q.c[1] - R.c[1]) < 1)) continue;
        if (!keep[ci]) { spare.push(R); continue; }                    // Random left it out (kept in case none is left at all)
        ter.push(R);
        if (T.hedge) {                                            // low hedge on the sides and the front, a gap to step out
          const H = (s0, o0, s1, o1) => { const A = at(s0, o0), C = at(s1, o1), l = Math.hypot(C[0] - A[0], C[1] - A[1]); if (l > 0.4) hedge.push({ ter: R, x: (A[0] + C[0]) / 2, y: (A[1] + C[1]) / 2, a: Math.atan2(C[1] - A[1], C[0] - A[0]), l }); };
          const s0 = c - ww / 2 + 0.25, s1 = c + ww / 2 - 0.25, o1 = d - 0.25;
          H(s0, 0.3, s0, o1); H(s1, 0.3, s1, o1); H(s0, o1, s1 - 1.3, o1);
        }
      }
    }
    for (let a = 0; a < ends.length; a++) for (let b = a + 1; b < ends.length; b++) {
      const A = ends[a], C = ends[b]; if (Math.hypot(A.v[0] - C.v[0], A.v[1] - C.v[1]) > 0.3 || A.n[0] * C.n[0] + A.n[1] * C.n[1] > 0.3) continue;
      const D = Math.min(A.D, C.D), P = (x, y) => [A.v[0] + A.n[0] * x + C.n[0] * y, A.v[1] + A.n[1] * x + C.n[1] * y], c = P(D / 2, D / 2);
      if (ldNearBld(c[0], c[1], 0.3) || !inZ(...c)) continue;            // an inner corner, or outside the zone
      cafe.push({ pts: [A.v, P(D, 0), P(D, D), P(0, D)], c, front: P(D, D), u: C.n, n: A.n, w: D, d: D, corner: true });
    }
  }
  if (!ter.length && spare.length) ter.push(spare[Math.floor(ldH(3, spare.length, seed) * spare.length)]);   // Random: never none at all
  // the user's own changes (Edit terraces in the plan): taken away (a point inside), and added ones [x, y, width, depth] at the face nearest
  // to their centre; a changed terrace is the old one taken away plus a new one added
  const TE = it.terEd || {}, gone = R => (TE.del || []).some(p => ldInPoly(p[0], p[1], R.pts) || Math.hypot(p[0] - R.c[0], p[1] - R.c[1]) < 0.8);
  const terK = ter.filter(R => !gone(R)), cafeK = cafe.filter(R => !gone(R)), hedgeK = hedge.filter(h => !h.ter || terK.includes(h.ter));
  (TE.add || []).forEach((a, k) => {
    const F = ldFaceAt(a[0], a[1], Math.max(4, (a[3] || d) + 2)); if (!F) return;
    const ww = Math.max(1, a[2] || w), dd = Math.max(0.8, a[3] || d), R = ldRect(F.f, F.ux, F.uy, F.s - ww / 2, F.s + ww / 2, 0, dd);
    if (!inZ(...R.c)) return;                                    // made by the zone it lies in (a plaza has several paved shapes)
    R.own = k; terK.push(R);
    if (T.hedge) { const at = (s, o) => [F.f.a[0] + F.ux * s + F.f.n[0] * o, F.f.a[1] + F.uy * s + F.f.n[1] * o], H = (s0, o0, s1, o1) => { const A = at(s0, o0), C = at(s1, o1), l = Math.hypot(C[0] - A[0], C[1] - A[1]); if (l > 0.4) hedgeK.push({ ter: R, x: (A[0] + C[0]) / 2, y: (A[1] + C[1]) / 2, a: Math.atan2(C[1] - A[1], C[0] - A[0]), l }); };
      const s0 = F.s - ww / 2 + 0.25, s1 = F.s + ww / 2 - 0.25, o1 = dd - 0.25; H(s0, 0.3, s0, o1); H(s1, 0.3, s1, o1); H(s0, o1, s1 - 1.3, o1); }
  });
  return { ter: terK, ent, hedge: hedgeK, cafe: cafeK };
}

// ---------- what an item makes: ground drawing + entourage ----------
// plan = { bb, draw(ctx) in metres, inst: [{ k: "tree" | "person" | "bike" | "car", x, y, a, ... }] }
// a courtyard under other elements (a plaza, another zone drawn above it in the list): its zone is what is left uncovered, so its paths,
// planting, terraces and the rest are made for that shape and the covered edge counts as an open edge. Raster 0.5 m, the largest piece kept,
// its outline traced and simplified (0.35 m). Covers that lie wholly inside the zone (holes) are left to the usual culling.
const ldCutCache = new Map();
function ldZoneCut(Z, covers) {
  if (!covers.length || Z.length < 3) return Z;
  const bb = ldBB([Z]), hit = covers.filter(P => { const b = ldBB([P]); return !(b[2] < bb[0] || b[0] > bb[2] || b[3] < bb[1] || b[1] > bb[3]); });
  if (!hit.length) return Z;
  const key = JSON.stringify([Z, hit]); if (ldCutCache.has(key)) return ldCutCache.get(key);
  const cs = 0.5, nx = Math.ceil((bb[2] - bb[0]) / cs) + 2, ny = Math.ceil((bb[3] - bb[1]) / cs) + 2, x0 = bb[0] - cs, y0 = bb[1] - cs;
  if (nx * ny > 600000) return Z;
  const g = new Uint8Array(nx * ny); let cut = 0, any = 0;
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const x = x0 + (i + 0.5) * cs, y = y0 + (j + 0.5) * cs; if (!ldInPoly(x, y, Z)) continue; any++;
    if (hit.some(P => ldInPoly(x, y, P))) { cut++; continue; } g[j * nx + i] = 1;
  }
  if (!cut || cut === any) { const r = cut === any ? [] : Z; ldCutCache.set(key, r); return r; }
  const lab = new Int32Array(nx * ny); let best = 0, bestN = 0;          // the largest connected piece
  for (let k = 0, id = 0; k < g.length; k++) if (g[k] && !lab[k]) {
    id++; let n = 0; const st = [k]; lab[k] = id;
    while (st.length) { const q = st.pop(); n++; const i = q % nx, j = (q / nx) | 0; for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const a = i + di, b = j + dj; if (a < 0 || b < 0 || a >= nx || b >= ny) continue; const r = b * nx + a; if (g[r] && !lab[r]) { lab[r] = id; st.push(r); } } }
    if (n > bestN) { bestN = n; best = id; }
  }
  const on = (i, j) => i >= 0 && j >= 0 && i < nx && j < ny && lab[j * nx + i] === best;
  // the outline: walk the cell edges with the piece on the left
  const edges = new Map(), V = (i, j) => i + "," + j;
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) if (on(i, j)) {
    if (!on(i, j - 1)) edges.set(V(i, j), [i + 1, j]); if (!on(i + 1, j)) edges.set(V(i + 1, j), [i + 1, j + 1]);
    if (!on(i, j + 1)) edges.set(V(i + 1, j + 1), [i, j + 1]); if (!on(i - 1, j)) edges.set(V(i, j + 1), [i, j]);
  }
  const start = edges.keys().next().value; if (!start) return Z;
  const ring = []; let cur = start.split(",").map(Number);
  for (let guard = 0; guard < edges.size + 2; guard++) { ring.push([x0 + cur[0] * cs, y0 + cur[1] * cs]); const nx2 = edges.get(V(cur[0], cur[1])); if (!nx2) break; cur = nx2; if (V(cur[0], cur[1]) === start) break; }
  const dp = (P, tol) => { if (P.length < 3) return P; let mi = 0, md = 0; const a = P[0], b = P[P.length - 1]; for (let i = 1; i < P.length - 1; i++) { const d = ldLineD(P[i][0], P[i][1], [a, b], false); if (d > md) { md = d; mi = i; } } return md > tol ? [...dp(P.slice(0, mi + 1), tol).slice(0, -1), ...dp(P.slice(mi), tol)] : [a, b]; };
  let far = 0; for (let i = 1; i < ring.length; i++) if (Math.hypot(ring[i][0] - ring[0][0], ring[i][1] - ring[0][1]) > Math.hypot(ring[far][0] - ring[0][0], ring[far][1] - ring[0][1])) far = i;
  const out = [...dp(ring.slice(0, far + 1), 0.35).slice(0, -1), ...dp([...ring.slice(far), ring[0]], 0.35).slice(0, -1)];
  const res = out.length > 2 ? out : Z; ldCutCache.set(key, res); if (ldCutCache.size > 50) ldCutCache.delete(ldCutCache.keys().next().value);
  return res;
}
const ldCoversAbove = it => { const vis = land.items.filter(o => ldVis(o) && ldReady(o)), i = vis.findIndex(o => o.id === it.id); return i < 0 ? [] : ldAbove(vis, i); };
function ldPlan(it) {
  const p = ldPlanRaw(it); if (!p) return p;
  const e = { ...LD_ENT(), ...(it.ent || {}) }, off = { tree: e.trees === false, bush: e.trees === false, person: e.people === false, bike: e.bikes === false, bench: e.benches === false, car: e.cars === false };
  p.inst = p.inst.filter(q => !off[q.k] && !(q.dl && e.trees === false));          // drawn hedges go with Vegetation
  return p;
}
const ldEntCount = new Map(), ldEntTxt = id => { const c = ldEntCount.get(id); return c ? `${c[0]} ${c[0] === 1 ? "entrance" : "entrances"} · ${c[1]} ${c[1] === 1 ? "gate" : "gates"}` : ""; };
function ldPlanRaw(it) {
  it = ldLive(it);                                                    // hidden parts are not drawn
  const e = { ...LD_ENT(), ...(it.ent || {}) }, seed = ldSeed(it.id), inst = [], ppl = e.ppl ?? 1;
  const tree = (x, y, h, d, s) => inst.push({ k: "tree", x, y, a: s * 6.283, h: h * (0.85 + 0.3 * ldH(x * 10, y * 10, 3)), d: d * (0.85 + 0.3 * ldH(y * 10, x * 10, 4)), t: s < 0.72 ? "round" : s < 0.9 ? "column" : "conifer", v: Math.floor(s * 997) });
  const person = (x, y, a, r) => inst.push({ k: "person", x, y, a, v: Math.floor(r * 9973) });
  const bike = (x, y, a, r) => inst.push({ k: "bike", x, y, a, v: Math.floor(r * 9973) });
  const car = (x, y, a, r) => inst.push({ k: "car", x, y, a, v: Math.floor(r * 9973) });
  const fillRing = (ctx, P, col, edge) => { if (!P || P.length < 3) return; ctx.beginPath(); P.forEach((p, i) => i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])); ctx.closePath(); ctx.fillStyle = col; ctx.fill(); if (edge) { ctx.strokeStyle = edge; ctx.lineWidth = 0.12; ctx.stroke(); } };
  const pathOf = (ctx, P) => { ctx.beginPath(); P.forEach((p, i) => i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])); };
  const ldTerDraw = (ctx, L) => {                                      // cafe terraces (warm paving), terraces (deck boards), their hedges seen from above
    for (const R of L.cafe) {
      fillRing(ctx, R.pts, "#e4dccd", LD_COL.edge);
      ctx.save(); pathOf(ctx, R.pts); ctx.closePath(); ctx.clip(); ctx.strokeStyle = "#d8cfbe"; ctx.lineWidth = 0.04; ctx.beginPath();
      for (let s = -R.w / 2; s <= R.w / 2; s += 0.8) { ctx.moveTo(R.c[0] + R.u[0] * s - R.n[0] * R.d, R.c[1] + R.u[1] * s - R.n[1] * R.d); ctx.lineTo(R.c[0] + R.u[0] * s + R.n[0] * R.d, R.c[1] + R.u[1] * s + R.n[1] * R.d); }
      ctx.stroke(); ctx.restore();
    }
    for (const R of L.ter) {
      fillRing(ctx, R.pts, LD_COL.terrace, LD_COL.edge);
      ctx.save(); pathOf(ctx, R.pts); ctx.closePath(); ctx.clip(); ctx.strokeStyle = "#d0ba97"; ctx.lineWidth = 0.03; ctx.beginPath();
      for (let o = -R.d / 2; o <= R.d / 2; o += 0.15) { ctx.moveTo(R.c[0] - R.u[0] * R.w + R.n[0] * o, R.c[1] - R.u[1] * R.w + R.n[1] * o); ctx.lineTo(R.c[0] + R.u[0] * R.w + R.n[0] * o, R.c[1] + R.u[1] * R.w + R.n[1] * o); }
      ctx.stroke(); ctx.restore();
    }
    ctx.save(); ctx.lineCap = "butt"; ctx.strokeStyle = "#7f9562"; ctx.lineWidth = 0.55;
    for (const h of L.hedge) { const c = Math.cos(h.a) * h.l / 2, s = Math.sin(h.a) * h.l / 2; ctx.beginPath(); ctx.moveTo(h.x - c, h.y - s); ctx.lineTo(h.x + c, h.y + s); ctx.stroke(); }
    ctx.restore();
  };

  if (it.kind === "courtyard") {
    const Z = ldZoneCut(ld2(it.zone), ldCoversAbove(it)); if (Z.length < 3) return null;
    const groupsP = (it.pgroups || []).flatMap(g => (g.lines || []).filter(l => l?.length > 1).map(l => ({ w: g.w || 2, P: ldFillet(ld2(l), g.r || 0, false), stones: g.stones && (g.w || 2) < 1 })));
    const T = { ...LD_TER(), ...(it.terrace || {}) }, near = T.on ? ldTouching(Z, 1.5) : [], d = Math.max(0.5, T.d || 3);
    const apt = T.on && T.mode !== "strip"; let L = apt ? ldTerraces(it, Z, near, groupsP) : { ter: [], ent: [], hedge: [], cafe: [] };
    const subs = (it.subs || []).filter(s => s.pts?.length > 2).map(s => ({ s: s.s || "lush", tt: s.tt || "res", P: ldFillet(ld2(s.pts), s.r || 0, true) }));
    const terrs = subs.filter(s => s.s === "terrace"), play = subs.filter(s => s.s === "play" || s.s === "terrace"), greens = [{ s: it.strat || "park", P: Z }, ...subs.filter(s => s.s !== "play" && s.s !== "terrace")];
    // Auto (made again on every change, not stored, so it follows the buildings):
    //  paths from each entrance (or, for a building without one, from the middle of its face) to the middle and from the middle out to
    //  each open stretch of the edge (no building within 3 m) at a third of its length; they zigzag along the zone's long side in legs of
    //  10-20 m, with 10 m curves, rounded (1-3 m) where they meet; a playground sized by the buildings around (0.025 m2 per m2 of their
    //  floor area, at least 20 m2) beside the paths; a few tall single trees and a group of smaller ones to the side, near the playground
    const AU = { paths: true, play: true, trees: true, ...(it.auto || {}) }, isAuto = (it.strat || "park") === "auto", autoP = [], autoPlay = [], autoJoin = [];
    let C = null;
    const nearA = isAuto ? ldTouching(Z, 1.5) : [];                    // all buildings on the courtyard
    if (isAuto) {
      let ax = 0, ay = 0, aa = 0; for (let i = 0; i < Z.length; i++) { const a = Z[i], b = Z[(i + 1) % Z.length], c = a[0] * b[1] - b[0] * a[1]; aa += c; ax += (a[0] + b[0]) * c; ay += (a[1] + b[1]) * c; }
      const gx = aa ? ax / (3 * aa) : Z[0][0], gy = aa ? ay / (3 * aa) : Z[0][1];
      ldGrid(ldBB([Z]), 1.5, seed + 5, (x, y) => { if (!ldInPoly(x, y, Z)) return; const room = Math.min(ldLineD(x, y, Z, true), ldNearBld(x, y, 12) ? 6 : 99), sc = Math.min(room, 14) - 0.35 * Math.hypot(x - gx, y - gy); if (room > 5 && (!C || sc > C[2])) C = [x, y, sc]; }, 0);
    }
    if (C && AU.paths) {
      // a spine through the middle joining the open sides (no building within 3 m), zigzagged in steps of 10-20 m by the courtyard's size;
      // from each core entrance, and from each building without one (the middle of its face), the shortest path to the spine
      const aw = 2;
      let lx = 1, ly = 0, best = 0;                                   // the zone's long side
      for (let i = 0; i < Z.length; i++) { const a = Z[i], b = Z[(i + 1) % Z.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]); if (l > best) { best = l; lx = (b[0] - a[0]) / l; ly = (b[1] - a[1]) / l; } }
      const okPt = (x, y, m = 3) => ldInPoly(x, y, Z) && ldLineD(x, y, Z, true) > m && !ldNearBld(x, y, 4);
      const n = Z.length, pts = [];
      for (let i = 0; i < n; i++) { const a = Z[i], b = Z[(i + 1) % n], l = Math.hypot(b[0] - a[0], b[1] - a[1]); for (let t = 0; t < l; t += 1) { const x = a[0] + (b[0] - a[0]) * t / l, y = a[1] + (b[1] - a[1]) * t / l; pts.push([x, y, !ldNearBld(x, y, 3)]); } }
      let runs = []; const k0 = pts.findIndex(q => !q[2]);
      if (Array.isArray(it.gates)) runs = it.gates.map(g => { let b = null, bd = Infinity; for (const q of pts) { const d = Math.hypot(q[0] - g[0], q[1] - g[1]); if (d < bd) { bd = d; b = q; } } return b; }).filter(Boolean);   // the user's gates on the edge
      else for (let i = 0; i < n; i++) {                              // each side of the zone on its own: the middle of each stretch with no building
        const a = Z[i], b = Z[(i + 1) % n], l = Math.hypot(b[0] - a[0], b[1] - a[1]); let run = [];
        for (let t = 0.5; t <= l; t += 1) { const x = a[0] + (b[0] - a[0]) * t / l, y = a[1] + (b[1] - a[1]) * t / l, fr = !ldNearBld(x, y, 3); if (fr && t < l - 0.5) { run.push([x, y]); continue; } if (fr) run.push([x, y]); if (run.length >= 6) runs.push(run[Math.floor(run.length / 2)]); run = []; }
      }
      const march = (x, y, dx, dy) => { let q = [x, y]; for (let t = 1; t < 400; t += 1) { const nx = x + dx * t, ny = y + dy * t; if (!ldInPoly(nx, ny, Z) || ldNearBld(nx, ny, 4)) break; q = [nx, ny]; } return q; };
      let A, B, extra = [];
      if (runs.length >= 2) { let bd = -1; for (let i = 0; i < runs.length; i++) for (let j = i + 1; j < runs.length; j++) { const d = Math.hypot(runs[i][0] - runs[j][0], runs[i][1] - runs[j][1]); if (d > bd) { bd = d; A = runs[i]; B = runs[j]; } } extra = runs.filter(r => r !== A && r !== B); }
      else if (runs.length === 1) { A = runs[0]; const dx = C[0] - A[0], dy = C[1] - A[1], l = Math.hypot(dx, dy) || 1; B = march(C[0], C[1], dx / l, dy / l); }
      else { A = march(C[0], C[1], -lx, -ly); B = march(C[0], C[1], lx, ly); }
      A = [A[0], A[1]]; B = [B[0], B[1]];
      // zigzag: points every `st` metres along A - middle - B, turned to one side and the other
      const raw = [A, [C[0], C[1]], B], st = Math.max(10, Math.min(20, best / 6)), amp = st * 0.3, sp = [A];
      let carry = st;
      for (let i = 0, side = 1; i + 1 < raw.length; i++) {
        const a = raw[i], b = raw[i + 1], l = Math.hypot(b[0] - a[0], b[1] - a[1]); if (!l) continue;
        const ux = (b[0] - a[0]) / l, uy = (b[1] - a[1]) / l;
        for (let t = carry; t < l - 0.01; t += st) {
          const x = a[0] + ux * t, y = a[1] + uy * t, ox = x - uy * amp * side, oy = y + ux * amp * side;
          if (Math.hypot(x - B[0], y - B[1]) < st * 0.6) break;
          sp.push(okPt(ox, oy) ? [ox, oy] : [x, y]); side = -side;
        }
        carry = st - ((l - carry) % st || st);
      }
      sp.push(B);
      const spine = ldKeepOff(ldFillet(sp, 10, false), Z);           // at least 4 m from every building
      autoP.push({ w: aw, P: spine, auto: true, spine: true });
      // branches: the shortest path to the spine
      const net = [spine];                                            // the paths so far: a branch may join any of them
      const nearOn = (x, y) => { let bq = null, bd = Infinity, bt = null; for (const L2p of net) for (let i = 0; i + 1 < L2p.length; i++) { const a = L2p[i], b = L2p[i + 1], dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy || 1, t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / L2)), q = [a[0] + dx * t, a[1] + dy * t], d = Math.hypot(x - q[0], y - q[1]); if (d < bd) { bd = d; bq = q; const l = Math.sqrt(L2); bt = [dx / l, dy / l]; } } return { q: bq, d: bd, t: bt }; };
      const from = [];                                                // [door, a point 3-4 m out]
      const out6 = (D, n2) => { for (const m of [6, 4.5, 3]) { const q = [D[0] + n2[0] * m, D[1] + n2[1] * m]; if (ldInPoly(q[0], q[1], Z) && !ldNearBld(q[0], q[1], 1.5)) return q; } return [D[0] + n2[0] * 3, D[1] + n2[1] * 3]; };   // straight out of the door first, then a bend
      for (const R of L.ent) from.push([R.front, out6(R.front, R.n)]);
      for (const B2 of nearA) {                                       // a building without a core entrance here (its ground floor unknown): to the middle of its longest face on the zone
        if (L.ent.some(R => ldNearBld(R.c[0], R.c[1], 4, [B2]))) continue;
        let f = null; for (const q of B2.fac) { const mx = (q.a[0] + q.b[0]) / 2, my = (q.a[1] + q.b[1]) / 2; if (ldInPoly(mx + q.n[0] * 3, my + q.n[1] * 3, Z) && (!f || q.len > f.len)) f = q; }
        if (!f) continue;
        const mx = (f.a[0] + f.b[0]) / 2, my = (f.a[1] + f.b[1]) / 2; from.push([[mx + f.n[0] * 0.2, my + f.n[1] * 0.2], out6([mx + f.n[0] * 0.2, my + f.n[1] * 0.2], f.n), true]);
      }
      for (const r of extra) from.push([[r[0], r[1]], null]);         // more open sides: joined to the spine too
      const joins = [];
      // nearest first, each joining the nearest path so far (the spine or a branch made before): neighbouring doors share one path
      from.sort((a, b) => nearOn(...(a[1] || a[0])).d - nearOn(...(b[1] || b[0])).d);
      for (const [D, O, face] of from) {
        const s0 = O || D, nq = nearOn(s0[0], s0[1]); if (!nq.q || nq.d < 0.3) continue;
        const P = O && Math.hypot(O[0] - nq.q[0], O[1] - nq.q[1]) > 1 ? [D, O, nq.q] : [D, nq.q];
        const leg = Math.hypot(P[1][0] - P[0][0], P[1][1] - P[0][1]);
        // a short bend after the straight start; past it at least 4 m from buildings (a branch from an open side keeps off all the way)
        const Pf = ldKeepOff(ldFillet(P, Math.min(3, leg * 0.4), false), Z, O ? leg + 2 : 0, 0.5);
        autoP.push({ w: aw, P: Pf, auto: true, face }); net.push(Pf);
        const last = P[P.length - 2]; joins.push({ J: nq.q, t: nq.t, d: Math.atan2(last[1] - nq.q[1], last[0] - nq.q[0]) });
      }
      groupsP.push(...autoP);
      // where a branch meets the spine: both corners rounded, 3 m when sharp, 1 m when wide
      const corner = (J, a1, a2) => {
        let gap = a2 - a1; while (gap < 0) gap += 6.2832; if (gap >= Math.PI - 0.05 || gap < 0.1) return;
        const r = 1 + 2 * Math.max(0, Math.min(1, 1 - gap / 2.0944)), d1 = [Math.cos(a1), Math.sin(a1)], d2 = [Math.cos(a1 + gap), Math.sin(a1 + gap)], bl = Math.hypot(d1[0] + d2[0], d1[1] + d2[1]), b = [(d1[0] + d2[0]) / bl, (d1[1] + d2[1]) / bl];
        const sg = Math.sin(gap / 2), P = [J[0] + b[0] * (aw / 2) / sg, J[1] + b[1] * (aw / 2) / sg], tt = r / Math.tan(gap / 2), O = [P[0] + b[0] * r / sg, P[1] + b[1] * r / sg];
        const T1 = [P[0] + d1[0] * tt, P[1] + d1[1] * tt], T2 = [P[0] + d2[0] * tt, P[1] + d2[1] * tt], A1 = Math.atan2(T1[1] - O[1], T1[0] - O[0]);
        let da = Math.atan2(T2[1] - O[1], T2[0] - O[0]) - A1; while (da > Math.PI) da -= 6.2832; while (da < -Math.PI) da += 6.2832;
        const ring = [P, T1]; for (let q = 1; q < 8; q++) { const an = A1 + da * q / 8; ring.push([O[0] + r * Math.cos(an), O[1] + r * Math.sin(an)]); } ring.push(T2);
        autoJoin.push(ring);
      };
      for (const { J, t, d } of joins) { const ta = Math.atan2(t[1], t[0]); corner(J, ta, d); corner(J, d, ta + Math.PI); }
      if (apt && from.some(f => f[2])) {                              // paths to buildings without a core: an entrance where they arrive, no terraces there
        L = ldTerraces(it, Z, near, groupsP.filter(p => !p.auto || p.face));   // only those paths: the spine or a gate path passing a wall is not a door
        for (const R of L.ent) {                                      // every entrance shown has its path
          if (groupsP.some(p => ldLineD(R.front[0], R.front[1], p.P, false) < p.w / 2 + 1.2)) continue;
          const O = out6(R.front, R.n), nq = nearOn(O[0], O[1]); if (!nq.q) continue;
          const P = Math.hypot(O[0] - nq.q[0], O[1] - nq.q[1]) > 1 ? [R.front, O, nq.q] : [R.front, nq.q], leg = Math.hypot(P[1][0] - P[0][0], P[1][1] - P[0][1]), Pf = ldKeepOff(ldFillet(P, Math.min(3, leg * 0.4), false), Z, leg + 2, 0.5);
          const np = { w: aw, P: Pf, auto: true }; autoP.push(np); groupsP.push(np); net.push(Pf);
          const last = P[P.length - 2], d = Math.atan2(last[1] - nq.q[1], last[0] - nq.q[0]), ta = Math.atan2(nq.t[1], nq.t[0]); corner(nq.q, ta, d); corner(nq.q, d, ta + Math.PI);
        }
      }
      L.gates = runs.map(r => [r[0], r[1]]);                         // where paths leave the courtyard (shown and edited in Entrances)
    }
    if (C && AU.play) {                                               // the playground: 0.025 m2 per m2 of floor area around (floors of 3 m), at least 20 m2;
      // always a five-sided, irregular shape with corners rounded up to 10 m
      const gfa = nearA.reduce((a, B) => a + (B.area || 0) * Math.max(1, Math.round((B.h || 3) / 3)), 0), area = Math.max(20, 0.025 * gfa);
      const U = Array.from({ length: 5 }, (_, k) => { const an = k / 5 * 6.2832 + (ldH(k, 21, seed) - 0.5) * 0.5, rr = 0.8 + 0.45 * ldH(k, 22, seed); return [Math.cos(an) * rr, Math.sin(an) * rr]; });
      let ua = 0; for (let i = 0; i < 5; i++) { const a = U[i], b = U[(i + 1) % 5]; ua += a[0] * b[1] - b[0] * a[1]; } ua = Math.abs(ua) / 2;
      const onP = (x, y, m) => groupsP.some(p => ldLineD(x, y, p.P, false) < p.w / 2 + m);
      let bestP = null;
      // tried strict first (4 m from buildings, 6 m from terraces, full size), then looser and smaller (20 m2, at the very last 14 m2),
      // first in rings around the middle, then anywhere in the courtyard, so a narrow courtyard still gets one
      const zb = ldBB([Z]);
      for (const [mb, mt, f, pm] of [[4, 6, 1, 0.6], [3, 4, 1, 0.6], [2.5, 3, 0.75, 0.6], [2, 2, 0.55, 0.5], [1.5, 1.5, 0.4, 0.4], [1, 1, 0, 0.3]]) {
        const ar = f ? Math.max(20, area * f) : 14, sc = Math.sqrt(ar / ua), rad = sc * 1.25, spots = [];
        for (let k = 0; k < 24; k++) for (const rr of [0.6, 0.8, 1, 1.3, 1.6]) { const r = rr * (rad + 4), a = k / 24 * 6.283 + ldH(k, 7, seed) * 0.2; spots.push([C[0] + Math.cos(a) * r, C[1] + Math.sin(a) * r, a + ldH(k, 23, seed) * 1.2]); }
        const gs = Math.max(2, Math.sqrt((zb[2] - zb[0]) * (zb[3] - zb[1])) / 30), nRing = spots.length;
        for (let x = zb[0]; x <= zb[2]; x += gs) for (let y = zb[1]; y <= zb[3]; y += gs) if (ldInPoly(x, y, Z)) for (const rot of [0, 1.26, 2.51]) spots.push([x, y, rot + ldH(Math.round(x), Math.round(y), seed)]);
        for (let si = 0; si < spots.length; si++) {
          if (si === nRing && bestP) break;                           // the grid only when the rings around the middle found nothing
          const [x, y, rot] = spots[si];
          const ca = Math.cos(rot), sa = Math.sin(rot), P = U.map(([u, v]) => [x + (u * ca - v * sa) * sc, y + (u * sa + v * ca) * sc]);
          const edgeP = []; for (let i = 0; i < 5; i++) for (let s = 0; s < 1; s += 0.2) edgeP.push([P[i][0] + (P[(i + 1) % 5][0] - P[i][0]) * s, P[i][1] + (P[(i + 1) % 5][1] - P[i][1]) * s]);
          if (onP(x, y, Math.min(2, sc * 0.6)) || edgeP.some(q => !ldInPoly(q[0], q[1], Z) || onP(q[0], q[1], pm) || ldNearBld(q[0], q[1], mb))) continue;
          if (L.ter.some(T => edgeP.some(q => Math.hypot(q[0] - T.c[0], q[1] - T.c[1]) < mt) || ldInPoly(T.c[0], T.c[1], P))) continue;
          const nearP = groupsP.length ? Math.min(...groupsP.map(p => ldLineD(x, y, p.P, false))) : 0, s2 = Math.hypot(x - C[0], y - C[1]) + nearP * 0.6;
          if (!bestP || s2 < bestP.sc) bestP = { P, sc: s2, c: [x, y], area: ar };
        }
        if (bestP) break;
      }
      if (bestP) autoPlay.push({ s: "play", P: ldFillet(bestP.P, 10, true), c: bestP.c, area: bestP.area });
    }
    play.push(...autoPlay);
    // a path never runs through a terrace: planting already gives way to paths; a terrace a path still crosses (or touches) is left out
    {
      const crosses = R => groupsP.some(p => { for (let i = 0; i + 1 < p.P.length; i++) { const a = p.P[i], b = p.P[i + 1], l = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.ceil(l / 0.5)); for (let k = 0; k <= n; k++) { const x = a[0] + (b[0] - a[0]) * k / n, y = a[1] + (b[1] - a[1]) * k / n; if (ldInPoly(x, y, R.pts) || ldLineD(x, y, R.pts, true) < p.w / 2 + 0.2) return true; } } return false; });
      const gone = new Set(L.ter.filter(crosses));
      if (gone.size) L = { ...L, ter: L.ter.filter(R => !gone.has(R)), hedge: L.hedge.filter(h => !gone.has(h.ter)) };
    }
    if (C && AU.trees && e.trees !== false) {
      let fb = 6, fe = 3.5, ft = 9;                                   // room kept from buildings, the zone's edge, terraces (looser if too few fit)
      const free = (x, y, m) => ldInPoly(x, y, Z) && !groupsP.some(p => ldLineD(x, y, p.P, false) < p.w / 2 + m) && !play.some(q => ldInPoly(x, y, q.P) || ldLineD(x, y, q.P, true) < m + 0.5) && !ldNearBld(x, y, fb) && ldLineD(x, y, Z, true) > fe && !L.ter.some(T => Math.hypot(x - T.c[0], y - T.c[1]) < ft) && !inst.some(q => q.k === "tree" && Math.hypot(q.x - x, q.y - y) < 4);
      // a few tall single trees, well apart, in the open lawn
      let nS = 0; const wantS = 2 + Math.floor(ldH(4, 5, seed) * 2);
      for (const [b2, e2, t2, gap] of [[6, 3.5, 9, 11], [4.5, 2.5, 7, 9], [3.5, 2, 5, 8]]) {
        fb = b2; fe = e2; ft = t2;
        const sol = []; ldGrid(ldBB([Z]), gap === 11 ? 4 : 2.5, seed + 71, (x, y, r) => { if (free(x, y, 1.5) && Math.hypot(x - C[0], y - C[1]) > 5) sol.push([x, y, r]); }, 0.8);
        sol.sort((a, b) => a[2] - b[2]);
        for (const [x, y] of sol) { if (nS >= wantS) break; if (inst.some(q => q.k === "tree" && q.h > 12 && Math.hypot(q.x - x, q.y - y) < gap)) continue; tree(x, y, 15, 9, 0.3 + 0.3 * ldH(nS, 9, seed)); nS++; }
        if (nS >= 2) break;
      }
      fb = 6; fe = 3.5; ft = 9;
      // a group of smaller trees to the side, not far from the playground (else off the middle)
      const pc = autoPlay[0]?.c || [C[0], C[1]], away = Math.atan2(pc[1] - C[1], pc[0] - C[0]);
      const spots = (gx, gy) => { const out = []; for (let k = 0; k < 30; k++) { const a = ldH(k, 11, seed) * 6.283, r = 1 + ldH(k, 12, seed) * 4, x = gx + Math.cos(a) * r, y = gy + Math.sin(a) * r; if (free(x, y, 1.5) && !out.some(q => Math.hypot(q[0] - x, q[1] - y) < 2.8)) out.push([x, y, k]); } return out; };
      let bestG = [];
      for (let k = -3; k <= 3; k++) for (const r of [7, 9.5, 12]) { const a = away + k * 0.45, S = spots(pc[0] + Math.cos(a) * r, pc[1] + Math.sin(a) * r); if (S.length > bestG.length) bestG = S; }
      const nG = 4 + Math.floor(ldH(2, 3, seed) * 3);
      for (const [x, y, k] of bestG.slice(0, nG)) tree(x, y, 6.5, 4.2, ldH(k, 13, seed) * 0.7);
    }
    // a path from each entrance to the nearest courtyard path
    const links = [];
    for (const R of L.ent) {
      let best = null;
      for (const p of groupsP) for (let i = 0; i + 1 < p.P.length; i++) {
        const a = p.P[i], b = p.P[i + 1], dx = b[0] - a[0], dy = b[1] - a[1], LL = dx * dx + dy * dy || 1;
        const t = Math.max(0, Math.min(1, ((R.front[0] - a[0]) * dx + (R.front[1] - a[1]) * dy) / LL)), q = [a[0] + dx * t, a[1] + dy * t], dd = Math.hypot(q[0] - R.front[0], q[1] - R.front[1]);
        if (dd < 60 && (!best || dd < best.d)) best = { q, d: dd, w: Math.min(p.w, 2.5) };
      }
      if (best && best.d > 0.5) links.push({ w: best.w, P: [R.front, best.q] });
    }
    const all = [...groupsP, ...links], benchL = (it.benchLines || []).filter(b => b.pts?.length > 1);
    const onPath = (x, y, m) => all.some(p => ldLineD(x, y, p.P, false) < p.w / 2 + m);
    const inR = (x, y, R, m) => { const dx = x - R.c[0], dy = y - R.c[1]; return Math.abs(dx * R.u[0] + dy * R.u[1]) < R.w / 2 + m && Math.abs(dx * R.n[0] + dy * R.n[1]) < R.d / 2 + m; };
    const onTer = (x, y, m) => apt ? L.ter.some(R => inR(x, y, R, m)) || L.ent.some(R => inR(x, y, R, m)) || L.cafe.some(R => inR(x, y, R, m)) : near.length && ldNearBld(x, y, d + m, near);
    const onPlay = (x, y, m) => play.some(s => ldInPoly(x, y, s.P) || ldLineD(x, y, s.P, true) < m);
    const benchFree = (x, y, a, hl = 0.95) => {                       // the whole bench (ends and corners) clear of every path
      const c = Math.cos(a), sn = Math.sin(a);
      for (const [u, v] of [[-hl, -0.3], [hl, -0.3], [-hl, 0.3], [hl, 0.3], [0, 0]]) if (onPath(x + u * c - v * sn, y + u * sn + v * c, 0.1)) return false;
      return true;
    };
    const benches = [];
    const add = { tree, person, bike, bush: (x, y, r, v) => inst.push({ k: "bush", x, y, r, a: v * 6.283, v: Math.floor(v * 997) }),
      bench: (x, y, a, t) => { benches.push([x, y]); inst.push({ k: "bench", x, y, a, t, v: 0 }); },
      play: (t, x, y, a) => inst.push({ k: "play", t, x, y, a, v: 0 }), child: (x, y, a, r) => inst.push({ k: "person", x, y, a, sc: 0.62, v: Math.floor(r * 9973) }) };
    for (const b of benchL) ldBenchLine(ld2(b.pts), add, b);
    for (const hl of (it.hedgeLines || []).filter(b => b.pts?.length > 1)) ldHedgeLine(ld2(hl.pts), inst, hl);
    if (e.benches !== false) for (const [n, p] of groupsP.entries()) ldAlong(p.P, 14, 7, (x, y, dx, dy, s) => {           // benches along the paths, sides taking turns
      const side = (Math.floor(s / 14) + n) % 2 ? 1 : -1, o = p.w / 2 + 0.55, X = x - dy * o * side, Y = y + dx * o * side;
      if (ldInPoly(X, Y, Z) && ldLineD(X, Y, Z, true) > 1 && !onTer(X, Y, 0.5) && !onPlay(X, Y, 0.5) && !ldNearBld(X, Y, 1) && !all.some(q => q !== p && ldLineD(X, Y, q.P, false) < q.w / 2 + 0.6) && benchFree(X, Y, Math.atan2(dy, dx))) add.bench(X, Y, Math.atan2(dy, dx) + (side > 0 ? 0 : Math.PI));
    });
    for (const s of play) if (s.s === "play") ldPlayground(s.P, seed + 101, add);
    const terrDraw = terrs.map((s, k) => ldTerrArea(s.P, s.tt, seed + 211 + k, inst, person, e, ppl));
    const P2 = (R, s, o) => [R.c[0] + R.u[0] * s + R.n[0] * (o - R.d / 2), R.c[1] + R.u[1] * s + R.n[1] * (o - R.d / 2)], along = R => Math.atan2(R.u[1], R.u[0]), out = R => Math.atan2(R.n[1], R.n[0]);
    L.ent.forEach((R, k) => {                                          // at each staircase: a small bench, bicycle stands, a few shrubs
      const hw = R.w / 2;
      for (const [bs, bo, ba] of [[-hw + 1.1, R.d - 0.5, along(R) + Math.PI], [-hw + 0.45, R.d / 2 + 0.3, out(R)], [hw - 0.45, R.d / 2 + 0.3, out(R) + Math.PI]]) {   // beside the door; turned along the side when a path comes in
        const b = P2(R, bs, bo); if (benchFree(b[0], b[1], ba)) { add.bench(b[0], b[1], ba); break; }
      }
      for (let q = 0; q < 4 && hw - 0.5 - q * 0.8 > -hw + 2.3; q++) { const p = P2(R, hw - 0.5 - q * 0.8, R.d * 0.55); if (onPath(p[0], p[1], 0.5)) continue; inst.push({ k: "stand", x: p[0], y: p[1], a: out(R), v: 0 }); }   // stands only: no bikes at the entrances
      for (const sg of [-1, 1]) { const p = P2(R, sg * (hw + 0.7), R.d - 0.6); if (ldInPoly(p[0], p[1], Z) && !onPath(p[0], p[1], 0.3)) add.bush(p[0], p[1], 0.7, ldH(k, sg + 5, seed)); const p2 = P2(R, sg * (hw + 1.4), R.d - 1.4); if (ldInPoly(p2[0], p2[1], Z) && !onPath(p2[0], p2[1], 0.3)) add.bush(p2[0], p2[1], 0.5, ldH(k, sg + 7, seed)); }
    });
    L.cafe.forEach((R, k) => {                                         // cafe terraces: tables with chairs, umbrellas, guests
      const rows = R.d >= 4 ? [1.3, R.d - 1.2] : [R.d / 2], n = Math.max(1, Math.floor((R.w - 0.6) / 2.4)), st = -((n - 1) * 2.4) / 2;
      rows.forEach((o, ri) => { for (let q = 0; q < n; q++) { const s = st + q * 2.4 + (ri ? 1.2 * (q % 2 ? 0 : 0) : 0), p = P2(R, s, o), r = ldH(k * 31 + q, ri, seed + 13);
        inst.push({ k: "table", x: p[0], y: p[1], a: along(R) + (r - 0.5) * 0.4, v: 0 });
        if ((q + ri) % 2 === 0) inst.push({ k: "umbrella", x: p[0], y: p[1], a: 0, v: 0 });
        if (e.people && r < 0.65 * ppl) { person(p[0] + R.u[0] * 0.6, p[1] + R.u[1] * 0.6, along(R) + Math.PI, r * 97); if (r < 0.3 * ppl) person(p[0] - R.u[0] * 0.6, p[1] - R.u[1] * 0.6, along(R), r * 53); } } });
    });
    const nearBench = (x, y, m) => benches.some(b => Math.hypot(b[0] - x, b[1] - y) < 1.2 + m);
    const G = ldGreen(greens, { terr: L.ter, junc: [], clip: (x, y) => ldInPoly(x, y, Z), avoid: (x, y, m) => onPath(x, y, m) || onTer(x, y, m) || onPlay(x, y, m) || nearBench(x, y, m) }, seed, e, add);
    const draw = ctx => {
      ctx.save(); pathOf(ctx, Z); ctx.closePath(); ctx.clip();
      G.draw(ctx);
      for (const s of play) if (s.s === "play") fillRing(ctx, s.P, LD_PLAYCOL, LD_COL.edge);
      for (const dr of terrDraw) dr(ctx);
      if (!apt && near.length) {                                      // terrace strip: the zone within d metres of a touching building
        ctx.fillStyle = ctx.strokeStyle = LD_COL.terrace; ctx.lineWidth = 2 * d; ctx.lineJoin = "round";
        for (const B of near) for (let i = 0; i < B.t.length; i += 6) { const t = B.t; ctx.beginPath(); ctx.moveTo(t[i], t[i + 1]); ctx.lineTo(t[i + 2], t[i + 3]); ctx.lineTo(t[i + 4], t[i + 5]); ctx.closePath(); ctx.fill(); ctx.stroke(); }
      }
      ctx.lineCap = ctx.lineJoin = "round";
      for (const p of all) { if (p.stones) continue; pathOf(ctx, p.P); ctx.strokeStyle = LD_COL.edge; ctx.lineWidth = p.w + 0.16; ctx.stroke(); }
      for (const p of all) { if (p.stones) continue; pathOf(ctx, p.P); ctx.strokeStyle = LD_COL.path; ctx.lineWidth = p.w; ctx.stroke(); }
      for (const J of autoJoin) { ctx.beginPath(); J.forEach((p, i) => i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])); ctx.closePath(); ctx.fillStyle = LD_COL.path; ctx.fill(); }   // rounded where the auto paths meet
      for (const p of all) if (p.stones) ldAlong(p.P, 0.72, 0.36, (x, y, dx, dy) => {   // stepping stones: a slab every 0.72 m
        const w = Math.max(0.45, p.w) / 2, d = 0.22, c = (sx, sy) => [x + dx * sy - dy * sx, y + dy * sy + dx * sx];
        fillRing(ctx, [c(-w, -d), c(w, -d), c(w, d), c(-w, d)], LD_COL.path, LD_COL.edge);
      });
      for (const R of L.ent) {                                         // entrance zone: paving with joints
        fillRing(ctx, R.pts, LD_COL.paving, LD_COL.edge);
        ctx.save(); pathOf(ctx, R.pts); ctx.closePath(); ctx.clip(); ctx.strokeStyle = LD_COL.joint; ctx.lineWidth = 0.05; ctx.beginPath();
        for (let s = -R.w / 2; s <= R.w / 2; s += 0.6) { ctx.moveTo(R.c[0] + R.u[0] * s - R.n[0] * R.d, R.c[1] + R.u[1] * s - R.n[1] * R.d); ctx.lineTo(R.c[0] + R.u[0] * s + R.n[0] * R.d, R.c[1] + R.u[1] * s + R.n[1] * R.d); }
        ctx.stroke(); ctx.restore();
      }
      ldTerDraw(ctx, L);
      ctx.restore();
    };
    for (const h of L.hedge) inst.push({ k: "hedge", ...h, v: 0 });
    const bb = ldBB([Z]);
    if (e.people) {
      for (const [n, p] of all.entries()) ldAlong(p.P, 3, 1.5, (x, y, dx, dy, s) => {
        const r = ldH(s * 10, n, seed); if (r > 0.18 * ppl) return;
        const off = (ldH(s * 10, n, seed + 1) - 0.5) * p.w * 0.6, X = x - dy * off, Y = y + dx * off;
        if (ldInPoly(X, Y, Z)) person(X, Y, Math.atan2(dy, dx) + (r < 0.09 * ppl ? Math.PI : 0), r * 50);
      });
      if (apt) {
        L.ter.forEach((R, k) => { const r = ldH(k, 7, seed); if (r < 0.35 * ppl) person(R.c[0] + R.u[0] * (r - 0.17) * 4, R.c[1] + R.u[1] * (r - 0.17) * 4, Math.atan2(-R.n[1], -R.n[0]) + r * 3, r * 50); });
        L.ent.forEach((R, k) => { for (let q = 0; q < 2; q++) { const r = ldH(k, q, seed + 2); if (r < 0.6 * ppl) person(R.c[0] + R.u[0] * (r - 0.3) * R.w, R.c[1] + R.u[1] * (r - 0.3) * R.w, r * 6.283, r * 70); } });
      } else if (near.length) ldGrid(bb, 3, seed + 5, (x, y, r, s) => { if (r < 0.15 * ppl && ldInPoly(x, y, Z) && onTer(x, y, 0) && !ldNearBld(x, y, 0.6, near)) person(x, y, s * 6.283, s); });
      ldGrid(bb, 7, seed + 9, (x, y, r, s) => { const R = G.regAt(x, y); if (r < 0.07 * ppl && R && !G.lushAt(R, x, y) && ldInPoly(x, y, Z) && !onPath(x, y, 0.5) && !onTer(x, y, 0.5) && !onPlay(x, y, 0.5) && !ldNearBld(x, y, 1)) person(x, y, s * 6.283, s); });
    }
    if (e.bikes) for (const [n, p] of groupsP.entries()) if (p.w >= 2.4) ldAlong(p.P, 15, 6, (x, y, dx, dy, s) => {
      const r = ldH(s, n, seed + 3); if (r > 0.3) return;
      const off = (r < 0.15 ? 1 : -1) * p.w * 0.22, X = x - dy * off, Y = y + dx * off;
      if (ldInPoly(X, Y, Z)) bike(X, Y, Math.atan2(dy, dx) + (r < 0.15 ? 0 : Math.PI), r * 3);
    });
    // geo: the surfaces as shapes, for Site metrics (green areas): zone, green regions bottom to top, playgrounds, what is paved
    const geo = { Z, greens, play: play.filter(s => s.s === "play").map(s => s.P), terraces: terrs.map(s => s.P), paths: all.filter(p => !p.stones).map(p => ({ w: p.w, P: p.P })), rects: apt ? [...L.ter, ...L.ent, ...L.cafe] : [], strip: !apt && near.length ? { near, d } : null };
    ldEntCount.set(it.id, [L.ent.length, (it.gates || L.gates || []).length]);   // shown in the Entrances section (no second plan just for the count)
    { const el = typeof document !== "undefined" && document.querySelector(`[data-entcnt="${it.id}"]`); if (el) el.textContent = ldEntTxt(it.id); }
    return { bb, draw, inst, info: apt ? `${L.ter.length} terraces · ${L.ent.length} entr.${L.cafe.length ? ` · ${L.cafe.length} cafe` : ""}` : "", L, cover: [Z], geo };
  }

  if (it.kind === "plaza") {
    const S = (it.shapes || []).filter(s => s.pts?.length > 2).map(s => ({ t: s.t || "paved", s: s.s || "park", tt: s.tt || "res", P: (s.t === "green" || s.t === "water" || s.t === "play" || s.t === "terrace") ? ldFillet(ld2(s.pts), s.t === "water" ? s.r ?? 50 : s.r || 0, true) : ld2(s.pts) }));
    const paved = S.filter(s => s.t === "paved"), soft = S.filter(s => s.t !== "paved"), greens = S.filter(s => s.t === "green"), play = S.filter(s => s.t === "play");
    const inT = (x, y, t) => S.some(s => s.t === t && ldInPoly(x, y, s.P));
    let onTerP = () => false;                                         // set once the terraces are made
    const onPaved = (x, y, m) => paved.some(s => ldInPoly(x, y, s.P) && ldLineD(x, y, s.P, true) > m) && !soft.some(s => ldInPoly(x, y, s.P) || ldLineD(x, y, s.P, true) < m) && !onTerP(x, y, m);
    const bb = ldBB(S.map(s => s.P)), benches = [];
    const add = { tree, person, bike, bush: (x, y, r, v) => inst.push({ k: "bush", x, y, r, a: v * 6.283, v: Math.floor(v * 997) }),
      bench: (x, y, a, t) => { benches.push([x, y]); inst.push({ k: "bench", x, y, a, t, v: 0 }); },
      play: (t, x, y, a) => inst.push({ k: "play", t, x, y, a, v: 0 }), child: (x, y, a, r) => inst.push({ k: "person", x, y, a, sc: 0.62, v: Math.floor(r * 9973) }) };
    for (const b of (it.benchLines || []).filter(b => b.pts?.length > 1)) ldBenchLine(ld2(b.pts), add, b);
    for (const hl of (it.hedgeLines || []).filter(b => b.pts?.length > 1)) ldHedgeLine(ld2(hl.pts), inst, hl);
    if (e.benches !== false) for (const g of greens) for (let i = 0; i < g.P.length; i++) {      // benches on the paving along the green's edge, backs to the green
      const a = g.P[i], b = g.P[(i + 1) % g.P.length], len = Math.hypot(b[0] - a[0], b[1] - a[1]); if (len < 4) continue;
      const ux = (b[0] - a[0]) / len, uy = (b[1] - a[1]) / len, n = Math.floor((len - 3) / 7) + 1, st = (len - (n - 1) * 7) / 2;
      for (let k = 0; k < n; k++) {
        const s = st + k * 7, px = a[0] + ux * s, py = a[1] + uy * s;
        for (const sg of [1, -1]) { const X = px - uy * 0.75 * sg, Y = py + ux * 0.75 * sg; if (onPaved(X, Y, 0.4) && ldInPoly(px + uy * 0.75 * sg, py - ux * 0.75 * sg, g.P)) { add.bench(X, Y, Math.atan2(uy, ux) + (sg > 0 ? Math.PI : 0)); break; } }
      }
    }
    for (const s of play) ldPlayground(s.P, seed + 101, add);
    // terraces as in a courtyard: along the buildings that the paved shapes touch (per unit / random), cafes at shops; editable in the plan
    const T = { ...LD_TER(), ...(it.terrace || {}) }, L = { ter: [], ent: [], hedge: [], cafe: [] };
    if (T.on && T.mode !== "strip") for (const s of paved) {
      const near = ldTouching(s.P, 1.5); if (!near.length) continue;
      const r = ldTerraces(it, s.P, near, []), inSoft = R => soft.some(q => ldInPoly(R.c[0], R.c[1], q.P));
      const ter = r.ter.filter(R => !inSoft(R)); L.ter.push(...ter); L.cafe.push(...r.cafe.filter(R => !inSoft(R))); L.ent.push(...r.ent); L.hedge.push(...r.hedge.filter(h => ter.includes(h.ter)));
    }
    onTerP = (x, y, m) => [...L.ter, ...L.cafe].some(R => ldInPoly(x, y, R.pts) || ldLineD(x, y, R.pts, true) < m);
    {
      const P2 = (R, s, o) => [R.c[0] + R.u[0] * s + R.n[0] * (o - R.d / 2), R.c[1] + R.u[1] * s + R.n[1] * (o - R.d / 2)], along = R => Math.atan2(R.u[1], R.u[0]);
      L.cafe.forEach((R, k) => {                                       // cafe terraces: tables with chairs, umbrellas, guests
        const rows = R.d >= 4 ? [1.3, R.d - 1.2] : [R.d / 2], n = Math.max(1, Math.floor((R.w - 0.6) / 2.4)), st = -((n - 1) * 2.4) / 2;
        rows.forEach((o, ri) => { for (let q = 0; q < n; q++) { const p = P2(R, st + q * 2.4, o), r = ldH(k * 31 + q, ri, seed + 13);
          inst.push({ k: "table", x: p[0], y: p[1], a: along(R) + (r - 0.5) * 0.4, v: 0 });
          if ((q + ri) % 2 === 0) inst.push({ k: "umbrella", x: p[0], y: p[1], a: 0, v: 0 });
          if (e.people && r < 0.65 * ppl) { person(p[0] + R.u[0] * 0.6, p[1] + R.u[1] * 0.6, along(R) + Math.PI, r * 97); if (r < 0.3 * ppl) person(p[0] - R.u[0] * 0.6, p[1] - R.u[1] * 0.6, along(R), r * 53); } } });
      });
      if (e.people) L.ter.forEach((R, k) => { const r = ldH(k, 7, seed); if (r < 0.35 * ppl) person(R.c[0] + R.u[0] * (r - 0.17) * 4, R.c[1] + R.u[1] * (r - 0.17) * 4, Math.atan2(-R.n[1], -R.n[0]) + r * 3, r * 50); });
      for (const h of L.hedge) inst.push({ k: "hedge", ...h, v: 0 });
    }
    const terrDraw = new Map(S.filter(s => s.t === "terrace").map((s, k) => [s, ldTerrArea(s.P, s.tt, seed + 211 + k, inst, person, e, ppl)]));
    const nearBench = (x, y, m) => benches.some(b => Math.hypot(b[0] - x, b[1] - y) < 1.2 + m);
    const G = ldGreen(greens.map(g => ({ s: g.s, P: g.P })), { terr: [], junc: [], avoid: (x, y, m) => inT(x, y, "water") || inT(x, y, "play") || inT(x, y, "terrace") || nearBench(x, y, m) }, seed, e, add);
    const draw = ctx => {
      for (const s of paved) {
        fillRing(ctx, s.P, LD_COL.paving, LD_COL.edge);
        ctx.save(); pathOf(ctx, s.P); ctx.closePath(); ctx.clip(); ctx.strokeStyle = LD_COL.joint; ctx.lineWidth = 0.05;    // paving joints every 1.2 m
        const b = ldBB([s.P]); ctx.beginPath();
        for (let x = Math.floor(b[0] / 1.2) * 1.2; x <= b[2]; x += 1.2) { ctx.moveTo(x, b[1]); ctx.lineTo(x, b[3]); }
        for (let y = Math.floor(b[1] / 1.2) * 1.2; y <= b[3]; y += 1.2) { ctx.moveTo(b[0], y); ctx.lineTo(b[2], y); }
        ctx.stroke(); ctx.restore();
      }
      ldTerDraw(ctx, L);
      for (const s of S) if (s.t === "water") fillRing(ctx, s.P, LD_COL.water, LD_COL.edge); else if (s.t === "green") G.draw(ctx, s); else if (s.t === "play") fillRing(ctx, s.P, LD_PLAYCOL, LD_COL.edge); else if (s.t === "terrace") terrDraw.get(s)(ctx);
    };
    if (e.trees && e.grid) ldGrid(bb, e.sp || 8, seed + 77, (x, y, r, s) => { if (onPaved(x, y, 2) && !ldNearBld(x, y, 3)) tree(x, y, e.h || 9, e.d || 6, Math.min(s, 0.7)); }, 0);
    if (e.people) {
      const amt = ppl;
      if (e.groups !== false) ldGrid(bb, 9, seed + 5, (x, y, r, s) => {                 // groups of people talking: 2 to 6 in a loose ring
        if (r > 0.3 * amt || !onPaved(x, y, 1.6) || ldNearBld(x, y, 2) || nearBench(x, y, 1)) return;
        const n = 2 + Math.floor(ldH(x * 7, y * 7, seed) * Math.min(5, 2 + amt)), a0 = s * 6.283;
        for (let k = 0; k < n; k++) { const a = a0 + k / n * 6.283 + (ldH(k, x, seed) - 0.5) * 0.6, rr = 0.45 + 0.12 * n + 0.2 * ldH(y, k, seed); const X = x + Math.cos(a) * rr, Y = y + Math.sin(a) * rr; if (onPaved(X, Y, 0.3)) person(X, Y, a + Math.PI + (ldH(k, y, seed) - 0.5) * 0.5, ldH(k, x, seed + 3)); }
      }, 0.8);
      ldGrid(bb, 4.5, seed + 6, (x, y, r, s) => { if (r < 0.1 * amt && onPaved(x, y, 0.5) && !ldNearBld(x, y, 0.8) && !nearBench(x, y, 0.5)) person(x, y, s * 6.283, s); });
      benches.forEach((b, k) => { const r = ldH(k, 11, seed); if (r < 0.3 * amt) person(b[0], b[1], 0, r * 31); });
    }
    if (e.bikes) ldGrid(bb, 14, seed + 8, (x, y, r, s) => { if (r < 0.25 && onPaved(x, y, 1.5) && !ldNearBld(x, y, 2)) bike(x, y, s * 6.283, s); });
    ldEntCount.set(it.id, [L.ter.length + L.cafe.length, 0]);
    return { bb, draw, inst, L, info: L.ter.length + L.cafe.length ? `${L.ter.length} terraces${L.cafe.length ? ` · ${L.cafe.length} cafe` : ""}` : "", cover: S.map(s => s.P), geo: { greens: greens.map(g => ({ s: g.s, P: g.P })), play: play.map(s => s.P), water: S.filter(s => s.t === "water").map(s => s.P), terraces: L.ter.map(R => R.pts) } };
  }

  if (it.kind === "street") {
    const L = ld2(it.line); if (L.length < 2) return null;
    const segs = L.length - 1, seg = i => ldPf(it.seg?.[i]);
    // runs: neighbouring segments with the same profile
    const runs = []; for (let i = 0; i < segs; i++) { const p = seg(i); if (runs.length && runs[runs.length - 1].p === p) runs[runs.length - 1].i1 = i + 1; else runs.push({ p, i0: i, i1: i + 1 }); }
    const bands = [];                                              // per run and field: left offset, right offset
    for (const r of runs) {
      const F = r.p.fields, W = F.reduce((a, f) => a + f.w, 0);
      let ref = W / 2;
      if ((r.p.centre || "road") === "road") { let a = 0, s = null, t = null; F.forEach(f => { if (f.t === "traffic") { if (s == null) s = a; t = a + f.w; } a += f.w; }); if (s != null) ref = (s + t) / 2; }
      let a = 0;
      F.forEach((f, k) => { bands.push({ r, f, k, o0: ref - a, o1: ref - a - f.w, side: (ref - a - f.w / 2) > 0 ? 1 : -1 }); a += f.w; });
    }
    const sub = r => L.slice(r.i0, r.i1 + 1);
    const draw = ctx => {
      ctx.lineJoin = "miter";
      for (const B of bands) {
        const A = ldOffset(L, B.o0, B.r.i0, B.r.i1), C = ldOffset(L, B.o1, B.r.i0, B.r.i1);
        fillRing(ctx, [...A, ...C.reverse()], (LD_FT[B.f.t] || LD_FT.pavement).col);
      }
      for (const B of bands) {                                      // markings
        const f = B.f, mid = (B.o0 + B.o1) / 2;
        ctx.strokeStyle = LD_COL.mark; ctx.setLineDash([]);
        if (f.t === "traffic") {
          const n = Math.max(1, f.lanes || 1);
          ctx.lineWidth = 0.12; ctx.setLineDash([3, 6]);
          for (let k = 1; k < n; k++) { pathOf(ctx, ldOffset(L, B.o0 - f.w * k / n, B.r.i0, B.r.i1)); ctx.stroke(); }
          ctx.setLineDash([]); ctx.lineWidth = 0.1;
          for (const o of [B.o0 - 0.25, B.o1 + 0.25]) { pathOf(ctx, ldOffset(L, o, B.r.i0, B.r.i1)); ctx.stroke(); }
        } else if (f.t === "bike") {
          ctx.lineWidth = 0.1; ctx.setLineDash([1, 1.5]); pathOf(ctx, ldOffset(L, mid, B.r.i0, B.r.i1)); ctx.stroke(); ctx.setLineDash([]);
        } else if (f.t === "parking") {
          ctx.lineWidth = 0.1; const P = ldOffset(L, mid, B.r.i0, B.r.i1);
          ldAlong(P, 6, 0, (x, y, dx, dy) => { const h = f.w / 2; ctx.beginPath(); ctx.moveTo(x - dy * h, y + dx * h); ctx.lineTo(x + dy * h, y - dx * h); ctx.stroke(); });
        }
      }
      ctx.strokeStyle = LD_COL.kerb; ctx.lineWidth = 0.1; ctx.setLineDash([]);
      for (const r of runs) {                                       // kerbs: where kerb heights change
        const Bs = bands.filter(b => b.r === r);
        Bs.forEach((b, k) => {
          const prev = Bs[k - 1]?.f.kerb ?? b.f.kerb, here = b.f.kerb ?? 0;
          if (k === 0 || Math.abs(prev - here) > 0.01) { pathOf(ctx, ldOffset(L, b.o0, r.i0, r.i1)); ctx.stroke(); }
          if (k === Bs.length - 1) { pathOf(ctx, ldOffset(L, b.o1, r.i0, r.i1)); ctx.stroke(); }
        });
      }
    };
    let n = 0;
    for (const B of bands) {
      const f = B.f, mid = (B.o0 + B.o1) / 2, P = ldOffset(L, mid, B.r.i0, B.r.i1), key = n++;
      const treeAt = [];
      if (f.tree?.on) {
        const rows = Math.max(1, f.tree.rows || 1);
        for (let q = 0; q < rows; q++) {
          const o = B.o0 - f.w * (q + 0.5) / rows, PP = ldOffset(L, o, B.r.i0, B.r.i1), sp = Math.max(3, f.tree.sp || 8);
          ldAlong(PP, sp, sp / 2, (x, y, dx, dy, s) => { treeAt.push([x, y]); tree(x, y, f.tree.h || 8, f.tree.d || 5, Math.min(0.7, ldH(s, key, seed))); });
        }
      }
      const along = (dx, dy) => Math.atan2(dy, dx), back = B.side > 0 ? Math.PI : 0;   // right-hand traffic: lanes left of the centre run against the line
      if (f.t === "traffic" && e.cars) {
        const ln = Math.max(1, f.lanes || 1);
        for (let k = 0; k < ln; k++) {
          const o = B.o0 - f.w * (k + 0.5) / ln, dir = o > 0 ? Math.PI : 0;
          ldAlong(ldOffset(L, o, B.r.i0, B.r.i1), 9, 4, (x, y, dx, dy, s) => { const r = ldH(s, k + key * 7, seed + 11); if (r < 0.22) car(x, y, along(dx, dy) + dir, r * 4.5); });
        }
      }
      if (f.t === "parking" && e.cars) ldAlong(P, 6, 3, (x, y, dx, dy, s) => { const r = ldH(s, key, seed + 12); if (r < (e.occ ?? 0.6) && !treeAt.some(t => Math.hypot(t[0] - x, t[1] - y) < 3.5)) car(x, y, along(dx, dy) + back, r / (e.occ || 1)); });
      if (f.t === "bike" && e.bikes) ldAlong(P, 18, 7, (x, y, dx, dy, s) => { const r = ldH(s, key, seed + 13); if (r < 0.45) { const o = (r < 0.22 ? 1 : -1) * f.w * 0.2; bike(x - dy * o, y + dx * o, along(dx, dy) + (r < 0.22 ? Math.PI : 0), r * 2); } });
      if ((f.t === "pavement" || f.t === "setback" || f.t === "furniture") && e.people && f.w >= 1)
        ldAlong(P, 4, 2, (x, y, dx, dy, s) => { const r = ldH(s, key, seed + 14); if (r < 0.22 * ppl) { const o = (ldH(s, key, seed + 15) - 0.5) * (f.w - 0.8); person(x - dy * o, y + dx * o, along(dx, dy) + (r < 0.11 * ppl ? Math.PI : 0), r * 40); } });
    }
    const W = Math.max(...land.profiles.map(p => p.fields.reduce((a, f) => a + f.w, 0)), 10);
    const geo = { planting: bands.filter(B => B.f.t === "planting").map(B => [...ldOffset(L, B.o0, B.r.i0, B.r.i1), ...ldOffset(L, B.o1, B.r.i0, B.r.i1).reverse()]) };
    return { bb: ldBB([L], W), draw, inst, runs, geo };
  }

  if (it.kind === "parking") {
    const Z = ld2(it.zone); if (Z.length < 3) return null;
    let best = 0, ang = 0;
    for (let i = 0; i < Z.length; i++) { const a = Z[i], b = Z[(i + 1) % Z.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]); if (l > best) { best = l; ang = Math.atan2(b[1] - a[1], b[0] - a[0]); } }
    ang += (it.turn ? Math.PI / 2 : 0);
    const ux = Math.cos(ang), uy = Math.sin(ang), vx = -uy, vy = ux, bw = 2.5, bl = 5, aisle = 6;
    const W = (u, v) => [u * ux + v * vx, u * uy + v * vy];
    const U = Z.map(p => p[0] * ux + p[1] * uy), V = Z.map(p => p[0] * vx + p[1] * vy);
    const u0 = Math.min(...U), u1 = Math.max(...U), v0 = Math.min(...V), v1 = Math.max(...V), every = Math.max(0, Math.round(it.trees ?? 6));
    const bays = [], islands = [];
    for (let c = v0 + 0.5, row = 0; c + bl <= v1; c += 2 * bl + aisle) {
      for (const [va, vb, face] of [[c, c + bl, 1], [c + bl + aisle, c + 2 * bl + aisle, -1]]) {
        if (vb > v1) continue;
        let k = 0;
        for (let u = u0 + 0.5; u + bw <= u1; u += bw) {
          const cs = [W(u, va), W(u + bw, va), W(u + bw, vb), W(u, vb)];
          if (!cs.every(p => ldInPoly(p[0], p[1], Z))) { k = 0; continue; }
          const isle = every > 0 && k % (every + 1) === every;
          (isle ? islands : bays).push({ cs, c: W(u + bw / 2, (va + vb) / 2), face, row, k });
          k++;
        }
        row++;
      }
    }
    const draw = ctx => {
      fillRing(ctx, Z, LD_COL.asphalt, LD_COL.kerb);
      for (const b of islands) fillRing(ctx, b.cs, LD_COL.island);
      ctx.strokeStyle = LD_COL.mark; ctx.lineWidth = 0.12;
      for (const b of [...bays, ...islands]) { ctx.beginPath(); ctx.moveTo(...b.cs[0]); ctx.lineTo(...b.cs[3]); ctx.moveTo(...b.cs[1]); ctx.lineTo(...b.cs[2]); ctx.stroke(); }
    };
    const a0 = Math.atan2(vy, vx);
    for (const b of bays) { const r = ldH(b.row, b.k, seed); if (e.cars !== false && r < (e.occ ?? 0.6)) car(b.c[0], b.c[1], a0 + (b.face > 0 ? Math.PI : 0) + (ldH(b.k, b.row, seed) - 0.5) * 0.06, r / (e.occ || 1)); }
    if (e.trees !== false) for (const b of islands) tree(b.c[0], b.c[1], e.h || 9, e.d || 6, Math.min(0.7, ldH(b.k, b.row, seed + 2)));
    if (e.people) for (const b of bays) { const r = ldH(b.k, b.row, seed + 4); if (r < 0.04 * ppl) person(b.c[0] + ux * 1.6, b.c[1] + uy * 1.6, ang + r * 80, r * 30); }
    return { bb: ldBB([Z]), draw, inst, info: `${bays.length} bays` };
  }
  return null;
}

// ---------- entourage models (simple meshes, built once per kind and size) ----------
// a model: positions (local metres, facing +x, standing on z = 0), a colour slot and a shade per vertex
const LD_SLOT = { trunk: 0, crown: 1, head: 2, top: 3, legs: 4, body: 5, glass: 6, wheel: 7, frame: 8 };
function ldBuilder() {
  const p = [], s = [], f = [];
  const tri = (a, b, c, slot, sh = 1) => { p.push(...a, ...b, ...c); s.push(slot, slot, slot); f.push(sh, sh, sh); };
  const quad = (a, b, c, d, slot, sh) => { tri(a, b, c, slot, sh); tri(a, c, d, slot, sh); };
  const box = (x0, y0, z0, x1, y1, z1, slot) => {
    const v = (i, j, k) => [i ? x1 : x0, j ? y1 : y0, k ? z1 : z0];
    quad(v(0,0,0), v(0,1,0), v(1,1,0), v(1,0,0), slot, 0.8);      // bottom
    quad(v(0,0,1), v(1,0,1), v(1,1,1), v(0,1,1), slot, 1.05);     // top
    quad(v(0,0,0), v(1,0,0), v(1,0,1), v(0,0,1), slot);           // -y
    quad(v(1,1,0), v(0,1,0), v(0,1,1), v(1,1,1), slot);           // +y
    quad(v(0,1,0), v(0,0,0), v(0,0,1), v(0,1,1), slot);           // -x
    quad(v(1,0,0), v(1,1,0), v(1,1,1), v(1,0,1), slot);           // +x
  };
  const cyl = (cx, cy, z0, z1, r0, r1, n, slot) => {                 // upright, r1 = 0 for a cone
    const P = (r, z, i) => [cx + r * Math.cos(i / n * 6.2832), cy + r * Math.sin(i / n * 6.2832), z];
    for (let i = 0; i < n; i++) {
      if (r1 > 0) quad(P(r0, z0, i), P(r0, z0, i + 1), P(r1, z1, i + 1), P(r1, z1, i), slot); else tri(P(r0, z0, i), P(r0, z0, i + 1), [cx, cy, z1], slot);
      tri([cx, cy, z0], P(r0, z0, i + 1), P(r0, z0, i), slot, 0.8);
      if (r1 > 0) tri([cx, cy, z1], P(r1, z1, i), P(r1, z1, i + 1), slot, 1.05);
    }
  };
  const wheel = (cx, cz, y0, y1, r, n, slot) => {                     // axis along y
    const P = (y, i) => [cx + r * Math.cos(i / n * 6.2832), y, cz + r * Math.sin(i / n * 6.2832)];
    for (let i = 0; i < n; i++) { quad(P(y0, i + 1), P(y0, i), P(y1, i), P(y1, i + 1), slot); tri([cx, y0, cz], P(y0, i), P(y0, i + 1), slot); tri([cx, y1, cz], P(y1, i + 1), P(y1, i), slot); }
  };
  const ball = (cx, cy, cz, rx, ry, rz, sub, slot, top = 0.25) => {  // icosphere; lighter towards the top
    const t = (1 + Math.sqrt(5)) / 2;
    let V = [[-1,t,0],[1,t,0],[-1,-t,0],[1,-t,0],[0,-1,t],[0,1,t],[0,-1,-t],[0,1,-t],[t,0,-1],[t,0,1],[-t,0,-1],[-t,0,1]].map(v => { const l = Math.hypot(...v); return v.map(c => c / l); });
    let F = [[0,11,5],[0,5,1],[0,1,7],[0,7,10],[0,10,11],[1,5,9],[5,11,4],[11,10,2],[10,7,6],[7,1,8],[3,9,4],[3,4,2],[3,2,6],[3,6,8],[3,8,9],[4,9,5],[2,4,11],[6,2,10],[8,6,7],[9,8,1]];
    for (let k = 0; k < sub; k++) {
      const mid = new Map(), m = (a, b) => { const key = a < b ? a + "," + b : b + "," + a; if (!mid.has(key)) { const v = V[a].map((c, i) => (c + V[b][i]) / 2), l = Math.hypot(...v); V.push(v.map(c => c / l)); mid.set(key, V.length - 1); } return mid.get(key); };
      const G = []; for (const [a, b, c] of F) { const ab = m(a, b), bc = m(b, c), ca = m(c, a); G.push([a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]); } F = G;
    }
    const W = v => [cx + v[0] * rx, cy + v[1] * ry, cz + v[2] * rz];
    for (const [a, b, c] of F) tri(W(V[a]), W(V[b]), W(V[c]), slot, 1 + top * ((V[a][2] + V[b][2] + V[c][2]) / 3));
  };
  const triO = (a, b, c, slot, ctr, sh = 1) => {                    // a triangle turned to face away from ctr (lofted shapes)
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const gx = (a[0] + b[0] + c[0]) / 3 - ctr[0], gy = (a[1] + b[1] + c[1]) / 3 - ctr[1], gz = (a[2] + b[2] + c[2]) / 3 - ctr[2];
    if (nx * gx + ny * gy + nz * gz < 0) tri(a, c, b, slot, sh); else tri(a, b, c, slot, sh);
  };
  const tube = (pts, rad, n, slot) => {                              // faceted tube through points; rad: [across, along-forward] half sizes
    const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], cr = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], nm = a => { const l = Math.hypot(...a) || 1; return a.map(v => v / l); };
    const rings = pts.map((p, i) => {
      const d = nm(sub(pts[Math.min(i + 1, pts.length - 1)], pts[Math.max(i - 1, 0)])), ref = Math.abs(d[2]) > 0.9 ? [1, 0, 0] : [0, 0, 1];
      const e1 = nm(cr(d, ref)), e2 = cr(d, e1), [r1, r2] = rad[i];
      return Array.from({ length: n }, (_, k) => { const a = k / n * 6.2832 + Math.PI / n; return [0, 1, 2].map(j => p[j] + Math.cos(a) * r1 * e1[j] + Math.sin(a) * r2 * e2[j]); });
    });
    for (let i = 0; i + 1 < rings.length; i++) { const A = rings[i], C = rings[i + 1], ctr = [0, 1, 2].map(j => (pts[i][j] + pts[i + 1][j]) / 2);
      for (let k = 0; k < n; k++) { const k2 = (k + 1) % n; triO(A[k], A[k2], C[k2], slot, ctr); triO(A[k], C[k2], C[k], slot, ctr); } }
    const cap = (Rg, p, q) => { for (let k = 0; k < n; k++) triO(p, Rg[k], Rg[(k + 1) % n], slot, q); };
    cap(rings[0], pts[0], pts[1]); cap(rings[rings.length - 1], pts[pts.length - 1], pts[pts.length - 2]);
  };
  const loftX = (st, slotOf) => {                                    // stations along x: { x, P: [[y, z], ...] } (same count); slotOf(edge, segment)
    const m = st[0].P.length, V = (S, k) => [S.x, S.P[k][0], S.P[k][1]], cz = S => S.P.reduce((a, p) => a + p[1], 0) / m;
    for (let i = 0; i + 1 < st.length; i++) { const A = st[i], C = st[i + 1], ctr = [(A.x + C.x) / 2, 0, (cz(A) + cz(C)) / 2];
      for (let k = 0; k < m; k++) { const k2 = (k + 1) % m, sl = slotOf(k, i); triO(V(A, k), V(A, k2), V(C, k2), sl, ctr); triO(V(A, k), V(C, k2), V(C, k), sl, ctr); } }
    for (const [S, o] of [[st[0], st[1]], [st[st.length - 1], st[st.length - 2]]]) { const c = [S.x, 0, cz(S)], q = [o.x, 0, cz(o)]; for (let k = 0; k < m; k++) triO(c, V(S, k), V(S, (k + 1) % m), slotOf(-1, -1), q); }
  };
  return { tri, triO, quad, box, cyl, wheel, ball, tube, loftX, done: () => ({ p: new Float32Array(p), s: new Uint8Array(s), f: new Float32Array(f) }) };
}
const ldModels = new Map();
function ldModel(key, make) { if (!ldModels.has(key)) { const B = ldBuilder(); make(B); ldModels.set(key, B.done()); } return ldModels.get(key); }
function ldBikeModel(v) {
  v %= 2;
  return ldModel("bike:" + v, B => {
    const S = LD_SLOT;
    B.wheel(-0.55, 0.34, -0.025, 0.025, 0.34, 12, S.wheel); B.wheel(0.55, 0.34, -0.025, 0.025, 0.34, 12, S.wheel);
    B.box(-0.55, -0.025, 0.5, 0.55, 0.025, 0.56, S.frame); B.box(-0.2, -0.025, 0.34, -0.14, 0.025, 0.86, S.frame); B.box(0.45, -0.25, 0.9, 0.5, 0.25, 0.95, S.frame);
    B.box(-0.26, -0.15, 0.86, 0.06, 0.15, 1.42, S.top);                 // rider
    B.box(0.06, -0.24, 1.12, 0.48, -0.17, 1.2, S.top); B.box(0.06, 0.17, 1.12, 0.48, 0.24, 1.2, S.top);
    B.box(-0.12, -0.13, 0.36, 0.0, -0.03, 0.88, S.legs); B.box(0.02, 0.03, 0.4, 0.14, 0.13, 0.88, S.legs);
    B.ball(0.02 + v * 0.03, 0, 1.56, 0.1, 0.1, 0.12, 1, S.head, 0);
  });
}
function ldBenchModel() {
  return ldModel("bench", B => {                                     // 1.8 m, seat 0.45 m high, back on +y
    const S = LD_SLOT; B.box(-0.9, -0.22, 0.42, 0.9, 0.22, 0.47, S.frame); B.box(-0.9, 0.18, 0.47, 0.9, 0.24, 0.85, S.frame);
    for (const x of [-0.75, 0.75]) B.box(x - 0.04, -0.2, 0, x + 0.04, 0.2, 0.42, S.wheel);
  });
}
function ldStandModel() { return ldModel("stand", B => { const S = LD_SLOT; B.box(-0.38, -0.03, 0, -0.33, 0.03, 0.8, S.frame); B.box(0.33, -0.03, 0, 0.38, 0.03, 0.8, S.frame); B.box(-0.38, -0.03, 0.75, 0.38, 0.03, 0.8, S.frame); }); }
function ldTableModel() { return ldModel("table", B => { const S = LD_SLOT; B.cyl(0, 0, 0, 0.72, 0.04, 0.04, 6, S.wheel); B.cyl(0, 0, 0.72, 0.76, 0.38, 0.38, 8, S.frame); for (const x of [-0.6, 0.6]) { B.box(x - 0.2, -0.2, 0.42, x + 0.2, 0.2, 0.46, S.frame); B.box(x + (x < 0 ? -0.22 : 0.18), -0.2, 0.46, x + (x < 0 ? -0.18 : 0.22), 0.2, 0.85, S.frame); for (const dy of [-0.16, 0.16]) B.box(x - 0.02, dy - 0.02, 0, x + 0.02, dy + 0.02, 0.42, S.wheel); } }); }
function ldUmbrellaModel() { return ldModel("umbrella", B => { const S = LD_SLOT; B.cyl(0, 0, 0.76, 2.25, 0.03, 0.03, 5, S.wheel); B.cyl(0, 0, 2.05, 2.5, 1.35, 0, 6, S.body); B.cyl(0, 0, 2.05, 2.05, 1.35, 0.01, 6, S.body); }); }
function ldTreeModel(t, h, d, v) {                   // low-poly trees like a model shop's: faceted crowns on simple trunks
  h = Math.max(3, Math.round(h)); d = Math.max(1.5, Math.round(d * 2) / 2); v %= 5;
  return ldModel(`tree2:${t}:${h}:${d}:${v}`, B => {
    const S = LD_SLOT, r = d / 2;
    if (t === "conifer") { B.cyl(0, 0, 0, h * 0.25, 0.1 + h * 0.008, 0.08, 6, S.trunk); B.cyl(0, 0, h * 0.18, h, r * 0.85, 0, 9, S.crown); B.cyl(0, 0, h * 0.12, h * 0.62, r, 0, 9, S.crown); return; }
    const tr = 0.08 + h * 0.01;
    if (t === "column") {                                                // tall narrow crown, short trunk
      const ht = h * 0.16, rz = (h - ht) / 2;
      B.cyl(0, 0, 0, ht + rz * 0.3, tr, tr * 0.7, 6, S.trunk); B.ball(0, 0, ht + rz, r * 0.5, r * 0.5, rz, 1, S.crown, 0.2); return;
    }
    const kind = ["cluster", "lollipop", "birch", "umbrella", "cloud"][v];
    if (kind === "lollipop") {                                           // one round crown on a straight stem
      const cr = Math.min(r * 0.8, h * 0.32), cz = h - cr;
      B.cyl(0, 0, 0, cz, tr * 0.8, tr * 0.6, 6, S.trunk); B.ball(0, 0, cz, cr, cr, cr, 1, S.crown, 0.25); return;
    }
    if (kind === "birch") {                                              // two or three thin pale stems, small round clumps
      const stems = [[0.15, 0.05], [-0.2, 0.12], [0.05, -0.22]];
      stems.forEach(([dx, dy], k) => { const top = [dx * r * 1.4, dy * r * 1.4, h * (0.86 - k * 0.06)]; B.tube([[dx * 0.3, dy * 0.3, 0], [dx * r * 0.6, dy * r * 0.6, h * 0.45], top], [[tr * 0.6, tr * 0.6], [tr * 0.5, tr * 0.5], [tr * 0.3, tr * 0.3]], 5, S.trunk); });
      const C = [[0, 0, 0.82], [0.45, 0.2, 0.68], [-0.4, 0.3, 0.7], [0.1, -0.45, 0.62], [-0.25, -0.2, 0.9], [0.35, -0.15, 0.95], [-0.45, -0.05, 0.52]];
      for (const [x, y, z] of C) B.ball(x * r, y * r, z * h, r * 0.32, r * 0.32, r * 0.34, 0, S.crown, 0.3);
      return;
    }
    if (kind === "umbrella") {                                           // a forked trunk, a wide flat crown in layers
      const z0 = h * 0.5;
      B.tube([[0, 0, 0], [0.05, 0, z0 * 0.6], [0, 0, z0]], [[tr, tr], [tr * 0.85, tr * 0.85], [tr * 0.75, tr * 0.75]], 6, S.trunk);
      for (const [x, y] of [[0.55, 0.15], [-0.5, 0.2], [0.05, -0.5]]) B.tube([[0, 0, z0 * 0.95], [x * r * 0.7, y * r * 0.7, h * 0.74]], [[tr * 0.6, tr * 0.6], [tr * 0.35, tr * 0.35]], 5, S.trunk);
      B.ball(-r * 0.2, 0, h * 0.8, r * 0.75, r * 0.6, h * 0.12, 1, S.crown, 0.2);
      B.ball(r * 0.35, r * 0.15, h * 0.86, r * 0.6, r * 0.5, h * 0.11, 0, S.crown, 0.2);
      B.ball(r * 0.05, -r * 0.3, h * 0.9, r * 0.5, r * 0.45, h * 0.09, 0, S.crown, 0.2);
      return;
    }
    // cluster (and cloud: rounder, fewer, an olive tone given by the palette): a trunk that forks, several round lumps
    const ht = h * 0.38, top = h, cz = ht + (top - ht) * 0.55;
    B.tube([[0, 0, 0], [0, 0, ht]], [[tr, tr], [tr * 0.8, tr * 0.8]], 6, S.trunk);
    const L = kind === "cloud" ? [[0, 0, 0.8, 0.5], [0.5, 0.15, 0.55, 0.42], [-0.45, -0.2, 0.5, 0.4], [0.05, 0.45, 0.42, 0.38]] : [[0, 0, 0.85, 0.48], [0.55, 0.1, 0.6, 0.42], [-0.5, 0.25, 0.62, 0.4], [0.1, -0.5, 0.55, 0.4], [-0.3, -0.35, 0.78, 0.36]];
    for (const [x, y, z, rr] of L) {
      const p = [x * r * 0.9, y * r * 0.9, ht + (top - ht) * z - rr * r * 0.2];
      if (x || y) B.tube([[0, 0, ht * 0.95], [p[0] * 0.7, p[1] * 0.7, p[2] - rr * r * 0.6]], [[tr * 0.55, tr * 0.55], [tr * 0.3, tr * 0.3]], 5, S.trunk);
      B.ball(p[0], p[1], p[2], rr * r * 1.1, rr * r * 1.1, Math.min(rr * r * 1.1, (top - ht) * 0.32), 1, S.crown, 0.25);
    }
    void cz;
  });
}
function ldBushModel(r, v) {                         // shrubs: a faceted ball, a layered mound, a low star plant, a grass tuft
  r = Math.max(0.3, Math.round(r * 5) / 5); v %= 4;
  return ldModel(`bush2:${r}:${v}`, B => {
    const S = LD_SLOT.crown;
    if (v === 0) { B.ball(0, 0, r * 0.62, r, r * 0.95, r * 0.68, 0, S, 0.3); return; }
    if (v === 1) { for (let k = 0; k < 3; k++) { const rr = r * (1 - k * 0.24), z0 = k * r * 0.28; B.cyl(0, 0, z0, z0 + r * 0.3, rr, rr * 0.8, 7, S); } return; }
    if (v === 2) {                                                       // five pointed leaves round a raised middle
      const c = [0, 0, r * 0.42], ctr = [0, 0, -r];
      for (let k = 0; k < 6; k++) { const a = k / 6 * 6.283, tip = [Math.cos(a) * r * 1.1, Math.sin(a) * r * 1.1, r * 0.08], b1 = [Math.cos(a - 0.5) * r * 0.4, Math.sin(a - 0.5) * r * 0.4, r * 0.3], b2 = [Math.cos(a + 0.5) * r * 0.4, Math.sin(a + 0.5) * r * 0.4, r * 0.3];
        B.triO(b1, tip, b2, S, ctr); B.triO(c, b1, b2, S, ctr); B.triO(b1, tip, [Math.cos(a) * r * 0.3, Math.sin(a) * r * 0.3, 0], S, [0, 0, r * 2]); B.triO(b2, tip, [Math.cos(a) * r * 0.3, Math.sin(a) * r * 0.3, 0], S, [0, 0, r * 2]); }
      return;
    }
    for (let k = 0; k < 11; k++) {                                       // grass: thin blades leaning out, seen from both sides
      const a = k / 11 * 6.283 + (k % 3) * 0.3, lean = 0.35 + (k % 4) * 0.12, hh = r * (1.1 + (k % 3) * 0.25), w = 0.035 + r * 0.03;
      const b1 = [Math.cos(a + 1.57) * w, Math.sin(a + 1.57) * w, 0], b2 = [-b1[0], -b1[1], 0], tip = [Math.cos(a) * hh * lean, Math.sin(a) * hh * lean, hh];
      B.tri(b1, b2, tip, S); B.tri(b2, b1, tip, S);
    }
  });
}
// play objects in the spirit of a model kit: purple frames (slot frame), salmon shells (body), wood (head), roofs (top), ropes (wheel)
const LD_PLAY = [["combo", 4.2], ["swing", 3.0], ["tower", 3.0], ["dome", 2.2], ["wall", 2.2], ["spring", 1.1], ["swing", 3.0], ["spring", 1.1], ["wall", 2.2], ["seesaw", 1.4], ["sand", 1.4], ["spring", 1.1]];
function ldPlayModel(t) {
  return ldModel("play2:" + t, B => {
    const S = LD_SLOT, F = S.frame, bar = (a, b, w = 0.05) => B.tube([a, b], [[w, w], [w, w]], 5, F);
    const seat = (x, y, z, sl) => { B.box(x - 0.22, y - 0.1, z, x + 0.22, y + 0.1, z + 0.05, sl); for (const dx of [-0.18, 0.18]) B.box(x + dx - 0.01, y - 0.01, z + 0.05, x + dx + 0.01, y + 0.01, 2.15, S.wheel); };
    const aSwing = (x0, x1, n) => {                                     // A-frame legs at both ends, a top bar, n seats
      for (const x of [x0, x1]) { bar([x, -0.9, 0], [x, 0, 2.2]); bar([x, 0.9, 0], [x, 0, 2.2]); }
      bar([x0, 0, 2.2], [x1, 0, 2.2], 0.06);
      for (let k = 0; k < n; k++) seat(x0 + (x1 - x0) * (k + 0.5) / n, 0, 0.45, k % 2 ? S.body : S.top);
    };
    const slide = (x0, z0, len, sl) => { const q = (a, b, c, d) => B.quad(a, b, c, d, sl); q([x0, -0.28, z0], [x0 + len, -0.28, 0.2], [x0 + len, 0.28, 0.2], [x0, 0.28, z0]); q([x0, 0.28, z0 - 0.06], [x0 + len, 0.28, 0.14], [x0 + len, -0.28, 0.14], [x0, -0.28, z0 - 0.06]); for (const y of [-0.3, 0.3]) { q([x0, y, z0], [x0, y, z0 + 0.15], [x0 + len, y, 0.35], [x0 + len, y, 0.2]); q([x0 + len, y, 0.2], [x0 + len, y, 0.35], [x0, y, z0 + 0.15], [x0, y, z0]); } };
    const deck = (cx, cy, z, hs, roof) => {                             // a deck on four posts, a pyramid roof
      for (const x of [-hs, hs]) for (const y of [-hs, hs]) B.box(cx + x - 0.05, cy + y - 0.05, 0, cx + x + 0.05, cy + y + 0.05, z + 1.6, F);
      B.box(cx - hs, cy - hs, z - 0.08, cx + hs, cy + hs, z, S.head);
      if (roof) B.cyl(cx, cy, z + 1.6, z + 2.4, hs * 1.45, 0, 4, S.top);
    };
    if (t === "swing") aSwing(-1.9, 1.9, 3);
    else if (t === "wall") {                                             // a triangular climbing wall with a round hole, a tyre swing behind
      const P = (x, y, z) => [x, y, z], h = 1.8;
      B.quad(P(-1.1, -0.9, 0), P(1.1, -0.9, 0), P(1.1, 0, h), P(-1.1, 0, h), S.body); B.quad(P(1.1, 0.9, 0), P(-1.1, 0.9, 0), P(-1.1, 0, h), P(1.1, 0, h), S.body);
      B.tri(P(-1.1, -0.9, 0), P(-1.1, 0, h), P(-1.1, 0.9, 0), S.body); B.tri(P(1.1, 0.9, 0), P(1.1, 0, h), P(1.1, -0.9, 0), S.body);
      for (let k = 0; k < 7; k++) { const x = -0.8 + (k % 4) * 0.5, z = 0.35 + Math.floor(k / 4) * 0.6 + (k % 2) * 0.15; B.ball(x, -0.9 + z / h * 0.9 - 0.03, z, 0.07, 0.06, 0.07, 0, k % 2 ? F : S.top, 0); }
      B.cyl(-1.12, 0, 0.35, 0.36, 0.32, 0.32, 8, F);
      bar([0.6, 1.1, 0], [0.6, 1.1, 2.0]); bar([0.6, 1.1, 2.0], [1.5, 1.1, 2.0]); bar([1.5, 1.1, 2.0], [1.5, 1.1, 1.2]);
      B.cyl(1.5, 1.1, 0.45, 0.62, 0.32, 0.32, 8, S.wheel);
    } else if (t === "tower") {                                          // a deck with a slatted wall, a peaked roof, a slide and a ladder
      deck(0, 0, 1.3, 0.75, false);
      for (let k = 0; k < 9; k++) { const y = -0.75 + k * 0.19; B.box(-0.8, y - 0.03, 0, -0.74, y + 0.03, 2.6, S.head); }
      B.quad([-0.75, -0.75, 2.9], [0.75, -0.75, 2.9], [0.75, 0, 3.8], [-0.75, 0, 3.8], S.top); B.quad([0.75, 0.75, 2.9], [-0.75, 0.75, 2.9], [-0.75, 0, 3.8], [0.75, 0, 3.8], S.top);
      B.tri([0.75, -0.75, 2.9], [0.75, 0.75, 2.9], [0.75, 0, 3.8], S.top); B.tri([-0.75, 0.75, 2.9], [-0.75, -0.75, 2.9], [-0.75, 0, 3.8], S.top);
      slide(0.75, 1.3, 2.4, S.body);
      for (const y of [-0.25, 0.25]) B.box(-0.1 + y * 0, -0.9 + y - 0.02, 0, -0.1 + 0.04, -0.9 + y + 0.02, 1.35, S.frame);
      for (let z = 0.3; z < 1.3; z += 0.3) B.box(-0.12, -1.17, z, -0.04, -0.63, z + 0.04, F);
    } else if (t === "dome") {                                           // a climbing dome of bars
      const R = 1.6, V = [], key = new Set();
      for (let i = 0; i <= 3; i++) for (let j = 0; j < 10; j++) { const el = i / 3 * 1.45, az = j / 10 * 6.283 + (i % 2) * 0.314; V.push([Math.cos(az) * Math.cos(el) * R, Math.sin(az) * Math.cos(el) * R, Math.sin(el) * R, i, j]); }
      const at = (i, j) => V[i * 10 + ((j % 10) + 10) % 10].slice(0, 3);
      for (let i = 0; i <= 3; i++) for (let j = 0; j < 10; j++) {
        const a = at(i, j); if (i < 3) bar(a, at(i, j + 1), 0.035); else bar(a, [0, 0, R], 0.035);
        if (i < 3) { bar(a, at(i + 1, j), 0.035); bar(a, at(i + 1, j - (i % 2 ? 0 : 1)), 0.035); }
      }
      void key;
    } else if (t === "combo") {                                          // two decks with roofs, a bridge, a slide, a climbing ramp, two swings
      deck(-1.0, 0, 1.5, 0.6, true); deck(0.6, 0, 1.2, 0.6, true);
      B.box(-0.4, -0.35, 1.42, 0.0, 0.35, 1.5, S.head);
      slide(1.2, 1.2, 2.2, S.body);
      B.quad([0.0, 0.6, 1.2], [0.0, 0.6 + 1.6, 0], [1.2, 0.6 + 1.6, 0], [1.2, 0.6, 1.2], S.top);
      for (const x of [-1.6, -1.6 - 2.4]) { bar([x, -0.9, 0], [x, 0, 2.2]); bar([x, 0.9, 0], [x, 0, 2.2]); }
      bar([-1.6, 0, 2.2], [-4.0, 0, 2.2], 0.06); seat(-2.4, 0, 0.45, S.body); seat(-3.2, 0, 0.45, S.top);
    } else if (t === "spring") {
      B.cyl(0, 0, 0, 0.35, 0.07, 0.07, 6, F); B.ball(0, 0, 0.55, 0.38, 0.16, 0.2, 0, S.body, 0); B.ball(0.3, 0, 0.78, 0.1, 0.1, 0.14, 0, S.body, 0); B.box(0.18, -0.15, 0.7, 0.22, 0.15, 0.74, F);
    } else if (t === "sand") {
      for (const [x0, y0, x1, y1] of [[-1.3, -1.3, 1.3, -1.1], [-1.3, 1.1, 1.3, 1.3], [-1.3, -1.1, -1.1, 1.1], [1.1, -1.1, 1.3, 1.1]]) B.box(x0, y0, 0, x1, y1, 0.3, S.head);
      B.box(-1.1, -1.1, 0, 1.1, 1.1, 0.12, S.head);
    } else if (t === "slide") { deck(0, 0, 1.3, 0.6, true); slide(0.6, 1.3, 2.4, S.body); }
    else if (t === "climb") B.cyl(0, 0, 0, 1.9, 1.6, 0, 6, S.body);
    else if (t === "seesaw") { B.box(-0.12, -0.15, 0, 0.12, 0.15, 0.45, F); B.box(-1.5, -0.13, 0.45, 1.5, 0.13, 0.51, S.body); }
  });
}
function ldPersonModel(v) {                         // low-poly figures, faceted like model figures: walking, striding, standing; bags, coats, ponytails
  v %= 12;
  return ldModel("person3:" + v, B => {
    const S = LD_SLOT, T = S.top;
    // [walk: 0 stand, 1 walk, 2 stride], arms, dress: 0 trousers, 1 dress, 2 long coat, scale, bulk, extra
    const [walk, arms, dress, sc, bulk, ex] = [[1, "bag", 0, 1.04, 0.92, "bag"], [2, "swing", 0, 1.06, 1.0, ""], [1, "swing", 0, 0.92, 0.88, "pony"], [1, "swing", 2, 0.97, 1.05, ""],
      [0, "down", 0, 1.03, 1.12, ""], [1, "pocket", 0, 0.98, 1.0, ""], [0, "cross", 1, 0.8, 0.9, "pony"], [0, "pocket", 0, 1.05, 1.1, ""],
      [0, "hips", 0, 1.02, 1.08, ""], [2, "bag", 2, 0.96, 1.0, "bag"], [1, "down", 1, 0.95, 0.95, "pony"], [0, "down", 2, 0.97, 1.02, ""]][v];
    const z = h => h * sc, w = r => r * bulk * 1.12, lean = walk === 2 ? 0.08 : walk ? 0.03 : 0;
    for (const sd of [-1, 1]) {                                          // legs and feet
      const fx = walk === 2 ? sd * 0.34 : walk ? sd * 0.2 : 0, fy = sd * (walk ? 0.08 : 0.11);
      B.tube([[fx, fy, z(0.07)], [fx * 0.55 + (walk === 2 && sd > 0 ? 0.06 : 0), sd * 0.09, z(0.48)], [0, sd * 0.09, z(0.9)]], [[w(0.055), 0.06], [w(0.065), 0.07], [w(0.1), 0.1]], 5, T);
      B.tube([[fx - 0.06, fy, z(0.04)], [fx + 0.17, fy, z(0.035)]], [[0.045, 0.035], [0.04, 0.03]], 4, T);
    }
    if (dress) B.tube([[0, 0, z(1.06)], [0.02, 0, z(dress === 2 ? 0.42 : 0.55)]], [[w(0.16), w(0.11)], [w(dress === 2 ? 0.27 : 0.25), w(walk ? 0.28 : 0.2)]], 7, T);   // coat or dress, flared
    const tx = k => lean * k;                                            // a forward lean when walking
    B.tube([[0, 0, z(0.86)], [tx(0.3), 0, z(1.05)], [tx(0.7), 0, z(1.3)], [tx(1), 0, z(1.44)], [tx(1.1), 0, z(1.5)]], [[w(0.17), w(0.11)], [w(0.15), w(0.1)], [w(0.19), w(0.12)], [w(0.2), w(0.1)], [0.06, 0.05]], 6, T);
    const hx = tx(1.2);
    B.tube([[hx, 0, z(1.5)], [hx + 0.01, 0, z(1.56)], [hx + 0.02, 0, z(1.68)], [hx, 0, z(1.77)], [hx, 0, z(1.79)]], [[0.05, 0.05], [0.085, 0.09], [0.095, 0.1], [0.05, 0.055], [0.01, 0.01]], 6, T);
    if (ex === "pony") B.tube([[hx - 0.08, 0, z(1.72)], [hx - 0.2, 0, z(1.62)], [hx - 0.24, 0, z(1.5)]], [[0.04, 0.04], [0.045, 0.045], [0.02, 0.02]], 5, T);
    for (const sd of [-1, 1]) {                                          // arms
      const sh = [tx(1), sd * w(0.2), z(1.42)];
      const P = arms === "hips" ? [sh, [-0.05, sd * w(0.37), z(1.17)], [0.02, sd * w(0.2), z(1.0)]]
        : arms === "cross" ? [sh, [0.07, sd * w(0.24), z(1.15)], [0.17, -sd * 0.07, z(1.25)]]
        : arms === "pocket" ? [sh, [-0.02, sd * w(0.26), z(1.12)], [0.05, sd * w(0.2), z(0.95)]]
        : arms === "swing" ? [sh, [tx(1) - sd * 0.14, sd * w(0.25), z(1.15)], [tx(1) - sd * 0.28, sd * w(0.26), z(0.92)]]
        : arms === "bag" && sd < 0 ? [sh, [tx(1), sd * w(0.27), z(1.13)], [tx(1) + 0.02, sd * w(0.29), z(0.86)]]
        : [sh, [walk ? -sd * 0.05 : 0, sd * w(0.25), z(1.13)], [walk ? -sd * 0.1 : 0.02, sd * w(0.26), z(0.86)]];
      B.tube(P, [[0.055, 0.055], [0.048, 0.048], [0.04, 0.04]], 5, T);
    }
    if (ex === "bag") { const y = -w(0.33); B.box(tx(1) - 0.17, y - 0.07, z(0.62), tx(1) + 0.17, y + 0.07, z(0.86), T); B.tube([[tx(1) - 0.1, y, z(0.86)], [tx(1), y + 0.02, z(1.38)], [tx(1) + 0.1, y, z(0.86)]], [[0.012, 0.012], [0.012, 0.012], [0.012, 0.012]], 4, T); }
  });
}
function ldCarModel(v) {                            // simple low-poly cars: fastback, estate with roof rails, small hatchback, pick-up, saloon, SUV
  v %= 6;
  return ldModel("car3:" + v, B => {
    const S = LD_SLOT;
    // length, width, height, belt, front of the cabin (x/l), roof front, roof back, back of the cabin, height at the cabin's back
    const [L, W, H, belt, fr, r0, r1, rb, hb] = [[4.7, 1.86, 1.42, 0.82, 0.45, 0.05, -0.45, -0.88, 0.95],
      [4.75, 1.84, 1.5, 0.84, 0.42, 0.08, -0.92, -0.98, 1.42], [3.9, 1.7, 1.45, 0.82, 0.5, 0.2, -0.82, -0.96, 1.36],
      [5.1, 1.86, 1.62, 0.9, 0.42, 0.18, -0.12, -0.16, 1.55], [4.6, 1.8, 1.44, 0.84, 0.42, 0.06, -0.5, -0.66, 1.05], [4.55, 1.86, 1.68, 0.95, 0.46, 0.2, -0.82, -0.94, 1.5]][v];
    const l = L / 2, w = W / 2;
    const prof = (hw, zb, zt, c) => [[-hw + c, zb], [hw - c, zb], [hw, zb + c], [hw, zt - c], [hw - c, zt], [-hw + c, zt], [-hw, zt - c], [-hw, zb + c]];
    B.loftX([{ x: -l, P: prof(w - 0.1, 0.34, belt - 0.04, 0.1) }, { x: -l + 0.25, P: prof(w, 0.3, belt, 0.12) }, { x: l - 0.35, P: prof(w, 0.3, belt - 0.04, 0.12) }, { x: l, P: prof(w - 0.14, 0.34, belt - 0.22, 0.1) }], () => S.body);
    const cab = (hw, ht) => [[-hw, belt], [hw, belt], [hw - 0.2, ht], [-(hw - 0.2), ht]];
    B.loftX([{ x: rb * l, P: cab(w - 0.06, Math.max(belt + 0.05, H * hb / 1.55)) }, { x: r1 * l, P: cab(w - 0.08, H) }, { x: r0 * l, P: cab(w - 0.08, H) }, { x: fr * l, P: cab(w - 0.06, belt + 0.04) }],
      (e, seg) => (e === 2 && seg === 1) || e === 0 ? S.body : S.glass);
    if (v === 3) { for (const y of [-w + 0.06, w - 0.06]) B.box(-l + 0.15, y - 0.05, belt, rb * l - 0.05, y + 0.05, belt + 0.28, S.body); B.box(-l + 0.15, -w + 0.06, belt, -l + 0.25, w - 0.06, belt + 0.28, S.body); }   // the open bed
    if (v === 1 || v === 5) for (const y of [-w + 0.25, w - 0.25]) B.box(r1 * l + 0.1, y - 0.03, H, r0 * l - 0.1, y + 0.03, H + 0.06, S.wheel);   // roof rails
    for (const x of [-l + 0.8, l - 0.85]) for (const sd of [-1, 1]) B.wheel(x, 0.33, sd < 0 ? -w - 0.01 : w - 0.2, sd < 0 ? -w + 0.2 : w + 0.01, 0.33, 8, S.wheel);
  });
}
const ldHex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const LD_PAL = {
  colour: { crown: ["#6e9a4c", "#7fa75b", "#5e8944", "#8db466", "#6a8f3d"], conifer: ["#4d7845", "#57834e"], trunk: "#6a5640",
    top: ["#e6e4df", "#3b4a5d", "#c4583f", "#d6b04a", "#6b8db0", "#8a8f69", "#f4f4f2", "#2f3033"], legs: ["#3a3e45", "#565b63", "#2e3949", "#7a6e60"], head: "#d6c8b9",
    body: ["#f4c9c2", "#c8e3dc", "#c9dbef", "#f5e2a8", "#dccbe9", "#f3d6bd", "#d2e6bd", "#f4f4f1"], glass: "#7f8f9c", wheel: "#3c3c3e", frame: "#2f2f2f",
    people: ["#e0675f", "#3f6fa8", "#e3b64e", "#5b9a7a", "#8c6bb0", "#d9895a", "#4a4f58", "#c95b8a", "#6fa3c4", "#9aa35a"] },
  white: { crown: ["#f3f3f1", "#ebebe8", "#e5e5e2"], conifer: ["#e9e9e6"], trunk: "#cfcfca", top: ["#ffffff"], legs: ["#f0f0ee"], head: "#f6f6f4",
    body: ["#f4f4f4"], glass: "#cdd2d6", wheel: "#9c9c9c", frame: "#9c9c9c", people: ["#ffffff"] },
};
// all entourage of one item as mesh chunks: every model placed, turned and given its colours; flat normals
// The landscape's plants (trees, shrubs, hedges) follow the Vegetation layer of the Graphics page when Graphics is on:
// hidden with it, its colour or mix, its see-through, its lines and outline. With Graphics off they keep their own look.
function ldVegStyle() {
  try {
    if (!state?.on || !state.g?.veg) return null;
    const s = state.g.veg;
    if (!s.visible) return { hide: true };
    const out = { alpha: Math.round(255 * (s.opacity ?? 1)) };
    if (s.facesOn) { if (s.fill === "mixed") out.cols = colsOf(s); else out.col = s.faceCol; }
    if (s.lines) out.lines = { w: Math.max(0.01, s.linesW || 0.05), col: s.linesCol };
    if (s.outline) out.outline = { w: Math.max(0.01, s.outlineW || 0.1), col: s.outlineCol };
    return out.alpha === 255 && !out.col && !out.cols && !out.lines && !out.outline ? null : out;
  } catch { return null; }
}
let ldVegSig = "null";
function ldVegChanged() { const sg = JSON.stringify(ldVegStyle()); if (sg !== ldVegSig) { ldVegSig = sg; ldSchedule(); } }   // called by the panel's saveState
const LD_VEG = { tree: 1, bush: 1, hedge: 1 };
const ldEdgeCache = new WeakMap();
function ldModelEdges(M, deg) { let c = ldEdgeCache.get(M); if (!c) ldEdgeCache.set(M, c = {}); return c[deg] ||= featureEdges(M.p, deg).lines; }
function ldMeshes(inst, zOf) {
  const P = LD_PAL[land.style] || LD_PAL.colour, chunks = [], V = ldVegStyle();
  const acc = () => ({ pos: [], col: [], nV: 0 });
  let A = acc(), Bv = acc();                                     // ordinary objects; plants (they may be see-through)
  const edges = { lines: [], outline: [] };
  const flush = a => {
    if (!a.nV) return;
    const position = new Float32Array(a.pos), normal = new Float32Array(position.length), color = new Uint8Array(a.col);
    for (let i = 0; i < position.length; i += 9) {
      const ux = position[i + 3] - position[i], uy = position[i + 4] - position[i + 1], uz = position[i + 5] - position[i + 2];
      const vx = position[i + 6] - position[i], vy = position[i + 7] - position[i + 1], vz = position[i + 8] - position[i + 2];
      let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
      for (let k = 0; k < 9; k += 3) { normal[i + k] = nx; normal[i + k + 1] = ny; normal[i + k + 2] = nz; }
    }
    chunks.push({ position, normal, color }); a.pos = []; a.col = []; a.nV = 0;
  };
  for (const q of inst) {
    const veg = !!LD_VEG[q.k];
    if (veg && V?.hide) continue;
    let M, pal;
    const r = q.v || 0;
    if (q.k === "tree") { M = ldTreeModel(q.t, q.h, q.d, r); const kind = q.t === "round" ? r % 5 : -1, W = land.style === "white"; const g = ldHex(W ? ldPick(P.crown, ldH(r, 1)) : kind === 4 ? ldPick(["#9c9466", "#8f8a5c"], ldH(r, 1)) : kind === 2 ? ldPick(["#a8c290", "#b3c99c"], ldH(r, 1)) : ldPick(q.t === "conifer" ? P.conifer : P.crown, ldH(r, 1))); pal = [ldHex(kind === 2 && !W ? "#ece8df" : P.trunk), g]; }   // birch: a pale stem; cloud: olive
    else if (q.k === "person") { M = ldPersonModel(r); const c = ldHex(ldPick(P.people || P.top, ldH(r, 2))); pal = [0, 0, c, c, c]; }   // one colour per figure
    else if (q.k === "bike") { M = ldBikeModel(r); const c = ldHex(ldPick(P.people || P.top, ldH(r, 2))); pal = [0, 0, c, c, c, 0, 0, ldHex(P.wheel), ldHex(P.frame)]; }
    else if (q.k === "hedge") { const l = Math.max(0.5, Math.round(q.l * 2) / 2); const hh = q.hh || 0.9, hw = (q.hw || 0.5) / 2; M = ldModel("hedge:" + l + ":" + hh + ":" + hw, B => B.box(-l / 2, -hw, 0, l / 2, hw, hh, LD_SLOT.crown)); pal = [0, ldHex(land.style === "white" ? P.crown[0] : "#6f8a52")]; }
    else if (q.k === "bush") { M = ldBushModel(q.r, r); pal = [0, ldHex(land.style === "white" ? P.crown[1 % P.crown.length] : ldPick(["#6f8f50", "#7d9c5a", "#5f8146", "#8aa865"], ldH(r, 5)))]; }
    else if (q.k === "stand") { M = ldStandModel(); pal = [0, 0, 0, 0, 0, 0, 0, 0, ldHex(land.style === "white" ? P.frame : "#6b6b6e")]; }
    else if (q.k === "table") { M = ldTableModel(); pal = [0, 0, 0, 0, 0, 0, 0, ldHex(land.style === "white" ? "#d0d0cd" : "#5c5c5f"), ldHex(land.style === "white" ? "#f4f4f2" : "#e8e4dc")]; }
    else if (q.k === "umbrella") { M = ldUmbrellaModel(); pal = [0, 0, 0, 0, 0, ldHex(land.style === "white" ? "#f6f6f4" : "#efe9dd"), 0, ldHex(land.style === "white" ? "#d0d0cd" : "#7a7a7d")]; }
    else if (q.k === "bench") { M = q.t === "long" ? ldModel("benchLong", B => { B.box(-1.5, -0.25, 0.38, 1.5, 0.25, 0.46, LD_SLOT.frame); for (const x of [-1.2, 1.2]) B.box(x - 0.15, -0.22, 0, x + 0.15, 0.22, 0.38, LD_SLOT.wheel); }) : ldBenchModel(); pal = [0, 0, 0, 0, 0, 0, 0, ldHex(P.wheel), ldHex(land.style === "white" ? P.frame : "#b89a74")]; }
    else if (q.k === "play") { M = ldPlayModel(q.t); const W = land.style === "white"; pal = [0, 0, ldHex(W ? "#f2f2f0" : "#cfae7e"), ldHex(W ? "#f4f4f2" : "#e99c8a"), 0, ldHex(W ? "#ececea" : "#f2ab9b"), 0, ldHex(W ? "#c9c9c6" : "#8d8a86"), ldHex(W ? "#ffffff" : "#6c6fc3")]; }
    else if (q.k === "car") { M = ldCarModel(r); pal = [0, 0, 0, 0, 0, ldHex(ldPick(P.body, ldH(r, 4))), ldHex(P.glass), ldHex(P.wheel)]; }
    else continue;
    const k = q.sc || 1, c = Math.cos(q.a || 0) * k, s = Math.sin(q.a || 0) * k, z = zOf(q.x, q.y), p = M.p, T = veg ? Bv : A;
    const over = veg && V && (V.col || V.cols) ? ldHex(V.col || V.cols[(q.v || 0) % V.cols.length]) : null, alpha = veg && V ? V.alpha : 255;
    for (let i = 0, v = 0; i < p.length; i += 3, v++) {
      T.pos.push(q.x + p[i] * c - p[i + 1] * s, q.y + p[i] * s + p[i + 1] * c, z + p[i + 2] * k);
      const rgb = over || pal[M.s[v]] || [200, 200, 200], f = over ? Math.min(1.1, 0.85 + 0.25 * (M.f[v] - 0.8)) : M.f[v];
      T.col.push(Math.min(255, rgb[0] * f), Math.min(255, rgb[1] * f), Math.min(255, rgb[2] * f), alpha);
    }
    T.nV += p.length / 3;
    if (veg && V) for (const [kk, deg] of [["lines", 20], ["outline", 55]]) if (V[kk]) for (const [e0, e1] of ldModelEdges(M, deg)) {
      const W = e => [q.x + e[0] * c - e[1] * s, q.y + e[0] * s + e[1] * c, z + e[2] * k];
      edges[kk].push([W(e0), W(e1)]);
    }
    if (T.nV > 500000) flush(T);
  }
  flush(A); flush(Bv);
  for (const kk of ["lines", "outline"]) {                         // the plants' lines, as thin bars like the Graphics page draws them
    if (!V?.[kk] || !edges[kk].length) continue;
    const bars = barsFromEdges(edges[kk], V[kk].w), rgb = ldHex(V[kk].col), n = bars.pos.length / 3, color = new Uint8Array(n * 4);
    for (let i = 0; i < n; i++) { color[i * 4] = rgb[0]; color[i * 4 + 1] = rgb[1]; color[i * 4 + 2] = rgb[2]; color[i * 4 + 3] = 255; }
    chunks.push({ position: bars.pos, normal: bars.nor, color });
  }
  return chunks;
}

// ---------- terrain heights ----------
async function ldHeights(inst, base) {
  const key = (x, y) => Math.round(x) + "," + Math.round(y);
  const need = [...new Set(inst.map(q => key(q.x, q.y)))].filter(k => !ldZc.has(k));
  await pool(need, 8, async k => {
    const [x, y] = k.split(",").map(Number);
    try { const z = await ask(Forma.terrain.getElevationAt({ x, y }), 8000); ldZc.set(k, typeof z === "number" && isFinite(z) ? z : null); } catch { ldZc.set(k, null); }
  });
  return (x, y) => ldZc.get(key(x, y)) ?? base;
}
const ldBaseZ = it => { const P = ldLists(it).map(l => l[0]).filter(Boolean).flat(); const z = P.map(p => p[2]).filter(v => typeof v === "number"); return z.length ? z.reduce((a, b) => a + b, 0) / z.length : 0; };

// ---------- order: an item higher in the list lies on top; trees, people and objects of the items under it are left out there ----------
function ldCoverOf(it) {
  if (it.kind === "courtyard" || it.kind === "parking") return it.zone?.length > 2 ? [ld2(it.zone)] : [];
  if (it.kind === "plaza") return (it.shapes || []).filter(s => s.pts?.length > 2).map(s => ld2(s.pts));
  if (it.kind === "street") {                                     // one rectangle per segment, as wide as its profile
    const L = ld2(it.line), out = [];
    for (let i = 0; i + 1 < L.length; i++) {
      const W = ldPf(it.seg?.[i]).fields.reduce((a, f) => a + f.w, 0) / 2, a = L[i], b = L[i + 1], len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = -(b[1] - a[1]) / len * W, ny = (b[0] - a[0]) / len * W;
      out.push([[a[0] + nx, a[1] + ny], [b[0] + nx, b[1] + ny], [b[0] - nx, b[1] - ny], [a[0] - nx, a[1] - ny]]);
    }
    return out;
  }
  return [];
}
// groups of elements (the list's folders) and what is shown: an element is hidden by its own eye or by its group's
const ldGrp = id => (land.groups || []).find(g => g.id === id);
const ldVis = it => it.on !== false && (!it.group || ldGrp(it.group)?.on !== false);
const ldState = () => JSON.stringify({ i: land.items, g: land.groups || [] });
// an element with its hidden parts left out (what is drawn); the parts keep their places in the lists for editing
const ldLive = it => ({ ...it, pgroups: (it.pgroups || []).filter(g => !g.off), subs: (it.subs || []).filter(q => !q.off), shapes: (it.shapes || []).filter(q => !q.off), benchLines: (it.benchLines || []).filter(q => !q.off), hedgeLines: (it.hedgeLines || []).filter(q => !q.off) });
const ldAbove = (list, idx) => list.slice(idx + 1).filter(o => ldVis(o) && ldReady(o)).flatMap(o => ldCoverOf(ldLive(o)));
const ldCull = (inst, covers) => covers.length ? inst.filter(q => !covers.some(P => ldInPoly(q.x, q.y, P))) : inst;

// ---------- putting it in Forma ----------
const ldReady = it => it.kind === "street" ? it.line?.length > 1 : it.kind === "plaza" ? (it.shapes || []).some(s => s.pts?.length > 2) : it.zone?.length > 2;
const ldUsesBld = it => it.kind === "courtyard" || it.kind === "plaza";
const ldAptOn = it => (it.kind === "courtyard" || it.kind === "plaza") && ldVis(it) && it.terrace?.on !== false && it.terrace?.mode !== "strip";
// the model changed (called by the panel once it has dropped the old shapes of what changed): buildings, cores and the plan are read again
let ldEdits = 0;
function ldModelChanged() {
  ldGround = [];
  if (!PLAN_VIEW) ldPost({ t: "model" });
  ldEdits++; ldBld = null; ldCoreList = null; ldBldRev++; ldZc.clear(); ldScene = null;
  if (land.items.some(it => ldUsesBld(it) && ldVis(it))) ldSchedule();
  if (ldPlanSeen()) ldSceneLoad();
}
function ldTexSave() { try { localStorage.setItem(LD_TEX_KEY, JSON.stringify([...ldDrawn.values()].map(d => d.tex).filter(Boolean))); } catch {} }
async function ldDrop(id) {
  const d = ldDrawn.get(id); if (!d) return;
  if (d.tex) { try { await Forma.terrain.groundTexture.remove({ name: d.tex }); } catch {} }
  for (const m of d.mesh || []) { try { await Forma.render.remove({ id: m }); } catch {} }
  ldDrawn.delete(id); ldTexSave();
}
function ldSchedule() { if (PLAN_VIEW) return; clearTimeout(ldTimer); ldTimer = setTimeout(ldRun, 120); }
async function ldRun() {
  if (ldBusy) { ldAgain = true; return; }
  ldBusy = true;
  try {
    do { ldAgain = false; await ldApply(); } while (ldAgain);
  } catch (e) { console.warn("landscape", e); status("Landscape: " + e.message); }
  finally { ldBusy = false; }
}
async function ldApply() {
  const want = land.on ? land.items.filter(it => ldVis(it) && ldReady(it)) : [];
  for (const id of [...ldDrawn.keys()]) if (!want.some(it => it.id === id)) await ldDrop(id);
  if (want.some(ldUsesBld)) await ldBuildings();
  if (want.some(ldAptOn)) await ldCores();
  let n = 0, total = 0;
  for (const [idx, it] of want.entries()) {
    if (ldAgain) return;
    const prof = it.kind === "street" ? [...new Set(it.seg || [])].map(id => ldPf(id)) : null;
    const geo = JSON.stringify([it.kind, it.zone, it.line, it.pgroups, it.subs, it.strat, it.auto, it.gates, it.benchLines, it.hedgeLines, it.shapes, it.seg, it.terrace, it.doors, it.terEd, it.turn, it.trees, prof, ldUsesBld(it) ? ldBldRev : 0, ldAptOn(it) ? ldCoreRev : 0]);
    const above = ldAbove(want, idx), texSig = it.kind === "courtyard" ? geo + JSON.stringify(above) : geo, meshSig = JSON.stringify([geo, it.ent, land.style, above, ldVegSig]);
    const d = ldDrawn.get(it.id) || { mesh: [] }, z = LD_Z + idx;
    if (d.texSig === texSig && d.meshSig === meshSig) { if (d.z !== z && d.tex) { try { await Forma.terrain.groundTexture.updatePosition({ name: d.tex, position: { x: d.cx, y: d.cy, z } }); d.z = z; } catch {} } total += d.count || 0; continue; }
    status(`Landscape: drawing ${it.name}…`);
    const plan = ldPlan(it);
    if (!plan) { await ldDrop(it.id); continue; }
    plan.inst = ldCull(plan.inst, above);
    if (d.texSig !== texSig) {                                       // the ground
      const [x0, y0, x1, y1] = plan.bb, ext = Math.max(x1 - x0, y1 - y0), mpp = Math.max(0.08, Math.ceil(ext / 4000 * 100) / 100);
      const Wp = Math.max(2, Math.ceil((x1 - x0) / mpp)), Hp = Math.max(2, Math.ceil((y1 - y0) / mpp));
      const c = document.createElement("canvas"); c.width = Wp; c.height = Hp;
      const ctx = c.getContext("2d"), top = y0 + Hp * mpp;
      ctx.setTransform(1 / mpp, 0, 0, -1 / mpp, -x0 / mpp, top / mpp);      // draw in metres; canvas top row = north edge
      plan.draw(ctx);
      const name = d.tex || "pupa-land-" + it.id, cx = x0 + Wp * mpp / 2, cy = y0 + Hp * mpp / 2, GT = Forma.terrain.groundTexture;
      if (d.tex && d.mpp === mpp && d.cx === cx && d.cy === cy && d.w === Wp && d.h === Hp) { await GT.updateTextureData({ name, canvas: c }); if (d.z !== z) await GT.updatePosition({ name, position: { x: cx, y: cy, z } }); }
      else { if (d.tex) { try { await GT.remove({ name }); } catch {} } await GT.add({ name, canvas: c, position: { x: cx, y: cy, z }, scale: { x: mpp, y: mpp } }); }
      Object.assign(d, { tex: name, texSig, mpp, cx, cy, w: Wp, h: Hp, z });
      ldDrawn.set(it.id, d); ldTexSave();
    }
    if (d.meshSig !== meshSig) {                                     // the entourage
      const old = d.mesh || [];
      d.mesh = [];
      if (plan.inst.length) {
        const zOf = await ldHeights(plan.inst, ldBaseZ(it));
        if (ldAgain) { d.mesh = old; return; }
        for (const g of ldMeshes(plan.inst, zOf)) d.mesh.push(await sendMesh(g));
      }
      for (const m of old) { try { await Forma.render.remove({ id: m }); } catch {} }
      d.meshSig = meshSig; d.count = plan.inst.length; d.info = plan.info || "";
      ldDrawn.set(it.id, d);
    }
    if (d.tex && d.z !== z) { try { await Forma.terrain.groundTexture.updatePosition({ name: d.tex, position: { x: d.cx, y: d.cy, z } }); d.z = z; } catch {} }   // the order changed
    n++; total += plan.inst.length;
  }
  status(want.length ? `Landscape: ${want.length} item${want.length > 1 ? "s" : ""}, ${total} entourage objects.` : "Landscape: nothing to draw.");
  renderLandInfo();
}
// Forma's render.cleanup (Graphics: start, Refresh, Style off) also takes away our meshes: draw them again
function ldAfterWipe() { for (const d of ldDrawn.values()) { d.mesh = []; d.meshSig = null; } ldSchedule(); ldEd.hid = []; ldEd.sig = ""; ldShowHandles(); }

// ---------- keeping the items ----------
let ldPending = null;                                     // a save waiting to go to Forma: { key, data }
async function ldFlush() {
  const p = ldPending; ldPending = null; clearTimeout(ldSaveTimer); if (!p) return;
  try { if (await Forma.getCanEdit()) await Forma.extensions.storage.setObject(p); }
  catch (e) { console.warn("landscape save", e); status("Landscape: kept in this browser only (" + e.message + ")."); }
}
function ldSave() {
  if (PLAN_VIEW) { ldPost({ t: "edit", land }); return; }        // the control panel keeps it
  ldPost({ t: "land", land, open: ldOpen });
  const data = JSON.stringify(land);
  try { localStorage.setItem(LD_LOCAL(), data); } catch {}
  ldPending = { key: LD_PKEY(), data };                          // the key of the proposal it belongs to, taken now
  clearTimeout(ldSaveTimer); ldSaveTimer = setTimeout(ldFlush, 700);
}
// items saved by earlier versions: paths one by one -> groups of the same width; surface -> strategy
function ldUpgrade(it) {
  if (Array.isArray(it.benchLines)) it.benchLines = it.benchLines.filter(Boolean).map(b => Array.isArray(b) ? { id: ldUid(), pts: b, t: "simple", flip: false } : b);
  if (it.kind !== "courtyard") return;
  if (Array.isArray(it.paths)) { const G = it.pgroups ||= []; for (const p of it.paths) { if (!p?.pts?.length) continue; let g = G.find(q => q.w === (p.w || 2)); if (!g) G.push(g = { id: ldUid(), w: p.w || 2, lines: [] }); g.lines.push(p.pts); } delete it.paths; }
  it.pgroups ||= [];
  if (!it.strat) { it.strat = { meadow: "meadow", planting: "lush" }[it.surf] || "park"; delete it.surf; }
}
function ldUse(s) {
  if (!s || typeof s !== "object") return false;
  land = { on: s.on !== false, items: Array.isArray(s.items) ? s.items : [], groups: Array.isArray(s.groups) ? s.groups.filter(g => g?.id) : [], profiles: Array.isArray(s.profiles) && s.profiles.length ? s.profiles : LD_PROFILES(), style: s.style === "white" ? "white" : "colour" };
  for (const it of land.items) { it.ent = { ...LD_ENT(), ...(it.ent || {}) }; if (it.kind === "street") it.seg = (it.seg || []).slice(0, Math.max(0, (it.line?.length || 1) - 1)); ldUpgrade(it); }
  for (const it of land.items) if (it.group && !ldGrp(it.group)) delete it.group;
  return true;
}
async function ldLoad() {
  let got = false;
  ldUse({});                                                     // nothing until this proposal's landscape is read
  try { const r = await Forma.extensions.storage.getTextObject({ key: LD_PKEY() }); if (r?.data) got = ldUse(JSON.parse(r.data)); } catch (e) { console.warn("landscape load", e); }
  if (!got && ldPid) { try { const r = await Forma.extensions.storage.getTextObject({ key: LD_PKEY_OLD() }); if (r?.data) got = ldUse(JSON.parse(r.data)); } catch {} }
  if (!got) { try { got = ldUse(JSON.parse(localStorage.getItem(LD_LOCAL()) || "null")); } catch {} }
  if (!got && ldPid && !PLAN_VIEW) {
    // the landscape kept before proposals had their own (one for the whole project): the first proposal opened takes it over
    let old = null;
    try { const r = await Forma.extensions.storage.getTextObject({ key: LD_KEY }); if (r?.data) old = JSON.parse(r.data); } catch {}
    if (!old) try { old = JSON.parse(localStorage.getItem("pupa-landscape-v1:" + Forma.getProjectId()) || "null"); } catch {}
    if (old && !old.moved && Array.isArray(old.items) && old.items.length) {
      ldUse(old); ldSave(); await ldFlush();
      const mark = JSON.stringify({ moved: ldPid });
      try { localStorage.setItem("pupa-landscape-v1:" + Forma.getProjectId(), mark); } catch {}
      try { if (await Forma.getCanEdit()) await Forma.extensions.storage.setObject({ key: LD_KEY, data: mark }); } catch {}
      status("Landscape: the project's landscape now belongs to this proposal; other proposals start empty.");
    }
  }
}
// ---------- drawing with Forma's tools ----------
const ldPts = list => (list || []).map(p => [ldR(p.x), ldR(p.y), ldR(p.z ?? 0)]);
async function ldDraw(what) {                     // what: "polygon" | "line"; returns points or null
  if (ldTool) return null;
  ldNote("draw-" + what);
  if (PLAN_VIEW || ldDrawHere) {                     // drawn in the plan
    ldTool = true; renderLand();
    try { status(`Landscape: drawing a ${what === "line" ? "line" : "shape"} in the plan: click the points; double-click, Enter or Done finishes; Esc cancels.`); return await ldPlanDraw(what); }
    finally { ldTool = false; renderLand(); }
  }
  ldTool = true; renderLand();
  try {
    status(what === "line" ? "Landscape: click the points of the line in the 3D view; finish as Forma shows (Esc cancels)." : "Landscape: draw the shape in the 3D view (Esc cancels).");
    const r = what === "line" ? await Forma.designTool.getLine() : await Forma.designTool.getPolygon();
    const pts = ldPts(what === "line" ? r?.coordinates : r); ldNote("drawn", pts.length);
    if (what === "polygon" && pts.length > 3 && pts[0][0] === pts[pts.length - 1][0] && pts[0][1] === pts[pts.length - 1][1]) pts.pop();
    if (pts.length < (what === "line" ? 2 : 3)) { status("Landscape: cancelled."); return null; }
    return pts;
  } catch (e) { status("Landscape: drawing tool failed: " + e.message); return null; }
  finally { ldTool = false; renderLand(); }
}
async function ldAdd(kind) {
  const pts = await ldDraw(kind === "street" ? "line" : "polygon"); if (!pts) return;
  const n = land.items.filter(i => i.kind === kind).length + 1, it = { id: ldUid(), kind, name: `${LD_KINDS[kind]} ${n}`, on: true, ent: LD_ENT() };
  if (kind === "courtyard") Object.assign(it, { zone: pts, pgroups: [], subs: [], terrace: LD_TER(), strat: "auto" });   // new courtyards start automatic
  if (kind === "plaza") Object.assign(it, { shapes: [{ id: ldUid(), t: "paved", pts }] });
  if (kind === "street") Object.assign(it, { line: pts, seg: pts.slice(1).map(() => land.profiles[0].id) });
  if (kind === "parking") Object.assign(it, { zone: pts, turn: false, trees: 6 });
  ldSnap(); land.items.push(it); ldOpen = it.id; ldSave(); renderLand(); ldSchedule(); ldPvFit(it);
}
// the point lists of an item that can be edited: [list, closed, owner]
function ldLists(it) {
  const benches = [...(it.benchLines || []).map(b => [b.pts, false]), ...(it.hedgeLines || []).map(b => [b.pts, false])];   // bench lines, then hedge lines
  if (it.kind === "courtyard") return [[it.zone, true], ...(it.pgroups || []).flatMap(g => (g.lines || []).map(l => [l, false])), ...(it.subs || []).map(s => [s.pts, true]), ...benches];
  if (it.kind === "plaza") return [...(it.shapes || []).map(s => [s.pts, true]), ...benches];
  if (it.kind === "street") return [[it.line, false]];
  return [[it.zone, true]];
}
// ---------- editing shapes: shared operations ----------
// Every item keeps its shapes as point lists (ldLists). A handle is a corner ("c") or the middle of an edge ("e").
// The same operations serve the plan in the panel (drag with the mouse) and editing in the 3D view (click, click).
const ldUndo = [];
function ldSnap() { if (PLAN_VIEW) return; ldUndo.push(ldState()); if (ldUndo.length > 40) ldUndo.shift(); }
function ldUndoLast() {
  if (PLAN_VIEW) { ldPost({ t: "undo" }); return; }
  const s = ldUndo.pop(); if (!s) { status("Landscape: nothing to undo."); return; }
  const u = JSON.parse(s); if (Array.isArray(u)) land.items = u; else { land.items = u.i; land.groups = u.g || []; } if (!ldIt(ldOpen)) ldOpen = null;
  ldPv.sel = null; ldCommit(); status("Landscape: undone.");
}
function ldCommit() { ldSave(); renderLand(); ldSchedule(); ldShowHandles(); }
function ldHandles(it, part = null) {
  const H = [];
  ldLists(it).forEach(([L, closed], li) => {
    if (part != null && li !== part) return;
    L.forEach((p, i) => H.push({ t: "c", li, i, x: p[0], y: p[1] }));
    for (let i = 0; i + (closed ? 0 : 1) < L.length; i++) { const q = L[(i + 1) % L.length]; H.push({ t: "e", li, i, x: (L[i][0] + q[0]) / 2, y: (L[i][1] + q[1]) / 2 }); }
  });
  return H;
}
// what is at (x, y): a corner or an edge handle within tol, else a place on an edge ("s", with the nearest point on it), else null
function ldHit(it, x, y, tol, part = null) {
  let best = null;
  const H = ldHandles(it, part);
  for (const t of ["c", "e"]) { for (const h of H) if (h.t === t) { const d = Math.hypot(h.x - x, h.y - y); if (d <= tol && (!best || d < best.d)) best = { ...h, d }; } if (best) return best; }
  ldLists(it).forEach(([L, closed], li) => {
    if (part != null && li !== part) return;
    for (let i = 0; i + (closed ? 0 : 1) < L.length; i++) {
      const a = L[i], b = L[(i + 1) % L.length], dx = b[0] - a[0], dy = b[1] - a[1], LL = dx * dx + dy * dy;
      const t = LL ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / LL)) : 0, px = a[0] + dx * t, py = a[1] + dy * t, d = Math.hypot(px - x, py - y);
      if (d <= tol * 0.75 && (!best || d < best.d)) best = { t: "s", li, i, x: px, y: py, d };
    }
  });
  return best;
}
function ldMoveCorner(it, li, i, x, y) { const p = ldLists(it)[li][0][i]; p[0] = ldR(x); p[1] = ldR(y); }
// the edge after corner i moves sideways so that it runs through (x, y); a and b are its end points before the move
function ldMoveEdge(it, li, i, x, y, a, b) {
  const [L] = ldLists(it)[li], j = (i + 1) % L.length; a ||= [...L[i]]; b ||= [...L[j]];
  const dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy) || 1, nx = -dy / len, ny = dx / len, d = (x - a[0]) * nx + (y - a[1]) * ny;
  L[i][0] = ldR(a[0] + nx * d); L[i][1] = ldR(a[1] + ny * d); L[j][0] = ldR(b[0] + nx * d); L[j][1] = ldR(b[1] + ny * d);
}
function ldInsert(it, li, i, x, y) {                 // a new corner after corner i; returns its index
  const [L] = ldLists(it)[li];
  L.splice(i + 1, 0, [ldR(x), ldR(y), L[i][2] ?? 0]);
  if (it.kind === "street") it.seg.splice(i, 0, it.seg[i] ?? land.profiles[0].id);
  return i + 1;
}
function ldRemove(it, li, i) {
  const [L, closed] = ldLists(it)[li];
  if (L.length <= (closed ? 3 : 2)) { status("Landscape: a shape needs at least " + (closed ? "3 corners." : "2 points.")); return false; }
  L.splice(i, 1);
  if (it.kind === "street") it.seg.splice(Math.max(0, Math.min(i, it.seg.length) - 1), 1);
  return true;
}
// the item drawn at (x, y); the last drawn (on top) first
function ldItemAt(x, y) {
  for (let n = land.items.length - 1; n >= 0; n--) {
    const it = land.items[n]; if (!ldVis(it) || !ldReady(it)) continue;
    if (it.kind === "street") {
      const L = ld2(it.line);
      for (let i = 0; i + 1 < L.length; i++) { const W = ldPf(it.seg?.[i]).fields.reduce((a, f) => a + f.w, 0); if (ldSegD(x, y, L[i][0], L[i][1], L[i + 1][0], L[i + 1][1]) < Math.max(2, W * 0.6)) return it; }
    } else if (ldLists(it).some(([L, closed]) => closed ? ldInPoly(x, y, L) : false)) return it;
  }
  return null;
}

// ---------- editing: in the plan window only ----------
// (Editing by clicks in Forma's 3D view was removed on 11 December at Tadas's request: "Edit shape" opens the plan window.)
const ldEd = { hid: [], clicks: [], run: null, on: false, doors: false };
// a short history of tool starts and ends for the DEV probe (debug/panel.json)
function ldNote(step, n) { ldEd.clicks.push({ step, n, t: Math.round(performance.now() / 100) / 10 }); if (ldEd.clicks.length > 30) ldEd.clicks.shift(); }
function ldShowHandles() { const old = ldEd.hid; ldEd.hid = []; for (const m of old) Forma.render.remove({ id: m }).catch(() => {}); }   // leftovers only
function ldMoveAll(it, dx, dy, from) {                // from: the point lists as they were when the drag began
  const now = ldLists(it), was = from || now.map(([L]) => L.map(p => [...p]));
  now.forEach(([L], li) => L.forEach((p, i) => { p[0] = ldR(was[li][i][0] + dx); p[1] = ldR(was[li][i][1] + dy); }));
  if (!from) for (const k of ["add", "del"]) for (const p of it.doors?.[k] || []) { p[0] = ldR(p[0] + dx); p[1] = ldR(p[1] + dy); }
}
// entrances of a courtyard, in the plan: click at a building face to add one, click an entrance to take it away (also one found at a core)
function ldDoorToggle(it, x, y) {
  it.doors ||= { add: [], del: [] }; ldSnap();
  const E = ldPlan(it)?.L?.ent || [], at = E.find(R => Math.hypot(R.c[0] - x, R.c[1] - y) < Math.max(4, R.w / 2 + 1));
  const own = it.doors.add.findIndex(p => Math.hypot(p[0] - x, p[1] - y) < 4);
  if (own >= 0) it.doors.add.splice(own, 1);
  else if (at) it.doors.del.push([ldR(at.c[0]), ldR(at.c[1])]);
  else {
    const di = it.doors.del.findIndex(p => Math.hypot(p[0] - x, p[1] - y) < 6);
    if (di >= 0) it.doors.del.splice(di, 1);
    else { const f = ldFaceNear(x, y, 8); if (f) it.doors.add.push([ldR(f[0]), ldR(f[1])]); else { ldUndo.pop(); status("Landscape: click on or near a building face to add an entrance, or on the courtyard's edge for a gate."); return; } }
  }
  ldCommit();
}
// the nearest building face to a point (within maxd): a point 1 m in front of it
// keep an auto path clear of buildings: points closer than clr (4 m) are pushed away, a little at a time so a path between two
// buildings ends in the middle; the first keepS metres (the straight start out of a door) and the last keepE metres stay as they are
function ldKeepOff(P, Z, keepS = 0, keepE = 0, clr = 4) {
  if (!P || P.length < 2 || !ldBld) return P;
  const D = [P[0]];
  for (let i = 1; i < P.length; i++) { const a = P[i - 1], b = P[i], l = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.ceil(l / 1)); for (let k = 1; k <= n; k++) D.push([a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n]); }
  const bb = ldBB([D]), F = [];
  for (const B of ldBld) { if (B.b[0] > bb[2] + clr || B.b[2] < bb[0] - clr || B.b[1] > bb[3] + clr || B.b[3] < bb[1] - clr) continue; for (const f of B.fac) F.push(f); }
  if (!F.length) return P;
  const s = [0]; for (let i = 1; i < D.length; i++) s.push(s[i - 1] + Math.hypot(D[i][0] - D[i - 1][0], D[i][1] - D[i - 1][1]));
  const tot = s[s.length - 1], free = i => i > 0 && i < D.length - 1 && s[i] > keepS && s[i] < tot - keepE;
  const near = (x, y) => { let bd = Infinity, bq = null; for (const f of F) { const dx = f.b[0] - f.a[0], dy = f.b[1] - f.a[1], l2 = dx * dx + dy * dy || 1, t = Math.max(0, Math.min(1, ((x - f.a[0]) * dx + (y - f.a[1]) * dy) / l2)), qx = f.a[0] + dx * t, qy = f.a[1] + dy * t, d = Math.hypot(x - qx, y - qy); if (d < bd) { bd = d; bq = [qx, qy]; } } return [bd, bq]; };
  let moved = false;
  for (let it = 0; it < 10; it++) {
    let any = false;
    for (let i = 0; i < D.length; i++) {
      if (!free(i)) continue;
      const [d, q] = near(D[i][0], D[i][1]); if (d >= clr - 0.05 || !q) continue;
      const ux = d > 1e-6 ? (D[i][0] - q[0]) / d : 0, uy = d > 1e-6 ? (D[i][1] - q[1]) / d : 0, m = (clr - d) * 0.6, x = D[i][0] + ux * m, y = D[i][1] + uy * m;
      if (ldInPoly(x, y, Z)) { D[i] = [x, y]; any = moved = true; }
    }
    // smooth: each free point a little towards the middle of its neighbours (no kinks from the pushing)
    for (let i = 1; i + 1 < D.length; i++) if (free(i)) D[i] = [D[i][0] * 0.5 + (D[i - 1][0] + D[i + 1][0]) * 0.25, D[i][1] * 0.5 + (D[i - 1][1] + D[i + 1][1]) * 0.25];
    if (!any) break;
  }
  for (let i = 0; i < D.length; i++) if (free(i)) {                 // last: the full distance, no smoothing after it
    const [d, q] = near(D[i][0], D[i][1]); if (d >= clr || !q || d < 1e-6) continue;
    const x = D[i][0] + (D[i][0] - q[0]) / d * (clr - d), y = D[i][1] + (D[i][1] - q[1]) / d * (clr - d); if (ldInPoly(x, y, Z)) { D[i] = [x, y]; moved = true; }
  }
  if (!moved) return P;
  const dp = (Q, e) => { if (Q.length < 3) return Q; let im = 0, dm = 0; const a = Q[0], b = Q[Q.length - 1], dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1;
    for (let i = 1; i + 1 < Q.length; i++) { const d = Math.abs((Q[i][0] - a[0]) * dy - (Q[i][1] - a[1]) * dx) / l; if (d > dm) { dm = d; im = i; } }
    return dm < e ? [a, b] : [...dp(Q.slice(0, im + 1), e).slice(0, -1), ...dp(Q.slice(im), e)]; };
  return dp(D, 0.08);
}
function ldFaceAt(x, y, maxd) {                                // the building face nearest a point (in front of it): the face, along it, its direction
  let best = null, bd = maxd;
  for (const B of ldBld || []) for (const f of B.fac) {
    const dx = f.b[0] - f.a[0], dy = f.b[1] - f.a[1], L = Math.hypot(dx, dy) || 1, ux = dx / L, uy = dy / L, s = ((x - f.a[0]) * ux + (y - f.a[1]) * uy), o = (x - f.a[0]) * f.n[0] + (y - f.a[1]) * f.n[1];
    if (s < -0.5 || s > L + 0.5 || o < -0.5 || o > bd) continue;
    bd = o; best = { f, s: Math.max(0, Math.min(L, s)), ux, uy, len: L };
  }
  return best;
}
function ldFaceNear(x, y, maxd) {
  let best = null, bd = maxd;
  for (const B of ldBld || []) for (const f of B.fac) {
    const dx = f.b[0] - f.a[0], dy = f.b[1] - f.a[1], L = Math.hypot(dx, dy) || 1, s = Math.max(0.5, Math.min(L - 0.5, ((x - f.a[0]) * dx + (y - f.a[1]) * dy) / L)), px = f.a[0] + dx / L * s, py = f.a[1] + dy / L * s, d = Math.hypot(x - px, y - py);
    if (d < bd) { bd = d; best = [px + f.n[0], py + f.n[1]]; }
  }
  return best;
}
// gates: where the auto paths leave the courtyard; a click on the edge adds one, a click on one takes it away, a drag moves it along the edge
function ldGateEdit(it, i, p) {
  const cur = (ldPlan(it)?.L?.gates || []).map(q => [ldR(q[0]), ldR(q[1])]); ldSnap();
  if (i == null) cur.push([ldR(p[0]), ldR(p[1])]); else if (!p) cur.splice(i, 1); else cur[i] = [ldR(p[0]), ldR(p[1])];
  it.gates = cur; ldCommit();
}
const ldGateAt = (it, sx, sy) => (ldPvPlan(it)?.L?.gates || []).findIndex(g => { const [gx, gy] = ldPvS(g[0], g[1]); return Math.hypot(gx - sx, gy - sy) <= 9; });
// an entrance moved along its face (t metres) or made wider / narrower (w): it becomes the user's own entrance
function ldDoorSet(it, Rr, t, w) {
  it.doors ||= { add: [], del: [] }; ldSnap();
  const own = it.doors.add.findIndex(p => Math.hypot(p[0] - Rr.c[0], p[1] - Rr.c[1]) < Rr.w / 2 + 3);
  if (own >= 0) it.doors.add.splice(own, 1); else it.doors.del.push([ldR(Rr.c[0]), ldR(Rr.c[1])]);   // a found one (core, path) is replaced by the user's
  const o = Rr.d / 2 - 1, x = Rr.c[0] - Rr.n[0] * o + Rr.u[0] * t, y = Rr.c[1] - Rr.n[1] * o + Rr.u[1] * t;
  it.doors.add.push([ldR(x), ldR(y), Math.round(Math.max(3, w) * 10) / 10]);
  ldCommit();
}
// terraces in the plan (Edit terraces): the one under a point and which handle; set, take away, add (stored in it.terEd)
function ldTerAt(it, sx, sy) {
  const L = ldPvPlan(it)?.L, E = L ? [...L.ter, ...L.cafe] : [];
  for (const R of E) { const [fx, fy] = ldPvS(R.front[0], R.front[1]); if (Math.hypot(fx - sx, fy - sy) <= 8) return { R, h: "depth" }; }
  for (const R of E) for (const e of [-1, 1]) { const [hx, hy] = ldPvS(R.c[0] + R.u[0] * e * R.w / 2, R.c[1] + R.u[1] * e * R.w / 2); if (Math.hypot(hx - sx, hy - sy) <= 8) return { R, h: "end", e }; }
  const [x, y] = ldPvW(sx, sy);
  for (const R of E) if (ldInPoly(x, y, R.pts)) return { R, h: "move" };
  return null;
}
function ldTerShape(R, g, x, y, x0, y0) {                         // a terrace dragged: [s along its face from its old centre, width, depth]
  const s = (x - R.c[0]) * R.u[0] + (y - R.c[1]) * R.u[1];
  if (g.h === "move") return [(x - x0) * R.u[0] + (y - y0) * R.u[1], R.w, R.d];
  if (g.h === "end") { const fix = -g.e * R.w / 2, w = Math.max(1, Math.abs(s - fix)); return [(s + fix) / 2, w, R.d]; }
  const o = (x - R.c[0]) * R.n[0] + (y - R.c[1]) * R.n[1] + R.d / 2; return [0, R.w, Math.max(0.8, o)];
}
function ldTerSet(it, R, sh) {                                     // sh = [shift along the face, width, depth]; null: take it away
  it.terEd ||= { add: [], del: [] }; it.terEd.add ||= []; it.terEd.del ||= []; ldSnap();
  if (R.own != null) it.terEd.add.splice(R.own, 1); else it.terEd.del.push([ldR(R.c[0]), ldR(R.c[1])]);
  if (sh) { const [s, w, d] = sh, bx = R.c[0] - R.n[0] * R.d / 2 + R.u[0] * s, by = R.c[1] - R.n[1] * R.d / 2 + R.u[1] * s; it.terEd.add.push([ldR(bx + R.n[0] * d / 2), ldR(by + R.n[1] * d / 2), ldR(w), ldR(d)]); }
  ldCommit();
}
function ldTerAdd(it, x, y) {
  const F = ldFaceAt(x, y, 10); if (!F) { status("Landscape: click in front of a building face to add a terrace."); return; }
  const T = { ...LD_TER(), ...(it.terrace || {}) }, w = Math.max(1.5, T.w), d = Math.max(1, T.d), px = F.f.a[0] + F.ux * F.s, py = F.f.a[1] + F.uy * F.s;
  it.terEd ||= { add: [], del: [] }; it.terEd.add ||= []; ldSnap();
  it.terEd.add.push([ldR(px + F.f.n[0] * d / 2), ldR(py + F.f.n[1] * d / 2), w, d]); ldCommit();
}
// the entrance under a point of the plan, and whether an end of it (to change its width) was hit
function ldDoorAt(it, sx, sy) {
  const E = ldPvPlan(it)?.L?.ent || [];
  for (const Rr of E) for (const e of [-1, 1]) { const [hx, hy] = ldPvS(Rr.c[0] + Rr.u[0] * e * Rr.w / 2, Rr.c[1] + Rr.u[1] * e * Rr.w / 2); if (Math.hypot(hx - sx, hy - sy) <= 8) return { R: Rr, end: e }; }
  const [x, y] = ldPvW(sx, sy);
  for (const Rr of E) if (ldInPoly(x, y, Rr.pts)) return { R: Rr, end: 0 };
  return null;
}
// "Edit shape" and "Entrances": the plan window with this item chosen (in the panel when Forma has no floating window)
let ldPlanAlive = false, ldPlanAck = 0, ldPlanAckWait = null;
async function ldEditPlan(id, mode = null) {
  const it0 = ldIt(id); ldOpen = id; ldMore = null; ldPv.mode = mode; ldPv.sel = null; if (it0) { ldPv.partOf = id; ldPv.part = ldMainPart(it0); } renderLand();   // the element itself is chosen
  if (!ldFloat()) { const card = $("ld_planCard"); card.classList.remove("hidden"); if (card.classList.contains("shut")) $("ld_planHead").click(); ldPvFit(ldIt(id)); ldPvMode(); card.scrollIntoView({ block: "nearest" }); return; }
  if (ldPlanAlive) {                                  // already open: it is told what to show; no answer within a second = it was closed
    const ack = ldPlanAck;
    const got = await new Promise(r => { const t = setTimeout(() => r(false), 2500); ldPlanAckWait = () => { clearTimeout(t); r(true); }; ldPost({ t: "sel", open: id, fit: true, mode }); });
    ldPlanAckWait = null;
    if (got || ldPlanAck !== ack) return;
    ldPlanAlive = false;
  }
  await ldOpenPlan();
}
function ldPvMode() {                                // the line under the plan's title: what a click does now
  const el = $("ld_pmode"); if (!el) return;
  const it = ldIt(ldOpen), doors = ldPv.mode === "doors" && it?.kind === "courtyard", D = ldPv.draw, ters = ldPv.mode === "ters" && it;
  el.classList.toggle("hidden", !doors && !D && !ters);
  if (D) el.firstChild.textContent = `Drawing a ${D.what === "line" ? "line" : "shape"}: click the points; double-click or Enter finishes, Backspace takes the last away, Esc cancels. `;
  else if (ters) el.firstChild.textContent = `Terraces of ${it.name}: click in front of a building face to add one; drag to move along the face, end squares to change the width, the round handle for the depth; click one to take it away. `;
  else if (doors) el.firstChild.textContent = `Entrances of ${it.name}: click near a building face to add one, on the courtyard's edge for a gate (where paths go out); drag to move, end squares to widen; click one to take it away. `;
}

// ---------- what the plan shows besides the landscape: the Forma scene seen from above ----------
// proposal and base buildings, generic models, Forma's own trees and vegetation areas, the site limit; read once, again after a model edit
let ldScene = null, ldSceneBusy = null;
const ldPlanOpen = () => { if (PLAN_VIEW) return true; try { return localStorage.getItem("pupa-land-plan") !== "0"; } catch { return true; } };   // in the main window (no floating window): open unless closed
// the plan is on screen: its own window, or in the panel (shown there when there is no floating window) with the Landscape page and the card open.
// Only then is the scene read (every building, imported model and tree): not at start and not after every model edit.
const ldPlanSeen = () => PLAN_VIEW || (ldPlanOpen() && !$("page-land").classList.contains("hidden") && !$("ld_planCard").classList.contains("hidden"));
function ldSceneLoad() {
  if (ldScene || ldSceneBusy) return ldSceneBusy;
  if (!ldPlanSeen()) return null;
  const S = { gen: [], trees: [], areas: [], site: [] };
  return ldSceneBusy = (async () => {
    await ldBuildings(); ldPvDraw();
    const cat = async c => { try { return await ask(Forma.geometry.getPathsByCategory({ category: c })); } catch { return []; } };
    const top = list => { const set = new Set(list); return list.filter(p => { for (let i = p.lastIndexOf("/"); i > 0; i = p.lastIndexOf("/", i - 1)) if (set.has(p.slice(0, i))) return false; return true; }); };
    for (const p of top(await cat("site_limit"))) { try { const f = await ask(Forma.geometry.getFootprint({ path: p })); if (f?.coordinates?.length > 1) S.site.push(f.coordinates.map(q => [q[0], q[1]])); } catch {} }
    ldScene = S; ldPvDraw();
    ldCores().then(ldPvDraw).catch(() => {});                       // ground floors with their functions
    await pool(top(await cat("generic")), 8, async p => { const t = await triOf(p); const B = t && ldFoot(t); if (B) S.gen.push(B); });
    ldPvDraw();
    const veg = top(await cat("vegetation")); let n = 0;
    await pool(veg.slice(0, 20000), 8, async p => {
      const t = await triOf(p); if (!t) return;
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, z0 = Infinity, z1 = -Infinity;
      for (let i = 0; i < t.length; i += 3) { const x = t[i], y = t[i + 1], z = t[i + 2]; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; if (z < z0) z0 = z; if (z > z1) z1 = z; }
      if (x1 - x0 < 25 && y1 - y0 < 25 && z1 - z0 > 1.5) S.trees.push({ x: (x0 + x1) / 2, y: (y0 + y1) / 2, r: Math.max(0.5, (x1 - x0 + y1 - y0) / 4) });    // a tree: small and tall
      else { const B = ldFoot(t); if (B) S.areas.push(B); }
      if (++n % 400 === 0) ldPvDraw();
    });
    ldPvDraw();
  })().catch(e => console.warn("landscape plan scene", e)).finally(() => { ldSceneBusy = null; });
}
function ldPaintFoot(g, list, fill, stroke, w, view) {
  g.fillStyle = fill; g.strokeStyle = stroke; g.lineWidth = w;
  for (const B of list) {
    if (B.b[2] < view[0] || B.b[0] > view[2] || B.b[3] < view[1] || B.b[1] > view[3]) continue;
    for (let i = 0, t = B.t; i < t.length; i += 6) { g.beginPath(); g.moveTo(t[i], t[i + 1]); g.lineTo(t[i + 2], t[i + 3]); g.lineTo(t[i + 4], t[i + 5]); g.closePath(); g.fill(); g.stroke(); }   // one by one: roof and floor lie on each other with opposite turns
  }
}

// ---------- drawing in the plan (its toolbar): click the points; double-click, Enter or Done finishes; Backspace takes the last away; Esc cancels
let ldDrawHere = false;
function ldPlanDraw(what) {
  return new Promise(res => {
    ldPv.draw = { what, pts: [], res, mouse: null }; ldPvMode(); ldPvDraw();
    if (!ldBld) ldBuildings().then(() => ldPvDraw()).catch(() => {});   // building corners to snap to while drawing
    if (window.__nextDraw && window.__draw?.length) window.__nextDraw(what).then(a => { if (ldPv.draw?.res !== res) return; ldPv.draw.pts = (a || []).map(p => [p[0], p[1]]); ldPlanDrawEnd(!!a); });   // tests only: answers queued by the stand-in for Forma
  });
}
// snapping while drawing (and for the point under the mouse): corners first, then edges, of the landscape and of buildings; Alt: no snap
function ldPvSnapAt(p, alt) {
  if (alt) return { p, k: null };
  const tol = 10 / ldPv.k, D = ldPv.draw;
  if (D && D.what === "polygon" && D.pts.length > 2 && Math.hypot(D.pts[0][0] - p[0], D.pts[0][1] - p[1]) < tol) return { p: [...D.pts[0]], k: "close" };
  let q = null, best = tol;
  const corner = c => { const d = Math.hypot(c[0] - p[0], c[1] - p[1]); if (d < best) { best = d; q = [c[0], c[1]]; } };
  for (const o of land.items) if (ldVis(o)) for (const [L] of ldLists(o)) for (const c of L || []) corner(c);
  if (D) D.pts.forEach(corner);
  const nearB = (ldBld || []).filter(B => !(p[0] < B.b[0] - tol || p[0] > B.b[2] + tol || p[1] < B.b[1] - tol || p[1] > B.b[3] + tol));
  for (const B of nearB) for (const f of B.fac || []) corner(f.a);
  if (q) return { p: q, k: "corner" };
  best = 6 / ldPv.k;
  const edge = (a, c) => { const dx = c[0] - a[0], dy = c[1] - a[1], l2 = dx * dx + dy * dy; if (!l2) return; const s = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2)), x = a[0] + dx * s, y = a[1] + dy * s, d = Math.hypot(x - p[0], y - p[1]); if (d < best) { best = d; q = [x, y]; } };
  for (const o of land.items) if (ldVis(o)) for (const [L, closed] of ldLists(o)) if (L) for (let i = 0; i + (closed === false ? 1 : 0) < L.length; i++) edge(L[i], L[(i + 1) % L.length]);
  for (const B of nearB) for (const f of B.fac || []) edge(f.a, f.b);
  return q ? { p: q, k: "edge" } : { p, k: null };
}
function ldPlanDrawAdd(p, alt) {
  const D = ldPv.draw; if (!D) return;
  const S = ldPvSnapAt(p, alt);
  if (S.k === "close") { ldPlanDrawEnd(true); return; }   // back at the first point: closed
  D.pts.push([S.p[0], S.p[1]]); ldPvDraw();
}
async function ldPlanDrawEnd(ok) {
  const D = ldPv.draw; if (!D) return;
  ldPv.draw = null; ldPvMode(); ldPvDraw();
  const pts = D.pts.filter((p, i) => !i || Math.hypot(p[0] - D.pts[i - 1][0], p[1] - D.pts[i - 1][1]) > 0.05);
  if (!ok || pts.length < (D.what === "line" ? 2 : 3)) { status("Landscape: cancelled."); D.res(null); return; }
  const z = await Promise.all(pts.map(p => ask(Forma.terrain.getElevationAt({ x: p[0], y: p[1] }), 4000).then(v => typeof v === "number" && isFinite(v) ? v : 0, () => 0)));
  D.res(pts.map((p, i) => [ldR(p[0]), ldR(p[1]), ldR(z[i])]));
}
// the plan's toolbar: new items, and what can be drawn into the chosen one
function ldPvTools() {
  const el = $("ld_ptools"); if (!el) return;
  const it = ldIt(ldOpen), part = it ? ldPartOf(it) : null, r = it ? ldPartRow(it, part) : null;
  const B = (act, label, extra = "", title = "") => `<button class="add" data-act="${act}" ${extra}${title ? ` title="${esc(title)}"` : ""}>${label}</button>`;
  const own = !it ? "" : it.kind === "courtyard" ? (r?.k === "path" ? B("addLine", "+ Line", `data-g="${r.i}"`, "Another line in " + r.name) : "") + B("addGroup", "+ Path", "", "A new path group") + B("addSub", "+ Green zone", 'data-s="lush"') + B("addSub", "+ Playground", 'data-s="play"') + B("addBench", "+ Benches") + B("addHedge", "+ Hedge")
    : it.kind === "plaza" ? B("addShape", "+ Paved", 'data-t="paved"') + B("addShape", "+ Green", 'data-t="green"') + B("addShape", "+ Water", 'data-t="water"') + B("addShape", "+ Playground", 'data-t="play"') + B("addBench", "+ Benches") + B("addHedge", "+ Hedge") : "";
  el.dataset.id = it?.id || "";
  el.innerHTML = `<div class="trow new"><span class="lbl">New</span>${["courtyard", "plaza", "parking"].map(k => `<button data-k="${k}" title="Draw a new element">${LD_KINDS[k]}</button>`).join("")}</div>${own ? `<div class="trow add"><span class="lbl">Add to <b>${esc(it.name)}</b></span>${own}</div>` : ""}`;
  el.querySelectorAll("button").forEach(b => b.disabled = ldTool);
}
function ldPvLabel() {                                // the chosen item and part, under the plan's title
  if (ldOpen !== ldPv.partOf) { ldPv.partOf = ldOpen; ldPv.part = null; ldPv.sel = null; }
  const el = $("ld_psel"), it = ldIt(ldOpen); if (!el) return;
  const part = it ? ldPartOf(it) : null;
  el.textContent = it ? it.name + (part != null && part !== ldMainPart(it) ? " › " + (ldPartNames(it)[part] || "") : "") : "";
  ldPvTools(); ldPvDraw();
}

// ---------- the plan: all items seen from above, edited with the mouse ----------
const ldPv = { ent: (() => { try { return localStorage.getItem("pupa-land-plan-ent") !== "0"; } catch { return true; } })(), cx: 0, cy: 0, k: 2, w: 0, h: 300, drag: null, hover: null, sel: null, raf: 0, fitted: false, cache: new Map(), snap: [] };
const ldPvS = (x, y) => [ldPv.w / 2 + (x - ldPv.cx) * ldPv.k, ldPv.h / 2 - (y - ldPv.cy) * ldPv.k];
const ldPvW = (sx, sy) => [ldPv.cx + (sx - ldPv.w / 2) / ldPv.k, ldPv.cy - (sy - ldPv.h / 2) / ldPv.k];
function ldPvFit(it) {
  const lists = (it ? [it] : land.items.filter(ldReady)).flatMap(i => ldLists(i).map(l => l[0])).filter(l => l?.length);
  if (!lists.length || !ldPv.w) return;
  const b = ldBB(lists, it?.kind === "street" ? 12 : 4);
  ldPv.cx = (b[0] + b[2]) / 2; ldPv.cy = (b[1] + b[3]) / 2;
  ldPv.k = Math.max(0.02, Math.min(40, (ldPv.w - 24) / Math.max(1, b[2] - b[0]), (ldPv.h - 24) / Math.max(1, b[3] - b[1])));
  ldPv.fitted = true; ldPvDraw();
}
function ldPvPlan(it) {
  const vis = land.items.filter(o => ldVis(o) && ldReady(o)), above = ldAbove(vis, vis.indexOf(it));
  const sig = JSON.stringify([it, it.kind === "street" ? land.profiles : 0, ldBldRev, !!ldBld, ldCoreRev, above]), c = ldPv.cache.get(it.id);
  if (c?.sig === sig) return c.plan;
  let plan = null; try { plan = ldPlan(it); if (plan) plan.inst = ldCull(plan.inst, above); } catch (e) { console.warn("landscape plan", e); }
  ldPv.cache.set(it.id, { sig, plan }); return plan;
}
function ldPvDraw() { if (!ldPv.raf) ldPv.raf = requestAnimationFrame(() => { ldPv.raf = 0; ldPvPaint(); }); }
// entourage in the plan: each object drawn as its model's outline seen from above (the same models as in Forma), turned and scaled like there
const ldPvBoxes = new Map();
function ldPvBox(q) {
  const key = q.k + ":" + (q.t || "");
  if (ldPvBoxes.has(key)) return ldPvBoxes.get(key);
  let M = null;
  try {
    M = q.k === "bench" ? (q.t === "long" ? null : ldBenchModel()) : q.k === "car" ? ldCarModel(0) : q.k === "bike" ? ldBikeModel(0) : q.k === "stand" ? ldStandModel()
      : q.k === "table" ? ldTableModel() : q.k === "umbrella" ? ldUmbrellaModel() : q.k === "play" ? ldPlayModel(q.t) : null;
  } catch {}
  let b = q.k === "bench" && q.t === "long" ? [-1.5, -0.25, 1.5, 0.25] : null;           // the long bench is built inline in ldMeshes: same size
  if (M?.p?.length) { b = [1e9, 1e9, -1e9, -1e9]; for (let i = 0; i < M.p.length; i += 3) { b[0] = Math.min(b[0], M.p[i]); b[1] = Math.min(b[1], M.p[i + 1]); b[2] = Math.max(b[2], M.p[i]); b[3] = Math.max(b[3], M.p[i + 1]); } }
  ldPvBoxes.set(key, b); return b;
}
const LD_PV_ENT = { bench: ["#8a7a66", "#6b5d4c"], car: ["#c8c8cc", "#8e8e93"], bike: ["#9a9aa0", "#6e6e73"], stand: ["#b0b0b4", "#8e8e93"], table: ["#ffffff", "#9a9aa0"],
  umbrella: ["rgba(239,233,221,.85)", "#b9b2a3"], play: ["#e3b65a", "#b88a35"] };
function ldPvEnt(g, inst, view, k) {
  const [vx0, vy0, vx1, vy1] = view, small = k < 1.2;                                         // zoomed far out: people as dots only
  g.lineWidth = 0.8 / k;
  for (const q of inst) {
    if (q.x < vx0 - 5 || q.x > vx1 + 5 || q.y < vy0 - 5 || q.y > vy1 + 5) continue;
    if (q.k === "hedge") { const c = Math.cos(q.a || 0), sn = Math.sin(q.a || 0), l = q.l / 2, w = (q.hw || 0.5) / 2; g.beginPath(); for (const [u, v] of [[-l, -w], [l, -w], [l, w], [-l, w]]) g.lineTo(q.x + u * c - v * sn, q.y + u * sn + v * c); g.closePath(); g.fillStyle = "#86a463"; g.fill(); g.strokeStyle = "#5f8146"; g.stroke(); continue; }
    if (q.k === "bush") { g.beginPath(); g.arc(q.x, q.y, q.r || 0.6, 0, 7); g.fillStyle = "#93b26f"; g.fill(); g.strokeStyle = "#6f8f50"; g.stroke(); continue; }
    if (q.k === "person") { const r = 0.28 * (q.sc || 1); g.beginPath(); g.arc(q.x, q.y, Math.max(r, (small ? 1.1 : 1.6) / k), 0, 7); g.fillStyle = "#4a4a4f"; g.fill(); continue; }
    const col = LD_PV_ENT[q.k], b = col && ldPvBox(q); if (!b) continue;
    const sc = q.sc || 1, c = Math.cos(q.a || 0) * sc, sn = Math.sin(q.a || 0) * sc;
    g.save(); g.transform(c, sn, -sn, c, q.x, q.y); g.lineWidth = 0.8 / k / sc;
    g.beginPath(); if (q.k === "umbrella" || q.k === "table") g.arc((b[0] + b[2]) / 2, (b[1] + b[3]) / 2, Math.max(b[2] - b[0], b[3] - b[1]) / 2, 0, 7); else g.rect(b[0], b[1], b[2] - b[0], b[3] - b[1]);
    g.fillStyle = col[0]; g.fill(); g.strokeStyle = col[1]; g.stroke(); g.restore();
  }
}
function ldPvEntBtn() { const b = $("ld_pent"); if (b) { b.classList.toggle("on", ldPv.ent); b.title = ldPv.ent ? "Hide people, benches, cars and other entourage in the plan" : "Show people, benches, cars and other entourage in the plan"; } }
function ldPvPaint() {
  const c = $("ld_plan"); if (!c || !c.clientWidth) return;
  const dpr = window.devicePixelRatio || 1, w = c.clientWidth, h = c.clientHeight || ldPv.h;
  if (ldPv.w !== w || ldPv.h !== h || c.width !== Math.round(w * dpr)) { ldPv.w = w; ldPv.h = h; c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); }
  if (!ldPv.fitted) { ldPvFit(ldIt(ldOpen)); if (!ldPv.fitted) return; }
  const g = c.getContext("2d"), k = ldPv.k, sel = ldIt(ldOpen);
  g.setTransform(dpr, 0, 0, dpr, 0, 0); g.fillStyle = "#f3f3ef"; g.fillRect(0, 0, w, h);
  g.save(); g.transform(k, 0, 0, -k, w / 2 - ldPv.cx * k, h / 2 + ldPv.cy * k);                 // from here: metres, north up
  const [vx0, vy1] = ldPvW(0, 0), [vx1, vy0] = ldPvW(w, h), view = [vx0, vy0, vx1, vy1], S = ldScene || { gen: [], trees: [], areas: [], site: [] };
  ldPaintFoot(g, S.areas, "#d9e3c8", "#d9e3c8", 0.05, view);                                  // Forma's vegetation areas
  for (const it of land.items) {
    if (!ldVis(it) || !ldReady(it)) continue;
    const plan = ldPvPlan(it); if (!plan) continue;
    g.save(); g.globalAlpha = !sel || it === sel ? 1 : 0.6; plan.draw(g); g.restore();
  }
  g.lineJoin = "round";
  ldPaintFoot(g, S.gen, "#e4e4e7", "#b9b9be", 0.06, view);                                    // generic models
  ldPaintFoot(g, (ldBld || []).filter(B => !B.opt), "#cfcfd3", "#b4b4b9", 0.06, view);        // base buildings
  ldPaintFoot(g, (ldBld || []).filter(B => B.opt), "#9d9da3", "#8a8a90", 0.06, view);          // proposal buildings
  for (const sp of ldGround || []) {                                                           // the ground floors with their functions (Forma's colours)
    g.beginPath(); sp.ring.forEach((p, i) => i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])); g.closePath();
    g.fillStyle = sp.core ? "#6e6e75" : sp.col; g.globalAlpha = sp.core ? 1 : 0.8; g.fill(); g.globalAlpha = 1; g.strokeStyle = "#ffffff"; g.lineWidth = 1.2 / k; g.stroke();
  }
  g.lineWidth = 1 / k;
  for (const q of S.trees) { if (q.x < vx0 - 10 || q.x > vx1 + 10 || q.y < vy0 - 10 || q.y > vy1 + 10) continue; g.beginPath(); g.arc(q.x, q.y, q.r, 0, 7); g.fillStyle = "rgba(140,175,110,.75)"; g.fill(); g.strokeStyle = "#6f8f55"; g.stroke(); }
  for (const it of land.items) {                                                               // landscape trees over the buildings' edges
    if (!ldVis(it) || !ldReady(it)) continue;
    const plan = ldPvPlan(it); if (!plan) continue;
    g.save(); g.globalAlpha = !sel || it === sel ? 0.85 : 0.5;
    ldPvEnt(g, ldPv.ent ? plan.inst : plan.inst.filter(q => q.dl), view, k);                  // drawn hedges stay when the entourage is hidden                                              // entourage under the tree crowns
    for (const q of plan.inst) { if (q.k !== "tree") continue; g.beginPath(); g.arc(q.x, q.y, q.d / 2, 0, 7); g.fillStyle = "#7fa75b"; g.fill(); g.strokeStyle = "#5e8944"; g.stroke(); }
    g.restore();
  }
  g.setLineDash([3 / k, 2 / k]); g.strokeStyle = "#d4473b"; g.lineWidth = 1.5 / k;              // site limit
  for (const r of S.site) { g.beginPath(); r.forEach((p, i) => i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])); g.stroke(); }
  g.setLineDash([]);
  g.restore();
  if (sel && ldPv.mode === "ters") {                                                           // terraces to edit: green outlines, end squares, a round depth handle
    const L = ldPvPlan(sel)?.L, col = "#2f9e44";
    const ring = (P, dash) => { g.beginPath(); P.forEach((p, i) => { const [x, y] = ldPvS(p[0], p[1]); i ? g.lineTo(x, y) : g.moveTo(x, y); }); g.closePath(); g.setLineDash(dash); g.lineWidth = 2; g.strokeStyle = col; g.stroke(); g.setLineDash([]); };
    for (const R of L ? [...L.ter, ...L.cafe] : []) {
      const td = ldPv.terDrag?.R === R ? ldPv.terDrag : null;
      ring(R.pts, td ? [4, 3] : []);
      for (const e of [-1, 1]) { const [x, y] = ldPvS(R.c[0] + R.u[0] * e * R.w / 2, R.c[1] + R.u[1] * e * R.w / 2); g.beginPath(); g.rect(x - 4, y - 4, 8, 8); g.fillStyle = "#fff"; g.fill(); g.lineWidth = 1.5; g.strokeStyle = col; g.stroke(); }
      { const [x, y] = ldPvS(R.front[0], R.front[1]); g.beginPath(); g.arc(x, y, 4.5, 0, 7); g.fillStyle = "#fff"; g.fill(); g.lineWidth = 1.5; g.strokeStyle = col; g.stroke(); }
      if (td) { const [s, w, d] = td.sh, b0 = [R.c[0] - R.n[0] * R.d / 2 + R.u[0] * s, R.c[1] - R.n[1] * R.d / 2 + R.u[1] * s], P = (a, o) => [b0[0] + R.u[0] * a + R.n[0] * o, b0[1] + R.u[1] * a + R.n[1] * o]; ring([P(-w / 2, 0), P(w / 2, 0), P(w / 2, d), P(-w / 2, d)], []); }
    }
  }
  if (sel && ldPv.mode === "doors" && sel.kind === "courtyard") {                             // entrances to click
    const ring = (P, dash) => { g.beginPath(); P.forEach((p, i) => { const [x, y] = ldPvS(p[0], p[1]); i ? g.lineTo(x, y) : g.moveTo(x, y); }); g.closePath(); g.setLineDash(dash); g.lineWidth = 2; g.strokeStyle = "#ff9500"; g.stroke(); g.setLineDash([]); };
    (ldPvPlan(sel)?.L?.gates || []).forEach((q, i) => {                                       // gates on the edge
      const p = ldPv.gateDrag?.i === i ? ldPv.gateDrag.p : q, [x, y] = ldPvS(p[0], p[1]);
      g.beginPath(); g.arc(x, y, 7, 0, 7); g.fillStyle = "#fff"; g.fill(); g.lineWidth = 2.5; g.strokeStyle = "#ff9500"; g.setLineDash(ldPv.gateDrag?.i === i ? [3, 2] : []); g.stroke(); g.setLineDash([]);
      g.beginPath(); g.moveTo(x - 3, y); g.lineTo(x + 3, y); g.strokeStyle = "#ff9500"; g.lineWidth = 2; g.stroke();
    });
    for (const R of ldPvPlan(sel)?.L?.ent || []) {
      const dd = ldPv.doorDrag?.R === R ? ldPv.doorDrag : null;
      ring(R.pts, dd ? [4, 3] : []);
      for (const e of [-1, 1]) { const [x, y] = ldPvS(R.c[0] + R.u[0] * e * R.w / 2, R.c[1] + R.u[1] * e * R.w / 2); g.beginPath(); g.rect(x - 4, y - 4, 8, 8); g.fillStyle = "#fff"; g.fill(); g.lineWidth = 1.5; g.strokeStyle = "#ff9500"; g.stroke(); }
      if (dd) { const m = [R.c[0] + R.u[0] * dd.t, R.c[1] + R.u[1] * dd.t], hw = dd.w / 2, hd = R.d / 2, P = (a, b) => [m[0] + R.u[0] * a + R.n[0] * b, m[1] + R.u[1] * a + R.n[1] * b]; ring([P(-hw, -hd), P(hw, -hd), P(hw, hd), P(-hw, hd)], []); }
    }
  }
  if (sel && ldReady(sel)) {                                                                   // the chosen item: its parts thin, the chosen part bold with handles
    const part = ldPartOf(sel);
    g.lineJoin = "round";
    ldLists(sel).forEach(([L, closed], li) => {
      g.beginPath(); L.forEach((p, i) => { const [x, y] = ldPvS(p[0], p[1]); i ? g.lineTo(x, y) : g.moveTo(x, y); }); if (closed) g.closePath();
      if (li === part) { g.setLineDash([]); g.strokeStyle = "rgba(255,255,255,.9)"; g.lineWidth = 5; g.stroke(); g.strokeStyle = "#007aff"; g.lineWidth = 2.5; g.stroke(); }
      else { g.setLineDash([4, 3]); g.strokeStyle = "rgba(0,122,255,.75)"; g.lineWidth = 1; g.stroke(); g.setLineDash([]); }
    });
    const same = (a, b) => a && b && a.t === b.t && a.li === b.li && a.i === b.i, act = ldPv.drag?.h || ldPv.hover;
    for (const hd of part == null ? [] : ldHandles(sel, part)) {
      const [x, y] = ldPvS(hd.x, hd.y), on = same(hd, act), pick = hd.t === "c" && same(hd, ldPv.sel);
      g.beginPath(); if (hd.t === "c") g.arc(x, y, on ? 6.5 : 5, 0, 7); else g.rect(x - (on ? 5 : 4), y - (on ? 5 : 4), on ? 10 : 8, on ? 10 : 8);
      g.fillStyle = on || pick ? "#007aff" : "#fff"; g.fill(); g.lineWidth = 1.5; g.strokeStyle = "#007aff"; g.stroke();
    }
    if (ldPv.hover?.t === "s") { const [x, y] = ldPvS(ldPv.hover.x, ldPv.hover.y); g.beginPath(); g.arc(x, y, 4, 0, 7); g.fillStyle = "rgba(0,122,255,.35)"; g.fill(); }
    const mv = (c, col, hot) => { if (!c) return; const [x, y] = ldPvS(...c); g.beginPath(); g.arc(x, y, hot ? 11 : 9.5, 0, 7); g.fillStyle = col; g.fill(); g.strokeStyle = "#fff"; g.lineWidth = 1.6;
      g.beginPath(); for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { g.moveTo(x + a * 2, y + b * 2); g.lineTo(x + a * 6, y + b * 6); g.moveTo(x + a * 6 - b * 2 - a * 2, y + b * 6 + a * 2 - b * 2); g.lineTo(x + a * 6, y + b * 6); g.lineTo(x + a * 6 + b * 2 - a * 2, y + b * 6 - a * 2 - b * 2); } g.stroke(); };
    const hv = ldPv.drag?.t || ldPv.hover?.t;
    if (part != null && part !== ldMainPart(sel)) mv(ldPartCentre(sel, part), "#34a0ff", hv === "P");   // move this part
    mv(ldItemCentre(sel), "#0062cc", hv === "M");                                                // move the whole item
  }
  if (ldPv.draw) {                                                                             // what is being drawn
    const D = ldPv.draw, P = [...D.pts, ...(D.mouse ? [D.mouse] : [])].map(p => ldPvS(p[0], p[1]));
    g.strokeStyle = "#ff9500"; g.lineWidth = 2; g.setLineDash([]); g.beginPath(); P.forEach((p, i) => i ? g.lineTo(...p) : g.moveTo(...p)); if (D.what === "polygon" && P.length > 2) g.closePath(); g.stroke();
    D.pts.forEach((p, i) => { const [x, y] = ldPvS(p[0], p[1]); g.beginPath(); g.arc(x, y, i ? 3.5 : 5, 0, 7); g.fillStyle = i ? "#ff9500" : "#fff"; g.fill(); g.strokeStyle = "#ff9500"; g.stroke(); });
    if (D.mouse && D.snapK) {                                                                  // what the next point snaps to: a corner (square), an edge (diamond), the first point (ring)
      const [x, y] = ldPvS(D.mouse[0], D.mouse[1]); g.strokeStyle = "#0a84ff"; g.lineWidth = 2; g.beginPath();
      if (D.snapK === "corner") g.rect(x - 6, y - 6, 12, 12); else if (D.snapK === "edge") { g.moveTo(x, y - 7); g.lineTo(x + 7, y); g.lineTo(x, y + 7); g.lineTo(x - 7, y); g.closePath(); } else g.arc(x, y, 9, 0, 7);
      g.stroke(); g.lineWidth = 1;
    }
  }
  if (ldGround?.length) {                                                                      // legend of the functions on the ground floors in view
    const seen = new Map(); for (const sp of ldGround) { const b = ldBB([sp.ring]); if (b[2] < vx0 || b[0] > vx1 || b[3] < vy0 || b[1] > vy1) continue; if (!seen.has(sp.name)) seen.set(sp.name, sp.core ? "#6e6e75" : sp.col); }
    g.font = "10px -apple-system, Helvetica, Arial"; g.textAlign = "left"; let y = h - 10;
    for (const [n, col] of [...seen].slice(0, 8).reverse()) { const tw = g.measureText(n).width; g.fillStyle = "rgba(255,255,255,.85)"; g.fillRect(w - tw - 28, y - 10, tw + 22, 13); g.fillStyle = col; g.fillRect(w - tw - 24, y - 8, 9, 9); g.fillStyle = "#3a3a3c"; g.fillText(n, w - tw - 11, y); y -= 14; }
  }
  const nice = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000].find(m => m * k >= 50) || 2000;      // scale bar
  g.fillStyle = "#3a3a3c"; g.fillRect(10, h - 12, nice * k, 2); g.font = "10px -apple-system, Helvetica, Arial"; g.textAlign = "left"; g.fillText(nice + " m", 10, h - 16);
}
// the parts of an item, in the order of ldLists: names, and which part is the item itself (moving it moves everything)
function ldPartNames(it) {
  const N = [];
  if (it.kind === "courtyard") {
    N.push("Zone");
    (it.pgroups || []).forEach((g, gi) => g.lines.forEach((l, li) => N.push((g.name || "Paths " + (gi + 1)) + (g.lines.length > 1 ? " · line " + (li + 1) : ""))));
    (it.subs || []).forEach((z, i) => N.push(z.name || (z.s === "play" ? "Playground " : "Zone ") + (i + 1)));
  } else if (it.kind === "plaza") (it.shapes || []).forEach((z, i) => N.push(z.name || (z.t || "paved")[0].toUpperCase() + (z.t || "paved").slice(1) + " " + (i + 1)));
  else N.push(it.kind === "street" ? "Line" : "Zone");
  (it.benchLines || []).forEach((b, i) => N.push(b.name || "Benches " + (i + 1)));
  (it.hedgeLines || []).forEach((b, i) => N.push(b.name || "Hedge " + (i + 1)));
  return N;
}
const ldMainPart = it => it.kind === "plaza" ? null : 0;
const ldPartOf = it => ldPv.part != null && ldPv.part < ldLists(it).length ? ldPv.part : 0;     // a plaza starts with its first shape
// the part of an item at a point: a line nearby first (paths, benches), then the topmost shape the point lies in
function ldPartAt(it, x, y, tol) {
  const lists = ldLists(it), W = [];
  if (it.kind === "courtyard") { W.push(0); (it.pgroups || []).forEach(g => g.lines.forEach(() => W.push((g.w || 2) / 2))); }
  let best = null;
  lists.forEach(([L, closed], li) => { if (closed || L.length < 2) return; const d = ldLineD(x, y, ld2(L), false) - (W[li] || 0); if (d < tol && (!best || d < best.d)) best = { li, d }; });
  if (best) return best.li;
  for (let li = lists.length - 1; li >= 0; li--) if (lists[li][1] && ldInPoly(x, y, lists[li][0])) return li;
  return null;
}
// where the move handle of a part sits: the middle of its box (for a line: halfway along it)
function ldPartCentre(it, li) {
  const [L, closed] = ldLists(it)[li] || [];
  if (!L?.length) return null;
  if (!closed) { const P = ld2(L), half = ldLen(P) / 2; let at = P[0]; ldAlong(P, 1e9, half, (x, y) => at = [x, y]); return at; }
  const b = ldBB([L]); return [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2];
}
function ldItemCentre(it) { const b = ldBB(ldLists(it).map(l => l[0]).filter(l => l?.length)); return [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2]; }
function ldMovePart(it, li, dx, dy, from) {           // from: that part's points when the drag began
  const [L] = ldLists(it)[li]; L.forEach((p, i) => { p[0] = ldR(from[i][0] + dx); p[1] = ldR(from[i][1] + dy); });
}
function ldPvHit(sx, sy) {
  const it = ldIt(ldOpen); if (!it || !ldReady(it)) return null;
  const tol = 9 / ldPv.k, part = ldPartOf(it);
  for (const [t, c] of [["M", ldItemCentre(it)], ["P", part != null && part !== ldMainPart(it) ? ldPartCentre(it, part) : null]]) if (c) { const [hx, hy] = ldPvS(...c); if (Math.hypot(hx - sx, hy - sy) <= 11) return { t, x: c[0], y: c[1] }; }
  if (part == null) return null;
  const [x, y] = ldPvW(sx, sy); return ldHit(it, x, y, tol, part);
}
function ldPvInit() {
  const c = $("ld_plan"), xy = e => { const r = c.getBoundingClientRect(); ldPv.w = r.width; return [e.clientX - r.left, e.clientY - r.top]; };
  const cursor = h => c.style.cursor = ldPv.drag?.t === "pan" ? "grabbing" : !h ? "grab" : h.t === "s" ? "copy" : "move";
  c.addEventListener("pointerdown", e => {
    if (e.button !== 0) return;
    c.focus({ preventScroll: true }); try { c.setPointerCapture(e.pointerId); } catch {}
    const [sx, sy] = xy(e), [x, y] = ldPvW(sx, sy), it = ldIt(ldOpen), doors = ldPv.mode === "doors" && it?.kind === "courtyard", h = doors ? null : ldPvHit(sx, sy);
    if (ldPv.draw) { ldPv.drag = { t: "pan", sx, sy, cx: ldPv.cx, cy: ldPv.cy, moved: false, add: [x, y] }; return; }   // drawing: a click = a point; a drag = move the view
    if (ldPv.mode === "ters" && it) { const ta = ldTerAt(it, sx, sy); ldPv.drag = { t: "pan", sx, sy, cx: ldPv.cx, cy: ldPv.cy, moved: false, ters: [x, y], ta, x0: x, y0: y }; c.style.cursor = ta ? (ta.h === "end" ? "ew-resize" : ta.h === "depth" ? "ns-resize" : "move") : "crosshair"; return; }
    if (doors) { const gi = ldGateAt(it, sx, sy); if (gi >= 0) { ldPv.drag = { t: "gate", sx, sy, cx: ldPv.cx, cy: ldPv.cy, moved: false, gate: gi }; c.style.cursor = "move"; return; } }
    if (doors) { const da = ldDoorAt(it, sx, sy); ldPv.drag = { t: "pan", sx, sy, cx: ldPv.cx, cy: ldPv.cy, moved: false, door: [x, y], da, x0: x, y0: y }; c.style.cursor = da ? (da.end ? "ew-resize" : "move") : "crosshair"; return; }   // a click = add / take away; drag an entrance = move it, its end = width; else a drag moves the view   // a click = an entrance; a drag = move the view
    if (h && (h.t === "M" || h.t === "P")) {                                                 // the move handle: the whole item, or the chosen part
      ldPv.drag = { t: h.t, sx, sy, x0: x, y0: y, moved: false, li: ldPartOf(it), from: ldLists(it).map(([L]) => L.map(p => [...p])) };
    } else if (h && h.t !== "s") {
      const [L] = ldLists(it)[h.li], j = (h.i + 1) % L.length;
      ldPv.drag = { t: h.t, h, sx, sy, moved: false, a: [...L[h.i]], b: [...L[j]] };
      ldPv.snap = [];                                                                       // corners to snap to: other corners, building corners in view
      if (h.t === "c") {
        for (const o of land.items) if (ldVis(o) && ldReady(o)) ldLists(o).forEach(([P], li) => P.forEach((p, i) => { if (o !== it || li !== h.li || i !== h.i) ldPv.snap.push(p); }));
        const [vx0, vy1] = ldPvW(0, 0), [vx1, vy0] = ldPvW(ldPv.w, ldPv.h);
        for (const B of ldBld || []) { if (B.b[2] < vx0 || B.b[0] > vx1 || B.b[3] < vy0 || B.b[1] > vy1) continue; for (let i = 0; i < B.t.length && ldPv.snap.length < 20000; i += 2) ldPv.snap.push([B.t[i], B.t[i + 1]]); }
      }
    } else {
      ldPv.drag = { t: "pan", sx, sy, cx: ldPv.cx, cy: ldPv.cy, moved: false };
    }
    cursor(h);
  });
  c.addEventListener("pointermove", e => {
    const [sx, sy] = xy(e), d = ldPv.drag;
    if (!d) {
      if (ldPv.draw) { const S = ldPvSnapAt(ldPvW(sx, sy), e.altKey); ldPv.draw.mouse = S.p; ldPv.draw.snapK = S.k; c.style.cursor = "crosshair"; ldPvDraw(); return; }
      if (ldPv.mode === "ters") { const it = ldIt(ldOpen), ta = it ? ldTerAt(it, sx, sy) : null; c.style.cursor = ta ? (ta.h === "end" ? "ew-resize" : ta.h === "depth" ? "ns-resize" : "move") : "crosshair"; return; }
      if (ldPv.mode === "doors") { const it = ldIt(ldOpen), da = it?.kind === "courtyard" ? ldDoorAt(it, sx, sy) : null; c.style.cursor = da ? (da.end ? "ew-resize" : "move") : "crosshair"; return; }
      const h = ldPvHit(sx, sy), was = ldPv.hover; ldPv.hover = h; cursor(h); if (h && (h.t === "M" || h.t === "P")) c.style.cursor = "move";
      if (JSON.stringify(h) !== JSON.stringify(was)) ldPvDraw(); return;
    }
    if (!d.moved && Math.hypot(sx - d.sx, sy - d.sy) < 3) return;
    if (d.ta) { d.moved = true; const [x, y] = ldPvW(sx, sy); ldPv.terDrag = { R: d.ta.R, sh: ldTerShape(d.ta.R, d.ta, x, y, d.x0, d.y0) }; ldPvDraw(); return; }
    if (d.gate != null) { d.moved = true; ldPv.gateDrag = { i: d.gate, p: ldPvW(sx, sy) }; ldPvDraw(); return; }   // a gate dragged along the edge
    if (d.da) {                                                                             // an entrance: moved along its face, or one end dragged
      d.moved = true; const [x, y] = ldPvW(sx, sy), Rr = d.da.R;
      if (d.da.end) { const s = (x - Rr.c[0]) * Rr.u[0] + (y - Rr.c[1]) * Rr.u[1], w = Math.max(3, Math.abs(s) + Rr.w / 2); ldPv.doorDrag = { R: Rr, t: d.da.end * (w - Rr.w) / 2, w }; }
      else ldPv.doorDrag = { R: Rr, t: (x - d.x0) * Rr.u[0] + (y - d.y0) * Rr.u[1], w: Rr.w };
      ldPvDraw(); return;
    }
    if (d.t === "pan") { d.moved = true; ldPv.cx = d.cx - (sx - d.sx) / ldPv.k; ldPv.cy = d.cy + (sy - d.sy) / ldPv.k; ldPvDraw(); return; }
    const it = ldIt(ldOpen); if (!it) return;
    if (!d.moved) { d.moved = true; ldSnap(); }
    let [x, y] = ldPvW(sx, sy);
    if (d.t === "M") ldMoveAll(it, x - d.x0, y - d.y0, d.from);
    else if (d.t === "P") ldMovePart(it, d.li, x - d.x0, y - d.y0, d.from[d.li]);
    else if (d.t === "c") {
      if (!e.altKey) { let best = 8 / ldPv.k; for (const p of ldPv.snap) { const q = Math.hypot(p[0] - x, p[1] - y); if (q < best) { best = q; x = p[0]; y = p[1]; } } }
      ldMoveCorner(it, d.h.li, d.h.i, x, y);
    } else ldMoveEdge(it, d.h.li, d.h.i, x, y, d.a, d.b);
    ldPvDraw();
  });
  const up = e => {
    const d = ldPv.drag; if (!d) return; ldPv.drag = null; try { c.releasePointerCapture(e.pointerId); } catch {}
    if (d.t === "M" && d.moved) {                                                         // the entrances of a moved courtyard go with it
      const it = ldIt(ldOpen), dx = it ? ldLists(it)[0][0][0][0] - d.from[0][0][0] : 0, dy = it ? ldLists(it)[0][0][0][1] - d.from[0][0][1] : 0;
      for (const k of ["add", "del"]) for (const p of it?.doors?.[k] || []) { p[0] = ldR(p[0] + dx); p[1] = ldR(p[1] + dy); }
      for (const p of it?.gates || []) { p[0] = ldR(p[0] + dx); p[1] = ldR(p[1] + dy); }
    }
    if (d.add && !d.moved) ldPlanDrawAdd(ldPvW(d.sx, d.sy), e.altKey);
    else if (d.t === "pan" && !d.moved && !d.door && !d.ters) {                                       // a plain click: choose the item there, and its part
      const [x, y] = ldPvW(d.sx, d.sy), cur = ldIt(ldOpen), tol = 8 / ldPv.k;
      const top = ldItemAt(x, y), pc = cur && ldReady(cur) ? ldPartAt(cur, x, y, tol) : null;
      const o = pc != null && (!top || top === cur || !ldLists(cur)[pc][1]) ? cur : top;      // a line of the chosen item wins; else what lies on top
      if (o) { const part = ldPartAt(o, x, y, tol); if (o.id !== ldOpen) { ldOpen = o.id; ldMore = null; renderLand(); } ldPv.partOf = o.id; ldPv.part = part ?? ldMainPart(o); ldPv.sel = null; renderLand(); }
    }
    else if (d.ters) {                                                                     // Edit terraces: a click takes one away (or adds one), a drag changes it
      const it = ldIt(ldOpen), g = ldPv.terDrag; ldPv.terDrag = null;
      if (it && d.ta && d.moved && g) ldTerSet(it, d.ta.R, g.sh);
      else if (it && d.ta && !d.moved) ldTerSet(it, d.ta.R, null);
      else if (it && !d.moved) ldTerAdd(it, ...d.ters);
      else ldPvDraw();
    }
    else if (d.gate != null) { const it = ldIt(ldOpen), g = ldPv.gateDrag; ldPv.gateDrag = null; if (it) ldGateEdit(it, d.gate, d.moved && g ? g.p : null); }
    else if (d.door && !d.moved) {
      const it = ldIt(ldOpen);
      if (it) {
        const Z = ld2(it.zone || []), [x, y] = d.door;
        if (Z.length > 2 && ldLineD(x, y, Z, true) < 2.5 && !ldFaceNear(x, y, 3)) ldGateEdit(it, null, [x, y]);   // on the courtyard's edge: a new gate
        else ldDoorToggle(it, x, y);
      }
    }
    else if (d.da && d.moved && ldPv.doorDrag) { const it = ldIt(ldOpen), g = ldPv.doorDrag; ldPv.doorDrag = null; if (it) ldDoorSet(it, g.R, g.t, g.w); }
    else if (d.t !== "pan") { if (d.moved) ldCommit(); else if (d.t === "c") ldPv.sel = d.h; }
    const [sx, sy] = xy(e); ldPv.hover = ldPvHit(sx, sy); cursor(ldPv.hover); ldPvDraw();
  };
  c.addEventListener("pointerup", up); c.addEventListener("pointercancel", up);
  c.addEventListener("pointerleave", () => { if (!ldPv.drag && ldPv.hover) { ldPv.hover = null; ldPvDraw(); } });
  const removeAt = h => { const it = ldIt(ldOpen); if (!it || !h || h.t !== "c") return; ldSnap(); if (ldRemove(it, h.li, h.i)) { ldPv.sel = ldPv.hover = null; ldCommit(); } else ldUndo.pop(); };
  c.addEventListener("dblclick", e => {
    if (ldPv.draw) { ldPlanDrawEnd(true); return; }
    const [sx, sy] = xy(e), it = ldIt(ldOpen), h = ldPvHit(sx, sy); if (!it || !h) return;
    if (h.t === "c") { removeAt(h); return; }
    ldSnap(); const i = ldInsert(it, h.li, h.i, h.x, h.y); ldPv.sel = ldPv.hover = { t: "c", li: h.li, i }; ldCommit();
  });
  c.addEventListener("contextmenu", e => { const [sx, sy] = xy(e), h = ldPvHit(sx, sy); if (h?.t === "c") { e.preventDefault(); removeAt(h); } });
  c.addEventListener("wheel", e => {
    e.preventDefault();
    const [sx, sy] = xy(e), [x, y] = ldPvW(sx, sy), k = Math.max(0.02, Math.min(60, ldPv.k * Math.exp(-e.deltaY * 0.0015)));
    ldPv.k = k; ldPv.cx = x - (sx - ldPv.w / 2) / k; ldPv.cy = y + (sy - ldPv.h / 2) / k; ldPvDraw();
  }, { passive: false });
  document.addEventListener("keydown", e => {
    if (!ldPv.draw || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
    if (e.key === "Enter") { e.preventDefault(); ldPlanDrawEnd(true); } else if (e.key === "Escape") { e.preventDefault(); ldPlanDrawEnd(false); } else if (e.key === "Backspace") { e.preventDefault(); ldPv.draw.pts.pop(); ldPvDraw(); }
  });
  document.addEventListener("keydown", e => {             // Delete / Backspace: the chosen part, or the chosen element if no part is chosen
    if ((e.key !== "Delete" && e.key !== "Backspace") || e.defaultPrevented) return;   // a corner deleted in the plan already took it
    const t = e.target; if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
    if (ldPv.draw || ldPv.sel || ldTool || !ldOpen) return;          // drawing (takes the last point) or a corner chosen (deletes the corner)
    if (!PLAN_VIEW && $("page-land")?.classList.contains("hidden")) return;
    e.preventDefault(); ldDeleteChosen();
  });
  document.addEventListener("keydown", e => { if (e.key === "Escape" && ldPv.mode) { ldPv.mode = null; ldPvMode(); ldPost({ t: "sel", open: ldOpen, mode: null }); ldPvDraw(); } });
  c.addEventListener("keydown", e => { if ((e.key === "Delete" || e.key === "Backspace") && ldPv.sel) { e.preventDefault(); removeAt(ldPv.sel); } });
  document.addEventListener("keydown", e => {
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === "z" && !$("page-land").classList.contains("hidden") && !/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) { e.preventDefault(); ldUndoLast(); }
  });
  $("ld_fit").onclick = () => ldPvFit(null);
  $("ld_props").addEventListener("click", ldClick);                                     // the chosen element's settings (both windows)
  $("ld_props").addEventListener("change", ldChange);
  $("ld_pent").onclick = () => { ldPv.ent = !ldPv.ent; try { localStorage.setItem("pupa-land-plan-ent", ldPv.ent ? "1" : "0"); } catch {} ldPvEntBtn(); ldPvDraw(); };
  ldPvEntBtn();
  $("ld_pdone").onclick = () => { if (ldPv.draw) { ldPlanDrawEnd(true); return; } ldPv.mode = null; ldPvMode(); if (PLAN_VIEW) ldPost({ t: "sel", open: ldOpen, mode: null }); ldPvDraw(); };
  $("ld_ptools").addEventListener("click", async ev => {                                 // drawing tools of the plan
    const b = ev.target.closest("button"); if (!b || b.disabled || ldTool) return;
    ldDrawHere = true;
    try { if (b.dataset.k) await ldAdd(b.dataset.k); else await ldClick(ev); } finally { ldDrawHere = false; }
  });
  $("ld_undo").onclick = ldUndoLast; $("ld_pundo").onclick = ldUndoLast;
  $("ld_planBtn").onclick = ldOpenPlan;
  ldChan(); ldDragInit(); ldMirrorStatus();
  const planShow = open => { $("ld_planCard").classList.toggle("shut", !open); try { localStorage.setItem("pupa-land-plan", open ? "1" : "0"); } catch {} if (open) { ldPv.fitted = false; ldSceneLoad(); ldPvDraw(); } };
  $("ld_planHead").onclick = e => { if (e.target.closest("button")) return; planShow($("ld_planCard").classList.contains("shut")); };
  planShow(ldPlanOpen());
  try { new ResizeObserver(ldPvDraw).observe(c); } catch { window.addEventListener("resize", ldPvDraw); }
}

// ---------- the panel ----------
const ldChip = (on, act, label, extra = "", title = "") => `<button class="${on ? "on" : ""}" data-act="${act}" ${extra}${title ? ` title="${esc(title)}"` : ""}>${label}</button>`;
const ldNum = (f, v, step = 0.1, min = 0, title = "") => `<input type="number" class="num" data-f="${f}" value="${ldR(v)}" step="${step}" min="${min}"${title ? ` title="${esc(title)}"` : ""}>`;
const ldBtn = (act, label, extra = "", title = "") => `<button class="btn" data-act="${act}" ${extra}${ldTool ? " disabled" : ""}${title ? ` title="${esc(title)}"` : ""}>${label}</button>`;
function ldInfo(it) {
  if (!ldReady(it)) return "not drawn";
  const d = ldDrawn.get(it.id), c = d?.count;
  if (it.kind === "street") return ldFmt(ldLen(ld2(it.line))) + (c != null ? ` · ${c}` : "");
  return (d?.info ? d.info + " · " : "") + (c != null ? `${c}` : "");
}
// the settings of an element: one page, in sections by topic (no submenu); one choice = segmented bar, switches = ticks, numbers with captions
const ldSec = (title, body, side = "") => `<div class="lsec"><div class="lh"><span>${title}</span>${side}</div>${body}</div>`;
const ldOpts = (opts, cur, fld, tt = {}) => `<div class="opts">${opts.map(([v, n]) => ldChip(cur === v, "set", n, `data-f="${fld}" data-v="${v}"`, tt[v] || "")).join("")}</div>`;
const ldNums = (cells, unit = "m") => `<div class="nums">${cells.map(([cap, html]) => `<label>${cap}${html}</label>`).join("")}${unit ? `<span class="sub">${unit}</span>` : ""}</div>`;
// terraces (courtyard and plaza): mode, size, hedges and cafes, and editing them in the plan
function ldTerSec(it, dis) {
  const T = { ...LD_TER(), ...(it.terrace || {}) }, tm = !T.on ? "off" : T.mode === "strip" ? "strip" : T.mode === "rand" ? "rand" : "apt";
  let ter = `<div class="opts">${[["apt", "Per unit", "A terrace for each ground-floor unit along every face the zone touches; a corner unit gets one on each side"], ["rand", "Random", "Some units have a terrace, some not"], ["strip", "Strip", "One strip along the buildings"], ["off", "Off", ""]].map(([v, n, tt]) => ldChip(tm === v, "tmode", n, `data-v="${v}"`, tt)).join("")}</div>`;
  if (it.kind === "plaza") ter = ter.replace(/<button[^>]*data-v="strip"[^>]*>Strip<\/button>/, "");
  if (tm === "apt" || tm === "rand") {
    ter += ldNums([["Depth", ldNum("terrace.d", T.d, 0.5, 1, "Depth (out from the facade), m")], ["Width", ldNum("terrace.w", T.w, 0.5, 1.5, "Width (along the facade), m")], ["Spacing", ldNum("terrace.p", T.p, 0.5, 2, "Apartment spacing along the facade, m")]]);
    ter += `<div class="togs">${ldChip(T.hedge !== false, "thedge", "Hedges", "", "Low hedges around each terrace")}${ldChip(T.cafe !== false, "tcafe", "Cafes", "", "Cafe terraces in front of commercial ground floors")}</div>`;
    const own = (it.terEd?.add?.length || 0) + (it.terEd?.del?.length || 0), editing = ldPv.mode === "ters" && ldOpen === it.id;
    ter += `<div class="lrow2 gap"><span class="cnt">${own ? `${own} own ${own === 1 ? "change" : "changes"}` : ""}</span><button class="btn${editing ? " primary" : ""}" data-act="ters"${dis} title="In the plan: click in front of a building face to add a terrace; drag one to move it, its end squares to change the width, the round handle for the depth; click one to take it away">${editing ? "Done" : "Edit in plan"}</button>${own ? `<button class="btn" data-act="tersReset"${dis} title="Take away your own terrace changes">Reset</button>` : ""}</div>`;
  } else if (tm === "strip") ter += ldNums([["Depth", ldNum("terrace.d", T.d, 0.5, 0.5, "Depth of the terrace strip, m")]]);
  return ldSec("Terraces", ter);
}
// entourage: what is placed, how many people, trees (all kinds of element)
function ldEntSec(it) {
  const e = it.ent || {}, ks = it.kind === "street" ? [["cars", "Cars"], ["people", "People"], ["bikes", "Cyclists"]]
    : it.kind === "parking" ? [["cars", "Cars"], ["trees", "Trees"], ["people", "People"]]
    : [["trees", "Vegetation"], ["people", "People"], ["bikes", "Cyclists"], ["benches", "Benches"]];
  let b = `<div class="togs">${ks.map(([k, n]) => ldChip(e[k] !== false, "ent", n, `data-k="${k}"`)).join("")}${it.kind === "plaza" ? ldChip(e.groups !== false, "ent", "People in groups", 'data-k="groups"', "People stand in small groups, spread at random") + ldChip(!!e.grid, "ent", "Tree grid on paving", 'data-k="grid"', "A regular grid of trees on the paved shapes") : ""}</div>`;
  if (e.people !== false) b += `<div class="lsub">People</div>` + ldOpts([[0.5, "Few"], [1, "Some"], [2, "Many"], ...(it.kind === "plaza" ? [[4, "Crowd"]] : [])], e.ppl ?? 1, "ent.ppl");
  if (it.kind === "parking" || it.kind === "street") b += `<div class="lsub">Parked cars</div>` + ldOpts([[0.3, "30%"], [0.6, "60%"], [0.9, "90%"]], e.occ ?? 0.6, "ent.occ");
  if (it.kind !== "street" && e.trees !== false) b += `<div class="lsub">Trees</div>` + ldNums([["Spacing", ldNum("ent.sp", e.sp ?? 8, 0.5, 2, "Spacing, m")], ["Height", ldNum("ent.h", e.h ?? 9, 0.5, 2, "Height, m")], ["Crown", ldNum("ent.d", e.d ?? 6, 0.5, 1, "Crown width, m")]]);
  return ldSec("Entourage", b);
}
function ldBody(it) {
  const h = [], dis = ldTool ? " disabled" : "";
  if (it.kind === "courtyard") {
    h.push(ldSec("Shape", `<div class="lrow2">${ldBtn("redraw", "Redraw zone", 'data-w="zone"', "Draw it again")}</div>`));
    const ST = { lawn: "Open grass, no trees", park: "Grass with trees", meadow: "Long grass, a few trees", lush: "Shrubs and small trees", auto: "Open lawn in the middle with a group of trees and a small playground; paths from the entrances to the middle and out to the open sides; lush planting along the edge and in front of the terraces" };
    let green = `<div class="opts">${Object.entries(LD_STRAT).map(([v, n]) => ldChip((it.strat || "park") === v, "set", n, `data-f="strat" data-v="${v}"`, ST[v])).join("")}</div>`;
    if ((it.strat || "park") === "auto") { const A = { paths: true, play: true, trees: true, ...(it.auto || {}) };
      green += `<div class="lsub">Auto adds</div><div class="togs">${ldChip(A.paths, "auto", "Paths", 'data-k="paths"', "From the entrances to the middle, and out to the sides without buildings")}${ldChip(A.play, "auto", "Playground", 'data-k="play"', "A small playground beside the paths in the middle")}${ldChip(A.trees, "auto", "Tree group", 'data-k="trees"', "A loose group of trees off the middle")}</div>`; }
    h.push(ldSec("Green", green));
    h.push(ldTerSec(it, dis));
    // entrances: their own section; how many there are, edit, and a reset of the user's own changes
    const own = (it.doors?.add?.length || 0) + (it.doors?.del?.length || 0) + (it.gates ? 1 : 0), editing = ldPv.mode === "doors" && ldOpen === it.id;
    h.push(ldSec("Entrances", `<div class="lrow2"><span class="cnt" data-entcnt="${it.id}">${ldEntTxt(it.id)}</span><button class="btn${editing ? " primary" : ""}" data-act="doors"${dis} title="Entrances are found at the cores and where a path reaches a building. In the plan: click near a building face to add one, on the courtyard's edge for a gate; drag to move, end squares to widen; click one to take it away.">${editing ? "Done" : "Edit in plan"}</button>${own ? `<button class="btn" data-act="doorsReset"${dis} title="Take away your own changes: back to the entrances found at the cores and the open sides">Reset</button>` : ""}</div>`));
  }
  if (it.kind === "plaza") h.push(ldTerSec(it, dis));
  if (it.kind === "street") {
    const L = ld2(it.line);
    h.push(ldSec("Shape", `<div class="lrow2">${ldBtn("redraw", "Redraw line", 'data-w="line"', "Draw it again")}</div>`));
    h.push(ldSec("Profile", `<div class="lrow2"><select data-act="allProf" title="Use one profile on every segment"><option value="">All segments…</option>${land.profiles.map(p => `<option value="${p.id}">${esc(p.name)}</option>`).join("")}</select></div>` +
      L.slice(1).map((_, i) => `<div class="gl"><span class="gln">Segment ${i + 1} <span class="src">${ldFmt(Math.hypot(L[i + 1][0] - L[i][0], L[i + 1][1] - L[i][1]))}</span></span><select data-f="seg.${i}">${land.profiles.map(p => `<option value="${p.id}"${(it.seg?.[i] || land.profiles[0].id) === p.id ? " selected" : ""}>${esc(p.name)}</option>`).join("")}</select></div>`).join("")));
  }
  if (it.kind === "parking") {
    h.push(ldSec("Shape", `<div class="lrow2">${ldBtn("redraw", "Redraw zone", 'data-w="zone"', "Draw it again")}</div>`));
    h.push(ldSec("Bays", `<div class="togs">${ldChip(!!it.turn, "turn", "Turn 90°", "", "Bays follow the longest edge; this turns them")}</div>` + ldNums([["Tree every", ldNum("trees", it.trees ?? 6, 1, 0, "Bays between tree islands; 0 = no trees")]], "bays")));
  }
  h.push(ldEntSec(it));
  return h.join("");
}
// ---------- the list in the main window: groups, elements, their parts ----------
// The list is the scene's order (the top lies on top). A group is a folder: its eye hides all its elements; it can be opened.
// An element opens to show its parts (paths, zones, benches, hedges, shapes), each with its own eye. A click chooses; ✎ opens Edit elements.
const ldExp = new Set();                               // opened groups and elements (in this window only)
function ldPartRows(it) {                              // the parts of an element as the list shows them; li = the part's place in ldLists
  const R = []; let li = it.kind === "courtyard" ? 1 : 0;
  if (it.kind === "courtyard") {
    (it.pgroups || []).forEach((g, gi) => { R.push({ li, n: Math.max(1, g.lines.length), o: g, f: `pgroups.${gi}`, k: "path", i: gi, name: g.name || `Paths ${gi + 1}`, t: `Path ${ldR(g.w ?? 2)} m` }); li += g.lines.length; });
    (it.subs || []).forEach((q, i) => R.push({ li: li++, n: 1, o: q, f: `subs.${i}`, k: "sub", i, name: q.name || (q.s === "play" ? "Playground " : "Zone ") + (i + 1), t: q.s === "play" ? "Playground" : q.s === "terrace" ? (q.tt === "cafe" ? "Cafe terrace" : "Terrace") : LD_STRAT[q.s || "lush"] }));
  }
  if (it.kind === "plaza") (it.shapes || []).forEach((q, i) => R.push({ li: li++, n: 1, o: q, f: `shapes.${i}`, k: "shape", i, name: q.name || (q.t || "paved")[0].toUpperCase() + (q.t || "paved").slice(1) + " " + (i + 1), t: q.t === "green" ? "Green · " + (LD_STRAT[q.s || "park"] || "").toLowerCase() : { paved: "Paved", water: "Water", play: "Playground", terrace: q.tt === "cafe" ? "Cafe terrace" : "Terrace" }[q.t] || "Paved" }));
  if (it.kind === "courtyard" || it.kind === "plaza") {
    (it.benchLines || []).forEach((q, i) => R.push({ li: li++, n: 1, o: q, f: `benchLines.${i}`, k: "bench", i, name: q.name || "Benches " + (i + 1), t: q.t === "long" ? "Long benches" : "Benches" }));
    (it.hedgeLines || []).forEach((q, i) => R.push({ li: li++, n: 1, o: q, f: `hedgeLines.${i}`, k: "hedge", i, name: q.name || "Hedge " + (i + 1), t: "Hedge " + ({ low: "low", high: "high" }[q.h] || "medium") }));
  }
  return R;
}
const ldPartRow = (it, part) => part == null ? null : ldPartRows(it).find(r => part >= r.li && part < r.li + r.n) || null;
function ldTreeHtml() {
  const items = [...land.items].reverse(), out = [], seen = new Set(), sp = ldOpen && ldIt(ldOpen) ? ldPartOf(ldIt(ldOpen)) : null;
  const grp = (g, n) => `<div class="lrow g${g.on === false ? " offrow" : ""}" data-gid="${g.id}"><span class="grip" title="Drag: change the order">⠿</span><span class="chev${ldExp.has(g.id) ? " open" : ""}" data-act="gopen">›</span><b data-act="gname" title="Double-click to rename">${esc(g.name)}</b><span class="src">${n}</span><button class="eye${g.on === false ? " shut" : ""}" data-act="geye" title="Show or hide the group">${EYE}</button><button class="icon" data-act="ungroup" title="Ungroup: the elements stay">×</button></div>`;
  const el = (it, d) => {
    const parts = ldPartRows(it), sel = it.id === ldOpen, exp = ldExp.has(it.id), main = sel && (sp == null || sp === ldMainPart(it) || !ldPartRow(it, sp));
    const r = [`<div class="lrow e d${d}${sel ? " cur" : ""}${main ? " sel" : ""}${ldVis(it) ? "" : " offrow"}" data-id="${it.id}"><span class="grip" title="Drag: change the order, or drop on a group">⠿</span><span class="chev${exp ? " open" : ""}${parts.length ? "" : " none"}" data-act="exp">›</span><b data-act="pick" title="${esc(LD_KINDS[it.kind] || "")} · double-click to rename · Delete key deletes the chosen element or part">${esc(it.name)}</b><span class="src" data-info="${it.id}">${esc(ldInfo(it))}</span><button class="eye${it.on === false ? " shut" : ""}" data-act="eye" title="Show or hide">${EYE}</button><button class="icon" data-act="edit3d" title="Edit elements: this one">✎</button></div>`];
    const shown = []; for (const k of ["path", "sub", "shape", "bench", "hedge"]) shown.push(...parts.filter(q => q.k === k).reverse());   // per kind: the top lies on top
    if (exp) for (const p of shown) r.push(`<div class="lrow p d${d}${sel && sp != null && sp >= p.li && sp < p.li + p.n ? " sel" : ""}${p.o.off ? " offrow" : ""}" data-id="${it.id}" data-part="${p.li}" data-pf="${p.f}"><span class="grip" title="Drag: change the order (the top lies on top)">⠿</span><b data-act="pickPart" title="Double-click to rename">${esc(p.name)}</b><span class="src">${esc(p.t)}</span><button class="eye${p.o.off ? " shut" : ""}" data-act="peye" data-pf="${p.f}" title="Show or hide">${EYE}</button></div>`);
    return r.join("");
  };
  for (const g of land.groups || []) if (!items.some(i => i.group === g.id)) out.push(grp(g, 0));
  for (const it of items) {
    const g = it.group && ldGrp(it.group);
    if (!g) { out.push(el(it, 0)); continue; }
    if (seen.has(g.id)) continue; seen.add(g.id);
    const mem = items.filter(i => i.group === g.id); out.push(grp(g, mem.length));
    if (ldExp.has(g.id)) for (const m of mem) out.push(el(m, 1));
  }
  return out.join("");
}
// groups stay together in the scene order: every member is moved next to the group's top member
function ldNormGroups() {
  const disp = [...land.items].reverse(), out = [], done = new Set();
  for (const it of disp) {
    if (!it.group || !ldGrp(it.group)) { delete it.group; out.push(it); continue; }
    if (done.has(it.group)) continue; done.add(it.group);
    out.push(...disp.filter(i => i.group === it.group));
  }
  land.items = out.reverse();
}
function ldDeleteChosen() {
  const it = ldIt(ldOpen); if (!it) return;
  const part = ldPv.partOf === it.id ? ldPv.part : null, r = part == null ? null : ldPartRow(it, part), main = part == null || part === ldMainPart(it) || !r;
  ldSnap();
  if (!main) {
    const [key, i] = r.f.split("."), arr = it[key];
    if (key === "pgroups" && arr[+i].lines.length > 1) { arr[+i].lines.splice(part - r.li, 1); status(`Landscape: a line of ${r.name} deleted (Ctrl+Z brings it back).`); }
    else { arr.splice(+i, 1); status(`Landscape: ${r.name} deleted (Ctrl+Z brings it back).`); }
    ldPv.part = ldMainPart(it);
  } else {
    land.items = land.items.filter(q => q !== it); ldOpen = null; ldMore = null; ldPv.part = null;
    status(`Landscape: ${it.name} deleted (Ctrl+Z brings it back).`);
  }
  ldPv.sel = null; ldPv.cache.clear(); ldSave(); renderLand(); ldSchedule(); ldShowHandles();
}
// the choice changed: the list's rows are marked in place (a re-built list would break a double-click on a name), tools and settings follow
function ldMarkSel() {
  const it = ldIt(ldOpen);
  ldPvLabel();
  const sp = it ? ldPartOf(it) : null, main = !it || sp == null || sp === ldMainPart(it) || !ldPartRow(it, sp);
  document.querySelectorAll("#ld_items .lrow[data-id]").forEach(r => {
    const mine = r.dataset.id === ldOpen;
    if (r.dataset.part != null) { const pr = mine ? ldPartRow(it, +r.dataset.part) : null; r.classList.toggle("sel", !!pr && !main && sp >= pr.li && sp < pr.li + pr.n); }
    else { r.classList.toggle("cur", mine); r.classList.toggle("sel", mine && main); }
  });
  if (ldOpen !== ldSentOpen || sp !== ldSentPart) { ldSentOpen = ldOpen; ldSentPart = sp; ldPost({ t: "sel", open: ldOpen, part: sp }); }
  renderProps(); ldPvDraw();
  const st = it?.kind === "street"; $("ld_profCard")?.classList.toggle("hidden", !st); if (st) renderProfile();
}
function renderLand() {
  if (!$("ld_items")) return;
  $("ld_on").checked = land.on;
  document.querySelectorAll("#ld_add button[data-k]").forEach(b => b.disabled = ldTool);
  $("ld_style").querySelectorAll("button").forEach(b => b.classList.toggle("on", b.dataset.v === land.style));
  $("ld_items").innerHTML = ldTreeHtml();
  $("ld_items").classList.toggle("hidden", !land.items.length && !(land.groups || []).length);
  $("ld_planCard").classList.toggle("hidden", !PLAN_VIEW && ldFloat());
  $("ld_undo").disabled = !ldUndo.length && !PLAN_VIEW;
  ldPvLabel();
  const pn = ldOpen && ldIt(ldOpen) ? ldPartOf(ldIt(ldOpen)) : null;
  if (ldOpen !== ldSentOpen || pn !== ldSentPart) { ldSentOpen = ldOpen; ldSentPart = pn; ldPost({ t: "sel", open: ldOpen, part: pn }); }
  renderProps();
  ldPvDraw();
  const st = land.items.find(i => i.id === ldOpen && i.kind === "street");
  $("ld_profCard").classList.toggle("hidden", !st);
  if (st) renderProfile();
}
// ---------- Edit elements: the settings of the chosen part, then of its element ----------
function ldPartHtml(it, r) {
  const o = r.o, f = r.f, dis = ldTool ? " disabled" : "", h = [];
  const head = (del, extra = "") => `<div class="ghd"><input class="txt nm" data-f="${f}.name" value="${esc(o.name || "")}" placeholder="${esc(r.name)}" title="Name"><span class="src">${esc(r.t)}</span>${extra}<button class="eye${o.off ? " shut" : ""}" data-act="peye" data-pf="${f}" title="Show or hide">${EYE}</button><button class="icon" ${del} title="Delete">×</button></div>`;
  const chips = (lbl, opts, cur, fld, tt = {}) => ldSec(lbl, ldOpts(opts, cur, fld, tt));
  const redraw = act => `<button class="btn" data-act="${act}" data-i="${r.i}"${dis} title="Draw it again">Redraw</button>`;
  const shape = (extra = "", corners = true) => ldSec("Shape", (corners ? ldNums([["Rounded corners", ldNum(`${f}.r`, o.r || 0, 0.5, 0, "Round the corners: radius, m")]]) : "") + `<div class="lrow2 gap">${extra}${redraw(r.k === "sub" ? "redrawSub" : r.k === "shape" ? "redrawShape" : r.k === "bench" ? "redrawBench" : "redrawHedge")}</div>`);
  if (r.k === "path") {
    h.push(head(`data-act="delGroup" data-g="${r.i}"`));
    h.push(ldSec("Size", ldNums([["Width", ldNum(`${f}.w`, o.w ?? 2, 0.1, 0.3, "Width of every line in this group, m")], ["Rounded corners", ldNum(`${f}.r`, o.r || 0, 0.5, 0, "Round the corners: radius, m")]]) + ((o.w ?? 2) < 1 ? `<div class="togs">${ldChip(!!o.stones, "stones", "Stepping stones", `data-g="${r.i}"`, "Slabs with grass between them")}</div>` : "")));
    h.push(ldSec("Lines", `<div class="chips lines left">${o.lines.length > 1 ? o.lines.map((l, li) => `<button data-act="delLine" data-g="${r.i}" data-i="${li}" title="Delete this line">${li + 1} ×</button>`).join("") : ""}<button class="add" data-act="addLine" data-g="${r.i}"${dis} title="Draw another line in this group">+ Line</button></div>`));
  } else if (r.k === "sub") {
    h.push(head(`data-act="delSub" data-i="${r.i}"`));
    h.push(chips("Surface", [...Object.entries(LD_STRAT), ["play", "Play"], ["terrace", "Terrace"]], o.s || "lush", `${f}.s`));
    if (o.s === "terrace") h.push(chips("Terrace", [["res", "Residential"], ["cafe", "Commercial"]], o.tt || "res", `${f}.tt`, { res: "Deck boards, a table", cafe: "Cafe tables and umbrellas" }));
    h.push(shape());
  } else if (r.k === "shape") {
    h.push(head(`data-act="delShape" data-i="${r.i}"`));
    h.push(chips("Surface", [["paved", "Paved"], ["green", "Green"], ["water", "Water"], ["play", "Play"], ["terrace", "Terrace"]], o.t || "paved", `${f}.t`));
    if (o.t === "green") h.push(chips("Green", Object.entries(LD_STRAT), o.s || "park", `${f}.s`));
    if (o.t === "terrace") h.push(chips("Terrace", [["res", "Residential"], ["cafe", "Commercial"]], o.tt || "res", `${f}.tt`, { res: "Deck boards, a table", cafe: "Cafe tables and umbrellas" }));
    h.push(shape("", (o.t || "paved") !== "paved"));
  } else if (r.k === "bench") {
    h.push(head(`data-act="delBench" data-i="${r.i}"`));
    h.push(chips("Type", [["simple", "Simple"], ["long", "Long"]], o.t === "long" ? "long" : "simple", `${f}.t`));
    h.push(shape(`<button class="btn" data-act="flipBench" data-i="${r.i}" title="Turn the benches to face the other side">Flip</button>`, false));
  } else if (r.k === "hedge") {
    h.push(head(`data-act="delHedge" data-i="${r.i}"`));
    h.push(chips("Height", [["low", "Low"], ["mid", "Medium"], ["high", "High"]], o.h || "mid", `${f}.h`, { low: "0.6 m", mid: "1.0 m", high: "1.6 m" }));
    h.push(shape("", false));
  }
  return `<div class="card grp psec" data-id="${it.id}">${h.join("")}</div>`;
}
function renderProps() {
  const box = $("ld_props"); if (!box) return;
  const it = ldIt(ldOpen);
  if (!it) { box.innerHTML = ""; return; }
  const r = ldPartRow(it, ldPartOf(it)), out = [];
  if (r) out.push(ldPartHtml(it, r));
  out.push(`<div class="card grp psec el${r ? " under" : ""}" data-id="${it.id}"><div class="ghd"><input class="txt nm" data-f="name" value="${esc(it.name)}" title="Name"><span class="src">${esc(LD_KINDS[it.kind] || "")}</span><button class="eye${it.on === false ? " shut" : ""}" data-act="eye" title="Show or hide">${EYE}</button>${ldSure === it.id ? `<button class="btn danger" data-act="del" title="Click again to delete">Delete?</button>` : `<button class="icon" data-act="del" title="Delete this element (Ctrl+Z brings it back)">×</button>`}</div>${ldBody(it)}</div>`);
  const keep = document.activeElement && box.contains(document.activeElement) ? document.activeElement.dataset.f : null;
  box.innerHTML = out.join("");
  if (keep) box.querySelector(`[data-f="${keep}"]`)?.focus();
}
function renderLandInfo() { for (const it of land.items) { const el = document.querySelector(`[data-info="${it.id}"]`); if (el) el.textContent = ldInfo(it); } }
function ldSetPath(obj, f, v) { const k = f.split("."); let o = obj; for (let i = 0; i < k.length - 1; i++) o = o[k[i]] ??= {}; o[k[k.length - 1]] = v; }
async function ldClick(ev) {
  if (ev.target.closest(".grip")) return;
  const el = ev.target.closest("[data-act]"); if (!el || el.disabled) return;
  const grow = el.closest("[data-gid]");
  if (grow) {                                                                            // a group row
    const g = ldGrp(grow.dataset.gid), a = el.dataset.act; if (!g) return;
    if (a === "gopen") { ldExp.has(g.id) ? ldExp.delete(g.id) : ldExp.add(g.id); renderLand(); return; }
    if (a === "gname") return;
    ldSnap();
    if (a === "geye") g.on = g.on === false;
    else if (a === "ungroup") { for (const it of land.items) if (it.group === g.id) delete it.group; land.groups = land.groups.filter(q => q !== g); }
    else return;
    ldSave(); renderLand(); ldSchedule(); return;
  }
  const card = el.closest("[data-id]"), act = el.dataset.act;
  let it = card && ldIt(card.dataset.id); const iid = it?.id;
  if (!it || el.tagName === "SELECT") return;
  if (act !== "del") ldSure = null;
  if (act === "open" && el.tagName === "B" && ldOpen === it.id) return;               // the title only opens (a double-click on it renames); the chevron toggles
  if (act === "open") { ldOpen = ldOpen === it.id ? null : it.id; ldMore = null; ldPv.sel = null; renderLand(); ldShowHandles(); if (ldOpen) ldPvFit(it); return; }
  if (act === "more") { ldMore = ldMore === it.id ? null : it.id; renderLand(); return; }
  if (act === "exp") { ldExp.has(it.id) ? ldExp.delete(it.id) : ldExp.add(it.id); renderLand(); return; }
  if (act === "pick" || act === "pickPart") {                                           // choose it (and its part) here and in Edit elements
    ldOpen = it.id; ldMore = null; ldPv.partOf = it.id; ldPv.sel = null;
    ldPv.part = act === "pickPart" ? +el.closest("[data-part]").dataset.part : ldMainPart(it);
    ldMarkSel(); if (!ldFloat()) ldPvFit(it); else if (act === "pick") ldPost({ t: "sel", open: ldOpen, part: ldPv.part, fit: true }); return;   // shown whole in Edit elements
  }
  const had = new Set(ldPartRows(it).map(r => r.o.id));
  const before = ldState(), keep = () => { ldUndo.push(before); if (ldUndo.length > 40) ldUndo.shift(); };
  if (act === "eye") it.on = it.on === false;
  else if (act === "peye") { const k = el.dataset.pf.split("."); let o = it; for (const q of k) o = o?.[q]; if (!o) return; o.off = !o.off; }
  else if (act === "del") { if (ldSure !== it.id) { ldSure = it.id; renderLand(); return; } land.items = land.items.filter(i => i !== it); ldSure = null; ldMore = null; }
  else if (act === "ent") { it.ent ||= {}; const k = el.dataset.k; it.ent[k] = k === "grid" ? !it.ent[k] : it.ent[k] === false; }
  else if (act === "set") {
    const v = el.dataset.v, f = el.dataset.f; ldSetPath(it, f, isNaN(+v) ? v : +v);
    if (/^shapes\.\d+\.t$/.test(f) && v === "water") ldSetPath(it, f.replace(/t$/, "r"), 50);   // water: always round, 50 m corners
    if (/\.(t|s)$/.test(f) && v === "terrace") { const o = f.split(".").slice(0, 2).reduce((a, k) => a?.[k], it); if (o && !o.tt) o.tt = "res"; }
  }
  else if (act === "tmode") { it.terrace = { ...LD_TER(), ...(it.terrace || {}) }; const v = el.dataset.v; it.terrace.on = v !== "off"; if (v !== "off") it.terrace.mode = v; }
  else if (act === "auto") { it.auto = { paths: true, play: true, trees: true, ...(it.auto || {}) }; it.auto[el.dataset.k] = !it.auto[el.dataset.k]; }
  else if (act === "tcafe") { it.terrace = { ...LD_TER(), ...(it.terrace || {}) }; it.terrace.cafe = it.terrace.cafe === false; }
  else if (act === "thedge") { it.terrace = { ...LD_TER(), ...(it.terrace || {}) }; it.terrace.hedge = it.terrace.hedge === false; }
  else if (act === "edit3d") { ldEditPlan(it.id); return; }
  else if (act === "doorsReset") { delete it.doors; delete it.gates; }
  else if (act === "tersReset") { delete it.terEd; }   // back to the entrances found by themselves
  else if (act === "doors" || act === "ters") {                                       // entrance / terrace editing in the plan
    if (PLAN_VIEW || !ldFloat()) { ldOpen = it.id; ldPv.mode = ldPv.mode === act ? null : act; ldPvMode(); renderProps(); ldPvDraw(); if (PLAN_VIEW) ldPost({ t: "sel", open: ldOpen, mode: ldPv.mode }); if (!PLAN_VIEW && ldPv.mode) { const card = $("ld_planCard"); card.classList.remove("hidden"); if (card.classList.contains("shut")) $("ld_planHead").click(); } return; }
    ldEditPlan(it.id, act); return;
  }
  else if (act === "turn") it.turn = !it.turn;
  else if (act === "redraw") {
    const w = el.dataset.w, pts = await ldDraw(w === "line" ? "line" : "polygon"); if (!pts) return; it = ldIt(iid) || it;
    if (w === "line") { const old = it.seg || []; it.line = pts; it.seg = pts.slice(1).map((_, i) => old[i] ?? old[old.length - 1] ?? land.profiles[0].id); } else it.zone = pts;
  }
  else if (act === "addGroup") { const pts = await ldDraw("line"); if (!pts) return; it = ldIt(iid) || it; (it.pgroups ||= []).push({ id: ldUid(), w: 2, lines: [pts] }); }
  else if (act === "addLine") { const g = it.pgroups?.[+el.dataset.g]; if (!g) return; const pts = await ldDraw("line"); if (!pts) return; it = ldIt(iid) || it; g.lines.push(pts); }
  else if (act === "delLine") { const g = it.pgroups[+el.dataset.g]; g.lines.splice(+el.dataset.i, 1); if (!g.lines.length) it.pgroups.splice(+el.dataset.g, 1); }
  else if (act === "delGroup") it.pgroups.splice(+el.dataset.g, 1);
  else if (act === "stones") { const g = it.pgroups[+el.dataset.g]; g.stones = !g.stones; }
  else if (act === "addSub") { const pts = await ldDraw("polygon"); if (!pts) return; it = ldIt(iid) || it; (it.subs ||= []).push({ id: ldUid(), s: el.dataset.s || "lush", pts }); }
  else if (act === "redrawSub") { const pts = await ldDraw("polygon"); if (!pts) return; it = ldIt(iid) || it; it.subs[+el.dataset.i].pts = pts; }
  else if (act === "delSub") it.subs.splice(+el.dataset.i, 1);
  else if (act === "addBench") { const pts = await ldDraw("line"); if (!pts) return; it = ldIt(iid) || it; (it.benchLines ||= []).push({ id: ldUid(), pts, t: "simple", flip: false }); status(`Landscape: bench line added to ${it.name}.`); }
  else if (act === "delBench") it.benchLines.splice(+el.dataset.i, 1);
  else if (act === "addHedge") { const pts = await ldDraw("line"); if (!pts) return; it = ldIt(iid) || it; (it.hedgeLines ||= []).push({ id: ldUid(), pts, h: "mid" }); status(`Landscape: hedge line added to ${it.name}.`); }
  else if (act === "delHedge") it.hedgeLines.splice(+el.dataset.i, 1);
  else if (act === "redrawHedge") { const pts = await ldDraw("line"); if (!pts) return; it = ldIt(iid) || it; it.hedgeLines[+el.dataset.i].pts = pts; }
  else if (act === "flipBench") { const b = it.benchLines[+el.dataset.i]; b.flip = !b.flip; }
  else if (act === "redrawBench") { const pts = await ldDraw("line"); if (!pts) return; it = ldIt(iid) || it; it.benchLines[+el.dataset.i].pts = pts; }
  else if (act === "addShape") { const pts = await ldDraw("polygon"); if (!pts) return; it = ldIt(iid) || it; (it.shapes ||= []).push({ id: ldUid(), t: el.dataset.t, s: "park", pts, ...(el.dataset.t === "water" ? { r: 50 } : {}) }); }
  else if (act === "redrawShape") { const pts = await ldDraw("polygon"); if (!pts) return; it = ldIt(iid) || it; it.shapes[+el.dataset.i].pts = pts; }
  else if (act === "delShape") { it.shapes.splice(+el.dataset.i, 1); }
  else return;
  if (act !== "eye" && act !== "peye") keep();
  if (/^del/.test(act)) ldPv.part = ldMainPart(it);
  if (/^add/.test(act)) { const nr = ldPartRows(it).find(r => r.o.id && !had.has(r.o.id)); if (nr) { ldOpen = it.id; ldPv.partOf = it.id; ldPv.part = nr.li; ldExp.add(it.id); } }   // a new part is chosen
  ldPv.sel = null; ldSave(); renderLand(); ldSchedule(); ldShowHandles();
}
function ldRenameInline(b, it, fallback = "") {         // double-click on a name in the list: type a new one (it: element, group or part)
  const inp = document.createElement("input"); inp.className = "txt nm"; inp.value = it.name || fallback; b.replaceWith(inp); inp.focus(); inp.select();
  let over = false;                                  // Enter re-renders the list, which removes the input and fires blur: act once
  const done = keep => { if (over) return; over = true; if (keep && inp.value.trim() && inp.value.trim() !== it.name) { ldSnap(); it.name = inp.value.trim(); ldSave(); } renderLand(); };
  inp.onkeydown = e => { if (e.key === "Enter") done(true); if (e.key === "Escape") done(false); };
  inp.onblur = () => done(true);
}
function ldChange(ev) {
  const el = ev.target, card = el.closest("[data-id]"), it = card && ldIt(card.dataset.id); if (!it) return;
  if (el.dataset.act === "allProf") { if (el.value) it.seg = it.seg.map(() => el.value); el.value = ""; }
  else if (el.dataset.shape != null) { ldSnap(); const sh = it.shapes[+el.dataset.shape], [t, st] = el.value.split(":"); sh.t = t; if (st) sh.s = st; }
  else if (el.dataset.f) {
    if (!/(^|\.)name$/.test(el.dataset.f)) ldSnap();
    if (el.type === "number") { const v = parseFloat(el.value); if (!isFinite(v)) return; ldSetPath(it, el.dataset.f, Math.max(+el.min || 0, v)); }
    else ldSetPath(it, el.dataset.f, el.value);
    if (/(^|\.)name$/.test(el.dataset.f)) { ldSave(); $("ld_items").innerHTML = ldTreeHtml(); ldPvLabel(); ldPv.cache.clear(); ldPvDraw(); return; }
  } else return;
  ldSave(); if (el.tagName === "SELECT" || /\.w$/.test(el.dataset.f || "")) renderLand(); else { $("ld_items").innerHTML = ldTreeHtml(); ldPvLabel(); } ldSchedule();   // a path width can show or hide "Stepping stones"
}

// ---------- street profiles: editor and preview ----------
const ldCurProf = () => { const p = land.profiles.find(q => q.id === ldProf) || land.profiles[0]; ldProf = p.id; ldField = Math.min(ldField, p.fields.length - 1); return p; };
function renderProfile() {
  const p = ldCurProf(), W = p.fields.reduce((a, f) => a + f.w, 0);
  $("ld_pChips").innerHTML = land.profiles.map(q => `<button class="${q.id === p.id ? "on" : ""}" data-p="${q.id}">${esc(q.name)}</button>`).join("");
  if (document.activeElement !== $("ld_pName")) $("ld_pName").value = p.name;
  $("ld_pCentre").value = p.centre || "road";
  $("ld_pW").textContent = ldFmt(W);
  $("ld_pDel").disabled = land.profiles.length < 2;
  const opt = t => Object.entries(LD_FT).map(([k, v]) => `<option value="${k}"${k === t ? " selected" : ""}>${v.n}</option>`).join("");
  $("ld_fields").innerHTML = p.fields.map((f, i) => {
    const sel = i === ldField, tr = f.tree || {};
    const det = !sel ? "" : `<div class="gdet">
      <div class="row"><span class="lbl">Kerb height</span>${ldNum(`kerb`, f.kerb ?? 0, 0.01, 0, "m")}</div>
      ${f.t === "traffic" ? `<div class="row"><span class="lbl">Lanes</span>${ldNum("lanes", f.lanes || 1, 1, 1)}</div>` : ""}
      <div class="row"><span class="lbl">Tree row</span><div class="chips">${ldChip(!!tr.on, "ftree", "Trees")}</div></div>
      ${tr.on ? `<div class="row"><span class="lbl">Rows · spacing</span><span class="inline">${ldNum("tree.rows", tr.rows || 1, 1, 1, "Rows")}${ldNum("tree.sp", tr.sp || 8, 0.5, 3, "Spacing, m")}</span></div>
      <div class="row"><span class="lbl">Height · crown</span><span class="inline">${ldNum("tree.h", tr.h || 8, 0.5, 2, "Height, m")}${ldNum("tree.d", tr.d || 5, 0.5, 1, "Crown width, m")}</span></div>` : ""}
      <div class="row"><span class="lbl"></span><span class="inline"><button class="icon" data-act="fmove" data-d="-1" title="Move left"${i ? "" : " disabled"}>‹</button><button class="icon" data-act="fmove" data-d="1" title="Move right"${i < p.fields.length - 1 ? "" : " disabled"}>›</button><button class="btn" data-act="fdel"${p.fields.length > 1 ? "" : " disabled"}>Delete field</button></span></div></div>`;
    return `<div class="gl${sel ? " grow" : ""}" data-fi="${i}"><span class="gln" data-act="fsel">${i + 1}</span><select data-ff="t">${opt(f.t)}</select>${ldNum("w", f.w, 0.1, 0, "Width, m").replace('data-f=', 'data-ff=')}</div>${det}`;
  }).join("").replace(/data-f="(kerb|lanes|tree\.[a-z]+)"/g, 'data-ff="$1"') + `<div class="row inl"><span class="lbl"></span><button class="btn" data-act="fadd" title="A new field to the right of the chosen one">+ Field</button></div>`;
  ldPreview(p);
}
function ldPreview(p) {
  const c = $("ld_pv"), dpr = window.devicePixelRatio || 1, cw = c.clientWidth || 380, ch = 290;
  c.width = Math.round(cw * dpr); c.height = Math.round(ch * dpr); c.style.height = ch + "px";
  const g = c.getContext("2d"); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, cw, ch);
  const F = p.fields, W = Math.max(0.1, F.reduce((a, f) => a + f.w, 0)), m = 8, sx = (cw - 2 * m) / W, base = 112;
  const maxH = Math.max(6, ...F.map(f => f.tree?.on ? f.tree.h || 8 : 0)), sz = Math.min(sx, 96 / maxH);
  const xs = []; let a = 0; for (const f of F) { xs.push([m + a * sx, m + (a + f.w) * sx]); a += f.w; }
  const col = f => (LD_FT[f.t] || LD_FT.pavement).col, ink = "#3a3a3c";
  // section
  F.forEach((f, i) => { const [x0, x1] = xs[i], k = (f.kerb || 0) * 40; g.fillStyle = col(f); g.fillRect(x0, base - k, x1 - x0, 10 + k); g.fillStyle = ink; g.fillRect(x0, base - k, x1 - x0, 1.2);
    if (i && Math.abs((F[i - 1].kerb || 0) - (f.kerb || 0)) > 0.005) g.fillRect(x0 - 0.6, base - Math.max(k, (F[i - 1].kerb || 0) * 40), 1.2, Math.abs(k - (F[i - 1].kerb || 0) * 40) + 1.2); });
  const figure = (x, y) => { g.strokeStyle = ink; g.lineWidth = 1; g.beginPath(); g.arc(x, y - 1.62 * sz, 0.13 * sz, 0, 7); g.moveTo(x, y - 1.45 * sz); g.lineTo(x, y - 0.85 * sz); g.lineTo(x - 0.15 * sz, y); g.moveTo(x, y - 0.85 * sz); g.lineTo(x + 0.15 * sz, y); g.moveTo(x - 0.25 * sz, y - 1.1 * sz); g.lineTo(x + 0.25 * sz, y - 1.1 * sz); g.stroke(); };
  F.forEach((f, i) => {
    const [x0, x1] = xs[i], y = base - (f.kerb || 0) * 40, cx = (x0 + x1) / 2;
    if (f.tree?.on) { const rows = Math.max(1, f.tree.rows || 1); for (let q = 0; q < rows; q++) { const tx = x0 + (x1 - x0) * (q + 0.5) / rows, h = (f.tree.h || 8) * sz, r = (f.tree.d || 5) / 2 * sz;
      g.fillStyle = "#5b4a39"; g.fillRect(tx - 1.2, y - h * 0.55, 2.4, h * 0.55); g.fillStyle = "rgba(110,154,76,.85)"; g.beginPath(); g.ellipse(tx, y - h + r * 1.05, r, Math.min(r * 1.15, h * 0.42), 0, 0, 7); g.fill(); } }
    if (f.t === "pavement" && f.w >= 1) figure(cx + (i % 2 ? 0.25 : -0.25) * (x1 - x0), y);
    if (f.t === "traffic" || f.t === "parking") { const n = f.t === "traffic" ? Math.max(1, f.lanes || 1) : 1; for (let k = 0; k < n; k++) { const lx = x0 + (x1 - x0) * (k + 0.5) / n, w = 1.8 * sz, h = 1.45 * sz;
      g.fillStyle = "#7d8288"; g.beginPath(); g.roundRect ? g.roundRect(lx - w / 2, y - h, w, h * 0.62, 2) : g.rect(lx - w / 2, y - h, w, h * 0.62); g.fill(); g.fillRect(lx - w / 2, y - h * 0.5, w, h * 0.42); } }
    if (f.t === "bike") { g.strokeStyle = ink; g.beginPath(); g.arc(cx, y - 0.34 * sz, 0.34 * sz, 0, 7); g.stroke(); figure(cx, y - 0.4 * sz); }
  });
  g.fillStyle = ink; g.textAlign = "center";
  F.forEach((f, i) => { const [x0, x1] = xs[i], cx = (x0 + x1) / 2;
    if (x1 - x0 > 30) { g.font = "9px -apple-system, Helvetica, Arial"; g.fillText((LD_FT[f.t] || {}).n?.split(" ")[0] || f.t, cx, base + 24); }
    if (x1 - x0 > 16) { g.font = "600 10px -apple-system, Helvetica, Arial"; g.fillText(String(Math.round(f.w * 10) / 10), cx, base + 36); } });
  // plan
  const top = 160, len = ch - top - 4, ppm = sx;
  g.save(); g.beginPath(); g.rect(0, top, cw, len); g.clip();
  F.forEach((f, i) => { const [x0, x1] = xs[i]; g.fillStyle = col(f); g.fillRect(x0, top, x1 - x0, len);
    g.strokeStyle = "#fff"; g.lineWidth = 1;
    if (f.t === "traffic") { const n = Math.max(1, f.lanes || 1); g.setLineDash([3 * ppm, 6 * ppm]); for (let k = 1; k < n; k++) { const x = x0 + (x1 - x0) * k / n; g.beginPath(); g.moveTo(x, top); g.lineTo(x, top + len); g.stroke(); } g.setLineDash([]); }
    if (f.t === "bike") { g.setLineDash([ppm, 1.5 * ppm]); g.beginPath(); g.moveTo((x0 + x1) / 2, top); g.lineTo((x0 + x1) / 2, top + len); g.stroke(); g.setLineDash([]); }
    if (f.t === "parking") for (let y = top; y < top + len; y += 6 * ppm) { g.beginPath(); g.moveTo(x0, y); g.lineTo(x1, y); g.stroke(); }
    if (f.tree?.on) { const rows = Math.max(1, f.tree.rows || 1), sp = Math.max(3, f.tree.sp || 8) * ppm, r = (f.tree.d || 5) / 2 * ppm;
      for (let q = 0; q < rows; q++) for (let y = top + len / 2 - Math.ceil(len / 2 / sp) * sp; y < top + len + r; y += sp) { const tx = x0 + (x1 - x0) * (q + 0.5) / rows; g.fillStyle = "rgba(96,140,66,.9)"; g.beginPath(); g.arc(tx, y, r, 0, 7); g.fill(); } }
  });
  g.restore();
  if (F[ldField]) { const [x0, x1] = xs[ldField]; g.fillStyle = "rgba(0,122,255,.13)"; g.fillRect(x0, 0, x1 - x0, ch); g.strokeStyle = "#007aff"; g.lineWidth = 1.5; g.strokeRect(x0 + 0.75, top + 0.75, x1 - x0 - 1.5, len - 1.5); }
  c.onclick = ev => { const r = c.getBoundingClientRect(), x = ev.clientX - r.left, i = xs.findIndex(([x0, x1]) => x >= x0 && x <= x1); if (i >= 0) { ldField = i; renderProfile(); } };
}
function ldProfChanged() { ldSave(); renderProfile(); ldSchedule(); }
function ldProfClick(ev) {
  const b = ev.target.closest("button,[data-act]"); if (!b || b.disabled) return;
  const p = ldCurProf();
  if (b.dataset.p) { ldProf = b.dataset.p; ldField = 0; renderProfile(); return; }
  const row = b.closest("[data-fi]"), act = b.dataset.act;
  if (row && act === "fsel") { ldField = +row.dataset.fi; renderProfile(); return; }
  const f = p.fields[ldField];
  if (act === "fadd") { p.fields.splice(ldField + 1, 0, { t: "pavement", w: 2, kerb: 0.12 }); ldField++; }
  else if (act === "fdel" && p.fields.length > 1) { p.fields.splice(ldField, 1); ldField = Math.max(0, ldField - 1); }
  else if (act === "fmove") { const j = ldField + +b.dataset.d; if (j < 0 || j >= p.fields.length) return; [p.fields[ldField], p.fields[j]] = [p.fields[j], p.fields[ldField]]; ldField = j; }
  else if (act === "ftree" && f) { f.tree = { ...ldTree(false), ...(f.tree || {}) }; f.tree.on = !f.tree.on; }
  else return;
  ldProfChanged();
}
function ldProfChange(ev) {
  const el = ev.target, p = ldCurProf();
  if (el.id === "ld_pName") { p.name = el.value.trim() || p.name; ldSave(); renderProfile(); if (ldOpen) renderLand(); return; }
  if (el.id === "ld_pCentre") { p.centre = el.value; ldProfChanged(); return; }
  const row = el.closest("[data-fi]"), k = el.dataset.ff; if (!k) return;
  if (row) ldField = +row.dataset.fi;
  const f = p.fields[ldField]; if (!f) return;
  if (k === "t") { f.t = el.value; f.kerb = LD_FT[f.t]?.kerb ?? 0; if (f.t === "traffic") f.lanes ||= 2; if ((f.t === "planting" || f.t === "parking") && !f.tree) f.tree = ldTree(f.t === "planting"); }
  else { const v = parseFloat(el.value); if (!isFinite(v)) return; ldSetPath(f, k, Math.max(+el.min || 0, k === "lanes" || k === "tree.rows" ? Math.round(v) : v)); }
  ldProfChanged();
}

// ---------- the plan in its own window ----------
// The control panel opens this same page with ?view=plan in a Forma floating panel. That window draws nothing in the scene:
// it reads the scene for the plan, shows the landscape, and sends every change back to the control panel, which keeps and draws it.
let ldBC = null, ldSentOpen = undefined, ldSentPart = undefined;
const ldFloat = () => !PLAN_VIEW && typeof Forma.openFloatingPanel === "function";
function ldChan() {
  if (!ldBC) { try { ldBC = new BroadcastChannel("pupa-land:" + SCOPE); ldBC.onmessage = ev => ldOnMsg(ev.data || {}); } catch (e) { console.warn("landscape channel", e); } }
  return ldBC;
}
const ldPost = m => { try { ldChan()?.postMessage(JSON.parse(JSON.stringify(m))); } catch {} };
function ldOnMsg(m) {
  if (PLAN_VIEW) {                                                 // in the plan window
    if (m.t === "land") { ldUse(m.land); if ("open" in m) ldOpen = m.open; if ("mode" in m) ldPv.mode = m.mode; ldSentOpen = ldOpen; ldPv.cache.clear(); if (m.fit && ldIt(ldOpen)) ldPvFit(ldIt(ldOpen)); ldPvMode(); ldPvLabel(); }
    else if (m.t === "sel") { ldOpen = m.open; ldSentOpen = ldOpen; ldPv.sel = null; if ("part" in m) { ldPv.partOf = m.open; ldPv.part = m.part; ldSentPart = m.part; } if ("mode" in m) ldPv.mode = m.mode; if (m.fit) { ldPost({ t: "ack" }); if (ldIt(ldOpen)) ldPvFit(ldIt(ldOpen)); } ldPvMode(); ldPvLabel(); renderProps(); }
    else if (m.t === "model") ldPlanEdit();
    else if (m.t === "fp") { if (m.fp && typeof fpUse === "function") fpUse(m.fp); ldFpLoaded = true; ldCoreList = null; ldGround = []; ldPv.cache?.clear(); ldCores().then(ldPvDraw).catch(() => {}); }
    else if (m.t === "status") { const el = $("ld_pstatus"); if (el) { el.textContent = m.m.replace(/^Landscape: /, ""); el.classList.toggle("busy", !!m.busy); } }
    return;
  }
  if (m.t === "hello") { ldPlanAlive = true; ldPost({ t: "land", land, open: ldOpen, mode: ldPv.mode, fit: true }); }   // in the control panel
  else if (m.t === "ack") { ldPlanAck++; ldPlanAckWait?.(); }
  else if (m.t === "bye") ldPlanAlive = false;
  else if (m.t === "edit") { ldSnap(); const open = ldOpen; ldUse(m.land); ldOpen = open; ldSave(); renderLand(); ldSchedule(); ldShowHandles(); }
  else if (m.t === "undo") ldUndoLast();
  else if (m.t === "sel") { if (ldOpen !== m.open) ldMore = null; ldOpen = m.open; ldSentOpen = ldOpen; if ("part" in m) { ldPv.partOf = m.open; ldPv.part = m.part; ldSentPart = m.part; if (m.open) ldExp.add(m.open); } if ("mode" in m) ldPv.mode = m.mode; renderLand(); }
}
async function ldOpenPlan() {
  if (!ldFloat()) { $("ld_planHead")?.click(); return; }
  const u = new URL(location.href); u.searchParams.set("view", "plan"); u.hash = "";
  try { await Forma.openFloatingPanel({ embeddedViewId: "pupa-landscape-plan", url: u.toString(), title: "PUPA edit elements", preferredSize: { width: 1040, height: 720 } }); status("Landscape: Edit elements opened."); }
  catch (e) { status("Landscape: the plan window could not open (" + (e?.message || e) + "); Edit elements is shown here."); $("ld_planCard").classList.remove("hidden"); $("ld_planHead")?.click(); }
}
// a model edit seen in the plan window: its own copies of the shapes are dropped and read again
let ldPlanTimer = null;
function ldPlanEdit() {
  clearTimeout(ldPlanTimer);
  ldPlanTimer = setTimeout(async () => {
    try { triCache.clear(); planCache.clear(); delete fnData.opt; delete fnData.base; await loadGroups(); } catch (e) { console.warn("plan window: model", e); }
    ldModelChanged();
  }, 1200);
}
// the panel's landscape messages are shown in the plan window too (what a Forma tool is waiting for)
function ldMirrorStatus() {
  const el = $("status"); if (!el) return;
  new MutationObserver(() => { const m = el.textContent || ""; if (m.startsWith("Landscape")) ldPost({ t: "status", m, busy: !!(ldTool || ldEd.run) }); }).observe(el, { childList: true, characterData: true, subtree: true });
}
async function ldPlanWindow() {
  document.body.classList.add("planview");
  document.title = "PUPA edit elements";
  ldChan();
  ldPvInit();
  await ldLoad();
  ldPost({ t: "hello" });
  window.addEventListener("pagehide", () => ldPost({ t: "bye" }));

  try { await loadGroups(); } catch (e) { console.warn("plan window: groups", e); }
  ldPv.fitted = false; ldSceneLoad(); ldPvDraw();
  if (land.items.some(ldAptOn)) ldCores().then(() => { ldPv.cache.clear(); ldPvDraw(); });      // terraces and entrances in the plan
  ldExpose();
}

// ---------- order of the items: drag the grip; the list is top first ----------
function ldDragInit() {                               // drag a row by its grip: order (the top lies on top), into or out of a group
  const box = $("ld_items");
  box.addEventListener("pointerdown", e => {
    const gp = e.target.closest(".grip"); if (!gp || e.button !== 0) return;
    e.preventDefault();
    const row = gp.closest(".lrow"), gid = row.dataset.gid, id = row.dataset.id, pf = row.dataset.part != null ? row.dataset.pf : null; row.classList.add("drag");
    if (pf) return ldDragPart(box, row, e);
    let tgt = null;
    const clear = () => box.querySelectorAll(".dropA,.dropB,.dropIn").forEach(r => r.classList.remove("dropA", "dropB", "dropIn"));
    const move = ev => {
      clear(); tgt = null;
      const rows = [...box.querySelectorAll(".lrow")]; let r = rows.find(q => { const b = q.getBoundingClientRect(); return ev.clientY >= b.top && ev.clientY < b.bottom; });
      if (!r && rows.length) { const last = rows[rows.length - 1], first = rows[0]; if (ev.clientY >= last.getBoundingClientRect().bottom) { r = last.dataset.part != null ? rows.filter(q => q.dataset.part == null).pop() : last; if (r === row) return; tgt = { r, how: "below" }; r.classList.add("dropB"); return; } if (ev.clientY < first.getBoundingClientRect().top) r = first; }   // past the end of the list: last / first place
      if (!r || r === row || (gid && r.dataset.id && ldIt(r.dataset.id)?.group === gid) || (r.dataset.part && r.dataset.id === id)) return;
      const b = r.getBoundingClientRect(), y = (ev.clientY - b.top) / b.height;
      const into = !gid && r.dataset.gid && y > 0.3 && y < 0.7;
      tgt = { r, how: into ? "in" : y < 0.5 ? "above" : "below" }; r.classList.add(into ? "dropIn" : y < 0.5 ? "dropA" : "dropB");
    };
    const up = () => {
      document.removeEventListener("pointermove", move); document.removeEventListener("pointerup", up); document.removeEventListener("pointercancel", up);
      row.classList.remove("drag"); clear(); if (!tgt) return;
      ldSnap(); ldDropRow({ gid, id }, tgt.r, tgt.how); ldNormGroups(); ldPv.cache.clear(); ldSave(); renderLand(); ldSchedule();
      status("Landscape: order changed; the top of the list lies on top.");
    };
    document.addEventListener("pointermove", move); document.addEventListener("pointerup", up); document.addEventListener("pointercancel", up);
  });
}
// a part dragged among the parts of the same kind of its element: the array's order (the top of the list = last = on top)
function ldDragPart(box, row, e) {
  const id = row.dataset.id, [key, from] = row.dataset.pf.split("."), same = [...box.querySelectorAll(`.lrow.p[data-id="${id}"]`)].filter(q => q.dataset.pf.split(".")[0] === key);
  let tgt = null;
  const clear = () => same.forEach(r => r.classList.remove("dropA", "dropB"));
  const move = ev => {
    clear(); tgt = null;
    const r = same.find(q => { const b = q.getBoundingClientRect(); return ev.clientY >= b.top && ev.clientY < b.bottom; }); if (!r || r === row) return;
    const b = r.getBoundingClientRect(), above = ev.clientY < b.top + b.height / 2; tgt = { r, above }; r.classList.add(above ? "dropA" : "dropB");
  };
  const up = () => {
    document.removeEventListener("pointermove", move); document.removeEventListener("pointerup", up); document.removeEventListener("pointercancel", up);
    row.classList.remove("drag"); clear(); if (!tgt) return;
    const it = ldIt(id), arr = it?.[key]; if (!arr) return;
    ldSnap();
    const disp = [...arr].reverse(), o = arr[+from], t = arr[+tgt.r.dataset.pf.split(".")[1]];
    disp.splice(disp.indexOf(o), 1); disp.splice(disp.indexOf(t) + (tgt.above ? 0 : 1), 0, o);
    it[key] = disp.reverse();
    const nr = ldPartRows(it).find(q => q.o === o); if (nr && ldOpen === id) { ldPv.partOf = id; ldPv.part = nr.li; }
    ldPv.cache.clear(); ldSave(); renderLand(); ldSchedule(); status("Landscape: order changed; the top lies on top.");
  };
  document.addEventListener("pointermove", move); document.addEventListener("pointerup", up); document.addEventListener("pointercancel", up);
}
function ldDropRow(src, r, how) {                     // the list's new order after a drop (display order = top first)
  const disp = [...land.items].reverse();
  const tIt = r.dataset.id ? ldIt(r.dataset.id) : null, tG = r.dataset.gid ? ldGrp(r.dataset.gid) : null;
  const moving = src.gid ? disp.filter(i => i.group === src.gid) : [ldIt(src.id)].filter(Boolean);
  if (!moving.length && !src.gid) return;
  const rest = disp.filter(i => !moving.includes(i));
  let at, grp;                                          // insert position in rest, group for a moved element
  const blockOf = g => rest.map((x, k) => x.group === g ? k : -1).filter(k => k >= 0);
  if (tG) {
    const bk = blockOf(tG.id);
    if (how === "in") { at = bk.length ? bk[0] : 0; grp = tG.id; }
    else if (how === "above") { at = bk.length ? bk[0] : 0; grp = undefined; }
    else { at = bk.length ? bk[bk.length - 1] + 1 : 0; grp = src.gid ? undefined : ldExp.has(tG.id) ? tG.id : undefined; if (grp) at = bk.length ? bk[0] : 0; }
  } else if (tIt) {
    const k = rest.indexOf(tIt); if (k < 0) return;
    if (src.gid && tIt.group) { const bk = blockOf(tIt.group); at = how === "above" ? bk[0] : bk[bk.length - 1] + 1; }   // a group goes around another group, not into it
    else { at = how === "above" ? k : k + 1; grp = tIt.group; }
  } else return;
  if (!src.gid) for (const m of moving) { if (grp) m.group = grp; else delete m.group; }
  if (src.gid && !moving.length) {                     // an empty group: kept, nothing to move
    return;
  }
  rest.splice(at, 0, ...moving);
  land.items = rest.reverse();
}

// ---------- start ----------
function ldExpose() { if (location.hostname === "localhost" || location.hostname === "127.0.0.1") window.__ld = { ldKeepOff, ldPlayModel, ldBushModel, ldTerSet, ldTerAdd, ldTerShape, ldFaceAt, ldAdd, lists: ldLists, ldCoverOf, ldPvPlan, ldItemCentre, ldPartCentre, ldPartNames, ldFillet, ldVegStyle, get part() { return ldPv.part; }, get ground() { return ldGround; }, get planAlive() { return ldPlanAlive; }, get planAck() { return ldPlanAck; }, get land() { return land; }, get open() { return ldOpen; }, get scene() { return ldScene; }, get bld() { return ldBld; }, get cores() { return ldCoreList; }, get coreInfo() { return ldCoreInfo; }, get edits() { return ldEdits; }, ldDrawn, ldPv, ldPvS, ldEd, ldUndo, ldHandles, ldBuilder, ldPlan, ldMeshes, ldTreeModel, ldPersonModel, ldBikeModel, ldCarModel }; }   // tests
async function ldInit() {
  if (PLAN_VIEW) return ldPlanWindow();
  $("ld_items").addEventListener("click", ldClick);
  $("ld_items").addEventListener("change", ldChange);
  $("ld_items").addEventListener("dblclick", e => {
    const b = e.target.closest(".lrow b"); if (!b) return; e.preventDefault();
    const row = b.closest(".lrow");
    if (row.dataset.gid) { const g = ldGrp(row.dataset.gid); if (g) ldRenameInline(b, g); return; }
    const it = ldIt(row.dataset.id); if (!it) return;
    if (row.dataset.part != null) { const pr = ldPartRow(it, +row.dataset.part); if (pr) ldRenameInline(b, pr.o, pr.name); return; }
    ldRenameInline(b, it);
  });
  $("ld_addGrp").onclick = () => {                     // a new group; the chosen element (if not in a group) goes into it
    ldSnap(); const n = (land.groups ||= []).length + 1, g = { id: ldUid(), name: "Group " + n, on: true }; land.groups.push(g); ldExp.add(g.id);
    const it = ldIt(ldOpen); if (it && !it.group) it.group = g.id;
    ldNormGroups(); ldSave(); renderLand();
  };
  $("ld_profCard").addEventListener("click", ldProfClick);
  $("ld_profCard").addEventListener("change", ldProfChange);
  document.querySelectorAll("#ld_add button[data-k]").forEach(b => b.onclick = () => ldAdd(b.dataset.k));
  $("ld_on").onchange = e => { land.on = e.target.checked; ldSave(); ldSchedule(); };
  $("ld_style").querySelectorAll("button").forEach(b => b.onclick = () => { land.style = b.dataset.v; ldSave(); renderLand(); ldSchedule(); });
  $("ld_pAdd").onclick = () => { const p = ldCurProf(), q = JSON.parse(JSON.stringify(p)); q.id = "p" + ldUid(); q.name = p.name + " copy"; land.profiles.push(q); ldProf = q.id; ldProfChanged(); renderLand(); };
  $("ld_pDel").onclick = () => {
    const p = ldCurProf(); if (land.profiles.length < 2) return;
    land.profiles = land.profiles.filter(q => q !== p);
    for (const it of land.items) if (it.seg) it.seg = it.seg.map(s => s === p.id ? land.profiles[0].id : s);
    ldProf = land.profiles[0].id; ldProfChanged(); renderLand();
  };
  // pictures left on the terrain by an earlier panel (after a reload) are taken away first
  try { await Promise.all(JSON.parse(localStorage.getItem(LD_TEX_KEY) || "[]").map(n => Forma.terrain.groundTexture.remove({ name: n }).catch(() => {}))); localStorage.removeItem(LD_TEX_KEY); } catch {}   // all at once
  ldPvInit();
  await ldLoad();
  renderLand();
  if (ldPlanSeen()) { ldSceneLoad(); ldPvDraw(); }               // the panel opened on the Landscape page
  beforeSwitch.push(ldFlush);
  beforeSwitch.push(() => Promise.all([...ldDrawn.values()].map(d => d.tex ? Forma.terrain.groundTexture.remove({ name: d.tex }).catch(() => {}) : null)));   // another design option: this one's ground pictures go at once

  // buildings changed: terraces and tree places follow
  // model edits: the panel calls ldModelChanged() after it has read what changed (modelChanged in the template)
  if (land.items.length) ldSchedule();
  ldExpose();
}


// ================= BUILDING CONSTRAINT (Tools page) =================
// A site boundary (drawn in Forma, or a site limit) becomes a closed solid:
//  - every boundary edge is set back (3 m) unless it is marked "no setback": then it stays on the boundary and is vertical;
//  - on the setback line a wall rises 8.5 m above the ground at that point (follows the terrain);
//  - from the wall top the solid slopes inwards: 2 m up for every 1 m in plan;
//  - caps that follow the terrain: the site is split into parts by split lines drawn on the ground; each part has its own
//    height, measured from the ground under each point (the same ground grid as the walls; changed 11 Dec 16:56, was flat). A split line's ends are carried 0.5 m on, so a line
//    that stops up to 0.5 m short of the boundary still splits it.
// Solid geometry (manifold-3d): parts as prisms, minus the slope cutters (one convex block per setback edge piece where the
// ground runs straight within 10 cm, plus faceted cones at the ends of an edge where the next edge has no setback or the
// corner turns inwards), minus the ground (a height field from Forma's terrain). Faces are flat; the result is closed.
// Shown: faces while a draft or changed; the solid's edges (lines) and the boundary and split lines on the ground always
// (eye). "Add to Forma": one element (volumeMesh, virtual) with Forma's constraint category; "Replace" swaps it.
// Shapes are changed in the 3D view (Edit in 3D: getPoint clicks, snapped to corners and edges of site limits, buildings
// and other constraints) or by dragging corners in the card's plan.
const CS_KEY = "pupa-constraints-v1";                  // kept per project (the same in every design option): CS_KEY in the Forma project, sKey(CS_KEY) in this browser
const CS_LKEY = () => sKey(CS_KEY);
const CS_DEV = location.hostname === "localhost" || location.hostname === "127.0.0.1";
const CS_COL = "#ff7a1a", CS_LINE = "#b34700", CS_SPLIT = "#2f6fff", CS_BND = "#6b4a2b";
const CS_PCOLS = ["#ff7a1a", "#4f8cff", "#2fb36d", "#b45fe0", "#e0b400", "#e0457b", "#18a8b8"];
const CS_MANIFOLD = ["https://esm.sh/manifold-3d@3.5.5/manifold.js", "https://cdn.jsdelivr.net/npm/manifold-3d@3.5.5/manifold.js"];
const CS_WASM = ["https://esm.sh/manifold-3d@3.5.5/manifold.wasm", "https://cdn.jsdelivr.net/npm/manifold-3d@3.5.5/manifold.wasm", "https://unpkg.com/manifold-3d@3.5.5/manifold.wasm"];
const CS_GAP = 0.5;
// the whole menu in its own window (Forma floating panel, this page with ?view=constraint): the window shows and edits the menu and
// the plan; the panel keeps the state and does everything that needs Forma (drawing tools, 3D editing, preview, putting into Forma).
// They talk through localStorage, as the GIS info and Site metrics windows do: pupa-cs-cmd (window -> panel), pupa-cs-data and
// pupa-cs-ctx (panel -> window). The window says it is alive every 3 s; the panel only writes for it while it is.
const CS_WIN = new URLSearchParams(location.search).get("view") === "constraint";
const CS_CMDK = lKey("pupa-cs-cmd"), CS_DATAK = lKey("pupa-cs-data"), CS_CTXK = lKey("pupa-cs-ctx");   // per project and design option: a window never talks to another option's panel
let csWinAlive = 0, csRemote = { busy: false, ed: false }, csWinPending = null;                                  // split lines reach the boundary across a gap of up to this
const CS_DEF = () => ({ off: 3, wall: 8.5, k: 2 });
let cs = { items: [] }, csOpen = null, csTool = false, csRules = false, csDel = null, csCat = null, csPart = -1;
const csDrawn = new Map();          // item id -> { sig, ids }
const csZc = new Map();             // terrain: "x,y" (cm) -> z
const csBuilt = new Map();          // sig -> result
const csUid = () => Math.random().toString(36).slice(2, 9);
const csR = v => Math.round(v * 100) / 100;
const csEsc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const csHist = [];
const csPlain = () => JSON.parse(JSON.stringify(cs, (k, v) => k.startsWith("_") ? undefined : v));
const csBusyNow = () => CS_WIN ? csRemote.busy : csTool, csEdNow = () => CS_WIN ? csRemote.ed : !!csEd;
function csCmd(c) { try { localStorage.setItem(CS_CMDK, JSON.stringify({ ...c, project: Forma.getProjectId(), n: Date.now() + "-" + Math.random() })); } catch {} }
function csSync() {                                    // panel -> window: the state, what was built (parts, heights), busy flags, the status line
  if (CS_WIN || Date.now() - csWinAlive > 10000) return;
  clearTimeout(csSync.t);
  csSync.t = setTimeout(() => {
    const built = {};
    for (const it of cs.items) { const sg = csSig(it), m = csBuilt.get(sg); if (m) built[it.id] = { sig: sg, parts: m.parts.map(p => ({ rings: p.rings, seed: p.seed, H: p.H })), z0: m.z0, top: m.top }; }
    try { localStorage.setItem(CS_DATAK, JSON.stringify({ n: Date.now(), project: Forma.getProjectId(), cs: csPlain(), built, busy: csTool, ed: !!csEd, undo: csUndo.length, status: $("status")?.textContent || "" })); } catch (e) { console.warn("constraint window data", e); }
  }, 120);
}
// the model shapes for the window: whole through a BroadcastChannel (no size limit), and in the browser storage in a short form
// (0.1 m, trees as circles); when that is still too big, trees, then other elements, generic models, base buildings are left out
// of the storage copy (GIS, site limits, proposal buildings, roads stay)
const csBC = typeof BroadcastChannel === "function" ? new BroadcastChannel("pupa-cs:" + SCOPE) : null;
let csCtxV = 0;
function csSyncCtx() {
  if (CS_WIN || Date.now() - csWinAlive > 10000 || !csCtx) return;
  const v = ++csCtxV, project = Forma.getProjectId();
  try { csBC?.postMessage({ t: "ctx", v, project, polys: csCtx.polys.map(p => ({ k: p.kind, c: p.closed ? 1 : 0, o: p.circ, p: p.circ ? null : p.pts })) }); } catch (e) { console.warn("constraint window ctx", e); }
  const r1 = v => Math.round(v * 10) / 10, enc = p => p.circ ? { k: p.kind, o: p.circ.map(r1) } : { k: p.kind, c: p.closed ? 1 : 0, f: p.pts.flatMap(q => [r1(q[0]), r1(q[1])]) };
  for (const drop of [[], ["tree"], ["tree", "other"], ["tree", "other", "gen"], ["tree", "other", "gen", "base"], ["tree", "other", "gen", "base", "land", "pad", "zone"]]) {
    try { localStorage.setItem(CS_CTXK, JSON.stringify({ v, project, polys: csCtx.polys.filter(p => !drop.includes(p.kind)).map(enc) })); if (drop.length) csLog("ctx-window", { left_out: drop }); return; }
    catch {}
  }
}
const csCircle = (c, r) => { const o = []; for (let k = 0; k < 10; k++) o.push([c[0] + r * Math.cos(k * Math.PI / 5), c[1] + r * Math.sin(k * Math.PI / 5)]); return o; };
function csCtxFrom(d) {                                // the window: shapes from either copy
  return { polys: d.polys.map(q => csBox({ kind: q.k, closed: q.o ? true : !!q.c, circ: q.o || undefined, pts: q.o ? csCircle(q.o, q.o[2]) : q.p || (() => { const o = []; for (let i = 0; i + 1 < q.f.length; i += 2) o.push([q.f[i], q.f[i + 1]]); return o; })() })) };
}
// ---------- undo: the panel keeps the states before each change (40 steps); the window asks for it ----------
const csUndo = [];
let csLast = null;                                     // the state as last saved
const csSnapNow = () => JSON.stringify(csPlain());
function csUndoMark() {                                    // before a change made by the user: remember the state it starts from
  if (CS_WIN) return;
  const now = csLast ?? csSnapNow();
  if (csUndo[csUndo.length - 1] !== now) { csUndo.push(now); if (csUndo.length > 40) csUndo.shift(); }
}
function csUndoLast() {
  if (CS_WIN) { csCmd({ t: "act", act: "undo" }); return; }
  const prev = csUndo.pop(); if (!prev) { status("Constraint: nothing to undo."); return; }
  const cur = new Map(cs.items.map(i => [i.id, i])), d = JSON.parse(prev);
  for (const it of d.items) { const c = cur.get(it.id); if (c) { it.el = c.el; it.elSig = c.elSig; } }   // what is in Forma stays known
  csUse(d); if (csOpen && !csItem(csOpen)) csOpen = cs.items[0]?.id || null;
  csLast = null; csSave(); renderCs(); csSchedule(); status(`Constraint: undone (${csUndo.length} more).`);
}
function csLog(kind, data) {
  if (!CS_DEV) return;
  csHist.push({ t: new Date().toISOString().slice(11, 19), kind, data }); if (csHist.length > 80) csHist.shift();
  clearTimeout(csLog.t); csLog.t = setTimeout(() => fetch("/__dump?name=constraint", { method: "POST", body: JSON.stringify({ project: Forma.getProjectId(), history: csHist }) }).catch(() => {}), 500);
}
let csMf = null;
function csManifold() {
  return csMf ||= (async () => {
    let Mod = null, err = null;
    for (const u of CS_MANIFOLD) { try { Mod = (await import(u)).default; break; } catch (e) { err = e; } }
    if (!Mod) throw new Error("solid geometry library did not load: " + (err?.message || err));
    let bin = null;
    for (const u of CS_WASM) { try { const r = await fetch(u); if (r.ok) { bin = await r.arrayBuffer(); csLog("wasm", u); break; } } catch {} }
    const w = await Mod(bin ? { wasmBinary: bin } : {}); w.setup(); return w;
  })().catch(e => { csMf = null; throw e; });
}

// ---------- keeping ----------
let csSaveT = null;
function csSave() {
  if (CS_WIN) { csCmd({ t: "state", cs: csPlain() }); return; }
  csLast = csSnapNow();
  csSync();
  try { localStorage.setItem(CS_LKEY(), JSON.stringify(cs, (k, v) => k.startsWith("_") ? undefined : v)); } catch {}
  clearTimeout(csSaveT);
  csSaveT = setTimeout(csSaveNow, 1000);
}
async function csSaveNow() {                             // the project copy, now (also before the panel loads again for another design option)
  if (!csSaveT) return; clearTimeout(csSaveT); csSaveT = null;
  try { if (await Forma.getCanEdit()) await Forma.extensions.storage.setObject({ key: CS_KEY, data: JSON.stringify(cs, (k, v) => k.startsWith("_") ? undefined : v) }); } catch (e) { csLog("save", String(e?.message || e)); }
}
function csUse(d) {
  if (!d || !Array.isArray(d.items)) return false;
  cs = { items: d.items.filter(i => Array.isArray(i.pts) && i.pts.length > 2).map(i => {
    const it = { ...CS_DEF(), on: true, H: 20, lines: [], parts: [], ...i, free: i.pts.map((_, j) => !!i.free?.[j]) };
    delete it.zones; delete it.info; return it; }) };    // zones drawn as shapes (first version, 11 Dec 14:40) are not kept
  return true;
}
async function csLoad() {
  const from = await loadShared(CS_KEY, csUse);
  if (from === "option" || from === "moved") { const j = JSON.stringify(cs, (k, v) => k.startsWith("_") ? undefined : v); localPut(CS_LKEY(), j); await storePut(CS_KEY, j); }   // kept per design option for two hours on 13 Dec: the project's again
}
const csItem = id => cs.items.find(i => i.id === id);
const csSig = it => JSON.stringify([it.pts, it.free, it.H, (it.lines || []).map(l => l.pts), (it.parts || []).map(p => [p.seed, p.H, p.spare ? 1 : 0]), it.off, it.wall, it.k]);
const csState = it => !it.el ? "draft" : it.elSig === csSig(it) ? "in" : "changed";

// ---------- plain geometry ----------
const csArea = p => { let a = 0; for (let i = 0, n = p.length; i < n; i++) { const q = p[i], r = p[(i + 1) % n]; a += q[0] * r[1] - r[0] * q[1]; } return a / 2; };
function csDedup(pts) {
  const o = [];
  for (const p of pts) { const q = [csR(p[0]), csR(p[1])]; const l = o[o.length - 1]; if (!l || Math.hypot(l[0] - q[0], l[1] - q[1]) > 0.01) o.push(q); }
  return o;
}
function csClean(pts) {                              // no closing point, no repeated points, counter-clockwise
  const o = csDedup(pts);
  while (o.length > 2 && Math.hypot(o[0][0] - o[o.length - 1][0], o[0][1] - o[o.length - 1][1]) <= 0.01) o.pop();
  return csArea(o) < 0 ? o.reverse() : o;
}
function csOrient(it) {                              // keep the boundary counter-clockwise; the edge marks follow
  if (csArea(it.pts) >= 0) return;
  const n = it.pts.length, f = it.free.slice();
  it.pts.reverse(); it.free = it.pts.map((_, i) => f[(2 * n - 2 - i) % n]);
}
function csIn(rings, x, y) {
  let inside = false;
  for (const r of rings) for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [xi, yi] = r[i], [xj, yj] = r[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
const csSegD = (p, a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy, t = l2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2)) : 0;
  return [Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy), t, [a[0] + t * dx, a[1] + t * dy]]; };
// the setback line: each edge moved inwards by its own distance (0 for "no setback"), corners where the moved lines meet
function csFootprint(it) {
  const B = it.pts, n = B.length, L = [];
  for (let i = 0; i < n; i++) {
    const a = B[i], b = B[(i + 1) % n], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, ux = (b[0] - a[0]) / l, uy = (b[1] - a[1]) / l, d = it.free[i] ? 0 : it.off;
    L.push({ ax: a[0] - uy * d, ay: a[1] + ux * d, bx: b[0] - uy * d, by: b[1] + ux * d, ux, uy, d });
  }
  const F = [], E = [];                              // E[k]: boundary edge that F[k] -> F[k+1] lies on (-1: a step)
  for (let j = 0; j < n; j++) {
    const p = L[(j - 1 + n) % n], q = L[j], cr = p.ux * q.uy - p.uy * q.ux;
    if (Math.abs(cr) < 1e-6) {
      if (Math.abs(p.d - q.d) < 1e-6) F.push([q.ax, q.ay]); else { F.push([p.bx, p.by]); E[F.length - 1] = -1; F.push([q.ax, q.ay]); }
    } else {
      const t = ((q.ax - p.ax) * q.uy - (q.ay - p.ay) * q.ux) / cr;
      F.push([p.ax + t * p.ux, p.ay + t * p.uy]);
    }
    E[F.length - 1] = j;
  }
  // setback edges in order around the line, with their neighbours: segs[k] = { a, b, j, prevFree, nextFree }
  const segs = [], m = F.length;
  for (let k = 0; k < m; k++) {
    const j = E[k]; if (j < 0 || it.free[j]) continue;
    const a = F[k], b = F[(k + 1) % m];
    if ((b[0] - a[0]) * L[j].ux + (b[1] - a[1]) * L[j].uy <= 0.01) continue;          // turned round: edge too short for the setback
    const pj = E[(k - 1 + m) % m], nj = E[(k + 1) % m];
    segs.push({ a, b, j, prevFree: pj < 0 || it.free[pj], nextFree: nj < 0 || it.free[nj] });
  }
  return { F, segs };
}

// ---------- terrain: a height field on a grid (Forma's getElevationAt), the same one the solid is cut with ----------
async function csTerrainGrid(x0, y0, x1, y1) {
  const A = (x1 - x0) * (y1 - y0), g = [1, 1.5, 2, 3, 4, 5, 8].find(s => A / (s * s) <= 1300) || 10;
  const gx0 = Math.floor(x0 / g) * g, gy0 = Math.floor(y0 / g) * g, nx = Math.ceil((x1 - gx0) / g), ny = Math.ceil((y1 - gy0) / g);
  const key = (x, y) => Math.round(x * 100) + "," + Math.round(y * 100), want = [];
  for (let i = 0; i <= nx; i++) for (let j = 0; j <= ny; j++) { const x = gx0 + i * g, y = gy0 + j * g; if (!csZc.has(key(x, y))) want.push([x, y]); }
  let done = 0;
  await pool(want, 8, async ([x, y]) => {
    let z = null; try { z = await ask(Forma.terrain.getElevationAt({ x, y }), 8000); } catch {}
    csZc.set(key(x, y), typeof z === "number" && isFinite(z) ? z : null);
    if (++done % 100 === 0) status(`Constraint: reading the ground ${done}/${want.length}…`);
  });
  const Z = new Float64Array((nx + 1) * (ny + 1)); let zmin = Infinity, zmax = -Infinity;
  for (let i = 0; i <= nx; i++) for (let j = 0; j <= ny; j++) { const z = csZc.get(key(gx0 + i * g, gy0 + j * g)); Z[i * (ny + 1) + j] = z ?? NaN; if (z != null) { zmin = Math.min(zmin, z); zmax = Math.max(zmax, z); } }
  if (!isFinite(zmin)) throw new Error("Forma gave no ground heights here");
  for (let k = 0; k < Z.length; k++) if (isNaN(Z[k])) Z[k] = zmin;
  // the cell (i, j) is two triangles split from (i, j) to (i+1, j+1), like the ground solid
  const T = (x, y) => {
    let u = (x - gx0) / g, v = (y - gy0) / g; const i = Math.max(0, Math.min(nx - 1, Math.floor(u))), j = Math.max(0, Math.min(ny - 1, Math.floor(v)));
    u = Math.max(0, Math.min(1, u - i)); v = Math.max(0, Math.min(1, v - j));
    const z = (a, b) => Z[(i + a) * (ny + 1) + j + b];
    return u >= v ? z(0, 0) + u * (z(1, 0) - z(0, 0)) + v * (z(1, 1) - z(1, 0)) : z(0, 0) + v * (z(0, 1) - z(0, 0)) + u * (z(1, 1) - z(0, 1));
  };
  return { g, gx0, gy0, nx, ny, Z, T, zmin, zmax };
}
// the ground as a closed solid (top = terrain, from zb down), to cut the constraint where it is under the ground
function csGroundMesh(G, zb) {
  const { g, gx0, gy0, nx, ny, Z } = G, NV = (nx + 1) * (ny + 1), vp = new Float32Array(NV * 6), tv = [];
  const id = (i, j) => i * (ny + 1) + j;
  for (let i = 0; i <= nx; i++) for (let j = 0; j <= ny; j++) { const k = id(i, j), x = gx0 + i * g, y = gy0 + j * g;
    vp.set([x, y, Z[k]], 3 * k); vp.set([x, y, zb], 3 * (NV + k)); }
  for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) {
    const a = id(i, j), b = id(i + 1, j), c = id(i + 1, j + 1), d = id(i, j + 1);
    tv.push(a, b, c, a, c, d, NV + a, NV + c, NV + b, NV + a, NV + d, NV + c);
  }
  const ring = [];
  for (let i = 0; i < nx; i++) ring.push(id(i, 0));
  for (let j = 0; j < ny; j++) ring.push(id(nx, j));
  for (let i = nx; i > 0; i--) ring.push(id(i, ny));
  for (let j = ny; j > 0; j--) ring.push(id(0, j));
  for (let k = 0; k < ring.length; k++) { const p = ring[k], q = ring[(k + 1) % ring.length]; tv.push(NV + p, NV + q, q, NV + p, q, p); }
  return { numProp: 3, vertProperties: vp, triVerts: new Uint32Array(tv) };
}

// ---------- parts: the site split by the split lines; each part keeps its height through a point inside it ----------
async function csSplit(it, F) {
  const C = await gisLib("clipper"), S = 1000;
  const toP = r => r.map(p => ({ X: Math.round(p[0] * S), Y: Math.round(p[1] * S) })), toM = r => r.map(p => [p.X / S, p.Y / S]);
  const run = (type, subj, clip) => {
    const c = new C.Clipper(); c.AddPaths(subj, C.PolyType.ptSubject, true); if (clip?.length) c.AddPaths(clip, C.PolyType.ptClip, true);
    const t = new C.PolyTree(); c.Execute(type, t, C.PolyFillType.pftNonZero, C.PolyFillType.pftNonZero);
    return C.JS.PolyTreeToExPolygons(t).map(e => [e.outer, ...e.holes]);
  };
  let parts = run(C.ClipType.ctUnion, [toP(F)]);
  const lines = (it.lines || []).filter(l => l.pts?.length > 1).map(l => {
    const p = l.pts.map(q => q.slice()), ext = (a, b) => { const d = Math.hypot(a[0] - b[0], a[1] - b[1]) || 1; return [a[0] + (a[0] - b[0]) / d * (CS_GAP + 0.01), a[1] + (a[1] - b[1]) / d * (CS_GAP + 0.01)]; };
    p[0] = ext(p[0], p[1]); p[p.length - 1] = ext(p[p.length - 1], p[p.length - 2]); return p; });   // (CS_GAP + 1 cm: a gap of exactly 0.5 m counts)
  if (lines.length) {
    const o = new C.ClipperOffset(2, 0.25); o.AddPaths(lines.map(toP), C.JoinType.jtMiter, C.EndType.etOpenButt);
    const cut = new C.Paths(); o.Execute(cut, 0.005 * S);                      // 1 cm wide cuts
    parts = run(C.ClipType.ctDifference, parts.flat(), cut);
  }
  parts = parts.map(e => e.map(toM)).filter(e => Math.abs(csArea(e[0])) > 1);
  // grown back by the cut, so neighbouring parts touch (the solid has no slot)
  const grown = lines.length ? parts.map(e => { const o = new C.ClipperOffset(2, 0.25); o.AddPaths(e.map(toP), C.JoinType.jtMiter, C.EndType.etClosedPolygon);
    const s = new C.Paths(); o.Execute(s, 0.006 * S); return run(C.ClipType.ctIntersection, s, [toP(F)]).map(x => x.map(toM)); }) : parts.map(e => [e]);
  // heights: a stored point inside the part, else a new point with the default height
  if (!lines.length) return parts.map((e, i) => ({ seed: csInside(e), H: it.H, rings: e, solid: grown[i] }));
  const old = (it.parts || []).slice(), used = new Set(), out = [];
  parts.forEach((e, i) => {
    let k = old.findIndex((p, j) => !used.has(j) && p.seed && csIn(e, p.seed[0], p.seed[1]));
    let seed, H;
    if (k >= 0) { used.add(k); seed = old[k].seed; H = old[k].H; } else { seed = csInside(e); H = it.H; }
    out.push({ seed, H, rings: e, solid: grown[i] });
  });
  // heights of parts that are gone are kept a while (a line drawn again may bring them back)
  out.spare = old.filter((p, j) => !used.has(j) && p.seed).slice(0, 8);
  return out;
}
function csInside(e) {                               // a point well inside: the middle of the widest horizontal run through the part
  const ys = e[0].map(p => p[1]), y0 = Math.min(...ys), y1 = Math.max(...ys);
  let best = null, bw = -1;
  for (let f = 0.1; f < 1; f += 0.1) {
    const y = y0 + (y1 - y0) * f, xs = [];
    for (const r of e) for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const a = r[j], b = r[i]; if ((a[1] > y) !== (b[1] > y)) xs.push(a[0] + (y - a[1]) / (b[1] - a[1]) * (b[0] - a[0])); }
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) if ((xs[k + 1] - xs[k]) * (1 - 0.6 * Math.abs(f - 0.5)) > bw) { bw = (xs[k + 1] - xs[k]) * (1 - 0.6 * Math.abs(f - 0.5)); best = [csR((xs[k] + xs[k + 1]) / 2), csR(y)]; }
  }
  return best || e[0][0];
}

// ---------- the solid ----------
async function csBuild(it) {
  const sig = csSig(it);
  if (csBuilt.has(sig)) return csBuilt.get(sig);
  const w = await csManifold(), { Manifold, CrossSection } = w;
  const { F, segs } = csFootprint(it);
  if (Math.abs(csArea(F)) < 1) throw new Error("the setback leaves no room inside the boundary");
  const parts = await csSplit(it, F);
  if (!parts.length) throw new Error("the setback leaves no room inside the boundary");
  // parts' heights: written back when parts were split or joined (the solid is the same, so it is kept under both keys)
  const np = it.lines?.length ? [...parts.map(p => ({ seed: p.seed, H: p.H })), ...(parts.spare || []).map(p => ({ seed: p.seed, H: p.H, spare: true }))] : [];
  const changed = JSON.stringify(np) !== JSON.stringify(it.parts || []);
  // terrain around everything that is drawn
  const all = [...it.pts, ...(it.lines || []).flatMap(l => l.pts)], xs = all.map(p => p[0]), ys = all.map(p => p[1]);
  const G = await csTerrainGrid(Math.min(...xs) - 3, Math.min(...ys) - 3, Math.max(...xs) + 3, Math.max(...ys) + 3), T = G.T;
  // the lowest ground on the setback line
  let z0 = Infinity;
  for (let i = 0; i < F.length; i++) { const a = F[i], b = F[(i + 1) % F.length], n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.5));
    for (let k = 0; k <= n; k++) z0 = Math.min(z0, T(a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n)); }
  const zTop = G.zmax + Math.max(...parts.map(p => +p.H)) + 2, zb = G.zmin - 3;
  const free = [];
  const keep = m => (free.push(m), m);
  try {
    // parts as prisms from under the ground, cut by their caps: the ground lifted by the part's height (follows the terrain)
    const lifted = H => { const L = { ...G, Z: G.Z.map(z => z + H) }; return keep(new Manifold(new w.Mesh(csGroundMesh(L, zb - 5)))); };
    const prisms = parts.map(p => { const sec = keep(new CrossSection(p.solid.flat(), "NonZero")), pr = keep(keep(Manifold.extrude(sec, zTop - zb)).translate([0, 0, zb]));
      return keep(pr.intersect(lifted(+p.H))); });
    let body = keep(Manifold.union(prisms));
    // slope cutters
    const D = Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) + 10, cut = [];
    const hull = pts => { const top = Math.max(...pts.map(p => p[2])) + 5; cut.push(keep(Manifold.hull([...pts, ...pts.map(p => [p[0], p[1], top])]))); };
    let pieces = 0;
    for (const s of segs) {
      const { a, b } = s, L = Math.hypot(b[0] - a[0], b[1] - a[1]), ux = (b[0] - a[0]) / L, uy = (b[1] - a[1]) / L, nx = -uy, ny = ux;
      // pieces where the ground along the edge is straight within 10 cm
      const N = Math.max(2, Math.ceil(L / 0.5)), st = []; for (let k = 0; k <= N; k++) { const t = L * k / N; st.push([t, T(a[0] + ux * t, a[1] + uy * t)]); }
      const brk = [0, N], dp = (i0, i1) => { let m = -1, md = 0.1; for (let k = i0 + 1; k < i1; k++) { const z = st[i0][1] + (st[i1][1] - st[i0][1]) * (k - i0) / (i1 - i0), d = Math.abs(st[k][1] - z); if (d > md) { md = d; m = k; } } if (m > 0) { brk.push(m); dp(i0, m); dp(m, i1); } };
      dp(0, N); brk.sort((p, q) => p - q);
      for (let k = 0; k + 1 < brk.length; k++) {
        const [t1, g1] = st[brk[k]], [t2, g2] = st[brk[k + 1]], h1 = g1 + it.wall, h2 = g2 + it.wall, o = 0.3;     // 30 cm outside the setback line too
        const p1 = [a[0] + ux * t1, a[1] + uy * t1], p2 = [a[0] + ux * t2, a[1] + uy * t2];
        hull([[p1[0] - nx * o, p1[1] - ny * o, h1 - it.k * o], [p2[0] - nx * o, p2[1] - ny * o, h2 - it.k * o], [p2[0] + nx * D, p2[1] + ny * D, h2 + it.k * D], [p1[0] + nx * D, p1[1] + ny * D, h1 + it.k * D]]);
        pieces++;
      }
      // cones (15° facets) where this edge's slope alone does not reach: at an end whose next edge has no setback or turns inwards
      const cone = (v, from, sweep) => { const h = T(v[0], v[1]) + it.wall, n = Math.max(1, Math.ceil(Math.abs(sweep) / (Math.PI / 12)));
        for (let q = 0; q < n; q++) { const t1 = from + sweep * q / n, t2 = from + sweep * (q + 1) / n;
          hull([[v[0], v[1], h], [v[0] + Math.cos(t1) * D, v[1] + Math.sin(t1) * D, h + it.k * D], [v[0] + Math.cos(t2) * D, v[1] + Math.sin(t2) * D, h + it.k * D]]); } };
      const an = Math.atan2(ny, nx);
      const nxt = segs.find(q => q.a === b), turnsIn = nxt && ((ux * (nxt.b[1] - nxt.a[1]) - uy * (nxt.b[0] - nxt.a[0])) < -1e-9);
      if (s.nextFree || turnsIn) cone(b, an, -Math.PI);                   // ahead of the end: from the inward normal round through the edge direction
      if (s.prevFree) cone(a, an, Math.PI);                                 // behind the start
    }
    if (cut.length) body = keep(body.subtract(keep(Manifold.union(cut))));
    const ground = keep(new Manifold(new w.Mesh(csGroundMesh(G, zb - 5))));
    const solid = keep(body.subtract(ground));
    const mesh = solid.getMesh(), vp = mesh.vertProperties, tv = mesh.triVerts, np3 = mesh.numProp;
    if (!tv.length) throw new Error("nothing is left above the ground");
    const tri = new Float32Array(tv.length * 3);
    for (let i = 0; i < tv.length; i++) { const v = tv[i] * np3; tri[3 * i] = vp[v]; tri[3 * i + 1] = vp[v + 1]; tri[3 * i + 2] = vp[v + 2]; }
    // lines: edges where the faces meet at more than 20°
    const nrm = [], edges = new Map(), lines = [];
    for (let t = 0; t < tv.length / 3; t++) {
      const P = k => [vp[tv[3 * t + k] * np3], vp[tv[3 * t + k] * np3 + 1], vp[tv[3 * t + k] * np3 + 2]], A = P(0), B = P(1), Cc = P(2);
      const ex = [B[0] - A[0], B[1] - A[1], B[2] - A[2]], ey = [Cc[0] - A[0], Cc[1] - A[1], Cc[2] - A[2]], n = [ex[1] * ey[2] - ex[2] * ey[1], ex[2] * ey[0] - ex[0] * ey[2], ex[0] * ey[1] - ex[1] * ey[0]], l = Math.hypot(...n) || 1;
      nrm.push(n.map(v => v / l));
      for (let k = 0; k < 3; k++) { const i1 = tv[3 * t + k], i2 = tv[3 * t + (k + 1) % 3], key = i1 < i2 ? i1 + "," + i2 : i2 + "," + i1; (edges.get(key) || edges.set(key, []).get(key)).push(t); }
    }
    const cos20 = Math.cos(20 * Math.PI / 180);
    for (const [key, ts] of edges) {
      if (ts.length === 2) { const [p, q] = ts.map(t => nrm[t]); if (p[0] * q[0] + p[1] * q[1] + p[2] * q[2] > cos20) continue; }
      const [i1, i2] = key.split(",").map(Number); lines.push([[vp[i1 * np3], vp[i1 * np3 + 1], vp[i1 * np3 + 2]], [vp[i2 * np3], vp[i2 * np3 + 1], vp[i2 * np3 + 2]]]);
    }
    // the boundary and the split lines on the ground (10 cm up)
    const drape = (pts, closed) => { const o = [], n = pts.length; for (let i = 0; i < (closed ? n : n - 1); i++) { const a = pts[i], b = pts[(i + 1) % n], m = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / (G.g / 2)));
      for (let k = 0; k < m; k++) { const x1 = a[0] + (b[0] - a[0]) * k / m, y1 = a[1] + (b[1] - a[1]) * k / m, x2 = a[0] + (b[0] - a[0]) * (k + 1) / m, y2 = a[1] + (b[1] - a[1]) * (k + 1) / m;
        o.push([[x1, y1, T(x1, y1) + 0.1], [x2, y2, T(x2, y2) + 0.1]]); } } return o; };
    let top = -Infinity; for (let i = 2; i < tri.length; i += 3) if (tri[i] > top) top = tri[i];
    const res = { tri, lines, bnd: drape(it.pts, true), split: (it.lines || []).flatMap(l => drape(l.pts, false)), z0, top, parts: parts.map(p => ({ rings: p.rings, seed: p.seed, H: p.H })),
      volume: solid.volume(), grid: G.g, T };
    csBuilt.set(sig, res);
    if (changed) { it.parts = np; csBuilt.set(csSig(it), res); csSave(); }
    if (csBuilt.size > 12) csBuilt.delete(csBuilt.keys().next().value);
    csLog("built", { id: it.id, triangles: tri.length / 9, lines: lines.length, pieces, cutters: cut.length, grid: G.g, z0: csR(z0), top: csR(top), volume: Math.round(res.volume) });
    return res;
  } finally { for (const m of free) { try { m.delete(); } catch {} } }
}

// ---------- shown in the scene ----------
let csSchedT = null, csRunning = false, csAgain = false;
function csSchedule() { if (CS_WIN) return; clearTimeout(csSchedT); csSchedT = setTimeout(csFlush, 250); }
let csOff = false;                                      // Tools switch in the tab bar: hide every constraint in the view
function csSetOff(v) { csOff = !!v; csSchedule(); }
window.__csOff = () => csOff;
const csDrawSig = it => it.on === false || csOff ? "" : csSig(it) + "|" + (csState(it) === "in" ? "in" : "show");
async function csFlush() {
  if (csRunning) { csAgain = true; return; }
  csRunning = true;
  try {
    for (const [id, d] of [...csDrawn]) { const it = csItem(id); if (!it || d.sig !== csDrawSig(it)) { for (const m of d.ids) { try { await Forma.render.remove({ id: m }); } catch {} } csDrawn.delete(id); } }
    for (const it of cs.items) {
      const want = csDrawSig(it);
      if (!want) { if (it.lines?.length && !csBuilt.has(csSig(it))) try { await csBuild(it); } catch {} continue; }   // hidden: parts are still worked out (heights in the menu)
      if (csDrawn.has(it.id)) continue;
      try {
        const m = await csBuild(it);
        const ids = [], add = async (pos, nor, col, alpha = 255) => { for (const c of toChunks(pos, nor, col, 600000, alpha)) ids.push(await sendMesh(c)); };
        if (csState(it) !== "in") { const f = faceGeometry([m.tri]); await add(f.pos, f.nor, CS_COL, 110); }
        const L = barsFromEdges(m.lines, 0.06); await add(L.pos, L.nor, CS_LINE);
        const Bn = barsFromEdges(m.bnd, 0.08); await add(Bn.pos, Bn.nor, CS_BND);
        if (m.split.length) { const Sp = barsFromEdges(m.split, 0.12); await add(Sp.pos, Sp.nor, CS_SPLIT); }
        csDrawn.set(it.id, { sig: csDrawSig(it), ids });
        status(`Constraint: ${it.name}: ground ${m.z0.toFixed(2)}, top ${m.top.toFixed(2)}.`);
      } catch (e) { console.warn("constraint", e); csLog("error", String(e?.message || e)); status(`Constraint: ${it.name}: ${e.message}`); }
    }
  } finally { csRunning = false; renderCs(); if (csAgain) { csAgain = false; csSchedule(); } }
}
function csAfterWipe() { csDrawn.clear(); csHandleIds = []; csSchedule(); }   // render.cleanup took our meshes too

// ---------- into Forma ----------
async function csCategory() {
  if (csCat) return csCat;
  const tree = await readTree(), cats = new Map();
  if (tree) for (const [p, x] of tree) if (p.split("/").length === 2 && x.cat) cats.set(x.cat, (cats.get(x.cat) || 0) + 1);
  csLog("categories", Object.fromEntries(cats));
  const mine = new Set(cs.items.map(i => i.el).filter(Boolean));
  const seen = tree ? [...tree].find(([p, x]) => /constraint/i.test(x.cat) && !mine.has(p)) : null;
  return csCat = seen ? seen[1].cat : "constraints";      // Forma's own category when a constraint is in the proposal; else assumed
}
async function csPush(it) {
  if (!(await Forma.getCanEdit())) { status("Constraint: you need edit access to this proposal."); return; }
  csTool = true; renderCs();
  try {
    const m = await csBuild(it), sig = csSig(it);
    status(`Constraint: putting ${it.name} into the proposal…`);
    const t = m.tri, yup = new Float32Array(t.length);          // a .glb is Y-up and Forma turns it to Z-up: (x, z, -y)
    for (let i = 0; i < t.length; i += 3) { yup[i] = t[i]; yup[i + 1] = t[i + 2]; yup[i + 2] = -t[i + 1]; }
    const upl = await ask(Forma.integrateElements.uploadFile({ data: glbFromTriangles(yup) }), 120000);
    const category = await csCategory();
    const req = { properties: { category, name: it.name, virtual: true }, representations: { volumeMesh: { type: "linked", blobId: upl.blobId } } };
    csLog("push-request", { name: it.name, category, triangles: t.length / 9, replace: it.el || null });
    const { urn } = await ask(Forma.integrateElements.createElementV2(req), 60000);
    let done = false;
    if (it.el) { try { await ask(Forma.elements.replace({ path: it.el, urn }), 60000); done = true; } catch (e) { csLog("replace-error", String(e?.message || e)); } }
    if (!done) { const { path } = await ask(Forma.elements.add({ urn, name: it.name }), 60000); it.el = path; }
    it.elSig = sig; csSave();
    csLog("push-ok", { name: it.name, urn, path: it.el, category });
    status(`Constraint: ${it.name} ${done ? "replaced" : "added"} (${category}).`);
  } catch (e) { console.warn("constraint push", e); csLog("push-error", String(e?.message || e)); status("Constraint: could not put it into Forma: " + e.message); }
  finally { csTool = false; renderCs(); csSchedule(); }
}
async function csRemove(it) {
  csUndoMark();
  if (it.el) { try { await ask(Forma.elements.remove({ path: it.el }), 60000); } catch (e) { csLog("remove-error", String(e?.message || e)); } }
  cs.items = cs.items.filter(i => i !== it); if (csOpen === it.id) csOpen = null;
  csSave(); renderCs(); csSchedule();
}

// ---------- drawing ----------
async function csDraw(kind) {                         // "polygon" | "line"
  if (csTool) return null;
  csTool = true; renderCs();
  try {
    status(kind === "line" ? "Constraint: click the points of the split line in the 3D view; it may stop up to 0.5 m short of the boundary (Esc cancels)." : "Constraint: draw the shape in the 3D view (Esc cancels).");
    const r = kind === "line" ? (await Forma.designTool.getLine())?.coordinates : await Forma.designTool.getPolygon();
    const raw = (r || []).map(p => [p.x, p.y]), pts = kind === "line" ? csDedup(raw) : csClean(raw);
    if (pts.length < (kind === "line" ? 2 : 3)) { status("Constraint: cancelled."); return null; }
    status("Constraint: drawn.");
    return pts;
  } catch (e) { status("Constraint: drawing tool failed: " + e.message); return null; }
  finally { csTool = false; renderCs(); }
}
async function csFromSiteLimit() {
  try {
    const paths = (await Forma.selection.getSelection()) || [];
    let fp = null;
    for (const p of paths) { const f = await ask(Forma.geometry.getFootprint({ path: p })).catch(() => null); if (f?.type === "Polygon" && f.coordinates?.length > 2) { fp = f; break; } }
    if (!fp) {
      const lim = await ask(Forma.geometry.getPathsByCategory({ category: "site_limit" })).catch(() => []);
      if (lim.length === 1) fp = await ask(Forma.geometry.getFootprint({ path: lim[0] })).catch(() => null);
      else if (lim.length > 1) { status(`Constraint: ${lim.length} site limits in the proposal; select one first.`); return; }
    }
    if (!fp || fp.type !== "Polygon") { status("Constraint: no site limit found; select one, or draw the boundary."); return; }
    csNew(csClean(fp.coordinates));
  } catch (e) { status("Constraint: " + e.message); }
}
function csNew(pts) {
  csUndoMark();
  const n = cs.items.length + 1, it = { id: csUid(), name: `Constraint ${n}`, pts, free: pts.map(() => false), H: 20, lines: [], parts: [], on: true, ...CS_DEF() };
  cs.items.push(it); csOpen = it.id; csSave(); renderCs(); csSchedule();
}

// ---------- shape editing (shared by the plan and the 3D view) ----------
// a point list of the item: "b" = boundary (closed), a split line id = that line (open)
const csList = (it, w) => w === "b" ? it.pts : (it.lines || []).find(l => l.id === w)?.pts;
function csMoveCorner(it, w, i, p) { const L = csList(it, w); if (!L) return; L[i] = [csR(p[0]), csR(p[1])]; if (w === "b") csOrient(it); }
function csInsertCorner(it, w, i, p) {               // after corner i (on the edge i -> i+1)
  const L = csList(it, w); if (!L) return; L.splice(i + 1, 0, [csR(p[0]), csR(p[1])]);
  if (w === "b") it.free.splice(i + 1, 0, it.free[i]);
}
function csDeleteCorner(it, w, i) {
  const L = csList(it, w); if (!L || L.length <= (w === "b" ? 3 : 2)) return false;
  L.splice(i, 1); if (w === "b") it.free.splice(i, 1);
  return true;
}
// ---------- what can be snapped to: site limits, buildings (proposal, base), roads (footprints), and the constraints ----------
let csCtx = null, csCtxBusy = null;
// outline of an element seen from above: edges of its up-facing faces that only one such face has (3D, so floors do not cancel
// each other), drawn flat and joined into lines
function csOutline(t) {
  const cnt = new Map(), k3 = (i) => Math.round(t[i] * 100) + "," + Math.round(t[i + 1] * 100) + "," + Math.round(t[i + 2] * 20);
  for (let i = 0; i + 8 < t.length; i += 9) {
    const ax = t[i + 3] - t[i], ay = t[i + 4] - t[i + 1], az = t[i + 5] - t[i + 2], bx = t[i + 6] - t[i], by = t[i + 7] - t[i + 1], bz = t[i + 8] - t[i + 2];
    const nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx, l = Math.hypot(nx, ny, nz);
    if (!l || nz / l < 0.2) continue;
    for (let e = 0; e < 3; e++) { const p = i + 3 * e, q = i + 3 * ((e + 1) % 3), a = k3(p), b = k3(q); if (a === b) continue; const key = a < b ? a + "|" + b : b + "|" + a; cnt.set(key, (cnt.get(key) || 0) + 1); }
  }
  const segs = new Map();                             // flat, without repeats
  for (const [key, n] of cnt) { if (n !== 1) continue; const [a, b] = key.split("|").map(s => s.split(",").slice(0, 2).join(",")); if (a === b) continue; segs.set(a < b ? a + "|" + b : b + "|" + a, [a, b]); }
  const adj = new Map(); for (const [a, b] of segs.values()) { (adj.get(a) || adj.set(a, []).get(a)).push(b); (adj.get(b) || adj.set(b, []).get(b)).push(a); }
  const used = new Set(), out = [], P = k => k.split(",").map(v => +v / 100);
  const ek = (a, b) => a < b ? a + "|" + b : b + "|" + a;
  for (const [a0, b0] of segs.values()) {
    if (used.has(ek(a0, b0))) continue;
    used.add(ek(a0, b0)); const line = [a0, b0];
    for (const dir of [1, -1]) for (;;) {             // grow both ways
      const end = dir === 1 ? line[line.length - 1] : line[0], nxt = (adj.get(end) || []).find(c => !used.has(ek(end, c)));
      if (!nxt) break; used.add(ek(end, nxt)); dir === 1 ? line.push(nxt) : line.unshift(nxt);
    }
    const closed = line.length > 3 && line[0] === line[line.length - 1]; if (closed) line.pop();
    out.push({ pts: line.map(P), closed });
  }
  return out;
}
async function csLoadCtx(force) {
  if (CS_WIN) return csCtx;                           // the window gets it from the panel
  if (csCtx && !force) return csCtx;
  if (csCtxBusy) return csCtxBusy;
  csCtxBusy = (async () => {
    const polys = [], n = {}, taken = new Set();
    const put = (kind, pts, closed) => { pts = pts.filter(q => isFinite(q[0]) && isFinite(q[1])); if (!pts.length || (pts.length < 2 && kind !== "gisp")) return;
      polys.push(csBox({ kind, pts, closed })); n[kind] = (n[kind] || 0) + 1; };
    const flat = a => { const o = []; for (let i = 0; i + 1 < a.length; i += 2) o.push([a[i], a[i + 1]]); return o; };
    const show = () => { csCtx = { polys: polys.slice() }; const o = csItem(csOpen); if (o) csPlan(o); csSyncCtx(); };
    const foot = async (paths, kind) => {             // footprints; returns the paths that have none
      const rest = [];
      await pool([...new Set(paths || [])].slice(0, 5000), 8, async p => {
        taken.add(p);
        const f = await ask(Forma.geometry.getFootprint({ path: p }), 8000).catch(() => null);
        const rings = f?.type === "MultiPolygon" ? f.coordinates.flat() : f?.type === "Polygon" ? f.coordinates.length && Array.isArray(f.coordinates[0][0]) ? f.coordinates : [f.coordinates] : f?.type === "LineString" ? [f.coordinates] : [];
        if (!rings.length) { rest.push(p); return; }
        for (const c of rings) { const r = (c || []).map(q => [q[0], q[1]]); if (f.type !== "LineString" && r.length > 2 && Math.hypot(r[0][0] - r[r.length - 1][0], r[0][1] - r[r.length - 1][1]) < 1e-6) r.pop(); put(kind, r, f.type !== "LineString"); }
      });
      return rest;
    };
    const outline = async (paths, kind, cap) => {
      let done = 0; const list = [...new Set(paths)].slice(0, cap);
      await pool(list, TRI_POOL, async p => { const t = await triOf(p); if (t) for (const o of csOutline(t)) put(kind, o.pts, o.closed);
        if (++done % 100 === 0) { status(`Constraint plan: reading ${{ gen: "generic models", other: "other elements" }[kind] || "buildings"} ${done}/${list.length}…`); show(); } });
    };
    const cat = async c => { try { return await ask(Forma.geometry.getPathsByCategory({ category: c }), 15000); } catch { return []; } };
    status("Constraint plan: reading what is in the model…");
    await foot(await cat("site_limit"), "site");
    await foot(await cat("road"), "road");
    await foot(await cat("zone"), "zone");
    try { if (!groupsLoaded) await loadGroups(true); } catch (e) { console.warn("constraint plan groups", e); }
    for (const k of ["opt", "base"]) await outline(await foot(groups[k], k), k, 5000);
    show();
    // landscape items and terrain pads of this panel
    try { for (const it of land.items) { if (!ldVis(it)) continue; const G = ldPlanRaw(it)?.geo; if (!G) continue;
      if (G.Z) put("land", G.Z, true); for (const g of G.greens || []) put("land", g.P, true); for (const q of G.play || []) put("land", q, true); for (const pp of G.paths || []) put("land", pp.P, false); } } catch {}
    try { for (const it of tp.items) { if (it.on === false) continue; put("pad", it.pts, true); for (const f of it.flats || []) put("pad", f.pts, true); } } catch {}
    // generic models (context models, imported meshes)
    try {
      const tree = treeInfo || await readTree(), tagged = await cat("generic");
      const gen = groups.gen.length ? groups.gen : genericPaths(tree, tagged, [...groupsAll.opt, ...groupsAll.base], groups.vegAll);
      await outline(await foot(gen, "gen"), "gen", 5000);
      show();
      // trees: where they stand (the element tree's positions), their size from their triangles when already read
      try { for (const t of await csTrees()) { put("tree", t.c, true); polys[polys.length - 1].circ = t.circ; } } catch (e) { console.warn("constraint plan trees", e); }
      // everything else in the model that has a shape (base layers: water, rail, imported plans, …): footprint, else outline from above.
      // Left out: what is read above, what sits inside it, terrain, the GIS snapping copies and our own constraints.
      if (tree) {
        const skip = new Set([...taken, ...groupsAll.opt, ...groupsAll.base, ...groups.vegAll, ...[...(vegKids?.values?.() || [])].flat(), ...gen, ...cs.items.map(i => i.el).filter(Boolean)]);
        const under = p => { for (let i = p.lastIndexOf("/"); i > 0; i = p.lastIndexOf("/", i - 1)) if (skip.has(p.slice(0, i))) return true; return false; };
        const holds = new Set(); for (const q of skip) for (let i = q.lastIndexOf("/"); i > 0; i = q.lastIndexOf("/", i - 1)) holds.add(q.slice(0, i));
        const other = [...tree].filter(([p, x]) => p !== "root" && x.reps.length && !skip.has(p) && !holds.has(p) && !under(p) && !/terrain|pupa-gis/i.test(x.cat)).map(([p]) => p);
        await outline(await foot(other, "other"), "other", 5000);
      }
    } catch (e) { console.warn("constraint plan generic / other", e); }
    show();
    // GIS: the shapes of the layers that are shown (vector layers), their offsets, points
    try {
      if (!gis.off) {
        const area = await gisArea(), seen = new Set();
        for (const { it } of gisVisible()) for (const k of gisItemKeys(it).filter(isVec)) {
          if (seen.has(k)) continue; seen.add(k);
          let fs = []; try { fs = await gisFeatures(k, area); } catch { continue; }
          const ring = a => { const r = flat(a); if (r.length > 2 && Math.hypot(r[0][0] - r[r.length - 1][0], r[0][1] - r[r.length - 1][1]) < 1e-6) r.pop(); return r; };
          for (const f of fs) { if (f.g === "A") for (const r of f.r) put("gis", ring(r), true); else if (f.g === "L") put("gis", flat(f.p), false); else if (f.g === "P") put("gisp", [[f.p[0], f.p[1]]], false); }
          try { for (const o of await gisOffsets(k, fs, area)) put("gisoff", ring(o.p), true); } catch {}
        }
      }
    } catch (e) { console.warn("constraint plan gis", e); }
    csLog("ctx", n);
    status(`Constraint plan: ${polys.length} shapes from the model.`);
    show();
    return csCtx;
  })().finally(() => { csCtxBusy = null; });
  return csCtxBusy;
}
async function csTrees() {
  const veg = new Set([...(groups.vegAll || []), ...[...(vegKids?.values?.() || [])].flat()]); if (!veg.size) return [];
  const { element, elements } = await ask(Forma.elements.getByPath({ path: "root", recursive: true }), 30000);
  const mul = (A, B) => { const o = new Array(16).fill(0); for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) for (let k = 0; k < 4; k++) o[j * 4 + i] += A[k * 4 + i] * B[j * 4 + k]; return o; };
  const I = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], out = [];
  const walk = (el, p, M, d) => {
    if (!el || d > 12) return;
    if (veg.has(p) && !(el.children || []).some(c => veg.has(p + "/" + c.key))) {
      const t = triCache.get(p); let c = [M[12], M[13]], r = 3;                   // 3 m when its size is not known yet (assumed)
      if (t && t.length >= 9) { let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (let i = 0; i < t.length; i += 3) { x0 = Math.min(x0, t[i]); x1 = Math.max(x1, t[i]); y0 = Math.min(y0, t[i + 1]); y1 = Math.max(y1, t[i + 1]); } c = [(x0 + x1) / 2, (y0 + y1) / 2]; r = Math.max(0.5, (x1 - x0 + y1 - y0) / 4); }
      out.push({ c: csCircle(c, r), circ: [c[0], c[1], r] }); return;
    }
    for (const ch of el.children || []) walk(elements?.[ch.urn], p + "/" + ch.key, ch.transform?.length === 16 ? mul(M, ch.transform) : M, d + 1);
  };
  walk(element, "root", I, 0);
  return out;
}
function csBox(p) { let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (const q of p.pts) { if (q[0] < x0) x0 = q[0]; if (q[0] > x1) x1 = q[0]; if (q[1] < y0) y0 = q[1]; if (q[1] > y1) y1 = q[1]; } p.bb = [x0, y0, x1, y1]; return p; }
// a grid over the model shapes (25 m cells), so snapping looks only near the mouse
const CS_G = 25;
let csIdx = null, csIdxOf = null;
function csIndex() {
  if (!csCtx) return null;
  if (csIdxOf === csCtx) return csIdx;
  const m = new Map(), cell = (i, j) => { const k = i + "," + j; let c = m.get(k); if (!c) m.set(k, c = { pts: [], segs: [] }); return c; };
  for (const p of csCtx.polys) {
    const L = p.pts;
    for (const q of L) cell(Math.floor(q[0] / CS_G), Math.floor(q[1] / CS_G)).pts.push(q);
    for (let i = 0; i < (p.closed ? L.length : L.length - 1); i++) { const a = L[i], b = L[(i + 1) % L.length]; if (a === b) continue;
      const i0 = Math.floor(Math.min(a[0], b[0]) / CS_G), i1 = Math.floor(Math.max(a[0], b[0]) / CS_G), j0 = Math.floor(Math.min(a[1], b[1]) / CS_G), j1 = Math.floor(Math.max(a[1], b[1]) / CS_G);
      if ((i1 - i0 + 1) * (j1 - j0 + 1) > 400) continue;          // very long lines: their corners still snap
      for (let i2 = i0; i2 <= i1; i2++) for (let j2 = j0; j2 <= j1; j2++) cell(i2, j2).segs.push([a, b]); }
  }
  csIdxOf = csCtx; return csIdx = m;
}
// corners and edges to snap to; ex = { w, i } leaves out that corner and its edges, ex = { w } the whole list
function csTargets(it, ex) {
  const pts = [], segs = [];
  const add = (L, closed, skipI) => {
    L.forEach((q, i) => { if (i !== skipI) pts.push(q); });
    for (let i = 0; i < (closed ? L.length : L.length - 1); i++) { const j = (i + 1) % L.length; if (i !== skipI && j !== skipI) segs.push([L[i], L[j]]); }
  };
  for (const o of cs.items) for (const [w, L, closed] of [["b", o.pts, true], ...(o.lines || []).map(l => [l.id, l.pts, false])]) {
    if (o === it && ex && w === ex.w) { if (ex.i == null) continue; add(L, closed, ex.i); } else add(L, closed);
  }
  return { pts, segs, idx: csIndex() };
}
function csSnapTo(T, p, r) {                          // nearest corner within r, else nearest point on an edge within 0.75 r
  let best = null, bd = r;
  const cells = []; if (T.idx) for (let i = Math.floor((p[0] - r) / CS_G); i <= Math.floor((p[0] + r) / CS_G); i++) for (let j = Math.floor((p[1] - r) / CS_G); j <= Math.floor((p[1] + r) / CS_G); j++) { const c = T.idx.get(i + "," + j); if (c) cells.push(c); }
  for (const list of [T.pts, ...cells.map(c => c.pts)]) for (const q of list) { const d = Math.hypot(q[0] - p[0], q[1] - p[1]); if (d < bd) { bd = d; best = q; } }
  if (best) return [[best[0], best[1]], "corner"];
  bd = r * 0.75;
  for (const list of [T.segs, ...cells.map(c => c.segs)]) for (const [a, b] of list) { const [d, , f] = csSegD(p, a, b); if (d < bd) { bd = d; best = f; } }
  return best ? [best, "edge"] : [p, null];
}
function csMid(L) {                                   // the point halfway along a line
  let tot = 0; for (let i = 0; i + 1 < L.length; i++) tot += Math.hypot(L[i + 1][0] - L[i][0], L[i + 1][1] - L[i][1]);
  let h = tot / 2;
  for (let i = 0; i + 1 < L.length; i++) { const l = Math.hypot(L[i + 1][0] - L[i][0], L[i + 1][1] - L[i][1]); if (h <= l || i + 2 === L.length) { const t = l ? Math.min(1, h / l) : 0; return [L[i][0] + (L[i + 1][0] - L[i][0]) * t, L[i][1] + (L[i + 1][1] - L[i][1]) * t]; } h -= l; }
  return L[0];
}
function csMoveList(it, w, d) { const L = csList(it, w); if (!L) return; for (let i = 0; i < L.length; i++) L[i] = [csR(L[i][0] + d[0]), csR(L[i][1] + d[1])]; }

// ---------- editing in the 3D view: a loop of getPoint ----------
let csEd = null, csHandleIds = [];
async function csHandles() {
  for (const id of csHandleIds) { try { await Forma.render.remove({ id }); } catch {} }
  csHandleIds = [];
  const it = csEd && csItem(csEd.id); if (!it) return;
  const m = csBuilt.get(csSig(it)), T = m?.T || (() => csEd.z), s = csEd.r * 0.5, box = [];
  const cube = (x, y, z, h, col) => { const t = [], c = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
    for (let k = 0; k < 4; k++) { const [a1, b1] = c[k], [a2, b2] = c[(k + 1) % 4], A = [x + a1 * h, y + b1 * h], B = [x + a2 * h, y + b2 * h];
      t.push([A[0], A[1], z], [B[0], B[1], z], [B[0], B[1], z + 2 * h], [A[0], A[1], z], [B[0], B[1], z + 2 * h], [A[0], A[1], z + 2 * h]); }
    t.push([x - h, y - h, z + 2 * h], [x + h, y - h, z + 2 * h], [x + h, y + h, z + 2 * h], [x - h, y - h, z + 2 * h], [x + h, y + h, z + 2 * h], [x - h, y + h, z + 2 * h]);
    box.push({ tri: new Float32Array(t.flat()), col }); };
  const lists = [["b", it.pts, CS_COL], ...(it.lines || []).map(l => [l.id, l.pts, CS_SPLIT])];
  for (const [w, L, col] of lists) L.forEach((p, i) => { const sel = csEd.sel && csEd.sel.w === w && csEd.sel.i === i; cube(p[0], p[1], T(p[0], p[1]), sel ? s * 1.6 : s, sel ? "#ff2d55" : col); });
  for (const l of it.lines || []) { const m = csMid(l.pts), sel = csEd.sel?.move && csEd.sel.w === l.id; cube(m[0], m[1], T(m[0], m[1]), s * 1.3, sel ? "#ff2d55" : "#7d3cff"); }   // move handle: whole line
  for (const b of box) { const f = faceGeometry([b.tri]); for (const c of toChunks(f.pos, f.nor, b.col)) csHandleIds.push(await sendMesh(c)); }
}
async function csEdit3D(it) {
  if (csTool || csEd) return;
  csEd = { id: it.id, sel: null, r: 2, z: 0, clicks: [] }; csTool = true; renderCs();
  try {
    status("Constraint: reading corners to snap to…");
    await csLoadCtx();
    try { const c = await Forma.camera.getCurrent(); csEd.r = Math.max(0.6, Math.min(8, 0.015 * Math.hypot(c.position.x - c.target.x, c.position.y - c.target.y, c.position.z - c.target.z))); } catch {}
    try { csEd.z = (await csBuild(it)).z0; } catch {}
    for (;;) {
      await csHandles();
      status(csEd.sel?.move ? "Constraint: click where the middle of the line goes (snaps). Its own handle again or Esc in the 3D view: keep it."
           : csEd.sel ? "Constraint: click the new place (snaps to corners and edges). The same corner again deletes it. Esc in the 3D view: keep it."
                      : "Constraint: click a corner to move it, an edge to add a corner, the purple handle of a split line to move the whole line. Esc in the 3D view stops.");
      let p; try { p = await Forma.designTool.getPoint(); } catch { p = undefined; }
      csEd.clicks.push(p ? [csR(p.x), csR(p.y)] : null); csLog("edit-click", p ? { x: p.x, y: p.y, z: p.z } : null);
      if (!p) { if (csEd.sel) { csEd.sel = null; continue; } break; }
      const q = [p.x, p.y], cur = csItem(csEd.id); if (!cur) break;
      const lists = [["b", cur.pts, true], ...(cur.lines || []).map(l => [l.id, l.pts, false])];
      if (csEd.sel?.move) {
        const L = csList(cur, csEd.sel.w), m = L && csMid(L);
        if (L && Math.hypot(m[0] - q[0], m[1] - q[1]) >= csEd.r) { const [t] = csSnapTo(csTargets(cur, { w: csEd.sel.w }), q, csEd.r); csMoveList(cur, csEd.sel.w, [t[0] - m[0], t[1] - m[1]]); csChanged(cur); }
        csEd.sel = null; continue;
      }
      if (csEd.sel) {
        const { w, i } = csEd.sel, L = csList(cur, w);
        if (L && Math.hypot(L[i][0] - q[0], L[i][1] - q[1]) < csEd.r) { csDeleteCorner(cur, w, i); }
        else { const [t] = csSnapTo(csTargets(cur, { w, i }), q, csEd.r); csMoveCorner(cur, w, i, t); }
        csEd.sel = null; csChanged(cur); continue;
      }
      let hit = null, bd = csEd.r;
      for (const l of cur.lines || []) { const m = csMid(l.pts), d = Math.hypot(m[0] - q[0], m[1] - q[1]); if (d < bd) { bd = d; hit = { w: l.id, move: true }; } }
      for (const [w, L] of lists) L.forEach((c, i) => { const d = Math.hypot(c[0] - q[0], c[1] - q[1]); if (d < bd) { bd = d; hit = { w, i }; } });
      if (hit) { csEd.sel = hit; continue; }
      bd = csEd.r;
      for (const [w, L, closed] of lists) for (let i = 0; i < (closed ? L.length : L.length - 1); i++) { const [d, , f] = csSegD(q, L[i], L[(i + 1) % L.length]); if (d < bd) { bd = d; hit = { w, i, f }; } }
      if (hit) { csInsertCorner(cur, hit.w, hit.i, csSnapTo(csTargets(cur, { w: hit.w }), hit.f, csEd.r)[0]); csEd.sel = { w: hit.w, i: hit.i + 1 }; csChanged(cur); }
    }
  } finally {
    csEd = null; csTool = false;
    await csHandles(); renderCs(); status("Constraint: editing done.");
  }
}

// ---------- the panel ----------
function renderCs() {
  if (!$("cs_list")) return;
  $("cs_count").textContent = cs.items.length ? String(cs.items.length) : "";
  csSync();
  $("cs_new").disabled = $("cs_lim").disabled = csBusyNow();
  $("cs_win").classList.toggle("hidden", CS_WIN);
  $("cs_undo").disabled = CS_WIN ? !csRemote.undo : !csUndo.length;
  const label = { draft: "Draft", changed: "Changed", in: "In Forma" };
  $("cs_list").innerHTML = cs.items.map(it => { const st = csState(it);
    return `<div class="lrow csrow${it.id === csOpen ? " open" : ""}" data-id="${it.id}"><span class="chev">›</span><span class="lname" data-act="open">${csEsc(it.name)}</span>
      <span class="cstag ${st}" title="${st === "in" ? "In the proposal as drawn" : st === "changed" ? "Changed since it was put into Forma" : "Not in Forma yet"}">${label[st]}</span>
      <button class="icon eye${it.on !== false ? " on" : ""}" data-act="eye" title="Show in the 3D view">${it.on !== false ? "●" : "○"}</button>
      <button class="icon${csDel === it.id ? " danger" : ""}" data-act="del" title="${csDel === it.id ? "Click again: delete it (also from Forma)" : "Delete"}">×</button></div>`; }).join("");
  const it = csItem(csOpen), body = $("cs_body");
  body.classList.toggle("hidden", !it);
  if (!it) return;
  const st = csState(it), dis = csBusyNow() ? " disabled" : "", m = csBuilt.get(csSig(it)), edOn = csEdNow();
  const num = (f, v, step, title, extra = "") => `<input type="number" class="num" data-f="${f}"${extra} value="${csR(v)}" step="${step}" min="0" title="${csEsc(title)}">`;
  const parts = it.lines?.length ? (m?.parts || (it.parts || []).filter(p => !p.spare)) : [];
  body.innerHTML = `
    <div class="csplanw"><canvas id="cs_plan" title="Drag a corner to move it; drag a blue line to move it; drag the empty plan to pan; wheel to zoom. Click an edge: setback on / off. Double-click: an edge = new corner, a corner = delete. Click a part to set its height. Snaps to buildings, site limits, roads and constraints (grey)"></canvas>
      <div class="csptools"><button class="icon" data-act="pBig" title="${csBig ? "Smaller plan" : "Bigger plan"}">${csBig ? "⤡" : "⤢"}</button><button class="icon" data-act="pFit" title="Fit the constraint">⌖</button><button class="icon" data-act="pCtx" title="Read the model again: buildings, generic models, trees, site limits, roads, other elements and the GIS layers that are shown">↻</button></div>
      ${csPen ? `<div class="cspen">${csPen.w === "b" ? "Boundary" : "Split line"}: ${csPen.pts.length} · <button class="icon" data-act="penOk" title="Finish (Enter, or double-click)">✓</button><button class="icon" data-act="penNo" title="Cancel (Esc)">×</button></div>` : ""}</div>
    <div class="row inl"><input class="txt" data-f="name" value="${csEsc(it.name)}" title="Name in Forma"><button class="btn${edOn ? " primary" : ""}" data-act="edit3d"${csBusyNow() && !edOn ? " disabled" : ""} title="Move, add and delete corners of the boundary and the split lines by clicking in the 3D view; snaps to site limits, buildings and other constraints. Esc in the 3D view stops">${edOn ? "Editing…" : "Edit in 3D"}</button><button class="btn" data-act="redraw"${dis} title="Draw the boundary again in the 3D view (setback edges are reset)">Redraw</button><button class="icon" data-act="pBnd"${dis} title="Draw the boundary again in the plan, with snapping (setback edges are reset)">✎</button></div>
    <div class="row inl"><span class="lbl">Edges</span><div class="chips"><button data-act="allOn" title="Setback on every edge">All setback</button><button data-act="allOff" title="No setback on any edge">None</button></div></div>
    ${parts.length ? parts.map((p, i) => `<div class="row inl cspart${i === csPart ? " sel" : ""}" data-p="${i}"><span class="lbl"><i class="zdot" style="background:${CS_PCOLS[i % CS_PCOLS.length]}"></i>Part ${i + 1}</span><span class="inline">${num("pH", p.H, 0.5, "Height of this part in metres above the ground (follows the terrain)", ` data-p="${i}"`)}<span class="unit">m</span></span></div>`).join("")
      : `<div class="row inl"><span class="lbl">Height</span><span class="inline">${num("H", it.H, 0.5, "Height in metres above the ground (follows the terrain)")}<span class="unit">m</span></span></div>`}
    ${(it.lines || []).map((l, i) => `<div class="row inl csline" data-l="${l.id}"><span class="lbl"><i class="zdot" style="background:${CS_SPLIT}"></i>Split line ${i + 1}</span><span class="inline"><button class="icon" data-act="lRedraw" title="Draw this line again in the 3D view"${dis}>↻</button><button class="icon" data-act="pLine" title="Draw this line again in the plan, with snapping"${dis}>✎</button><button class="icon" data-act="lDel" title="Delete this line">×</button></span></div>`).join("")}
    <div class="row inl"><span class="lbl"></span><button class="btn" data-act="lAdd"${dis} title="Draw a line on the ground in the 3D view that splits the site into parts with their own heights; it may stop up to 0.5 m short of the boundary">+ Split line</button><button class="btn" data-act="pNew"${dis} title="Draw a split line in the plan, with snapping">✎ In plan</button></div>
    <div class="row disclosure" data-act="rules"><span class="lbl">Rules</span><span class="chev${csRules ? " open" : ""}">›</span></div>
    <div class="${csRules ? "" : "hidden"}">
      <div class="row inl"><span class="lbl">Setback</span><span class="inline">${num("off", it.off, 0.5, "Distance from the boundary to the wall")}<span class="unit">m</span></span></div>
      <div class="row inl"><span class="lbl">Wall</span><span class="inline">${num("wall", it.wall, 0.5, "Height of the wall above the ground on the setback line")}<span class="unit">m</span></span></div>
      <div class="row inl"><span class="lbl">Slope</span><span class="inline">${num("k", it.k, 0.1, "Metres up for each metre inwards (2 = 1:2)")}<span class="unit">m / m</span></span></div>
      ${parts.length ? `<div class="row inl"><span class="lbl">New parts</span><span class="inline">${num("H", it.H, 0.5, "Height given to a part when a split line makes a new one")}<span class="unit">m</span></span></div>` : ""}
    </div>
    <div class="row inl"><span class="lbl csinfo" title="Ground: lowest point on the setback line. Top: highest point of the solid">${m ? `Ground ${csR(m.z0)} · top ${csR(m.top)}` : ""}</span>
      <button class="btn primary" data-act="push"${dis || (st === "in" ? " disabled" : "")} title="${st === "draft" ? "Put it into the proposal, in the constraints" : "Replace the one in Forma"}">${st === "draft" ? "Add to Forma" : st === "changed" ? "Replace in Forma" : "In Forma"}</button></div>`;
  csPlan(it);
  if (!csCtx && !csCtxBusy) csLoadCtx().then(() => { const o = csItem(csOpen); if (o) csPlan(o); }).catch(() => {});
}
let csHover = null, csDrag = null, csBig = false, csPen = null, csMark = null;
const csViews = new Map();                            // item id -> { cx, cy, k } (plan view)
function csFitView(it, W, H) {
  const all = [...it.pts, ...(it.lines || []).flatMap(l => l.pts)], xs = all.map(p => p[0]), ys = all.map(p => p[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys), pad = 18, top = 40;   // the buttons sit at the top
  const k = Math.min((W - 2 * pad) / Math.max(x1 - x0, 1), (H - pad - top) / Math.max(y1 - y0, 1));
  return { cx: (x0 + x1) / 2, cy: (y0 + y1) / 2 + (top - pad) / 2 / k, k };
}
function csPlanGeo(it) {
  const c = $("cs_plan"); if (!c) return null;
  const W = c.clientWidth || 400, Hh = CS_WIN ? Math.max(420, Math.round(innerHeight * 0.55)) : csBig ? 440 : 220;
  let v = csViews.get(it.id); if (!v) csViews.set(it.id, v = csFitView(it, W, Hh));
  return { c, W, H: Hh, k: v.k, v, S: p => [W / 2 + (p[0] - v.cx) * v.k, Hh / 2 - (p[1] - v.cy) * v.k], W2: q => [v.cx + (q[0] - W / 2) / v.k, v.cy - (q[1] - Hh / 2) / v.k] };
}
function csPlan(it) {
  const g = csPlanGeo(it); if (!g) return;
  const { c, W, H: Hh, S } = g, dpr = window.devicePixelRatio || 1;
  c.width = W * dpr; c.height = Hh * dpr; c.style.height = Hh + "px";
  const x = c.getContext("2d"); x.setTransform(dpr, 0, 0, dpr, 0, 0); x.clearRect(0, 0, W, Hh);
  const path = (pts, closed = true) => { x.beginPath(); pts.forEach((p, i) => { const q = S(p); i ? x.lineTo(q[0], q[1]) : x.moveTo(q[0], q[1]); }); if (closed) x.closePath(); };
  // what is around: buildings, site limits, roads, other constraints
  const V0 = g.W2([0, Hh]), V1 = g.W2([W, 0]), many = (csCtx?.polys.length || 0) > 4000;
  const vis = p => { const b = p.bb || csBox(p).bb; if (b[2] < V0[0] || b[0] > V1[0] || b[3] < V0[1] || b[1] > V1[1]) return false;
    return !(many && p.pts.length > 1 && (b[2] - b[0]) * g.k < 1.5 && (b[3] - b[1]) * g.k < 1.5); };     // too small to see among many
  const sty = { zone: [null, "#c7b8e8", [2, 3]], gis: [null, "rgba(88,86,214,.55)", []], gisoff: [null, "rgba(175,82,222,.7)", [4, 3]], gisp: [null, "#5856d6", []], other: ["rgba(142,142,147,.12)", "#a1a1a6", []], road: [null, "#aeaeb2", []], land: ["rgba(52,199,89,.10)", "#9fd8a9", []], pad: [null, "#c49a6c", [3, 2]],
    gen: ["rgba(199,199,204,.45)", "#b4b4b9", []], tree: ["rgba(52,160,89,.18)", "#7cc28e", []], base: ["#e5e5ea", "#aeaeb2", []], opt: ["#d1d1d6", "#8e8e93", []], site: [null, "#2fb36d", [5, 3]] };
  const byKind = {}; for (const p of csCtx?.polys || []) (byKind[p.kind] ||= []).push(p);
  for (const kind of ["zone", "gis", "gisoff", "gisp", "road", "land", "pad", "other", "gen", "tree", "base", "opt", "site"]) for (const p of byKind[kind] || []) {
    if (!vis(p)) continue;
    if (p.pts.length === 1) { const q = S(p.pts[0]); x.fillStyle = sty[kind][1]; x.fillRect(q[0] - 1.5, q[1] - 1.5, 3, 3); continue; }
    const [f, st, dash] = sty[kind]; path(p.pts, p.closed);
    if (f && p.closed) { x.fillStyle = f; x.fill(); }
    x.strokeStyle = st; x.lineWidth = 1; x.setLineDash(dash); x.stroke(); x.setLineDash([]);
  }
  for (const o of cs.items) if (o !== it) { path(o.pts); x.strokeStyle = "rgba(255,122,26,.45)"; x.lineWidth = 1.5; x.stroke(); for (const l of o.lines || []) { path(l.pts, false); x.strokeStyle = "rgba(47,111,255,.45)"; x.stroke(); } }
  const m = csBuilt.get(csSig(it));
  if (m && it.lines?.length) m.parts.forEach((p, i) => { const col = CS_PCOLS[i % CS_PCOLS.length]; x.beginPath();
    for (const r of p.rings) r.forEach((q, j) => { const s = S(q); j ? x.lineTo(s[0], s[1]) : x.moveTo(s[0], s[1]); });
    x.fillStyle = col + (i === csPart ? "55" : "26"); x.fill("evenodd");
    const s = S(p.label ||= csInside(p.rings.map(r => r))); x.fillStyle = col; x.font = "600 11px -apple-system, system-ui, sans-serif"; x.textAlign = "center"; x.fillText(csR(p.H) + " m", s[0], s[1] + 4); });
  else { path(it.pts); x.fillStyle = "rgba(255,122,26,.07)"; x.fill(); }
  try { const { F } = csFootprint(it); path(F); x.strokeStyle = "rgba(255,122,26,.8)"; x.lineWidth = 1; x.setLineDash([3, 3]); x.stroke(); x.setLineDash([]); } catch {}
  const n = it.pts.length, hv = csHover;
  for (let i = 0; i < n; i++) {
    const a = S(it.pts[i]), b = S(it.pts[(i + 1) % n]);
    x.beginPath(); x.moveTo(a[0], a[1]); x.lineTo(b[0], b[1]);
    x.strokeStyle = it.free[i] ? "#8e8e93" : CS_COL; x.lineWidth = hv?.t === "e" && hv.w === "b" && hv.i === i ? 5 : it.free[i] ? 2 : 3; x.stroke();
  }
  for (const l of it.lines || []) { path(l.pts, false); x.strokeStyle = CS_SPLIT; x.lineWidth = hv?.t === "e" && hv.w === l.id || csDrag?.line && csDrag.w === l.id ? 4 : 2; x.stroke(); }
  const dot = (p, col, big) => { const q = S(p); x.beginPath(); x.arc(q[0], q[1], big ? 5 : 3, 0, 7); x.fillStyle = col; x.fill(); if (big) { x.strokeStyle = "#fff"; x.lineWidth = 1.5; x.stroke(); } };
  it.pts.forEach((p, i) => dot(p, "#1c1c1e", hv?.t === "c" && hv.w === "b" && hv.i === i));
  for (const l of it.lines || []) l.pts.forEach((p, i) => dot(p, CS_SPLIT, hv?.t === "c" && hv.w === l.id && hv.i === i));
  // drawing in the plan
  if (csPen) {
    const pts = csPen.hover ? [...csPen.pts, csPen.hover] : csPen.pts;
    if (pts.length > 1) { path(pts, false); x.strokeStyle = csPen.w === "b" ? CS_COL : CS_SPLIT; x.lineWidth = 2; x.setLineDash([6, 3]); x.stroke(); x.setLineDash([]); }
    csPen.pts.forEach(p => dot(p, csPen.w === "b" ? CS_COL : CS_SPLIT, false));
  }
  if (csMark) { const q = S(csMark[0]); x.strokeStyle = "#ff2d55"; x.lineWidth = 1.5; x.beginPath();
    if (csMark[1] === "corner") x.rect(q[0] - 5, q[1] - 5, 10, 10); else { x.moveTo(q[0] - 5, q[1] - 5); x.lineTo(q[0] + 5, q[1] + 5); x.moveTo(q[0] + 5, q[1] - 5); x.lineTo(q[0] - 5, q[1] + 5); }
    x.stroke(); }
}
function csHit(it, ev) {                              // what is under the mouse in the plan: corner, edge or part
  const g = csPlanGeo(it); if (!g) return null;
  const r = g.c.getBoundingClientRect(), mp = [ev.clientX - r.left, ev.clientY - r.top];
  const lists = [["b", it.pts, true], ...(it.lines || []).map(l => [l.id, l.pts, false])];
  let best = null, bd = 7;
  for (const [w, L] of lists) L.forEach((p, i) => { const q = g.S(p), d = Math.hypot(q[0] - mp[0], q[1] - mp[1]); if (d < bd) { bd = d; best = { t: "c", w, i }; } });
  if (best) return best;
  bd = 7;
  for (const [w, L, closed] of lists) for (let i = 0; i < (closed ? L.length : L.length - 1); i++) { const [d] = csSegD(mp, g.S(L[i]), g.S(L[(i + 1) % L.length])); if (d < bd) { bd = d; best = { t: "e", w, i, at: g.W2(mp) }; } }
  if (best) return best;
  const m = csBuilt.get(csSig(it)), wp = g.W2(mp);
  if (m && it.lines?.length) { const k = m.parts.findIndex(p => csIn(p.rings, wp[0], wp[1])); if (k >= 0) return { t: "p", i: k }; }
  return null;
}
function csPenStart(it, w) { csPen = { id: it.id, w, pts: [], hover: null }; csMark = null; renderCs();
  status("Plan: click the points (they snap). Double-click or Enter ends, Backspace takes the last back, Esc cancels."); }
function csPenEnd(ok) {
  const pen = csPen; csPen = null; csMark = null;
  if (CS_WIN && csWinPending && !ok) { const d = csWinPending; csWinPending = null; csUse(d); } const it = pen && csItem(pen.id);
  if (ok && it) {
    if (pen.w === "b") { const pts = csClean(pen.pts); if (pts.length > 2) { it.pts = pts; it.free = pts.map(() => false); csChanged(it); status("Plan: boundary drawn."); return; } }
    else { const pts = csDedup(pen.pts); if (pts.length > 1) { const l = pen.w === "new" ? null : (it.lines || []).find(q => q.id === pen.w);
      if (l) l.pts = pts; else (it.lines ||= []).push({ id: csUid(), pts }); csChanged(it); status("Plan: split line drawn."); return; } }
  }
  status(ok ? "Plan: too few points, nothing drawn." : "Plan: cancelled."); renderCs();
}
function csChanged(it) { csUndoMark(); csSave(); renderCs(); csSchedule(); }
function csWire() {
  $("cs_new").onclick = async () => { if (CS_WIN) { csCmd({ t: "act", act: "new" }); return; } const pts = await csDraw("polygon"); if (pts) csNew(pts); };
  $("cs_lim").onclick = () => { if (CS_WIN) { csCmd({ t: "act", act: "lim" }); return; } csFromSiteLimit(); };
  $("cs_win").onclick = () => csOpenWindow();
  $("cs_undo").onclick = () => csUndoLast();
  window.addEventListener("keydown", e => {
    if ((e.metaKey || e.ctrlKey) && !e.shiftKey && e.key.toLowerCase() === "z" && !/^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName) && !$("cs_sec")?.closest(".hidden") && (CS_WIN || !$("page-tools")?.classList.contains("hidden"))) { e.preventDefault(); csUndoLast(); }
  });
  $("cs_list").onclick = e => {
    const row = e.target.closest(".csrow"); if (!row) return;
    const it = csItem(row.dataset.id), act = e.target.closest("[data-act]")?.dataset.act;
    if (act === "eye") { it.on = it.on === false; csDel = null; csChanged(it); return; }
    if (act === "del") { if (csDel === it.id) { csDel = null; if (CS_WIN) csCmd({ t: "act", act: "del", id: it.id }); else csRemove(it); } else { csDel = it.id; renderCs(); } return; }
    csDel = null; csPart = -1; csOpen = csOpen === it.id ? null : it.id; renderCs();
  };
  const body = $("cs_body");
  body.onclick = async e => {
    const it = csItem(csOpen); if (!it || e.target.id === "cs_plan") return;
    const el = e.target.closest("[data-act]"), act = el?.dataset.act; if (!act || el.disabled) return;
    const lid = e.target.closest(".csline")?.dataset.l, line = (it.lines || []).find(q => q.id === lid);
    if (CS_WIN && ["edit3d", "redraw", "lAdd", "lRedraw", "push", "pCtx"].includes(act)) { csCmd({ t: "act", act, id: it.id, lid }); if (act === "pCtx") status("Constraint plan: the panel reads the model again…"); return; }
    if (act === "allOn" || act === "allOff") { it.free = it.pts.map(() => act === "allOff"); csChanged(it); }
    else if (act === "rules") { csRules = !csRules; renderCs(); }
    else if (act === "edit3d") { if (!csEd) csEdit3D(it); else status("Constraint: press Esc in the 3D view to stop editing."); }
    else if (act === "redraw") { const pts = await csDraw("polygon"); if (pts) { it.pts = pts; it.free = pts.map(() => false); csChanged(it); } }
    else if (act === "lAdd") { const pts = await csDraw("line"); if (pts) { (it.lines ||= []).push({ id: csUid(), pts }); csChanged(it); } }
    else if (act === "lRedraw" && line) { const pts = await csDraw("line"); if (pts) { line.pts = pts; csChanged(it); } }
    else if (act === "lDel" && line) { it.lines = it.lines.filter(q => q !== line); csChanged(it); }
    else if (act === "push") csPush(it);
    else if (act === "pBig") { csBig = !csBig; const v = csViews.get(it.id); renderCs(); if (v) { const g = csPlanGeo(it); csPlan(it); } }
    else if (act === "pFit") { csViews.delete(it.id); renderCs(); }
    else if (act === "pCtx") { status("Constraint: reading buildings, site limits and roads…"); await csLoadCtx(true); status(`Constraint: ${csCtx.polys.length} shapes to snap to.`); renderCs(); }
    else if (act === "pBnd") csPenStart(it, "b");
    else if (act === "pNew") csPenStart(it, "new");
    else if (act === "pLine" && line) csPenStart(it, line.id);
    else if (act === "penOk") csPenEnd(true);
    else if (act === "penNo") csPenEnd(false);
  };
  body.onchange = e => {
    const it = csItem(csOpen), f = e.target.dataset?.f; if (!it || !f) return;
    if (f === "name") { it.name = e.target.value.trim() || it.name; csChanged(it); return; }
    const v = parseFloat(String(e.target.value).replace(",", ".")); if (!isFinite(v) || v < 0) { renderCs(); return; }
    if (f === "pH") { const m = csBuilt.get(csSig(it)), seed = (m?.parts || it.parts || [])[+e.target.dataset.p]?.seed, p = (it.parts || []).find(q => q.seed && seed && q.seed[0] === seed[0] && q.seed[1] === seed[1]); if (p) p.H = v; }
    else if (f === "k") it.k = Math.max(0.05, v); else it[f] = v;
    csChanged(it);
  };
  // the plan: drag corners or lines (snapping), pan, zoom, click edges (setback), double-click (add / delete a corner), click a part, draw
  const mouseW = (it, e) => { const g = csPlanGeo(it), r = g.c.getBoundingClientRect(); return [g, g.W2([e.clientX - r.left, e.clientY - r.top])]; };
  body.onmousedown = e => {
    const it = csItem(csOpen); if (!it || e.target.id !== "cs_plan" || csEd || e.button !== 0) return;
    e.preventDefault();
    const h = csPen ? null : csHit(it, e), [, wp] = mouseW(it, e);
    csDrag = { h, x: e.clientX, y: e.clientY, lx: e.clientX, ly: e.clientY, moved: false };
    if (h?.t === "e" && h.w !== "b") Object.assign(csDrag, { line: true, w: h.w, start: wp, orig: csList(it, h.w).map(q => q.slice()) });
  };
  window.addEventListener("mousemove", e => {
    const it = csItem(csOpen); if (!it || !$("cs_plan")) return;
    const d = csDrag;
    if (d) {
      if (!d.moved && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 3) return;
      d.moved = true; const [g, wp] = mouseW(it, e), r = 8 / g.k;
      if (d.h?.t === "c") {                           // a corner, snapped
        const [t, kind] = csSnapTo(csTargets(it, { w: d.h.w, i: d.h.i }), wp, r); csMark = kind ? [t, kind] : null;
        csList(it, d.h.w)[d.h.i] = [csR(t[0]), csR(t[1])]; csPlan(it); return;
      }
      if (d.line) {                                   // a whole split line; the corner that comes nearest to something snaps
        let dx = wp[0] - d.start[0], dy = wp[1] - d.start[1], best = null, bd = Infinity; const T = csTargets(it, { w: d.w });
        for (const q of d.orig) { const c = [q[0] + dx, q[1] + dy], [t, kind] = csSnapTo(T, c, r); if (kind) { const dd = Math.hypot(t[0] - c[0], t[1] - c[1]); if (dd < bd) { bd = dd; best = [t[0] - c[0], t[1] - c[1], t, kind]; } } }
        if (best) { dx += best[0]; dy += best[1]; csMark = [best[2], best[3]]; } else csMark = null;
        const L = csList(it, d.w); d.orig.forEach((q, i) => { L[i] = [csR(q[0] + dx), csR(q[1] + dy)]; }); csPlan(it); return;
      }
      g.v.cx -= (e.clientX - d.lx) / g.k; g.v.cy += (e.clientY - d.ly) / g.k; d.lx = e.clientX; d.ly = e.clientY; csPlan(it); return;   // pan
    }
    if (e.target.id !== "cs_plan") return;
    if (csPen) { const [g, wp] = mouseW(it, e), [t, kind] = csSnapTo(csTargets(it, csPen.w === "b" ? { w: "b" } : { w: csPen.w }), wp, 8 / g.k); csPen.hover = t; csMark = kind ? [t, kind] : null; csPlan(it); return; }
    const h = csHit(it, e); if (JSON.stringify(h) !== JSON.stringify(csHover)) { csHover = h; csPlan(it); e.target.style.cursor = h?.t === "c" || h?.t === "e" && h.w !== "b" ? "move" : h ? "pointer" : "grab"; }
  });
  window.addEventListener("mouseup", e => {
    const d = csDrag; csDrag = null; const it = csItem(csOpen); if (!d || !it) return;
    if (d.moved) { csMark = null; if (d.h?.t === "c" || d.line) { if (d.h?.w === "b") csOrient(it); csChanged(it); } else csPlan(it); return; }
    if (e.target.id !== "cs_plan" || e.detail > 1) return;
    if (csPen) { if (csPen.hover) { csPen.pts.push([csR(csPen.hover[0]), csR(csPen.hover[1])]); renderCs(); } return; }
    if (d.h?.t === "e" && d.h.w === "b") { it.free[d.h.i] = !it.free[d.h.i]; csChanged(it); }
    else if (d.h?.t === "p") { csPart = csPart === d.h.i ? -1 : d.h.i; renderCs(); const inp = document.querySelector(`#cs_body input[data-f=pH][data-p="${csPart}"]`); inp?.focus(); inp?.select(); }
  });
  body.addEventListener("wheel", e => {
    const it = csItem(csOpen); if (!it || e.target.id !== "cs_plan") return;
    e.preventDefault();
    const [g, wp] = mouseW(it, e), f = Math.exp(-e.deltaY * 0.0015), k = Math.max(0.05, Math.min(200, g.v.k * f));
    g.v.cx = wp[0] - (wp[0] - g.v.cx) * g.v.k / k; g.v.cy = wp[1] - (wp[1] - g.v.cy) * g.v.k / k; g.v.k = k; csPlan(it);
  }, { passive: false });
  window.addEventListener("keydown", e => {
    if (!csPen || /^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName)) return;
    if (e.key === "Enter") { e.preventDefault(); csPenEnd(true); }
    else if (e.key === "Escape") { e.preventDefault(); csPenEnd(false); }
    else if (e.key === "Backspace") { e.preventDefault(); csPen.pts.pop(); renderCs(); }
  });
  body.ondblclick = e => {
    const it = csItem(csOpen); if (!it || e.target.id !== "cs_plan" || csEd) return;
    if (csPen) { csPenEnd(true); return; }
    const h = csHit(it, e); if (!h) return;
    if (h.t === "c") { if (csDeleteCorner(it, h.w, h.i)) csChanged(it); }
    else if (h.t === "e") { if (h.w === "b") it.free[h.i] = !it.free[h.i];   // the first click of the double-click toggled the setback: undone
      csInsertCorner(it, h.w, h.i, h.at); csChanged(it); }
  };
  body.onmouseleave = () => { if ((csHover || csPen?.hover) && !csDrag) { csHover = null; if (csPen) csPen.hover = null; csMark = null; const it = csItem(csOpen); if (it) csPlan(it); } };
}
// ---------- the window, and the panel's side of it ----------
async function csOpenWindow() {
  if (typeof Forma.openFloatingPanel !== "function") { status("Constraint: this Forma cannot open a window for extensions."); return; }
  try {
    const u = new URL(location.href); u.search = "?view=constraint";
    await Forma.openFloatingPanel({ embeddedViewId: "pupa-constraint", url: u.toString(), title: "PUPA constraint", preferredSize: { width: 520, height: 900 }, placement: { type: "right" } });
    csWinAlive = Date.now(); csSync(); csSyncCtx();
  } catch (e) { console.warn("constraint window", e); status("Constraint: the window did not open: " + (e?.message || e)); }
}
async function csHandleCmd(c) {                        // the panel: what the window asks for
  if (!c?.t || c.project !== Forma.getProjectId()) return;
  if (c.t === "hello" || c.t === "alive") { const first = c.t === "hello" || Date.now() - csWinAlive > 10000; csWinAlive = Date.now(); if (first) { csSyncCtx(); csLoadCtx().then(csSyncCtx).catch(() => {}); } csSync(); return; }
  csWinAlive = Date.now();
  if (c.t === "state") { if (JSON.stringify(c.cs) !== csSnapNow()) csUndoMark(); csUse(c.cs); if (csOpen && !csItem(csOpen)) csOpen = null; csSave(); renderCs(); csSchedule(); return; }
  if (c.t !== "act") return;
  const it = csItem(c.id), line = it && (it.lines || []).find(q => q.id === c.lid);
  if (c.act === "new") { const pts = await csDraw("polygon"); if (pts) csNew(pts); }
  else if (c.act === "lim") csFromSiteLimit();
  else if (c.act === "del" && it) csRemove(it);
  else if (c.act === "edit3d" && it) { if (!csEd) csEdit3D(it); }
  else if (c.act === "redraw" && it) { const pts = await csDraw("polygon"); if (pts) { it.pts = pts; it.free = pts.map(() => false); csChanged(it); } }
  else if (c.act === "lAdd" && it) { const pts = await csDraw("line"); if (pts) { (it.lines ||= []).push({ id: csUid(), pts }); csChanged(it); } }
  else if (c.act === "lRedraw" && line) { const pts = await csDraw("line"); if (pts) { line.pts = pts; csChanged(it); } }
  else if (c.act === "push" && it) csPush(it);
  else if (c.act === "pCtx") { await csLoadCtx(true); csSyncCtx(); }
  else if (c.act === "undo") csUndoLast();
  csSync();
}
function csWinApply(d) {                               // the window: what the panel sent
  if (!d || d.project !== Forma.getProjectId()) return;
  csRemote = { busy: !!d.busy, ed: !!d.ed, undo: d.undo || 0 };
  if (d.status) $("status").textContent = d.status;
  for (const b of Object.values(d.built || {})) csBuilt.set(b.sig, b);
  if (JSON.stringify(d.cs) !== JSON.stringify(csPlain())) {
    if (document.activeElement?.closest?.("#cs_body input") || csDrag || csPen) csWinPending = d.cs; else csUse(d.cs);
  }
  if (csOpen && !csItem(csOpen)) csOpen = null;
  if (!csOpen && cs.items.length) csOpen = cs.items[cs.items.length - 1].id;
  if (document.activeElement?.closest?.("#cs_body input") || csDrag) { const o = csItem(csOpen); if (o) csPlan(o); } else renderCs();
}
let csWinV = 0;
function csWinCtxUse(d) { if (!d || d.project !== Forma.getProjectId() || (d.v && d.v <= csWinV && csCtx)) return; csWinV = d.v || 0; csCtx = csCtxFrom(d); const o = csItem(csOpen); if (o) csPlan(o); }
function csWinCtx() { try { csWinCtxUse(JSON.parse(localStorage.getItem(CS_CTXK) || "null")); } catch {} }
function csWinMain() {
  document.documentElement.classList.add("cswin");
  const sec = $("cs_sec"); document.body.prepend(sec); sec.prepend($("status"));
  csBig = true;
  window.addEventListener("storage", e => {
    if (e.key === CS_DATAK && e.newValue) { try { csWinApply(JSON.parse(e.newValue)); } catch (err) { console.warn("constraint window", err); } }
    if (e.key === CS_CTXK) csWinCtx();
  });
  document.addEventListener("focusout", () => setTimeout(() => { if (csWinPending && !document.activeElement?.closest?.("#cs_body input") && !csDrag && !csPen) { const d = csWinPending; csWinPending = null; csUse(d); renderCs(); } }, 50));
  try { const d = JSON.parse(localStorage.getItem(CS_DATAK) || "null"); if (d) csWinApply(d); } catch {}
  csWinCtx();
  if (csBC) csBC.onmessage = e => { if (e.data?.t === "ctx") { const d = e.data; if (d.project === Forma.getProjectId() && (!csCtx || d.v >= csWinV)) { csWinV = d.v; csCtx = csCtxFrom(d); const o = csItem(csOpen); if (o) csPlan(o); } } };
  renderCs();
  csCmd({ t: "hello" }); setInterval(() => csCmd({ t: "alive" }), 3000);
}
async function csInit() {
  if (PLAN_VIEW || /[?&]view=(gisinfo|sitemetrics)/.test(location.search) || !$("cs_list")) return;
  if (CS_WIN) { csWire(); csWinMain(); if (CS_DEV) window.__cs = { get cs() { return cs; }, csBuilt, csPlanGeo, csSig, get pen() { return csPen; }, get ctx() { return csCtx; } }; return; }
  window.addEventListener("storage", e => { if (e.key === CS_CMDK && e.newValue) { try { csHandleCmd(JSON.parse(e.newValue)); } catch (err) { console.warn("constraint window", err); } } });
  csWire();
  beforeSwitch.push(csSaveNow);
  await csLoad();
  csLast = csSnapNow();
  renderCs(); csSchedule();
  if (CS_DEV) window.__cs = { get cs() { return cs; }, csBuild, csFootprint, csDrawn, csSig, csState, csZc, csBuilt, csPlanGeo, csChanged, csLoadCtx, csViews, csUndo, get ed() { return csEd; }, get pen() { return csPen; }, get ctx() { return csCtx; } };
}


// ---------- Site metrics (Metrics page: "Site metrics", in its own window) ----------
// Key figures per chosen site limit: bendras plotas, užstatymo tankis, intensyvumas, želdynai, the part above the background
// height, apartments, commercial and circulation area, facade area, buildings. Several site limits can be chosen, also
// overlapping ones: each is counted on its own, plus a column for all chosen together (their union, nothing counted twice).
// The panel computes (it holds the model, floor plans and landscape); the window (Forma.openFloatingPanel, this page with
// ?view=sitemetrics) only shows and sends choices back. They talk through localStorage (pupa-sm-data, pupa-sm-cmd), as the
// GIS info window does (seen working in real Forma 11 Dec). Without a floating window the same view is drawn in the Metrics page.
// What is counted:
//  - buildings = proposal buildings (groups.opt). Floor areas from Forma's floor plans (units and their functions, the reading of
//    colour by function), else from Forma's gross floor area polygons; a floor partly inside a site counts with the part inside.
//  - built area = the buildings seen from above (union of their up-facing faces), cut by the site.
//  - above ground = floors not lower than 1.5 m below the terrain at the building's centre (the Landscape ground-floor rule).
//  - above the background height = where the building's top is more than H above that terrain point.
//  - green = PUPA Landscape items (courtyard greens minus paths, terraces and buildings; plaza greens; street planting strips).
//  - apartments = floor-plan units with a function counted as "apartments", each in the site holding most of its area.

// ===== the window (runs early, before the consts below exist: functions only) =====
function smIsWin() { return new URLSearchParams(location.search).get("view") === "sitemetrics"; }
function smCmdWin(c) { try { localStorage.setItem(lKey("pupa-sm-cmd"), JSON.stringify({ ...c, n: Date.now() + "-" + Math.random() })); } catch {} }
function smWindowMain() {
  document.documentElement.classList.add("smwin");
  const box = document.getElementById("sm_win");
  const draw = () => { let d = null; try { d = JSON.parse(localStorage.getItem(lKey("pupa-sm-data")) || "null"); } catch {} smRenderView(box, d, smCmdWin); };
  window.addEventListener("storage", e => { if (e.key === lKey("pupa-sm-data")) draw(); });
  draw(); smCmdWin({ t: "hello" });
  setInterval(() => smCmdWin({ t: "alive" }), 3000);
}
function smFmt(v, k) {
  if (v == null || (typeof v === "number" && !isFinite(v))) return "–";
  if (k === "pc") return (100 * v).toFixed(1).replace(".", ",") + " %";
  if (k === "x") return v.toFixed(2).replace(".", ",");
  if (k === "n") return String(Math.round(v));
  return Math.round(v).toLocaleString("lt-LT") + " m²";
}
function smRows() {
  // [label, value(col), unit, sub(col) or null, tooltip]
  return [
    ["Sklypo plotas", c => c.site, "m2", null, "Sklypo ribos (site limit) plotas. Keli persidengiantys sklypai: stulpelis „Visi kartu“ skaičiuoja jų sujungtą plotą."],
    ["Bendras plotas", c => c.gfa, "m2", c => c.gfaUnder > 0.5 ? "iš jo požeminis " + smFmt(c.gfaUnder) : null, "Pasiūlymo pastatų visų aukštų plotas sklypo ribose (Forma aukštų planai). Aukštas, iš dalies už ribos, skaičiuojamas tik ta dalimi, kuri sklype."],
    ["Užstatymo tankis", c => c.site ? c.built / c.site : null, "pc", c => "užstatyta " + smFmt(c.built), "Užstatytas plotas / sklypo plotas. Užstatytas plotas = pastatai, matomi iš viršaus (horizontali projekcija), sklypo ribose."],
    ["Intensyvumas", c => c.site ? c.gfaAbove / c.site : null, "x", c => "antžeminis plotas " + smFmt(c.gfaAbove), "Antžeminių aukštų plotas / sklypo plotas. Antžeminis = aukštas ne žemiau kaip 1,5 m po reljefu pastato centre. Patikrinkite, ar jūsų reglamentas taip skaičiuoja."],
    ["Želdynų plotas", c => c.green, "m2", c => c.site ? smFmt(c.green / c.site, "pc") + " sklypo" : null, "PUPA Landscape želdynai sklypo ribose: kiemų žalios zonos be takų, terasų ir pastatų, aikščių žalios dalys, gatvių želdinių juostos. Kas įskaičiuojama – skiltyje „Želdynai“."],
    ["Intensyviai naudojamų želdynų plotas", c => c.greenInt, "m2", c => (c.site ? smFmt(c.greenInt / c.site, "pc") + " sklypo" : "") + (c.green ? " · " + smFmt(c.greenInt / c.green, "pc") + " želdynų" : ""), "Želdynai, kurių tipai pažymėti „intensyvūs“ skiltyje „Želdynai“."],
    ["Virš foninio aukščio esančių pastatų plotas", c => c.aboveH, "m2", c => c.aboveH == null ? null : c.built ? smFmt(c.aboveH / c.built, "pc") + " užstatyto ploto" + (c.aboveH / c.built > 0.2 + 1e-9 ? " – viršija 20 %" : " – neviršija 20 %") : null, "Užstatyto ploto dalis, kur pastatas aukštesnis už foninį aukštį (nuo reljefo pastato centre). Turi neviršyti 20 % užstatyto ploto."],
    ["Butų skaičius", c => c.units, "n", c => c.unitsNote || null, "Aukštų planų vienetai (units), kurių funkcija priskirta „Butai“. Butas skaičiuojamas tame sklype, kuriame didesnė jo ploto dalis."],
    ["Vidutinis buto plotas", c => c.units ? c.resUnits / c.units : null, "m2", null, "Butų plotas / butų skaičius."],
    ["Komercijos plotas", c => c.com, "m2", null, "Funkcijų, priskirtų „Komercija“, plotas sklype (skiltis „Funkcijos“)."],
    ["Laiptinių ir koridorių plotas", c => c.core, "m2", null, "Funkcijų, priskirtų „Laiptinės, koridoriai“, plotas sklype (skiltis „Funkcijos“)."],
    ["Fasadų plotas", c => c.fac, "m2", null, "Vertikalių pastatų sienų plotas (iki 5° nuo vertikalės), kurių vidurys sklype."],
    ["Pastatų skaičius", c => c.nB, "n", c => c.nPart ? "iš jų iš dalies sklype " + c.nPart : null, "Pasiūlymo pastatai (Forma pastatų elementai), kurie bent 1 m² patenka į sklypą."],
  ];
}
function smTsv(d) {
  const cols = d.cols || [], R = smRows(), L = [["Rodiklis", ...cols.map(c => c.name)].join("\t")];
  for (const [label, val, k] of R) L.push([label, ...cols.map(c => { const v = val(c); return v == null || !isFinite(v) ? "" : k === "pc" ? (100 * v).toFixed(1).replace(".", ",") : k === "x" ? v.toFixed(2).replace(".", ",") : String(Math.round(v)); })].join("\t"));
  return L.join("\n");
}
function smRenderView(box, d, send) {
  if (!box) return;
  const e = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const open = box.__open || (box.__open = {});
  if (!d) { box.innerHTML = `<div class="smhead"><b>Rodikliai</b></div><div class="foot">Laukiama PUPA Forma skydelio…</div>`; return; }
  const ui = d.ui || {}, cols = d.cols || [];
  let h = `<div class="smhead"><b>Rodikliai</b><span class="smbtns"><button class="btn" data-a="copy" title="Kopijuoti lentelę (įklijuoti į Excel)">Kopijuoti</button><button class="btn" data-a="refresh" title="Perskaičiuoti">↻</button></span></div>`;
  const FR = [["opt", "Pasiūlymas"], ["base", "Bazė"], ["all", "Abu"]];
  h += `<div class="card smcard"><div class="row"><span class="lbl">Sklypai</span><span class="chips smfrom" title="Iš kur imti sklypo ribas (site limit): pasiūlymo ar bazės">${FR.map(([k, n]) => `<button data-a="from" data-v="${k}" class="${ui.from === k ? "on" : ""}"${k !== "all" && ui.has && !ui.has[k] ? " disabled" : ""}>${n}</button>`).join("")}</span></div><div class="chips left smsites">`;
  for (const s of ui.sites || []) h += `<button data-a="site" data-id="${e(s.id)}" class="${s.on ? "on" : ""}" title="${e(s.path)}">${ui.from === "all" ? `<span class="smsrc">${s.src === "base" ? "B" : "P"}</span>` : ""}${e(s.name)} · ${smFmt(s.area)}</button>`;
  if (!(ui.sites || []).length) h += `<span class="foot">${ui.has && (ui.has.opt || ui.has.base) ? "Čia sklypo ribų nėra." : "Nei pasiūlyme, nei bazėje nėra sklypo ribų (site limit)."}</span>`;
  h += `</div><div class="row"><span class="lbl">Foninis aukštis</span><span><input type="number" class="num" data-a="H" min="0" step="0.5" value="${ui.H ?? ""}" placeholder="m" title="Foninis aukštis metrais, nuo reljefo"> m</span></div></div>`;
  h += `<div class="smstatus${d.busy ? " busy" : ""}">${e(d.msg || "")}</div>`;
  if (cols.length) {
    h += `<div class="card smtab"><table><thead><tr><th></th>${cols.map(c => `<th>${e(c.name)}</th>`).join("")}</tr></thead><tbody>`;
    for (const [label, val, k, sub, tip] of smRows()) {
      h += `<tr><td class="smlbl" title="${e(tip)}">${e(label)}</td>`;
      for (const c of cols) {
        const v = val(c), s = sub ? sub(c) : null, bad = label.startsWith("Virš foninio") && c.aboveH != null && c.built && c.aboveH / c.built > 0.2 + 1e-9;
        const txt = label.startsWith("Virš foninio") && c.aboveH == null ? `<span class="smmuted">nurodykite foninį aukštį</span>` : smFmt(v, k);
        h += `<td class="${bad ? "smbad" : ""}">${txt}${s ? `<div class="smsub">${e(s)}</div>` : ""}</td>`;
      }
      h += `</tr>`;
    }
    h += `</tbody></table></div>`;
  }
  // functions: which category each one counts in
  const sec = (id, title, body) => `<div class="card smcard"><div class="row disclosure" data-a="sec" data-id="${id}"><span class="lbl">${title}</span><span class="chev">${open[id] ? "⌄" : "›"}</span></div>${open[id] ? body : ""}</div>`;
  if ((d.fns || []).length) {
    const CATS = [["res", "Butai"], ["com", "Komercija"], ["core", "Laiptinės, koridoriai"], ["other", "Kita"]];
    let b = `<table class="smfn"><tbody>`;
    for (const f of d.fns) b += `<tr><td><span class="smdot" style="background:${e(f.col || "#ccc")}"></span>${e(f.name)}</td><td>${smFmt(f.area)}</td><td><select data-a="cat" data-name="${e(f.name)}">${CATS.map(([k, n]) => `<option value="${k}"${f.cat === k ? " selected" : ""}>${n}</option>`).join("")}</select></td></tr>`;
    b += `</tbody></table><div class="foot">Plotas – visuose pasirinktuose sklypuose kartu.</div>`;
    h += sec("fn", "Funkcijos", b);
  }
  if ((d.greens || []).length) {
    let b = `<table class="smfn"><tbody><tr><td></td><td></td><td class="smmuted">intensyvūs</td></tr>`;
    for (const g of d.greens) b += `<tr><td>${e(g.name)}</td><td>${smFmt(g.area)}</td><td><input type="checkbox" data-a="int" data-k="${e(g.k)}"${g.int ? " checked" : ""}></td></tr>`;
    b += `</tbody></table><div class="row"><span class="lbl">Žaidimų aikštelės – želdynai</span><label class="switch"><input type="checkbox" data-a="playg"${ui.playGreen ? " checked" : ""}><span></span></label></div>`;
    h += sec("gr", "Želdynai", b);
  } else if (cols.length) h += `<div class="foot">Želdynai: PUPA Landscape elementų sklype nėra.</div>`;
  if (d.notes?.length) h += `<div class="foot">${d.notes.map(e).join("<br>")}</div>`;
  box.innerHTML = h;
  box.onclick = ev => {
    const t = ev.target.closest("[data-a]"); if (!t || t.tagName === "INPUT" || t.tagName === "SELECT") return;
    const a = t.dataset.a;
    if (a === "sec") { open[t.dataset.id] = !open[t.dataset.id]; smRenderView(box, d, send); return; }
    if (a === "copy") {
      const txt = smTsv(d);
      const fall = () => { const ta = document.createElement("textarea"); ta.value = txt; document.body.appendChild(ta); ta.select(); try { document.execCommand("copy"); } catch {} ta.remove(); };
      (navigator.clipboard?.writeText(txt) || Promise.reject()).catch(fall);
      t.textContent = "Nukopijuota"; setTimeout(() => { t.textContent = "Kopijuoti"; }, 1200); return;
    }
    if (a === "refresh") send({ t: "refresh" });
    if (a === "site") send({ t: "site", id: t.dataset.id });
    if (a === "from" && !t.disabled) send({ t: "from", v: t.dataset.v });
  };
  box.onchange = ev => {
    const t = ev.target, a = t.dataset?.a;
    if (a === "H") send({ t: "H", v: t.value === "" ? null : Number(String(t.value).replace(",", ".")) });
    if (a === "cat") send({ t: "cat", name: t.dataset.name, v: t.value });
    if (a === "int") send({ t: "int", k: t.dataset.k, v: t.checked });
    if (a === "playg") send({ t: "playg", v: t.checked });
  };
}

// ===== the panel: choices, computing, sending =====
const SM_GREEN = { lawn: "Veja", park: "Parkas", meadow: "Pieva", lush: "Tankūs želdiniai", auto: "Auto (veja ir želdiniai)", play: "Žaidimų aikštelės", street: "Gatvių želdinių juostos" };
const SM_CAT_RE = [["core", /core|stair|laipt|lift|elevat|corridor|korid|circulat|vertical/i], ["res", /resid|gyven|apartment|housing|dwelling|living|\bbut|flat/i],
  ["com", /komerc|commerc|retail|shop|store|office|biur|prekyb|paslaug|service|cafe|kavin|restor|restaur/i]];
const smKey = () => sKey("pupa-sm-v1");                  // choices per project (the same in every design option)
let sm = { off: [], from: null, H: null, cat: {}, int: { play: true, lawn: true }, playGreen: true };
try { Object.assign(sm, JSON.parse(localGet(smKey()) || "{}")); } catch {}
const smSave = () => { try { localStorage.setItem(smKey(), JSON.stringify(sm)); } catch {} };
let smB = null, smBusy = false, smAgain = false, smAlive = 0, smInline = false, smLast = null, smTimer = null;
const smCatOf = name => sm.cat[name] || (SM_CAT_RE.find(([, re]) => re.test(name || "")) || ["other"])[0];

function smPost(d) {
  smLast = d;
  try { localStorage.setItem(lKey("pupa-sm-data"), JSON.stringify(d)); } catch {}
  if (smInline) smRenderView($("sm_inline"), d, smHandle);
}
function smHandle(c) {
  if (!c?.t) return;
  if (c.t === "hello") { smAlive = Date.now(); smRun(); return; }
  if (c.t === "alive") { smAlive = Date.now(); return; }
  if (c.t === "refresh") { smB = null; smRun(); return; }
  if (c.t === "site") { const i = sm.off.indexOf(c.id); if (i >= 0) sm.off.splice(i, 1); else sm.off.push(c.id); }
  if (c.t === "from") sm.from = c.v;
  if (c.t === "H") sm.H = typeof c.v === "number" && isFinite(c.v) && c.v >= 0 ? c.v : null;
  if (c.t === "cat") sm.cat[c.name] = c.v;
  if (c.t === "int") sm.int[c.k] = !!c.v;
  if (c.t === "playg") sm.playGreen = !!c.v;
  smSave(); smRun();
}
window.addEventListener("storage", e => { if (e.key === lKey("pupa-sm-cmd") && e.newValue && !smIsWin() && !PLAN_VIEW) { try { smHandle(JSON.parse(e.newValue)); } catch (err) { console.warn("site metrics", err); } } });
// the model changed: recount when the window is open (it says it is alive every 3 s) or the view is shown here
function smModelChanged() { smB = null; if (Date.now() - smAlive < 10000 || smInline) { clearTimeout(smTimer); smTimer = setTimeout(smRun, 1500); } }
async function smOpen() {
  if (typeof Forma.openFloatingPanel === "function") {
    try {
      const u = new URL(location.href); u.search = "?view=sitemetrics";
      await Forma.openFloatingPanel({ embeddedViewId: "pupa-site-metrics", url: u.toString(), title: "PUPA rodikliai", preferredSize: { width: 520, height: 780 }, placement: { type: "right" } });
      smInline = false; $("sm_inline").classList.add("hidden"); smRun(); return;
    } catch (e) { console.warn("site metrics window", e); }
  }
  smInline = true; $("sm_inline").classList.remove("hidden"); smRun();
}

// ---------- geometry (clipper-lib, 1 cm) ----------
const SM_S = 100;
const smP = r => r.map(p => ({ X: Math.round(p[0] * SM_S), Y: Math.round(p[1] * SM_S) }));
let SMC = null;
function smRun2(type, subj, clip, fs = "nz") {
  const C = SMC, c = new C.Clipper(); if (subj.length) c.AddPaths(subj, C.PolyType.ptSubject, true); if (clip?.length) c.AddPaths(clip, C.PolyType.ptClip, true);
  const out = new C.Paths(), F = fs === "eo" ? C.PolyFillType.pftEvenOdd : C.PolyFillType.pftNonZero;
  c.Execute(type, out, F, C.PolyFillType.pftNonZero); return out;
}
const smUnion = (paths, fs) => paths.length ? smRun2(SMC.ClipType.ctUnion, paths, null, fs) : [];
const smCut = (a, b) => !a.length ? [] : !b.length ? [] : smRun2(SMC.ClipType.ctIntersection, a, b);
const smMinus = (a, b) => !a.length ? [] : !b.length ? a : smRun2(SMC.ClipType.ctDifference, a, b);
const smA = paths => paths.reduce((s, q) => s + SMC.Clipper.Area(q), 0) / (SM_S * SM_S);       // signed: holes subtract
const smBB = paths => { const b = [Infinity, Infinity, -Infinity, -Infinity]; for (const q of paths) for (const v of q) { if (v.X < b[0]) b[0] = v.X; if (v.Y < b[1]) b[1] = v.Y; if (v.X > b[2]) b[2] = v.X; if (v.Y > b[3]) b[3] = v.Y; } return b; };
const smMiss = (a, b) => a[2] < b[0] || a[0] > b[2] || a[3] < b[1] || a[1] > b[3];
const smCcw = q => (SMC.Clipper.Orientation(q) ? q : q.reverse());
// the solid seen from above, where its top is higher than cut (-Infinity: all of it): the up-facing faces, cut at that height
function smTopProj(t, cut) {
  const tris = [];
  for (let i = 0; i + 8 < t.length; i += 9) {
    const ux = t[i + 3] - t[i], uy = t[i + 4] - t[i + 1], vx = t[i + 6] - t[i], vy = t[i + 7] - t[i + 1];
    const nz = ux * vy - uy * vx; if (nz <= 1e-6) continue;                  // up-facing faces only: for a closed solid they cover its whole plan
    const P = [[t[i], t[i + 1], t[i + 2]], [t[i + 3], t[i + 4], t[i + 5]], [t[i + 6], t[i + 7], t[i + 8]]];
    let poly = P;
    if (cut > -Infinity) {
      if (P[0][2] <= cut && P[1][2] <= cut && P[2][2] <= cut) continue;
      if (!(P[0][2] >= cut && P[1][2] >= cut && P[2][2] >= cut)) {
        poly = [];
        for (let k = 0; k < 3; k++) { const a = P[k], b = P[(k + 1) % 3], ia = a[2] >= cut, ib = b[2] >= cut; if (ia) poly.push(a); if (ia !== ib) { const s = (cut - a[2]) / (b[2] - a[2]); poly.push([a[0] + s * (b[0] - a[0]), a[1] + s * (b[1] - a[1])]); } }
        if (poly.length < 3) continue;
      }
    }
    const q = smP(poly); if (Math.abs(SMC.Clipper.Area(q)) < 1) continue;
    tris.push(smCcw(q));
  }
  return smUnion(tris, "nz");
}

// ---------- site limits ----------
// A site limit's own name counts only when it was renamed (Forma calls every one "Site limit"); see smSites for the named areas.
// DEV: what each site limit holds, the named areas found and the categories of the model go to debug/sitemetrics.json.
const smDev = location.hostname === "localhost" || location.hostname === "127.0.0.1";
let smNameLog = [];
const smShort = o => { const r = {}; for (const [k, v] of Object.entries(o || {})) if (v == null || ["string", "number", "boolean"].includes(typeof v)) r[k] = typeof v === "string" ? v.slice(0, 80) : v; else r[k] = Array.isArray(v) ? `[${v.length}]` : "{" + Object.keys(v).slice(0, 8).join(",") + "}"; return r; };
function smNameIn(el) {
  if (!el) return "";
  const P = el.properties || {};
  for (const v of [P.name, el.name, P.label, P.title, P.displayName, P.nickname, P.caption]) if (typeof v === "string" && v.trim() && !/^site[\s_-]*limit$/i.test(v.trim())) return v.trim();
  return "";
}
async function smSiteName(p) {
  let el = null; try { el = (await ask(Forma.elements.getByPath({ path: p }), 20000))?.element || null; } catch {}
  const name = smNameIn(el);
  return { name, log: { own: smShort(el?.properties), elName: el?.name ?? null, kids: el?.children?.length || 0, name } };
}
// Site limits come from the proposal (root/<id>) and from the base (deeper paths, as for buildings); by default both, as Forma's
// "Select analysis areas" lists them; the window can narrow to one. Name: the one Forma shows (the parent's children[].name), see smTreeRead.
// Seen in real Forma (DEV log 11 Dec 16:45): every site limit is called "Site limit" in properties.name. Without a name on its
// reference, a site is named after the named area lying on it: an element whose category says zone / area / plot (not a site limit, building or tree) that matches the
// site (shared area at least half of the two together, so a large district around it does not count). Several: the closest match.
// Else the site limit's own name when it was renamed, else "Sklypas n".
const SM_AREA_CAT = /zone|area|plot|parcel|lot\b|sklyp|teritor|district|block|kvartal/i;
const SM_SKIP_CAT = /site.?limit|building|vegetation|tree|terrain/i;
let smTree = null;
async function smTreeRead() {
  if (smTree && smTree.epoch === triEpoch) return smTree;
  const m = new Map();
  try {
    const { element, elements } = await ask(Forma.elements.getByPath({ path: "root", recursive: true }), 30000);
    // the name Forma shows in its lists is kept on the parent's reference to the element (children[].name, as elements.add sets it)
    const walk = (el, p, d, ref) => { if (!el || d > 10) return; m.set(p, { cat: String(el.properties?.category || ""), name: String(ref?.name || el.properties?.name || el.name || ""), ref: ref?.name || "", own: String(el.properties?.name || ""), urn: ref?.urn || el.urn || "" });
      for (const c of el.children || []) walk(elements?.[c.urn], p + "/" + c.key, d + 1, c); };
    walk(element, "root", 0, null);
  } catch (e) { console.warn("site metrics tree", e); }
  return (smTree = { epoch: triEpoch, m });
}
const smFoot = async p => { let f = null; try { f = await ask(Forma.geometry.getFootprint({ path: p }), 20000); } catch {}
  const pts = (f?.type === "Polygon" || !f?.type) && Array.isArray(f?.coordinates) ? f.coordinates.filter(q => Array.isArray(q) && typeof q[0] === "number") : [];
  return pts.length >= 3 ? [smCcw(smP(pts))] : null; };
async function smSites() {
  let paths = [];
  try { paths = await ask(Forma.geometry.getPathsByCategory({ category: "site_limit" }), 20000); } catch {}
  const set = new Set(paths), top = paths.filter(p => { for (let i = p.lastIndexOf("/"); i > 0; i = p.lastIndexOf("/", i - 1)) if (set.has(p.slice(0, i))) return false; return true; });
  const T = await smTreeRead();
  // named areas: their outlines, once
  const areas = [];
  for (const [p, x] of T.m) {
    if (p === "root" || !x.name.trim() || SM_SKIP_CAT.test(x.cat) || !SM_AREA_CAT.test(x.cat)) continue;
    const P = await smFoot(p); if (P) areas.push({ path: p, name: x.name.trim(), cat: x.cat, P, a: smA(P) });
    if (areas.length > 300) break;
  }
  const out = []; let n = 0;
  for (const p of top) {
    const P = await smFoot(p); if (!P) continue;
    const src = p.split("/").length <= 2 ? "opt" : "base", a = smA(P);
    let best = null;
    for (const z of areas) { const o = smA(smCut(P, z.P)), iou = o / (a + z.a - o || 1); if (iou >= 0.5 && (!best || iou > best.iou)) best = { iou, z }; }
    const nm = await smSiteName(p), ref = T.m.get(p)?.ref?.trim() || "";
    const name = (ref && !/^site[\s_-]*limit$/i.test(ref) ? ref : "") || best?.z.name || nm.name || `Sklypas ${++n}`;
    out.push({ id: p, path: p, src, name, P, area: a });
    smNameLog.push({ path: p, src, ...nm.log, area: best ? { path: best.z.path, name: best.z.name, cat: best.z.cat } : null, ref, urn: T.m.get(p)?.urn || "", used: name });
  }
  if (smDev) {
    const cats = {}; for (const x of T.m.values()) if (x.cat) { const c = cats[x.cat] ||= { n: 0, names: [] }; c.n++; if (x.name && c.names.length < 6 && !c.names.includes(x.name)) c.names.push(x.name); }
    fetch("/__dump?name=sitemetrics", { method: "POST", body: JSON.stringify({ at: new Date().toISOString(), sites: smNameLog, areas: areas.map(z => ({ path: z.path, name: z.name, cat: z.cat, a: Math.round(z.a) })), categories: cats }) }).catch(() => {});
  }
  smNameLog = [];
  const seen = {}; for (const s of out) { const k = s.src + "|" + s.name; if (seen[k]) s.name += ` (${++seen[k]})`; else seen[k] = 1; }
  return out;
}

// ---------- buildings: plan, floors, facades (kept until the model changes) ----------
async function smGfaFloors(path) {                       // a building without floor plans: Forma's gross floor area polygons
  const out = [];
  try {
    const { element, elements } = await ask(Forma.elements.getByPath({ path, recursive: true }));
    const walk = async (el, p, depth) => {
      if (!el || depth > 6) return;
      if (el.representations?.grossFloorAreaPolygons) {
        const g = (await ask(Forma.elements.representations.grossFloorAreaPolygons({ urn: el.urn })))?.data;
        const M = Array.isArray(g) && g.length ? (await ask(Forma.elements.getWorldTransform({ path: p }))).transform : null;
        for (const q of g || []) {
          const rings = (q?.grossFloorPolygon || []).filter(r => r?.length > 2); if (!rings.length) continue;
          const z = q.elevation || 0, W = r => r.map(v => M ? applyM(M, [v[0], v[1], z]) : [v[0], v[1], z]);
          const w = rings.map(W);
          out.push({ rings: w.map(r => r.map(v => [v[0], v[1]])), z: w[0][0][2] });
        }
      }
      for (const c of el.children || []) await walk(elements?.[c.urn], p + "/" + c.key, depth + 1);
    };
    await walk(element, path, 0);
  } catch (e) { console.warn("site metrics floors", path, e); }
  return out;
}
async function smBuildings() {
  if (smB && smB.epoch === triEpoch) return smB;
  const epoch = triEpoch;
  if (!groupsLoaded) await loadGroups();
  const paths = groups.opt.slice();
  smPost({ ...(smLast || {}), busy: true, msg: "Skaitomi aukštų planai…" });
  const fd = paths.length ? await ask(loadFunctions("opt"), 180000).catch(() => null) : null;
  const items = fd?.items || {}, bldOf = p => paths.find(q => p === q || p.startsWith(q + "/")) || p;
  const spOf = new Map(); for (const s of fd?.spaces || []) { const b = bldOf(s.path); (spOf.get(b) || spOf.set(b, []).get(b)).push(s); }
  const wholeFn = new Map(); for (const w of fd?.wholes || []) { const b = bldOf(w.path); if (!wholeFn.has(b)) wholeFn.set(b, items[w.keys?.[0]]?.name); }
  const sin5 = Math.sin(5 * Math.PI / 180), list = [];
  let n = 0;
  await pool(paths, 4, async p => {
    const t = await triOf(p); if (!t || t.length < 9) return;
    let zmin = Infinity; for (let i = 2; i < t.length; i += 3) if (t[i] < zmin) zmin = t[i];
    const foot = smTopProj(t, -Infinity), fb = smBB(foot);
    // facades: vertical faces, each kept as its middle point and area
    const fac = [];
    for (let i = 0; i + 8 < t.length; i += 9) {
      const ax = t[i + 3] - t[i], ay = t[i + 4] - t[i + 1], az = t[i + 5] - t[i + 2], bx = t[i + 6] - t[i], by = t[i + 7] - t[i + 1], bz = t[i + 8] - t[i + 2];
      const nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx, L = Math.hypot(nx, ny, nz);
      if (!L || Math.abs(nz) / L > sin5) continue;
      fac.push((t[i] + t[i + 3] + t[i + 6]) / 3, (t[i + 1] + t[i + 4] + t[i + 7]) / 3, L / 2);
    }
    // the ground: terrain at the middle of the plan, else the lowest point of the building
    const cx = (fb[0] + fb[2]) / 2 / SM_S, cy = (fb[1] + fb[3]) / 2 / SM_S;
    let g = null; try { const z = await ask(Forma.terrain.getElevationAt({ x: cx, y: cy }), 6000); if (typeof z === "number" && isFinite(z)) g = z; } catch {}
    const ground = g ?? zmin;
    // floors: units of the floor plans (with their functions), else gross floor polygons with the building's function
    const floors = [], sp = spOf.get(p) || [];
    for (const s of sp) {
      const w = s.ring.map(q => s.M ? applyM(s.M, [q[0], q[1], s.z0 || 0]) : [q[0], q[1], s.z0 || 0]);
      const k = (s.keys || [])[0], fn = (k && items[k]?.name) || "Be funkcijos", P = [smCcw(smP(w))];
      floors.push({ P, b: smBB(P), a: smA(P), z: w[0][2], fn, unit: String(s.unit).includes("@") ? null : s.path + "|" + s.unit });
    }
    if (!sp.length) for (const f of await smGfaFloors(p)) {
      const P = smUnion(f.rings.map(smP), "eo");
      floors.push({ P, b: smBB(P), a: smA(P), z: f.z, fn: wholeFn.get(p) || "Be funkcijos", unit: null });
    }
    list.push({ path: p, foot, fb, fa: smA(foot), fac: new Float32Array(fac), ground, g, floors, t, above: new Map(), noFloors: !floors.length });
    if (++n % 5 === 0) smPost({ ...(smLast || {}), busy: true, msg: `Pastatai ${n}/${paths.length}…` });
    await breathe();
  });
  list.sort((a, b) => paths.indexOf(a.path) - paths.indexOf(b.path));
  const r = { epoch, list, items };
  if (epoch === triEpoch) smB = r;
  return r;
}
function smAbove(B, H) {
  const k = String(H);
  if (!B.above.has(k)) B.above.set(k, smTopProj(B.t, B.ground + H));
  return B.above.get(k);
}

// ---------- green areas from PUPA Landscape (top item wins where items overlap) ----------
async function smGreens() {
  if (typeof land === "undefined" || !land.on || !land.items?.length) return [];
  try { await ldBuildings(); } catch {}
  try { await ldCores(); } catch {}
  const bld = smUnion((ldBld || []).flatMap(B => { const o = []; for (let i = 0; i + 5 < B.t.length; i += 6) { const q = smP([[B.t[i], B.t[i + 1]], [B.t[i + 2], B.t[i + 3]], [B.t[i + 4], B.t[i + 5]]]); if (Math.abs(SMC.Clipper.Area(q)) > 1) o.push(smCcw(q)); } return o; }), "nz");
  const out = [], vis = land.items.filter(it => ldVis(it) && ldReady(it));
  let taken = bld;
  const add = (s, P) => { const r = smMinus(P, taken); if (r.length && smA(r) > 0.01) out.push({ s, P: r }); };
  const offW = (lines, ends) => { const r = []; for (const [P, w] of lines) { const o = new SMC.ClipperOffset(2, 0.25 * SM_S), sol = new SMC.Paths(); o.AddPath(smP(P), SMC.JoinType.jtRound, ends); o.Execute(sol, w * SM_S); r.push(...sol); } return smUnion(r, "nz"); };
  for (let n = vis.length - 1; n >= 0; n--) {                     // the last item lies on top
    const it = vis[n]; let P = null;
    try { P = ldPlanRaw(it); } catch (e) { console.warn("site metrics landscape", e); }
    const G = P?.geo;
    if (G && it.kind === "courtyard") {
      const Z = smUnion([smP(G.Z)], "eo");
      const rects = G.rects.map(R => { const c = (s, q) => [R.c[0] + R.u[0] * s + R.n[0] * q, R.c[1] + R.u[1] * s + R.n[1] * q]; return smCcw(smP([c(-R.w / 2, -R.d / 2), c(R.w / 2, -R.d / 2), c(R.w / 2, R.d / 2), c(-R.w / 2, R.d / 2)])); });
      let hard = smUnion([...offW(G.paths.map(p => [p.P, p.w / 2]), SMC.EndType.etOpenRound), ...rects], "nz");
      if (G.strip) { const near = smUnion(G.strip.near.flatMap(B => { const o = []; for (let i = 0; i + 5 < B.t.length; i += 6) { const q = smP([[B.t[i], B.t[i + 1]], [B.t[i + 2], B.t[i + 3]], [B.t[i + 4], B.t[i + 5]]]); if (Math.abs(SMC.Clipper.Area(q)) > 1) o.push(smCcw(q)); } return o; }), "nz");
        const o = new SMC.ClipperOffset(2, 0.25 * SM_S), sol = new SMC.Paths(); o.AddPaths(near, SMC.JoinType.jtRound, SMC.EndType.etClosedPolygon); o.Execute(sol, G.strip.d * SM_S); hard = smUnion([...hard, ...sol], "nz"); }
      const play = smCut(smUnion(G.play.map(q => smCcw(smP(q))), "nz"), Z);
      let over = smUnion([...play, ...hard], "nz");
      for (let i = G.greens.length - 1; i >= 0; i--) {             // a later green zone wins where they overlap
        const R = smCut([smCcw(smP(G.greens[i].P))], Z), r = smMinus(R, over);
        add(G.greens[i].s || "park", r); over = smUnion([...over, ...R], "nz");
      }
      add("play", smMinus(play, hard));
    } else if (G && it.kind === "plaza") {
      const water = smUnion(G.water.map(q => smCcw(smP(q))), "nz"), play = smMinus(smUnion(G.play.map(q => smCcw(smP(q))), "nz"), water);
      let over = smUnion([...water, ...play], "nz");
      for (let i = G.greens.length - 1; i >= 0; i--) { const R = [smCcw(smP(G.greens[i].P))]; add(G.greens[i].s || "park", smMinus(R, over)); over = smUnion([...over, ...R], "nz"); }
      add("play", play);
    } else if (G && it.kind === "street") {
      add("street", smUnion(G.planting.filter(q => q.length > 2).map(q => smCcw(smP(q))), "nz"));
    }
    const cover = ldCoverOf(ldLive(it)).filter(q => q.length > 2).map(q => smCcw(smP(q)));
    if (cover.length) taken = smUnion([...taken, ...cover], "nz");
  }
  return out;
}

// ---------- one run: every chosen site, and all of them together ----------
async function smRun() {
  if (smBusy) { smAgain = true; return; }
  smBusy = true;
  try {
    SMC ||= await gisLib("clipper");
    smPost({ ...(smLast || {}), busy: true, msg: "Skaičiuojama…" });
    const sites = await smSites();
    const has = { opt: sites.some(s => s.src === "opt"), base: sites.some(s => s.src === "base") };
    const from = sm.from === "all" || (sm.from && has[sm.from]) ? sm.from : "all";
    const shown = sites.filter(s => from === "all" || s.src === from);
    const ui = { sites: shown.map(s => ({ id: s.id, path: s.path, name: s.name, src: s.src, area: s.area, on: !sm.off.includes(s.id) })), from, has, H: sm.H, playGreen: sm.playGreen };
    const chosen = shown.filter(s => !sm.off.includes(s.id));
    if (!chosen.length) { smPost({ ui, cols: [], msg: sites.length ? "Pasirinkite sklypą." : "Nei pasiūlyme, nei bazėje nėra sklypo ribų (site limit). Nubraižykite ją Formoje.", at: Date.now() }); return; }
    const B = await smBuildings();
    smPost({ ...(smLast || {}), ui, busy: true, msg: "Skaičiuojami želdynai…" });
    let greens = []; try { greens = await smGreens(); } catch (e) { console.warn("site metrics greens", e); }
    const targets = chosen.map(s => ({ name: s.name, P: s.P }));
    if (chosen.length > 1) targets.push({ name: "Visi kartu", P: smUnion(chosen.flatMap(s => s.P), "nz"), all: true });
    const fnTot = new Map(), grTot = new Map(), H = sm.H;
    const cols = [];
    for (const T of targets) {
      const tb = smBB(T.P), c = { name: T.name, site: smA(T.P), gfa: 0, gfaUnder: 0, gfaAbove: 0, built: 0, green: 0, greenInt: 0, aboveH: H == null ? null : 0, units: 0, resUnits: 0, com: 0, core: 0, fac: 0, nB: 0, nPart: 0 };
      const foot = [], above = [], unitIn = new Map(), noFl = [];
      const inSite = (x, y) => { const X = x * SM_S, Y = y * SM_S; if (X < tb[0] || X > tb[2] || Y < tb[1] || Y > tb[3]) return false; let w = 0; for (const q of T.P) w += SMC.Clipper.PointInPolygon({ X, Y }, q) ? (SMC.Clipper.Orientation(q) ? 1 : -1) : 0; return w > 0; };
      for (const b of B.list) {
        if (smMiss(b.fb, tb)) continue;
        const fin = smA(smCut(b.foot, T.P)); if (fin < 1) continue;
        c.nB++; if (fin < b.fa - 1) c.nPart++;
        foot.push(...b.foot); if (H != null) above.push(...smAbove(b, H));
        if (b.noFloors) noFl.push(b.path);
        for (let i = 0; i < b.fac.length; i += 3) if (inSite(b.fac[i], b.fac[i + 1])) c.fac += b.fac[i + 2];
        for (const f of b.floors) {
          if (smMiss(f.b, tb)) continue;
          const a = smA(smCut(f.P, T.P)); if (a < 0.01) continue;
          const under = f.z < b.ground - 1.5, cat = smCatOf(f.fn);
          c.gfa += a; if (under) c.gfaUnder += a; else c.gfaAbove += a;
          if (cat === "com") c.com += a; else if (cat === "core") c.core += a;
          else if (cat === "res") { c.resUnits += a; if (f.unit) { const u = unitIn.get(f.unit) || { a: 0, tot: 0 }; u.a += a; unitIn.set(f.unit, u); } }
          if (T.all || chosen.length === 1) fnTot.set(f.fn, (fnTot.get(f.fn) || 0) + a);
        }
      }
      // a unit counts where most of its area is: its whole area is needed (it may reach outside the site)
      if (unitIn.size) {
        const tot = new Map(); for (const b of B.list) for (const f of b.floors) if (f.unit && unitIn.has(f.unit)) tot.set(f.unit, (tot.get(f.unit) || 0) + f.a);
        for (const [u, v] of unitIn) if (v.a >= 0.5 * (tot.get(u) || v.a) - 0.01) c.units++;
      }
      if (!c.units && c.resUnits > 0) c.unitsNote = "aukštų planuose nėra butų (units)";
      c.built = smA(smCut(smUnion(foot, "nz"), T.P));
      if (H != null) c.aboveH = smA(smCut(smUnion(above, "nz"), T.P));
      for (const g of greens) {
        const a = smA(smCut(g.P, T.P)); if (a < 0.01) continue;
        if (g.s !== "play" || sm.playGreen) c.green += a;
        if (sm.int[g.s]) c.greenInt += a;
        if (T.all || chosen.length === 1) grTot.set(g.s, (grTot.get(g.s) || 0) + a);
      }
      c.noFl = noFl.length;
      cols.push(c);
    }
    // a check against Forma's own figures: gross floor area of the buildings that touch the chosen sites
    const notes = [];
    const touching = B.list.filter(b => targets.some(T => !smMiss(b.fb, smBB(T.P)) && smA(smCut(b.foot, T.P)) >= 1)).map(b => b.path);
    if (touching.length) { try { const m = await ask(Forma.areaMetrics.calculate({ paths: touching }), 30000), v = m?.builtInMetrics?.grossFloorArea?.value; if (typeof v === "number") notes.push(`Patikrinimui: Forma Area metrics bendras plotas pastatų, liečiančių sklypus (visas jų plotas, ir už ribos) – ${smFmt(v)}.`); } catch {} }
    const noF = Math.max(0, ...cols.map(c => c.noFl)); if (noF) notes.push(`${noF} pastat. be aukštų – jų plotas neįskaičiuotas (tik užstatymas ir fasadai).`);
    notes.push(`Pastatai – tik pasiūlymo (Proposal). Užvedus pelę ant rodiklio – kaip skaičiuojama.`);
    const fns = [...fnTot].sort((a, b) => b[1] - a[1]).map(([name, area]) => ({ name, area, cat: smCatOf(name), col: Object.values(B.items).find(i => i.name === name)?.col }));
    const gr = Object.keys(SM_GREEN).filter(k => grTot.has(k)).map(k => ({ k, name: SM_GREEN[k], area: grTot.get(k), int: !!sm.int[k] }));
    const t = new Date();
    smPost({ ui, cols, fns, greens: gr, notes, msg: `Atnaujinta ${String(t.getHours()).padStart(2, "0")}:${String(t.getMinutes()).padStart(2, "0")}`, at: Date.now(), project: Forma.getProjectId?.() });
  } catch (e) {
    console.warn("site metrics", e);
    smPost({ ...(smLast || {}), busy: false, msg: "Nepavyko: " + (e?.message || e) });
  } finally {
    smBusy = false;
    if (smAgain) { smAgain = false; smRun(); }
  }
}
if (!smIsWin() && !PLAN_VIEW && $("sm_open")) $("sm_open").onclick = () => smOpen();
if (location.hostname === "localhost" || location.hostname === "127.0.0.1") { window.__sm = () => smLast; window.__smHandle = smHandle; }   // tests


// ================= DIMENSIONS (Tools page) =================
// Dimensions between two points picked in the 3D view (Forma.designTool.getPoint). Each picked point snaps to the nearest corner
// (vertex), else edge, else face of a proposal building, base building or generic model, and remembers it (element path + vertex
// numbers). When that element changes in the model, the point is worked out again from the element's new triangles, so the
// dimension follows a moved building. A point that snapped to nothing stays where it was.
// Types: Aligned (true 3D length), Plan (horizontal length), Height (difference in height).
// Style is set on three levels: global (Settings), group, dimension. A group or dimension holds only what it changes (null = as above).
// View: "2d" = only in plan view, "3d" = only in 3D views, "both". Plan view = orthographic camera looking down (within 15°), or
// forced in Settings. In plan view dimensions are drawn flat, high above the model (so they lie over everything when seen from
// above); in 3D they are drawn at their real points, text turned to the camera (drawn again when the camera stops).
// Everything is plain triangles (render.addMesh): lines and text are flat strips, both sides; text uses a small stroke font.
// Kept per project (the same in every design option): Forma extension storage DM_KEY and the browser sKey(DM_KEY).
const DM_KEY = "pupa-dims-v1";
const DM_DEV = location.hostname === "localhost" || location.hostname === "127.0.0.1";
const DM_ROUND = [1, 0.5, 0.1, 0.05, 0.01, 0.005, 0.001];
const DM_DEF = () => ({ col: "#1c1c1e", bg: false, bgc: "#ffffff", size: 1, lw: 0.06, round: 0.1, off: 0, view: "both", dec: ",", unit: false, ends: "tick", plan: "auto" });
const DM_STYLE = ["col", "bg", "bgc", "size", "lw", "round", "off", "view"];          // inherited global -> group -> dimension
const DM_TYPES = { al: "Aligned", h: "Plan", v: "Height" };
let dm = { g: DM_DEF(), groups: [], dims: [], cur: null, on: true, type: "al" };
let dmTool = false, dmIds = [], dmDrawT = null, dmRunning = false, dmAgain = false, dmCam = null, dmPlanNow = false;
let dmIdx = null, dmIdxBusy = null, dmMarkIds = [], dmOpenSet = null, dmDel = null;
const dmUndo = [];
const dmUid = () => Math.random().toString(36).slice(2, 9);
const dmR = v => Math.round(v * 1000) / 1000;
const dmEsc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const dmHist = [];
function dmLog(kind, data) {
  if (!DM_DEV) return;
  dmHist.push({ t: new Date().toISOString().slice(11, 19), kind, data }); if (dmHist.length > 80) dmHist.shift();
  clearTimeout(dmLog.t); dmLog.t = setTimeout(() => fetch("/__dump?name=dimensions", { method: "POST", body: JSON.stringify({ project: Forma.getProjectId(), history: dmHist }) }).catch(() => {}), 500);
}

// ---------- keeping ----------
const dmKey = () => DM_KEY, dmLKey = () => sKey(DM_KEY);
const dmPlain = () => JSON.stringify(dm);
let dmSaveT = null;
function dmSave() {
  try { localStorage.setItem(dmLKey(), dmPlain()); } catch {}
  clearTimeout(dmSaveT);
  dmSaveT = setTimeout(dmSaveNow, 1000);
}
async function dmSaveNow() {                                // the project copy, now (also before the panel loads again for another design option)
  if (!dmSaveT) return; clearTimeout(dmSaveT); dmSaveT = null;
  try { if (await Forma.getCanEdit()) await Forma.extensions.storage.setObject({ key: dmKey(), data: dmPlain() }); } catch (e) { dmLog("save", String(e?.message || e)); }
}
function dmUse(d) {
  if (!d || !Array.isArray(d.dims)) return false;
  dm = { ...dm, ...d, g: { ...DM_DEF(), ...(d.g || {}) }, groups: Array.isArray(d.groups) ? d.groups : [], dims: d.dims.filter(x => x?.a?.p && x?.b?.p) };
  for (const g of dm.groups) g.st ||= {};
  for (const x of dm.dims) { x.st ||= {}; if (!dm.groups.some(g => g.id === x.gid)) x.gid = dmGroup().id; }
  return true;
}
async function dmLoad() {
  dm = { g: DM_DEF(), groups: [], dims: [], cur: null, on: true, type: "al" };
  let got = false;
  const from = await loadShared(DM_KEY, dmUse); got = !!from;
  if (from === "option" || from === "moved") { localPut(dmLKey(), dmPlain()); await storePut(dmKey(), dmPlain()); }   // kept per design option on 13 Dec: the project's now
  dmUndo.length = 0;
}
let dmMarkT = 0, dmMarkK = "";
function dmMark(k = "") {                                   // before a change: remember the state (typing in one field counts once)
  const now = Date.now();
  if (k && k === dmMarkK && now - dmMarkT < 1500) { dmMarkT = now; return; }
  dmMarkK = k; dmMarkT = now;
  dmUndo.push(dmPlain()); if (dmUndo.length > 40) dmUndo.shift();
}
function dmUndoLast() {
  const s = dmUndo.pop(); if (!s) return;
  try { dmUse(JSON.parse(s)); } catch {}
  dmSave(); renderDm(); dmSchedule();
}

// ---------- groups and style ----------
function dmGroup(id) {
  let g = dm.groups.find(x => x.id === (id ?? dm.cur));
  if (!g) g = dm.groups[0];
  if (!g) { g = { id: dmUid(), name: "Dimensions", on: true, open: true, st: {} }; dm.groups.push(g); }
  dm.cur = g.id; return g;
}
function dmStyle(x) {                                       // x = a dimension, a group or nothing (global)
  const s = { ...dm.g }, g = x?.gid ? dm.groups.find(q => q.id === x.gid) : x && !x.a ? x : null;
  for (const o of [g?.st, x?.a ? x.st : null]) if (o) for (const k of DM_STYLE) if (o[k] != null) s[k] = o[k];
  return s;
}
function dmFmt(v, st) {
  const step = +st.round || 0.1, decs = (String(step).split(".")[1] || "").length;
  let s = (Math.round(v / step) * step).toFixed(decs);
  if (/^-0(\.0*)?$/.test(s)) s = s.slice(1);
  if (st.dec === ",") s = s.replace(".", ",");
  return s + (st.unit ? " m" : "");
}
function dmValue(x) {
  const a = x.a.p, b = x.b.p;
  return x.type === "h" ? Math.hypot(b[0] - a[0], b[1] - a[1]) : x.type === "v" ? Math.abs(b[2] - a[2]) : Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
}
const dmShown = x => { const g = dm.groups.find(q => q.id === x.gid); const v = dmStyle(x).view; return dm.on && g?.on !== false && x.on !== false && (v === "both" || (v === "2d") === dmPlanNow); };

// ---------- the camera: plan view or 3D ----------
function dmIsPlan(c) {
  const m = dm.g.plan;
  if (m === "plan") return true; if (m === "3d") return false;
  if (!c || c.type !== "orthographic") return false;
  const dx = c.target.x - c.position.x, dy = c.target.y - c.position.y, dz = c.target.z - c.position.z;
  return dz < 0 && Math.hypot(dx, dy) < -dz * Math.tan(15 * Math.PI / 180);
}
function dmCamUse(c) {
  if (!c?.position || !c?.target) return;
  dmCam = c;
  const p = dmIsPlan(c);
  if (p !== dmPlanNow) { dmPlanNow = p; dmSchedule(0); renderDmMode(); return; }
  if (!dmPlanNow && dm.dims.some(dmShown)) dmSchedule(180);   // text turns to the camera when it stops
}

// ---------- snapping: corners, edges and faces of buildings and generic models ----------
function dmPaths() {
  const s = new Set([...(groups.opt || []), ...(drawList("base") || []), ...(groups.gen || [])]);
  return [...s];
}
function dmBB(t) {
  const b = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  for (let i = 0; i + 2 < t.length; i += 3) { const x = t[i], y = t[i + 1], z = t[i + 2];
    if (x < b[0]) b[0] = x; if (y < b[1]) b[1] = y; if (z < b[2]) b[2] = z; if (x > b[3]) b[3] = x; if (y > b[4]) b[4] = y; if (z > b[5]) b[5] = z; }
  return b;
}
async function dmIndex() {
  if (dmIdx) return dmIdx;
  return dmIdxBusy ||= (async () => {
    if (!groupsLoaded) { try { await loadGroups(); } catch (e) { console.warn("dimensions groups", e); } }
    const paths = dmPaths(), tris = await trisOf(paths), m = new Map();
    paths.forEach((p, i) => { const t = tris[i]; if (t && t.length >= 9) m.set(p, { tri: t, bb: dmBB(t) }); });
    dmIdx = m; return m;
  })().finally(() => { dmIdxBusy = null; });
}
const dmV = (t, i) => [t[3 * i], t[3 * i + 1], t[3 * i + 2]];
function dmSegNear(p, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], l2 = dx * dx + dy * dy + dz * dz;
  const t = l2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy + (p[2] - a[2]) * dz) / l2)) : 0;
  const q = [a[0] + dx * t, a[1] + dy * t, a[2] + dz * t];
  return [Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]), t, q];
}
function dmTriNear(p, a, b, c) {                             // distance to a triangle's plane when the point lies over it, with weights
  const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
  let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const nl = Math.hypot(nx, ny, nz); if (nl < 1e-12) return null;
  nx /= nl; ny /= nl; nz /= nl;
  const d = (p[0] - a[0]) * nx + (p[1] - a[1]) * ny + (p[2] - a[2]) * nz, q = [p[0] - d * nx, p[1] - d * ny, p[2] - d * nz];
  const wx = q[0] - a[0], wy = q[1] - a[1], wz = q[2] - a[2], uu = ux * ux + uy * uy + uz * uz, uv = ux * vx + uy * vy + uz * vz, vv = vx * vx + vy * vy + vz * vz;
  const wu = wx * ux + wy * uy + wz * uz, wv = wx * vx + wy * vy + wz * vz, den = uv * uv - uu * vv; if (Math.abs(den) < 1e-18) return null;
  const s = (uv * wv - vv * wu) / den, t = (uv * wu - uu * wv) / den;
  if (s < -1e-4 || t < -1e-4 || s + t > 1 + 1e-4) return null;
  return [Math.abs(d), [1 - s - t, s, t], q];
}
// the nearest corner within r, else edge within 0.6 r, else a face within 15 cm; null = nothing near
function dmFind(m, p, r, only) {
  let best = null;
  for (const [path, e] of m) {
    if (only && path !== only) continue;
    const b = e.bb;
    if (p[0] < b[0] - r || p[0] > b[3] + r || p[1] < b[1] - r || p[1] > b[4] + r || p[2] < b[2] - r || p[2] > b[5] + r) continue;
    const t = e.tri, n = t.length / 3;
    for (let i = 0; i < n; i++) { const d = Math.hypot(t[3 * i] - p[0], t[3 * i + 1] - p[1], t[3 * i + 2] - p[2]);
      if (d < r && (!best || best.k !== "v" || d < best.d)) best = { k: "v", d, path, i: [i], n: t.length, p: dmV(t, i) }; }
    if (best?.k === "v") continue;
    for (let i = 0; i + 8 < t.length; i += 9) {
      const j = i / 3;
      for (const [u, w] of [[j, j + 1], [j + 1, j + 2], [j + 2, j]]) {
        const [d, f, q] = dmSegNear(p, dmV(t, u), dmV(t, w));
        if (d < 0.6 * r && (!best || (best.k === "e" && d < best.d) || best.k === "f")) best = { k: "e", d, path, i: [u, w], w: [1 - f, f], n: t.length, p: q };
      }
      if (best?.k === "e") continue;
      const h = dmTriNear(p, dmV(t, j), dmV(t, j + 1), dmV(t, j + 2));
      if (h && h[0] < 0.15 && (!best || (best.k === "f" && h[0] < best.d))) best = { k: "f", d: h[0], path, i: [j, j + 1, j + 2], w: h[1], n: t.length, p: h[2] };
    }
  }
  return best;
}
function dmAnchor(f, p) {
  if (!f) return { p: p.map(dmR) };
  const e = dmIdx?.get(f.path);
  return { p: f.p.map(dmR), path: f.path, k: f.k, i: f.i, w: f.w, n: f.n, bb: e ? e.bb.slice(0, 3).map(dmR) : null };
}
// where an anchored point is now: the same vertex numbers when the element still has as many; else the nearest corner / edge / face
// to the old point, carried by the move of the element's lowest corner
function dmResolve(a, t) {
  if (!a.path) return false;
  if (!t || t.length < 9) { if (!a.lost) { a.lost = true; return true; } return false; }
  const was = a.p.join(",");
  a.lost = false;
  if (t.length === a.n && a.i.every(i => 3 * i + 2 < t.length)) {
    const w = a.w || [1], p = [0, 0, 0];
    a.i.forEach((i, k) => { for (let c = 0; c < 3; c++) p[c] += t[3 * i + c] * w[k]; });
    a.p = p.map(dmR);
  } else {
    const bb = dmBB(t), sh = a.bb ? [bb[0] - a.bb[0], bb[1] - a.bb[1], bb[2] - a.bb[2]] : [0, 0, 0];
    const q = [a.p[0] + sh[0], a.p[1] + sh[1], a.p[2] + sh[2]], one = new Map([[a.path, { tri: t, bb }]]);
    const f = dmFind(one, q, 3) || dmFind(one, q, 50);
    if (f) { a.k = f.k; a.i = f.i; a.w = f.w; a.n = f.n; a.p = f.p.map(dmR); } else a.p = q.map(dmR);
    a.bb = bb.slice(0, 3).map(dmR);
  }
  if (a.bb && t.length === a.n) a.bb = dmBB(t).slice(0, 3).map(dmR);
  return a.p.join(",") !== was;
}
async function dmModelChanged() {
  if (!dmReady) return;
  dmIdx = null;
  let moved = 0;
  const paths = [...new Set(dm.dims.flatMap(x => [x.a.path, x.b.path]).filter(Boolean))];
  const tris = new Map((await pool(paths, 6, async p => [p, await triOf(p)])));
  for (const x of dm.dims) for (const a of [x.a, x.b]) if (a.path && dmResolve(a, tris.get(a.path))) moved++;
  if (paths.length) dmLog("model", { paths: paths.length, moved });
  if (moved) { dmSave(); renderDm(); dmSchedule(0); }
}

// ---------- picking in the 3D view ----------
async function dmRadius() {
  try { const c = await Forma.camera.getCurrent(); return Math.max(0.3, Math.min(6, 0.012 * Math.hypot(c.position.x - c.target.x, c.position.y - c.target.y, c.position.z - c.target.z))); } catch { return 1.5; }
}
async function dmPickOne(msg, r) {
  status(msg);
  let p; try { p = await Forma.designTool.getPoint(); } catch { p = undefined; }
  if (!p || !isFinite(p.x)) return null;
  const q = [p.x, p.y, p.z ?? 0], f = dmFind(dmIdx || new Map(), q, r);
  dmLog("pick", { at: q.map(dmR), snap: f ? { k: f.k, path: f.path, d: dmR(f.d) } : null });
  return dmAnchor(f, q);
}
async function dmMarker(pts) {
  const old = dmMarkIds; dmMarkIds = [];
  if (pts.length) {
    const s = Math.max(0.15, (await dmRadius()) * 0.25), out = [];
    for (const p of pts) dmBox(out, p, s);
    const g = faceGeometry([new Float32Array(out)]);
    for (const c of toChunks(g.pos, g.nor, "#ff2d55")) dmMarkIds.push(await sendMesh(c));
  }
  for (const id of old) { try { await Forma.render.remove({ id }); } catch {} }
}
function dmBox(out, p, h) {
  const v = (x, y, z) => [p[0] + x * h, p[1] + y * h, p[2] + z * h], q = (a, b, c, d) => out.push(...a, ...b, ...c, ...a, ...c, ...d);
  q(v(-1,-1,-1), v(1,-1,-1), v(1,-1,1), v(-1,-1,1)); q(v(1,-1,-1), v(1,1,-1), v(1,1,1), v(1,-1,1)); q(v(1,1,-1), v(-1,1,-1), v(-1,1,1), v(1,1,1));
  q(v(-1,1,-1), v(-1,-1,-1), v(-1,-1,1), v(-1,1,1)); q(v(-1,-1,1), v(1,-1,1), v(1,1,1), v(-1,1,1)); q(v(-1,-1,-1), v(-1,1,-1), v(1,1,-1), v(1,-1,-1));
}
async function dmPickRaw(msg) {
  status(msg);
  let p; try { p = await Forma.designTool.getPoint(); } catch { p = undefined; }
  return p && isFinite(p.x) ? [p.x, p.y, p.z ?? 0] : null;
}
// the two ends of the measured line in 3D (before any offset), per type
function dmEnds(x) {
  const A = x.a.p, B = x.b.p;
  if (x.type === "h") { const z = Math.max(A[2], B[2]); return [[A[0], A[1], z], [B[0], B[1], z]]; }
  if (x.type === "v") return [[A[0], A[1], A[2]], [A[0], A[1], B[2]]];
  return [A.slice(), B.slice()];
}
// offset of the dimension line: from the measured line to point C, square to the line (level for Plan and Height)
function dmOffVec(x, C) {
  const [P, Q] = dmEnds(x), d = nrm3(sub3(Q, P)); if (!d) return null;
  let v = sub3(C, P);
  if (x.type !== "al") v[2] = 0;
  const k = dot3(v, d); v = [v[0] - d[0] * k, v[1] - d[1] * k, v[2] - d[2] * k];
  if (x.type !== "al") v[2] = 0;
  return len3(v) < 1e-3 ? null : v.map(dmR);
}
// the offset vector to use now (points may have moved): square to the line again; plan = level part only
function dmOffNow(x, P, Q, plan) {
  if (!x.ov) return null;
  const d = nrm3(sub3(Q, P)); if (!d) return null;
  let v = x.ov.slice(); if (plan) v[2] = 0;
  const k = dot3(v, d); v = [v[0] - d[0] * k, v[1] - d[1] * k, v[2] - d[2] * k];
  return v;
}
// the dimension line itself (after the offset), in 3D
function dmLine(x) {
  const [P, Q] = dmEnds(x), O = dmOffNow(x, P, Q, false) || [0, 0, 0];
  return [add3(P, O), add3(Q, O)];
}
const DM_SNAPN = { v: "corner", e: "edge", f: "face" };
async function dmMeasure() {
  if (dmTool) return;
  dmTool = true; renderDm();
  try {
    status("Dimensions: reading corners to snap to…");
    await dmIndex();
    const r = await dmRadius();
    const g = dmGroup();
    const make = (a, b, ov) => {
      dmMark();
      const x = { id: dmUid(), gid: g.id, on: true, type: dm.type, a: JSON.parse(JSON.stringify(a)), b: JSON.parse(JSON.stringify(b)), st: {} };
      if (ov) x.ov = ov;
      dm.dims.push(x); g.open = true;
      dmSave(); renderDm(); dmSchedule(0);
      return x;
    };
    // 1st point, 2nd point, 3rd click = where the dimension line goes; then each further click continues from the last point
    // on the same line (chain); Esc stops. Esc at the 3rd click keeps the dimension on the points (no offset).
    const A = await dmPickOne("Dimensions: click the first point (snaps to corners, edges and faces). Esc stops.", r);
    if (A) {
      await dmMarker([A.p]);
      const B = await dmPickOne(`Dimensions: first point on ${A.path ? DM_SNAPN[A.k] : "nothing (stays put)"}. Click the second point. Esc stops.`, r);
      if (B && Math.hypot(B.p[0] - A.p[0], B.p[1] - A.p[1], B.p[2] - A.p[2]) >= 1e-3) {
        await dmMarker([A.p, B.p]);
        const C = await dmPickRaw("Dimensions: click where the dimension line goes (its offset). Esc: on the points.");
        const tmp = { type: dm.type, a: A, b: B };
        const ov = C ? dmOffVec(tmp, C) : null;
        let x = make(A, B, ov), last = B;
        if (C) for (;;) {
          await dmMarker([last.p]);
          const nx = await dmPickOne("Dimensions: click the next point to continue the chain on the same line. Esc stops.", r);
          if (!nx || Math.hypot(nx.p[0] - last.p[0], nx.p[1] - last.p[1], nx.p[2] - last.p[2]) < 1e-3) break;
          // keep the line where it is: the offset is measured again from the new pair to the previous line
          const L = dmLine(x, true), C2 = L ? L[1] : null;
          x = make(last, nx, C2 ? dmOffVec({ type: dm.type, a: last, b: nx }, C2) : ov); last = nx;
        }
      }
    }
    status(`Dimensions: ${dm.dims.length} in all.`);
  } catch (e) { console.warn("dimensions", e); status("Dimensions: " + e.message); }
  finally { await dmMarker([]); dmTool = false; renderDm(); }
}
async function dmRepick(x, end) {
  if (dmTool) return;
  dmTool = true; renderDm();
  try {
    await dmIndex();
    await dmMarker([x[end === "a" ? "b" : "a"].p]);
    const a = await dmPickOne(`Dimensions: click the new ${end === "a" ? "first" : "second"} point. Esc keeps the old one.`, await dmRadius());
    if (a) { dmMark(); x[end] = a; dmSave(); dmSchedule(0); status("Dimensions: point changed."); } else status("Dimensions: kept.");
  } finally { await dmMarker([]); dmTool = false; renderDm(); }
}

// ---------- stroke font: cap height 1, polylines ----------
const dmArc = (cx, cy, rx, ry, a0, a1, n = 12) => { const o = []; for (let k = 0; k <= n; k++) { const a = (a0 + (a1 - a0) * k / n) * Math.PI / 180; o.push([cx + rx * Math.cos(a), cy + ry * Math.sin(a)]); } return o; };
const DM_SIX = [dmArc(.3, .3, .29, .3, 0, 360, 20), [[.02, .34], [.08, .66], [.22, .9], [.46, 1]]];
const DM_FONT = {
  "0": { a: .6, s: [dmArc(.3, .5, .29, .5, 0, 360, 22)] },
  "1": { a: .6, s: [[[.1, .78], [.34, 1], [.34, 0]]] },
  "2": { a: .6, s: [[...dmArc(.3, .7, .28, .3, 165, -40, 10), [.02, 0], [.6, 0]]] },
  "3": { a: .6, s: [dmArc(.3, .74, .26, .26, 150, -90, 10), dmArc(.3, .26, .29, .26, 90, -150, 11)] },
  "4": { a: .6, s: [[[.46, 0], [.46, 1], [0, .3], [.62, .3]]] },
  "5": { a: .6, s: [[[.55, 1], [.1, 1], [.06, .56], ...dmArc(.3, .33, .29, .33, 130, -150, 12)]] },
  "6": { a: .6, s: DM_SIX },
  "7": { a: .6, s: [[[0, 1], [.6, 1], [.18, 0]]] },
  "8": { a: .6, s: [dmArc(.3, .75, .24, .25, 0, 360, 16), dmArc(.3, .26, .29, .26, 0, 360, 18)] },
  "9": { a: .6, s: DM_SIX.map(L => L.map(([x, y]) => [.6 - x, 1 - y])) },
  ".": { a: .2, s: [[[.08, .05], [.08, .07]]] },
  ",": { a: .2, s: [[[.1, .08], [.1, .05], [.03, -.14]]] },
  "-": { a: .5, s: [[[.06, .45], [.42, .45]]] },
  "m": { a: .75, s: [[[0, 0], [0, .6]], [[0, .42], ...dmArc(.17, .42, .17, .17, 160, 0, 6), [.34, 0]], [[.34, .42], ...dmArc(.51, .42, .17, .17, 160, 0, 6), [.68, 0]]] },
  " ": { a: .35, s: [] },
};
const DM_GAP = .22;
const dmTextW = s => { let w = 0; for (const ch of s) w += (DM_FONT[ch]?.a ?? .5) + DM_GAP; return Math.max(0, w - DM_GAP); };

// ---------- geometry: flat strips in a plane, both sides ----------
const add3 = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const sub3 = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross3 = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const len3 = a => Math.hypot(a[0], a[1], a[2]);
const nrm3 = a => { const l = len3(a); return l > 1e-12 ? [a[0] / l, a[1] / l, a[2] / l] : null; };
function dmQuad(out, a, b, c, d) { out.push(...a, ...b, ...c, ...a, ...c, ...d, ...a, ...c, ...b, ...a, ...d, ...c); }   // both sides
function dmStrip(out, a, b, w, n) {                         // a strip from a to b, w wide, lying in the plane with normal n
  const t = nrm3(sub3(b, a)); if (!t) return;
  let s = nrm3(cross3(n, t)); if (!s) s = nrm3(cross3([0, 0, 1], t)) || [1, 0, 0];
  const h = w / 2, a0 = add3(a, t, -h), b0 = add3(b, t, h);
  dmQuad(out, add3(a0, s, -h), add3(b0, s, -h), add3(b0, s, h), add3(a0, s, h));
}
function dmPoly(out, c, pts) { for (let i = 0; i < pts.length; i++) { const p = pts[i], q = pts[(i + 1) % pts.length]; out.push(...c, ...p, ...q, ...c, ...q, ...p); } }   // fan, both sides
// text: origin = start of the baseline; d = along, u = up, n = normal; h = cap height
function dmText(out, s, o, d, u, n, h) {
  const w = 0.12 * h; let x = 0;
  for (const ch of s) {
    const g = DM_FONT[ch] || DM_FONT["-"];
    for (const L of g.s) {
      const P = L.map(([gx, gy]) => add3(add3(o, d, (x + gx) * h), u, gy * h));
      for (let i = 0; i + 1 < P.length; i++) dmStrip(out, P[i], P[i + 1], w, n);
      if (P.length === 2 && len3(sub3(P[1], P[0])) < w) dmStrip(out, add3(P[0], d, -w / 2), add3(P[0], d, w / 2), w * 1.5, n);
    }
    x += g.a + DM_GAP;
  }
}
function dmRound(out, c, d, u, W, H, r) {                    // rounded rectangle centred at c, W along d, H along u
  r = Math.min(r, W / 2, H / 2); const pts = [];
  const corner = (sx, sy, a0) => { for (let k = 0; k <= 4; k++) { const a = (a0 + 90 * k / 4) * Math.PI / 180;
    pts.push(add3(add3(c, d, sx * (W / 2 - r) + r * Math.cos(a)), u, sy * (H / 2 - r) + r * Math.sin(a))); } };
  corner(1, 1, 0); corner(-1, 1, 90); corner(-1, -1, 180); corner(1, -1, 270);
  dmPoly(out, c, pts);
}
// one dimension: { line: [numbers], bg: [numbers] } (triangles) in this view
function dmGeom(x, st, plan, zTop, cam) {
  const A = x.a.p, B = x.b.p, line = [], bg = [], sz = st.size, lw = st.lw, val = dmValue(x), txt = dmFmt(val, st);
  let P, Q, n, ext = [];
  if (plan) {
    n = [0, 0, 1];
    if (x.type === "v") {                                  // a height has no line in plan: its value at the second point
      P = Q = [B[0], B[1], zTop];
    } else { P = [A[0], A[1], zTop]; Q = [B[0], B[1], zTop]; }
  } else {
    if (x.type === "h") { const z = Math.max(A[2], B[2]); P = [A[0], A[1], z]; Q = [B[0], B[1], z]; ext.push([A, P], [B, Q]); }
    else if (x.type === "v") { P = [A[0], A[1], A[2]]; Q = [A[0], A[1], B[2]]; ext.push([B, Q]); }
    else { P = A.slice(); Q = B.slice(); }
    const mid = [(P[0] + Q[0]) / 2, (P[1] + Q[1]) / 2, (P[2] + Q[2]) / 2], cp = cam ? [cam.position.x, cam.position.y, cam.position.z] : add3(mid, [0, -50, 30]);
    const d0 = nrm3(sub3(Q, P)), v = sub3(cp, mid);
    n = d0 ? nrm3(sub3(v, [d0[0] * dot3(v, d0), d0[1] * dot3(v, d0), d0[2] * dot3(v, d0)])) : nrm3(v);
    n ||= [0, 0, 1];
  }
  let d0 = nrm3(sub3(Q, P));
  const single = !d0;
  if (!d0) d0 = plan ? [1, 0, 0] : nrm3(cross3([0, 0, 1], n)) || [1, 0, 0];
  // reading direction: left to right on the screen
  let sr;
  if (plan) { const f = cam ? [cam.target.x - cam.position.x, cam.target.y - cam.position.y, 0] : [0, 0, 0]; const up = nrm3(f) || [0, 1, 0]; sr = [up[1], -up[0], 0]; }
  else { const f = cam ? [cam.target.x - cam.position.x, cam.target.y - cam.position.y, cam.target.z - cam.position.z] : [0, 1, -0.5]; sr = nrm3(cross3(f, [0, 0, 1])) || [1, 0, 0]; }
  let d = d0.slice();
  if (Math.abs(dot3(d, sr)) > 0.2) { if (dot3(d, sr) < 0) d = d.map(c => -c); } else if (d[2] < -1e-6 || (Math.abs(d[2]) < 1e-6 && dot3(d, plan ? [0, 1, 0] : [0, 0, 1]) < 0)) d = d.map(c => -c);
  const u = nrm3(cross3(n, d)) || [0, 1, 0];
  const w = nrm3(cross3(n, d0)) || u;                       // offset side: left of first -> second point
  const O = single ? [0, 0, 0] : dmOffNow(x, P, Q, plan) || add3([0, 0, 0], w, st.off || 0), off = len3(O), od = nrm3(O) || w;
  const P1 = add3(P, O), Q1 = add3(Q, O);
  if (!single) {
    dmStrip(line, P1, Q1, lw, n);
    if (off > 1e-3) { const e = 0.3 * sz, gap = Math.min(off * 0.25, 0.2 * sz);
      dmStrip(line, add3(P, od, gap), add3(P1, od, e), lw * 0.7, n); dmStrip(line, add3(Q, od, gap), add3(Q1, od, e), lw * 0.7, n); }
    for (const [E, s] of [[P1, -1], [Q1, 1]]) {
      if (st.ends === "arrow") { const tip = E, base = add3(E, d0, -s * 0.6 * sz); dmPoly(line, base, [tip, add3(base, w, 0.17 * sz), add3(base, w, -0.17 * sz)]); }
      else if (st.ends === "dot") { const pts = []; for (let k = 0; k < 12; k++) { const a = k * Math.PI / 6; pts.push(add3(add3(E, d0, 0.16 * sz * Math.cos(a)), w, 0.16 * sz * Math.sin(a))); } dmPoly(line, E, pts); }
      else { const k = nrm3(add3(d0, w)) || d0; dmStrip(line, add3(E, k, -0.32 * sz), add3(E, k, 0.32 * sz), lw * 1.8, n); }
    }
  }
  for (const [a, b] of ext) if (len3(sub3(a, b)) > 0.05) dmStrip(line, a, b, lw * 0.6, n);
  // text
  const tw = dmTextW(txt) * sz, mid = [(P1[0] + Q1[0]) / 2, (P1[1] + Q1[1]) / 2, (P1[2] + Q1[2]) / 2];
  const c = st.bg || single ? mid : add3(mid, u, 0.35 * sz + sz / 2);
  const o = add3(add3(c, d, -tw / 2), u, -sz / 2);
  if (st.bg) dmRound(bg, add3(c, n, plan ? 0.03 : 0.02), d, u, tw + 0.6 * sz, 1.6 * sz, 0.4 * sz);
  dmText(line, txt, add3(o, n, st.bg ? (plan ? 0.06 : 0.04) : 0.01), d, u, n, sz);
  return { line, bg };
}
function dmTop() {                                          // plan view: above everything known
  let z = -Infinity;
  if (dmIdx) for (const e of dmIdx.values()) if (e.bb[5] > z) z = e.bb[5];
  for (const x of dm.dims) for (const a of [x.a, x.b]) if (a.p[2] > z) z = a.p[2];
  if (!isFinite(z)) z = 0;
  let top = z + 25;
  if (dmCam && dmPlanNow && dmCam.position.z > z + 2) top = Math.min(top, dmCam.position.z - Math.max(1, 0.1 * (dmCam.position.z - z)));
  return top;
}

// ---------- drawing ----------
function dmSchedule(ms = 60) { if (!dmReady) return; clearTimeout(dmDrawT); dmDrawT = setTimeout(dmFlush, ms); }
async function dmFlush() {
  if (dmRunning) { dmAgain = true; return; }
  dmRunning = true;
  try {
    const shown = dm.dims.filter(dmShown);
    if (dmPlanNow && shown.length && !dmIdx) dmIndex().then(() => dmSchedule(0)).catch(() => {});   // the height of the model, to lie above it
    const zTop = dmTop(), byCol = new Map(), put = (col, arr) => { if (!arr.length) return; let a = byCol.get(col); if (!a) byCol.set(col, a = []); for (let i = 0; i < arr.length; i++) a.push(arr[i]); };
    for (const x of shown) {
      const st = dmStyle(x), g = dmGeom(x, st, dmPlanNow, zTop, dmCam);
      put(st.col, g.line); if (st.bg) put("bg" + st.bgc, g.bg);
    }
    const ids = [];
    for (const k of [...byCol.keys()].sort((a, b) => a.startsWith("bg") === b.startsWith("bg") ? 0 : a.startsWith("bg") ? -1 : 1)) {
      const geo = faceGeometry([new Float32Array(byCol.get(k))]), col = k.startsWith("bg") ? k.slice(2) : k;
      for (const c of toChunks(geo.pos, geo.nor, col)) ids.push(await sendMesh(c));
    }
    const old = dmIds; dmIds = ids;
    for (const id of old) { try { await Forma.render.remove({ id }); } catch {} }
  } catch (e) { console.warn("dimensions draw", e); dmLog("draw-error", String(e?.message || e)); }
  finally { dmRunning = false; if (dmAgain) { dmAgain = false; dmSchedule(0); } }
}
function dmAfterWipe() { dmIds = []; dmMarkIds = []; dmSchedule(0); }

// ---------- the panel ----------
const dmSel = (k, v, opts) => `<select data-k="${k}">${opts.map(([a, b]) => `<option value="${a}"${String(a) === String(v) ? " selected" : ""}>${b}</option>`).join("")}</select>`;
const dmSeg = (k, v, opts) => `<div class="seg mini dmseg" data-k="${k}">${opts.map(([a, b]) => `<button data-v="${a}" class="${String(a) === String(v) ? "on" : ""}">${b}</button>`).join("")}</div>`;
// style fields of one level: t = "g" (global), "grp:<id>" or "dim:<id>"
function dmFields(t, bare) {
  let lv = dmLevel(t), own = t === "g" ? dm.g : lv.st, s = t === "g" ? dm.g : t.startsWith("grp:") ? dmStyle(lv) : dmStyle(lv);
  const ovl = t.startsWith("dim:") && lv.ov ? dmR(len3(lv.ov)) : null;
  if (ovl != null) { own = { ...own, off: ovl }; s = { ...s, off: ovl }; }
  const mark = k => t !== "g" && own[k] != null ? ` <button class="dmreset" data-reset="${k}" title="Back to ${t.startsWith("dim:") ? "the group's" : "the global"} setting">↺</button>` : "";
  const lab = (k, n, tip) => `<span class="lbl${t !== "g" && own[k] != null ? " dmown" : ""}"${tip ? ` title="${tip}"` : ""}>${n}${mark(k)}</span>`;
  const roundN = DM_ROUND.map(v => [v, String(v).replace(".", dm.g.dec === "," ? "," : ".")]);
  let h = bare ? "" : `<div class="dmf" data-t="${t}">`;
  h += `<div class="row">${lab("view", "View", "2D: only in plan view (orthographic, looking down). 3D: only in 3D views. Both: in both")}${dmSeg("view", s.view, [["2d", "2D"], ["3d", "3D"], ["both", "Both"]])}</div>`;
  h += `<div class="row">${lab("col", "Colour")}<input type="color" data-k="col" value="${s.col}"></div>`;
  h += `<div class="row">${lab("size", "Text size", "Height of the numbers, in metres")}<span class="inline"><input type="number" class="num" data-k="size" value="${s.size}" step="0.1" min="0.05"><span class="unit">m</span></span></div>`;
  h += `<div class="row">${lab("lw", "Line width")}<span class="inline"><input type="number" class="num" data-k="lw" value="${s.lw}" step="0.01" min="0.005"><span class="unit">m</span></span></div>`;
  h += `<div class="row">${lab("bg", "Background", "A rounded box behind the number")}<input type="color" data-k="bgc" value="${s.bgc}"${s.bg ? "" : ' class="dmdim"'}><label class="switch"><input type="checkbox" data-k="bg"${s.bg ? " checked" : ""}><span></span></label></div>`;
  h += `<div class="row">${lab("round", "Rounding")}${dmSel("round", s.round, roundN)}</div>`;
  h += `<div class="row">${lab("off", "Offset", "Distance of the dimension line from the measured points. Set by the 3rd click when measuring; for dimensions without one: to the left of first → second point, negative = right")}<span class="inline"><input type="number" class="num" data-k="off" value="${s.off}" step="0.5"><span class="unit">m</span></span></div>`;
  if (t === "g") {
    h += `<div class="row"><span class="lbl">Decimal mark</span>${dmSeg("dec", dm.g.dec, [[",", "0,1"], [".", "0.1"]])}</div>`;
    h += `<div class="row"><span class="lbl">Unit after the number</span><label class="switch"><input type="checkbox" data-k="unit"${dm.g.unit ? " checked" : ""}><span></span></label></div>`;
    h += `<div class="row"><span class="lbl">Ends</span>${dmSeg("ends", dm.g.ends, [["tick", "Tick"], ["arrow", "Arrow"], ["dot", "Dot"]])}</div>`;
    h += `<div class="row"><span class="lbl" title="Auto: plan view when the camera is orthographic and looks straight down (within 15°)">Plan view</span>${dmSeg("plan", dm.g.plan, [["auto", "Auto"], ["plan", "Plan"], ["3d", "3D"]])}</div>`;
  }
  if (t.startsWith("dim:")) {
    h += `<div class="row"><span class="lbl">Type</span>${dmSeg("type", lv.type, Object.entries(DM_TYPES))}</div>`;
    h += `<div class="row"><span class="lbl">Group</span>${dmSel("gid", lv.gid, dm.groups.map(g => [g.id, dmEsc(g.name)]))}</div>`;
    const sn = a => a.path ? (a.lost ? "element gone" : DM_SNAPN[a.k]) : "free";
    h += `<div class="row"><span class="lbl" title="What each point follows">Points <span class="src">${sn(lv.a)} · ${sn(lv.b)}</span></span><span class="inline"><button class="btn" data-act="pickA" title="Pick the first point again">1st</button><button class="btn" data-act="pickB" title="Pick the second point again">2nd</button></span></div>`;
  }
  return bare ? h : h + "</div>";
}
function dmLevel(t) {
  if (t === "g") return dm;
  const [k, id] = t.split(":");
  return k === "grp" ? dm.groups.find(g => g.id === id) : dm.dims.find(x => x.id === id);
}
function renderDmMode() { const e = $("dm_mode"); if (e) { e.textContent = dmPlanNow ? "plan" : "3D"; e.title = dmPlanNow ? "The view is a plan view now: 2D dimensions are shown" : "The view is a 3D view now: 3D dimensions are shown"; } }
function renderDm() {
  if (!$("dm_list")) return;
  $("dm_count").textContent = dm.dims.length ? String(dm.dims.length) : "";
  $("dm_on").checked = dm.on !== false;
  $("dm_undo").disabled = !dmUndo.length;
  $("dm_new").disabled = dmTool; $("dm_new").textContent = dmTool ? "Measuring…" : "Measure";
  document.querySelectorAll("#dm_type button").forEach(b => b.classList.toggle("on", b.dataset.v === dm.type));
  const gs = $("dm_set"); if (gs && !gs.contains(document.activeElement)) gs.innerHTML = dmFields("g", true);
  renderDmMode();
  if (dm.dims.length && !dm.groups.length) dmGroup();
  let h = "";
  for (const g of dm.groups) {
    const list = dm.dims.filter(x => x.gid === g.id), cur = g.id === dm.cur, v = dmStyle(g).view;
    h += `<div class="dmg${cur ? " cur" : ""}${g.on === false ? " offrow" : ""}" data-g="${g.id}">`;
    h += `<div class="dmrow dmghead" data-act="cur" title="New dimensions go into the highlighted group"><span class="chev" data-act="open">${g.open ? "⌄" : "›"}</span>`;
    h += `<button class="eye${g.on === false ? " dmoff" : ""}" data-act="geye" title="Show or hide the group">${EYE}</button>`;
    h += `<b class="dmname" data-act="ren" title="Double-click to rename">${dmEsc(g.name)}</b><span class="src">${list.length}</span>`;
    h += `<button class="dmv" data-act="gview" title="Shown in: 2D = plan view only, 3D = 3D views only, 2D+3D = both. Click to change">${v === "both" ? "2D+3D" : v.toUpperCase()}</button>`;
    h += `<button class="eye${dmOpenSet === "grp:" + g.id ? " act" : ""}" data-act="gset" title="Group settings: width, size, rounding, colours">${GEAR}</button>`;
    h += `<button class="icon" data-act="gdel" title="${dmDel === "grp:" + g.id ? "Click again: delete the group and its dimensions" : "Delete the group"}"${dmDel === "grp:" + g.id ? ' style="background:#ff3b30;color:#fff"' : ""}>×</button></div>`;
    if (dmOpenSet === "grp:" + g.id) h += `<div class="det dmdet">${dmFields("grp:" + g.id)}</div>`;
    if (g.open) for (const x of list) {
      const st = dmStyle(x), lost = x.a.lost || x.b.lost, own = Object.values(x.st).some(v => v != null) || !!x.ov;
      h += `<div class="dmrow dmd${x.on === false ? " offrow" : ""}" data-d="${x.id}"><button class="eye${x.on === false ? " dmoff" : ""}" data-act="deye" title="Show or hide">${EYE}</button>`;
      h += `<span class="sw" style="background:${st.col}"></span><span class="dmval">${dmEsc(dmFmt(dmValue(x), st))}</span><span class="src" title="${DM_TYPES[x.type]}">${x.type === "al" ? "↗" : x.type === "h" ? "↔" : "↕"}</span>`;
      if (lost) h += `<span class="dmlost" title="An element a point was snapped to is gone; the point stays where it was">!</span>`;
      if (x.st.view != null) h += `<span class="src">${st.view.toUpperCase()}</span>`;
      h += `<span style="flex:1"></span><button class="eye${dmOpenSet === "dim:" + x.id ? " act" : ""}${own ? " dmhas" : ""}" data-act="dset" title="Settings of this dimension">${GEAR}</button>`;
      h += `<button class="icon" data-act="ddel" title="Delete">×</button></div>`;
      if (dmOpenSet === "dim:" + x.id) h += `<div class="det dmdet">${dmFields("dim:" + x.id)}</div>`;
    }
    h += `</div>`;
  }
  const L = $("dm_list"); if (!L.contains(document.activeElement) || !document.activeElement.matches("input,select")) L.innerHTML = h || "";
}
function dmApply(t, k, v, live) {
  const lv = dmLevel(t); if (!lv) return;
  dmMark(t + k);
  if (t === "g") dm.g[k] = v;
  else if (k === "type" || k === "gid") lv[k] = v;
  else if (k === "off" && lv.ov) { const l = len3(lv.ov) || 1; if (Math.abs(v) < 1e-3) delete lv.ov; else lv.ov = lv.ov.map(c => dmR(c / l * v)); }
  else lv.st[k] = v;
  dmSave(); dmSchedule(live ? 120 : 0);
  if (!live) { try { if ($("dm_card").contains(document.activeElement)) document.activeElement.blur(); } catch {} renderDm(); }
}
function dmWire() {
  $("dm_new").onclick = () => dmMeasure();
  $("dm_undo").onclick = () => dmUndoLast();
  $("dm_on").onchange = e => { dm.on = e.target.checked; dmSave(); dmSchedule(0); };
  $("dm_addg").onclick = () => { dmMark(); const g = { id: dmUid(), name: "Group " + (dm.groups.length + 1), on: true, open: true, st: {} }; dm.groups.push(g); dm.cur = g.id; dmSave(); renderDm(); };
  document.querySelectorAll("#dm_type button").forEach(b => b.onclick = () => { dm.type = b.dataset.v; dmSave(); renderDm(); });
  const card = $("dm_card");
  const val = el => el.type === "checkbox" ? el.checked : el.type === "number" ? parseFloat(String(el.value).replace(",", ".")) : el.dataset.k === "round" ? parseFloat(el.value) : el.value;
  card.addEventListener("input", e => {
    const el = e.target, f = el.closest(".dmf"); if (!f || !el.dataset.k) return;
    if (el.type === "number") { const v = val(el); if (!isFinite(v)) return; clearTimeout(el._t); el._t = setTimeout(() => dmApply(f.dataset.t, el.dataset.k, v, true), 350); }
    else if (el.type === "color") dmApply(f.dataset.t, el.dataset.k, el.value, true);
  });
  card.addEventListener("change", e => {
    const el = e.target, f = el.closest(".dmf"); if (!f || !el.dataset.k) return;
    const v = val(el); if (el.type === "number" && !isFinite(v)) return;
    clearTimeout(el._t); dmApply(f.dataset.t, el.dataset.k, el.type === "number" ? Math.max(el.dataset.k === "off" ? -1e3 : 0.001, v) : v, false);
  });
  card.addEventListener("click", e => {
    const sb = e.target.closest(".dmseg button");
    if (sb) { const f = sb.closest(".dmf"); dmApply(f.dataset.t, sb.parentElement.dataset.k, sb.dataset.v, false); if (sb.parentElement.dataset.k === "plan") dmCamUse(dmCam || {}); return; }
    const rs = e.target.closest("[data-reset]");
    if (rs) { const t = rs.closest(".dmf").dataset.t, lv = dmLevel(t); dmMark(); delete lv.st[rs.dataset.reset]; if (rs.dataset.reset === "off") delete lv.ov; dmSave(); renderDm(); dmSchedule(0); return; }
    const b = e.target.closest("[data-act]"); if (!b) return;
    const act = b.dataset.act, gEl = b.closest("[data-g]"), dEl = b.closest("[data-d]");
    const g = gEl && dm.groups.find(q => q.id === gEl.dataset.g), x = dEl && dm.dims.find(q => q.id === dEl.dataset.d);
    if (act !== "gdel" && act !== "ddel") dmDel = null;
    if (act === "pickA" || act === "pickB") { const t = b.closest(".dmf").dataset.t, d = dmLevel(t); if (d) dmRepick(d, act === "pickA" ? "a" : "b"); return; }
    if (x) {
      if (act === "deye") { dmMark(); x.on = x.on === false; dmSave(); dmSchedule(0); }
      else if (act === "dset") dmOpenSet = dmOpenSet === "dim:" + x.id ? null : "dim:" + x.id;
      else if (act === "ddel") { dmMark(); dm.dims = dm.dims.filter(q => q !== x); if (dmOpenSet === "dim:" + x.id) dmOpenSet = null; dmSave(); dmSchedule(0); }
      renderDm(); return;
    }
    if (!g) return;
    if (act === "geye") { dmMark(); g.on = g.on === false; dmSave(); dmSchedule(0); }
    else if (act === "open") { g.open = !g.open; dmSave(); e.stopPropagation(); }
    else if (act === "gview") { dmMark(); const v = dmStyle(g).view, nx = v === "both" ? "2d" : v === "2d" ? "3d" : "both"; g.st.view = nx; dmSave(); dmSchedule(0); }
    else if (act === "gset") dmOpenSet = dmOpenSet === "grp:" + g.id ? null : "grp:" + g.id;
    else if (act === "gdel") {
      if (dmDel !== "grp:" + g.id) { dmDel = "grp:" + g.id; renderDm(); setTimeout(() => { if (dmDel === "grp:" + g.id) { dmDel = null; renderDm(); } }, 3000); return; }
      dmMark(); dm.groups = dm.groups.filter(q => q !== g); dm.dims = dm.dims.filter(q => q.gid !== g.id); dmDel = null; if (dm.cur === g.id) dm.cur = dm.groups[0]?.id || null; dmSave(); dmSchedule(0);
    }
    else if (act === "cur" || act === "ren") dm.cur = g.id;
    renderDm();
  });
  card.addEventListener("dblclick", e => {
    const n = e.target.closest(".dmname"); if (!n) return;
    const g = dm.groups.find(q => q.id === n.closest("[data-g]").dataset.g); if (!g) return;
    const inp = document.createElement("input"); inp.className = "txt"; inp.value = g.name; n.replaceWith(inp); inp.focus(); inp.select();
    const done = ok => { if (ok && inp.value.trim() && inp.value.trim() !== g.name) { dmMark(); g.name = inp.value.trim(); dmSave(); } inp.blur(); renderDm(); };
    inp.onkeydown = ev => { if (ev.key === "Enter") done(true); if (ev.key === "Escape") done(false); };
    inp.onblur = () => done(true);
  });
}
let dmReady = false;
async function dmInit() {
  if (PLAN_VIEW || /[?&]view=/.test(location.search) || !$("dm_list")) return;
  dmWire();
  beforeSwitch.push(dmSaveNow);
  await dmLoad();
  dmReady = true;
  try { dmCamUse(await Forma.camera.getCurrent()); } catch {}
  try { await Forma.camera.subscribe(c => dmCamUse(c)); } catch (e) { console.warn("dimensions camera", e); }
  renderDm(); dmSchedule(0);
  // the points follow their elements: check once the model is read (the saved points may be older than the model)
  setTimeout(() => dmModelChanged().catch(e => console.warn("dimensions", e)), 1500);
  if (DM_DEV) window.__dm = { get dm() { return dm; }, dmGeom, dmStyle, dmFmt, dmValue, dmFind, dmIndex, dmResolve, get planNow() { return dmPlanNow; }, get ids() { return dmIds; }, dmTop, dmModelChanged };
}
if (/[?&]view=constraint/.test(location.search)) csInit().catch(e => console.warn("constraint window", e));   // the constraint menu in its own window: only that
else {
schedule("start", "opt", "base", "veg", "above", "dist", "ao", "fx", "gen", "cut");
if (!PLAN_VIEW) gisInit().catch(e => console.warn("gis init", e));
ldInit().catch(e => console.warn("landscape init", e));
csInit().catch(e => console.warn("constraint init", e));
tpInit().catch(e => console.warn("terrain pads init", e));
dmInit().catch(e => console.warn("dimensions init", e));
fpInit().catch(e => console.warn("floor plans init", e));
}
