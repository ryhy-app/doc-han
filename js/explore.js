// Khám phá: các bài có sẵn, lọc theo cấp HSK và chủ đề, bấm là thêm vào thư viện. Nội dung ở data/explore.txt.
import { state } from './store.js';
import * as study from './study.js';
import { parseExplore } from './importer.js';
import { h, S, view, toast, hskLabel, hskText, saveLesson, newId } from './ui.js';

const CC = { name: 'CC BY-NC-SA 4.0', url: 'https://creativecommons.org/licenses/by-nc-sa/4.0/deed.vi' };
const SRC = {
  du: { name: 'Du Chinese', kind: 'Nguyên văn', note: m => `Nguyên văn của ${m.by}, đã tách câu và thêm bản dịch tiếng Việt do AI làm. Không dùng để kinh doanh; bản sửa đổi phải giữ cùng giấy phép.`, license: CC },
  voa: { name: 'VOA', kind: 'Rút gọn', note: () => 'Theo tin của VOA tiếng Trung (美国之音). AI rút gọn, viết lại theo cấp HSK và dịch.' },
  gv: { name: 'Global Voices', kind: 'Rút gọn', note: m => `Theo bài của ${m.by} trên Global Voices. AI rút gọn, viết lại theo cấp HSK và dịch.`, license: { name: 'CC BY 3.0', url: 'https://creativecommons.org/licenses/by/3.0/deed.vi' } },
  goc: { name: 'Bài tự viết', kind: 'Tự viết', note: m => (m.ref ? `Bài mới do AI viết và dịch, dựa trên dữ kiện trong bài của ${m.ref}. Không phải bản dịch hay bản rút gọn của bài đó.` : 'Truyện ngắn do AI viết và dịch.') },
};

let loading;
const load = () => loading ||= fetch('data/explore.txt').then(r => { if (!r.ok) throw new Error(r.status); return r.text(); }).then(parseExplore).catch(e => { loading = null; throw e; });

const link = (url, text) => (/^https:\/\//.test(url || '') ? h('a', { href: url, target: '_blank', rel: 'noopener noreferrer' }, text) : text);
/** Dòng ghi nguồn, giấy phép; đi theo bài khi đã vào thư viện. */
export function sourceNote(m) {
  const s = SRC[m?.src];
  return s ? h('p', { class: 'hint source' }, s.note(m), m.date && ` (${m.date})`, m.url && [' ', link(m.url, 'Đọc bài gốc')], s.license && [' · ', link(s.license.url, s.license.name)]) : '';
}

const added = id => [...state.lessons.values()].find(l => l.source?.id === id);
let pick = { level: '', topic: '', src: '' }; // giữ bộ lọc khi đọc xong quay lại

export async function explore() {
  const list = h('ul', { class: 'lessons' }), root = h('div', {}, h('div', { class: 'head' }, h('h1', {}, 'Khám phá'), h('a', { class: 'btn', href: '#/' }, 'Về thư viện')), h('p', { class: 'loading', role: 'status' }, 'Đang tải danh sách bài…'));
  view.replaceChildren(root);
  let all;
  try { all = await load(); } catch (e) {
    console.error(e);
    return root.lastChild.replaceWith(h('div', { class: 'empty' }, h('p', {}, 'Không tải được danh sách bài. Kiểm tra mạng rồi thử lại.'), h('button', { onclick: explore }, 'Thử lại')));
  }
  if (!root.isConnected) return; // đã sang trang khác
  // Cùng cách tính với thẻ bài ở thư viện nên hai nơi luôn hiện cùng một cấp.
  const items = all.map(m => { const st = study.lessonStats(study.lessonTokens(m), state.words); return { m, st, level: study.lessonLevel(st.count, S().hsk) }; }).sort((a, b) => a.level - b.level || a.st.total - b.st.total);
  const levels = [...new Set(items.map(x => x.level))], topics = [...new Set(items.map(x => x.m.topic))].sort((a, b) => a.localeCompare(b, 'vi'));
  const select = (key, label, options) => {
    const el = h('select', { 'aria-label': label, onchange: () => { pick[key] = el.value; draw(); } }, options.map(([v, t]) => h('option', { value: v }, t)));
    el.value = pick[key];
    if (el.selectedIndex < 0) el.value = pick[key] = '';
    return el;
  };
  const count = h('p', { class: 'hint', role: 'status' });
  function draw() {
    const found = items.filter(({ m, level }) => (!pick.level || String(level) === pick.level) && (!pick.topic || m.topic === pick.topic) && (!pick.src || m.src === pick.src));
    count.textContent = found.length ? `${found.length} bài, dễ trước. Cấp ${hskLabel()} là cấp phủ 90% số từ có trong danh sách HSK của bài.` : 'Không có bài nào khớp. Thử bỏ bớt bộ lọc.';
    list.replaceChildren(...found.map(card));
  }
  function card({ m, st, level }) {
    const mine = added(m.id);
    return h('li', { class: 'card lesson' }, h('div', { class: 'cover', 'aria-hidden': 'true' }, level ? hskText(level) : '–'),
      h('div', { class: 'about' }, h('b', { class: 'title', lang: 'zh' }, m.title),
        h('div', { class: 'meta' }, h('span', { class: 'badge' }, level ? `${hskLabel()} cấp ${hskText(level)}` : 'Ngoài HSK'), h('span', {}, m.topic), h('span', {}, `${st.total} từ`), h('span', {}, `${st.by.new.length} từ mới`)),
        h('details', {}, h('summary', { class: 'hint' }, `${SRC[m.src].kind} · ${SRC[m.src].name}`), sourceNote(m))),
      h('div', { class: 'row acts' }, mine ? h('a', { class: 'btn', href: `#/read/${mine.id}`, 'aria-label': `Mở bài ${m.title}` }, 'Mở bài') : h('button', { class: 'primary', 'aria-label': `Đọc bài ${m.title}`, onclick: e => add(m, e.currentTarget) }, 'Đọc')));
  }
  async function add(m, btn) {
    btn.disabled = true;
    const { id, title, topic, src, by, ref, url, date, sentences } = m;
    const l = { id: newId(), title, kind: 'text', lang: 'cmn', tags: ['Khám phá', topic], youtube: '', created: Date.now(), page: 0, sentences: structuredClone(sentences), source: { id, src, by, ref, url, date } };
    try { await saveLesson(l); } catch (e) { console.error(e); btn.disabled = false; return toast('Trình duyệt không lưu được bài, có thể do hết chỗ trống.'); }
    location.hash = `#/read/${l.id}`;
  }
  draw();
  root.lastChild.replaceWith(h('div', { class: 'filters even' },
    select('level', 'Lọc theo cấp HSK', [['', 'Mọi cấp'], ...levels.map(v => [String(v), v ? `${hskLabel()} cấp ${hskText(v)}` : 'Ngoài HSK'])]),
    select('topic', 'Lọc theo chủ đề', [['', 'Mọi chủ đề'], ...topics.map(t => [t, t])]),
    select('src', 'Lọc theo nguồn', [['', 'Mọi nguồn'], ...Object.entries(SRC).map(([k, v]) => [k, v.name])])), count, list);
}
