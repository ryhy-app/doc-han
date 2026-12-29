import test from 'node:test';
import assert from 'node:assert/strict';
import { applyEdit } from '../js/study.js';
import { translatePrompt, readTranslation, viOf } from '../js/analysis.js';

const l = { title: 'Bài', kind: 'text', sentences: [{ text: '我喝茶。' }, { text: '他喜欢苹果。' }] };
test('prompt nêu rõ phần nào là trọn câu', () => {
  const p = translatePrompt(l, [{ i: 0, text: '我喝茶。', full: true }, { i: 1, text: '喜欢', full: false }]);
  assert.match(p, /1\. 我喝茶。\n2\. 喜欢 \(một phần của câu: 他喜欢苹果。\)$/);
});
test('đọc kết quả dịch', () => {
  assert.deepEqual([...readTranslation('Đây là bản dịch:\n1. Tôi uống trà.\n**2.** Thích', 2)], [[0, 'Tôi uống trà.'], [1, 'Thích']]);
  assert.deepEqual([...readTranslation('Tôi uống trà.', 1)], [[0, 'Tôi uống trà.']]);
  assert.equal(readTranslation('Tôi uống trà.', 2).size, 0);
  assert.deepEqual([...readTranslation('1. Xong\n2. Đang dở', 2, true)], [[0, 'Xong']]);
  assert.equal(readTranslation('7. Lạc', 2).size, 0);
});
test('sửa bài vẫn giữ bản dịch nhanh của câu không đổi, đổi ngôn ngữ thì bỏ', () => {
  const s = (text, tr) => ({ text, vi: '', start: null, end: null, ...(tr && { tr }) }), x = { sentences: [s('你好', 'Xin chào'), s('再见', 'Tạm biệt')] };
  applyEdit(x, { sentences: [s('你好'), s('再见了')] });
  assert.deepEqual(x.sentences.map(v => v.tr), ['Xin chào', undefined]);
  applyEdit(x, { lang: 'yue' });
  assert.equal(x.sentences[0].tr, undefined);
});
test('thứ tự ưu tiên bản dịch', () => {
  assert.equal(viOf({ vi: '', tr: 'nhanh' }), 'nhanh');
  assert.equal(viOf({ vi: '', ai: { vi: 'kỹ' }, tr: 'nhanh' }), 'kỹ');
  assert.equal(viOf({ vi: 'của tôi', ai: { vi: 'kỹ' }, tr: 'nhanh' }), 'của tôi');
});
