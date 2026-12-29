import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseText, toText, youtubeId } from '../js/importer.js';
import * as dict from '../js/dict.js';
import * as study from '../js/study.js';
import { SAMPLES } from '../js/sample.js';

dict.loadDict(readFileSync(new URL('../data/dict.txt', import.meta.url), 'utf8'));
const cut = s => dict.segment(s).filter(t => t.w).map(t => t.t).join(' ');

test('hội thoại A/B kèm bản dịch', () => {
  const s = parseText('A: 你好！最近怎么样？ | Chào!\nB：很好。 | Tốt.');
  assert.deepEqual(s.map(x => [x.speaker, x.text, x.vi]), [['A', '你好！最近怎么样？', 'Chào!'], ['B', '很好。', 'Tốt.']]);
});
test('văn xuôi: tách câu, không nhầm "他说：" thành người nói', () => {
  const s = parseText('今天很冷。我不想出门！\n他说：“好的。”\n我们走吧。');
  assert.deepEqual(s.map(x => x.text), ['今天很冷。', '我不想出门！', '他说：“好的。”', '我们走吧。']);
  assert.ok(s.every(x => !x.speaker));
});
test('transcript YouTube dán tay, kể cả nhãn đọc màn hình', () => {
  const s = parseText('Bản chép lời\n0:00\n大家好\n0:04\n4 seconds欢迎收听\n1:02:03\n1 giờ, 2 phút, 3 giây再见');
  assert.deepEqual(s.map(x => [x.start, x.end, x.text]), [[0, 4, '大家好'], [4, 3723, '欢迎收听'], [3723, 3728, '再见']]);
});
test('SRT song ngữ và VTT có người nói', () => {
  const a = parseText('1\r\n00:00:01,500 --> 00:00:03,000\r\n你好\r\nXin chào\r\n\r\n2\r\n00:00:03,000 --> 00:00:05,000\r\n再见\r\n');
  assert.deepEqual(a.map(x => [x.start, x.end, x.text, x.vi]), [[1.5, 3, '你好', 'Xin chào'], [3, 5, '再见', '']]);
  const b = parseText('WEBVTT\n\n00:01.000 --> 00:02.000\n<v 小明>你好</v>\n\n00:02.000 --> 00:03.000\n<v 小红>你好啊</v>');
  assert.deepEqual(b.map(x => [x.speaker, x.text]), [['小明', '你好'], ['小红', '你好啊']]);
});
test('sửa bài không làm mất dữ liệu', () => {
  for (const t of [SAMPLES[0].text, SAMPLES[1].text, '[0:05.250] A: 你好 | Chào\n[1:00:07] B: 再见 | Tạm biệt']) {
    const s = parseText(t);
    assert.deepEqual(parseText(toText(s)), s);
  }
});
test('nhận link YouTube', () => {
  for (const u of ['https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=3', 'https://youtube.com/watch?app=desktop&v=dQw4w9WgXcQ', 'https://youtu.be/dQw4w9WgXcQ?si=x', 'https://m.youtube.com/shorts/dQw4w9WgXcQ']) assert.equal(youtubeId(u), 'dQw4w9WgXcQ');
  assert.equal(youtubeId('https://example.com'), '');
});
test('tách từ', () => {
  assert.equal(cut('研究生命的意义'), '研究 生命 的 意义');
  assert.equal(cut('我还没想好，你呢？'), '我 还 没 想 好 你 呢');
  assert.equal(cut('有了两个人'), '有 了 两 个 人');
  assert.equal(cut('他和妻子一起来'), '他 和 妻子 一起 来');
  assert.equal(cut('山上的风景'), '山 上 的 风景');
  assert.equal(cut('天气预报说星期六会下雨'), '天气预报 说 星期六 会 下雨');
});
test('得 đọc theo ngữ cảnh', () => {
  const p = s => dict.segment(s).find(t => t.t === '得').p;
  assert.equal(p('我得陪妈妈'), 'dei3');
  assert.equal(p('他跑得很快'), undefined);
});
test('từ gợi ý hợp trình độ bài', () => {
  const l = { sentences: parseText(SAMPLES[0].text) };
  const ws = study.suggestWords(study.lessonStats(study.lessonTokens(l), new Map()));
  assert.equal(ws.length, 10);
  assert.ok(!ws.some(w => ['我', '的', '了', '你'].includes(w)), ws.join());
});
test('phồn thể dùng chung khóa với giản thể', () => assert.equal(dict.segment('銀行')[0].w, '银行'));
test('ghép và tách từ tùy chỉnh', () => {
  dict.setCustom({ 小雨: 1, 下雨天: 1 }, ['天气预报']);
  assert.equal(cut('小雨喜欢下雨天的天气预报'), '小雨 喜欢 下雨天 的 天气 预报');
  dict.setCustom();
});
test('từ đa âm lấy nghĩa thông dụng', () => {
  assert.equal(dict.pinyin(dict.lookup('告诉').readings[0].p), 'gào su');
  assert.equal(dict.pinyin(dict.lookup('妻子').readings[0].p), 'qī zi');
  assert.match(dict.shortMeaning('女人'), /phụ nữ|đàn bà/);
  assert.match(dict.shortMeaning('老公'), /chồng/);
  assert.equal(dict.shortMeaning('告诉'), 'nói cho biết; bảo');
});
test('pinyin', () => {
  assert.equal(dict.pinyin('lu:4 xing2'), 'lǜ xíng');
  assert.equal(dict.pinyin('gui4 liu2 xue2 Dou1'), 'guì liú xué Dōu');
  assert.equal(dict.pinyin(dict.lookup('东西').readings[0].p), 'dōng xi');
  assert.equal(dict.pinyin(dict.lookup('还').readings[0].p), 'hái');
});
test('FSRS: đúng dời lịch, luyện sớm không đổi, sai kéo về', () => {
  const now = new Date('2026-01-01T00:00:00Z');
  const r = study.newWord('朋友', 'learning'); r.card.due = now;
  const a = study.grade(r, true, now);
  assert.ok(a.card.due > now);
  assert.equal(study.grade(a, true, now), a);
  const stored = structuredClone(a);
  assert.ok(study.grade(stored, false, now).card.stability < a.card.stability);
});
test('mọi câu hỏi có các lựa chọn khác nhau, đúng một đáp án', () => {
  const words = new Map();
  for (const smp of SAMPLES) {
    const l = { sentences: parseText(smp.text) }, st = study.lessonStats(study.lessonTokens(l), words);
    const pool = [...st.count.keys()];
    for (const w of pool) for (const kind of Object.keys(study.KINDS)) {
      const text = l.sentences.find(s => dict.segment(s.text).some(t => t.w === w)).text;
      const q = study.makeQuestion(study.newWord(w, 'learning', { text }), pool, words, { kind });
      if (q.kind === 'order') continue; // kiểm tra riêng trong features.test.js
      assert.equal(new Set(q.options).size, q.options.length, `${w} ${q.kind} ${q.options}`);
      // Từ có nhiều cách đọc đúng (好) có thể chỉ còn 2 phương án nhiễu về thanh.
      assert.ok(q.options.length >= (q.kind === 'pinyin' ? 3 : 4), `${w} ${q.kind} ${q.options}`);
      assert.equal(q.options.filter(o => o === q.answer).length, 1);
      assert.ok(q.options.every(Boolean));
    }
  }
});

test('lời dẫn 我说：“…” không bị hiểu là tên người nói', () => {
  const t = '我问AI：“吃什么？”\n它说：“吃鱼。”\n我说：“太贵了。”';
  assert.deepEqual(parseText(t).map(x => [x.speaker, x.text]), t.split('\n').map(x => ['', x]));
  assert.deepEqual(parseText('小明：“你好。”\n小红：“你好啊。”').map(x => x.speaker), ['小明', '小红']);
});
