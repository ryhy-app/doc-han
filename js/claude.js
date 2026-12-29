// Gọi Claude thẳng từ trình duyệt bằng khóa API của người dùng. Không phụ thuộc DOM.
// Khóa nằm riêng trong localStorage, không ở settings, nên không bao giờ lọt vào file sao lưu.

/** Giá USD cho một triệu token vào / ra (bảng giá tháng 11/2026), chỉ để ước tính. */
export const MODELS = {
  'claude-opus-5-5': { name: 'Opus 5.5 – kỹ nhất', in: 4, out: 20 },
  'claude-sonnet-5-5': { name: 'Sonnet 5.5 – rẻ bằng một nửa', in: 2, out: 10 },
  'claude-haiku-5-5': { name: 'Haiku 5.5 – rẻ và nhanh nhất', in: 0.1, out: 0.5 },
};
const DEFAULT = 'claude-opus-5-5';
const get = k => { try { return localStorage.getItem(k) || ''; } catch { return ''; } };
const put = (k, v) => { try { v ? localStorage.setItem(k, v) : localStorage.removeItem(k); } catch { /* chế độ riêng tư */ } };

export const getKey = () => get('claude-key');
export const setKey = k => put('claude-key', k.trim());
export const getModel = () => (MODELS[get('claude-model')] ? get('claude-model') : DEFAULT);
export const setModel = m => put('claude-model', m);

const month = () => { const d = new Date(); return `${d.getFullYear()}-${d.getMonth() + 1}`; };
/** Tiền ước tính đã dùng trong tháng này, chỉ tính các lần gọi từ trình duyệt này. */
export function spent() {
  try { const u = JSON.parse(get('claude-use')); return u.month === month() ? u.usd : 0; } catch { return 0; }
}
export const costOf = (model, usage) => ((usage?.input_tokens || 0) * MODELS[model].in + (usage?.output_tokens || 0) * MODELS[model].out) / 1e6;
export const money = usd => (usd > 0 && usd < 0.01 ? 'dưới 0,01' : usd.toFixed(2).replace('.', ',')) + ' USD';

const CUT_OFF = 'Kết nối tới Claude bị ngắt giữa chừng. Thử lại sau ít phút.';
export class AiError extends Error {}

/** Đổi lỗi của SDK thành câu tiếng Việt nói rõ phải làm gì. A = lớp Anthropic. */
export function explain(e, A) {
  if (e instanceof AiError) return e.message;
  if (e instanceof A.APIUserAbortError) return 'Đã dừng.';
  if (e instanceof A.AuthenticationError) return 'Khóa API không đúng hoặc đã bị xóa. Vào Cài đặt để dán lại khóa.';
  // Hết credit là lỗi 400 chung, API không có mã riêng nên phải nhìn vào nội dung.
  if (/credit balance/i.test(e.message)) return 'Tài khoản API đã hết credit, hoặc bạn chưa nhận credit của gói Claude. Mở claude.ai → Settings → Billing để kiểm tra.';
  if (e instanceof A.PermissionDeniedError) return 'Khóa này không có quyền dùng mô hình đang chọn.';
  if (e instanceof A.NotFoundError) return 'Tài khoản này không dùng được mô hình đang chọn. Hãy chọn mô hình khác trong Cài đặt.';
  if (e instanceof A.RateLimitError) return 'Đang gọi quá nhanh hoặc đã chạm giới hạn chi tiêu. Đợi một phút rồi thử lại.';
  if (e instanceof A.APIConnectionError) return 'Không kết nối được tới Claude. Kiểm tra mạng rồi thử lại.';
  if (e instanceof A.APIError && (e.status >= 500 || /overloaded/i.test(e.message))) return 'Máy chủ Claude đang quá tải. Thử lại sau ít phút.';
  if (!(e instanceof A.APIError)) return CUT_OFF;
  return `Claude báo lỗi: ${e.message.replace(/sk-ant-[\w-]+/g, 'sk-ant-…')}`;
}

const sdk = () => import('../vendor/anthropic.mjs').then(m => m.default, () => { throw new AiError('Không tải được phần kết nối Claude. Kiểm tra mạng hoặc mở lại mo-app.bat.'); });

/**
 * Gửi một prompt, nhận chữ dần qua onText(toàn bộ chữ tới lúc này).
 * key: dùng khi thử một khóa chưa lưu. keyOk = chắc chắn máy chủ đã nhận khóa (đã trả lời, hoặc báo hết credit).
 * Trả về { text, cut, keyOk, wrongKey, error }; lỗi giữa chừng vẫn trả phần chữ đã nhận vì phần đó đã tính tiền.
 */
export async function ask(prompt, { onText, signal, key = getKey() } = {}) {
  const model = getModel();
  let A, text = '', usage, final = false;
  try {
    A = await sdk();
    // Không tự gửi lại (lượt trước có thể đã tính tiền) và không ghi log (log của SDK có thể chứa dữ liệu thô).
    const client = new A({ apiKey: key, maxRetries: 0, logLevel: 'off', dangerouslyAllowBrowser: true });
    // Khi bộ lọc an toàn từ chối nhầm, máy chủ tự chuyển sang mô hình dự phòng. Haiku không có tính năng này.
    const spare = model.includes('haiku') ? {} : { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' };
    const stream = client.beta.messages.stream({ model, max_tokens: 64000, output_config: { effort: 'medium' }, messages: [{ role: 'user', content: prompt }], ...spare }, { signal });
    stream.on('text', t => { text += t; onText?.(text); });
    stream.on('streamEvent', ev => { if (ev.type === 'message_start') usage = { ...ev.message.usage }; else if (ev.type === 'message_delta') final = true, usage = { ...usage, output_tokens: ev.usage.output_tokens }; });
    const msg = await stream.finalMessage();
    if (msg.stop_reason === 'refusal') throw new AiError('Claude từ chối nội dung này. Bạn có thể thử mô hình khác hoặc dùng cách chép prompt.');
    // Dừng vì bất cứ lý do gì ngoài viết xong đều là bị cắt (hết max_tokens, đầy ngữ cảnh, quá giờ máy chủ).
    return { text, keyOk: true, cut: !['end_turn', 'stop_sequence'].includes(msg.stop_reason) };
  } catch (e) {
    if (!A) return { text, error: e instanceof AiError ? e.message : String(e.message) };
    const lost = usage && e instanceof A.APIConnectionError;
    return { text, keyOk: !!usage || /credit balance/i.test(e.message), wrongKey: e instanceof A.AuthenticationError, error: lost ? CUT_OFF : explain(e, A) };
  } finally {
    // Bị dừng giữa chừng thì API chưa kịp báo số token ra; đoán theo độ dài chữ đã nhận.
    if (usage && !final) usage.output_tokens = Math.max(usage.output_tokens || 0, text.length / 2);
    if (usage) put('claude-use', JSON.stringify({ month: month(), usd: spent() + costOf(model, usage) }));
  }
}
