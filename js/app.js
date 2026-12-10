/* RV app: shell, router, lock screen, display settings, service worker. Loaded last. */
(function (root) {
  'use strict';
  const RV = (root.RV = root.RV || {});
  RV.VERSION = '2.71.3';
  const { h, icon } = RV.dom;
  const U = RV.util, L = RV.logic, ST = RV.store, UI = RV.ui;
  const S = ST.S;

  const appEl = document.getElementById('app');
  const topbar = h('header', { class: 'topbar' });
  const ribbonSlot = h('div', { class: 'ribbon-slot', hidden: true }); // v2.68: the install ribbon, under the title on tab screens
  const statusBar = h('div', { style: { maxWidth: '640px', margin: '0 auto', width: '100%', padding: '10px 16px 0' } });
  const view = h('main', { class: 'view', id: 'view', tabindex: '-1' });
  const fab = h('button', { class: 'fab', type: 'button', 'aria-label': 'New contact', onclick: () => RV.forms.rvForm() }, icon('plus', 26));
  const tabbar = h('nav', { class: 'tabbar', 'aria-label': 'Main' }, h('div', { class: 'inner' }));
  let current = null;
  let lastHash = null;
  const scrollPos = {};

  // ---------- display ----------
  const isDark = () => S.settings.theme === 'dark' || (S.settings.theme !== 'light' && !!(root.matchMedia && root.matchMedia('(prefers-color-scheme: dark)').matches));
  function applyDisplay() {
    const html = document.documentElement;
    if (S.settings.theme === 'light' || S.settings.theme === 'dark') html.setAttribute('data-theme', S.settings.theme);
    else html.removeAttribute('data-theme');
    html.style.setProperty('--scale', String(S.settings.textScale || 1));
    html.setAttribute('data-accent', S.settings.accent === 'blue' ? 'blue' : 'purple');
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) {
      const dark = S.settings.theme === 'dark' || (S.settings.theme === 'system' && root.matchMedia && root.matchMedia('(prefers-color-scheme: dark)').matches);
      meta.setAttribute('content', dark ? '#12110f' : '#f2f0ea');
    }
  }

  let sharing = false;
  async function routeShared() {
    if (!root.caches || sharing) return;
    sharing = true;
    try {
      if (!(await caches.has('rvapp-share'))) return;
      if (RV.importers && RV.importers.takeHandoffShare && await RV.importers.takeHandoffShare()) return;
      const k = await (await caches.open('rvapp-share')).keys();
      if (k && k.length) location.hash = '#/settings/notes';
    } catch (e) { /* ignore */ } finally { sharing = false; }
  }

  // ---------- routing ----------
  function parts() { return location.hash.replace(/^#\/?/, '').split('/').filter(Boolean).map(decodeURIComponent); }
  function buildScreen() {
    const p = parts();
    const SC = RV.screens, SS = RV.settingsScreens;
    switch (p[0]) {
      case undefined: case 'home': return SC.home();
      case 'today': location.replace('#/home'); return SC.home(); // v2.39: the stage tiles are gone
      // v2.48: a handoff link (the contact rides after the #); the address bar goes back to Home
      case 'handoff': { const code = p[1]; history.replaceState(null, '', '#/home'); setTimeout(() => RV.importers && RV.importers.openHandoffCode(code), 0); return SC.home(); }
      // v2.48: something shared to Groundwork from another app (Android): a handoff opens it, anything else goes to the notes import
      case 'shared': history.replaceState(null, '', '#/home'); setTimeout(routeShared, 0); return SC.home();
      case 'insights': return SC.insights(p[1], p[2]);
      case 'rvs': return SC.list(p[1], p[2]);
      case 'rv': return SC.detail(p[1]);
      case 'areas': return RV.areasPage.screen(); // v2.66
      case 'calendar': return RV.calendar.screen(p[1], p[2]); // v2.53
      case 'settings':
        if (!p[1]) return SS.index();
        if (p[1] === 'lib') return p[2] === 'campaign' ? SS.campaigns() : SS.lib(p[2]);
        return (SS[p[1]] || SS.index)();
      default: return SC.home();
    }
  }
  function activeTab() {
    const p = parts()[0];
    return { undefined: 'home', home: 'home', today: 'home', insights: 'insights', rvs: 'rvs', rv: 'rvs', areas: 'rvs', calendar: 'calendar', settings: 'settings' }[p] || 'home';
  }

  function renderTabs() {
    // three tabs (v2.19.4): Home holds who to see today; the due count sits on Home
    // v2.24: the third tab is My garden (Insights when the garden is off), with a dot when a rare visitor came today
    const gOn = S.settings.garden !== false && RV.garden;
    let fresh = 0;
    if (gOn) { try { fresh = RV.garden.unseenHere(S.settings.visitorsHere).length; } catch (e) { fresh = 0; } }
    // v2.53: a fourth tab, Calendar (service time, the report, scheduled visits)
    const tabs = [['home', '#/home', 'home', 'Today'], ['rvs', '#/rvs', 'users', 'Interested'], ['insights', '#/insights', gOn ? 'sprout' : 'chart', gOn ? 'My garden' : 'Insights'], ['calendar', '#/calendar', 'calendar', 'Calendar']];
    const cur = activeTab();
    tabbar.firstChild.replaceChildren(...tabs.map(([id, href, ic, label]) =>
      h('button', { class: 'tab', type: 'button', 'aria-current': id === cur ? 'page' : null, onclick: () => { if (location.hash !== href) location.hash = href; else window.scrollTo(0, 0); } },
        icon(ic, 22), label, // v2.39: no count on Home (lower pressure; the garden shows who is thirsty)
        id === 'insights' && fresh ? h('span', { class: 'vdot', 'aria-label': 'A visitor is waiting in your garden' }) : null)));
  }


  // ---------- menu (settings) ----------
  function openMenu() {
    if (document.querySelector('.drawer')) return;
    const lbl = UI.lbl;
    // v2.28: three groups and a foot line, instead of thirteen items
    // v2.39: Prepare (topics and campaigns) leads the menu
    const groups = [
      ['Prepare', [['lib/topic', lbl('topics'), 'note'], ['campaigns', lbl('campaign') + 's', 'calendar'], ['#/areas', lbl('neighborhood') + 's', 'shape']]],
      ['App', [['display', 'Display', 'sliders'], ['data', 'Backup and import', 'download'], ['ai', 'Note cleanup', 'sparkle'], ['directions', 'Directions', 'navigation'], ['notify', 'Notifications', 'bell'], ['security', 'Security', 'lock']]],
      [null, [['customize', 'Customize', 'edit']]],
    ];
    // v2.50.3: Escape or any change of page (the phone's Back included) closes the menu too
    const onKey = (e) => { if (e.key === 'Escape') close(); };
    // v2.71.3: the phone's Back closes the menu instead of leaving the page
    let release = null;
    const close = () => { scrim.remove(); document.body.classList.remove('no-scroll'); document.removeEventListener('keydown', onKey); window.removeEventListener('hashchange', close); if (release) { const r = release; release = null; r(); } };
    document.addEventListener('keydown', onKey); window.addEventListener('hashchange', close);
    if (RV.back) release = RV.back.add(() => close(), () => scrim.isConnected);
    const scrim = h('div', { class: 'drawer', onclick: (e) => { if (e.target === scrim) close(); } },
      h('nav', { class: 'drawer-panel', 'aria-label': 'Settings menu' },
        h('div', { class: 'drawer-head' }, h('h2', null, 'Menu'), h('button', { class: 'iconbtn', type: 'button', 'aria-label': 'Close', onclick: close }, icon('x'))),
        // Prepare first, then a quick dark mode switch (v2.37.1; System stays in Display), then the rest
        ...groups.map(([head, rows], k) => [k === 1 ? h('div', { class: 'drawer-group' }, h('label', { class: 'drawer-item drawer-switch' }, icon('moon', 20), h('span', { class: 'grow' }, 'Dark mode'),
          UI.toggle(isDark(), (on) => { ST.saveSettings((st) => { st.theme = on ? 'dark' : 'light'; }); applyDisplay(); render(); }, 'Dark mode'))) : null,
        h('div', { class: 'drawer-group' }, head ? h('div', { class: 'drawer-sub' }, head) : null,
          rows.map(([path, label, ic]) => h('a', { class: 'drawer-item', href: path[0] === '#' ? path : '#/settings/' + path, onclick: close }, icon(ic, 20), label)))]).flat().filter(Boolean),
        // v2.51: the last backup (Drive or a downloaded file) at the foot
        h('div', { class: 'drawer-foot' }, h('a', { href: '#/settings/about', onclick: close }, 'Groundwork ' + RV.VERSION),
          h('a', { href: '#/settings/data', onclick: close, class: 'drawer-bk' }, (() => { let d = null; try { d = localStorage.getItem('rvapp.lastBackup'); } catch (e) { /* ignore */ } return d ? 'Backed up ' + U.fmtDate(d) : 'Not backed up'; })()))));
    // v2.55: swipe the menu back toward its edge (right) to close it
    const panel = scrim.querySelector('.drawer-panel');
    if (RV.swipe && panel) RV.swipe.pager(panel, { right: close, drag: (dx, done) => {
      panel.style.transition = done ? 'transform .22s ease' : 'none';
      panel.style.transform = dx > 0 ? 'translateX(' + dx + 'px)' : '';
    } });
    document.body.appendChild(scrim);
    document.body.classList.add('no-scroll');
  }

  function renderStatus() {
    statusBar.replaceChildren();
    if (S.error) {
      statusBar.appendChild(h('div', { class: 'banner danger', role: 'alert' }, icon('alert'),
        h('div', { class: 'body' }, S.error, h('div', null, h('button', { class: 'link', type: 'button', onclick: () => ST.clearError() }, 'Dismiss')))));
    } else if (S.ready && !S.persistent) {
      statusBar.appendChild(h('div', { class: 'banner danger', role: 'alert' }, icon('alert'),
        h('div', { class: 'body' }, 'This browser is blocking storage. Records will be lost when you close the app.')));
    }
    const ds = RV.drive.status();
    if (ds.connected && ds.configured && !ds.tokenOk && ds.dirty) {
      statusBar.appendChild(h('div', { class: 'banner info' }, icon('upload'),
        h('div', { class: 'body' }, 'Drive backup paused', h('div', null, h('button', { class: 'link', type: 'button', onclick: () => RV.drive.connect() }, 'Reconnect')))));
    }
    statusBar.hidden = !statusBar.firstChild;
  }

  function render() {
    if (RV.screens && RV.screens.inline) RV.screens.inline.busy = false; // a new screen ends any typing in place
    const hash = location.hash || '#/home';
    const y = lastHash === hash ? root.scrollY : (scrollPos[hash] || 0);
    let screen;
    if (current && current.destroy) { try { current.destroy(); } catch (e) { /* ignore */ } }
    try {
      screen = buildScreen();
    } catch (e) {
      console.error(e);
      screen = { title: 'Something went wrong', el: h('div', { class: 'card' }, h('p', null, 'This screen could not open.'), h('pre', { class: 'small', style: { whiteSpace: 'pre-wrap' } }, String(e && e.message || e)), h('a', { class: 'btn', href: '#/home' }, 'Go Home')) };
    }
    current = screen;
    topbar.replaceChildren();
    topbar.classList.toggle('sub-page', !!screen.back);
    // v2.61: a screen with back and ⋯ in its own header (a contact) has no bar until that header scrolls away
    topbar.classList.toggle('float', !!screen.floatBar);
    topbar.classList.remove('shown'); topbar.inert = !!screen.floatBar;
    if (screen.back) {
      topbar.appendChild(h('button', { class: 'iconbtn', type: 'button', 'aria-label': 'Back', onclick: () => { if (history.length > 1) history.back(); else location.hash = screen.back; } }, icon('left')));
    }
    const h1 = h('h1', null, screen.title, screen.sub ? h('span', { class: 'sub' }, screen.sub) : null);
    topbar.appendChild(h1);
    // a screen that shows its title large in the page (a person's name by their plant) hides the bar's copy until it scrolls away
    if (screen.titleWatch) {
      h1.classList.add('watch', 'hide');
      const check = () => {
        if (!h1.isConnected) { root.removeEventListener('scroll', check); return; }
        const big = view.querySelector(screen.titleWatch); // looked up each time: the screen may repaint its parts
        // v2.63: a floating bar rests above the screen (measuring it mid-slide could show the title too early)
        const bar = screen.floatBar ? 0 : topbar.getBoundingClientRect().bottom;
        h1.classList.toggle('hide', !!big && big.getBoundingClientRect().bottom > bar);
        if (screen.floatBar) { const on = !big || big.getBoundingClientRect().bottom < 0; topbar.classList.toggle('shown', on); topbar.inert = !on; }
      };
      root.addEventListener('scroll', check, { passive: true });
      requestAnimationFrame(check);
    }
    // v2.71.2 (board U): a screen can put a control in the title row (the Interested tab's switch); while it shows,
    // the title is for screen readers only (the tab bar already names the screen)
    if (screen.bar) topbar.appendChild(screen.bar);
    (screen.actions || []).forEach((a) => topbar.appendChild(a));
    if (!screen.back) topbar.appendChild(h('button', { class: 'iconbtn menubtn', type: 'button', 'aria-label': 'Menu', onclick: openMenu }, icon('menu', 24)));
    view.replaceChildren(screen.el);
    // v2.36: the garden draws edge to edge with its sky under a see-through title bar, which fills in once scrolled
    document.body.classList.toggle('immersive', !!screen.immersive);
    if (screen.immersive) document.body.dataset.gsky = screen.immersive; else delete document.body.dataset.gsky;
    topbar.classList.remove('solid');
    fab.hidden = !screen.fab;
    document.body.classList.toggle('has-fab', !!screen.fab);
    document.title = screen.title && screen.title !== 'Groundwork' ? screen.title + ' · Groundwork' : 'Groundwork';
    renderTabs();
    renderStatus();
    renderRibbon();
    // v2.56.3: a screen may swap its address while drawing (the garden's focus link becomes #/insights), so the
    // next redraw must count as the same page and keep the scroll, not jump back to that page's old position
    lastHash = location.hash || hash;
    root.scrollTo(0, y);
    tabsBack();
  }

  // v2.68 (design-doc 95): the install ribbon. Only on tab screens (no back button), and not where the Home Screen
  // card already shows (Today, until Later).
  function renderRibbon() {
    const el = current && !current.back && S.ready && RV.safety && RV.safety.ribbon && !view.querySelector('.a2hs') ? RV.safety.ribbon() : null;
    ribbonSlot.replaceChildren(...(el ? [el] : []));
    ribbonSlot.hidden = !el;
  }
  // the title bar's height, for the ribbon to stick under it
  if (root.ResizeObserver) new ResizeObserver(() => document.documentElement.style.setProperty('--tbh', topbar.offsetHeight + 'px')).observe(topbar);
  if (root.ResizeObserver) new ResizeObserver(() => document.documentElement.style.setProperty('--rbh', (ribbonSlot.hidden || document.body.classList.contains('immersive') ? 0 : ribbonSlot.offsetHeight) + 'px')).observe(ribbonSlot);

  // v2.61: the tabs slide away while scrolling down and come back on any scroll up (and on every new screen).
  // Scrolls the app makes itself (restoring a page's place) don't count.
  let lastY = 0, quietUntil = 0;
  function tabsBack() { document.body.classList.remove('tabs-away'); lastY = root.scrollY; quietUntil = Date.now() + 400; }
  function tabsOnScroll() {
    const y = root.scrollY, dy = y - lastY;
    if (Date.now() < quietUntil || document.querySelector('.sheet-wrap, .sheet, .gcard.scard:not([hidden])')) { lastY = y; return; } // v2.65: the tabs stay while a status card is up
    if (Math.abs(dy) < 8) return;
    const roomy = document.documentElement.scrollHeight - root.innerHeight > 120; // short pages keep their tabs
    if (dy > 0 && y > 60 && roomy) document.body.classList.add('tabs-away');
    else if (dy < 0) document.body.classList.remove('tabs-away');
    lastY = y;
  }

  root.addEventListener('scroll', () => {
    if (lastHash) scrollPos[lastHash] = root.scrollY;
    if (document.body.classList.contains('immersive')) topbar.classList.toggle('solid', root.scrollY > 170);
    tabsOnScroll();
  }, { passive: true });
  root.addEventListener('hashchange', () => { if (!location.hash) location.replace('#/home'); render(); });

  RV.drive.onChange(() => { if (S.ready) renderStatus(); });
  ST.subscribe(() => {
    if (!S.ready) return;
    // v2.29: the moment Getting started is finished, say so
    if (RV.garden && RV.garden.starterOn(S.settings)) setTimeout(() => RV.gardenRecap && RV.gardenRecap.starterDone && RV.gardenRecap.starterDone(), 900);
    applyDisplay();
    renderTabs();
    renderStatus();
    // v2.58: while something is being typed in place on a contact, redraw once it's done
    if (RV.screens && RV.screens.inline.busy) { RV.screens.inline.pending = true; return; }
    if (current && current.update) current.update();
    else if (!(current && current.noRerender)) render();
  });
  if (RV.screens) RV.screens.inline.done = () => { if (RV.screens.inline.pending) { RV.screens.inline.pending = false; if (current && current.update) current.update(); else render(); } };

  // ---------- PIN lock ----------
  async function verifyPin(pin) {
    const lk = S.settings.lock;
    if (!lk.on) return true;
    return (await U.sha256hex(lk.salt + ':' + pin)) === lk.hash;
  }
  function showLock() {
    if (!S.settings.lock.on || document.querySelector('.lock')) return;
    let pin = '';
    const dots = h('div', { class: 'pindots', 'aria-hidden': 'true' });
    const msg = h('div', { class: 'small', style: { color: 'var(--danger)', minHeight: '1.3em' }, role: 'alert' });
    const overlay = h('div', { class: 'lock', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Locked' });
    const paint = () => dots.replaceChildren(...Array.from({ length: Math.max(4, pin.length) }, (_, i) => h('i', { class: i < pin.length ? 'on' : '' })));
    async function attempt(final) {
      if (pin.length < 4) return;
      if (await verifyPin(pin)) { overlay.remove(); root.removeEventListener('keydown', onKey); return; }
      if (final || pin.length >= 8) { msg.textContent = 'Wrong PIN'; pin = ''; paint(); }
    }
    const press = (d) => { if (pin.length < 8) { pin += d; msg.textContent = ''; paint(); attempt(false); } };
    const onKey = (e) => {
      if (/^\d$/.test(e.key)) press(e.key);
      else if (e.key === 'Backspace') { pin = pin.slice(0, -1); paint(); }
      else if (e.key === 'Enter') attempt(true);
    };
    root.addEventListener('keydown', onKey);
    const key = (label, fn, aria) => h('button', { type: 'button', onclick: fn, 'aria-label': aria || label }, label);
    overlay.append(
      icon('lock', 34), h('h2', null, 'Enter PIN'), dots, msg,
      h('div', { class: 'keypad' },
        ['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => key(d, () => press(d))),
        key('⌫', () => { pin = pin.slice(0, -1); paint(); }, 'Delete'), key('0', () => press('0')), key('OK', () => attempt(true))));
    paint();
    document.body.appendChild(overlay);
  }
  let hiddenAt = 0;
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') hiddenAt = Date.now();
    else if (S.settings.lock.on && hiddenAt && Date.now() - hiddenAt >= (S.settings.lock.timeoutMin || 0) * 60000) showLock();
  });

  RV.app = { render, applyDisplay, verifyPin, lockNow: showLock, ribbon: renderRibbon };

  // keyboard-aware height for full-screen writing views; --kb lifts bottom sheets above the keyboard
  const vv = root.visualViewport;
  const setVV = () => { const de = document.documentElement; de.style.setProperty('--vvh', (vv ? vv.height : root.innerHeight) + 'px'); de.style.setProperty('--vvt', (vv ? vv.offsetTop : 0) + 'px'); de.style.setProperty('--kb', (vv ? Math.max(0, Math.round(root.innerHeight - vv.height - vv.offsetTop)) : 0) + 'px'); };
  setVV();
  if (vv) { vv.addEventListener('resize', setVV); vv.addEventListener('scroll', setVV); } else root.addEventListener('resize', setVV);

  // ---------- start ----------
  async function start() {
    appEl.append(topbar, ribbonSlot, statusBar, view, fab, tabbar);
    view.appendChild(h('div', { class: 'empty' }, 'Loading…'));
    fab.hidden = true;
    await ST.load();
    applyDisplay();
    const signIn = RV.drive.handleRedirect();
    if (!location.hash) history.replaceState(null, '', '#/home');
    render();
    showLock();
    // v2.31: notes shared from another app wait in a cache; open the notes import to take them (v2.48: a shared handoff opens it)
    if (!/^#\/settings\/notes/.test(location.hash)) routeShared();
    // the week's-end recap, once, after the Sunday-to-Saturday week ends (also when the app comes back on Sunday)
    setTimeout(() => RV.gardenRecap && RV.gardenRecap.maybeShow(), 600);
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') setTimeout(() => RV.gardenRecap && RV.gardenRecap.maybeShow(), 600); });
    // v2.53: once, the card that introduces the Calendar (it asks how you report); then, when a month turns, its look back
    const calendarCards = () => { if (!RV.calendar) return; if (RV.calendar.maybeNews()) return; if (RV.review && RV.review.maybe()) return; RV.calendar.maybeLookBack(); };
    setTimeout(calendarCards, 1400);
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') setTimeout(calendarCards, 1400); });
    if (/Android/.test(navigator.userAgent)) document.documentElement.classList.add('android'); // v2.67: caps the bottom inset (css --sab)
    // the sandbox (test copy) says so: a label at the top, its own tab and Home Screen name
    if (RV.config.sandbox) {
      document.body.classList.add('sandbox');
      document.title = 'Groundwork Sandbox';
      const t = document.querySelector('meta[name="apple-mobile-web-app-title"]'); if (t) t.content = 'GW Sandbox';
    }
    registerSW();
    RV.drive.start();
    // v2.52: keep the reminders helper's dates current (only while reminders are on), and refresh them once on open
    if (RV.stats) RV.stats.start(); // v2.56: anonymous usage counts, at most once a day (off until RV.config.stats is set)
    if (RV.reminders) { RV.reminders.watch(); if (RV.reminders.state().on) setTimeout(() => RV.reminders.sync().catch(() => {}), 3000); }
    if (signIn && signIn.retrying) {
      // the silent reconnect needs Google to ask: already on the way there
    } else if (signIn && signIn.ok) {
      Promise.resolve(signIn.wait === undefined ? true : signIn.wait).then((ok) => {
        if (!ok) { UI.toast(RV.drive.status().error || 'Google sign-in did not finish.'); RV.drive.clearError(); return; }
        UI.toast('Google Drive connected');
        RV.drive.backupNow().then((done) => { if (done) UI.toast('Saved to Google Drive'); });
      });
    } else if (signIn) {
      UI.toast(RV.drive.status().error || 'Google sign-in did not finish.');
      RV.drive.clearError();
    }
  }

  function registerSW() {
    if (root.RV_NO_SW || !('serviceWorker' in navigator) || !/^https?:$/.test(location.protocol)) return;
    // v2.57: Tomorrow tapped on a next-visit reminder while the app is open: move it here, so this copy stays current
    navigator.serviceWorker.addEventListener('message', (e) => {
      const m = e.data || {};
      if (m.type === 'nv-move' && m.id && /^\d{4}-\d{2}-\d{2}$/.test(m.date || '') && RV.store.rvById(m.id)) RV.store.updateRv(m.id, { snoozedUntil: m.date });
    });
    const had = !!navigator.serviceWorker.controller;
    // Look for a new version every time the app is opened or brought back, and switch to it on its own.
    navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' }).then((reg) => {
      const check = () => { reg.update().catch(() => {}); };
      check();
      document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') check(); });
    }).catch((e) => console.warn('Service worker not registered', e));
    let reloading = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!had || reloading) return;
      // reload straight away unless a form is open; then offer it so nothing typed is lost
      if (!document.querySelector('.overlay')) { reloading = true; location.reload(); return; }
      UI.toast('New version ready.', { seconds: 30, actions: [{ label: 'Reload', fn: () => location.reload() }] });
    });
  }

  start().catch((e) => {
    console.error(e);
    view.replaceChildren(h('div', { class: 'card' }, h('h2', null, 'The app could not start'), h('p', { class: 'muted' }, String(e && e.message || e))));
  });
})(window);
