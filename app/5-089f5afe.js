// ---------- colour by function ----------
// units come from Forma's floor plans (graphBuilding): each space has a polygon, a level height and the unit's function / program
const PROGRAM_NAMES = { CORE: "Core / staircase", CORRIDOR: "Corridor", LIVING_UNIT: "Living unit", PARKING: "Parking",
  apartment: "Apartment", office: "Office", store: "Store" };
const PROGRAM_COLOURS = { CORE: "#ff3b30", CORRIDOR: "#ffcc00", PARKING: "#8e8e93", LIVING_UNIT: "#5ac8fa" };
const fnData = {};      // layer -> { spaces: [{ item, ring:[[x,y,z]...] (world), top }], items: {id:{name,col}} }

const applyM = (m, p) => [m[0]*p[0] + m[4]*p[1] + m[8]*p[2] + m[12], m[1]*p[0] + m[5]*p[1] + m[9]*p[2] + m[13], m[2]*p[0] + m[6]*p[1] + m[10]*p[2] + m[14]];

// floor plans of one building as read from Forma; kept until that building changes
const planCache = new Map();
async function readPlans(path) {
  const out = [];
  try {
    const { element, elements } = await ask(Forma.elements.getByPath({ path, recursive: true }));
    // a function can also be set on the building itself (no units needed): it is passed down to its floor plans,
    // and a building without floor plans is coloured as a whole
    const walk = async (el, p, depth, fn) => {
      if (!el || depth > 6) return;
      fn = el.properties?.functionId || el.properties?.function || fn;
      if (fn && !out.fn) out.fn = fn;
      if (depth > 0 && el.representations && Object.keys(el.representations).length) (out.kids ||= []).push(p);
      if (el.representations?.graphBuilding) {
        const gb = (await ask(Forma.elements.representations.graphBuilding({ urn: el.urn })))?.data;
        if (gb) out.push({ gb, fn, M: (await ask(Forma.elements.getWorldTransform({ path: p }))).transform });
      }
      for (const c of el.children || []) await walk(elements?.[c.urn], p + "/" + c.key, depth + 1, fn);
    };
    await walk(element, path, 0, null);
  } catch (e) { console.warn("floor plan failed", path, e); out.failed = true; }
  return out;
}
const fnLoading = {};
function loadFunctions(key) {
  if (fnData[key]) return Promise.resolve(fnData[key]);
  return fnLoading[key] ||= (async () => {
    const items = {}, spaces = [], meta = {}, paths = groups[key], epoch = triEpoch;
    // names and colours of functions, as Forma shows them in Area metrics (used only to name what the floor plans contain)
    try {
      const m = await ask(Forma.areaMetrics.calculate({ paths }));
      for (const b of m?.builtInMetrics?.grossFloorArea?.functionBreakdown || [])
        meta[b.functionId] = meta["n:" + norm(b.functionName || "")] = { name: b.functionName, col: b.functionColor || "#34c759", forma: !!b.functionColor };
    } catch {}
    const todo = paths.filter(p => !planCache.has(p));
    let done = 0;
    // floor plans are kept in the browser too, filed by the building's version: read from Forma once per version
    const planKey = p => { const ch = chOf(p); return ch && "P1:" + ch; };
    const kept = todo.length ? await memo.getMany(todo.map(planKey).filter(Boolean)) : new Map();
    await pool(todo, 4, async path => {
      const k = planKey(path), r = k ? kept.get(k) : null;
      let plans;
      if (r?.list) { plans = r.list; if (r.fn) plans.fn = r.fn; if (r.kids) plans.kids = r.kids; }
      else {
        plans = await readPlans(path);
        if (k && !plans.failed && epoch === triEpoch) memo.put(k, { list: plans.slice(), fn: plans.fn || null, kids: plans.kids || null });
      }
      if (epoch === triEpoch) planCache.set(path, plans);
      if (++done % 20 === 0) status(`Reading floor plans ${done}/${todo.length}…`);
    });
    const wholes = [];
    const metaKey = hash2(JSON.stringify(meta));       // names and colours of the project's functions: when they change, buildings are asked again
    const fnsOf = async p => {
      const ch = chOf(p), k = ch && "M1:" + ch + ":" + metaKey;
      if (k) { const got = await memo.getMany([k]); if (Array.isArray(got.get(k))) return got.get(k); }
      try {
        const m = await ask(Forma.areaMetrics.calculate({ paths: [p] }), 20000);
        const fb = (m?.builtInMetrics?.grossFloorArea?.functionBreakdown || []).filter(b => typeof b.value === "number" && b.value > 0)
          .map(b => ({ functionId: b.functionId, functionName: b.functionName, functionColor: b.functionColor, value: b.value }));
        if (k && epoch === triEpoch) memo.put(k, fb);
        return fb;
      } catch { return []; }
    };
    const itemFor = b => { const name = b.functionName || pretty(b.functionId), id = "f:" + norm(name); items[id] ||= { name, col: b.functionColor || "#34c759", forma: !!b.functionColor }; return id; };
    const whole = async (p, id) => { const tri = await triOf(p); if (tri) wholes.push({ keys: [id], tri, path: p }); };
    let asked = 0;
    for (const path of paths) {
      const plans = planCache.get(path) || [], n0 = spaces.length;
      for (const { gb, M, fn } of plans) collectSpaces(gb, M, items, spaces, meta, path, fn);
      const mine = spaces.slice(n0);
      if (mine.some(sp => sp.keys.length)) continue;             // functions found on its units
      if (!plans.length && plans.fn) {                           // function on the building, no floor plan: the whole building
        const m = meta[plans.fn] || meta["n:" + norm(plans.fn)], name = m?.name || pretty(plans.fn), id = "f:" + norm(name);
        items[id] ||= { name, col: m?.col || "#34c759", forma: !!m?.forma };
        await whole(path, id); continue;
      }
      // nothing found in the building's own data (3D sketch and other simple buildings): ask Forma's Area metrics
      // which function the building counts as; with several, ask for each of its parts (floors, volumes)
      if (!Object.keys(meta).length || asked > 400) continue;
      asked++;
      const fb = await fnsOf(path);
      if (fb.length === 1) { const id = itemFor(fb[0]); if (mine.length) for (const sp of mine) sp.keys = [id]; else await whole(path, id); }
      else if (fb.length > 1) for (const kid of (plans.kids || []).slice(0, 80)) { const kb = await fnsOf(kid); asked++; if (kb.length === 1) await whole(kid, itemFor(kb[0])); }
      if (asked % 20 === 0) status(`Finding functions ${asked}…`);
      await breathe();
    }
    // functions Forma counts in Area metrics that were not found on any unit or building: listed, so nothing seems lost
    for (const [k, m] of Object.entries(meta)) { if (k.startsWith("n:")) continue; const id = "f:" + norm(m.name || k); items[id] ||= { name: m.name || pretty(k), col: m.col, forma: m.forma, none: true }; }
    const d = { items, spaces, wholes };
    if (epoch === triEpoch) fnData[key] = d;
    return d;
  })().finally(() => { delete fnLoading[key]; });
}

const norm = s => String(s).trim().toLowerCase().replace(/[\s_-]+/g, " ");
const pretty = s => { const x = String(s).replace(/[_-]+/g, " ").trim(); return x.charAt(0).toUpperCase() + x.slice(1); };
// one list entry per name: the same function from different sources, spellings or buildings is listed once
function collectSpaces(gb, M, items, spaces, meta, path, elFn) {
  const unitOf = {};
  const unitId = {};
  for (const u of gb.units || []) for (const sid of u.spaceIds || []) { unitOf[sid] = u.properties || {}; unitId[sid] = u.id; }
  let li = 0;
  let elev = 0;
  for (const lv of gb.levels || []) {
    const surf = Object.fromEntries((lv.surfaces || []).map(s => [s.id, s]));
    for (const sp of lv.spaces || []) {
      const ring = (sp.outerLoop || []).map(cs => { const s = surf[cs.surfaceId]; return s && lv.points[cs.directionAToB ? s.pointA : s.pointB]; }).filter(Boolean);
      if (ring.length < 3) continue;
      let props = unitOf[sp.id] || {};
      if (!props.function && !props.program && elFn) props = { ...props, function: elFn };      // function set on the building
      const keys = [];
      if (props.function) {
        const m = meta[props.function] || meta["n:" + norm(props.function)];
        const name = m?.name || pretty(props.function);
        const id = "f:" + norm(name);
        items[id] ||= { name, col: m?.col || "#34c759", forma: !!m?.forma };
        keys.push(id);
      }
      if (props.program) {
        const name = PROGRAM_NAMES[props.program] || pretty(props.program);
        const fid = "f:" + norm(name);
        const id = items[fid] ? fid : "p:" + norm(name);       // same name as a function: use that entry
        const pm = meta["n:" + norm(name)];
        items[id] ||= { name, col: pm?.col || PROGRAM_COLOURS[props.program] || "#af52de", forma: !!pm?.forma };
        if (!keys.includes(id)) keys.push(id);
      }
      spaces.push({ keys, ring, z0: elev, z1: elev + (lv.height || 3), M, path, unit: unitId[sp.id] || sp.id, level: li,
        name: (props.function && (meta[props.function]?.name || pretty(props.function))) || (props.program && (PROGRAM_NAMES[props.program] || pretty(props.program))) || "Unit" });
    }
    elev += lv.height || 0; li++;
  }
}

// ear clipping for a simple polygon (2D), returns index triples
function triangulate(pts) {
  const idx = pts.map((_, i) => i), out = [];
  const area = pts.reduce((s, p, i) => { const q = pts[(i + 1) % pts.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0);
  if (area < 0) idx.reverse();
  const cross = (a, b, c) => (b[0]-a[0]) * (c[1]-a[1]) - (b[1]-a[1]) * (c[0]-a[0]);
  const inside = (p, a, b, c) => cross(a, b, p) >= 0 && cross(b, c, p) >= 0 && cross(c, a, p) >= 0;
  let guard = 0;
  while (idx.length > 3 && guard++ < 5000) {
    let cut = false;
    for (let i = 0; i < idx.length; i++) {
      const ia = idx[(i + idx.length - 1) % idx.length], ib = idx[i], ic = idx[(i + 1) % idx.length];
      const a = pts[ia], b = pts[ib], c = pts[ic];
      if (cross(a, b, c) <= 0) continue;
      if (idx.some(j => j !== ia && j !== ib && j !== ic && inside(pts[j], a, b, c))) continue;
      out.push([ia, ib, ic]); idx.splice(i, 1); cut = true; break;
    }
    if (!cut) break;
  }
  if (idx.length === 3) out.push(idx.slice());
  return out;
}

// walls and roof of each enabled unit, pushed 3 cm outwards so they draw over the building
function functionGeometry(spaces, enabled, OFF = 0.03) {
  const byCol = {};
  for (const sp of spaces) {
    const key = (sp.keys || []).find(k => enabled[k]);   // function first, then program
    if (!key) continue;
    const pos = (byCol[enabled[key]] ||= []);
    if (sp.tri) { clipAbove(sp.tri, -1e9, pos); continue; }      // a whole building
    let ring = sp.ring;
    const a2 = ring.reduce((s, p, i) => { const q = ring[(i + 1) % ring.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0);
    if (a2 < 0) ring = ring.slice().reverse();
    const n = ring.length;
    for (let i = 0; i < n; i++) {
      const p = ring[i], q = ring[(i + 1) % n];
      const dx = q[0] - p[0], dy = q[1] - p[1], L = Math.hypot(dx, dy) || 1;
      const ox = dy / L * OFF, oy = -dx / L * OFF;        // outward for a counter-clockwise ring
      const w = [[p[0]+ox, p[1]+oy, sp.z0], [q[0]+ox, q[1]+oy, sp.z0], [q[0]+ox, q[1]+oy, sp.z1], [p[0]+ox, p[1]+oy, sp.z1]].map(v => applyM(sp.M, v));
      for (const v of [w[0], w[1], w[2], w[0], w[2], w[3]]) pos.push(...v);
    }
    for (const [i, j, k] of triangulate(ring)) for (const v of [ring[i], ring[j], ring[k]]) pos.push(...applyM(sp.M, [v[0], v[1], sp.z1 + OFF]));
  }
  return byCol;
}

function syncFn(key) {
  const s = state.g[key];
  $(key + "_fnChev").classList.toggle("open", !!s.fnOpen);
  $(key + "_fnBody").classList.toggle("hidden", !s.fnOpen);
  $(key + "_fnOn").checked = !!s.fnOn;
  const on = Object.values(s.fnItems).filter(x => x.on).length;
  $(key + "_fnSub").textContent = s.fnOn ? (on ? `${on} function${on > 1 ? "s" : ""} coloured` : "On, none chosen") : "Off";
}

function renderFnList(key) {
  const s = state.g[key], list = $(key + "_fnList");
  const ids = Object.keys(s.fnItems);
  if (!ids.length) {
    list.innerHTML = `<div class="row"><span class="sub">${fnData[key] ? "No units with functions found. Split floors into units in Forma first." : "Loading floor plans…"}</span></div>`;
    return;
  }
  list.innerHTML = `<div class="row"><span class="sub" style="flex:1">Colours come from Forma's functions until you change one.</span><button class="btn" id="${key}_fnAll">All on</button><button class="btn" id="${key}_fnReset">Forma's colours</button></div>` + ids.map(id => `
    <div class="row ${s.fnOn ? "" : "dim"}"><span class="lbl fnitem">${sw(`${key}_fi_${id.replace(/[^a-z0-9]/gi, "_")}`)}${esc(s.fnItems[id].name)}${s.fnItems[id].none ? ` <span class="sub">in Forma's metrics, not found on a unit or building</span>` : ""}</span>
      <input type="color" id="${key}_fc_${id.replace(/[^a-z0-9]/gi, "_")}" value="${esc(s.fnItems[id].col)}"></div>`).join("");
  enhanceColours();
  $(key + "_fnAll").onclick = () => { const all = ids.every(id => s.fnItems[id].on); for (const id of ids) s.fnItems[id].on = !all; if (!s.fnOn) { s.fnOn = true; } syncFn(key); renderFnList(key); schedule(key); };
  $(key + "_fnReset").onclick = () => { const d = fnData[key]; for (const id of ids) { delete s.fnItems[id].custom; if (d?.items[id]) s.fnItems[id].col = d.items[id].col; } renderFnList(key); refreshSwatches(); schedule(key); };
  for (const id of ids) {
    const safe = id.replace(/[^a-z0-9]/gi, "_");
    $(`${key}_fi_${safe}`).checked = !!s.fnItems[id].on;
    $(`${key}_fi_${safe}`).onchange = e => { s.fnItems[id].on = e.target.checked; syncFn(key); schedule(key); };
    $(`${key}_fc_${safe}`).oninput = e => { s.fnItems[id].col = e.target.value; s.fnItems[id].custom = true; schedule(key); };
  }
}

async function openFunctions(key) {
  const s = state.g[key];
  renderFnList(key);
  if (!groupsLoaded) await loadGroups();
  const d = await loadFunctions(key);
  for (const [id, it] of Object.entries(d.items)) {
    const mine = s.fnItems[id] ||= { name: it.name, col: it.col, on: false };
    mine.none = !!it.none;
    if (!mine.custom) mine.col = it.col;                       // follows Forma's colour until you pick your own
  }
  for (const id of Object.keys(s.fnItems)) if (!d.items[id]) delete s.fnItems[id];   // gone from the model
  renderFnList(key); syncFn(key); saveState();
  status(`${Object.keys(s.fnItems).length} function(s) found in ${LAYERS.find(l => l.key === key).title.toLowerCase()}.`);
}

// ---------- floors above ----------
const floorCache = new Map();   // path -> floors
async function floorsCached(path) {
  if (floorCache.has(path)) return floorCache.get(path);
  // kept in the browser too, filed by the building's version: asked from Forma once per version
  const epoch = triEpoch, ch = chOf(path), key = ch && "F1:" + ch;
  let floors = key ? (await memo.getMany([key])).get(key) : undefined;
  if (!Array.isArray(floors)) {
    const r = await floorsOf(path);
    floors = r.floors;
    if (key && !r.failed && epoch === triEpoch) memo.put(key, floors);
  }
  if (epoch === triEpoch) floorCache.set(path, floors);
  return floors;
}
async function applyAbove() {
  if (aboveMeshId) { try { await Forma.render.remove({ id: aboveMeshId }); } catch {} aboveMeshId = null; }
  const a = state.above;
  if (!a.on) return;
  const balconiesOf = new Map(fxOn() && state.fx.bal && fxCache ? fxCache.items.filter(it => it.bals.length).map(it => [it.path, it.bals]) : []);
  const jobs = groups.opt.map(p => ({ p, own: true }));
  if (a.base) for (const p of groups.base) jobs.push({ p, own: false });
  const pos = [];
  let hits = 0;
  await trisOf(jobs.map(j => j.p));                                      // read what is missing, a few at a time
  await pool(jobs.filter(j => j.own), 4, j => floorsCached(j.p));
  for (const { p, own } of jobs) {
    await breathe();
    const tri = await triOf(p);
    if (!tri) continue;
    let cut = a.floor * a.fh;
    if (own) {
      const fl = await floorsCached(p);
      if (fl.length) { if (fl.length <= a.floor) continue; cut = fl[a.floor].elevation; }
    }
    let base = Infinity, top = -Infinity;
    for (let i = 2; i < tri.length; i += 3) { base = Math.min(base, tri[i]); top = Math.max(top, tri[i]); }
    if (top - base <= cut + 0.01) continue;
    const before = pos.length;
    clipAbove(tri, base + cut, pos);
    const bal = balconiesOf.get(p);                              // balconies on those floors get the colour too
    if (bal) clipAbove(bal, base + cut, pos);
    if (pos.length > before) hits++;
  }
  if (pos.length) {
    const { pos: p2, nor } = faceGeometry([new Float32Array(pos)]);
    const [c] = toChunks(p2, nor, a.col, Infinity);
    aboveMeshId = await sendMesh(c);
  }
  status(`${hits} building(s) above floor ${a.floor}.`);
}

// ---------- floor cut ----------
// The model is cut 1.8 m (or the height set) above the chosen floor. Below the floor the buildings are drawn as they
// are; on the floor itself each unit is a coloured plate (its function) and walls stand up to the cut with thickness.
let cutMeshIds = [], cutAuto = null;
// how far the floor plate has to be lifted so the terrain does not show through it: the terrain is asked at the
// corners of the plan; a floor well above or far below the terrain is left where it is
const liftCache = new Map();
async function terrainLift(key, pts, zf, maxLift) {
  const id = key + "|" + Math.round(zf * 10);
  if (liftCache.has(id)) return Math.min(liftCache.get(id), maxLift);
  let top = -Infinity;
  try {
    const sample = pts.length > 24 ? pts.filter((_, i) => i % Math.ceil(pts.length / 24) === 0) : pts;
    for (const z of await pool(sample, 8, q => ask(Forma.terrain.getElevationAt({ x: q[0], y: q[1] }), 8000).catch(() => null))) if (typeof z === "number" && z > top) top = z;
  } catch {}
  const d = top - zf, lift = d > -0.05 && d < 1.5 ? d + 0.06 : 0;
  liftCache.set(id, lift);
  return Math.min(lift, maxLift);
}
function clipBelow(tri, cut, out) {
  for (let i = 0; i + 8 < tri.length; i += 9) {
    const p = [[tri[i], tri[i+1], tri[i+2]], [tri[i+3], tri[i+4], tri[i+5]], [tri[i+6], tri[i+7], tri[i+8]]];
    if (p[0][2] <= cut && p[1][2] <= cut && p[2][2] <= cut) { for (let k = 0; k < 9; k++) out.push(tri[i + k]); continue; }
    if (p[0][2] >= cut && p[1][2] >= cut && p[2][2] >= cut) continue;
    const poly = [];
    for (let k = 0; k < 3; k++) {
      const a = p[k], b = p[(k + 1) % 3], ina = a[2] <= cut, inb = b[2] <= cut;
      if (ina) poly.push(a);
      if (ina !== inb) { const s = (cut - a[2]) / (b[2] - a[2]); poly.push([a[0] + s * (b[0] - a[0]), a[1] + s * (b[1] - a[1]), cut]); }
    }
    for (let k = 1; k + 1 < poly.length; k++) for (const v of [poly[0], poly[k], poly[k + 1]]) out.push(v[0], v[1], v[2]);
  }
}
// outline of a building where a level plane cuts it: closed rings in plan
function sectionLoops(tri, z) {
  const segs = [];
  for (let i = 0; i + 8 < tri.length; i += 9) {
    const P = [[tri[i], tri[i+1], tri[i+2]], [tri[i+3], tri[i+4], tri[i+5]], [tri[i+6], tri[i+7], tri[i+8]]], pts = [];
    for (let k = 0; k < 3; k++) { const a = P[k], b = P[(k + 1) % 3]; if ((a[2] < z) !== (b[2] < z)) { const s = (z - a[2]) / (b[2] - a[2]); pts.push([a[0] + s * (b[0] - a[0]), a[1] + s * (b[1] - a[1])]); } }
    if (pts.length === 2 && Math.hypot(pts[0][0] - pts[1][0], pts[0][1] - pts[1][1]) > 0.01) segs.push(pts);
  }
  const key = p => Math.round(p[0] * 20) + "," + Math.round(p[1] * 20), at = new Map();
  segs.forEach((s, i) => { for (const e of [0, 1]) { const k = key(s[e]); (at.get(k) || at.set(k, []).get(k)).push([i, e]); } });
  const used = new Uint8Array(segs.length), loops = [];
  for (let i = 0; i < segs.length; i++) {
    if (used[i]) continue;
    used[i] = 1;
    const ring = [segs[i][0], segs[i][1]];
    for (let guard = 0; guard < segs.length + 2; guard++) {
      const nxt = (at.get(key(ring[ring.length - 1])) || []).find(([j]) => !used[j]);
      if (!nxt) break;
      used[nxt[0]] = 1; ring.push(segs[nxt[0]][1 - nxt[1]]);
    }
    if (ring.length > 3 && key(ring[0]) === key(ring[ring.length - 1])) ring.pop();
    // drop points on a straight line, so walls are long pieces
    const clean = ring.filter((p, k) => { const a = ring[(k + ring.length - 1) % ring.length], b = ring[(k + 1) % ring.length]; return Math.abs((p[0] - a[0]) * (b[1] - a[1]) - (p[1] - a[1]) * (b[0] - a[0])) > 0.02; });
    if (clean.length >= 3 && Math.abs(ringArea(clean)) > 1) loops.push(clean);
  }
  return loops;
}
const ccw = ring => ring.reduce((s, p, i) => { const q = ring[(i + 1) % ring.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0) < 0 ? ring.slice().reverse() : ring;
// walls along a ring, standing inside it: outside walls thick, walls shared with another unit half the inner thickness each
function cutWalls(out, ring, others, zf, h, ext, int) {
  for (let i = 0; i < ring.length; i++) {
    const p = ring[i], q = ring[(i + 1) % ring.length], ex = q[0] - p[0], ey = q[1] - p[1], L = Math.hypot(ex, ey);
    if (L < 0.05) continue;
    const tdir = [ex / L, ey / L], n = [ey / L, -ex / L];
    const m = [(p[0] + q[0]) / 2 + n[0] * 0.3, (p[1] + q[1]) / 2 + n[1] * 0.3];
    const th = others.some(r => pointInRing(m, r)) ? int / 2 : ext;
    boxTo(out, p, tdir, n, 0, L, -th, 0, zf, zf + h);
  }
}
function cutPlate(out, ring, z) { for (const [a, b, c] of triangulate(ring)) for (const v of [ring[a], ring[b], ring[c]]) out.push(v[0], v[1], z); }
async function applyCut() {
  for (const id of cutMeshIds) { try { await Forma.render.remove({ id }); } catch {} }
  cutMeshIds = [];
  const C = state.cut;
  if (!C.on) return;
  status("Cutting the model…");
  const fh = state.above.fh || 3, byCol = {}, add = (col, arr) => { if (arr.length) (byCol[col] ||= []).push(arr instanceof Float32Array ? arr : new Float32Array(arr)); };
  let d = null;
  if (state.g.opt.visible) { try { d = await loadFunctions("opt"); } catch (e) { console.warn("floor plans for cut", e); } }
  const fnCol = id => state.g.opt.fnItems?.[id]?.col || d?.items[id]?.col || "#f2f2f2";
  const plan = new Map(), wholeFn = new Map();           // plan: building -> floor number -> { zf, spaces }
  if (d) {
    for (const sp of d.spaces) {
      const m = plan.get(sp.path) || plan.set(sp.path, new Map()).get(sp.path);
      let f = m.get(sp.level);
      if (!f) m.set(sp.level, f = { zf: applyM(sp.M, [sp.ring[0][0], sp.ring[0][1], sp.z0])[2], spaces: [] });
      f.spaces.push(sp);
    }
    for (const w of d.wholes || []) wholeFn.set(w.path, w.keys[0]);
  }
  const shellCol = (k, p) => state.on ? facadeColour(k, p) : "#eeeeee";
  const shade = hex => rgb2hex(hex2rgb(hex).map(v => v * 0.82));              // walls a little darker than their floor
  const wallsBy = {}, wallOut = col => wallsBy[col] ||= [];
  const kinds = ["opt", "base"].filter(cutHides);
  for (const k of kinds) await trisOf(groups[k]);
  // floor levels of a building, absolute heights
  const levelsOf = async (k, p, b) => {
    const m = plan.get(p);
    if (m) return [...m.values()].map(f => f.zf).sort((x, y) => x - y);
    // a proposal building or generic model without floor data counts as one floor (a hall, a 3D sketch volume);
    // floors are only made up for base buildings, which never carry floor data
    if (k === "opt") { const fl = await floorsCached(p); return fl.length ? fl.map(f => b[2] + f.elevation) : [b[2]]; }
    const out = []; for (let z = b[2]; z < b[5] - 0.3; z += fh) out.push(z); return out;
  };
  // one cut level for the whole model: floors are counted from the lowest proposal building upwards,
  // also through buildings that stand on top of others
  const lv = new Map(), all = [];
  for (const k of kinds) for (const p of groups[k]) { const tri = triCache.get(p); if (!tri) continue; const L = await levelsOf(k, p, boxOf(tri)); lv.set(p, L); if (k === "opt" || !kinds.includes("opt")) for (const z of L) all.push(z); }
  all.sort((x, y) => x - y);
  cutAuto = all.length ? all[0] : 0;
  let level = C.groundOn && isFinite(C.ground) ? C.ground : cutAuto;
  if (C.groundOn) { for (let i = 0; i < all.length; i++) if (all[i] < level - 0.3) { all.splice(i, 1); i--; } }   // levels under the ground level are not counted
  setTimeout(syncCut);
  for (let i = 1; i < C.floor; i++) { const nxt = all.find(z => z >= level + 1); level = nxt != null ? nxt : level + fh; }
  const ZcAll = level + C.h, ground = C.groundOn && isFinite(C.ground) ? C.ground : cutAuto, own = C.mode === "own";
  // "each building's own floor": floor N of every building, whatever its floor heights. A building standing on
  // another continues the count of the one below it.
  const offs = new Map();
  const offsetOf = p => {
    if (offs.has(p)) return offs.get(p);
    offs.set(p, 0);
    const b = boxOf(triCache.get(p)); let off = 0;
    if (b[2] > ground + 1) {
      let under = null;
      for (const q of groups.opt) { if (q === p) continue; const tq = triCache.get(q); if (!tq) continue; const c = boxOf(tq);
        if (Math.abs(c[5] - b[2]) < 0.8 && c[0] < b[3] - 0.5 && b[0] < c[3] - 0.5 && c[1] < b[4] - 0.5 && b[1] < c[4] - 0.5 && (!under || c[5] > boxOf(triCache.get(under))[5])) under = q; }
      off = under ? offsetOf(under) + (lv.get(under) || []).filter(z => z >= ground - 0.3).length : Math.round((b[2] - ground) / fh);
    }
    offs.set(p, off); return off;
  };
  const cutOf = (k, p, b) => {                                     // -> "hide", "whole" or { zf, zc }
    const L = lv.get(p) || [];
    if (!own) {
      if (b[2] >= ZcAll - 0.05) return "hide";
      if (b[5] <= ZcAll + 0.05) return "whole";
      const below = L.filter(z => z <= ZcAll - 0.3);
      return { zf: below.length ? below[below.length - 1] : b[2], zc: ZcAll };
    }
    const Lg = L.filter(z => z >= ground - 0.3), i = C.floor - 1 - (k === "opt" ? offsetOf(p) : 0);
    if (i < 0) return "hide";
    if (i >= Lg.length) return "whole";
    return b[5] <= Lg[i] + 0.3 ? "whole" : { zf: Lg[i], zc: Lg[i] + C.h };
  };
  const zcs = [];
  let n = 0;
  for (const k of kinds) for (const p of groups[k]) {
    const tri = triCache.get(p); if (!tri) continue;
    if (++n % 50 === 0) status(`Cutting the model ${n}…`);
    await breathe();
    const b = boxOf(tri);
    const cu = cutOf(k, p, b);
    if (cu === "hide") continue;                                             // stands above the cut: hidden
    if (cu === "whole") { add(shellCol(k, p), tri); continue; }              // lower than the cut: shown whole
    const zf = cu.zf, h = Math.min(cu.zc, b[5]) - zf;
    if (k === "opt") zcs.push(cu.zc);
    const shell = []; clipBelow(tri, zf, shell); add(shellCol(k, p), shell);
    const floor = [...(plan.get(p)?.values() || [])].find(f => Math.abs(f.zf - zf) < 0.05);
    if (floor) {
      const S = floor.spaces, rings = S.map(sp => ccw(sp.ring.map(q => { const w = applyM(sp.M, [q[0], q[1], sp.z0]); return [w[0], w[1]]; })));
      const lift = await terrainLift(p, rings.flatMap(r => r.concat([[r.reduce((s, q) => s + q[0], 0) / r.length, r.reduce((s, q) => s + q[1], 0) / r.length]])), zf, Math.max(0, h - 0.3));
      S.forEach((sp, i) => {
        const col = C.fn ? fnCol(sp.keys[0]) : "#f2f2f2", plate = [];
        cutPlate(plate, rings[i], zf + 0.02 + lift); add(col, plate);
        // each unit draws its own side of a shared wall, so a wall between two functions shows both colours
        cutWalls(wallOut(C.wallFn ? shade(col) : C.col), rings[i], rings.filter((_, j) => j !== i), zf, h, C.ext, C.int);
      });
    } else {
      const loops = sectionLoops(tri, zf + h / 2).map(ccw);
      const col = C.fn && wholeFn.has(p) ? fnCol(wholeFn.get(p)) : "#f2f2f2";
      const lift = loops.length ? await terrainLift(p, loops.flat(), zf, Math.max(0, h - 0.3)) : 0;
      for (const ring of loops) { const plate = []; cutPlate(plate, ring, zf + 0.02 + lift); add(col, plate); cutWalls(wallOut(C.wallFn ? shade(col) : C.col), ring, [], zf, h, C.ext, C.int); }
    }
  }
  // generic models of the cut layers: clipped at the same level, in their own colours where they have them
  zcs.sort((x, y) => x - y);
  const Zc = own && zcs.length ? zcs[zcs.length >> 1] : ZcAll;
  for (const k of kinds) {
    const list = genOf(k).filter(p => !genHidden(p));
    await trisOf(list);
    if (GS(k).keepCol !== false) await pool(list, 4, genColourOf);
    for (const p of list) {
      const tri = triCache.get(p); if (!tri) continue;
      const fallback = state.on && genStyled(k) ? (GS(k).own ? GS(k).faceCol : shellCol(k, p)) : "#eeeeee";
      for (const [hex, part] of genParts(k, p, tri, null, null)) { const out = []; clipBelow(part, Zc, out); add(hex || fallback, out); }
      await breathe();
    }
  }
  for (const [col, w] of Object.entries(wallsBy)) add(col, w);
  for (const [col, list] of Object.entries(byCol)) {
    const fg = faceGeometry(list);
    for (const c of toChunks(fg.pos, fg.nor, col)) cutMeshIds.push(await sendMesh(c));
    await breathe();
  }
  status(own ? `Cut at floor ${C.floor} of each building.` : `Cut at level ${C.floor}: ${(Math.round(level * 10) / 10).toString().replace(".", ",")} m, cut ${C.h} m above it.`);
}
function syncCut() {
  setTimeout(refreshSwatches);
  const C = state.cut;
  $("ct_on").checked = C.on; $("ct_floor").textContent = C.floor; $("ct_h").value = C.h; $("ct_ext").value = C.ext; $("ct_int").value = C.int;
  $("ct_col").value = C.col; $("ct_fn").checked = C.fn; document.querySelectorAll("#ct_scope button").forEach(b => b.classList.toggle("on", (b.dataset.b === "1") === !!C.base));
  document.querySelectorAll("#ct_mode button").forEach(b => b.classList.toggle("on", b.dataset.m === (C.mode || "level")));
  $("ct_modeSub").textContent = C.mode === "own" ? "Every building is cut at its own floor of that number, also with different floor heights" : "One level for all: + goes to the next floor level found in any building; a building with tall floors stays on its floor";
  document.querySelectorAll("#ct_gMode button").forEach(b => b.classList.toggle("on", (b.dataset.g === "1") === !!C.groundOn));
  $("ct_gBox").classList.toggle("hidden", !C.groundOn);
  if (document.activeElement !== $("ct_ground")) $("ct_ground").value = C.ground;
  const au = cutAuto == null ? "" : (Math.round(cutAuto * 10) / 10).toString().replace(".", ",") + " m";
  $("ct_gSub").textContent = C.groundOn ? `Floor 1 starts here. Height in Forma's model${au ? "; lowest proposal building is at " + au : ""}` : `Auto: the lowest proposal building${au ? ", at " + au : ""}`;
  document.querySelectorAll("#ct_wall button").forEach(b => b.classList.toggle("on", (b.dataset.w === "1") === !!C.wallFn));
  $("ct_colBox").classList.toggle("hidden", !!C.wallFn);
  document.querySelectorAll(".ct-dep").forEach(r => r.classList.toggle("hidden", !C.on));
}

