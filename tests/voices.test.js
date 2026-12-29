// Danh sách giọng thật lấy từ Microsoft Edge trên Windows.
import test from 'node:test';
import assert from 'node:assert/strict';
const v = (name, lang) => ({ name, lang, voiceURI: name });
const list = [v('Microsoft Huihui', 'zh-CN'), v('Microsoft 晓北 Online (Natural) - Chinese (Northeastern Mandarin, Simplified)', 'zh-CN-liaoning'), v('Microsoft 曉臻 Online (Natural)', 'zh-TW'),
  v('Microsoft 晓晓 Online (Natural)', 'zh-CN'), v('Microsoft 晓伊 Online (Natural)', 'zh-CN'), v('Microsoft 云希 Online (Natural)', 'zh-CN'),
  v('Microsoft Yan Online (Natural) - English (Hong Kong SAR)', 'en-HK'), v('Microsoft 曉曼 Online (Natural)', 'zh-HK'), v('Microsoft 雲龍 Online (Natural)', 'zh-HK')];
globalThis.speechSynthesis = { getVoices: () => list, addEventListener() {}, cancel() {} };
const media = await import('../js/media.js');

test('chọn giọng: tự nhiên trước, người B khác giới, không lấy giọng Anh Hồng Kông', () => {
  assert.match(media.pickVoice().name, /晓晓/);
  assert.match(media.pickVoice(undefined, true).name, /云希/);
  assert.match(media.pickVoice('yue').name, /曉曼/);
  assert.match(media.pickVoice('yue', true).name, /雲龍/);
  assert.equal(media.voicesFor('yue').length, 2);
  assert.match(media.voicesFor('cmn').at(-1).name, /晓北/);
  media.setVoices({ cmnA: 'Microsoft Huihui' });
  assert.match(media.pickVoice().name, /Huihui/);
});
