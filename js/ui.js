// Phần dùng chung của các trang: dựng phần tử, thông báo, đọc to, ghi trạng thái từ.
import * as store from './store.js';
import { state } from './store.js';
import * as dict from './dict.js';
import * as study from './study.js';
import * as media from './media.js';
import { samePinyin } from './analysis.js';
import { getKey, aiName } from './llm.js';

export const PAGE = 40;     // số câu mỗi trang đọc
export const SESSION = 20;  // số từ tối đa mỗi lượt ôn
export const view = document.getElementById('view');
export const S = () => state.settings;
/** cleanup chạy khi rời trang; route vẽ lại trang hiện tại; active = đang học nên tính giờ. */
export const page = { cleanup() {}, route() {}, active: false };

/** Tạo phần tử; chuỗi luôn thành text node nên nội dung người dùng không chạy như HTML. */
export function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'value') el.value = v;
    else if (k === 'style') el.style.cssText = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat(9).filter(x => x !== null && x !== undefined && x !== false));
  return el;
}

const toastEl = document.getElementById('toast');
let toastTimer;
export function toast(msg, action, fn) {
  clearTimeout(toastTimer);
  toastEl.replaceChildren(msg, ...(action ? [h('button', { onclick: () => { toastEl.replaceChildren(); fn(); } }, action)] : []));
  toastTimer = setTimeout(() => toastEl.replaceChildren(), action ? 8000 : 3500);
}
export const clearToast = () => toastEl.replaceChildren();

export const newId = () => crypto.randomUUID?.() || Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
export const pct = x => Math.round(x * 100) + '%';
export const shortDate = t => new Date(t).toLocaleDateString('vi-VN', { day: 'numeric', month: 'numeric' });
export function ago(t) {
  const d = Math.round((new Date(store.dayKey(new Date(t)) + 'T12:00') - new Date(store.dayKey() + 'T12:00')) / 864e5);
  return d === 0 ? 'hôm nay' : d === -1 ? 'hôm qua' : d === 1 ? 'ngày mai' : new Date(t).toLocaleDateString('vi-VN');
}
export const langOf = key => (dict.isYue(key) ? 'yue' : undefined);
export const zhLang = lang => (lang === 'yue' ? 'zh-HK' : 'zh');
/** Chữ Hán có thuộc tính lang đúng để trình duyệt chọn font và cách đọc. */
export const zh = (key, tag = 'span', props = {}) => h(tag, { lang: zhLang(langOf(key)), ...props }, dict.textOf(key));

export const hskLabel = () => (S().hsk === 'hsk3' ? 'HSK 3.0' : 'HSK 2.0');
export const hskText = l => (S().hsk === 'hsk3' && l === 7 ? '7–9' : l);
export const levelText = (l, st) => { if (l.lang === 'yue') return 'Tiếng Quảng'; const lv = study.lessonLevel(st.count, S().hsk); return lv ? `${hskLabel()} cấp ${hskText(lv)}` : 'Ngoài HSK'; };

export const dueWords = lang => [...state.words.values()].filter(r => study.isDue(r) && (lang === undefined || (langOf(r.w) || 'cmn') === lang));
export function refreshDue() {
  const n = dueWords().length;
  document.querySelectorAll('.count').forEach(el => { el.textContent = n > 99 ? '99+' : n; el.hidden = !n; });
}
export const applyCustom = () => { dict.setCustom(S().custom, S().split); study.dropTokens(); };
export const applyVoices = () => media.setVoices(S().voices);
export function applyTheme() {
  const t = S().theme, real = t === 'auto' ? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light') : t;
  document.documentElement.dataset.theme = real;
  document.querySelector('meta[name=theme-color]').content = getComputedStyle(document.documentElement).getPropertyValue('--bar').trim();
  try { localStorage.setItem('theme', t); } catch { /* chế độ riêng tư */ }
}
export const saveLesson = l => { study.dropTokens(l); return store.saveLesson(l); };
export const statusKey = w => { const r = state.words.get(w); return !r ? 'new' : r.status === 'learning' ? String(study.stage(r)) : r.status; };

export async function setStatus(w, status, ctx) {
  let fresh = false;
  if (status === 'new') await store.deleteWords([w]);
  else {
    await store.patchWord(w, cur => {
      fresh = !cur;
      const rec = cur ? { ...cur, status } : study.newWord(w, status, ctx);
      if (status === 'learning' && !rec.card) rec.card = study.newWord(w, status).card;
      if (!rec.ctx) rec.ctx = ctx || null;
      return rec;
    });
    if (fresh && status === 'learning') store.bump({ add: 1 });
  }
  refreshDue();
}

const NAMES = { learning: 'Đang học', known: 'Đã thuộc', ignored: 'Bỏ qua', new: 'Xóa khỏi sổ' };
/** Đổi mức thuộc của nhiều từ một lượt. picks: Map từ → ngữ cảnh. Trả về Map các bản cũ để hoàn tác. */
async function setMany(picks, status) {
  const now = new Map(), was = await store.patchWords([...picks.keys()], (w, cur) => {
    if (status === 'new') { now.set(w, null); return false; }
    if (cur?.status === status) return null;
    const rec = cur ? { ...cur, status } : study.newWord(w, status, picks.get(w));
    if (status === 'learning' && !rec.card) rec.card = study.newWord(w, status).card;
    now.set(w, rec);
    return rec;
  });
  const added = status === 'learning' ? [...was.values()].filter(x => !x).length : 0;
  if (added) store.bump({ add: added });
  refreshDue();
  return { was, undo: async () => {
    // Từ nào vừa được đổi tiếp thì giữ nguyên lần đổi sau.
    const back = await store.revertWords(was, now), gone = status === 'learning' ? [...back.keys()].filter(w => !was.get(w)).length : 0;
    if (gone) store.bump({ add: -gone });
    refreshDue();
  } };
}
/**
 * Thanh đổi mức thuộc cho các từ đang chọn, nằm cố định ở cuối màn hình.
 * picks: Map từ → ngữ cảnh; done(): vẽ lại sau khi đổi; note(): chữ thêm cạnh số lượng; extra: các nút riêng của trang.
 */
export function bulkBar(picks, { done, note = () => '', extra = [] }) {
  const count = h('b', { role: 'status' });
  let busy = false;
  const run = async status => {
    const mine = new Map(picks), n = mine.size; // chép riêng: trong lúc ghi có thể chọn thêm hoặc bỏ chọn
    if (status === 'new' && !confirm(`Xóa ${n} từ khỏi sổ? Tiến độ ôn và ghi chú của các từ này cũng bị xóa.`)) return;
    busy = true;
    el.draw();
    try {
      const { was, undo } = await setMany(mine, status);
      mine.forEach((_, w) => picks.delete(w));
      done();
      if (!was.size) toast(status === 'new' ? 'Các từ này chưa có trong sổ.' : `Các từ này đã ở mức "${NAMES[status]}" sẵn rồi.`);
      else toast(status === 'new' ? `Đã xóa ${was.size} từ khỏi sổ.` : `Đã chuyển ${was.size} từ sang "${NAMES[status]}".`, 'Hoàn tác', async () => { await undo(); done(); });
    } catch (e) { console.error(e); toast('Trình duyệt không lưu được. Chưa từ nào bị đổi.'); } finally { busy = false; }
    el.draw();
  };
  const btns = Object.entries(NAMES).map(([k, t]) => h('button', { 'data-to': k, class: k === 'new' ? 'danger' : null, onclick: () => run(k) }, t));
  const el = h('div', { class: 'card bulk', role: 'group', 'aria-label': 'Đổi mức thuộc các từ đã chọn' }, h('div', { class: 'row' }, count, extra), h('div', { class: 'row to' }, btns));
  el.draw = () => { count.textContent = (picks.size ? `Đã chọn ${picks.size} từ` : 'Chưa chọn từ nào') + note(); btns.forEach(b => { b.disabled = busy || !picks.size; }); };
  el.draw();
  return el;
}

/** Đọc cả câu bằng giọng máy. */
export async function say(text, opts = {}) {
  const ok = await media.speak(text, { rate: S().rate, ...opts });
  if (ok === false) toast(`Chưa đọc được: trình duyệt thiếu giọng tiếng ${opts.lang === 'yue' ? 'Quảng' : 'Trung'} hoặc đang mất mạng. Thử Microsoft Edge.`);
  return ok;
}
/** Đọc một từ: ưu tiên bản thu người thật đúng cách đọc p, không có thì dùng giọng máy. */
export async function sayWord(key, p) {
  const lang = langOf(key), word = dict.textOf(key), rs = dict.lookup(key)?.readings || [];
  if (!lang && S().human && rs.length) {
    const r = p ? rs.find(x => samePinyin(dict.pinyin(x.p), dict.pinyin(p))) : rs[0];
    const url = r && (r === rs[0] || [...word].length === 1) && media.clipUrl(word, r.p);
    if (url && await media.playClip(url, S().rate)) return;
  }
  return say(word, { lang });
}
export const sayRec = rec => sayWord(rec.w, rec.ctx?.p);

/** Cách đọc, mỗi âm tiết một ô để tô màu thanh điệu. */
export const reading = p => dict.pinyin(p).split(' ').map((s, i, a) => h('i', { 'data-tone': dict.tones(a[i])[0] || null }, s));

const CONTOUR = { cmn: ['', '55', '35', '214', '51', '33'], yue: ['', '55', '25', '33', '21', '23', '22'] };
/** Đường cao độ của từng âm tiết trên thang 1–5. */
export function contour(p, lang) {
  const NS = 'http://www.w3.org/2000/svg', list = dict.tones(dict.pinyin(p)).filter(Boolean);
  if (!list.length) return null;
  const svg = document.createElementNS(NS, 'svg');
  const set = (el, o) => { for (const k in o) el.setAttribute(k, o[k]); return el; };
  set(svg, { viewBox: `0 0 ${list.length * 30} 30`, width: list.length * 30, height: 30, class: 'contour', role: 'img', 'aria-label': 'Đường thanh điệu: ' + list.join(', ') });
  list.forEach((t, i) => {
    const n = [...CONTOUR[lang || 'cmn'][t] || '33'].map(Number), soft = !lang && t === 5;
    svg.append(set(document.createElementNS(NS, 'polyline'), {
      points: n.map((v, k) => `${i * 30 + (soft ? 12 : 5) + k * (soft ? 5 : 20 / (n.length - 1))},${28 - v * 5}`).join(' '), 'data-tone': t,
    }));
  });
  return svg;
}

/** Tính giờ học: chỉ khi trang đang hiện và có thao tác hoặc âm thanh trong 60 giây gần nhất. */
let last = 0;
for (const e of ['pointerdown', 'keydown', 'scroll', 'touchstart']) addEventListener(e, () => { last = Date.now(); }, { passive: true, capture: true });
export const touch = () => { last = Date.now(); };
setInterval(() => {
  if (media.speaking()) touch();
  if (page.active && document.visibilityState === 'visible' && Date.now() - last < 60000) store.bump({ min: 0.25 });
}, 15000);

const fetchText = async u => { const r = await fetch(u); if (!r.ok) throw new Error(`${u}: ${r.status}`); return r.text(); };
/** Đổi số này khi dựng lại dữ liệu để trình duyệt bỏ bản cũ. */
const DATA = '?v=4', loading = {};
const once = (file, use) => () => loading[file] ||= fetchText(`data/${file}${DATA}`).then(use).catch(e => { delete loading[file]; throw e; });
export const loadMain = once('dict.txt', dict.loadDict);
export const loadEnglish = once('dict-en.txt', dict.loadEnglish);
export const loadHanViet = once('hanviet.txt', dict.loadHanViet);
export const loadClips = once('audio.txt', media.loadClips);
export const loadYue = once('dict-yue.txt', t => { dict.loadYue(t); study.dropTokens(); });

/**
 * Khối chạy AI: nút, dòng trạng thái và nút Dừng. job nhận { signal, status } và trả về câu báo kết quả.
 * Chưa có khóa thì nút dẫn sang Cài đặt. Rời trang là dừng.
 */
let aiOn = null; // mỗi lúc chỉ một việc AI, để không trả tiền cho kết quả sẽ bị bỏ
export function aiRunner(label, job, hint) {
  const note = h('p', { class: 'hint', role: 'status' }, hint || '');
  const box = h('div', { class: 'airun' });
  const idle = () => box.replaceChildren(getKey() ? h('button', { type: 'button', class: 'primary', onclick: start }, label) : h('a', { class: 'btn primary', href: '#/settings/ai' }, 'Bật AI trong Cài đặt'), note);
  async function start() {
    if (aiOn) { note.textContent = 'AI đang làm một việc khác. Đợi xong hoặc bấm Dừng ở việc đó trước.'; return; }
    const ctl = aiOn = new AbortController(), leave = page.cleanup;
    // Gọi từ ngoài (chọn sang đoạn khác): nhả chỗ ngay để đoạn mới chạy được.
    box.stop = () => { ctl.abort(); if (aiOn === ctl) aiOn = null; };
    page.cleanup = () => { box.stop?.(); leave(); };
    box.replaceChildren(h('button', { type: 'button', onclick: () => ctl.abort() }, 'Dừng'), h('span', { class: 'spin', 'aria-hidden': 'true' }), note);
    note.textContent = `${aiName()} đang đọc và suy nghĩ…`;
    try { note.textContent = await job({ signal: ctl.signal, status: t => { note.textContent = t; } }) || ''; }
    catch (e) { console.error(e); note.textContent = `Có lỗi: ${e.message}`; } finally { if (aiOn === ctl) aiOn = null; box.stop = null; }
    idle();
  }
  idle();
  return box;
}

export async function copy(text) {
  try { await navigator.clipboard.writeText(text); toast('Đã chép prompt. Dán vào Claude, ChatGPT hoặc Gemini.'); }
  catch { prompt('Trình duyệt chặn sao chép tự động. Nhấn Ctrl+C để chép:', text); }
}
export function download(name, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  h('a', { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export async function backup() {
  download(`doc-han-${store.dayKey()}.json`, await store.exportData(), 'application/json');
  await store.saveSettings({ lastBackup: Date.now() });
}
export const missing = () => view.replaceChildren(h('div', { class: 'empty' }, h('h1', {}, 'Không tìm thấy bài này'), h('a', { class: 'btn', href: '#/' }, 'Về thư viện')));
/** "個|个[ge4]" -> "个 (gè)" */
export const prettyDef = d => d.replace(/(\p{Script=Han}+)(?:\|(\p{Script=Han}+))?\[([^\]]+)\]/gu, (_, a, b, p) => `${b || a} (${dict.pinyin(p)})`).replace(/\[([a-zü:]+\d)\]/gi, (_, p) => dict.pinyin(p)).replace(/^LT:\s*/, 'Lượng từ: ');

/** Lần mở đầu tiên service worker chưa kịp giữ từ điển; nạp vào kho để lần sau mở được khi mất mạng. */
export async function keepOffline() {
  await navigator.serviceWorker.register('sw.js');
  await navigator.serviceWorker.ready;
  if (!navigator.serviceWorker.controller) await new Promise(ok => navigator.serviceWorker.addEventListener('controllerchange', ok, { once: true }));
  for (const f of ['dict.txt', 'hanviet.txt', 'audio.txt', ...(dict.yueReady() ? ['dict-yue.txt'] : [])]) if (!await caches.match(new URL(`data/${f}${DATA}`, document.baseURI).href)) await fetch(`data/${f}${DATA}`);
}
