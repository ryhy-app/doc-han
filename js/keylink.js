// Chuyển khóa Google sang máy khác bằng link hoặc mã QR. Không phụ thuộc DOM.
// Khóa nằm sau dấu # nên trình duyệt không gửi nó tới máy chủ của trang.

const WEB = 'https://ryhy-app.github.io/doc-han/', MARK = '#khoa=';

/** Máy khác không mở được localhost, nên khi chạy trên máy tính thì link trỏ tới bản web. */
export const makeLink = (key, loc = location) =>
  (/^(localhost|127\.0\.0\.1|\[::1\])$/.test(loc.hostname) ? WEB : loc.origin + loc.pathname) + MARK + key;
/** Lấy khóa từ cả link, phần sau dấu #, hoặc chính khóa. Bỏ chữ dính phía sau khi chép từ khung chat. */
export function readLink(text) {
  const s = text.trim(), i = s.indexOf(MARK);
  return i < 0 ? s : s.slice(i + MARK.length).split(/\s|%20/)[0];
}
/** Bốn ký tự cuối, để so khóa ở hai máy mà không lộ cả khóa. */
export const tail = key => '…' + key.slice(-4);

let waiting = null;
/** App đang mở mà nhận link: cất khóa vào bộ nhớ, xóa khỏi thanh địa chỉ. Mở từ đầu thì index.html đã làm việc này. */
export function catchKey() {
  if (globalThis.sentKey) { waiting = readLink(globalThis.sentKey); globalThis.sentKey = ''; }
  if (!location.hash.startsWith(MARK)) return;
  waiting = readLink(location.hash);
  history.replaceState(null, '', '#/settings/ai');
}
/** Khóa vừa nhận (có thể hỏng), hoặc null. Chỉ được lưu khi người dùng bấm. */
export const takeKey = () => { const k = waiting; waiting = null; return k; };
