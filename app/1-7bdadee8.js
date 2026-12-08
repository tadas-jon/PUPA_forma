import { Forma } from "https://esm.sh/forma-embedded-view-sdk/auto";

const $ = id => document.getElementById(id);
const f = v => v == null ? "–" : Math.round(v).toLocaleString("lt-LT");
const pct = (a, b) => b ? (100 * a / b).toFixed(1) + "%" : "–";
const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const status = t => { $("status").textContent = t; };
const triCache = new Map();   // path -> triangles

// ---------- keeping the panel and Forma responsive ----------
// long calculations give the browser a turn every 20 ms, so nothing freezes
const turnWaiters = [], turnChannel = new MessageChannel();
turnChannel.port1.onmessage = () => { const r = turnWaiters.shift(); if (r) r(); };
let lastTurn = performance.now();
async function breathe() {
  if (performance.now() - lastTurn < 20) return;
  await new Promise(r => { turnWaiters.push(r); turnChannel.port2.postMessage(0); });
  lastTurn = performance.now();
}
// a few Forma requests at a time: faster than one by one, without flooding Forma
async function pool(items, size, fn) {
  const out = new Array(items.length);
  let next = 0;
  const worker = async () => { while (next < items.length) { const i = next++; out[i] = await fn(items[i], i); } };
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, worker));
  return out;
}
// a request that Forma never answers must not block the panel for ever
function ask(promise, ms = 60000) {
  return new Promise((res, rej) => {
    const timer = setTimeout(() => rej(Object.assign(new Error("Forma did not answer in time"), { late: true })), ms);
    Promise.resolve(promise).then(v => { clearTimeout(timer); res(v); }, e => { clearTimeout(timer); rej(e); });
  });
}
// ---------- timing ----------
// how long each step of a redraw took and how much was sent to Forma. Settings > Copy timing puts the last runs on the clipboard
const perf = { run: null, log: [] };
async function sendMesh(geometryData) {
  const t = performance.now();
  const { id } = await Forma.render.addMesh({ geometryData });
  const r = perf.run;
  if (r) { r.meshes++; r.sendMs += performance.now() - t; r.bytes += geometryData.position.byteLength + (geometryData.normal?.byteLength || 0) + (geometryData.color?.byteLength || 0); }
  return id;
}
async function perfStep(name, fn) {
  const t = performance.now(), b0 = perf.run?.bytes || 0;
  try { return await fn(); } finally { perf.run?.steps.push([name, Math.round(performance.now() - t), Math.round(((perf.run?.bytes || 0) - b0) / 1e5) / 10]); }   // name, ms, MB sent
}
// requests to Forma: how many and how long they took together (requests that run side by side are each counted in full)
for (const [obj, names] of [[() => Forma.geometry, ["getTriangles", "getPathsByCategory", "getFootprint"]], [() => Forma.render, ["hideElementsBatch", "unhideElementsBatch", "unhideAllElements", "cleanup", "remove"]],
    [() => Forma.render.elementColors, ["set", "clear", "clearAll"]], [() => Forma.elements, ["getByPath", "get", "getWorldTransform"]], [() => Forma.elements.representations, ["graphBuilding", "volumeMesh"]]]) {
  for (const n of names) {
    try {
      const o = obj(), f = o[n].bind(o);
      o[n] = (...a) => { const t = performance.now(), r = perf.run, done = () => { if (r) { const e = r.calls[n] ||= [0, 0]; e[0]++; e[1] += performance.now() - t; } }; const out = f(...a); Promise.resolve(out).then(done, done); return out; };
    } catch {}
  }
}

// =====================================================================
// helpers: geometry, floors, metrics
// =====================================================================
// ---------- geometry helpers ----------
function analyseTriangles(tri, northOffsetDeg, tolDeg) {
  const sinTol = Math.sin(tolDeg * Math.PI / 180);
  const r = { facade: 0, N: 0, E: 0, S: 0, W: 0, roof: 0 };
  for (let i = 0; i + 8 < tri.length; i += 9) {
    const ax = tri[i+3]-tri[i], ay = tri[i+4]-tri[i+1], az = tri[i+5]-tri[i+2];
    const bx = tri[i+6]-tri[i], by = tri[i+7]-tri[i+1], bz = tri[i+8]-tri[i+2];
    const nx = ay*bz - az*by, ny = az*bx - ax*bz, nz = ax*by - ay*bx;
    const len = Math.hypot(nx, ny, nz);
    if (len === 0) continue;
    const area = len / 2, uz = nz / len;
    if (Math.abs(uz) <= sinTol) {
      r.facade += area;
      let a = Math.atan2(nx, ny) * 180 / Math.PI - northOffsetDeg;
      a = ((a % 360) + 360) % 360;
      if (a >= 315 || a < 45) r.N += area; else if (a < 135) r.E += area; else if (a < 225) r.S += area; else r.W += area;
    } else if (uz > sinTol) r.roof += area;
  }
  return r;
}

function ringArea(pts) {
  let s = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x1, y1] = pts[i], [x2, y2] = pts[(i + 1) % pts.length];
    s += x1 * y2 - x2 * y1;
  }
  return Math.abs(s) / 2;
}

const multiRingArea = rings => rings.length ? ringArea(rings[0]) - rings.slice(1).reduce((a, r) => a + ringArea(r), 0) : 0;
// graphBuilding: levels with spaces, units with function -> area per level per function
function floorsFromGraph(gb) {
  const unitFn = {};
  for (const u of gb.units || []) for (const sid of u.spaceIds || []) unitFn[sid] = u.properties?.function || "unassigned";
  const floors = [];
  let elev = 0;
  (gb.levels || []).forEach((lv, i) => {
    const surf = Object.fromEntries((lv.surfaces || []).map(s => [s.id, s]));
    const loopPts = loop => loop.map(cs => {
      const s = surf[cs.surfaceId];
      return lv.points[cs.directionAToB ? s.pointA : s.pointB];
    }).filter(Boolean);
    const byFn = {};
    let total = 0;
    for (const sp of lv.spaces || []) {
      let a = ringArea(loopPts(sp.outerLoop || []));
      for (const hole of sp.innerLoops || []) a -= ringArea(loopPts(hole));
      const fn = unitFn[sp.id] || "unassigned";
      byFn[fn] = (byFn[fn] || 0) + a;
      total += a;
    }
    floors.push({ no: i + 1, elevation: elev, height: lv.height, total, byFn });
    elev += lv.height || 0;
  });
  return floors;
}

// grossFloorAreaPolygons: polygons with elevation -> area per floor (no function)
function floorsFromGfa(polys) {
  const byElev = new Map();
  for (const p of polys) {
    const k = Math.round((p.elevation || 0) * 100) / 100;
    byElev.set(k, (byElev.get(k) || 0) + multiRingArea(p.grossFloorPolygon || []));
  }
  return [...byElev.entries()].sort((a, b) => a[0] - b[0])
    .map(([elevation, total], i) => ({ no: i + 1, elevation, total, byFn: null }));
}

async function floorsOf(path) {
  try {
    const { element, elements } = await Forma.elements.getByPath({ path, recursive: true });
    const all = [element, ...Object.values(elements || {}).filter(e => e && e !== element && e.urn !== element.urn)];
    // prefer unit-based data
    let floors = [];
    for (const el of all) {
      if (!el?.representations?.graphBuilding) continue;
      const gb = await Forma.elements.representations.graphBuilding({ urn: el.urn });
      if (gb?.data) floors = floors.concat(floorsFromGraph(gb.data));
    }
    if (floors.length) return { source: "units", floors };
    let polys = [];
    for (const el of all) {
      if (!el?.representations?.grossFloorAreaPolygons) continue;
      const g = await Forma.elements.representations.grossFloorAreaPolygons({ urn: el.urn });
      if (g?.data) polys = polys.concat(g.data);
    }
    if (polys.length) return { source: "floors", floors: floorsFromGfa(polys) };
  } catch (e) { console.warn("floors failed", path, e); return { source: "none", floors: [], failed: true }; }
  return { source: "none", floors: [] };
}

async function metricsOf(path) {
  try {
    const m = await Forma.areaMetrics.calculate({ paths: [path] });
    const g = m?.builtInMetrics?.grossFloorArea;
    return {
      gfa: typeof g?.value === "number" ? g.value : null,
      fns: (g?.functionBreakdown || []).filter(b => typeof b.value === "number" && b.value > 0)
        .map(b => ({ id: b.functionId, name: b.functionName, color: b.functionColor, value: b.value }))
    };
  } catch { return { gfa: null, fns: [] }; }
}

async function nameOf(path, i) {
  try { const { element } = await Forma.elements.getByPath({ path }); return element?.name || `Building ${i + 1}`; }
  catch { return `Building ${i + 1}`; }
}

// ---------- height highlight ----------
// keep the part of each triangle above z = cut; push it out 5 cm along its normal so it draws over the building
function clipAbove(tri, cut, out) {
  for (let i = 0; i + 8 < tri.length; i += 9) {
    const p = [[tri[i], tri[i+1], tri[i+2]], [tri[i+3], tri[i+4], tri[i+5]], [tri[i+6], tri[i+7], tri[i+8]]];
    const ax = p[1][0]-p[0][0], ay = p[1][1]-p[0][1], az = p[1][2]-p[0][2];
    const bx = p[2][0]-p[0][0], by = p[2][1]-p[0][1], bz = p[2][2]-p[0][2];
    let nx = ay*bz - az*by, ny = az*bx - ax*bz, nz = ax*by - ay*bx;
    const len = Math.hypot(nx, ny, nz);
    if (len === 0) continue;
    nx = nx / len * 0.05; ny = ny / len * 0.05; nz = nz / len * 0.05;
    const poly = [];
    for (let k = 0; k < 3; k++) {
      const a = p[k], b = p[(k + 1) % 3];
      const ina = a[2] >= cut, inb = b[2] >= cut;
      if (ina) poly.push(a);
      if (ina !== inb) {
        const t = (cut - a[2]) / (b[2] - a[2]);
        poly.push([a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1]), cut]);
      }
    }
    for (let k = 1; k + 1 < poly.length; k++)
      for (const v of [poly[0], poly[k], poly[k + 1]]) out.push(v[0] + nx, v[1] + ny, v[2] + nz);
  }
}

// ---------- view: faces only ----------
// build meshes with flat normals and one colour; split into chunks to keep messages small
function toChunks(pos, nor, hex, maxVerts = 600000, alpha = 255, shade = null) {
  const rgb = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
  const chunks = [], step = maxVerts * 3;
  const cut = (a, s) => a instanceof Float32Array ? a.slice(s, s + step) : new Float32Array(a.slice(s, s + step));
  for (let s = 0; s < pos.length; s += step) {
    const position = cut(pos, s), normal = cut(nor, s);
    const color = new Uint8Array((position.length / 3) * 4);
    for (let i = 0, v = s / 3; i < color.length; i += 4, v++) {
      const f = shade ? shade[v] : 1;
      color[i] = rgb[0] * f; color[i+1] = rgb[1] * f; color[i+2] = rgb[2] * f; color[i+3] = alpha;
    }
    chunks.push({ position, normal, color });
  }
  return chunks;
}
// faces with soft shadows baked in (ambient occlusion look): each vertex gets a shade 0..1,
// darker close to the element's own ground, darker on faces looking down; k = strength 0..1
function faceGeometryShaded(triArrays, k) {
  const { pos, nor } = faceGeometry(triArrays);
  const shade = new Float32Array(pos.length / 3);
  let o = 0;
  for (const tri of triArrays) {
    let zmin = Infinity;
    for (let i = 2; i < tri.length; i += 3) if (tri[i] < zmin) zmin = tri[i];
    for (let i = 0; i + 8 < tri.length; i += 9) {
      const ax = tri[i+3]-tri[i], ay = tri[i+4]-tri[i+1], az = tri[i+5]-tri[i+2];
      const bx = tri[i+6]-tri[i], by = tri[i+7]-tri[i+1], bz = tri[i+8]-tri[i+2];
      const nx = ay*bz - az*by, ny = az*bx - ax*bz, nz = ax*by - ay*bx, len = Math.hypot(nx, ny, nz);
      if (len === 0) continue;                                     // skipped by faceGeometry too, so the order matches
      const up = nz / len;
      for (let v = 0; v < 3; v++) {
        const h = tri[i + 3 * v + 2] - zmin;
        const ground = Math.exp(-h / 3.5);                         // 1 at the ground, fades out over a few metres
        const occ = up < -0.5 ? 0.55 : up > 0.5 ? 0.25 * ground : 0.6 * ground + 0.06;
        shade[o++] = Math.max(0.25, 1 - k * occ);
      }
    }
  }
  return { pos, nor, shade };
}

function faceGeometry(triArrays) {
  let total = 0;
  for (const tri of triArrays) total += tri.length - tri.length % 9;
  const pos = new Float32Array(total), nor = new Float32Array(total);
  let o = 0;
  for (const tri of triArrays) {
    for (let i = 0; i + 8 < tri.length; i += 9) {
      const ax = tri[i+3]-tri[i], ay = tri[i+4]-tri[i+1], az = tri[i+5]-tri[i+2];
      const bx = tri[i+6]-tri[i], by = tri[i+7]-tri[i+1], bz = tri[i+8]-tri[i+2];
      let nx = ay*bz - az*by, ny = az*bx - ax*bz, nz = ax*by - ay*bx;
      const len = Math.hypot(nx, ny, nz);
      if (len === 0) continue;
      nx /= len; ny /= len; nz /= len;
      for (let k = 0; k < 9; k++) pos[o + k] = tri[i + k];
      for (let k = 0; k < 9; k += 3) { nor[o + k] = nx; nor[o + k + 1] = ny; nor[o + k + 2] = nz; }
      o += 9;
    }
  }
  return o === total ? { pos, nor } : { pos: pos.subarray(0, o), nor: nor.subarray(0, o) };
}

// geometry edges only: keep an edge when the faces on its two sides are not in the same plane
// (corners, roof edges, base). Seams between faces in the same plane are dropped, also where the
// triangles do not share the same vertices (T-junctions).
function featureEdges(tri, angleDeg = 20) {
  const q = v => Math.round(v * 1000);
  const key = (a, b) => a < b ? a + "|" + b : b + "|" + a;
  const cos = Math.cos(angleDeg * Math.PI / 180);
  const faces = [];          // { n, d }
  const edges = new Map();   // key -> { p, r, f: [face indices] }
  for (let i = 0; i + 8 < tri.length; i += 9) {
    const ax = tri[i+3]-tri[i], ay = tri[i+4]-tri[i+1], az = tri[i+5]-tri[i+2];
    const bx = tri[i+6]-tri[i], by = tri[i+7]-tri[i+1], bz = tri[i+8]-tri[i+2];
    let nx = ay*bz - az*by, ny = az*bx - ax*bz, nz = ax*by - ay*bx;
    const len = Math.hypot(nx, ny, nz);
    if (len < 1e-9) continue;
    const n = [nx / len, ny / len, nz / len];
    const fi = faces.length;
    faces.push({ n, d: n[0]*tri[i] + n[1]*tri[i+1] + n[2]*tri[i+2] });
    const v = [0, 1, 2].map(k => [tri[i+3*k], tri[i+3*k+1], tri[i+3*k+2]]);
    const id = v.map(p => p.map(q).join(","));
    for (let k = 0; k < 3; k++) {
      const a = id[k], b = id[(k + 1) % 3];
      if (a === b) continue;
      const kk = key(a, b);
      let e = edges.get(kk);
      if (!e) edges.set(kk, e = { p: v[k], r: v[(k + 1) % 3], f: [] });
      e.f.push(fi);
    }
  }
  const coplanar = (f1, f2) => {
    const A = faces[f1], B = faces[f2];
    return A.n[0]*B.n[0] + A.n[1]*B.n[1] + A.n[2]*B.n[2] >= cos;
  };
  // grid of edges, to find the neighbour of an edge that is not shared vertex-to-vertex
  const CELL = 2, grid = new Map();
  const cellKey = (x, y, z) => Math.floor(x / CELL) + "," + Math.floor(y / CELL) + "," + Math.floor(z / CELL);
  const all = [...edges.values()];
  for (const e of all) {
    const L = Math.hypot(e.r[0]-e.p[0], e.r[1]-e.p[1], e.r[2]-e.p[2]);
    const steps = Math.max(1, Math.ceil(L / CELL));
    const seen = new Set();
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      const k = cellKey(e.p[0] + t*(e.r[0]-e.p[0]), e.p[1] + t*(e.r[1]-e.p[1]), e.p[2] + t*(e.r[2]-e.p[2]));
      if (seen.has(k)) continue;
      seen.add(k);
      if (!grid.has(k)) grid.set(k, []);
      grid.get(k).push(e);
    }
  }
  const onSegment = (m, e) => {
    const d = [e.r[0]-e.p[0], e.r[1]-e.p[1], e.r[2]-e.p[2]];
    const L2 = d[0]*d[0] + d[1]*d[1] + d[2]*d[2];
    if (L2 === 0) return false;
    const t = ((m[0]-e.p[0])*d[0] + (m[1]-e.p[1])*d[1] + (m[2]-e.p[2])*d[2]) / L2;
    if (t <= 0 || t >= 1) return false;
    const c = [e.p[0] + t*d[0] - m[0], e.p[1] + t*d[1] - m[1], e.p[2] + t*d[2] - m[2]];
    return c[0]*c[0] + c[1]*c[1] + c[2]*c[2] < 1e-6;
  };
  // outline = geometry edges only; lines = outline + seams between separate faces in the same plane
  // (floor lines, panel joints). Diagonals that only split a flat face into triangles are never drawn.
  const outline = [], lines = [];
  for (const e of all) {
    let feature = false, seam = false;
    if (e.f.length === 1) {
      // only one face on this edge: look for a face in the same plane touching it from the other side
      const m = [(e.p[0]+e.r[0])/2, (e.p[1]+e.r[1])/2, (e.p[2]+e.r[2])/2];
      const cands = grid.get(cellKey(...m)) || [];
      const covered = cands.some(o => o !== e && onSegment(m, o) && o.f.some(f => coplanar(f, e.f[0])));
      feature = !covered; seam = covered;
    } else {
      let samePlane = false;
      for (let a = 0; a < e.f.length && !samePlane; a++)
        for (let b = a + 1; b < e.f.length; b++) if (coplanar(e.f[a], e.f[b])) { samePlane = true; break; }
      feature = !samePlane;
      // a seam between floors: faces in the same plane plus a hidden slab meeting the edge at an angle
      // (coincident slabs facing opposite ways do not count, so no lines are drawn across floors)
      let crossing = false;
      if (samePlane && e.f.length > 2)
        for (let a = 0; a < e.f.length && !crossing; a++)
          for (let b = a + 1; b < e.f.length; b++) {
            const A = faces[e.f[a]].n, B = faces[e.f[b]].n;
            if (Math.abs(A[0]*B[0] + A[1]*B[1] + A[2]*B[2]) < cos) { crossing = true; break; }
          }
      seam = crossing;
    }
    if (feature) { outline.push([e.p, e.r]); lines.push([e.p, e.r]); }
    else if (seam) lines.push([e.p, e.r]);
  }
  return { outline, lines };
}

// ---------- what was read and worked out before, kept in the browser (IndexedDB) ----------
// Everything is filed under the element's version as Forma reports it and its place inside that element, not under
// its path. So the same base layer in another design option, or after the panel is opened again, is found again:
// triangles are not read from Forma twice, and lines, outlines and soft shadows are not worked out twice.
const DAY = 864e5, HOLD = 8000;
let editSeq = 0;                   // goes up with every change Forma reports
const memo = {
  db: null, off: false, fresh: [], puts: new Map(), timer: null,
  open() {
    if (this.off) return Promise.resolve(null);
    return this.db ||= new Promise(res => {
      try {
        const rq = indexedDB.open("pupa-forma-geometry", 2);
        rq.onupgradeneeded = () => {
          const db = rq.result;
          if (db.objectStoreNames.contains("tri")) db.deleteObjectStore("tri");       // the older store, filed by path
          if (!db.objectStoreNames.contains("d")) db.createObjectStore("d").createIndex("t", "t");
        };
        rq.onsuccess = () => { rq.result.onversionchange = () => { try { rq.result.close(); } catch {} this.off = true; }; res(rq.result); setTimeout(() => this.prune(), 30000); };
        rq.onerror = rq.onblocked = () => { this.off = true; res(null); };
      } catch { this.off = true; res(null); }
    });
  },
  // several at once: Map(key -> value) holding only the keys that were found
  async getMany(keys) {
    const out = new Map(), rest = [];
    if (!keys.length) return out;
    const waiting = new Map(this.fresh.map(f => [f[0], f[1]]));
    for (const k of keys) { if (this.puts.has(k)) out.set(k, this.puts.get(k)); else if (waiting.has(k)) out.set(k, waiting.get(k)); else rest.push(k); }
    const db = rest.length ? await this.open() : null;
    if (!db) return out;
    return new Promise(res => {
      try {
        const tx = db.transaction("d"), st = tx.objectStore("d"), now = Date.now();
        for (const k of rest) {
          const rq = st.get(k);
          rq.onsuccess = () => { const r = rq.result; if (!r) return; out.set(k, r.v); if (now - r.t > 5 * DAY) this.puts.set(k, r.v), this.tick(); };   // still in use: keep it
        }
        tx.oncomplete = () => res(out); tx.onerror = tx.onabort = () => res(out);
      } catch { res(out); }
    });
  },
  // saved a little later and in small batches, so saving never slows the drawing down. If Forma reports a change in
  // the meantime, what was not saved yet is dropped: it may have been read just as the model changed.
  put(key, value) { if (typeof stale !== "undefined" && stale) return; this.fresh.push([key, value, Date.now()]); this.tick(); },
  drop() { this.fresh.length = 0; },
  tick(ms = 2000) { this.timer ||= setTimeout(() => { this.timer = null; this.write(); }, ms); },
  async write() {
    const now = Date.now();
    while (this.fresh.length && now - this.fresh[0][2] >= HOLD) { const f = this.fresh.shift(); this.puts.set(f[0], f[1]); }
    // one batch: up to 600 records or about 12 MB
    const size = v => !v ? 8 : v.byteLength ?? (typeof v === "object" ? Object.values(v).reduce((a, x) => a + (x?.byteLength || 64), 0) : 64);
    const batch = []; let bytes = 0;
    for (const e of this.puts) { batch.push(e); bytes += size(e[1]); if (batch.length >= 600 || bytes > 12e6) break; }
    const db = batch.length ? await this.open() : null;
    if (db) {
      await new Promise(res => {
        try {
          const tx = db.transaction("d", "readwrite"), st = tx.objectStore("d");
          for (const [k, v] of batch) st.put({ t: now, v }, k);
          tx.oncomplete = res; tx.onerror = tx.onabort = () => { console.warn("local store", tx.error); res(); };
        } catch (e) { console.warn("local store", e); res(); }
      });
    }
    for (const [k, v] of batch) if (this.puts.get(k) === v) this.puts.delete(k);
    if (this.puts.size) this.tick(60); else if (this.fresh.length) this.tick();
  },
  async clear() { this.fresh.length = 0; this.puts.clear(); const db = await this.open(); try { db?.transaction("d", "readwrite").objectStore("d").clear(); } catch {} },
  // what was not used for three weeks goes
  async prune() {
    const db = await this.open(); if (!db) return;
    try {
      const st = db.transaction("d", "readwrite").objectStore("d"), rq = st.index("t").openKeyCursor(IDBKeyRange.upperBound(Date.now() - 21 * DAY));
      rq.onsuccess = () => { const c = rq.result; if (c) { st.delete(c.primaryKey); c.continue(); } };
    } catch {}
  },
};
// a short, practically unique name for a long text (two 53-bit hashes)
function hash53(str, seed) {
  let h1 = 0xdeadbeef ^ seed, h2 = 0x41c6ce57 ^ seed;
  for (let i = 0, ch; i < str.length; i++) { ch = str.charCodeAt(i); h1 = Math.imul(h1 ^ ch, 2654435761); h2 = Math.imul(h2 ^ ch, 1597334677); }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return 4294967296 * (2097151 & h2) + (h1 >>> 0);
}
const hash2 = str => hash53(str, 1).toString(36) + "." + hash53(str, 2).toString(36);
// version of the top-level element a path belongs to, as Forma reports it (only when the whole element tree is known)
const storeSig = path => (typeof sigMode !== "undefined" && sigMode === "tree" && sigs ? sigs.get(rootKey(path)) : null) || null;
// the name an element's data is filed under: its top-level element's version and position, and its place inside it.
// null when Forma does not tell versions: then nothing is kept between sessions.
const chCache = new Map();
function chOf(path) {
  let h = chCache.get(path);
  if (h !== undefined) return h;
  const sig = storeSig(path);
  if (!sig) return null;
  const i = path.indexOf("/", path.indexOf("/") + 1);
  h = hash2(sig + "#" + (i < 0 ? "" : path.slice(i + 1)));
  chCache.set(path, h);
  return h;
}
// edges are kept as plain numbers: 6 per edge
const packEdges = edges => { const a = new Float32Array(edges.length * 6); let o = 0; for (const [p, q] of edges) { a[o++] = p[0]; a[o++] = p[1]; a[o++] = p[2]; a[o++] = q[0]; a[o++] = q[1]; a[o++] = q[2]; } return a; };
const unpackEdges = a => { const out = new Array(a.length / 6); for (let i = 0, o = 0; o < a.length; i++, o += 6) out[i] = [[a[o], a[o+1], a[o+2]], [a[o+3], a[o+4], a[o+5]]]; return out; };

// triangles of one element: read from Forma once, then kept until that element changes, also between sessions
const triWaiting = new Map();
let triEpoch = 0;                  // goes up when the model changes, so an answer that was on its way is not kept
const TRI_POOL = 10;               // Forma requests at a time
const triValue = t => t && t.length >= 9 ? t : null;
function triOf(path) {
  if (triCache.has(path)) return Promise.resolve(triCache.get(path));
  if (triWaiting.has(path)) return triWaiting.get(path);
  const epoch = triEpoch, ch = chOf(path), key = ch && "T:" + ch;
  const job = (async () => {
    if (key) {
      const got = await memo.getMany([key]);
      if (got.has(key)) { const v = triValue(got.get(key)); if (epoch === triEpoch) triCache.set(path, v); return v; }
    }
    try {
      const v = triValue(await ask(Forma.geometry.getTriangles({ path })));
      if (epoch === triEpoch) { triCache.set(path, v); if (key && (!v || v.length < 6e6)) memo.put(key, v); }
      return v;
    } catch (e) {
      console.warn("triangles failed", path, e);
      if (epoch === triEpoch && !e?.late) triCache.set(path, null);
      return null;
    }
  })().finally(() => triWaiting.delete(path));
  triWaiting.set(path, job);
  return job;
}
// triangles of many elements: what is kept in the browser is fetched in one go, the rest is read from Forma a few at a time
async function primeTris(paths) {
  const need = paths.filter(p => !triCache.has(p) && !triWaiting.has(p) && chOf(p));
  if (need.length < 2) return;
  const epoch = triEpoch, got = await memo.getMany(need.map(p => "T:" + chOf(p)));
  if (epoch !== triEpoch) return;
  for (const p of need) { const k = "T:" + chOf(p); if (got.has(k) && !triCache.has(p)) triCache.set(p, triValue(got.get(k))); }
}
async function trisOf(paths) { await primeTris(paths); return pool(paths, TRI_POOL, triOf); }
async function trianglesFor(paths) {
  return (await trisOf(paths)).filter(Boolean);
}

// straight runs of edges become one edge: fewer, longer lines to draw, and the same picture.
// Two edges are joined when one starts where the other ends (within 1 cm) and they point the same way.
function mergeCollinear(edges) {
  const n = edges.length;
  if (n < 2) return edges;
  const lo = new Array(n), hi = new Array(n), dk = new Array(n), startAt = new Map();
  const pk = p => Math.round(p[0] * 100) + "," + Math.round(p[1] * 100) + "," + Math.round(p[2] * 100);
  for (let i = 0; i < n; i++) {
    let [a, b] = edges[i];
    let dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
    const L = Math.hypot(dx, dy, dz);
    if (L < 1e-6) { dk[i] = null; lo[i] = a; hi[i] = b; continue; }
    dx /= L; dy /= L; dz /= L;
    // one way round for every edge on the same line: the largest component points up the axis
    const ax = Math.abs(dx), ay = Math.abs(dy), az = Math.abs(dz), m = ax >= ay && ax >= az ? dx : ay >= az ? dy : dz;
    if (m < 0) { const t = a; a = b; b = t; dx = -dx; dy = -dy; dz = -dz; }
    lo[i] = a; hi[i] = b; dk[i] = Math.round(dx * 1000) + "," + Math.round(dy * 1000) + "," + Math.round(dz * 1000);
    const k = pk(a) + "|" + dk[i];
    if (!startAt.has(k)) startAt.set(k, i);
  }
  const next = new Int32Array(n).fill(-1), taken = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    if (!dk[i]) continue;
    const j = startAt.get(pk(hi[i]) + "|" + dk[i]);
    if (j !== undefined && j !== i && !taken[j]) { next[i] = j; taken[j] = 1; }
  }
  const out = [];
  for (let i = 0; i < n; i++) {
    if (taken[i]) continue;                          // continues another edge
    let j = i, guard = 0;
    while (next[j] >= 0 && guard++ < n) j = next[j];
    out.push(j === i ? edges[i] : [lo[i], hi[j]]);
  }
  return out;
}

// option buildings sit directly under the proposal root ("root/<id>"); base buildings sit inside a base layer ("root/<layer>/<id>")
async function buildingGroups(all) {
  all ||= await Forma.geometry.getPathsByCategory({ category: "building" });
  const set = new Set(all);
  const underAnother = p => {                        // is one of its parents a building too?
    for (let i = p.lastIndexOf("/"); i > 0; i = p.lastIndexOf("/", i - 1)) if (set.has(p.slice(0, i))) return true;
    return false;
  };
  const option = [], base = [];
  for (const p of all) {
    if (underAnother(p)) continue;                   // part of another listed building, already covered
    (p.split("/").length <= 2 ? option : base).push(p);
  }
  return { option, base };
}

// Outline = real geometry edges of the whole layer, robust to messy models:
// 1. parts of faces hidden inside the model (two faces back to back within `gap`, e.g. walls between units,
//    slabs between floors) draw no edges
// 2. a face edge is kept only where no other face in the same plane continues within `gap` metres beyond it
//    ("same plane" = angle within `angleDeg` and offset within `gap`)
// 3. edges are checked in short pieces, so a partly covered edge keeps only its open part
async function outlineEdges(triArrays, gap = 0.2, angleDeg = 3, pause = null) {
  const cosA = Math.cos(angleDeg * Math.PI / 180);
  const T = [];   // { a, b, c, n, d }
  for (const tri of triArrays) {
    for (let i = 0; i + 8 < tri.length; i += 9) {
      const a = [tri[i], tri[i+1], tri[i+2]], b = [tri[i+3], tri[i+4], tri[i+5]], c = [tri[i+6], tri[i+7], tri[i+8]];
      const u = [b[0]-a[0], b[1]-a[1], b[2]-a[2]], v = [c[0]-a[0], c[1]-a[1], c[2]-a[2]];
      let n = [u[1]*v[2]-u[2]*v[1], u[2]*v[0]-u[0]*v[2], u[0]*v[1]-u[1]*v[0]];
      const len = Math.hypot(...n);
      if (len < 1e-6) continue;
      n = n.map(x => x / len);
      T.push({ a, b, c, n, d: n[0]*a[0] + n[1]*a[1] + n[2]*a[2] });
    }
  }
  // spatial grid over triangle bounding boxes; very large triangles go in a short list that is always checked
  const CELL = 4, grid = new Map(), big = [];
  const ck = (x, y, z) => ((x + 524288) * 1048576 + (y + 524288)) * 4096 + (z + 2048);     // one number per cell
  for (let idx = 0; idx < T.length; idx++) {
    const t = T[idx];
    const lo = [0, 1, 2].map(k => Math.floor((Math.min(t.a[k], t.b[k], t.c[k]) - gap) / CELL));
    const hi = [0, 1, 2].map(k => Math.floor((Math.max(t.a[k], t.b[k], t.c[k]) + gap) / CELL));
    if ((hi[0] - lo[0] + 1) * (hi[1] - lo[1] + 1) * (hi[2] - lo[2] + 1) > 4000) { big.push(idx); continue; }
    for (let x = lo[0]; x <= hi[0]; x++) for (let y = lo[1]; y <= hi[1]; y++) for (let z = lo[2]; z <= hi[2]; z++) {
      const k = ck(x, y, z);
      let l = grid.get(k); if (!l) grid.set(k, l = []); l.push(idx);
    }
    if (pause && (idx & 1023) === 1023) await pause();
  }
  const none = [];
  const near = p => grid.get(ck(Math.floor(p[0] / CELL), Math.floor(p[1] / CELL), Math.floor(p[2] / CELL))) || none;
  // is point p on triangle t (within planeTol of its plane, inside its outline with a small margin)?
  const onTri = (p, t, planeTol) => {
    if (Math.abs(t.n[0]*p[0] + t.n[1]*p[1] + t.n[2]*p[2] - t.d) > planeTol) return false;
    const v0 = [t.c[0]-t.a[0], t.c[1]-t.a[1], t.c[2]-t.a[2]], v1 = [t.b[0]-t.a[0], t.b[1]-t.a[1], t.b[2]-t.a[2]];
    const v2 = [p[0]-t.a[0], p[1]-t.a[1], p[2]-t.a[2]];
    const d00 = v0[0]*v0[0]+v0[1]*v0[1]+v0[2]*v0[2], d01 = v0[0]*v1[0]+v0[1]*v1[1]+v0[2]*v1[2];
    const d02 = v0[0]*v2[0]+v0[1]*v2[1]+v0[2]*v2[2], d11 = v1[0]*v1[0]+v1[1]*v1[1]+v1[2]*v1[2];
    const d12 = v1[0]*v2[0]+v1[1]*v2[1]+v1[2]*v2[2];
    const den = d00 * d11 - d01 * d01;
    if (den === 0) return false;
    const s = (d11 * d02 - d01 * d12) / den, r = (d00 * d12 - d01 * d02) / den, e = 1e-3;
    return s >= -e && r >= -e && s + r <= 1 + e;
  };
  // 2. open edges
  const probes = [0.03, gap / 2, gap].filter((x, i, arr) => x > 0 && arr.indexOf(x) === i);
  // is there another face at p, lying in the same plane as t (same = 1) or back to back with it (same = -1)?
  const faceAt = (t, p, same) => {
    for (const list of [near(p), big]) for (const j of list) {
      const o = T[j];
      if (o === t) continue;
      const dot = t.n[0]*o.n[0] + t.n[1]*o.n[1] + t.n[2]*o.n[2];
      if (same > 0 ? dot < cosA : dot > -cosA) continue;
      if (onTri(p, o, gap)) return true;
    }
    return false;
  };
  const covered = (t, p) => faceAt(t, p, 1);
  // a point on face t is hidden when another face lies on it facing the opposite way
  const hidden = (t, p) => faceAt(t, p, -1);
  const out = [], seen = new Set();
  const qk = p => p.map(x => Math.round(x * 20)).join(",");   // 5 cm keys to drop duplicates
  let count = 0;
  for (const t of T) {
    if (pause && (++count & 63) === 0) await pause();
    const V = [t.a, t.b, t.c];
    for (let k = 0; k < 3; k++) {
      const a = V[k], b = V[(k + 1) % 3], c = V[(k + 2) % 3];
      const dir = [b[0]-a[0], b[1]-a[1], b[2]-a[2]];
      const L = Math.hypot(...dir);
      if (L < 0.01) continue;
      // in-plane direction pointing out of the triangle across this edge
      let p = [dir[1]*t.n[2]-dir[2]*t.n[1], dir[2]*t.n[0]-dir[0]*t.n[2], dir[0]*t.n[1]-dir[1]*t.n[0]];
      const pl = Math.hypot(...p); p = p.map(x => x / pl);
      if (p[0]*(c[0]-a[0]) + p[1]*(c[1]-a[1]) + p[2]*(c[2]-a[2]) > 0) p = p.map(x => -x);
      const pieces = Math.min(400, Math.max(1, Math.ceil(L / 1.5)));
      let runStart = null;
      const flushRun = (endT) => {
        if (runStart === null) return;
        const s = a.map((x, i) => x + dir[i] * runStart), e = a.map((x, i) => x + dir[i] * endT);
        const key = [qk(s), qk(e)].sort().join("|");
        if (!seen.has(key)) { seen.add(key); out.push([s, e]); }
        runStart = null;
      };
      for (let i = 0; i < pieces; i++) {
        const tm = (i + 0.5) / pieces;
        const m = a.map((x, j) => x + dir[j] * tm);
        const inside = m.map((x, j) => x - p[j] * 0.03);
        const open = !hidden(t, inside) && !probes.some(s => covered(t, m.map((x, j) => x + p[j] * s)));
        if (open && runStart === null) runStart = i / pieces;
        if (!open) flushRun(i / pieces);
      }
      flushRun(1);
    }
  }
  return out;
}


// =====================================================================
// GRAPHICS
// =====================================================================
const DEFAULTS = {
  opt:  { visible: true, palette: "light", cols: null, n: 8, con: 0, fromA: "#c9b298", fromB: "#9a9a9e", useB: false, open: true, seed: 0, mode: "original", edgesOff: false, formaCol: "#ffffff", fnOn: false, fnOpen: false, fnItems: {}, faces: true, faceCol: "#ffffff", lines: true, linesCol: "#8e8e93", linesW: 0.1, outline: true, outlineCol: "#1c1c1e", outlineW: 0.3 },
  base: { visible: true, palette: "light", cols: null, n: 8, con: 0, fromA: "#c9b298", fromB: "#9a9a9e", useB: false, open: false, seed: 0, mode: "original", edgesOff: false, formaCol: "#eeeeee", fnOn: false, fnOpen: false, fnItems: {}, faces: true, faceCol: "#e5e5ea", lines: false, linesCol: "#aeaeb2", linesW: 0.1, outline: true, outlineCol: "#8e8e93", outlineW: 0.3 },
  veg:  { visible: true, palette: "vfresh", cols: null, n: 8, con: 0, fromA: "#8fb581", fromB: "#c9b27a", useB: false, open: false, seed: 0, mode: "original", faces: true, faceCol: "#a8c69a", opacity: 1, treesOnly: false, lines: false, linesCol: "#7a9a6e", linesW: 0.1, outline: false, outlineCol: "#5b7f4f", outlineW: 0.3 },
};
const LAYERS = [
  { key: "opt",  title: "Proposal buildings", foot: "Buildings drawn in this proposal." },
  { key: "base", title: "Base buildings",   foot: "Context buildings in base layers." },
  { key: "veg",  title: "Vegetation",       foot: "" },
];
let state = {
  on: true,
  g: JSON.parse(JSON.stringify(DEFAULTS)),
  above: { on: false, floor: 5, col: "#007aff", base: false, fh: 3 },
  tol: { gap: 0.2, angle: 3 },
  dist: { on: false, from: 2, to: 8, col: "#c4001a", grad: true, farCol: "#ffe58a", hoverCol: "#5e5ce6", showUnits: false, labels: true, labelCol: "#1c1c1e", labelSize: 1.2, base: false, open: false },
  sel: { on: true, col: "#2f80ed" },
  cut: { on: false, floor: 1, mode: "level", groundOn: false, ground: 0, h: 1.8, ext: 0.4, int: 0.15, col: "#9a9a9e", wallFn: false, fn: true, base: true },
  ao: { on: false, k: 0.5, opt: true, base: true },
  gen: { on: false, hidden: {}, open: false, own: false, faceCol: "#e5e5ea", lines: false, linesCol: "#8e8e93", linesW: 0.1, outline: true, outlineCol: "#3a3a3c", outlineW: 0.3 },
  genOpt: { on: false, hidden: {}, open: false, own: false, faceCol: "#e5e5ea", lines: false, linesCol: "#8e8e93", linesW: 0.1, outline: true, outlineCol: "#3a3a3c", outlineW: 0.3 },
  fx: { open: false, win: false, bal: false, opt: true, base: false, rand: false, seed: 0, balSeed: 0, types: null, balL: 3, balD: 2, balH: 1.2, shade: 0.1, vary: 0.15, tintSeed: 0, typesOpen: false, moreOpen: false, aoOpen: false },
  selectable: true,
  v: 4,
  auto: true,
  page: "graphics", tab: "facade", scope: "option",
};

const sw = (id) => `<label class="switch"><input type="checkbox" id="${id}"><span></span></label>`;
const fnSection = key => `
      <div class="row ${key}-v disclosure" id="${key}_fnHead"><span class="lbl">Colour by function <div class="sub" id="${key}_fnSub">Off</div></span>
        <span class="chev" id="${key}_fnChev">›</span></div>
      <div class="fnbody ${key}-v hidden" id="${key}_fnBody">
        <div class="row"><span class="lbl">Override colours <div class="sub">Paints units of the chosen functions on top</div></span>${sw(key + "_fnOn")}</div>
        <div id="${key}_fnList"></div>
      </div>`;
// muted palettes: buildings differ from each other, but stay soft and greyish
const PALETTES = {
  strong: { name: "Strong grey", cols: ["#9a9a9e", "#b4b4b8", "#7c7c81", "#c6c6ca", "#8b8b90", "#a7a7ab", "#6d6d72", "#bcbcc0"] },
  light:  { name: "Light grey",  cols: ["#f4f4f5", "#e9e9ec", "#dfdfe3", "#efefef", "#e4e4e7", "#d8d8dc", "#f8f8f9", "#dcdce0"] },
  brown:  { name: "Brownish",    cols: ["#d8c8b6", "#c9b298", "#e4d7c8", "#b9a084", "#cfbaa2", "#ebe1d4", "#c1a98f", "#ddcbb7"] },
  green:  { name: "Greenish",    cols: ["#cfd9c4", "#b9c9ad", "#dde5d4", "#a9bb9c", "#c4d0b7", "#e5ebdd", "#b2c2a5", "#d4ddca"] },
};
const VEG_PALETTES = {
  vfresh:  { name: "Fresh green", cols: ["#a8c69a", "#8fb581", "#c1d8b4", "#7aa36d", "#b4cfa5", "#98bc8a", "#cfe0c3", "#86ad78"] },
  vsage:   { name: "Sage",        cols: ["#c3cdb8", "#adb9a1", "#d4dccb", "#9aa88e", "#bcc6b0", "#cbd3c1", "#a4b197", "#dde3d5"] },
  vdark:   { name: "Dark green",  cols: ["#5f7d55", "#4e6a46", "#718f66", "#435b3d", "#68865d", "#577450", "#7c9a71", "#3c5236"] },
  vautumn: { name: "Autumn",      cols: ["#c9b27a", "#b8925e", "#d4c38f", "#a8774f", "#9fae74", "#c49a62", "#b6b37c", "#8f9e64"] },
};
// colour styles: PUPA styles = the built-in palettes above + styles saved for the whole studio (Forma hub)
const STYLE_KEY = "pupa-colour-styles-v1";
let styleStore = [];
// buildings and vegetation have their own styles; saved ones carry kind "veg" (older saved styles are buildings)
const kindOf = key => key === "veg" ? "veg" : "bld";
const savedId = x => (x.kind === "veg" ? "sv:" : "s:") + x.name;
const styleById = id => id?.startsWith("s:") || id?.startsWith("sv:") ? styleStore.find(x => savedId(x) === id) : (PALETTES[id] || VEG_PALETTES[id]);
const baseCols = s => (s.cols && s.cols.length ? s.cols : (styleById(s.palette) || (s === state.g.veg ? VEG_PALETTES.vfresh : PALETTES.light)).cols);
const hex2rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255);
const rgb2hex = c => "#" + c.map(v => Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16).padStart(2, "0")).join("");
function rgb2hsl([r, g, b]) {
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn;
  if (!d) return [0, 0, l];
  const s = d / (1 - Math.abs(2 * l - 1));
  const h = mx === r ? ((g - b) / d + 6) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s, l];
}
function hsl2rgb([h, s, l]) {
  const c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs((h / 60) % 2 - 1)), m = l - c / 2;
  const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return [r + m, g + m, b + m];
}
// more colours: extra colours are mixes of neighbouring ones, a little lighter or darker, so they stay in the style
function resizeCols(base, n) {
  if (n <= base.length) return base.slice(0, n);
  const out = base.slice(), L = base.length, ts = [0.5, 0.3, 0.7];
  for (let i = 0; out.length < n; i++) {
    const a = hex2rgb(base[i % L]), b = hex2rgb(base[(i + 1) % L]), t = ts[Math.floor(i / L) % 3];
    const hsl = rgb2hsl(a.map((v, k) => v + (b[k] - v) * t));
    hsl[2] = Math.min(0.97, Math.max(0.1, hsl[2] + (i % 2 ? -0.035 : 0.035)));
    out.push(rgb2hex(hsl2rgb(hsl)));
  }
  return out;
}
// more contrast: the first and last colour stay exactly as picked; the colours between them get stronger
// saturation and are spread apart in lightness, within the range of the two end colours (0 = as saved)
function contrastCols(cols, c) {
  if (!c || cols.length < 3) return cols.slice();
  const hsl = cols.map(x => rgb2hsl(hex2rgb(x)));
  const l0 = hsl[0][2], l1 = hsl[hsl.length - 1][2];
  const lo = Math.max(0.08, Math.min(l0, l1) - 0.08), hi = Math.min(0.97, Math.max(l0, l1) + 0.08);
  const mid = hsl.slice(1, -1), mean = mid.reduce((a, x) => a + x[2], 0) / mid.length;
  return cols.map((x, i) => {
    if (i === 0 || i === cols.length - 1) return x;
    const [h, s, l] = hsl[i];
    const sat = s < 0.15 ? s : Math.min(1, s * (1 + 1.2 * c));                 // greys stay grey
    const light = Math.min(hi, Math.max(lo, mean + (l - mean) * (1 + 2.5 * c)));
    return rgb2hex(hsl2rgb([h, sat, light]));
  });
}
// shades from one or two picked colours: light to dark, mixed between the two, with a little hue play
function makeFrom(a, b, n, seed) {
  let r = (seed || 1) >>> 0;
  const rnd = () => { r = (Math.imul(r ^ (r >>> 15), 2246822507) + 0x9e3779b9) >>> 0; return r / 4294967296; };
  const out = [];
  for (let i = 0; i < n; i++) {
    const t = b ? rnd() : 0;                         // mixed in RGB, so a grey does not pull in a random hue
    const ra = hex2rgb(a), rb = hex2rgb(b || a);
    const [h, sat, l] = rgb2hsl(ra.map((v, k) => v + (rb[k] - v) * t));
    const L = l + ((i / Math.max(1, n - 1)) - 0.5) * 0.3;
    out.push(rgb2hex(hsl2rgb([(h + (rnd() - 0.5) * 12 + 360) % 360, Math.min(1, Math.max(0, sat + (rnd() - 0.5) * 0.06)), Math.min(0.96, Math.max(0.12, L))])));
  }
  return out;
}
// n colours from the first to the last, evenly spaced (mixed in lightness, saturation and hue)
function rangeCols(a, b, n) {
  const A = rgb2hsl(hex2rgb(a)), B = rgb2hsl(hex2rgb(b));
  if (!A[1]) A[0] = B[0]; if (!B[1]) B[0] = A[0];                // a grey takes the other colour's hue
  const dh = ((B[0] - A[0] + 540) % 360) - 180;
  return Array.from({ length: n }, (_, i) => { const t = n > 1 ? i / (n - 1) : 0;
    return rgb2hex(hsl2rgb([(A[0] + dh * t + 360) % 360, A[1] + (B[1] - A[1]) * t, A[2] + (B[2] - A[2]) * t])); });
}
const colsOf = s => contrastCols(resizeCols(baseCols(s), s.n || baseCols(s).length), s.con || 0);
const hashStr = s => { let x = 2166136261; for (let i = 0; i < s.length; i++) { x ^= s.charCodeAt(i); x = Math.imul(x, 16777619); } return x >>> 0; };
const lineRow = (key, k, title) => `
      <div class="row ${key}-cr"><span class="lbl">${title}</span>
        <span class="inline"><span class="inline ${key}-${k}"><input type="color" id="${key}_${k}Col"><input type="number" class="num" id="${key}_${k}W" min="0.05" step="0.05"><span class="unit">m</span></span>${sw(key + "_" + k)}</span></div>`;
function cardHtml({ key, title }) {
  return `
  <div class="layer lay-${key}">
    <div class="row lhead" id="${key}_head"><span class="chev" id="${key}_chev">›</span>
      <span class="lbl"><b>${title}</b> <span class="src" id="${key}_count"></span></span>
      <div class="seg mini" id="${key}_mode"><button data-mode="original">Forma</button><button data-mode="custom">Custom</button><button data-mode="random">Random</button></div>
      ${sw(key + "_visible")}</div>
    <div class="lbody hidden" id="${key}_body">
      <div class="${key}-r">
      <div class="row disclosure group-head" id="${key}_colHead"><span class="lbl">Colours <span class="prev" id="${key}_prev"></span>
        <div class="sub" id="${key}_palName"></div></span><span class="chev" id="${key}_colChev">›</span></div>
      <div id="${key}_colBody">
      <div class="row"><div class="chips left" id="${key}_styles"></div></div>
      <div class="fnbody" id="${key}_mine"></div>
      <div class="row"><span class="lbl">From – to <div class="sub">Pick the first and last colour: 7 colours are made between them</div></span>
        <span class="inline"><input type="color" id="${key}_fromA"><span class="prev" id="${key}_range" style="width:56px"></span><input type="color" id="${key}_fromB"></span></div>
      <div class="row"><span class="wells" id="${key}_wells"></span><button class="btn" id="${key}_shuffle">Shuffle</button></div>
      <div class="row"><span class="lbl">More colours</span>
        <div class="stepper"><button id="${key}_nMinus">−</button><span id="${key}_n"></span><button id="${key}_nPlus">+</button></div></div>
      <div class="row"><span class="lbl">More contrast</span>
        <div class="slider"><input type="range" id="${key}_con" min="0" max="1" step="0.05"><span class="val" id="${key}_conVal"></span></div></div>
      </div>
      <div class="row hidden" id="${key}_chg" style="background:#fff8e6"><span class="lbl">Colours changed <div class="sub" id="${key}_chgSub">Save them as a PUPA style?</div></span></div>
      <div class="row hidden" id="${key}_chg2" style="background:#fff8e6"><input type="text" class="txt" id="${key}_stName" placeholder="Style name">
        <button class="btn" id="${key}_stSave">Save</button><button class="btn" id="${key}_stUndo">Undo</button></div>
      </div>
      ${key !== "veg" ? `<div class="row ${key}-f"><span class="lbl">Forma's lines <div class="sub" id="${key}_edgeSub"></div></span>
        <span class="inline"><span class="inline ${key}-fcol"><input type="color" id="${key}_formaCol"></span>${sw(key + "_edges")}</span></div>` : ""}
      <div class="row ${key}-c"><span class="lbl">Faces</span>
        <span class="inline"><span class="inline ${key}-faces"><input type="color" id="${key}_faceCol"></span>${sw(key + "_faces")}</span></div>
      
      ${key === "veg" ? `<div class="row ${key}-cr" id="veg_opRow"><span class="lbl">Opacity <div class="sub" id="veg_opSub"></div></span>
        <div class="slider"><input type="range" id="veg_opacity" min="0.1" max="1" step="0.05"><span class="val" id="veg_opacityVal"></span></div></div>` : ""}
      ${key === "opt" || key === "base" ? fnSection(key) : ""}
      ${key === "opt" || key === "base" ? `<div class="row disclosure" id="${key}_genHead"><span class="lbl">Generic models <div class="sub" id="${key}_genSub">Tap to find them</div></span><span class="chev" id="${key}_genChev">›</span></div>
      <div class="fnbody hidden" id="${key}_genBody">
        <div class="row"><span class="lbl">Style with ${key === "opt" ? "proposal" : "base"} buildings <div class="sub">Drawn with their colours, lines and outline. Parts that copy a building are left out</div></span>${sw(key + "_genOn")}</div>
        <div id="${key}_genStyleRows">
        <div class="row"><span class="lbl">Own colour and lines <div class="sub">Off: same as the ${key === "opt" ? "proposal" : "base"} buildings</div></span>${sw(key + "_genOwn")}</div>
        <div id="${key}_genOwnRows">
          <div class="row"><span class="lbl">Faces</span><input type="color" id="${key}_genFaceCol"></div>
          ${["Lines", "Outline"].map(L => `<div class="row"><span class="lbl">${L === "Lines" ? "All lines" : "Outline"}</span>
            <span class="inline"><span class="inline" id="${key}_gen${L}Box"><input type="color" id="${key}_gen${L}Col"><input type="number" class="num" id="${key}_gen${L}W" min="0.05" step="0.05"><span class="unit">m</span></span>${sw(key + "_gen" + L)}</span></div>`).join("")}
        </div>
        </div>
        <div class="row" id="${key}_genKeepRow"><span class="lbl">Keep model colours <div class="sub">Models keep the colours set in them; others take the layer colour. <span id="${key}_genColNote"></span></div></span>
          <span class="inline"><button class="btn" id="${key}_genInfo" title="Copies what Forma stores about these models' colours">Copy info</button>${sw(key + "_genKeep")}</span></div>
        <div id="${key}_genList"></div>
      </div>` : ""}
      ${lineRow(key, "lines", "All lines")}
      ${lineRow(key, "outline", "Outline")}
      <div class="row ${key}-o"><span class="sub">Forma's own look.</span></div>
    </div>
  </div>`;
}
$("cards").innerHTML = LAYERS.map(cardHtml).join("");

