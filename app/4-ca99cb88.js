// ---------- windows and balconies ----------
// Exterior walls of each building are joined into straight facade runs per floor, split into 3–4 m sections with one
// window each (ground floor: two). Every 3rd window above the ground floor gets a balcony, if no facade faces it within 6 m.
let fxMeshIds = [], fxCache = null;
const fxOn = () => state.on && (state.fx.win || state.fx.bal);
// walls of other buildings in front of wall w, within reach, at its heights (z: the height leaning walls are taken at)
function wallsAhead(w, list, reach, z) {
  const [p0, p1] = w.s, ex = p1[0] - p0[0], ey = p1[1] - p0[1], L = Math.hypot(ex, ey) || 1, ux = ex / L, uy = ey / L, out = [];
  for (const [b, walls] of list) for (const o of walls) {
    if (o === w || o === w.of || o.z1 < w.z0 + 0.3 || o.z0 > w.z1 - 0.3) continue;
    let vmin = Infinity, vmax = -Infinity, umin = Infinity, umax = -Infinity;
    for (const q of (z === undefined ? o.s : segAt(o, z))) {
      const dx = q[0] - p0[0], dy = q[1] - p0[1], v = dx * w.n[0] + dy * w.n[1], u = dx * ux + dy * uy;
      if (v < vmin) vmin = v; if (v > vmax) vmax = v; if (u < umin) umin = u; if (u > umax) umax = u;
    }
    if (vmax < 0.01 || vmin > reach + 0.01 || umax < -0.01 || umin > L + 0.01) continue;
    out.push([b, o]);
  }
  return out;
}
// distance along a straight line out of point c to the first wall at heights za..zb
function wallRayHit(c, n, list, za, zb) {
  let best = Infinity;
  for (const [, o] of list) {
    if (Math.min(zb, o.z1) - Math.max(za, o.z0) < 0.3) continue;
    const [A, B] = segAt(o, za), ex = B[0] - A[0], ey = B[1] - A[1], den = n[0] * ey - n[1] * ex;
    if (Math.abs(den) < 1e-9) continue;
    const wx = A[0] - c[0], wy = A[1] - c[1], t = (wx * ey - wy * ex) / den, u = (wx * n[1] - wy * n[0]) / den;
    if (t > 0.01 && u >= -1e-6 && u <= 1 + 1e-6 && t < best) best = t;
  }
  return best;
}
// two triangles for a quad, turned so they face `dir`
function quadTo(out, q, dir) {
  const ax = q[1][0]-q[0][0], ay = q[1][1]-q[0][1], az = q[1][2]-q[0][2], bx = q[2][0]-q[0][0], by = q[2][1]-q[0][1], bz = q[2][2]-q[0][2];
  const nx = ay*bz - az*by, ny = az*bx - ax*bz, nz = ax*by - ay*bx;
  if (nx * dir[0] + ny * dir[1] + nz * dir[2] < 0) q = [q[0], q[3], q[2], q[1]];
  for (const v of [q[0], q[1], q[2], q[0], q[2], q[3]]) out.push(v[0], v[1], v[2]);
}
// a box along a facade: u along it, v out of it, z up; A = facade point at u = 0.
// skip = sides that are never seen and so not made: 1 bottom, 2 top, 4 back (at the facade), 8 front, 16 and 32 the ends
function boxTo(out, A, t, n, u0, u1, v0, v1, z0, z1, skip = 0) {
  const P = (u, v, z) => [A[0] + t[0] * u + n[0] * v, A[1] + t[1] * u + n[1] * v, z];
  const cu = (u0 + u1) / 2, cv = (v0 + v1) / 2, cz = (z0 + z1) / 2;
  const faces = [
    [[u0, v0, z0], [u1, v0, z0], [u1, v1, z0], [u0, v1, z0]], [[u0, v0, z1], [u1, v0, z1], [u1, v1, z1], [u0, v1, z1]],
    [[u0, v0, z0], [u1, v0, z0], [u1, v0, z1], [u0, v0, z1]], [[u0, v1, z0], [u1, v1, z0], [u1, v1, z1], [u0, v1, z1]],
    [[u0, v0, z0], [u0, v1, z0], [u0, v1, z1], [u0, v0, z1]], [[u1, v0, z0], [u1, v1, z0], [u1, v1, z1], [u1, v0, z1]],
  ];
  const c = P(cu, cv, cz);
  for (let i = 0; i < 6; i++) {
    if (skip >> i & 1) continue;
    const f = faces[i], q = f.map(p => P(...p));
    const m = P((f[0][0] + f[2][0]) / 2, (f[0][1] + f[2][1]) / 2, (f[0][2] + f[2][2]) / 2);
    quadTo(out, q, [m[0] - c[0], m[1] - c[1], m[2] - c[2]]);
  }
}
// The building's own wall surface along a facade run at one floor, as triangles in (u along the run, z up).
// Gives a test: is there wall behind all of the rectangle u0..u1, z0..z1? Under a pitched roof, at a step in the
// building or on a wall that narrows as it rises, a window or balcony that would stick out past the wall fails it.
function wallCover(A, r, za, zb) {
  const T = [], tri = A.tri, EPS = 0.06;
  for (const o of A.walls) {
    if (o.z1 < za || o.z0 > zb + 0.5) continue;
    if (o.n[0] * r.n[0] + o.n[1] * r.n[1] < 0.9995 || Math.abs(o.k - r.k) > 0.03) continue;
    // the wall's plane at this floor against the run's line: on it, or crossing it at a very flat angle
    const lean = o.k * (za - o.zr), f0 = (o.s[0][0] - r.a[0]) * r.n[0] + (o.s[0][1] - r.a[1]) * r.n[1] + lean, f1 = (o.s[1][0] - r.a[0]) * r.n[0] + (o.s[1][1] - r.a[1]) * r.n[1] + lean;
    if (Math.min(Math.abs(f0), Math.abs(f1)) > 0.25 && f0 * f1 > 0) continue;
    for (const i of o.ti) {
      const p = [];
      for (let c = 0; c < 9; c += 3) p.push((tri[i + c] - r.a[0]) * r.t[0] + (tri[i + c + 1] - r.a[1]) * r.t[1], tri[i + c + 2]);
      const area = (p[2] - p[0]) * (p[5] - p[1]) - (p[3] - p[1]) * (p[4] - p[0]);
      if (Math.abs(area) < 1e-4) continue;
      if (area < 0) { const a = p[2], b = p[3]; p[2] = p[4]; p[3] = p[5]; p[4] = a; p[5] = b; }
      if (Math.max(p[1], p[3], p[5]) < za || Math.min(p[1], p[3], p[5]) > zb + 0.5) continue;
      T.push(p);
    }
  }
  const side = (ax, az, bx, bz, u, z) => ((bx - ax) * (z - az) - (bz - az) * (u - ax)) / (Math.hypot(bx - ax, bz - az) || 1);
  const has = (u, z) => { for (const p of T) if (side(p[0], p[1], p[2], p[3], u, z) > -EPS && side(p[2], p[3], p[4], p[5], u, z) > -EPS && side(p[4], p[5], p[0], p[1], u, z) > -EPS) return true; return false; };
  return (u0, u1, z0, z1) => {
    const nu = Math.max(2, Math.ceil((u1 - u0) / 0.8)), nz = Math.max(2, Math.ceil((z1 - z0) / 0.8));
    for (let i = 0; i <= nu; i++) for (let j = 0; j <= nz; j++) if (!has(u0 + (u1 - u0) * i / nu, z0 + (z1 - z0) * j / nz)) return false;
    return true;
  };
}
const boxGap = (a, b) => Math.hypot(Math.max(0, a[0] - b[2], b[0] - a[2]), Math.max(0, a[1] - b[3], b[1] - a[3]));
// straight facade runs of one building at one floor: exterior wall pieces on the same line, joined.
// A leaning wall is taken where it is at the bottom of the floor; the run carries its lean (k).
function facadeRuns(A, za, zb, own, others) {
  const lines = new Map(), need = Math.min(zb - za - 0.3, 2);
  for (const w of A.walls) {
    if (w.z0 > za + 0.3 || w.z1 < za + need) continue;                    // starts above this floor, or too low on it for a window
    const s = segAt(w, za), wb = w.k ? { s, n: w.n, z0: w.z0, z1: w.z1, of: w } : w;
    const mid = [(s[0][0] + s[1][0]) / 2, (s[0][1] + s[1][1]) / 2];
    if (wallRayHit(mid, w.n, wallsAhead(wb, own, 0.5, za), za, zb) < 0.5) continue;      // inside the building
    if (wallRayHit(mid, w.n, wallsAhead(wb, others, 0.5, za), za, zb) < 0.5) continue;   // against a neighbouring building
    const d = w.n[0] * s[0][0] + w.n[1] * s[0][1];
    const key = Math.round(((Math.atan2(w.n[1], w.n[0]) * 180 / Math.PI) + 360) % 360) % 360 + "|" + Math.round(d * 5) + (w.k ? "|" + Math.round(w.k * 20) : "");
    let l = lines.get(key);
    if (!l) lines.set(key, l = { n: w.n, d, t: [-w.n[1], w.n[0]], k: w.k, iv: [] });
    const u = s.map(p => p[0] * l.t[0] + p[1] * l.t[1]);
    l.iv.push([Math.min(...u), Math.max(...u)]);
  }
  const runs = [];
  for (const l of lines.values()) {
    l.iv.sort((a, b) => a[0] - b[0]);
    let cur = null;
    const close = () => { if (cur && cur[1] - cur[0] > 0.5) runs.push({ n: l.n, t: l.t, k: l.k, a: [l.n[0] * l.d + l.t[0] * cur[0], l.n[1] * l.d + l.t[1] * cur[0]], L: cur[1] - cur[0] }); };
    for (const iv of l.iv) { if (cur && iv[0] <= cur[1] + 0.1) cur[1] = Math.max(cur[1], iv[1]); else { close(); cur = iv.slice(); } }
    close();
  }
  return runs;
}
// section types: sizes in metres. One type per building; with several, picked at random per building (stays the same)
// secW = distance between window axes; ground floor uses the same sections, with gCount windows each
const FX_DEFAULT_TYPES = [
  { name: "Section A", secW: 3.5, winCount: 1, winW: 2.4, winH: 2.4, gCount: 2, gW: 1.2, gH: 2.8, balEvery: 3, coreMode: "same", coreGap: 0.3, coreW: 1.2, coreH: 2.4 },
  { name: "Section B", secW: 3.2, winCount: 1, winW: 1.8, winH: 2.4, gCount: 2, gW: 1.1, gH: 2.8, balEvery: 3, coreMode: "same", coreGap: 0.3, coreW: 1.2, coreH: 2.4 },
  { name: "Section C", secW: 3.0, winCount: 1, winW: 1.2, winH: 2.4, gCount: 2, gW: 1.0, gH: 2.8, balEvery: 3, coreMode: "same", coreGap: 0.3, coreW: 1.2, coreH: 2.4 },
];
const FX_TYPE = FX_DEFAULT_TYPES[0];
const fxTypes = () => (Array.isArray(state.fx.types) && state.fx.types.length ? state.fx.types : FX_DEFAULT_TYPES).map(x => ({ ...FX_TYPE, ...x }));
const GROUND_GAP = 0.5, WIN_GAP = 0.5;                                  // windows in one section at least this far apart
const TOP_GAP = 0.5;                                                     // window tops stay at least this far below the next floor
const CORNER_GAP = 1;                                                    // no balcony closer than this to a corner
const ROOF_GAP = 0.2;                                                    // wall needed above a window top (under a pitched roof)
const FOOT_GAP = 0.35;                                                   // a wall may start this far above the floor line
// a small random generator from a text, so random choices stay the same between redraws
function rngOf(text) { let s = hashStr(text) || 1; return () => { s = (Math.imul(s ^ (s >>> 15), 2246822507) + 0x9e3779b9) >>> 0; return s / 4294967296; }; }
// random balconies: `want` of the eligible sections, never two side by side unless there is no other way
function pickBalconies(elig, want, rnd) {
  if (want <= 0) return [];
  let best = null, bestAdj = Infinity;
  for (let tryNo = 0; tryNo < 12 && bestAdj > 0; tryNo++) {
    const order = elig.map(i => [rnd(), i]).sort((x, y) => x[0] - y[0]).map(x => x[1]);
    const set = new Set();
    for (const i of order) if (set.size < want && !set.has(i - 1) && !set.has(i + 1)) set.add(i);
    for (const i of order) if (set.size < want) set.add(i);
    let adj = 0; for (const i of set) if (set.has(i + 1)) adj++;
    if (adj < bestAdj) { bestAdj = adj; best = set; }
  }
  return [...best];
}
// windows and balconies of one building: { wins, bals } as triangle lists
// roofs of a building in plan: upward faces with their height, for "no balcony over a roof next to the facade"
const roofCache = new WeakMap();
function roofsOf(tri) {
  let r = roofCache.get(tri);
  if (r) return r;
  r = [];
  for (let i = 0; i + 8 < tri.length; i += 9) {
    const ax = tri[i+3]-tri[i], ay = tri[i+4]-tri[i+1], az = tri[i+5]-tri[i+2], bx = tri[i+6]-tri[i], by = tri[i+7]-tri[i+1], bz = tri[i+8]-tri[i+2];
    const nx = ay*bz - az*by, ny = az*bx - ax*bz, nz = ax*by - ay*bx, len = Math.hypot(nx, ny, nz);
    if (!len || nz / len < 0.7) continue;
    const p = [[tri[i], tri[i+1]], [tri[i+3], tri[i+4]], [tri[i+6], tri[i+7]]];
    r.push({ p, z: Math.max(tri[i+2], tri[i+5], tri[i+8]), box: [Math.min(p[0][0], p[1][0], p[2][0]), Math.min(p[0][1], p[1][1], p[2][1]), Math.max(p[0][0], p[1][0], p[2][0]), Math.max(p[0][1], p[1][1], p[2][1])] });
  }
  roofCache.set(tri, r);
  return r;
}
function inTri2(q, [a, b, c]) {
  const s = (p1, p2) => (q[0] - p2[0]) * (p1[1] - p2[1]) - (p1[0] - p2[0]) * (q[1] - p2[1]);
  const d1 = s(a, b), d2 = s(b, c), d3 = s(c, a);
  return !((d1 < 0 || d2 < 0 || d3 < 0) && (d1 > 0 || d2 > 0 || d3 > 0));
}
// is there a roof under the balcony, from one floor below up to this floor?
function roofUnder(pts, roofs, zLo, zHi) {
  for (const r of roofs) {
    if (r.z < zLo || r.z > zHi) continue;
    for (const q of pts) if (q[0] >= r.box[0] && q[0] <= r.box[2] && q[1] >= r.box[1] && q[1] <= r.box[3] && inTri2(q, r.p)) return true;
  }
  return false;
}
// does a wall that faces these points come closer than `gap`? (balconies looking at each other in an inside corner)
const FACING_GAP = 6;
function facingWithin(walls, pts, gap) {
  for (const o of walls) {
    const [A, B] = o.s, ex = B[0] - A[0], ey = B[1] - A[1], L2 = ex * ex + ey * ey;
    if (!L2) continue;
    for (const q of pts) {
      if ((q[0] - A[0]) * o.n[0] + (q[1] - A[1]) * o.n[1] < 0.05) continue;       // the wall does not face this point
      const t = Math.max(0, Math.min(1, ((q[0] - A[0]) * ex + (q[1] - A[1]) * ey) / L2));
      if (Math.hypot(q[0] - A[0] - ex * t, q[1] - A[1] - ey * t) < gap) return true;
    }
  }
  return false;
}
// facade pieces of one run at one floor: split where the floor plan puts a wall between two units, so each unit's
// stretch of facade is its own part (at least one section); a part in front of a core (stairs, lifts) is marked as core
function pointInRing(q, ring) {
  let c = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++)
    if ((ring[i][1] > q[1]) !== (ring[j][1] > q[1]) && q[0] < (ring[j][0] - ring[i][0]) * (q[1] - ring[i][1]) / (ring[j][1] - ring[i][1]) + ring[i][0]) c = !c;
  return c;
}
function facadePieces(r, spaces) {
  if (!spaces?.length) return [{ u0: 0, u1: r.L, core: false }];
  const pts = [];
  for (const sp of spaces) for (const V of sp.ring) {
    const dx = V[0] - r.a[0], dy = V[1] - r.a[1];
    if (Math.abs(dx * r.n[0] + dy * r.n[1]) > 0.4) continue;
    const u = dx * r.t[0] + dy * r.t[1];
    if (u > 0.5 && u < r.L - 0.5) pts.push([u, sp.unit]);
  }
  pts.sort((x, y) => x[0] - y[0]);
  const cuts = [];
  for (let i = 0; i < pts.length;) {                                    // a split = corners of two different units at one place
    let j = i, sum = 0; const units = new Set();
    while (j < pts.length && pts[j][0] - pts[i][0] < 0.4) { units.add(pts[j][1]); sum += pts[j][0]; j++; }
    if (units.size >= 2) cuts.push(sum / (j - i));
    i = j;
  }
  const edges = [0, ...cuts, r.L], out = [];
  for (let i = 0; i + 1 < edges.length; i++) {
    const u0 = edges[i], u1 = edges[i + 1], m = (u0 + u1) / 2;
    const q = [r.a[0] + r.t[0] * m - r.n[0] * 0.6, r.a[1] + r.t[1] * m - r.n[1] * 0.6];
    out.push({ u0, u1, core: !!spaces.find(s => pointInRing(q, s.ring))?.core });
  }
  return out;
}
async function fxBuilding(A, bands, own, others, T, path, roofs = [], plan = null) {
  const winsBy = new Map(), bals = [], all = others.concat(own), F = state.fx;
  const every = Math.max(1, Math.round(T.balEvery)), pick = Math.floor((every - 1) / 2);
  const bl = (F.balL ?? 3) / 2, D = F.balD ?? 2, H = F.balH ?? 1.2, th = 0.05;
  const coreOwn = T.coreMode === "own";
  for (let fi = 0; fi < bands.length; fi++) {
    await breathe();
    const [za, zb] = bands[fi], h = zb - za, ground = fi === 0;
    if (h < 1.5) continue;
    const runs = facadeRuns(A, za, zb, own, others);
    for (let ri = 0; ri < runs.length; ri++) {
      const r = runs[ri];
      if (r.L < 0.8) continue;
      const fkey = Math.round(((Math.atan2(r.n[1], r.n[0]) * 180 / Math.PI) + 360) % 360) + "|" + Math.round((r.n[0] * r.a[0] + r.n[1] * r.a[1] - r.k * za) * 2);   // a leaning facade: one key for all its floors
      const wins = winsBy.get(fkey) || winsBy.set(fkey, []).get(fkey);   // each facade keeps its own windows, for its own tint
      // sections: per unit stretch of the facade (from the floor plan), or by section size where the facade is undivided
      const secs = [];
      for (const pc of facadePieces(r, plan?.get(fi))) {
        const Lp = pc.u1 - pc.u0;
        if (pc.core && coreOwn) { secs.push({ s0: pc.u0, sec: Lp, core: true }); continue; }      // a core is one curtain wall
        const n = Math.max(1, Math.round(Lp / Math.max(0.5, T.secW))), sec = Lp / n;
        for (let i = 0; i < n; i++) secs.push({ s0: pc.u0 + i * sec, sec, core: pc.core });
      }
      const at = u => [r.a[0] + r.t[0] * u, r.a[1] + r.t[1] * u];
      const runWall = { s: [r.a, at(r.L)], n: r.n, z0: za, z1: zb };
      const ahead = F.bal && !ground ? wallsAhead(runWall, all, 6, za) : [];
      let cover = null;                                                  // is there wall behind all of a window or balcony?
      const fits = (u0, u1, z0, z1) => (cover ||= wallCover(A, r, za, zb))(u0, u1, z0, z1);
      // walls in front of this facade, up to 6 m beyond its ends: an inside corner of the same building or a building meeting it
      const side = [];
      if (F.bal && !ground) for (const [, list] of all) for (const o of list) {
        if (Math.min(zb, o.z1) - Math.max(za, o.z0) < 0.3) continue;
        let front = false, near = false;
        const os = segAt(o, za);
        for (const q of os) {
          const dx = q[0] - r.a[0], dy = q[1] - r.a[1], v = dx * r.n[0] + dy * r.n[1], u = dx * r.t[0] + dy * r.t[1];
          if (v > 0.1) front = true;
          if (v > -0.1 && v < 6 + D && u > -6 && u < r.L + 6) near = true;
        }
        if (front && near) side.push(o.k ? { s: os, n: o.n } : o);
      }
      // a window is drawn only where the wall is there behind all of it; on a leaning wall it leans with the wall
      const win = (u0, u1, z0, z1) => {
        if (!fits(u0, u1, z0 + Math.min(FOOT_GAP, (z1 - z0) / 2), z1 + ROOF_GAP)) return false;
        const p = at(u0), q = at(u1), o0 = 0.1 + r.k * (z0 - za), o1 = 0.1 + r.k * (z1 - za);       // 10 cm out: above the analysis colours (5–6 cm)
        quadTo(wins, [[p[0] + r.n[0] * o0, p[1] + r.n[1] * o0, z0], [q[0] + r.n[0] * o0, q[1] + r.n[1] * o0, z0], [q[0] + r.n[0] * o1, q[1] + r.n[1] * o1, z1], [p[0] + r.n[0] * o1, p[1] + r.n[1] * o1, z1]], [r.n[0], r.n[1], 0]);
        return true;
      };
      // k windows spread evenly over a section, at least 0.5 m apart, from the bottom of the floor. Tells whether all of them fitted
      const row = (S, k, W, Hh) => {
        k = Math.max(1, Math.round(k));
        const wh = Math.min(Hh, h - TOP_GAP), slot = S.sec / k, ww = Math.min(W, k > 1 ? slot - WIN_GAP : S.sec - 0.2, S.sec - 0.2);
        if (ww < 0.3 || wh < 0.3) return false;
        let all = true;
        for (let j = 0; j < k; j++) { const cj = S.s0 + (j + 0.5) * slot; if (!win(cj - ww / 2, cj + ww / 2, za, za + wh)) all = false; }
        return all;
      };
      // core curtain wall: the same gap at both ends and between panes; as many panes as fit at the set width, stretched to fill
      const curtain = S => {
        const g = Math.max(0.05, T.coreGap), W = Math.max(0.3, T.coreW), wh = Math.min(ground ? T.gH : T.winH, h - TOP_GAP);   // same height as the floor's windows
        if (wh < 0.3) return;
        const k = Math.max(1, Math.floor((S.sec - g) / (W + g))), ww = (S.sec - g * (k + 1)) / k;
        if (ww < 0.3) return;
        for (let j = 0; j < k; j++) { const u0 = S.s0 + g + j * (ww + g); win(u0, u0 + ww, za, za + wh); }
      };
      const elig = [];                                                   // sections that can take a balcony
      for (let i = 0; i < secs.length; i++) {
        const S = secs[i], c = S.s0 + S.sec / 2;
        if (S.core && coreOwn) { curtain(S); continue; }                                  // core: curtain wall, no balcony
        if (ground) { row(S, T.gCount, T.gW, T.gH); continue; }
        const whole = row(S, T.winCount, T.winW, T.winH);
        if (!F.bal || S.core || c - bl < CORNER_GAP || c + bl > r.L - CORNER_GAP) continue;          // not at corners or cores
        if (!whole || !fits(c - bl, c + bl, za + FOOT_GAP, za + Math.max(H, 1))) continue;           // no wall for its windows or for the balcony itself
        const p = at(c);
        if (wallRayHit([p[0] + r.n[0] * 0.05, p[1] + r.n[1] * 0.05], r.n, ahead, za, zb) < 6) continue;
        // a roof next to the facade (podium, lower wing, neighbour): no balcony over it
        const pts = [];
        for (const u of [c - bl + 0.2, c, c + bl - 0.2]) for (const v of [0.3, D / 2, D - 0.2]) { const q = at(u); pts.push([q[0] + r.n[0] * v, q[1] + r.n[1] * v]); }
        if (roofUnder(pts, roofs, za - 3.5, zb + 0.05)) continue;
        if (facingWithin(side, [[c - bl, 0.1], [c + bl, 0.1], [c - bl, D], [c + bl, D]].map(([u, v]) => { const q = at(u); return [q[0] + r.n[0] * v, q[1] + r.n[1] * v]; }), FACING_GAP)) continue;
        elig.push(i);
      }
      if (!elig.length) continue;
      // every Nth section, or at random at the same rate (never side by side unless there is no other way)
      let chosen;
      if (!F.rand) chosen = elig.filter(i => i % every === pick);
      else { const rnd = rngOf(path + "|" + fi + "|" + ri + "|" + (F.balSeed || 0)); chosen = pickBalconies(elig, Math.min(elig.length, Math.floor(secs.length / every + rnd())), rnd); }
      const A0 = at(0);
      for (const i of chosen) {
        const c = secs[i].s0 + secs[i].sec / 2;
        // sides that lie against the facade, the slab or another railing are left out
        // on a leaning wall the slab and the side railings start a little inside it, so no gap opens at the wall
        const lean = Math.abs(r.k), vs = lean ? -lean * 0.2 : 0, vr = lean ? -lean * H : 0;
        boxTo(bals, A0, r.t, r.n, c - bl, c + bl, vs, D, za - 0.2, za, 4);                // slab
        boxTo(bals, A0, r.t, r.n, c - bl, c + bl, D - th, D, za, za + H, 1);              // railing, front
        boxTo(bals, A0, r.t, r.n, c - bl, c - bl + th, vr, D - th, za, za + H, 13);       // railing, sides
        boxTo(bals, A0, r.t, r.n, c + bl - th, c + bl, vr, D - th, za, za + H, 13);
      }
    }
  }
  const winList = [...winsBy].filter(([, w]) => w.length).map(([k, w]) => [k, new Float32Array(w)]);
  return { winsBy: winList, wins: { length: winList.length }, bals: new Float32Array(bals) };
}
async function fxLayout(keys, all, fh) {
  const W = new Map();
  let done = 0;
  const targets = keys.flatMap(k => groups[k].concat(fxGeneric(k))), tset = new Set(targets);
  const tBoxes = targets.map(p => triCache.get(p)).filter(Boolean).map(boxOf);
  const nearTarget = p => { const tr = triCache.get(p); if (!tr) return false; const b = boxOf(tr); return tBoxes.some(q => b[0] <= q[3] + 12 && q[0] <= b[3] + 12 && b[1] <= q[4] + 12 && q[1] <= b[4] + 12); };
  all = all.filter(p => tset.has(p) || nearTarget(p));
  for (const p of all) { W.set(p, await wallsOf(p)); if (++done % 200 === 0) status(`Reading facades ${done}/${all.length}…`); await breathe(); }
  const items = [], plans = new Map();
  if (keys.includes("opt")) {
    try {
      const d = await loadFunctions("opt");
      for (const sp of d.spaces) {
        const ring = sp.ring.map(q => { const w = applyM(sp.M, [q[0], q[1], sp.z0]); return [w[0], w[1]]; });
        const m = plans.get(sp.path) || plans.set(sp.path, new Map()).get(sp.path);
        (m.get(sp.level) || m.set(sp.level, []).get(sp.level)).push({ ring, unit: sp.unit, core: /core|stair|laipt|lift|elevat/i.test((sp.keys || []).join(" ") + " " + sp.name) });
      }
    } catch (e) { console.warn("floor plans for windows", e); }
  }
  for (const k of keys) for (const p of groups[k].concat(fxGeneric(k))) {
    const A = W.get(p); if (!A) continue;
    const others = [];
    for (const b of all) { const B = b !== p && W.get(b); if (B && boxGap(A.box, B.box) <= 6) others.push([b, B.walls]); }
    let bands;
    if (k === "opt" && !genInfo.has(p)) bands = await bandsOf(p, A, fh);
    else { bands = []; for (let z = A.zmin; z < A.zmax - 0.3; z += fh) bands.push([z, Math.min(z + fh, A.zmax)]); }
    const types = fxTypes(), T = types[hashStr(p + "#" + (state.fx.seed || 0)) % types.length];
    let roofs = [];
    if (state.fx.bal) for (const b of [p, ...others.map(o => o[0])]) { const tr = triCache.get(b); if (tr) roofs = roofs.concat(roofsOf(tr)); }
    items.push({ k, path: p, gen: genInfo.has(p), ...await fxBuilding(A, bands, [[p, A.walls]], others, T, p, roofs, plans.get(p)) });
    if (items.length % 50 === 0) status(`Placing windows ${items.length}…`);
  }
  return items;
}
// generic models that get windows: shown, big enough to be a building (at least 4 m wide and 2.5 m tall), not a copy of a building
function fxGeneric(k) {
  if (state.fx.gen === false) return [];
  return genOf(k).filter(p => {
    if (genHidden(p)) return false;
    const tri = triCache.get(p); if (!tri) return false;
    const b = boxOf(tri);
    if (Math.min(b[3] - b[0], b[4] - b[1]) < 4 || b[5] - b[2] < 2.5) return false;
    const c = genClean.get(p);
    return !(c && c.dup > 0.5);
  });
}
// facade colour as drawn now; Forma's own look counts as light grey
function facadeColour(k, p) {
  const s = state.g[k];
  if (genInfo.has(p) && genOwn(k, p)) return genOwn(k, p);
  if (genInfo.has(p) && !genStyled(k)) return "#eeeeee";              // generic model left in Forma's look
  if (genInfo.has(p) && GS(k).own) return GS(k).faceCol;
  if (s.mode === "random") { const c = colsOf(s); return c[hashStr(p + "#" + s.seed) % c.length]; }
  if (s.mode === "custom" && s.faces) return s.faceCol;
  if (s.mode === "original" && s.edgesOff) return s.formaCol || "#ffffff";
  return "#eeeeee";
}
// window colour = the building's own facade colour, made lighter (shade > 0) or darker (shade < 0) in lightness only,
// so its hue and saturation stay those of the facade
function windowColour(c, shade) {
  const [h, s, l] = rgb2hsl(hex2rgb(c)), k = Math.min(1, Math.max(-1, shade));
  return rgb2hex(hsl2rgb([h, s, k >= 0 ? l + (1 - l) * k : l * (1 + k)]));
}
// each facade its own window tint: the set strength, moved up or down by up to "vary", the same every time for that facade
const facadeShade = (path, fk) => { const F = state.fx; return Math.max(-1, Math.min(1, (F.shade ?? 0.1) + (F.vary ?? 0.15) * (2 * rngOf(path + "|" + fk + "|" + (F.tintSeed || 0))() - 1))); };
const shadeText = k => Math.abs(k) < 0.001 ? "same" : Math.round(Math.abs(k) * 100) + (k > 0 ? " % lighter" : " % darker");
async function applyFx() {
  for (const id of fxMeshIds) { try { await Forma.render.remove({ id }); } catch {} }
  fxMeshIds = [];
  if (!fxOn() || state.cut.on) return;
  const F = state.fx, keys = ["opt", "base"].filter(k => F[k] !== false && state.g[k].visible && groups[k].length);
  if (!keys.length) return;
  await trisOf([...groups.opt, ...groups.base, ...groups.gen]);
  if (F.gen !== false) await genCleanFor(keys.flatMap(k => genOf(k).filter(p => !genHidden(p))));   // copies of buildings get no windows
  const all = [...groups.opt, ...groups.base, ...keys.flatMap(fxGeneric)];
  const fh = state.above.fh || 3;
  const sig = keys.join() + "|" + F.gen + "|" + fh + "|" + F.bal + "|" + F.rand + "|" + F.seed + "|" + F.balSeed + "|" + [F.balL, F.balD, F.balH] + "|" + JSON.stringify(fxTypes()) + "|" + all.map(p => { const t = triCache.get(p); return t ? idOfTri(t) : 0; }).join(",");
  if (!fxCache || fxCache.sig !== sig) { status("Placing windows…"); fxCache = { sig, items: await fxLayout(keys, all, fh) }; }
  const byCol = {};
  for (const it of fxCache.items) {
    const fc = facadeColour(it.k, it.path);
    if (F.win) for (const [fk, w] of it.winsBy) (byCol[windowColour(fc, facadeShade(it.path, fk))] ||= []).push(w);
    if (F.bal && it.bals.length) (byCol[fc] ||= []).push(it.bals);
  }
  for (const [col, list] of Object.entries(byCol)) {
    const fg = faceGeometry(list);
    for (const c of toChunks(fg.pos, fg.nor, col)) fxMeshIds.push(await sendMesh(c));
    await breathe();
  }
}

// ---------- soft shadows (ambient occlusion) ----------
// For points every 1 m (option) or 2 m (base) on walls and undersides, rays are cast into the open half of space.
// Rays that hit another wall, a building or the ground close by darken that point. The result is drawn as a thin
// see-through dark layer on top of the buildings, so it works with Forma's own look, recoloured buildings and copies.
// A soft contact shadow is drawn on the ground along the foot of each building.
let aoMeshIds = [], aoCache = null;
function buildBVH(T) {
  const n = T.length / 9, idx = new Uint32Array(n), cen = new Float32Array(n * 3), lo = new Float32Array(n * 3), hi = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    idx[i] = i;
    for (let k = 0; k < 3; k++) {
      const a = T[i*9+k], b = T[i*9+3+k], c = T[i*9+6+k];
      lo[i*3+k] = Math.min(a, b, c); hi[i*3+k] = Math.max(a, b, c); cen[i*3+k] = (a + b + c) / 3;
    }
  }
  const maxNodes = 2 * n + 1, box = new Float32Array(maxNodes * 6), left = new Int32Array(maxNodes), start = new Int32Array(maxNodes), count = new Int32Array(maxNodes);
  let nodes = 0;
  const stack = [[0, n, nodes++]];
  while (stack.length) {
    const [s, e, nd] = stack.pop();
    let b0 = Infinity, b1 = Infinity, b2 = Infinity, b3 = -Infinity, b4 = -Infinity, b5 = -Infinity, c0 = Infinity, c1 = Infinity, c2 = Infinity, c3 = -Infinity, c4 = -Infinity, c5 = -Infinity;
    for (let i = s; i < e; i++) {
      const t = idx[i];
      b0 = Math.min(b0, lo[t*3]); b1 = Math.min(b1, lo[t*3+1]); b2 = Math.min(b2, lo[t*3+2]);
      b3 = Math.max(b3, hi[t*3]); b4 = Math.max(b4, hi[t*3+1]); b5 = Math.max(b5, hi[t*3+2]);
      c0 = Math.min(c0, cen[t*3]); c1 = Math.min(c1, cen[t*3+1]); c2 = Math.min(c2, cen[t*3+2]);
      c3 = Math.max(c3, cen[t*3]); c4 = Math.max(c4, cen[t*3+1]); c5 = Math.max(c5, cen[t*3+2]);
    }
    box.set([b0, b1, b2, b3, b4, b5], nd * 6);
    if (e - s <= 4) { left[nd] = -1; start[nd] = s; count[nd] = e - s; continue; }
    const ext = [c3 - c0, c4 - c1, c5 - c2], ax = ext[0] >= ext[1] && ext[0] >= ext[2] ? 0 : ext[1] >= ext[2] ? 1 : 2;
    const mid = [c0, c1, c2][ax] + ext[ax] / 2;
    let i = s, j = e - 1;
    while (i <= j) { if (cen[idx[i]*3+ax] < mid) i++; else { const tmp = idx[i]; idx[i] = idx[j]; idx[j] = tmp; j--; } }
    let m = i;
    if (m === s || m === e) m = (s + e) >> 1;
    const l = nodes++, r = nodes++;
    left[nd] = l; count[nd] = 0;
    stack.push([s, m, l], [m, e, r]);
  }
  return { T, idx, box, left, start, count };
}
// distance to the first triangle hit along the ray, or Infinity
function rayHit(B, ox, oy, oz, dx, dy, dz, tmax, front = false) {
  const { T, idx, box, left, start, count } = B, st = rayStack;
  const ix = 1 / dx, iy = 1 / dy, iz = 1 / dz;
  let sp = 0, best = tmax;
  st[sp++] = 0;
  while (sp) {
    const nd = st[--sp], o = nd * 6;
    let t1 = (box[o] - ox) * ix, t2 = (box[o+3] - ox) * ix, tn = Math.min(t1, t2), tf = Math.max(t1, t2);
    t1 = (box[o+1] - oy) * iy; t2 = (box[o+4] - oy) * iy; tn = Math.max(tn, Math.min(t1, t2)); tf = Math.min(tf, Math.max(t1, t2));
    t1 = (box[o+2] - oz) * iz; t2 = (box[o+5] - oz) * iz; tn = Math.max(tn, Math.min(t1, t2)); tf = Math.min(tf, Math.max(t1, t2));
    if (tf < Math.max(tn, 0) || tn > best) continue;
    if (left[nd] >= 0) { st[sp++] = left[nd]; st[sp++] = left[nd] + 1; continue; }
    for (let i = start[nd], e = start[nd] + count[nd]; i < e; i++) {
      const q = idx[i] * 9;
      const e1x = T[q+3]-T[q], e1y = T[q+4]-T[q+1], e1z = T[q+5]-T[q+2], e2x = T[q+6]-T[q], e2y = T[q+7]-T[q+1], e2z = T[q+8]-T[q+2];
      const px = dy*e2z - dz*e2y, py = dz*e2x - dx*e2z, pz = dx*e2y - dy*e2x, det = e1x*px + e1y*py + e1z*pz;
      if (det > -1e-9 && det < 1e-9) continue;
      if (front) {                                                 // only faces that look back at the start of the ray and lie across it:
        if (det <= 0) continue;                                    // a face the ray runs along (a wall or floor meeting this one at its edge) is no cover
        const cx = e1y*e2z - e1z*e2y, cy = e1z*e2x - e1x*e2z, cz = e1x*e2y - e1y*e2x;
        if (det * det < 0.5 * (cx*cx + cy*cy + cz*cz)) continue;
      }
      const inv = 1 / det, sx = ox - T[q], sy = oy - T[q+1], sz = oz - T[q+2], u = (sx*px + sy*py + sz*pz) * inv;
      if (u < 0 || u > 1) continue;
      const qx = sy*e1z - sz*e1y, qy = sz*e1x - sx*e1z, qz = sx*e1y - sy*e1x, v = (dx*qx + dy*qy + dz*qz) * inv;
      if (v < 0 || u + v > 1) continue;
      const t = (e2x*qx + e2y*qy + e2z*qz) * inv;
      if (t > 0.02 && t < best) best = t;
    }
  }
  return best;
}
const rayStack = new Int32Array(256);
// 32 directions spread evenly over a half sphere, more of them towards the top (cosine weighted)
const AO_DIRS = (() => { const out = [], N = 32; for (let i = 0; i < N; i++) { const r = Math.sqrt((i + 0.5) / N), a = i * 2.39996323; out.push([r * Math.cos(a), r * Math.sin(a), Math.sqrt(1 - r * r)]); } return out; })();
// of a row of points, which ones are needed to follow its shading within `tol`: the ends, and wherever a straight run
// between two kept points would be off by more. Gives their places in the row.
function thinRow(pts, tol) {
  const n = pts.length;
  if (n <= 2) return pts.map((_, i) => i);
  const keep = new Uint8Array(n); keep[0] = keep[n - 1] = 1;
  const stack = [0, n - 1];
  while (stack.length) {
    const hi = stack.pop(), lo = stack.pop();
    if (hi - lo < 2) continue;
    const a = pts[lo][1], d = (pts[hi][1] - a) / (hi - lo), mid = (lo + hi) / 2;
    let worst = tol, at = -1;
    for (let i = lo + 1; i < hi; i++) {
      const e = Math.abs(pts[i][1] - (a + d * (i - lo)));
      if (e > worst + 1e-9 || (at >= 0 && Math.abs(e - worst) <= 1e-9 && Math.abs(i - mid) < Math.abs(at - mid))) { worst = Math.max(worst, e); at = i; }
    }
    if (at >= 0) { keep[at] = 1; stack.push(lo, at, at, hi); }
  }
  const out = []; for (let i = 0; i < n; i++) if (keep[i]) out.push(i);
  return out;
}
// one building's shading, worked out against itself and the buildings within reach
async function aoForBuilding(tri, near, cell, reach) {
  let total = 0; for (const t of near) total += t.length - t.length % 9;
  const T = new Float32Array(total); { let o = 0; for (const t of near) { const n = t.length - t.length % 9; T.set(t.length === n ? t : t.subarray(0, n), o); o += n; } }
  const B = buildBVH(T);
  let zg = Infinity; for (let i = 2; i < tri.length; i += 3) if (tri[i] < zg) zg = tri[i];
  const pos = [], occ = [], nor = [], ground = [], gocc = [], feet = [], cache = new Map();
  let count = 0;
  const aoAt = (x, y, z, nx, ny, nz) => {
    const key = Math.round(x * 20) + "," + Math.round(y * 20) + "," + Math.round(z * 20) + "," + Math.round(nx * 4) + "," + Math.round(ny * 4) + "," + Math.round(nz * 4);
    let v = cache.get(key); if (v !== undefined) return v;
    count++;
    // buried: another face lies on this one, back to back (a wall against the neighbour, a floor on the floor below).
    // Never seen, so not shaded and not sent.
    if (rayHit(B, x - nx * 0.06, y - ny * 0.06, z - nz * 0.06, nx, ny, nz, 0.14, true) < 0.14) { cache.set(key, -1); return -1; }
    let tx, ty, tz; if (Math.abs(nz) < 0.9) { tx = -ny; ty = nx; tz = 0; } else { tx = 0; ty = -nz; tz = ny; }
    const l = Math.hypot(tx, ty, tz); tx /= l; ty /= l; tz /= l;
    const bx = ny*tz - nz*ty, by = nz*tx - nx*tz, bz = nx*ty - ny*tx;
    // walls: the same directions everywhere, so the shading runs evenly along a wall and up it.
    // other faces: turned a little per point, so no banding
    const rot = Math.abs(nz) < 0.5 ? 0.4 : (hashStr(key) % 628) / 100, cr = Math.cos(rot), sr = Math.sin(rot);
    const ox = x + nx * 0.05, oy = y + ny * 0.05, oz = z + nz * 0.05;
    let sum = 0;
    for (const [a0, b0, c] of AO_DIRS) {
      const a = a0 * cr - b0 * sr, b = a0 * sr + b0 * cr;
      const dx = tx*a + bx*b + nx*c, dy = ty*a + by*b + ny*c, dz = tz*a + bz*b + nz*c;
      let t = rayHit(B, ox, oy, oz, dx, dy, dz, reach);
      if (dz < -1e-6) { const tg = Math.max(0, (zg - oz) / dz); if (tg < t) t = tg; }  // the ground at the foot of the building
      if (t < reach) sum += 1 - t / reach;
    }
    v = sum / AO_DIRS.length; cache.set(key, v); return v;
  };
  for (let i = 0; i + 8 < tri.length; i += 9) {
    const A = [tri[i], tri[i+1], tri[i+2]], Bv = [tri[i+3], tri[i+4], tri[i+5]], C = [tri[i+6], tri[i+7], tri[i+8]];
    const ux = Bv[0]-A[0], uy = Bv[1]-A[1], uz = Bv[2]-A[2], vx = C[0]-A[0], vy = C[1]-A[1], vz = C[2]-A[2];
    let nx = uy*vz - uz*vy, ny = uz*vx - ux*vz, nz = ux*vy - uy*vx; const len = Math.hypot(nx, ny, nz);
    if (len < 1e-6) continue;
    nx /= len; ny /= len; nz /= len;
    if (nz > 0.7) continue;                                      // roofs and other tops stay clear
    if (nz < -0.7 && Math.max(A[2], Bv[2], C[2]) < zg + 0.1) continue;   // the underside, on the ground
    // The face is sampled in rows, about one row and one point per cell: rows run along the most level edge of a wall
    // (the longest edge of other faces) and all have the same number of points, closing in on the opposite corner.
    // Along a wall the shading mostly changes slowly, so of the columns only those needed to follow it are kept and sent.
    const V = [A, Bv, C];
    let r0 = 0, best = Infinity;
    for (let r = 0; r < 3; r++) {
      const p = V[r], q = V[(r + 1) % 3], L = Math.hypot(q[0]-p[0], q[1]-p[1], q[2]-p[2]);
      if (L < 1e-6) continue;
      const score = Math.abs(nz) < 0.5 ? Math.abs(q[2] - p[2]) / L - L * 1e-6 : -L;
      if (score < best) { best = score; r0 = r; }
    }
    const P0 = V[r0], P1 = V[(r0 + 1) % 3], P2 = V[(r0 + 2) % 3];
    const UL = Math.hypot(P1[0]-P0[0], P1[1]-P0[1], P1[2]-P0[2]) || 1;
    const m = Math.min(60, Math.max(1, Math.ceil(len / UL / cell)));           // rows: the height of the triangle over that edge
    const k = Math.min(120, Math.max(1, Math.ceil(UL / cell)));               // points per row
    const rows = [];
    let buried = false;
    for (let b = 0; b < m; b++) {
      const f = b / m;
      const sx = P0[0] + (P2[0]-P0[0]) * f, sy = P0[1] + (P2[1]-P0[1]) * f, sz = P0[2] + (P2[2]-P0[2]) * f;
      const ex = P1[0] + (P2[0]-P1[0]) * f, ey = P1[1] + (P2[1]-P1[1]) * f, ez = P1[2] + (P2[2]-P1[2]) * f;
      const pts = [];
      for (let j = 0; j <= k; j++) {
        const g = j / k, p = [sx + (ex - sx) * g, sy + (ey - sy) * g, sz + (ez - sz) * g];
        const o = aoAt(p[0], p[1], p[2], nx, ny, nz);
        if (o < 0) buried = true;
        pts.push([p, o]);
        if ((count & 127) === 127) await breathe();
      }
      rows.push(pts);
    }
    const tip = [P2, aoAt(P2[0], P2[1], P2[2], nx, ny, nz)];
    if (tip[1] < 0) buried = true;
    const emit = (p, q, r) => {
      if (p[1] < 0 && q[1] < 0 && r[1] < 0) return;              // buried: not sent
      if (p[1] >= 0 && q[1] >= 0 && r[1] >= 0 && p[1] + q[1] + r[1] < 0.03) return;   // too light to see: not sent
      for (const [v, o] of [p, q, r]) { pos.push(v[0] + nx * 0.04, v[1] + ny * 0.04, v[2] + nz * 0.04); nor.push(nx, ny, nz); occ.push(o < 0 ? 0.5 : o); }   // at the edge of a buried part: a crease, so dark
    };
    // columns kept: on the edge itself only what that edge needs (the face on its other side works out the same points,
    // so the two meet without gaps); inside, what any row needs. Next to a buried part every point stays.
    const all = Array.from({ length: k + 1 }, (_, j) => j);
    const edgeCols = buried ? all : thinRow(rows[0], 0.03);
    let cols = all;
    if (!buried) { const need = new Uint8Array(k + 1); for (const pts of rows) for (const j of thinRow(pts, 0.03)) need[j] = 1; cols = all.filter(j => need[j]); }
    const fan = (pts, list) => { for (let i = 0; i + 1 < list.length; i++) emit(pts[list[i]], pts[list[i + 1]], tip); };
    if (m === 1) fan(rows[0], edgeCols);
    else {
      // first strip: stitched between the edge's points and the columns
      const lo = rows[0], hi = rows[1];
      let i = 0, j = 0;
      while (i < edgeCols.length - 1 || j < cols.length - 1) {
        if (j >= cols.length - 1 || (i < edgeCols.length - 1 && edgeCols[i + 1] <= cols[j + 1])) { emit(lo[edgeCols[i]], lo[edgeCols[i + 1]], hi[cols[j]]); i++; }
        else { emit(lo[edgeCols[i]], hi[cols[j + 1]], hi[cols[j]]); j++; }
      }
      for (let b = 1; b + 1 < m; b++) for (let c = 0; c + 1 < cols.length; c++) {
        const c0 = cols[c], c1 = cols[c + 1];
        emit(rows[b][c0], rows[b][c1], rows[b + 1][c0]); emit(rows[b][c1], rows[b + 1][c1], rows[b + 1][c0]);
      }
      fan(rows[m - 1], cols);
    }
    // contact shadow: a strip on the ground along the foot of each wall, fading out over 2.5 m (made below)
    if (Math.abs(nz) < 0.3) {
      const low = [A, Bv, C].filter(p => p[2] < zg + 0.15);
      if (low.length === 2) {
        const hl = Math.hypot(nx, ny), ox = nx / hl * 3, oy = ny / hl * 3;
        let [p, q] = low;
        if ((q[0] - p[0]) * oy - (q[1] - p[1]) * ox < 0) [p, q] = [q, p];     // face up, so it is seen from above
        feet.push([p, q, ox, oy]);
      }
    }
  }
  // The strip is drawn only along the open parts of a wall's foot: not where the wall stands against another one (the
  // neighbour, the next unit of the same building). Its ends are mitred so that strips close at a corner; where the same
  // flat wall simply goes on past the end, or the open part stops, the end is cut square: mitred ends would overlap
  // there and show as dark wedges on the ground.
  const zp = zg + 0.5;
  const against = (x, y, hx, hy) => rayHit(B, x - hx * 0.06, y - hy * 0.06, zp, hx, hy, 0, 0.14, true) < 0.14;
  const goesOn = (v, dx, dy, hx, hy) => rayHit(B, v[0] + dx * 0.3 + hx * 0.06, v[1] + dy * 0.3 + hy * 0.06, zp, -hx, -hy, 0, 0.12, true) < 0.12;
  let footNo = 0;
  for (const [p, q, ox, oy] of feet) {
    if ((++footNo & 63) === 0) await breathe();
    const z = zg + 0.03, el = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (el < 1e-6) continue;
    const ux = (q[0] - p[0]) / el, uy = (q[1] - p[1]) / el, hx = ox / 3, hy = oy / 3, n = Math.max(1, Math.ceil(el / 1.5));
    const open = [];
    for (let i = 0; i < n; i++) { const t = (i + 0.5) / n * el; open.push(!against(p[0] + ux * t, p[1] + uy * t, hx, hy)); }
    for (let i = 0; i < n;) {
      if (!open[i]) { i++; continue; }
      let e = i; while (e < n && open[e]) e++;
      const a = i === 0 ? p : [p[0] + ux * el * i / n, p[1] + uy * el * i / n], b = e === n ? q : [p[0] + ux * el * e / n, p[1] + uy * el * e / n];
      const ma = i === 0 && !goesOn(p, -ux, -uy, hx, hy) ? 3 : 0, mb = e === n && !goesOn(q, ux, uy, hx, hy) ? 3 : 0;
      const far = [b[0] + ox + ux * mb, b[1] + oy + uy * mb, 0];
      for (const v of [[a[0], a[1], 1], [b[0], b[1], 1], far, [a[0], a[1], 1], far, [a[0] + ox - ux * ma, a[1] + oy - uy * ma, 0]]) { ground.push(v[0], v[1], z); gocc.push(v[2] * 0.6); }
      i = e;
    }
  }
  return { pos: new Float32Array(pos), nor: new Float32Array(nor), occ: new Float32Array(occ), ground: new Float32Array(ground), gocc: new Float32Array(gocc) };
}
// all buildings; a building is worked out again only when it or a building within reach of it changed
const triIds = new WeakMap(); let triIdSeq = 0;
const idOfTri = t => triIds.get(t) || (triIds.set(t, ++triIdSeq), triIdSeq);
let aoParts = new Map();                                       // triangles -> { sig, data }
async function computeAO(sets) {
  const items = [];
  for (const s of sets) s.tris.forEach((tri, i) => items.push({ tri, ch: s.chs[i], cell: s.cell, reach: s.reach, box: boxOf(tri) }));
  const order = items.map((_, i) => i).sort((i, j) => items[i].box[0] - items[j].box[0]);
  const near = items.map(() => []);
  for (let a = 0; a < order.length; a++) {                       // pairs within 8 m of each other
    const i = order[a], A = items[i].box;
    for (let c = a + 1; c < order.length; c++) {
      const j = order[c], Bx = items[j].box;
      if (Bx[0] > A[3] + 8) break;
      if (Bx[1] <= A[4] + 8 && A[1] <= Bx[4] + 8 && Bx[2] <= A[5] + 8 && A[2] <= Bx[5] + 8) { near[i].push(j); near[j].push(i); }
    }
  }
  const next = new Map(), out = new Array(items.length), todo = [];
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    const sig = [it.cell, it.reach, idOfTri(it.tri), ...near[i].map(j => idOfTri(items[j].tri)).sort((x, y) => x - y)].join(",");
    const part = aoParts.get(it.tri);
    if (part && part.sig === sig) { next.set(it.tri, part); out[i] = part.data; continue; }
    // not worked out in this session: it may be kept in the browser, filed by the versions of the building and its neighbours
    const chs = near[i].map(j => items[j].ch);
    todo.push({ i, sig, k: it.ch && chs.every(Boolean) ? "A3:" + hash2([it.cell, it.reach, it.ch, ...chs.sort()].join(",")) : null });
  }
  const kept = todo.length ? await memo.getMany(todo.map(t => t.k).filter(Boolean)) : null;
  let done = 0, said = 0, fresh = 0;
  for (const t of todo) {
    const it = items[t.i];
    let data = t.k && kept.has(t.k) ? kept.get(t.k) : null;
    if (!data) {
      if (performance.now() - said > 400) { status(`Soft shadows ${done}/${todo.length}…`); said = performance.now(); }
      data = await aoForBuilding(it.tri, [it.tri, ...near[t.i].map(j => items[j].tri)], it.cell, it.reach);
      fresh++;
      if (t.k) memo.put(t.k, data);
    }
    next.set(it.tri, { sig: t.sig, data }); out[t.i] = data; done++;
  }
  aoParts = next;
  const join = key => { let n = 0; for (const d of out) n += d[key].length; const a = new Float32Array(n); let o = 0; for (const d of out) { a.set(d[key], o); o += d[key].length; } return a; };
  return { pos: join("pos"), nor: join("nor"), occ: join("occ"), ground: join("ground"), gocc: join("gocc"), fresh };
}
// see-through dark mesh: alpha per vertex = how much it is shaded
function shadowChunks(pos, nor, occ, k, gain, maxVerts = 600000) {
  const out = [];
  for (let s = 0; s < pos.length; s += maxVerts * 3) {
    const position = pos.slice(s, s + maxVerts * 3), normal = nor ? nor.slice(s, s + maxVerts * 3) : null;
    const color = new Uint8Array(position.length / 3 * 4);
    for (let v = 0, i = s / 3; v < color.length; v += 4, i++) { color[v] = 24; color[v+1] = 26; color[v+2] = 34; color[v+3] = Math.round(235 * (1 - Math.exp(-k * gain * occ[i]))); }
    const nrm = normal || (() => { const n = new Float32Array(position.length); for (let i = 2; i < n.length; i += 3) n[i] = 1; return n; })();
    out.push({ position, normal: nrm, color });
  }
  return out;
}
async function applyAO() {
  for (const id of aoMeshIds) { try { await Forma.render.remove({ id }); } catch {} }
  aoMeshIds = [];
  if (!state.on || !state.ao.on || state.cut.on) return;
  const sets = [];
  for (const [k, cell, reach] of [["opt", 1, 8], ["base", 3, 5]]) {
    if (!state.g[k].visible || !groups[k].length || state.ao[k] === false) continue;
    const paths = groups[k], list = await trisOf(paths), tris = [], chs = [];
    list.forEach((t, i) => { if (t) { tris.push(t); chs.push(chOf(paths[i])); } });
    sets.push({ k, cell, reach, tris, chs });
  }
  if (!sets.length) return;
  const same = aoCache && aoCache.sets.length === sets.length && aoCache.sets.every((s, i) => s.k === sets[i].k && s.tris.length === sets[i].tris.length && s.tris.every((t, j) => t === sets[i].tris[j]));
  if (!same) aoCache = { sets, data: await computeAO(sets) };
  if (aoCache.data.fresh) status("Up to date.");
  const d = aoCache.data, k = state.ao.k;
  for (const c of shadowChunks(d.pos, d.nor, d.occ, k, 5)) aoMeshIds.push(await sendMesh(c));
  for (const c of shadowChunks(d.ground, null, d.gocc, k, 2.5)) aoMeshIds.push(await sendMesh(c));
}

