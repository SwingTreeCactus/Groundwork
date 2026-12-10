"""Screen checks for Today and RVs with 14 sample people. Run: python3 tests/screens.py . <screenshot folder>"""
import http.server, socketserver, threading, functools, sys, json
from playwright.sync_api import sync_playwright

def osearch(pg):
    # v2.71.1: the Interested search opens from the magnifier in the title bar
    if pg.locator('.srchbtn[aria-expanded="false"]').count(): pg.click('.srchbtn')
ROOT, OUT = sys.argv[1], sys.argv[2]; PORT=8786
class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(self,*a): pass
socketserver.TCPServer.allow_reuse_address=True
s=socketserver.TCPServer(('127.0.0.1',PORT),functools.partial(Q,directory=ROOT)); threading.Thread(target=s.serve_forever,daemon=True).start()
SEED = """async () => {
  const D = 864e5, now = Date.now(), dow = new Date().getDay();
  const iso = (d) => new Date(now - d*D).toISOString();
  const ppl = [
    ['Maria Lopez','1412 Elm St','Oak Park','initial',40,[dow],'Asked about why God allows suffering'],
    ['James Carter','88 Birch Ave','Oak Park','cultivating',35,[dow,3],'Interested in the Bible\\'s view on family'],
    ['Linda Nguyen','230 Pine Rd','Riverside','return',12,[dow],'Left the brochure, wants to talk about prayer'],
    ['Robert Kim','17 Cedar Ct','Riverside','initial',55,[2],'Busy, said come back in a few weeks'],
    ['Patricia Brown','901 Maple Dr','Hillcrest','study',8,[dow],'Lesson 4'],
    ['Michael Davis','45 Walnut Ln','Hillcrest','initial',3,[],'Brief chat at the door'],
    ['Susan Wilson','312 Oak St','Oak Park','cultivating',31,[5],'Grandson was sick, follow up'],
    ['David Garcia','77 Spruce Way','Riverside','return',20,[dow],'Discussed Psalm 37:29'],
    ['Karen Martinez','5 Aspen Pl','Hillcrest','initial',70,[],'Not much time'],
    ['Thomas Anderson','620 Willow Rd','Oak Park','initial',2,[dow],'Took a tract'],
    ['Nancy Thomas','1001 Poplar St','Riverside','study',30,[4],'Lesson 9'],
    ['Daniel Moore','14 Hemlock Dr','Hillcrest','cultivating',9,[1],'Asked about the resurrection'],
    ['Betty Jackson','260 Fir Ave','Oak Park','initial',45,[dow],'Elderly, prefers mornings'],
    ['Mark White','39 Redwood Ct','Riverside','return',33,[],'Wants to read Daniel 2'],
  ];
  for (const [name,address,neighborhood,stage,days,bestDays,note] of ppl) {
    const rv = RV.store.addRv({ name, address, neighborhood, stage, bestDays, createdAt: iso(days+20) });
    RV.store.logVisit(rv.id, { text: note, at: iso(days) });
  }
  await RV.store.flush();
}"""
ok=0; bad=0
def check(c, label):
    global ok, bad
    print(('  ok   ' if c else '  FAIL ')+label); 
    if c: ok+=1
    else: bad+=1
with sync_playwright() as p:
    b=p.chromium.launch(); c=b.new_context(viewport={'width':390,'height':844},device_scale_factor=2,service_workers='block', has_touch=False); c.add_init_script('window.__RV_STATS = ""; window.__RV_SURPRISE = 0; window.__RV_STARTER = "off"'); pg=c.new_page()
    errs=[]; pg.on('pageerror',lambda e: errs.append(str(e))); pg.on('console', lambda m: errs.append(m.text) if m.type=='error' else None)
    base=f'http://127.0.0.1:{PORT}/'
    shot=lambda n: pg.screenshot(path=f'{OUT}/b-{n}.png')
    pg.goto(base+'#/home'); pg.wait_for_selector('.tabbar .tab')
    pg.evaluate(SEED); pg.reload(); pg.wait_for_selector('.tabbar .tab'); pg.wait_for_timeout(300)
    shot('home')
    pg.screenshot(path=f'{OUT}/b-home-full.png', full_page=True)
    check(pg.locator('text=New RV').count()==0, 'Home has no New RV card')
    # v2.40: Today is for getting ready: Conversations, If you see them, one line to Contacts
    pg.goto(base+'#/home'); pg.wait_for_selector('.home'); shot('today')
    n_today = pg.evaluate("RV.logic.todaySet(RV.store.items(), new Date()).length")
    check(pg.locator('.topbar h1').inner_text().strip().startswith('Today'), 'Home is titled Today')
    check(pg.locator('.tcar .tcard').first.get_attribute('data-id') == 'lib-tract-life-forever' and pg.locator('.tcar .tcard').count()==9, 'v2.48: a new user starts with the nine 2025 tracts on Today')
    check(pg.locator('.seeline').count()==0 and pg.locator('.tlcard').count()>=1, 'v2.51: Today\'s list instead of the people-to-see line (%d in scope)' % n_today)
    check(pg.locator('.gtile, .cgrid, .almost, .upnext, .sec.today').count()==0, 'no tiles and no list of people')
    check(pg.locator('.tabbar .dot').count()==0, 'no count on the Home tab')
    check('overdue' not in pg.locator('.view').inner_text().lower() and ' due' not in pg.locator('.view').inner_text(), 'no "overdue" or "due" on Today')
    check('null' not in pg.locator('.view').inner_text(), 'no stray text on Today')
    check(pg.locator('.plan-camp').count()==1, 'Schedule a campaign shows when nothing is scheduled')
    check(pg.locator('.plan-camp').inner_text().strip()=='Schedule a campaign', 'it says Schedule a campaign')
    pg.evaluate("() => { const ST = RV.store; ST.libItems('topic').filter(x => x.theme === 'suffering' || x.id === 'lib-god-s-name').forEach(x => ST.updateLib(x.id, { showOnHome: true })); const it = RV.logic.likelyHomeNow(ST.items(), new Date())[0]; if (it) ST.updateRv(it.item.rv.id, { whatsNext: 'Bring the brochure on family' }); }")
    pg.wait_for_timeout(200); shot('today-topics')
    n_on = pg.evaluate("RV.store.featuredTopics().length")
    check(pg.locator('.tcar .tcard').count()==n_on and pg.locator('.conv .tcount').inner_text()=='1/%d' % n_on, 'v2.41: the switched-on topics as one carousel (%d)' % n_on)
    check(pg.locator('.tcar .tcard .tx').count()==n_on and pg.locator('.tdots i.on').count()==1, 'each card has an x; the dots show where you are')
    cv = pg.locator('.tlcard.could')
    check(cv.count()==1 and 1 <= cv.locator('.tlrow').count() <= 3 and 'Bring up' not in cv.inner_text() and cv.locator('.tladd').count()==cv.locator('.tlrow').count(), 'v2.51: Could visit today: up to three, likely-home timing only, each with + Add')
    pg.screenshot(path=f'{OUT}/b-today-full.png', full_page=True)
    # visited today drops off
    before = pg.evaluate("RV.logic.todaySet(RV.store.items(), new Date()).length")
    pg.evaluate("() => { const it = RV.logic.todaySet(RV.store.items(), new Date())[0]; RV.store.logVisit(it.rv.id, { text: 'x' }); }")
    pg.wait_for_timeout(200)
    after = pg.evaluate("RV.logic.todaySet(RV.store.items(), new Date()).length")
    check(after == before-1, 'someone visited today drops off the Today count')
    # v2.38: Contacts opens on the map; Areas is the only other view
    style = json.dumps({'version': 8, 'sources': {}, 'layers': [{'id': 'background', 'type': 'background', 'paint': {'background-color': '#ffffff'}}]})
    pg.route('https://tiles.openfreemap.org/**', lambda r: r.fulfill(status=200, content_type='application/json', headers={'Access-Control-Allow-Origin': '*'}, body=style))
    pg.route('https://nominatim.openstreetmap.org/**', lambda r: r.fulfill(status=200, content_type='application/json', headers={'Access-Control-Allow-Origin': '*'}, body='[]'))
    pg.goto(base+'#/rvs'); pg.wait_for_selector('.vswitch')
    check(pg.locator('.topbar h1').inner_text().strip()=='Interested', 'the list is titled Interested')
    check(pg.locator('.vswitch button').all_inner_texts()==['Map','Areas','List'] and pg.locator('.vswitch button.on').inner_text()=='Map', 'Contacts opens on the map, with Areas and List')
    check(pg.locator('.atile').count()==0, 'no Tiles view')
    shot('rvs')
    check(' due' not in pg.locator('.view').inner_text(), 'no "N due" on the Interested tab')
    check('overdue' not in pg.locator('.view').inner_text().lower(), 'no "overdue" on the RVs page')
    # v2.71: Areas on the switch opens the Areas page (the old grouped folders view is gone)
    pg.click('.vswitch button:has-text("Areas")'); pg.wait_for_selector('.apage .arow')
    check(pg.evaluate('location.hash') == '#/areas' and pg.locator('.acard').count() == 0, 'Areas on the switch opens the Areas page')
    check('5 people' in pg.locator('.arow:has(.an:text-is("Oak Park")) .ac').inner_text(), 'an area shows how many people are in it')
    pg.goto(base+'#/rvs'); pg.wait_for_selector('.vswitch')
    check(pg.locator('.achips').is_hidden(), 'no filter chips row when nothing is filtered')
    # v2.41: List, everyone A to Z with letter headings and a jump strip
    pg.click('.vswitch button:has-text("List")'); pg.wait_for_selector('.az'); shot('rvs-list')
    names = pg.locator('.azrow .name').all_inner_texts()
    check(len(names) >= 5 and names == sorted(names, key=str.lower), 'List is A to Z (%d)' % len(names))
    check(pg.locator('.azhead').count() == pg.locator('.azstrip button').count() or pg.locator('.azstrip').count() == 0, 'one letter heading per letter, and a jump strip')
    pg.reload(); pg.wait_for_selector('.vswitch')
    check(pg.locator('.vswitch button.on').inner_text()=='List', 'the List choice is remembered')
    pg.goto(base+'#/rvs/area/Oak%20Park'); pg.wait_for_selector('.ghead'); shot('area')
    heads = pg.locator('.ghead span:first-child').all_inner_texts()
    exp_home = pg.evaluate("RV.logic.likelyHomeToday(RV.store.items(), new Date()).filter(i=>i.rv.neighborhood==='Oak Park').map(i=>i.rv.name).sort()")
    first = pg.locator('.list').nth(0).locator('.name').all_inner_texts()
    check(heads[0].startswith('Likely home') and sorted(first)==exp_home, 'an area opens with likely-home-today first (%s)'%', '.join(first))
    # everyone else is listed underneath (unless, at this hour, the estimate has all five likely home)
    check((len(heads)==2 and heads[1]=='Others') if len(exp_home) < 5 else len(heads)==1, 'everyone else in the area is listed underneath (%s)' % heads)
    check(pg.locator('.topbar h1').inner_text().strip()=='Oak Park', 'area screen is titled with the area')
    check(pg.locator('.row .rowpin').count() >= 1 and pg.locator('.row-acts.r2 button:has-text("Map")').count() == 0, 'rows show a map pin instead of a Map button')
    pg.goto(base+'#/rvs'); pg.wait_for_selector('.vswitch')
    # filter sheet
    osearch(pg); pg.click('.fbtn'); pg.wait_for_selector('.wheel'); pg.wait_for_timeout(200); shot('filters')
    check(pg.locator('.wheel').count()==4, 'four picker wheels')
    w = pg.locator('.wheel').nth(2); bb = w.bounding_box()
    # drag the Area wheel one step left (to the next area)
    pg.mouse.move(bb['x']+bb['width']/2+60, bb['y']+bb['height']/2); pg.mouse.down()
    for k in range(1,13): pg.mouse.move(bb['x']+bb['width']/2+60-k*11, bb['y']+bb['height']/2)
    pg.mouse.up(); pg.wait_for_timeout(400)
    area = pg.evaluate("JSON.parse(localStorage.getItem('rvapp.list')).neighborhood")
    check(area=='Hillcrest', 'swiping the Area wheel picks the next area (%s)'%area)
    check('on' in w.get_attribute('class'), 'a wheel off "Any" is marked')
    # tap the right neighbour on the Stage wheel
    sw = pg.locator('.wheel').nth(1); sb = sw.bounding_box()
    pg.mouse.click(sb['x']+sb['width']/2+132, sb['y']+sb['height']/2); pg.wait_for_timeout(400)
    stage = pg.evaluate("JSON.parse(localStorage.getItem('rvapp.list')).stage")
    check(stage=='yet', 'tapping a neighbour moves the wheel to it (%s)'%stage)
    # wrap around: Stage wheel left twice from Yet -> Any -> Bible Study
    for _ in range(2):
        sw.focus(); pg.keyboard.press('ArrowLeft'); pg.wait_for_timeout(350)
    stage = pg.evaluate("JSON.parse(localStorage.getItem('rvapp.list')).stage")
    check(stage=='study', 'the wheel wraps around from the start to the end (%s)'%stage)
    go = pg.locator('.fsheet .actions .btn').inner_text()
    exp = pg.evaluate("RV.store.items().filter(i=>i.rv.stage==='study'&&i.rv.neighborhood==='Hillcrest').length")
    check(go.startswith('Show %d'%exp), 'Show button counts the result (%s)'%go)
    shot('filters-set')
    pg.click('.fsheet .actions .btn'); pg.wait_for_timeout(200); shot('rvs-filtered')
    check(pg.locator('.achip').count()==2 and pg.locator('.fbtn .b').inner_text()=='2', 'two active filters show as chips and a count')
    check(pg.locator('.row.rv2').count()==exp, 'list shows the filtered people')
    pg.click('.lmeta button:has-text("Clear all")'); pg.wait_for_timeout(100)
    check(pg.locator('.achip').count()==0 and pg.locator('.azrow').count()>=5, 'Clear all brings back everyone')
    # search by street shows the address line
    osearch(pg); pg.fill('input[type=search]','elm'); pg.wait_for_timeout(400); shot('search')
    check(pg.locator('.row.rv2').count()==1 and pg.locator('.row.rv2 .hit mark').inner_text().lower()=='elm', 'search by street finds Maria and shows the matched address')
    osearch(pg); pg.fill('input[type=search]',''); pg.wait_for_timeout(300)
    # saved views still open
    osearch(pg); pg.click('.fbtn'); pg.wait_for_selector('.fsheet'); pg.click('.fsheet .saved'); pg.wait_for_selector('.sheet h2:has-text("Saved views")')
    check(True, 'Saved views opens from the filter page')
    pg.keyboard.press('Escape')
    # detail screen
    rid = pg.evaluate("RV.store.items().find(i=>i.att.state==='overdue').rv.id")
    pg.goto(base+'#/rv/'+rid); pg.wait_for_timeout(300); shot('detail')
    op = lambda: pg.evaluate("getComputedStyle(document.querySelector('.topbar h1')).opacity")
    pg.wait_for_timeout(300); o1 = op()
    pg.evaluate("document.querySelector('.view').style.minHeight = '3000px'; window.scrollTo(0, 600)"); pg.wait_for_timeout(400); o2 = op()
    pg.evaluate("document.querySelector('.view').style.minHeight = ''")
    pg.evaluate("window.scrollTo(0, 0)"); pg.wait_for_timeout(300)
    check(pg.locator('.ghero .gperson').inner_text().strip() != '' and o1 == '0' and o2 == '1', 'record: the name sits large beside the plant; the bar shows it only once scrolled away (%s, %s)' % (o1, o2))
    check('overdue' not in pg.locator('.view').inner_text().lower(), 'no "overdue" on a person\'s screen')
    # dark
    pg.evaluate("document.documentElement.setAttribute('data-theme','dark')")
    pg.goto(base+'#/home'); pg.wait_for_selector('.home'); pg.wait_for_timeout(100); shot('today-dark')
    pg.goto(base+'#/rvs'); pg.wait_for_selector('.vswitch'); shot('rvs-dark')
    pg.goto(base+'#/rv/'+rid); pg.wait_for_selector('.ghero'); pg.wait_for_timeout(100); shot('detail-dark')
    pg.goto(base+'#/insights'); pg.wait_for_selector('.gscene'); pg.wait_for_timeout(100); shot('insights-dark')
    pg.locator('.gscene').screenshot(path=f'{OUT}/b-scene-dark.png')
    for t in ['dusk', 'night']:
        pg.evaluate("t => document.querySelector('.gscene').setAttribute('data-t', t)", t)
        pg.locator('.gscene').screenshot(path=f'{OUT}/b-scene-dark-{t}.png')
    pg.evaluate("() => { const ST = RV.store; const a = ST.S.rvs.find(r => r.neighborhood); location.hash = '#/rvs/area/' + encodeURIComponent(a.neighborhood); }")
    pg.wait_for_timeout(300); shot('area-dark')
    # light blue
    pg.evaluate("document.documentElement.setAttribute('data-theme','light'); document.documentElement.setAttribute('data-accent','blue')")
    pg.goto(base+'#/home'); pg.wait_for_selector('.home'); pg.wait_for_timeout(100); shot('today-blue')
    pg.evaluate("document.documentElement.setAttribute('data-accent','purple')")
    pg.evaluate("() => RV.store.saveSettings(s => { const t = new Date().toISOString(); s.exhibits = { 'first-study': t, rv25: t, area: t, studies3: t, rv50: t, streak26: t, first10: t, streak52: t }; })")
    pg.goto(base+'#/insights'); pg.wait_for_selector('.gscene'); pg.wait_for_timeout(200)
    pg.locator('.gsquare').screenshot(path=f'{OUT}/b-exhibits.png')
    # v2.64: carry an earned object onto the grass; it settles off the beds and stays there; carried back, it rejoins the others
    mv = pg.locator('.gsquare .gmov[data-k="f-area"]'); mv.scroll_into_view_if_needed(); pg.wait_for_timeout(150)
    bb = mv.bounding_box(); mx, my = bb['x']+bb['width']/2, bb['y']+bb['height']/2
    pg.mouse.move(mx, my); pg.mouse.down(); pg.mouse.move(mx, my-10, steps=2); pg.mouse.move(mx-40, my-260, steps=15); pg.wait_for_timeout(100)
    check(pg.locator('.gmov.lifted').count() == 1 and pg.locator('.gghost').count() == 1, 'v2.64: a dragged milestone lifts and shows where it will settle')
    gh = pg.evaluate("() => { const g = document.querySelector('.gghost').getBoundingClientRect(), r = document.querySelector('.gground').getBoundingClientRect(); return [g.left + g.width/2 - r.left, g.top + g.height/2 - r.top, document.querySelector('.gmov.lifted').getBoundingClientRect().bottom - r.top]; }")
    pg.mouse.up(); pg.wait_for_timeout(700)
    sp = pg.evaluate("(RV.store.S.settings.gardenSpots || {})['f-area']")
    check(sp is not None and pg.locator('.gplaced .gmov[data-k="f-area"]').count() == 1 and pg.locator('.gsquare:not(.gplaced) .gmov[data-k="f-area"]').count() == 0, 'v2.64: let go in the garden, it stands there (saved as %s)' % sp)
    pb = pg.evaluate("() => { const o = document.querySelector('.gplaced .gmov').getBoundingClientRect(), r = document.querySelector('.gground').getBoundingClientRect(); return [o.left + o.width/2 - r.left, o.bottom - r.top]; }")
    check(abs(pb[0] - gh[0]) < 3 and abs(pb[1] - gh[1]) < 3 and abs(pb[1] - gh[2]) < 40, 'v2.64.1: it settles where the oval showed, near where it was let go (beds and plants are fair ground)')
    ov = pg.evaluate("""() => { const o = document.querySelector('.gplaced .gmov').getBoundingClientRect(); return [...document.querySelectorAll('.gscene .gsign')].some(b => { const r = b.getBoundingClientRect(); return o.right > r.left && o.left < r.right && o.bottom > r.top && o.top < r.bottom; }); }""")
    z = pg.evaluate("+document.querySelector('.gplaced .gmov').style.zIndex")
    check(not ov and z >= 8, 'v2.64.1: never over an area sign, and ordered among the plants (z %s)' % z)
    pg.reload(); pg.wait_for_selector('.gplaced .gmov'); pg.wait_for_timeout(200)
    mv = pg.locator('.gplaced .gmov[data-k="f-area"]'); mv.scroll_into_view_if_needed(); pg.wait_for_timeout(150)
    bb = mv.bounding_box(); mx, my = bb['x']+bb['width']/2, bb['y']+bb['height']/2
    sq = pg.locator('.gsquare:not(.gplaced)'); sq.scroll_into_view_if_needed(); bb = mv.bounding_box(); mx, my = bb['x']+bb['width']/2, bb['y']+bb['height']/2; sb = sq.bounding_box()
    pg.mouse.move(mx, my); pg.mouse.down(); pg.mouse.move(mx, my+10, steps=2); pg.mouse.move(sb['x']+sb['width']/2, sb['y']+sb['height']-12, steps=15); pg.mouse.up(); pg.wait_for_timeout(700)
    check(not pg.evaluate("RV.store.S.settings.gardenSpots || {}") and pg.locator('.gplaced').count() == 0, 'v2.64: carried back to the foot, it rejoins the others')
    pg.evaluate("() => RV.store.saveSettings(s => { const t = new Date().toISOString(); s.exhibits = { 'first-study': t, rv25: t, area: t }; })")
    pg.click('.o-guide', force=True); pg.click('.sheet .ctile.ms'); pg.wait_for_selector('.exgrid'); pg.wait_for_timeout(200); shot('exhibit-sheet'); pg.keyboard.press('Escape'); pg.wait_for_timeout(200)
    pg.wait_for_timeout(2000) # let the day's first visitor sighting save (one re-render)
    check(pg.locator('.gscene .gp').count() >= 10 and pg.locator('.gscene .gsign').count() >= 3, 'garden scene: plants in beds with area signs')
    # v2.63.1: a name stake under every plant, first name only (a last initial when two share one)
    stk = pg.evaluate("""() => { const ps = [...document.querySelectorAll('.gscene .gbed .gp')], ns = [...document.querySelectorAll('.gscene .gbed .gname')];
      const full = ps.map(p => (p.getAttribute('aria-label') || '').split(',')[0]);
      const first = full.map(n => n.split(' ')[0]); const cnt = {}; first.forEach(f => cnt[f.toLowerCase()] = (cnt[f.toLowerCase()] || 0) + 1);
      const want = full.map((n, i) => { const w = n.split(' '); return cnt[w[0].toLowerCase()] > 1 && w[1] ? w[0] + ' ' + w[1][0] + '.' : w[0]; }).sort();
      return { n: ns.length, p: ps.length, ok: JSON.stringify(ns.map(e => e.textContent).sort()) === JSON.stringify(want), hidden: ns.every(e => e.getAttribute('aria-hidden') === 'true' && getComputedStyle(e).pointerEvents === 'none') }; }""")
    check(stk['n'] == stk['p'] and stk['ok'] and stk['hidden'], 'garden: a name stake under every plant (%d of %d), first names' % (stk['n'], stk['p']))
    for t in ['morning', 'day', 'dusk', 'night']:
        pg.evaluate("t => document.querySelector('.gscene').setAttribute('data-t', t)", t)
        pg.locator('.gscene').screenshot(path=f'{OUT}/b-scene-{t}.png')
    pg.locator('.gscene .gp').nth(2).click(); pg.wait_for_timeout(200); pg.locator('.gscene').screenshot(path=f'{OUT}/b-scene-sel.png')
    pg.locator('.gscene .gp').last.click(); pg.wait_for_timeout(200); shot('scene-card')
    pg.wait_for_timeout(600)
    cb = pg.evaluate("() => { const c = document.querySelector('.gcard').getBoundingClientRect(), t = document.querySelector('.tabbar').getBoundingClientRect(); return [c.top, c.bottom, t.top, innerHeight]; }")
    check(cb[0] > 0 and cb[1] <= cb[2] + 1, 'the plant card sits on the tab bar, on screen (%s)' % cb)
    # v2.65: the glass status card, and the garden zoomed in on the plant, mid-way between the top and the card
    zc = pg.evaluate("""() => { const c = document.querySelector('.gcard'), e = document.querySelector('.gscene .gp.sel').getBoundingClientRect(), bf = getComputedStyle(c).backdropFilter || getComputedStyle(c).webkitBackdropFilter || '';
      return { glass: c.classList.contains('scard') && /blur/.test(bf) && parseFloat(getComputedStyle(c).backgroundColor.split(',')[3]) < 0.6, y: e.bottom - e.height * 0.14 - 46, mid: (64 + c.getBoundingClientRect().top) / 2,
        zoom: document.querySelector('.gscene').classList.contains('gzoomed') && /matrix\(1\.3/.test(getComputedStyle(document.querySelector('.gscene .gground')).transform),
        parts: ['Open', 'Last visit', 'Next visit', 'Not Home'].every(t => c.textContent.includes(t)) }; }""")
    check(zc['glass'] and zc['parts'], 'v2.65: tapping a plant shows the frosted status card (name, Open, last and next visit, Not home, Record a visit)')
    check(zc['zoom'] and abs(zc['y'] - zc['mid']) < 30, 'v2.65: the garden glides in to 1.3 on the plant, mid-way above the card (%.0f vs %.0f)' % (zc['y'], zc['mid']))
    ch = pg.evaluate("document.querySelector('.gcard').offsetHeight / innerHeight")
    check(ch < 0.3, 'v2.65.1: the card takes under a third of the screen (%.0f%%)' % (ch * 100))
    pg.locator('.gcard .gx').evaluate('b => b.click()'); pg.wait_for_timeout(700)
    check(pg.locator('.gcard').is_hidden() and not pg.evaluate("document.querySelector('.gscene').classList.contains('gzoomed')"), 'v2.65: closing the card zooms the garden back out')
    # v2.71.3: the phone's Back closes a plant's card and stays in the garden
    h0 = pg.evaluate('location.hash'); pg.locator('.gscene .gp').nth(2).click(); pg.wait_for_timeout(400)
    pg.evaluate('history.back()'); pg.wait_for_timeout(800)
    check(pg.locator('.gcard').is_hidden() and pg.evaluate('location.hash') == h0 and pg.evaluate('RV.back._open()') == 0, 'Back closes a plant’s card and stays in the garden')
    # v2.65.1: back to where you were before the tap; and a tap on the top bar closes it too
    pg.evaluate("() => { const p = document.querySelectorAll('.gscene .gp')[4]; p.scrollIntoView({ block: 'end' }); window.__sy0 = scrollY; p.click(); }"); pg.wait_for_timeout(900)
    moved = pg.evaluate("scrollY") != pg.evaluate("window.__sy0")
    pg.locator('.topbar').first.click(position={'x': 150, 'y': 20}, force=True); pg.wait_for_timeout(900)
    back = pg.evaluate("[scrollY, window.__sy0]")
    check(moved and pg.locator('.gcard').is_hidden() and abs(back[0] - back[1]) < 2 and not pg.evaluate("document.querySelector('.gscene').classList.contains('gzoomed')"), 'v2.65.1: a tap off the card (the top bar) closes it and zooms back out to where you were (%s)' % back)
    check(pg.evaluate("getComputedStyle(document.querySelector('.gscene .gp .pot')).display") == 'none', 'scene plants are planted in the ground: no pot or face')
    over = pg.evaluate("() => { const s = document.querySelector('.gscene').getBoundingClientRect(); return [...document.querySelectorAll('.gscene .gbed')].map(b => b.getBoundingClientRect()).filter(r => r.right > s.right + 0.5 || r.left < s.left - 0.5).length; }")
    check(over == 0, 'every bed fits inside the scene at 390 px')
    dry = pg.evaluate("RV.store.items().filter(i => { const g = RV.garden.forItem(i, RV.store.S.settings, new Date()); return g.form && g.care && g.care <= 2; }).length")
    check(dry > 0 and pg.locator('.gscene .gcan, .gscene .need, .gscene .needpos').count() == 0, 'no watering cans or speech bubbles (%d thirsty or wilting)' % dry)
    check(pg.evaluate("getComputedStyle(document.querySelector('.gscene .pl.h2 .cracks, .gscene .pl.h1 .cracks')).display") != 'none', 'thirsty soil is pale and cracked')
    pg.set_viewport_size({'width': 360, 'height': 780}); pg.reload(); pg.wait_for_selector('.gscene'); pg.wait_for_timeout(200)
    over = pg.evaluate("() => { const s = document.querySelector('.gscene').getBoundingClientRect(); return [...document.querySelectorAll('.gscene .gbed, .gscene .gp')].map(b => b.getBoundingClientRect()).filter(r => r.right > s.right + 0.5).length; }")
    check(over == 0, 'and at 360 px')
    pg.locator('.gscene').screenshot(path=f'{OUT}/b-scene-360.png')
    pg.set_viewport_size({'width': 390, 'height': 844}); pg.reload(); pg.wait_for_selector('.gscene')
    # v2.23: shrub flowers, tiered exhibits, rare visitors, bunting
    pg.wait_for_timeout(900)
    pg.evaluate("() => { window.__RV_SURPRISE = 1; window.__RV_GARDEN_OPT = { campaign: true }; RV.store.saveSettings(s => { const t = new Date().toISOString(); s.flowersSince = new Date(Date.now() - 400*864e5).toISOString(); s.exhibits = { 'first-study': t, studies3: t, rv10: t, rv25: t, rv50: t, rv100: t, area: t, ring1: t, streak4: t, streak12: t, streak26: t, streak52: t, revive1: t, round1: t, 'first-plan': t }; }); }")
    pg.evaluate("() => { const v = RV.garden.visitors(RV.store.items(), RV.store.S.settings, new Date()); v.fox = true; v.deer = true; v.owl = true; v.bluebird = true; v.frog = true; const ids = RV.store.items().filter(i => RV.garden.forItem(i, RV.store.S.settings, new Date()).form >= 3).map(i => i.rv.id); v.squirrel = ids[1]; v.ladybug = ids[2]; window.__RV_GARDEN_OPT.visitors = v; }")
    pg.goto(base+'#/rvs'); pg.goto(base+'#/insights'); pg.wait_for_selector('.gscene'); pg.wait_for_timeout(300)
    pg.evaluate("document.querySelector('.gscene').setAttribute('data-t', 'dusk')")
    pg.locator('.gscene').screenshot(path=f'{OUT}/b-scene-surprise.png')
    check(pg.locator('.gscene .gbunt').count() == 1 and pg.locator('.gscene .gv-fox').count() == 1 and pg.locator('.gscene .gvis').count() >= 7, 'bunting during a campaign; the day\'s visitors in the garden')
    check(pg.locator('.gsquare .gfam.t5 .gbloom').count() == 1, 'a fifth-tier family wears a ring of blooms')
    # v2.24: tap a visitor for its card; the card closes on a tap elsewhere and has a close button
    pg.locator('.gscene .gvis').first.click(); pg.wait_for_timeout(200)
    check(pg.locator('.gcard a:has-text("See")').count() == 1, 'tapping a visitor shows its card with a link to its portrait')
    pg.locator('.gscene').screenshot(path=f'{OUT}/b-visitor-card.png'); shot('visitor-card')
    pg.locator('.gscene .gsign').first.evaluate("e => e.parentElement.click()"); pg.wait_for_timeout(150)
    check(pg.locator('.gcard').is_hidden(), 'a tap elsewhere in the garden closes the card')
    pg.locator('.gscene .gp').first.click(force=True); pg.wait_for_timeout(150)
    pg.locator('.gcard .gx').evaluate('b => b.click()'); pg.wait_for_timeout(150)
    check(pg.locator('.gcard').is_hidden(), 'the close button closes the card')
    pg.evaluate("() => RV.store.saveSettings(s => { const t = new Date().toISOString(); s.visitors = { hum: { first: t, seen: '', days: 4 }, rabbit: { first: t, days: 2 }, fox: { first: t, days: 1 }, bluebird: { first: t, days: 3 }, owl: { first: t, days: 1 } }; })"); pg.wait_for_timeout(200)
    pg.click('.o-guide', force=True); pg.click('.sheet .ctile.vs'); pg.wait_for_selector('.vgrid'); pg.wait_for_timeout(300)
    check(pg.locator('.vcard').count() == 18 and pg.locator('.vset').count() == 6, 'the Visitors page: fifteen visitors in five sets, and three rare coats')
    shot('visitors-sheet')
    pg.locator('.vcard:not(.unfound)').first.click(); pg.wait_for_selector('.vstage'); pg.wait_for_timeout(400); shot('visitor-portrait')
    check(pg.locator('.vstage .cr').count() == 1 and pg.locator('.vinfo .vwhy').count() == 1, 'a found visitor opens its portrait')
    pg.goto(base+'#/insights/visitors/owl'); pg.wait_for_selector('.vstage'); pg.wait_for_timeout(300); shot('visitor-unfound')
    pg.goto(base+'#/insights'); pg.wait_for_selector('.gscene'); pg.wait_for_timeout(300)
    # v2.25: the section under the garden
    pg.evaluate("window.scrollTo(0, 99999)"); pg.wait_for_timeout(200); shot('under-garden')
    pg.evaluate("window.scrollTo(0, 0)"); pg.click('.o-sign', force=True); pg.wait_for_selector('.guide'); pg.wait_for_timeout(300); shot('guide'); pg.keyboard.press('Escape'); pg.wait_for_timeout(200)
    pg.evaluate("() => { window.__RV_SURPRISE = 0; window.__RV_GARDEN_OPT = null; }")
    sh = pg.evaluate("() => RV.store.items().map(i => RV.garden.forItem(i, RV.store.S.settings, new Date())).filter(g => g.form === 4).map(g => g.flowers)")
    pg.goto(base+'#/rvs'); pg.wait_for_timeout(100)
    pg.evaluate("document.documentElement.setAttribute('data-accent','blue')")
    pg.goto(base+'#/insights'); pg.wait_for_selector('.gscene'); pg.wait_for_timeout(100); shot('insights-blue')
    pg.evaluate("window.scrollTo(0, 1400)"); pg.wait_for_timeout(100); shot('insights-blue-2')
    pg.goto(base+'#/rv/'+rid); pg.wait_for_selector('.ghero'); pg.wait_for_timeout(100); shot('detail-blue')
    check(not errs, 'no page errors' + ('' if not errs else ': '+'; '.join(errs[:3])))
    print(ok, 'passed', bad, 'failed')
