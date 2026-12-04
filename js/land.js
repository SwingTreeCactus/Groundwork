/* Groundwork: the garden as a little world (sandbox). Not a map: a Township-style land at a fixed three-quarter
   angle where every contact has their own lot, about a block in size, with their plant filling it. Contacts are
   gathered into districts: by their Area when they have one, else by the drawn area shape they stand in, else
   with the others who live near them (named after their most common street). Inside a district people keep
   their rough order (north to south, west to east); districts sit in their real directions from each other and
   touch, so the whole territory is one land. Only contacts uncover land; the rest is fog. No map data is used,
   so it works offline. Design: docs/GARDEN-MAP.md (project claude/garden-map.md). Sandbox only. */
(function (root) {
  'use strict';
  const RV = (root.RV = root.RV || {});

  // ---------- grouping and layout (pure; tested in tests/land.test.js) ----------
  function frame(lat0, lng0) { return { lat0, lng0, kx: 111320 * Math.cos(lat0 * Math.PI / 180), ky: 110540 }; }
  const toM = (f, lat, lng) => [(lng - f.lng0) * f.kx, (f.lat0 - lat) * f.ky]; // metres east, south
  function rng(seed) { let s = 0; for (const c of String(seed)) s = (s * 31 + c.charCodeAt(0)) >>> 0; s = s || 1; return () => { s ^= s << 13; s >>>= 0; s ^= s >> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; }; }
  // "1418 N Oak St, Stockton" -> "Oak St"
  function streetName(addr) {
    const first = String(addr || '').split(',')[0].trim();
    return first.replace(/^\d+[\w-]*\s+/, '').replace(/^(N|S|E|W|North|South|East|West)\.?\s+/i, '').trim();
  }
  const NEAR_M = 800;
  // people: [{ id, area, m: [x, y] metres | null, street }]. Returns [{ name, signed, ps: [...], c: [x, y] | null }],
  // biggest first.
  function districtsOf(people) {
    const by = new Map();
    const loose = [];
    people.forEach((p) => {
      const a = String(p.area || '').trim();
      const key = a ? 'a:' + a.toLowerCase() : p.m ? null : 'home';
      if (!key) { loose.push(p); return; }
      if (!by.has(key)) by.set(key, { name: a, ps: [] });
      by.get(key).ps.push(p);
    });
    // the rest: with whoever lives near them
    const groups = [];
    loose.forEach((p) => {
      let g = groups.find((x) => Math.hypot(x.c[0] - p.m[0], x.c[1] - p.m[1]) < NEAR_M);
      if (!g) { g = { ps: [], c: p.m.slice() }; groups.push(g); }
      g.ps.push(p);
      g.c = [g.ps.reduce((s, q) => s + q.m[0], 0) / g.ps.length, g.ps.reduce((s, q) => s + q.m[1], 0) / g.ps.length];
    });
    groups.forEach((g, i) => by.set('n:' + i, { name: '', ps: g.ps }));
    const out = [];
    by.forEach((d) => {
      const ms = d.ps.filter((p) => p.m);
      const c = ms.length ? [ms.reduce((s, p) => s + p.m[0], 0) / ms.length, ms.reduce((s, p) => s + p.m[1], 0) / ms.length] : null;
      let name = d.name;
      if (!name) {
        const count = {};
        d.ps.forEach((p) => { if (p.street) count[p.street] = (count[p.street] || 0) + 1; });
        name = Object.keys(count).sort((a, b) => count[b] - count[a] || a.localeCompare(b))[0] || 'Home';
      }
      // north to south; people with no spot go last
      const ordered = d.ps.slice().sort((a, b) => (a.m ? 0 : 1) - (b.m ? 0 : 1) || (a.m && b.m ? a.m[1] - b.m[1] : 0));
      out.push({ name, signed: !!d.name, ps: ordered, c });
    });
    // two unnamed districts on the same street get told apart
    const seen = {};
    out.sort((a, b) => b.ps.length - a.ps.length || a.name.localeCompare(b.name));
    out.forEach((d) => { if (!d.signed) { seen[d.name] = (seen[d.name] || 0) + 1; if (seen[d.name] > 1) d.name += ' ' + seen[d.name]; } });
    return out;
  }
  // The lots of one district: cols x rows, people in rows north to south, each row west to east.
  function lotsOf(d) {
    const n = d.ps.length, cols = Math.max(1, Math.ceil(Math.sqrt(n))), rows = Math.max(1, Math.ceil(n / cols));
    const cells = [];
    for (let r = 0; r < rows; r++) {
      const row = d.ps.slice(r * cols, r * cols + cols).sort((a, b) => (a.m && b.m ? a.m[0] - b.m[0] : 0));
      row.forEach((p, c) => cells.push({ p, gx: c, gy: r }));
    }
    return { cols, rows, cells };
  }
  // Place districts on the grid: the biggest first, then each beside the land so far, choosing the spot that best
  // keeps its real direction from the first while keeping the whole land compact and the shape of the screen
  // (ratio: screen width / height). Grid +x is east, +y is south; on screen x - y runs across, x + y down.
  function place(ds, ratio) {
    ratio = ratio || 0.7;
    const placed = [];
    const hits = (x, y, w, h) => placed.some((q) => x + 1 < q.x + q.w && q.x + 1 < x + w && y + 1 < q.y + q.h && q.y + 1 < y + h); // lawn rings may share a row
    const near = (x, y, w, h) => placed.some((q) => x <= q.x + q.w && q.x <= x + w && y <= q.y + q.h && q.y <= y + h);
    const c0 = (ds.find((d) => d.c) || {}).c || [0, 0];
    const box = (extra) => {
      let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
      placed.concat(extra ? [extra] : []).forEach((q) => { for (const [x, y] of [[q.x, q.y], [q.x + q.w, q.y], [q.x, q.y + q.h], [q.x + q.w, q.y + q.h]]) { u0 = Math.min(u0, x - y); u1 = Math.max(u1, x - y); v0 = Math.min(v0, x + y); v1 = Math.max(v1, x + y); } });
      return { w: (u1 - u0) * 1.65, h: v1 - v0 }; // on screen a cell is about 1.65 times as wide as it is tall
    };
    ds.forEach((d, i) => {
      const L = lotsOf(d), w = L.cols + 2, h = L.rows + 2;
      if (!i) { placed.push({ d, L, x: -Math.floor(w / 2), y: -Math.floor(h / 2), w, h }); return; }
      const want = d.c && Math.hypot(d.c[0] - c0[0], d.c[1] - c0[1]) > 1 ? Math.atan2(d.c[1] - c0[1], d.c[0] - c0[0]) : null;
      let xs = Infinity, xe = -Infinity, ys = Infinity, ye = -Infinity;
      placed.forEach((q) => { xs = Math.min(xs, q.x); xe = Math.max(xe, q.x + q.w); ys = Math.min(ys, q.y); ye = Math.max(ye, q.y + q.h); });
      const p0 = placed[0], m0 = [p0.x + p0.w / 2, p0.y + p0.h / 2];
      let best = null, bc = Infinity;
      for (let y = ys - h - 1; y <= ye + 1; y++) for (let x = xs - w - 1; x <= xe + 1; x++) {
        if (hits(x, y, w, h) || !near(x, y, w, h)) continue;
        const bb = box({ x, y, w, h });
        let ang = 0;
        if (want != null) { const got = Math.atan2(y + h / 2 - m0[1], x + w / 2 - m0[0]); ang = Math.abs(Math.atan2(Math.sin(got - want), Math.cos(got - want))) / Math.PI; }
        const cost = ang * 2.5 + Math.abs(Math.log((bb.w / bb.h) / ratio)) * 0.35 + (bb.w * bb.h) / 5000;
        if (cost < bc) { bc = cost; best = { x, y }; }
      }
      placed.push({ d, L, x: best ? best.x : xe + 1, y: best ? best.y : ys, w, h });
    });
    return placed;
  }
  // Every cell of land: 'lot' (a person's, or an empty one), 'lawn' (the ring around a district), 'path' (joining
  // districts that don't touch). Returns a Map 'x,y' -> { t, di, p }.
  function landOf(placed) {
    const cells = new Map();
    const set = (x, y, v) => { const k = x + ',' + y; const cur = cells.get(k); if (!cur || (cur.t === 'path' && v.t !== 'path')) cells.set(k, v); };
    placed.forEach((q, di) => {
      // a district's lots; a short last row leaves lawn, not empty lots
      for (let y = q.y; y < q.y + q.h; y++) for (let x = q.x; x < q.x + q.w; x++) set(x, y, { t: 'lawn', di });
      q.L.cells.forEach((l) => cells.set((q.x + 1 + l.gx) + ',' + (q.y + 1 + l.gy), { t: 'lot', di, p: l.p }));
    });
    // join each district to the land placed before it with a stone path, if they don't touch
    const touches = (a, b) => a.x <= b.x + b.w && b.x <= a.x + a.w && a.y <= b.y + b.h && b.y <= a.y + a.h;
    for (let i = 1; i < placed.length; i++) {
      const a = placed[i];
      if (placed.slice(0, i).some((b) => touches(a, b))) continue; // touching (sides or corners) counts as joined
      let best = null, bd = Infinity;
      placed.slice(0, i).forEach((b) => { const d = Math.hypot((a.x + a.w / 2) - (b.x + b.w / 2), (a.y + a.h / 2) - (b.y + b.h / 2)); if (d < bd) { bd = d; best = b; } });
      let x = Math.round(a.x + a.w / 2), y = Math.round(a.y + a.h / 2);
      const tx = Math.round(best.x + best.w / 2), ty = Math.round(best.y + best.h / 2);
      while (x !== tx) { x += Math.sign(tx - x); if (!cells.has(x + ',' + y)) cells.set(x + ',' + y, { t: 'path' }); }
      while (y !== ty) { y += Math.sign(ty - y); if (!cells.has(x + ',' + y)) cells.set(x + ',' + y, { t: 'path' }); }
    }
    // one ring of lawn around the whole land (trees and bushes grow there), not around each district
    const ring = [];
    cells.forEach((v, k) => { if (v.t !== 'lot') return; const [x, y] = k.split(',').map(Number); for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const q = (x + dx) + ',' + (y + dy); if (!cells.has(q)) ring.push([q, v.di]); } });
    ring.forEach(([q, di]) => { if (!cells.has(q)) cells.set(q, { t: 'lawn', di }); });
    return cells;
  }

  // Real (east, south) metres into grid units with north straight up on screen: east -> grid (1,-1), north -> (-1,-1).
  const gridOf = (m) => [(m[0] + m[1]) * Math.SQRT1_2, (m[1] - m[0]) * Math.SQRT1_2];
  // Turn the land by quarter turns; keep the turn whose drawing fits the screen (w x h) at the largest size.
  function turnToFit(cells, w, h) {
    const rot = (x, y, k) => (k === 0 ? [x, y] : k === 1 ? [-y, x] : k === 2 ? [-x, -y] : [y, -x]);
    let best = null, bestS = -1;
    for (let k = 0; k < 4; k++) {
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
      cells.forEach((v, key) => { const [x, y] = key.split(',').map(Number); const [a, b] = rot(x, y, k); for (const [cx, cy] of [[a, b], [a + 1, b], [a, b + 1], [a + 1, b + 1]]) { const X = cx - cy, Y = cx + cy; x0 = Math.min(x0, X); x1 = Math.max(x1, X); y0 = Math.min(y0, Y); y1 = Math.max(y1, Y); } });
      const sc = Math.min(w / ((x1 - x0) * TW / 2), h / ((y1 - y0) * TH / 2 + 110));
      if (sc > bestS + 1e-9) { bestS = sc; best = k; }
    }
    if (!best) return cells;
    const out = new Map();
    // a turned cell's own corner moves too: shift so each turned cell still covers [x, x+1] x [y, y+1]
    cells.forEach((v, key) => { const [x, y] = key.split(',').map(Number); const [a, b] = rot(x, y, best); const sx = best === 1 || best === 2 ? -1 : 0, sy = best === 2 || best === 3 ? -1 : 0; out.set((a + sx) + ',' + (b + sy), v); });
    return out;
  }

  // ---------- drawing ----------
  // The view: grid +x (east) runs down and right, +y (south) down and left, so north is up and to the right.
  const TW = 112, TH = 68, LIFT = 8, SOIL = 30; // a little steeper than classic 2:1, so a tall phone wastes less
  const NS = 'http://www.w3.org/2000/svg';
  const f2 = (p) => p[0].toFixed(1) + ',' + p[1].toFixed(1);
  const pts = (arr) => arr.map(f2).join(' ');
  const GRASS = [['#A8D16C', '#A0CA64'], ['#ADD47C', '#A5CD74'], ['#B4D66E', '#ABD066'], ['#A4CC70', '#9CC568'], ['#B0D477', '#A8CD6F']];
  function treeSvg(x, y, k, v) {
    const g = v < 0.5 ? ['#4F8A3C', '#5E9A45', '#447A35', '#68A548', '#8CC266'] : ['#5B8F42', '#6AA24C', '#4E8239', '#78AF57', '#97C672'];
    return '<g transform="translate(' + x.toFixed(1) + ',' + y.toFixed(1) + ') scale(' + k.toFixed(2) + ')"><ellipse cx="16" cy="3" rx="20" ry="6" fill="#2E3B1F" opacity=".16"/><rect x="-2" y="-10" width="4" height="12" rx="1.5" fill="#7C5B43"/>' +
      '<circle cx="0" cy="-20" r="12" fill="' + g[0] + '"/><circle cx="-7" cy="-14" r="8" fill="' + g[1] + '"/><circle cx="6" cy="-15" r="8" fill="' + g[2] + '"/><circle cx="-2" cy="-25" r="8" fill="' + g[3] + '"/><circle cx="-5" cy="-27" r="3.5" fill="' + g[4] + '"/></g>';
  }
  function bushSvg(x, y, k) {
    return '<g transform="translate(' + x.toFixed(1) + ',' + y.toFixed(1) + ') scale(' + k.toFixed(2) + ')"><ellipse cx="2" cy="2" rx="10" ry="3.5" fill="#2E3B1F" opacity=".15"/><circle cx="-4" cy="-3" r="5" fill="#5E9A45"/><circle cx="4" cy="-3" r="5" fill="#4F8A3C"/><circle cx="0" cy="-6" r="5" fill="#68A548"/></g>';
  }
  function flowers(x, y, rand) {
    const c = ['#F0A3B0', '#FFFDF9', '#F2CB3C', '#C9B6E8'];
    let o = '';
    for (let i = 0; i < 6; i++) o += '<circle cx="' + (x + (rand() - 0.5) * 44).toFixed(1) + '" cy="' + (y + (rand() - 0.5) * 20).toFixed(1) + '" r="2.2" fill="' + c[Math.floor(rand() * c.length)] + '"/>';
    return o;
  }
  const esc = (t) => String(t).replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch]);
  function sign(x, y, t) {
    const w = t.length * 7.2 + 20;
    return '<g transform="translate(' + x.toFixed(1) + ',' + y.toFixed(1) + ')"><ellipse cx="2" cy="1" rx="10" ry="3" fill="#2E3B1F" opacity=".16"/><rect x="-2" y="-30" width="4" height="31" rx="1" fill="#925631"/>' +
      '<rect x="' + (-w / 2).toFixed(1) + '" y="-46" width="' + w.toFixed(1) + '" height="21" rx="3" fill="#BC7746" stroke="#925631" stroke-width="1.5"/>' +
      '<text x="0" y="-31.5" text-anchor="middle" font-family="Space Grotesk, system-ui, sans-serif" font-weight="700" font-size="12" fill="#FFF7EA">' + esc(t) + '</text></g>';
  }

  function scene(placed, cells, seed) {
    let gx0 = Infinity, gy0 = Infinity, gx1 = -Infinity, gy1 = -Infinity;
    cells.forEach((v, k) => { const [x, y] = k.split(',').map(Number); gx0 = Math.min(gx0, x); gy0 = Math.min(gy0, y); gx1 = Math.max(gx1, x + 1); gy1 = Math.max(gy1, y + 1); });
    const PAD = 900; // the meadow reaches well past the screen edge at any zoom
    // map grid (east, south) to the view: east goes down-right, north goes up-right
    const raw = (x, y) => [(x - y) * TW / 2 + 0, (x + y) * TH / 2];
    const cs = [raw(gx0, gy0), raw(gx1, gy0), raw(gx0, gy1), raw(gx1, gy1)];
    const minX = Math.min(...cs.map((c) => c[0])) - PAD, minY = Math.min(...cs.map((c) => c[1])) - PAD - 60;
    const W = Math.ceil(Math.max(...cs.map((c) => c[0])) + PAD - minX), H = Math.ceil(Math.max(...cs.map((c) => c[1])) + PAD - minY);
    const P = (x, y, z) => { const r = raw(x, y); return [r[0] - minX, r[1] - minY - (z || 0)]; };
    const quad = (x, y, z, i) => { i = i || 0; return [P(x + i, y + i, z), P(x + 1 - i, y + i, z), P(x + 1 - i, y + 1 - i, z), P(x + i, y + 1 - i, z)]; };
    const has = (x, y) => cells.has(x + ',' + y);
    const at = (x, y) => cells.get(x + ',' + y);
    const rand = rng(seed);
    const o = [];
    o.push('<defs><pattern id="lstone" patternUnits="userSpaceOnUse" width="28" height="28" patternTransform="matrix(' + [TW / 56, TH / 56, -TW / 56, TH / 56, 0, 0].map((v) => v.toFixed(3)).join(',') + ')">' +
      '<rect width="28" height="28" fill="#DCCFB0"/><rect x="1.2" y="1.2" width="12.2" height="12.2" rx="3" fill="#EEE4CE"/><rect x="14.6" y="1.2" width="12.2" height="12.2" rx="3" fill="#E6DBC2"/><rect x="1.2" y="14.6" width="12.2" height="12.2" rx="3" fill="#E9DFC6"/><rect x="14.6" y="14.6" width="12.2" height="12.2" rx="3" fill="#EEE4CE"/></pattern>' +
      '<pattern id="lwild" patternUnits="userSpaceOnUse" width="46" height="34"><path d="M6 20 q2 -7 4 0 M12 20 q2 -6 4 0 M28 8 q2 -6 4 0 M33 30 q2 -7 4 0" stroke="#A3BD7C" stroke-width="1.6" fill="none"/><circle cx="22" cy="26" r="1.6" fill="#E9D98F"/></pattern>' +
      '<filter id="lfog" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="22"/></filter>' +
      '<filter id="lwisp" x="-30%" y="-200%" width="160%" height="500%"><feGaussianBlur stdDeviation="7"/></filter>' +
      '<mask id="lfogmask" maskUnits="userSpaceOnUse" x="0" y="0" width="' + W + '" height="' + H + '"><rect width="' + W + '" height="' + H + '" fill="#fff"/><g filter="url(#lfog)">');
    cells.forEach((v, k) => { const [x, y] = k.split(',').map(Number); o.push('<polygon points="' + pts([P(x - 0.15, y - 0.15), P(x + 1.15, y - 0.15), P(x + 1.15, y + 1.15), P(x - 0.15, y + 1.15)]) + '" fill="#000"/>'); });
    o.push('</g></mask></defs>');
    // beyond the uncovered land the ground goes on as wild meadow (never an island in the sky)
    o.push('<rect width="' + W + '" height="' + H + '" fill="#B9CF92"/><rect width="' + W + '" height="' + H + '" fill="url(#lwild)"/>');
    const order = Array.from(cells.keys()).map((k) => k.split(',').map(Number)).sort((a, b) => (a[0] + a[1]) - (b[0] + b[1]) || a[0] - b[0]);
    // stone under every lot and path (the gaps between lots are the paths)
    order.forEach(([x, y]) => { if (at(x, y).t !== 'lawn') o.push('<polygon points="' + pts(quad(x, y, 0)) + '" fill="url(#lstone)"/>'); });
    // raised lawns: the ring around each district, and each lot inset so the stone shows between them
    const decor = [];
    order.forEach(([x, y]) => {
      const v = at(x, y);
      if (v.t === 'path') return;
      const g = GRASS[(v.di || 0) % GRASS.length];
      const ins = v.t === 'lot' ? 0.17 : 0;
      const q = quad(x, y, LIFT, ins);
      const fl = v.t === 'lot' || (has(x, y + 1) && at(x, y + 1).t !== 'lawn');
      const fr = v.t === 'lot' || (has(x + 1, y) && at(x + 1, y).t !== 'lawn');
      if (fl) o.push('<polygon points="' + pts([q[3], q[2], [q[2][0], q[2][1] + LIFT], [q[3][0], q[3][1] + LIFT]]) + '" fill="#7FAE4E"/>');
      if (fr) o.push('<polygon points="' + pts([q[1], q[2], [q[2][0], q[2][1] + LIFT], [q[1][0], q[1][1] + LIFT]]) + '" fill="#6E9C43"/>');
      o.push('<polygon points="' + pts(q) + '" fill="' + g[(x + y) & 1] + '"/>');
      const c = P(x + 0.5, y + 0.5, LIFT);
      if (v.t === 'lot' && v.p) {
        decor.push([c[1] - 1, '<ellipse cx="' + c[0].toFixed(1) + '" cy="' + (c[1] + 4).toFixed(1) + '" rx="31" ry="13" fill="#CDBF9F"/><ellipse cx="' + c[0].toFixed(1) + '" cy="' + (c[1] + 3).toFixed(1) + '" rx="28" ry="11.5" fill="#EDE3CC"/>']);
      } else if (v.t === 'lot') {
        decor.push([c[1], flowers(c[0], c[1], rand)]);
      } else {
        const r = rand();
        if (r < 0.34) { const p = P(x + 0.3 + rand() * 0.4, y + 0.3 + rand() * 0.4, LIFT); decor.push([p[1], treeSvg(p[0], p[1], 1.05 + rand() * 0.4, rand())]); }
        else if (r < 0.52) { const p = P(x + 0.5, y + 0.5, LIFT); decor.push([p[1], bushSvg(p[0], p[1], 1.3)]); }
        else if (r < 0.7) decor.push([c[1], flowers(c[0], c[1], rand)]);
      }
    });
    // a sign at the top corner of each district
    decor.sort((a, b) => a[0] - b[0]).forEach((d) => o.push(d[1]));
    // fog over everything else, soft at the land's edge, with a few wisps
    o.push('<rect width="' + W + '" height="' + H + '" fill="#EEF2EC" opacity=".5" mask="url(#lfogmask)"/>');
    for (let i = 0; i < Math.min(14, cells.size / 6); i++) {
      const [x, y] = order[Math.floor(rand() * order.length)];
      if (has(x + 1, y) && has(x, y + 1)) continue;
      const p = P(x + 1, y + 1, 0);
      o.push('<ellipse cx="' + p[0].toFixed(0) + '" cy="' + (p[1] + 14).toFixed(0) + '" rx="' + (80 + rand() * 60).toFixed(0) + '" ry="8" fill="#fff" opacity=".55" filter="url(#lwisp)"/>');
    }

    return { svg: '<svg xmlns="' + NS + '" width="' + W + '" height="' + H + '" viewBox="0 0 ' + W + ' ' + H + '" aria-hidden="true">' + o.join('') + '</svg>', W, H, P };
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
    const classicBtn = h('button', { class: 'btn sm', type: 'button', onclick: () => { setOff(true); root.dispatchEvent(new HashChangeEvent('hashchange')); } }, 'Classic garden');
    const base = { title: 'My garden', noRerender: true };
    if (!live.length) return Object.assign(base, { el: h('div', { class: 'land-empty' }, h('p', null, 'Your garden grows a lot for each person you add.'), classicBtn) });
    // where people are, in metres, used only to group them and to point districts the right way
    const pts0 = live.map((x) => GEO.pointOf(x.it.rv)).filter(Boolean);
    const f = pts0.length ? frame(pts0.reduce((s, p) => s + p.lat, 0) / pts0.length, pts0.reduce((s, p) => s + p.lng, 0) / pts0.length) : null;
    const people = live.map((x) => {
      const pt = GEO.pointOf(x.it.rv);
      const shapeArea = pt && RV.areas ? RV.areas.areaAt(S.settings, pt) : '';
      return { id: x.it.rv.id, x, area: x.it.rv.neighborhood || shapeArea || '', m: pt && f ? gridOf(toM(f, pt.lat, pt.lng)) : null, street: streetName(x.it.rv.address) };
    });
    const placed = place(districtsOf(people), (root.innerWidth || 390) / Math.max(200, (root.innerHeight || 800) - 230) * (TH / TW) * 1.65);
    // it's a little world, not a map: turn it a quarter at a time to whichever way fills a tall phone screen best
    const cells = landOf(placed);
    const sc = scene(placed, cells, 'land' + live.length);
    const vp = h('div', { class: 'land-vp', role: 'region', 'aria-label': 'Your garden' });
    const world = h('div', { class: 'land-world', style: { width: sc.W + 'px', height: sc.H + 'px' } });
    world.innerHTML = sc.svg;
    const card = h('div', { class: 'land-card', hidden: true });
    vp.append(world, card);
    // the plants, upright on their lots, with name stakes
    const firstN = {};
    live.forEach((x) => { const fn = (x.it.rv.name || '').trim().split(/\s+/)[0].toLowerCase(); firstN[fn] = (firstN[fn] || 0) + 1; });
    const stake = (n) => { const w = String(n || '').trim().split(/\s+/); const fn = w[0] || ''; return firstN[fn.toLowerCase()] > 1 && w[1] ? fn + ' ' + w[1][0] + '.' : fn; };
    const spots = [];
    cells.forEach((v, k) => { if (v.p) { const [x, y] = k.split(',').map(Number); v.p.gx = x; v.p.gy = y; spots.push({ p: v.p, di: v.di, xy: sc.P(x + 0.5, y + 0.5, LIFT) }); } });
    spots.sort((a, b) => a.xy[1] - b.xy[1]);
    let sel = null;
    const NV = RV.nextvisit, U = RV.util, F = RV.forms;
    const lbl = (k, d) => (S.settings.labels && S.settings.labels[k]) || d;
    function cardFor(p) {
      const it = p.x.it, rv = it.rv, st = p.x.st;
      const study = Lg.isStudyStage ? Lg.isStudyStage(S.settings, rv.stage) : false;
      const lastV = (it.entries || []).filter((e) => !e.deletedAt && e.type === 'visit').map((e) => e.at).sort().pop();
      const nv = NV ? NV.of(rv, it.entries, now) : { state: 'none' };
      const fact = (k, v) => h('div', { class: 'lcf' }, h('span', null, k), h('b', null, v));
      const grow = st.need && st.next ? h('div', { class: 'lcg' },
        h('div', { class: 'gprog', role: 'img', 'aria-label': 'Growth toward the next stage: ' + st.have + ' of ' + st.need }, h('i', { style: { width: Math.round(100 * Math.min(1, st.have / st.need)) + '%' } })),
        h('span', null, (st.need - st.have) + ' more ' + (st.studyTrack || study ? (st.need - st.have === 1 ? 'study' : 'studies') : (st.need - st.have === 1 ? 'conversation' : 'conversations')) + ' to grow')) : null;
      return [
        h('div', { class: 'lch' },
          h('div', { class: 'lcn' }, h('b', null, rv.name), h('span', null, [Lg.shownName(S.settings, rv.stage), String(rv.address || '').split(',')[0].trim()].filter(Boolean).join(' · '))),
          h('a', { class: 'lco', href: '#/rv/' + rv.id }, 'Open', icon('right', 16))),
        grow,
        h('div', { class: 'lcfs' },
          fact('Last visit', lastV ? U.fmtDate(U.toDateStr(new Date(lastV)), now) : '—'),
          fact('Next visit', nv.state === 'none' ? '—' : (nv.state === 'passed' ? 'Was ' : '') + NV.whenText(nv.date, nv.time, now))),
        rv.whatsNext ? h('div', { class: 'lcd' }, h('span', null, 'Discuss next time'), h('p', null, rv.whatsNext)) : null,
        h('div', { class: 'lcb' },
          h('button', { class: 'btn', type: 'button', onclick: () => UI.doNotHome(rv.id) }, lbl('notHome', 'Not home')),
          h('button', { class: 'btn primary', type: 'button', onclick: () => F.visitDialog(rv.id) }, study ? lbl('logStudy', 'Log study') : lbl('recordVisit', 'Record a visit'))),
      ];
    }
    function pick(el, p) {
      if (sel) sel.classList.remove('sel');
      sel = el; el.classList.add('sel');
      card.replaceChildren(h('div', { class: 'lgrab', 'aria-hidden': 'true' }), ...cardFor(p).filter(Boolean));
      card.hidden = false;
      requestAnimationFrame(() => card.classList.add('up'));
      // glide to a standard closeness, the plant in the space above the card
      const xy = sc.P(p.gx + 0.5, p.gy + 0.5, LIFT);
      glide(() => { z = PICKZ; tx = vp.clientWidth / 2 - xy[0] * z; ty = Math.max(90, (vp.clientHeight - card.offsetHeight - 40) * 0.55) - (xy[1] - 40) * z; clamp(); apply(); });
    }
    function unpick() { if (sel) { sel.classList.remove('sel'); sel = null; } card.classList.remove('up'); setTimeout(() => { if (!sel) card.hidden = true; }, 260); }
    spots.forEach((s) => {
      const x = s.p.x;
      const el = h('button', { class: 'land-plant', type: 'button', 'aria-label': x.it.rv.name + ', ' + (x.st.word || Lg.shownName(S.settings, x.it.rv.stage)), style: { left: s.xy[0] + 'px', top: s.xy[1] + 'px' } });
      el.appendChild(SC.plantOf(x.st, 'lg', { vid: x.it.rv.id }));
      const nm = stake(x.it.rv.name);
      if (nm) el.appendChild(h('span', { class: 'land-stake', 'aria-hidden': 'true' }, nm));
      el.addEventListener('click', (e) => { if (e.detail) return; pick(el, s.p); }); // keyboard; touches are handled on lift
      el._p = s.p;
      world.appendChild(el);
    });
    // a wooden sign at the top corner of each district, above the plants so it always reads
    placed.forEach((q, di) => {
      let top = null;
      cells.forEach((v, k) => { if (v.di !== di || v.t !== 'lot') return; const [x, y] = k.split(',').map(Number); if (!top || x + y < top[0] + top[1] || (x + y === top[0] + top[1] && x > top[0])) top = [x, y]; });
      if (!top) return;
      const p = sc.P(top[0] + 0.5, top[1] + 0.5, LIFT);
      world.appendChild(h('span', { class: 'land-sign', style: { left: p[0] + 'px', top: p[1] + 'px' } }, q.d.name));
    });
    // the camera: fixed angle; pan, pinch, wheel
    let z = 1, tx = 0, ty = 0;
    const apply = () => { world.style.transform = 'translate(' + tx + 'px,' + ty + 'px) scale(' + z + ')'; world.classList.toggle('far', z < 0.55); camMemo = { z, tx, ty }; };
    function clamp() {
      const w = vp.clientWidth, hh = vp.clientHeight;
      // at any zoom the land can be moved every way, as long as the middle of the screen stays over it
      tx = Math.min(w / 2 - LX0 * z + 60, Math.max(w / 2 - LX1 * z - 60, tx));
      ty = Math.min(hh / 2 - LY0 * z + 60, Math.max(hh / 2 - LY1 * z - 60, ty));
    }
    function centreOn(px, py, zz) { z = zz; tx = vp.clientWidth / 2 - px * z; ty = (TOPY + vp.clientHeight - BOTY) / 2 - py * z; clamp(); apply(); }
    const TOPY = 40, BOTY = 96; // the chips above, the buttons below
    const PICKZ = 0.8; // the closeness a tapped plant glides to
    const ZMAX = 0.95; // close enough to read faces and names; any closer and the plants get too big
    // the farthest out: the whole land just fits (the meadow around it is endless)
    let LX0 = Infinity, LX1 = -Infinity, LY0 = Infinity, LY1 = -Infinity;
    cells.forEach((v, k) => { const [x, y] = k.split(',').map(Number); [sc.P(x, y), sc.P(x + 1, y), sc.P(x, y + 1), sc.P(x + 1, y + 1)].forEach((q) => { LX0 = Math.min(LX0, q[0]); LX1 = Math.max(LX1, q[0]); LY0 = Math.min(LY0, q[1]); LY1 = Math.max(LY1, q[1]); }); });
    const ZMIN = () => Math.min(0.6, Math.max(0.1, Math.min((vp.clientWidth - 20) / (LX1 - LX0), (vp.clientHeight - 140) / (LY1 - LY0 + 90))));
    function frameCells(test, zmax) {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      cells.forEach((v, k) => { if (!test(v)) return; const [x, y] = k.split(',').map(Number); [sc.P(x, y), sc.P(x + 1, y), sc.P(x, y + 1), sc.P(x + 1, y + 1)].forEach((p) => { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); }); });
      const zz = Math.max(ZMIN(), Math.min(zmax, (vp.clientWidth - 16) / (x1 - x0), (vp.clientHeight - TOPY - BOTY) / (y1 - y0 + 110)));
      centreOn((x0 + x1) / 2, (y0 + y1) / 2 - 50, zz);
    }
    const glide = (fn) => { world.classList.add('glide'); fn(); setTimeout(() => world.classList.remove('glide'), 700); };
    const all = () => frameCells(() => true, ZMAX);
    // districts: one small button opens their list (chips over the land were in the way); Classic garden is there too
    const list = h('div', { class: 'land-list', hidden: true, role: 'menu' },
      placed.map((q, di) => h('button', { type: 'button', role: 'menuitem', onclick: () => { list.hidden = true; unpick(); glide(() => frameCells((v) => v.di === di, ZMAX)); } },
        h('span', null, q.d.name), h('small', null, String(q.d.ps.length)))),
      h('button', { type: 'button', role: 'menuitem', class: 'all', onclick: () => { list.hidden = true; unpick(); glide(all); } }, h('span', null, 'Whole garden')),
      h('button', { type: 'button', role: 'menuitem', class: 'classic', onclick: () => { setOff(true); root.dispatchEvent(new HashChangeEvent('hashchange')); } }, h('span', null, 'Classic garden')));
    const listBtn = h('button', { class: 'land-dist', type: 'button', 'aria-label': 'Districts', onclick: () => { list.hidden = !list.hidden; } }, icon('pin', 20));
    const compass = h('div', { class: 'land-compass', 'aria-label': 'North is up', role: 'img' },
      h('span', { class: 'n' }, 'N'), h('i', { 'aria-hidden': 'true' }));
    vp.append(list, listBtn, compass);
    const ptrs = new Map();
    let moved = false, start = null, downOn = null;
    vp.addEventListener('pointerdown', (e) => {
      if (e.target.closest('.land-card, .land-list, .land-dist')) return;
      list.hidden = true;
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
        const nz = Math.max(ZMIN(), Math.min(ZMAX, start.z * d / start.d));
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
          else unpick();
        }
        start = null; downOn = null;
      }
    };
    vp.addEventListener('pointerup', up); vp.addEventListener('pointercancel', up);
    vp.addEventListener('wheel', (e) => {
      e.preventDefault();
      const r = vp.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top;
      const wx = (mx - tx) / z, wy = (my - ty) / z;
      z = Math.max(ZMIN(), Math.min(ZMAX, z * Math.exp(-e.deltaY * 0.0015)));
      tx = mx - wx * z; ty = my - wy * z; clamp(); apply();
    }, { passive: false });
    requestAnimationFrame(() => { if (camMemo) { z = camMemo.z; tx = camMemo.tx; ty = camMemo.ty; clamp(); apply(); } else frameCells((v) => v.di === 0, 0.62); });
    const onResize = () => { clamp(); apply(); };
    root.addEventListener('resize', onResize);
    document.body.classList.add('landview');
    return Object.assign(base, { el: vp, destroy: () => { root.removeEventListener('resize', onResize); document.body.classList.remove('landview'); } });
  }

  // On the sandbox, My garden opens on this land unless you chose the classic garden.
  const on = () => !!(RV.config && RV.config.sandbox) && !isOff();
  const api = { screen, on, setOff, isOff, districtsOf, lotsOf, place, landOf, turnToFit, gridOf, streetName, frame, toM, rng };
  RV.land = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
