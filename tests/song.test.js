import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseSong, songToText } from '../js/song.js';
import * as dict from '../js/dict.js';
import * as study from '../js/study.js';
import * as ai from '../js/analysis.js';

dict.loadDict(readFileSync(new URL('../data/dict.txt', import.meta.url), 'utf8'));

// Lời tự đặt cho mục đích thử.
const LRC = '[ti:小船]\n[ar:测试]\n[00:00.50]作词：某人\n[00:10.00][00:30.50]风吹过我的小船\n[00:14.20]风吹过我的小船\n[00:18.00]\n[00:34.00]我得回家了\n[00:34.00]Tôi phải về nhà rồi';
const mk = text => ({ kind: 'song', title: 't', sentences: parseSong(text).sentences });
const reply = (l, fix = x => x) => ai.pending(l).slice(0, ai.BATCH).map((s, k) => JSON.stringify(fix({
  i: k + 1, vi: 'dịch', g: 'ngữ pháp', n: '',
  w: dict.segment(s.text).filter(t => t.w).map(t => [t.t, dict.pinyin(dict.lookup(t.w).readings[0].p), 'nghĩa ' + t.t]),
}, k))).join('\n');

test('LRC: mốc lặp, câu lặp, dòng trống, tác giả, song ngữ', () => {
  const r = parseSong(LRC);
  assert.equal(r.title, '小船 – 测试');
  assert.deepEqual(r.sentences.map(s => [s.start, s.end, s.text, s.vi]), [
    [10, 14.2, '风吹过我的小船', ''], [14.2, 18, '风吹过我的小船', ''],
    [30.5, 34, '风吹过我的小船', ''], [34, 39, '我得回家了', 'Tôi phải về nhà rồi']]);
});
test('LRC: mốc [mm:ss:xx] và offset', () => {
  assert.deepEqual(parseSong('[offset:500]\n[01:02:50]你好\n[01:05:00]再见').sentences.map(s => s.start), [62, 64.5]);
});
test('lời thường: khổ, song ca, nhãn đoạn, không cắt câu', () => {
  const r = parseSong('[Chorus]\n男：风来了！雨来了\n女：我还在\n\n【副歌】\n一起走 | cùng đi\n\n\n再见');
  assert.deepEqual(r.sentences.map(s => [s.speaker, s.para, s.text, s.vi]), [
    ['男', 0, '风来了！雨来了', ''], ['女', 0, '我还在', ''], ['', 1, '一起走', 'cùng đi'], ['', 2, '再见', '']]);
});
test('sửa bài hát không mất dữ liệu', () => {
  for (const t of [LRC, '男: 风来了\n女: 雨来了 | mưa\n\n再见']) {
    const s = parseSong(t).sentences;
    assert.deepEqual(parseSong(songToText(s)).sentences, s);
  }
});
test('điệp khúc chỉ tính một lần trong thống kê và prompt', () => {
  const l = mk(LRC), st = study.lessonStats(study.lessonTokens(l), new Map());
  assert.equal(st.count.get('小船') || st.count.get('船'), 1);
  assert.equal(ai.pending(l).length, 2);
  assert.match(ai.buildPrompt(l), /1\. 风吹过我的小船\n2\. 我得回家了$/);
});
test('áp kết quả AI cho mọi câu lặp, kể cả khi bọc ``` và bị cắt cuối', () => {
  const l = mk(LRC);
  const r = ai.applyResult(l, 'Đây là kết quả:\n```json\n' + reply(l) + '\n{"i":3,"w":[["风","f');
  assert.deepEqual(r, { ok: 2, bad: 0, doubt: 0 });
  assert.ok(l.sentences.every(s => s.ai));
  assert.equal(ai.pending(l).length, 0);
  assert.match(study.lessonTokens(l)[0].find(t => t.w).m, /^nghĩa 风/);
});
test('nhận cả mảng JSON lồng trong object', () => {
  const l = mk(LRC);
  assert.equal(ai.applyResult(l, JSON.stringify({ data: reply(l).split('\n').map(x => JSON.parse(x)) }, null, 2)).ok, 2);
});
test('từ chối câu bị AI sửa chữ, và kết quả của bài khác', () => {
  const l = mk(LRC);
  const r = ai.applyResult(l, reply(l, (o, k) => { if (!k) o.w[0][0] = '凤'; return o; }));
  assert.deepEqual([r.ok, r.bad, ai.pending(l).length], [1, 1, 1]);
  const other = mk('今天很冷\n明天下雨');
  assert.equal(ai.applyResult(other, reply(mk(LRC))).ok, 0);
  assert.ok(other.sentences.every(s => !s.ai));
});
test('đánh dấu pinyin lạ, chấp nhận thanh nhẹ, biến điệu và nhi hóa', () => {
  for (const [w, p] of [['得', 'děi'], ['一个', 'yí gè'], ['不是', 'bú shì'], ['东西', 'dōng xi'], ['这儿', 'zhèr'], ['银行', 'yínháng'], ['绿', 'lǜ']]) assert.ok(ai.pinyinOk(w, p), w + p);
  for (const [w, p] of [['妈妈', 'mǎ ma'], ['我', 'nǐ'], ['风', 'fěng']]) assert.ok(!ai.pinyinOk(w, p), w + p);
});
test('giữ dấu câu và chữ Latin khi ghép từ', () => {
  assert.deepEqual(ai.align('嘿，baby！ 我穿T恤。', [['嘿'], ['我'], ['穿'], ['T恤']]).map(x => x.t), ['嘿', '，baby！ ', '我', '穿', 'T恤', '。']);
  assert.equal(ai.align('我爱你', [['我'], ['爱']]), null);
});
test('trắc nghiệm dùng nghĩa và cách đọc theo ngữ cảnh', () => {
  const rec = study.newWord('得', 'learning', { text: '我得回家了', m: 'phải', p: 'děi' }), words = new Map([['得', rec]]);
  assert.equal(study.makeQuestion(rec, [], words, { kind: 'meaning' }).answer, 'phải');
  assert.equal(study.pinyinOf(rec), 'děi');
  const q = study.makeQuestion(rec, [], words, { kind: 'pinyin' });
  assert.equal(q.kind, 'pinyin');
  assert.equal(q.answer, 'děi');
});
