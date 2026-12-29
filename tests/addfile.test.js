import test from 'node:test';
import assert from 'node:assert/strict';
import { readLessons, importData } from '../js/store.js';

let n = 0;
const id = () => 'moi' + ++n, s = text => ({ text, start: 1, end: 2, t: [0] });
const file = (app, lessons) => JSON.stringify({ app, lessons, words: [], settings: {} });

test('thêm bài từ file: id mới, giữ mốc, bỏ bài đã xóa và tiến độ đọc cũ', () => {
  const [l, ...rest] = readLessons(file('doc-han', [{ id: 'cu', title: '歌', kind: 'song', lang: 'yue', youtube: 'abc', page: 3, opened: 9, shift: 0.3, sentences: [s('你好')] }, { id: 'x', deleted: 5, sentences: [s('再见')] }]), id);
  assert.equal(rest.length, 0);
  assert.match(l.id, /^moi/);
  assert.deepEqual([l.page, l.opened, l.lang, l.kind, l.shift, l.sentences[0].t, l.sentences[0].vi], [0, undefined, 'yue', 'song', 0.3, [0], '']);
});
test('thêm bài từ file: từ chối file lạ', () => {
  for (const x of ['{}', '[]', 'null', file('khac', []), file('doc-han', [{ id: 'a', sentences: [] }]), file('doc-han', [null])]) assert.throws(() => readLessons(x, id), /không phải file bài/);
});
test('file chỉ có bài không dùng được để khôi phục, tránh xóa sạch dữ liệu', async () => {
  await assert.rejects(importData(file('doc-han-bai', [{ id: 'a', sentences: [s('你好')] }])), /Thêm bài từ file/);
});
