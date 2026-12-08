// ---------- vegetation: trees, or areas and lines? ----------
// Forma does not say which is which, so it is read from the shape: a line has a line footprint,
// an area is flat or large, a tree is a small solid. The answer is remembered per project.
const treeCache = new Map();                       // path -> true (tree) / false (area or line)
let vegSorted = false;
const TREE_KEY = "pupa-forma-trees-v2:" + Forma.getProjectId();
// ---------- finding vegetation ----------
// Forma tags some vegetation as "vegetation"; tree areas and tree lines, especially in base layers, can carry
// another category or none. So the whole element tree is read (one request) and checked by category and name.
let treeInfo = null, vegReportWanted = false;
// the root element as just read with the tree, for the versions: not asked twice. Only used straight after that
// read, in the same redraw: never an older one, or a change made since would be missed.
let rootSeen = null;
async function readTree() {
  try {
    const { element, elements } = await ask(Forma.elements.getByPath({ path: "root", recursive: true }), 30000);
    rootSeen = { el: element, at: performance.now() };
    const m = new Map();
    const walk = (el, p, d) => {
      if (!el || d > 12) return;
      m.set(p, { cat: String(el.properties?.category || ""), name: String(el.properties?.name || el.name || ""),
                 reps: Object.keys(el.representations || {}), kids: (el.children || []).length });
      for (const c of el.children || []) walk(elements?.[c.urn], p + "/" + c.key, d + 1);
    };
    walk(element, "root", 0);
    return m.size > 1 ? m : null;
  } catch (e) { console.warn("element tree", e); return null; }
}
const VEG_CAT = /veg|tree|forest|wood|plant|green|hedge|shrub|bush|garden|park(?!ing)/i;
const VEG_NAME = /tree|forest|wood|hedge|shrub|bush|vegetation|medži|medzi|mišk|misk|želd|zeld|krūm|krum|gyvatvor/i;
function vegetationPaths(tagged, tree, buildings) {
  const set = new Set(tagged);
  if (tree) for (const [p, x] of tree) {
    if (p === "root" || /^building$/i.test(x.cat)) continue;
    if (VEG_CAT.test(x.cat) || (!x.cat && VEG_NAME.test(x.name)) || (x.cat && !/building/i.test(x.cat) && VEG_NAME.test(x.name))) set.add(p);
  }
  for (const p of Object.keys(vegMarks)) if (!tree || tree.has(p)) set.add(p);     // marked by hand
  // never a layer or folder (no geometry of its own), never anything that holds buildings
  const holdsBuilding = new Set();
  for (const b of buildings) for (let i = b.lastIndexOf("/"); i > 0; i = b.lastIndexOf("/", i - 1)) holdsBuilding.add(b.slice(0, i));
  const bset = new Set(buildings);
  return [...set].filter(p => !holdsBuilding.has(p) && !bset.has(p) && !(tree && tree.has(p) && !tree.get(p).reps.length && tree.get(p).kids > 0 && !vegMarks[p])).sort();
}

const vegKids = new Map();                         // vegetation item -> itself and the trees inside it
let vegGroupsWithKids = new Set();
const VEG_MARK_KEY = "pupa-forma-vegmarks-v1:" + Forma.getProjectId();
let vegMarks = {};                                 // your own sorting: path -> "tree" / "area"
try { vegMarks = JSON.parse(localStorage.getItem(VEG_MARK_KEY) || "{}") || {}; } catch {}
const vegIsTree = p => vegMarks[p] ? vegMarks[p] === "tree" : treeCache.get(p) !== false;
function setVegGroups() {
  const known = vegSorted;
  groups.veg = known ? groups.vegAll.filter(vegIsTree) : groups.vegAll.slice();
  groups.vegOther = known ? groups.vegAll.filter(p => !vegIsTree(p)) : [];
  groupsAll.veg = groups.veg.flatMap(p => vegKids.get(p) || [p]);
  $("veg_count").textContent = `${groups.vegAll.length}`;
  const m = Object.keys(vegMarks).length;
  if ($("veg_markSub")) $("veg_markSub").textContent = m ? `${m} item${m > 1 ? "s" : ""} sorted by you` : "Select items in Forma, then mark them";
}
async function isTree(path) {
  if (vegGroupsWithKids.has(path)) return false;                   // has trees inside: tree area or tree line
  try {
    const tri = await triOf(path);                               // shared with drawing: read once
    if (!tri || tri.length < 9) return true;
    const b = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
    for (let i = 0; i + 2 < tri.length; i += 3) for (let k = 0; k < 3; k++) { if (tri[i + k] < b[k]) b[k] = tri[i + k]; if (tri[i + k] > b[k + 3]) b[k + 3] = tri[i + k]; }
    const dx = b[3] - b[0], dy = b[4] - b[1], dz = b[5] - b[2], big = Math.max(dx, dy), small = Math.min(dx, dy);
    if (dz < 0.5) return false;                                    // flat: ground cover / area
    if (big > 30) return false;                                    // forest or large planted area
    if (big > 10 && small < big / 4) return false;                 // long and thin: hedge or tree line
    if (big > 6) {                                                 // wide for one tree: ask how it was drawn
      const fp = await ask(Forma.geometry.getFootprint({ path })).catch(() => null);
      if (fp?.type === "LineString") return false;
      if (fp?.type === "Polygon" && fp.coordinates?.[0]?.length > 2 && ringArea(fp.coordinates[0]) > 120) return false;   // an area, not a crown
    }
  } catch (e) { console.warn("vegetation check failed", path, e); }
  return true;
}
async function sortVegetation() {
  if (vegSorted) return;
  let memo = {};
  try { memo = JSON.parse(localStorage.getItem(TREE_KEY) || "{}") || {}; } catch {}
  const byTop = new Map();
  for (const p of groups.vegAll) { const k = rootKey(p); (byTop.get(k) || byTop.set(k, []).get(k)).push(p); }
  const todo = [], fresh = [];
  for (const [k, list] of byTop) {
    if (list.every(p => treeCache.has(p))) continue;
    const sig = sigs?.get(k), m = memo[k];
    if (sig && Array.isArray(m) && m[0] === hashStr(sig)) {           // checked in an earlier session, nothing changed since
      const other = new Set(m[1]);
      for (const p of list) treeCache.set(p, !other.has(p));
    } else { fresh.push(k); for (const p of list) if (!treeCache.has(p)) todo.push(p); }
  }
  let done = 0;
  await primeTris(todo);
  await pool(todo, TRI_POOL, async p => {
    treeCache.set(p, await isTree(p));
    if (++done % 100 === 0) status(`Checking vegetation ${done}/${todo.length}…`);
  });
  vegSorted = true;
  setVegGroups();
  delete geo.veg;
  if (fresh.length && sigs && byTop.size <= 20000) {
    const next = {};
    for (const [k, list] of byTop) {
      const sig = sigs.get(k);
      if (!sig) continue;
      next[k] = fresh.includes(k) || !memo[k] ? [hashStr(sig), list.filter(p => treeCache.get(p) === false)] : memo[k];
    }
    try { localStorage.setItem(TREE_KEY, JSON.stringify(next)); } catch {}
  }
}

// ---------- trees of tree areas and tree lines, without the ground shape ----------
// An area or line is hidden as a whole (its trees go with it), so its trees are drawn again as copies.
// Trees are the area's own child elements when Forma has them; otherwise the area's mesh without its flat ground part.
function withoutGround(tri) {
  let zmin = Infinity;
  for (let i = 2; i < tri.length; i += 3) if (tri[i] < zmin) zmin = tri[i];
  const out = [];
  for (let i = 0; i + 8 < tri.length; i += 9) {
    const ax = tri[i+3]-tri[i], ay = tri[i+4]-tri[i+1], az = tri[i+5]-tri[i+2];
    const bx = tri[i+6]-tri[i], by = tri[i+7]-tri[i+1], bz = tri[i+8]-tri[i+2];
    const nx = ay*bz - az*by, ny = az*bx - ax*bz, nz = ax*by - ay*bx, len = Math.hypot(nx, ny, nz);
    if (!len) continue;
    const flat = Math.abs(nz / len) > 0.8;
    const low = tri[i+2] < zmin + 0.5 && tri[i+5] < zmin + 0.5 && tri[i+8] < zmin + 0.5;
    if (flat && (low || len / 2 > 25)) continue;                    // ground plate: flat and on the ground, or a large flat piece
    for (let k = 0; k < 9; k++) out.push(tri[i + k]);
  }
  return out.length ? new Float32Array(out) : null;
}
async function areaTrees() {
  const key = groups.vegOther.join("|");
  if (geo.vegArea?.key === key) return geo.vegArea;
  const items = [];
  let done = 0;
  await pool(groups.vegOther, 4, async p => {
    const kidsWithMesh = treeInfo ? [...treeInfo.keys()].filter(q => q.startsWith(p + "/") && treeInfo.get(q).reps.length && !treeInfo.get(q).kids) : [];
    if (kidsWithMesh.length) for (const q of kidsWithMesh) { const tr = await triOf(q); if (tr) items.push({ path: q, tri: tr }); }
    else { const tr = await triOf(p); const g = tr && withoutGround(tr); if (g) items.push({ path: p, tri: g }); }
    if (++done % 50 === 0) status(`Reading tree areas ${done}/${groups.vegOther.length}…`);
    await breathe();
  });
  items.sort((a, b) => a.path < b.path ? -1 : 1);
  return geo.vegArea = { key, items, id: ++partSeq };
}

// ---------- geometry of a layer, built only as far as it is needed ----------
const edgeCache = new Map();                       // element -> { tri, lines }   its own face edges
const outlineCache = {};                           // layer -> Map(group of touching elements -> { tol, tris, edges })
const boxCache = new WeakMap();                    // triangles -> bounding box
function boxOf(tri) {
  let b = boxCache.get(tri);
  if (b) return b;
  b = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  for (let i = 0; i + 2 < tri.length; i += 3) for (let k = 0; k < 3; k++) { if (tri[i + k] < b[k]) b[k] = tri[i + k]; if (tri[i + k] > b[k + 3]) b[k + 3] = tri[i + k]; }
  boxCache.set(tri, b);
  return b;
}
// elements that touch (or nearly touch) form a group; outlines are worked out per group,
// so after an edit only the group of the edited element is worked out again
function touchingGroups(tris, pad) {
  const n = tris.length, b = tris.map(boxOf), parent = b.map((_, i) => i);
  const order = parent.slice().sort((i, j) => b[i][0] - b[j][0]);
  const find = i => { while (parent[i] !== i) i = parent[i] = parent[parent[i]]; return i; };
  for (let a = 0; a < n; a++) {
    const i = order[a];
    for (let c = a + 1; c < n; c++) {
      const j = order[c];
      if (b[j][0] > b[i][3] + pad) break;
      if (b[j][1] <= b[i][4] + pad && b[i][1] <= b[j][4] + pad && b[j][2] <= b[i][5] + pad && b[i][2] <= b[j][5] + pad) parent[find(i)] = find(j);
    }
  }
  const out = new Map();
  for (let i = 0; i < n; i++) { const r = find(i); (out.get(r) || out.set(r, []).get(r)).push(i); }
  return [...out.values()];
}
async function geometryOf(key, need) {
  const g = geo[key] ||= { bars: {} };
  if (!(need.tris || need.faces || need.lines || need.outline)) return g;
  if (!g.tris) {
    const paths = drawList(key);
    let done = 0;
    await primeTris(paths);
    const list = await pool(paths, TRI_POOL, async p => {
      const t = await triOf(p);
      if (++done % 250 === 0) status(`Reading geometry ${done}/${paths.length}…`);
      return t;
    });
    g.paths = []; g.tris = [];
    list.forEach((t, i) => { if (t) { g.paths.push(paths[i]); g.tris.push(t); } });
  }
  if (need.faces && !g.faces) { g.faces = faceGeometry(g.tris); await breathe(); }
  // lines and outlines are kept in the browser too (filed by element version), so they are worked out once per model version
  if (need.lines && !g.lines) {
    const miss = [];
    for (let i = 0; i < g.tris.length; i++) { const e = edgeCache.get(g.paths[i]); if (!e || e.tri !== g.tris[i]) miss.push(i); }
    const keys = miss.map(i => { const ch = chOf(g.paths[i]); return ch && "L1:" + ch; });
    const kept = miss.length ? await memo.getMany(keys.filter(Boolean)) : null;
    for (let j = 0; j < miss.length; j++) {
      const i = miss[j], k = keys[j];
      let lines;
      if (k && kept.has(k)) lines = unpackEdges(kept.get(k));
      else { const pk = packEdges(mergeCollinear(featureEdges(g.tris[i]).lines)); lines = unpackEdges(pk); if (k) memo.put(k, pk); await breathe(); }   // as kept: the same picture either way
      edgeCache.set(g.paths[i], { tri: g.tris[i], lines });
    }
    const lines = [];
    for (let i = 0; i < g.tris.length; i++) for (const l of edgeCache.get(g.paths[i]).lines) lines.push(l);
    g.lines = lines; delete g.bars.lines;
  }
  const tol = state.tol.gap + "|" + state.tol.angle;
  if (need.outline && g.outlineTol !== tol) {
    const cache = outlineCache[key] || new Map(), used = new Map(), edges = [];
    const sets = touchingGroups(g.tris, 2 * state.tol.gap + 0.05);
    const todo = [];
    for (const set of sets) {
      set.sort((a, b) => g.paths[a] < g.paths[b] ? -1 : 1);
      const id = set.map(i => g.paths[i]).join("|"), tris = set.map(i => g.tris[i]);
      let e = cache.get(id);
      if (e && e.tol === tol && e.tris.length === tris.length && !e.tris.some((t, i) => t !== tris[i])) { used.set(id, e); continue; }
      const chs = set.map(i => chOf(g.paths[i]));
      todo.push({ id, tris, k: chs.every(Boolean) ? "O1:" + hash2(tol + "|" + chs.join("|")) : null });
    }
    const kept = todo.length ? await memo.getMany(todo.map(t => t.k).filter(Boolean)) : null;
    let n = 0, said = 0;
    for (const t of todo) {
      n++;
      let e;
      if (t.k && kept.has(t.k)) e = { tol, tris: t.tris, edges: unpackEdges(kept.get(t.k)) };
      else {
        if (performance.now() - said > 300) { status(`Finding outline edges ${n}/${todo.length}…`); said = performance.now(); }
        const pk = packEdges(mergeCollinear(await outlineEdges(t.tris, state.tol.gap, state.tol.angle, breathe)));
        e = { tol, tris: t.tris, edges: unpackEdges(pk) };
        if (t.k) memo.put(t.k, pk);
        await breathe();
      }
      used.set(t.id, e);
    }
    for (const e of used.values()) for (const l of e.edges) edges.push(l);
    outlineCache[key] = used;
    g.outline = edges; g.outlineTol = tol; delete g.bars.outline;
  }
  return g;
}

// each edge becomes a square bar of the given width
function barsFromEdges(edges, width) {
  const pos = new Float32Array(edges.length * 72), nor = new Float32Array(edges.length * 72), h = width / 2;
  const SIDES = [[1, 1, -1, 1], [-1, 1, -1, -1], [-1, -1, 1, -1], [1, -1, 1, 1]];
  let o = 0;
  for (const [a, b] of edges) {
    let tx = b[0]-a[0], ty = b[1]-a[1], tz = b[2]-a[2];
    const L = Math.hypot(tx, ty, tz);
    if (L < 1e-4) continue;
    tx /= L; ty /= L; tz /= L;
    let ux, uy, uz;                                              // u = t × (up, or x for vertical edges)
    if (Math.abs(tz) < 0.9) { ux = ty; uy = -tx; uz = 0; } else { ux = 0; uy = tz; uz = -ty; }
    const ul = Math.hypot(ux, uy, uz); ux /= ul; uy /= ul; uz /= ul;
    const wx = ty*uz - tz*uy, wy = tz*ux - tx*uz, wz = tx*uy - ty*ux;
    const s0x = a[0] - tx*h, s0y = a[1] - ty*h, s0z = a[2] - tz*h;   // extend ends so corners close
    const s1x = b[0] + tx*h, s1y = b[1] + ty*h, s1z = b[2] + tz*h;
    for (const [u1, w1, u2, w2] of SIDES) {
      const ax = (u1*ux + w1*wx) * h, ay = (u1*uy + w1*wy) * h, az = (u1*uz + w1*wz) * h;
      const bx = (u2*ux + w2*wx) * h, by = (u2*uy + w2*wy) * h, bz = (u2*uz + w2*wz) * h;
      let nx = (u1 + u2) / 2 * ux + (w1 + w2) / 2 * wx, ny = (u1 + u2) / 2 * uy + (w1 + w2) / 2 * wy, nz = (u1 + u2) / 2 * uz + (w1 + w2) / 2 * wz;
      const nl = Math.hypot(nx, ny, nz) || 1; nx /= nl; ny /= nl; nz /= nl;
      // p1 = s0 + a, p2 = s0 + b, p3 = s1 + b, p4 = s1 + a   ->   p1 p2 p3, p1 p3 p4
      pos[o] = s0x+ax; pos[o+1] = s0y+ay; pos[o+2] = s0z+az;   pos[o+3] = s0x+bx; pos[o+4] = s0y+by; pos[o+5] = s0z+bz;
      pos[o+6] = s1x+bx; pos[o+7] = s1y+by; pos[o+8] = s1z+bz; pos[o+9] = s0x+ax; pos[o+10] = s0y+ay; pos[o+11] = s0z+az;
      pos[o+12] = s1x+bx; pos[o+13] = s1y+by; pos[o+14] = s1z+bz; pos[o+15] = s1x+ax; pos[o+16] = s1y+ay; pos[o+17] = s1z+az;
      for (let k = 0; k < 18; k += 3) { nor[o+k] = nx; nor[o+k+1] = ny; nor[o+k+2] = nz; }
      o += 18;
    }
  }
  return o === pos.length ? { pos, nor } : { pos: pos.subarray(0, o), nor: nor.subarray(0, o) };
}

// which of Forma's own elements this panel has hidden; remembered, so a reloaded panel can show them again
const HIDDEN_KEY = "pupa-forma-hidden-v1:" + Forma.getProjectId();
function rememberHidden() {
  try { localStorage.setItem(HIDDEN_KEY, JSON.stringify([...new Set(Object.values(layerState).flatMap(l => l.hidden || []))])); } catch {}
}
// hide exactly these elements of a layer: shows the ones no longer wanted, hides the new ones
async function setHidden(key, paths, again) {
  const ls = layerState[key] ||= { hidden: [], meshIds: [], colored: [] };
  if (!paths.length && !ls.hidden.length) return;
  const want = new Set(paths), had = new Set(ls.hidden);
  const show = ls.hidden.filter(p => !want.has(p));
  const hide = again ? paths : paths.filter(p => !had.has(p));
  try { if (show.length) await Forma.render.unhideElementsBatch({ paths: show }); } catch (e) { console.warn("unhide failed", e); }
  if (hide.length) await Forma.render.hideElementsBatch({ paths: hide });
  ls.hidden = paths.slice();
  rememberHidden();
}

async function clearColours(key) {
  const ls = layerState[key] ||= { hidden: [], meshIds: [], colored: [] };
  if (ls.colored?.length) { try { await Forma.render.elementColors.clear({ paths: ls.colored }); } catch {} }
  ls.colored = [];
}

const cutHides = k => state.cut.on && state.g[k]?.visible && (k === "opt" || (k === "base" && state.cut.base));
const layerActive = k => cutHides(k) || state.on && (state.g[k].mode !== "original" || !!state.g[k].edgesOff || !state.g[k].visible || !!state.g[k].fnOn || (k === "veg" && !!state.g.veg.treesOnly));

// A layer is drawn in parts (faces, lines, outline, function colours). Each part remembers what it was made from,
// so a change redraws only the parts it touches: a new outline colour does not send the faces or the colours again.
let partSeq = 0;
async function applyLayer(key) {
  const s = state.g[key];
  const ls = layerState[key] ||= { hidden: [], meshIds: [], colored: [] };
  const mode = cutHides(key) ? "hidden" : !state.on ? "original" : !s.visible ? "hidden" : s.mode;   // cut: the cut draws these buildings itself
  const again = !!ls.changed; ls.changed = false;          // the model changed: Forma may have rebuilt these elements, so hide and colour them again
  // trees have to be told apart from areas and lines before they can be styled or the rest hidden
  if (key === "veg" && state.on && s.visible && (s.treesOnly || s.mode !== "original")) await sortVegetation();
  // Forma's own elements of this layer that must be hidden: `own` = the styled elements themselves
  const hide = own => {
    if (key !== "veg") return own ? drawList(key) : [];
    const other = state.on && (s.treesOnly || !s.visible) ? groups.vegOther : [];
    return own ? groups.veg.concat(other) : other;
  };
  const parts = ls.parts ||= {};                           // drawn now: part -> { sig, ids }
  const want = {};                                         // wanted:    part -> { sig, draw }
  const mesh = async (ids, pos, nor, col, alpha = 255, shade = null) => { for (const c of toChunks(pos, nor, col, 600000, alpha, shade)) ids.push(await sendMesh(c)); };
  const sync = async () => {                               // remove parts that changed or are not wanted any more, draw the missing ones
    for (const name of Object.keys(parts)) {
      if (want[name] && want[name].sig === parts[name].sig) continue;
      for (const id of parts[name].ids) { try { await Forma.render.remove({ id }); } catch {} }
      delete parts[name];
    }
    try {
      for (const name of Object.keys(want)) {
        if (parts[name]) continue;
        const part = parts[name] = { sig: want[name].sig, ids: [] };
        try { await want[name].draw(part.ids); } catch (e) { part.sig = null; throw e; }   // half drawn: redo it next time
      }
    } finally { ls.meshIds = Object.values(parts).flatMap(p => p.ids); }
  };
  // Forma's own elements recoloured; nothing is sent when the colours are the same as before
  const setColours = async (sig, build) => {
    if (sig && sig === ls.colSig && !again) return;
    await clearColours(key); ls.colSig = null;
    if (!sig) return;
    const map = build();
    await Forma.render.elementColors.set({ pathsToColor: map });
    ls.colored = [...map.keys()]; ls.colSig = sig;
  };
  const wantFunctions = async () => {
    if (!state.on || !s.fnOn || mode === "hidden" || !s.fnItems) return;
    const enabled = {};
    for (const [id, it] of Object.entries(s.fnItems)) if (it.on) enabled[id] = it.col;
    if (!Object.keys(enabled).length) return;
    const d = await loadFunctions(key);
    d.id ||= ++partSeq;
    want.fn = { sig: JSON.stringify(enabled) + "|" + d.id, draw: async ids => {
      for (const [col, pos] of Object.entries(functionGeometry(d.spaces.concat(d.wholes || []), enabled))) { const { pos: p, nor } = faceGeometry([pos]); await mesh(ids, p, nor, col); }
    } };
  };
  const wantAreaTrees = async () => {
    if (key !== "veg" || !state.on || !s.visible || !s.treesOnly || !groups.vegOther.length) return;
    const A = await areaTrees();
    if (!A.items.length) return;
    const cols = colsOf(s), random = mode === "random", alpha = Math.round(255 * (s.opacity ?? 1)), ao = 0;
    want.areaTrees = { sig: [random, random ? cols.join() + s.seed : s.faceCol, alpha, ao, A.id].join("|"), draw: async ids => {
      const byCol = {};
      for (const it of A.items) (byCol[random ? cols[hashStr(it.path + "#" + s.seed) % cols.length] : s.faceCol] ||= []).push(it.tri);
      for (const [col, list] of Object.entries(byCol)) {
        const fg = ao ? faceGeometryShaded(list, ao) : faceGeometry(list);
        await mesh(ids, fg.pos, fg.nor, col, alpha, fg.shade); await breathe();
      }
    } };
  };
  await wantAreaTrees();
  // Forma's look without its lines: Forma cannot switch its own edges off, so the buildings are drawn as plain copies
  if (mode === "original" && key !== "veg" && s.edgesOff && groups[key].length) {
    const g = await geometryOf(key, { faces: true }), col = s.formaCol || "#ffffff";
    g.id ||= ++partSeq;
    want.faces = { sig: ["plain", col, g.id].join("|"), draw: ids => mesh(ids, g.faces.pos, g.faces.nor, col) };
    await setColours(null); await wantFunctions(); await sync(); await setHidden(key, hide(true), again); return;
  }
  if (mode === "original") { await setColours(null); await wantFunctions(); await sync(); await setHidden(key, hide(false), again); return; }
  if (mode === "hidden" || !drawList(key).length) { await sync(); await setColours(null); await setHidden(key, hide(mode === "hidden"), again); return; }
  const cols = colsOf(s);
  const colourOf = p => mode === "random" ? cols[hashStr(p + "#" + s.seed) % cols.length] : s.faceCol;
  // clickable: keep Forma's own buildings (so they can be selected) and recolour them; Forma's thin lines stay
  const recolour = state.selectable && (mode === "random" || s.faces) && !(key === "veg" && (s.opacity ?? 1) < 1);
  const ao = 0;                                                  // soft shadows are a separate layer, on buildings only
  const g = await geometryOf(key, { tris: !recolour && (mode === "random" || ao > 0), faces: !recolour && mode !== "random" && s.faces && !ao, lines: s.lines, outline: s.outline });
  g.id ||= ++partSeq;
  for (const k of ["lines", "outline"]) {
    if (!s[k] || !g[k]) continue;
    const w = Math.max(0.01, s[k + "W"]), col = s[k + "Col"];
    want[k] = { sig: [w, col, g.id, k === "outline" ? g.outlineTol : ""].join("|"), draw: async ids => {
      if (!g.bars[k] || g.bars[k].w !== w) { g.bars[k] = { w, ...barsFromEdges(g[k], w) }; await breathe(); }
      await mesh(ids, g.bars[k].pos, g.bars[k].nor, col);
    } };
  }
  await wantFunctions();
  if (recolour) {
    await setColours([mode, s.faceCol, cols.join(), s.seed, g.id].join("|"), () => {
      const map = new Map();
      for (const top of drawList(key)) { const c = colourOf(top); for (const p of (key === "veg" ? vegKids : kids).get(top) || [top]) map.set(p, c); }
      return map;
    });
    await setHidden(key, hide(false), again);
    await sync();
    return;
  }
  await setColours(null);
  const alpha = Math.round(255 * (s.opacity ?? 1));
  if (mode === "random") {
    // one colour per building, picked from the palette by the building's path, so it stays the same until shuffled
    want.faces = { sig: ["random", cols.join(), s.seed, alpha, ao, g.id].join("|"), draw: async ids => {
      const byCol = {};
      g.paths.forEach((p, i) => (byCol[colourOf(p)] ||= []).push(g.tris[i]));
      for (const [col, list] of Object.entries(byCol)) {
        const fg = ao ? faceGeometryShaded(list, ao) : faceGeometry(list);
        await mesh(ids, fg.pos, fg.nor, col, alpha, fg.shade); await breathe();
      }
    } };
  } else if (s.faces) want.faces = { sig: ["faces", s.faceCol, alpha, ao, g.id].join("|"), draw: async ids => {
    if (!ao) return mesh(ids, g.faces.pos, g.faces.nor, s.faceCol, alpha);
    if (!g.shaded || g.shaded.k !== ao) { g.shaded = { k: ao, ...faceGeometryShaded(g.tris, ao) }; await breathe(); }
    await mesh(ids, g.shaded.pos, g.shaded.nor, s.faceCol, alpha, g.shaded.shade);
  } };
  await sync();
  await setHidden(key, hide(true), again);   // hide originals after the copy is drawn, so nothing flickers
}

