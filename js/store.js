// Lưu mọi thứ trong IndexedDB của trình duyệt; giữ bản sao trong bộ nhớ để đọc đồng bộ.

import { createEmptyCard } from '../vendor/ts-fsrs.mjs';

let db;
const defaults = () => ({
  pinyin: 'all', color: 'status', showVi: false, size: 26, rate: 0.9, vrate: 1, hsk: 'hsk3', custom: {}, split: [], seeded: false,
  theme: 'dark', look: 1, human: true, karaoke: true, voices: {}, goal: 10, sort: 'opened', order: [], lastBackup: 0,
});
export const state = {
  lessons: new Map(), // id -> bài (không gồm bài trong thùng rác)
  trash: new Map(),   // id -> bài có thêm trường deleted
  words: new Map(),   // khóa từ -> { w, status, note, meaning, card, ctx, added }
  log: {},            // 'YYYY-MM-DD' -> { min, ok, no, add, read: [id bài] }
  settings: defaults(),
};
const KEEP_TRASH = 30 * 864e5;

const wrap = r => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });

/** Bù các trường thiếu trong dữ liệu cũ hoặc bản sao lưu sửa tay, để phần còn lại không phải kiểm tra. */
export function tidy(lessons, words, log) {
  for (const l of lessons) {
    l.title ||= '(không tên)'; l.page ??= 0; l.created ??= 0; l.tags ||= []; l.youtube ||= '';
    for (const s of l.sentences) { s.start ??= null; s.end ??= null; s.speaker ||= ''; s.vi ||= ''; }
  }
  for (const w of words) if (w.status === 'learning' && !w.card) w.card = createEmptyCard();
  for (const k of Object.keys(log)) log[k] = { min: 0, ok: 0, no: 0, add: 0, ...log[k], read: Array.isArray(log[k]?.read) ? log[k].read : [] };
}

/** Tách bài còn dùng và bài trong thùng rác; trả về id các bài đã quá 30 ngày. */
function sortLessons(ls, now = Date.now()) {
  state.lessons = new Map(ls.filter(l => !l.deleted).map(l => [l.id, l]));
  state.trash = new Map(ls.filter(l => l.deleted && now - l.deleted < KEEP_TRASH).map(l => [l.id, l]));
  return ls.filter(l => l.deleted && now - l.deleted >= KEEP_TRASH).map(l => l.id);
}

export async function open() {
  const req = indexedDB.open('doc-han', 1);
  req.onupgradeneeded = () => {
    req.result.createObjectStore('lessons', { keyPath: 'id' });
    req.result.createObjectStore('words', { keyPath: 'w' });
    req.result.createObjectStore('meta');
  };
  db = await wrap(req);
  const tx = db.transaction(['lessons', 'words', 'meta']);
  const [ls, ws, st, log] = await Promise.all([
    wrap(tx.objectStore('lessons').getAll()), wrap(tx.objectStore('words').getAll()), wrap(tx.objectStore('meta').get('settings')), wrap(tx.objectStore('meta').get('log')),
  ]);
  state.log = log || {};
  tidy(ls, ws, state.log);
  const old = sortLessons(ls);
  if (old.length) write(['lessons'], s => old.forEach(id => s.delete(id)));
  ws.forEach(w => state.words.set(w.w, w));
  // Bản có giao diện tối mới: ai chưa từng chọn nền thì chuyển sang tối một lần.
  if (st && !st.look) st.theme = st.theme === 'auto' || !st.theme ? 'dark' : st.theme;
  Object.assign(state.settings, st);
  navigator.storage?.persist?.(); // xin trình duyệt đừng tự dọn dữ liệu
}

function write(stores, fn) {
  return new Promise((ok, no) => {
    const tx = db.transaction(stores, 'readwrite');
    tx.oncomplete = ok;
    tx.onerror = tx.onabort = () => no(tx.error);
    fn(...stores.map(s => tx.objectStore(s)));
  });
}

/** Kho nhận rồi mới đưa vào bộ nhớ: hết chỗ trống thì không hiện bài ảo. */
export async function saveLesson(l) { await write(['lessons'], s => s.put(l)); state.lessons.set(l.id, l); }
/** Dấu vân tay phần nội dung của bài, để biết tab khác đã sửa hay chưa. Không tính trang đang đọc và phân tích AI. */
export const signature = l => JSON.stringify([l.lang || 'cmn', l.youtube || '', l.kind || 'text', l.sentences.map(s => [s.text, s.speaker || '', s.start ?? null, s.end ?? null])]);
/**
 * Sửa bài ngay trên bản đang có trong kho, để không ghi đè thứ tab khác vừa lưu.
 * fn(bài) sửa tại chỗ, trả false thì không ghi. Kết quả: cur = bản trong kho (null nếu bài đã bị xóa), hit = có ghi hay không.
 */
export async function patchLesson(id, fn) {
  let cur = null, hit = false;
  await write(['lessons'], s => {
    s.get(id).onsuccess = e => {
      const x = e.target.result;
      if (!x || x.deleted) return;
      tidy([x], [], {});
      cur = x;
      hit = fn(x) !== false;
      if (hit) s.put(x);
    };
  });
  return { cur, hit };
}
/** Bản mới nhất trong kho, null nếu bài đã bị xóa. */
export const fresh = async id => (await patchLesson(id, () => false)).cur;
/** Ghi riêng các phân tích vừa nhận (got: câu -> phân tích). saved = số câu còn khớp với bài trong kho. */
export async function saveAi(l, got) {
  let saved = 0;
  const fill = x => {
    if ((x.lang || 'cmn') !== (l.lang || 'cmn')) return false; // đã đổi ngôn ngữ thì phân tích không còn đúng
    const hits = x.sentences.filter(s => got.has(s.text));
    hits.forEach(s => { s.ai ||= structuredClone(got.get(s.text)); });
    saved = new Set(hits.map(s => s.text)).size;
  };
  const { cur } = await patchLesson(l.id, fill);
  // Trang sửa bài trong cùng tab có thể đã thay bằng đối tượng mới.
  const live = state.lessons.get(l.id), n = saved;
  if (cur && live && live !== l) fill(live);
  return { cur, saved: n };
}
/**
 * Sửa một từ trên bản đang có trong kho. fn(bản cũ hoặc null) trả về bản mới, hoặc null để bỏ qua.
 * Bộ nhớ chỉ đổi khi kho đã nhận, theo đúng thứ tự giao dịch, nên bấm nhanh liên tiếp không làm hai bên lệch nhau.
 */
export async function patchWord(w, fn) {
  let rec = null;
  await write(['words'], s => {
    s.get(w).onsuccess = e => {
      const cur = e.target.result || null;
      if (cur) tidy([], [cur], {});
      rec = fn(cur);
      if (rec) s.put(rec);
      const live = rec || cur;
      if (live) state.words.set(w, live); else state.words.delete(w);
    };
  });
  return rec;
}
/** Như patchWord nhưng cho nhiều từ trong một lần ghi: được cả hoặc không gì cả. fn(từ, bản cũ hoặc null) trả về bản mới, false để xóa, null để bỏ qua. Trả về Map từ → bản cũ của những từ đã đổi. */
export async function patchWords(keys, fn) {
  const was = new Map(), now = new Map(), seen = new Map();
  await write(['words'], s => keys.forEach(w => {
    s.get(w).onsuccess = e => {
      const cur = e.target.result || null;
      if (cur) tidy([], [cur], {});
      const rec = fn(w, cur);
      if (rec === null || (!rec && !cur)) { seen.set(w, cur); return; }
      was.set(w, cur); now.set(w, rec);
      if (rec) s.put(rec); else s.delete(w);
    };
  }));
  // Từ bị bỏ qua cũng lấy theo kho, vì tab khác có thể vừa đổi.
  for (const m of [seen, now]) m.forEach((rec, w) => { if (rec) state.words.set(w, rec); else state.words.delete(w); });
  return was;
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
/** Thêm từ mới, bỏ qua từ đã có trong kho (tab khác vừa thêm). undo chỉ xóa những từ thêm ở lần này và chưa bị đổi. */
export async function addWords(list) {
  const recs = new Map(list.map(r => [r.w, r]));
  const added = [...(await patchWords([...recs.keys()], (w, cur) => (cur ? null : recs.get(w)))).keys()];
  return { added, undo: () => patchWords(added, (w, cur) => (cur && same(cur, recs.get(w)) ? false : null)) };
}
/** Hoàn tác một lần đổi nhiều từ (was, now: Map từ → bản trước, bản sau). Từ vừa ôn hoặc vừa ghi chú thêm thì chỉ trả lại mức thuộc, giữ phần mới. Trả về các từ đã trả lại. */
export const revertWords = (was, now) => patchWords([...was.keys()], (w, cur) => {
  const old = was.get(w), mine = now.get(w);
  if (same(cur, mine || null)) return old || false;
  if (!cur || !old || !mine || cur.status !== mine.status) return null;
  return { ...cur, status: old.status, card: cur.card || old.card };
});
/** Bổ sung nghĩa cho ngữ cảnh của từ, chỉ khi từ vẫn gắn với đúng câu đó. */
export const saveCtx = list => Promise.all(list.map(({ w, ctx }) => patchWord(w, cur => (cur?.ctx?.lesson === ctx.lesson && cur.ctx.text === ctx.text ? { ...cur, ctx } : null))));

/** Chuyển vào thùng rác, tự xóa hẳn sau 30 ngày. */
export async function trashLesson(id) {
  const deleted = Date.now(), old = state.lessons.get(id);
  state.lessons.delete(id);
  if (old) state.trash.set(id, { ...old, deleted });
  const { cur } = await patchLesson(id, x => { x.deleted = deleted; });
  if (cur) state.trash.set(id, cur);
}
export function restoreLesson(id) {
  const { deleted, ...l } = state.trash.get(id);
  return saveLesson(l).then(() => { state.trash.delete(id); });
}
export function purgeLesson(id) { state.trash.delete(id); return write(['lessons'], s => s.delete(id)); }

export function deleteWords(keys) {
  return write(['words'], s => keys.forEach(k => { s.delete(k).onsuccess = () => state.words.delete(k); }));
}
export function saveSettings(patch) {
  Object.assign(state.settings, patch);
  // Chỉ ghi phần vừa đổi lên bản trong kho, để không đè cài đặt tab khác vừa lưu.
  return write(['meta'], s => { s.get('settings').onsuccess = e => { const old = e.target.result; s.put({ ...(old?.look ? old : state.settings), ...patch }, 'settings'); }; });
}

/** Ngày theo giờ địa phương, để học lúc 0–7 giờ sáng ở Việt Nam không bị ghi vào hôm qua. */
export const dayKey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
/** Cộng vào nhật ký hôm nay: bump({ ok: 1 }), bump({ read: id }). */
export function bump(add) {
  const day = dayKey(), put = log => {
    const d = log[day] ||= { min: 0, ok: 0, no: 0, add: 0, read: [] };
    for (const [k, v] of Object.entries(add)) {
      if (k !== 'read') d[k] = Math.max(0, (d[k] || 0) + v);
      else if (!d.read.includes(v)) d.read.push(v);
    }
    return log;
  };
  put(state.log); // hiện ngay, rồi cộng vào bản trong kho vì tab khác cũng ghi nhật ký
  return write(['meta'], s => {
    s.get('log').onsuccess = e => { const log = e.target.result || {}; tidy([], [], log); s.put(put(log), 'log'); state.log = log; };
  });
}

const pack = (lessons, words, settings, log) => JSON.stringify({ app: 'doc-han', version: 1, exported: new Date().toISOString(), lessons, words, settings, log });
/** Đọc thẳng từ kho, để có cả những gì vừa học ở tab khác. */
export async function exportData() {
  if (!db) return pack([...state.lessons.values(), ...state.trash.values()], [...state.words.values()], state.settings, state.log);
  const tx = db.transaction(['lessons', 'words', 'meta']), meta = tx.objectStore('meta');
  const [lessons, words, settings, log] = await Promise.all([wrap(tx.objectStore('lessons').getAll()), wrap(tx.objectStore('words').getAll()), wrap(meta.get('settings')), wrap(meta.get('log'))]);
  return pack(lessons, words, { ...state.settings, ...settings }, log || {});
}

const validLesson = l => typeof l?.id === 'string' && Array.isArray(l.sentences) && l.sentences.length > 0 && l.sentences.every(s => typeof s?.text === 'string');
/** Các bài trong file sao lưu, hoặc file chỉ có bài (app: 'doc-han-bai'). Bỏ bài trong thùng rác; mỗi bài nhận id mới nên không đè bài đang có. */
export function readLessons(json, makeId) {
  const d = JSON.parse(json);
  if (!['doc-han', 'doc-han-bai'].includes(d?.app) || !Array.isArray(d.lessons) || !d.lessons.every(validLesson)) throw new Error('File này không phải file bài của Đọc Hán.');
  const now = Date.now(), str = x => (typeof x === 'string' ? x : ''), list = d.lessons.filter(l => !l.deleted).map((l, i) => ({
    id: makeId(), created: now - i, page: 0, title: str(l.title), youtube: str(l.youtube), tags: Array.isArray(l.tags) ? l.tags.filter(t => typeof t === 'string') : [],
    kind: l.kind === 'song' ? 'song' : 'text', lang: l.lang === 'yue' ? 'yue' : 'cmn', ...(Number.isFinite(l.shift) && { shift: l.shift }), ...(l.source && typeof l.source === 'object' && { source: l.source }),
    sentences: l.sentences.map(s => ({ ...s, speaker: str(s.speaker), vi: str(s.vi) })),
  }));
  tidy(list, [], {});
  return list;
}
/** Thêm nhiều bài trong một lần ghi, không động tới bài, từ vựng và tiến độ đang có. */
export async function addLessons(list) {
  await write(['lessons'], s => list.forEach(l => s.put(l)));
  list.forEach(l => state.lessons.set(l.id, l));
}

/** Thay toàn bộ dữ liệu hiện tại bằng bản sao lưu. Kiểm tra trước, ghi trong một giao dịch. */
export async function importData(json) {
  const d = JSON.parse(json);
  if (d?.app === 'doc-han-bai') throw new Error('File này chỉ có bài, không phải bản sao lưu. Hãy dùng mục "Thêm bài từ file".');
  const ok = d?.app === 'doc-han' && Array.isArray(d.lessons) && Array.isArray(d.words) && d.lessons.every(validLesson)
    && d.words.every(w => typeof w.w === 'string' && ['learning', 'known', 'ignored'].includes(w.status));
  if (!ok) throw new Error('File này không phải bản sao lưu hợp lệ của Đọc Hán.');
  const settings = { ...defaults(), ...d.settings };
  const log = d.log && typeof d.log === 'object' && !Array.isArray(d.log) ? d.log : {};
  tidy(d.lessons, d.words, log);
  await write(['lessons', 'words', 'meta'], (l, w, m) => {
    l.clear(); w.clear();
    d.lessons.forEach(x => l.put(x));
    d.words.forEach(x => w.put(x));
    m.put(settings, 'settings');
    m.put(log, 'log');
  });
  sortLessons(d.lessons);
  state.words = new Map(d.words.map(w => [w.w, w]));
  Object.assign(state, { settings, log });
}
