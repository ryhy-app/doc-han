// Gọi Gemini thẳng từ trình duyệt bằng khóa Google AI Studio của người dùng. Không phụ thuộc DOM.
// Khóa nằm riêng trong localStorage như khóa Claude, không bao giờ vào file sao lưu.

/** free = có trong gói miễn phí. in/out: USD cho một triệu token khi dùng khóa trả tiền (bảng giá tháng 12/2026). */
export const MODELS = {
  'gemini-4-hydrogen': { name: 'Gemini 4 Hydrogen', free: true, in: 1.5, out: 7.5 },
  'gemini-helium': { name: 'Gemini Helium', free: true, in: 1.5, out: 7.5 },
  'gemini-4-neon': { name: 'Gemini 4 Neon', in: 3, out: 15 },
  'gemini-4-carbon': { name: 'Gemini 4 Carbon', in: 4, out: 20 },
};
const DEFAULT = 'gemini-4-hydrogen';
const URL_BASE = 'https://generativelanguage.googleapis.com/v1beta/models/';
const get = k => { try { return localStorage.getItem(k) || ''; } catch { return ''; } };
const put = (k, v) => { try { v ? localStorage.setItem(k, v) : localStorage.removeItem(k); } catch { /* chế độ riêng tư */ } };

export const getKey = () => get('google-key');
export const setKey = k => put('google-key', k.trim());
export const getModel = () => (MODELS[get('google-model')] ? get('google-model') : DEFAULT);
export const setModel = m => put('google-model', m);
/** Google có hai kiểu khóa, tiền tố khác nhau, nên chỉ chặn thứ chắc chắn không phải khóa Google. */
export const looksLikeKey = k => /^[\w.-]{20,}$/.test(k) && !k.startsWith('sk-');

/** Hạn mức ngày của Google đặt lại lúc nửa đêm giờ Thái Bình Dương. */
const day = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' });
export function callsToday() {
  try { const u = JSON.parse(get('google-use')); return u.day === day() ? u.n : 0; } catch { return 0; }
}

const CUT_OFF = 'Kết nối tới Gemini bị ngắt giữa chừng. Thử lại sau ít phút.';
const OTHER_WAY = 'Thử mô hình khác, đổi sang Claude, hoặc dùng cách chép prompt.';
const BLOCKED = {
  RECITATION: `Google chặn vì nội dung giống văn bản có bản quyền, hay gặp ở lời bài hát. ${OTHER_WAY}`,
  LANGUAGE: `Gemini không hỗ trợ ngôn ngữ này. ${OTHER_WAY}`,
};
const blocked = why => BLOCKED[why] || `Bộ lọc của Google chặn nội dung này. ${OTHER_WAY}`;

/** Đọc lỗi của Google: { status, message, reason, daily, none, wait }. wait = số giây Google bảo đợi. */
export function readError(status, body) {
  let e = {};
  try { const v = JSON.parse(body); e = (Array.isArray(v) ? v[0] : v).error || {}; } catch { /* không phải JSON */ }
  const details = Array.isArray(e.details) ? e.details : [], quota = details.flatMap(d => d.violations || []);
  const wait = parseFloat(details.find(d => d.retryDelay)?.retryDelay);
  return {
    status, message: e.message || '', reason: details.find(d => d.reason)?.reason || '',
    daily: quota.some(q => /PerDay/i.test(q.quotaId || '')),
    none: quota.some(q => String(q.quotaValue) === '0') || /limit: 0\b/.test(e.message || ''), // mô hình không có trong gói miễn phí
    wait: wait > 0 ? wait : 0,
  };
}
/** Đổi lỗi thành câu tiếng Việt nói rõ phải làm gì. */
export function explain(e, key = '') {
  const msg = key ? e.message.replaceAll(key, '…') : e.message;
  if (e.reason === 'API_KEY_INVALID' || /API key not valid|API key expired/i.test(msg)) return 'Khóa Google không đúng hoặc đã bị xóa. Vào Cài đặt để dán lại khóa.';
  if (e.status === 401) return 'Google chưa nhận khóa này. Khóa mới tạo cần khoảng một phút mới dùng được, hãy đợi rồi thử lại.';
  if (e.reason === 'FREE_TIER_VERIFICATION_REQUIRED') return 'Google yêu cầu xác minh tài khoản trước khi dùng miễn phí. Mở aistudio.google.com, làm theo hướng dẫn xác minh rồi thử lại.';
  if (/location is not supported/i.test(msg)) return 'Google chưa cho dùng API ở khu vực mạng của bạn. Nếu đang bật VPN, hãy tắt rồi thử lại.';
  if (/leaked/i.test(msg)) return 'Google đã khóa khóa này vì cho rằng nó bị lộ. Hãy tạo khóa mới trong AI Studio.';
  if (e.status === 402) return 'Tài khoản Google đã hết tiền nạp trước. Nạp thêm trong AI Studio, hoặc dùng khóa của project miễn phí.';
  if (e.status === 403) return 'Google từ chối khóa hoặc project này. Mở aistudio.google.com/projects để xem project có bị báo lỗi không.';
  if (e.status === 404) return 'Khóa này không dùng được mô hình đang chọn. Hãy chọn mô hình khác trong Cài đặt.';
  if (e.status === 429 && e.none) return 'Mô hình đang chọn không có trong gói miễn phí. Chọn Gemini 4 Hydrogen trong Cài đặt.';
  if (e.status === 429 && e.daily) return 'Đã hết lượt miễn phí hôm nay của Google. Phần đã nhận vẫn được giữ, Google tính ngày mới lúc 15 giờ Việt Nam (mùa hè là 14 giờ), khi đó bấm lại để làm tiếp.';
  if (e.status === 429) return 'Google báo đã chạm giới hạn lượt gọi. Đợi vài phút rồi bấm lại. Nếu vẫn báo vậy thì có thể đã hết lượt trong ngày.';
  if (e.status >= 500) return 'Máy chủ Gemini đang quá tải. Thử lại sau ít phút.';
  return `Google báo lỗi: ${msg || e.status}`;
}

const sleep = (ms, signal) => new Promise((ok, no) => {
  const stop = () => { clearTimeout(id); no(new DOMException('', 'AbortError')); }, id = setTimeout(() => { signal?.removeEventListener('abort', stop); ok(); }, ms);
  if (signal?.aborted) stop(); else signal?.addEventListener('abort', stop, { once: true });
});

/** Đọc luồng SSE, trả lần lượt từng gói JSON. */
async function* events(res) {
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buf = '';
  for (;;) {
    const { done, value } = await reader.read();
    buf += done ? '\n' : value;
    const rows = buf.split(/\r?\n/);
    buf = rows.pop();
    for (const r of rows) if (r.startsWith('data:')) yield JSON.parse(r.slice(5));
    if (done) return;
  }
}

/**
 * Cùng cách dùng và kết quả với ask() của claude.js: { text, cut, keyOk, wrongKey, error }.
 * Chạm giới hạn theo phút thì tự đợi theo số giây Google báo (tối đa hai lần); lượt bị từ chối không tính tiền.
 * onWait(giây) được gọi mỗi khi phải đợi.
 */
export async function ask(prompt, { onText, onWait, signal, key = getKey() } = {}) {
  let text = '', keyOk = false;
  try {
    let res;
    for (let tries = 0; ; tries++) {
      res = await fetch(`${URL_BASE}${getModel()}:streamGenerateContent?alt=sse`, {
        method: 'POST', signal, headers: { 'content-type': 'application/json', 'x-goog-api-key': key }, // khóa ở header, không ở địa chỉ
        body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: prompt }] }], generationConfig: { maxOutputTokens: 65536, thinkingConfig: { thinkingLevel: 'high' } } }),
      });
      if (res.ok) break;
      const e = readError(res.status, await res.text());
      keyOk = e.status === 429; // đã nhận ra khóa, chỉ là hết lượt
      if (e.status !== 429 || e.daily || e.none || !e.wait || e.wait > 65 || tries === 2) return { text, keyOk, wrongKey: e.reason === 'API_KEY_INVALID', error: explain(e, key) };
      onWait?.(Math.ceil(e.wait));
      await sleep(e.wait * 1000 + 500, signal);
    }
    keyOk = true;
    put('google-use', JSON.stringify({ day: day(), n: callsToday() + 1 }));
    let end = '';
    for await (const ev of events(res)) {
      if (ev.error) return { text, keyOk, error: explain(readError(ev.error.code, JSON.stringify(ev)), key) };
      if (ev.promptFeedback?.blockReason) return { text, keyOk, error: blocked(ev.promptFeedback.blockReason) };
      const c = ev.candidates?.[0], more = (c?.content?.parts || []).filter(p => !p.thought).map(p => p.text || '').join('');
      if (more) { text += more; onText?.(text); }
      end = c?.finishReason || end;
    }
    if (!end) return { text, keyOk, error: CUT_OFF };
    if (end !== 'STOP' && end !== 'MAX_TOKENS') return { text, keyOk, error: blocked(end) };
    return { text, keyOk, cut: end === 'MAX_TOKENS' };
  } catch (e) {
    if (signal?.aborted) return { text, keyOk, error: 'Đã dừng.' };
    return { text, keyOk, error: keyOk && text ? CUT_OFF : 'Không kết nối được tới Google. Kiểm tra mạng rồi thử lại.' };
  }
}
