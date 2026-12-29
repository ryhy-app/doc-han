// Phân tích câu bằng AI theo kiểu chép prompt / dán kết quả. Không phụ thuộc DOM.
// Kết quả lưu ở sentence.ai = { w: [[từ, pinyin, nghĩa, nghi ngờ?]], vi, g, n }
import { lookup, pinyin, jyutping, keyOf } from './dict.js';
import { hasHan } from './importer.js';

export const BATCH = 25;

/** Các câu khác nhau chưa được phân tích (điệp khúc chỉ gửi một lần). skip: các câu tạm bỏ qua. */
export function pending(lesson, skip = []) {
  const seen = new Set(skip);
  return lesson.sentences.filter(s => !s.ai && !seen.has(s.text) && seen.add(s.text));
}
export const uniqueCount = lesson => new Set(lesson.sentences.map(s => s.text)).size;
/** Bản dịch của câu: người dùng ghi, rồi phân tích AI, rồi bản dịch nhanh (tr). */
export const viOf = s => s.vi || s.ai?.vi || s.tr || '';

/** Prompt dịch vài đoạn đang chọn. parts: [{ i: số câu trong bài, text, full: có phải trọn câu }]. */
export function translatePrompt(lesson, parts) {
  const all = lesson.sentences, song = lesson.kind === 'song';
  const context = all.length > 150 ? all.slice(Math.max(0, parts[0].i - 8), parts.at(-1).i + 9) : all;
  return `Bạn là dịch giả tiếng ${lesson.lang === 'yue' ? 'Quảng Đông (Hồng Kông)' : 'Trung'} sang tiếng Việt. Hãy dịch các đoạn được đánh số bên dưới, dựa vào ngữ cảnh của ${song ? 'cả bài hát' : 'cả bài'}.
- Dịch tự nhiên nhưng sát nghĩa, để người học đối chiếu được với chữ Hán.
- Đoạn chỉ là một phần của câu thì chỉ dịch đúng phần đó.
- Mỗi đoạn trả về đúng một dòng theo mẫu "1. bản dịch". Không giải thích, không thêm gì khác.

NGỮ CẢNH (${lesson.title}):
${context.map(s => (s.speaker ? s.speaker + ': ' : '') + s.text).join('\n')}

ĐOẠN CẦN DỊCH:
${parts.map((p, k) => `${k + 1}. ${p.text}${p.full ? '' : ` (một phần của câu: ${all[p.i].text})`}`).join('\n')}`;
}
/** Đọc kết quả dịch: Map số thứ tự (từ 0) → bản dịch. partial: bị cắt giữa chừng thì bỏ dòng cuối chưa trọn. */
export function readTranslation(text, count, partial) {
  const rows = text.split(/\r?\n/), out = new Map();
  if (partial) rows.pop();
  for (const r of rows) {
    const m = r.replace(/\*\*/g, '').match(/^\s*(\d+)\s*[.):]\s*(\S.*)$/), k = m && m[1] - 1;
    if (m && k >= 0 && k < count && !out.has(k)) out.set(k, m[2].trim());
  }
  const only = rows.map(r => r.trim()).filter(Boolean);
  if (count === 1 && !out.size && only.length === 1) out.set(0, only[0]);
  return out;
}

export function buildPrompt(lesson, skip) {
  const batch = pending(lesson, skip).slice(0, BATCH), all = lesson.sentences;
  let context = all;
  if (all.length > 150) context = all.slice(Math.max(0, all.indexOf(batch[0]) - 8), all.indexOf(batch.at(-1)) + 9);
  const song = lesson.kind === 'song', yue = lesson.lang === 'yue';
  const example = yue
    ? '{"i":1,"w":[["我","ngo5","tôi"],["要","jiu3","phải"],["走","zau2","đi"],["喇","laa3","rồi"]],"vi":"Tôi phải đi rồi.","g":"喇: trợ từ cuối câu báo tình hình đã đổi, gần giống 了.","n":""}'
    : '{"i":1,"w":[["我","wǒ","tôi"],["得","děi","phải"],["走","zǒu","đi"],["了","le","rồi"]],"vi":"Tôi phải đi rồi.","g":"得 (děi) + động từ: phải làm gì.","n":""}';
  return `Bạn là giáo viên tiếng ${yue ? 'Quảng Đông (Hồng Kông)' : 'Trung'} cho người Việt. Hãy phân tích các câu được đánh số bên dưới, dựa vào ngữ cảnh của ${song ? 'cả bài hát' : 'cả bài'}.
${song ? 'Đây là lời bài hát: một câu có thể ngắt thành nhiều dòng và thường dùng ẩn dụ. Hiểu trọn ý rồi mới giải thích từng dòng.\n' : ''}
Với mỗi câu, trả về đúng MỘT dòng JSON:
${example}

- i: số thứ tự câu.
- w: tách câu thành từ, theo đúng thứ tự và GIỮ NGUYÊN từng chữ của câu gốc (không sửa chữ, không đổi phồn/giản, không bỏ chữ). Bỏ dấu câu. Mỗi từ gồm: chữ, ${yue ? 'Jyutping kèm số thanh 1–6 đúng ngữ cảnh, ghi theo âm thật khi nói (mỗi âm tiết cách nhau một dấu cách)' : 'pinyin có dấu thanh đúng ngữ cảnh (mỗi âm tiết cách nhau một dấu cách, không ghi biến điệu)'}, nghĩa tiếng Việt ngắn gọn đúng trong câu này.
- Từ ghép, thành ngữ, tên riêng để nguyên thành một từ.
- vi: bản dịch tiếng Việt tự nhiên.
- g: ${yue ? 'điểm ngữ pháp hoặc từ khẩu ngữ Quảng khác tiếng Phổ thông (ghi từ Phổ thông tương ứng)' : 'điểm ngữ pháp đáng học'}, tối đa 2 câu. Không có thì "".
- n: ${song ? 'ẩn dụ, hàm ý' : 'thành ngữ, hàm ý, sắc thái'} hoặc văn hóa cần biết. Không có, hoặc không chắc, thì "".
- Trong chuỗi, không dùng dấu ngoặc kép thẳng.
Chỉ trả về các dòng JSON.

NGỮ CẢNH (${lesson.title}):
${context.map(s => (s.speaker ? s.speaker + ': ' : '') + s.text).join('\n')}

CÂU CẦN PHÂN TÍCH:
${batch.map((s, k) => `${k + 1}. ${s.text}`).join('\n')}`;
}

/** Lấy mọi object JSON hoàn chỉnh trong văn bản, kể cả khi AI bọc ``` hoặc bị cắt giữa chừng. */
export function extractObjects(text) {
  const out = [];
  const add = v => {
    if (Array.isArray(v)) v.forEach(add);
    else if (v && typeof v === 'object') Array.isArray(v.w) ? out.push(v) : Object.values(v).forEach(add);
  };
  for (let i = text.indexOf('{'); i >= 0; i = text.indexOf('{', i)) {
    let depth = 0, str = false, end = -1;
    for (let j = i; j < text.length; j++) {
      const c = text[j];
      if (str) {
        if (c === '\\') j++;
        else if (c === '"') str = false;
      } else if (c === '"') str = true;
      else if (c === '{') depth++;
      else if (c === '}' && !--depth) { end = j + 1; break; }
    }
    let v;
    if (end > 0) try { v = JSON.parse(text.slice(i, end)); } catch { /* thử từ dấu { kế tiếp */ }
    if (v) { add(v); i = end; } else i++;
  }
  return out;
}

const bare = s => s.normalize('NFD').replace(/[\u0300\u0301\u0304\u030c]/g, '').normalize('NFC');
const norm = s => s.normalize('NFC').toLowerCase().replace(/[\s'’\-]/g, '');
export const samePinyin = (a, b) => norm(a) === norm(b);

/** Pinyin AI đưa ra có phải một cách đọc từ điển công nhận không. */
export function pinyinOk(word, py, lang) {
  if (lang === 'yue') return jyutpingOk(word, py);
  const e = lookup(word);
  if (e?.readings.some(r => !e.custom && samePinyin(pinyin(r.p), py))) return true;
  const chars = [...word], syl = py.trim().toLowerCase().normalize('NFC').split(/[\s'’\-]+/);
  if (chars.length !== syl.length) {
    // Viết liền hoặc nhi hóa (玩儿 wánr): thanh phải khớp, chỉ cho phép thiếu dấu ở âm tiết thanh nhẹ.
    const erhua = p => norm(p).replace(/(.)er$/, '$1r');
    return !!e?.readings.some(r => (/[儿兒]$/.test(word) && erhua(pinyin(r.p)) === erhua(py)));
  }
  return chars.every((c, i) => {
    const rs = (lookup(c)?.readings || []).map(r => norm(pinyin(r.p)));
    if (rs.includes(syl[i])) return true;
    // Thanh nhẹ trong từ ghép và biến điệu của 一, 不 vẫn là cách đọc đúng.
    const loose = (chars.length > 1 && syl[i] === bare(syl[i])) || c === '一' || c === '不';
    return loose && rs.some(r => bare(r) === bare(syl[i]));
  });
}

/** Tiếng Quảng hay đổi sang thanh 2 hoặc 1 khi nói (biến âm), nên không coi đó là lỗi. */
function jyutpingOk(word, py) {
  const p = jyutping(py.trim().toLowerCase()), key = w => lookup(keyOf(w, 'yue'));
  if (key(word)?.readings.some(r => samePinyin(r.p, p))) return true;
  const chars = [...word], syl = p.split(/\s+/), base = s => s.slice(0, -1);
  return chars.length === syl.length && chars.every((c, i) => (key(c)?.readings || []).some(r => r.p === syl[i] || (/[¹²]$/.test(syl[i]) && base(r.p) === base(syl[i]))));
}

/** Ghép danh sách từ vào câu gốc: [{ t, k }], k = -1 là dấu câu. Trả null nếu lệch dù chỉ một chữ Hán. */
export function align(text, list) {
  const out = [];
  let pos = 0, punc = '';
  const flush = () => { if (punc) out.push({ t: punc, k: -1 }); punc = ''; };
  for (const [k, item] of list.entries()) {
    const t = String(item?.[0] ?? '').trim();
    if (!hasHan(t)) continue;
    while (pos < text.length && !text.startsWith(t, pos)) {
      const c = String.fromCodePoint(text.codePointAt(pos));
      if (hasHan(c)) return null;
      punc += c;
      pos += c.length;
    }
    if (pos >= text.length) return null;
    flush();
    out.push({ t, k });
    pos += t.length;
  }
  punc = text.slice(pos);
  if (hasHan(punc)) return null;
  flush();
  return out;
}

const str = x => (typeof x === 'string' ? x.trim() : '');

/**
 * Áp kết quả vào bài. Chỉ nhận câu khớp nguyên văn, nên dán nhầm bài khác sẽ không ghi gì.
 * Trả về { ok, bad, doubt }.
 */
export function applyResult(lesson, text, skip) {
  const batch = pending(lesson, skip).slice(0, BATCH);
  const done = new Map();
  let bad = 0, doubt = 0;
  for (const o of extractObjects(text)) {
    const list = o.w.filter(x => Array.isArray(x) && hasHan(str(x[0])));
    // Ưu tiên đúng số thứ tự, rồi mới dò câu khác phòng khi AI đánh số lệch.
    const s = [batch[+o.i - 1], ...batch].find(b => b && !done.has(b.text) && list.length && align(b.text, list));
    if (!s) { bad++; continue; }
    const w = list.map(x => {
      const t = str(x[0]), p = lesson.lang === 'yue' ? jyutping(str(x[1])) : str(x[1]), q = p && !pinyinOk(t, p, lesson.lang) ? 1 : 0;
      doubt += q;
      return [t, p, str(x[2]), q];
    });
    done.set(s.text, { w, vi: str(o.vi), g: str(o.g), n: str(o.n) });
  }
  for (const s of lesson.sentences) if (done.has(s.text)) s.ai = structuredClone(done.get(s.text));
  return { ok: done.size, bad, doubt };
}
