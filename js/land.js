/* Groundwork: the garden as a map (sandbox, stage 1). Your territory drawn as one Township-style land at a fixed
   three-quarter angle: real streets (OpenStreetMap, through Overpass) as stone paths, areas as raised lawns with a
   soil edge, soft fog over everything not yet uncovered, trees on the lawns, and every contact as their potted
   plant at their real spot. Pan with a finger, pinch to zoom; it never rotates. Design: docs/GARDEN-MAP.md
   (project claude/garden-map.md). Shown in My garden on the sandbox only (RV.config.sandbox). */
(function (root) {
  'use strict';
  const RV = (root.RV = root.RV || {});

  // ---------- geometry (pure; tested in tests/land.test.js) ----------
  const SQ = Math.SQRT1_2;
  const S_PX = 1.35; // world pixels per metre at zoom 1
  // A local flat frame around an origin: metres east (x) and south (y).
  function frame(lat0, lng0) { return { lat0, lng0, kx: 111320 * Math.cos(lat0 * Math.PI / 180), ky: 110540 }; }
  const toM = (f, lat, lng) => [(lng - f.lng0) * f.kx, (f.lat0 - lat) * f.ky];
  // Metres to the fixed three-quarter view: north points up and to the right, like a city-builder game.
  const isoOf = (x, y) => [S_PX * (x - y) * SQ, S_PX * (x + y) * SQ * 0.5];
  function circle(cx, cy, r, n) { const out = []; for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2; out.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]); } return out; }
  function inRing(x, y, ring) {
    let ins = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const xi = ring[i][0], yi = ring[i][1], xj = ring[j][0], yj = ring[j][1];
      if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) ins = !ins;
    }
    return ins;
  }
  function segDist(px, py, ax, ay, bx, by) {
    const dx = bx - ax, dy = by - ay, l = dx * dx + dy * dy;
    const t = l ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l)) : 0;
    return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
  }
  // Seeded random numbers, so the same land grows the same trees every time.
  function rng(seed) { let s = 0; for (const c of String(seed)) s = (s * 31 + c.charCodeAt(0)) >>> 0; s = s || 1; return () => { s ^= s << 13; s >>>= 0; s ^= s >> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; }; }

  // The uncovered land: each area's drawn shape, and for contacts outside every shape a round clearing around them.
  // shapes: settings.areaShapes; pts: [{ id, lat, lng, area }]. Returns { f, regions: [{ name, ring (metres) }] }.
  const CLEAR_R = 75;
  function regionsOf(shapes, pts) {
    const all = [];
    (shapes || []).forEach((s) => s.pts.forEach((p) => all.push([p[1], p[0]])));
    pts.forEach((p) => all.push([p.lat, p.lng]));
    if (!all.length) return null;
    const lat0 = all.reduce((a, p) => a + p[0], 0) / all.length, lng0 = all.reduce((a, p) => a + p[1], 0) / all.length;
    const f = frame(lat0, lng0);
    const regions = [];
    (shapes || []).forEach((s) => regions.push({ name: s.area, shaped: true, ring: s.pts.map((p) => toM(f, p[1], p[0])) }));
    pts.forEach((p) => {
      const m = toM(f, p.lat, p.lng);
      if (regions.some((r) => r.shaped && inRing(m[0], m[1], r.ring))) return;
      regions.push({ name: p.area || '', shaped: false, ring: circle(m[0], m[1], CLEAR_R, 20) });
    });
    return { f, regions };
  }
  function bboxOf(rings) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    rings.forEach((r) => r.forEach((p) => { x0 = Math.min(x0, p[0]); y0 = Math.min(y0, p[1]); x1 = Math.max(x1, p[0]); y1 = Math.max(y1, p[1]); }));
    return { x0, y0, x1, y1 };
  }
  const inLand = (regions, x, y) => regions.some((r) => inRing(x, y, r.ring));

  // ---------- streets, parks and water from OpenStreetMap (cached on the phone) ----------
  const LS = 'rvapp.landMap';
  const MONTH = 30 * 24 * 3600 * 1000;
  const OVERPASS = 'https://overpass-api.de/api/interpreter';
  function geoBox(f, b, pad) {
    const lat = (y) => f.lat0 - y / f.ky, lng = (x) => f.lng0 + x / f.kx;
    return [lat(b.y1 + pad), lng(b.x0 - pad), lat(b.y0 - pad), lng(b.x1 + pad)].map((v) => Math.round(v * 2000) / 2000);
  }
  function cached(box) {
    try { const c = JSON.parse(root.localStorage.getItem(LS) || 'null'); if (c && c.box.join() === box.join() && Date.now() - c.at < MONTH) return c.data; } catch (e) { /* ignore */ }
    return null;
  }
  // The streets from the same vector tiles the Interested map draws (OpenFreeMap), read by an unseen MapLibre map
  // sized so the land fits at street zoom. box: [south, west, north, east].
  async function fromTiles(box) {
    if (!RV.gmap || !RV.gmap.loadLib) throw new Error('no map');
    const lib = await RV.gmap.loadLib(), style = await RV.gmap.baseStyle();
    const [s, w, n, e] = box;
    const my = (lat) => { const r = lat * Math.PI / 180; return (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2; };
    let z = 14.2, W, H;
    for (;;) { const ws = 512 * Math.pow(2, z); W = Math.ceil((e - w) / 360 * ws); H = Math.ceil((my(s) - my(n)) * ws); if (Math.max(W, H) <= 1800 || z <= 12.2) break; z -= 0.5; }
    W = Math.max(64, Math.min(1800, W)); H = Math.max(64, Math.min(1800, H));
    const div = document.createElement('div');
    div.style.cssText = 'position:fixed;left:-20000px;top:0;width:' + W + 'px;height:' + H + 'px;pointer-events:none';
    document.body.appendChild(div);
    let map = null;
    try {
      map = new lib.Map({ container: div, style, interactive: false, attributionControl: false, center: [(w + e) / 2, (s + n) / 2], zoom: z, fadeDuration: 0 });
      await new Promise((res, rej) => { const t = setTimeout(() => rej(new Error('slow')), 40000); map.once('idle', () => { clearTimeout(t); res(); }); map.on('error', (ev) => { if (ev && ev.error && /tile|style|fetch/i.test(String(ev.error.message))) { clearTimeout(t); rej(ev.error); } }); });
      const src = Object.keys(map.getStyle().sources).find((k) => map.getSource(k).type === 'vector');
      const q = (layer) => { try { return map.querySourceFeatures(src, { sourceLayer: layer }); } catch (err) { return []; } };
      const lines = (g) => (g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' ? g.coordinates : []);
      const outers = (g) => (g.type === 'Polygon' ? [g.coordinates[0]] : g.type === 'MultiPolygon' ? g.coordinates.map((pp) => pp[0]) : []);
      const ll = (cs) => cs.map((c) => [Math.round(c[1] * 1e6) / 1e6, Math.round(c[0] * 1e6) / 1e6]);
      const out = [];
      const ROADS = /^(motorway|trunk|primary|secondary|tertiary|minor|residential|unclassified|living_street|street)$/;
      q('transportation').forEach((f) => {
        const p = f.properties || {};
        if (!ROADS.test(p.class || '') || p.brunnel === 'tunnel') return;
        lines(f.geometry).forEach((cs) => out.push({ k: 'road', w: /^(motorway|trunk|primary|secondary)$/.test(p.class) ? 2 : 1, g: ll(cs) }));
      });
      q('park').forEach((f) => outers(f.geometry).forEach((cs) => out.push({ k: 'park', w: 1, g: ll(cs) })));
      q('water').forEach((f) => outers(f.geometry).forEach((cs) => out.push({ k: 'water', w: 1, g: ll(cs) })));
      q('waterway').forEach((f) => { if (/^(river|canal|stream)$/.test((f.properties || {}).class || '')) lines(f.geometry).forEach((cs) => out.push({ k: 'river', w: 1, g: ll(cs) })); });
      if (!out.some((x) => x.k === 'road')) throw new Error('no streets in the tiles');
      return out;
    } finally { try { if (map) map.remove(); } catch (err) { /* ignore */ } div.remove(); }
  }
  const SERVERS = [OVERPASS, 'https://overpass.kumi.systems/api/interpreter', 'https://overpass.private.coffee/api/interpreter'];
  // polys: the land's rings as [[lat, lng], ...]; only what lies inside them is asked for (a whole box can be too big)
  async function loadMap(box, polys) {
    const hit = cached(box);
    if (hit) return hit;
    if (root.__RV_LAND_MAP) return root.__RV_LAND_MAP; // tests
    let tileWhy = '';
    try {
      const data = await fromTiles(box);
      try { root.localStorage.setItem(LS, JSON.stringify({ box, at: Date.now(), data })); } catch (e) { /* full: draw anyway */ }
      return data;
    } catch (e) { tileWhy = String((e && e.message) || e).slice(0, 40); }
    const parts = [];
    polys.forEach((ring) => {
      const pf = '(poly:"' + ring.map((p) => p[0].toFixed(5) + ' ' + p[1].toFixed(5)).join(' ') + '")';
      parts.push('way["highway"~"^(primary|secondary|tertiary|residential|unclassified|living_street|primary_link|secondary_link|tertiary_link)$"]' + pf + ';',
        'way["leisure"~"^(park|playground|pitch)$"]' + pf + ';', 'way["natural"="water"]' + pf + ';', 'way["waterway"~"^(river|canal|stream)$"]' + pf + ';');
    });
    const q = '[out:json][timeout:90];(' + parts.join('') + ');out geom;';
    let j = null, why = '';
    for (const url of SERVERS) {
      try {
        const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'data=' + encodeURIComponent(q) });
        if (r.ok) { j = await r.json(); break; }
        why = 'server ' + r.status;
      } catch (e) { why = root.navigator && root.navigator.onLine === false ? 'offline' : 'no answer'; }
    }
    if (!j) { const e = new Error('Streets unavailable'); e.why = 'map: ' + tileWhy + '; osm: ' + why; throw e; }
    // keep only what the drawing needs
    const data = (j.elements || []).filter((e) => e.type === 'way' && e.geometry).map((e) => {
      const t = e.tags || {};
      const kind = t.highway ? 'road' : t.waterway ? 'river' : t.natural === 'water' ? 'water' : 'park';
      return { k: kind, w: t.highway === 'primary' || t.highway === 'secondary' ? 2 : 1, g: e.geometry.map((p) => [Math.round(p.lat * 1e6) / 1e6, Math.round(p.lon * 1e6) / 1e6]) };
    });
    try { root.localStorage.setItem(LS, JSON.stringify({ box, at: Date.now(), data })); } catch (e) { /* full: draw anyway */ }
    return data;
  }

  // ---------- drawing ----------
  const NS = 'http://www.w3.org/2000/svg';
  const pts = (arr) => arr.map((p) => p[0].toFixed(1) + ',' + p[1].toFixed(1)).join(' ');
  const LAWN = ['#A8D16C', '#ADD47C', '#B4D66E', '#A4CC70', '#B0D477', '#A9CF66'];
  function treeSvg(x, y, k, v) {
    const g = v < 0.33 ? ['#4F8A3C', '#5E9A45', '#447A35', '#68A548', '#8CC266'] : v < 0.66 ? ['#5B8F42', '#6AA24C', '#4E8239', '#78AF57', '#97C672'] : ['#4A7F3F', '#588F47', '#3F7136', '#66A050', '#88BD69'];
    return '<g transform="translate(' + x.toFixed(1) + ',' + y.toFixed(1) + ') scale(' + k.toFixed(2) + ')">' +
      '<ellipse cx="16" cy="3" rx="20" ry="6" fill="#2E3B1F" opacity=".16"/><rect x="-2" y="-10" width="4" height="12" rx="1.5" fill="#7C5B43"/>' +
      '<circle cx="0" cy="-20" r="12" fill="' + g[0] + '"/><circle cx="-7" cy="-14" r="8" fill="' + g[1] + '"/><circle cx="6" cy="-15" r="8" fill="' + g[2] + '"/>' +
      '<circle cx="-2" cy="-25" r="8" fill="' + g[3] + '"/><circle cx="-5" cy="-27" r="3.5" fill="' + g[4] + '"/></g>';
  }
  function bushSvg(x, y, k, flower) {
    return '<g transform="translate(' + x.toFixed(1) + ',' + y.toFixed(1) + ') scale(' + k.toFixed(2) + ')"><ellipse cx="2" cy="2" rx="10" ry="3.5" fill="#2E3B1F" opacity=".15"/>' +
      '<circle cx="-4" cy="-3" r="5" fill="#5E9A45"/><circle cx="4" cy="-3" r="5" fill="#4F8A3C"/><circle cx="0" cy="-6" r="5" fill="#68A548"/>' +
      (flower ? '<circle cx="-2" cy="-8" r="1.6" fill="' + flower + '"/><circle cx="3" cy="-5" r="1.6" fill="#FFFDF9"/>' : '') + '</g>';
  }

  // Build the land. data: { regions, f, plants: [{ x, it, st, m: [x,y] metres }], map: overpass data or null }.
  // Returns { svg (markup), W, H, ox, oy, at(mx,my) -> world px }.
  function scene(L, mapData, seed) {
    const rings = L.regions.map((r) => r.ring);
    const b = bboxOf(rings);
    const corners = [[b.x0, b.y0], [b.x1, b.y0], [b.x0, b.y1], [b.x1, b.y1]].map((p) => isoOf(p[0], p[1]));
    const PAD = 260;
    const minX = Math.min(...corners.map((c) => c[0])) - PAD, maxX = Math.max(...corners.map((c) => c[0])) + PAD;
    const minY = Math.min(...corners.map((c) => c[1])) - PAD, maxY = Math.max(...corners.map((c) => c[1])) + PAD;
    const W = Math.ceil(maxX - minX), H = Math.ceil(maxY - minY);
    const at = (mx, my) => { const p = isoOf(mx, my); return [p[0] - minX, p[1] - minY]; };
    const pr = (ring) => ring.map((p) => at(p[0], p[1]));
    const SOIL = 22;
    const o = [];
    o.push('<defs>' +
      // flagstones laid in the view's angle: four big stones a tile, sand between
      '<pattern id="lstone" patternUnits="userSpaceOnUse" width="14" height="14" patternTransform="matrix(' + (S_PX * SQ) + ',' + (S_PX * SQ * 0.5) + ',' + (-S_PX * SQ) + ',' + (S_PX * SQ * 0.5) + ',0,0)">' +
      '<rect width="14" height="14" fill="#DCCFB0"/><rect x=".6" y=".6" width="6.1" height="6.1" rx="1.6" fill="#EEE4CE"/><rect x="7.3" y=".6" width="6.1" height="6.1" rx="1.6" fill="#E6DBC2"/>' +
      '<rect x=".6" y="7.3" width="6.1" height="6.1" rx="1.6" fill="#E9DFC6"/><rect x="7.3" y="7.3" width="6.1" height="6.1" rx="1.6" fill="#EEE4CE"/></pattern>' +
      // mown stripes
      '<pattern id="lmow" patternUnits="userSpaceOnUse" width="16" height="16" patternTransform="matrix(' + (S_PX * SQ) + ',' + (S_PX * SQ * 0.5) + ',' + (-S_PX * SQ) + ',' + (S_PX * SQ * 0.5) + ',0,0)">' +
      '<rect width="16" height="8" fill="#000" opacity=".035"/></pattern>' +
      '<filter id="lfog" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="18"/></filter>' +
      '<filter id="lwisp" x="-30%" y="-200%" width="160%" height="500%"><feGaussianBlur stdDeviation="7"/></filter>' +
      '<clipPath id="lland">' + L.regions.map((r) => '<polygon points="' + pts(pr(r.ring)) + '"/>').join('') + '</clipPath>' +
      '<mask id="lfogmask" maskUnits="userSpaceOnUse" x="0" y="0" width="' + W + '" height="' + H + '"><rect width="' + W + '" height="' + H + '" fill="#fff"/>' +
      '<g filter="url(#lfog)">' + L.regions.map((r) => '<polygon points="' + pts(pr(r.ring)) + '" fill="#000"/>').join('') + '</g></mask>' +
      '</defs>');
    o.push('<rect width="' + W + '" height="' + H + '" fill="#E3ECE8"/>');
    // the soil edge under every piece of land, then its grassy lip
    L.regions.forEach((r) => {
      const p = pr(r.ring);
      o.push('<polygon points="' + pts(p.map((q) => [q[0], q[1] + SOIL])) + '" fill="#8A6748"/>');
      o.push('<polygon points="' + pts(p.map((q) => [q[0], q[1] + 5])) + '" fill="#7FAE4E"/>');
    });
    L.regions.forEach((r, i) => {
      const p = pts(pr(r.ring));
      o.push('<polygon points="' + p + '" fill="' + LAWN[i % LAWN.length] + '"/><polygon points="' + p + '" fill="url(#lmow)"/>');
    });
    // parks, water and streets, kept to the land
    const land = ['<g clip-path="url(#lland)">'];
    const lines = (mapData || []).map((w) => ({ k: w.k, w: w.w, m: w.g.map((g) => toM(L.f, g[0], g[1])) }));
    lines.filter((w) => w.k === 'park').forEach((w) => land.push('<polygon points="' + pts(w.m.map((p) => at(p[0], p[1]))) + '" fill="#97C463" opacity=".75"/>'));
    lines.filter((w) => w.k === 'water').forEach((w) => { const p = pts(w.m.map((q) => at(q[0], q[1]))); land.push('<polygon points="' + p + '" fill="#C9B994"/><polygon points="' + p + '" fill="#7DB8C6" transform="translate(0,-2)"/>'); });
    lines.filter((w) => w.k === 'river').forEach((w) => { const p = pts(w.m.map((q) => at(q[0], q[1]))); land.push('<polyline points="' + p + '" fill="none" stroke="#C9B994" stroke-width="20" stroke-linejoin="round" stroke-linecap="round"/><polyline points="' + p + '" fill="none" stroke="#7DB8C6" stroke-width="15" stroke-linejoin="round" stroke-linecap="round"/>'); });
    const roads = lines.filter((w) => w.k === 'road');
    // a grassy step down from the lawn, then the stone
    roads.forEach((w) => { const p = pts(w.m.map((q) => at(q[0], q[1]))); land.push('<polyline points="' + p + '" fill="none" stroke="#6E9C43" stroke-width="' + (w.w > 1 ? 23 : 18) + '" stroke-linejoin="round" stroke-linecap="round" transform="translate(0,2.5)"/>'); });
    roads.forEach((w) => { const p = pts(w.m.map((q) => at(q[0], q[1]))); land.push('<polyline points="' + p + '" fill="none" stroke="#D2C4A4" stroke-width="' + (w.w > 1 ? 20 : 15) + '" stroke-linejoin="round" stroke-linecap="round"/>'); });
    roads.forEach((w) => { const p = pts(w.m.map((q) => at(q[0], q[1]))); land.push('<polyline points="' + p + '" fill="none" stroke="url(#lstone)" stroke-width="' + (w.w > 1 ? 18 : 13) + '" stroke-linejoin="round" stroke-linecap="round"/>'); });
    land.push('</g>');
    o.push(land.join(''));
    // trees and bushes on the lawns, away from streets, water and plants
    const segs = [];
    roads.concat(lines.filter((w) => w.k === 'river')).forEach((w) => { for (let i = 1; i < w.m.length; i++) segs.push([w.m[i - 1][0], w.m[i - 1][1], w.m[i][0], w.m[i][1]]); });
    const waters = lines.filter((w) => w.k === 'water').map((w) => w.m);
    const rand = rng(seed);
    const decor = [];
    const STEP = 21;
    for (let y = b.y0; y < b.y1; y += STEP) {
      for (let x = b.x0; x < b.x1; x += STEP) {
        const mx = x + (rand() - 0.5) * STEP * 0.8, my = y + (rand() - 0.5) * STEP * 0.8, roll = rand(), v = rand();
        if (roll > 0.085 || !inLand(L.regions, mx, my)) continue;
        if (waters.some((r) => inRing(mx, my, r))) continue;
        if (L.plants.some((p) => Math.hypot(p.m[0] - mx, p.m[1] - my) < 34)) continue;
        let near = false;
        for (const s of segs) { if (Math.abs(s[0] - mx) > 60 && Math.abs(s[2] - mx) > 60) continue; if (segDist(mx, my, s[0], s[1], s[2], s[3]) < 11) { near = true; break; } }
        if (near) continue;
        const [px, py] = at(mx, my);
        if (decor.length > 900) continue;
        decor.push([py, roll < 0.05 ? treeSvg(px, py, 0.95 + v * 0.45, v) : bushSvg(px, py, 1.1 + v * 0.3, v < 0.5 ? '#F0A3B0' : v < 0.8 ? '#F2CB3C' : null)]);
      }
    }
    // a stone pad for each plant (the plant itself is drawn above, so it can be tapped)
    L.plants.forEach((p) => { const [px, py] = at(p.m[0], p.m[1]); decor.push([py - 0.5, '<ellipse cx="' + px.toFixed(1) + '" cy="' + (py + 3).toFixed(1) + '" rx="27" ry="11" fill="#CDBF9F"/><ellipse cx="' + px.toFixed(1) + '" cy="' + (py + 2).toFixed(1) + '" rx="24" ry="9.5" fill="#EDE3CC"/>']); });
    decor.sort((a, c) => a[0] - c[0]).forEach((d) => o.push(d[1]));
    // fog over everything not uncovered, soft at the land's edge, with a few wisps drifting across
    o.push('<rect width="' + W + '" height="' + H + '" fill="#EAF0ED" mask="url(#lfogmask)"/>');
    L.regions.slice(0, 40).forEach((r) => {
      const p = pr(r.ring); const s = p[Math.floor(rand() * p.length)];
      o.push('<ellipse cx="' + s[0].toFixed(0) + '" cy="' + (s[1] + 12).toFixed(0) + '" rx="' + (70 + rand() * 60).toFixed(0) + '" ry="7" fill="#fff" opacity=".55" filter="url(#lwisp)"/>');
    });
    return { svg: '<svg xmlns="' + NS + '" width="' + W + '" height="' + H + '" viewBox="0 0 ' + W + ' ' + H + '" aria-hidden="true">' + o.join('') + '</svg>', W, H, at };
  }

  // ---------- the screen ----------
  let camMemo = null; // where you left the view, for this session
  const OFF = 'rvapp.landOff';
  const isOff = () => { try { return root.localStorage.getItem(OFF) === '1'; } catch (e) { return false; } };
  function setOff(v) { try { if (v) root.localStorage.setItem(OFF, '1'); else root.localStorage.removeItem(OFF); } catch (e) { /* ignore */ } }

  function screen() {
    const { h, icon } = RV.dom;
    const ST = RV.store, S = ST.S, G = RV.garden, GEO = RV.geo, UI = RV.ui, Lg = RV.logic, SC = RV.screens;
    const now = new Date();
    const live = ST.items().filter((i) => i.att.state !== 'closed').map((it) => ({ it, st: G.forItem(it, S.settings, now) })).filter((x) => x.st.form);
    const placed = live.map((x) => ({ x, p: GEO.pointOf(x.it.rv) })).filter((y) => y.p);
    const classicBtn = h('button', { class: 'land-classic', type: 'button', onclick: () => { setOff(true); root.dispatchEvent(new HashChangeEvent('hashchange')); } }, 'Classic garden');
    const base = { title: 'My garden', noRerender: true };
    const shapes = RV.areas ? (S.settings.areaShapes || []).filter((s) => s && s.area && Array.isArray(s.pts) && s.pts.length >= 3) : [];
    const L0 = regionsOf(shapes, placed.map((y) => ({ id: y.x.it.rv.id, lat: y.p.lat, lng: y.p.lng, area: y.x.it.rv.neighborhood || '' })));
    if (!L0) {
      return Object.assign(base, { el: h('div', { class: 'land-empty' }, h('p', null, 'Your garden map fills in as your contacts get a place on the map.'), h('p', { class: 'muted small' }, (live.length - placed.length) + ' contacts are waiting for their address to be looked up. Opening the Interested map looks them up.'), classicBtn) });
    }
    const plants = placed.map((y) => ({ x: y.x, m: toM(L0.f, y.p.lat, y.p.lng) }));
    const L = { f: L0.f, regions: L0.regions, plants };
    const vp = h('div', { class: 'land-vp', role: 'region', 'aria-label': 'Garden map' });
    const world = h('div', { class: 'land-world' });
    const msg = h('div', { class: 'land-msg', hidden: true });
    const card = h('div', { class: 'land-card', hidden: true });
    vp.append(world, msg, card);
    let sc = null, z = 1, tx = 0, ty = 0;
    const apply = () => { world.style.transform = 'translate(' + tx + 'px,' + ty + 'px) scale(' + z + ')'; camMemo = { z, tx, ty }; };
    function clamp() {
      if (!sc) return;
      const w = vp.clientWidth, hh = vp.clientHeight;
      // keep some of the land on screen: the world's padded edge may come in, but not past a third of the screen
      tx = Math.min(w / 3, Math.max(w * 2 / 3 - sc.W * z, tx));
      ty = Math.min(hh / 3, Math.max(hh * 2 / 3 - sc.H * z, ty));
    }
    function centreOn(px, py, zz) { z = zz || z; tx = vp.clientWidth / 2 - px * z; ty = vp.clientHeight * 0.45 - py * z; clamp(); apply(); }
    function fitAll() {
      const xs = plants.map((p) => sc.at(p.m[0], p.m[1])[0]), ys = plants.map((p) => sc.at(p.m[0], p.m[1])[1]);
      if (!xs.length) { centreOn(sc.W / 2, sc.H / 2, 1); return; }
      frameOn(plants, 1.1);
    }
    // a fresh open: close in on the area with the most plants (the home button shows everything)
    function frameOn(ps, zmax, zmin) {
      const xy = ps.map((p) => sc.at(p.m[0], p.m[1]));
      const x0 = Math.min(...xy.map((c) => c[0])), x1 = Math.max(...xy.map((c) => c[0])), y0 = Math.min(...xy.map((c) => c[1])), y1 = Math.max(...xy.map((c) => c[1]));
      const zz = Math.max(zmin || 0.35, Math.min(zmax, (vp.clientWidth - 90) / Math.max(1, x1 - x0), (vp.clientHeight - 300) / Math.max(1, y1 - y0)));
      centreOn((x0 + x1) / 2, (y0 + y1) / 2 - 30, zz);
    }
    // a fresh open: the plants of the area with the most of them, framed (the home button shows everyone)
    function openOnBusiest() {
      if (!plants.length) { centreOn(sc.W / 2, sc.H / 2, 1); return; }
      const by = {};
      plants.forEach((p) => { const k = p.x.it.rv.neighborhood || ''; (by[k] = by[k] || []).push(p); });
      const best = Object.keys(by).sort((a, b) => by[b].length - by[a].length)[0];
      frameOn(by[best], 1.2, 0.9);
    }
    // the plants, upright, above the land; their name stakes
    const firstN = {};
    plants.forEach((p) => { const f = (p.x.it.rv.name || '').trim().split(/\s+/)[0].toLowerCase(); firstN[f] = (firstN[f] || 0) + 1; });
    const stake = (n) => { const w = String(n || '').trim().split(/\s+/); const f = w[0] || ''; return firstN[f.toLowerCase()] > 1 && w[1] ? f + ' ' + w[1][0] + '.' : f; };
    let sel = null;
    function pick(el, p) {
      if (sel) sel.classList.remove('sel');
      sel = el; el.classList.add('sel');
      const rv = p.x.it.rv;
      card.replaceChildren(
        h('div', { class: 'gct' }, h('b', null, rv.name), h('span', null, [Lg.shownName(S.settings, rv.stage), String(rv.address || '').split(',')[0].trim()].filter(Boolean).join(' · '))),
        h('a', { class: 'btn sm', href: '#/rv/' + rv.id }, 'Open'),
        h('button', { class: 'btn primary sm', type: 'button', onclick: () => UI.openNav(UI.navTarget(rv)) }, 'Directions'));
      card.hidden = false;
    }
    function draw(mapData) {
      sc = scene(L, mapData, 'land' + L.regions.length);
      world.style.width = sc.W + 'px'; world.style.height = sc.H + 'px';
      world.innerHTML = sc.svg;
      const ps = plants.map((p) => ({ p, xy: sc.at(p.m[0], p.m[1]) })).sort((a, b) => a.xy[1] - b.xy[1]);
      ps.forEach(({ p, xy }) => {
        const wrap = h('button', { class: 'land-plant', type: 'button', 'aria-label': p.x.it.rv.name + ', ' + (p.x.st.word || Lg.shownName(S.settings, p.x.it.rv.stage)), style: { left: xy[0] + 'px', top: xy[1] + 'px' } });
        wrap.appendChild(SC.plantOf(p.x.st, 'md', { vid: p.x.it.rv.id }));
        const nm = stake(p.x.it.rv.name);
        if (nm) wrap.appendChild(h('span', { class: 'land-stake', 'aria-hidden': 'true' }, nm));
        wrap.addEventListener('click', (e) => { if (e.detail) return; pick(wrap, p); }); // keyboard; touches are handled on lift
        wrap._p = p;
        world.appendChild(wrap);
      });
      if (camMemo) { z = camMemo.z; tx = camMemo.tx; ty = camMemo.ty; clamp(); apply(); } else openOnBusiest();
    }
    // area chips: jump to an area's middle
    const names = Array.from(new Set(L.regions.map((r) => r.name).filter(Boolean))).sort((a, b) => a.localeCompare(b));
    const chips = h('nav', { class: 'land-chips', 'aria-label': 'Areas' },
      names.map((n) => h('button', { type: 'button', class: 'land-chip', onclick: () => {
        if (!sc) return;
        world.classList.add('glide');
        const ps = plants.filter((p) => (p.x.it.rv.neighborhood || '') === n);
        if (ps.length) frameOn(ps, 1.2, 0.9);
        else { const bb = bboxOf(L.regions.filter((r) => r.name === n).map((r) => r.ring)); const c = sc.at((bb.x0 + bb.x1) / 2, (bb.y0 + bb.y1) / 2); centreOn(c[0], c[1], 0.8); }
        setTimeout(() => world.classList.remove('glide'), 700);
      } }, n)));
    const home = h('button', { class: 'land-home', type: 'button', 'aria-label': 'Show all of your garden', onclick: () => { world.classList.add('glide'); fitAll(); setTimeout(() => world.classList.remove('glide'), 700); } }, icon('home', 20));
    vp.append(chips, home, classicBtn);
    // pan and pinch (never rotate); a wheel zooms on a computer
    const ptrs = new Map();
    let moved = false, start = null, downOn = null;
    vp.addEventListener('pointerdown', (e) => {
      if (e.target.closest('.land-card, .land-chips, .land-home, .land-classic')) return;
      ptrs.set(e.pointerId, [e.clientX, e.clientY]);
      if (ptrs.size === 1) downOn = e.target.closest('.land-plant');
      moved = false; start = { x: e.clientX, y: e.clientY, tx, ty, z, d: null, m: null };
      if (ptrs.size === 2) { const [a, b] = Array.from(ptrs.values()); start.d = Math.hypot(a[0] - b[0], a[1] - b[1]); start.m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; }
    });
    vp.addEventListener('pointermove', (e) => {
      if (!ptrs.has(e.pointerId) || !start) return;
      ptrs.set(e.pointerId, [e.clientX, e.clientY]);
      const r = vp.getBoundingClientRect();
      if (ptrs.size >= 2 && start.d) {
        const [a, b] = Array.from(ptrs.values());
        const d = Math.hypot(a[0] - b[0], a[1] - b[1]), m = [(a[0] + b[0]) / 2 - r.left, (a[1] + b[1]) / 2 - r.top];
        const nz = Math.max(0.35, Math.min(2.6, start.z * d / start.d));
        const wx = (start.m[0] - r.left - start.tx) / start.z, wy = (start.m[1] - r.top - start.ty) / start.z;
        z = nz; tx = m[0] - wx * z; ty = m[1] - wy * z; moved = true;
      } else {
        const dx = e.clientX - start.x, dy = e.clientY - start.y;
        if (!moved && Math.abs(dx) + Math.abs(dy) > 6) { moved = true; try { vp.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ } }
        if (!moved) return;
        tx = start.tx + dx; ty = start.ty + dy;
      }
      clamp(); apply();
    });
    const up = (e) => {
      ptrs.delete(e.pointerId);
      if (ptrs.size === 1) { const [p] = Array.from(ptrs.values()); start = { x: p[0], y: p[1], tx, ty, z, d: null, m: null }; }
      if (!ptrs.size) {
        if (!moved) {
          if (downOn && downOn._p) pick(downOn, downOn._p);
          else { card.hidden = true; if (sel) { sel.classList.remove('sel'); sel = null; } }
        }
        start = null; downOn = null;
      }
    };
    vp.addEventListener('pointerup', up); vp.addEventListener('pointercancel', up);
    vp.addEventListener('wheel', (e) => {
      e.preventDefault();
      const r = vp.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top;
      const wx = (mx - tx) / z, wy = (my - ty) / z;
      z = Math.max(0.35, Math.min(2.6, z * Math.exp(-e.deltaY * 0.0015)));
      tx = mx - wx * z; ty = my - wy * z; clamp(); apply();
    }, { passive: false });
    // draw at once without streets (or from the phone's copy), then with them once they arrive
    const allRings = L.regions.map((r) => r.ring);
    const box = geoBox(L.f, bboxOf(allRings), 120);
    const first = cached(box);
    requestAnimationFrame(() => {
      draw(first);
      if (!first) {
        msg.textContent = 'Laying the paths…'; msg.hidden = false;
        const polys = L.regions.map((r) => r.ring.map((p) => [L.f.lat0 - p[1] / L.f.ky, L.f.lng0 + p[0] / L.f.kx]));
        loadMap(box, polys).then((d) => { msg.hidden = true; if (vp.isConnected) draw(d); })
          .catch((e) => { msg.textContent = 'Streets didn’t load' + (e && e.why ? ' (' + e.why + ')' : '') + '. Try again later.'; setTimeout(() => { msg.hidden = true; }, 6000); });
      }
    });
    const onResize = () => { clamp(); apply(); };
    root.addEventListener('resize', onResize);
    return Object.assign(base, { el: vp, destroy: () => root.removeEventListener('resize', onResize) });
  }

  // On the sandbox, My garden opens on the map unless you chose the classic garden.
  const on = () => !!(RV.config && RV.config.sandbox) && !isOff();
  const api = { screen, on, setOff, isOff, regionsOf, toM, isoOf, inRing, frame, rng };
  RV.land = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
