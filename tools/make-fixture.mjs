// 시험·스크린샷용 견본 회의(test/fixtures/sample-meeting.json) 만들기. 앱 안에는 들어가지 않는다.
//   node tools/make-fixture.mjs
import { writeFileSync } from 'node:fs';
import { emptyMeeting, addCard, moveCard, placeOnBoard, setMandatory, setNote } from '../js/board.js';
import { castVote } from '../js/votes.js';
import { exportMeeting } from '../js/store.js';

let m = { ...emptyMeeting('2026-12-22'), title: '4학년 교육과정 평가회' };
const ids = {};
const cards = [
  // [이름, 시간, 자리(x,y) | 'tray' | 'stop' | 'lighten', 의무]
  ['프로젝트 수업 함께 짜기', 40, [0.62, 0.88]],
  ['학부모 상담 주간', 24, [0.88, 0.72]],
  ['현장체험학습', 30, [0.62, 0.6]],
  ['학예회', 36, [0.88, 0.88]],
  ['주간학습안내 작성', 14, [0.12, 0.88]],
  ['독서의 달 행사', 8, [0.38, 0.72]],
  ['학년 다모임', 6, [0.12, 0.6]],
  ['과학의 날 행사', 10, [0.38, 0.88]],
  ['교실 게시판 꾸미기', 6, [0.12, 0.4]],
  ['한글날 행사', 4, [0.38, 0.25]],
  ['학년 협의회 회의록', 5, [0.12, 0.12]],
  ['현장체험학습 사전 조사지', 12, [0.62, 0.4]],
  ['학급 특색 활동 결과 보고', 9, [0.88, 0.28]],
  ['공개 수업 지도안 작성', 18, [0.62, 0.12]],
  ['학교폭력 예방교육', 8, 'lighten', true],
  ['안전교육', 10, [0.38, 0.56], true],
  ['교내 그리기·글짓기 대회', 15, 'stop'],
  ['독서 골든벨', 11, 'stop'],
  ['각종 실적 제출', 7, [0.88, 0.12]],
  ['행사 사진 정리·게시', 10, 'tray'],
  ['학년 소식지', 16, 'tray'],
  ['학부모 만족도 설문', 4, 'tray'],
  ['수행평가 누가 기록', 22, 'tray'],
  ['기초학력 진단 검사', null, 'tray'],
];
for (const [title, hours, at, mandatory] of cards) {
  const r = addCard(m, { title, hours });
  m = r.meeting;
  ids[title] = r.card.id;
  if (mandatory) m = setMandatory(m, r.card.id, true).meeting;
  if (Array.isArray(at)) m = placeOnBoard(m, r.card.id, at[0], at[1]).meeting;
  else if (at !== 'tray' && at !== 'stop') m = moveCard(m, r.card.id, { place: at }).meeting;
}
const vote = (p, kind, t) => {
  const r = castVote(m, p, kind, ids[t]);
  if (r.result !== 'added') throw new Error(`${t} ${r.result}`);
  m = r.meeting;
};
// 통에 들어간 두 장은 판에 있을 때 스티커를 받았다
for (const t of ['교내 그리기·글짓기 대회', '독서 골든벨']) m = moveCard(m, ids[t], { place: 'board', x: 0.8, y: 0.2 }).meeting;
[['교내 그리기·글짓기 대회', '독서 골든벨', '현장체험학습 사전 조사지'],
  ['교내 그리기·글짓기 대회', '현장체험학습 사전 조사지', '각종 실적 제출'],
  ['독서 골든벨', '교내 그리기·글짓기 대회', '학급 특색 활동 결과 보고'],
  ['현장체험학습 사전 조사지', '공개 수업 지도안 작성']].forEach((list, p) => list.forEach((t) => vote(p, 'stop', t)));
[['프로젝트 수업 함께 짜기', '학부모 상담 주간'], ['프로젝트 수업 함께 짜기', '독서의 달 행사'], ['학부모 상담 주간']]
  .forEach((list, p) => list.forEach((t) => vote(p, 'focus', t)));
for (const t of ['교내 그리기·글짓기 대회', '독서 골든벨']) m = moveCard(m, ids[t], { place: 'stop' }).meeting;
m = setNote(m, ids['교내 그리기·글짓기 대회'], 'worry', '글쓰기를 좋아하는 아이들이 보여 줄 자리가 줄어요.');
m = setNote(m, ids['교내 그리기·글짓기 대회'], 'remedy', '국어 시간 글을 교실 앞 게시판에 돌려 붙입니다.');
m = setNote(m, ids['학교폭력 예방교육'], 'how', '자료를 학년이 하나로 만들어 반마다 같은 날 씁니다.');

writeFileSync(new URL('../test/fixtures/sample-meeting.json', import.meta.url), exportMeeting(m, new Date('2026-12-22T08:30:00Z')) + '\n');
console.log('ok', m.cards.length, 'cards');
