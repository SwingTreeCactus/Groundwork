/* RV app: the phone's Back closes what's open (v2.71.3, design-doc 99). A card, a sheet, the menu or the shape
   editor records a step in the browser's history while it's open, so Back closes it instead of leaving the page.
   Closed another way (a tap off it, a button), its step is taken off again, so Back never has to be pressed twice
   for nothing. A step left behind by a page change (a sheet whose button opened another page) is stepped past when
   Back comes to it. The steps keep the address as it is, so the router (hashchange) never sees them. */
(function (root) {
  'use strict';
  const RV = (root.RV = root.RV || {});
  const open = []; // { id, close, alive }, oldest first
  let skip = 0, seq = 0;
  // the app keeps scroll positions itself (js/app.js render); a step taken off must not make the browser jump
  try { history.scrollRestoration = 'manual'; } catch (e) { /* ignore */ }
  const cur = () => { try { return history.state && history.state.rvLayer; } catch (e) { return null; } };
  const isOpen = (id) => open.some((l) => l.id === id);

  // close(): what Back does; alive(): false once its element has left the page. Returns release(), to call when it
  // closes any other way.
  function add(close, alive) {
    const id = 'L' + (++seq) + '-' + Date.now().toString(36);
    const st = Object.assign({}, history.state || {}, { rvLayer: id });
    try {
      // standing on a step whose layer has closed (its release hasn't stepped back yet): reuse it
      if (cur() && !isOpen(cur())) history.replaceState(st, '');
      else history.pushState(st, '');
    } catch (e) { return () => {}; }
    const L = { id, close, alive };
    open.push(L);
    return function release() {
      const i = open.indexOf(L);
      if (i < 0) return;
      open.splice(i, 1);
      // after whatever else this tap does: if it didn't open another page or another layer, take the step off
      setTimeout(() => { if (cur() === id && !isOpen(id)) { skip++; history.back(); } }, 0);
    };
  }

  root.addEventListener('popstate', () => {
    if (skip) { skip--; return; }
    while (open.length) {
      const L = open.pop();
      if (L.alive && !L.alive()) continue; // its page is gone
      try { L.close(); } catch (e) { /* ignore */ }
      return;
    }
    // came back onto a step whose layer closed when the page changed: step past it, to the page itself
    if (cur()) { skip++; history.back(); }
  });

  // a card that shows and hides with its hidden attribute (the glass status card, an area's card)
  function watch(el, close) {
    let release = null;
    const sync = () => {
      const up = !el.hidden && el.isConnected;
      if (up && !release) release = add(close, () => el.isConnected && !el.hidden);
      else if (!up && release) { const r = release; release = null; r(); }
    };
    new MutationObserver(sync).observe(el, { attributes: true, attributeFilter: ['hidden'] });
    return sync;
  }

  RV.back = { add, watch, _open: () => open.length, _cur: cur };
})(typeof window !== 'undefined' ? window : globalThis);
