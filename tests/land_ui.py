"""The garden as a little world (sandbox, js/land.js): on the sandbox My garden opens on the land; a lot and a plant
with a name stake for every contact; districts by area, or by who lives near when there are no areas; tapping a plant
shows its card; district chips and the home button move the view; Classic garden switches back and Map returns.
Off the sandbox nothing changes.
Run: python3 tests/land_ui.py [shots dir]"""
import http.server, socketserver, threading, functools, sys, os, json
from playwright.sync_api import sync_playwright
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); PORT = 8811
SHOTS = sys.argv[1] if len(sys.argv) > 1 else None
if SHOTS: os.makedirs(SHOTS, exist_ok=True)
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
def shot(pg, n):
    if SHOTS: pg.screenshot(path=os.path.join(SHOTS, n + '.png'))

LAT0, LNG0 = 37.9700, -121.3000
DLAT, DLNG = 0.0010, 0.00127   # about 111 m each way
# a street grid with one diagonal avenue, a park, a canal
roads = []
for i in range(-2, 14):
    roads.append({'k': 'road', 'w': 2 if i == 5 else 1, 'g': [[LAT0 + i * DLAT, LNG0 - 3 * DLNG], [LAT0 + i * DLAT, LNG0 + 14 * DLNG]]})
    roads.append({'k': 'road', 'w': 1, 'g': [[LAT0 - 3 * DLAT, LNG0 + i * DLNG], [LAT0 + 14 * DLAT, LNG0 + i * DLNG]]})
roads.append({'k': 'road', 'w': 2, 'g': [[LAT0 - 2 * DLAT, LNG0 - 2 * DLNG], [LAT0 + 12 * DLAT, LNG0 + 12 * DLNG]]})
park = {'k': 'park', 'w': 1, 'g': [[LAT0 + 2.15 * DLAT, LNG0 + 1.15 * DLNG], [LAT0 + 2.15 * DLAT, LNG0 + 1.85 * DLNG], [LAT0 + 2.85 * DLAT, LNG0 + 1.85 * DLNG], [LAT0 + 2.85 * DLAT, LNG0 + 1.15 * DLNG]]}
canal = {'k': 'river', 'w': 1, 'g': [[LAT0 + 6.4 * DLAT, LNG0 - 3 * DLNG], [LAT0 + 6.2 * DLAT, LNG0 + 4 * DLNG], [LAT0 + 6.6 * DLAT, LNG0 + 14 * DLNG]]}
MAP = roads + [park, canal]
OAK = [[LNG0 - 0.2 * DLNG, LAT0 - 0.2 * DLAT], [LNG0 + 4.2 * DLNG, LAT0 - 0.2 * DLAT], [LNG0 + 4.2 * DLNG, LAT0 + 4.2 * DLAT], [LNG0 - 0.2 * DLNG, LAT0 + 4.2 * DLAT]]
LAKE = [[LNG0 + 6.0 * DLNG, LAT0 + 1.0 * DLAT], [LNG0 + 9.5 * DLNG, LAT0 + 1.0 * DLAT], [LNG0 + 9.5 * DLNG, LAT0 + 4.5 * DLAT], [LNG0 + 6.0 * DLNG, LAT0 + 4.5 * DLAT]]
PEOPLE = [  # name, stage, area, (lat, lng) as block fractions, visits
    ('Ana Ruiz', 'return', 'Oak Park', (0.5, 0.5), 4), ('Daniel Ortiz', 'study', 'Oak Park', (1.5, 2.6), 6),
    ('Maria Lopez', 'cultivating', 'Oak Park', (3.5, 0.5), 3), ('Sam Lee', 'initial', 'Oak Park', (2.5, 3.5), 1),
    ('Grace Kim', 'return', 'Oak Park', (0.6, 3.4), 5), ('Tom Park', 'potential', 'Oak Park', (3.4, 3.5), 0),
    ('Lena Shaw', 'return', 'Lakeview', (2.5, 7.5), 3), ('Omar Haddad', 'initial', 'Lakeview', (3.5, 8.6), 1),
    ('Rosa Diaz', 'cultivating', '', (8.5, 2.5), 2),
]

def seed(pg):
    return pg.evaluate("""([oak, lake, people, lat0, lng0, dlat, dlng]) => { const S = RV.store;
      S.saveSettings((s) => { s.lists.neighborhoods = ['Oak Park', 'Lakeview']; s.areaShapes = [
        { id: 'op', area: 'Oak Park', pts: oak }, { id: 'lv', area: 'Lakeview', pts: lake }]; });
      const ids = {};
      people.forEach(([name, stage, area, at, n]) => {
        const lat = lat0 + at[0] * dlat, lng = lng0 + at[1] * dlng;
        const r = S.addRv({ name, stage, address: (100 + n) + ' Oak St, Stockton', neighborhood: area, geo: { lat, lng, acc: 8, at: new Date().toISOString() } });
        ids[name] = r.id;
        for (let i = 0; i < n; i++) { const d = new Date(Date.now() - (i * 9 + 2) * 86400000); S.logVisit ? S.logVisit(r.id, { at: d.toISOString(), note: 'Talked ' + i }) : null; }
      });
      S.flush(); return ids; }""", [OAK, LAKE, PEOPLE, LAT0, LNG0, DLAT, DLNG])

with sync_playwright() as p:
    b = p.chromium.launch()
    def context(sandbox):
        ctx = b.new_context(viewport={'width': 390, 'height': 844}, has_touch=True)
        ctx.add_init_script("window.__RV_STATS = ''; window.__RV_SURPRISE = 0; window.__RV_STARTER = 'off'; window.RV_NO_SW = true; %s" % ('window.__RV_SANDBOX = 1;' if sandbox else ''))
        ctx.route('https://tiles.openfreemap.org/**', lambda r: r.fulfill(status=200, content_type='application/json', body='{"version":8,"sources":{},"layers":[]}'))
        ctx.route('https://nominatim.openstreetmap.org/**', lambda r: r.fulfill(status=200, content_type='application/json', body='[]'))
        ctx.route('https://overpass-api.de/**', lambda r: r.fulfill(status=500, body=''))
        return ctx
    ctx = context(True)
    pg = ctx.new_page()
    errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.goto(URL + '#/home'); pg.wait_for_selector('.tabbar .tab')
    check(pg.evaluate("document.body.classList.contains('sandbox')"), 'the sandbox label is on')
    ids = seed(pg)
    pg.goto(URL + '#/insights'); pg.wait_for_selector('.land-vp svg'); pg.wait_for_timeout(500)
    want = pg.evaluate("RV.store.items().filter((i) => i.att.state !== 'closed' && RV.garden.forItem(i, RV.store.S.settings, new Date()).form).length")
    check(want == 8 and pg.locator('.land-plant').count() == want, 'a plant for every contact with a plant (%d of %d)' % (pg.locator('.land-plant').count(), want))
    check(pg.locator('.land-stake').count() == want, 'each with a name stake')
    want = pg.evaluate("RV.store.items().filter((i) => i.att.state !== 'closed' && RV.garden.forItem(i, RV.store.S.settings, new Date()).form).length")
    pg.click('.land-dist'); pg.wait_for_timeout(150)
    chips = [t.split('\n')[0] for t in pg.locator('.land-list button:not(.all):not(.classic)').all_inner_texts()]
    check(set(chips) >= {'Oak Park', 'Lakeview'} and len(chips) == 3, 'the districts list: the two areas and one named after a street (%s)' % chips)
    pg.click('.land-dist'); pg.wait_for_timeout(150)
    shot(pg, 'l1-land')
    # tap a plant: its card
    name = pg.evaluate("(() => { const v = Array.from(document.querySelectorAll('.land-plant')).find((e) => { const r = e.getBoundingClientRect(); return r.left > 10 && r.right < 380 && r.top > 120 && r.bottom < 700; }); return v ? v.getAttribute('aria-label').split(',')[0] : ''; })()")
    pl = pg.locator('.land-plant[aria-label^="%s"]' % name)
    bb = pl.bounding_box(); pg.mouse.click(bb['x'] + bb['width'] / 2, bb['y'] + bb['height'] * 0.5)
    pg.wait_for_timeout(200)
    pg.wait_for_timeout(700)
    check(pg.locator('.land-card.up').count() == 1 and name in pg.locator('.land-card').inner_text(), 'tapping a plant slides up its card (%s)' % name)
    check(pg.locator('.land-card a.lco').get_attribute('href') == '#/rv/' + ids[name], 'Open goes to the contact')
    check('Record a visit' in pg.locator('.land-card').inner_text() or 'Log study' in pg.locator('.land-card').inner_text(), 'the card has Record a visit')
    check(abs(pg.evaluate("parseFloat(document.querySelector('.land-world').style.transform.split('scale(')[1])") - 0.85) < 0.01, "and the view glides to the standard closeness")
    shot(pg, 'l2-card')
    # drag pans the view and doesn't pick a plant
    t0 = pg.evaluate("document.querySelector('.land-world').style.transform")
    pg.mouse.move(200, 500); pg.mouse.down(); pg.mouse.move(120, 430, steps=6); pg.mouse.up(); pg.wait_for_timeout(100)
    t1 = pg.evaluate("document.querySelector('.land-world').style.transform")
    check(t0 != t1, 'dragging pans the land')
    pg.mouse.click(30, 200); pg.wait_for_timeout(400)
    check(pg.locator('.land-card').is_hidden(), 'tapping empty ground closes the card')
    # zoom with the wheel
    pg.mouse.move(195, 420); pg.mouse.wheel(0, -400); pg.wait_for_timeout(100)
    check('scale(' in pg.evaluate("document.querySelector('.land-world').style.transform"), 'zoom changes the scale')
    shot(pg, 'l3-zoomed')
    pg.click('.land-dist'); pg.click('.land-list button:has-text("Lakeview")'); pg.wait_for_timeout(800)
    shot(pg, 'l4-lakeview')
    pg.click('.land-dist'); pg.click('.land-list button.all'); pg.wait_for_timeout(800)
    # zoomed all the way out the land still moves up and down
    y0 = pg.evaluate("document.querySelector('.land-world').style.transform")
    pg.mouse.move(200, 400); pg.mouse.down(); pg.mouse.move(200, 300, steps=6); pg.mouse.up(); pg.wait_for_timeout(100)
    check(y0 != pg.evaluate("document.querySelector('.land-world').style.transform"), 'zoomed out, the land still moves up and down')
    # classic and back
    pg.click('.land-dist'); pg.click('.land-list button.classic'); pg.wait_for_timeout(500)
    check(pg.locator('.land-vp').count() == 0 and pg.locator('.gscene').count() == 1, 'Classic garden shows the old garden')
    pg.click('.land-back'); pg.wait_for_timeout(500)
    check(pg.locator('.land-vp').count() == 1, 'Map brings the land back')
    check(not errs, 'no page errors (%s)' % errs[:2])
    ctx.close()
    # no areas anywhere: districts by who lives near, named after their street
    ctx = context(True); pg = ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.goto(URL + '#/home'); pg.wait_for_selector('.tabbar .tab'); seed(pg)
    pg.evaluate("RV.store.saveSettings((s) => { s.areaShapes = []; }); RV.store.S.rvs.forEach((r) => { r.neighborhood = ''; r.address = (r.name.length % 2 ? '12 Pine St' : '40 Elm Ave') + ', Stockton'; RV.store.persistRv(r); }); RV.store.flush();")
    pg.goto(URL + '#/insights'); pg.wait_for_selector('.land-vp svg'); pg.wait_for_timeout(500)
    check(pg.locator('.land-plant').count() == 8, 'with no areas every contact still has a lot (%d)' % pg.locator('.land-plant').count())
    signs = pg.evaluate("Array.from(document.querySelectorAll('.land-sign')).map((t) => t.textContent)")
    check(signs and all(t.split(' ')[0] in ('Pine', 'Elm') for t in signs), 'districts named after their street (%s)' % signs)
    shot(pg, 'l5-noareas')
    check(not errs, 'no page errors without areas (%s)' % errs[:2])
    ctx.close()
    # a busy garden: 46 contacts in five areas and some with none
    ctx = context(True); pg = ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.goto(URL + '#/home'); pg.wait_for_selector('.tabbar .tab')
    n = pg.evaluate("""([lat0, lng0]) => { const S = RV.store; const areas = [['Monte Diablo', 0, 0, 12], ['Country Club East', 3, 8, 10], ['Country Club West', 3, -6, 7], ['Ben Holt', -6, 2, 6], ['March', -10, -2, 4], ['', 9, 1, 7]];
      const stages = ['return', 'cultivating', 'initial', 'study', 'return', 'potential'];
      let k = 0; areas.forEach(([a, dy, dx, n]) => { for (let i = 0; i < n; i++) { k++;
        const r = S.addRv({ name: 'P' + k + ' X', stage: stages[k % 6], neighborhood: a, address: (100 + k) + ' Elm St', geo: { lat: lat0 - (dy + (i % 3) * 0.3) * 0.002, lng: lng0 + (dx + Math.floor(i / 3) * 0.3) * 0.0025, acc: 8, at: new Date().toISOString() } });
        for (let j = 0; j < (k % 4) + 1; j++) S.logVisit(r.id, { at: new Date(Date.now() - (j * 9 + 2) * 86400000).toISOString(), note: 'x' }); } });
      S.flush(); return k; }""", [LAT0, LNG0])
    pg.goto(URL + '#/insights'); pg.wait_for_selector('.land-vp svg'); pg.wait_for_timeout(600)
    check(pg.locator('.land-plant').count() >= 38, 'a busy garden draws (%d plants)' % pg.locator('.land-plant').count())
    shot(pg, 'l6-busy')
    check(not errs, 'no page errors in a busy garden (%s)' % errs[:2])
    ctx.close()
    # off the sandbox: the garden is unchanged
    ctx = context(False); pg = ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.goto(URL + '#/home'); pg.wait_for_selector('.tabbar .tab'); seed(pg)
    pg.goto(URL + '#/insights'); pg.wait_for_timeout(600)
    check(pg.locator('.land-vp').count() == 0 and pg.locator('.gscene').count() == 1, 'off the sandbox My garden is the classic garden')
    check(not pg.evaluate("document.body.classList.contains('sandbox')"), 'and there is no sandbox label')
    check(not errs, 'no page errors off the sandbox (%s)' % errs[:2])
    b.close()
print('%d passed, %d failed' % (ok, bad))
sys.exit(1 if bad else 0)
