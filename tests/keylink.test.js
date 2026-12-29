import test from 'node:test';
import assert from 'node:assert/strict';
import { makeLink, readLink, catchKey, takeKey } from '../js/keylink.js';

const KEY = 'AIzaSy-TEST_only.0123456789abcdef';
test('link chuyển khóa: khóa chỉ nằm sau dấu #, localhost trỏ tới bản web', () => {
  const u = new URL(makeLink(KEY, new URL('http://localhost:8080/#/settings/ai')));
  assert.equal(u.origin + u.pathname, 'https://ryhy-app.github.io/doc-han/');
  assert.equal(u.search, ''); assert.equal(u.hash, '#khoa=' + KEY);
  assert.equal(makeLink(KEY, new URL('https://vi-du.vn/app/?a=1#/x')), 'https://vi-du.vn/app/#khoa=' + KEY);
});
test('ô khóa nhận cả link lẫn khóa', () => {
  assert.equal(readLink(` ${makeLink(KEY, new URL('http://localhost/'))}\n`), KEY);
  assert.equal(readLink(` ${KEY} `), KEY);
  assert.equal(readLink(`Link: https://a.vn/#khoa=${KEY} nhé`), KEY);
});
test('nhận khóa: xóa khỏi địa chỉ ngay, lấy được đúng một lần, bỏ khóa hỏng', () => {
  const seen = [];
  globalThis.history = { replaceState: (a, b, u) => { seen.push(u); location.hash = u; } };
  globalThis.location = { hash: '#khoa=' + KEY };
  catchKey(); assert.deepEqual(seen, ['#/settings/ai']); assert.equal(takeKey(), KEY); assert.equal(takeKey(), null);
  globalThis.sentKey = '#khoa=' + KEY; catchKey(); assert.equal(takeKey(), KEY); assert.equal(sentKey, '');
  location.hash = '#khoa=<script>'; catchKey(); assert.equal(seen.length, 2); assert.equal(takeKey(), '<script>'); // aiSection kiểm tra rồi báo hỏng
  location.hash = '#/words'; catchKey(); assert.equal(seen.length, 2);
});
