// Chấm chép chính tả: so chữ Hán hoặc pinyin/Jyutping người học gõ với câu gốc. Không phụ thuộc DOM.
import * as dict from './dict.js';
import { units } from './align.js';

const DIGITS = '零一二三四五六七八九';
const base = s => s.toLowerCase().replace(/u:/g, 'v').normalize('NFD').replace(/u\u0308/g, 'v').replace(/[^a-z]/g, '');
/** "ni3 hǎo" -> [{ b: 'ni', n: 3 }, { b: 'hao', n: 3 }] */
const split = p => p.trim().split(/\s+/).map(s => ({ b: base(s), n: dict.tones(s)[0] || 0 }));
const readingsOf = (c, lang) => (dict.lookup(dict.keyOf(c, lang))?.readings || []).map(r => split(r.p)).filter(x => x.length === 1).map(x => x[0]);

/** Mỗi chữ của câu kèm các cách đọc chấp nhận được: { t, n: thứ tự từ trong câu, alts }. */
export function target(tokens, lang) {
  const out = [];
  tokens.forEach((tok, n) => {
    const cs = units(tok.t);
    // Ưu tiên cách đọc AI chọn cho câu này, rồi mọi cách đọc của từ, cuối cùng mới tới từng chữ.
    const whole = [tok.p && !tok.q && tok.p, ...(tok.w ? dict.lookup(tok.w)?.readings || [] : []).map(r => r.p)].filter(Boolean).map(split).filter(x => x.length === cs.length);
    cs.forEach((t, i) => {
      if (/^[a-z']+$/i.test(t)) return out.push({ t, n, alts: [{ b: base(t), n: 0 }] });
      const han = /\d/.test(t) ? DIGITS[t] : t, alts = whole.map(x => x[i]);
      // Từ một chữ, chữ không có cách đọc theo từ, hoặc âm nhẹ (先生 xiānsheng/xiānshēng): nhận mọi âm của chữ.
      if (cs.length === 1 || !alts.length || alts[0].n === 5) alts.push(...readingsOf(han, lang));
      if (/[儿兒]/.test(t)) alts.push({ b: 'r', n: 5 });
      out.push({ t, n, alts: [...alts] });
    });
  });
  if (lang !== 'yue') out.forEach((u, i) => { // biến điệu khi nói: người nghe thấy thanh đã đổi
    const add = (...ns) => { for (const b of new Set(u.alts.map(a => a.b))) for (const n of ns) u.alts.push({ b, n }); };
    if (u.t === '不') add(2, 4, 5); else if (u.t === '一') add(1, 2, 4);
    else if (u.alts[0]?.n === 3 && out[i + 1]?.alts[0]?.n === 3) u.alts.push({ b: u.alts[0].b, n: 2 });
  });
  return out;
}

/** Quy hoạch động: steps(i, j) trả các bước [di, dj, giá, nhãn] từ ô (i, j); trả về đường rẻ nhất. */
function best(n, m, steps) {
  const cost = Array.from({ length: n + 1 }, () => new Float64Array(m + 1).fill(Infinity)), from = Array.from({ length: n + 1 }, () => []);
  cost[0][0] = 0;
  for (let i = 0; i <= n; i++) for (let j = 0; j <= m; j++) for (const [di, dj, c, mark] of steps(i, j)) {
    if (i + di <= n && j + dj <= m && cost[i][j] + c < cost[i + di][j + dj] - 1e-9) { cost[i + di][j + dj] = cost[i][j] + c; from[i + di][j + dj] = [i, j, mark]; }
  }
  const path = [];
  for (let i = n, j = m; i || j;) { const [a, b, mark] = from[i][j]; path.push([a, b, mark, i - a, j - b]); i = a; j = b; }
  return path.reverse();
}

const same = (a, b) => a.some(x => b.some(y => x.b === y.b && x.n === y.n));
const near = (a, b) => a.some(x => b.some(y => x.b === y.b));

/** Chữ cái đã gõ, mỗi chữ kèm thanh: nhận cả nǐ, ni3, ni. */
function letters(input) {
  const out = [];
  for (const c of input.toLowerCase().normalize('NFD')) {
    const last = out.at(-1), tone = '\u0304\u0301\u030c\u0300'.indexOf(c), sup = '⁰¹²³⁴⁵⁶'.indexOf(c);
    if (/[a-z]/.test(c)) out.push({ c, n: 0 });
    else if (!last) continue;
    else if (tone >= 0) last.n = tone + 1;
    else if (/[0-6]/.test(c) || sup >= 0) last.n = +(sup >= 0 ? sup : c) || 5;
    else if ((c === '\u0308' || c === ':') && last.c === 'u') last.c = 'v';
  }
  return out;
}

/**
 * Chấm một câu. marks theo từng chữ của target():
 * ok = đúng, sound = đúng âm nhưng khác chữ (他/她), tone = đúng âm sai thanh, no = sai hoặc thiếu, free = chữ số, không chấm.
 * typed = các chữ đã gõ kèm nhãn (chỉ khi gõ chữ Hán); extra = số chữ gõ thừa; pass = nghe đúng cả câu.
 */
export function check(tokens, input, lang) {
  const goal = target(tokens, lang), marks = goal.map(() => 'no'), han = /\p{Script=Han}/u.test(input);
  let typed = [], extra = 0;
  if (han) {
    const got = units(input), alts = got.map(c => readingsOf(/\d/.test(c) ? DIGITS[c] : c, lang));
    const plain = c => dict.simplify(/\d/.test(c) ? DIGITS[c] : c.toLowerCase());
    typed = got.map(t => ({ t, mark: 'no' }));
    const pair = (u, j) => (plain(u.t) === plain(got[j]) ? [1, 1, 0, 'ok'] : same(u.alts, alts[j]) ? [1, 1, 0.3, 'sound'] : near(u.alts, alts[j]) ? [1, 1, 0.5, 'tone'] : [1, 1, 1, 'no']);
    for (const [i, j, mark, di, dj] of best(goal.length, got.length, (i, j) => [...(i < goal.length && j < got.length ? [pair(goal[i], j)] : []), [1, 0, 0.7, 'no'], [0, 1, 0.7, 'no']])) {
      if (di) marks[i] = mark;
      if (di && dj) typed[j].mark = mark; else if (dj) extra++;
    }
  } else {
    const got = letters(input), word = got.map(x => x.c).join('');
    const steps = (i, j) => {
      const out = [[1, 0, 1, 'no'], [0, 1, 0.35, 'no']];
      if (i < goal.length) for (const b of new Set(goal[i].alts.map(a => a.b))) {
        if (!b || !word.startsWith(b, j)) continue;
        const n = got.slice(j, j + b.length).find(x => x.n)?.n;
        const good = !n || goal[i].alts.some(a => a.b === b && (!a.n || a.n === n));
        out.unshift([1, b.length, good ? 0 : 0.2, good ? 'ok' : 'tone']);
      }
      return out;
    };
    for (const [i, , mark, di] of best(goal.length, got.length, steps)) if (di) marks[i] = mark; else extra++;
  }
  const digits = goal.some(u => /\d/.test(u.t));
  goal.forEach((u, i) => { if (/\d/.test(u.t) && marks[i] !== 'ok') marks[i] = 'free'; });
  if (digits) extra = 0; // số đọc ra có thể dài hơn số viết (10 = 十, shí)
  return { goal, marks, typed, extra, pass: !extra && marks.every(m => m === 'ok' || m === 'sound' || m === 'free') };
}
