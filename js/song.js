// Lời bài hát (thường, LRC, SRT, transcript). Khác bài đọc: mỗi dòng là một câu, giữ các câu lặp, có khổ.
import { hasHan, splitVi, parseCues, parseClock, takeMeta, spreadStamps, isStamped, CUE, TIME_LINE, UNTIMED } from './importer.js';

// Sau tên việc chỉ nhận thêm chữ chỉ người hay việc, để không bỏ nhầm lời hát như "鼓起勇气对你说：…".
const CREDIT = /^(?:作?[词詞曲]|填[词詞]|[编編]曲|[词詞]曲|[制製]作人?|[监監][制製]|演唱|原唱|歌手|混音|[录錄]音|和[声聲]|吉他|[钢鋼]琴|[贝貝]斯|鼓|弦[乐樂]|出品|[发發]行|(?:OP|SP|lyrics?|composer|arranger|producer)(?![a-z]))(?:[\sa-z./／、&＆,，·()（）-]|[师師手人者员員]|工程|[编編][写寫曲]|[设設][计計]|作?[词詞曲]|[制製]作|[监監][制製]|[录錄]音|混音|母[带帶]|[后後]期|[统統][筹籌]|[协協]力|[乐樂][队隊]|吉他|[钢鋼]琴|[贝貝]斯|鼓|弦[乐樂]|和[声聲]|公司|室|棚|[总總]|版[权權]|日期|[时時][间間]|方|助理){0,14}[:：]/i;
const SECTION = /^[\[【(（<]?\s*(?:副歌|主歌|前奏|[间間]奏|尾奏|[桥橋]段|[导導]歌|重[复複]|verse|(?:pre-?)?chorus|bridge|intro|outro|hook|rap)\s*\d*\s*[\]】)）>]?\s*[:：]?$/i;
const PART = /^[(（【\[]?(男女|女男|男|女|合|齐|齊|A|B)[)）】\]]?\s*[:：]\s*|^[(（【\[](男女|女男|男|女|合|齐|齊)[)）】\]]\s*/i;

function plainRows(lines) {
  const rows = [];
  let para = 0;
  for (const l of lines) {
    if (!l) { if (rows.at(-1)?.para === para) para++; continue; }
    const [text, vi] = splitVi(l);
    rows.push({ text, vi, start: null, end: null, para });
  }
  return rows;
}

function timedRows(rows, offset) {
  // Câu chưa có mốc đứng yên sau câu có mốc gần nhất phía trước.
  let at = -1;
  for (const r of rows) {
    if (r.start === null) { r.at = at; continue; }
    r.start = Math.max(0, r.start - offset);
    if (r.end !== null) r.end = Math.max(0, r.end - offset);
    r.at = at = r.start;
  }
  rows.sort((a, b) => a.at - b.at);
  // LRC song ngữ: hai dòng cùng mốc, một dòng Hán và một dòng dịch.
  rows = rows.filter(r => {
    const mate = r.start !== null && r.text && !hasHan(r.text) && rows.find(x => x.start === r.start && hasHan(x.text));
    if (mate) mate.vi ||= r.text;
    return !mate;
  });
  // Tính lúc kết thúc trước khi bỏ dòng trống, vì dòng trống đánh dấu đoạn nhạc không lời.
  rows.forEach((r, i) => { if (r.start !== null) r.end ??= rows.slice(i + 1).find(x => x.start > r.start)?.start ?? r.start + 5; });
  return rows;
}

/** -> { title, sentences } */
export function parseSong(input) {
  const all = takeMeta(input.replace(/^\ufeff/, '').replace(/\r\n?/g, '\n').split('\n').map(l => l.trim())), { meta } = all;
  let { lines } = all;
  const lrc = lines.some(l => isStamped(l) || UNTIMED.test(l));
  if (lrc) lines = spreadStamps(lines, true);
  const full = lines.filter(Boolean);

  let rows;
  if (lines.some(l => CUE.test(l))) rows = timedRows(parseCues(lines), 0);
  else if (lrc || full.filter(l => TIME_LINE.test(l)).length >= Math.max(2, full.length * 0.25)) rows = timedRows(parseClock(lines), (+meta.offset || 0) / 1000);
  else rows = plainRows(lines);

  const sentences = [];
  let last = null, para = -1;
  for (const r of rows) {
    if (SECTION.test(r.text) || CREDIT.test(r.text)) continue;
    const m = r.text.match(PART), text = m ? r.text.slice(m[0].length) : r.text;
    if (!hasHan(text)) continue;
    if ((r.para ?? 0) !== last) { last = r.para ?? 0; para++; }
    sentences.push({ speaker: m ? m[1] || m[2] : '', start: r.start, end: r.end, para, text, vi: r.vi || '' });
  }
  // File có mốc cách dòng đều, sau câu nào cũng có dòng trống: đó không phải là khổ.
  if (sentences.length > 2 && sentences[0].start !== null && para === sentences.length - 1) sentences.forEach(s => { s.para = 0; });
  return { title: [meta.ti, meta.ar].filter(Boolean).join(' – '), sentences };
}

const stamp = t => {
  const ms = Math.round(t * 1000), p = (n, w = 2) => String(n).padStart(w, '0');
  return `[${p(Math.floor(ms / 60000))}:${p(Math.floor(ms / 1000) % 60)}.${p(ms % 1000, 3)}]`;
};

/** Ngược với parseSong, để sửa bài đã lưu. */
export function songToText(sentences) {
  const out = [], some = sentences.some(s => s.start !== null);
  sentences.forEach((s, i) => {
    const next = sentences[i + 1];
    out.push((s.start !== null ? stamp(s.start) : some ? '[--:--]' : '') + (s.speaker ? `${s.speaker}: ` : '') + s.text + (s.vi ? ` | ${s.vi}` : ''));
    if (s.start !== null && s.end !== next?.start) out.push(stamp(s.end));
    if (next && next.para !== s.para) out.push('');
  });
  return out.join('\n');
}
