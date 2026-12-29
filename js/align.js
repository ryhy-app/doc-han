// Tự gắn mốc thời gian: so bản chép lời (có mốc, có thể sai chữ) với bài đã nạp (đúng chữ, chưa có mốc).
import { hasHan, parseCues, parseClock, takeMeta, spreadStamps, CUE, TIME_LINE } from './importer.js';

const UNIT = /\p{Script=Han}|\d|[a-z']+/giu;
/** Đơn vị để so và để chữ chạy: mỗi chữ Hán, mỗi chữ số, mỗi từ Latin. Dấu câu không tính. */
export const units = text => text.match(UNIT) || [];
/** Một chữ đọc lâu nhất bao nhiêu giây; phần dư của mốc coi là khoảng lặng. */
const longest = song => (song ? 0.9 : 0.4);

/** Bản chép lời dán từ YouTube, SRT/VTT hoặc LRC -> [{ start, end, text }]. song: bài hát, nên [00:12:34] là phút:giây:phần trăm. */
export function parseCaptions(input, song) {
  const all = takeMeta(input.replace(/^\ufeff/, '').replace(/\r\n?/g, '\n').split('\n').map(l => l.trim())), { meta } = all;
  let { lines } = all;
  const vtt = lines.some(l => CUE.test(l)), offset = vtt ? 0 : (+meta.offset || 0) / 1000;
  // Bài nói có thể ghi giờ:phút:giây; chỉ coi là LRC khi có dòng [ti:…] hoặc số cuối quá 59.
  if (!vtt) lines = spreadStamps(lines, song || Object.keys(meta).length > 0 || lines.some(l => /\[\d+:\d+:[6-9]\d\]/.test(l)));
  if (!vtt && lines.filter(l => TIME_LINE.test(l.trim())).length < 2) return [];
  let rows = (vtt ? parseCues(lines) : parseClock(lines)).map(r => ({ ...r, text: r.text.replace(/[\[(（【][^\])）】]*[\])）】]/g, '') })); // [音乐]
  rows = rows.filter(r => r.start !== null); // [--:--]
  // YouTube chỉ hiện giây chẵn và luôn làm tròn xuống, nên bù lại một chút.
  const whole = rows.every(r => Number.isInteger(r.start));
  if (offset) rows.forEach(r => { r.start = Math.max(0, r.start - offset); });
  rows.sort((a, b) => a.start - b.start);
  rows.forEach((r, i) => { const next = rows.slice(i + 1).find(x => x.start > r.start)?.start ?? Infinity; r.end = Math.min(r.end ?? Infinity, next); if (r.end === Infinity) r.end = r.start + 5; });
  // Phụ đề tự động dạng VTT lặp lại nguyên dòng trước.
  rows = rows.filter((r, i) => hasHan(r.text) && !(vtt && i && rows[i - 1].text === r.text && r.start - rows[i - 1].end < 0.1));
  if (whole) rows.forEach(r => { r.start += 0.3; r.end += 0.3; });
  return rows.map(({ start, end, text }) => ({ start, end, text }));
}

const MAX = 3e7; // số ô tối đa của một bảng so khớp (byte)
/** So khớp toàn cục; trả về các cặp [i, j] mà a[i] === b[j]. */
function table(a, b, a0, a1, b0, b1, out) {
  const n = a1 - a0, m = b1 - b0;
  if (!n || !m || (n + 1) * (m + 1) > MAX) return;
  const dir = new Uint8Array((n + 1) * (m + 1));
  let prev = Int32Array.from({ length: m + 1 }, (_, j) => -j), cur = new Int32Array(m + 1);
  for (let i = 1; i <= n; i++) {
    cur[0] = -i;
    for (let j = 1; j <= m; j++) {
      const d = prev[j - 1] + (a[a0 + i - 1] === b[b0 + j - 1] ? 2 : -1), u = prev[j] - 1, l = cur[j - 1] - 1;
      const best = Math.max(d, u, l);
      cur[j] = best;
      dir[i * (m + 1) + j] = best === d ? 0 : best === u ? 1 : 2;
    }
    [prev, cur] = [cur, prev];
  }
  const found = [];
  for (let i = n, j = m; i && j;) {
    const d = dir[i * (m + 1) + j];
    if (d === 0) { i--; j--; if (a[a0 + i] === b[b0 + j]) found.push([a0 + i, b0 + j]); } else if (d === 1) i--; else j--;
  }
  for (const x of found.reverse()) out.push(x);
}

/** Bài dài: neo trước bằng các cụm 5 chữ chỉ xuất hiện một lần ở cả hai bên, rồi so từng khúc giữa các neo. */
export function match(a, b) {
  const out = [];
  if ((a.length + 1) * (b.length + 1) <= MAX / 4) { table(a, b, 0, a.length, 0, b.length, out); return out; }
  const G = 5, once = s => { const m = new Map(); for (let i = 0; i + G <= s.length; i++) { const k = s.slice(i, i + G).join(' '); m.set(k, m.has(k) ? -1 : i); } return m; };
  const mb = once(b), pairs = [];
  for (const [k, i] of once(a)) if (i >= 0 && mb.get(k) >= 0) pairs.push([i, mb.get(k)]);
  // Dãy neo tăng dài nhất, bỏ các neo chéo nhau.
  const tail = [], from = [];
  pairs.forEach(([, j], p) => {
    let lo = 0, hi = tail.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (pairs[tail[mid]][1] < j) lo = mid + 1; else hi = mid; }
    from[p] = lo ? tail[lo - 1] : -1;
    tail[lo] = p;
  });
  const chain = [];
  for (let p = tail.at(-1) ?? -1; p >= 0; p = from[p]) chain.push(pairs[p]);
  let i = 0, j = 0;
  for (const [x, y] of chain.reverse()) {
    if (x < i || y < j) continue;
    table(a, b, i, x, j, y, out);
    out.push([x, y]);
    i = x + 1; j = y + 1;
  }
  table(a, b, i, a.length, j, b.length, out);
  return out;
}

const r2 = t => Math.round(t * 100) / 100;

/**
 * Tính mốc cho từng câu.
 * -> { rate: tỉ lệ chữ khớp, guessed: số câu phải ước lượng, marks: [{ start, end, t: [giây của từng đơn vị] }] }
 * same(c): đưa chữ về một dạng chung (phồn -> giản).
 */
export function align(sentences, captions, { song = false, same = c => c } = {}) {
  const norm = u => same(u.toLowerCase()), top = longest(song);
  const cap = captions.flatMap(c => {
    const us = units(c.text), d = Math.min((c.end - c.start) / us.length, top);
    return us.map((u, k) => ({ u: norm(u), t: c.start + k * d, d }));
  });
  const lens = sentences.map(s => units(s.text).length), first = [];
  lens.reduce((sum, n, i) => (first[i] = sum, sum + n), 0);
  const mine = sentences.flatMap(s => units(s.text).map(norm)), hits = match(mine, cap.map(c => c.u));

  let p = 0, matched = 0;
  const marks = sentences.map((_, i) => {
    const n = lens[i], groups = [];
    for (; p < hits.length && hits[p][0] < first[i] + n; p++) {
      const { t, d } = cap[hits[p][1]], k = hits[p][0] - first[i], last = groups.at(-1)?.at(-1);
      // Một chữ khớp tình cờ ở đoạn cách xa thì tách riêng, chỉ giữ cụm nhiều chữ nhất.
      if (last && t - last.t <= (k - last.k) * 1.2 + 2) groups.at(-1).push({ k, t, d }); else groups.push([{ k, t, d }]);
    }
    const g = groups.sort((x, y) => y.length - x.length)[0] || [];
    if (g.length < Math.max(1, n * 0.3)) return null;
    matched += g.length;
    const a = g[0], z = g.at(-1), t = [];
    for (let k = 0, q = 0; k < n; k++) {
      while (q + 1 < g.length && g[q + 1].k <= k) q++;
      const x = g[q], y = g[q + 1];
      t.push(k < a.k ? a.t - (a.k - k) * a.d : k === x.k || !y ? x.t + (k - x.k) * x.d : x.t + ((y.t - x.t) * (k - x.k)) / (y.k - x.k));
    }
    return { t, end: t[n - 1] + z.d };
  });

  // Không cho câu sau bắt đầu trước khi câu trước đọc tới chữ cuối.
  let floor = 0;
  for (const m of marks) if (m) { m.t = m.t.map(t => (floor = Math.max(floor, t))); m.end = Math.max(m.end, floor); }

  // Câu không khớp được: chia đều khoảng trống giữa hai câu đã khớp.
  let guessed = 0;
  for (let i = 0; i < marks.length; i++) {
    if (marks[i]) continue;
    let e = i;
    while (e < marks.length && !marks[e]) e++;
    const sum = lens.slice(i, e).reduce((x, y) => x + y, 0) || 1, prev = marks[i - 1]?.end ?? 0, next = marks[e]?.t[0];
    const d = next === undefined ? top * 0.6 : Math.max(0, Math.min((next - prev) / sum, top));
    let t = i === 0 && next !== undefined ? next - d * sum : prev;
    for (let k = i; k < e; k++) { marks[k] = { t: Array.from({ length: lens[k] }, (_, x) => t + x * d), end: t + Math.max(lens[k] * d, 0.6) }; t += lens[k] * d; guessed++; }
    i = e - 1;
  }
  return {
    rate: mine.length ? matched / mine.length : 0, guessed,
    // Nới đuôi câu một chút để bấm nghe riêng câu đó không bị cụt.
    marks: marks.map((m, i) => { const start = r2(Math.max(0, m.t[0])); return { start, end: r2(Math.max(start + 0.3, m.end, Math.min(m.end + 0.3, marks[i + 1]?.t[0] ?? Infinity))), t: m.t.map(t => r2(Math.max(0, t))) }; }),
  };
}

/** Đang đọc tới đơn vị thứ mấy của câu ở giây t; bằng số đơn vị nghĩa là đã đọc xong. */
export function unitAt(s, t, song) {
  const n = units(s.text).length;
  if (s.t?.length === n) {
    if (t >= s.end) return n;
    let k = -1;
    while (k + 1 < n && s.t[k + 1] <= t) k++;
    return k;
  }
  const d = Math.min((s.end - s.start) / n, longest(song));
  return d > 0 ? Math.min(n, Math.floor((t - s.start) / d)) : n;
}

/**
 * AI chỉ trả mốc bắt đầu, nên khoảng lặng của phụ đề gốc bị mất và karaoke kéo chữ qua chỗ im tiếng.
 * So chữ để biết mỗi câu gộp từ những mẩu nào của bản gốc, rồi lấy lại mốc kết thúc của các mẩu đó.
 */
export function keepGaps(sentences, source, same = c => c) {
  const norm = u => same(u.toLowerCase()), owner = [];
  const cues = source.filter(c => c.start !== null);
  const cap = cues.flatMap(c => units(c.text).map((u, k, us) => ({ u: norm(u), c, t: c.start + ((c.end - c.start) * k) / us.length })));
  const mine = sentences.flatMap((s, i) => units(s.text).map((u, k) => { owner.push([i, k]); return norm(u); }));
  const from = sentences.map(() => []), used = new Set(); // from[câu]: { k: chữ thứ mấy, c: mẩu gốc, t: mốc }
  for (const [a, b] of match(mine, cap.map(c => c.u))) { const [i, k] = owner[a]; from[i].push({ ...cap[b], k }); used.add(cap[b].c); }
  // Một mẩu bị tách thành nhiều câu cùng mốc: chia mốc theo vị trí chữ.
  sentences.forEach((s, i) => {
    const prev = sentences[i - 1];
    if (prev && s.start !== null && prev.start !== null && s.start <= prev.start && from[i][0]?.t > prev.start) s.start = r2(from[i][0].t);
  });
  // Mẩu bị AI sửa hết chữ (nhận dạng sai) thì xếp theo mốc, và chỉ cho câu còn chữ chưa rõ nguồn; nếu không, đó là đoạn AI đã bỏ như [音乐].
  const extra = sentences.map(() => []);
  for (const c of cues) {
    if (used.has(c) || !units(c.text.replace(/[\[(（【][^\])）】]*[\])）】]/g, '')).length) continue;
    const i = sentences.findLastIndex(s => s.start !== null && s.start <= c.start + 0.3);
    if (i >= 0 && from[i].length < units(sentences[i].text).length) extra[i].push(c);
  }
  sentences.forEach((s, i) => {
    if (s.start === null) return;
    const next = sentences.slice(i + 1).find(x => x.start !== null && x.start > s.start)?.start ?? Infinity;
    const mineCues = [...new Set([...from[i].map(x => x.c), ...extra[i]])].filter(c => c.start < next && c.end > s.start).sort((a, b) => a.start - b.start);
    if (!mineCues.length) return;
    s.end = Math.min(Math.max(...mineCues.map(c => c.end)), next);
    // Câu gộp qua chỗ im tiếng: ghi mốc từng chữ, để karaoke chờ thay vì chạy hết câu sớm.
    if (!mineCues.some((c, k) => k && c.start - Math.max(...mineCues.slice(0, k).map(x => x.end)) > 1)) return;
    const n = units(s.text).length, known = from[i].filter(x => mineCues.includes(x.c)), t = [];
    if (known.length < n * 0.5) return;
    for (let k = 0; k < n; k++) {
      const x = known.findLast(p => p.k <= k), y = known.find(p => p.k >= k);
      const v = !x ? s.start : !y || x === y ? x.t + (k - x.k) * 0.2 : x.t + ((y.t - x.t) * (k - x.k)) / (y.k - x.k);
      t.push(r2(Math.max(s.start, t.at(-1) ?? 0, v)));
    }
    if (t.every(v => v < s.end)) s.t = t;
  });
  return sentences;
}
