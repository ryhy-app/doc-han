// Từ điển + tách từ. Không phụ thuộc DOM để chạy được trong Node khi test.

import { GLOSS } from './gloss.js';
import { GLOSS_YUE } from './gloss-yue.js';

const SEP = '\x01';
const TOTAL = Math.log(6e7), TOTAL_YUE = Math.log(4.4e8);
const HAN_RUN = /[\p{Script=Han}〇]+/gu;
const MARKS = { a: 'āáǎà', e: 'ēéěè', i: 'īíǐì', o: 'ōóǒò', u: 'ūúǔù', ü: 'ǖǘǚǜ' };

/** ni3 -> nǐ, lu:4 -> lǜ */
function syllable(s) {
  const m = s.replace(/u:|v/g, 'ü').replace(/U:/g, 'Ü').match(/^(\D+)([1-5])$/);
  if (!m) return s;
  const [, base, tone] = m;
  if (tone === '5') return base;
  const low = base.toLowerCase();
  let i = low.search(/[ae]/);
  if (i < 0) i = low.indexOf('ou');
  if (i < 0) for (let k = low.length - 1; k >= 0; k--) if (MARKS[low[k]]) { i = k; break; }
  if (i < 0) return tone < 5 ? (base + ['\u0304', '\u0301', '\u030c', '\u0300'][tone - 1]).normalize('NFC') : base; // 嗯 ń, 呣 ḿ
  const ch = MARKS[low[i]][tone - 1];
  return base.slice(0, i) + (base[i] === low[i] ? ch : ch.toUpperCase()) + base.slice(i + 1);
}
export const pinyin = num => num.split(' ').map(syllable).join(' ');

// Từ tiếng Quảng có khóa riêng "yue:係" vì âm và nghĩa khác tiếng Phổ thông.
// Jyutping ghi số mũ (hai⁶) nên các hàm pinyin ở trên để nguyên.
const YUE = 'yue:', SUP = '⁰¹²³⁴⁵⁶';
export const isYue = key => key.startsWith(YUE);
export const textOf = key => (isYue(key) ? key.slice(4) : key);
export const jyutping = s => s.replace(/([a-z])([1-6])(?![0-9])/gi, (_, a, d) => a + SUP[d]);

/** Số thanh của từng âm tiết, nhận cả wo3, wǒ và ngo⁵. Thanh nhẹ là 5. */
export function tones(p) {
  return p.trim().split(/\s+/).map(s => {
    const n = s.match(/[a-zü:]([1-6])$/i)?.[1] || (SUP.indexOf(s.at(-1)) > 0 && SUP.indexOf(s.at(-1)));
    if (n) return +n;
    const m = s.normalize('NFD').match(/[\u0300\u0301\u0304\u030c]/)?.[0];
    return m ? '\u0304\u0301\u030c\u0300'.indexOf(m) + 1 : /[a-zü]/i.test(s) ? 5 : 0;
  });
}

const index = new Map();   // giản -> dòng thô
const tradIndex = new Map(); // phồn -> giản
const enIndex = new Map();
const cache = new Map();
let custom = new Map();    // từ người dùng tự ghép: từ -> {p, m}
let split = new Set();     // từ người dùng yêu cầu tách rời
const maxLen = 8;
const yueIndex = new Map();  // phồn -> dòng thô của dict-yue.txt
const yueSimp = new Map();   // giản -> phồn
const hvIndex = new Map();   // chữ phồn -> [[pinyin, âm Hán Việt], …]

export function loadDict(text) {
  for (const line of text.split('\n')) {
    const i = line.indexOf('\t');
    if (i < 1) continue;
    const w = line.slice(0, i);
    index.set(w, line);
    const parts = line.split('\t');
    for (let k = 4; k < parts.length; k++) {
      const t = parts[k].slice(0, parts[k].indexOf(SEP));
      if (t !== w && !tradIndex.has(t)) tradIndex.set(t, w);
    }
  }
}

export function loadEnglish(text) {
  for (const line of text.split('\n')) {
    const [w, ...rs] = line.split('\t');
    if (w) enIndex.set(w, rs.map(r => { const [p, d] = r.split(SEP); return { p, defs: d.split('/') }; }));
  }
}

export function loadYue(text) {
  for (const line of text.split('\n')) {
    const [w, s] = line.split('\t', 2);
    if (!w) continue;
    yueIndex.set(w, line);
    if (s && !yueSimp.has(s)) yueSimp.set(s, w);
  }
  cache.clear();
}
export const yueReady = () => yueIndex.size > 0;

export function loadHanViet(text) {
  for (const line of text.split('\n')) {
    const [c, v] = line.split('\t');
    if (v) hvIndex.set(c, v.split(';').map(x => x.split('=')));
  }
}
/** Âm Hán Việt của từ, khớp theo cách đọc p (mặc định cách đầu): 银行 -> "ngân hàng". '' nếu thiếu chữ nào. */
export function hanViet(key, p) {
  const word = textOf(key), e = lookup(isYue(key) ? yueToSimp(word) : word);
  const r = (p && !isYue(key) && e?.readings.find(x => pinyin(x.p).toLowerCase() === pinyin(p).toLowerCase())) || e?.readings[0], trad = [...(isYue(key) ? word : r?.trad || word)], syl = r?.p.toLowerCase().replace(/u:/g, 'v').split(' ') || [];
  const out = trad.map((c, i) => {
    const list = hvIndex.get(c) || hvIndex.get(index.has(c) && lookup(c).readings[0].trad);
    const hit = list?.find(x => syl.length === trad.length && x[0].replace(/u:|ü/g, 'v') === syl[i]) || list?.find(x => x[0] === '*') || list?.[0];
    return hit?.[1].split(',')[0];
  });
  return out.every(Boolean) ? out.join(' ') : '';
}
const yueToSimp = w => yueIndex.get(w)?.split('\t', 2)[1] || w;

export function setCustom(words, splits) {
  custom = new Map(Object.entries(words || {}));
  split = new Set(splits || []);
  cache.clear();
}

/** { w, trad, freq, hsk2, hsk3, readings: [{trad, p, defs}] } hoặc null */
export function lookup(word) {
  if (cache.has(word)) return cache.get(word);
  if (isYue(word)) return lookupYue(word);
  const simp = index.has(word) ? word : tradIndex.get(word);
  let e = null;
  if (simp) {
    const [w, f, o, n, ...rs] = index.get(simp).split('\t');
    e = {
      w, freq: +f, hsk2: +o || 0, hsk3: +n || 0,
      readings: rs.map(r => { const [trad, p, d] = r.split(SEP); return { trad, p, defs: d.split('/') }; }),
    };
  } else if (custom.has(word)) {
    const p = [...word].map(c => lookup(c)?.readings[0].p || c).join(' ');
    e = { w: word, freq: 0, hsk2: 0, hsk3: 0, custom: true, readings: [{ trad: word, p, defs: [] }] };
  }
  cache.set(word, e);
  return e;
}

function lookupYue(key) {
  const word = textOf(key), w = yueIndex.has(word) ? word : yueSimp.get(word);
  let e = null;
  if (w) {
    const [, s, f, j, en = ''] = yueIndex.get(w).split('\t');
    const own = GLOSS_YUE.get(w), cmn = !own && lookup(s || w);
    const defs = own ? own.split('; ') : cmn ? [...new Set(cmn.readings.flatMap(r => r.defs))].slice(0, 6) : [];
    e = {
      w: YUE + w, yue: true, simp: s || w, freq: +f, hsk2: 0, hsk3: 0, en: en ? en.split('/') : [], fromCmn: !own && defs.length > 0,
      readings: j.split(';').map((p, i) => ({ trad: w, p: jyutping(p), defs: i ? [] : defs })),
    };
  } else if (custom.has(key)) {
    const p = [...word].map(c => lookup(YUE + c)?.readings[0].p || c).join(' ');
    e = { w: key, yue: true, simp: word, freq: 0, hsk2: 0, hsk3: 0, custom: true, en: [], readings: [{ trad: word, p, defs: [] }] };
  }
  cache.set(key, e);
  return e;
}

/** Một chữ phồn thể -> giản thể, để so hai văn bản khác kiểu chữ. */
export const simplify = c => (index.has(c) ? c : tradIndex.get(c) || c);
export function english(key) {
  const e = lookup(key);
  if (!e?.yue) return enIndex.get(e?.w || key);
  return e.en.length ? [{ p: e.readings[0].p, defs: e.en }] : enIndex.get(lookup(e.simp)?.w);
}
export const hskWords = (field, max) => [...index.keys()].filter(w => { const l = lookup(w)[field]; return l && l <= max; });
/** Khóa thống nhất: chữ phồn và giản dùng chung một trạng thái học. */
export const keyOf = (word, lang) => { const k = lang === 'yue' ? YUE + word : word; return lookup(k)?.w || k; };

function score(word, len, lang) {
  if (lang === 'yue') {
    if (custom.has(YUE + word)) return 0;
    if (split.has(YUE + word)) return null;
    const line = yueIndex.get(word) || yueIndex.get(yueSimp.get(word));
    return line ? Math.log(+line.split('\t', 3)[2] || 0.5) - TOTAL_YUE : len === 1 ? -TOTAL_YUE - 3 : null;
  }
  if (custom.has(word)) return 0;
  if (split.has(word)) return null;
  const simp = index.has(word) ? word : tradIndex.get(word);
  if (!simp) return len === 1 ? -TOTAL - 3 : null;
  const line = index.get(simp);
  const a = line.indexOf('\t') + 1;
  return Math.log(+line.slice(a, line.indexOf('\t', a)) || 0.5) - TOTAL;
}

/** Đường đi có tổng log tần suất lớn nhất (unigram Viterbi, giống lõi của jieba). */
function cut(run, lang) {
  const chars = [...run], n = chars.length;
  const best = Array(n + 1).fill(-Infinity), prev = Array(n + 1).fill(0);
  best[0] = 0;
  const longest = Math.max(maxLen, ...[...custom.keys()].map(w => [...w].length));
  for (let i = 0; i < n; i++) {
    let w = '';
    for (let j = i; j < Math.min(n, i + longest); j++) {
      w += chars[j];
      const s = score(w, j - i + 1, lang);
      if (s !== null && best[i] + s > best[j + 1]) { best[j + 1] = best[i] + s; prev[j + 1] = i; }
    }
  }
  const out = [];
  for (let j = n; j > 0; j = prev[j]) out.unshift(chars.slice(prev[j], j).join(''));
  return lang === 'yue' ? out : fix(out);
}

const COUNT = /^[一两二三四五六七八九十百千几多这那每]+$/;
/** Hai chỗ nhập nhằng mà tần suất đơn lẻ luôn chọn sai: 两|个人 và 一|起来. */
function fix(ws) {
  for (let i = 1; i < ws.length; i++) {
    if (ws[i] === '个人' && COUNT.test(ws[i - 1])) ws.splice(i, 1, '个', '人');
    else if (ws[i] === '起来' && ws[i - 1] === '一') ws.splice(i - 1, 2, '一起', '来');
  }
  return ws;
}

const MUST = /^(我|你|您|他|她|它|咱|谁|我们|你们|他们|她们|咱们|大家|就|还|也|都|总|可|又|只|必|非)$/;
/** 得 (dé) là được, mắc: 得了第一名, 得癌症, 得冠军. */
const GOT = /^(了|过|過|病|奖|獎|分|感冒|流感|新冠|第[一二三四五六七八九十]+[名位]|(?!看|治|养|養|探|查|防|生|领|領|颁|頒|发|發|抽|兑|兌|消|抗|退|拿|去).+(病|症|癌|炎|奖|獎|奖牌|金牌|银牌|铜牌|冠军|亚军|季军))$|^(冠军|亚军|季军|金牌|银牌|铜牌|满分|高分)/;
/** [{ t: 'chữ', w: khóa | null, p?: pinyin theo ngữ cảnh }] – w = null là dấu câu, số, chữ Latin. */
export function segment(text, lang) {
  const out = [];
  let last = 0;
  for (const m of text.matchAll(HAN_RUN)) {
    if (m.index > last) out.push({ t: text.slice(last, m.index), w: null });
    for (const t of cut(m[0], lang)) out.push({ t, w: keyOf(t, lang) });
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push({ t: text.slice(last), w: null });
  // 我得走了: 得 sau đại từ/phó từ và trước một từ khác nghĩa là "phải", đọc děi.
  // 我得第一(名) là được hạng nhất, còn 我得第一时间… là phải: xét thêm từ đứng sau.
  const got = i => (/^第.$/.test(out[i].t) ? !out[i + 1]?.w || /^[名位了]$/.test(out[i + 1].t) : GOT.test(out[i].t));
  if (lang !== 'yue') out.forEach((t, i) => { if (t.t === '得' && MUST.test(out[i - 1]?.t) && out[i + 1]?.w && !got(i + 1)) t.p = 'dei3'; });
  return out;
}

const NOISE = /^(LT|CL|lượng từ)\s*:|biến thể|variant of|^cũng (đọc|viết)|^họ \[|^xem /i;
/** Nghĩa ngắn gọn cho thẻ và trắc nghiệm. Có p thì lấy nghĩa của đúng cách đọc đó (行 háng: hàng, ngành). */
export function shortMeaning(word, max = 60, p = '') {
  const e = lookup(word);
  if (!e) return '';
  if (e.yue) return GLOSS_YUE.get(textOf(e.w)) || shortMeaning(e.simp, max) || (e.en[0] ? `${e.en[0].slice(0, max)} (Anh)` : '');
  const at = p ? e.readings.findIndex(r => pinyin(r.p).toLowerCase() === pinyin(p).toLowerCase()) : 0;
  if (at < 1 && GLOSS.has(e.w)) return GLOSS.get(e.w);
  const clean = d => d.replace(/\([^)]*\)/g, '').replace(/\[[^\]]*\]/g, '').replace(/[\p{Script=Han}|]+/gu, '')
    .replace(/~/g, '').replace(/\s+/g, ' ').replace(/ ([;,.])/g, '$1').replace(/^[\s;,~.]+|[\s;,:]+$/g, '').trim();
  for (const r of at > 0 ? [e.readings[at], ...e.readings] : e.readings) {
    const good = r.defs.filter(d => !NOISE.test(d));
    let list = [...new Set(good.flatMap(d => clean(d).split(/;\s*/)).map(d => d.trim()).filter(Boolean))];
    if (!list.length) list = good.slice(0, 1).map(d => d.replace(/^\(|\)$/g, '')); // trợ từ chỉ có chú thích
    let s = '';
    for (const d of list.slice(0, 3)) {
      if (s && (s + '; ' + d).length > max) break;
      s = s ? s + '; ' + d : d;
    }
    if (s) return s.length > max + 30 ? s.slice(0, max + 28) + '…' : s;
  }
  return e.readings[0].defs[0] || '';
}
