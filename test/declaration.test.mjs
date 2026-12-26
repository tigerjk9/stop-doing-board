import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildDeclaration, toCompact, fromCompact, declarationFileName, declarationText, isEmptyDeclaration, moveRank, clearRank, ranked, HEADINGS } from '../js/declaration.js';
import { castVote } from '../js/votes.js';
import { moveCard, setNote } from '../js/board.js';
import { meetingWith } from './helpers.mjs';

function sample() {
  let { m, ids } = meetingWith([
    { title: '현장체험학습 사전 조사지', hours: 12, at: [0.85, 0.15] },
    { title: '교내 그리기 대회', hours: 9, at: [0.7, 0.3] },
    { title: '학년 소식지', hours: 20, at: [0.8, 0.35] },
    { title: '각종 실적 제출', at: [0.9, 0.1] },
    { title: '독서 골든벨', hours: 6, at: [0.6, 0.2] },
    { title: '게시판 꾸미기', hours: 15, at: [0.75, 0.2] },
    { title: '프로젝트 수업 함께 짜기', hours: 30, at: [0.8, 0.9] },
    { title: '학부모 상담 주간', hours: 18, at: [0.6, 0.8] },
    { title: '주간학습안내', hours: 10, at: [0.3, 0.7] },
    { title: '학교폭력 예방교육', hours: 8, mandatory: true, at: [0.7, 0.2] },
  ]);
  const vote = (p, kind, t) => { const r = castVote(m, p, kind, ids[t]); assert.ok(['added'].includes(r.result), `${t} ${r.result}`); m = r.meeting; };
  // 그만 스티커
  ['학년 소식지', '현장체험학습 사전 조사지', '게시판 꾸미기'].forEach((t) => vote(0, 'stop', t));
  ['학년 소식지', '현장체험학습 사전 조사지', '각종 실적 제출'].forEach((t) => vote(1, 'stop', t));
  ['학년 소식지', '교내 그리기 대회', '독서 골든벨'].forEach((t) => vote(2, 'stop', t));
  // 힘 모을 스티커
  ['프로젝트 수업 함께 짜기', '학부모 상담 주간', '주간학습안내'].forEach((t) => vote(0, 'focus', t));
  ['프로젝트 수업 함께 짜기', '학부모 상담 주간'].forEach((t) => vote(1, 'focus', t));
  vote(2, 'focus', '학교폭력 예방교육');
  for (const t of ['현장체험학습 사전 조사지', '교내 그리기 대회', '학년 소식지', '각종 실적 제출', '독서 골든벨', '게시판 꾸미기']) {
    m = moveCard(m, ids[t], { place: 'stop' }).meeting;
  }
  m = moveCard(m, ids['학교폭력 예방교육'], { place: 'stop' }).meeting; // 잠김 → 덜 품 들게
  m = setNote(m, ids['학교폭력 예방교육'], 'how', '외부 강사 자료를 학년이 함께 씀');
  m = setNote(m, ids['학년 소식지'], 'worry', '학부모가 학년 소식을 모름');
  m = setNote(m, ids['학년 소식지'], 'remedy', '학교 알림장 한 줄로 대신');
  return { m, ids };
}

test('하지 않을 다섯: 그만 스티커 많은 순, 같으면 시간 큰 순, 여섯째는 그 밖에', () => {
  const d = buildDeclaration(sample().m);
  assert.deepEqual(d.stops.map((x) => x.title), ['학년 소식지', '현장체험학습 사전 조사지', '게시판 꾸미기', '교내 그리기 대회', '독서 골든벨']);
  assert.deepEqual(d.stops.map((x) => x.votes), [3, 2, 1, 1, 1]);
  assert.deepEqual(d.moreStops.map((x) => x.title), ['각종 실적 제출']);
  assert.equal(d.stops[0].worry, '학부모가 학년 소식을 모름');
});

test('다섯째 자리 동점은 stopTie로 알린다', () => {
  const d = buildDeclaration(sample().m);
  assert.deepEqual(d.stopTie.sort(), ['각종 실적 제출', '게시판 꾸미기', '교내 그리기 대회', '독서 골든벨'].sort());
});

test('집중할 셋: 힘 모을 스티커 많은 순, 같으면 배움 쪽으로 높이 놓인 순', () => {
  const d = buildDeclaration(sample().m);
  assert.deepEqual(d.focus.map((x) => x.title), ['프로젝트 수업 함께 짜기', '학부모 상담 주간', '주간학습안내']);
  assert.deepEqual(d.focus.map((x) => x.votes), [2, 2, 1]);
  assert.deepEqual(d.focusTie, [], "'덜 품 들게' 칸의 카드는 동점 후보에도 없다");
});

test("'덜 품 들게' 칸의 카드는 집중할 셋에 넣지 않고 다음 카드를 고른다", () => {
  let { m, ids } = meetingWith([
    { title: '학교폭력 예방교육', hours: 8, mandatory: true, at: [0.6, 0.4] },
    { title: '줄일 행사', hours: 10, at: [0.7, 0.3] },
    { title: '프로젝트 수업', hours: 30, at: [0.8, 0.9] },
    { title: '학부모 상담 주간', hours: 18, at: [0.6, 0.8] },
    { title: '주간학습안내', hours: 10, at: [0.3, 0.7] },
  ]);
  const vote = (p, t) => { const r = castVote(m, p, 'focus', ids[t]); assert.equal(r.result, 'added'); m = r.meeting; };
  [0, 1, 2].forEach((p) => vote(p, '학교폭력 예방교육'));
  [0, 1].forEach((p) => vote(p, '줄일 행사'));
  [0, 1].forEach((p) => vote(p, '프로젝트 수업'));
  vote(3, '학부모 상담 주간');
  vote(4, '주간학습안내');
  m = moveCard(m, ids['학교폭력 예방교육'], { place: 'stop' }).meeting; // 잠김 → 덜 품 들게
  m = moveCard(m, ids['줄일 행사'], { place: 'lighten' }).meeting;
  const d = buildDeclaration(m);
  const inFocus = d.focus.map((x) => x.title);
  assert.deepEqual(inFocus, ['프로젝트 수업', '학부모 상담 주간', '주간학습안내'], '스티커가 가장 많아도 덜 품 들게 칸이면 빠지고 다음 카드가 들어온다');
  assert.deepEqual(d.lighten.map((x) => x.title).sort(), ['줄일 행사', '학교폭력 예방교육'].sort());
  for (const t of d.lighten.map((x) => x.title)) assert.ok(!inFocus.includes(t), `${t}가 두 목록에`);
  assert.deepEqual(d.focusTie, []);
});

test('돌아오는 시간: 그만둔 일 모두의 시간 합, 안 적은 카드는 따로 센다', () => {
  const d = buildDeclaration(sample().m);
  assert.equal(d.returned, 12 + 9 + 20 + 6 + 15);
  assert.equal(d.unknown, 1);
});

test('잠긴 의무 카드는 하지 않을 일에 들어가지 않고 덜 품 들게 할 일로', () => {
  const d = buildDeclaration(sample().m);
  assert.ok(!d.stops.concat(d.moreStops).some((x) => x.title === '학교폭력 예방교육'));
  assert.deepEqual(d.lighten, [{ id: d.lighten[0].id, title: '학교폭력 예방교육', hours: 8, mandatory: true, how: '외부 강사 자료를 학년이 함께 씀' }]);
});

test('아무것도 안 정했으면 빈 선언문', () => {
  const { m } = meetingWith([{ title: 'a', hours: 3, at: [0.2, 0.2] }]);
  const d = buildDeclaration(m);
  assert.equal(isEmptyDeclaration(d), true);
  assert.deepEqual([d.stops, d.focus, d.stopTie, d.returned], [[], [], [], 0]);
});

test('toCompact → fromCompact 왕복(동점 정보는 링크에 담지 않는다)', () => {
  const d = buildDeclaration(sample().m);
  const back = fromCompact(JSON.parse(JSON.stringify(toCompact(d))));
  assert.deepEqual(back.stops.map((x) => [x.title, x.hours, x.votes, x.worry, x.remedy]), d.stops.map((x) => [x.title, x.hours, x.votes, x.worry, x.remedy]));
  assert.deepEqual(back.moreStops.map((x) => x.title), ['각종 실적 제출']);
  assert.deepEqual(back.focus.map((x) => x.title), d.focus.map((x) => x.title));
  assert.equal(back.lighten[0].mandatory, true);
  assert.equal(back.returned, d.returned);
  assert.equal(back.unknown, 1);
  assert.equal(back.title, '4학년 교육과정 평가회');
  assert.deepEqual(back.stopTie, []);
});

test('fromCompact: 어긋난 꼴은 null', () => {
  const good = toCompact(buildDeclaration(sample().m));
  const bad = [
    null, [], 'x', { ...good, v: 2 }, { ...good, n: 0 }, { ...good, n: 31 }, { ...good, t: 3 },
    { ...good, s: 'x' }, { ...good, s: [['', 1, 0, '', '']] }, { ...good, s: [['a', -1, 0, '', '']] },
    { ...good, s: [['a', 1, 0, '']] }, { ...good, s: [['a', 1, 1.5, '', '']] }, { ...good, f: [['a', 'x', 1]] },
    { ...good, l: [['a', 1, 2, '']] }, { ...good, d: '20261220' }, { ...good, s: Array(121).fill(['a', 1, 0, '', '']) },
    { ...good, s: [['a'.repeat(41), 1, 0, '', '']] }, { v: 1, t: '', d: '', n: 6, s: [], f: [], l: [] },
  ];
  for (const b of bad) assert.equal(fromCompact(b), null, JSON.stringify(b)?.slice(0, 80));
});

test('파일 이름·글로 옮기기에 어림 표시', () => {
  const d = buildDeclaration(sample().m);
  assert.equal(declarationFileName(d, 'png'), '덜하기선언-2026-12-20-4학년-교육과정-평가회.png');
  assert.equal(declarationFileName({ ...d, title: 'a/b:c?', date: '' }, 'json'), '덜하기선언-날짜없음-abc.json');
  const txt = declarationText(d);
  assert.ok(txt.includes(`[${HEADINGS.stops}]`) && txt.includes('1. 학년 소식지 (20시간, 어림)'));
  assert.ok(txt.includes('어림값'));
  assert.ok(txt.includes('학교폭력 예방교육 (의무): 외부 강사 자료'));
});

test('순서 바꾸기: 동점을 사람이 정하고, 선언문·링크 꼴에 그대로 실린다', () => {
  const titles = ['a', 'b', 'c', 'd', 'e', 'f'];
  let { m, ids } = meetingWith(titles.map((title, i) => ({ title, hours: 10 - i, at: [0.8, 0.2] })));
  titles.forEach((t, i) => { m = castVote(m, i, 'focus', ids[t]).meeting; });
  assert.deepEqual(buildDeclaration(m).focusTie, titles, '셋째 자리 동점');
  const f = moveRank(m, 'focus', ids[buildDeclaration(m).moreFocus[0].title], -1);
  assert.deepEqual(buildDeclaration(f).focusTie, [], '사람이 정했으면 다시 묻지 않는다');
  assert.equal(buildDeclaration(f).focus[2].title, buildDeclaration(m).moreFocus[0].title);
  for (const t of titles) m = moveCard(m, ids[t], { place: 'stop' }).meeting;
  assert.deepEqual(buildDeclaration(m).stopTie, titles);
  const n = moveRank(m, 'stop', ids.f, -1);
  const d = buildDeclaration(n);
  assert.deepEqual([d.stops.map((x) => x.title).join(''), d.moreStops[0].title, d.stopTie.length], ['abcdf', 'e', 0]);
  assert.deepEqual(toCompact(d).s.map((r) => r[0]).join(''), 'abcdfe');
  assert.deepEqual(Object.keys(toCompact(d)).sort(), ['d', 'f', 'l', 'n', 's', 't', 'v'], '링크 꼴은 그대로');
  assert.equal(moveRank(n, 'stop', ids.a, -1), n, '맨 위에서는 그대로');
  // 뒤에 통에 들어온 카드는 정해 둔 순서 아래에 붙는다
  const back = moveCard(moveCard(n, ids.a, { place: 'tray' }).meeting, ids.a, { place: 'stop' }).meeting;
  assert.equal(ranked(back, 'stop')[0].title, 'a');
  assert.equal('order' in clearRank(n, 'stop'), false);
});

test('카드 수 한도만큼 그만둬도 링크 꼴이 열린다', () => {
  const good = toCompact(buildDeclaration(sample().m));
  const d = fromCompact({ ...good, s: Array.from({ length: 120 }, (_, i) => [`일${i}`, 1, 0, '', '']) });
  assert.equal(d.moreStops.length, 115);
});
