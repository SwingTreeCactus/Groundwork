"""Areas (v2.50, reworked in v2.66; v2.71 edits and draws on the Areas page's own map, the list scrolls in place): areas on the Interested map with their card, the Areas page (thumbnails, Draw,
Merge, options), drawing by tapping and press and hold (the magnifier), snapping, trimming, the contacts-inside
check, changing a shape, naming, sorting contacts in, renames and merges carrying the shape, and auto-assigning.
Run: python3 -I tests/areas_ui.py . <screenshot folder>"""
import http.server, socketserver, threading, functools, sys, json, time
from playwright.sync_api import sync_playwright
ROOT, OUT = sys.argv[1], sys.argv[2]; PORT = 8793
class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
socketserver.TCPServer.allow_reuse_address = True
s = socketserver.TCPServer(('127.0.0.1', PORT), functools.partial(Q, directory=ROOT)); threading.Thread(target=s.serve_forever, daemon=True).start()
ok = 0; bad = 0
def location_hash(pg):
    return pg.evaluate('location.hash')

def check(c, label):
    global ok, bad
    print(('  ok   ' if c else '  FAIL ') + label)
    if c: ok += 1
    else: bad += 1
import os; os.makedirs(OUT, exist_ok=True)
H = {'Access-Control-Allow-Origin': '*'}
STYLE = json.dumps({'version': 8, 'sources': {}, 'layers': [{'id': 'background', 'type': 'background', 'paint': {'background-color': '#ffffff'}}]})
with sync_playwright() as p:
    b = p.chromium.launch(); c = b.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2, service_workers='block')
    c.add_init_script('window.__RV_STATS = ""; window.__RV_SURPRISE = 0; window.__RV_STARTER = "off"')
    c.route('https://tiles.openfreemap.org/**', lambda r: r.fulfill(status=200, content_type='application/json', headers=H, body=STYLE))
    c.route('https://nominatim.openstreetmap.org/search**', lambda r: r.fulfill(status=200, content_type='application/json', headers=H, body=json.dumps([{'lat': '37.968', 'lon': '-121.307'}])))
    c.route('https://nominatim.openstreetmap.org/reverse**', lambda r: r.fulfill(status=200, content_type='application/json', headers=H, body='{}'))
    pg = c.new_page()
    errs = []; pg.on('pageerror', lambda e: errs.append(str(e))); pg.on('console', lambda m: errs.append(m.text) if m.type == 'error' and 'Failed to load resource' not in m.text else None)
    base = f'http://127.0.0.1:{PORT}/'
    ev = pg.evaluate
    pg.goto(base + '#/home'); pg.wait_for_selector('.tabbar .tab')
    ev("""() => {
      const ST = RV.store;
      ST.saveSettings(s => { s.lists.neighborhoods = ['Oak Park', 'Lakeview']; s.areaShapes = [{ id: 'lv', area: 'Lakeview', pts: [[-121.300, 37.960], [-121.290, 37.960], [-121.290, 37.970], [-121.300, 37.970]] }]; });
      window.__ids = {
        a: ST.addRv({ name: 'Ana Ruiz', stage: 'initial', geo: { lat: 37.965, lng: -121.305 } }).id,
        b: ST.addRv({ name: 'Ben Lee', stage: 'initial', neighborhood: 'Lakeview', geo: { lat: 37.966, lng: -121.308 } }).id,
        d: ST.addRv({ name: 'Dee Walker', stage: 'initial', neighborhood: 'Oak Park' }).id,
        e: ST.addRv({ name: 'Eli Grant', stage: 'initial', neighborhood: 'Lakeview', geo: { lat: 37.965, lng: -121.295 } }).id,
      };
    }""")
    ev("localStorage.setItem('rvapp.rvsView', 'map')")
    pg.goto(base + '#/rvs'); pg.wait_for_selector('.gmap')
    pg.wait_for_function("document.querySelector('.gmap').gmapMap && document.querySelector('.gmap').gmapMap() && document.querySelector('.gmap').gmapMap().loaded()", timeout=20000)
    gm = "document.querySelector('.gmap').gmapMap()"
    # ---- areas on the map, like plants ----
    check(pg.locator('.gmap-areas').inner_text().strip() == 'Edit areas' and pg.locator('.gmap-areas').get_attribute('href') == '#/areas', 'the map’s Edit areas opens the Areas page')
    eb = pg.locator('.gmap-areas').bounding_box(); cb = pg.locator('.gmap-chip').bounding_box()
    check(pg.locator('.gmap-top .gmap-chip + .gmap-areas').count() == 1 and eb['height'] >= 44 and abs(eb['y'] - cb['y']) < 2, 'v2.71: Edit areas is a full-size chip in the top row, beside All · N')
    check(ev("getComputedStyle(document.querySelector('.gmap-areas')).backgroundColor") != ev("getComputedStyle(document.querySelector('.gmap-chip')).backgroundColor"), 'and stands out from it (dark)')
    # v2.71.1 (board O): the map edge to edge, a full-width switch, search behind a magnifier
    gb = pg.locator('.rvsview .gmap').bounding_box(); tbb = pg.locator('.tabbar').bounding_box()
    check(gb['x'] == 0 and abs(gb['width'] - 390) < 1 and abs(gb['y'] + gb['height'] - tbb['y']) < 3, 'the map runs edge to edge, down to the tabs (%s)' % gb)
    check(pg.locator('.topbar .tbar .vswitch').count() == 1 and pg.locator('.vswitch').bounding_box()['width'] > 240, 'v2.71.2: the switch sits in the title row')
    check(pg.locator('.topbar h1').bounding_box()['width'] <= 1 and pg.locator('.topbar h1').inner_text() == 'Interested', 'the title is for screen readers only (the tab bar names it)')
    sb = pg.locator('.topbar .vswitch').bounding_box(); mb = pg.locator('.topbar .srchbtn').bounding_box()
    check(abs((sb['y'] + sb['height'] / 2) - (mb['y'] + mb['height'] / 2)) < 4, 'switch, magnifier and menu share one row')
    check(pg.locator('.gmap .maplibregl-ctrl-bottom-left .maplibregl-ctrl-attrib').count() == 1 and pg.locator('.gmap .maplibregl-compact-show').count() == 0, 'the map credit is a small closed ⓘ at the bottom left')
    check(pg.locator('.topbar .srchbtn').count() == 1 and pg.locator('.sbar2').is_hidden() and pg.locator('.fbtn').is_hidden(), 'search and filters hide behind a magnifier in the title bar')
    pg.click('.srchbtn'); time.sleep(0.2)
    check(pg.locator('.sbar2').is_visible() and ev("document.activeElement && document.activeElement.type") == 'search' and pg.locator('.srchbtn').get_attribute('aria-expanded') == 'true', 'the magnifier opens search, ready to type, with the filters')
    pg.click('.srchbtn'); time.sleep(0.2)
    check(pg.locator('.sbar2').is_hidden(), 'and closes it again')
    check(ev(gm + ".getLayer('g-areas-fill') && " + gm + ".getSource('g-areas').serialize().data.features.length") == 1, 'area shapes always show on the map')
    check(pg.locator('.garea:has-text("Lakeview")').count() == 1, 'with the area’s name on it')
    pg.click('.garea:has-text("Lakeview")'); time.sleep(0.9)
    card = pg.locator('.gcard.acard2')
    check(card.is_visible() and 'Lakeview' in card.inner_text() and '2 people' in card.inner_text(), 'tapping an area brings up its card (%s)' % card.inner_text().replace('\n', ' | '))
    check(card.locator('a:has-text("See people")').get_attribute('href') == '#/rvs/area/Lakeview' and card.locator('a:has-text("All areas")').get_attribute('href') == '#/areas', 'See people and All areas')
    check(card.locator('.actile').all_inner_texts() == ['Edit shape', 'Rename', 'Merge', 'Remove'] and card.locator('.ambtn').count() == 0, 'v2.69: its actions on the card, no ⋯ (%s)' % card.locator('.actile').all_inner_texts())
    zz = ev(gm + ".getZoom()"); check(zz > 13, 'the map zooms to the area (%s)' % zz)
    pg.screenshot(path=f'{OUT}/a0-card.png')
    pg.locator('.gcard.acard2 .scgrab').evaluate('b => b.click()'); time.sleep(0.4)
    check(pg.locator('.gcard.acard2').count() == 0 or pg.locator('.gcard').is_hidden(), 'the card closes')

    # ---- the Areas page ----
    pg.goto(base + '#/areas'); pg.wait_for_selector('.apage')
    rows = pg.locator('.alist .arow').all_inner_texts()
    check(any('Lakeview' in r and '2 people' in r for r in rows) and any('Oak Park' in r and 'Draw' in r for r in rows), 'areas listed with their people, and Draw where there is no shape (%s)' % rows)
    check(all(pg.locator('.alist .arow').nth(i).bounding_box()['height'] <= 50 for i in range(pg.locator('.alist .arow').count())), 'v2.71: one line an area')
    am = "document.querySelector('.apage .gmap').gmapMap()"
    pg.wait_for_function(am + " && " + am + ".loaded() && " + am + ".getSource('g-areas')", timeout=20000); time.sleep(0.8)
    check(pg.locator('.aovbox').count() == 0 and ev(am + ".getSource('g-areas').serialize().data.features.length") == 1, 'v2.70: the page is the map, with the area shapes on it (no drawing)')
    check(pg.locator('.arow:has-text("Lakeview") .aswatch:not(.none)').count() == 1 and pg.locator('.arow:has-text("Oak Park") .aswatch.none').count() == 1, 'the list marks which areas have a shape')
    check(pg.locator('.apanel .aphead').inner_text().startswith('2 areas') and pg.locator('.adrawbtn').count() == 1, 'the list is in a panel at the foot; Draw is in the title bar')
    check('Pull' not in pg.locator('.apanel').inner_text() and pg.locator('.amore').count() == 0 and pg.locator('.apgrab').count() == 0, 'v2.71: no pull up / pull down and no ⋯')
    check(pg.locator('.aphead .anew').inner_text().strip() == 'New area', 'New area sits in the panel’s head')
    ph = pg.locator('.apanel').bounding_box()['height']
    check(ev("getComputedStyle(document.querySelector('.apbody')).overflowY") == 'auto' and ph <= 320, 'the panel fits its rows, and its list scrolls inside it (%d px)' % ph)
    ev("(() => { RV.store.saveSettings(s => { for (let i = 1; i <= 9; i++) s.lists.neighborhoods.push('Zone ' + i); }); })()"); time.sleep(0.4)
    ph2 = pg.locator('.apanel').bounding_box()['height']
    sc = ev("(() => { const b = document.querySelector('.apbody'); b.scrollTop = 400; return [b.scrollHeight > b.clientHeight, b.scrollTop > 0, document.querySelectorAll('.alist .arow').length, b.scrollHeight, b.clientHeight]; })()")
    check(280 <= ph2 <= 320 and sc[:2] == [True, True], 'with many areas it stops at about a third of the screen and scrolls where it sits (%d px, %s)' % (ph2, sc))
    ev("(() => { RV.store.saveSettings(s => { s.lists.neighborhoods = s.lists.neighborhoods.filter(n => !/^Zone /.test(n)); }); })()"); time.sleep(0.3)
    check(pg.locator('.tab[aria-current="page"]').inner_text().strip() == 'Interested', 'the page belongs to the Interested tab')
    pg.screenshot(path=f'{OUT}/a1-page.png')

    # ---- draw a new shape by tapping (Draw on the map), named at the end ----
    pg.click('.adrawbtn'); pg.wait_for_selector('.aedit')
    pg.wait_for_function("document.querySelector('.aedit').aeditApi.map() && document.querySelector('.aedit').aeditApi.map().getSource('ae-areas')", timeout=20000)
    api = "document.querySelector('.aedit').aeditApi"
    check(ev(api + ".map() === " + am), 'v2.71: drawing happens on the Areas page’s own map (no separate screen)')
    check(location_hash(pg) == '#/areas' and pg.locator('.ae-title').inner_text() == 'New area' and pg.locator('.ae-how').count() == 0, 'a new area, on this page')
    check(pg.locator('.tabbar').is_hidden() and pg.locator('.apanel').is_hidden() and pg.locator('.adrawbtn').is_hidden(), 'the tabs, the list and Draw step aside while drawing')
    check(pg.locator('.ae-tools button:has-text("Undo corner")').is_disabled() and pg.locator('.ae-btns button:has-text("Done")').is_disabled(), 'Undo corner at the top; Done waits for three corners')
    check('Press and hold' in pg.locator('.ae-panel').inner_text(), 'the bar says press and hold places a corner exactly')
    ev(api + ".map().jumpTo({ center: [-121.302, 37.964], zoom: 13 })"); time.sleep(0.3)
    def tap(lng, lat, dx=0, dy=0):
        pt = ev(f"(() => {{ const m = {api}.map(), q = m.project([{lng}, {lat}]), r = m.getCanvas().getBoundingClientRect(); return [r.left + q.x, r.top + q.y]; }})()")
        pg.mouse.click(pt[0] + dx, pt[1] + dy); time.sleep(0.15)
    tap(-121.312, 37.970)
    tap(-121.300, 37.970, 6, -5)  # near Lakeview's corner: snaps onto it
    d = ev(api + "._draft()")
    check(len(d['pts']) == 2 and d['pts'][1] == [-121.3, 37.97] and d['snaps'][1], 'a corner tapped near a neighbour’s corner snaps exactly onto it (%s)' % d['pts'][1:])
    check('Snapped to a corner of Lakeview' in pg.locator('.ae-msg').inner_text(), 'and says so')
    tap(-121.296, 37.963)  # inside Lakeview
    # press and hold: the magnifier, and the corner drops where the finger lets go
    pt = ev(f"(() => {{ const m = {api}.map(), q = m.project([-121.312, 37.958]), r = m.getCanvas().getBoundingClientRect(); return [r.left + q.x, r.top + q.y]; }})()")
    pg.mouse.move(pt[0] - 12, pt[1] - 8); pg.mouse.down(); time.sleep(0.6)
    check(pg.locator('.ae-loupe').is_visible(), 'press and hold shows the magnifier')
    lb = pg.locator('.ae-loupe').bounding_box()
    check(lb['y'] + lb['height'] < pt[1] - 8, 'above the finger')
    pg.mouse.move(pt[0], pt[1], steps=4); time.sleep(0.2); pg.mouse.up(); time.sleep(0.4)
    d = ev(api + "._draft()")
    check(pg.locator('.ae-loupe').is_hidden() and len(d['pts']) == 4 and abs(d['pts'][3][0] + 121.312) < 2e-4 and abs(d['pts'][3][1] - 37.958) < 2e-4, 'letting go drops one corner where the finger was, and the magnifier goes (%s)' % d['pts'][3:])
    check(ev(api + ".map().dragPan.isEnabled()"), 'the map pans again after')
    check(pg.locator('.ae-h.first').count() == 1 and 'the first corner, to close' in pg.locator('.ae-msg').inner_text() and pg.locator('.ae-btns button:has-text("Done")').is_enabled(), 'with three corners Done or the first corner closes it')
    pg.click('.ae-tools button:has-text("Undo corner")'); time.sleep(0.2)
    check(len(ev(api + "._draft().pts")) == 3, 'Undo corner takes the last one off')
    pg.mouse.move(pt[0] - 12, pt[1] - 8); pg.mouse.down(); time.sleep(0.6); pg.mouse.move(pt[0], pt[1], steps=4); time.sleep(0.2); pg.mouse.up(); time.sleep(0.4)
    pg.locator('.ae-h.first').click(); time.sleep(0.6)
    d = ev(api + "._draft()")
    check(d['closed'] and 'Trimmed where it crossed Lakeview' in pg.locator('.ae-msg').inner_text(), 'closing trims the part that crossed Lakeview (%s)' % pg.locator('.ae-msg').inner_text())
    check(all(p[0] <= -121.3 + 1e-6 for p in d['pts']), 'nothing of the shape is left inside Lakeview')
    pg.screenshot(path=f'{OUT}/a2-closed.png')
    n0 = len(d['pts'])
    check(pg.locator('.ae-mid').count() == n0, 'a small dot sits in the middle of each side')
    bb = pg.locator('.ae-mid').first.bounding_box()
    pg.mouse.move(bb['x'] + bb['width'] / 2, bb['y'] + bb['height'] / 2); pg.mouse.down(); pg.mouse.move(bb['x'] + 30, bb['y'] - 30, steps=6)
    check(pg.locator('.ae-loupe').is_visible(), 'dragging shows the magnifier too')
    pg.mouse.up(); time.sleep(0.5)
    check(len(ev(api + "._draft().pts")) == n0 + 1 and pg.locator('.ae-loupe').is_hidden(), 'dragging a side’s dot adds a corner')
    before = ev(api + "._draft().pts")
    bb = pg.locator('.ae-h').nth(0).bounding_box()
    pg.mouse.move(bb['x'] + bb['width'] / 2, bb['y'] + bb['height'] / 2); pg.mouse.down(); pg.mouse.move(bb['x'] - 25, bb['y'] - 10, steps=6); pg.mouse.up(); time.sleep(0.5)
    after = ev(api + "._draft().pts")
    check(len(after) == len(before) and after[0] != before[0], 'dragging a corner moves it')
    pg.locator('.ae-h').nth(2).click(); time.sleep(0.3)
    check(len(ev(api + "._draft().pts")) == len(after) - 1 and 'Corner removed' in pg.locator('.ae-msg').inner_text(), 'tapping a corner removes it')
    pg.click('.ae-tools button:has-text("Undo")'); time.sleep(0.3)
    check(len(ev(api + "._draft().pts")) == len(after), 'Undo brings it back')
    n1 = len(after)
    pg.locator('.ae-mid').first.click(); time.sleep(0.3)
    check(len(ev(api + "._draft().pts")) == n1 + 1, 'v2.71: tapping a side’s dot adds a corner too')
    pg.click('.ae-tools button:has-text("Undo")'); time.sleep(0.3)
    # ---- name it, on the bar ----
    check(pg.locator('.ae-name').count() == 1 and pg.locator('.ae-btns button').all_inner_texts() == ['Keep drawing', 'Save'], 'a closed new shape is named on the bar: Keep drawing / Save')
    picks = pg.locator('.ae-freebtn').all_inner_texts()
    check('Oak Park' in picks and 'Lakeview' not in picks, 'it offers areas with no shape, not ones that have one (%s)' % picks)
    pg.screenshot(path=f'{OUT}/a2b-name.png')
    pg.locator('.ae-name').fill(' lakeview '); pg.click('.ae-btns button:has-text("Save")'); time.sleep(0.3)
    check('Lakeview already has a shape' in pg.locator('.ae-err').inner_text(), 'a new name matching an area with a shape is refused')
    pg.click('.ae-freebtn:has-text("Oak Park")'); time.sleep(0.1)
    check(pg.locator('.ae-name').input_value() == 'Oak Park', 'tapping one fills the name')
    pg.click('.ae-btns button:has-text("Save")')
    pg.wait_for_selector('.ae-sort', timeout=8000)
    check(pg.locator('.aedit').count() == 0 and pg.locator('.tabbar').is_visible(), 'saving closes the drawing; the tabs come back')
    sh = ev("RV.areas.list(RV.store.S.settings).map(s => s.area)")
    check(sorted(sh) == ['Lakeview', 'Oak Park'], 'Oak Park’s shape is saved (%s)' % sh)
    over = ev("""(() => { const L = RV.areas.list(RV.store.S.settings), r = (s) => [s.pts.concat([s.pts[0]])];
      const x = polygonClipping.intersection(r(L[0]), r(L[1])); return x.reduce((a, poly) => a + RV.areas.ringArea(poly[0]), 0); })()""")
    check(over < 1e-9, 'the two shapes do not overlap (%g)' % over)
    # ---- sort ----
    mv = pg.locator('.ae-move:has(input)').all_inner_texts()
    check(len(mv) == 2 and any('Ana Ruiz' in m and 'No area' in m for m in mv) and any('Ben Lee' in m and 'Lakeview' in m for m in mv), 'Sort lists who is inside Oak Park and where they move from (%s)' % mv)
    check('Dee Walker' in pg.locator('.ae-left').inner_text() and 'Not on the map yet' in pg.locator('.ae-left').inner_text(), 'contacts not on the map are left as they are')
    pg.locator('.ae-move:has-text("Ben Lee") input').uncheck()
    check(pg.locator('.ae-sort button[type=submit]').inner_text() == 'Move 1', 'unticking updates the count')
    pg.click('.ae-sort button[type=submit]'); time.sleep(0.4)
    check(pg.locator('.gcard.acard2:not([hidden]) .scn b').inner_text() == 'Oak Park', 'then Oak Park’s card is up on the map')
    pg.click('.gcard.acard2 .scall'); time.sleep(0.3)
    r = ev("({ a: RV.store.rvById(window.__ids.a).neighborhood, b: RV.store.rvById(window.__ids.b).neighborhood })")
    check(r == {'a': 'Oak Park', 'b': 'Lakeview'}, 'only the ticked contact moved (%s)' % r)
    check(pg.locator('.asort').count() == 1 and 'Sort 1 contact' in pg.locator('.asort').inner_text(), 'the Areas page offers to sort the one left over')
    check(pg.locator('.arow:has(.an:text-is("Oak Park")) .aswatch:not(.none)').count() == 1 and pg.locator('.arow:has(.an:text-is("Oak Park")) button:has-text("Draw")').count() == 0, 'Oak Park now shows its shape, no Draw')
    check(pg.locator('.toast:has-text("drawn")').count() == 0, 'no Undo message after drawing')

    # ---- Draw on an area that has contacts: opens on them, name set; the contacts-inside check ----
    ev("""(() => { RV.store.saveSettings(s => { s.lists.neighborhoods.push('Weston'); });
      window.__ids.w1 = RV.store.addRv({ name: 'Wes One', stage: 'initial', neighborhood: 'Weston', geo: { lat: 37.940, lng: -121.300 } }).id;
      window.__ids.w2 = RV.store.addRv({ name: 'Wes Two', stage: 'initial', neighborhood: 'Weston', geo: { lat: 37.938, lng: -121.296 } }).id; })()""")
    pg.goto(base + '#/rvs'); pg.goto(base + '#/areas'); pg.wait_for_selector('.arow:has-text("Weston")')
    pg.wait_for_function(am + " && " + am + ".loaded() && " + am + ".getSource('g-areas')", timeout=20000)
    pg.click('.arow:has-text("Weston") button:has-text("Draw")'); pg.wait_for_selector('.aedit')
    pg.wait_for_function("document.querySelector('.aedit').aeditApi.map() && document.querySelector('.aedit').aeditApi.map().getSource('ae-pins')", timeout=20000); time.sleep(0.8)
    check(pg.locator('.ae-title').inner_text() == 'Weston' and 'Tap around Weston’s 2 contacts' in pg.locator('.ae-msg').inner_text(), 'Draw on an area opens with its name set and says whose contacts to draw around (%s)' % pg.locator('.ae-msg').inner_text())
    mine = ev(api + ".map().getSource('ae-pins').serialize().data.features.filter(f => f.properties.mine).length")
    inview = ev(f"(() => {{ const b = {api}.map().getBounds(); return [[-121.300, 37.940], [-121.296, 37.938]].every(p => b.contains(p)); }})()")
    check(mine == 2 and inview, 'its two contacts stand out and are in view')
    for ll in ([-121.3005, 37.9405], [-121.2990, 37.9405], [-121.3000, 37.9390]):
        tap(*ll)
    pg.click('.ae-btns button:has-text("Done")'); time.sleep(0.6)
    check('1 of Weston’s 2 contacts is inside' in pg.locator('.ae-msg').inner_text(), 'Done closes it and says how many of its contacts are inside (%s)' % pg.locator('.ae-msg').inner_text())
    pg.click('.ae-btns button:has-text("Keep drawing")'); time.sleep(0.2)
    check(not ev(api + "._draft().closed"), 'Keep drawing opens it again')
    for _ in range(3): pg.click('.ae-tools button:has-text("Undo corner")'); time.sleep(0.1)
    for ll in ([-121.3005, 37.9405], [-121.2955, 37.9405], [-121.2955, 37.9375], [-121.3005, 37.9375]):
        tap(*ll)
    pg.locator('.ae-h.first').click(); time.sleep(0.6)
    check('All 2 of Weston’s contacts are inside' in pg.locator('.ae-msg').inner_text(), 'and when all are inside (%s)' % pg.locator('.ae-msg').inner_text())
    pg.screenshot(path=f'{OUT}/a3-weston.png')
    pg.click('.ae-btns button:has-text("Save")'); time.sleep(1.0)
    check(pg.locator('.aedit').count() == 0 and pg.locator('.arow:has-text("Weston") .aswatch:not(.none)').count() == 1, 'Save keeps Weston’s shape')
    check(pg.locator('.gcard.acard2:not([hidden]) .scn b').inner_text() == 'Weston', 'and brings up Weston’s card')
    pg.click('.gcard.acard2 .scall'); time.sleep(0.4)

    # ---- v2.70: tapping a shaped area's row brings up its card right here ----
    pg.wait_for_function(am + " && " + am + ".loaded()", timeout=20000)
    pg.click('.arow:has-text("Weston") .amain'); time.sleep(1.2)
    check(location_hash(pg) == '#/areas' and pg.locator('.gcard.acard2:not([hidden]) .scn b').inner_text() == 'Weston' and pg.locator('.apanel').is_hidden(), 'tapping it brings up Weston’s card on this page, the list tucked away')
    onw = ev("(() => { const m = document.querySelector('.apage .gmap').gmapMap(), b = RV.areas.bounds(RV.areas.shapeOf(RV.store.S.settings, 'Weston').pts), v = m.getBounds(); return v.contains([(b[0][0]+b[1][0])/2, (b[0][1]+b[1][1])/2]); })()")
    check(onw, 'and the map is on Weston')
    fitok = ev("""(() => { const m = document.querySelector('.apage .gmap').gmapMap(), sh = RV.areas.shapeOf(RV.store.S.settings, 'Weston').pts;
      const ys = sh.map(p => m.project(p).y), box = document.querySelector('.apage .gmap').getBoundingClientRect(), card = document.querySelector('.gcard.acard2').getBoundingClientRect();
      return Math.max(...ys) + box.top <= card.top + 2 && Math.min(...ys) + box.top >= box.top - 2; })()""")
    check(fitok, 'v2.70.1: the whole shape sits in the map above the card')
    pg.screenshot(path=f'{OUT}/a3b-row-to-map.png')
    pg.click('.gcard.acard2 .scall'); time.sleep(0.4)
    check(pg.locator('.apanel').is_visible() and pg.locator('.gcard.acard2:not([hidden])').count() == 0, 'All areas closes the card and the list comes back')

    # ---- v2.69: a drawn area's options are its card on the map ----
    def to_card(n):
        pg.goto(base + '#/home'); pg.goto(base + '#/areas'); pg.wait_for_selector('.arow')
        pg.wait_for_function(am + " && " + am + ".loaded()", timeout=20000)
        pg.click('.arow:has(.an:text-is("%s")) .amain' % n); time.sleep(1.2)
        return pg.locator('.gcard.acard2:not([hidden])')
    card = to_card('Lakeview')
    check(card.locator('.scn b').inner_text() == 'Lakeview' and pg.locator('.sheet .aopts').count() == 0 and location_hash(pg) == '#/areas', 'a drawn area’s row opens its card on this page\'s map, not a sheet')
    check(card.locator('.actile').all_inner_texts() == ['Edit shape', 'Rename', 'Merge', 'Remove'], 'the card: Edit shape, Rename, Merge, Remove (%s)' % card.locator('.actile').all_inner_texts())
    check(pg.locator('.apreview').count() == 0, 'no sketch anywhere')
    pg.screenshot(path=f'{OUT}/a4-card-actions.png')
    card.locator('.actile:has-text("Edit shape")').click(); pg.wait_for_selector('.aedit')
    pg.wait_for_function("document.querySelector('.aedit').aeditApi.map() && document.querySelector('.aedit').aeditApi.map().loaded()", timeout=20000); time.sleep(0.8)
    check(ev(api + "._mode()") == 'shape' and ev(api + ".map() === " + am) and pg.locator('.ae-title').inner_text() == 'Lakeview', 'v2.71: Edit shape changes it right on this map')
    check(pg.locator('.ae-tools').inner_text().strip() == 'Redraw' and pg.locator('.ae-rmshape').count() == 1 and pg.locator('.ae-btns button').all_inner_texts() == ['Cancel', 'Done'], 'Redraw at the top; Remove shape, Cancel and Done on the bar')
    check(pg.locator('.ae-h').count() == 4 and pg.locator('.ae-mid').count() == 4 and pg.locator('.gcard.acard2:not([hidden])').count() == 0, 'its corners and side dots are there; the card steps aside')
    check(ev("document.querySelector('.apage .gmap').classList.contains('editing')") and pg.locator('.garea').first.is_hidden(), 'the page’s faint areas and labels step aside (the editor draws its own)')
    pg.screenshot(path=f'{OUT}/a4b-edit-shape.png')
    pg.click('.ae-btns button:has-text("Cancel")'); time.sleep(0.8)
    check(pg.locator('.aedit').count() == 0 and pg.locator('.gcard.acard2:not([hidden]) .scn b').inner_text() == 'Lakeview', 'Cancel goes back to Lakeview’s card')
    gb2 = pg.locator('.gcard.acard2 .scgrab').bounding_box()
    check(gb2 is None or (gb2['width'] <= 1 and gb2['height'] <= 1), 'v2.71.2: no grab handle shows on the card')
    check(ev("document.querySelector('.apage .gmap').gmapMap().getLayoutProperty('g-areas-fill', 'visibility')") != 'none', 'and the areas show again')
    # drag a corner and tap Done: saved, back on the card
    pts0 = ev("RV.areas.shapeOf(RV.store.S.settings, 'Lakeview').pts")
    card.locator('.actile:has-text("Edit shape")').click(); pg.wait_for_selector('.ae-h'); time.sleep(0.8)
    bb = pg.locator('.ae-h').nth(1).bounding_box()
    pg.mouse.move(bb['x'] + bb['width'] / 2, bb['y'] + bb['height'] / 2); pg.mouse.down(); pg.mouse.move(bb['x'] + 30, bb['y'] - 20, steps=6); pg.mouse.up(); time.sleep(0.4)
    pg.click('.ae-btns button:has-text("Done")'); time.sleep(1.0)
    pts1 = ev("RV.areas.shapeOf(RV.store.S.settings, 'Lakeview').pts")
    check(pts1 != pts0 and pg.locator('.aedit').count() == 0 and pg.locator('.gcard.acard2:not([hidden]) .scn b').inner_text() == 'Lakeview', 'dragging a corner and Done saves the shape and goes back to the card')
    card = to_card('Lakeview')
    # Merge on the card: the list, then Cancel back to the actions
    card = to_card('Lakeview')
    card.locator('.actile:has-text("Merge")').click(); time.sleep(0.2)
    check(card.locator('.scn b').inner_text() == 'Merge Lakeview into…' and card.locator('.acpick').count() >= 2, 'Merge lists the other areas on the card')
    check('shape' in card.locator('.acsub').inner_text(), 'and says whose shape is kept (%s)' % card.locator('.acsub').inner_text())
    pg.screenshot(path=f'{OUT}/a5-card-merge.png')
    card.locator('button:has-text("Cancel")').click(); time.sleep(0.2)
    check(card.locator('.actile').count() == 4, 'Cancel goes back to the actions')
    # Remove on the card asks first, in place
    card.locator('.actile:has-text("Remove")').click(); time.sleep(0.2)
    check('Remove Lakeview?' in card.inner_text() and 'stay in Groundwork' in card.inner_text() and 'The shape goes too' in card.inner_text(), 'Remove asks on the card (%s)' % card.inner_text().replace(chr(10), ' | '))
    card.locator('button:has-text("Cancel")').click(); time.sleep(0.2)
    # rename onto another area asks to merge, on the card
    card.locator('.actile:has-text("Rename")').click(); pg.wait_for_selector('.gcard.acard2 .acname')
    check(card.locator('.acname').input_value() == 'Lakeview', 'Rename turns the name into a field on the card')
    pg.screenshot(path=f'{OUT}/a6-card-rename.png')
    card.locator('.acname').fill('oak park'); card.locator('button[type=submit]').click(); time.sleep(0.3)
    check('Oak Park is already an area' in card.inner_text(), 'renaming onto another area asks whether to merge')
    card.locator('button:has-text("Cancel")').click(); time.sleep(0.2)
    card.locator('.actile:has-text("Rename")').click(); pg.wait_for_selector('.gcard.acard2 .acname')
    card.locator('.acname').fill('Lake View'); card.locator('button[type=submit]').click(); time.sleep(1.0)
    r = ev("({ shape: !!RV.areas.shapeOf(RV.store.S.settings, 'Lake View'), eli: RV.store.rvById(window.__ids.e).neighborhood, list: RV.store.S.settings.lists.neighborhoods })")
    check(r['shape'] and r['eli'] == 'Lake View' and 'Lakeview' not in r['list'], 'Rename carries the shape and the contacts (%s)' % r)
    check(pg.locator('.gcard.acard2:not([hidden]) .scn b').inner_text() == 'Lake View', 'and the card stays up with the new name')
    # remove the shape in the editor: the area and its contacts stay
    card = to_card('Lake View')
    card.locator('.actile:has-text("Edit shape")').click(); pg.wait_for_selector('.aedit .ae-btns')
    pg.click('.ae-rmshape'); pg.wait_for_selector('.overlay button:has-text("Remove shape")')
    pg.click('.overlay button:has-text("Remove shape")'); time.sleep(0.4)
    check('Lake View' not in ev("RV.areas.list(RV.store.S.settings).map(s => s.area)") and ev("RV.store.rvById(window.__ids.e).neighborhood") == 'Lake View' and pg.locator('.aedit').count() == 0, 'Remove shape leaves the area and its contacts')
    pg.goto(base + '#/areas'); pg.wait_for_selector('.arow')
    check(pg.locator('.arow:has-text("Lake View") button:has-text("Draw")').count() == 1, 'and it shows Draw again')
    # an area with no shape keeps its sheet, without a drawing
    pg.click('.arow:has(.an:text-is("Lake View")) .amain'); pg.wait_for_selector('.aopts')
    opts = pg.locator('.aopt').all_inner_texts()
    check(len(opts) == 4 and opts[0].startswith('Rename') and opts[1].startswith('Draw shape') and pg.locator('.apreview').count() == 0, 'an area with no shape keeps the options sheet, no drawing (%s)' % [o.split(chr(10))[0] for o in opts])
    pg.keyboard.press('Escape'); time.sleep(0.3)

    # ---- merge a look-alike ----
    card = to_card('Oak Park')
    card.locator('.actile:has-text("Rename")').click(); pg.wait_for_selector('.gcard.acard2 .acname')
    card.locator('.acname').fill('Oak Park North'); card.locator('button[type=submit]').click(); time.sleep(0.8)
    check(ev("RV.areas.list(RV.store.S.settings).map(s => s.area).sort()") == ['Oak Park North', 'Weston'], 'renaming an area carries its shape')
    fid = ev("(() => { RV.store.saveSettings(s => { s.lists.neighborhoods.push('OakParkNorth'); }); return RV.store.addRv({ name: 'Fay Gold', stage: 'initial', neighborhood: 'OakParkNorth' }).id; })()")
    pg.goto(base + '#/rvs'); pg.goto(base + '#/areas'); pg.wait_for_selector('.arow:has-text("OakParkNorth")')
    check(pg.locator('.arow:has-text("OakParkNorth") .amerge-btn').count() == 1 and pg.locator('.arow:has-text("OakParkNorth") .amerge-btn').get_attribute('aria-label') == 'Merge OakParkNorth into Oak Park North', 'a look-alike name offers Merge')
    check(pg.locator('.arow:has(.an:text-is("Oak Park North")) .amerge-btn').count() == 0, 'but only on the one that would go (the other has the shape)')
    pg.click('.arow:has-text("OakParkNorth") .amerge-btn'); pg.wait_for_selector('.amerge')
    check(pg.locator('.ampick').first.inner_text().startswith('Oak Park North') and pg.locator('.ampick.look input').is_checked(), 'the merge list puts the look-alike first, picked')
    pg.click('.amerge button[type=submit]'); time.sleep(0.4)
    r = ev(f"({{ f: RV.store.rvById('{fid}').neighborhood, list: RV.store.neighborhoods() }})")
    check(r['f'] == 'Oak Park North' and 'OakParkNorth' not in r['list'], 'merging moves its contacts and the name goes (%s)' % r)
    # ---- remove an area ----
    pg.click('.arow:has(.an:text-is("Lake View")) .amain'); pg.click('.aopt:has-text("Remove")'); pg.wait_for_selector('.overlay button:has-text("Remove")')
    check('2 contacts will have no area' in pg.locator('.overlay').last.inner_text(), 'Remove says how many contacts lose the area')
    pg.click('.overlay button.danger'); time.sleep(0.3)
    check(ev("RV.store.rvById(window.__ids.e).neighborhood") == '' and 'Lake View' not in ev("RV.store.neighborhoods()"), 'Remove clears it from its contacts')
    # ---- the ways in ----
    pg.goto(base + '#/settings/fields'); pg.wait_for_selector('.setrow[href="#/areas"]')
    check(pg.locator('.area-row').count() == 0, 'Customize › Lists leads to the Areas page instead of its own list')
    pg.goto(base + '#/settings'); check(pg.locator('.setrow[href="#/areas"]').count() == 1, 'the menu page has Areas')
    ev("localStorage.setItem('rvapp.rvsView', 'folders')"); pg.goto(base + '#/rvs'); pg.wait_for_selector('.vswitch')
    check(pg.locator('.acard').count() == 0 and pg.locator('.vswitch button.on').inner_text() == 'Map', 'v2.71: the old Areas folders view is gone (a saved choice opens the map)')
    pg.click('.vswitch button:has-text("Areas")'); pg.wait_for_selector('.apage')
    check(location_hash(pg) == '#/areas', 'Areas on the switch opens the Areas page')
    # contacts with no area have a row that lists them
    check(pg.locator('.aloose').count() == 1 and pg.locator('.aloose').get_attribute('href') == '#/rvs/area/-', 'a No area row lists contacts with no area')
    # Edit shape on an area's card on the Interested map brings you here, editing
    ev("localStorage.setItem('rvapp.rvsView', 'map')"); pg.goto(base + '#/rvs'); pg.wait_for_selector('.gmap')
    pg.wait_for_function(gm + " && " + gm + ".loaded() && " + gm + ".getSource('g-areas')", timeout=20000); time.sleep(0.5)
    ev("document.querySelector('.gmap').gmapArea('Weston')"); time.sleep(0.9)
    pg.click('.gcard.acard2 .actile:has-text("Edit shape")')
    pg.wait_for_selector('.apage .aedit', timeout=20000); time.sleep(0.5)
    check(location_hash(pg) == '#/areas' and pg.locator('.ae-title').inner_text() == 'Weston' and ev(api + "._mode()") == 'shape', 'Edit shape from the Interested map opens the Areas page editing Weston')
    pg.click('.ae-btns button:has-text("Cancel")'); time.sleep(0.6)

    # ---- v2.71.3: the phone's Back closes what's open instead of leaving the page ----
    back = lambda: (ev("history.back()"), time.sleep(0.5))
    layer = lambda: ev("history.state && history.state.rvLayer || ''")
    nopen = lambda: ev("RV.back._open()")
    if pg.locator('.gcard.acard2:not([hidden])').count(): pg.locator('.gcard.acard2 .scgrab').evaluate('b => b.click()'); time.sleep(0.4)
    check(layer() == '' and nopen() == 0, 'a card closed with its button takes its step off again')
    pg.goto(base + '#/today'); time.sleep(0.4); pg.goto(base + '#/areas'); pg.wait_for_selector('.apage .apanel')
    pg.wait_for_function(am + " && " + am + ".loaded() && " + am + ".getSource('g-areas')", timeout=20000); time.sleep(0.5)
    pg.click('.arow:has(.an:text-is("Weston")) .amain'); time.sleep(1.0)
    check(pg.locator('.gcard.acard2:not([hidden])').count() == 1 and layer() != '', 'an area’s card records a step')
    back()
    check(pg.locator('.gcard.acard2:not([hidden])').count() == 0 and location_hash(pg) == '#/areas' and nopen() == 0, 'Back closes the card and stays on the Areas page')
    pg.click('.arow:has(.an:text-is("Weston")) .amain'); time.sleep(1.0)
    pg.locator('.gcard.acard2 .actile:has-text("Edit shape")').click(); pg.wait_for_selector('.aedit'); time.sleep(0.6)
    back(); time.sleep(0.5)
    check(pg.locator('.aedit').count() == 0 and location_hash(pg) == '#/areas', 'Back leaves the shape editor without saving, on the Areas page')
    if pg.locator('.gcard.acard2:not([hidden])').count(): back()
    check(pg.locator('.gcard.acard2:not([hidden])').count() == 0 and location_hash(pg) == '#/areas', 'and the next Back closes the card it went back to')
    pg.click('.anew'); pg.wait_for_selector('.overlay .sheet'); time.sleep(0.2)
    back()
    check(pg.locator('.overlay').count() == 0 and location_hash(pg) == '#/areas', 'Back closes a sheet and stays on the page')
    pg.click('.anew'); pg.wait_for_selector('.overlay .sheet'); pg.locator('.overlay .sheet .iconbtn[aria-label=Close]').click(); time.sleep(0.4)
    check(layer() == '' and nopen() == 0, 'a sheet closed with its × takes its step off again')
    pg.goto(base + '#/rvs'); pg.wait_for_selector('.vswitch'); time.sleep(0.3)
    pg.click('.topbar .menubtn, .topbar [aria-label="Menu"]'); pg.wait_for_selector('.drawer'); time.sleep(0.2)
    back()
    check(pg.locator('.drawer').count() == 0 and location_hash(pg) == '#/rvs', 'Back closes the menu and stays on the page')
    # a card whose link opens another page: Back from there comes back to the map, card closed, no dead Back after
    pg.wait_for_function(gm + " && " + gm + ".loaded() && " + gm + ".getSource('g-areas')", timeout=20000); time.sleep(0.4)
    ev("document.querySelector('.gmap').gmapArea('Weston')"); time.sleep(0.9)
    pg.click('.gcard.acard2 .acsee'); time.sleep(0.6)
    check(location_hash(pg).startswith('#/rvs/area/'), 'See people opens the area’s people')
    back(); time.sleep(0.4)
    check(location_hash(pg) == '#/rvs' and layer() == '' and pg.locator('.gcard.acard2:not([hidden])').count() == 0, 'Back comes to the map with the card closed, past the card’s old step')

    # ---- auto-assign: an address-only contact placed on the map joins the area its point falls in ----
    cid = ev("RV.store.addRv({ name: 'Cal Moss', stage: 'initial', address: '12 Pine Ave' }).id")
    pg.goto(base + '#/today'); time.sleep(0.3); pg.goto(base + '#/rvs'); pg.wait_for_selector('.gmap')
    pg.wait_for_function(f"RV.store.rvById('{cid}').approx", timeout=20000)
    check(ev(f"RV.store.rvById('{cid}').neighborhood") == 'Oak Park North', 'a contact placed from its address joins the area whose shape holds it')
    # ---- New contact: a geotag inside a shape fills Area ----
    c.grant_permissions(['geolocation'], origin=base.rstrip('/')); c.set_geolocation({'latitude': 37.9675, 'longitude': -121.3072})  # v2.62: near the typed address, so Pin here doesn't ask
    pg.click('.fab'); pg.wait_for_selector('.sheet')
    pg.locator('.sheet input[type=text]').nth(1).fill('9 Elm St')
    pg.click('.sheet .georow button'); pg.wait_for_function("document.querySelector('.sheet .georow button') && document.querySelector('.sheet .georow button').textContent.includes('Geotagged')", timeout=10000)
    area = ev("document.querySelector('.sheet select[aria-label=Area]').value")
    check(area == 'Oak Park North', 'New contact: geotagging inside a shape fills in Area (%s)' % area)
    check(not errs, 'no page errors (%s)' % errs[:3])
    b.close()
print('%d passed, %d failed' % (ok, bad))
sys.exit(1 if bad else 0)
