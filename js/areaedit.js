/* RV app: the area editor (v2.50; v2.66 opens on one area; v2.71 works on the Areas page's own map). Given an area
   it opens on it: its shape to change in place (drag a corner, tap a dot on a side to add one, tap a corner to remove
   it), or, with no shape yet, zoomed to its contacts (shown stronger) to draw around them, its name already set.
   Given none, a new shape is drawn and named at the end, on the bar. Tap the map to drop a corner; press and hold
   for a magnifier that shows exactly where the corner lands, and let go to drop it (dragging a corner shows it too).
   Corners snap onto neighbouring shapes, and whatever still crosses a neighbour is trimmed off on close and on save,
   so shapes never overlap. A glass bar at the foot holds the words and Cancel / Done; a chip at the top Redraw or
   Undo corner. Pure geometry lives in js/areas.js; the map comes from the Areas page (js/gmap.js view). */
(function (root) {
  'use strict';
  const RV = (root.RV = root.RV || {});

  let current = null; // the open editor, so a second open is ignored
  const HOLD_MS = 380, LOUPE = 120, LOUPE_ZOOM = 2;

  // at: { map (a loaded MapLibre map), host (the element over the map), area, onClose(result) } where result is
  // { area, saved } (saved false on Cancel)
  function open(at) {
    if (current) return current;
    at = at || {};
    if (!at.map || !at.host) return null;
    const { h } = RV.dom;
    const UI = RV.ui, ST = RV.store, A = RV.areas, GEO = RV.geo, GM = RV.gmap;
    const S = ST.S, lbl = UI.lbl, word = lbl('neighborhood').toLowerCase();
    if (typeof navigator !== 'undefined' && navigator.onLine === false) { UI.toast('Drawing ' + word + 's needs a connection.'); return null; }

    let map = at.map;
    const mapEl = map.getContainer();
    const tools = h('div', { class: 'ae-tools' });
    const loupe = h('canvas', { class: 'ae-loupe', hidden: true, 'aria-hidden': 'true', width: LOUPE * 2, height: LOUPE * 2 });
    const panel = h('div', { class: 'ae-panel' });
    const box = h('section', { class: 'aedit', role: 'group', 'aria-label': at.area ? 'Editing ' + at.area : 'New ' + word }, panel);
    at.host.append(tools, loupe, box);
    document.body.classList.add('aedit-on');

    let alive = true, labels = [], handles = [], mode = 'draw', saved = null;
    let draft = null; // { pts, holes, closed, editing (shape id), area (name or ''), note, hist: [] }
    let lastDragEnd = 0, noClickUntil = 0, after = null, nameVal = '', nameErr = '';
    const offs = []; // listeners to take off on close
    const on = (el, ev, fn, o) => { el.addEventListener(ev, fn, o); offs.push(() => el.removeEventListener(ev, fn, o)); };
    const live = () => S.rvs.filter((r) => !r.deletedAt && !RV.logic.isClosed(S.settings, r));
    const shapes = () => A.list(S.settings);
    const others = () => shapes().filter((s) => !draft || s.id !== draft.editing);
    const mine = (r) => !!(draft && draft.area && A.key(r.neighborhood) === A.key(draft.area));
    const countIn = (name) => live().filter((r) => A.key(r.neighborhood) === A.key(name)).length;
    const people = (n) => n + ' ' + (n === 1 ? 'person' : 'people');
    const r6 = (v) => Math.round(v * 1e6) / 1e6;
    const uid = () => 'as' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    const join = (xs) => (xs.length < 2 ? xs.join('') : xs.slice(0, -1).join(', ') + ' and ' + xs[xs.length - 1]);

    function close() {
      if (!alive) return;
      alive = false; current = null;
      clearMarkers();
      for (const m of labels) m.remove();
      for (const f of offs) f();
      if (map) {
        map.off('click', onMapClick);
        for (const id of ['ae-draft-line', 'ae-draft-fill', 'ae-pins', 'ae-pins-halo', 'ae-areas-line', 'ae-areas-fill']) if (map.getLayer(id)) map.removeLayer(id);
        for (const id of ['ae-draft', 'ae-areas', 'ae-pins']) if (map.getSource(id)) map.removeSource(id);
        map.dragPan.enable();
      }
      map = null;
      if (release) release();
      tools.remove(); loupe.remove(); box.remove();
      document.body.classList.remove('aedit-on');
      if (at.onClose) at.onClose({ area: saved || (draft && draft.area) || '', saved: !!saved });
      if (after) after();
    }
    on(root, 'hashchange', close);
    // v2.71.3: the phone's Back leaves the editor without saving, and stays on the Areas page
    const release = RV.back ? RV.back.add(() => close(), () => alive) : null;
    on(root, 'keydown', (e) => { if (e.key === 'Escape' && !e.target.closest('input')) cancel(); });

    // ---------- map ----------
    const fc = (features) => ({ type: 'FeatureCollection', features });
    const ring = (pts) => pts.concat([pts[0]]);
    function areasData() {
      return fc(others().map((s) => ({
        type: 'Feature', properties: { id: s.id, name: s.area, color: A.colorOf(S.settings, s.area) },
        geometry: { type: 'Polygon', coordinates: [ring(s.pts)].concat((s.holes || []).map(ring)) } })));
    }
    function pinsData() {
      return fc(live().map((r) => ({ r, p: GEO.pointOf(r) })).filter((x) => x.p).map((x) => ({ type: 'Feature', properties: { mine: mine(x.r) ? 1 : 0 }, geometry: { type: 'Point', coordinates: [x.p.lng, x.p.lat] } })));
    }
    function draftData() {
      if (!draft || !draft.pts.length) return fc([]);
      const f = [];
      if (draft.closed && draft.pts.length >= 3) f.push({ type: 'Feature', properties: { k: 'poly' }, geometry: { type: 'Polygon', coordinates: [ring(draft.pts)] } });
      else if (draft.pts.length >= 2) f.push({ type: 'Feature', properties: { k: 'line' }, geometry: { type: 'LineString', coordinates: draft.pts } });
      return fc(f);
    }
    function paintMap() {
      if (!map || !map.getSource('ae-areas')) return;
      map.getSource('ae-areas').setData(areasData());
      map.getSource('ae-draft').setData(draftData());
      map.getSource('ae-pins').setData(pinsData());
      for (const m of labels) m.remove();
      labels = others().map((s) => {
        const c = s.pts.reduce((a, p) => [a[0] + p[0] / s.pts.length, a[1] + p[1] / s.pts.length], [0, 0]);
        const el = h('span', { class: 'ae-label', style: { color: A.colorOf(S.settings, s.area) } }, s.area);
        return new root.maplibregl.Marker({ element: el }).setLngLat(c).addTo(map);
      });
    }
    function paintDraft() { if (map && map.getSource('ae-draft')) map.getSource('ae-draft').setData(draftData()); }
    // where to look first: the shape being changed, else the area's contacts, else where the caller was
    function startView() {
      if (draft && draft.pts.length) return A.bounds(draft.pts);
      if (draft && draft.area) { const b = A.bounds(live().filter(mine).map((r) => GEO.pointOf(r)).filter(Boolean)); if (b) return b; }
      return A.bounds([].concat(...shapes().map((s) => s.pts)).concat(live().map((r) => GEO.pointOf(r)).filter(Boolean)));
    }

    // snapping in screen pixels against the other shapes
    function snapLL(ll) {
      const p = map.project(ll);
      const os = others().map((s) => ({ name: s.area, px: s.pts.map((q) => { const v = map.project(q); return [v.x, v.y]; }) }));
      const s = A.snap([p.x, p.y], os);
      const u = s.snap ? map.unproject([s.x, s.y]) : (ll.lng != null ? ll : { lng: ll[0], lat: ll[1] });
      return { ll: [r6(u.lng), r6(u.lat)], snap: s.snap, of: s.of };
    }
    const snapNote = (s) => (s.snap === 'corner' ? 'Snapped to a corner of ' + s.of + '.' : s.snap === 'edge' ? 'Snapped onto the edge of ' + s.of + '.' : '');

    // ---------- the magnifier: what is under the finger, twice as big, with a cross where the corner lands ----------
    function showLoupe(x, y) {
      if (!map) return;
      const src = map.getCanvas(), wrap = mapEl.getBoundingClientRect(), hb = at.host.getBoundingClientRect();
      const dpr = src.width / (src.clientWidth || 1), R = LOUPE / 2 / LOUPE_ZOOM;
      const c = loupe.getContext('2d'), W = loupe.width, k = W / LOUPE;
      loupe.hidden = false;
      // above the finger, or below it near the top edge; kept on screen sideways
      const top = y - LOUPE - 36 < 6 ? y + 36 : y - LOUPE - 36;
      loupe.style.left = (wrap.left - hb.left + Math.max(6, Math.min(wrap.width - LOUPE - 6, x - LOUPE / 2))) + 'px';
      loupe.style.top = (wrap.top - hb.top + top) + 'px';
      const s = snapLL(map.unproject([x, y]));
      const sp = map.project(s.ll);
      c.save(); c.clearRect(0, 0, W, W);
      c.beginPath(); c.arc(W / 2, W / 2, W / 2 - 2 * k, 0, Math.PI * 2); c.clip();
      c.fillStyle = '#EFEAE0'; c.fillRect(0, 0, W, W);
      try { c.drawImage(src, (x - R) * dpr, (y - R) * dpr, 2 * R * dpr, 2 * R * dpr, 0, 0, W, W); } catch (e) { /* the map's picture isn't readable */ }
      const cx = W / 2 + (sp.x - x) * LOUPE_ZOOM * k, cy = W / 2 + (sp.y - y) * LOUPE_ZOOM * k;
      c.strokeStyle = s.snap ? '#3F6B48' : '#1F1D1A'; c.lineWidth = 2.5 * k; c.lineCap = 'round';
      c.beginPath(); c.moveTo(cx - 14 * k, cy); c.lineTo(cx - 5 * k, cy); c.moveTo(cx + 5 * k, cy); c.lineTo(cx + 14 * k, cy);
      c.moveTo(cx, cy - 14 * k); c.lineTo(cx, cy - 5 * k); c.moveTo(cx, cy + 5 * k); c.lineTo(cx, cy + 14 * k); c.stroke();
      c.fillStyle = s.snap ? '#3F6B48' : '#1F1D1A'; c.beginPath(); c.arc(cx, cy, 2.5 * k, 0, Math.PI * 2); c.fill();
      c.restore();
      c.strokeStyle = 'rgba(31, 29, 26, .35)'; c.lineWidth = 2 * k; c.beginPath(); c.arc(W / 2, W / 2, W / 2 - 2 * k, 0, Math.PI * 2); c.stroke();
      loupe.classList.toggle('snapping', !!s.snap);
      return s;
    }
    const hideLoupe = () => { loupe.hidden = true; };
    // press and hold on the map (while drawing): the magnifier follows the finger, and letting go drops the corner
    function holdToPlace() {
      let timer = 0, start = null, holding = false, last = null;
      const pos = (e) => { const r = mapEl.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
      const end = (drop) => {
        clearTimeout(timer); timer = 0;
        if (!holding) return;
        holding = false; hideLoupe();
        if (map) { map.dragPan.enable(); }
        noClickUntil = Date.now() + 500;
        if (drop && last && map) addCorner(snapLL(map.unproject(last)));
      };
      on(mapEl, 'pointerdown', (e) => {
        if (!e.isPrimary || mode !== 'draw' || !draft || draft.closed || e.target.closest('.ae-h, .ae-mid')) return;
        start = pos(e); last = start;
        clearTimeout(timer);
        timer = setTimeout(() => { timer = 0; if (!map || !alive) return; holding = true; map.dragPan.disable(); map.stop(); showLoupe(last[0], last[1]); if (navigator.vibrate) navigator.vibrate(8); }, HOLD_MS);
      });
      on(mapEl, 'pointermove', (e) => {
        if (!e.isPrimary || !start) return;
        const p = pos(e);
        if (!holding) { if (timer && Math.hypot(p[0] - start[0], p[1] - start[1]) > 8) { clearTimeout(timer); timer = 0; } return; }
        e.preventDefault(); last = p; showLoupe(p[0], p[1]);
      });
      // touch: a finger holding still must not scroll or open the phone's own menu
      on(mapEl, 'touchmove', (e) => { if (holding) e.preventDefault(); }, { passive: false });
      on(mapEl, 'contextmenu', (e) => e.preventDefault());
      on(mapEl, 'pointerup', (e) => { if (e.isPrimary) { end(true); start = null; } });
      on(mapEl, 'pointercancel', () => { end(false); start = null; });
    }

    // ---------- handles: corners (drag to move, tap to remove) and side dots (drag to add a corner) ----------
    function clearMarkers() { for (const m of handles) m.remove(); handles = []; }
    const loupeAt = (m) => { if (!map) return; const p = map.project(m.getLngLat()); showLoupe(p.x, p.y); };
    function renderHandles() {
      clearMarkers();
      if (!map || !draft) return;
      const lib = root.maplibregl;
      draft.pts.forEach((p, i) => {
        const first = i === 0 && !draft.closed && draft.pts.length >= 3;
        const el = h('button', { class: 'ae-h' + (first ? ' first' : '') + (draft.snaps && draft.snaps[i] ? ' snapped' : ''), type: 'button',
          'aria-label': first ? 'First corner: tap to close the shape' : draft.closed ? 'Corner ' + (i + 1) + ': drag to move, tap to remove' : 'Corner ' + (i + 1) });
        el.addEventListener('click', (e) => {
          e.stopPropagation();
          if (Date.now() - lastDragEnd < 400) return;
          if (first) { closeShape(); return; }
          if (!draft.closed) return;
          if (draft.pts.length <= 3) { setNote('A shape needs at least three corners.'); return; }
          remember(); draft.pts.splice(i, 1); draft.snaps.splice(i, 1); draft.note = 'Corner removed.'; changed();
        });
        const m = new lib.Marker({ element: el, draggable: true }).setLngLat(p).addTo(map);
        m.on('dragstart', () => remember());
        m.on('drag', () => { const s = snapLL(m.getLngLat()); draft.pts[i] = s.ll; draft.snaps[i] = !!s.snap; draft.note = snapNote(s); paintDraft(); el.classList.toggle('snapped', !!s.snap); paintPanel(); loupeAt(m); });
        m.on('dragend', () => { lastDragEnd = Date.now(); hideLoupe(); changed(); });
        handles.push(m);
      });
      if (!draft.closed) return;
      draft.pts.forEach((p, i) => {
        const q = draft.pts[(i + 1) % draft.pts.length];
        const mid = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
        const el = h('button', { class: 'ae-mid', type: 'button', 'aria-label': 'Tap or drag to add a corner here' });
        el.addEventListener('click', (e) => {
          e.stopPropagation();
          if (Date.now() - lastDragEnd < 400) return;
          remember(); draft.pts.splice(i + 1, 0, mid); draft.snaps.splice(i + 1, 0, false); draft.note = 'Corner added: drag it into place.'; changed();
        });
        const m = new lib.Marker({ element: el, draggable: true }).setLngLat(mid).addTo(map);
        let at2 = -1;
        m.on('dragstart', () => { remember(); at2 = i + 1; draft.pts.splice(at2, 0, mid); draft.snaps.splice(at2, 0, false); });
        m.on('drag', () => { if (at2 < 0) return; const s = snapLL(m.getLngLat()); draft.pts[at2] = s.ll; draft.snaps[at2] = !!s.snap; draft.note = s.snap ? snapNote(s) : 'New corner: drag it into place.'; paintDraft(); paintPanel(); loupeAt(m); });
        m.on('dragend', () => { lastDragEnd = Date.now(); hideLoupe(); changed(); });
        handles.push(m);
      });
    }
    function remember() { draft.hist.push({ pts: draft.pts.map((p) => p.slice()), snaps: draft.snaps.slice(), closed: draft.closed }); if (draft.hist.length > 50) draft.hist.shift(); }
    function undo() {
      const last = draft && draft.hist.pop();
      if (!last) return;
      draft.pts = last.pts; draft.snaps = last.snaps; draft.closed = last.closed; draft.note = ''; changed();
    }
    function setNote(t) { draft.note = t; paintPanel(); }
    function changed() { paintDraft(); renderHandles(); paintPanel(); }

    // ---------- drawing ----------
    function startDraw(o) {
      draft = { pts: [], snaps: [], closed: false, editing: o.editing || null, area: o.area || '', note: '', hist: [] };
      mode = 'draw'; paintAll();
    }
    function addCorner(s) {
      if (!draft || draft.closed) return;
      remember(); draft.pts.push(s.ll); draft.snaps.push(!!s.snap); draft.note = snapNote(s); changed();
    }
    async function closeShape() {
      if (!draft || draft.pts.length < 3) return;
      const t = await trimmed();
      if (t === undefined) return;
      remember();
      if (!t) { draft.note = 'That shape sits inside other ' + word + 's. Draw it where no ' + word + ' is yet.'; paintPanel(); draft.hist.pop(); return; }
      draft.pts = t.pts; draft.snaps = t.pts.map(() => false); draft.holes = t.holes; draft.closed = true;
      draft.note = t.trimmed.length ? 'Trimmed where it crossed ' + join(t.trimmed) + '.' + (t.pieces > 1 ? ' Kept the biggest piece.' : '') : '';
      changed();
    }
    // the draft with every other shape cut out; undefined when the library couldn't load
    async function trimmed() {
      let pc;
      try { pc = await A.loadClip(); } catch (e) { UI.toast('Could not check for overlaps. Check your connection.'); return undefined; }
      const t = A.trim(draft.pts, others(), pc);
      return t && Object.assign(t, { pts: t.pts.map((p) => [r6(p[0]), r6(p[1])]), holes: t.holes.map((r) => r.map((p) => [r6(p[0]), r6(p[1])])) });
    }
    // v2.66: whether the closed shape takes in the area's contacts (or, for a new one, how many it takes in)
    function insideLine() {
      if (!draft || !draft.closed || draft.pts.length < 3) return '';
      const shape = { pts: draft.pts, holes: draft.holes || [] };
      const placed = live().map((r) => ({ r, p: GEO.pointOf(r) })).filter((x) => x.p);
      if (draft.area) {
        const theirs = placed.filter((x) => mine(x.r));
        if (!theirs.length) return '';
        const n = theirs.filter((x) => A.inside(x.p, shape)).length;
        if (theirs.length === 1) return n ? draft.area + '’s contact is inside.' : draft.area + '’s contact is outside the shape.';
        if (n === theirs.length) return 'All ' + n + ' of ' + draft.area + '’s contacts are inside.';
        return (n ? n + ' of ' : 'None of ') + draft.area + '’s ' + theirs.length + ' contacts ' + (n === 1 ? 'is' : 'are') + ' inside.';
      }
      const n = placed.filter((x) => A.inside(x.p, shape)).length;
      return n ? n + ' ' + (n === 1 ? 'contact is' : 'contacts are') + ' inside.' : '';
    }

    // ---------- saving ----------
    async function save(area) {
      const t = await trimmed();
      if (t === undefined) return false;
      if (!t) { UI.toast('That shape sits inside other ' + word + 's.'); return false; }
      const list = (S.settings.areaShapes || []).filter((s) => s.id !== draft.editing && A.key(s.area) !== A.key(area));
      list.push({ id: draft.editing || uid(), area, pts: t.pts, holes: t.holes, at: new Date().toISOString() });
      ST.saveSettings((s) => {
        s.areaShapes = list;
        if (!ST.neighborhoods().some((n) => A.key(n) === A.key(area))) s.lists.neighborhoods = RV.util.uniq(s.lists.neighborhoods.concat(area));
      });
      if (t.trimmed.length) UI.toast('Trimmed where it crossed ' + join(t.trimmed));
      // contacts whose pin is inside can join it, once the editor has closed
      const m = A.moves(S.settings, live(), GEO.pointOf, [area]);
      if (m.move.length && RV.areasPage) after = () => RV.areasPage.sort([area], at.onSorted);
      saved = area;
      close();
      return true;
    }
    // v2.71: a new shape is named on the bar (T on the canvas): a name of an area with no shape gives it this shape
    const free = () => ST.neighborhoods().filter((n) => !A.shapeOf(S.settings, n));
    function saveNamed() {
      const name = String(nameVal || '').trim().replace(/\s+/g, ' ');
      if (!name) { nameErr = 'Type a name.'; paintPanel(); return; }
      const same = ST.neighborhoods().find((n) => A.key(n) === A.key(name));
      if (same && A.shapeOf(S.settings, same)) { nameErr = same + ' already has a shape. Pick another name.'; paintPanel(); return; }
      save(same || name);
    }

    // ---------- an existing shape ----------
    function editShape(id) {
      const s = shapes().find((x) => x.id === id);
      if (!s) return;
      draft = { pts: s.pts.map((p) => p.slice()), snaps: s.pts.map(() => false), holes: s.holes || [], closed: true, editing: s.id, area: s.area, note: '', hist: [] };
      mode = 'shape'; paintAll();
    }
    async function removeShape() {
      const name = draft.area;
      if (!(await UI.confirmDialog({ title: 'Remove the shape for ' + name + '?', message: 'The ' + word + ' and its contacts stay as they are.', confirmText: 'Remove shape', danger: true }))) return;
      ST.saveSettings((st) => { st.areaShapes = A.removed(st.areaShapes || [], name); });
      UI.toast('Removed the shape for ' + name);
      saved = null; draft.area = name; close();
    }

    // ---------- the bar and the chip at the top ----------
    // Cancel: from a redraw back to the shape as it was; otherwise close without saving
    function cancel() { if (mode === 'draw' && draft && draft.editing) editShape(draft.editing); else close(); }
    const unchanged = () => { const s0 = draft.editing && shapes().find((x) => x.id === draft.editing); return !!s0 && JSON.stringify(s0.pts) === JSON.stringify(draft.pts); };
    function done() {
      if (!draft) return;
      if (!draft.closed) { if (draft.pts.length >= 3) closeShape(); return; }
      if (!draft.area) { saveNamed(); return; }
      if (mode === 'shape' && unchanged()) { saved = draft.area; close(); return; }
      save(draft.area);
    }
    function paintHead() {
      const chip = (t, fn, ic, dis, cls) => h('button', { class: 'ae-chip' + (cls ? ' ' + cls : ''), type: 'button', disabled: !!dis, onclick: fn }, ic ? RV.dom.icon(ic, 16) : null, t);
      if (mode === 'shape') tools.replaceChildren(chip('Redraw', () => startDraw({ editing: draft.editing, area: draft.area }), 'shape'));
      else if (!draft.closed) tools.replaceChildren(chip('Undo corner', undo, 'undo', !draft.hist.length));
      else tools.replaceChildren(chip('Undo', undo, 'undo', !draft.hist.length));
    }
    function paintPanel() {
      if (!draft) return;
      paintHead();
      const n = draft.pts.length;
      const theirs = draft.area ? live().filter(mine).filter((r) => GEO.pointOf(r)).length : 0;
      const title = draft.area || 'New ' + word;
      let msg, good = false;
      if (mode === 'shape') { const il = insideLine(); msg = draft.note || 'Drag a corner to move it. Tap a small dot to add one, a corner to remove it.'; good = !draft.note && !!il; if (good) msg = il; }
      else if (draft.closed) { const il = insideLine(); msg = draft.note || il || 'Shape closed.'; good = !draft.note && !!il; }
      else msg = draft.note || (!n ? (theirs ? 'Tap around ' + draft.area + '’s ' + (theirs === 1 ? 'contact' : theirs + ' contacts') + ' to drop corners.' : 'Tap the map to drop corners.') : n < 3 ? 'Keep tapping to add corners.' : 'Tap Done, or the first corner, to close it.');
      const hint = mode === 'shape' ? (good ? 'Drag a corner to move it. Tap a small dot to add one, a corner to remove it.' : '')
        : !draft.closed ? 'Press and hold to place a corner exactly. Corners snap onto the ' + word + 's next to it.' : '';
      const btn = (t, fn, cls, dis) => h('button', { class: 'btn' + (cls ? ' ' + cls : ''), type: 'button', disabled: !!dis, onclick: fn }, t);
      const naming = draft.closed && !draft.area;
      // typing the name: don't rebuild the field under the finger (a pin placed meanwhile repaints the bar)
      const typing = panel.querySelector('.ae-name');
      if (naming && typing && typing === document.activeElement) { const e = panel.querySelector('.ae-err'); if (e) e.textContent = nameErr; return; }
      const parts = [];
      if (naming) {
        const input = h('input', { type: 'text', class: 'ae-name', value: nameVal, placeholder: 'e.g. Cherry Hill', autocomplete: 'off', 'aria-label': 'Name this ' + word,
          oninput: (e) => { nameVal = e.target.value; if (nameErr) { nameErr = ''; err.textContent = ''; } } });
        const err = h('div', { class: 'ae-err', role: 'alert' }, nameErr);
        const fr = free();
        parts.push(h('form', { class: 'ae-nameform', onsubmit: (e) => { e.preventDefault(); saveNamed(); } },
          h('label', { class: 'ae-namelbl' }, h('span', null, 'Name this ' + word), input),
          fr.length ? h('div', { class: 'ae-free', 'aria-label': word + 's with no shape yet' }, fr.slice(0, 6).map((x) => h('button', { class: 'ae-freebtn', type: 'button', onclick: () => { nameVal = x; nameErr = ''; paintPanel(); } }, x))) : null,
          err,
          h('p', { class: 'ae-msg' + (good ? ' good' : ''), 'aria-live': 'polite' }, msg),
          h('div', { class: 'ae-btns' }, btn('Keep drawing', undo), h('button', { class: 'btn primary', type: 'submit' }, 'Save'))));
      } else {
        parts.push(h('div', { class: 'ae-top' }, h('b', { class: 'ae-title' }, title),
          mode === 'shape' ? h('button', { class: 'link-quiet ae-rmshape', type: 'button', onclick: removeShape }, 'Remove shape') : null));
        parts.push(h('p', { class: 'ae-msg' + (good ? ' good' : ''), 'aria-live': 'polite' }, msg));
        if (hint) parts.push(h('p', { class: 'ae-hint' }, hint));
        parts.push(h('div', { class: 'ae-btns' }, btn(draft.closed && mode !== 'shape' ? 'Keep drawing' : 'Cancel', draft.closed && mode !== 'shape' ? undo : cancel),
          btn(draft.closed && mode !== 'shape' ? 'Save' : 'Done', done, 'primary', !draft.closed && n < 3)));
      }
      panel.replaceChildren(...parts);
    }
    function paintAll() { paintPanel(); paintMap(); renderHandles(); }

    // the area given: its shape, else a fresh drawing with its name set; none: a new shape, named at the end
    const given = at.area ? A.shapeOf(S.settings, at.area) : null;
    if (given) { draft = { pts: given.pts.map((p) => p.slice()), snaps: given.pts.map(() => false), holes: given.holes || [], closed: true, editing: given.id, area: given.area, note: '', hist: [] }; mode = 'shape'; }
    else draft = { pts: [], snaps: [], closed: false, editing: null, area: at.area || '', note: '', hist: [] };
    holdToPlace();
    const onMapClick = (e) => {
      if (Date.now() < noClickUntil) return;
      if (mode === 'draw' && draft && !draft.closed) addCorner(snapLL(e.lngLat));
    };
    map.on('click', onMapClick);
    map.addSource('ae-pins', { type: 'geojson', data: pinsData() });
    map.addSource('ae-areas', { type: 'geojson', data: areasData() });
    map.addSource('ae-draft', { type: 'geojson', data: fc([]) });
    map.addLayer({ id: 'ae-areas-fill', type: 'fill', source: 'ae-areas', paint: { 'fill-color': ['get', 'color'], 'fill-opacity': 0.12 } });
    map.addLayer({ id: 'ae-areas-line', type: 'line', source: 'ae-areas', paint: { 'line-color': ['get', 'color'], 'line-width': 2, 'line-opacity': 0.6 } });
    // the area's own contacts stand out, so it's clear what to draw around
    map.addLayer({ id: 'ae-pins-halo', type: 'circle', source: 'ae-pins', filter: ['==', ['get', 'mine'], 1], paint: { 'circle-radius': 16, 'circle-color': '#B4583A', 'circle-opacity': 0.18 } });
    map.addLayer({ id: 'ae-pins', type: 'circle', source: 'ae-pins', paint: { 'circle-radius': ['case', ['==', ['get', 'mine'], 1], 7, 5], 'circle-color': ['case', ['==', ['get', 'mine'], 1], '#B4583A', '#9C968B'], 'circle-stroke-color': '#FFFDF9', 'circle-stroke-width': ['case', ['==', ['get', 'mine'], 1], 2.5, 1.5] } });
    map.addLayer({ id: 'ae-draft-fill', type: 'fill', source: 'ae-draft', filter: ['==', ['get', 'k'], 'poly'], paint: { 'fill-color': '#B4583A', 'fill-opacity': 0.2 } });
    map.addLayer({ id: 'ae-draft-line', type: 'line', source: 'ae-draft', paint: { 'line-color': '#9A4A30', 'line-width': 3 } });
    paintAll();
    // where to look: the shape, else the area's contacts, else everything; nothing at all: where you are
    requestAnimationFrame(() => {
      if (!map) return;
      map.resize();
      const b = startView();
      const pad = { top: 80, bottom: (box.offsetHeight || 200) + 40, left: 40, right: 40 };
      if (b && (b[1][0] - b[0][0] > 1e-5 || b[1][1] - b[0][1] > 1e-5)) map.fitBounds(b, { padding: pad, maxZoom: 16.5, duration: 500 });
      else if (b) map.easeTo({ center: b[0], zoom: 16.5, padding: pad, duration: 500 });
      else if (navigator.geolocation) navigator.geolocation.getCurrentPosition((p) => { if (map) map.jumpTo({ center: [p.coords.longitude, p.coords.latitude], zoom: 15 }); }, () => {}, { timeout: 8000, maximumAge: 600000 });
    });
    // contacts with only an address get their map point now
    if (GM.placeMissing) GM.placeMissing(() => { if (map && map.getSource('ae-pins')) map.getSource('ae-pins').setData(pinsData()); paintPanel(); }, () => alive);

    current = { close, cancel, el: box, map: () => map, _draft: () => draft, _mode: () => mode, _loupe: (x, y) => showLoupe(x, y), _hide: hideLoupe };
    box.aeditApi = current; // for tests
    return current;
  }

  RV.areaEdit = { open };
})(typeof window !== 'undefined' ? window : globalThis);
