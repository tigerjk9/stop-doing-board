"""공유 미리보기 그림(icons/og.png, 1200×630) 만들기 — 견본 회의가 놓인 실제 판 화면에 제목을 얹는다.
  python3 -m http.server 8791 &
  python3 tools/make_og.py [http://localhost:8791/]
"""
import base64, pathlib, shutil, sys
from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8791/'

with sync_playwright() as p:
    chrome = shutil.which('google-chrome') or shutil.which('chromium')
    b = p.chromium.launch(executable_path=chrome) if chrome else p.chromium.launch()
    page = b.new_page(viewport={'width': 1200, 'height': 760}, reduced_motion='reduce', device_scale_factor=2, service_workers='block')
    page.goto(URL, wait_until='networkidle')
    page.set_input_files('#import-file', str(ROOT / 'test' / 'fixtures' / 'sample-meeting.json'))
    # 놓을 카드를 다 치운 판: 카드가 놓인 모습이 넓게 보이게
    for _ in range(5):
        page.locator('#tray .card').first.click()
        page.locator('#card-panel [data-place="stop"]').click()
        page.locator('#cp-close').click()
    page.add_style_tag(content='.toast,.top,.vote-bar{display:none!important} .board{height:600px!important}')
    page.evaluate('dispatchEvent(new Event("resize"))')
    page.mouse.move(0, 0)
    page.wait_for_timeout(1500)
    shot = base64.b64encode(page.locator('#board-grid').screenshot()).decode()
    page.set_viewport_size({'width': 1200, 'height': 630})
    page.evaluate("""(src) => {
      document.body.innerHTML = `<div style="position:fixed;inset:0;overflow:hidden">
        <h1 class="hand" style="margin:0;position:absolute;left:52px;top:30px;font-size:104px;line-height:1">덜 하기 회의</h1>
        <p style="margin:0;position:absolute;right:52px;top:44px;font-size:33px;line-height:1.35;font-weight:800;text-align:right">올해 한 일을 함께 놓고<br>내년에 하지 않을 다섯을 고릅니다</p>
        <img src="data:image/png;base64,${src}" style="position:absolute;left:36px;top:160px;width:1128px"></div>`;
    }""", shot)
    page.wait_for_timeout(300)
    page.screenshot(path=str(ROOT / 'icons' / 'og.png'), scale='css')
    b.close()
print('ok')
