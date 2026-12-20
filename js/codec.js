// 덜 하기 회의 — 선언문을 주소 해시(#d=z1.…) 하나에 담기. 서버 없이 링크만으로 나눈다.
// JSON → UTF-8 → deflate-raw(CompressionStream) → base64url. 압축을 못 하는 브라우저는 canCompress()가 false이고,
// 화면은 그때 선언문 JSON 파일 받기로 대신한다.
import { toCompact, fromCompact } from './declaration.js';

export const PREFIX = 'z1.';
export const MAX_TOKEN = 24000;
const MAX_INFLATED = 200000;

export function canCompress() {
  return typeof CompressionStream === 'function' && typeof DecompressionStream === 'function';
}

export function toBase64Url(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function fromBase64Url(str) {
  if (!/^[A-Za-z0-9_-]*$/.test(str)) throw new Error('bad-base64');
  const b64 = str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4);
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function readAll(stream, cap) {
  const reader = stream.getReader();
  const parts = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > cap) { await reader.cancel(); throw new Error('too-big'); }
    parts.push(value);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

async function deflate(bytes) {
  return readAll(new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate-raw')), MAX_TOKEN * 4);
}

async function inflate(bytes) {
  return readAll(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw')), MAX_INFLATED);
}

/** 선언문 → 링크 조각. 압축을 못 하면 Error('no-compression') */
export async function packDeclaration(decl) {
  if (!canCompress()) throw new Error('no-compression');
  const json = JSON.stringify(toCompact(decl));
  return PREFIX + toBase64Url(await deflate(new TextEncoder().encode(json)));
}

/** 링크 조각 → 선언문. 깨졌거나 모양이 어긋나면 null(던지지 않음) */
export async function unpackDeclaration(token) {
  if (typeof token !== 'string' || !token.startsWith(PREFIX) || token.length > MAX_TOKEN || !canCompress()) return null;
  try {
    const bytes = await inflate(fromBase64Url(token.slice(PREFIX.length)));
    const json = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    return fromCompact(JSON.parse(json));
  } catch {
    return null;
  }
}

/** location.hash에서 선언문 조각 꺼내기(#d=…) */
export function readDeclarationHash(hash) {
  if (typeof hash !== 'string') return null;
  const m = hash.replace(/^#/, '').match(/(?:^|&)d=([^&]+)/);
  if (!m) return null;
  try { return decodeURIComponent(m[1]); } catch { return null; }
}

export function shareUrl(base, token) {
  return `${String(base).split('#')[0]}#d=${token}`;
}

/** 돌아보기 표시를 선언문마다 따로 두기 위한 짧은 열쇠(FNV-1a 32비트) */
export function hashKey(str) {
  let h = 0x811c9dc5;
  const s = String(str);
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}
