// 덜 하기 회의 — 작은 DOM 도우미
export const $ = (id) => document.getElementById(id);

/** h('button', {class: 'x', onclick}, '글', child) */
export function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (k === 'html') el.innerHTML = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'value') el.value = v;
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  for (const kid of kids.flat()) {
    if (kid == null || kid === false) continue;
    el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  }
  return el;
}

export const LOCK_SVG = '<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path fill="currentColor" d="M4.5 7V5a3.5 3.5 0 0 1 7 0v2h.5A1.5 1.5 0 0 1 13.5 8.5v5A1.5 1.5 0 0 1 12 15H4a1.5 1.5 0 0 1-1.5-1.5v-5A1.5 1.5 0 0 1 4 7h.5Zm1.6 0h3.8V5a1.9 1.9 0 0 0-3.8 0v2Z"/></svg>';

export function lockIcon() {
  const s = document.createElement('span');
  s.innerHTML = LOCK_SVG;
  return s.firstChild;
}

/** 값이 다를 때만, 그리고 그 칸에서 글을 쓰는 중이 아닐 때만 바꾼다 */
export function setValue(input, v) {
  const s = v == null ? '' : String(v);
  if (document.activeElement !== input && input.value !== s) input.value = s;
}
