/* RV app: the garden map (v2.18). Every RV's plant standing where they live, on OpenStreetMap data
   (OpenFreeMap vector tiles) drawn by MapLibre in Groundwork colours. Geotagged records sit at their exact
   spot; the rest are placed once from their saved address (dashed ring). Directions hand off to Google
   or Apple Maps. Needs a connection for the streets; MapLibre itself is bundled in vendor/maplibre. */
(function (root) {
  'use strict';
  const RV = (root.RV = root.RV || {});

  const STYLE_URL = 'https://tiles.openfreemap.org/styles/positron';
  const LIB_JS = 'vendor/maplibre/maplibre-gl.js', LIB_CSS = 'vendor/maplibre/maplibre-gl.css';

  // Groundwork colours for the base map. Light and dark.
  const THEMES = {
    light: { bg: '#EFEAE0', water: '#CFE0F2', park: '#D9E7CF', land: '#ECE6DA', building: '#E5DED2', road: '#FFFFFF', roadCase: '#DDD6C8', minor: '#F8F6F1', rail: '#D6D0C4', text: '#6B6862', halo: '#EFEAE0', boundary: '#CBC4B6', plot: '#E3E8D6', plotLine: '#B4BE9C' },
    dark: { bg: '#1A1A17', water: '#22304A', park: '#1F2A1E', land: '#1F1F1B', building: '#262622', road: '#3A3833', roadCase: '#2B2A26', minor: '#302F2A', rail: '#34332E', text: '#B5B0A5', halo: '#1A1A17', boundary: '#3E3C36', plot: '#2A3027', plotLine: '#59654E' },
  };
  // Restyle any OpenMapTiles-schema style: our colours, shops and bus stops hidden, street names kept.
  function restyle(style, dark) {
    const c = THEMES[dark ? 'dark' : 'light'];
    const out = JSON.parse(JSON.stringify(style));
    out.layers = (out.layers || []).filter((l) => !/^(poi|aerodrome|airport|building)/.test(l['source-layer'] || '') && !/poi|housenumber|aeroway|building/i.test(l.id));
    for (const l of out.layers) {
      const id = l.id.toLowerCase(), sl = (l['source-layer'] || '').toLowerCase();
      l.paint = l.paint || {};
      if (l.type === 'background') { l.paint['background-color'] = c.bg; continue; }
      if (l.type === 'fill' || l.type === 'fill-extrusion') {
        const key = l.type === 'fill' ? 'fill-color' : 'fill-extrusion-color';
        if (sl === 'water' || id.includes('water')) l.paint[key] = c.water;
        else if (/park|wood|grass|landcover|green|forest|scrub|cemetery/.test(id + sl)) l.paint[key] = c.park;
        else if (sl === 'building' || id.includes('building')) l.paint[key] = c.building;
        else l.paint[key] = c.land;
        if (l.type === 'fill') delete l.paint['fill-outline-color'];
        if (l.type === 'fill-extrusion') { l.type = 'fill'; l.paint = { 'fill-color': c.building }; }
        continue;
      }
      if (l.type === 'line') {
        if (sl === 'water' || sl === 'waterway' || id.includes('water')) l.paint['line-color'] = c.water;
        else if (sl === 'transportation') {
          if (/rail|transit/.test(id)) l.paint['line-color'] = c.rail;
          else if (/casing|outline/.test(id)) l.paint['line-color'] = c.roadCase;
          else if (/minor|service|path|track|pedestrian/.test(id)) l.paint['line-color'] = c.minor;
          else l.paint['line-color'] = c.road;
        } else if (sl === 'boundary') l.paint['line-color'] = c.boundary;
        else l.paint['line-color'] = c.roadCase;
        continue;
      }
      if (l.type === 'symbol') {
        l.paint['text-color'] = c.text; l.paint['text-halo-color'] = c.halo; l.paint['text-halo-width'] = 1.2;
        delete l.paint['icon-color'];
      }
    }
    return out;
  }

  // Load MapLibre once, on first use.
  let libP = null;
  function loadLib() {
    if (root.maplibregl) return Promise.resolve(root.maplibregl);
    if (libP) return libP;
    libP = new Promise((resolve, reject) => {
      const css = document.createElement('link'); css.rel = 'stylesheet'; css.href = LIB_CSS; document.head.appendChild(css);
      const s = document.createElement('script'); s.src = LIB_JS; s.async = true;
      s.onload = () => (root.maplibregl ? resolve(root.maplibregl) : reject(new Error('Map library missing')));
      s.onerror = () => { libP = null; reject(new Error('Map library could not load')); };
      document.head.appendChild(s);
    });
    return libP;
  }
  let styleCache = null;
  async function baseStyle() {
    if (styleCache) return styleCache;
    const r = await fetch(STYLE_URL, { headers: { Accept: 'application/json' } });
    if (!r.ok) throw new Error('Map style unavailable');
    styleCache = await r.json();
    return styleCache;
  }
  const isDark = () => {
    const t = document.documentElement.getAttribute('data-theme');
    return t === 'dark' || (t !== 'light' && root.matchMedia && root.matchMedia('(prefers-color-scheme: dark)').matches);
  };

  // Look up addresses for records that have no geotag, one a second (OpenStreetMap's limit), while the map is open.
  let queueRunning = false;
  async function placeMissing(onPlaced, isOpen) {
    if (queueRunning) return;
    queueRunning = true;
    try {
      const ST = RV.store, GEO = RV.geo;
      const live = () => ST.S.rvs.filter((r) => !r.deletedAt && !RV.logic.isClosed(ST.S.settings, r));
      const near = GEO.centerOf(live());
      for (const rv of live().filter(GEO.needsLookup)) {
        if (!isOpen()) break;
        const pt = await GEO.forward(rv.address, near);
        if (pt === undefined) break; // offline or service trouble: try again next time
        const cur = ST.rvById(rv.id);
        if (!cur || GEO.addrKey(cur) !== GEO.addrKey(rv)) continue;
        cur.approx = pt ? { q: GEO.addrKey(rv), lat: pt.lat, lng: pt.lng } : { q: GEO.addrKey(rv), fail: true };
        // v2.50: a contact with no area joins the area whose shape its point falls in
        if (pt && !cur.neighborhood && RV.areas) { const a = RV.areas.areaAt(ST.S.settings, pt); if (a) cur.neighborhood = a; }
        // v2.62: an address edited offline moves to the area its new spot is in (unless the area was picked by hand)
        let moved = null;
        if (cur.addrCheck) {
          const hand = cur.addrCheck === 'hand';
          delete cur.addrCheck;
          if (pt && !hand && RV.areas) { const a = RV.areas.areaAt(ST.S.settings, pt); if (a && a !== cur.neighborhood) { moved = { old: cur.neighborhood || '', a }; cur.neighborhood = a; } }
        }
        ST.persistRv(cur);
        if (moved) { const id = cur.id; RV.ui.toast('Moved ' + cur.name + ' to ' + moved.a, { seconds: 6, actions: [{ label: 'Undo', fn: () => ST.updateRv(id, { neighborhood: moved.old }) }] }); }
        if (pt) onPlaced(cur);
        await new Promise((r) => setTimeout(r, 1100));
      }
    } finally { queueRunning = false; }
  }

  // Where the map was last left, and where you last were, for this session. Opening the map again (after a
  // contact, say) goes back to lastView; a fresh start zooms in on you, or shows every pin when location is off.
  let lastView = null, lastHere = null;
  // v2.67 (sandbox): an area to open on, set by showArea (tapping an area on the Areas page)
  let focusNext = null;
  const HERE_FRESH = 2 * 60 * 1000;
  const PICKZ = 16.5; // v2.65: the closeness a tapped plant glides to, the same every time (about street level)

  // The map view for Contacts. items: store items; returns {el, refresh, destroy}.
  // v2.70: opts.areas: the Areas page's own map (no All/Today chip or Edit areas; opens on every shape; a tapped area's card
  // stays on this page); opts.onCard(up) when a card comes or goes; opts.onChange() after a change made on a card
  function view(items, opts) {
    opts = opts || {};
    const { h, icon } = RV.dom;
    const UI = RV.ui, L = RV.logic, G = RV.garden, P = RV.plant, S = RV.store.S;
    const box = h('div', { class: 'gmap', role: 'region', 'aria-label': 'Map of your contacts' });
    const msg = h('div', { class: 'gmap-msg', hidden: true });
    const card = h('div', { class: 'gcard', hidden: true });
    // the toggle: everyone, or just who to see today (the same people as Home's Today)
    let todayOnly = false, map = null, open = true, markers = new Map(), you = null, sel = null;
    const todayIds = () => new Set(L.todaySet(RV.store.items(), new Date()).map((i) => i.rv.id));
    const live = () => RV.store.items().filter((i) => i.att.state !== 'closed').map((it) => ({ it, st: G.forItem(it, S.settings, new Date()) })).filter((x) => x.st.form);
    const chip = h('button', { class: 'gmap-chip', type: 'button', 'aria-pressed': 'false', onclick: () => { todayOnly = !todayOnly; paintChip(); paintMarkers(); } });
    const locate = h('button', { class: 'gmap-loc', type: 'button', 'aria-label': 'Show where I am', onclick: () => findMe() }, icon('navigation', 18));
    // v2.66: Edit areas opens the Areas page (rename, merge, draw); the shapes themselves always show on the map
    // v2.71: a dark labelled chip in the top row, beside All · N (it was a small pill by the other controls)
    const editAreas = RV.areasPage && !opts.areas ? h('a', { class: 'gmap-areas', href: '#/areas' }, icon('shape', 18), 'Edit ' + UI.lbl('neighborhood').toLowerCase() + 's') : null;
    const topRow = opts.areas ? null : h('div', { class: 'gmap-top' }, chip, editAreas);
    function paintChip() {
      const today = todayIds();
      const n = live().filter((x) => today.has(x.it.rv.id) && RV.geo.pointOf(x.it.rv)).length;
      chip.textContent = todayOnly ? 'Today · ' + n : 'All · ' + live().filter((x) => RV.geo.pointOf(x.it.rv)).length;
      chip.setAttribute('aria-pressed', String(todayOnly)); chip.classList.toggle('on', todayOnly);
    }
    function pick(x) {
      if (sel) sel.classList.remove('sel');
      if (selArea) { selArea = ''; paintAreaFocus(); }
      const m = markers.get(x.it.rv.id); sel = m ? m.getElement() : null; if (sel) sel.classList.add('sel');
      if (opts.onCard) opts.onCard(true);
      // v2.65: the glass status card (as in the garden), and the map glides to the same closeness every time,
      // the plant in the middle of the map the card leaves open
      const dirs = h('button', { class: 'btn', type: 'button', onclick: () => UI.openNav(UI.navTarget(x.it.rv)) }, icon('navigation', 16), 'Directions');
      if (RV.showStatus) RV.showStatus(card, x, new Date(), dirs, unpick);
      else { card.replaceChildren(h('div', { class: 'gct' }, h('b', null, x.it.rv.name)), h('a', { class: 'btn sm', href: '#/rv/' + x.it.rv.id }, 'Open'), dirs); card.hidden = false; }
      const pt = RV.geo.pointOf(x.it.rv);
      if (map && pt) {
        const br = box.getBoundingClientRect(), cr = card.getBoundingClientRect();
        const covered = coveredBy(br, cr); // how much of the map the card covers
        map.easeTo({ center: [pt.lng, pt.lat], zoom: PICKZ, padding: { top: 56, bottom: covered + 56 + 74, left: 0, right: 0 }, duration: 700 });
      }
    }
    // v2.70.1: where the card will rest, not where it is mid-slide (it rises from below, so its top read too low and the
    // shape was fitted partly under the card)
    function coveredBy(br) {
      const bottom = parseFloat(getComputedStyle(card).bottom) || 0; // the resting place; the slide is a transform
      const top = root.innerHeight - bottom - card.offsetHeight;
      return Math.max(0, Math.min(br.height - 120, br.bottom - top));
    }
    // v2.71.3: the phone's Back closes a plant's or an area's card instead of leaving the page
    if (RV.back) RV.back.watch(card, () => unpick());
    function unpick() { if (sel) sel.classList.remove('sel'); sel = null; selArea = ''; paintAreaFocus(); card.hidden = true; if (opts.onCard) opts.onCard(false); if (map) map.easeTo({ padding: { top: 0, bottom: 0, left: 0, right: 0 }, duration: 300 }); }
    // ---------- v2.66: areas on the map, like plants: always there (faint, under the pins), tap one for its card ----------
    let selArea = '', areaLabels = [];
    const A = RV.areas;
    const fcol = (features) => ({ type: 'FeatureCollection', features });
    const ringOf = (pts) => pts.concat([pts[0]]);
    function areasGeo() {
      return fcol((A ? A.list(S.settings) : []).map((s) => ({ type: 'Feature', properties: { name: s.area, color: A.colorOf(S.settings, s.area) },
        geometry: { type: 'Polygon', coordinates: [ringOf(s.pts)].concat((s.holes || []).map(ringOf)) } })));
    }
    function paintAreas() {
      if (!map || !A || !map.getSource('g-areas')) return;
      map.getSource('g-areas').setData(areasGeo());
      for (const m of areaLabels) m.remove();
      areaLabels = A.list(S.settings).map((s) => {
        const c = s.pts.reduce((a, p) => [a[0] + p[0] / s.pts.length, a[1] + p[1] / s.pts.length], [0, 0]);
        const el = h('button', { class: 'garea', type: 'button', style: { color: A.colorOf(S.settings, s.area) }, onclick: (e) => { e.stopPropagation(); pickArea(s.area); } }, s.area);
        return new root.maplibregl.Marker({ element: el }).setLngLat(c).addTo(map);
      });
      paintAreaFocus();
    }
    function paintAreaFocus() {
      if (!map || !map.getLayer('g-areas-line')) return;
      const on = ['==', ['get', 'name'], selArea];
      map.setPaintProperty('g-areas-fill', 'fill-opacity', selArea ? ['case', on, 0.16, 0.03] : 0.06);
      map.setPaintProperty('g-areas-line', 'line-opacity', selArea ? ['case', on, 0.95, 0.25] : 0.5);
      map.setPaintProperty('g-areas-line', 'line-width', selArea ? ['case', on, 2.5, 1.5] : 1.5);
      for (const m of areaLabels) m.getElement().classList.toggle('dim', !!selArea && m.getElement().textContent !== selArea);
    }
    // v2.69 (design-doc 96): everything for an area is on its card, the way a plant's is: See people, then Edit shape,
    // Rename, Merge and Remove; Rename, Merge and Remove open in place on the card, over the map (no sheet, no sketch)
    function areaCard(name, mode) {
      const AP = RV.areasPage, lw = UI.lbl('neighborhood').toLowerCase();
      const inIt = RV.store.items().filter((i) => i.att.state !== 'closed' && A.key(i.rv.neighborhood) === A.key(name));
      const lastV = inIt.reduce((m, i) => (i.entries || []).reduce((mm, e) => (!e.deletedAt && (e.type === 'visit' || e.type === 'nh') && Date.parse(e.at) > mm ? Date.parse(e.at) : mm), m), 0);
      const n = inIt.length, ppl = n + ' ' + (n === 1 ? 'person' : 'people');
      const grab = h('button', { class: 'gx scgrab', type: 'button', 'aria-label': 'Close', onclick: () => unpick() }, h('i'));
      const show = (m, arg) => { card.replaceChildren(...areaCard(name, m === 'main' ? null : arg ? { m, arg } : m)); };
      const pair = (go, label, danger) => h('div', { class: 'scb acx' },
        h('button', { class: 'btn', type: 'button', onclick: () => show('main') }, 'Cancel'),
        h('button', { class: 'btn primary' + (danger ? ' danger' : ''), type: 'submit' }, label));
      const head = (t, sub) => h('div', { class: 'sch' }, h('div', { class: 'scn' }, h('b', null, t), sub ? h('span', null, sub) : null));
      const after = (keep) => { paintAreas(); if (keep && A.shapeOf(S.settings, keep)) pickArea(keep); else unpick(); if (opts.onChange) opts.onChange(); };
      const m = mode && mode.m ? mode.m : mode;
      if (m === 'rename') {
        const inp = h('input', { type: 'text', class: 'acname', value: name, 'aria-label': 'Name', autocomplete: 'off' });
        setTimeout(() => { inp.focus(); inp.select(); }, 50);
        return [grab, h('form', { class: 'acform', onsubmit: (e) => {
          e.preventDefault();
          const v = AP.tidy(inp.value);
          if (!v || v === name) return show('main');
          const other = AP.clash(name, v);
          if (other) return show('clash', other);
          AP.applyMerge(name, v); UI.toast('Renamed to ' + v); selArea = v; after(v);
        } }, h('label', { class: 'aclbl' }, 'Name', inp), h('p', { class: 'acsub' }, 'Typing another ' + lw + '’s name offers to merge them.'), pair(null, 'Save'))];
      }
      if (m === 'clash') {
        const other = mode.arg;
        return [grab, h('form', { class: 'acform', onsubmit: (e) => { e.preventDefault(); AP.applyMerge(name, other); UI.toast('Merged into ' + other); after(other); } },
          head(other + ' is already an ' + lw, 'Merge ' + name + ' into ' + other + '? ' + (n ? 'Its ' + ppl + ' move there.' : 'Nobody is in it yet.')),
          pair(null, 'Merge'))];
      }
      if (m === 'merge') {
        const { look, others } = AP.mergeChoices(name);
        let pick = others[0];
        const note = h('p', { class: 'acsub' });
        const paintNote = () => { note.textContent = AP.shapeNote(name, pick); note.hidden = !note.textContent; };
        paintNote();
        return [grab, h('form', { class: 'acform', onsubmit: (e) => { e.preventDefault(); AP.applyMerge(name, pick); UI.toast('Merged into ' + pick); after(pick); } },
          head('Merge ' + name + ' into…', n ? 'Its ' + ppl + ' move over.' : 'Nobody is in it yet.'),
          h('fieldset', { class: 'aclist' }, h('legend', { class: 'sr' }, 'The ' + lw + ' to merge into'),
            others.map((o) => h('label', { class: 'acpick' },
              h('input', { type: 'radio', name: 'ac-into', value: o, checked: o === pick, onchange: () => { pick = o; paintNote(); } }),
              h('span', null, h('b', null, o), h('span', null, (o === look ? 'same as ' + name + '? · ' : '') + (AP.countIn(o) ? AP.countIn(o) + ' ' + (AP.countIn(o) === 1 ? 'person' : 'people') : 'no one yet') + ' · ' + (A.shapeOf(S.settings, o) ? 'has a shape' : 'no shape')))))),
          note, pair(null, 'Merge'))];
      }
      if (m === 'remove') {
        return [grab, h('form', { class: 'acform', onsubmit: (e) => { e.preventDefault(); AP.removeApply(name); UI.toast('Removed ' + name); after(null); } },
          head('Remove ' + name + '?', (n ? 'Its ' + ppl + ' stay in Groundwork, just without an ' + lw + '.' : 'Nobody is in it.') + ' The shape goes too.'),
          pair(null, 'Remove', true))];
      }
      const tile = (ic, label, fn) => h('button', { class: 'actile', type: 'button', onclick: fn }, icon(ic, 20), h('span', null, label));
      return [
        grab,
        head(name, (n ? ppl : 'No one yet') + (lastV ? ' · last visit ' + RV.util.relTime(lastV) : '')),
        h('a', { class: 'btn primary acsee', href: '#/rvs/area/' + encodeURIComponent(name) }, 'See people'),
        h('div', { class: 'actiles' },
          tile('shape', 'Edit shape', () => { unpick(); AP.draw(name, () => { paintAreas(); if (opts.onChange) opts.onChange(); }); }),
          tile('edit', 'Rename', () => show('rename')),
          RV.store.neighborhoods().length > 1 ? tile('shuffle', 'Merge', () => show('merge')) : null,
          tile('trash', 'Remove', () => show('remove'))),
        opts.areas ? h('button', { class: 'scall', type: 'button', onclick: () => unpick() }, 'All ' + lw + 's', icon('right', 16)) : h('a', { class: 'scall', href: '#/areas' }, 'All ' + lw + 's', icon('right', 16)),
      ];
    }
    function pickArea(name) {
      const s = A && A.shapeOf(S.settings, name);
      if (!s || !RV.areasPage) return;
      if (sel) sel.classList.remove('sel'); sel = null;
      selArea = s.area; paintAreaFocus();
      card.className = 'gcard scard acard2';
      card.replaceChildren(...areaCard(s.area));
      const tb = document.querySelector('.tabbar');
      card.style.bottom = (tb && !document.body.classList.contains('tabs-away') ? tb.offsetHeight : 0) + 'px';
      card.hidden = false; card.classList.remove('up'); void card.offsetHeight; card.classList.add('up');
      if (opts.onCard) opts.onCard(true);
      const b = A.bounds(s.pts);
      if (map && b) {
        const br = box.getBoundingClientRect(), cr = card.getBoundingClientRect();
        const covered = coveredBy(br, cr);
        map.fitBounds(b, { padding: { top: 60, bottom: covered + 40, left: 30, right: 30 }, maxZoom: 17, duration: 700 });
      }
    }
    function markerEl(x, pt) {
      const b = h('button', { class: 'gpin' + (pt.approx ? ' approx' : ''), type: 'button', 'aria-label': x.it.rv.name + ', ' + (x.st.word || L.shownName(S.settings, x.it.rv.stage)) + (pt.approx ? ', placed from the address' : '') });
      b.appendChild(P.make(x.st.form, x.st.care, { size: 'rw', buds: x.st.buds, flowers: x.st.flowers, still: false, vid: x.it.rv.id, kind: x.st.pkind }));
      b.addEventListener('click', (e) => { e.stopPropagation(); pick(x); });
      return b;
    }
    function paintMarkers(fit) {
      if (!map) return;
      const lib = root.maplibregl;
      const want = new Set(), today = todayIds();
      const pts = [];
      for (const x of live()) {
        const pt = RV.geo.pointOf(x.it.rv);
        if (!pt || (todayOnly && !today.has(x.it.rv.id))) continue;
        want.add(x.it.rv.id); pts.push(pt);
        const old = markers.get(x.it.rv.id);
        if (old) { old.setLngLat([pt.lng, pt.lat]); continue; }
        markers.set(x.it.rv.id, new lib.Marker({ element: markerEl(x, pt), anchor: 'bottom' }).setLngLat([pt.lng, pt.lat]).addTo(map));
      }
      for (const [id, m] of markers) if (!want.has(id)) { m.remove(); markers.delete(id); }
      paintChip();
      if (fit && pts.length) {
        if (pts.length === 1) map.jumpTo({ center: [pts[0].lng, pts[0].lat], zoom: 15 });
        else {
          const lngs = pts.map((p) => p.lng), lats = pts.map((p) => p.lat);
          map.fitBounds([[Math.min(...lngs), Math.min(...lats)], [Math.max(...lngs), Math.max(...lats)]], { padding: { top: 90, bottom: 120, left: 40, right: 40 }, maxZoom: 16, duration: 0 });
        }
      }
      if (!pts.length && !todayOnly && !opts.areas) { msg.textContent = 'Geotag a contact or add addresses to see them here.'; msg.hidden = false; } else msg.hidden = true;
    }
    function putYou(ll) {
      if (!map) return;
      if (!you) { const d = h('div', { class: 'gyou', 'aria-label': 'You are here' }, h('i')); you = new root.maplibregl.Marker({ element: d }).setLngLat(ll).addTo(map); } else you.setLngLat(ll);
    }
    // o.quiet: no toast on failure; o.move: false keeps the view (just moves the dot); o.done(ok)
    function findMe(o) {
      o = o || {};
      const fail = () => { if (!o.quiet) UI.toast('Could not get your location.'); if (o.done) o.done(false); };
      if (!navigator.geolocation || !map) return fail();
      navigator.geolocation.getCurrentPosition((p) => {
        if (!map) return;
        const ll = [p.coords.longitude, p.coords.latitude];
        lastHere = { ll, at: Date.now() };
        putYou(ll);
        if (o.move !== false) map.easeTo({ center: ll, zoom: Math.max(map.getZoom(), 15), duration: o.quiet ? 500 : 800 });
        if (o.done) o.done(true);
      }, fail, { enableHighAccuracy: !o.quiet, timeout: o.quiet ? 10000 : 15000, maximumAge: o.quiet ? 60000 : 0 });
    }
    const mapEl = h('div', { class: 'gmap-canvas' });
    box.append(...[mapEl, topRow, locate, msg, card].filter(Boolean));
    paintChip();
    (async () => {
      if (navigator.onLine === false) { msg.textContent = 'The map needs a connection.'; msg.hidden = false; return; }
      try {
        const lib = await loadLib();
        const style = restyle(await baseStyle(), isDark());
        if (!open) return;
        const hereOk = lastHere && Date.now() - lastHere.at < HERE_FRESH;
        const first = live().map((x) => RV.geo.pointOf(x.it.rv)).find(Boolean);
        // where to begin: the view you left, else where you are, else your first pin
        const fa = focusNext && A ? A.shapeOf(S.settings, focusNext) : null, fb = fa ? A.bounds(fa.pts) : null;
        const allB = opts.areas && !fb && A ? A.list(S.settings).reduce((u, x) => { const bb = A.bounds(x.pts); return bb ? (u ? [[Math.min(u[0][0], bb[0][0]), Math.min(u[0][1], bb[0][1])], [Math.max(u[1][0], bb[1][0]), Math.max(u[1][1], bb[1][1])]] : bb) : u; }, null) : null;
        const at = (allB ? { center: [(allB[0][0] + allB[1][0]) / 2, (allB[0][1] + allB[1][1]) / 2], zoom: 14 } : null) || (fb ? { center: [(fb[0][0] + fb[1][0]) / 2, (fb[0][1] + fb[1][1]) / 2], zoom: 15 } : null) || lastView || (hereOk ? { center: lastHere.ll, zoom: 15 } : null) || (first ? { center: [first.lng, first.lat], zoom: 13 } : { center: [-121.29, 37.96], zoom: 11 });
        let settled = !!(allB || fb || lastView || hereOk); // false: still looking for you, so pins may set the view
        map = new lib.Map({ container: mapEl, style, center: at.center, zoom: at.zoom, attributionControl: false, pitchWithRotate: false, dragRotate: false });
        // v2.71.2: the map credit as a small ⓘ at the bottom left (it opened as a wide strip under the + button)
        // (MapLibre opens it once the credit text arrives, which can be after load: fold it at load and when idle)
        map.addControl(new lib.AttributionControl({ compact: true }), 'bottom-left');
        const fold = () => { const a = mapEl.querySelector('.maplibregl-ctrl-attrib'); if (a) a.classList.remove('maplibregl-compact-show'); };
        map.once('load', fold); map.once('idle', fold);
        map.touchZoomRotate.disableRotation();
        map.on('click', (e) => {
          if (editingOn) return; // v2.71: the shape editor has the map
          if (!card.hidden) { unpick(); return; }
          const f = map.getLayer('g-areas-fill') ? map.queryRenderedFeatures(e.point, { layers: ['g-areas-fill'] })[0] : null;
          if (f) pickArea(f.properties.name);
        });
        map.on('moveend', () => { if (map && !opts.areas) { const c = map.getCenter(); lastView = { center: [c.lng, c.lat], zoom: map.getZoom() }; } });
        // a hand on the map ends the search for a starting view
        map.on('dragstart', () => { settled = true; });
        map.on('zoomstart', (e) => { if (e && e.originalEvent) settled = true; });
        map.on('load', () => {
          if (A) {
            map.addSource('g-areas', { type: 'geojson', data: areasGeo() });
            map.addLayer({ id: 'g-areas-fill', type: 'fill', source: 'g-areas', paint: { 'fill-color': ['get', 'color'], 'fill-opacity': 0.06 } });
            map.addLayer({ id: 'g-areas-line', type: 'line', source: 'g-areas', paint: { 'line-color': ['get', 'color'], 'line-width': 1.5, 'line-opacity': 0.5 } });
            paintAreas();
          }
          paintMarkers(false);
          if (allB) map.fitBounds(allB, { padding: { top: 60, bottom: 260, left: 40, right: 40 }, maxZoom: 16, duration: 0 });
          if (fb) { const n = focusNext; focusNext = null; pickArea(n); }
          else focusNext = null;
          if (hereOk) putYou(lastHere.ll);
          if (settled) findMe({ quiet: true, move: false }); // just refresh the dot
          else findMe({ quiet: true, done: (ok) => { if (!ok && !settled) paintMarkers(true); settled = true; } });
          placeMissing(() => paintMarkers(!settled && markers.size === 0), () => open);
          ready = true;
          if (opts.onReady) opts.onReady();
        });
      } catch (e) {
        msg.textContent = 'The map could not load. Check your connection and try again.'; msg.hidden = false;
      }
    })();
    // v2.71: the Areas page edits and draws shapes on this map (js/areaedit.js); while it does, the faint areas,
    // their labels, the plants and any card step aside (the editor draws its own)
    let editingOn = false, ready = false;
    function editing(on) {
      editingOn = !!on;
      if (on) unpick();
      box.classList.toggle('editing', editingOn);
      if (map && map.getLayer('g-areas-fill')) for (const id of ['g-areas-fill', 'g-areas-line']) map.setLayoutProperty(id, 'visibility', on ? 'none' : 'visible');
      if (!on) paintAreas();
    }
    box.gmapMap = () => map; // for tests
    box.gmapArea = (n) => pickArea(n); // for tests
    return { el: box, refresh() { paintMarkers(false); paintAreas(); }, pickArea, unpick, editing, map: () => map, ready: () => ready && !!map, destroy() { open = false; if (map) { map.remove(); map = null; } } };
  }

  // v2.70: open the Areas page's map on one area, its card up (false when that can't be shown: no shape)
  function showArea(name) {
    const A2 = RV.areas, S2 = RV.store.S;
    if (!A2 || !A2.shapeOf(S2.settings, name)) return false;
    focusNext = name;
    if (location.hash === '#/areas') { if (RV.app) RV.app.render(); } else location.hash = '#/areas';
    return true;
  }
  RV.gmap = { view, showArea, restyle, THEMES, loadLib, baseStyle, isDark, placeMissing, _view: () => lastView, _forget: () => { lastView = null; lastHere = null; } };
  if (typeof module !== 'undefined' && module.exports) module.exports = RV.gmap;
})(typeof window !== 'undefined' ? window : globalThis);
