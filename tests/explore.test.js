import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { parseExplore } from '../js/importer.js';
import { loadDict } from '../js/dict.js';
import * as study from '../js/study.js';

loadDict(readFileSync(new URL('../data/dict.txt', import.meta.url), 'utf8'));
const all = parseExplore(readFileSync(new URL('../data/explore.txt', import.meta.url), 'utf8'));

test('khám phá: mọi bài đủ thông tin, mọi câu có bản dịch', () => {
  assert.equal(new Set(all.map(m => m.id)).size, all.length);
  for (const m of all) {
    assert.ok(m.title && m.topic && ['du', 'voa', 'gv', 'goc'].includes(m.src), m.id);
    assert.match(m.url, /^https:\/\//, m.id);
    if (m.src === 'du' || m.src === 'gv') assert.ok(m.by, m.id);
    if (m.src === 'goc') assert.ok(m.ref, m.id);
    assert.ok(m.sentences.length >= 6, m.id);
    for (const s of m.sentences) { assert.ok(s.vi, `${m.id}: ${s.text}`); assert.doesNotMatch(s.vi, /\p{Script=Han}/u); assert.equal(s.start, null); }
    if (m.src !== 'du') assert.ok(m.sentences.every(s => !s.speaker), m.id);
  }
});
test('khám phá: bản dễ thấp cấp hơn bản khó, bài nào cũng có cấp HSK', () => {
  const lv = f => Object.fromEntries(all.map(m => [m.id, study.lessonLevel(study.lessonStats(study.lessonTokens(m), new Map()).count, f)]));
  for (const f of ['hsk2', 'hsk3']) {
    const l = lv(f);
    for (const [id, v] of Object.entries(l)) { assert.ok(v, id); if (id.endsWith('-1')) assert.ok(v < l[id.slice(0, -1) + 2], `${f} ${id}`); }
  }
});
