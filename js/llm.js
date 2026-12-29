// Chọn bên cung cấp AI (Google hoặc Claude). Phần còn lại của app chỉ gọi qua đây.
import * as claude from './claude.js';
import * as google from './google.js';

export const PROVIDERS = {
  google: { name: 'Gemini', label: 'Google Gemini (có gói miễn phí)', api: google },
  claude: { name: 'Claude', label: 'Claude (trả tiền hoặc dùng credit)', api: claude },
};
/** Chưa chọn thì theo khóa đã có, chưa có khóa nào thì dùng Google vì miễn phí. */
export function getProvider() {
  let p = '';
  try { p = localStorage.getItem('ai-provider'); } catch { /* chế độ riêng tư */ }
  return PROVIDERS[p] ? p : claude.getKey() ? 'claude' : 'google';
}
export const setProvider = p => { try { localStorage.setItem('ai-provider', p); } catch { /* chế độ riêng tư */ } };
const now = () => PROVIDERS[getProvider()];
/** Tên để hiện trên nút và câu báo. */
export const aiName = () => now().name;
export const getKey = () => now().api.getKey();
export const ask = (prompt, opts) => now().api.ask(prompt, opts);
