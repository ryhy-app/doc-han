import test from 'node:test';
import assert from 'node:assert/strict';

const box = new Map();
globalThis.localStorage = { getItem: k => box.get(k) ?? null, setItem: (k, v) => box.set(k, v), removeItem: k => box.delete(k) };
const c = await import('../js/claude.js');
const { default: A } = await import('../vendor/anthropic.mjs');
const { exportData } = await import('../js/store.js');

test('khóa API không nằm trong file sao lưu', async () => {
  c.setKey('  sk-ant-bi-mat ');
  assert.equal(c.getKey(), 'sk-ant-bi-mat');
  assert.ok(!(await exportData()).includes('bi-mat'));
  c.setKey('');
  assert.equal(c.getKey(), '');
});

test('mô hình lạ thì về mặc định', () => {
  c.setModel('gpt-x'); assert.equal(c.getModel(), 'claude-opus-5-5');
  c.setModel('claude-haiku-5-5'); assert.equal(c.getModel(), 'claude-haiku-5-5');
});

test('tính tiền và sang tháng mới thì đếm lại', () => {
  assert.equal(c.costOf('claude-opus-5-5', { input_tokens: 1e6, output_tokens: 1e6 }), 24);
  box.set('claude-use', JSON.stringify({ month: '2020-1', usd: 9 })); assert.equal(c.spent(), 0);
  box.set('claude-use', 'hỏng'); assert.equal(c.spent(), 0);
  assert.equal(c.money(1.5), '1,50 USD'); assert.equal(c.money(0.001), 'dưới 0,01 USD');
});

test('lỗi API đổi thành câu dễ hiểu', () => {
  const err = (status, type, message) => A.APIError.generate(status, { type: 'error', error: { type, message } }, message, new Headers());
  assert.match(c.explain(err(401, 'authentication_error', 'invalid x-api-key'), A), /Khóa API không đúng/);
  assert.match(c.explain(err(400, 'invalid_request_error', 'Your credit balance is too low to access the Anthropic API.'), A), /hết credit/);
  assert.match(c.explain(err(429, 'rate_limit_error', 'x'), A), /quá nhanh/);
  assert.match(c.explain(err(529, 'overloaded_error', 'x'), A), /quá tải/);
  assert.match(c.explain(err(404, 'not_found_error', 'x'), A), /mô hình khác/);
  assert.match(c.explain(new A.APIUserAbortError(), A), /Đã dừng/);
  assert.match(c.explain(new A.APIConnectionError({ message: 'x' }), A), /mạng/);
});

test('làm sạch transcript giữ khoảng lặng của phụ đề gốc', async () => {
  const { parseText, toText } = await import('../js/importer.js'), { keepGaps } = await import('../js/align.js');
  const src = parseText('1\n00:00:00,000 --> 00:00:01,000\n你\n\n2\n00:00:01,000 --> 00:00:02,000\n好\n\n3\n00:00:10,000 --> 00:00:12,000\n再见');
  const out = parseText(toText(keepGaps(parseText('[0:00] A: 你好。 | Xin chào\n[0:10] B: 再见。 | Tạm biệt'), src)));
  assert.deepEqual(out.map(s => [s.start, s.end, s.speaker]), [[0, 2, 'A'], [10, 12, 'B']]);
  // transcript YouTube không có mốc kết thúc: không bịa khoảng lặng
  const yt = keepGaps(parseText('[0:00] A: 你好。\n[0:10] B: 再见。'), parseText('0:00\n你好\n0:10\n再见'));
  assert.equal(yt[0].end, 10);
});
test('đứt giữa chừng báo mất kết nối', () => assert.match(c.explain(new A.AnthropicError('stream ended'), A), /ngắt giữa chừng/));

/** Giả máy chủ: trả luồng SSE với lý do dừng cho trước, hoặc một lỗi HTTP. */
const reply = (text, stop) => new Response([
  ['message_start', { message: { id: 'm', type: 'message', role: 'assistant', model: 'x', content: [], usage: { input_tokens: 1, output_tokens: 1 } } }],
  ['content_block_start', { index: 0, content_block: { type: 'text', text: '' } }], ['content_block_delta', { index: 0, delta: { type: 'text_delta', text } }], ['content_block_stop', { index: 0 }],
  ['message_delta', { delta: { stop_reason: stop }, usage: { output_tokens: 9 } }], ['message_stop', {}],
].map(([t, d]) => `event: ${t}\ndata: ${JSON.stringify({ type: t, ...d })}\n\n`).join(''), { headers: { 'content-type': 'text/event-stream' } });
const fail = (status, message) => new Response(JSON.stringify({ type: 'error', error: { type: 'x', message } }), { status, headers: { 'content-type': 'application/json' } });
test('dừng sớm vì bất cứ lý do gì cũng tính là bị cắt', async t => {
  const real = globalThis.fetch; t.after(() => { globalThis.fetch = real; });
  for (const [stop, cut] of [['end_turn', false], ['max_tokens', true], ['model_context_window_exceeded', true], ['server_timeout', true]]) {
    globalThis.fetch = async () => reply('好', stop);
    const a = await c.ask('x', { key: 'sk-ant-x' });
    assert.deepEqual([a.text, a.cut, a.keyOk], ['好', cut, true], stop);
  }
});
test('keyOk phân biệt khóa sai, hết credit, quá tải và mất mạng', async t => {
  const real = globalThis.fetch; t.after(() => { globalThis.fetch = real; });
  const go = async f => { globalThis.fetch = f; return (await c.ask('x', { key: 'sk-ant-x' })).keyOk; };
  assert.equal(await go(async () => fail(401, 'invalid')), false);
  assert.equal(await go(async () => fail(400, 'Your credit balance is too low')), true);
  assert.equal(await go(async () => fail(529, 'overloaded')), false);
  assert.equal(await go(async () => { throw new TypeError('mất mạng'); }), false);
});
test('câu bị lệch được bỏ qua ở lượt sau, số thứ tự vẫn khớp', async () => {
  const ai = await import('../js/analysis.js');
  const l = { sentences: ['你好', '再见'].map(text => ({ text, vi: '' })) }, skip = new Set(['你好']);
  assert.deepEqual(ai.pending(l, skip).map(s => s.text), ['再见']);
  assert.match(ai.buildPrompt(l, skip), /1\. 再见/);
  assert.equal(ai.applyResult(l, '{"i":1,"w":[["再见","zàijiàn","tạm biệt"]],"vi":"Tạm biệt","g":"","n":""}', skip).ok, 1);
  assert.ok(l.sentences[1].ai && !l.sentences[0].ai);
});

test('khoảng lặng vẫn đúng khi AI xê mốc, gộp hoặc tách câu', async () => {
  const { parseText, toText } = await import('../js/importer.js'), { keepGaps } = await import('../js/align.js');
  const srt = rows => parseText(rows.map(([a, b, t], i) => `${i + 1}\n00:00:${a} --> 00:00:${b}\n${t}`).join('\n\n'));
  const run = (ai, src) => parseText(toText(keepGaps(parseText(ai), src))).map(s => [s.start, s.end]);
  const two = srt([['00,000', '02,000', '你好朋友'], ['10,000', '12,000', '再见']]);
  assert.deepEqual(run('[0:00] 你好朋友。\n[0:10.100] 再见。', two), [[0, 2], [10.1, 12]]);
  assert.deepEqual(run('[0:00] 你好朋友。\n[0:09.900] 再见。', two), [[0, 2], [9.9, 12]]);
  assert.deepEqual(run('[0:00] 你好。\n[0:01.400] 朋友。\n[0:10] 再见。', two), [[0, 1.4], [1.4, 2], [10, 12]]);
  assert.deepEqual(run('[0:00] 你好。\n[0:00] 朋友。\n[0:10] 再见。', two), [[0, 1], [1, 2], [10, 12]]);
  assert.deepEqual(run('[0:00] 你好朋友，再见。', two), [[0, 12]]);
  assert.deepEqual(run('[0:00] 你好朋友。\n[0:10] 再见。', srt([['00,000', '05,000', '你好'], ['03,000', '04,000', '朋友'], ['10,000', '12,000', '再见']])), [[0, 5], [10, 12]]);
});
test('không tự gửi lại, không lộ khóa trong thông báo và log', async t => {
  const real = globalThis.fetch, log = []; t.after(() => { globalThis.fetch = real; });
  for (const k of ['log', 'warn', 'error', 'debug', 'info']) t.mock.method(console, k, (...a) => log.push(a.join(' ')));
  let n = 0;
  globalThis.fetch = async () => { n++; return fail(500, 'x'); };
  await c.ask('x', { key: 'sk-ant-x' }); assert.equal(n, 1);
  globalThis.fetch = async () => fail(408, 'x'); assert.equal((await c.ask('x', { key: 'sk-ant-x' })).keyOk, false);
  globalThis.fetch = async () => fail(400, 'bad sk-ant-bi-mat_1 here'); const a = await c.ask('x', { key: 'sk-ant-bi-mat_1' });
  assert.ok(a.error.includes('sk-ant-…') && !a.error.includes('bi-mat'));
  globalThis.fetch = async () => new Response('event: message_start\ndata: {hỏng sk-ant-bi-mat_1\n\n', { headers: { 'content-type': 'text/event-stream' } });
  const b = await c.ask('x', { key: 'sk-ant-bi-mat_1' }); assert.ok(b.error && !b.error.includes('bi-mat')); assert.ok(!log.join().includes('bi-mat'));
});
test('mạng rớt sau khi đã nhận chữ thì báo ngắt giữa chừng', async t => {
  const real = globalThis.fetch; t.after(() => { globalThis.fetch = real; });
  const head = (await reply('好', 'end_turn').text()).split('event: content_block_stop')[0];
  globalThis.fetch = async () => { let i = 0; return new Response(new ReadableStream({ pull(q) { if (i++) q.error(new TypeError('terminated')); else q.enqueue(new TextEncoder().encode(head)); } }), { headers: { 'content-type': 'text/event-stream' } }); };
  const a = await c.ask('x', { key: 'sk-ant-x' });
  assert.equal(a.text, '好'); assert.match(a.error, /ngắt giữa chừng/);
});
