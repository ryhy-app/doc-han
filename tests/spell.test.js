import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as dict from '../js/dict.js';
import { check } from '../js/spell.js';
const read = f => readFileSync(new URL(`../data/${f}`, import.meta.url), 'utf8');
dict.loadDict(read('dict.txt')); dict.loadYue(read('dict-yue.txt'));
const run = (text, input, lang) => check(dict.segment(text, lang), input, lang);
const pass = (text, input, lang) => assert.ok(run(text, input, lang).pass, `${text} <- ${input}: ${run(text, input, lang).marks}`);
const marks = (text, input, lang) => run(text, input, lang).marks.join(' ');

test('gõ đúng: chữ Hán, phồn thể, thiếu dấu câu', () => { pass('你好，我喝茶。', '你好我喝茶'); pass('我们学习汉语。', '我們學習漢語'); pass('他用iPhone。', '他用iphone'); });
test('gõ đúng: pinyin có dấu, có số, không thanh, viết liền', () => {
  for (const p of ['nǐ hǎo wǒ hē chá', 'ni3 hao3 wo3 he1 cha2', 'nihao wohecha', 'Nǐhǎo, wǒ hēchá.', 'ni2hao3 wo3 he1cha2']) pass('你好，我喝茶。', p);
  for (const p of ['lǜsè', 'lv4se4', 'lu:4 se4', 'lvse']) pass('绿色', p);
  pass('玩儿', 'wánr'); pass('玩儿', 'wan2er'); pass('不是', 'bú shì'); pass('一起', 'yìqǐ'); pass('先生', 'xiānshēng'); pass('西安', "xi'an"); pass('女儿', 'nǚ ér');
});
test('chỉ ra đúng chỗ sai', () => {
  assert.equal(marks('我喝茶', '我喝水'), 'ok ok no'); assert.equal(marks('我喝茶', '我茶'), 'ok no ok'); assert.equal(marks('我喝茶', ''), 'no no no');
  assert.equal(marks('他是老师', '她是老师'), 'sound ok ok ok'); assert.ok(run('他是老师', '她是老师').pass);
  assert.equal(marks('买东西', '卖东西'), 'tone ok ok'); assert.ok(!run('买东西', '卖东西').pass);
  assert.equal(marks('我喝茶', 'wo3 he1 cha4').split(' ')[2], 'tone'); assert.equal(marks('我喝茶', 'wo he shui'), 'ok ok no');
  const x = run('我喝茶', '我喝茶了'); assert.equal(x.extra, 1); assert.ok(!x.pass); assert.deepEqual(x.typed.map(t => t.mark), ['ok', 'ok', 'ok', 'no']);
});
test('chữ số không bị chấm sai', () => { pass('现在10点', '现在十点'); pass('现在3点', 'xianzai san dian'); pass('3个人', '三个人'); });
test('tiếng Quảng', () => { pass('你食咗飯未', 'nei5 sik6 zo2 faan6 mei6', 'yue'); pass('你食咗飯未呀', 'neisikzofaanmeiaa', 'yue'); pass('你食咗飯未呀', '你食咗饭未呀', 'yue'); assert.ok(!run('你食飯', 'nei5 sik6 faan4', 'yue').pass); });
test('mọi câu mẫu: gõ lại chính nó hay pinyin của nó đều đúng', async () => {
  const { SAMPLES, SAMPLE_YUE } = await import('../js/sample.js'), { parseText } = await import('../js/importer.js');
  for (const s of [...SAMPLES, { ...SAMPLE_YUE, lang: 'yue' }]) for (const { text } of parseText(s.text)) {
    const toks = dict.segment(text, s.lang), py = toks.filter(t => t.w).map(t => dict.pinyin(dict.lookup(t.w)?.readings[0].p || '')).join(' ');
    pass(text, text, s.lang); if (!/[a-z0-9]/i.test(text)) pass(text, py, s.lang);
  }
});
test('câu rất dài chấm nhanh', () => { const t = '今天天气很好我们一起去公园玩'.repeat(20), at = performance.now(); pass(t, t); run(t, 'jintiantianqihenhao'.repeat(40)); assert.ok(performance.now() - at < 1500); });
