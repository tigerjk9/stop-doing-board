// 덜 하기 회의 — 시작점. 화면을 켜고, 오프라인용 서비스 워커를 등록한다.
import { start } from './app.js';

start();

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => { /* 오프라인 저장만 못 할 뿐, 회의는 그대로 한다 */ });
  });
}
