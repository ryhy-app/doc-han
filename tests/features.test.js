// Tiếng Quảng, Hán Việt, thanh điệu, xếp câu, khớp lời, nhật ký, thùng rác, tương phản màu.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as dict from '../js/dict.js';
import * as study from '../js/study.js';
import * as ai from '../js/analysis.js';
import * as store from '../js/store.js';
import { parseText, toText, looksYue } from '../js/importer.js';
import { SAMPLES, SAMPLE_YUE } from '../js/sample.js';
import { GLOSS_YUE } from '../js/gloss-yue.js';

const read = f => readFileSync(new URL('../' + f, import.meta.url), 'utf8');
dict.loadDict(read('data/dict.txt'));
dict.loadYue(read('data/dict-yue.txt'));
dict.loadHanViet(read('data/hanviet.txt'));
const yue = () => ({ id: 'y', lang: 'yue', title: 'x', sentences: parseText(SAMPLE_YUE.text) });
const cut = s => dict.segment(s, 'yue').filter(t => t.w).map(t => t.t).join(' ');

test('tiếng Quảng: tách từ khẩu ngữ và cách đọc', () => {
  assert.equal(cut('我哋聽日去屋企食飯'), '我哋 聽日 去 屋企 食飯');
  assert.equal(cut('佢哋嘅奶茶好好飲'), '佢哋 嘅 奶茶 好 好飲');
  assert.equal(dict.lookup('yue:係').readings[0].p, 'hai⁶');
  assert.equal(dict.pinyin('ngo⁵ dei⁶'), 'ngo⁵ dei⁶');
  assert.equal(dict.shortMeaning('yue:行'), 'đi bộ');
});
test('Phổ thông và Quảng tách riêng, phồn thể không bị gộp', () => {
  assert.equal(dict.keyOf('麵', 'yue'), 'yue:麵');
  assert.notEqual(dict.keyOf('麵', 'yue'), dict.keyOf('面', 'yue'));
  assert.equal(dict.keyOf('說話'), '说话');
  assert.equal(dict.keyOf('说话', 'yue'), 'yue:說話'); // nhận cả chữ giản
  assert.equal(dict.segment('好')[0].w, '好');
  assert.equal(dict.segment('好', 'yue')[0].w, 'yue:好');
});
test('mọi từ trong bảng nghĩa Quảng đều có trong từ điển', () => {
  assert.deepEqual([...GLOSS_YUE.keys()].filter(w => !dict.lookup('yue:' + w)), []);
});
test('bài mẫu Quảng: mọi từ có âm và nghĩa', () => {
  const miss = study.lessonTokens(yue()).flat().filter(t => t.w && !(dict.lookup(t.w)?.readings[0].p && dict.shortMeaning(t.w)));
  assert.deepEqual(miss.map(t => t.t), []);
});
test('câu hỏi tiếng Quảng không lẫn từ Phổ thông, không lộ tiền tố', () => {
  const l = yue(), st = study.lessonStats(study.lessonTokens(l), new Map()), pool = [...st.count.keys(), '学习', '朋友', '好'];
  for (const w of st.count.keys()) for (const kind of Object.keys(study.KINDS)) {
    const text = l.sentences.find(s => dict.segment(s.text, 'yue').some(t => t.w === w)).text;
    const q = study.makeQuestion(study.newWord(w, 'learning', { text }), pool, new Map(), { kind });
    assert.ok(!JSON.stringify([q.options, q.answer]).includes('yue:'), w);
    if (q.kind === 'pinyin') assert.ok(q.options.every(o => /[¹²³⁴⁵⁶]$/.test(o)), q.options.join());
    if (['listenWord', 'cloze'].includes(q.kind)) assert.ok(!q.options.includes('学习'));
    if (q.kind !== 'order') assert.equal(new Set(q.options).size, 4, `${w} ${q.kind} ${q.options}`);
  }
});
test('AI tiếng Quảng: đổi số thành số mũ, chấp nhận biến âm, bắt âm sai', () => {
  const l = { lang: 'yue', title: 'x', sentences: [{ text: '我哋食飯。', vi: '' }] };
  assert.match(ai.buildPrompt(l), /Jyutping/);
  const r = ai.applyResult(l, '{"i":1,"w":[["我哋","ngo5 dei6","chúng ta"],["食飯","sik6 faan6","ăn cơm"]],"vi":"Ăn cơm."}');
  assert.deepEqual(r, { ok: 1, bad: 0, doubt: 0 });
  assert.equal(study.lessonTokens(l)[0][0].p, 'ngo⁵ dei⁶');
  assert.equal(study.lessonTokens(l)[0][0].w, 'yue:我哋');
  assert.ok(ai.pinyinOk('相', 'soeng2', 'yue'));
  assert.ok(!ai.pinyinOk('食飯', 'sik6 faan4', 'yue'));
});
test('pinyin viết liền vẫn phải đúng thanh', () => {
  assert.ok(ai.pinyinOk('银行', 'yínháng') && ai.pinyinOk('玩儿', 'wánr'));
  assert.ok(!ai.pinyinOk('妈妈', 'mǎma') && !ai.pinyinOk('银行', 'yīnhāng'));
});
test('số thanh từ pinyin số, pinyin có dấu, Jyutping', () => {
  assert.deepEqual(dict.tones('lu:4 ma5 ni3'), [4, 5, 3]);
  assert.deepEqual(dict.tones('lǜ ma nǐ yī rén'), [4, 5, 3, 1, 2]);
  assert.deepEqual(dict.tones('hai⁶ ngo5'), [6, 5]);
});
test('Hán Việt theo cách đọc', () => {
  for (const [w, hv] of [['风景', 'phong cảnh'], ['银行', 'ngân hàng'], ['医院', 'y viện'], ['朋友', 'bằng hữu'], ['中国', 'trung quốc'], ['yue:電話', 'điện thoại']]) assert.equal(dict.hanViet(w), hv);
  assert.equal(dict.hanViet('yue:嘢食'), '');
});
test('xếp câu: 4–10 từ, chấm theo chuỗi ghép nên từ lặp đổi chỗ vẫn đúng', () => {
  const make = text => study.makeQuestion(study.newWord('我', 'learning', { text }), ['你'], new Map(), { kind: 'order' });
  const q = make('我的书是我的朋友买的。');
  assert.equal(q.kind, 'order');
  assert.equal([...q.options].sort().join(), dict.segment('我的书是我的朋友买的。').filter(t => t.w).map(t => t.t).sort().join());
  assert.equal(q.answer, '我的书是我的朋友买的');
  assert.notEqual(make('我去。').kind, 'order');
});
test('không có giọng đọc và không có nghĩa thì không hỏi', () => {
  assert.equal(study.makeQuestion(study.newWord('龘龘龘', 'learning'), [], new Map(), { audio: false }), null);
});
test('得 đọc děi giữ nguyên trong sổ học', () => {
  const t = dict.segment('我得走了').find(x => x.t === '得');
  assert.equal(study.pinyinOf({ w: '得', ctx: { p: dict.pinyin(t.p) } }), 'děi');
});
test('sửa bài giữ khoảng lặng của SRT và người nói gán tay', () => {
  const srt = '1\n00:00:01,000 --> 00:00:03,000\n你好\n\n2\n00:00:13,000 --> 00:00:15,000\n再见';
  const again = parseText(toText(parseText(srt)));
  assert.deepEqual(again.map(s => [s.start, s.end]), [[1, 3], [13, 15]]);
  const s = parseText('你好。再见。');
  s[1].speaker = 'A';
  assert.deepEqual(parseText(toText(s)).map(x => x.speaker), ['', 'A']);
});
test('khớp lời: có khoảng lặng, câu chưa khớp để trống', () => {
  const s = [{}, {}, {}];
  study.applyMarks(s, [{ start: 1, end: 2 }, { start: 5 }]);
  assert.deepEqual(s, [{ start: 1, end: 2 }, { start: 5, end: 10 }, { start: null, end: null }]);
});
test('nhận ra khẩu ngữ Quảng', () => {
  assert.ok(looksYue(SAMPLE_YUE.text));
  assert.ok(!SAMPLES.some(s => looksYue(s.text)));
});
test('đọc âm không nguyên âm, bỏ qua số trong chữ, Hán Việt theo cách đọc', () => {
  assert.deepEqual(dict.tones(dict.pinyin('n4')), [4]);
  assert.deepEqual(dict.tones('2026'), [0]);
  assert.equal(dict.hanViet('行', 'háng'), 'hàng');
  assert.equal(dict.hanViet('行', 'xíng'), 'hành');
  dict.setCustom({ 学电: 1 });
  assert.equal(dict.hanViet('学电'), 'học điện');
  dict.setCustom({});
});
test('bù trường thiếu của dữ liệu cũ', () => {
  const l = [{ id: 'a', sentences: [{ text: '好' }] }], w = [{ w: '好', status: 'learning' }], log = { '2026-01-01': { min: 3 } };
  store.tidy(l, w, log);
  assert.equal(l[0].page, 0);
  assert.equal(l[0].sentences[0].start, null);
  assert.ok(study.isDue(w[0]));
  assert.deepEqual(log['2026-01-01'], { min: 3, ok: 0, no: 0, add: 0, read: [] });
});
test('ngày nhật ký theo giờ máy', () => {
  assert.equal(store.dayKey(new Date(2026, 0, 5, 0, 30)), '2026-01-05');
});
test('xuất Anki không vỡ cột', () => {
  const t = study.ankiText([{ r: { w: 'yue:係', note: 'a\tb\n<i>', ctx: null }, py: 'hai⁶', hv: 'hệ', m: 'là' }]).trim().split('\n');
  assert.equal(t.length, 4);
  assert.deepEqual(t[3].split('\t'), ['係', 'hai⁶', 'hệ', 'là', '', '', 'a b &lt;i&gt;']);
});
test('màu chữ đạt tương phản WCAG AA (4,5:1) ở cả ba nền', () => {
  const css = read('css/style.css'), vars = sel => Object.fromEntries([...css.slice(css.indexOf(sel)).split('}')[0].matchAll(/--([\w-]+):\s*(#[0-9a-f]+)/gi)].map(m => [m[1], m[2]]));
  const base = vars(':root {');
  const lum = c => { c = c.length === 4 ? '#' + [...c.slice(1)].map(x => x + x).join('') : c; const [r, g, b] = [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16) / 255).map(v => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  const low = [];
  for (const [name, v] of [['light', base], ['sepia', { ...base, ...vars(':root[data-theme=sepia]') }], ['dark', { ...base, ...vars(':root[data-theme=dark]') }]]) {
    const pairs = [...['ink', 'dim', 'accent', 'good', 'bad', 'song', 'yue', 't1', 't2', 't3', 't4', 't5', 't6'].flatMap(c => [[c, 'bg'], [c, 'card']]),
      ...['new', 'l1', 'l2', 'l3', 'soft'].flatMap(b => (b === 'l1' ? [['ink', b]] : [['ink', b], ['dim', b]])), ['accent', 'soft'], ['on-accent', 'accent'], ['on-tag', 'song'], ['good', 'good-bg'], ['bad', 'bad-bg'],
      // Các biến chỉ nền tối mới đặt riêng; nền khác lấy lại từ biến trên.
      ...(v.py ? [...['bg', 'card', 'soft', 'new', 'l2', 'l3', 'btn'].map(b => ['py', b]), ['hz', 'card'], ['btn-ink', 'btn'], ['ink', 'btn'], ['accent', 'btn'], ['bad', 'btn'], ['dim', 'btn'], ['dim', 'bar'], ['accent', 'bar']] : [])];
    for (const [a, b] of pairs) { const r = ratio(v[a], v[b]); if (r < 4.5) low.push(`${name} ${a}/${b} ${r.toFixed(2)}`); }
  }
  assert.deepEqual(low, []);
});

test('tiếng Quảng: chữ đứng một mình đọc âm khẩu ngữ, trong từ ghép giữ âm của từ', () => {
  const py = s => dict.segment(s, 'yue').filter(t => t.w).map(t => dict.lookup(t.w).readings[0].p.replace(/[⁰¹²³⁴⁵⁶]/g, d => '⁰¹²³⁴⁵⁶'.indexOf(d))).join(' ');
  for (const [s, p] of [['聲', 'seng1'], ['聲音', 'sing1 jam1'], ['大聲', 'daai6 seng1'], ['歌聲', 'go1 sing1'], ['驚', 'geng1'], ['名', 'meng2'], ['命', 'meng6'], ['輕', 'heng1'], ['生命', 'sang1 ming6']]) assert.equal(py(s), p, s);
});
