// Trạng thái từ, lịch ôn FSRS và tạo câu hỏi. Không phụ thuộc DOM.
import { fsrs, createEmptyCard, Rating } from '../vendor/ts-fsrs.mjs';
import { lookup, segment, shortMeaning, pinyin, keyOf, isYue, textOf } from './dict.js';
import { align, samePinyin } from './analysis.js';
import { units } from './align.js';

const scheduler = fsrs({ enable_short_term: false, enable_fuzz: true });

export const newWord = (w, status, ctx) => ({
  w, status, note: '', meaning: '', ctx: ctx || null, added: Date.now(),
  card: status === 'learning' ? createEmptyCard() : null,
});

const revive = c => ({ ...c, due: new Date(c.due), last_review: c.last_review ? new Date(c.last_review) : undefined });
export const isDue = (rec, now = Date.now()) => rec.status === 'learning' && +new Date(rec.card.due) <= now;

/** Mức 1–4 kiểu Lute, suy ra từ độ bền trí nhớ (ngày) của FSRS. */
export function stage(rec) {
  const s = rec.card?.reps ? rec.card.stability : 0;
  return s < 3 ? 1 : s < 10 ? 2 : s < 30 ? 3 : 4;
}

/**
 * Ghi kết quả lần trả lời đầu tiên trong phiên.
 * Đúng khi chưa đến hạn chỉ là luyện thêm nên không dời lịch; sai thì luôn tính là quên.
 */
export function grade(rec, correct, now = new Date()) {
  if (rec.status !== 'learning') return rec;
  if (correct && !isDue(rec, +now)) return rec;
  const card = scheduler.next(revive(rec.card), now, correct ? Rating.Good : Rating.Again).card;
  return { ...rec, card };
}

export const meaningOf = (w, words) => words.get(w)?.meaning || words.get(w)?.ctx?.m || shortMeaning(w);
/** Cách đọc trong từ điển khớp với ngữ cảnh đã lưu; null nếu AI đọc khác từ điển. */
export function readingOf(rec) {
  const rs = lookup(rec.w)?.readings || [];
  return rec.ctx?.p ? rs.find(r => samePinyin(pinyin(r.p), rec.ctx.p)) || null : rs[0] || null;
}
export const pinyinOf = rec => rec.ctx?.p || (lookup(rec.w) ? pinyin(lookup(rec.w).readings[0].p) : '');

let memo = new WeakMap();
/** Gọi khi bài đổi nội dung; không truyền bài thì xóa hết (đổi cách tách từ, vừa nạp từ điển). */
export const dropTokens = lesson => { if (lesson) memo.delete(lesson); else memo = new WeakMap(); };

export function lessonTokens(lesson) {
  if (!memo.has(lesson)) memo.set(lesson, tokenize(lesson));
  return memo.get(lesson);
}
function tokenize(lesson) {
  const seen = new Set();
  return lesson.sentences.map(s => {
    const list = s.ai?.w, cut = Array.isArray(list) && align(s.text, list);
    const row = cut
      ? cut.map(({ t, k }) => (k < 0 ? { t, w: null } : { t, w: keyOf(t, lesson.lang), k, p: list[k][1], m: list[k][2], q: list[k][3] }))
      : segment(s.text, lesson.lang);
    // Điệp khúc chỉ tính một lần để không làm lệch cấp HSK và từ gợi ý.
    if (lesson.kind === 'song') { row.dup = seen.has(s.text); seen.add(s.text); }
    return row;
  });
}

export function lessonStats(tokens, words) {
  const count = new Map();
  let total = 0, familiar = 0;
  for (const row of tokens) if (!row.dup) for (const { w } of row) if (w) {
    count.set(w, (count.get(w) || 0) + 1);
    total++;
    const st = words.get(w)?.status;
    if (st === 'known' || st === 'ignored') familiar++;
  }
  const by = { new: [], learning: [], known: [], ignored: [] };
  for (const w of count.keys()) by[words.get(w)?.status || 'new'].push(w);
  return { count, total, coverage: total ? familiar / total : 0, by };
}

/** Cấp HSK thấp nhất bao phủ được 90% lượt từ (có trong danh sách HSK) của bài. */
export function lessonLevel(count, field) {
  const hist = Array(10).fill(0);
  let n = 0;
  for (const [w, c] of count) { const l = lookup(w)?.[field]; if (l) { hist[l] += c; n += c; } }
  let acc = 0;
  for (let l = 1; l < 10; l++) { acc += hist[l]; if (n && acc >= n * 0.9) return l; }
  return 0;
}

/** Từ mới đáng học nhất: gần trình độ của bài, rồi lặp lại nhiều, rồi thông dụng. */
export function suggestWords(stats, field = 'hsk3', n = 10) {
  const level = lessonLevel(stats.count, field);
  const gap = w => { const l = lookup(w)[field]; return l ? Math.abs(l - level) : 9; };
  return stats.by.new
    .filter(w => { const e = lookup(w); return e && shortMeaning(w) && !(/^[A-Z]/.test(e.readings[0].p)); })
    .sort((a, b) => gap(a) - gap(b) || stats.count.get(b) - stats.count.get(a) || lookup(b).freq - lookup(a).freq)
    .slice(0, n);
}

export function shuffle(a, rnd = Math.random) {
  a = [...a];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

const FALLBACK_YUE = '鍾意 而家 屋企 朋友 聽日 食飯 開心 點解 返工 公司 醫生 天氣 今日 幫手 知道 多謝 電話 時間 學校 即刻'.split(' ').map(w => 'yue:' + w);
const FALLBACK = '学习 朋友 时间 工作 问题 喜欢 天气 医院 准备 帮助 机会 简单 重要 经常 身体 公司 老师 高兴 开始 知道'.split(' ');

/** Ba lựa chọn sai, ưu tiên từ cùng bài và cùng độ dài, không trùng nội dung hiển thị. */
function distract(w, show, pool, ok = () => true) {
  const used = new Set([show(w)]), out = [];
  const len = x => [...textOf(x)].length;
  const near = shuffle(pool.filter(x => x !== w && isYue(x) === isYue(w)));
  near.sort((a, b) => (len(a) === len(w) ? 0 : 1) - (len(b) === len(w) ? 0 : 1));
  for (const x of [...near, ...shuffle(isYue(w) ? FALLBACK_YUE : FALLBACK)]) {
    const s = x !== w && ok(x) && show(x);
    if (s && !used.has(s)) { used.add(s); out.push(x); }
    if (out.length === 3) break;
  }
  return out;
}

/** Các cách đọc sai chỉ khác thanh điệu. */
export function toneVariants(num) {
  const syl = num.split(' '), all = new Set(), yue = /[¹²³⁴⁵⁶]/.test(num), max = yue ? 6 : 4;
  const put = (s, t) => (yue ? s.replace(/[¹²³⁴⁵⁶]$/, '⁰¹²³⁴⁵⁶'[t]) : s.replace(/\d$/, t));
  syl.forEach((s, i) => { for (let t = 1; t <= max; t++) all.add(pinyin(syl.map((x, k) => (k === i ? put(s, t) : x)).join(' '))); });
  if (syl.length > 1) for (let t = 1; t <= max; t++) all.add(pinyin(syl.map((x, k) => put(x, ((t + k) % max) + 1)).join(' ')));
  all.delete(pinyin(num));
  return [...all];
}

export const KINDS = {
  meaning: 'Chọn nghĩa đúng',
  listenMeaning: 'Nghe và chọn nghĩa',
  listenWord: 'Nghe và chọn từ',
  cloze: 'Điền từ vào câu',
  pinyin: 'Chọn cách đọc đúng',
  order: 'Xếp lại thành câu đúng',
};

/**
 * Tạo một câu hỏi { kind, w, prompt, answer, options, ctx }.
 * options là chuỗi hiển thị; pool là các từ lấy làm đáp án nhiễu.
 */
export function makeQuestion(rec, pool, words, { audio = true, kind } = {}) {
  const w = rec.w, e = lookup(w), word = textOf(w), lang = isYue(w) ? 'yue' : undefined;
  const mean = x => meaningOf(x, words);
  const kinds = [];
  if (mean(w)) { kinds.push('meaning'); if (audio) kinds.push('listenMeaning'); }
  if (audio) kinds.push('listenWord');
  let row = rec.ctx?.text ? segment(rec.ctx.text, lang) : [];
  if (row.length && !row.some(t => t.w === w)) { // AI tách từ khác từ điển
    const text = rec.ctx.text, at = text.indexOf(word);
    if (at >= 0) row = [...segment(text.slice(0, at), lang), { t: word, w }, ...segment(text.slice(at + word.length), lang)];
  }
  if (row.filter(t => t.w).length >= 3 && row.some(t => t.w === w)) kinds.push('cloze', 'cloze');
  // Xếp câu: đủ dài để phải nghĩ, đủ ngắn để không mệt.
  const parts = row.filter(t => t.w).map(t => t.t);
  if (parts.length >= 4 && parts.length <= 10 && new Set(parts).size > 3) kinds.push('order');
  // Bỏ các cách đọc khác cũng đúng của chính từ này; cần ít nhất 2 phương án nhiễu.
  const valid = new Set(e?.readings.map(r => pinyin(r.p)));
  const reading = readingOf(rec);
  const wrong = reading && /[1-5¹²³⁴⁵⁶]/.test(reading.p) ? toneVariants(reading.p).filter(p => !valid.has(p)) : [];
  if (wrong.length >= 2) kinds.push('pinyin');
  if (!kinds.length) return null; // không nghĩa, không câu, không giọng đọc: chưa hỏi được gì
  kind = kinds.includes(kind) ? kind : kinds[Math.floor(Math.random() * kinds.length)];

  let answer, options, prompt = word;
  if (kind === 'order') {
    let mixed = shuffle(parts);
    for (let i = 0; i < 9 && mixed.join() === parts.join(); i++) mixed = shuffle(parts);
    return { kind, w, prompt, answer: parts.join(''), options: mixed, ctx: rec.ctx };
  }
  if (kind === 'pinyin') {
    answer = pinyin(reading.p);
    options = [answer, ...shuffle(wrong).slice(0, 3)];
  } else {
    const byMeaning = kind === 'meaning' || kind === 'listenMeaning';
    // Nghe chọn từ: loại từ có cách đọc trùng với âm sẽ phát, vì nghe không phân biệt được.
    const heard = (reading || e?.readings[0])?.p.toLowerCase();
    const ok = kind === 'listenWord' ? x => !lookup(x)?.readings.some(r => r.p.toLowerCase() === heard) : undefined;
    const show = byMeaning ? mean : textOf;
    answer = show(w);
    options = [answer, ...distract(w, show, pool, ok).map(show)];
    if (kind === 'cloze') prompt = row;
  }
  return { kind, w, prompt, answer, options: shuffle(options), ctx: rec.ctx };
}

/** Ghi mốc thời gian vào câu; câu chưa có mốc thì để trống để đọc bằng giọng máy. */
export function applyMarks(sentences, marks) {
  sentences.forEach((s, i) => {
    const m = marks[i];
    s.start = m ? m.start : null;
    s.end = m ? m.end ?? marks[i + 1]?.start ?? m.start + 5 : null;
    if (m?.t) s.t = m.t; else delete s.t; // mốc từng chữ, chỉ có khi tự khớp
  });
}

/** File nhập vào Anki: từ, cách đọc, Hán Việt, nghĩa, câu, dịch câu, ghi chú. */
export function ankiText(rows) {
  const cell = s => String(s || '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]).replace(/[\t\r\n]+/g, ' ');
  return ['#separator:tab', '#html:true', '#columns:Từ\tCách đọc\tHán Việt\tNghĩa\tCâu\tDịch câu\tGhi chú',
    ...rows.map(({ r, py, hv, m }) => [textOf(r.w), py, hv, m, r.ctx?.text, r.ctx?.vi, r.note].map(cell).join('\t'))].join('\n') + '\n';
}

/** Khóa để nhận ra câu cũ: cùng mốc, cùng chữ. Dấu câu không tính, vì không có mốc riêng. */
const sameLine = s => s.start + ' ' + units(s.text).join(' ');
/**
 * Áp những gì người dùng đã đổi ở trang sửa (f) vào bài x đang có trong kho. Trường nào không có trong f thì giữ của x.
 * Câu không đổi thì giữ phân tích AI, bản dịch nhanh và mốc từng chữ. more: các câu khác có sẵn mốc từng chữ.
 */
export function applyEdit(x, f, more = []) {
  const sameLang = !f.lang || f.lang === (x.lang || 'cmn'), old = x.sentences;
  Object.assign(x, f);
  if (f.sentences) {
    const ai = new Map(old.filter(s => s.ai).map(s => [s.text, s.ai])), tr = new Map(old.filter(s => s.tr).map(s => [s.text, s.tr])), times = new Map([...old, ...more].filter(s => s.t).map(s => [sameLine(s), s.t]));
    x.sentences = f.sentences.map(s => {
      const t = s.start !== null && times.get(sameLine(s));
      return { ...s, ...(ai.has(s.text) && { ai: structuredClone(ai.get(s.text)) }), ...(tr.has(s.text) && { tr: tr.get(s.text) }), ...(t && t.every(v => v < s.end) && { t: [...t] }) };
    });
  }
  if (!sameLang) x.sentences.forEach(s => { delete s.ai; delete s.tr; });
}
