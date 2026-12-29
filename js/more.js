// Trang Từ vựng và Cài đặt.
import * as store from './store.js';
import { state } from './store.js';
import * as dict from './dict.js';
import * as study from './study.js';
import * as media from './media.js';
import * as claude from './claude.js';
import * as google from './google.js';
import { PROVIDERS, getProvider, setProvider } from './llm.js';
import { makeLink, readLink, tail, takeKey } from './keylink.js';
import { h, S, view, toast, ago, zh, langOf, page, setStatus, bulkBar, refreshDue, applyCustom, applyVoices, applyTheme, sayRec, download, backup, loadYue, newId } from './ui.js';

const plain = s => s.normalize('NFD').replace(/[\u0300-\u036f\s]/g, '').replace(/đ/gi, 'd').toLowerCase();

export function words() {
  const picks = new Map(); // các từ đang chọn; giữ nguyên khi tìm hoặc lọc, để gom từ nhiều lần tìm
  let shown = [], last = null;
  const all = h('input', { type: 'checkbox', 'aria-label': 'Chọn tất cả từ trong danh sách', onchange: () => { shown.forEach(({ r }) => (all.checked ? picks.set(r.w, null) : picks.delete(r.w))); marks(); } });
  const bar = bulkBar(picks, {
    done: () => { last = null; draw(); },
    note: () => { const out = picks.size - shown.filter(x => picks.has(x.r.w)).length; return out ? `, ${out} từ không nằm trong danh sách đang lọc` : ''; },
    extra: [h('button', { onclick: () => { picks.clear(); marks(); } }, 'Bỏ chọn')],
  });
  /** Tô lại các dòng đang chọn mà không vẽ lại bảng. */
  function marks() {
    body.querySelectorAll('tr').forEach(tr => { const on = picks.has(tr.dataset.w); tr.classList.toggle('on', on); tr.querySelector('input').checked = on; });
    const n = shown.filter(x => picks.has(x.r.w)).length;
    all.checked = n > 0 && n === shown.length;
    all.indeterminate = n > 0 && n < shown.length;
    bar.hidden = !picks.size;
    bar.draw();
  }
  /** Giữ Shift để chọn cả đoạn từ dòng vừa bấm trước đó. */
  function tick(e, w) {
    const on = e.target.checked, at = shown.findIndex(x => x.r.w === w), from = e.shiftKey ? shown.findIndex(x => x.r.w === last) : -1;
    const span = from < 0 ? [shown[at]] : shown.slice(Math.min(at, from), Math.max(at, from) + 1);
    span.forEach(({ r }) => (on ? picks.set(r.w, null) : picks.delete(r.w)));
    last = w;
    marks();
  }
  const body = h('tbody'), more = h('p', { class: 'hint' });
  const select = (name, opts) => h('select', { 'aria-label': name, onchange: draw }, opts.map(([v, t]) => h('option', { value: v }, t)));
  const q = h('input', { type: 'search', placeholder: 'Tìm chữ Hán, cách đọc, Hán Việt hoặc nghĩa', 'aria-label': 'Tìm từ', oninput: draw });
  const f = select('Lọc mức thuộc', [['learning', 'Đang học'], ['known', 'Đã thuộc'], ['ignored', 'Bỏ qua'], ['', 'Tất cả']]);
  const g = select('Lọc ngôn ngữ', [['', 'Mọi thứ tiếng'], ['cmn', 'Tiếng Phổ thông'], ['yue', 'Tiếng Quảng']]);
  const both = new Set([...state.words.keys()].map(langOf)).size > 1;
  const rowsNow = () => {
    const s = plain(q.value);
    return [...state.words.values()].filter(r => (!f.value || r.status === f.value) && (!g.value || (langOf(r.w) || 'cmn') === g.value))
      .map(r => ({ r, py: study.pinyinOf(r), hv: dict.hanViet(r.w, r.ctx?.p), m: study.meaningOf(r.w, state.words) }))
      .filter(x => !s || dict.textOf(x.r.w).includes(q.value.trim()) || [x.py, x.hv, x.m].some(t => plain(t).includes(s))).sort((a, b) => b.r.added - a.r.added);
  };
  function draw() {
    const rows = shown = rowsNow();
    picks.forEach((_, w) => { if (!state.words.has(w)) picks.delete(w); });
    body.replaceChildren(...rows.slice(0, 200).map(({ r, py, hv, m }) => h('tr', { 'data-w': r.w },
      h('td', { class: 'pick' }, h('label', {}, h('input', { type: 'checkbox', 'aria-label': `Chọn ${dict.textOf(r.w)}`, onclick: e => tick(e, r.w) }))),
      h('td', { class: 'hz' }, h('button', { class: 'plain', title: 'Nghe', onclick: () => sayRec(r) }, zh(r.w))), h('td', {}, py, hv && h('div', { class: 'hint' }, hv)), h('td', {}, m, r.note && h('div', { class: 'hint' }, r.note)),
      h('td', { class: 'due' }, r.status === 'learning' ? (study.isDue(r) ? 'Hôm nay' : ago(r.card.due)) : '–'), h('td', {}, statusSelect(r)))));
    marks();
    more.textContent = !rows.length ? 'Không có từ nào.' : rows.length > 200 ? `Đang hiện 200 trong ${rows.length} từ. Tìm kiếm để thu hẹp.` : `${rows.length} từ`;
  }
  function statusSelect(r) {
    const el = h('select', { 'aria-label': `Mức thuộc của ${dict.textOf(r.w)}`, onchange: async () => {
      if (el.value === 'new' && !confirm(`Xóa "${dict.textOf(r.w)}" khỏi sổ? Tiến độ ôn và ghi chú của từ này cũng bị xóa.`)) { el.value = r.status; return; }
      await setStatus(r.w, el.value); draw();
    } }, [['learning', 'Đang học'], ['known', 'Đã thuộc'], ['ignored', 'Bỏ qua'], ['new', 'Xóa khỏi sổ']].map(([v, t]) => h('option', { value: v }, t)));
    el.value = r.status;
    return el;
  }
  const anki = () => {
    const rows = rowsNow();
    if (!rows.length) return toast('Không có từ nào để xuất.');
    download(`doc-han-anki-${store.dayKey()}.txt`, study.ankiText(rows), 'text/plain;charset=utf-8');
    toast(`Đã xuất ${rows.length} từ. Trong Anki chọn File → Import.`);
  };
  draw();
  view.replaceChildren(h('div', { class: 'head' }, h('h1', {}, 'Từ vựng'), h('button', { onclick: anki }, 'Xuất danh sách này sang Anki')), h('div', { class: 'filters' }, q, f, both && g),
    h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, h('th', { class: 'pick' }, h('label', {}, all)), ['Từ', 'Cách đọc', 'Nghĩa', 'Ôn lại', 'Mức thuộc'].map(t => h('th', { class: t === 'Ôn lại' ? 'due' : null }, t)))), body)), more, bar);
}

const TRY = { cmn: '你好！今天我们一起学习中文，好吗？', yue: '你好！今日我哋一齊學廣東話，好唔好呀？' };

const link = (href, t) => h('a', { href, target: '_blank', rel: 'noopener' }, t);
const usd = m => `${String(m.in).replace('.', ',')} / ${String(m.out).replace('.', ',')} USD`;
/** Phần khác nhau giữa hai bên cung cấp trong mục AI. */
const AI = {
  claude: {
    hold: 'sk-ant-…', valid: k => /^sk-ant-[\x21-\x7e]+$/.test(k), wrong: 'Khóa API của Claude bắt đầu bằng sk-ant-. Hãy chép lại cả chuỗi.',
    about: 'Nội dung bài được gửi tới Anthropic khi bạn bấm.',
    option: m => `${m.name} (${usd(m)})`, models: 'Mô hình (giá vào / ra cho một triệu token)',
    used: () => `Tháng này đã dùng khoảng ${claude.money(claude.spent())} trên trình duyệt này (ước tính; số chính xác xem ở Claude Console).`,
    steps: () => [
      ['Gói Max và Ultra có credit API hằng tháng: vào ', link('https://claude.ai/settings/billing', 'claude.ai → Settings → Billing'), ', tìm mục API credits và liên kết với tài khoản Console.'],
      ['Mở ', link('https://platform.claude.com/keys/api-keys', 'trang API keys'), ', bấm Create key. Nếu được hỏi cách kết nối, chọn Somewhere else. Ở mục Scope chọn một workspace, đừng chọn Organization.'],
      ['Vào mục Spend limits của Console, đặt mức tối đa mỗi tháng, và đừng bật tự nạp tiền (auto-reload).']],
  },
  google: {
    hold: 'Khóa từ Google AI Studio', valid: google.looksLikeKey, wrong: 'Đây không giống khóa của Google AI Studio. Hãy bấm nút chép cạnh khóa rồi dán lại cả chuỗi.',
    about: 'Nội dung bài được gửi tới Google khi bạn bấm. Với khóa miễn phí, Google được dùng nội dung đó để cải thiện sản phẩm và có thể có người đọc, nên đừng gửi bài riêng tư.',
    option: m => `${m.name} (${m.free ? 'có miễn phí' : 'chỉ khóa trả tiền, ' + usd(m)})`, models: 'Mô hình',
    used: () => ['Hôm nay đã gọi ', google.callsToday(), ' lượt trên trình duyệt này. Giới hạn của bạn xem ở ', link('https://aistudio.google.com/rate-limit', 'AI Studio'), '.'],
    steps: () => [
      ['Mở ', link('https://aistudio.google.com/api-keys', 'trang API keys của Google AI Studio'), ', đăng nhập Google.'],
      ['Bấm Create API key. Chọn project chưa bật thanh toán thì dùng miễn phí, không cần thẻ.'],
      ['Khóa mới tạo có thể cần khoảng một phút mới dùng được.']],
  },
};

/** Mục AI trong Cài đặt: bên cung cấp, khóa, mô hình, mức đã dùng. */
/** Nút chép: báo kết quả ngay trên nút. */
const copyBtn = (label, text) => h('button', { onclick: async e => { const b = e.currentTarget; try { await navigator.clipboard.writeText(text); b.textContent = 'Đã chép'; } catch { b.textContent = 'Trình duyệt không cho chép'; } setTimeout(() => { b.textContent = label; }, 2500); } }, label);

let qrLib;
const loadQR = () => qrLib ||= new Promise((ok, no) => document.head.append(h('script', { src: 'vendor/qrcode.min.js', onload: () => (window.QRCode ? ok() : no(new Error('QR'))), onerror: no }))).catch(e => { qrLib = null; throw e; });

/** Mã QR và link để máy khác dùng cùng khóa Google. */
function shareKey() {
  const box = h('div', { class: 'share-key' });
  const btn = h('button', { 'aria-expanded': 'false', onclick: async () => {
    if (box.firstChild) { box.replaceChildren(); btn.setAttribute('aria-expanded', 'false'); return; }
    const k = google.getKey();
    if (!k) return box.replaceChildren(h('p', { role: 'status' }, 'Khóa đã bị xóa ở tab khác.'));
    const link = makeLink(k), qr = h('div', { class: 'qr', role: 'img', 'aria-label': 'Mã QR chứa khóa' });
    box.replaceChildren(h('p', {}, 'Mở camera của máy kia, quét mã rồi bấm "Lưu và thử". Mỗi máy chỉ cần làm một lần. Máy kia phải hiện khóa có đuôi ', h('b', {}, tail(k)), '.'), qr,
      h('p', { class: 'hint' }, 'Mã này chứa khóa của bạn: ai có ảnh chụp mã hoặc link đều dùng được khóa. Đừng gửi link qua Zalo, Messenger hay email. Xong thì bấm nút trên để ẩn.'), copyBtn('Chép link', link));
    btn.setAttribute('aria-expanded', 'true');
    try { await loadQR(); new window.QRCode(qr, { text: link, width: 240, height: 240, correctLevel: window.QRCode.CorrectLevel.M }); qr.title = ''; }
    catch { qr.replaceWith(h('p', { class: 'no' }, 'Không tạo được mã QR. Dùng nút Chép link.')); }
  } }, 'Chuyển khóa sang máy khác');
  return h('div', {}, btn, box);
}

function aiSection() {
  const raw = takeKey(), sent = raw && google.looksLikeKey(raw) ? raw : '', id = sent ? 'google' : getProvider(), { name, api } = PROVIDERS[id], ui = AI[id];
  const who = h('select', { id: 's-provider', onchange: () => { ctl?.abort(); setProvider(who.value); const next = aiSection(); box.replaceWith(next); next.querySelector('#s-provider').focus(); } }, Object.entries(PROVIDERS).map(([k, p]) => h('option', { value: k }, p.label)));
  who.value = id;
  const key = h('input', { id: 's-key', type: 'password', autocomplete: 'off', spellcheck: 'false', placeholder: ui.hold });
  const note = h('p', { role: 'status' });
  const model = h('select', { id: 's-model', onchange: () => api.setModel(model.value) }, Object.entries(api.MODELS).map(([k, m]) => h('option', { value: k }, ui.option(m))));
  model.value = api.getModel();
  const used = h('p', { class: 'hint' });
  const btns = h('div', { class: 'row' }), share = h('div', {});
  let ctl; // lượt thử khóa đang chạy
  const draw = () => {
    const has = !!api.getKey();
    used.replaceChildren(...(has ? [ui.used()].flat() : []));
    btns.replaceChildren(h('button', { class: 'primary', onclick: test }, has && !key.value.trim() ? 'Thử khóa' : 'Lưu và thử'), ...(has ? [h('button', { class: 'danger', onclick: () => { ctl?.abort(); api.setKey(''); key.value = ''; if (got) got.remove(); note.textContent = api.getKey() ? 'Trình duyệt không cho xóa khóa. Hãy xóa dữ liệu của trang này trong cài đặt trình duyệt.' : 'Đã xóa khóa khỏi trình duyệt này.'; draw(); } }, 'Xóa khóa')] : []));
    share.replaceChildren(...(has && id === 'google' ? [shareKey()] : []));
    key.placeholder = has ? 'Đã lưu khóa. Dán khóa mới nếu muốn thay.' : ui.hold;
  };
  async function test(e) {
    const fresh = readLink(key.value); // dán cả link chuyển khóa cũng được
    if (!fresh && !api.getKey()) { note.textContent = 'Dán khóa vào ô trước.'; return key.focus(); }
    // Khóa lạ thường là chép thiếu hoặc nhầm thứ khác; đừng gửi đi.
    if (fresh && !ui.valid(fresh)) { note.textContent = ui.wrong; return key.focus(); }
    e.target.disabled = true;
    note.textContent = 'Đang thử…';
    const before = api.getKey();
    const mine = ctl = new AbortController(), leave = page.cleanup;
    page.cleanup = () => { mine.abort(); leave(); };
    const a = await api.ask('Trả lời đúng một chữ: 好', { signal: mine.signal, onWait: s => { note.textContent = `Google giới hạn số lượt mỗi phút, tự thử lại sau ${s} giây…`; }, ...(fresh && { key: fresh }) });
    if (mine.signal.aborted) return; // đã xóa khóa, đổi bên cung cấp hoặc rời trang
    // Chỉ lưu khi máy chủ đã nhận khóa; khóa sai hoặc mất mạng thì khóa cũ còn nguyên.
    let extra = '';
    if (fresh && api.getKey() !== before) extra = ' Khóa đã được đổi hoặc xóa ở tab khác nên khóa vừa dán chưa được lưu.';
    else if (fresh && a.keyOk) {
      api.setKey(fresh);
      if (api.getKey() === fresh) { key.value = ''; setProvider(id); if (got) got.remove(); } else extra = ' Nhưng trình duyệt không cho lưu khóa. Tắt chế độ ẩn danh rồi thử lại.';
    } else if (fresh) extra = ' Khóa vừa dán chưa được lưu.';
    note.textContent = (a.error || 'Dùng được. Mở một bài và bấm "Phân tích bằng AI".') + extra;
    draw();
  }
  if (sent) key.value = sent;
  if (raw !== null && !sent) note.textContent = 'Link chuyển khóa bị thiếu hoặc hỏng. Hãy quét lại mã.';
  draw();
  const old = google.getKey(), got = sent && h('div', { class: 'got-key' }, h('p', {}, h('b', {}, `Đã nhận khóa Google có đuôi ${tail(sent)}. `), old && old !== sent ? `Bấm "Lưu và thử" để thay khóa đang có trên máy này (${tail(old)}).` : 'Bấm "Lưu và thử" để dùng trên máy này.', getProvider() === 'claude' && ' App sẽ chuyển từ Claude sang Gemini.'),
    h('p', {}, 'Chỉ bấm khi chính bạn vừa quét mã và đuôi khóa giống ở máy kia. Dùng khóa của người lạ thì họ có thể đọc được nội dung bạn gửi cho AI.'),
    h('p', { class: 'hint' }, 'iPhone đã thêm app vào màn hình chính: app đó giữ khóa riêng. Bấm Chép khóa, mở app từ màn hình chính, vào Cài đặt → AI rồi dán. Sau đó chép một chữ khác để khóa không nằm lại trong bộ nhớ tạm.'), copyBtn('Chép khóa', sent));
  const box = h('section', { class: 'card', id: 's-ai' }, h('h2', {}, 'AI'),
    h('p', {}, 'Phân tích bài, làm sạch transcript và viết bài chỉ bằng một nút. ' + ui.about),
    got, h('div', { class: 'field' }, h('label', { for: 's-provider' }, 'Dùng AI của'), who),
    h('div', { class: 'field' }, h('label', { for: 's-key' }, `Khóa API ${name}`), key, h('p', { class: 'hint' }, 'Khóa chỉ nằm trong trình duyệt này, không có trong file sao lưu. Ai dùng chung trình duyệt này đều có thể lấy được khóa.')),
    btns, note, share,
    h('div', { class: 'field' }, h('label', { for: 's-model' }, ui.models), model), used,
    h('details', { open: !api.getKey() }, h('summary', {}, 'Cách lấy khóa'), h('ol', {}, ui.steps().map(x => h('li', {}, ...x)),
      h('li', {}, 'Chép khóa, dán vào ô trên. Đừng gửi khóa cho ai, kể cả trong khung chat với AI.'))));
  return box;
}

/** Chọn vài bài trong file sao lưu để thêm vào thư viện, giữ nguyên mọi thứ đang có. */
function addFromFile() {
  const box = h('div', { role: 'group', 'aria-label': 'Các bài trong file' });
  // Không giới hạn loại file: vài máy Android làm mờ file .json tải từ ứng dụng khác.
  const file = h('input', { type: 'file', id: 's-add', onchange: async () => {
    const f = file.files[0];
    if (!f) return;
    try { choose(store.readLessons(await f.text(), newId)); }
    catch (e) { box.replaceChildren(h('p', { class: 'no', role: 'status' }, e instanceof SyntaxError ? 'File không đọc được. Hãy chọn file .json tải từ Đọc Hán.' : e.message)); }
    finally { file.value = ''; }
  } });
  function choose(list) {
    if (!list.length) return box.replaceChildren(h('p', { role: 'status' }, 'File này không có bài nào.'));
    const have = new Set([...state.lessons.values()].map(store.signature));
    const rows = list.map((l, i) => {
      const dup = have.has(store.signature(l)), info = [l.kind === 'song' ? 'Bài hát' : 'Bài đọc', l.lang === 'yue' ? 'tiếng Quảng' : 'tiếng Phổ thông', `${l.sentences.length} câu`, l.sentences.some(s => s.start !== null) && 'có karaoke', dup && 'đã có trong thư viện'].filter(Boolean).join(' · ');
      const tick = h('input', { type: 'checkbox', id: 'add-' + i, checked: !dup, onchange: count });
      return { l, tick, el: h('label', { class: 'check', for: 'add-' + i }, tick, h('span', {}, h('b', { lang: 'zh' }, l.title), h('div', { class: 'hint' }, info))) };
    });
    const add = h('button', { class: 'primary', onclick: save });
    function count() { const n = rows.filter(r => r.tick.checked).length; add.textContent = n ? `Thêm ${n} bài` : 'Chọn bài để thêm'; add.disabled = !n; }
    async function save() {
      const picked = rows.filter(r => r.tick.checked).map(r => r.l);
      add.disabled = true;
      try { await store.addLessons(picked); }
      catch (e) { console.error(e); count(); return toast('Trình duyệt không lưu được, có thể do hết chỗ trống. Chưa bài nào được thêm.'); }
      const noYue = picked.some(l => l.lang === 'yue') && !await loadYue().then(() => true, () => false);
      box.replaceChildren(h('p', { role: 'status' }, `Đã thêm ${picked.length} bài.` + (noYue ? ' Chưa tải được từ điển tiếng Quảng, kiểm tra mạng rồi tải lại trang.' : '')),
        h('ul', {}, picked.map(l => h('li', {}, h('a', { href: `#/read/${l.id}`, lang: 'zh' }, l.title)))));
      toast(`Đã thêm ${picked.length} bài.`, 'Hoàn tác', async () => { for (const l of picked) await store.trashLesson(l.id); box.replaceChildren(); toast('Đã chuyển các bài vừa thêm vào thùng rác.'); });
    }
    count();
    box.replaceChildren(h('p', {}, 'Chọn bài muốn thêm:'), ...rows.map(r => r.el), h('div', { class: 'row' }, add, h('button', { onclick: () => box.replaceChildren() }, 'Hủy')));
  }
  return h('div', { class: 'field' }, h('label', { for: 's-add' }, 'Thêm bài từ file'), file, h('p', { class: 'hint' }, 'Lấy một vài bài trong file sao lưu. Bài, từ vựng và tiến độ đang có được giữ nguyên.'), box);
}

export function settings(part) {
  const options = o => o.map(([v, t]) => h('option', { value: v }, t));
  const sel = (id, name, key, opts, { num, then, hint } = {}) => {
    const el = h('select', { id, onchange: async () => { await store.saveSettings({ [key]: num ? +el.value : el.value }); then?.(); } }, options(opts));
    el.value = S()[key];
    return h('div', { class: 'field' }, h('label', { for: id }, name), el, hint && h('p', { class: 'hint' }, hint));
  };
  const voices = h('div', {}, h('p', { class: 'hint' }, 'Đang tìm giọng đọc…'));
  const drawVoices = () => voices.replaceChildren(...['cmn', 'yue'].map(k => {
    const list = media.voicesFor(k), name = k === 'yue' ? 'tiếng Quảng' : 'tiếng Phổ thông';
    if (!list.length) return h('p', { class: 'hint' }, `Trình duyệt này không có giọng ${name}. Microsoft Edge có sẵn giọng tự nhiên miễn phí cho cả hai thứ tiếng (cần mạng).`);
    return h('div', { class: 'duo' }, ['A', 'B'].map(p => {
      const key = k + p, el = h('select', { id: 'v-' + key, onchange: async () => { await store.saveSettings({ voices: { ...S().voices, [key]: el.value } }); applyVoices(); test(); } },
        options([['', 'Tự chọn'], ...list.map(v => [v.voiceURI, v.name.replace(/^Microsoft |Online \(Natural\) - .*/g, '').trim() + (/natural/i.test(v.name) ? ' (tự nhiên)' : '') + (/TW|Hant/.test(v.lang) ? ' – Đài Loan' : media.dialect(v) ? ' – phương ngữ' : '')])]));
      const test = () => media.speak(TRY[k], { rate: S().rate, second: p === 'B', lang: k === 'yue' ? 'yue' : undefined });
      el.value = list.some(v => v.voiceURI === S().voices[key]) ? S().voices[key] : '';
      return h('div', { class: 'field' }, h('label', { for: 'v-' + key }, `Giọng ${name}, người ${p}`), h('div', { class: 'row', style: 'flex-wrap:nowrap' }, el, h('button', { 'aria-label': `Nghe thử giọng ${name} ${p}`, onclick: test }, '▶')));
    }));
  }));
  media.voicesReady().then(drawVoices);
  page.cleanup = media.onVoices(drawVoices);
  const human = h('input', { type: 'checkbox', id: 's-human', checked: S().human, onchange: () => store.saveSettings({ human: human.checked }) });

  const field = S().hsk, level = h('select', { 'aria-label': 'Cấp HSK' }, options((field === 'hsk3' ? [1, 2, 3, 4, 5, 6] : [1, 2, 3, 4, 5]).map(n => [n, `đến hết HSK ${n}`])));
  const bulk = async () => {
    const ws = dict.hskWords(field, +level.value).filter(w => !state.words.has(w));
    if (!ws.length) return toast('Các từ này đã có trong sổ của bạn.');
    if (!confirm(`Đánh dấu ${ws.length} từ là đã thuộc? Từ bạn đang học được giữ nguyên.`)) return;
    const { added, undo } = await store.addWords(ws.map(w => study.newWord(w, 'known')));
    if (!added.length) return toast('Các từ này vừa được thêm ở tab khác.');
    toast(`Đã đánh dấu ${added.length} từ.`, 'Hoàn tác', async () => { await undo(); toast('Đã hoàn tác.'); });
  };
  const file = h('input', { type: 'file', id: 's-file', accept: '.json,application/json', onchange: async () => {
    const f = file.files[0];
    if (!f) return;
    try {
      const json = await f.text();
      if (!confirm('Khôi phục sẽ thay toàn bộ bài và từ vựng hiện có trên máy này. Tiếp tục?')) return;
      await store.importData(json);
      study.dropTokens();
      let yueFail = false; // dữ liệu đã thay xong, thiếu từ điển Quảng không phải là khôi phục hỏng
      if ([...state.lessons.values()].some(l => l.lang === 'yue') || [...state.words.keys()].some(dict.isYue)) await loadYue().catch(() => { yueFail = true; });
      applyCustom(); applyVoices(); applyTheme(); refreshDue(); page.route();
      toast('Đã khôi phục dữ liệu.' + (yueFail ? ' Chưa tải được từ điển tiếng Quảng, kiểm tra mạng rồi tải lại trang.' : ''));
    } catch (e) { toast(e instanceof SyntaxError ? 'File không đọc được.' : e.message); } finally { file.value = ''; }
  } });
  const n = Object.keys(S().custom).length + S().split.length;
  view.replaceChildren(h('div', { class: 'narrow' }, h('h1', { style: 'margin-bottom:1rem' }, 'Cài đặt'),
    h('section', { class: 'card' }, h('h2', {}, 'Giao diện và mục tiêu'),
      sel('s-theme', 'Nền', 'theme', [['auto', 'Theo máy'], ['dark', 'Tối, chữ ngà và vàng kim'], ['light', 'Sáng'], ['sepia', 'Vàng ấm, dịu mắt']], { then: applyTheme }),
      sel('s-size', 'Cỡ chữ khi đọc', 'size', [[22, 'Nhỏ'], [26, 'Vừa'], [32, 'Lớn'], [40, 'Rất lớn']], { num: true }),
      sel('s-goal', 'Mục tiêu mỗi ngày', 'goal', [[5, '5 phút'], [10, '10 phút'], [20, '20 phút'], [30, '30 phút'], [60, '60 phút']], { num: true, hint: 'Chỉ tính lúc bạn đang đọc, nghe hoặc ôn.' })),
    aiSection(),
    h('section', { class: 'card' }, h('h2', {}, 'Giọng đọc'), voices,
      h('label', { class: 'check', for: 's-human' }, human, h('span', {}, 'Ưu tiên giọng người thật khi đọc từng từ', h('span', { class: 'hint' }, ' (khoảng 8.500 từ HSK tiếng Phổ thông, tải từ jsDelivr khi nghe)'))),
      sel('s-rate', 'Tốc độ đọc', 'rate', [[0.6, 'Chậm'], [0.9, 'Vừa'], [1.1, 'Nhanh']], { num: true })),
    h('section', { class: 'card' }, h('h2', {}, 'Trình độ'),
      sel('s-hsk', 'Chuẩn HSK', 'hsk', [['hsk3', 'HSK 3.0 (cấp 1–9)'], ['hsk2', 'HSK 2.0 (cấp 1–6)']], { then: () => settings() }),
      h('label', {}, 'Bạn đã biết sẵn nhiều từ?'), h('div', { class: 'row', style: 'flex-wrap:nowrap' }, level, h('button', { onclick: bulk }, 'Đánh dấu đã thuộc')),
      n > 0 && h('div', { class: 'field', style: 'margin-top:1rem' }, h('label', {}, 'Tách từ tùy chỉnh'), h('button', { onclick: async () => { await store.saveSettings({ custom: {}, split: [] }); applyCustom(); settings(); toast('Đã trở về cách tách từ mặc định.'); } }, `Bỏ ${n} tùy chỉnh`))),
    h('section', { class: 'card' }, h('h2', {}, 'Sao lưu'), h('p', {}, 'Bài và từ vựng chỉ nằm trong trình duyệt này. Tải bản sao lưu để giữ an toàn hoặc chuyển sang máy khác.'),
      h('p', {}, h('button', { class: 'primary', onclick: async () => { await backup(); settings(); } }, 'Tải bản sao lưu'), S().lastBackup ? h('span', { class: 'hint' }, ` Lần gần nhất: ${ago(S().lastBackup)}`) : ''), addFromFile(),
      h('div', { class: 'field' }, h('label', { for: 's-file' }, 'Khôi phục toàn bộ từ file'), file, h('p', { class: 'hint' }, 'Thay hết bài, từ vựng và tiến độ đang có bằng nội dung trong file.'))),
    h('details', {}, h('summary', {}, 'Nguồn dữ liệu và giấy phép'), h('ul', { class: 'hint' }, [
      'Từ điển Trung–Việt: CVDICT, CC-CEDICT (CC BY-SA 4.0). Nghĩa phần lớn do AI dịch nên đôi khi chưa chuẩn.',
      'Tiếng Quảng: rime-cantonese (CC BY 4.0), CC-Canto và CC-CEDICT Cantonese Readings (CC BY-SA 3.0).',
      'Âm Hán Việt: hanviet-pinyin-wordlist của Phong Phan (MIT).',
      'Giọng người thật: audio-cmn của Hugo Lopez, giọng Yue Tan và Chen Wang (CC BY-SA).',
      'Nét chữ: Hanzi Writer (MIT), dữ liệu Make Me a Hanzi (Arphic Public License).',
      'Kết nối Claude: Anthropic TypeScript SDK (Apache-2.0).',
      'HSK: complete-hsk-vocabulary. Tần suất: jieba. Lịch ôn: ts-fsrs. Đều theo giấy phép MIT.',
    ].map(t => h('li', {}, t))))));
  if (part === 'ai') document.getElementById('s-ai').scrollIntoView();
}
