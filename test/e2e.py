#!/usr/bin/env python3
"""덜 하기 회의 브라우저 시험(Playwright).

  cd stop-doing-board && python3 -m http.server 8791 &
  python3 test/e2e.py [http://localhost:8791/] [--shots screenshots]

흐름: 첫 화면 → 카드 만들기(목록·직접 쓰기·시간·의무 잠금) → 판(마우스로 끌기, 키보드로 옮기기, 칸 합계, 모래시계)
→ 스티커(사람마다 3장, 잠긴 카드 거절) → 그만둠 통(잠긴 카드는 덜 품 들게로) → 선언문(걱정과 대책, 인쇄, PNG, 파일, 링크)
→ 링크로 연 읽기 전용 선언문과 3월 돌아보기 → 새로 고침 → 회의 파일 내보내기·새 회의·깨진 파일·불러오기
→ 키보드 초점 → 명암비 → 오프라인 → 움직임 줄이기 → 모바일(390px).
콘솔 오류·페이지 오류·외부 요청이 하나라도 있으면 실패. repo-forge 밖에서도 혼자 돈다.
"""
import datetime, json, os, shutil, struct, sys, tempfile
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
    return page.evaluate('() => document.documentElement.scrollWidth <= window.innerWidth + 1')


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
        page.locator('#btn-reset').click()
        check('새 회의', len(meeting(page)['cards']) == 0 and page.locator('#view-make').is_visible())
        bad_path = os.path.join(TMP, 'bad.json')
        with open(bad_path, 'w', encoding='utf-8') as f:
            json.dump({'app': 'stop-doing-board', 'v': 1, 'meeting': {'cards': [{'title': '학예회', 'hours': '많이'}]}}, f, ensure_ascii=False)
        page.set_input_files('#import-file', bad_path)
        page.wait_for_timeout(300)
        check('깨진 회의 파일은 까닭과 함께 거절', '불러오지 못했어요' in toast_text(page) and '시간을 읽을 수 없' in toast_text(page) and len(meeting(page)['cards']) == 0, toast_text(page))
        page.set_input_files('#import-file', exp_path)
        page.wait_for_timeout(300)
        check('회의 파일 불러오기: 그대로 돌아온다', meeting(page) == snap and page.locator('#view-board').is_visible())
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
        m.locator('#go-board').tap()
        m.wait_for_timeout(900)
        m.locator('#tray .card').first.tap()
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
        m.locator('.step[data-step="decl"]').tap()
        check('모바일 선언문 가로 넘침 없음', no_overflow(m))
        shot(m, 'mobile-3-declaration.png', full=True)
        mctx.close()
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
