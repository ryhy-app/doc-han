import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { parseExplore } from '../js/importer.js';
import { loadDict, loadYue } from '../js/dict.js';
import * as study from '../js/study.js';

loadDict(readFileSync(new URL('../data/dict.txt', import.meta.url), 'utf8'));
loadYue(readFileSync(new URL('../data/dict-yue.txt', import.meta.url), 'utf8'));
const all = parseExplore(readFileSync(new URL('../data/explore.txt', import.meta.url), 'utf8'));
const texts = all.filter(m => m.kind !== 'song' && m.lang !== 'yue');
const songs = all.filter(m => m.kind === 'song');

test('khám phá: mọi bài đủ thông tin, bài đọc có bản dịch và bài hát giữ đúng mốc', () => {
  assert.equal(new Set(all.map(m => m.id)).size, all.length);
  for (const m of all) {
    assert.ok(m.title && m.topic && ['du', 'voa', 'gv', 'goc', 'rieng'].includes(m.src), m.id);
    if (m.src !== 'goc' || m.ref) assert.match(m.url, /^https:\/\//, m.id);
    if (m.src === 'du' || m.src === 'gv') assert.ok(m.by, m.id);
    if (m.src === 'goc') assert.equal(!!m.ref, !!m.url, m.id);
    assert.ok(m.sentences.length >= 6, m.id);
    if (m.kind === 'song') {
      assert.match(m.youtube || '', /^[\w-]{11}$/, m.id);
      let prev = -1;
      for (const s of m.sentences) {
        assert.ok(Number.isFinite(s.start) && Number.isFinite(s.end) && s.end > s.start, `${m.id}: ${s.text}`);
        assert.ok(s.start >= prev, `${m.id}: mốc lùi lại ở ${s.text}`);
        prev = s.start;
      }
    } else {
      for (const s of m.sentences) { assert.ok(s.vi, `${m.id}: ${s.text}`); assert.doesNotMatch(s.vi, /\p{Script=Han}/u); assert.equal(s.start, null); }
      if (m.src !== 'du' && m.id !== 'de-nar') assert.ok(m.sentences.every(s => !s.speaker), m.id);
    }
  }
});
test('khám phá: bài hát tiếng Quảng 白日梦醒 đủ lời, link YouTube và mốc thời gian', () => {
  const b = songs.find(m => m.id === 'yue-bairimengxing');
  assert.ok(b);
  assert.equal(b.title, '白日梦醒');
  assert.equal(b.lang, 'yue');
  assert.equal(b.youtube, '0EBMcY30Usk');
  assert.equal(b.shift, 0);
  assert.equal(b.sentences.length, 42);
  assert.equal(b.sentences[0].text, '懦弱是我吗 笨拙是我吗');
  assert.equal(b.sentences[0].start, 18.176);
  assert.equal(b.sentences[0].end, 22.077);
  assert.equal(b.sentences.at(-1).text, '心网恢恢谁被困');
  assert.equal(b.sentences.at(-1).end, 208.486);
  const st = study.lessonStats(study.lessonTokens(b), new Map());
  assert.ok(st.total > 50);
});
test('khám phá: bản dễ thấp cấp hơn bản khó, bài tiếng Phổ thông nào cũng có cấp HSK', () => {
  const lv = f => Object.fromEntries(texts.map(m => [m.id, study.lessonLevel(study.lessonStats(study.lessonTokens(m), new Map()).count, f)]));
  for (const f of ['hsk2', 'hsk3']) {
    const l = lv(f);
    for (const [id, v] of Object.entries(l)) { assert.ok(v, id); if (id.endsWith('-1')) assert.ok(v < l[id.slice(0, -1) + 2], `${f} ${id}`); }
  }
});
test('khám phá: có đủ bài cho người mới (HSK 3.0 cấp 1 và 2)', () => {
  const n = k => texts.filter(m => study.lessonLevel(study.lessonStats(study.lessonTokens(m), new Map()).count, 'hsk3') === k).length;
  assert.ok(n(1) >= 5 && n(1) + n(2) >= 12, `${n(1)} và ${n(2)}`);
});
