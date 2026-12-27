// 덜 하기 회의 — 되돌리기 기록. 회의는 고칠 때마다 새 객체라, 고치기 전 것을 그대로 쌓아 두면 된다.
// 같은 칸에 이어 치는 글(group이 같고 GAP 안)은 한 묶음으로 본다. 기록은 이 창에만 있고 저장하지 않는다.
export const MAX_STEPS = 30;
export const GAP = 4000;

export function createHistory(max = MAX_STEPS) {
  const stack = [];
  return {
    get size() { return stack.length; },
    /** 고치기 전 회의를 쌓는다. info: {label, step, group, link} */
    push(meeting, info = {}, now = Date.now()) {
      const top = stack[stack.length - 1];
      if (info.group && top && top.group === info.group && now - top.at < GAP) { top.at = now; return; }
      stack.push({ meeting, label: info.label || '', step: info.step, group: info.group || null, link: info.link || null, at: now });
      if (stack.length > max) stack.shift();
    },
    peek() { return stack[stack.length - 1] || null; },
    pop() {
      const e = stack.pop() || null;
      const top = stack[stack.length - 1];
      if (top) top.group = null; // 되돌린 뒤 새로 치는 글은 새 묶음
      return e;
    },
    clear() { stack.length = 0; },
  };
}
