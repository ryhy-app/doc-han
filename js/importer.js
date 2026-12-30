// Biến văn bản người dùng dán vào thành danh sách câu.
// Mỗi câu: { text, vi, speaker, start, end } (start/end tính bằng giây, null nếu không có).

const HAN = /\p{Script=Han}/u;
const CLOCK = String.raw`(?:(\d{1,2}):)?(\d{1,3}):(\d{2})(?:[.,](\d{1,3}))?`;
export const TIME_LINE = new RegExp(String.raw`^[\[(]?${CLOCK}[\])]?\s*(.*)$`);
/** Câu chưa có mốc nằm trong bài đã có mốc. */
export const UNTIMED = /^\[--:--\]\s*(.*)$/;
export const CUE = new RegExp(String.raw`${CLOCK}\s*-->\s*${CLOCK}`);
// YouTube chèn nhãn đọc màn hình như "1 minute, 5 seconds" / "1 phút, 5 giây".
const YT_LABEL = /^(?:\d+\s*(?:hours?|minutes?|seconds?|giờ|phút|giây)[,\s]*)+/i;

export const hasHan = s => HAN.test(s);

function secs(h, m, s, ms) {
  return (+h || 0) * 3600 + +m * 60 + +s + (ms ? +ms.padEnd(3, '0') / 1000 : 0);
}

export const stripTags = s => s.replace(/<v\s+([^>]+)>/gi, '$1: ').replace(/<[^>]*>/g, '').trim();

/** "中文 | tiếng Việt" -> [中文, tiếng Việt] */
export function splitVi(s) {
  const i = s.search(/[|｜]/);
  return i < 0 ? [s.trim(), ''] : [s.slice(0, i).trim(), s.slice(i + 1).trim()];
}

function splitSentences(s) {
  return (s.match(/[^。！？!?…]+(?:[。！？!?…]+[”"』」’）)]*)?|[。！？!?…]+/g) || []).map(x => x.trim()).filter(Boolean);
}

const LABEL = /^([\p{L}\p{N}][\p{L}\p{N} ·]{0,11})\s*[:：]\s*(?=\S)/u;

/** Lời dẫn truyện như 我说：“…” hay 他问妈妈：“…”, không phải tên người nói. */
const NARRATION = /^[^:：]*[说問问説說道答喊叫写寫想][^:：]*[:：]\s*[“"「『]/u;

/** Chỉ coi "X:" là người nói khi nhãn là chữ cái đơn, tên đã biết (names), hoặc phần lớn các dòng đều có nhãn. */
function takeSpeakers(rows, names) {
  const labels = rows.map(r => { const l = r.text.match(LABEL)?.[1].trim(); return l && !names.includes(l) && NARRATION.test(r.text) ? undefined : l; });
  const n = labels.filter(Boolean).length;
  const dialogue = n >= 2 && n / rows.length >= 0.5;
  rows.forEach((r, i) => {
    const l = labels[i];
    if (l && (dialogue || /^[A-Z]$/i.test(l) || names.includes(l))) {
      r.speaker = l;
      r.text = r.text.replace(LABEL, '');
    }
  });
}

/** Dòng pinyin trong phụ đề không phải bản dịch. Các dấu này tiếng Việt và tiếng Anh không dùng. */
const PINYIN = /[āēīōūǖǎěǐǒǔǚǘǜ]/i;
export function parseCues(lines) {
  const rows = [];
  let cur = null;
  for (const raw of lines) {
    const m = raw.match(CUE);
    if (m) {
      cur = { start: secs(...m.slice(1, 5)), end: secs(...m.slice(5, 9)), parts: [] };
      rows.push(cur);
    } else if (!raw.trim()) cur = null;
    else if (cur) cur.parts.push(stripTags(raw));
  }
  return rows.map(r => {
    // Phụ đề song ngữ: dòng có chữ Hán là câu, dòng còn lại là bản dịch.
    const zh = r.parts.filter(hasHan), other = r.parts.filter(p => p && !hasHan(p) && !PINYIN.test(p));
    const [text, vi] = splitVi(zh.join(' '));
    return { start: r.start, end: r.end, text, vi: vi || other.join(' ') };
  });
}

export function parseClock(lines) {
  const rows = [];
  let cur = null, para = 0; // para: khổ, ngăn bằng dòng trống
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) { if (rows.at(-1)?.para === para) para++; continue; }
    const m = line.match(TIME_LINE), u = line.match(UNTIMED);
    let rest = line;
    if (u) {
      cur = { start: null, end: null, para, parts: [] };
      rows.push(cur);
      rest = u[1];
    } else if (m) {
      cur = { start: secs(...m.slice(1, 5)), end: null, para, parts: [] };
      rows.push(cur);
      rest = m[5];
    }
    if (!cur) continue; // tiêu đề phía trên mốc thời gian đầu tiên
    rest = rest.replace(YT_LABEL, '').trim();
    if (rest) cur.parts.push(rest);
  }
  return rows.map(r => {
    const [text, vi] = splitVi(r.parts.join(' '));
    return { start: r.start, end: r.end, para: r.para, text, vi };
  });
}

const STAMP = /\[\d{1,3}:\d{2}(?:[.:]\d{1,3})?\]/g;
const STAMPS = /^((?:\[\d{1,3}:\d{2}(?:[.:]\d{1,3})?\]\s*)+)(.*)$/;
const META = /^\[([a-z#]+)\s*:(.*)\]$/i;
export const isStamped = l => STAMPS.test(l);
/** Tách các dòng [ti:…], [offset:…] của LRC ra khỏi nội dung. */
export function takeMeta(lines) {
  const meta = {};
  return { meta, lines: lines.filter(l => { const m = l.match(META); if (m) meta[m[1].toLowerCase()] = m[2].trim(); return !m; }) };
}
/** [00:10.00][01:20.00]lời: một dòng dùng cho nhiều thời điểm. lrc: [mm:ss:xx] là phút:giây:phần trăm, đổi thành [mm:ss.xx] để không bị hiểu là giờ:phút:giây. */
export const spreadStamps = (lines, lrc) => lines.flatMap(l => {
  const m = l.match(STAMPS);
  return m ? m[1].match(STAMP).map(s => (lrc ? s.replace(/^\[(\d+):(\d+):(\d+)\]$/, '[$1:$2.$3]') : s) + stripTags(m[2])) : [l];
});

/** names: tên người nói đã biết (khi sửa bài đã lưu). */
export function parseText(input, names = []) {
  const lines = input.replace(/^\ufeff/, '').replace(/\r\n?/g, '\n').split('\n');
  const nonEmpty = lines.filter(l => l.trim());
  const cues = lines.some(l => CUE.test(l));
  let rows;
  if (cues) rows = parseCues(lines);
  else if (nonEmpty.length && nonEmpty.filter(l => TIME_LINE.test(l.trim()) || UNTIMED.test(l.trim())).length >= Math.max(nonEmpty.length === 1 && /^\s*\[/.test(nonEmpty[0]) ? 1 : 2, nonEmpty.length * 0.25)) rows = parseClock(lines);
  else rows = nonEmpty.map(l => { const [text, vi] = splitVi(l); return { text, vi, start: null, end: null }; });

  // Dòng chỉ có mốc đánh dấu lúc câu trước kết thúc, nên tính trước khi bỏ dòng trống.
  rows.forEach((r, i) => { if (r.start !== null && r.end === null && rows[i + 1] && !rows[i + 1].text) r.end = rows[i + 1].start; });
  rows = rows.filter(r => hasHan(r.text));
  // Phụ đề tự động (SRT/VTT) của YouTube hay lặp lại nguyên dòng trước, nối liền nhau. Chỗ khác thì câu lặp là lời nói thật.
  if (cues) rows = rows.filter((r, i) => !(i && rows[i - 1].text === r.text && r.start - rows[i - 1].end < 0.1));
  takeSpeakers(rows, names);
  rows.forEach((r, i) => {
    if (r.start !== null && r.end === null) r.end = rows[i + 1]?.start ?? r.start + 5;
  });

  const out = [];
  rows.forEach((r, para) => {
    const base = { speaker: r.speaker || '', start: r.start, end: r.end, para };
    // Có bản dịch hoặc mốc thời gian đi kèm thì giữ nguyên dòng để không lệch cặp.
    const parts = r.vi || r.start !== null ? [r.text] : splitSentences(r.text);
    for (const text of parts) if (hasHan(text)) out.push({ ...base, text, vi: r.vi || '' });
  });
  return out;
}

export function youtubeId(url) {
  const s = (url || '').trim();
  if (/^[\w-]{11}$/.test(s)) return s;
  return s.match(/(?:youtu\.be\/|youtube(?:-nocookie)?\.com\/(?:watch\?(?:[^#]*&)?v=|embed\/|shorts\/|live\/))([\w-]{11})/)?.[1] || '';
}

const clock = t => {
  const all = Math.round(t * 1000), s = Math.floor(all / 1000), ms = all % 1000, hh = Math.floor(s / 3600), p = n => String(n).padStart(2, '0');
  return (hh ? hh + ':' + p(Math.floor(s / 60) % 60) : Math.floor(s / 60)) + ':' + p(s % 60) + (ms ? '.' + String(ms).padStart(3, '0') : '');
};
/** Ngược với parseText, để sửa bài đã lưu. */
export function toText(sentences) {
  const out = [];
  let prev = null;
  const some = sentences.some(s => s.start !== null);
  sentences.forEach((s, i) => {
    const same = prev && prev.start === null && s.start === null && !s.vi && !prev.vi && s.para === prev.para && s.speaker === prev.speaker;
    prev = s;
    if (same) { out[out.length - 1] += s.text; return; }
    out.push((s.start !== null ? `[${clock(s.start)}] ` : some ? '[--:--] ' : '') + (s.speaker ? `${s.speaker}: ` : '') + s.text + (s.vi ? ` | ${s.vi}` : ''));
    // Dòng chỉ có mốc giữ lại khoảng lặng trước câu sau (SRT/VTT).
    const next = sentences[i + 1];
    if (s.start !== null && Math.abs(s.end - (next?.start ?? s.start + 5)) > 0.0005) out.push(`[${clock(s.end)}]`);
  });
  return out.join('\n');
}

/** Có vẻ là tiếng Quảng viết theo khẩu ngữ không. */
export const looksYue = text => (text.match(/[嘅喺咗佢哋嘢冇嗰啲唔咁嚟睇攞喇噉]/g) || []).length >= 3;

/** Đọc lời bài hát trong data/explore.txt, giữ mốc thời gian và khổ. */
function parseExploreSong(input) {
  const lines = spreadStamps(input.replace(/^\ufeff/, '').split('\n').map(l => l.trim()), true);
  let rows;
  if (lines.some(l => CUE.test(l))) rows = parseCues(lines);
  else if (lines.some(l => TIME_LINE.test(l) || UNTIMED.test(l))) rows = parseClock(lines);
  else {
    rows = [];
    let para = 0;
    for (const l of lines) {
      if (!l) { if (rows.at(-1)?.para === para) para++; continue; }
      const [text, vi] = splitVi(l);
      rows.push({ text, vi, start: null, end: null, para });
    }
  }
  rows.forEach((r, i) => { if (r.start !== null && r.end === null) r.end = rows.slice(i + 1).find(x => x.start > r.start)?.start ?? r.start + 5; });
  return rows.filter(r => hasHan(r.text)).map(r => ({ speaker: '', start: r.start, end: r.end, para: r.para ?? 0, text: r.text, vi: r.vi || '' }));
}

/** Đọc data/explore.txt → [{ id, title, topic, src, by, ref, url, date, kind, lang, youtube, shift, sentences }] */
export function parseExplore(text) {
  return text.replace(/\r/g, '').split(/^=== /m).slice(1).map(part => {
    const [id, ...rest] = part.trim().split('\n'), m = { id: id.trim() };
    let i = 0;
    for (let k; i < rest.length && (k = rest[i].match(/^(title|topic|src|by|ref|url|date|kind|lang|youtube|shift): (.+)$/)); i++) m[k[1]] = k[2].trim();
    if (m.shift !== undefined) m.shift = Number(m.shift);
    const body = rest.slice(i).join('\n');
    return { ...m, sentences: m.kind === 'song' ? parseExploreSong(body) : parseText(body) };
  });
}
