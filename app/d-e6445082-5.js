  if (!PLAN_VIEW) import("/debug/probe.js?" + Date.now()).then(m => m.default?.({ Forma, send, fnReport, loadFunctions, loadGroups, triOf, get state() { return state; }, get groups() { return groups; }, get selPaths() { return selPaths; }, get layerState() { return layerState; }, perf }))
if (!PLAN_VIEW) gisInit().catch(e => console.warn("gis init", e));
