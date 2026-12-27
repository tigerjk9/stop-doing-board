#!/usr/bin/env python3
"""덜 하기 회의 브라우저 시험(Playwright).

  cd stop-doing-board && python3 -m http.server 8791 &
  python3 test/e2e.py [http://localhost:8791/] [--shots screenshots]

흐름: 첫 화면 → 카드 만들기(목록·직접 쓰기·시간·의무 잠금) → 판(마우스로 끌기, 키보드로 옮기기, 칸 합계, 모래시계)
→ 스티커(사람마다 3장, 잠긴 카드 거절) → 그만둠 통(잠긴 카드는 덜 품 들게로) → 선언문(걱정과 대책, 인쇄, PNG, 파일, 링크)
→ 링크로 연 읽기 전용 선언문과 3월 돌아보기 → 새로 고침 → 회의 파일 내보내기·새 회의·깨진 파일·불러오기
→ 키보드 초점 → 명암비 → 오프라인 → 움직임 줄이기 → 모바일(390px)
→ 되돌리기 → 한 장씩 놓기 → 순서 바꾸기 → 두 탭 → 인쇄 쪽 수 → 태블릿 폭(extra 함수) → 배포 바꿔치기(deploy_swap 함수).
콘솔 오류·페이지 오류·외부 요청이 하나라도 있으면 실패. repo-forge 밖에서도 혼자 돈다.
"""
import datetime, http.server, json, os, random, re, shutil, struct, sys, tempfile, threading, time
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
FIXTURE = os.path.join(HERE, 'fixtures', 'sample-meeting.json')
args = [a for a in sys.argv[1:] if not a.startswith('--')]
URL = args[0] if args else 'http://localhost:8791/'
SHOTS = None
if '--shots' in sys.argv:
    SHOTS = sys.argv[sys.argv.index('--shots') + 1]
    os.makedirs(SHOTS, exist_ok=True)
HOST = urlparse(URL).netloc
TMP = tempfile.mkdtemp(prefix='sdb-e2e-')

report = {'url': URL, 'checks': [], 'console_errors': [], 'page_errors': [], 'external_requests': []}


def check(name, cond, detail=''):
    report['checks'].append({'name': name, 'ok': bool(cond), 'detail': str(detail)})
    print(('  ok  ' if cond else '  FAIL ') + name + (f' — {detail}' if detail and not cond else ''))
    if not cond:
        raise AssertionError(f'{name}: {detail}')


def shot(page, name, full=False):
    if SHOTS:
        page.evaluate("document.getElementById('toast').className = 'toast'")
        page.wait_for_timeout(250)
        page.screenshot(path=os.path.join(SHOTS, name), full_page=full)


def watch(page):
    page.on('console', lambda m: m.type == 'error' and report['console_errors'].append(m.text))
    page.on('pageerror', lambda e: report['page_errors'].append(str(e)))

    def on_req(r):
        u = urlparse(r.url)
        if u.scheme in ('http', 'https') and u.netloc != HOST:
            report['external_requests'].append(r.url)
    page.on('request', on_req)


def ready(page):
    page.wait_for_function('document.documentElement.dataset.ready === "1"')


def no_overflow(page):
    # 모바일 흉내에서는 innerWidth가 넘친 내용만큼 늘어나므로 정해 둔 화면 폭과 견준다
    return page.evaluate('() => document.documentElement.scrollWidth') <= page.viewport_size['width'] + 1


def meeting(page):
    return page.evaluate('window.__sdb.meeting()')


def card_by_title(page, title):
    m = meeting(page)
    return next(c for c in m['cards'] if c['title'] == title)


def card_el(page, title):
    return page.locator(f'#view-board .card[data-id="{card_by_title(page, title)["id"]}"]')


def deck_row(page, title):
    i = page.evaluate('(t) => [...document.querySelectorAll(".deck-card .dc-title")].findIndex((x) => x.value === t)', title)
    return page.locator('.deck-card').nth(i)


def toast_text(page):
    return page.locator('#toast').inner_text()


def drag(page, src, target_xy, steps=10):
    b = src.bounding_box()
    page.mouse.move(b['x'] + b['width'] / 2, b['y'] + b['height'] / 2)
    page.mouse.down()
    page.mouse.move(b['x'] + b['width'] / 2 + 8, b['y'] + b['height'] / 2 + 4, steps=2)
    page.mouse.move(target_xy[0], target_xy[1], steps=steps)
    page.mouse.up()
    page.wait_for_timeout(120)


TITLES_CLEAR_JS = """() => {
  const titles = [...document.querySelectorAll('#board-cards .card .c-title')];
  const rs = titles.map((t) => t.getBoundingClientRect());
  const name = (i) => titles[i].textContent;
  const bad = [];
  for (let i = 0; i < rs.length; i++) for (let j = 0; j < i; j++) {
    const a = rs[i], b = rs[j];
    const ox = Math.min(a.right, b.right) - Math.max(a.left, b.left);
    const oy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
    if (ox > 2 && oy > 2) bad.push(`이름 겹침: ${name(i)} / ${name(j)}`);
  }
  // 이름 줄 위를 다른 카드가 덮지 않았나: 이름 가운데 줄의 세 점이 그 카드여야 한다
  titles.forEach((t, i) => {
    const r = rs[i];
    const card = t.closest('.card');
    for (const fx of [0.12, 0.5, 0.88]) {
      const el = document.elementFromPoint(r.left + r.width * fx, r.top + r.height / 2);
      if (!el || el.closest('.card') !== card) { bad.push(`가려짐: ${name(i)}`); break; }
    }
  });
  return bad;
}"""


def titles_clear(page):
    page.mouse.move(2, 2)
    page.evaluate("document.getElementById('board').scrollIntoView({block: 'center'})")
    page.wait_for_timeout(350)
    return page.evaluate(TITLES_CLEAR_JS)


def quadrant(c):
    return ('t' if c['y'] >= 0.5 else 'b') + ('r' if c['x'] >= 0.5 else 'l')


def board_point(page, fx, fy):
    """판 위 비율(fx: 든 품 0→1, fy: 배움 0→1) → 화면 좌표"""
    b = page.locator('#board').bounding_box()
    return (b['x'] + b['width'] * fx, b['y'] + b['height'] * (1 - fy))


def center(page, sel):
    b = page.locator(sel).bounding_box()
    return (b['x'] + b['width'] / 2, b['y'] + b['height'] / 2)


def active(page, js='el => el.className'):
    return page.evaluate(f'() => {{ const el = document.activeElement; return el ? ({js})(el) : null; }}')


def sand_pixels(page, top):
    """모래시계 위/아래 반쪽에서 주황 모래 화소 수"""
    return page.evaluate("""(top) => {
      const c = document.getElementById('hourglass'); const g = c.getContext('2d');
      const h = Math.floor(c.height / 2); const d = g.getImageData(0, top ? 0 : h, c.width, h).data; let n = 0;
      for (let i = 0; i < d.length; i += 4) if (d[i] > 170 && d[i + 1] > 70 && d[i + 1] < 160 && d[i + 2] < 90 && d[i + 3] > 200) n++;
      return n; }""", top)


def png_size(path):
    with open(path, 'rb') as f:
        head = f.read(24)
    return head[:8] == b'\x89PNG\r\n\x1a\n', struct.unpack('>II', head[16:24])


CONTRAST_JS = """(sel) => {
  const lum = (c) => { const v = c.map((x) => { x /= 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; };
  const rgb = (s) => (s.match(/[\\d.]+/g) || []).map(Number);
  const mix = (top, under) => { const a = top[3] ?? 1; return [0, 1, 2].map((i) => top[i] * a + under[i] * (1 - a)); };
  const out = [];
  for (const el of document.querySelectorAll(sel)) {
    if (!el.offsetParent && getComputedStyle(el).position !== 'fixed') continue;
    if (!el.textContent.trim()) continue;
    const fg = rgb(getComputedStyle(el).color);
    const layers = [];
    let n = el;
    while (n && n.nodeType === 1) { const c = rgb(getComputedStyle(n).backgroundColor); if (c.length === 3 || c[3] > 0) layers.push(c); if (c.length === 3 || c[3] === 1) break; n = n.parentElement; }
    let bg = [231, 215, 182];
    for (const c of layers.reverse()) bg = mix(c, bg);
    const [a, b] = [lum(fg.slice(0, 3)), lum(bg)];
    out.push(Math.round(((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)) * 100) / 100);
  }
  return out.length ? Math.min(...out) : null;
}"""


def contrast_bad(page, selectors, need=4.5):
    bad = {}
    for sel in selectors:
        v = page.evaluate(CONTRAST_JS, sel)
        if v is not None and v < need:
            bad[sel] = v
    return bad


def touch(cdp, page, a, z, steps=12):
    """손가락 하나로 a에서 z까지"""
    def send(kind, pts):
        cdp.send('Input.dispatchTouchEvent', {'type': kind, 'touchPoints': [{'x': x, 'y': y, 'id': 1} for x, y in pts]})
    send('touchStart', [a])
    for k in range(1, steps + 1):
        send('touchMove', [(a[0] + (z[0] - a[0]) * k / steps, a[1] + (z[1] - a[1]) * k / steps)])
        page.wait_for_timeout(16)
    send('touchEnd', [])
    page.wait_for_timeout(400)


def pdf_pages(page):
    return len(re.findall(rb'/Type\s*/Page\b(?!s)', page.pdf(prefer_css_page_size=True)))


def big_meeting(n=32, place='tray', stops=0, note=''):
    """카드 n장 회의. stops: 뒤에서부터 그만둠 통에 넣을 장수"""
    names = ['학예회', '교내 그리기·글짓기 대회', '학년 교육과정 재구성 문서', '운동회', '현장체험학습 사전 답사', '행동특성 및 종합의견', '독서 골든벨', '학급 특색 활동 결과 보고']
    cards = [{'id': f'c{i + 1}', 'title': f'{names[i % 8]} {i // 8 + 1}', 'hours': 4 + i % 9, 'mandatory': False, 'place': place, 'x': 0.7 if place == 'board' else None,
              'y': 0.8 if place == 'board' else None} for i in range(n)]
    for c in cards[n - stops:] if stops else []:
        c.update(place='stop', x=None, y=None, worry=note, remedy=note)
    return {'v': 1, 'title': '4학년 평가회', 'date': '2026-12-22', 'people': 6, 'perPerson': 3, 'cards': cards, 'votes': {'stop': [], 'focus': []}}


# 첫 판(2026-12)의 워커와 화면을 줄인 것: 화면은 네트워크부터, 나머지는 담아 둔 것부터라 새 HTML과 옛 JS가 섞인다
OLD_APP = {
    '/': '<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="style.css"><main>옛 판</main><script type="module" src="js/main.js"></script>',
    '/style.css': 'main { color: #222 }',
    '/js/main.js': """window.__old = true;
      const v = document.getElementById('view-make'); if (v) v.hidden = false;
      addEventListener('load', () => navigator.serviceWorker.register('./sw.js'));""",
    '/sw.js': """const VERSION = 'sdb-old'; const SHELL = ['./', './index.html', './style.css', './js/main.js'];
      self.addEventListener('install', (e) => e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())));
      self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
      self.addEventListener('fetch', (e) => {
        if (e.request.mode === 'navigate') {
          e.respondWith(fetch(e.request).then((r) => { const x = r.clone(); caches.open(VERSION).then((c) => c.put('./index.html', x)); return r; }).catch(() => caches.match('./index.html')));
          return;
        }
        e.respondWith(caches.match(e.request).then((hit) => hit || fetch(e.request)));
      });""",
}
OLD_APP['/index.html'] = OLD_APP['/']


def deploy_swap(b):
    """배포 바꿔치기: 옛 워커가 깔린 기기에서 새 판을 연다. 같은 주소의 파일을 갈아 끼울 수 있는 작은 서버를 따로 띄운다"""
    root = os.path.dirname(HERE)
    site = {'files': OLD_APP, 'only': True, 'slow': 0}

    class Site(http.server.SimpleHTTPRequestHandler):
        def __init__(self, *a):
            super().__init__(*a, directory=root)

        def do_GET(self):
            path = urlparse(self.path).path
            if path == '/sw.js':
                time.sleep(site['slow'])
            body = site['files'].get(path)
            if body is None and not site['only']:
                return super().do_GET()
            self.send_response(200 if body is not None else 404)
            kind = {'js': 'text/javascript', 'css': 'text/css'}.get(path.rsplit('.', 1)[-1], 'text/html')
            self.send_header('Content-Type', f'{kind}; charset=utf-8')
            self.end_headers()
            self.wfile.write((body or '').encode())

        def end_headers(self):  # Vercel처럼 늘 다시 묻게
            self.send_header('Cache-Control', 'public, max-age=0, must-revalidate')
            super().end_headers()

        def log_message(self, *a):
            pass

    srv = http.server.ThreadingHTTPServer(('127.0.0.1', 0), Site)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    url = f'http://127.0.0.1:{srv.server_port}/'
    ctl = 'navigator.serviceWorker.controller !== null'

    def new_site(slow=0.0, **files):
        site.update(files=files, only=False, slow=slow)

    def old_device():
        """옛 판을 한 번 열어 옛 워커가 자리 잡은 기기"""
        site.update(files=OLD_APP, only=True, slow=0)
        c = b.new_context(viewport={'width': 1366, 'height': 860}, locale='ko-KR')
        p = c.new_page()
        p.on('pageerror', lambda e: report['page_errors'].append(str(e)))
        p.loads = []
        p.on('load', lambda: p.loads.append(p.url))
        p.goto(url)
        p.wait_for_function(ctl)
        p.evaluate("(m) => localStorage.setItem('sdb-meeting-v1', JSON.stringify(m))", big_meeting(6))
        p.loads.clear()
        return c, p

    fresh_js = 'document.documentElement.dataset.ready === "1" && !window.__old'

    c, p = old_device()
    new_site(slow=0.6)
    p.goto(url)
    check('배포 바꿔치기: 처음에는 새 HTML에 옛 JS가 섞인다(시험이 그 상황을 만든다)', p.evaluate('window.__old === true') and p.locator('#btn-undo').count() == 1)
    p.wait_for_function(fresh_js)
    check('저절로 한 번 다시 읽어 새 판이 된다. 회의는 그대로', len(p.loads) == 2 and len(meeting(p)['cards']) == 6 and p.evaluate("getComputedStyle(document.querySelector('.about')).display") == 'flex', p.loads)
    p.locator('.step[data-step="make"]').click()
    p.locator('.dc-remove').first.click()
    p.locator('#btn-undo').click()
    check('다시 읽은 화면에서 되돌리기가 된다', len(meeting(p)['cards']) == 6)
    p.wait_for_timeout(1200)
    check('되풀이해 읽지 않는다', len(p.loads) == 2, p.loads)

    # 다음 배포: 담아 둔 판이 통째로 열렸다가(섞이지 않음) 새 판으로 한 번 바뀐다
    sw = open(os.path.join(root, 'sw.js'), encoding='utf-8').read()
    main = open(os.path.join(root, 'js', 'main.js'), encoding='utf-8').read()
    html = open(os.path.join(root, 'index.html'), encoding='utf-8').read().replace('<body>', '<body data-next="1">')
    p.evaluate("sessionStorage.clear()")
    p2 = c.new_page()  # 회의하던 다른 탭
    p2.goto(url)
    p2.wait_for_function(fresh_js)
    p2.wait_for_timeout(800)
    p2.evaluate('window.__stay = true')
    new_site(slow=0.6, **{'/sw.js': re.sub(r"VERSION = 'sdb-[^']*'", "VERSION = 'sdb-next'", sw), '/js/main.js': 'window.__next = true;\n' + main, '/': html, '/index.html': html})
    p.loads.clear()
    p.goto(url)
    pair = '[!!document.body.dataset.next, !!window.__next]'
    check('다음 배포: 첫 화면도 HTML과 JS가 같은 판', p.evaluate(pair) == [False, False], p.evaluate(pair))
    p.wait_for_function('window.__next === true')
    ready(p)
    check('다음 배포도 한 번에 새 판으로', p.evaluate(pair) == [True, True] and len(p.loads) == 2, p.loads)
    p2.wait_for_timeout(800)
    # 회의를 시작한 뒤에 새 판이 다 들어오면: 되돌릴 것이 있는 동안 기다린다
    p.evaluate("sessionStorage.clear()")
    new_site(slow=1.5, **{'/sw.js': re.sub(r"VERSION = 'sdb-[^']*'", "VERSION = 'sdb-third'", sw), '/js/main.js': 'window.__third = true;\n' + main})
    p.loads.clear()
    p.goto(url)
    ready(p)
    p.locator('.step[data-step="make"]').click()
    p.locator('.dc-remove').first.click()
    p.wait_for_function("caches.keys().then((k) => k.length === 1 && k[0] === 'sdb-third')")
    p.wait_for_timeout(1200)
    check('되돌릴 것이 있으면 회의 도중에 다시 읽지 않는다', len(p.loads) == 1 and p.locator('#btn-undo').get_attribute('aria-disabled') == 'false', p.loads)
    p.locator('#btn-undo').click()
    p.wait_for_function('window.__third === true')
    check('되돌릴 것이 없어지면 새 판으로. 회의는 그대로', len(p.loads) == 2 and len(meeting(p)['cards']) == 6, p.loads)
    check('회의하던 다른 탭은 다시 읽지 않는다', p2.evaluate('window.__stay === true'))
    c.close()

    c, p = old_device()
    new_site(slow=0.8)
    p.goto(url)
    p.locator('#custom-title').click()
    p.keyboard.type('치던 글')
    p.wait_for_timeout(2500)
    check('직접 쓰기 칸에 치던 글이 있으면 다시 읽기를 미룬다', p.evaluate("caches.keys()") != ['sdb-old'] and p.evaluate('window.__old === true')
          and p.locator('#custom-title').input_value() == '치던 글', p.evaluate('caches.keys()'))
    p.locator('#custom-title').fill('')
    p.wait_for_function(fresh_js)
    check('칸이 비면 새 판으로', len(p.loads) == 2)
    token = p.evaluate("""async () => { const [d, c] = await Promise.all(['declaration', 'codec'].map((x) => import(`./js/${x}.js`)));
      const m = window.__sdb.meeting(); m.cards[0].place = 'stop'; return c.packDeclaration(d.buildDeclaration(m)); }""")
    c.close()

    c, p = old_device()
    new_site(slow=0.6)
    p.goto('about:blank')  # 같은 화면 안의 해시 이동이 아니라 새로 열기
    p.goto(f'{url}#d={token}')
    p.wait_for_function(fresh_js)
    check('받은 선언문 링크도 주소를 지키고 새 판으로 열린다', p.url == f'{url}#d={token}' and p.locator('#view-shared').is_visible(), p.url)
    c.close()

    c = b.new_context()
    p = c.new_page()
    loads = []
    p.on('load', lambda: loads.append(1))
    p.goto(url)
    p.wait_for_function(ctl)
    p.wait_for_timeout(700)
    check('첫 방문에는 다시 읽지 않는다', len(loads) == 1, loads)
    c.close()
    srv.shutdown()
    srv.server_close()


def extra(b):
    """되돌리기 · 한 장씩 놓기 · 다시 늘어놓기 · 순서 바꾸기 · 인쇄 쪽 수 · 두 탭 · 뒤로 가기"""
    ctx = b.new_context(viewport={'width': 1366, 'height': 650}, locale='ko-KR', accept_downloads=True)
    ctx.grant_permissions(['clipboard-read', 'clipboard-write'], origin=URL.rstrip('/'))

    def fresh(m, step='board', c=ctx):
        p = c.new_page()
        watch(p)
        p.goto(URL, wait_until='networkidle')
        p.evaluate("([m, s]) => { localStorage.setItem('sdb-meeting-v1', JSON.stringify(m)); localStorage.setItem('sdb-settings', JSON.stringify({ step: s })); }", [m, step])
        p.reload(wait_until='networkidle')
        ready(p)
        return p

    def votes(p):
        return sum(len(x) for k in meeting(p)['votes'].values() for x in k)

    # 되돌리기: 옛 회의 파일(순서 칸이 없는 판)로 시작한다
    old = json.load(open(FIXTURE, encoding='utf-8'))
    p = fresh(old['meeting'])
    m0 = meeting(p)
    check('옛 회의 파일이 그대로 열린다', 'order' not in m0 and m0['votes'] == old['meeting']['votes'] and len(m0['cards']) == 24)
    v0 = votes(p)
    check('되돌릴 것이 없으면 단추가 꺼진 모양', p.locator('#btn-undo').get_attribute('aria-disabled') == 'true')
    card_el(p, '현장체험학습 사전 조사지').click()
    p.locator('#card-panel [data-place="tray"]').click()
    check('놓을 카드로 되돌리면 스티커가 떨어지고 알림에 되돌리기', votes(p) == v0 - 3 and '스티커 3장을 뗐어요' in toast_text(p) and p.locator('.toast-undo').is_visible())
    p.wait_for_timeout(300)
    tb, pb = p.locator('#toast').bounding_box(), p.locator('#card-panel').bounding_box()
    check('알림이 옮기기 상자를 가리지 않는다', tb['y'] + tb['height'] <= pb['y'], (tb, pb))
    p.locator('.toast-undo').click()
    check('알림의 되돌리기로 스티커와 자리가 돌아온다', votes(p) == v0 and card_by_title(p, '현장체험학습 사전 조사지')['place'] == 'board' and '되돌렸어요' in toast_text(p)
          and active(p, 'el => el.id') == 'btn-undo')
    p.locator('.step[data-step="make"]').click()
    n = p.locator('#people')
    for blank in ['', None]:
        n.fill('')
        n.press('Tab')
    check('모인 사람을 비우면 이전 값으로, 스티커는 그대로', n.input_value() == '6' and votes(p) == v0 and '숫자로' in toast_text(p))
    n.fill('1')
    n.press('Tab')
    check('사람 수를 줄이면 스티커가 떨어진다', votes(p) < v0 and p.locator('.toast-undo').is_visible())
    p.keyboard.press('Escape')
    p.locator('#deck .lock').first.focus()
    p.keyboard.press('Control+z')
    check('Ctrl+Z로 사람 수와 스티커가 돌아온다', votes(p) == v0 and n.input_value() == '6')
    deck_row(p, '학예회').locator('.dc-remove').click()
    check('카드 빼기에도 되돌리기', len(meeting(p)['cards']) == 23 and p.locator('.toast-undo').is_visible())
    p.keyboard.press('Control+z')
    check('뺀 카드가 돌아온다', len(meeting(p)['cards']) == 24)
    hs = p.locator('.dc-hours-in')
    hs.nth(0).focus()
    p.keyboard.press('Enter')
    check('시간 칸에서 Enter는 다음 카드 시간 칸으로', p.evaluate("[...document.querySelectorAll('.dc-hours-in')].indexOf(document.activeElement)") == 1)
    p.locator('.step[data-step="decl"]').click()
    ta = p.locator('.wr textarea').first
    was = ta.input_value()
    ta.focus()
    p.keyboard.type('abc def', delay=20)
    typed = ta.input_value()
    p.keyboard.press('Control+z')
    check('글 칸의 Ctrl+Z는 브라우저가 맡는다', len(ta.input_value()) < len(typed) and active(p, 'el => el.tagName') == 'TEXTAREA', (typed, ta.input_value()))
    ta.fill(was)
    p.wait_for_timeout(4200)
    ta.fill('새로 쓴 걱정')
    p.locator('#btn-undo').click()
    check('이어 친 글은 한 번에 되돌아온다', p.locator('.wr textarea').first.input_value() == was, p.locator('.wr textarea').first.input_value())
    p.close()

    # 한 장씩 놓기: 단추와 숫자 키로 끝까지, 접힌 뒤 칸은 그대로이고 이름이 보인다
    p = fresh(big_meeting(24))
    p.locator('#deal-on').click()
    check('한 장씩 놓기: 큰 글자와 남은 장수', p.locator('#deal-left').inner_text() == '남은 카드 24장'
          and p.evaluate("parseFloat(getComputedStyle(document.querySelector('#deal .c-title')).fontSize)") >= 28)
    check('판에 놓기 단추도 2×2', p.evaluate("""() => { const [a, b, c, d] = [...document.querySelectorAll('#deal .q-pick button')].map((x) => x.getBoundingClientRect());
        return a.x === c.x && b.x === d.x && a.y === b.y && c.y === d.y && b.x > a.x && c.y > a.y; }"""))
    p.locator('#deal .q-pick [data-q="tl"]').dblclick()
    check('칸 단추를 더블클릭해도 한 장만 놓인다', [c['place'] for c in meeting(p)['cards']].count('board') == 1)
    p.keyboard.press('Control+z')
    p.locator('#file-menu summary').click()
    p.keyboard.press('1')
    check('회의 파일 메뉴가 열려 있으면 숫자를 받지 않는다', [c['place'] for c in meeting(p)['cards']].count('board') == 0)
    p.locator('#file-menu summary').click()
    p.keyboard.press('1')
    check('메뉴를 닫으면 바로 숫자로 놓는다', [c['place'] for c in meeting(p)['cards']].count('board') == 1)
    p.keyboard.press('Control+z')
    first = p.locator('#deal .c-title').inner_text()
    p.keyboard.press('0')
    check('건너뛰면 뒤로 간다', p.locator('#deal .c-title').inner_text() != first and '건너뛴 카드 1장' in p.locator('#deal-left').inner_text())
    want = {}
    random.seed(5)
    for i in range(24):
        cur = p.locator('#deal .card').get_attribute('data-id')
        k = random.choice([1, 2, 3, 4, 4])
        want[cur] = {1: 'tl', 2: 'tr', 3: 'bl', 4: 'br'}[k]
        if i % 2:
            p.keyboard.press(str(k))
        else:
            p.locator(f'#deal .q-pick [data-q="{want[cur]}"]').click()
        if i == 10:
            p.wait_for_timeout(320)
            p.keyboard.press('Control+z')
            check('되돌리면 방금 카드가 다시 나온다', p.locator('#deal .card').get_attribute('data-id') == cur)
            p.keyboard.press(str(k))
        p.wait_for_timeout(320)  # 같은 칸을 0.3초 안에 이어 누르면 더블클릭으로 본다
    p.wait_for_timeout(900)
    check('끝까지 놓으면 상자가 닫히고 초점은 스티커 붙이기로', p.locator('#deal').is_hidden() and active(p, 'el => el.id') == 'vote-toggle')
    check('접혀 판이 넓어진 뒤에도 모든 카드가 고른 칸 그대로', {c['id']: quadrant(c) for c in meeting(p)['cards']} == want)
    check('낮은 화면(1366×650)에서 이름이 가려지지 않는다', not titles_clear(p), titles_clear(p))
    shot(p, 'desktop-8-low-screen.png')
    raw = "localStorage.getItem('sdb-meeting-v1')"
    spots = "[...document.querySelectorAll('#board-cards .card')].map((c) => c.style.getPropertyValue('--x') + c.style.getPropertyValue('--y')).join()"
    saved, held = p.evaluate(raw), meeting(p)
    p.set_viewport_size({'width': 1366, 'height': 768})
    p.wait_for_timeout(300)
    p.set_viewport_size({'width': 1366, 'height': 650})
    p.wait_for_timeout(300)
    at0 = p.evaluate(spots)
    for w, h in ((390, 844), (1024, 768), (1920, 1080), (1366, 650)):
        p.set_viewport_size({'width': w, 'height': h})
        p.wait_for_timeout(300)
    check('여러 크기를 돌아와도 회의와 저장값이 그대로이고, 보이는 자리도 같다', p.evaluate(raw) == saved and meeting(p) == held and p.evaluate(spots) == at0)
    p.keyboard.press('Escape')
    p.locator('.step[data-step="make"]').click()
    p.locator('.step[data-step="board"]').click()
    p.reload(wait_until='networkidle')
    ready(p)
    check('탭을 다시 열어도 저장값이 그대로', p.evaluate(raw) == saved and meeting(p) == held)
    p.set_viewport_size({'width': 1024, 'height': 768})
    p.wait_for_timeout(400)
    p.set_viewport_size({'width': 1536, 'height': 730})
    check('창 크기를 바꿔도 칸은 그대로, 이름이 보인다', {c['id']: quadrant(c) for c in meeting(p)['cards']} == want and not titles_clear(p))
    p.locator('#board-cards .card').first.focus()
    p.keyboard.press('Enter')
    sel = p.locator('#board-cards .card[aria-pressed="true"]').get_attribute('data-id')
    for k, q in ((2, 'tr'), (3, 'bl')):
        p.keyboard.press(str(k))
        check(f'고른 카드에서 숫자 {k}', p.locator(f'.card[data-id="{sel}"]').get_attribute('data-q') == q)
    p.keyboard.press('Escape')
    one = p.locator(f'#board-cards .card[data-id="{sel}"]')
    one.focus()
    p.keyboard.press('Shift+ArrowRight')
    p.keyboard.press('Shift+ArrowUp')
    p.keyboard.press('Control+z')
    check('Shift+화살표는 한 번이 되돌리기 한 단계', one.get_attribute('data-q') == 'br')
    p.close()

    # 동점과 화면 크기: 한자리에 몰린 카드들이 화면마다 다시 늘어놓여도 집중할 셋은 같고, 화살표는 보이는 자리에서 움직인다
    tie = big_meeting(14, place='board')
    for i, c in enumerate(tie['cards']):
        c.update(x=0.62 + (i * 5 % 14) * 0.02, y=0.2 + (i * 3 % 14) * 0.004)
    tie['votes'] = {'stop': [], 'focus': [['c1', 'c5', 'c9'], ['c2', 'c6', 'c10'], ['c3', 'c7', 'c14']]}
    p = fresh(tie)
    picks = "Promise.all([import('./js/declaration.js')]).then(([d]) => d.buildDeclaration(window.__sdb.meeting()).focus.map((x) => x.title))"
    three = p.evaluate(picks)
    check('몰린 카드가 다시 늘어놓여 이름이 보인다(회의의 자리는 그대로)', not titles_clear(p) and [(c['x'], c['y']) for c in meeting(p)['cards']] == [(c['x'], c['y']) for c in tie['cards']], titles_clear(p))
    for w, h in ((1920, 1080), (390, 844), (1366, 650)):
        p.set_viewport_size({'width': w, 'height': h})
        p.wait_for_timeout(250)
        check(f'{w}px에서도 동점인 집중할 셋이 같다', p.evaluate(picks) == three)
    others = [c for c in meeting(p)['cards'] if c['id'] != 'c3']
    el = p.locator('#board-cards .card[data-id="c3"]')
    p.wait_for_timeout(300)
    x0, seen0 = el.bounding_box(), p.evaluate(spots).split(',')
    el.focus()
    way = 'ArrowUp' if x0['y'] > p.locator('.q-br').bounding_box()['y'] + 60 else 'ArrowDown'
    p.keyboard.press(way)
    p.wait_for_timeout(400)
    x1, seen1 = el.bounding_box(), p.evaluate(spots).split(',')
    check('화살표는 보이는 자리에서 조금만 움직이고 다른 카드는 가만히', 3 < abs(x1['y'] - x0['y']) < 60 and abs(x1['x'] - x0['x']) < 12 and sum(a != b for a, b in zip(seen0, seen1)) == 1
          and [c for c in meeting(p)['cards'] if c['id'] != 'c3'] == others, (x0, x1))
    p.close()

    # 순서 바꾸기: 다섯째 자리를 정하고 링크·그림·회의에 실린다
    p = fresh(big_meeting(12, place='board', stops=7, note='짧은 걱정입니다.'), 'decl')
    items = p.locator('.ds-stops .ds-item')
    seven = items.all_inner_texts()
    check('동점 안내와 순서 단추', '세모 단추로' in p.locator('#decl-notes').inner_text() and p.locator('.ds-stops .mv-btn').count() == 14)
    p.locator('.ds-stops li', has_text=seven[5]).locator('.mv-btn').first.click()
    seven[4], seven[5] = seven[5], seven[4]
    check('여섯째를 다섯 안으로 올린다. 초점은 그 단추', items.all_inner_texts() == seven and active(p, "el => el.getAttribute('aria-label')") == f'{seven[4]} 위로')
    check('순서를 정한 뒤에는 동점을 다시 묻지 않는다', '같은 카드가 있어요' not in p.locator('#decl-notes').inner_text())
    p.locator('#btn-share').click()
    p.wait_for_timeout(300)
    link = p.evaluate('navigator.clipboard.readText()')
    p.locator('#btn-png').focus()
    with p.expect_download():
        p.keyboard.press('Enter')
    p.wait_for_timeout(200)
    check('그림을 받은 뒤 초점 유지', active(p, 'el => el.id') == 'btn-png')
    drawn = p.evaluate("""async () => { const [a, b, c] = await Promise.all(['png', 'declaration', 'store'].map((x) => import(`./js/${x}.js`)));
      const d = b.buildDeclaration(c.loadMeeting(localStorage).meeting);
      return a.layoutDeclaration(document.createElement('canvas').getContext('2d'), d).ops.filter((o) => o.k === 't').map((o) => o.t); }""")
    check('그림에도 바꾼 순서', [t for t in drawn if t in seven[:5]][:5] == seven[:5], drawn[:20])
    p.locator('.wr textarea').first.fill('고친 걱정')
    check('고치면 옛 링크 상자를 치우고 알린다', p.locator('.share-box').count() == 0 and '고치기 전' in p.locator('.share-stale').inner_text())
    p.locator('#btn-share').click()
    p.wait_for_selector('.share-box')
    p.locator('.ds-stops .mv-btn').nth(1).click()
    check('링크를 복사한 뒤 순서를 바꿔도 알린다', p.locator('.share-box').count() == 0 and p.locator('.share-stale').is_visible())
    p.locator('#btn-undo').click()
    check('되돌려 링크와 같아지면 링크 상자가 돌아온다', p.locator('.share-stale').count() == 0 and p.locator('.share-box').is_visible()
          and p.locator('.share-input').bounding_box()['height'] >= 44)
    before = meeting(p)
    p.locator('#file-menu > summary').click()
    p.locator('#btn-reset').click()
    p.wait_for_timeout(900)
    p.locator('#btn-reset').click()
    p.locator('.chip').first.click()
    p.evaluate("document.querySelector('.step[data-step=\"board\"]').click()")
    p.locator('.card').first.click()
    p.locator('.cp-btn[data-place="stop"]').click()
    p.locator('.step[data-step="decl"]').click()
    check('새 회의의 선언문에는 앞 회의의 링크 알림이 나오지 않는다', p.locator('.ds-stops .ds-item').count() == 1 and p.locator('.share-stale, .share-box').count() == 0)
    while meeting(p) != before:
        p.locator('#btn-undo').click()
    p.locator('.step[data-step="decl"]').click()
    check('새 회의를 되돌리면 앞 회의의 링크 상자도 돌아온다', p.locator('.share-stale').count() == 0 and p.locator('.share-box').is_visible())

    # 링크를 만든 적 없는 회의 → 새 회의에서 링크 복사 → 앞 회의로 되돌리기, 그리고 다른 탭이 새 회의를 시작할 때
    c = b.new_context(viewport={'width': 1366, 'height': 860}, locale='ko-KR', permissions=['clipboard-read', 'clipboard-write'])
    t = fresh(big_meeting(6, place='stop'), 'decl', c)
    first = meeting(t)

    def restart(page, share):
        page.locator('#file-menu > summary').click()
        page.locator('#btn-reset').click()
        page.wait_for_timeout(900)
        page.locator('#btn-reset').click()
        page.locator('.chip').first.click()
        page.evaluate("document.querySelector('.step[data-step=\"board\"]').click()")
        page.locator('.card').first.click()
        page.locator('.cp-btn[data-place="stop"]').click()
        page.locator('.step[data-step="decl"]').click()
        if share:
            page.locator('#btn-share').click()
            page.wait_for_selector('.share-box')
    restart(t, True)
    while meeting(t)['cards'] != first['cards']:
        t.locator('#btn-undo').click()
    t.locator('.step[data-step="decl"]').click()
    check('새 회의에서 만든 링크의 알림이 앞 회의에 나오지 않는다', t.locator('.ds-stops .ds-item').count() == 6 and t.locator('.share-stale, .share-box').count() == 0)
    t.locator('#btn-share').click()
    t.wait_for_selector('.share-box')
    u = c.new_page()
    watch(u)
    u.goto(URL, wait_until='networkidle')
    ready(u)
    u.locator('.step[data-step="make"]').click()
    u.locator('.dc-remove').first.click()
    t.bring_to_front()
    t.wait_for_selector('.share-stale')
    check('다른 탭에서 같은 회의를 고치면 옛 링크라고 알린다', t.locator('.share-box').count() == 0)
    restart(u, False)
    t.bring_to_front()
    t.wait_for_timeout(300)
    check('다른 탭이 새 회의를 시작하면 앞 회의의 링크 알림이 나오지 않는다', t.locator('.ds-stops .ds-item').count() == 1 and t.locator('.share-stale, .share-box').count() == 0)
    u.close()
    t.close()

    # 표식이 없는 옛 저장을 두 탭으로 열고, 고치기 전에 바로 링크를 만든다
    t = fresh(big_meeting(6, place='stop'), 'decl', c)
    check('옛 저장으로 시작한다(회의 표식 없음)', 'mid' not in json.loads(t.evaluate("localStorage.getItem('sdb-meeting-v1')")))
    u = c.new_page()
    watch(u)
    u.goto(URL, wait_until='networkidle')
    ready(u)
    t.bring_to_front()
    t.locator('#btn-share').click()
    t.wait_for_selector('.share-box')
    u.locator('.step[data-step="make"]').click()
    u.locator('.dc-remove').first.click()
    t.wait_for_timeout(300)
    check('옛 저장을 연 두 탭에서도 옛 링크라고 알린다', t.locator('.share-stale').count() == 1 and t.locator('.share-box').count() == 0)
    u.locator('#btn-undo').click()
    t.wait_for_timeout(300)
    check('다른 탭에서 되돌리면 링크 상자가 돌아온다', t.locator('.share-stale').count() == 0 and t.locator('.share-box').count() == 1)
    u.close()

    # 같은 회의 파일을 틀로 삼아 다시 불러온다
    tpl = {'name': 'tpl.json', 'mimeType': 'application/json', 'buffer': json.dumps({**big_meeting(6, place='stop'), 'mid': 'template1'}).encode()}
    t.set_input_files('#import-file', tpl)
    t.locator('.step[data-step="decl"]').click()
    t.locator('#btn-share').click()
    t.wait_for_selector('.share-box')
    t.set_input_files('#import-file', tpl)
    t.locator('.step[data-step="make"]').click()
    t.locator('.dc-remove').first.click()
    t.locator('.step[data-step="decl"]').click()
    check('같은 파일을 다시 불러온 회의에는 앞 회의의 링크 알림이 나오지 않는다', t.locator('.ds-stops .ds-item').count() == 5 and t.locator('.share-stale, .share-box').count() == 0)
    c.close()
    q = ctx.new_page()
    watch(q)
    q.goto(URL, wait_until='networkidle')
    ready(q)
    q.evaluate('(u) => { location.href = u; }', link)
    q.wait_for_selector('#view-shared:not([hidden])')
    check('링크에도 바꾼 순서', q.locator('.ds-stops .ds-list').first.locator('.ds-item').all_inner_texts() == seven[:5])
    q.locator('#btn-review').click()
    q.locator('.rv').nth(0).get_by_role('button', name='줄여서 했어요').click()
    q.locator('.rv-memo textarea').fill('3월에 다시 보았다.')
    q.emulate_media(media='print')
    said = q.locator('#shared-host').inner_text()
    check('3월 돌아보기 인쇄: 표시한 말과 한 줄', '줄여서 했어요' in said and '3월에 다시 보았다.' in said and q.locator('.rv').first.is_hidden())
    q.emulate_media(media='screen')
    q.go_back()
    q.wait_for_selector('#steps:not([hidden])')
    check('뒤로 가면 내 회의로 돌아온다', q.locator('#view-shared').is_hidden() and len(meeting(q)['cards']) == 12)

    # 두 탭: 한쪽에서 고치면 다른 쪽이 다시 읽는다
    q.locator('.step[data-step="make"]').click()
    q.locator('#custom-title').fill('다른 탭에서 만든 일')
    q.keyboard.press('Enter')
    p.bring_to_front()
    p.wait_for_timeout(500)
    check('다른 탭에서 고친 회의를 다시 읽는다', len(meeting(p)['cards']) == 13 and '다른 탭' in toast_text(p), toast_text(p))
    check('다시 읽은 탭의 되돌리기 기록은 빈다', p.locator('#btn-undo').get_attribute('aria-disabled') == 'true')
    p.locator('#btn-undo').click(force=True)
    check('그래서 다른 탭에서 만든 것을 되돌리기로 덮지 못한다', len(meeting(p)['cards']) == 13)
    p.locator('.wr textarea').first.fill('두 탭 모두 남는다')
    q.wait_for_timeout(300)
    check('덮어쓰지 않는다', len(meeting(q)['cards']) == 13 and any(c['worry'] == '두 탭 모두 남는다' for c in meeting(q)['cards']))
    q.close()
    p.close()

    # 인쇄 쪽 수
    five = big_meeting(16, place='board', stops=5, note='아이들이 아쉬워할 수 있어 학급에서 작은 발표로 대신합니다.')
    for i in (0, 1, 2):
        five['cards'][i].update(place='lighten', x=None, y=None, how='자료를 학년이 함께 만들어 씁니다.')
        five['votes']['focus'].append(['c5', 'c6', 'c7'])
    p = fresh(five, 'decl')
    check('인쇄: 다섯·셋·덜 품 들게 셋·짧은 걱정과 대책이 A4 한 장', p.locator('.ds-focus .ds-list').first.locator('li').count() == 3 and pdf_pages(p) == 1, pdf_pages(p))
    check('푸터는 화면에는 나온다', p.locator('.about').is_visible())
    p.emulate_media(media='print')
    check('푸터는 인쇄에 나오지 않는다', p.locator('.about').is_hidden())
    p.emulate_media(media='screen')
    p.locator('.step[data-step="board"]').click()
    p.emulate_media(media='print')
    p.wait_for_timeout(200)
    check('판 단계에서 인쇄하면 판이 글로 나온다', p.locator('.pb-grid li').count() == 8 and p.locator('#print-board').is_visible() and pdf_pages(p) == 1)
    p.close()
    p = fresh(big_meeting(24, place='board', stops=20, note='긴 걱정입니다. ' * 14), 'decl')
    check('넘치면 다음 쪽으로 이어진다', 2 <= pdf_pages(p) <= 5, pdf_pages(p))
    p.close()
    p = fresh({**five, 'cards': [], 'votes': {}}, 'make')
    p.emulate_media(media='print')
    p.wait_for_timeout(200)
    check('카드가 없을 때 인쇄하면 무엇을 할지 나온다', '1단계에서 카드를 만들고' in p.locator('#print-board').inner_text())
    p.close()

    # 태블릿 폭: 머리 단추는 한 줄, 놓을 카드 띠에서 손가락으로 끌어 판에 놓기
    tctx = b.new_context(viewport={'width': 1024, 'height': 768}, has_touch=True, locale='ko-KR')
    p = fresh(big_meeting(10), 'board', tctx)
    ys = p.evaluate("[...document.querySelectorAll('.step')].map((x) => x.offsetTop)")
    check('1024px: 단계 단추가 한 줄, 가로 넘침 없음', len(set(ys)) == 1 and no_overflow(p), ys)
    p.wait_for_timeout(400)
    cdp = tctx.new_cdp_session(p)
    touch(cdp, p, center(p, '#deal .card'), board_point(p, 0.7, 0.7))
    check('1024px: 크게 낸 카드를 손가락으로 끌어 놓기', card_by_title(p, '학예회 1')['place'] == 'board')
    p.locator('#deal-off').click()
    p.wait_for_timeout(300)
    c0 = p.locator('#tray .card').first.bounding_box()
    touch(cdp, p, (c0['x'] + 60, c0['y'] + 30), board_point(p, 0.12, 0.7))
    check('1024px: 띠에서 아래로 끌어 놓기', [c['place'] for c in meeting(p)['cards']].count('board') == 2)
    small = p.evaluate("""() => [...document.querySelectorAll('button, a[href], summary')].filter((e) => e.offsetParent && !e.closest('#board-cards') && !e.matches('.skip')
      && (e.offsetHeight < 43.5 || e.offsetWidth < 43.5)).map((e) => `${e.id || e.className} ${e.offsetWidth}x${e.offsetHeight}`)""")
    check('터치 대상 44px 이상', not small, small)
    bad = contrast_bad(p, ['.deal-left', '.cp-btn', '.about p', '.about a', '.vote-hint', '.tray-add', '.seg-btn'])
    check('새 화면 글자 명암비 4.5 이상', not bad, bad)
    tctx.close()
    ctx.close()


def run():
    chrome = '/usr/bin/google-chrome' if os.path.exists('/usr/bin/google-chrome') else (shutil.which('google-chrome') or shutil.which('chromium'))
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=chrome) if chrome else p.chromium.launch()
        ctx = b.new_context(viewport={'width': 1366, 'height': 860}, locale='ko-KR', accept_downloads=True)
        ctx.grant_permissions(['clipboard-read', 'clipboard-write'], origin=URL.rstrip('/'))
        page = ctx.new_page()
        watch(page)
        page.goto(URL, wait_until='networkidle')
        ready(page)

        # ───────── 첫 화면 ─────────
        check('제목', page.locator('h1').inner_text().replace(' ', '') == '덜하기회의')
        check('1단계가 지금 단계', page.locator('.step[data-step="make"]').get_attribute('aria-current') == 'step')
        check('카드가 없으면 판으로 가기 꺼짐', page.locator('#go-board').is_disabled() and page.locator('#deck-empty').is_visible())
        check('흔한 일 목록 24개 이상', page.locator('#seed-groups .chip').count() >= 24, page.locator('#seed-groups .chip').count())
        check('의무는 사람이 잠근다는 안내', '직접 잠가' in page.locator('.seed-note').inner_text() and '앱이 정하지 않아요' in page.locator('.explain').inner_text())
        page.evaluate('document.fonts.ready')
        check('손글씨 제목 글꼴(내장)이 실렸다', page.evaluate('document.fonts.check(\'700 20px "SDB Hand"\', "덜 하기 회의")'))
        check('첫 화면 가로 넘침 없음', no_overflow(page))

        # ───────── 1. 카드 만들기 ─────────
        page.locator('#meeting-title').fill('4학년 교육과정 평가회')
        seeds = ['학예회', '현장체험학습 사전 조사지', '학년 소식지', '교내 그리기·글짓기 대회', '학교폭력 예방교육', '프로젝트 수업 함께 짜기', '독서 골든벨']
        for t in seeds:
            page.locator('#seed-groups .chip', has_text=t).first.click()
        check('목록에서 고른 7장', page.locator('.deck-card').count() == 7, page.locator('.deck-card').count())
        check('고른 일은 눌린 상태', page.locator('.chip[data-title="학예회"]').get_attribute('aria-pressed') == 'true')
        page.locator('.chip[data-title="학예회"]').click()
        check('같은 일을 다시 눌러도 겹쳐 만들지 않는다', page.locator('.deck-card').count() == 7)

        page.locator('#custom-form button[type=submit]').click()
        check('빈 이름 안내', '일 이름을 적어' in page.locator('#custom-msg').inner_text())
        page.locator('#custom-title').fill('학년 체육 대회 준비')
        page.locator('#custom-hours').fill('많이')
        page.locator('#custom-hours').press('Enter')
        check('시간을 숫자로 안 쓰면 안내', '숫자로' in page.locator('#custom-msg').inner_text() and page.locator('.deck-card').count() == 7)
        page.locator('#custom-hours').fill('9')
        page.locator('#custom-hours').press('Enter')
        check('직접 쓴 카드 만들기', page.locator('.deck-card').count() == 8 and card_by_title(page, '학년 체육 대회 준비')['hours'] == 9)
        check('만든 뒤 초점은 일 이름 칸', active(page, 'el => el.id') == 'custom-title')

        hours = {'학예회': '36', '현장체험학습 사전 조사지': '12', '학년 소식지': '16', '교내 그리기·글짓기 대회': '15',
                 '학교폭력 예방교육': '8', '프로젝트 수업 함께 짜기': '40', '독서 골든벨': '11'}
        for t, hv in hours.items():
            deck_row(page, t).locator('.dc-hours-in').fill(hv)
        bad_in = deck_row(page, '학예회').locator('.dc-hours-in')
        bad_in.fill('3x')
        check('잘못 쓴 시간은 빨간 칸(aria-invalid)', bad_in.get_attribute('aria-invalid') == 'true')
        check('잘못 쓴 시간은 저장하지 않는다', card_by_title(page, '학예회')['hours'] == 36)
        bad_in.fill('36')
        lock = deck_row(page, '학교폭력 예방교육').locator('.lock')
        lock.click()
        check('의무 잠금', lock.get_attribute('aria-pressed') == 'true' and card_by_title(page, '학교폭력 예방교육')['mandatory'])
        check('요약 줄', page.locator('#deck-summary').inner_text() == '시간을 적은 카드 8장 · 의무로 잠근 카드 1장', page.locator('#deck-summary').inner_text())
        names = page.evaluate("""() => [...document.querySelectorAll('input, textarea')].map((el) =>
            (el.getAttribute('aria-label') || '') + ' ' + (el.labels && el.labels[0] ? el.labels[0].textContent : '') + ' ' + (el.placeholder || ''))""")
        check('담당자·사람 이름 칸이 없다', not any(('담당' in n) or ('선생님 이름' in n) or ('작성자' in n) for n in names), names)
        page.evaluate('window.scrollTo(0, 0)')
        shot(page, 'desktop-1-make.png')

        # ───────── 2. 판 ─────────
        page.locator('#go-board').click()
        check('판 단계', page.locator('#view-board').is_visible() and page.locator('.step[data-step="board"]').get_attribute('aria-current') == 'step')
        check('놓을 카드 8장', page.locator('#tray .card').count() == 8)
        page.wait_for_timeout(900)

        board_w0 = page.locator('#board').bounding_box()['width']
        drag(page, card_el(page, '학예회'), board_point(page, 0.8, 0.8))
        c = card_by_title(page, '학예회')
        check('마우스로 끌어 판에 놓기(품 크고 배움 큼)', c['place'] == 'board' and c['x'] > 0.5 and c['y'] > 0.5, c)
        check('카드 위치는 놓은 자리 그대로', abs(c['x'] - 0.8) < 0.06 and abs(c['y'] - 0.8) < 0.08, (c['x'], c['y']))
        check('칸 합계', page.locator('#qt-tr').inner_text() == '1장 · 약 36시간', page.locator('#qt-tr').inner_text())

        drag(page, card_el(page, '현장체험학습 사전 조사지'), board_point(page, 0.85, 0.3))
        check('오른쪽 아래 칸에 놓기', card_el(page, '현장체험학습 사전 조사지').get_attribute('data-q') == 'br')
        check('모래시계 아래칸 = 그 칸의 시간', page.locator('#cut-num').inner_text() == '약 12시간' and page.locator('#hourglass').get_attribute('data-cut') == '12')
        warm = page.evaluate("getComputedStyle(document.querySelector('.q-br')).getPropertyValue('--warm-a')")
        check('그 칸이 주황빛으로 데워진다', float(warm) > 0.08, warm)
        page.wait_for_timeout(1400)
        check('모래시계 아래칸에 모래가 그려졌다', sand_pixels(page, False) > 20, sand_pixels(page, False))

        # 키보드: 고르기 → 칸 단추 → 화살표
        news = card_el(page, '학년 소식지')
        news.focus()
        page.keyboard.press('Enter')
        check('Enter로 카드 고르기, 옮기기 상자', page.locator('#card-panel').is_visible() and news.get_attribute('aria-pressed') == 'true')
        check('옮기기 상자에 카드 이름', page.locator('#cp-name').inner_text() == '학년 소식지')
        page.locator('#card-panel [data-q="br"]').focus()
        page.keyboard.press('Enter')
        check('키보드로 칸 단추 → 판에 놓임', card_el(page, '학년 소식지').get_attribute('data-q') == 'br')
        check('지금 칸 표시', page.locator('#card-panel [data-q="br"]').get_attribute('aria-current') == 'true')
        news = card_el(page, '학년 소식지')
        news.focus()
        page.keyboard.press('Shift+ArrowUp')
        check('Shift+위 화살표 → 위 칸', card_el(page, '학년 소식지').get_attribute('data-q') == 'tr')
        check('옮겨도 초점은 그 카드', active(page, 'el => el.dataset.id') == card_by_title(page, '학년 소식지')['id'])
        page.keyboard.press('Shift+ArrowDown')
        x0 = card_by_title(page, '학년 소식지')['x']
        page.keyboard.press('ArrowRight')
        page.keyboard.press('ArrowRight')
        x1 = card_by_title(page, '학년 소식지')['x']
        check('화살표로 조금씩', card_el(page, '학년 소식지').get_attribute('data-q') == 'br' and abs((x1 - x0) - 0.08) < 0.001, (x0, x1))
        for _ in range(8):
            page.keyboard.press('ArrowLeft')
        nb = card_el(page, '학년 소식지').bounding_box()
        bb = page.locator('#board').bounding_box()
        check('화살표로 옮겨도 카드가 칸 가운데 선에 걸치지 않는다', abs((nb['x'] + nb['width'] / 2) - (bb['x'] + bb['width'] / 2)) > nb['width'] / 2 - 4, (nb, bb))
        for _ in range(6):
            if card_el(page, '학년 소식지').get_attribute('data-q') == 'br':
                break
            page.keyboard.press('ArrowRight')
        check('칸 끝에서 더 누르면 옆 칸으로 넘어갔다 돌아온다', card_el(page, '학년 소식지').get_attribute('data-q') == 'br')
        check('초점 테두리가 보인다', page.evaluate('() => getComputedStyle(document.activeElement).outlineStyle') != 'none')
        page.keyboard.press('Escape')
        check('Esc로 옮기기 상자 닫기', page.locator('#card-panel').is_hidden() and active(page, 'el => el.dataset.id') == card_by_title(page, '학년 소식지')['id'])

        card_el(page, '프로젝트 수업 함께 짜기').click()
        page.locator('#card-panel [data-q="tl"]').click()
        card_el(page, '독서 골든벨').click()
        page.locator('#card-panel [data-q="bl"]').click()
        card_el(page, '학년 체육 대회 준비').click()
        page.locator('#card-panel [data-q="tl"]').click()
        page.locator('#cp-close').click()
        drag(page, card_el(page, '교내 그리기·글짓기 대회'), board_point(page, 0.65, 0.15))
        drag(page, card_el(page, '학교폭력 예방교육'), board_point(page, 0.6, 0.4))
        check('판에 8장, 놓을 카드 0장', page.locator('#board-cards .card').count() == 8 and page.locator('#tray .card').count() == 0)
        bad = titles_clear(page)
        check('판 위 카드 이름이 서로 가리지 않는다(8장)', not bad, bad)
        sp = card_by_title(page, '학교폭력 예방교육')
        check('다른 카드 위에 놓아도 같은 칸 안 빈자리로', quadrant(sp) == 'br' and sp['x'] - 0.5 > 0.05, (sp['x'], sp['y']))
        check('다 놓으면 놓을 카드 칸을 접는다', 'tray-folded' in (page.locator('#board-grid').get_attribute('class') or '')
              and page.locator('.tray-panel').bounding_box()['width'] < 80)
        check('접어도 판이 넓어진다', page.locator('#board').bounding_box()['width'] > board_w0 + 120, (board_w0, page.locator('#board').bounding_box()['width']))
        check('접은 칸에 카드 더 만들기 단추', page.locator('#tray-add').is_visible())
        page.locator('#tray-add').click()
        check('카드 더 만들기 → 카드 만들기 단계, 이름 칸에 초점', page.locator('#view-make').is_visible() and active(page, 'el => el.id') == 'custom-title')
        page.locator('.step[data-step="board"]').click()
        page.wait_for_timeout(200)
        check('잠긴 카드에 의무 표시', '의무' in card_el(page, '학교폭력 예방교육').inner_text())

        # ───────── 스티커 ─────────
        page.locator('#vote-toggle').click()
        check('스티커 모드', page.locator('#vote-controls').is_visible() and page.locator('#voter-seg .seg-btn').count() == 6)
        check('1번 차례, 그만 3장', page.locator('#voter-seg .seg-btn').nth(0).get_attribute('aria-pressed') == 'true' and page.locator('#left-stop').inner_text() == '남은 3')
        card_el(page, '학교폭력 예방교육').click()
        check('잠긴 카드에는 그만 스티커 안 됨', '의무로 잠근 카드에는' in toast_text(page) and card_by_title(page, '학교폭력 예방교육')['id'] not in sum(meeting(page)['votes']['stop'], []))
        for t in ['현장체험학습 사전 조사지', '교내 그리기·글짓기 대회', '학년 소식지']:
            card_el(page, t).click()
        check('1번 그만 스티커 다 씀', page.locator('#left-stop').inner_text() == '남은 0')
        card_el(page, '학예회').click()
        check('넷째 장은 안 붙는다', '다 붙였어요' in toast_text(page) and sum(meeting(page)['votes']['stop'], []).count(card_by_title(page, '학예회')['id']) == 0)
        check('붙인 스티커가 카드에 보인다', '그만 1' in card_el(page, '현장체험학습 사전 조사지').inner_text())
        page.locator('#voter-seg .seg-btn').nth(1).click()
        check('2번 차례로 바꾸면 다시 3장', page.locator('#left-stop').inner_text() == '남은 3')
        card_el(page, '현장체험학습 사전 조사지').click()
        card_el(page, '교내 그리기·글짓기 대회').click()
        page.locator('#kind-seg [data-kind="focus"]').click()
        card_el(page, '프로젝트 수업 함께 짜기').click()
        card_el(page, '학예회').click()
        card_el(page, '학교폭력 예방교육').click()
        check('힘 모을 스티커는 잠긴 카드에도 붙는다', '힘 1' in card_el(page, '학교폭력 예방교육').inner_text())
        page.locator('#voter-seg .seg-btn').nth(2).click()
        card_el(page, '프로젝트 수업 함께 짜기').click()
        page.locator('#kind-seg [data-kind="stop"]').click()
        card_el(page, '현장체험학습 사전 조사지').click()
        card_el(page, '현장체험학습 사전 조사지').click()
        check('다시 누르면 뗀다', '그만 2' in card_el(page, '현장체험학습 사전 조사지').inner_text())
        card_el(page, '현장체험학습 사전 조사지').click()
        check('스티커 수: 조사지 3 · 그리기 2 · 소식지 1 · 프로젝트 힘 2', '그만 3' in card_el(page, '현장체험학습 사전 조사지').inner_text()
              and '그만 2' in card_el(page, '교내 그리기·글짓기 대회').inner_text() and '그만 1' in card_el(page, '학년 소식지').inner_text()
              and '힘 2' in card_el(page, '프로젝트 수업 함께 짜기').inner_text())
        before = card_by_title(page, '학예회')
        page.mouse.move(*center(page, f'.card[data-id="{before["id"]}"]'))
        page.mouse.down()
        page.mouse.move(*board_point(page, 0.2, 0.2), steps=6)
        page.mouse.up()
        check('스티커 모드에서는 끌어도 옮겨지지 않는다', card_by_title(page, '학예회')['x'] == before['x'])
        shot(page, 'desktop-3-voting.png')
        page.locator('#vote-toggle').click()
        check('스티커 모드 끄기', page.locator('#vote-controls').is_hidden())

        # ───────── 그만둠 통 ─────────
        page.locator('#auto-stop').click()
        check('그만 스티커 많은 카드를 통으로(3장)', page.locator('#bin-cards .card').count() == 3, page.locator('#bin-cards .card').count())
        check('돌아오는 시간 = 통에 넣은 시간 합', page.locator('#returned-num').inner_text() == '약 43시간' and page.locator('#hourglass').get_attribute('data-returned') == '43',
              page.locator('#returned-num').inner_text())
        page.wait_for_timeout(1500)
        check('모래가 위칸으로 거꾸로 차오른다', sand_pixels(page, True) > 20, sand_pixels(page, True))
        drag(page, card_el(page, '학교폭력 예방교육'), center(page, '#bin'))
        check('잠긴 카드를 통에 넣으면 덜 품 들게 칸으로', card_by_title(page, '학교폭력 예방교육')['place'] == 'lighten' and '의무로 잠근 카드는' in toast_text(page))
        check('돌아오는 시간은 그대로', page.locator('#returned-num').inner_text() == '약 43시간')
        drag(page, card_el(page, '독서 골든벨'), center(page, '#bin'))
        check('마우스로 통에 넣기', card_by_title(page, '독서 골든벨')['place'] == 'stop' and page.locator('#returned-num').inner_text() == '약 54시간')
        drag(page, card_el(page, '학년 체육 대회 준비'), center(page, '#bin'))
        card_el(page, '학년 체육 대회 준비').click()
        page.locator('#card-panel [data-place="tray"]').click()
        check('놓을 카드로 되돌리기', card_by_title(page, '학년 체육 대회 준비')['place'] == 'tray' and page.locator('#returned-num').inner_text() == '약 54시간')
        check('놓을 카드가 생기면 칸이 다시 열린다', 'tray-folded' not in (page.locator('#board-grid').get_attribute('class') or '') and page.locator('#tray .card').count() == 1)
        page.locator('#card-panel [data-q="tl"]').click()
        page.locator('#cp-close').click()
        check('판 화면 가로 넘침 없음', no_overflow(page))
        bad = contrast_bad(page, ['.card .c-title', '.card .c-meta', '.tag', '.q-name', '.q-total', '.glass-label', '.glass-num', '.glass-sub', '.glass-num2',
                                  '.zone-title', '.zone-empty', '.vote-hint', '.btn', '.step', '.tool', '.axis-x', '.axis-y', '.lede'])
        check('판 글자 명암비 4.5 이상', not bad, bad)
        shot(page, 'desktop-4-board-flow.png')

        # ───────── 3. 선언문 ─────────
        page.locator('#go-decl').click()
        check('선언문 단계', page.locator('#view-decl').is_visible())
        stops = page.locator('.ds-stops .ds-item').all_inner_texts()
        check('하지 않을 일: 스티커 많은 순', stops == ['현장체험학습 사전 조사지', '교내 그리기·글짓기 대회', '학년 소식지', '독서 골든벨'], stops)
        focus = page.locator('.ds-focus .ds-item').all_inner_texts()
        check('집중할 셋: 힘 모을 스티커 순, 덜 품 들게 칸의 카드는 빼고', focus == ['프로젝트 수업 함께 짜기', '학예회'], focus)
        check('한 카드가 집중할 셋과 덜 품 들게 할 일에 함께 나오지 않는다',
              not set(focus) & set(t.split('\n')[0] for t in page.locator('.ds-lighten .ds-item').all_inner_texts()))
        check('셋째 자리 아닌 동점 안내 없음, 다섯 미만 안내', '4가지예요' in page.locator('#decl-notes').inner_text())
        check('집중할 일이 셋보다 적으면 안내', '집중할 일이 2가지예요' in page.locator('#decl-notes').inner_text())
        check('의무 카드는 하되 덜 품 들게 할 일에', '학교폭력 예방교육' in page.locator('.ds-lighten').inner_text() and '의무' in page.locator('.ds-lighten').inner_text())
        check('돌아오는 시간과 어림 표시', page.locator('#decl-returned').inner_text() == '약 54시간' and '(어림)' in page.locator('.ds-return').inner_text()
              and '어림' in page.locator('.ds-fine').inner_text())
        check('항목마다 시간', page.locator('.ds-stops .ds-hours').first.inner_text() == '12시간')
        wr = page.locator('.wr', has_text='현장체험학습 사전 조사지')
        wr.locator('textarea').nth(0).fill('체험학습 장소 정보를 아이들이 미리 모를 수 있어요.')
        wr.locator('textarea').nth(1).fill('담임이 출발 전날 사진 다섯 장으로 안내합니다.')
        page.locator('.ln textarea').fill('자료를 학년이 하나로 만들어 같은 날 씁니다.')
        page.wait_for_timeout(100)
        cm = card_by_title(page, '현장체험학습 사전 조사지')
        check('걱정과 대책이 저장된다', cm['worry'].startswith('체험학습 장소') and cm['remedy'].startswith('담임이'))
        check('어떻게도 저장된다', card_by_title(page, '학교폭력 예방교육')['how'].startswith('자료를'))
        check('선언문 글자 명암비', not contrast_bad(page, ['.ds-meta', '.ds-item', '.ds-hours', '.ds-votes', '.ds-fine', '.note', '.wr-field > label span', '.ds-sec h3']),
              contrast_bad(page, ['.ds-meta', '.ds-item', '.ds-hours', '.ds-votes', '.ds-fine', '.note', '.wr-field > label span', '.ds-sec h3']))
        shot(page, 'desktop-5-declaration.png', full=True)

        page.emulate_media(media='print')
        check('인쇄: 머리·도구·안내 숨김', page.locator('.top').is_hidden() and page.locator('.decl-bar').first.is_hidden() and page.locator('#decl-notes').is_hidden())
        check('인쇄: 입력 칸 대신 글', page.locator('#decl textarea').first.is_hidden() and page.locator('.wr .print-only', has_text='체험학습 장소').is_visible())
        check('인쇄: 선언문 보임', page.locator('#decl').is_visible() and page.locator('#decl-returned').is_visible())
        shot(page, 'print-preview.png', full=True)
        page.emulate_media(media='screen')

        with page.expect_download() as dl:
            page.locator('#btn-png').click()
        d = dl.value
        path = os.path.join(TMP, 'decl.png')
        d.save_as(path)
        is_png, (w, h) = png_size(path)
        check('PNG 받기: 이름', d.suggested_filename.startswith('덜하기선언-') and d.suggested_filename.endswith('-4학년-교육과정-평가회.png'), d.suggested_filename)
        check('PNG 받기: 1240px 너비의 PNG', is_png and w == 1240 and h > 1200, (is_png, w, h))
        if SHOTS:
            shutil.copy(path, os.path.join(SHOTS, 'declaration-download.png'))

        with page.expect_download() as dl:
            page.locator('#btn-decl-json').click()
        dj = json.load(open(dl.value.path(), encoding='utf-8'))
        check('선언문 파일 받기', dj['kind'] == 'declaration' and dj['declaration']['s'][0][0] == '현장체험학습 사전 조사지')
        decl_json_path = os.path.join(TMP, 'decl.json')
        dl.value.save_as(decl_json_path)

        page.locator('#btn-share').click()
        page.wait_for_timeout(300)
        link = page.evaluate('navigator.clipboard.readText()')
        check('링크 복사(#d=z1.)', '#d=z1.' in link, link[:80])
        check('링크 상자', page.locator('.share-box').is_visible() and page.locator('.share-input').input_value() == link)
        check('링크에 회의 전체가 아니라 선언문만: 길이가 짧다', len(link) < 2500, len(link))

        # ───────── 링크로 연 선언문 ─────────
        snap = meeting(page)
        p2 = ctx.new_page()
        watch(p2)
        p2.goto(link, wait_until='networkidle')
        ready(p2)
        check('링크로 열면 읽기 전용 선언문', p2.locator('#view-shared').is_visible() and p2.locator('#steps').is_hidden() and p2.locator('#view-make').is_hidden())
        check('읽기 전용 알림', '읽기만' in p2.locator('#banner').inner_text())
        check('입력 칸이 없다', p2.locator('#shared-host textarea, #shared-host input').count() == 0)
        check('링크 선언문 내용', p2.locator('.ds-stops .ds-item').all_inner_texts() == stops and '체험학습 장소 정보를' in p2.locator('#shared-host').inner_text()
              and p2.locator('#shared-returned').inner_text() == '약 54시간')
        check('12월에는 돌아보기가 닫혀 있다', p2.locator('#btn-review').get_attribute('aria-pressed') == 'false' and p2.locator('.rv').count() == 0)
        p2.locator('#btn-review').click()
        check('3월 돌아보기 열기', p2.locator('.rv').count() == 4 and p2.locator('#review-summary').is_visible())
        p2.locator('.rv').nth(0).get_by_role('button', name='정말 안 했어요').click()
        p2.locator('.rv').nth(1).get_by_role('button', name='다시 했어요').click()
        p2.locator('.rv').nth(2).get_by_role('button', name='줄여서 했어요').click()
        check('표시는 눌림 상태, 초점 유지', p2.locator('.rv').nth(2).get_by_role('button', name='줄여서 했어요').get_attribute('aria-pressed') == 'true'
              and active(p2, 'el => el.textContent') == '줄여서 했어요')
        check('돌아보기 요약', '정말 안 한 일 1 · 다시 한 일 1 · 줄여서 한 일 1 · 아직 표시 안 함 1' in p2.locator('#review-summary').inner_text(), p2.locator('#review-summary').inner_text())
        p2.locator('.rv-memo textarea').fill('그리기 대회 대신 교실 전시만 했다.')
        shot(p2, 'desktop-6-shared-review.png', full=True)
        p2.reload(wait_until='networkidle')
        ready(p2)
        p2.locator('#btn-review').click()
        check('새로 고쳐도 돌아보기 표시가 남는다', p2.locator('.rv').nth(1).get_by_role('button', name='다시 했어요').get_attribute('aria-pressed') == 'true'
              and p2.locator('.rv-memo textarea').input_value() == '그리기 대회 대신 교실 전시만 했다.')
        p2.close()

        p3 = ctx.new_page()
        watch(p3)
        p3.clock.install(time=datetime.datetime(2027, 3, 4, 9, 0))
        p3.goto(link, wait_until='networkidle')
        ready(p3)
        check('다음 해 3월에 열면 돌아보기가 바로 열린다', p3.locator('#btn-review').get_attribute('aria-pressed') == 'true' and p3.locator('.rv').count() == 4)
        p3.close()

        p4 = ctx.new_page()
        watch(p4)
        p4.goto(URL + '#d=z1.broken-link', wait_until='networkidle')
        ready(p4)
        check('깨진 링크는 안내하고 내 회의를 연다', '깨져서' in toast_text(p4) and p4.locator('#steps').is_visible() and '#d=' not in p4.url)
        p4.close()
        check('선언문을 열어도 내 회의는 그대로', meeting(page) == snap)

        # ───────── 새로 고침 ─────────
        page.reload(wait_until='networkidle')
        ready(page)
        check('새로 고친 뒤 보던 단계(선언문)', page.locator('#view-decl').is_visible())
        after = meeting(page)
        diff = [k for k in snap if snap[k] != after.get(k)]
        if 'cards' in diff:
            diff += [(a, b) for a, b in zip(snap['cards'], after['cards']) if a != b]
        check('새로 고친 뒤 회의 그대로', not diff, diff)
        page.locator('.step[data-step="board"]').click()
        check('새로 고친 뒤 판·통 그대로', page.locator('#bin-cards .card').count() == 4 and page.locator('#lane-cards .card').count() == 1
              and page.locator('#returned-num').inner_text() == '약 54시간')

        # ───────── 회의 파일 ─────────
        page.locator('#file-menu summary').click()
        with page.expect_download() as dl:
            page.locator('#btn-export').click()
        exp_path = os.path.join(TMP, 'meeting.json')
        dl.value.save_as(exp_path)
        ej = json.load(open(exp_path, encoding='utf-8'))
        check('회의 파일 받기', dl.value.suggested_filename.endswith('-4학년-교육과정-평가회.json') and ej['app'] == 'stop-doing-board' and len(ej['meeting']['cards']) == 8,
              dl.value.suggested_filename)
        page.locator('#file-menu summary').click()
        page.locator('#btn-reset').click()
        check('새 회의는 한 번 더 눌러야', '한 번 더' in page.locator('#btn-reset').inner_text() and len(meeting(page)['cards']) == 8)
        page.wait_for_timeout(900)
        page.locator('#btn-reset').click()
        check('새 회의', len(meeting(page)['cards']) == 0 and page.locator('#view-make').is_visible())
        page.locator('.toast-undo').click()
        check('새 회의도 알림의 되돌리기로 돌아온다(보던 단계까지, 저장까지)', meeting(page) == snap and page.locator('#view-board').is_visible()
              and page.evaluate("JSON.parse(localStorage.getItem('sdb-meeting-v1')).meeting.cards.length") == 8)
        page.locator('#file-menu summary').click()
        page.locator('#btn-reset').dblclick()
        check('더블클릭 한 번으로는 지워지지 않는다', len(meeting(page)['cards']) == 8)
        page.wait_for_timeout(900)
        page.locator('#btn-reset').click()
        bad_path = os.path.join(TMP, 'bad.json')
        with open(bad_path, 'w', encoding='utf-8') as f:
            json.dump({'app': 'stop-doing-board', 'v': 1, 'meeting': {'cards': [{'title': '학예회', 'hours': '많이'}]}}, f, ensure_ascii=False)
        page.set_input_files('#import-file', bad_path)
        page.wait_for_timeout(300)
        check('깨진 회의 파일은 까닭과 함께 거절', '불러오지 못했어요' in toast_text(page) and '시간을 읽을 수 없' in toast_text(page) and len(meeting(page)['cards']) == 0, toast_text(page))
        page.set_input_files('#import-file', exp_path)
        page.wait_for_timeout(300)
        back = meeting(page)
        check('불러온 회의는 새 표식을 받는다', back.pop('mid') != snap.pop('mid'))
        check('회의 파일 불러오기: 그대로 돌아온다', back == snap and page.locator('#view-board').is_visible())
        page.set_input_files('#decl-file', decl_json_path)
        page.wait_for_timeout(300)
        check('선언문 파일 열기 → 읽기 전용 선언문', page.locator('#view-shared').is_visible() and page.locator('#shared-host .ds-stops .ds-item').count() == 4, toast_text(page))
        page.goto(URL, wait_until='networkidle')
        ready(page)

        # ───────── 견본 회의(스크린샷) ─────────
        page.set_input_files('#import-file', FIXTURE)
        page.wait_for_timeout(1600)
        check('견본 회의 24장', len(meeting(page)['cards']) == 24 and page.locator('#board-cards .card').count() == 16)
        overlap = page.evaluate("""() => {
          const b = document.getElementById('board').getBoundingClientRect();
          return [...document.querySelectorAll('#board-cards .card')].filter((c) => { const r = c.getBoundingClientRect();
            return r.left < b.left - 1 || r.right > b.right + 1 || r.top < b.top - 1 || r.bottom > b.bottom + 1; }).length; }""")
        check('판 위 카드가 판 밖으로 삐져나가지 않는다', overlap == 0, overlap)
        page.evaluate("document.getElementById('toast').className = 'toast'")
        page.wait_for_timeout(300)
        shot(page, 'desktop-2-board.png')

        # TV(1920×1080)에서 글자 크기
        page.set_viewport_size({'width': 1920, 'height': 1080})
        page.wait_for_timeout(300)
        fs = page.evaluate("parseFloat(getComputedStyle(document.querySelector('#board-cards .card')).fontSize)")
        check('TV 크기에서 카드 글자 18px 이상', fs >= 18, fs)
        check('TV 크기 가로 넘침 없음', no_overflow(page))
        shot(page, 'tv-1920-board.png')
        page.set_viewport_size({'width': 1366, 'height': 860})

        # 키보드만으로: Tab으로 카드에 닿기
        page.locator('#vote-toggle').focus()
        for _ in range(12):
            page.keyboard.press('Tab')
            if 'card' in (active(page) or ''):
                break
        check('Tab으로 카드에 닿는다', 'card' in (active(page) or ''), active(page))
        page.keyboard.press('Space')
        check('Space로 카드 고르기', page.locator('#card-panel').is_visible())
        page.keyboard.press('Escape')

        # 한 칸에 여러 장을 같은 자리로 떨어뜨리기(견본의 놓을 카드 5장 → 오른쪽 아래 칸, 이미 4장)
        for t in ['행사 사진 정리·게시', '학년 소식지', '학부모 만족도 설문', '수행평가 누가 기록', '기초학력 진단 검사']:
            drag(page, card_el(page, t), board_point(page, 0.75, 0.25))
        cs = [c for c in meeting(page)['cards'] if c['place'] == 'board']
        check('같은 자리에 다섯 장을 놓아도 모두 그 칸(9장)', sum(1 for c in cs if quadrant(c) == 'br') == 9, [quadrant(c) for c in cs])
        bad = titles_clear(page)
        check('한 칸에 9장이어도 카드 이름이 서로 가리지 않는다', not bad, bad)
        shot(page, 'desktop-7-crowded-quadrant.png')
        page.set_viewport_size({'width': 1920, 'height': 1080})
        bad = titles_clear(page)
        check('TV 크기에서도 이름이 가리지 않는다', not bad, bad)
        page.set_viewport_size({'width': 1366, 'height': 860})

        # ───────── 오프라인 ─────────
        page.evaluate('navigator.serviceWorker.ready.then(() => true)')
        page.wait_for_timeout(600)
        ctx.set_offline(True)
        page.reload(wait_until='domcontentloaded')
        ready(page)
        check('오프라인에서도 열리고 회의가 그대로', page.locator('#view-board').is_visible() and page.locator('#board-cards .card').count() == 21)
        check('오프라인에서도 손글씨 글꼴', page.evaluate('document.fonts.ready.then(() => document.fonts.check(\'700 20px "SDB Hand"\', "덜"))'))
        drag(page, card_el(page, '학년 소식지'), center(page, '#bin'))
        check('오프라인에서도 옮기기', card_by_title(page, '학년 소식지')['place'] == 'stop')
        ctx.set_offline(False)
        ctx.close()

        # ───────── 움직임 줄이기 ─────────
        rctx = b.new_context(viewport={'width': 1280, 'height': 800}, locale='ko-KR', reduced_motion='reduce')
        r = rctx.new_page()
        watch(r)
        r.goto(URL, wait_until='networkidle')
        ready(r)
        for t in ['학예회', '운동회', '학년 소식지']:
            r.locator('#seed-groups .chip', has_text=t).first.click()
        r.locator('#go-board').click()
        check('움직임 줄이기: 카드가 쏟아지는 움직임 없음', r.locator('.drop-in').count() == 0)
        r.locator('#tray .card').first.click()
        r.locator('#card-panel [data-place="stop"]').click()
        check('움직임 줄이기: 모래시계는 바로 그 값', r.locator('#hourglass').get_attribute('data-returned') == '0')
        dur = r.evaluate("getComputedStyle(document.querySelector('.card')).transitionDuration")
        check('움직임 줄이기: 전환 시간 0에 가깝게', dur in ('1e-06s', '0s'), dur)
        rctx.close()

        # ───────── 모바일 390px ─────────
        mctx = b.new_context(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True, locale='ko-KR', device_scale_factor=2)
        m = mctx.new_page()
        watch(m)
        m.goto(URL, wait_until='networkidle')
        ready(m)
        check('모바일 첫 화면 가로 넘침 없음', no_overflow(m))
        shot(m, 'mobile-1-make.png')
        for t in ['학예회', '운동회', '현장체험학습 사전 조사지']:
            m.locator('#seed-groups .chip', has_text=t).first.tap()
        check('모바일 카드 만들기 가로 넘침 없음', no_overflow(m) and m.locator('.deck-card').count() == 3)
        check('모바일: 아래 띠에 카드 수와 판으로 가져가기', m.locator('#strip-count').inner_text() == '카드 3장' and m.locator('#go-board-strip').bounding_box()['y'] < 844)
        m.locator('#go-board-strip').tap()
        m.wait_for_timeout(900)
        check('모바일: 한 장씩 놓기가 기본, 판이 가까이', m.locator('#deal').is_visible() and m.locator('#board').bounding_box()['y'] < 640, m.locator('#board').bounding_box())
        m.locator('#deal .card').tap()
        check('모바일: 카드를 누르면 옮기기 상자', m.locator('#card-panel').is_visible())
        m.locator('#card-panel [data-q="br"]').tap()
        check('모바일: 칸 단추로 판에 놓기', m.locator('#board-cards .card').count() == 1)
        m.locator('#card-panel [data-place="stop"]').tap()
        check('모바일: 통에 넣기', m.locator('#bin-cards .card').count() == 1 and m.locator('#returned-num').inner_text() == '약 0시간')
        check('모바일 판 가로 넘침 없음', no_overflow(m))
        m.set_input_files('#import-file', FIXTURE)
        m.wait_for_timeout(1500)
        m.evaluate("document.getElementById('toast').className = 'toast'")
        check('모바일 견본 회의 가로 넘침 없음', no_overflow(m))
        m.locator('#board').scroll_into_view_if_needed()
        m.wait_for_timeout(300)
        shot(m, 'mobile-2-board.png')
        m.evaluate('window.scrollTo(0, 0)')
        cdp = mctx.new_cdp_session(m)
        r0 = m.locator('#board-cards .card').first.bounding_box()
        touch(cdp, m, (r0['x'] + 30, r0['y'] + 8), (r0['x'] + 30, r0['y'] - 392))
        check('모바일: 판 위 카드를 위로 밀면 화면이 넘어가고 카드는 그대로', m.evaluate('scrollY') > 150 and m.locator('#drag-layer .ghost').count() == 0
              and [c['place'] for c in meeting(m)['cards']].count('board') == 16, m.evaluate('scrollY'))
        m.locator('.step[data-step="decl"]').tap()
        check('모바일 선언문 가로 넘침 없음', no_overflow(m))
        shot(m, 'mobile-3-declaration.png', full=True)
        mctx.close()
        extra(b)
        deploy_swap(b)
        b.close()

    check('콘솔 오류 0', not report['console_errors'], report['console_errors'])
    check('페이지 오류 0', not report['page_errors'], report['page_errors'])
    check('외부 요청 0', not report['external_requests'], report['external_requests'])


ok = True
try:
    run()
except AssertionError as e:
    ok = False
    print('FAILED:', e)
except Exception as e:  # 시험 코드 자체의 오류도 실패로 남긴다
    ok = False
    print('ERROR:', type(e).__name__, e)
report['passed'] = ok
report['total'] = len(report['checks'])
if SHOTS:
    with open(os.path.join(SHOTS, 'e2e-report.json'), 'w', encoding='utf-8') as f:
        json.dump(report, f, ensure_ascii=False, indent=2)
shutil.rmtree(TMP, ignore_errors=True)
print(f"\n{'PASS' if ok else 'FAIL'} — {sum(c['ok'] for c in report['checks'])}/{len(report['checks'])} checks")
sys.exit(0 if ok else 1)
