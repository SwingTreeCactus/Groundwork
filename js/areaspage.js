/* RV app: the Areas page (v2.66). One full-screen place to manage areas: an overview of every shape, then each
   area with a small drawing of its shape (or a dashed tile and Draw), how many people are in it, and Merge on a
   name that looks like another ("Oakpark" and "Oak Park"). Tapping an area opens its options: Rename, Edit or
   Draw shape, Merge into another area, Remove. Reached from Edit areas on the Interested map and its Areas view,
   an area's card on the map, the menu, the area picker on a contact and Customize. Drawing happens in the
   full-screen editor (js/areaedit.js); the geometry is in js/areas.js. */
(function (root) {
  'use strict';
  const RV = (root.RV = root.RV || {});

  const ctx = () => {
    const { h, icon } = RV.dom;
    const UI = RV.ui, ST = RV.store, A = RV.areas;
    return { h, icon, UI, ST, A, S: ST.S, lbl: UI.lbl };
  };
  const word = () => RV.ui.lbl('neighborhood').toLowerCase();
  const people = (n) => (n ? n + ' ' + (n === 1 ? 'person' : 'people') : 'No one yet');
  const live = () => { const S = RV.store.S; return S.rvs.filter((r) => !r.deletedAt && !RV.logic.isClosed(S.settings, r)); };
  const countIn = (name) => { const A = RV.areas; return live().filter((r) => A.key(r.neighborhood) === A.key(name)).length; };
  // of two look-alike names, the one to keep: the one with a shape, else more people, else the one with a space
  // in it ("Oak Park" over "Oakpark"), else the first A to Z; the other offers Merge
  function keeper(a, b) {
    const A = RV.areas, S = RV.store.S;
    const sa = !!A.shapeOf(S.settings, a), sb = !!A.shapeOf(S.settings, b);
    if (sa !== sb) return sa ? a : b;
    const ca = countIn(a), cb = countIn(b);
    if (ca !== cb) return ca > cb ? a : b;
    const wa = /\s/.test(a), wb = /\s/.test(b);
    if (wa !== wb) return wa ? a : b;
    return a.localeCompare(b) <= 0 ? a : b;
  }
  const contactsIn = (name) => { const A = RV.areas; return live().filter((r) => A.key(r.neighborhood) === A.key(name)); };

  // ---------- drawings ----------
  const SVGNS = 'http://www.w3.org/2000/svg';
  function svgEl(tag, attrs) { const el = document.createElementNS(SVGNS, tag); for (const k in attrs) el.setAttribute(k, attrs[k]); return el; }
  // a small square drawing of one area's shape
  function thumb(name, size) {
    const { h, S, A } = ctx();
    const s = A.shapeOf(S.settings, name);
    size = size || 44;
    if (!s) return h('span', { class: 'athumb none', 'aria-hidden': 'true' }, RV.dom.icon('shape', 18));
    const sk = A.sketch([s], 100, 100, 12);
    const svg = svgEl('svg', { viewBox: '0 0 100 100', width: size, height: size, 'aria-hidden': 'true', class: 'athumb' });
    svg.appendChild(svgEl('path', { d: sk.paths[0], fill: A.colorOf(S.settings, name), 'fill-opacity': '.22', stroke: A.colorOf(S.settings, name), 'stroke-width': '3', 'stroke-linejoin': 'round', 'fill-rule': 'evenodd' }));
    return svg;
  }
  // every shape together, with the pins of the contacts inside them; null when nothing is drawn
  function overview(w, hgt, only) {
    const { S, A } = ctx();
    const shapes = A.list(S.settings).filter((s) => !only || A.key(s.area) === A.key(only));
    if (!shapes.length) return null;
    const pts = live().map((r) => RV.geo.pointOf(r)).filter((p) => p && shapes.some((s) => A.inside(p, s)));
    const sk = A.sketch(shapes, w, hgt, 14, pts);
    const svg = svgEl('svg', { viewBox: '0 0 ' + w + ' ' + hgt, preserveAspectRatio: 'xMidYMid meet', class: 'aover', 'aria-hidden': 'true' });
    shapes.forEach((s, i) => svg.appendChild(svgEl('path', { d: sk.paths[i], fill: A.colorOf(S.settings, s.area), 'fill-opacity': '.18', stroke: A.colorOf(S.settings, s.area), 'stroke-width': '2', 'stroke-linejoin': 'round', 'fill-rule': 'evenodd' })));
    sk.dots.forEach((d) => svg.appendChild(svgEl('circle', { cx: d[0].toFixed(1), cy: d[1].toFixed(1), r: '4', fill: '#B4583A', stroke: '#FFFDF9', 'stroke-width': '1.5' })));
    return svg;
  }

  // ---------- changes ----------
  function addArea(name) {
    const { ST, U } = { ST: RV.store, U: RV.util };
    ST.saveSettings((st) => { st.lists.neighborhoods = U.uniq(st.lists.neighborhoods.concat(name)); });
  }
  // from goes into to: its contacts move, its name goes, and its shape is kept only when to has none
  function applyMerge(from, to) {
    const { ST, A, U } = { ST: RV.store, A: RV.areas, U: RV.util };
    contactsIn(from).forEach((r) => ST.updateRv(r.id, { neighborhood: to }));
    ST.S.rvs.filter((r) => !r.deletedAt && r.neighborhood === from).forEach((r) => ST.updateRv(r.id, { neighborhood: to })); // archived too
    ST.saveSettings((st) => {
      st.lists.neighborhoods = U.uniq(st.lists.neighborhoods.filter((n) => A.key(n) !== A.key(from)).concat(to));
      st.areaShapes = A.renamed(st.areaShapes || [], from, to);
    });
  }
  // v2.69: the parts the map's area card uses too
  const tidy = (v) => String(v || '').trim().replace(/\s+/g, ' ');
  function clash(name, v) { const { ST, A } = ctx(); return ST.neighborhoods().find((n) => A.key(n) !== A.key(name) && A.key(n) === A.key(v)) || ''; }
  function mergeChoices(name) {
    const { ST, A } = ctx();
    const look = A.lookAlike(ST.neighborhoods(), name);
    return { look, others: ST.neighborhoods().filter((n) => A.key(n) !== A.key(name)).sort((a, b) => (b === look) - (a === look)) };
  }
  function shapeNote(name, pick) {
    const { S, A } = ctx();
    const a = !!A.shapeOf(S.settings, name), b = !!A.shapeOf(S.settings, pick);
    return a && b ? 'Both have a shape: ' + pick + '’s is kept.' : a ? name + '’s shape becomes ' + pick + '’s.' : '';
  }
  function removeApply(name) {
    const { ST, A } = ctx();
    ST.S.rvs.filter((r) => !r.deletedAt && A.key(r.neighborhood) === A.key(name)).forEach((r) => ST.updateRv(r.id, { neighborhood: '' }));
    ST.saveSettings((st) => { st.lists.neighborhoods = st.lists.neighborhoods.filter((x) => A.key(x) !== A.key(name)); st.areaShapes = A.removed(st.areaShapes || [], name); });
  }
  async function rename(name, after) {
    const { UI } = ctx();
    const v = tidy(await UI.textPrompt({ title: 'Rename ' + name, value: name, placeholder: 'Name' }));
    if (!v || v === name) return;
    const other = clash(name, v);
    if (other) {
      if (!(await UI.confirmDialog({ title: other + ' is already an ' + word(), message: 'Merge ' + name + ' into ' + other + '? ' + mergeLine(name), confirmText: 'Merge' }))) return;
      applyMerge(name, other); UI.toast('Merged into ' + other);
    } else { applyMerge(name, v); UI.toast('Renamed to ' + v); }
    if (after) after();
  }
  const mergeLine = (name) => { const n = countIn(name); return n ? 'Its ' + n + ' ' + (n === 1 ? 'contact moves' : 'contacts move') + ' there.' : 'Nobody is in it yet.'; };
  function merge(name, after) {
    const { h, UI } = ctx();
    const { look, others } = mergeChoices(name);
    if (!others.length) { UI.toast('There is no other ' + word() + ' to merge into.'); return; }
    let pick = others[0];
    const note = h('p', { class: 'muted small amnote' });
    const paintNote = () => { note.textContent = shapeNote(name, pick); note.hidden = !note.textContent; };
    paintNote();
    UI.sheet('Merge ' + name + ' into…', (close) => h('form', { class: 'amerge', onsubmit: (e) => {
      e.preventDefault(); close(); applyMerge(name, pick); UI.toast('Merged into ' + pick); if (after) after();
    } },
      h('p', { class: 'muted' }, mergeLine(name) + ' ' + name + ' goes away.'),
      h('fieldset', { class: 'amlist' }, h('legend', { class: 'sr' }, 'The ' + word() + ' to merge into'),
        others.map((n) => h('label', { class: 'ampick' + (n === look ? ' look' : '') },
          h('input', { type: 'radio', name: 'am-into', value: n, checked: n === pick, onchange: () => { pick = n; paintNote(); } }),
          h('span', { class: 'n' }, h('b', null, n), h('span', null, people(countIn(n)) + (n === look ? ' · looks like the same place' : '')))))),
      note,
      h('div', { class: 'actions' }, h('button', { class: 'btn', type: 'button', onclick: () => close() }, 'Cancel'), h('button', { class: 'btn primary', type: 'submit' }, 'Merge'))));
  }
  async function remove(name, after) {
    const { UI, ST, A } = ctx();
    const n = countIn(name);
    if (!(await UI.confirmDialog({ title: 'Remove ' + name + '?', message: (n ? n + ' ' + (n === 1 ? 'contact' : 'contacts') + ' will have no ' + word() + '.' : 'Nobody is in it.') + (A.shapeOf(ST.S.settings, name) ? ' Its shape goes too.' : ''), confirmText: 'Remove', danger: true }))) return;
    removeApply(name);
    UI.toast('Removed ' + name);
    if (after) after();
  }
  async function newArea(after) {
    const { UI, ST, A } = ctx();
    const v = String(await UI.textPrompt({ title: 'New ' + word(), placeholder: 'Name', okText: 'Add' }) || '').trim().replace(/\s+/g, ' ');
    if (!v) return;
    const same = ST.neighborhoods().find((n) => A.key(n) === A.key(v));
    if (same) { UI.toast(same + ' is already on the list'); return; }
    addArea(v);
    if (after) after();
  }
  // draw (or change) an area's shape in the full-screen editor; with no name, a new area named at the end
  function draw(name, after) {
    if (!RV.areaEdit) return;
    RV.areaEdit.open({ area: name || '', onClose: () => { if (after) after(); } });
  }

  // the options for one area: its shape, Rename, Edit or Draw shape, Merge, Remove
  // v2.69: a drawn area's options live on its card on the map (like a plant's); the sheet is for areas with no shape,
  // or when the map can't show (nobody in Interested yet, the garden switched off)
  function options(name, after) {
    const { h, icon, UI, ST, S, A } = ctx();
    const shaped = !!A.shapeOf(S.settings, name);
    if (shaped && RV.gmap && RV.gmap.showArea && navigator.onLine !== false && RV.gmap.showArea(name)) return;
    const look = A.lookAlike(ST.neighborhoods(), name);
    const opt = (ic, title, sub, fn, cls) => h('button', { class: 'opt aopt' + (cls ? ' ' + cls : ''), type: 'button', onclick: fn }, icon(ic, 20), h('div', null, h('div', null, title), sub ? h('div', { class: 'sub' }, sub) : null));
    UI.sheet(name, (close) => {
      const go = (fn) => () => { close(); fn(); };
      return h('div', { class: 'aopts' },
        h('p', { class: 'muted aoptsub' }, people(countIn(name)) + (shaped ? '' : ' · no shape yet')),
        h('div', { class: 'aoptlist' },
          opt('edit', 'Rename', 'Changes it on every contact and the map', go(() => rename(name, after))),
          opt('shape', shaped ? 'Edit shape' : 'Draw shape', shaped ? 'Opens the map on ' + name : 'Draw it on the map so contacts inside join it', go(() => draw(name, after))),
          ST.neighborhoods().length > 1 ? opt('shuffle', 'Merge into another ' + word(), look ? 'Looks like ' + look : mergeLine(name), go(() => merge(name, after))) : null,
          opt('trash', 'Remove ' + word(), countIn(name) ? countIn(name) + ' ' + (countIn(name) === 1 ? 'contact' : 'contacts') + ' will have no ' + word() : 'Nobody is in it', go(() => remove(name, after)), 'warn')));
    }, { noFocus: true });
  }

  // ---------- sorting contacts into areas (whose pin sits inside a different area's shape) ----------
  function sort(names, after) {
    const { h, UI, ST, S, A } = ctx();
    const m = A.moves(S.settings, live(), RV.geo.pointOf, names);
    if (!m.move.length) { UI.toast('Everyone is already in the right ' + word() + '.'); return; }
    const ticks = new Map(m.move.map((x) => [x.rv.id, true]));
    const go = h('button', { class: 'btn primary', type: 'submit' });
    const paintGo = () => { const n = [...ticks.values()].filter(Boolean).length; go.textContent = 'Move ' + n; go.disabled = !n; };
    paintGo();
    const one = names && names.length === 1 ? names[0] : '';
    const inCount = m.move.length + m.already;
    UI.sheet(one ? 'Sort into ' + one : 'Sort into ' + word() + 's', (closeS) => h('form', { class: 'ae-sort', onsubmit: (e) => {
      e.preventDefault();
      const chosen = m.move.filter((x) => ticks.get(x.rv.id));
      chosen.forEach((x) => ST.updateRv(x.rv.id, { neighborhood: x.to }));
      closeS();
      UI.toast('Moved ' + chosen.length + ' ' + (chosen.length === 1 ? 'contact' : 'contacts'));
      if (after) after();
    } },
      h('p', { class: 'muted' }, one ? inCount + ' ' + (inCount === 1 ? 'contact has its' : 'contacts have their') + ' pin inside ' + one + (m.already ? '. ' + m.already + ' ' + (m.already === 1 ? 'is' : 'are') + ' already there.' : '.') : m.move.length + ' ' + (m.move.length === 1 ? 'contact is' : 'contacts are') + ' inside a different ' + word() + '’s shape.'),
      h('div', { class: 'group ae-moves' }, m.move.map((x) => h('label', { class: 'ae-move' },
        h('input', { type: 'checkbox', checked: true, onchange: (e) => { ticks.set(x.rv.id, e.target.checked); paintGo(); } }),
        h('span', { class: 'n' }, h('b', null, x.rv.name), h('span', null, (x.from || 'No ' + word()) + ' → ', h('b', { class: 'to' }, x.to)))))),
      one && (m.outside.length || m.unplaced.length) ? h('div', { class: 'ae-left' }, h('div', { class: 'muted small' }, 'Left as they are'),
        h('div', { class: 'group' }, m.outside.map((r) => h('div', { class: 'ae-move' }, h('span', { class: 'n' }, h('b', null, r.name), h('span', null, one + ' · their pin is outside the shape')))),
          m.unplaced.map((r) => h('div', { class: 'ae-move' }, h('span', { class: 'n' }, h('b', null, r.name), h('span', null, 'Not on the map yet')))))) : null,
      h('div', { class: 'actions' }, h('button', { class: 'btn', type: 'button', onclick: () => closeS() }, 'Not now'), go)));
  }

  // ---------- the page ----------
  // v2.70 (design-doc 97): the page is the map. Every area's real shape on the streets, with your plants; tap one
  // for its card right here (See people, Edit shape, Rename, Merge, Remove). The list sits in a glass panel at the
  // foot that pulls up; Draw (a new area) is in the title bar. With no connection, the drawing comes back.
  function screen() {
    const { h, icon, ST, S, A, lbl } = ctx();
    const box = h('div', { class: 'apage amap' });
    const panel = h('section', { class: 'apanel', 'aria-label': 'Your ' + word() + 's' });
    const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
    let mapView = null, open = false;
    // fills the screen between the title bar and the tabs
    const fit = () => { const tb = document.querySelector('.tabbar'); box.style.bottom = (tb && !tb.hidden ? tb.offsetHeight : 0) + 'px'; };
    document.body.classList.add('amap-on');
    const pickRow = (n) => {
      if (A.shapeOf(S.settings, n) && mapView) { setOpen(false); mapView.pickArea(n); }
      else options(n, paint);
    };
    function setOpen(v) { open = v; panel.classList.toggle('open', v); }
    function paint() {
      const names = ST.neighborhoods();
      const rows = names.map((n) => {
        const shaped = !!A.shapeOf(S.settings, n);
        const look = A.lookAlike(names, n);
        const away = !!look && keeper(n, look) === look;
        const sub = people(countIn(n)) + (away ? ' · same as ' + look + '?' : shaped ? '' : ' · no shape yet');
        const act = away ? h('button', { class: 'btn sm amerge-btn', type: 'button', onclick: () => merge(n, paint) }, 'Merge')
          : !shaped ? h('button', { class: 'btn sm', type: 'button', onclick: () => draw(n, paint) }, 'Draw') : null;
        const col = shaped ? A.colorOf(S.settings, n) : '';
        return h('div', { class: 'arow' },
          h('button', { class: 'amain', type: 'button', onclick: () => pickRow(n) },
            h('span', { class: 'aswatch' + (shaped ? '' : ' none'), style: shaped ? { borderColor: col, background: col + '33' } : null }),
            h('span', { class: 't' }, h('b', null, n), h('span', null, sub))),
          act,
          h('button', { class: 'amore', type: 'button', 'aria-label': 'More for ' + n + ': rename, merge, remove', onclick: () => pickRow(n) }, icon('more', 20)));
      });
      const m = A.list(S.settings).length ? A.moves(S.settings, live(), RV.geo.pointOf) : { move: [] };
      const head = h('button', { class: 'aphead', type: 'button', 'aria-expanded': String(open), onclick: () => setOpen(!open) },
        h('i', { class: 'apgrab' }),
        h('span', { class: 'aptitle' }, h('b', null, names.length ? names.length + ' ' + word() + (names.length === 1 ? '' : 's') : 'No ' + word() + 's yet'),
          h('span', null, open ? 'Pull down for the map' : names.length > 3 ? 'Pull up for all' : '')));
      panel.replaceChildren(head, h('div', { class: 'apbody' }, ...[
        names.length ? h('div', { class: 'alist' }, rows) : h('p', { class: 'muted aempty' }, 'Draw one on the map, or add one by name.'),
        m.move.length ? h('button', { class: 'btn asort', type: 'button', onclick: () => sort(null, paint) }, 'Sort ' + m.move.length + ' ' + (m.move.length === 1 ? 'contact' : 'contacts') + ' into ' + word() + 's') : null,
        h('button', { class: 'btn anew', type: 'button', onclick: () => newArea(paint) }, icon('plus', 18), 'New ' + word()),
      ].filter(Boolean)));
      if (mapView) mapView.refresh();
    }
    // pull the panel up or down
    let y0 = null;
    panel.addEventListener('pointerdown', (e) => { if (e.target.closest('.aphead')) y0 = e.clientY; });
    panel.addEventListener('pointerup', (e) => { if (y0 == null) return; const d = e.clientY - y0; y0 = null; if (d < -30) setOpen(true); else if (d > 30) setOpen(false); });
    if (offline || !RV.gmap) {
      const pic = overview(360, 220);
      box.classList.add('aoff');
      box.append(h('div', { class: 'aovbox' + (pic ? '' : ' empty') }, pic || h('span', { class: 'aovempty' }, icon('shape', 26), h('span', null, 'Draw your ' + word() + 's on the map. Contacts inside a shape join it.'))),
        h('p', { class: 'muted small aofftext' }, 'The map needs a connection. Here’s a drawing of your ' + word() + 's.'), panel);
      setOpen(true);
    } else {
      mapView = RV.gmap.view(RV.store.items(), { areas: true, onCard: (up) => { panel.hidden = up; }, onChange: () => paint() });
      box.append(mapView.el, panel);
    }
    paint();
    const onResize = () => fit();
    root.addEventListener('resize', onResize);
    requestAnimationFrame(fit);
    const drawBtn = h('button', { class: 'btn sm adrawbtn', type: 'button', onclick: () => draw('', paint) }, icon('shape', 16), 'Draw');
    return { title: lbl('neighborhood') + 's', back: '#/rvs', el: box, update: paint, actions: [drawBtn],
      destroy: () => { document.body.classList.remove('amap-on'); root.removeEventListener('resize', onResize); if (mapView) { mapView.destroy(); mapView = null; } } };
  }

  RV.areasPage = { keeper, screen, options, rename, merge, remove, draw, sort, thumb, overview, applyMerge, newArea, countIn, tidy, clash, mergeChoices, shapeNote, removeApply, word };
})(typeof window !== 'undefined' ? window : globalThis);
