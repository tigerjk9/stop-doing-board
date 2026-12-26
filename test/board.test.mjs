import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  quadrantOf, clamp01, emptyMeeting, addCard, removeCard, renameCard, setHours, setMandatory, moveCard,
  moveToQuadrant, nudge, jump, totals, hourglassLevels, spotInQuadrant, findCard, whereLabel, setNote, MAX_CARDS,
  findSpot, placeOnBoard, quadrantBounds, quadrantScales, quadrantCapacity, arrangeQuadrant, onlyMoved, tidyBoard, hasHidden, drawnSpot, SCALES, FOOTPRINT,
} from '../js/board.js';
import { castVote, tally } from '../js/votes.js';
import { meetingWith } from './helpers.mjs';

test('quadrantOf: 네 칸과 가운데 줄은 크다/높다 쪽', () => {
  assert.equal(quadrantOf(0.1, 0.9), 'tl');
  assert.equal(quadrantOf(0.9, 0.9), 'tr');
  assert.equal(quadrantOf(0.1, 0.1), 'bl');
  assert.equal(quadrantOf(0.9, 0.1), 'br');
  assert.equal(quadrantOf(0.5, 0.5), 'tr');
  assert.equal(quadrantOf(0.5, 0.49), 'br');
  assert.equal(quadrantOf(0.49, 0.5), 'tl');
});

test('clamp01: 판 가장자리 안으로, 숫자가 아니면 가운데', () => {
  assert.equal(clamp01(-3), 0.04);
  assert.equal(clamp01(9), 0.96);
  assert.equal(clamp01('x'), 0.5);
  assert.equal(clamp01(0.3), 0.3);
});

test('addCard: 이름 다듬기, 같은 이름 거절, 빈 이름 거절, 시간 읽기', () => {
  let m = emptyMeeting('2026-12-20');
  let r = addCard(m, { title: '  학예회 ', hours: '30시간' });
  assert.equal(r.result, 'ok');
  assert.deepEqual([r.card.title, r.card.hours, r.card.place, r.card.id], ['학예회', 30, 'tray', 'c1']);
  m = r.meeting;
  assert.equal(addCard(m, { title: '학 예 회' }).result, 'duplicate');
  assert.equal(addCard(m, { title: '   ' }).result, 'empty');
  assert.equal(addCard(m, { title: '운동회', hours: '많이' }).result, 'bad-hours');
  r = addCard(m, { title: '운동회' });
  assert.equal(r.card.hours, null, '시간을 안 적으면 null');
  assert.equal(r.card.id, 'c2');
  m = removeCard(r.meeting, 'c1');
  assert.equal(addCard(m, { title: '새 일' }).card.id, 'c3', '지운 뒤에도 id는 다시 쓰지 않는다');
});

test('addCard: 카드 수 한도', () => {
  let m = emptyMeeting('2026-12-20');
  for (let i = 0; i < MAX_CARDS; i++) m = addCard(m, { title: `일 ${i}` }).meeting;
  assert.equal(addCard(m, { title: '하나 더' }).result, 'full');
});

test('renameCard · setHours · setNote', () => {
  const { m, ids } = meetingWith([{ title: '학예회', hours: 30 }, { title: '운동회', hours: 12 }]);
  assert.equal(renameCard(m, ids['학예회'], '운동회').result, 'duplicate');
  assert.equal(findCard(renameCard(m, ids['학예회'], '학습 발표회').meeting, ids['학예회']).title, '학습 발표회');
  assert.equal(setHours(m, ids['학예회'], 'abc').result, 'bad-hours');
  assert.equal(findCard(setHours(m, ids['학예회'], '').meeting, ids['학예회']).hours, null);
  assert.equal(findCard(setHours(m, ids['학예회'], '2.25').meeting, ids['학예회']).hours, 2.3);
  assert.equal(findCard(setNote(m, ids['학예회'], 'worry', ' 발표 기회가 줄어요 \r\n\r\n\r\n 다음 줄 '), ids['학예회']).worry, '발표 기회가 줄어요 \n\n 다음 줄');
  assert.equal(setNote(m, ids['학예회'], 'title', '바꿈'), m, '모르는 칸은 그대로');
});

test('moveCard: 판·통·칸·놓는 곳', () => {
  const { m, ids } = meetingWith([{ title: '학예회', hours: 30 }]);
  const id = ids['학예회'];
  let r = moveCard(m, id, { place: 'board', x: 0.8, y: 0.2 });
  assert.equal(r.result, 'ok');
  assert.equal(whereLabel(findCard(r.meeting, id)), '품은 크고 배움은 작은 일');
  r = moveCard(r.meeting, id, { place: 'stop' });
  assert.equal(findCard(r.meeting, id).place, 'stop');
  assert.equal(whereLabel(findCard(r.meeting, id)), '그만둠 통');
  assert.deepEqual([findCard(r.meeting, id).x, findCard(r.meeting, id).y], [null, null], '판 밖이면 자리를 지운다');
  assert.equal(moveCard(m, 'nope', { place: 'stop' }).result, 'missing');
  assert.equal(moveCard(m, id, { place: 'floor' }).result, 'missing');
});

test('잠근 의무 카드는 그만둠 통 대신 덜 품 들게 칸으로', () => {
  const { m, ids } = meetingWith([{ title: '학교폭력 예방교육', hours: 8, mandatory: true, at: [0.8, 0.2] }]);
  const id = ids['학교폭력 예방교육'];
  const r = moveCard(m, id, { place: 'stop' });
  assert.equal(r.result, 'locked-redirect');
  assert.equal(findCard(r.meeting, id).place, 'lighten');
});

test('의무로 잠그면 그만 스티커가 떨어지고, 통에 있던 카드는 덜 품 들게 칸으로', () => {
  let { m, ids } = meetingWith([{ title: '안전교육', hours: 10, at: [0.8, 0.2] }]);
  const id = ids['안전교육'];
  m = castVote(m, 0, 'stop', id).meeting;
  m = castVote(m, 1, 'stop', id).meeting;
  m = castVote(m, 1, 'focus', id).meeting;
  m = moveCard(m, id, { place: 'stop' }).meeting;
  const r = setMandatory(m, id, true);
  assert.equal(r.redirected, true);
  assert.equal(r.removedVotes, 2);
  assert.equal(findCard(r.meeting, id).place, 'lighten');
  assert.deepEqual(tally(r.meeting)[id], { stop: 0, focus: 1 }, '힘 모을 스티커는 남는다');
  const off = setMandatory(r.meeting, id, false);
  assert.equal(findCard(off.meeting, id).mandatory, false);
  assert.equal(findCard(off.meeting, id).place, 'lighten', '풀어도 자리는 그대로');
  assert.equal(setMandatory(m, 'nope', true).result, 'missing');
});

test('놓는 곳으로 되돌리면 스티커를 사람에게 돌려준다', () => {
  let { m, ids } = meetingWith([{ title: '학예회', hours: 30, at: [0.8, 0.2] }]);
  const id = ids['학예회'];
  m = castVote(m, 0, 'stop', id).meeting;
  m = castVote(m, 0, 'focus', id).meeting;
  m = moveCard(m, id, { place: 'tray' }).meeting;
  assert.deepEqual(tally(m)[id], { stop: 0, focus: 0 });
  assert.equal(findCard(m, id).x, null);
});

test('moveToQuadrant: 칸 가운데 둘레로 비켜 놓기, 같은 칸이면 그대로', () => {
  let { m, ids } = meetingWith([{ title: 'a' }, { title: 'b' }, { title: 'c' }]);
  m = moveToQuadrant(m, ids.a, 'br').meeting;
  m = moveToQuadrant(m, ids.b, 'br').meeting;
  const A = findCard(m, ids.a);
  const B = findCard(m, ids.b);
  assert.equal(quadrantOf(A.x, A.y), 'br');
  assert.equal(quadrantOf(B.x, B.y), 'br');
  assert.notDeepEqual([A.x, A.y], [B.x, B.y], '겹치지 않게');
  const again = moveToQuadrant(m, ids.a, 'br').meeting;
  assert.deepEqual([findCard(again, ids.a).x, findCard(again, ids.a).y], [A.x, A.y]);
  assert.equal(moveToQuadrant(m, ids.c, 'xx').result, 'missing');
  for (let i = 0; i < 20; i++) {
    const s = spotInQuadrant(m, 'tl');
    assert.equal(quadrantOf(s.x, s.y), 'tl');
  }
});

test('nudge · jump: 판 위 카드만, 칸 안 위치를 지키며 옆 칸으로', () => {
  let { m, ids } = meetingWith([{ title: 'a', at: [0.3, 0.8] }, { title: 'b' }]);
  assert.equal(nudge(m, ids.b, 0.05, 0).result, 'not-on-board');
  m = nudge(m, ids.a, 0.05, -0.05).meeting;
  assert.deepEqual([findCard(m, ids.a).x, findCard(m, ids.a).y].map((v) => Math.round(v * 100) / 100), [0.35, 0.75]);
  m = jump(m, ids.a, 'right').meeting;
  assert.equal(quadrantOf(findCard(m, ids.a).x, findCard(m, ids.a).y), 'tr');
  assert.equal(jump(m, ids.a, 'right').result, 'edge');
  m = jump(m, ids.a, 'down').meeting;
  assert.equal(quadrantOf(findCard(m, ids.a).x, findCard(m, ids.a).y), 'br');
  const br = quadrantBounds('br');
  m = nudge(m, ids.a, 5, -5).meeting;
  assert.deepEqual([findCard(m, ids.a).x, findCard(m, ids.a).y], [br.x1, br.y0], '판 가장자리 쪽 칸 안에서 멈춘다');
  assert.equal(nudge(m, ids.a, 0.04, 0).result, 'edge');
});

test('nudge: 칸 가운데 선에 걸치지 않고, 칸 끝에서 한 번 더 누르면 옆 칸 안쪽으로', () => {
  let { m, ids } = meetingWith([{ title: 'a', at: [0.7, 0.3] }]);
  const br = quadrantBounds('br');
  const bl = quadrantBounds('bl');
  for (let i = 0; i < 10; i++) {
    const before = findCard(m, ids.a).x;
    m = nudge(m, ids.a, -0.04, 0).meeting;
    const c = findCard(m, ids.a);
    if (quadrantOf(c.x, c.y) === 'br') assert.ok(c.x >= br.x0 - 1e-9, '오른쪽 칸 안');
    else {
      assert.equal(before, br.x0, '칸 끝에 닿은 뒤에야 넘어간다');
      assert.equal(c.x, bl.x1);
      break;
    }
  }
  assert.equal(quadrantOf(findCard(m, ids.a).x, findCard(m, ids.a).y), 'bl');
});

test('totals: 칸마다 카드 수·시간 합, 안 적은 시간은 따로', () => {
  const { m } = meetingWith([
    { title: '학예회', hours: 30, at: [0.8, 0.2] },
    { title: '사전 조사지', hours: 6.5, at: [0.7, 0.3] },
    { title: '실적 제출', at: [0.9, 0.1] },
    { title: '프로젝트 수업', hours: 20, at: [0.7, 0.8] },
    { title: '독서 골든벨', hours: 5, place: 'stop' },
    { title: '안전교육', hours: 4, mandatory: true, place: 'lighten' },
    { title: '게시판', hours: 3 },
  ]);
  const t = totals(m);
  assert.deepEqual(t.br, { count: 3, hours: 36.5, unknown: 1 });
  assert.deepEqual(t.tr, { count: 1, hours: 20, unknown: 0 });
  assert.deepEqual(t.tl, { count: 0, hours: 0, unknown: 0 });
  assert.deepEqual(t.stop, { count: 1, hours: 5, unknown: 0 });
  assert.deepEqual(t.lighten, { count: 1, hours: 4, unknown: 0 });
  assert.deepEqual(t.tray, { count: 1, hours: 3, unknown: 0 });
  assert.deepEqual(t.board, { count: 4, hours: 56.5, unknown: 1 });
  assert.deepEqual(t.all, { count: 7, hours: 68.5, unknown: 1 });
  assert.deepEqual(hourglassLevels(m), { cut: 36.5, returned: 5, capacity: 68.5 });
});

test('totals: 소수 더하기가 깔끔하다(0.1+0.2)', () => {
  const { m } = meetingWith([{ title: 'a', hours: 0.1, at: [0.8, 0.2] }, { title: 'b', hours: 0.2, at: [0.8, 0.2] }]);
  assert.equal(totals(m).br.hours, 0.3);
});

// 두 카드(가운데 좌표)가 겹치나 / 이름 줄이 겹치나
const F = FOOTPRINT;
const overlap = (a, b) => Math.abs(a.x - b.x) < F.w - 1e-6 && Math.abs(a.y - b.y) < F.h - 1e-6;
const titleOverlap = (a, b) => Math.abs(a.x - b.x) < F.w - 1e-6 && Math.abs(a.y - b.y) < F.title - 1e-6;
const boardCards = (m) => m.cards.filter((c) => c.place === 'board');

test('placeOnBoard: 빈자리면 놓은 자리 그대로, 다른 카드 위면 같은 칸의 가장 가까운 빈자리로', () => {
  let { m, ids } = meetingWith([{ title: '학교폭력 예방교육' }, { title: '학년 소식지' }, { title: '사전 조사지' }]);
  let r = placeOnBoard(m, ids['학년 소식지'], 0.72, 0.25);
  assert.equal(r.result, 'ok');
  assert.equal(r.fit, 'free');
  assert.equal(r.nudged, false);
  m = r.meeting;
  assert.deepEqual([findCard(m, ids['학년 소식지']).x, findCard(m, ids['학년 소식지']).y], [0.72, 0.25]);

  // 거의 같은 자리에 떨어뜨리면 비켜 놓는다
  r = placeOnBoard(m, ids['학교폭력 예방교육'], 0.7, 0.26);
  m = r.meeting;
  const a = findCard(m, ids['학년 소식지']);
  const b = findCard(m, ids['학교폭력 예방교육']);
  assert.equal(r.nudged, true);
  assert.equal(r.fit, 'free');
  assert.equal(quadrantOf(b.x, b.y), 'br', '칸 뜻은 그대로');
  assert.ok(!overlap(a, b), `겹치지 않음 ${JSON.stringify([a.x, a.y, b.x, b.y])}`);
  // 가장 가까운 빈자리: 바로 옆이나 위아래로 한 장만큼
  const d = Math.hypot((b.x - 0.7) * F.ratio, b.y - 0.26);
  assert.ok(d < F.h + F.gap + 0.02, `가까운 자리 ${d}`);
});

test('placeOnBoard: 칸 가운데 선에 걸쳐 놓아도 카드가 칸 안으로 들어온다', () => {
  let { m, ids } = meetingWith([{ title: 'a' }]);
  m = placeOnBoard(m, ids.a, 0.5, 0.42).meeting;
  const c = findCard(m, ids.a);
  const bd = quadrantBounds('br');
  assert.equal(quadrantOf(c.x, c.y), 'br');
  assert.ok(c.x - F.w / 2 >= 0.5, '왼쪽 칸으로 삐져나가지 않음');
  assert.ok(c.x >= bd.x0 && c.x <= bd.x1 && c.y >= bd.y0 && c.y <= bd.y1);
});

test('placeOnBoard: 한 칸에 여러 장을 한 자리로 떨어뜨려도 이름이 가려지지 않는다', () => {
  const cap = quadrantCapacity('br', undefined, SCALES[SCALES.length - 1]);
  assert.ok(cap >= 8, `기본 크기 판 한 칸에 이름이 다 보이게 ${cap}장`);
  const titles = Array.from({ length: cap }, (_, i) => `일${i + 1}`);
  let { m, ids } = meetingWith(titles.map((title) => ({ title })));
  const fits = [];
  for (const t of titles) {
    const r = placeOnBoard(m, ids[t], 0.75, 0.25);
    m = r.meeting;
    fits.push(r.fit);
    // 놓을 때마다: 모두 그 칸 안, 그려지는 크기로 이름 줄이 서로 겹치지 않는다
    const cs = boardCards(m);
    const s = quadrantScales(m).br;
    const tf = { w: F.w * s, title: F.title * s };
    for (const c of cs) assert.equal(quadrantOf(c.x, c.y), 'br', `${t}: ${c.title} 칸`);
    for (let i = 0; i < cs.length; i++) {
      for (let j = 0; j < i; j++) {
        const hit = Math.abs(cs[i].x - cs[j].x) < tf.w - 1e-6 && Math.abs(cs[i].y - cs[j].y) < tf.title - 1e-6;
        assert.ok(!hit, `${t}를 놓은 뒤 ${cs[i].title}·${cs[j].title} 이름 줄이 겹침`);
      }
    }
  }
  assert.deepEqual(fits.slice(0, 2), ['free', 'free'], '처음 두 장은 비켜 놓기만');
  assert.ok(fits.includes('stacked'), '칸이 차면 줄 맞춰 쌓는다');
  assert.ok(!fits.includes('crowded'), fits.join(','));
  // 첫 몇 장은 아예 겹치지 않는다
  const first = boardCards(placeOnBoard(meetingWith([{ title: 'x', at: [0.75, 0.25] }, { title: 'y' }]).m, 'c2', 0.75, 0.25).meeting);
  assert.ok(!overlap(first[0], first[1]));
  // 그보다 많으면 가장 작게 그려도 겹칠 수 있다고 알린다
  const more = meetingWith([{ title: '하나 더' }]);
  let mm = { ...m, cards: [...m.cards, { ...more.m.cards[0], id: 'zz' }] };
  assert.equal(placeOnBoard(mm, 'zz', 0.75, 0.25).fit, 'crowded');
});

test('arrangeQuadrant: 읽는 차례대로 줄 맞추고, 칸 밖으로 안 나간다', () => {
  const list = [{ id: 'a', x: 0.9, y: 0.1 }, { id: 'b', x: 0.6, y: 0.4 }, { id: 'c', x: 0.9, y: 0.4 }];
  const a = arrangeQuadrant(list, 'br');
  const bd = quadrantBounds('br');
  assert.equal(a.fit, 'stacked');
  assert.ok(a.spots.b.y >= a.spots.a.y && a.spots.b.x < a.spots.c.x, '위 왼쪽부터');
  for (const p of Object.values(a.spots)) assert.ok(p.x >= bd.x0 - 1e-6 && p.x <= bd.x1 + 1e-6 && p.y >= bd.y0 - 1e-6 && p.y <= bd.y1 + 1e-6);
});

test('findSpot: 재어 넘긴 카드 크기를 쓰고, 꽉 차면 full', () => {
  let { m, ids } = meetingWith([{ title: 'a' }, { title: 'b' }]);
  const big = { w: 0.45, h: 0.4, title: 0.38, band: 0.05, gap: 0.01, edge: 0.01, ratio: 1 };
  m = placeOnBoard(m, ids.a, 0.25, 0.75, big).meeting;
  const s = findSpot(m, ids.b, 0.25, 0.75, big);
  assert.equal(s.q, 'tl');
  assert.equal(s.fit, 'full', '빈자리가 없으면 full');
  const r = placeOnBoard(m, ids.b, 0.25, 0.75, big);
  for (const c of boardCards(r.meeting)) assert.equal(quadrantOf(c.x, c.y), 'tl', '쌓아도 칸은 그대로');
  // 엉터리 크기는 기본값으로
  const s2 = findSpot(m, ids.b, 0.8, 0.8, { w: 'x', h: -1 });
  assert.equal(s2.fit, 'free');
});

test('moveToQuadrant: 칸 단추로 채우면 네 장까지는 안 겹치고, 여섯 장이어도 이름 줄은 안 겹친다', () => {
  const titles = ['a', 'b', 'c', 'd', 'e', 'f'];
  let { m, ids } = meetingWith(titles.map((title) => ({ title })));
  titles.forEach((t, k) => {
    m = moveToQuadrant(m, ids[t], 'tl').meeting;
    const cs = boardCards(m);
    const sc = quadrantScales(m).tl;
    for (const c of cs) assert.equal(quadrantOf(c.x, c.y), 'tl');
    for (let i = 0; i < cs.length; i++) {
      for (let j = 0; j < i; j++) {
        if (k < 4) assert.ok(!overlap(cs[i], cs[j]), `${k + 1}장: ${cs[i].title}·${cs[j].title}`);
        const hit = Math.abs(cs[i].x - cs[j].x) < F.w * sc - 1e-6 && Math.abs(cs[i].y - cs[j].y) < F.title * sc - 1e-6;
        assert.ok(!hit, `${k + 1}장: ${cs[i].title}·${cs[j].title} 이름 줄`);
      }
    }
  });
});

test('tidyBoard: 이름이 가려진 칸만 다시 늘어놓고, 카드가 속한 칸은 바꾸지 않는다', () => {
  // 오른쪽 아래 칸에 여덟 장이 한자리에 포개져 있고, 왼쪽 위 칸 두 장은 멀쩡하다
  const specs = Array.from({ length: 8 }, (_, i) => ({ title: `일${i}`, at: [0.7 + i * 0.002, 0.25] }));
  const { m } = meetingWith([...specs, { title: '가', at: [0.13, 0.9] }, { title: '나', at: [0.4, 0.6] }]);
  const where = (x) => boardCards(x).map((c) => quadrantOf(c.x, c.y));
  assert.equal(hasHidden(m, 'br'), true);
  const t = tidyBoard(m);
  assert.deepEqual(where(t), where(m));
  assert.equal(hasHidden(t, 'br'), false);
  assert.deepEqual(t.cards.slice(8), m.cards.slice(8), '멀쩡한 칸은 그대로');
  assert.equal(tidyBoard(t), t, '고칠 것이 없으면 같은 회의를 돌려준다');
  // 크기가 줄어도 칸은 그대로
  const small = { ...F, w: 0.3, h: 0.22, title: 0.16 };
  assert.deepEqual(where(tidyBoard(t, small)), where(m));
});

test('arrangeQuadrant: 이름이 한 줄인 카드는 더 촘촘히 쌓고, 세로줄이 하나면 가로 자리를 지킨다', () => {
  const list = Array.from({ length: 12 }, (_, i) => ({ id: `k${i}`, x: 0.6 + (i % 4) * 0.02, y: 0.25 }));
  const big = arrangeQuadrant(list, 'br');
  const dims = Object.fromEntries(list.map((c) => [c.id, { h: 0.09, title: 0.05 }]));
  const thin = arrangeQuadrant(list, 'br', { ...F, dims });
  assert.equal(thin.fit, 'stacked');
  assert.ok(thin.scale > big.scale || big.fit === 'crowded');
  const wide = arrangeQuadrant([0.72, 0.75, 0.78].map((x, i) => ({ id: `w${i}`, x, y: 0.25 })), 'br', { ...F, w: 0.4 });
  assert.deepEqual(Object.values(wide.spots).map((p) => p.x), [0.72, 0.75, 0.78]);
  const at = drawnSpot({ id: 'z', x: 0.5, y: 0.49 }, 'br', F);
  assert.ok(at.x - F.w / 2 >= 0.5 && at.y + F.h / 2 <= 0.5, '그릴 때는 가운데 선에 걸치지 않는다');
});

test('onlyMoved: 꽉 찬 칸에 놓아 다른 카드를 늘어놓아도, 회의에는 옮긴 카드의 자리만 남는다', () => {
  const specs = Array.from({ length: 24 }, (_, i) => ({ title: `일${i}`, at: [0.62 + (i % 2) * 0.25, 0.1 + i * 0.015] }));
  const { m, ids } = meetingWith([...specs, { title: '새 일' }]);
  const id = ids['새 일'];
  const next = placeOnBoard(m, id, 0.8, 0.2).meeting;
  assert.ok(next.cards.some((c, i) => c.id !== id && c.y !== m.cards[i].y));
  const kept = onlyMoved(m, next, id);
  assert.deepEqual(kept.cards.filter((c) => c.id !== id), m.cards.filter((c) => c.id !== id));
  assert.deepEqual(findCard(kept, id), findCard(next, id));
});
