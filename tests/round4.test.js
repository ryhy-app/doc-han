// Các lỗi tìm thấy ở vòng soát ngày 29/12/2026.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as dict from '../js/dict.js';
import * as study from '../js/study.js';
import { parseText, toText } from '../js/importer.js';
import { parseSong, songToText } from '../js/song.js';
import { parseCaptions } from '../js/align.js';
import { readTranslation } from '../js/analysis.js';

dict.loadDict(readFileSync(new URL('../data/dict.txt', import.meta.url), 'utf8'));

test('sửa bài có mốc không mất câu lặp liền nhau; phụ đề VTT lặp vẫn bị gộp', () => {
  const s = parseText('[0:01] 好的\n[0:03] 好的\n[0:05] 再见');
  assert.equal(s.length, 3);
  assert.equal(parseText(toText(s)).length, 3);
  assert.equal(parseText('WEBVTT\n\n00:01.000 --> 00:02.000\n你好\n\n00:02.000 --> 00:03.000\n你好\n\n00:09.000 --> 00:10.000\n你好').length, 2);
});
test('tên người nói đã biết vẫn được nhận ra khi ít dòng có nhãn', () => {
  const s = parseText('小明: 你好。\n小红: 好。');
  s[0].speaker = '';
  s.push({ ...s[0], text: '走吧。', para: 2 }, { ...s[0], text: '再见。', para: 3 });
  const r = parseText(toText(s), ['小红']);
  assert.deepEqual(r.map(x => [x.speaker, x.text]), [['', '你好。'], ['小红', '好。'], ['', '走吧。'], ['', '再见。']]);
});
test('bài hát có mốc giữ các khổ khi sửa; LRC cách dòng không thành mỗi dòng một khổ', () => {
  const s = parseSong('风来了\n雨来了\n\n我还在\n你走了').sentences.map((x, i) => ({ ...x, start: i * 5, end: i * 5 + (i === 1 ? 3 : 5) }));
  assert.deepEqual(parseSong(songToText(s)).sentences.map(x => [x.para, x.start, x.end]), [[0, 0, 5], [0, 5, 8], [1, 10, 15], [1, 15, 20]]);
  assert.deepEqual(parseSong('[00:01.00]风来了\n\n[00:02.00]雨来了\n\n[00:03.00]我还在').sentences.map(x => x.para), [0, 0, 0]);
});
test('lời hát có dấu hai chấm không bị coi là dòng tác giả', () => {
  const keep = ['鼓起勇气对你说：我爱你', '曲终人散时：再见', '和声细语：你好'];
  assert.deepEqual(parseSong(keep.join('\n')).sentences.map(s => s.text), keep);
  for (const x of ['作词：某人', '词/曲：某人', '鼓手：某人', '录音师：某人', '混音工程师：某人', '制作人 Producer：某人', '吉他 Guitar: 某人', 'OP：某公司', '和声编写：某人', '发行公司：某某']) assert.equal(parseSong(x + '\n你好').sentences.length, 1, x);
});
test('khớp lời đọc LRC giống trang nạp bài hát', () => {
  const at = (t, song) => parseCaptions(t, song).map(r => +r.start.toFixed(2));
  assert.deepEqual(at('[00:12:34]你好\n[00:15:20]再见', true), [12.34, 15.2]);
  assert.deepEqual(at('[00:12:84]你好\n[00:15:20]再见'), [12.84, 15.2]);
  assert.deepEqual(at('[offset:500]\n[00:10.50][00:30.50]你好\n[00:20.50]再见'), [10, 20, 30].map(x => x));
  assert.deepEqual(at('[00:12:34]你好\n[00:15:20]再见').map(Math.floor), [754, 920]); // podcast ghi giờ:phút:giây
});
test('得 nghĩa là "được, mắc" không đọc děi', () => {
  const p = s => dict.segment(s).find(t => t.t === '得')?.p;
  for (const s of ['我得了第一名', '他得了感冒', '他得癌症了', '我得冠军了', '他得过奖']) assert.equal(p(s), undefined, s);
  for (const s of ['我得走了', '你得去医院', '我们得回家']) assert.equal(p(s), 'dei3', s);
});
test('nghe chọn từ: không có đáp án đồng âm với âm đang phát', () => {
  const rec = study.newWord('长', 'learning', { text: '他长大了', p: 'zhǎng' });
  for (let i = 0; i < 50; i++) {
    const q = study.makeQuestion(rec, ['掌', '涨', '大', '人', '书'], new Map(), { kind: 'listenWord' });
    assert.ok(!q.options.includes('掌') && !q.options.includes('涨'), q.options.join());
  }
});
test('xuất Anki: dấu nháy kép không mở ô trích dẫn', () => {
  const t = study.ankiText([{ r: { w: '好', note: '', ctx: { text: '"你好！' } }, py: 'hǎo', hv: '', m: '' }]);
  assert.ok(!t.includes('"') && t.includes('&quot;你好！'));
});
test('phụ đề kèm dòng pinyin: pinyin không bị coi là bản dịch', () => {
  const cue = x => 'WEBVTT\n\n00:01.000 --> 00:02.000\n' + x + '\n大家好';
  assert.equal(parseText(cue('Dàjiā hǎo'))[0].vi, '');
  assert.equal(parseText(cue('Chào mọi người, đã lâu không gặp'))[0].vi, 'Chào mọi người, đã lâu không gặp');
});
test('đọc bản dịch có xuống dòng kiểu Windows', () => {
  assert.deepEqual([...readTranslation('1. Xin chào\r\n2. Tạm biệt\r\n', 2)], [[0, 'Xin chào'], [1, 'Tạm biệt']]);
});
test('得 "phải" trước động từ có 病, 奖 hoặc 第一 vẫn đọc děi', () => {
  for (const s of ['我得看病', '我得领奖', '我得第一时间告诉你']) assert.equal(dict.segment(s).find(t => t.t === '得')?.p, 'dei3', s);
});
test('bài hát có khổ một câu vẫn giữ khổ; lời mở đầu bằng từ tiếng Anh không bị bỏ', () => {
  const s = parseSong('风来了\n\n雨来了\n我还在\n\n你走了\n再见').sentences.map((x, i) => ({ ...x, start: i * 5, end: i * 5 + 5 }));
  assert.deepEqual(parseSong(songToText(s)).sentences.map(x => x.para), [0, 1, 1, 2, 2]);
  assert.deepEqual(parseSong('[00:01.00]风来了\n[00:01.00]Gió\n\n[00:02.00]雨来了\n[00:02.00]Mưa\n\n[00:03.00]我还在\n[00:03.00]Tôi').sentences.map(x => [x.para, x.vi]), [[0, 'Gió'], [0, 'Mưa'], [0, 'Tôi']]);
  assert.equal(parseSong('Open: 打开\nSpring: 春天').sentences.length, 2);
});
test('khớp lời: LRC song ngữ cùng mốc có thời lượng, câu chưa có mốc bị bỏ', () => {
  const r = parseCaptions('[offset:500]\n[00:10.50]你好\n[00:10.50]Xin chào\n[--:--] 朋友\n[00:20.50]再见');
  assert.deepEqual(r.map(x => [x.start, x.end, x.text]), [[10, 20, '你好'], [20, 25, '再见']]);
});
