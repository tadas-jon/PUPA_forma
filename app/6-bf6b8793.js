// ---------- distance between buildings ----------
function segDist(a, b, c, d) {
  // closest points between segments ab and cd in plan: returns [dist, p, q]
  const cross = (o, p, q) => (p[0]-o[0]) * (q[1]-o[1]) - (p[1]-o[1]) * (q[0]-o[0]);
  const d1 = cross(c, d, a), d2 = cross(c, d, b), d3 = cross(a, b, c), d4 = cross(a, b, d);
  if (((d1 > 0) !== (d2 > 0)) && ((d3 > 0) !== (d4 > 0))) return [0, a, a];
  const ps = (p, s0, s1) => {
    const vx = s1[0]-s0[0], vy = s1[1]-s0[1], L2 = vx*vx + vy*vy;
    const t = L2 ? Math.max(0, Math.min(1, ((p[0]-s0[0])*vx + (p[1]-s0[1])*vy) / L2)) : 0;
    const q = [s0[0] + t*vx, s0[1] + t*vy];
    return [Math.hypot(p[0]-q[0], p[1]-q[1]), p, q];
  };
  return [ps(a, c, d), ps(b, c, d), ps(c, a, b), ps(d, a, b)].reduce((m, r) => r[0] < m[0] ? r : m);
}

// facades of a building in plan: one entry per wall (plan segment, outward normal, height range).
// A wall may lean up to 15° (a little more is let through, for rounding). A leaning wall moves k metres along its normal
// for every metre up; its plan segment s is given at its foot (height zr). ti = where its triangles start in `tri`.
const WALL_TILT = Math.sin(15.5 * Math.PI / 180);
const segAt = (o, z) => {
  if (!o.k) return o.s;
  const d = o.k * (Math.min(Math.max(z, o.z0), o.z1) - o.zr);
  return [[o.s[0][0] + o.n[0] * d, o.s[0][1] + o.n[1] * d], [o.s[1][0] + o.n[0] * d, o.s[1][1] + o.n[1] * d]];
};
const wallCache = new Map();
async function wallsOf(path) {
  if (wallCache.has(path)) return wallCache.get(path);
  const [tri] = await trianglesFor([path]);
  const walls = new Map();
  let zmin = Infinity, zmax = -Infinity;
  if (tri) for (let i = 0; i + 8 < tri.length; i += 9) {
    const P = [0, 1, 2].map(k => [tri[i+3*k], tri[i+3*k+1], tri[i+3*k+2]]);
    for (const p of P) { zmin = Math.min(zmin, p[2]); zmax = Math.max(zmax, p[2]); }
    const ax = P[1][0]-P[0][0], ay = P[1][1]-P[0][1], az = P[1][2]-P[0][2];
    const bx = P[2][0]-P[0][0], by = P[2][1]-P[0][1], bz = P[2][2]-P[0][2];
    const nx = ay*bz - az*by, ny = az*bx - ax*bz, nz = ax*by - ay*bx, nl = Math.hypot(nx, ny, nz);
    if (nl === 0 || Math.abs(nz / nl) > WALL_TILT) continue;
    const hl = Math.hypot(nx, ny), n = [nx / hl, ny / hl];
    // how far the wall runs along its plan line, and where that line is at the wall's foot
    let u0 = Infinity, u1 = -Infinity, low = P[0];
    for (const q of P) { const u = n[0] * q[1] - n[1] * q[0]; if (u < u0) u0 = u; if (u > u1) u1 = u; if (q[2] < low[2]) low = q; }
    if (u1 - u0 < 0.2) continue;
    const v = low[0] * n[0] + low[1] * n[1];
    const s = [[n[0] * v - n[1] * u0, n[1] * v + n[0] * u0], [n[0] * v - n[1] * u1, n[1] * v + n[0] * u1]];
    const k = Math.abs(nz / nl) < 0.005 ? 0 : -nz / hl;
    const z0 = Math.min(P[0][2], P[1][2], P[2][2]), z1 = Math.max(P[0][2], P[1][2], P[2][2]);
    // the two triangles of one wall share plan line and heights; walls of different floors stay apart
    const key = s.map(p => p.map(v => Math.round(v * 10)).join(",")).sort().join("|") + "|" + Math.round(n[0] * 10) + "," + Math.round(n[1] * 10);
    let list = walls.get(key);
    if (!list) walls.set(key, list = []);
    const w = list.find(x => x.z0 < z1 - 0.05 && z0 < x.z1 - 0.05);
    if (w) { w.z0 = Math.min(w.z0, z0); w.z1 = Math.max(w.z1, z1); w.ti.push(i); }
    else list.push({ s, n, z0, z1, k, zr: z0, ti: [i] });
  }
  const all = [...walls.values()].flat();
  let box = [Infinity, Infinity, -Infinity, -Infinity];
  for (const w of all) for (const p of w.s) box = [Math.min(box[0], p[0]), Math.min(box[1], p[1]), Math.max(box[2], p[0]), Math.max(box[3], p[1])];
  const res = all.length ? { walls: all, box, zmin, zmax, tri } : null;
  wallCache.set(path, res);
  return res;
}

// floor bands of a building, absolute heights: from Forma's floor data, else every `fh` metres
async function bandsOf(path, W, fh) {
  const fl = await floorsCached(path);
  const bands = [];
  if (fl.length) {
    for (let i = 0; i < fl.length; i++) {
      const za = W.zmin + fl[i].elevation;
      const zb = i + 1 < fl.length ? W.zmin + fl[i + 1].elevation : (fl[i].height ? za + fl[i].height : W.zmax);
      if (zb - za > 0.3) bands.push([za, Math.min(zb, W.zmax)]);
    }
  } else for (let z = W.zmin; z < W.zmax - 0.3; z += fh) bands.push([z, Math.min(z + fh, W.zmax)]);
  return bands;
}

// simple stroke font for distance labels (x 0..1, y 0..2)
const GLYPHS = {
  "0": [[[0,0],[1,0],[1,2],[0,2],[0,0]]], "1": [[[0.5,0],[0.5,2],[0.2,1.7]]], "2": [[[0,2],[1,2],[1,1],[0,1],[0,0],[1,0]]],
  "3": [[[0,2],[1,2],[1,0],[0,0]],[[0.2,1],[1,1]]], "4": [[[0,2],[0,1],[1,1]],[[1,2],[1,0]]], "5": [[[1,2],[0,2],[0,1],[1,1],[1,0],[0,0]]],
  "6": [[[1,2],[0,2],[0,0],[1,0],[1,1],[0,1]]], "7": [[[0,2],[1,2],[0.4,0]]], "8": [[[0,0],[1,0],[1,2],[0,2],[0,0]],[[0,1],[1,1]]],
  "9": [[[0,0],[1,0],[1,2],[0,2],[0,1],[1,1]]], ".": [[[0.4,0],[0.6,0],[0.6,0.2],[0.4,0.2],[0.4,0]]],
  "m": [[[0,0],[0,1.2],[0.5,1.2],[0.5,0]],[[0.5,1.2],[1,1.2],[1,0]]],
};
// text standing on the facade at point c (plan) height z, facing out along n
function textEdges(text, c, z, n, size) {
  const right = [-n[1], n[0]];                 // reads left to right when you look at the facade from outside
  const sc = size / 2, adv = sc * 1.45;
  const width = text.length * adv - sc * 0.45;
  const edges = [];
  [...text].forEach((ch, i) => {
    for (const line of GLYPHS[ch] || []) for (let k = 0; k + 1 < line.length; k++) {
      const P = [line[k], line[k + 1]].map(([x, y]) => {
        const u = -width / 2 + i * adv + x * sc;
        return [c[0] + right[0] * u + n[0] * 0.15, c[1] + right[1] * u + n[1] * 0.15, z + y * sc];
      });
      edges.push(P);
    }
  });
  return edges;
}

const hexRgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
function colouredMesh(pos, rgbs) {           // rgbs: one [r,g,b] per vertex
  const { pos: p, nor } = faceGeometry([new Float32Array(pos)]);
  const color = new Uint8Array((p.length / 3) * 4);
  for (let v = 0; v < p.length / 3; v++) { const c = rgbs[v]; color[v*4] = c[0]; color[v*4+1] = c[1]; color[v*4+2] = c[2]; color[v*4+3] = 255; }
  return { position: new Float32Array(p), normal: new Float32Array(nor), color };
}

let distMeshIds = [], distRes = null;
async function applyDist() {
  for (const id of distMeshIds) { try { await Forma.render.remove({ id }); } catch {} }
  distMeshIds = []; distRes = null;
  const D = state.dist;
  if (!D.on) { renderDistList(); showUnits(); return; }
  const from = Math.min(D.from, D.to), to = Math.max(D.from, D.to);
  const opt = groups.opt, all = D.base ? [...groups.opt, ...groups.base] : groups.opt;
  status(`Checking facades floor by floor (${opt.length} buildings)…`);
  const W = new Map();
  await trisOf(all);                                      // read what is missing, a few at a time
  await pool(opt, 4, floorsCached);
  for (const p of all) { W.set(p, await wallsOf(p)); await breathe(); }
  const near = hexRgb(D.col), far = hexRgb(D.grad ? D.farCol : D.col);
  const colourAt = d => { const k = to > from ? Math.min(1, Math.max(0, (d - from) / (to - from))) : 0; return near.map((c, i) => Math.round(c + (far[i] - c) * k)); };
  const pos = [], cols = [], labels = [], placed = [], strips = [];
  const floorStats = new Map();    // "path|floor" -> { path, floor, total, hit, dmin }
  const STRIP = 1, BAND = 1;
  const textW = (txt, size) => txt.length * size / 2 * 1.45 - size / 2 * 0.45;
  const fits = (c, z, n, wTxt, hTxt) => {
    const right = [-n[1], n[0]];
    for (const p of placed) {
      if (n[0] * p.n[0] + n[1] * p.n[1] < 0.9) continue;
      if (Math.abs((c[0] - p.c[0]) * n[0] + (c[1] - p.c[1]) * n[1]) > 1) continue;
      const du = Math.abs((c[0] - p.c[0]) * right[0] + (c[1] - p.c[1]) * right[1]);
      if (du < (wTxt + p.w) / 2 + 0.3 && Math.abs(z - p.z) < (hTxt + p.h) / 2 + 0.2) return false;
    }
    return true;
  };
  // first wall hit by a straight line out of the facade, at height band [za, zb]
  // walls that a line out of wall w can reach at all: in front of it, within `reach`, at its heights
  const inFront = (w, list, reach) => {
    const [p0, p1] = w.s, ex = p1[0] - p0[0], ey = p1[1] - p0[1], L = Math.hypot(ex, ey) || 1, ux = ex / L, uy = ey / L, out = [];
    for (const [b, walls] of list) for (const o of walls) {
      if (o === w || o.z1 < w.z0 + 0.3 || o.z0 > w.z1 - 0.3) continue;
      let vmin = Infinity, vmax = -Infinity, umin = Infinity, umax = -Infinity;
      for (const q of o.s) {
        const dx = q[0] - p0[0], dy = q[1] - p0[1], v = dx * w.n[0] + dy * w.n[1], u = dx * ux + dy * uy;
        if (v < vmin) vmin = v; if (v > vmax) vmax = v; if (u < umin) umin = u; if (u > umax) umax = u;
      }
      // leaning walls stand elsewhere higher up: looked for that much wider here, checked exactly floor by floor below
      const m = w.k || o.k ? Math.abs(w.k) * (w.z1 - w.z0) + Math.abs(o.k) * (o.z1 - o.z0) : 0;
      if (vmax < 0.01 - m || vmin > reach + 0.01 + m || umax < -0.01 - m || umin > L + 0.01 + m) continue;
      out.push([b, o]);
    }
    return out;
  };
  const rayHit = (c, n, list, za, zb) => {
    let best = Infinity, who = null;
    for (const [b, o] of list) {
      if (Math.min(zb, o.z1) - Math.max(za, o.z0) < 0.3) continue;   // nothing at this height
      const [A, B] = segAt(o, za), ex = B[0] - A[0], ey = B[1] - A[1];
      const den = n[0] * ey - n[1] * ex;
      if (Math.abs(den) < 1e-9) continue;
      const wx = A[0] - c[0], wy = A[1] - c[1];
      const t = (wx * ey - wy * ex) / den, u = (wx * n[1] - wy * n[0]) / den;
      if (t > 0.01 && u >= -1e-6 && u <= 1 + 1e-6 && t < best) { best = t; who = b; }
    }
    return [best, who];
  };
  const paint = (n, s0, s1, za, zb, d, k = 0) => {             // k: how much the wall leans; the strip leans with it
    const off = [n[0] * 0.06, n[1] * 0.06], top = 0.06 + k * (zb - za), offT = [n[0] * top, n[1] * top];
    const q = [[s0[0]+off[0], s0[1]+off[1], za], [s1[0]+off[0], s1[1]+off[1], za], [s1[0]+offT[0], s1[1]+offT[1], zb], [s0[0]+offT[0], s0[1]+offT[1], zb]];
    const c = colourAt(d);
    for (const v of [q[0], q[1], q[2], q[0], q[2], q[3]]) { pos.push(...v); cols.push(c); }
  };
  for (const a of opt) {
    const A = W.get(a); if (!A) continue;
    const bands = await bandsOf(a, A, state.above.fh || 3);
    const othersList = all.filter(b => {
      if (b === a) return false;
      const B = W.get(b); if (!B) return false;
      const gx = Math.max(0, A.box[0] - B.box[2], B.box[0] - A.box[2]), gy = Math.max(0, A.box[1] - B.box[3], B.box[1] - A.box[3]);
      return Math.hypot(gx, gy) <= to;
    }).map(b => [b, W.get(b).walls]);
    const own = [[a, A.walls]];
    for (const w of A.walls) {
      await breathe();
      const inside = inFront(w, own, 0.5), facing = inFront(w, othersList, to);
      const [p0, p1] = w.s, L = Math.hypot(p1[0]-p0[0], p1[1]-p0[1]);
      const nStrips = Math.max(1, Math.round(L / STRIP));
      const foot = t => [p0[0] + (p1[0]-p0[0]) * t, p0[1] + (p1[1]-p0[1]) * t];
      bands.forEach(([ba, bb], fi) => {
        const za = Math.max(ba, w.z0), zb = Math.min(bb, w.z1);
        if (zb - za < 0.3) return;
        const sh = w.k ? w.k * (za - w.zr) : 0;                // a leaning wall: where it is at the bottom of this floor
        const at = sh ? t => { const q = foot(t); return [q[0] + w.n[0] * sh, q[1] + w.n[1] * sh]; } : foot;
        // walls inside the building (another part of the same building right behind) are not facades
        const mid = at(0.5);
        if (rayHit(mid, w.n, inside, za, zb)[0] < 0.5) return;
        const fk = a + "|" + fi;
        const st = floorStats.get(fk) || floorStats.set(fk, { path: a, floor: fi + 1, total: 0, hit: 0, dmin: Infinity }).get(fk);
        st.total += L * (zb - za);
        if (!facing.length) return;
        const ds = [];
        for (let i = 0; i < nStrips; i++) {
          const [d] = rayHit(at((i + 0.5) / nStrips), w.n, facing, za, zb);
          ds.push(d >= from && d <= to ? { i, d } : null);
        }
        let g = null;
        const close = () => {
          if (!g) return;
          const s0 = at(g.i0 / nStrips), s1 = at(g.i1 / nStrips), len = (g.i1 - g.i0) / nStrips * L;
          paint(w.n, s0, s1, za, zb, g.dmin, w.k);
          strips.push({ path: a, floor: fi, s0, s1, za, zb, n: w.n, d: g.dmin, len });
          st.hit += len * (zb - za); st.dmin = Math.min(st.dmin, g.dmin);
          if (D.labels) {
            const txt = g.dmin.toFixed(1) + "m", wTxt = textW(txt, D.labelSize), hTxt = D.labelSize;
            const zc = (za + zb) / 2, lean = w.k ? w.k * (zc - za + (w.k > 0 ? hTxt / 2 : -hTxt / 2)) : 0;
            const c0 = at((g.i0 + g.i1) / 2 / nStrips), c = lean ? [c0[0] + w.n[0] * lean, c0[1] + w.n[1] * lean] : c0;
            if (len >= wTxt + 0.6 && zb - za >= hTxt + 0.4 && fits(c, zc, w.n, wTxt, hTxt)) {
              for (const e of textEdges(txt, c, zc - hTxt / 2, w.n, D.labelSize)) labels.push(e);
              placed.push({ c, z: zc, n: w.n, w: wTxt, h: hTxt });
            }
          }
          g = null;
        };
        for (const s of ds) {
          if (!s) { close(); continue; }
          const band = Math.floor(s.d / BAND);
          if (g && band === g.band) { g.i1 = s.i + 1; g.dmin = Math.min(g.dmin, s.d); }
          else { close(); g = { i0: s.i, i1: s.i + 1, band, dmin: s.d }; }
        }
        close();
      });
    }
  }
  for (let s = 0; s < pos.length; s += 1800000) {
    const m = colouredMesh(pos.slice(s, s + 1800000), cols.slice(s / 3, s / 3 + 600000));
    distMeshIds.push(await sendMesh(m));
  }
  if (labels.length) {
    const bars = barsFromEdges(labels, Math.max(0.04, D.labelSize * 0.1));
    for (const c of toChunks(bars.pos, bars.nor, D.labelCol)) distMeshIds.push(await sendMesh(c));
  }
  const units = await unitStats(strips);
  const floors = [...floorStats.values()];
  distRes = {
    floors, units, strips,
    total: floors.reduce((s, f) => s + f.total, 0), hit: floors.reduce((s, f) => s + f.hit, 0),
    floorsHit: floors.filter(f => f.hit > 0).length,
  };
  pickedRow = null;
  renderDistList();
  showUnits();
  status(distRes.hit ? `${Math.round(distRes.hit)} m² of facade between ${from} and ${to} m.` : `No facades between ${from} and ${to} m.`);
}

// facade of each unit, and how much of it is highlighted
async function unitStats(strips) {
  let d;
  try { d = await loadFunctions("opt"); } catch { return null; }
  if (!d.spaces.length) return null;
  const units = new Map();    // path|unit -> stats
  const byBuildingLevel = new Map();
  for (const sp of d.spaces) {
    const ring = sp.ring.map(p => applyM(sp.M, [p[0], p[1], sp.z0]));
    const z0 = applyM(sp.M, [sp.ring[0][0], sp.ring[0][1], sp.z0])[2], z1 = applyM(sp.M, [sp.ring[0][0], sp.ring[0][1], sp.z1])[2];
    const area2 = ring.reduce((s, p, i) => { const q = ring[(i + 1) % ring.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0);
    const r = area2 < 0 ? ring.slice().reverse() : ring;          // counter-clockwise
    const rec = { sp, ring: r, z0, z1 };
    const k = sp.path + "|" + sp.level;
    (byBuildingLevel.get(k) || byBuildingLevel.set(k, []).get(k)).push(rec);
  }
  const inside = (p, ring) => {
    let c = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++)
      if ((ring[i][1] > p[1]) !== (ring[j][1] > p[1]) && p[0] < (ring[j][0] - ring[i][0]) * (p[1] - ring[i][1]) / (ring[j][1] - ring[i][1]) + ring[i][0]) c = !c;
    return c;
  };
  const stripsBy = new Map();
  for (const s of strips) { const k = s.path; (stripsBy.get(k) || stripsBy.set(k, []).get(k)).push(s); }
  for (const [k, recs] of byBuildingLevel) {
    await breathe();
    for (const rec of recs) {
      const { sp, ring, z0, z1 } = rec, h = z1 - z0;
      const uk = sp.path + "|" + sp.unit;
      const u = units.get(uk) || units.set(uk, { path: sp.path, unit: sp.unit, name: sp.name, floors: new Set(), facade: 0, hit: 0, dmin: Infinity }).get(uk);
      u.floors.add(sp.level + 1);
      for (let i = 0; i < ring.length; i++) {
        const p = ring[i], q = ring[(i + 1) % ring.length];
        const ex = q[0] - p[0], ey = q[1] - p[1], L = Math.hypot(ex, ey);
        if (L < 0.1) continue;
        const o = [ey / L, -ex / L];                                // outward for a counter-clockwise ring
        const m = [(p[0] + q[0]) / 2 + o[0] * 0.3, (p[1] + q[1]) / 2 + o[1] * 0.3];
        if (recs.some(r2 => r2 !== rec && inside(m, r2.ring))) continue;   // shared with a neighbouring unit
        u.facade += L * h;
        for (const s of stripsBy.get(sp.path) || []) {
          if (s.n[0] * o[0] + s.n[1] * o[1] < 0.9) continue;
          const zo = Math.min(z1, s.zb) - Math.max(z0, s.za);
          if (zo < 0.3) continue;
          // the strip must lie on this edge: close to its line
          const dist = pt => Math.abs((pt[0] - p[0]) * o[0] + (pt[1] - p[1]) * o[1]);
          if (dist(s.s0) > 0.5 || dist(s.s1) > 0.5) continue;
          const t = pt => ((pt[0] - p[0]) * ex + (pt[1] - p[1]) * ey) / L;
          const ov = Math.min(L, Math.max(t(s.s0), t(s.s1))) - Math.max(0, Math.min(t(s.s0), t(s.s1)));
          if (ov > 0) { u.hit += ov * zo; u.dmin = Math.min(u.dmin, s.d); }
        }
      }
    }
  }
  const list = [...units.values()];
  return { list, total: list.length, hitList: list.filter(u => u.hit > 0.01).sort((a, b) => a.dmin - b.dmin),
           facade: list.reduce((s, u) => s + u.facade, 0), hit: list.reduce((s, u) => s + u.hit, 0) };
}

async function renderDistList() {
  const D = state.dist, R = distRes;
  const f0 = v => Math.round(v).toLocaleString("lt-LT");
  const p0 = (a, b) => b ? Math.round(100 * a / b) + " %" : "–";
  $("ds_count").textContent = D.on && R ? (R.units ? `${R.units.hitList.length} units` : `${R.floorsHit} floors`) : "";
  const show = D.on && R;
  $("ds_sum").classList.toggle("hidden", !show);
  if (show) {
    $("ds_sFacade").textContent = `${f0(R.hit)} m² of ${f0(R.total)} m² (${p0(R.hit, R.total)})`;
    $("ds_sFloors").textContent = `${R.floorsHit} of ${R.floors.length}`;
    $("ds_sUnits").textContent = R.units ? `${R.units.hitList.length} of ${R.units.total}` : "No units in the model";
    $("ds_sUnitFacade").textContent = R.units ? `${f0(R.units.hit)} m² of ${f0(R.units.facade)} m² (${p0(R.units.hit, R.units.facade)})` : "–";
  }
  $("ds_sub").textContent = !show ? "–" : R.units ? `${R.units.hitList.length} units, closest first` : `${R.floorsHit} floors`;
  $("ds_chev").classList.toggle("open", !!D.open);
  $("ds_list").classList.toggle("hidden", !D.open || !show);
  if (!D.open || !show) return;
  const names = {};
  const nm = async p => names[p] ||= await nameOf(p, 0).catch(() => p);
  let html = "";
  if (R.units) {
    for (const [i, u] of R.units.hitList.slice(0, 100).entries()) {
      const fl = [...u.floors].sort((a, b) => a - b);
      html += `<div class="row hoverable" data-u="${i}"><span class="lbl">${esc(await nm(u.path))} · fl. ${fl.length > 1 ? fl[0] + "–" + fl[fl.length - 1] : fl[0]} · ${esc(u.name)}
        <div class="sub">${f0(u.hit)} m² of ${f0(u.facade)} m² facade (${p0(u.hit, u.facade)})</div></span><span class="val">${u.dmin.toFixed(1)} m</span></div>`;
    }
    if (R.units.hitList.length > 100) html += `<div class="row"><span class="sub">+ ${R.units.hitList.length - 100} more (Copy CSV for all)</span></div>`;
  } else {
    for (const f of R.floors.filter(f => f.hit > 0).sort((a, b) => a.dmin - b.dmin).slice(0, 100))
      html += `<div class="row hoverable" data-f="${esc(f.path)}|${f.floor - 1}"><span class="lbl">${esc(await nm(f.path))} · floor ${f.floor}<div class="sub">${f0(f.hit)} m² of ${f0(f.total)} m² facade (${p0(f.hit, f.total)})</div></span><span class="val">${f.dmin.toFixed(1)} m</span></div>`;
  }
  $("ds_list").innerHTML = html || `<div class="row"><span class="sub">Nothing in range.</span></div>`;
  document.querySelectorAll("#ds_list .hoverable").forEach(r => {
    const key = r.dataset.u != null ? "u" + r.dataset.u : "f" + r.dataset.f;
    r.classList.toggle("picked", pickedRow === key);
    r.onclick = () => {
      pickedRow = pickedRow === key ? null : key;
      if (pickedRow) { state.dist.showUnits = false; $("ds_units").checked = false; }
      document.querySelectorAll("#ds_list .hoverable").forEach(x => x.classList.toggle("picked", x === r && !!pickedRow));
      showUnits();
    };
  });
}
let pickedRow = null;

// highlight affected units in the scene: all of them (switch) or the one tapped in Details
let hoverMeshId = null, hoverToken = 0;
async function showUnits() {
  const token = ++hoverToken;
  for (const id of [hoverMeshId, ...extraHoverIds].filter(Boolean)) { try { await Forma.render.remove({ id }); } catch {} }
  hoverMeshId = null; extraHoverIds = [];
  const R = distRes;
  if (!R || !state.dist.on) return;
  let pos = [];
  const unitGeo = list => {
    const d = fnData.opt; if (!d) return [];
    const want = new Set(list.map(u => u.path + "|" + u.unit));
    const spaces = d.spaces.filter(s => want.has(s.path + "|" + s.unit)).map(s => ({ ...s, keys: ["u"] }));
    return functionGeometry(spaces, { u: "x" }, 0.12).x || [];
  };
  const floorGeo = (path, fi) => {
    const out = [];
    for (const s of R.strips.filter(s => s.path === path && (fi == null || s.floor === fi))) {
      const o = [s.n[0] * 0.12, s.n[1] * 0.12];
      const q = [[s.s0[0]+o[0], s.s0[1]+o[1], s.za], [s.s1[0]+o[0], s.s1[1]+o[1], s.za], [s.s1[0]+o[0], s.s1[1]+o[1], s.zb], [s.s0[0]+o[0], s.s0[1]+o[1], s.zb]];
      for (const v of [q[0], q[1], q[2], q[0], q[2], q[3]]) out.push(...v);
    }
    return out;
  };
  if (pickedRow) {
    if (pickedRow[0] === "u" && R.units) pos = unitGeo([R.units.hitList[+pickedRow.slice(1)]]);
    else if (pickedRow[0] === "f") { const [p, fi] = pickedRow.slice(1).split("|"); pos = floorGeo(p, +fi); }
  } else if (state.dist.showUnits) {
    if (R.units) pos = unitGeo(R.units.hitList);
    else for (const p of new Set(R.strips.map(s => s.path))) for (const v of floorGeo(p, null)) pos.push(v);
  }
  if (!pos.length) { if (pickedRow || state.dist.showUnits) status("Nothing to highlight: no unit outlines found for these buildings."); return; }
  const { pos: p, nor } = faceGeometry([pos]);
  const chunks = toChunks(p, nor, state.dist.hoverCol || "#5e5ce6");
  const ids = [];
  for (const c of chunks) ids.push(await sendMesh(c));
  if (token !== hoverToken) { for (const id of ids) { try { await Forma.render.remove({ id }); } catch {} } return; }
  hoverMeshId = ids[0];
  extraHoverIds = ids.slice(1);
}
let extraHoverIds = [];

async function distCsv() {
  const R = distRes; if (!R) return;
  const cell = v => typeof v === "number" ? v.toFixed(2).replace(".", ",") : String(v ?? "");
  const rows = [];
  if (R.units) {
    rows.push(["Building", "Unit", "Function", "Floors", "Facade m2", "Highlighted m2", "Share", "Closest m"]);
    for (const u of R.units.list) rows.push([await nameOf(u.path, 0).catch(() => u.path), u.unit, u.name, [...u.floors].sort((a, b) => a - b).join(" "), u.facade, u.hit, u.facade ? u.hit / u.facade : 0, u.hit ? u.dmin : ""]);
  } else {
    rows.push(["Building", "Floor", "Facade m2", "Highlighted m2", "Share", "Closest m"]);
    for (const f of R.floors) rows.push([await nameOf(f.path, 0).catch(() => f.path), f.floor, f.total, f.hit, f.total ? f.hit / f.total : 0, f.hit ? f.dmin : ""]);
  }
  await navigator.clipboard.writeText(rows.map(r => r.map(cell).join(";")).join("\n"));
  status("Distance results copied (semicolon, decimal comma).");
}

function syncDist() {
  setTimeout(refreshSwatches);
  const D = state.dist;
  $("ds_on").checked = D.on; $("ds_from").value = D.from; $("ds_to").value = D.to; $("ds_col").value = D.col;
  $("ds_base").checked = D.base; $("ds_grad").checked = D.grad; $("ds_farCol").value = D.farCol;
  $("ds_labels").checked = D.labels; $("ds_labelCol").value = D.labelCol; $("ds_labelSize").value = D.labelSize;
  $("ds_colLbl").textContent = D.grad ? "Colour at the near limit" : "Colour";
  $("ds_hoverCol").value = D.hoverCol; $("ds_units").checked = !!D.showUnits;
  document.querySelectorAll("#ds_quick button").forEach(b => b.classList.toggle("on", b.dataset.r === `${D.from}-${D.to}`));
  document.querySelectorAll(".ds-dep").forEach(r => r.classList.toggle("hidden", !D.on));
  document.querySelectorAll(".ds-grad").forEach(r => r.classList.toggle("hidden", !D.on || !D.grad));
  document.querySelectorAll(".ds-lab").forEach(r => r.classList.toggle("hidden", !D.on || !D.labels));
  if (!D.on) $("ds_list").classList.add("hidden");
}

// ---------- selection ----------
// buildings drawn by the extension hide Forma's own building, so Forma's selection highlight is hidden too:
// draw our own highlight on selected buildings that belong to a hidden layer
let selPaths = [], selMeshId = null;
async function applySel() {
  if (selMeshId) { try { await Forma.render.remove({ id: selMeshId }); } catch {} selMeshId = null; }
  if (!state.on || !state.sel.on || !selPaths.length) return;
  // restyled = hidden or recoloured by this panel; a selected element counts when it, a parent or a child is restyled
  const mine = new Set(), parents = new Set();
  for (const l of Object.values(layerState)) for (const list of [l.hidden, l.colored]) for (const h of list || []) {
    mine.add(h);
    for (let i = h.lastIndexOf("/"); i > 0; i = h.lastIndexOf("/", i - 1)) parents.add(h.slice(0, i));
  }
  if (!mine.size) return;
  const restyled = p => {
    if (mine.has(p) || parents.has(p)) return true;
    for (let i = p.lastIndexOf("/"); i > 0; i = p.lastIndexOf("/", i - 1)) if (mine.has(p.slice(0, i))) return true;
    return false;
  };
  const picked = selPaths.filter(restyled).slice(0, 200);       // of a very large selection only the first 200 are drawn
  const pos = [];
  for (const t of await trisOf(picked)) { if (t) clipAbove(t, -1e9, pos); await breathe(); }
  if (!pos.length) return;
  const { pos: q, nor } = faceGeometry([new Float32Array(pos)]);
  const [c] = toChunks(q, nor, state.sel.col, Infinity);
  selMeshId = await sendMesh(c);
}

// ---------- camera: axonometric (orthographic) or perspective ----------
// Forma lets an extension switch between the two and move the camera; it has no setting for the lens angle.
let camType = null;
function syncCam() {
  document.querySelectorAll("#cam_seg button").forEach(b => b.classList.toggle("on", b.dataset.t === camType));
  $("cam_sub").textContent = camType === "orthographic" ? "Parallel lines, looking down at 35°" : camType === "perspective" ? "Forma's own lens; the angle cannot be changed from here" : "";
}
// Axo: Forma's parallel camera opens looking straight down, so it is turned back to a 3D angle:
// same direction as before, looking down at 35° (close to isometric), same distance to the target
document.querySelectorAll("#cam_seg button").forEach(b => b.onclick = async () => {
  try {
    const cur = await Forma.camera.getCurrent(), P = cur.position, T = cur.target;
    if (cur.type !== b.dataset.t) await Forma.camera.switchPerspective();
    if (b.dataset.t === "orthographic") {
      let dx = P.x - T.x, dy = P.y - T.y;
      const dist = Math.max(30, Math.hypot(dx, dy, P.z - T.z));
      if (Math.hypot(dx, dy) < 1) { dx = -1; dy = -1; }                  // from straight above: look from the south-west
      const h = Math.hypot(dx, dy), el = 35 * Math.PI / 180;
      const pos = { x: T.x + dx / h * dist * Math.cos(el), y: T.y + dy / h * dist * Math.cos(el), z: T.z + dist * Math.sin(el) };
      await new Promise(r => setTimeout(r, 150));
      await Forma.camera.move({ position: pos, target: T, transitionTimeMs: 400 });
    }
    camType = (await Forma.camera.getCurrent()).type; syncCam();
  } catch (e) { status("Could not change the camera: " + e.message); }
});
try { Forma.camera.getCurrent().then(c => { camType = c.type; syncCam(); }).catch(() => {});
      Forma.camera.subscribe(c => { if (c?.type && c.type !== camType) { camType = c.type; syncCam(); } }).catch(() => {}); }
catch (e) { console.warn("no camera", e); }                         // never let the camera stop the panel

