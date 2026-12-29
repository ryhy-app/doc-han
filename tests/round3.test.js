import test from 'node:test';
import assert from 'node:assert/strict';
import { parseText, toText } from '../js/importer.js';
import { parseSong, songToText } from '../js/song.js';
import { keepGaps, unitAt } from '../js/align.js';
import { applyEdit } from '../js/study.js';

const cue = (start, end, text) => ({ start, end, text });
const line = (text, start, end, x = {}) => ({ text, start, end, vi: '', speaker: '', ...x });

test('bài khớp dở (có câu chưa có mốc) sửa xong vẫn đủ câu và đủ mốc', () => {
  const s = Array.from({ length: 9 }, (_, i) => line('第' + '一二三四五六七八九'[i] + '句话', i ? null : 1, i ? null : 3, { vi: 'câu ' + i, para: i }));
  for (const [to, from] of [[toText, parseText], [songToText, t => parseSong(t).sentences]]) {
    assert.deepEqual(from(to(s)).map(x => [x.text, x.vi, x.start, x.end]), s.map(x => [x.text, x.vi, x.start, x.end]));
    const mid = s.map((x, i) => (i === 4 ? { ...x, start: 20, end: 22 } : x));
    assert.deepEqual(from(to(mid)).map(x => [x.text, x.start, x.end]), mid.map(x => [x.text, x.start, x.end]));
  }
  // Cùng một đoạn, không có bản dịch: câu chưa có mốc không bị nối vào câu có mốc.
  const p = [line('你好。', 1, 3, { para: 0 }), line('再见。', null, null, { para: 0 })];
  assert.deepEqual(parseText(toText(p)).map(x => [x.text, x.start]), [['你好。', 1], ['再见。', null]]);
});
test('một dòng văn bản có giờ giấc không bị hiểu là mốc thời gian', () => {
  assert.deepEqual(parseText('8:30上课。9:00考试。').map(s => [s.text, s.start]), [['8:30上课。', null], ['9:00考试。', null]]);
  assert.equal(parseText('[0:05] 你好')[0].start, 5);
});
test('AI sửa chữ nhận dạng sai thì vẫn giữ đúng lúc hết câu', () => {
  const end = (ai, src) => keepGaps(parseText(ai), src).map(s => s.end);
  assert.deepEqual(end('[0:00] 请坐。\n[0:10] 再见。', [cue(0, 1, '请'), cue(1, 3, '做'), cue(10, 12, '再见')]), [3, 12]);
  assert.deepEqual(end('[0:00] 是。\n[0:10] 再见。', [cue(0, 1, '市'), cue(10, 12, '再见')]), [1, 12]);
  assert.deepEqual(end('[0:00] 你好朋友。\n[0:25] 再见。', [cue(0, 2, '你好'), cue(2, 4, '朋有'), cue(5, 25, '[音乐]'), cue(25, 27, '再见')]), [4, 27]);
  assert.deepEqual(end('[0:00] 你好。\n[0:10] 再见。', [cue(0, 2, '你好'), cue(5, 9, '音乐'), cue(10, 12, '再见')]), [2, 12]);
});
test('câu gộp qua chỗ im tiếng: karaoke chờ tới lúc nói tiếp', () => {
  const [s] = keepGaps(parseText('[0:00] 你好朋友，再见。'), [cue(0, 2, '你好朋友'), cue(10, 12, '再见')]);
  assert.equal(s.end, 12);
  assert.equal(unitAt(s, 5), 3);
  assert.equal(unitAt(s, 10.1), 4);
  const [x] = keepGaps(parseText('[0:00] 你好朋友，再见。'), [cue(0, 2, '你好朋友'), cue(2.3, 4, '再见')]);
  assert.equal(x.t, undefined); // nói liền thì giữ cách chạy chữ như cũ
});
test('sửa bài chỉ đổi phần người dùng đổi', () => {
  const x = () => ({ title: 'cũ', lang: 'cmn', page: 0, sentences: [line('你好', 0, 2, { t: [0, 1.8], ai: { vi: 'chào' }, vi: 'mới' }), line('再见', null, null)] });
  let l = x(); applyEdit(l, { title: 'tên' });
  assert.equal(l.title, 'tên'); assert.deepEqual(l.sentences, x().sentences);
  l = x(); applyEdit(l, { sentences: [line('你好。', 0, 2), line('你好', 0, 2)] });
  assert.deepEqual(l.sentences.map(s => [s.t, s.ai?.vi]), [[[0, 1.8], undefined], [[0, 1.8], 'chào']]);
  l = x(); applyEdit(l, { lang: 'yue' });
  assert.ok(!l.sentences[0].ai && l.sentences[0].t);
});
