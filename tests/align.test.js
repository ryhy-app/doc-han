import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCaptions, align, match, units, unitAt } from '../js/align.js';
import { parseText, toText } from '../js/importer.js';
import { applyMarks } from '../js/study.js';

const near = (a, b, d = 0.6) => assert.ok(Math.abs(a - b) <= d, `${a} ≠ ${b}`);

test('đọc bản chép lời YouTube, bỏ [音乐] và nhãn giây', () => {
  const c = parseCaptions('0:00\n[音乐]\n0:05\n5 giây\n大家好 欢迎\n0:09\n9 giây\n今天我们聊天气\n');
  assert.deepEqual(c.map(x => x.text), ['大家好 欢迎', '今天我们聊天气']);
  near(c[0].start, 5.3, 0.01); near(c[0].end, 9.3, 0.01);
  assert.deepEqual(parseCaptions('你好\n再见'), []);
});

test('gắn mốc khi phụ đề ngắt dòng khác, sai chữ, là phồn thể', () => {
  const s = parseText('A: 你好，今天天气怎么样？\nB: 今天天气很好，我们去公园吧。\nA: 好的，走吧！');
  const c = parseCaptions('0:10\n你好今天天氣\n0:12\n怎麼樣今天天汽很好\n0:16\n我們去公園吧\n0:20\n好的走吧');
  const trad = { 氣: '气', 麼: '么', 樣: '样', 們: '们', 園: '园' };
  const r = align(s, c, { same: x => trad[x] || x });
  assert.ok(r.rate > 0.9); assert.equal(r.guessed, 0);
  near(r.marks[0].start, 10.3); near(r.marks[1].start, 13.5); near(r.marks[2].start, 20.3);
  near(r.marks[1].t[6], 16.3); // 我 nằm ở dòng phụ đề sau
  r.marks.forEach(m => m.t.forEach((t, k) => assert.ok(!k || t >= m.t[k - 1])));
});

test('câu thiếu trong phụ đề được ước lượng, mọi câu đều có mốc tăng dần', () => {
  const s = parseText('开场白没有字幕。\n我昨天去了银行。\n这一句字幕漏掉了。\n然后回家做饭。\n最后一句也没有。');
  const r = align(s, parseCaptions('0:10\n我昨天去了银行\n0:20\n然后回家做饭'));
  assert.equal(r.guessed, 3);
  r.marks.forEach((m, i) => { assert.ok(m.start >= 0 && m.end > m.start); if (i) assert.ok(m.start >= r.marks[i - 1].start); });
  assert.ok(r.marks[2].start > 12 && r.marks[2].start < 20);
});

test('bài khác hẳn thì tỉ lệ khớp thấp', () => {
  const r = align(parseText('我喜欢喝咖啡。\n他每天跑步。'), parseCaptions('0:01\n股票市场大幅下跌\n0:05\n专家建议谨慎投资'));
  assert.ok(r.rate < 0.3);
});

test('điệp khúc lặp lại khớp đúng thứ tự', () => {
  const s = parseText('月亮代表我的心\n轻轻的一个吻\n月亮代表我的心').map(x => ({ ...x }));
  const r = align(s, parseCaptions('0:10\n月亮代表我的心\n0:20\n轻轻的一个吻\n0:30\n月亮代表我的心'), { song: true });
  near(r.marks[0].start, 10.3); near(r.marks[1].start, 20.3); near(r.marks[2].start, 30.3);
});

test('bài dài một giờ vẫn khớp nhanh và đúng', () => {
  let seed = 7; const rnd = n => (seed = (seed * 48271) % 2147483647) % n;
  const chars = Array.from({ length: 15000 }, () => String.fromCodePoint(0x4e00 + rnd(600)));
  const heard = chars.map(c => (rnd(10) ? c : '错')), t0 = Date.now(), pairs = match(chars, heard);
  assert.ok(pairs.length > 12500 && pairs.every(([i, j]) => Math.abs(i - j) < 4));
  assert.ok(Date.now() - t0 < 5000);
});

test('vị trí chữ đang đọc', () => {
  assert.deepEqual(units('我3点OK，走'), ['我', '3', '点', 'OK', '走']);
  const s = { text: '你好吗', start: 1, end: 4, t: [1, 2, 3] };
  assert.deepEqual([0.5, 1, 2.5, 3.5, 4].map(t => unitAt(s, t)), [-1, 0, 1, 2, 3]);
  // Không có mốc từng chữ: chia đều, phần dư là khoảng lặng.
  const p = { text: '你好吗', start: 0, end: 10 };
  assert.deepEqual([0, 0.5, 1.3].map(t => unitAt(p, t)), [0, 1, 3]);
});

test('sửa bài sau khi khớp không mất câu hay mốc', () => {
  const s = parseText('你好。今天好吗？\n我很好。');
  applyMarks(s, align(s, parseCaptions('0:03\n你好今天好吗\n0:08\n我很好')).marks);
  assert.ok(s.every(x => x.t.length === units(x.text).length));
  const again = parseText(toText(s));
  assert.deepEqual(again.map(x => [x.text, x.start, x.end]), s.map(x => [x.text, x.start, x.end]));
  applyMarks(s, [{ start: 1 }]);
  assert.ok(!('t' in s[0]));
});
