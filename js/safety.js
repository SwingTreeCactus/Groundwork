/* v2.63 keeping data safe (design-doc 85). Records live only in this browser's storage, so:
   - the backup card on Today (v2.51, reworked): for anyone whose records are only on this phone, from 5 contacts or
     3 days after the first one; Not now waits a week the first time, then three weeks; never while backups are current
     (a backup 14+ days old brings it back);
   - the Home Screen card at the top of Today when Groundwork runs in an iPhone browser tab: Safari deletes a site's
     storage after 7 days of Safari use without opening it (Home Screen apps are exempt), and a Home Screen app keeps
     its own storage, so the card says back up first, then move. Later hides it until the tab is opened again.
   v2.67 (sandbox): on Android the card is about convenience, not data (an installed app shares the browser's storage):
   where the browser offers to install (Chrome, Edge, Samsung Internet), an Install button; in Firefox and other
   browsers that can't, "Groundwork works best from Chrome" (Chrome keeps its own data, so with contacts it moves them
   by backup, like the iPhone). Not now hides it for two weeks; after the third time it stays away.
   The persistent-storage request is in js/db.js. */
(function (root) {
  'use strict';
  const RV = (root.RV = root.RV || {});
  const LAST = 'rvapp.lastBackup', LATER = 'rvapp.bkLater', LATER_N = 'rvapp.bkLaterN', A2HS_LATER = 'rvapp.a2hsLater', DROID_LATER = 'rvapp.a2hsDroidLater', DROID_N = 'rvapp.a2hsDroidN';
  const get = (store, k) => { try { return root[store].getItem(k); } catch (e) { return null; } };
  const set = (store, k, v) => { try { root[store].setItem(k, v); } catch (e) { /* ignore */ } };
  const ymd = (s) => { const m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(s || ''); return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) : NaN; };
  const days = (a, b) => Math.round((ymd(a) - ymd(b)) / 864e5);

  // Pure. o: { n (live contacts), first (YYYY-MM-DD of the first contact), last (last backup), later (last Not now),
  // laterN (Not now taps), today }
  function nudgeDue(o) {
    if (!o.n) return false;
    if (o.later && days(o.today, o.later) < ((o.laterN || 1) <= 1 ? 7 : 21)) return false;
    if (o.last) return days(o.today, o.last) >= 14;
    return o.n >= 5 || (!!o.first && days(o.today, o.first) >= 3);
  }
  const PLURAL = (n) => n + (n === 1 ? ' contact' : ' contacts');

  // an iPhone browser tab rather than the Home Screen app (the override is for tests)
  function iosBrowser() {
    if (root.__RV_FORCE_IOS != null) return !!root.__RV_FORCE_IOS;
    const nav = root.navigator || {};
    const standalone = nav.standalone === true || !!(root.matchMedia && root.matchMedia('(display-mode: standalone)').matches);
    return /iPhone|iPod/.test(nav.userAgent || '') && !standalone;
  }

  // v2.67 (sandbox): Android in a browser tab: 'install' when the browser has offered to install (beforeinstallprompt),
  // 'chrome' in Firefox and other browsers that can't (not Chrome or Edge themselves), else null
  let promptEv = null;
  if (root.addEventListener) {
    root.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault(); promptEv = e; // our card asks instead of Chrome's own bar
      if (/^#\/(home|today)?$/.test(root.location.hash || '#/home') && RV.app) RV.app.render();
      else if (RV.app && RV.app.ribbon) RV.app.ribbon(); // v2.68: the ribbon on other tabs
    });
    root.addEventListener('appinstalled', () => {
      promptEv = null; document.querySelectorAll('.a2droid, .ribbon').forEach((x) => x.remove());
      if (RV.ui) RV.ui.toast('Installed. Open Groundwork from your Home Screen.');
    });
  }
  function standalone() {
    const nav = root.navigator || {};
    return nav.standalone === true || !!(root.matchMedia && root.matchMedia('(display-mode: standalone)').matches);
  }
  function droidKind() {
    if (root.__RV_FORCE_DROID != null) return root.__RV_FORCE_DROID || null; // tests: 'install' | 'chrome' | ''
    const ua = (root.navigator || {}).userAgent || '';
    if (!/Android/.test(ua) || standalone()) return null;
    if (promptEv) return 'install';
    const chromeItself = /Chrome\//.test(ua) && !/SamsungBrowser|OPR\/|Firefox|YaBrowser|DuckDuckGo/.test(ua);
    return chromeItself || /EdgA\//.test(ua) ? null : 'chrome';
  }
  function droidDue(o) { // pure: o { later, n (Not now taps), today }
    if ((o.n || 0) >= 3) return false;
    return !o.later || days(o.today, o.later) >= 14;
  }
  function chromeUrl() {
    const l = root.location;
    return 'intent://' + l.host + l.pathname + '#Intent;scheme=https;package=com.android.chrome;end';
  }
  function copyLink() {
    const url = root.location.origin + root.location.pathname;
    const ok = () => RV.ui.toast('Link copied. Paste it into Chrome.');
    try { navigator.clipboard.writeText(url).then(ok, () => RV.ui.toast(url)); } catch (e) { RV.ui.toast(url); }
  }

  const live = () => RV.store.S.rvs.filter((r) => !r.deletedAt);
  function firstDay(rvs) {
    let t = Infinity;
    for (const r of rvs) { const x = Date.parse(r.createdAt || ''); if (x < t) t = x; }
    return t === Infinity ? null : RV.util.toDateStr(new Date(t));
  }
  const drive = () => (RV.drive ? RV.drive.status() : {});

  // ---------- the backup card on Today ----------
  function backupCard(now) {
    const { h, icon } = RV.dom, U = RV.util;
    const rvs = live(), n = rvs.length, today = U.toDateStr(now), last = get('localStorage', LAST);
    if (!nudgeDue({ n, first: firstDay(rvs), last, later: get('localStorage', LATER), laterN: +get('localStorage', LATER_N) || 0, today })) return null;
    const D = RV.drive, ds = drive();
    const act = ds.connected ? (ds.tokenOk ? ['Back up now', () => D.backupNow().then((ok) => { if (ok) { RV.ui.toast('Saved to Google Drive'); el.remove(); } })] : ['Reconnect', () => D.connect()])
      : ds.configured ? ['Back up to Google Drive', () => D.connect()] : ['Back up', () => { location.hash = '#/settings/data'; }];
    const title = ds.connected && last ? 'Last backup ' + U.fmtDate(last) : ds.configured ? 'Keep a copy in Google Drive' : 'Keep a backup';
    const body = ds.connected && !ds.tokenOk ? 'Backups to Google Drive have paused. Reconnect to keep your ' + PLURAL(n) + ' safe.'
      : 'Your ' + PLURAL(n) + (n === 1 ? ' is' : ' are') + ' only on this phone. A backup keeps them safe if anything happens to it.';
    const later = () => { set('localStorage', LATER, today); set('localStorage', LATER_N, String((+get('localStorage', LATER_N) || 0) + 1)); el.remove(); };
    const el = h('section', { class: 'card bknudge' },
      h('div', { class: 'bkn' }, h('span', { class: 'bkni', 'aria-hidden': 'true' }, icon('cloud', 20)),
        h('div', null, h('b', null, title), h('div', { class: 'muted small' }, body))),
      h('div', { class: 'bknb' }, h('button', { class: 'btn primary sm', type: 'button', onclick: act[1] }, act[0]),
        h('button', { class: 'link', type: 'button', onclick: later }, 'Not now')),
      !ds.connected && ds.configured ? h('div', { class: 'muted small bkfoot' }, 'Backs up on its own after that, with daily copies kept for a week.') : null);
    if (RV.swipe) RV.swipe.dismiss(el, later); // the same as Not now
    return el;
  }

  // ---------- the Home Screen card (iPhone, in a browser tab; v2.67 Android) ----------
  function homeScreenCard() {
    if (!iosBrowser()) return droidCard();
    if (get('sessionStorage', A2HS_LATER)) return null;
    const { h, icon } = RV.dom, n = live().length;
    const later = () => { set('sessionStorage', A2HS_LATER, '1'); el.remove(); };
    const el = h('section', { class: 'card bknudge a2hs ios' },
      h('div', { class: 'bkn' }, h('span', { class: 'bkni', 'aria-hidden': 'true' }, icon('homescreen', 20)),
        h('div', null, h('b', null, n ? 'Add Groundwork to your Home Screen' : 'First, add Groundwork to your Home Screen'),
          h('div', { class: 'muted small' }, 'In a Safari tab, iPhone can clear Groundwork’s data if a week goes by without opening it. From the Home Screen, it stays.'
            + (n ? '' : ' The Home Screen app starts empty, so do this before you add anyone.')))),
      n ? h('div', { class: 'a2note' }, 'You have ' + PLURAL(n) + ' here. The Home Screen app starts empty, so back them up first and restore them there.')
        // v2.67: with nobody yet, the three steps right on the card
        : h('ol', { class: 'a2mini' }, [['share', 'Tap Share in Safari’s toolbar'], ['plus', 'Add to Home Screen, then Add'], ['homescreen', 'Open Groundwork from your Home Screen']]
          .map(([ic, t], i) => h('li', null, h('span', { class: 'a2n' }, String(i + 1)), icon(ic, 17), h('span', null, t)))),
      h('div', { class: 'bknb' }, h('button', { class: 'btn primary sm', type: 'button', onclick: () => stepsSheet() }, 'Show me how'),
        h('button', { class: 'link', type: 'button', onclick: later }, 'Later')));
    if (RV.swipe) RV.swipe.dismiss(el, later);
    return el;
  }

  // v2.67 (sandbox): Android. Install where the browser offers it; elsewhere, go to Chrome
  function droidCard() {
    const kind = droidKind();
    const today = RV.util.toDateStr(new Date());
    if (!kind || !droidDue({ later: get('localStorage', DROID_LATER), n: +get('localStorage', DROID_N) || 0, today })) return null;
    const { h, icon } = RV.dom, n = live().length;
    const later = () => { set('localStorage', DROID_LATER, today); set('localStorage', DROID_N, String((+get('localStorage', DROID_N) || 0) + 1)); el.remove(); };
    const why = 'It opens full screen from your Home Screen, like any other app, without the browser’s bars.';
    const no = h('button', { class: 'link', type: 'button', onclick: later }, 'Not now');
    const mini = (rows) => h('ol', { class: 'a2mini' }, rows.map(([ic, t], i) => h('li', null, h('span', { class: 'a2n' }, String(i + 1)), icon(ic, 17), h('span', null, t))));
    let el;
    if (kind === 'install') {
      el = h('section', { class: 'card bknudge a2hs a2droid' },
        h('div', { class: 'bkn' }, h('span', { class: 'bkni', 'aria-hidden': 'true' }, icon('homescreen', 20)),
          h('div', null, h('b', null, 'Install Groundwork on this phone'), h('div', { class: 'muted small' }, why + ' Your contacts come with it.'))),
        h('div', { class: 'bknb' }, h('button', { class: 'btn primary sm', type: 'button', onclick: async () => {
          const e = promptEv; if (!e) return;
          try { await e.prompt(); const c = await e.userChoice; if (c && c.outcome === 'accepted') { promptEv = null; el.remove(); } } catch (err) { /* ignore */ }
        } }, icon('download', 17), 'Install'), no));
    } else if (!n) {
      el = h('section', { class: 'card bknudge a2hs a2droid' },
        h('div', { class: 'bkn' }, h('span', { class: 'bkni', 'aria-hidden': 'true' }, icon('homescreen', 20)),
          h('div', null, h('b', null, 'Groundwork works best from Chrome'),
            h('div', { class: 'muted small' }, 'In Chrome it installs on your Home Screen and opens full screen, like any other app. This browser and Chrome keep separate data, so switch before you add anyone.'))),
        mini([['chrome', 'Open Groundwork in Chrome'], ['download', 'Tap Install'], ['homescreen', 'Open it from your Home Screen']]),
        h('div', { class: 'bknb' }, h('a', { class: 'btn primary sm', href: chromeUrl() }, icon('chrome', 17), 'Open in Chrome'),
          h('button', { class: 'btn sm', type: 'button', onclick: copyLink }, icon('copy', 17), 'Copy link')),
        h('div', { class: 'bknb a2later' }, no));
    } else {
      el = h('section', { class: 'card bknudge a2hs a2droid' },
        h('div', { class: 'bkn' }, h('span', { class: 'bkni', 'aria-hidden': 'true' }, icon('homescreen', 20)),
          h('div', null, h('b', null, 'Move Groundwork to Chrome'),
            h('div', { class: 'muted small' }, 'Your ' + PLURAL(n) + (n === 1 ? ' is' : ' are') + ' in this browser, and Chrome keeps its own data. Back them up, then restore them in Chrome, where Groundwork installs like any other app.'))),
        mini([['cloud', 'Back up your ' + PLURAL(n)], ['chrome', 'Open Groundwork in Chrome and tap Install'], ['restore', 'Open it there and restore them']]),
        h('div', { class: 'bknb' }, h('button', { class: 'btn primary sm', type: 'button', onclick: () => stepsSheet('chrome') }, 'Show me how'), no));
    }
    if (RV.swipe) RV.swipe.dismiss(el, later);
    return el;
  }

  // the steps: back up, Share, Add to Home Screen, then bring the contacts back there
  // (v2.67 sandbox: mode 'chrome' for Android browsers that can't install: back up, open in Chrome, restore there)
  function stepsSheet(mode) {
    const chrome = mode === 'chrome';
    const { h, icon } = RV.dom, U = RV.util;
    const n = live().length;
    RV.ui.sheet(chrome ? 'Move to Chrome' : 'Add Groundwork to your Home Screen', (close) => { // v2.68: one title, gentler words
      const box = h('div', { class: 'a2sheet' });
      const draw = () => {
        const ds = drive(), D = RV.drive, done = get('localStorage', LAST) === U.toDateStr(new Date());
        const backup = !n ? null : h('li', null, h('span', { class: 'a2n' }, '1'), h('div', { class: 'a2b' },
          h('span', null, h('b', null, 'Back up first.'), chrome ? ' Chrome starts empty.' : ' The Home Screen app starts empty.'),
          done ? h('span', { class: 'a2done' }, icon('check', 16), ds.connected ? 'Backed up to Google Drive today' : 'Backed up today')
            : h('div', { class: 'a2acts' },
              ds.connected ? (ds.tokenOk ? h('button', { class: 'btn primary block', type: 'button', onclick: async (e) => { e.currentTarget.disabled = true; if (await D.backupNow()) RV.ui.toast('Saved to Google Drive'); draw(); } }, 'Back up now')
                : h('button', { class: 'btn primary block', type: 'button', onclick: () => D.connect() }, 'Reconnect Google Drive'))
                : ds.configured ? h('button', { class: 'btn primary block', type: 'button', onclick: () => D.connect() }, 'Back up to Google Drive') : null,
              h('button', { class: ds.configured ? 'link' : 'btn primary block', type: 'button', onclick: () => { RV.backupTools.download(); draw(); } }, ds.configured ? 'Or download a backup file' : 'Download a backup file'))));
        const k = n ? 1 : 0, num = (i) => h('span', { class: 'a2n' }, String(i + k));
        const last = !n ? 'Open Groundwork from your Home Screen and add your contacts there.'
          : ds.connected ? 'Open Groundwork from your Home Screen and back up to Google Drive there. Your contacts come back on their own.'
            : 'Open Groundwork from your Home Screen and tap Restore a Groundwork backup.';
        box.replaceChildren(...[
          h('p', { class: 'muted', style: { marginTop: 0 } }, chrome ? (n ? 'About a minute. Your contacts come with you.' : 'It takes a few seconds.')
            : n ? 'As an app on your phone, your contacts stay put. It takes about a minute.' : 'It takes a few seconds.'),
          h('ol', { class: 'a2steps' },
            ...(chrome ? [backup,
              h('li', null, num(1), h('div', { class: 'a2b' }, h('span', { class: 'a2t' }, 'Open Groundwork in ', h('b', null, 'Chrome'), ' and tap ', h('b', null, 'Install'), '.'),
                h('div', { class: 'a2acts' }, h('a', { class: 'btn block', href: chromeUrl() }, icon('chrome', 17), 'Open in Chrome'),
                  h('button', { class: 'link', type: 'button', onclick: copyLink }, 'Or copy the link')))),
              h('li', null, num(2), h('span', { class: 'a2t' }, last))] : [backup,
              h('li', null, num(1), h('span', { class: 'a2t' }, 'Tap ', h('span', { class: 'a2ic', role: 'img', 'aria-label': 'Share' }, icon('share', 17)), h('b', null, 'Share'), ' in Safari’s toolbar.')),
              h('li', null, num(2), h('span', { class: 'a2t' }, 'Scroll down, tap ', h('b', null, 'Add to Home Screen'), ', then ', h('b', null, 'Add'), '.')),
              h('li', null, num(3), h('span', { class: 'a2t' }, last))]).filter(Boolean)),
          chrome ? null : h('div', { class: 'a2note small' }, 'Good to know: the Home Screen app keeps its own copy, so back up before you ever remove its icon.'),
          h('div', { class: 'actions' }, h('button', { class: 'btn block', type: 'button', onclick: () => close() }, 'Done'))].filter(Boolean));
      };
      draw();
      return box;
    });
  }

  // ---------- v2.68 (sandbox): the install ribbon (design-doc 95) ----------
  // A see-through ink strip under the title on every tab screen while Groundwork runs in a browser tab, so the move to
  // the Home Screen isn't only on Today. Not on a screen showing the Home Screen card (Today, until Later).
  // iPhone: with no current backup it says "Keep your contacts safe · add to Home Screen"; with a Drive connection or a
  // backup in the last 14 days, "Groundwork works best from your Home Screen". Tap: the steps sheet. Swiped away
  // (up or sideways): hidden for the rest of the day.
  // Android: installing doesn't change where the data lives, so it never says "safe": "works best installed" (Install
  // prompt) or "works best from Chrome" (the Chrome steps); it follows the Android card's timing, and a swipe counts as
  // its Not now.
  const RIB_HID = 'rvapp.ribbonHid';
  // the happy pot from the app icon, without its green ground (brand guide 3)
  const POT = '<path d="M50 39 V22" stroke="#A9D08E" stroke-width="5" stroke-linecap="round"/><path d="M50 30 C39 30 32 24 31 14 C42 14 50 20 50 30 Z" fill="#A9D08E"/><path d="M50 25 C61 25 68 19 69 9 C58 9 50 15 50 25 Z" fill="#CFE6B4"/><rect x="20" y="37" width="60" height="13" rx="5.5" fill="#9C4A30"/><path d="M24.5 48 H75.5 L69.8 85 Q69 89.5 64.5 89.5 H35.5 Q31 89.5 30.2 85 Z" fill="#B4583A"/><path d="M35 64 Q38.5 59 42 64M58 64 Q61.5 59 65 64M43.5 72 Q50 78 56.5 72" stroke="#1F1D1A" stroke-width="3.6" fill="none" stroke-linecap="round"/>';
  function pot() { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', '0 0 100 100'); s.setAttribute('class', 'ribbon-pot'); s.setAttribute('aria-hidden', 'true'); s.innerHTML = POT; return s; }
  function backedUp(today) {
    const ds = drive();
    if (ds.connected && ds.tokenOk) return true;
    const last = get('localStorage', LAST);
    return !!last && days(today, last) < 14;
  }
  function ribbonKind(today) { // 'ios' | 'install' | 'chrome' | null
    if (iosBrowser()) return get('localStorage', RIB_HID) === today ? null : 'ios';
    const d = droidKind();
    return d && droidDue({ later: get('localStorage', DROID_LATER), n: +get('localStorage', DROID_N) || 0, today }) ? d : null;
  }
  function ribbon() {
    const today = RV.util.toDateStr(new Date());
    const kind = ribbonKind(today);
    if (!kind) return null;
    const { h, icon } = RV.dom;
    const b = (t) => h('b', null, t);
    const words = kind === 'ios' ? (backedUp(today) ? ['Groundwork works best from your ', b('Home Screen')] : [b('Keep your contacts safe'), ' · add to Home Screen'])
      : kind === 'install' ? ['Groundwork works best ', b('installed')] : ['Groundwork works best from ', b('Chrome')];
    const hide = () => {
      if (kind === 'ios') set('localStorage', RIB_HID, today);
      else { set('localStorage', DROID_LATER, today); set('localStorage', DROID_N, String((+get('localStorage', DROID_N) || 0) + 1)); }
      el.remove();
    };
    const tap = async () => {
      if (kind === 'ios') return stepsSheet();
      if (kind === 'chrome') return stepsSheet('chrome');
      const e = promptEv; if (!e) return;
      try { await e.prompt(); const c = await e.userChoice; if (c && c.outcome === 'accepted') { promptEv = null; el.remove(); } } catch (err) { /* ignore */ }
    };
    const el = h('div', { class: 'ribbon', role: 'region', 'aria-label': kind === 'ios' ? 'Home Screen' : 'Install' },
      h('button', { class: 'ribbon-in', type: 'button', onclick: tap },
        pot(),
        h('span', { class: 'ribbon-t' }, ...words),
        icon('right', 18)));
    if (RV.swipe) RV.swipe.away(el, hide, { up: true });
    return el;
  }

  RV.safety = { nudgeDue, iosBrowser, droidKind, droidDue, backupCard, homeScreenCard, stepsSheet, ribbon, ribbonKind };
})(typeof window !== 'undefined' ? window : globalThis);
