/* v2.63 keeping data safe (design-doc 85). Records live only in this browser's storage, so:
   - the backup card on Today (v2.51, reworked): for anyone whose records are only on this phone, from 5 contacts or
     3 days after the first one; Not now waits a week the first time, then three weeks; never while backups are current
     (a backup 14+ days old brings it back);
   - the Home Screen card at the top of Today when Groundwork runs in an iPhone browser tab: Safari deletes a site's
     storage after 7 days of Safari use without opening it (Home Screen apps are exempt), and a Home Screen app keeps
     its own storage, so the card says back up first, then move. Later hides it until the tab is opened again.
   The persistent-storage request is in js/db.js. */
(function (root) {
  'use strict';
  const RV = (root.RV = root.RV || {});
  const LAST = 'rvapp.lastBackup', LATER = 'rvapp.bkLater', LATER_N = 'rvapp.bkLaterN', A2HS_LATER = 'rvapp.a2hsLater';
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

  // ---------- the Home Screen card (iPhone, in a browser tab) ----------
  function homeScreenCard() {
    if (!iosBrowser() || get('sessionStorage', A2HS_LATER)) return null;
    const { h, icon } = RV.dom, n = live().length;
    const later = () => { set('sessionStorage', A2HS_LATER, '1'); el.remove(); };
    const el = h('section', { class: 'card bknudge a2hs' },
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

  // the steps: back up, Share, Add to Home Screen, then bring the contacts back there
  function stepsSheet() {
    const { h, icon } = RV.dom, U = RV.util;
    const n = live().length;
    RV.ui.sheet(n ? 'Move to your Home Screen' : 'Add to your Home Screen', (close) => {
      const box = h('div', { class: 'a2sheet' });
      const draw = () => {
        const ds = drive(), D = RV.drive, done = get('localStorage', LAST) === U.toDateStr(new Date());
        const backup = !n ? null : h('li', null, h('span', { class: 'a2n' }, '1'), h('div', { class: 'a2b' },
          h('span', null, h('b', null, 'Back up first.'), ' The Home Screen app starts empty.'),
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
          h('p', { class: 'muted', style: { marginTop: 0 } }, n ? 'About a minute. Your contacts come with you.' : 'It takes a few seconds.'),
          h('ol', { class: 'a2steps' },
            ...[backup,
              h('li', null, num(1), h('span', { class: 'a2t' }, 'Tap ', h('span', { class: 'a2ic', role: 'img', 'aria-label': 'Share' }, icon('share', 17)), h('b', null, 'Share'), ' in Safari’s toolbar.')),
              h('li', null, num(2), h('span', { class: 'a2t' }, 'Scroll down, tap ', h('b', null, 'Add to Home Screen'), ', then ', h('b', null, 'Add'), '.')),
              h('li', null, num(3), h('span', { class: 'a2t' }, last))].filter(Boolean)),
          h('div', { class: 'a2note small' }, 'From then on, open it from the Home Screen icon. Removing the icon also removes what’s stored on this phone, so back up before you do.'),
          h('div', { class: 'actions' }, h('button', { class: 'btn block', type: 'button', onclick: () => close() }, 'Done'))]);
      };
      draw();
      return box;
    });
  }

  RV.safety = { nudgeDue, iosBrowser, backupCard, homeScreenCard, stepsSheet };
})(typeof window !== 'undefined' ? window : globalThis);
