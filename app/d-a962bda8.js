  else if (m.t === "save") { const day = fp.set.sunDay; fpUse(m.fp); if (day !== fp.set.sunDay) fpInfoCache.clear(); fpSave(); fpRenderCard();  if (typeof ldFloorPlansChanged === "function") ldFloorPlansChanged(); }   // Landscape uses the ground floors of buildings without a Forma plan
  if (Object.keys(fp.lay).length && typeof ldFloorPlansChanged === "function") ldFloorPlansChanged();   // Landscape may have read the ground floors before the layouts were loaded
  if (FP_DEV) window.__fp = { get fp() { return fp; }, fpInfo, fpNewLayout, fpRect, fpWingsFrom, fpWingsOfPoly, fpOutlineOf, fpSunDirs, fpOptions, fpGeom, fpTrace, fpSecUnits, fpGrids, fpPanelMsg, get lib() { return fpLib; } };
const gisItemKeys = it => (it.t === "map" ? gisOnKeys(it.s) : [it.k]).filter(k => !(LS(k).snap?.length && /^mesh/.test(LS(k).snapHow || "")));
  // on the terrain (Tadas 14 Dec: "like dxf, that follows topography"): every line is cut into pieces of about 2 m and each point
  // gets the terrain height + 5 cm, read from the terrain's triangles. 2D copies stay as before when the terrain cannot be read.
  let zAt = null; try { zAt = await gisTerrainZ(); } catch (e) { gisLog("snap-terrain-error", String(e?.message || e)); }
  const draped = zAt ? gisDrapeAll(prints.map(f => f.geometry), zAt, zh) : null;
    const got = await gisSnapImport(draped ? prints.map((f, i) => ({ ...f, geometry: draped[i] })) : prints, name, area.prj, done => { st.snap = done.slice(); });
    st.snap = got; st.snapHow = draped ? "import3d" : "import"; st.snapSig = snapSig(k); gisSave(); return;
    const tri = await gisFlatMesh(ix.map(j => (draped || prints.map(f => f.geometry))[j]), Math.max(0.2, st.w), !!draped);
    const { path } = await ask(Forma.elements.add({ urn, name: nm, transform: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, draped ? 0 : zh, 1] }), 60000);
    gisLog("snap-ok", { name: nm, urn, path, z: zh });
    paths.push(path); st.snap = paths.slice(); st.snapHow = draped ? "mesh3d" : "mesh"; st.snapSig = snapSig(k); gisSave();
  }
}
// the terrain's height at x, y (local metres), from its triangles (category "terrain"), with a 20 m grid to find the triangle fast.
// Kept for a minute (several layers in a row read it once); null where there is no terrain.
let gisTerr = null;
async function gisTerrainZ() {
  const t0 = Date.now(), paths = await ask(Forma.geometry.getPathsByCategory({ category: "terrain" }), 20000);
  if (!paths?.length) throw new Error("no terrain in this proposal");
  if (gisTerr && gisTerr.paths === paths.join("|") && Date.now() - gisTerr.at < 60000) return gisTerr.z;
  const parts = [];
  for (const p of paths) { const t = await ask(Forma.geometry.getTriangles({ path: p }), 120000); if (t?.length) parts.push(t instanceof Float32Array ? t : new Float32Array(t)); }
  const C = 20, cells = new Map(), key = (i, j) => i * 100003 + j;
  let n = 0;
  for (const t of parts) for (let i = 0; i + 8 < t.length; i += 9) {
    n++;
    const x0 = Math.min(t[i], t[i + 3], t[i + 6]), x1 = Math.max(t[i], t[i + 3], t[i + 6]), y0 = Math.min(t[i + 1], t[i + 4], t[i + 7]), y1 = Math.max(t[i + 1], t[i + 4], t[i + 7]);
    for (let a = Math.floor(x0 / C); a <= Math.floor(x1 / C); a++) for (let b = Math.floor(y0 / C); b <= Math.floor(y1 / C); b++) { const k = key(a, b); let l = cells.get(k); if (!l) cells.set(k, l = []); l.push(t, i); }
  }
  if (!n) throw new Error("the terrain has no triangles");
  const z = (x, y) => {
    const l = cells.get(key(Math.floor(x / C), Math.floor(y / C))); if (!l) return null;
    for (let m = 0; m < l.length; m += 2) {
      const t = l[m], i = l[m + 1], ax = t[i], ay = t[i + 1], bx = t[i + 3], by = t[i + 4], cx = t[i + 6], cy = t[i + 7];
      const d = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy); if (!d) continue;
      const u = ((by - cy) * (x - cx) + (cx - bx) * (y - cy)) / d, v = ((cy - ay) * (x - cx) + (ax - cx) * (y - cy)) / d, w = 1 - u - v;
      if (u >= -1e-6 && v >= -1e-6 && w >= -1e-6) return u * t[i + 2] + v * t[i + 5] + w * t[i + 8];
    }
    return null;
  };
  gisTerr = { at: Date.now(), paths: paths.join("|"), z };
  gisLog("snap-terrain", { paths: paths.length, triangles: n, ms: Date.now() - t0 });
  return z;
}
// every line cut into pieces of about 2 m (longer when there would be very many points) and every point at terrain height + 5 cm
function gisDrapeAll(geoms, zAt, zh) {
  const len = c => { let s = 0; for (let i = 1; i < c.length; i++) s += Math.hypot(c[i][0] - c[i - 1][0], c[i][1] - c[i - 1][1]); return s; };
  let total = 0; for (const g of geoms) for (const c of g.type === "Polygon" ? g.coordinates : [g.coordinates]) total += len(c);
  const step = Math.max(2, total / 300000);
  let last = zh;
  const one = c => {
    const out = [], put = (x, y) => { const zz = zAt(x, y); if (zz != null) last = zz; out.push([Math.round(x * 100) / 100, Math.round(y * 100) / 100, Math.round((last + 0.05) * 100) / 100]); };
    for (let i = 0; i < c.length; i++) {
      if (i) { const [ax, ay] = c[i - 1], [bx, by] = c[i], n = Math.floor(Math.hypot(bx - ax, by - ay) / step); for (let k = 1; k < n; k++) put(ax + (bx - ax) * k / n, ay + (by - ay) * k / n); }
      put(c[i][0], c[i][1]);
    }
    return out;
  };
  const t0 = Date.now(), res = geoms.map(g => g.type === "Polygon" ? { type: "Polygon", coordinates: g.coordinates.map(one) } : { type: "LineString", coordinates: one(g.coordinates) });
  gisLog("snap-drape", { shapes: geoms.length, metres: Math.round(total), step, points: res.reduce((n, g) => n + (g.type === "Polygon" ? g.coordinates.reduce((m, c) => m + c.length, 0) : g.coordinates.length), 0), ms: Date.now() - t0 });
  return res;
// triangles (x, y, z) of plates for polygons (earcut, holes kept) and strips for lines; z = 0.05 m. Draped (points with their own
// heights): lines and the outlines of areas as strips at those heights (a flat plate cannot bend over the terrain)
async function gisFlatMesh(geoms, width, draped = false) {
  const earcut = await gisLib("earcut"), out = [], z = 0.05;
  if (draped) {
    const h = width / 2;
    const strip = c => { for (let i = 0; i + 1 < c.length; i++) {
      const [x1, y1, z1] = c[i], [x2, y2, z2] = c[i + 1], dx = x2 - x1, dy = y2 - y1, l = Math.hypot(dx, dy); if (!l) continue;
      const nx = -dy / l * h, ny = dx / l * h;
      out.push(x1 + nx, y1 + ny, z1, x1 - nx, y1 - ny, z1, x2 - nx, y2 - ny, z2, x1 + nx, y1 + ny, z1, x2 - nx, y2 - ny, z2, x2 + nx, y2 + ny, z2); } };
    for (const g of geoms) { if (g.type === "Polygon") g.coordinates.forEach(strip); else if (g.type === "LineString") strip(g.coordinates); }
    return new Float32Array(out);
  }
  gisTex.clear(); gisTexSave(); gisFeat.clear(); gisPrj = null; gisTerr = null; gisOffCache.clear();
  for (const f of gisFiles) if (!f.temp) gisFileData.delete(f.id);   // uploaded files read again from the project (files not saved there stay)
    <div class="row"><span class="lbl">Snapping <span class="sub">${snapBusy(k) ? (snapOn(k) ? "on, being made…" : "off, being taken out…") : s.snap?.length ? ({ mesh: "on, flat at one height", mesh3d: "on, on the terrain (mesh)", import: "on, flat", import3d: "on, on the terrain" }[s.snapHow] || "on") : "off"}</span></span><label class="switch" title="On: these shapes go into the proposal as Forma elements, so Forma's tools can snap to them. Off: they are taken out."><input type="checkbox" data-act="snap" data-k="${esc(k)}" ${snapOn(k) ? "checked" : ""}><span></span></label></div>` : ""}`;
      ctx.fillStyle = LD_GCOL[R.s] || LD_GCOL.park; ctx.fill();
// plaza trees: "few" (green islands), "grid", "none"; older plazas with the tree grid switched on keep a grid
const ldPtMode = it => it.ptrees || (it.ent?.grid ? "grid" : "few");
function ldPgrid(it, bb) {                                         // the plaza's tree grid: origin, angle (radians), spacing
  const g = it.pgrid || {}, b = bb || ldBB((it.shapes || []).filter(s => s.pts?.length > 2).map(s => ld2(s.pts)));
  return { o: g.o || [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2], a: (+g.a || 0) * Math.PI / 180, sp: Math.max(3, +g.sp || 6) };
}
const ldCentroid = P => { let a = 0, x = 0, y = 0; for (let i = 0; i < P.length; i++) { const p = P[i], q = P[(i + 1) % P.length], c = p[0] * q[1] - q[0] * p[1]; a += c; x += (p[0] + q[0]) * c; y += (p[1] + q[1]) * c; } return a ? [x / (3 * a), y / (3 * a)] : P[0]; };
    ctx.fillStyle = cafe ? "#e4dccd" : LD_COL.terrace; ctx.fill();
    ctx.save(); ctx.clip(); ctx.strokeStyle = cafe ? LD_TERLINE.cafe : LD_TERLINE.deck; ctx.lineWidth = cafe ? 0.08 : 0.07; ctx.beginPath();
    const g = cafe ? 0.8 : 0.3;
const LD_TERLINE = { deck: "#b4976c", cafe: "#b9ab93" };   // terrace pattern lines: deck boards, cafe paving joints (strong, no outline)
        const c0 = Math.max(r0, p0), c1 = Math.min(r1, p1); if (c1 - c0 <= 0.3) continue;
        CS.push([c0, c1]);                                             // a shop front never gets a flat's terrace, also when no cafe fits
        if (c1 - c0 < 3) continue;
        let R = null, D = 0;
        for (const dd of [d + 1.5, d, 2]) { const Q = ldRect(f, ux, uy, c0, c1, 0, dd); if (inZ(...Q.pts[2]) && inZ(...Q.pts[3])) { R = Q; D = dd; break; } }   // shallower where the zone is tight
        if (!R) continue;
        cafe.push(R);
    R.own = k;
    if (a[4] === "cafe") { R.cafe = true; cafeK.push(R); return; }      // an own one the user made a cafe terrace
    terK.push(R);
  // private <-> commercial, switched by the user (a point inside the terrace and what it should be); hedges only on private ones
  for (const [x, y, ty] of TE.type || []) {
    const from = ty === "cafe" ? terK : cafeK, to = ty === "cafe" ? cafeK : terK, i = from.findIndex(R => ldInPoly(x, y, R.pts)); if (i < 0) continue;
    const [R] = from.splice(i, 1); R.cafe = ty === "cafe"; to.push(R);
  }
  for (const R of cafeK) R.cafe = true;
  return { ter: terK, ent, hedge: hedgeK.filter(h => !h.ter || terK.includes(h.ter)), cafe: cafeK };
  const fillRing = (ctx, P, col, edge) => { if (!P || P.length < 3) return; ctx.beginPath(); P.forEach((p, i) => i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])); ctx.closePath(); ctx.fillStyle = col; ctx.fill(); if (edge && edge !== LD_COL.edge) { ctx.strokeStyle = edge; ctx.lineWidth = 0.12; ctx.stroke(); } };   // no outlines in the landscape (Tadas, 14 Dec); kerbs keep theirs
  const pathOf = (ctx, P) => { ctx.beginPath(); P.forEach((p, i) => i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])); };
  const ldTerDraw = (ctx, L) => {                                      // cafe terraces (warm paving), terraces (deck boards), their hedges seen from above
    for (const R of L.cafe) {
      fillRing(ctx, R.pts, "#e4dccd", LD_COL.edge);
      ctx.save(); pathOf(ctx, R.pts); ctx.closePath(); ctx.clip(); ctx.strokeStyle = LD_TERLINE.cafe; ctx.lineWidth = 0.08; ctx.beginPath();
      for (let o = -R.d / 2; o <= R.d / 2; o += 0.8) { ctx.moveTo(R.c[0] - R.u[0] * R.w + R.n[0] * o, R.c[1] - R.u[1] * R.w + R.n[1] * o); ctx.lineTo(R.c[0] + R.u[0] * R.w + R.n[0] * o, R.c[1] + R.u[1] * R.w + R.n[1] * o); }   // paving joints both ways
      for (let s = -R.w / 2; s <= R.w / 2; s += 0.8) { ctx.moveTo(R.c[0] + R.u[0] * s - R.n[0] * R.d, R.c[1] + R.u[1] * s - R.n[1] * R.d); ctx.lineTo(R.c[0] + R.u[0] * s + R.n[0] * R.d, R.c[1] + R.u[1] * s + R.n[1] * R.d); }
      ctx.stroke(); ctx.restore();
    }
    for (const R of L.ter) {
      fillRing(ctx, R.pts, LD_COL.terrace, LD_COL.edge);
      ctx.save(); pathOf(ctx, R.pts); ctx.closePath(); ctx.clip(); ctx.strokeStyle = LD_TERLINE.deck; ctx.lineWidth = 0.07; ctx.beginPath();
      for (let o = -R.d / 2; o <= R.d / 2; o += 0.3) { ctx.moveTo(R.c[0] - R.u[0] * R.w + R.n[0] * o, R.c[1] - R.u[1] * R.w + R.n[1] * o); ctx.lineTo(R.c[0] + R.u[0] * R.w + R.n[0] * o, R.c[1] + R.u[1] * R.w + R.n[1] * o); }
      const nr = Math.max(1, Math.floor((R.d + 0.6) / 2.3)), rows = Array.from({ length: nr }, (_, i) => nr === 1 ? R.d / 2 : 1.2 + i * (R.d - 2.4) / (nr - 1)), n = Math.max(1, Math.floor((R.w - 0.6) / 2.4)), st = -((n - 1) * 2.4) / 2;   // a table every 2.4 m along and 2.3 m out: a larger terrace has more
    const isl = [], islC = [];                                        // green islands (Trees: Few): drawn outlines, and their control points
    const onPaved = (x, y, m) => paved.some(s => ldInPoly(x, y, s.P) && ldLineD(x, y, s.P, true) > m) && !soft.some(s => ldInPoly(x, y, s.P) || ldLineD(x, y, s.P, true) < m) && !onTerP(x, y, m) && !isl.some(P => ldInPoly(x, y, P) || ldLineD(x, y, P, true) < m);
        const nr = Math.max(1, Math.floor((R.d + 0.6) / 2.3)), rows = Array.from({ length: nr }, (_, i) => nr === 1 ? R.d / 2 : 1.2 + i * (R.d - 2.4) / (nr - 1)), n = Math.max(1, Math.floor((R.w - 0.6) / 2.4)), st = -((n - 1) * 2.4) / 2;   // a table every 2.4 m along and 2.3 m out: a larger terrace has more
    // trees on the paving (Trees: Few / Grid / None). Always 4.5 m clear of facades, terraces, cafes, the other shapes and benches.
    const tmode = ldPtMode(it), CLR = 4.5, nearSoft = (x, y, m) => soft.some(s => ldInPoly(x, y, s.P) || ldLineD(x, y, s.P, true) < m);
    const clear = (x, y, m = CLR) => onPaved(x, y, 0.5) && !ldNearBld(x, y, m) && !onTerP(x, y, m) && !nearSoft(x, y, m) && !nearBench(x, y, Math.max(0, m - 1.2));
    if (tmode === "few" && e.trees !== false) {
      // green islands of lush planting, only in the space left over: one big (up to 300 m2) and a few smaller (at most 100 m2),
      // irregular with rounded corners. The user's own (moved, reshaped, drawn) come first; taken-away ones stay away (it.islEd).
      const IE = it.islEd || {}, blocks = [], sep = (Q, m) => Q.every(q => !blocks.some(I => ldInPoly(q[0], q[1], I) || ldLineD(q[0], q[1], I, true) < m));
      const grow = (x, y, A, n, a0, k0) => {                          // an irregular blob at x, y, shrunk until it is clear: its control points, or null
        const rad = []; for (let k = 0; k < n; k++) rad.push(0.74 + 0.52 * ldH(k * 13 + k0, Math.round(x * 7 + y), seed + 92));
        const unit = rad.map((q, k) => [Math.cos(a0 + k / n * 6.283) * q, Math.sin(a0 + k / n * 6.283) * q]), ua = Math.abs(ringArea(unit));
        for (let f = 1; f >= 0.3; f -= 0.07) {
          const sc = Math.sqrt(A * f / ua), C = unit.map(([u, v]) => [x + u * sc, y + v * sc]);
          const edge = []; for (let k = 0; k < n; k++) for (let q = 0; q < 1; q += 0.2) edge.push([C[k][0] + (C[(k + 1) % n][0] - C[k][0]) * q, C[k][1] + (C[(k + 1) % n][1] - C[k][1]) * q]);
          if (edge.some(q => !clear(q[0], q[1])) || !sep(edge, 3)) continue;
          return A * f >= 15 ? C : null;
        }
        return null;
      };
      const gone = C => (IE.del || []).some(p => ldInPoly(p[0], p[1], C));
      const put = (C, own, r) => { const P = ldFillet(C, r ?? 3, true); blocks.push(C); if (own == null && gone(C)) return; isl.push(P); islC.push({ C, own, P }); };
      (IE.add || []).forEach((C, k) => { if (C?.length > 2) put(C.map(q => [q[0], q[1]]), k); });
      if (!IE.own) {
      // the big one: where there is most room, near the middle
      const cands = []; ldGrid(bb, 3, seed + 97, (x, y) => { if (!clear(x, y)) return; let r = 0; while (r < 12 && [0, 1, 2, 3, 4, 5, 6, 7].every(k => clear(x + Math.cos(k * 0.785) * (r + 1), y + Math.sin(k * 0.785) * (r + 1)))) r++; if (r >= 3) cands.push([x, y, r]); }, 0.4);
      const mid = [(bb[0] + bb[2]) / 2, (bb[1] + bb[3]) / 2], sc = q => q[2] - Math.hypot(q[0] - mid[0], q[1] - mid[1]) * 0.08;
      cands.sort((p, q) => sc(q) - sc(p));
      for (const [x, y, r] of cands.slice(0, 8)) { const C = grow(x, y, Math.min(300, Math.max(110, Math.PI * r * r * 0.9)), 9, ldH(x, y, seed) * 6.283, 3); if (C) { put(C); break; } }
      // a few smaller ones
      let nS = 0; const maxS = 2 + Math.floor(ldH(5, 9, seed) * 3);
      ldGrid(bb, 13, seed + 91, (x, y, r, s) => {
        if (nS >= maxS || r > 0.85 || !clear(x, y)) return;
        const C = grow(x, y, 35 + 60 * s, 6 + Math.floor(r * 4), s * 6.283, 7); if (!C) return;
        nS++; put(C, null, Math.min(3, Math.sqrt(Math.abs(ringArea(C))) * 0.2));
      }, 0.7);
      }                                                                // (own: the user's islands only, nothing made)
      // benches on the paving along 40 % of each island's edge (two stretches of 20 %), backs to the green
      if (e.benches !== false) islC.forEach((I, k) => {
        const P = I.P, n = P.length, s = [0]; for (let i = 0; i < n; i++) s.push(s[i] + Math.hypot(P[(i + 1) % n][0] - P[i][0], P[(i + 1) % n][1] - P[i][1]));
        const per = s[n], o0 = ldH(k, 21, seed) * per, inArc = d => { const f = ((d - o0) % per + per) % per / per; return f < 0.2 || (f >= 0.5 && f < 0.7); };
        const at = d => { d = ((d % per) + per) % per; let i = 0; while (i < n - 1 && s[i + 1] < d) i++; const a = P[i], b = P[(i + 1) % n], l = s[i + 1] - s[i] || 1, f = (d - s[i]) / l; return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, (b[0] - a[0]) / l, (b[1] - a[1]) / l]; };
        for (let d = 1.2; d < per; d += 2.6) {
          if (!inArc(d)) continue;
          const [x, y, ux, uy] = at(d); let nx = uy, ny = -ux; if (ldInPoly(x + nx * 0.5, y + ny * 0.5, P)) { nx = -nx; ny = -ny; }
          const X = x + nx * 0.7, Y = y + ny * 0.7; if (!onPaved(X, Y, 0.3) || ldNearBld(X, Y, 1.5)) continue;
          add.bench(X, Y, Math.atan2(uy, ux) + (nx * -uy + ny * ux > 0 ? Math.PI : 0));   // as along the green shapes: back to the green
        }
      });
    }
    if (tmode === "grid" && e.trees !== false) {
      // a tree grid on the paving: spacing (6 m), turned and moved in the plan; smaller trees (to 8 m), each a little different
      const g = ldPgrid(it, bb), ca = Math.cos(g.a), sa = Math.sin(g.a), R = Math.ceil(Math.hypot(bb[2] - bb[0], bb[3] - bb[1]) / g.sp) + 2;
      for (let i = -R; i <= R; i++) for (let j = -R; j <= R; j++) {
        const x = g.o[0] + (i * ca - j * sa) * g.sp, y = g.o[1] + (i * sa + j * ca) * g.sp;
        if (x < bb[0] || x > bb[2] || y < bb[1] || y > bb[3] || !clear(x, y)) continue;
        const r = ldH(i + 500, j + 500, seed + 93);
        inst.push({ k: "tree", x, y, a: r * 6.283, h: Math.min(8, 5.6 + 2.4 * ldH(j + 500, i + 500, seed + 94)), d: 3.6 + 1.4 * ldH(i + 700, j + 300, seed + 95), t: "round", v: Math.floor(r * 997) });
      }
    }
    const G = ldGreen([...greens.map(g => ({ s: g.s, P: g.P })), ...isl.map(P => ({ s: "lush", P }))], { terr: [], junc: [], avoid: (x, y, m) => inT(x, y, "water") || inT(x, y, "play") || inT(x, y, "terrace") || nearBench(x, y, m) }, seed, e, add);
    isl.forEach((P, k) => {                                           // a tree in each island; the big one gets three, set apart
      const c = ldCentroid(P), A = Math.abs(ringArea(P)), n = A > 150 ? 3 : 1, rr = A > 150 ? Math.sqrt(A / Math.PI) * 0.45 : 0;
      for (let q = 0; q < n; q++) { const a = q / n * 6.283 + ldH(k, 5, seed) * 6.283, x = c[0] + Math.cos(a) * rr, y = c[1] + Math.sin(a) * rr; if (ldInPoly(x, y, P) && ldLineD(x, y, P, true) > 1.5) tree(x, y, A > 150 ? 8.5 : 7, A > 150 ? 6 : 5, 0.1 + 0.5 * ldH(k, 3 + q, seed + 96)); }
    });
      if (!greens.length && isl.length) G.draw(ctx);                    // islands only (the green shapes draw them otherwise)
    };
    return { bb, draw, inst, L, info: L.ter.length + L.cafe.length ? `${L.ter.length} terraces${L.cafe.length ? ` · ${L.cafe.length} cafe` : ""}` : "", cover: S.map(s => s.P), geo: { greens: greens.map(g => ({ s: g.s, P: g.P })), islands: isl, islandsC: islC.map(q => ({ C: q.C, own: q.own ?? null })), play: play.map(s => s.P), water: S.filter(s => s.t === "water").map(s => s.P), terraces: L.ter.map(R => R.pts) } };
    const geo = JSON.stringify([it.kind, it.zone, it.line, it.pgroups, it.subs, it.strat, it.auto, it.gates, it.benchLines, it.hedgeLines, it.shapes, it.seg, it.terrace, it.doors, it.terEd, it.ptrees, it.pgrid, it.islEd, it.turn, it.trees, prof, ldUsesBld(it) ? ldBldRev : 0, ldAptOn(it) ? ldCoreRev : 0]);
// the plaza's tree grid in the plan: centre (move) and a handle two cells along the grid (turn)
function ldPgridHandles(it) { const g = ldPgrid(it), L = g.sp * 2; return { g, c: g.o, r: [g.o[0] + Math.cos(g.a) * L, g.o[1] + Math.sin(g.a) * L] }; }
function ldPgridAt(it, sx, sy) {
  const H = ldPgridHandles(it), d = p => { const [x, y] = ldPvS(p[0], p[1]); return Math.hypot(x - sx, y - sy); };
  return d(H.r) <= 9 ? "rot" : d(H.c) <= 10 ? "move" : null;
}
// green islands of a plaza (Trees: Few) in the plan: choose, move, reshape by their points, take away (x or double-click), add
const ldIslList = it => ldPvPlan(it)?.geo?.islandsC || [];
function ldIslChosen(it) { const s = ldPv.islSel; if (!s || s.id !== it.id) return null; return ldIslList(it).find(I => ldInPoly(s.c[0], s.c[1], I.C)) || null; }
function ldIslAt(it, sx, sy) {
  const ch = ldIslChosen(it);
  if (ch) { const [cx, cy] = ldPvS(...ldCentroid(ch.C)); if (Math.hypot(cx - sx, cy - sy) <= 9) return { I: ch, h: "del" };
    for (let i = 0; i < ch.C.length; i++) { const [x, y] = ldPvS(ch.C[i][0], ch.C[i][1]); if (Math.hypot(x - sx, y - sy) <= 7) return { I: ch, h: "pt", i }; } }
  const [x, y] = ldPvW(sx, sy);
  for (const I of ldIslList(it)) if (ldInPoly(x, y, I.C)) return { I, h: "move" };
  return null;
}
// the first change takes all islands over as the user's own (it.islEd.own), so the others stay where they are
function ldIslOwn(it) {
  if (it.islEd?.own) return; const L = ldIslList(it);
  it.islEd = { own: true, add: L.map(I => I.C.map(q => [ldR(q[0]), ldR(q[1])])) };
  return L;
}
function ldIslSet(it, I, C) {                                       // C = its new control points; null: take it away
  ldSnap(); const L = ldIslOwn(it), k = L ? L.indexOf(I) : I.own; if (k == null || k < 0) return;
  if (C) it.islEd.add[k] = C.map(q => [ldR(q[0]), ldR(q[1])]); else it.islEd.add.splice(k, 1);
  ldCommit();
}
function ldIslAdd(it, x, y) { ldSnap(); ldIslOwn(it); it.islEd.add.push(Array.from({ length: 7 }, (_, k) => { const a = k / 7 * 6.283, r = 4.5 + (k % 2) * 1.2; return [ldR(x + Math.cos(a) * r), ldR(y + Math.sin(a) * r)]; })); ldCommit(); }
// the chosen terrace (Edit terraces) and its two small buttons in the plan: × take away, P / C private <-> cafe
function ldTerChosen(it) {
  const s = ldPv.terSel; if (!s || s.id !== it.id) return null; const L = ldPvPlan(it)?.L;
  return L ? [...L.ter, ...L.cafe].find(R => ldInPoly(s.c[0], s.c[1], R.pts)) || null : null;
}
function ldTerBtns(R) { const [x, y] = ldPvS(R.c[0], R.c[1]); return { del: [x - 12, y], typ: [x + 12, y] }; }
function ldTerBtnAt(it, sx, sy) { const R = ldTerChosen(it); if (!R) return null; const B = ldTerBtns(R); return Math.hypot(B.del[0] - sx, B.del[1] - sy) <= 9 ? { R, b: "del" } : Math.hypot(B.typ[0] - sx, B.typ[1] - sy) <= 9 ? { R, b: "typ" } : null; }
  if (it.terEd.type) it.terEd.type = it.terEd.type.filter(q => !ldInPoly(q[0], q[1], R.pts));
  if (sh) { const [s, w, d] = sh, bx = R.c[0] - R.n[0] * R.d / 2 + R.u[0] * s, by = R.c[1] - R.n[1] * R.d / 2 + R.u[1] * s; it.terEd.add.push([ldR(bx + R.n[0] * d / 2), ldR(by + R.n[1] * d / 2), ldR(w), ldR(d), ...(R.cafe ? ["cafe"] : [])]); }
  ldCommit();
}
function ldTerType(it, R) {                                        // private terrace <-> cafe (commercial) terrace
  it.terEd ||= { add: [], del: [] }; ldSnap();
  if (R.own != null) { const a = it.terEd.add[R.own]; a.length = 4; if (!R.cafe) a.push("cafe"); }
  else { it.terEd.type = (it.terEd.type || []).filter(q => !ldInPoly(q[0], q[1], R.pts)); it.terEd.type.push([ldR(R.c[0]), ldR(R.c[1]), R.cafe ? "res" : "cafe"]); }
  const it = ldIt(ldOpen), doors = ldPv.mode === "doors" && it?.kind === "courtyard", D = ldPv.draw, ters = ldPv.mode === "ters" && it, pg = ldPv.mode === "pgrid" && it?.kind === "plaza", isl = ldPv.mode === "isl" && it?.kind === "plaza";
  el.classList.toggle("hidden", !doors && !D && !ters && !pg && !isl);
  if (D) el.firstChild.textContent = `Drawing a ${D.what === "line" ? "line" : "shape"}: click the points; double-click or Enter finishes, Backspace takes the last away, Esc cancels. `;
  else if (isl) el.firstChild.textContent = `Green islands of ${it.name}: click one to choose it: drag it to move, drag its points to reshape, × takes it away (double-click too); click on free paving to add one. `;
  else if (pg) el.firstChild.textContent = `Tree grid of ${it.name}: drag the centre to move the grid, the round handle to turn it (Shift: steps of 15°). `;
  else if (ters) el.firstChild.textContent = `Terraces of ${it.name}: click in front of a building face to add one; click a terrace to choose it, then × takes it away and P / C switches it private / cafe (double-click also takes it away); drag to move, end squares for the width, the round handle for the depth. `;
  if (sel && ldPv.mode === "isl" && sel.kind === "plaza") {                                   // green islands: outlines, the chosen one with its points and x
    const ch = ldIslChosen(sel), dr = ldPv.islDrag;
    for (const I of ldIslList(sel)) {
      const C = dr && dr.I === I ? dr.C : I.C;
      g.beginPath(); C.forEach((p, i) => { const [x, y] = ldPvS(p[0], p[1]); i ? g.lineTo(x, y) : g.moveTo(x, y); }); g.closePath();
      if (I === ch) { g.fillStyle = "rgba(47,158,68,.18)"; g.fill(); }
      g.setLineDash(I === ch ? [] : [5, 3]); g.lineWidth = 2; g.strokeStyle = "#2f9e44"; g.stroke(); g.setLineDash([]);
      if (I === ch) {
        for (const p of C) { const [x, y] = ldPvS(p[0], p[1]); g.beginPath(); g.rect(x - 4, y - 4, 8, 8); g.fillStyle = "#fff"; g.fill(); g.lineWidth = 1.5; g.strokeStyle = "#2f9e44"; g.stroke(); }
        if (!dr) { const [x, y] = ldPvS(...ldCentroid(I.C)); g.save(); g.beginPath(); g.arc(x, y, 9, 0, 7); g.fillStyle = "#ff3b30"; g.fill(); g.strokeStyle = "#fff"; g.lineWidth = 1.5; g.stroke(); g.fillStyle = "#fff"; g.font = "bold 12px -apple-system, system-ui, sans-serif"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText("×", x, y + 0.5); g.restore(); }
      }
    }
  }
  if (sel && ldPv.mode === "pgrid" && sel.kind === "plaza") {                                 // the tree grid: its lines over the plaza, centre and turn handle
    const H = ldPgridHandles(sel), gg = H.g, bb = ldBB((sel.shapes || []).filter(s => s.pts?.length > 2).map(s => ld2(s.pts))), R = Math.ceil(Math.hypot(bb[2] - bb[0], bb[3] - bb[1]) / gg.sp) + 2, ca = Math.cos(gg.a), sa = Math.sin(gg.a);
    const P = (i, j) => ldPvS(gg.o[0] + (i * ca - j * sa) * gg.sp, gg.o[1] + (i * sa + j * ca) * gg.sp);
    g.save(); g.strokeStyle = "rgba(47,158,68,.45)"; g.lineWidth = 1; g.setLineDash([4, 4]); g.beginPath();
    for (let i = -R; i <= R; i++) { const a0 = P(i, -R), a1 = P(i, R), b0 = P(-R, i), b1 = P(R, i); g.moveTo(a0[0], a0[1]); g.lineTo(a1[0], a1[1]); g.moveTo(b0[0], b0[1]); g.lineTo(b1[0], b1[1]); }
    g.stroke(); g.setLineDash([]);
    const [cx, cy] = ldPvS(H.c[0], H.c[1]), [rx, ry] = ldPvS(H.r[0], H.r[1]);
    g.strokeStyle = "#2f9e44"; g.lineWidth = 2; g.beginPath(); g.moveTo(cx, cy); g.lineTo(rx, ry); g.stroke();
    g.fillStyle = "#fff"; g.beginPath(); g.arc(cx, cy, 7, 0, 7); g.fill(); g.stroke(); g.beginPath(); g.moveTo(cx - 4, cy); g.lineTo(cx + 4, cy); g.moveTo(cx, cy - 4); g.lineTo(cx, cy + 4); g.stroke();
    g.beginPath(); g.arc(rx, ry, 6, 0, 7); g.fill(); g.stroke(); g.beginPath(); g.arc(rx, ry, 3, 0.3, 4.6); g.stroke();
    g.restore();
  }
      const td = ldPv.terDrag?.R === R ? ldPv.terDrag : null, cho = ldTerChosen(sel) === R;
      g.save(); if (R.cafe) { g.globalAlpha = 1; } ring(R.pts, td ? [4, 3] : R.cafe ? [6, 3] : []); g.restore();
      if (cho) { g.save(); g.beginPath(); R.pts.forEach((p, i) => { const [x, y] = ldPvS(p[0], p[1]); i ? g.lineTo(x, y) : g.moveTo(x, y); }); g.closePath(); g.fillStyle = "rgba(47,158,68,.18)"; g.fill(); g.restore(); }
      if (cho && !td) {                                                // its buttons: × take away, P / C private or cafe
        const B = ldTerBtns(R);
        g.save(); g.font = "bold 11px -apple-system, system-ui, sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
        for (const [k, [x, y]] of Object.entries(B)) { g.beginPath(); g.arc(x, y, 9, 0, 7); g.fillStyle = k === "del" ? "#ff3b30" : R.cafe ? "#f2994a" : "#2f9e44"; g.fill(); g.strokeStyle = "#fff"; g.lineWidth = 1.5; g.stroke(); g.fillStyle = "#fff"; g.fillText(k === "del" ? "×" : R.cafe ? "C" : "P", x, y + 0.5); }
        g.restore();
      }
    if (ldPv.mode === "isl" && it?.kind === "plaza") { const ia = ldIslAt(it, sx, sy); ldPv.drag = { t: "isl", sx, sy, cx: ldPv.cx, cy: ldPv.cy, moved: false, ia, x0: x, y0: y, at: [x, y] }; c.style.cursor = ia ? (ia.h === "pt" ? "crosshair" : ia.h === "del" ? "pointer" : "move") : "grab"; return; }
    if (ldPv.mode === "pgrid" && it?.kind === "plaza") { const ga = ldPgridAt(it, sx, sy); if (ga) { ldSnap(); ldPv.drag = { t: "pgrid", sx, sy, moved: false, ga }; c.style.cursor = ga === "rot" ? "alias" : "move"; return; } }
    if (ldPv.mode === "ters" && it) { const tb = ldTerBtnAt(it, sx, sy); if (tb) { ldPv.drag = { t: "terbtn", sx, sy, moved: false, tb }; return; } }
      if (ldPv.mode === "isl") { const it = ldIt(ldOpen), ia = it?.kind === "plaza" ? ldIslAt(it, sx, sy) : null; c.style.cursor = ia ? (ia.h === "pt" ? "crosshair" : ia.h === "del" ? "pointer" : "move") : "copy"; return; }
      if (ldPv.mode === "pgrid") { const it = ldIt(ldOpen), ga = it?.kind === "plaza" ? ldPgridAt(it, sx, sy) : null; c.style.cursor = ga === "rot" ? "alias" : ga ? "move" : "grab"; return; }
    if (d.tb) return;                                                 // a terrace's button: a click only
    if (d.t === "isl") {                                              // an island dragged (moved, or one of its points), or the view panned
      if (!d.ia || d.ia.h === "del") { if (!d.ia) { d.moved = true; ldPv.cx = d.cx - (sx - d.sx) / ldPv.k; ldPv.cy = d.cy + (sy - d.sy) / ldPv.k; ldPvDraw(); } return; }
      d.moved = true; const [x, y] = ldPvW(sx, sy), I = d.ia.I;
      const C = d.ia.h === "pt" ? I.C.map((q, k) => k === d.ia.i ? [x, y] : q) : I.C.map(q => [q[0] + x - d.x0, q[1] + y - d.y0]);
      ldPv.islDrag = { I, C }; ldPvDraw(); return;
    }
    if (d.ga) {                                                       // tree grid: moved or turned (shown at once in the plan; trees made again on release)
      d.moved = true; const it = ldIt(ldOpen); if (!it) return; const [x, y] = ldPvW(sx, sy), g = ldPgrid(it);
      it.pgrid = { ...(it.pgrid || {}), o: it.pgrid?.o || g.o };
      if (d.ga === "move") it.pgrid.o = [ldR(x), ldR(y)];
      else { let a = Math.atan2(y - it.pgrid.o[1], x - it.pgrid.o[0]) * 180 / Math.PI; if (e.shiftKey) a = Math.round(a / 15) * 15; it.pgrid.a = Math.round(a * 10) / 10; }
      ldPvDraw(); return;
    }
    else if (d.t === "isl") {
      const it = ldIt(ldOpen), dr = ldPv.islDrag; ldPv.islDrag = null; if (!it) return;
      if (d.ia && d.moved && dr) { ldPv.islSel = { id: it.id, c: ldCentroid(dr.C) }; ldIslSet(it, d.ia.I, dr.C); }
      else if (d.ia?.h === "del" && !d.moved) { ldPv.islSel = null; ldIslSet(it, d.ia.I, null); }
      else if (d.ia && !d.moved) { const now = performance.now(), same = ldIslChosen(it) === d.ia.I;
        if (same && now - (ldPv.islSelT || 0) < 400) { ldPv.islSel = null; ldIslSet(it, d.ia.I, null); }
        else { ldPv.islSel = { id: it.id, c: ldCentroid(d.ia.I.C) }; ldPv.islSelT = now; ldPvDraw(); } }
      else if (!d.moved && ldPv.islSel) { ldPv.islSel = null; ldPvDraw(); }
      else if (!d.moved) ldIslAdd(it, ...d.at);
      else ldPvDraw();
    }
    else if (d.tb) { const it = ldIt(ldOpen); if (it) { const R = d.tb.R; if (d.tb.b === "del") { ldPv.terSel = null; ldTerSet(it, R, null); } else { ldPv.terSel = { id: it.id, c: [R.c[0], R.c[1]] }; ldTerType(it, R); } } }
    else if (d.ga) { if (d.moved) ldCommit(); else ldPvDraw(); }
    else if (d.ters) {                                                                     // Edit terraces: a click takes one away (or adds one), a drag changes it
      const it = ldIt(ldOpen), g = ldPv.terDrag; ldPv.terDrag = null;
      if (it && d.ta && d.moved && g) ldTerSet(it, d.ta.R, g.sh);
      else if (it && d.ta && !d.moved) {                                // a click chooses it; a second click on it soon after takes it away
        const R = d.ta.R, now = performance.now(), same = ldTerChosen(it) === R;
        if (same && now - (ldPv.terSelT || 0) < 400) { ldPv.terSel = null; ldTerSet(it, R, null); }
        else { ldPv.terSel = { id: it.id, c: [R.c[0], R.c[1]] }; ldPv.terSelT = now; ldPvDraw(); }
      }
      else if (it && !d.moved && ldPv.terSel) { ldPv.terSel = null; ldPvDraw(); }   // a click beside: nothing chosen any more
    const own = (it.terEd?.add?.length || 0) + (it.terEd?.del?.length || 0) + (it.terEd?.type?.length || 0), editing = ldPv.mode === "ters" && ldOpen === it.id;
    ter += `<div class="lrow2 gap"><span class="cnt">${own ? `${own} own ${own === 1 ? "change" : "changes"}` : ""}</span><button class="btn${editing ? " primary" : ""}" data-act="ters"${dis} title="In the plan: click in front of a building face to add a terrace; click a terrace to choose it: its small buttons take it away (×) or switch it between private and cafe; double-click takes it away; drag to move, end squares for the width, the round handle for the depth">${editing ? "Done" : "Edit in plan"}</button>${own ? `<button class="btn" data-act="tersReset"${dis} title="Take away your own terrace changes">Reset</button>` : ""}</div>`;
  } else if (tm === "strip") ter += ldNums([["Depth", ldNum("terrace.d", T.d, 0.5, 0.5, "Depth of the terrace strip, m")]]);
  return ldSec("Terraces", ter);
}
// plaza trees: Few (green islands with a tree), Grid (spacing, angle; moved and turned in the plan), None; trees in green shapes
function ldTreeSec(it, dis) {
  const m = ldPtMode(it), e = it.ent || {}, g = it.pgrid || {};
  let b = ldOpts([["few", "Few"], ["grid", "Grid"], ["none", "None"]], m, "ptrees", { few: "Green islands of lush planting: one big and a few small (at most 100 m2), in the space left over, 4.5 m clear of facades and terraces; benches along 40 % of their edges", grid: "Trees in a grid on the paving, 4.5 m clear of everything", none: "No trees on the paving" });
  if (m === "few") {
    const own = !!it.islEd?.own, editing = ldPv.mode === "isl" && ldOpen === it.id;
    b += `<div class="lrow2 gap"><span class="cnt">${own ? "edited" : ""}</span><button class="btn${editing ? " primary" : ""}" data-act="isl"${dis} title="In the plan: click an island to choose it, drag it to move, drag its points to reshape, x takes it away; click on free paving to add one">${editing ? "Done" : "Edit islands in plan"}</button>${own ? `<button class="btn" data-act="islReset"${dis} title="Back to the islands made by themselves">Reset</button>` : ""}</div>`;
  }
  if (m === "grid") {
    const editing = ldPv.mode === "pgrid" && ldOpen === it.id;
    b += ldNums([["Spacing", ldNum("pgrid.sp", g.sp ?? 6, 0.5, 3, "Distance between trees, m")], ["Angle", ldNum("pgrid.a", g.a ?? 0, 5, -180, "Turn of the grid, degrees")]], "m · °");
    b += `<div class="lrow2 gap"><span class="cnt"></span><button class="btn${editing ? " primary" : ""}" data-act="pgrid"${dis} title="In the plan: drag the centre to move the grid, the round handle to turn it">${editing ? "Done" : "Move / turn in plan"}</button>${g.o || g.a ? `<button class="btn" data-act="pgridReset"${dis} title="Grid back to the middle, not turned">Reset</button>` : ""}</div>`;
  }
  if (e.trees !== false) b += `<div class="lsub">In green shapes</div>` + ldNums([["Spacing", ldNum("ent.sp", e.sp ?? 8, 0.5, 2, "Spacing, m")], ["Height", ldNum("ent.h", e.h ?? 9, 0.5, 2, "Height, m")], ["Crown", ldNum("ent.d", e.d ?? 6, 0.5, 1, "Crown width, m")]]);
  return ldSec("Trees", b);
  let b = `<div class="togs">${ks.map(([k, n]) => ldChip(e[k] !== false, "ent", n, `data-k="${k}"`)).join("")}${it.kind === "plaza" ? ldChip(e.groups !== false, "ent", "People in groups", 'data-k="groups"', "People stand in small groups, spread at random")  : ""}</div>`;
  if (e.people !== false) b += `<div class="lsub">People</div>` + ldOpts([[0.5, "Few"], [1, "Some"], [2, "Many"], ...(it.kind === "plaza" ? [[4, "Crowd"]] : [])], e.ppl ?? 1, "ent.ppl");
  if (it.kind === "parking" || it.kind === "street") b += `<div class="lsub">Parked cars</div>` + ldOpts([[0.3, "30%"], [0.6, "60%"], [0.9, "90%"]], e.occ ?? 0.6, "ent.occ");
  if (it.kind !== "street" && it.kind !== "plaza" && e.trees !== false) b += `<div class="lsub">Trees</div>` + ldNums([["Spacing", ldNum("ent.sp", e.sp ?? 8, 0.5, 2, "Spacing, m")], ["Height", ldNum("ent.h", e.h ?? 9, 0.5, 2, "Height, m")], ["Crown", ldNum("ent.d", e.d ?? 6, 0.5, 1, "Crown width, m")]]);
  if (it.kind === "plaza") { h.push(ldTreeSec(it, dis)); h.push(ldTerSec(it, dis)); }
  else if (act === "tersReset") { delete it.terEd; }
  else if (act === "pgridReset") { delete it.pgrid; }
  else if (act === "islReset") { delete it.islEd; }   // back to the entrances found by themselves
  else if (act === "doors" || act === "ters" || act === "pgrid" || act === "isl") {                    // entrance / terrace / tree grid editing in the plan
function ldExpose() { if (location.hostname === "localhost" || location.hostname === "127.0.0.1") window.__ld = { ldKeepOff, ldPgrid, ldCommit, ldIslSet, ldIslAdd, ldPlayModel, ldBushModel, ldTerSet, ldTerAdd, ldTerShape, ldFaceAt, ldAdd, lists: ldLists, ldCoverOf, ldPvPlan, ldItemCentre, ldPartCentre, ldPartNames, ldFillet, ldVegStyle, get part() { return ldPv.part; }, get ground() { return ldGround; }, get planAlive() { return ldPlanAlive; }, get planAck() { return ldPlanAck; }, get land() { return land; }, get open() { return ldOpen; }, get scene() { return ldScene; }, get bld() { return ldBld; }, get cores() { return ldCoreList; }, get coreInfo() { return ldCoreInfo; }, get edits() { return ldEdits; }, ldDrawn, ldPv, ldPvS, ldEd, ldUndo, ldHandles, ldBuilder, ldPlan, ldMeshes, ldTreeModel, ldPersonModel, ldBikeModel, ldCarModel }; }   // tests
