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
  // The view: grid +x runs down and right, +y down and left; real positions were turned so north is straight up.
  // The grid only places things: what you see is organic. A district is a rounded lawn of overlapping mounds;
  // plants sit loosely on it; a stepping-stone trail wanders past every plant; trails run out to the neighbours;
  // trees sway, cloud shadows drift, props give each district a character. Model games: Township, Hay Day,
  // Animal Crossing, Stardew (see docs/GARDEN-MAP.md, "What makes the model games feel alive").
  const TW = 150, TH = 91, LIFT = 8; // roomy lots: the plants keep their size, the space between them grows
  const NS = 'http://www.w3.org/2000/svg';
  const f2 = (p) => p[0].toFixed(1) + ',' + p[1].toFixed(1);
  const pts = (arr) => arr.map(f2).join(' ');
  const LAWN = [['#A9D16D', '#B8DA7E', '#7FAE4E'], ['#AED47A', '#BEDC8A', '#84B259'], ['#B3D56F', '#C2DE82', '#86B24F'], ['#A5CC71', '#B5D683', '#7AA94C'], ['#B0D376', '#BFDD88', '#80AE52']];
  const esc = (t) => String(t).replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch]);
  const sway = (rand) => ' class="lsw" style="animation-delay:-' + (rand() * 6).toFixed(2) + 's;animation-duration:' + (5 + rand() * 3).toFixed(2) + 's"';
  function treeSvg(x, y, k, rand) {
    const v = rand();
    const g = v < 0.4 ? ['#4F8A3C', '#5E9A45', '#447A35', '#68A548', '#8CC266'] : v < 0.75 ? ['#5B8F42', '#6AA24C', '#4E8239', '#78AF57', '#97C672'] : ['#6E9443', '#7FA64E', '#5F8539', '#8FB55C', '#B0CC7A'];
    return '<g transform="translate(' + x.toFixed(1) + ',' + y.toFixed(1) + ') scale(' + k.toFixed(2) + ')"><ellipse cx="14" cy="3" rx="22" ry="6.5" fill="#2E3B1F" opacity=".15"/><rect x="-2.2" y="-12" width="4.4" height="14" rx="1.5" fill="#7C5B43"/>' +
      '<g' + sway(rand) + '><circle cx="0" cy="-22" r="13" fill="' + g[0] + '"/><circle cx="-8" cy="-15" r="9" fill="' + g[1] + '"/><circle cx="7" cy="-16" r="9" fill="' + g[2] + '"/><circle cx="-2" cy="-28" r="9" fill="' + g[3] + '"/><circle cx="-6" cy="-30" r="4" fill="' + g[4] + '"/></g></g>';
  }
  function pineSvg(x, y, k, rand) {
    return '<g transform="translate(' + x.toFixed(1) + ',' + y.toFixed(1) + ') scale(' + k.toFixed(2) + ')"><ellipse cx="12" cy="3" rx="16" ry="5" fill="#2E3B1F" opacity=".15"/><rect x="-2" y="-8" width="4" height="10" fill="#6B4C36"/>' +
      '<g' + sway(rand) + '><path d="M0 -46 L13 -22 L7 -22 L16 -6 L-16 -6 L-7 -22 L-13 -22 Z" fill="#3F7148"/><path d="M0 -46 L13 -22 L7 -22 L16 -6 L0 -6 Z" fill="#355F3D"/></g></g>';
  }
  function bushSvg(x, y, k, rand) {
    const fl = rand() < 0.5 ? (rand() < 0.5 ? '#F0A3B0' : '#F2CB3C') : null;
    return '<g transform="translate(' + x.toFixed(1) + ',' + y.toFixed(1) + ') scale(' + k.toFixed(2) + ')"><ellipse cx="2" cy="2" rx="11" ry="3.5" fill="#2E3B1F" opacity=".14"/><g' + sway(rand) + '><circle cx="-5" cy="-4" r="6" fill="#5E9A45"/><circle cx="5" cy="-4" r="6" fill="#4F8A3C"/><circle cx="0" cy="-8" r="6" fill="#68A548"/>' +
      (fl ? '<circle cx="-3" cy="-10" r="1.8" fill="' + fl + '"/><circle cx="4" cy="-6" r="1.8" fill="' + fl + '"/><circle cx="-6" cy="-4" r="1.6" fill="#FFFDF9"/>' : '') + '</g></g>';
  }
  function flowers(x, y, rand, n, spread) {
    const c = ['#F0A3B0', '#FFFDF9', '#F2CB3C', '#C9B6E8', '#F4B183'];
    let o = '';
    for (let i = 0; i < (n || 7); i++) { const fx = x + (rand() - 0.5) * (spread || 46), fy = y + (rand() - 0.5) * (spread || 46) * 0.5; o += '<path d="M' + fx.toFixed(1) + ' ' + (fy + 4).toFixed(1) + 'v-4" stroke="#6E9C43" stroke-width="1.2"/><circle cx="' + fx.toFixed(1) + '" cy="' + fy.toFixed(1) + '" r="2.3" fill="' + c[Math.floor(rand() * c.length)] + '"/>'; }
    return o;
  }
  function tuft(x, y, c) { return '<path d="M' + x.toFixed(1) + ' ' + y.toFixed(1) + ' q-3 -8 -5 -10 M' + x.toFixed(1) + ' ' + y.toFixed(1) + ' q0 -9 1 -12 M' + x.toFixed(1) + ' ' + y.toFixed(1) + ' q3 -7 6 -9" stroke="' + c + '" stroke-width="1.6" fill="none" stroke-linecap="round"/>'; }
  // props: each district gets a few, so each has its own character
  const PROPS = {
    bench: (x, y) => '<g transform="translate(' + x.toFixed(1) + ',' + y.toFixed(1) + ')"><ellipse cx="2" cy="3" rx="20" ry="5" fill="#2E3B1F" opacity=".15"/><path d="M-16 -2 l0 8 M14 -2 l0 8" stroke="#6B4C36" stroke-width="2.5"/><path d="M-18 -4 L16 -4 L18 -1 L-16 -1 Z" fill="#B07A4C"/><path d="M-18 -14 L16 -14 L16 -8 L-18 -8 Z" fill="#C48A57"/><path d="M-16 -8 v4 M14 -8 v4" stroke="#6B4C36" stroke-width="2"/></g>',
    lantern: (x, y) => '<g transform="translate(' + x.toFixed(1) + ',' + y.toFixed(1) + ')"><ellipse cx="3" cy="2" rx="8" ry="2.5" fill="#2E3B1F" opacity=".15"/><rect x="-1.5" y="-34" width="3" height="35" fill="#3E3A36"/><rect x="-6" y="-46" width="12" height="13" rx="2" fill="#F6E3A1" stroke="#3E3A36" stroke-width="2"/><path d="M-8 -46 L0 -52 L8 -46 Z" fill="#3E3A36"/><circle class="lglow" cx="0" cy="-40" r="14" fill="#F8E3A0" opacity="0"/></g>',
    birdbath: (x, y) => '<g transform="translate(' + x.toFixed(1) + ',' + y.toFixed(1) + ')"><ellipse cx="2" cy="2" rx="10" ry="3" fill="#2E3B1F" opacity=".15"/><path d="M-4 0 L-2 -14 L2 -14 L4 0 Z" fill="#C9BFAE"/><ellipse cx="0" cy="-15" rx="13" ry="4.5" fill="#BFB4A2"/><ellipse cx="0" cy="-16" rx="10" ry="3" fill="#8FC3CF"/></g>',
    bed: (x, y, rand) => '<g transform="translate(' + x.toFixed(1) + ',' + y.toFixed(1) + ')"><ellipse cx="0" cy="0" rx="26" ry="11" fill="#8A6748"/><ellipse cx="0" cy="-1.5" rx="24" ry="9.5" fill="#6F5139"/>' + flowers(0, -3, rand, 11, 40) + '</g>',
    fence: (x, y) => { let o = '<g transform="translate(' + x.toFixed(1) + ',' + y.toFixed(1) + ')">'; for (let i = 0; i < 6; i++) { const px = -25 + i * 10, py = -i * 3; o += '<path d="M' + px + ' ' + py + ' v-14 l2 -3 l2 3 v14 Z" fill="#F3EBDD" stroke="#CDBF9F" stroke-width=".8"/>'; } return o + '<path d="M-25 -5 L27 -20 M-25 -11 L27 -26" stroke="#E6DBC5" stroke-width="2"/></g>'; },
    pond: (x, y) => '<g transform="translate(' + x.toFixed(1) + ',' + y.toFixed(1) + ')"><ellipse cx="0" cy="2" rx="40" ry="17" fill="#C9B994"/><ellipse cx="0" cy="0" rx="36" ry="14.5" fill="#79B5C4"/><ellipse class="lripple" cx="-8" cy="-3" rx="14" ry="3.5" fill="none" stroke="#B9DCE4" stroke-width="1.5"/><ellipse cx="14" cy="4" rx="6" ry="2.5" fill="#5E9A45"/><circle cx="16" cy="3" r="1.6" fill="#F0A3B0"/></g>',
    log: (x, y) => '<g transform="translate(' + x.toFixed(1) + ',' + y.toFixed(1) + ')"><ellipse cx="2" cy="2" rx="16" ry="4" fill="#2E3B1F" opacity=".15"/><rect x="-14" y="-8" width="26" height="9" rx="4.5" fill="#8A6748"/><ellipse cx="12" cy="-3.5" rx="3.5" ry="4.5" fill="#C9A77C"/><circle cx="-10" cy="-9" r="2" fill="#E9A23B"/></g>',
  };
  // smooth curve through points (Catmull-Rom), sampled
  function spline(ps, step) {
    if (ps.length < 2) return ps.slice();
    const out = [];
    for (let i = 0; i < ps.length - 1; i++) {
      const p0 = ps[Math.max(0, i - 1)], p1 = ps[i], p2 = ps[i + 1], p3 = ps[Math.min(ps.length - 1, i + 2)];
      const n = Math.max(2, Math.ceil(Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) / step));
      for (let k = 0; k < n; k++) {
        const t = k / n, t2 = t * t, t3 = t2 * t;
        out.push([0.5 * (2 * p1[0] + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
          0.5 * (2 * p1[1] + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3)]);
      }
    }
    out.push(ps[ps.length - 1]);
    return out;
  }
  function stones(line, rand, gap) {
    let o = '', acc = 0;
    for (let i = 1; i < line.length; i++) {
      acc += Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]);
      if (acc < gap) continue;
      acc = 0;
      const [x, y] = line[i], r = 7.5 + rand() * 3, ox = (rand() - 0.5) * 4;
      o += '<ellipse cx="' + (x + ox).toFixed(1) + '" cy="' + (y + 1.6).toFixed(1) + '" rx="' + r.toFixed(1) + '" ry="' + (r * 0.55).toFixed(1) + '" fill="#B9AB8B"/><ellipse cx="' + (x + ox).toFixed(1) + '" cy="' + y.toFixed(1) + '" rx="' + r.toFixed(1) + '" ry="' + (r * 0.55).toFixed(1) + '" fill="' + (rand() < 0.5 ? '#EEE4CE' : '#E6DBC2') + '"/>';
    }
    return o;
  }

  function scene(placed, cells, seed) {
    let gx0 = Infinity, gy0 = Infinity, gx1 = -Infinity, gy1 = -Infinity;
    cells.forEach((v, k) => { const [x, y] = k.split(',').map(Number); gx0 = Math.min(gx0, x); gy0 = Math.min(gy0, y); gx1 = Math.max(gx1, x + 1); gy1 = Math.max(gy1, y + 1); });
    const PAD = 900; // the meadow reaches well past the screen edge at any zoom
    const raw = (x, y) => [(x - y) * TW / 2, (x + y) * TH / 2];
    const cs = [raw(gx0, gy0), raw(gx1, gy0), raw(gx0, gy1), raw(gx1, gy1)];
    const minX = Math.min(...cs.map((c) => c[0])) - PAD, minY = Math.min(...cs.map((c) => c[1])) - PAD;
    const W = Math.ceil(Math.max(...cs.map((c) => c[0])) + PAD - minX), H = Math.ceil(Math.max(...cs.map((c) => c[1])) + PAD - minY);
    const P = (x, y, z) => { const r = raw(x, y); return [r[0] - minX, r[1] - minY - (z || 0)]; };
    const rand = rng(seed);
    const entries = Array.from(cells.entries()).map(([k, v]) => { const [x, y] = k.split(',').map(Number); return { x, y, v }; });
    // where each plant stands: its lot, loosened a little
    const spot = new Map();
    entries.forEach((e) => { if (e.v.p) { const r = rng(e.v.p.id || (e.x + ',' + e.y)); spot.set(e.v.p, P(e.x + 0.5 + (r() - 0.5) * 0.26, e.y + 0.5 + (r() - 0.5) * 0.26, LIFT)); } });
    const nearPlant = (x, y, d) => { for (const q of spot.values()) if (Math.hypot((q[0] - x) / 1.4, q[1] - y) < d) return true; return false; };
    const o = [];
    o.push('<defs>' +
      '<pattern id="lwild" patternUnits="userSpaceOnUse" width="46" height="34"><path d="M6 20 q2 -7 4 0 M12 20 q2 -6 4 0 M28 8 q2 -6 4 0 M33 30 q2 -7 4 0" stroke="#A3BD7C" stroke-width="1.6" fill="none"/><circle cx="22" cy="26" r="1.6" fill="#E9D98F"/></pattern>' +
      '<pattern id="lmow" patternUnits="userSpaceOnUse" width="40" height="40" patternTransform="rotate(-31)"><rect width="40" height="20" fill="#fff" opacity=".07"/></pattern>' +
      '<filter id="lfog" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="26"/></filter>' +
      '<filter id="lsoft" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="18"/></filter>' +
      '<filter id="lwisp" x="-30%" y="-200%" width="160%" height="500%"><feGaussianBlur stdDeviation="7"/></filter>' +
      '<mask id="lfogmask" maskUnits="userSpaceOnUse" x="0" y="0" width="' + W + '" height="' + H + '"><rect width="' + W + '" height="' + H + '" fill="#fff"/><g filter="url(#lfog)">' +
      entries.map((e) => { const c = P(e.x + 0.5, e.y + 0.5); return '<ellipse cx="' + c[0].toFixed(0) + '" cy="' + c[1].toFixed(0) + '" rx="' + (TW * 0.85).toFixed(0) + '" ry="' + (TH * 0.85).toFixed(0) + '" fill="#000"/>'; }).join('') +
      '</g></mask></defs>');
    // the countryside: meadow with tall grass, wildflowers and the odd tree, on and on
    o.push('<rect width="' + W + '" height="' + H + '" fill="#B9CF92"/><rect width="' + W + '" height="' + H + '" fill="url(#lwild)"/>');
    const wild = [];
    const L0 = P(gx0, gy0), L1 = P(gx1, gy1), LXa = P(gx0, gy1)[0], LXb = P(gx1, gy0)[0];
    for (let i = 0; i < 260; i++) {
      const x = LXa - 500 + rand() * (LXb - LXa + 1000), y = L0[1] - 400 + rand() * (L1[1] - L0[1] + 800), r = rand();
      if (nearPlant(x, y, 70)) continue;
      if (r < 0.1) wild.push([y, treeSvg(x, y, 0.9 + rand() * 0.5, rand)]);
      else if (r < 0.16) wild.push([y, pineSvg(x, y, 0.9 + rand() * 0.5, rand)]);
      else if (r < 0.3) wild.push([y, flowers(x, y, rand, 5, 30)]);
      else wild.push([y, tuft(x, y, '#93AF69')]);
    }
    wild.sort((a, b) => a[0] - b[0]).forEach((w) => o.push(w[1]));
    // trails between districts, wandering across the meadow
    const mids = placed.map((q, di) => { const es = entries.filter((e) => e.v.di === di && e.v.t === 'lot'); const xs = es.map((e) => e.x + 0.5), ys = es.map((e) => e.y + 0.5); return P(xs.reduce((a, b) => a + b, 0) / xs.length, ys.reduce((a, b) => a + b, 0) / ys.length, LIFT); });
    for (let i = 1; i < mids.length; i++) {
      let j = 0, bd = Infinity; for (let k = 0; k < i; k++) { const d = Math.hypot(mids[i][0] - mids[k][0], mids[i][1] - mids[k][1]); if (d < bd) { bd = d; j = k; } }
      const a = mids[i], b = mids[j], m = [(a[0] + b[0]) / 2 + (rand() - 0.5) * 90, (a[1] + b[1]) / 2 + (rand() - 0.5) * 60];
      o.push(stones(spline([a, m, b], 4), rand, 21));
    }
    // each district: a rounded lawn of overlapping mounds, a lip of darker grass below
    placed.forEach((q, di) => {
      const es = entries.filter((e) => e.v.di === di && e.v.t !== 'path');
      const c = LAWN[di % LAWN.length];
      const blob = (dy, fill, k) => es.map((e) => { const p = P(e.x + 0.5, e.y + 0.5, LIFT); return '<ellipse cx="' + p[0].toFixed(1) + '" cy="' + (p[1] + dy).toFixed(1) + '" rx="' + (TW * k * (e.v.t === 'lot' ? 0.66 : 0.56)).toFixed(1) + '" ry="' + (TH * k * (e.v.t === 'lot' ? 0.66 : 0.56)).toFixed(1) + '" fill="' + fill + '"/>'; }).join('');
      o.push('<g>' + blob(LIFT + 3, '#2E3B1F" opacity=".10', 1.06) + blob(LIFT, c[2], 1) + '</g>');
      o.push('<g>' + blob(0, c[0], 1) + '</g>');
      // light dapples
      es.forEach((e) => { if (rand() < 0.5) { const p = P(e.x + 0.3 + rand() * 0.4, e.y + 0.3 + rand() * 0.4, LIFT); o.push('<ellipse cx="' + p[0].toFixed(1) + '" cy="' + p[1].toFixed(1) + '" rx="' + (16 + rand() * 18).toFixed(1) + '" ry="' + (6 + rand() * 6).toFixed(1) + '" fill="' + c[1] + '"/>'); } });
    });
    // the trail through each district, passing in front of every plant
    placed.forEach((q, di) => {
      const ps = Array.from(spot.entries()).filter(([p]) => entries.find((e) => e.v.p === p).v.di === di).map(([, xy]) => [xy[0], xy[1] + 26]);
      if (ps.length < 2) return;
      ps.sort((a, b) => a[1] - b[1]);
      const tour = [ps.shift()];
      while (ps.length) { const last = tour[tour.length - 1]; let bi = 0, bd = Infinity; ps.forEach((p, i) => { const d = Math.hypot(p[0] - last[0], p[1] - last[1]); if (d < bd) { bd = d; bi = i; } }); tour.push(ps.splice(bi, 1)[0]); }
      o.push(stones(spline(tour, 4), rand, 19));
    });
    // on the lawns: trees, bushes, flowers and each district's props
    const decor = [];
    const lawnSpots = entries.filter((e) => e.v.t === 'lawn');
    lawnSpots.forEach((e) => {
      const p = P(e.x + 0.25 + rand() * 0.5, e.y + 0.25 + rand() * 0.5, LIFT);
      if (nearPlant(p[0], p[1], 62)) return;
      const r = rand();
      if (r < 0.2) decor.push([p[1], treeSvg(p[0], p[1], 1.05 + rand() * 0.45, rand)]);
      else if (r < 0.26) decor.push([p[1], pineSvg(p[0], p[1], 1 + rand() * 0.4, rand)]);
      else if (r < 0.42) decor.push([p[1], bushSvg(p[0], p[1], 1.25 + rand() * 0.3, rand)]);
      else if (r < 0.62) decor.push([p[1], flowers(p[0], p[1], rand)]);
      else decor.push([p[1], tuft(p[0], p[1], '#86B656') + tuft(p[0] + 9, p[1] + 3, '#86B656')]);
    });
    const kinds = Object.keys(PROPS);
    placed.forEach((q, di) => {
      const pool = lawnSpots.filter((e) => e.v.di === di);
      const n = Math.min(pool.length, 1 + Math.floor(q.d.ps.length / 4));
      const order = kinds.slice().sort(() => rand() - 0.5).filter((k) => k !== 'pond' || q.d.ps.length >= 5);
      for (let i = 0; i < n; i++) {
        const e = pool[Math.floor(rand() * pool.length)];
        const p = P(e.x + 0.5, e.y + 0.5, LIFT);
        if (nearPlant(p[0], p[1], 66)) continue;
        decor.push([p[1] + 1, PROPS[order[i % order.length]](p[0], p[1], rand)]);
      }
    });
    // a soft dirt ring for each plant to stand in
    spot.forEach((xy) => decor.push([xy[1] - 1, '<ellipse cx="' + xy[0].toFixed(1) + '" cy="' + (xy[1] + 3).toFixed(1) + '" rx="27" ry="11" fill="#2E3B1F" opacity=".12"/><ellipse cx="' + xy[0].toFixed(1) + '" cy="' + (xy[1] + 1).toFixed(1) + '" rx="23" ry="9" fill="#9B7A57"/><ellipse cx="' + xy[0].toFixed(1) + '" cy="' + xy[1].toFixed(1) + '" rx="20" ry="7.5" fill="#7A5B40"/>']));
    decor.sort((a, b) => a[0] - b[0]).forEach((d) => o.push(d[1]));
    // haze over the countryside you haven't reached, soft at the edge of your land
    o.push('<rect width="' + W + '" height="' + H + '" fill="#EEF2EC" opacity=".42" mask="url(#lfogmask)"/>');
    for (let i = 0; i < 10; i++) { const x = LXa - 200 + rand() * (LXb - LXa + 400), y = L0[1] - 100 + rand() * (L1[1] - L0[1] + 200); o.push('<ellipse cx="' + x.toFixed(0) + '" cy="' + y.toFixed(0) + '" rx="' + (90 + rand() * 70).toFixed(0) + '" ry="8" fill="#fff" opacity=".45" filter="url(#lwisp)"/>'); }
    // cloud shadows drifting slowly over everything
    for (let i = 0; i < 3; i++) { const y = L0[1] + (i + 0.5) * (L1[1] - L0[1]) / 3; o.push('<ellipse class="lcloud" style="animation-delay:-' + (i * 31) + 's" cx="' + (LXa - 300).toFixed(0) + '" cy="' + y.toFixed(0) + '" rx="190" ry="70" fill="#1E3A1A" opacity=".08" filter="url(#lsoft)"/>'); }
    return { svg: '<svg xmlns="' + NS + '" width="' + W + '" height="' + H + '" viewBox="0 0 ' + W + ' ' + H + '" aria-hidden="true">' + o.join('') + '</svg>', W, H, P, spot, mids, landX: [LXa, LXb] };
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
    cells.forEach((v, k) => { if (v.p) { const [x, y] = k.split(',').map(Number); v.p.gx = x; v.p.gy = y; spots.push({ p: v.p, di: v.di, xy: sc.spot.get(v.p) }); } });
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
      try { RV.plant.water(el); } catch (err) { /* only a flourish */ }
      card.replaceChildren(h('div', { class: 'lgrab', 'aria-hidden': 'true' }), ...cardFor(p).filter(Boolean));
      card.hidden = false;
      requestAnimationFrame(() => card.classList.add('up'));
      // glide to a standard closeness, the plant in the space above the card
      const xy = sc.spot.get(p);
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
    // the garden's visitors stay near the plant they came for (or wander a district), drawn as in the classic garden
    const VSIZE = { hum: 40, rabbit: 46, fox: 58, bluebird: 40, squirrel: 44, frog: 40, owl: 54, deer: 66, ladybug: 26, snake: 54, snail: 32, robin: 42, geese: 70, bees: 44, quail: 62 };
    try {
      const here = S.settings.visitorsHere || {}, vis = G.hereAsVis(here);
      const COATN = Object.fromEntries((G.COATS || []).map(([c, n]) => [c, n]));
      const VN = Object.fromEntries(G.VISITORS.map(([k, n]) => [k, n]));
      const vr = rng('vis' + now.toDateString());
      Object.keys(here).forEach((k) => {
        if (!VN[k] || !RV.critters) return;
        const kind = G.visitorKey(vis, k);
        const ref = typeof vis[k] === 'string' ? spots.find((sp) => sp.p.x.it.rv.id === vis[k]) : null;
        const at = ref || spots[Math.floor(vr() * spots.length)];
        if (!at) return;
        const side = vr() < 0.5 ? -1 : 1;
        const el = h('span', { class: 'land-vis', 'aria-label': 'Visitor: ' + (COATN[kind] || VN[k]), role: 'img', style: { left: (at.xy[0] + side * (36 + vr() * 14)) + 'px', top: (at.xy[1] + 10 + vr() * 12) + 'px' } });
        el.appendChild(RV.critters.make(kind, { size: Math.round((VSIZE[k] || 44) * 0.9), still: G.resting ? G.resting(k, now) : false }));
        world.appendChild(el);
      });
    } catch (err) { /* visitors are a flourish */ }
    const br = rng('fly' + live.length);
    for (let i = 0; i < Math.min(5, 1 + Math.floor(spots.length / 6)); i++) {
      const at = spots[Math.floor(br() * spots.length)];
      if (!at) break;
      const b = h('span', { class: 'land-fly', 'aria-hidden': 'true', style: { left: (at.xy[0] - 40 + br() * 80) + 'px', top: (at.xy[1] - 90 - br() * 40) + 'px', animationDelay: '-' + (br() * 9).toFixed(1) + 's', '--fc': ['#F2CB3C', '#F0A3B0', '#FFFDF9', '#9CC3E6'][i % 4] } });
      world.appendChild(b);
    }
    const sky = G.skyOf(now);
    world.appendChild(h('div', { class: 'land-light ' + sky, 'aria-hidden': 'true' }));
    if (sky === 'night' || sky === 'dusk') {
      const fr = rng('ff');
      for (let i = 0; i < 18; i++) { const at = spots[Math.floor(fr() * spots.length)]; if (!at) break; world.appendChild(h('span', { class: 'land-ff', 'aria-hidden': 'true', style: { left: (at.xy[0] - 70 + fr() * 140) + 'px', top: (at.xy[1] - 70 + fr() * 80) + 'px', animationDelay: '-' + (fr() * 6).toFixed(1) + 's' } })); }
    }
    // a wooden sign at the top corner of each district, above the plants so it always reads
    placed.forEach((q, di) => {
      // on the lawn at the district's top edge, clear of the plants
      let top = null;
      cells.forEach((v, k) => { if (v.di !== di || v.t !== 'lawn') return; const [x, y] = k.split(',').map(Number); const pp = sc.P(x + 0.5, y + 0.5, LIFT); if (spots.some((sp) => Math.hypot(sp.xy[0] - pp[0], sp.xy[1] - pp[1]) < 60)) return; if (!top || pp[1] < top[1] || (pp[1] === top[1] && Math.abs(pp[0] - sc.mids[di][0]) < Math.abs(top[0] - sc.mids[di][0]))) top = pp; });
      if (!top) { const m = sc.mids[di]; top = [m[0], m[1] - 120]; }
      const p = top;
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
    const PICKZ = 0.85; // the closeness a tapped plant glides to
    const ZMAX = 1.0; // close enough to read faces and names; any closer and the plants get too big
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
    requestAnimationFrame(() => { if (camMemo) { z = camMemo.z; tx = camMemo.tx; ty = camMemo.ty; clamp(); apply(); } else frameCells((v) => v.di === 0, 0.74); });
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
