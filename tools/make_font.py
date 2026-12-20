"""손글씨 제목 글꼴 작게 만들기 — 개구쟁이 굵게(Gaegu Bold, SIL OFL 1.1)에서 쓰는 글자만 남긴다.

  python3 -I -B tools/make_font.py /path/to/Gaegu-Bold.ttf
  → fonts/hand-subset.woff2, fonts/hand-glyphs.txt

남기는 글자: index.html에서 class에 'hand'가 붙은 요소의 글, js/declaration.js의 HEADINGS, 숫자와 '약 시간 ()·.'.
원본 글꼴: https://github.com/google/fonts/tree/main/ofl/gaegu (fonts/OFL-Gaegu.txt)
"""
import pathlib, re, sys
from html.parser import HTMLParser
from fontTools import subset

ROOT = pathlib.Path(__file__).resolve().parent.parent


class HandText(HTMLParser):
    def __init__(self):
        super().__init__()
        self.depth = 0
        self.stack = []
        self.text = []

    def handle_starttag(self, tag, attrs):
        cls = dict(attrs).get('class') or ''
        is_hand = 'hand' in cls.split()
        self.stack.append(is_hand)
        if is_hand:
            self.depth += 1

    def handle_endtag(self, tag):
        if self.stack and self.stack.pop():
            self.depth -= 1

    def handle_data(self, data):
        if self.depth > 0:
            self.text.append(data)


def glyphs():
    p = HandText()
    p.feed((ROOT / 'index.html').read_text(encoding='utf-8'))
    text = ''.join(p.text)
    decl = (ROOT / 'js' / 'declaration.js').read_text(encoding='utf-8')
    block = re.search(r'export const HEADINGS = \{(.*?)\};', decl, re.S).group(1)
    text += ''.join(re.findall(r"'([^']*)'", block))
    text += '0123456789.약 시간()·(어림)'
    return ''.join(sorted(set(ch for ch in text if not ch.isspace()) | {' '}))


def main():
    src = sys.argv[1] if len(sys.argv) > 1 else None
    if not src:
        sys.exit('원본 글꼴(Gaegu-Bold.ttf) 경로를 주세요.')
    chars = glyphs()
    (ROOT / 'fonts' / 'hand-glyphs.txt').write_text(chars + '\n', encoding='utf-8')
    opts = subset.Options()
    opts.flavor = 'woff2'
    opts.layout_features = ['kern', 'liga']
    opts.name_IDs = ['*']
    opts.notdef_outline = True
    font = subset.load_font(src, opts)
    s = subset.Subsetter(opts)
    s.populate(text=chars)
    s.subset(font)
    out = ROOT / 'fonts' / 'hand-subset.woff2'
    subset.save_font(font, str(out), opts)
    print(f'{len(chars)} glyphs → {out.stat().st_size} bytes')


if __name__ == '__main__':
    main()
