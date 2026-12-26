// 덜 하기 회의 — 선언문을 그림(PNG) 한 장으로. 외부 라이브러리 없이 Canvas에 직접 그린다.
// 먼저 줄 나눔과 높이를 셈하고(그리기 목록), 그 높이로 캔버스를 만든 뒤 목록대로 그린다.
import { HEADINGS } from './declaration.js';
import { hoursLabel, aboutHours, koDate } from './format.js';

const W = 1240;
const PAD = 88;
const BODY = '"SUITE", "Malgun Gothic", "Apple SD Gothic Neo", "Noto Sans KR", "Noto Sans CJK KR", "WenQuanYi Zen Hei", sans-serif';
const HAND = `"SDB Hand", ${BODY}`;
const C = { ink: '#2b241b', ink2: '#463c30', muted: '#5a4f41', red: '#d27466', blue: '#d5e0ea', stop: '#a83c14', focus: '#2c6436', lock: '#31465f', orange: '#8e3d08', paper: '#fffcf3' };

function wrap(g, text, font, maxW) {
  g.font = font;
  const out = [];
  for (const para of String(text).split('\n')) {
    let line = '';
    for (const word of para.split(/(\s+)/)) {
      if (!word) continue;
      const tryLine = line + word;
      if (g.measureText(tryLine).width <= maxW) { line = tryLine; continue; }
      if (line.trim()) out.push(line.trimEnd());
      line = word.trimStart();
      // 한 낱말이 너무 길면 글자 단위로 자른다
      while (g.measureText(line).width > maxW) {
        let cut = line.length - 1;
        while (cut > 1 && g.measureText(line.slice(0, cut)).width > maxW) cut--;
        out.push(line.slice(0, cut));
        line = line.slice(cut);
      }
    }
    out.push(line.trimEnd());
  }
  return out;
}

/** 선언문 → 그리기 목록과 높이 */
export function layoutDeclaration(g, d) {
  const ops = [];
  const inner = W - PAD * 2;
  let y = PAD;
  const text = (t, x, yy, font, color, align = 'left') => ops.push({ k: 't', t, x, y: yy, font, color, align });
  const line = (x1, yy, x2, color, w = 2) => ops.push({ k: 'l', x1, y: yy, x2, color, w });
  const block = (t, x, font, color, maxW, lh) => {
    for (const l of wrap(g, t, font, maxW)) { y += lh; text(l, x, y, font, color); }
  };

  y += 70;
  text(HEADINGS.title, PAD, y, `700 84px ${HAND}`, C.ink);
  const meta = [d.title, koDate(d.date), `모인 사람 ${d.people}명`].filter(Boolean).join(' · ');
  const metaLines = wrap(g, meta, `600 26px ${BODY}`, inner * 0.5);
  for (const [i, l] of metaLines.entries()) text(l, W - PAD, y - 46 + i * 34, `600 26px ${BODY}`, C.ink2, 'right');
  y += Math.max(0, metaLines.length - 2) * 34;
  y += 24;
  line(PAD, y, W - PAD, C.red, 3);

  const heading = (t, color) => { y += 78; text(t, PAD, y, `700 50px ${HAND}`, color); y += 6; };
  const list = (items, empty, withVotes) => {
    if (!items.length) { y += 44; text(empty, PAD, y, `500 26px ${BODY}`, C.muted); return; }
    items.forEach((it, i) => {
      y += 14;
      const top = y;
      text(String(i + 1), PAD + 4, top + 38, `700 40px ${HAND}`, C.muted);
      const lines = wrap(g, it.title, `800 32px ${BODY}`, inner - 260);
      lines.forEach((l, j) => text(l, PAD + 56, top + 38 + j * 42, `800 32px ${BODY}`, C.ink));
      if (it.hours !== undefined) text(it.hours == null ? '시간 안 적음' : `${hoursLabel(it.hours)} (어림)`, W - PAD, top + 38, `700 26px ${BODY}`, C.ink2, 'right');
      y = top + 38 + (lines.length - 1) * 42;
      if (withVotes && it.votes) { y += 32; text(`${withVotes} ${it.votes}`, PAD + 56, y, `600 22px ${BODY}`, C.muted); }
      y += 16;
      line(PAD, y, W - PAD, C.blue, 2);
    });
  };

  heading(HEADINGS.stops, C.stop);
  list(d.stops, '그만두기로 한 일이 아직 없어요.', '그만 스티커');
  if (d.moreStops.length) block(`그 밖에 그만둘 일: ${d.moreStops.map((x) => x.title).join(', ')}`, PAD, `600 26px ${BODY}`, C.ink2, inner, 40);

  heading(HEADINGS.focus, C.focus);
  list(d.focus, '힘 모을 스티커가 붙은 일이 아직 없어요.', '힘 모을 스티커');

  const allStops = [...d.stops, ...d.moreStops];
  if (allStops.length) {
    heading(HEADINGS.worries, C.ink);
    for (const s of allStops) {
      y += 10;
      block(s.title, PAD, `800 30px ${BODY}`, C.ink, inner, 40);
      y += 4;
      for (const [label, val] of [['걱정', s.worry], ['대책', s.remedy]]) {
        const lines = wrap(g, val || '적지 않음', `500 26px ${BODY}`, inner - 90);
        y += 38;
        text(label, PAD, y, `800 24px ${BODY}`, C.ink2);
        lines.forEach((l, j) => text(l, PAD + 80, y + j * 36, `500 26px ${BODY}`, val ? C.ink : C.muted));
        y += (lines.length - 1) * 36;
      }
      y += 10;
    }
  }

  if (d.lighten.length) {
    heading(HEADINGS.lighten, C.lock);
    for (const l of d.lighten) {
      y += 8;
      block(`${l.title}${l.mandatory ? ' (의무)' : ''}`, PAD, `800 28px ${BODY}`, C.ink, inner, 38);
      if (l.how) block(l.how, PAD + 24, `500 25px ${BODY}`, C.ink2, inner - 24, 36);
    }
  }

  y += 40;
  line(PAD, y, W - PAD, C.red, 3);
  y += 72;
  text(HEADINGS.returned, PAD, y - 8, `800 30px ${BODY}`, C.ink);
  text(`${aboutHours(d.returned)} (어림)`, W - PAD, y, `700 64px ${HAND}`, C.orange, 'right');
  const fine = ['시간은 회의에서 어림으로 적은 값입니다. 의무 여부는 학년이 직접 표시했습니다.'];
  if (d.unknown) fine.push(`시간을 적지 않은 카드 ${d.unknown}장은 합계에서 빠졌습니다.`);
  y += 10;
  block(fine.join(' '), PAD, `500 22px ${BODY}`, C.muted, inner, 32);
  y += PAD;
  return { ops, height: Math.ceil(y) };
}

export async function declarationPNG(d) {
  try {
    if (document.fonts?.load) await Promise.race([Promise.all([document.fonts.load('700 50px "SDB Hand"'), document.fonts.load('800 32px "SUITE"')]), new Promise((r) => setTimeout(r, 1500))]);
  } catch { /* 글꼴이 없어도 기본 글꼴로 그린다 */ }
  const probe = document.createElement('canvas').getContext('2d');
  const { ops, height } = layoutDeclaration(probe, d);
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = height;
  const g = canvas.getContext('2d');
  g.fillStyle = C.paper;
  g.fillRect(0, 0, W, height);
  g.strokeStyle = 'rgba(123, 75, 42, 0.35)';
  g.lineWidth = 2;
  g.strokeRect(24, 24, W - 48, height - 48);
  g.textBaseline = 'alphabetic';
  for (const o of ops) {
    if (o.k === 't') {
      g.font = o.font;
      g.fillStyle = o.color;
      g.textAlign = o.align;
      g.fillText(o.t, o.x, o.y);
    } else {
      g.strokeStyle = o.color;
      g.lineWidth = o.w;
      g.beginPath();
      g.moveTo(o.x1, o.y);
      g.lineTo(o.x2, o.y);
      g.stroke();
    }
  }
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('png'))), 'image/png'));
}
