import test from 'node:test';
import assert from 'node:assert/strict';

const box = new Map();
globalThis.localStorage = { getItem: k => box.get(k) ?? null, setItem: (k, v) => box.set(k, v), removeItem: k => box.delete(k) };
const g = await import('../js/google.js');
const llm = await import('../js/llm.js');
const { exportData } = await import('../js/store.js');

const KEY = 'AIzaSyKHONG-phai-khoa_that-000000000000';
const sse = (evs, nl = '\r\n') => new Response(evs.map(e => `data: ${JSON.stringify(e)}${nl}${nl}`).join(''), { headers: { 'content-type': 'text/event-stream' } });
const part = (text, x = {}) => ({ candidates: [{ content: { parts: [{ text, ...x }] } }] });
const fail = (status, message, details = []) => new Response(JSON.stringify({ error: { code: status, message, details } }), { status });
const quota = (id, delay, value = '10') => [{ violations: [{ quotaId: id, quotaValue: value }] }, ...(delay ? [{ retryDelay: delay }] : [])];
function mock(t, ...answers) {
  const real = globalThis.fetch, calls = []; t.after(() => { globalThis.fetch = real; });
  globalThis.fetch = async (url, o) => { calls.push({ url, o }); const a = answers[Math.min(calls.length, answers.length) - 1]; if (a instanceof Error) throw a; return a(); };
  return calls;
}

test('khóa Google không vào file sao lưu; nhận dạng khóa', async () => {
  g.setKey(` ${KEY} `); assert.equal(g.getKey(), KEY); assert.ok(!(await exportData()).includes(KEY)); g.setKey('');
  assert.ok(g.looksLikeKey(KEY) && g.looksLikeKey('AQ.Ab8RN6K_khoa-kieu-moi-0000'));
  for (const k of ['sk-ant-api03-aaaaaaaaaaaaaaaaaaaa', 'ngắn', 'có dấu tiếng việt dài hơn hai mươi', 'a b'.repeat(10)]) assert.ok(!g.looksLikeKey(k), k);
});
test('chọn bên cung cấp: theo lựa chọn, rồi theo khóa, mặc định Google', () => {
  box.clear(); assert.equal(llm.getProvider(), 'google');
  box.set('claude-key', 'sk-ant-x'); assert.equal(llm.getProvider(), 'claude');
  llm.setProvider('google'); assert.equal(llm.aiName(), 'Gemini'); assert.equal(llm.getKey(), '');
  box.clear();
});
test('gửi đúng dạng, ghép chữ, bỏ phần suy nghĩ, khóa không nằm trên địa chỉ', async t => {
  const calls = mock(t, () => sse([part('nghĩ', { thought: true }), part('你'), { ...part('好'), usageMetadata: {} }, { candidates: [{ finishReason: 'STOP' }] }])), seen = [];
  box.clear();
  const a = await g.ask('xin chào', { key: KEY, onText: x => seen.push(x) });
  assert.deepEqual(a, { text: '你好', keyOk: true, cut: false }); assert.deepEqual(seen, ['你', '你好']); assert.equal(g.callsToday(), 1);
  assert.ok(!calls[0].url.includes(KEY) && calls[0].url.includes('gemini-4-hydrogen:streamGenerateContent')); assert.equal(calls[0].o.headers['x-goog-api-key'], KEY);
});
test('chữ bị chia giữa hai gói mạng vẫn đúng', async t => {
  const bytes = new TextEncoder().encode(`data: ${JSON.stringify(part('你好'))}\r\n\r\ndata: ${JSON.stringify({ candidates: [{ finishReason: 'STOP' }] })}`);
  mock(t, () => new Response(new ReadableStream({ start(c) { for (const b of bytes) c.enqueue(new Uint8Array([b])); c.close(); } })));
  assert.equal((await g.ask('x', { key: KEY })).text, '你好');
});
test('bị cắt, bị chặn, đứt mạng: giữ chữ đã nhận và báo đúng', async t => {
  mock(t, () => sse([part('甲'), { candidates: [{ finishReason: 'MAX_TOKENS' }] }]), () => sse([part('乙'), { candidates: [{ finishReason: 'RECITATION' }] }]), () => sse([part('丙')]),
    () => sse([{ promptFeedback: { blockReason: 'OTHER' } }]), () => sse([part('丁'), { error: { code: 503, message: 'x' } }]), new TypeError('mạng'));
  const go = () => g.ask('x', { key: KEY });
  assert.equal((await go()).cut, true);
  let a = await go(); assert.equal(a.text, '乙'); assert.match(a.error, /bản quyền/);
  a = await go(); assert.equal(a.text, '丙'); assert.match(a.error, /ngắt giữa chừng/);
  assert.match((await go()).error, /Bộ lọc/);
  a = await go(); assert.equal(a.text, '丁'); assert.match(a.error, /quá tải/);
  a = await go(); assert.match(a.error, /Kiểm tra mạng/); assert.equal(a.keyOk, false);
});
test('hết lượt theo phút thì đợi rồi chạy tiếp; theo ngày thì dừng ngay', async t => {
  const waits = [], ok = () => sse([part('好'), { candidates: [{ finishReason: 'STOP' }] }]);
  let calls = mock(t, () => fail(429, 'x', quota('GenerateRequestsPerMinutePerProject', '0.01s')), ok);
  assert.equal((await g.ask('x', { key: KEY, onWait: s => waits.push(s) })).text, '好'); assert.deepEqual(waits, [1]); assert.equal(calls.length, 2);
  calls = mock(t, () => fail(429, 'x', quota('GenerateRequestsPerDayPerProject', '0.01s')));
  let a = await g.ask('x', { key: KEY }); assert.match(a.error, /hết lượt miễn phí hôm nay/); assert.equal(a.keyOk, true); assert.equal(calls.length, 1);
  calls = mock(t, () => fail(429, 'limit: 0, model', quota('GenerateRequestsPerMinute', '0.01s', '0')));
  assert.match((await g.ask('x', { key: KEY })).error, /không có trong gói miễn phí/); assert.equal(calls.length, 1);
  calls = mock(t, () => fail(429, 'x', quota('PerMinute', '0.01s')));
  assert.match((await g.ask('x', { key: KEY })).error, /Đợi vài phút/); assert.equal(calls.length, 3);
  const ctl = new AbortController(); mock(t, () => fail(429, 'x', quota('PerMinute', '30s'))); setTimeout(() => ctl.abort(), 20);
  assert.equal((await g.ask('x', { key: KEY, signal: ctl.signal })).error, 'Đã dừng.');
});
test('lỗi khóa rõ ràng và không lộ khóa', async t => {
  mock(t, () => fail(400, 'API key not valid. Please pass a valid API key.', [{ reason: 'API_KEY_INVALID' }]), () => fail(401, 'x'), () => fail(403, 'x', [{ reason: 'FREE_TIER_VERIFICATION_REQUIRED' }]), () => fail(400, `lạ ${KEY} lạ`), () => new Response('<html>', { status: 502 }));
  let a = await g.ask('x', { key: KEY }); assert.ok(a.wrongKey && !a.keyOk); assert.match(a.error, /Khóa Google không đúng/);
  assert.match((await g.ask('x', { key: KEY })).error, /một phút/); assert.match((await g.ask('x', { key: KEY })).error, /xác minh/);
  a = await g.ask('x', { key: KEY }); assert.ok(!a.error.includes(KEY)); assert.match((await g.ask('x', { key: KEY })).error, /quá tải/);
});
