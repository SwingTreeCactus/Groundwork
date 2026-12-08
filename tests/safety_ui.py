"""Keeping data safe (v2.63): the backup card on Today (when, its words, Not now waiting a week then three), and in an
iPhone browser tab the Home Screen card (top of Today, instead of the backup card) with its steps sheet (back up
first, then Share, Add to Home Screen, and bring the contacts back). Run: python3 -I tests/safety_ui.py"""
import http.server, socketserver, threading, functools, sys, os
from playwright.sync_api import sync_playwright
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); PORT = 8793
class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
socketserver.TCPServer.allow_reuse_address = True
srv = socketserver.TCPServer(('127.0.0.1', PORT), functools.partial(Q, directory=ROOT)); threading.Thread(target=srv.serve_forever, daemon=True).start()
URL = f'http://127.0.0.1:{PORT}/'
ok = bad = 0
def check(c, label):
    global ok, bad
    print(('  ok  ' if c else 'FAIL  ') + label)
    if c: ok += 1
    else: bad += 1
INIT = "window.__RV_STATS = ''; window.__RV_SURPRISE = 0; window.__RV_STARTER = 'off'; window.RV_NO_SW = true;"
def stub(ctx):
    ctx.route('https://tiles.openfreemap.org/**', lambda r: r.fulfill(status=204, body=''))
    ctx.route('https://nominatim.openstreetmap.org/**', lambda r: r.fulfill(status=200, content_type='application/json', body='[]'))
def home(pg):
    if pg.url.startswith(URL) and pg.url.endswith('#/home'): pg.reload()
    else: pg.goto(URL + '#/home')
    pg.wait_for_selector('.tabbar .tab'); pg.wait_for_timeout(250)
def add(pg, n):
    pg.evaluate("(n) => { for (let i = 0; i < n; i++) RV.store.addRv({ name: 'Person ' + i, stage: 'initial', address: i + ' Elm St' }); return RV.store.flush(); }", n)
def daysago(pg, n):
    return pg.evaluate("(n) => RV.util.toDateStr(new Date(Date.now() - n * 864e5))", n)
with sync_playwright() as p:
    b = p.chromium.launch()
    # ---------- the backup card ----------
    ctx = b.new_context(viewport={'width': 390, 'height': 844}); ctx.add_init_script(INIT); stub(ctx)
    pg = ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
    home(pg); add(pg, 2); home(pg)
    check(pg.locator('.bknudge').count() == 0, 'two new contacts: no backup card yet')
    pg.evaluate("() => { RV.store.updateRv(RV.store.S.rvs[0].id, { createdAt: new Date(Date.now() - 3 * 864e5).toISOString() }); return RV.store.flush(); }"); home(pg)
    card = pg.locator('.bknudge')
    check(card.count() == 1, 'three days after the first contact the card shows')
    t = card.inner_text() if card.count() else ''
    conf = pg.evaluate("RV.drive.status().configured")
    check(('Keep a copy in Google Drive' in t and 'Back up to Google Drive' in t and 'daily copies kept for a week' in t) if conf else 'Keep a backup' in t, 'it asks for a Google Drive backup (%r)' % t[:80])
    check('Your 2 contacts are only on this phone' in t, 'and says how many contacts are only on this phone')
    check(pg.locator('.home > *').nth(0).evaluate("e => !e.classList.contains('a2hs')") and pg.locator('.a2hs').count() == 0, 'no Home Screen card outside an iPhone browser tab')
    pg.locator('.bknudge button.link', has_text='Not now').click(); pg.wait_for_timeout(150)
    check(pg.locator('.bknudge').count() == 0 and pg.evaluate("localStorage.getItem('rvapp.bkLaterN')") == '1', 'Not now hides it')
    home(pg); check(pg.locator('.bknudge').count() == 0, 'and it stays hidden')
    pg.evaluate("(d) => localStorage.setItem('rvapp.bkLater', d)", daysago(pg, 7)); home(pg)
    check(pg.locator('.bknudge').count() == 1, 'a week later it is back')
    pg.locator('.bknudge button.link').click(); pg.wait_for_timeout(150)
    pg.evaluate("(d) => localStorage.setItem('rvapp.bkLater', d)", daysago(pg, 14)); home(pg)
    check(pg.locator('.bknudge').count() == 0, 'after a second Not now, two weeks is not enough')
    pg.evaluate("(d) => localStorage.setItem('rvapp.bkLater', d)", daysago(pg, 21)); home(pg)
    check(pg.locator('.bknudge').count() == 1, 'three weeks is')
    pg.evaluate("(d) => localStorage.setItem('rvapp.lastBackup', d)", daysago(pg, 0)); home(pg)
    check(pg.locator('.bknudge').count() == 0, 'a backup today hides it')
    pg.evaluate("(d) => { localStorage.setItem('rvapp.lastBackup', d); localStorage.removeItem('rvapp.bkLater'); }", daysago(pg, 14)); home(pg)
    check('Last backup' in (pg.locator('.bknudge').inner_text() if pg.locator('.bknudge').count() else '') or not pg.evaluate("RV.drive.status().connected"), 'a backup 14 days old brings it back')
    check(pg.locator('.bknudge').count() == 1, '(the stale-backup card shows)')
    check(not errs, 'no page errors (%s)' % errs[:2])
    ctx.close()
    # ---------- an iPhone browser tab, with contacts ----------
    ctx = b.new_context(viewport={'width': 390, 'height': 844}); ctx.add_init_script(INIT + ' window.__RV_FORCE_IOS = 1;'); stub(ctx)
    pg = ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
    home(pg); add(pg, 6); home(pg)
    first = pg.locator('.home > *').nth(0)
    check(first.evaluate("e => e.classList.contains('a2hs')"), 'the Home Screen card leads Today')
    t = first.inner_text()
    check('Add Groundwork to your Home Screen' in t and 'a week goes by' in t, 'it says why (%r)' % t[:60])
    check('You have 6 contacts here' in t and 'back them up first' in t, 'and to back up the contacts first')
    check(pg.locator('.bknudge:not(.a2hs)').count() == 0, 'the backup card waits while the Home Screen card shows')
    pg.locator('.a2hs button', has_text='Show me how').click(); pg.wait_for_selector('.a2steps')
    sh = pg.locator('.sheet')
    check('Add Groundwork to your Home Screen' in sh.inner_text() and 'your contacts stay put' in sh.inner_text(), 'Show me how opens the steps')
    check(pg.locator('.a2steps > li').count() == 4, 'four steps')
    st = pg.locator('.a2steps').inner_text()
    check('Back up first' in st and 'Share' in st and 'Add to Home Screen' in st and 'Restore a Groundwork backup' in st, 'back up, Share, Add to Home Screen, Restore')
    check('back up before you ever remove its icon' in sh.inner_text(), 'it says to back up before removing the icon')
    pg.evaluate("() => { window.__dl = []; RV.ui.download = (name) => window.__dl.push(name); }")
    pg.locator('.a2acts button', has_text='download a backup file').click(); pg.wait_for_timeout(200)
    check(pg.evaluate("window.__dl.length") == 1 and 'Backed up today' in pg.locator('.a2steps').inner_text(), 'downloading a backup ticks the first step')
    pg.locator('.sheet button', has_text='Done').click(); pg.wait_for_timeout(200)
    check(pg.locator('.overlay').count() == 0, 'Done closes it')
    pg.evaluate("() => { const s = RV.drive.status; RV.drive.status = () => Object.assign({}, s(), { connected: true, tokenOk: true }); }")
    pg.locator('.a2hs button', has_text='Show me how').click(); pg.wait_for_selector('.a2steps')
    check('back up to Google Drive there' in pg.locator('.a2steps').inner_text(), 'with Drive connected, the last step is to connect Drive in the Home Screen app')
    pg.keyboard.press('Escape'); pg.wait_for_timeout(200)
    pg.locator('.a2hs button.link', has_text='Later').click(); pg.wait_for_timeout(150)
    check(pg.locator('.a2hs').count() == 0, 'Later hides it')
    home(pg); check(pg.locator('.a2hs').count() == 0, 'for the rest of this visit')
    pg2 = ctx.new_page(); home(pg2)
    check(pg2.locator('.a2hs').count() == 1, 'and it is back when Safari opens Groundwork again')
    check(not errs, 'no page errors (%s)' % errs[:2])
    ctx.close()
    # ---------- an iPhone browser tab, nothing added yet ----------
    ctx = b.new_context(viewport={'width': 390, 'height': 844}); ctx.add_init_script(INIT + ' window.__RV_FORCE_IOS = 1;'); stub(ctx)
    pg = ctx.new_page(); home(pg)
    t = pg.locator('.a2hs').inner_text() if pg.locator('.a2hs').count() else ''
    check('First, add Groundwork to your Home Screen' in t and 'before you add anyone' in t and pg.locator('.a2hs .a2mini li').count() == 3 and 'contacts here' not in t, 'a new user gets the card without the backup line: first, and the three steps on it')
    pg.locator('.a2hs button', has_text='Show me how').click(); pg.wait_for_selector('.a2steps')
    check('Add Groundwork to your Home Screen' in pg.locator('.sheet').inner_text() and pg.locator('.a2steps > li').count() == 3, 'three steps, no backup')
    pg.screenshot(path='/tmp/out/safety-steps-new.png') if os.path.isdir('/tmp/out') else None
    ctx.close()
    # ---------- v2.67 (sandbox): Android ----------
    # Firefox (can't install), nobody yet: go to Chrome, Getting started stays
    ctx = b.new_context(viewport={'width': 390, 'height': 844}); ctx.add_init_script(INIT + " window.__RV_FORCE_DROID = 'chrome';"); stub(ctx)
    ctx.grant_permissions(['clipboard-read', 'clipboard-write'], origin=URL.rstrip('/'))
    pg = ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e))); home(pg)
    t = pg.locator('.a2droid').inner_text() if pg.locator('.a2droid').count() else ''
    check('Groundwork works best from Chrome' in t and pg.locator('.a2droid .a2mini li').count() == 3, 'Android Firefox, nobody yet: works best from Chrome, three steps')
    check(pg.locator('.a2droid a:has-text("Open in Chrome")').get_attribute('href').startswith('intent://') and 'package=com.android.chrome' in pg.locator('.a2droid a:has-text("Open in Chrome")').get_attribute('href'), 'Open in Chrome hands the address to Chrome')
    check(pg.locator('.stlater-line').count() == 0, 'Getting started is not replaced on Android')
    pg.screenshot(path='/tmp/out/safety-droid-new.png') if os.path.isdir('/tmp/out') else None
    pg.locator('.a2droid button', has_text='Copy link').click(); pg.wait_for_timeout(300)
    check(pg.evaluate('navigator.clipboard.readText()') == URL, 'Copy link copies the address')
    pg.locator('.a2droid button', has_text='Not now').click(); pg.wait_for_timeout(200); home(pg)
    check(pg.locator('.a2droid').count() == 0, 'Not now hides it')
    pg.evaluate("(d) => localStorage.setItem('rvapp.a2hsDroidLater', d)", daysago(pg, 15)); home(pg)
    check(pg.locator('.a2droid').count() == 1, 'it comes back after two weeks')
    pg.evaluate("localStorage.setItem('rvapp.a2hsDroidN', '3')"); home(pg)
    check(pg.locator('.a2droid').count() == 0, 'and after the third Not now it stays away')
    pg.evaluate("localStorage.removeItem('rvapp.a2hsDroidN'); localStorage.removeItem('rvapp.a2hsDroidLater')")
    # with contacts: move by backup
    add(pg, 6); home(pg)
    t = pg.locator('.a2droid').inner_text() if pg.locator('.a2droid').count() else ''
    check('Move Groundwork to Chrome' in t and 'Your 6 contacts are in this browser' in t, 'with contacts: Move Groundwork to Chrome, back up first')
    check(pg.locator('.bknudge:not(.a2hs)').count() == 1, 'and the backup card still shows on Android')
    pg.locator('.a2droid button', has_text='Show me how').click(); pg.wait_for_selector('.a2steps')
    sh = pg.locator('.sheet').inner_text()
    check('Move to Chrome' in sh and pg.locator('.a2steps > li').count() == 3 and 'Chrome starts empty' in sh and 'null' not in sh, 'its steps: back up, open in Chrome and install, restore there')
    pg.screenshot(path='/tmp/out/safety-droid-move.png') if os.path.isdir('/tmp/out') else None
    check(not errs, 'no page errors (%s)' % errs[:2])
    ctx.close()
    # Chrome offered to install: one tap
    ctx = b.new_context(viewport={'width': 390, 'height': 844}); ctx.add_init_script(INIT + " window.__RV_FORCE_DROID = '';"); stub(ctx)
    pg = ctx.new_page(); home(pg)
    check(pg.locator('.a2droid').count() == 0, 'Chrome before it offers to install: no card')
    pg.evaluate("""() => { const e = new Event('beforeinstallprompt', { cancelable: true }); e.prompt = () => { window.__prompted = 1; return Promise.resolve(); };
      e.userChoice = Promise.resolve({ outcome: 'accepted' }); window.__RV_FORCE_DROID = 'install'; window.dispatchEvent(e); }""")
    pg.wait_for_selector('.a2droid', timeout=3000)
    check('Install Groundwork on this phone' in pg.locator('.a2droid').inner_text(), 'once it does, Today shows Install Groundwork on this phone')
    pg.screenshot(path='/tmp/out/safety-droid-install.png') if os.path.isdir('/tmp/out') else None
    pg.locator('.a2droid button', has_text='Install').click(); pg.wait_for_timeout(300)
    check(pg.evaluate('window.__prompted') == 1 and pg.locator('.a2droid').count() == 0, 'Install asks the browser, and the card goes once accepted')
    ctx.close()
    # ---------- v2.68 (sandbox): the install ribbon ----------
    def go(pg, hash):
        pg.goto(URL + hash); pg.wait_for_selector('.tabbar .tab'); pg.wait_for_timeout(250)
    def drag_up(pg, sel):
        bx = pg.locator(sel).bounding_box(); x, y = bx['x'] + bx['width'] / 2, bx['y'] + bx['height'] / 2
        pg.mouse.move(x, y); pg.mouse.down(); pg.mouse.move(x, y - 40, steps=4); pg.mouse.move(x, y - 160, steps=6); pg.mouse.up(); pg.wait_for_timeout(400)
    # not in a browser tab on a phone: never
    ctx = b.new_context(viewport={'width': 390, 'height': 844}); ctx.add_init_script(INIT); stub(ctx)
    pg = ctx.new_page(); home(pg); add(pg, 3); go(pg, '#/rvs')
    check(pg.locator('.ribbon').count() == 0, 'ribbon: none outside a phone browser tab')
    ctx.close()
    # iPhone, Safari tab
    ctx = b.new_context(viewport={'width': 390, 'height': 844}); ctx.add_init_script(INIT + ' window.__RV_FORCE_IOS = 1;'); stub(ctx)
    pg = ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
    home(pg); add(pg, 30); home(pg)
    check(pg.locator('.a2hs').count() == 1 and pg.locator('.ribbon').count() == 0, 'ribbon: not on Today while the Home Screen card shows')
    go(pg, '#/rvs')
    t = pg.locator('.ribbon').inner_text() if pg.locator('.ribbon').count() else ''
    check('Keep your contacts safe' in t and 'add to Home Screen' in t, 'ribbon: on Interested, no backup: keep your contacts safe (%r)' % t)
    tb = pg.locator('.topbar').bounding_box(); rb = pg.locator('.ribbon').bounding_box()
    check(abs(rb['y'] - (tb['y'] + tb['height'])) < 2 and rb['width'] >= 389, 'ribbon: edge to edge, right under the title')
    first = pg.locator('.view').bounding_box()
    check(first['y'] >= rb['y'] + rb['height'] - 1, 'ribbon: takes its own row, covers nothing at rest')
    pg.mouse.wheel(0, 600); pg.wait_for_timeout(300)
    tb = pg.locator('.topbar').bounding_box(); rb = pg.locator('.ribbon').bounding_box()
    check(abs(rb['y'] - (tb['y'] + tb['height'])) < 2, 'ribbon: stays under the title while scrolling')
    check('blur' in pg.locator('.ribbon').evaluate("e => getComputedStyle(e).backdropFilter || getComputedStyle(e).webkitBackdropFilter || ''"), 'ribbon: see-through glass')
    pg.screenshot(path='/tmp/out/ribbon-ios.png') if os.path.isdir('/tmp/out') else None
    pg.locator('.ribbon-in').click(); pg.wait_for_selector('.a2steps')
    check('Add Groundwork to your Home Screen' in pg.locator('.sheet').inner_text(), 'ribbon: a tap opens the Home Screen steps')
    pg.keyboard.press('Escape'); pg.wait_for_timeout(250)
    go(pg, '#/calendar'); check(pg.locator('.ribbon').count() == 1, 'ribbon: on the Calendar too')
    go(pg, '#/insights'); check(pg.locator('.ribbon').count() == 1, 'ribbon: and over the garden')
    rid = pg.evaluate("RV.store.S.rvs[0].id"); go(pg, '#/rv/' + rid)
    check(pg.locator('.ribbon').count() == 0, 'ribbon: not on a contact (a page with Back)')
    pg.evaluate("(d) => localStorage.setItem('rvapp.lastBackup', d)", daysago(pg, 2)); go(pg, '#/rvs')
    t = pg.locator('.ribbon').inner_text() if pg.locator('.ribbon').count() else ''
    check('works best from your Home Screen' in t and 'safe' not in t, 'ribbon: with a recent backup, the gentler words (%r)' % t)
    pg.evaluate("localStorage.removeItem('rvapp.lastBackup')"); go(pg, '#/rvs')
    drag_up(pg, '.ribbon')
    check(pg.locator('.ribbon').count() == 0 and pg.evaluate("localStorage.getItem('rvapp.ribbonHid')") == daysago(pg, 0), 'ribbon: swiping it up hides it')
    go(pg, '#/calendar'); check(pg.locator('.ribbon').count() == 0, 'ribbon: for the rest of the day')
    pg.evaluate("(d) => localStorage.setItem('rvapp.ribbonHid', d)", daysago(pg, 1)); go(pg, '#/rvs')
    check(pg.locator('.ribbon').count() == 1, 'ribbon: back the next day')
    home(pg); pg.locator('.a2hs button.link', has_text='Later').click(); home(pg)
    check(pg.locator('.a2hs').count() == 0 and pg.locator('.ribbon').count() == 1, 'ribbon: on Today once the card is put off with Later')
    check(not errs, 'ribbon: no page errors (%s)' % errs[:2])
    ctx.close()
    # Android browser that can't install: works best from Chrome, never "safe"; a swipe counts as Not now
    ctx = b.new_context(viewport={'width': 390, 'height': 844}); ctx.add_init_script(INIT + " window.__RV_FORCE_DROID = 'chrome';"); stub(ctx)
    pg = ctx.new_page(); home(pg); add(pg, 4); go(pg, '#/rvs')
    t = pg.locator('.ribbon').inner_text() if pg.locator('.ribbon').count() else ''
    check('works best from Chrome' in t and 'safe' not in t, 'ribbon: Android Firefox says works best from Chrome (%r)' % t)
    pg.locator('.ribbon-in').click(); pg.wait_for_selector('.a2steps')
    check('Move to Chrome' in pg.locator('.sheet').inner_text(), 'ribbon: its tap opens the Chrome steps')
    pg.keyboard.press('Escape'); pg.wait_for_timeout(250)
    drag_up(pg, '.ribbon')
    check(pg.locator('.ribbon').count() == 0 and pg.evaluate("localStorage.getItem('rvapp.a2hsDroidN')") == '1', 'ribbon: an Android swipe counts as Not now')
    ctx.close()
    b.close()
print('%d passed, %d failed' % (ok, bad))
sys.exit(1 if bad else 0)
