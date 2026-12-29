// Trang chủ (hôm nay + thư viện), nhật ký học, thùng rác.
import * as store from './store.js';
import { state } from './store.js';
import * as study from './study.js';
import * as ai from './analysis.js';
import { h, S, view, toast, pct, ago, page, PAGE, dueWords, levelText, zhLang, backup, saveLesson, loadYue, newId } from './ui.js';
import { parseText } from './importer.js';
import { SAMPLE_YUE } from './sample.js';

const newButtons = () => h('div', { class: 'row new' }, h('a', { class: 'btn', href: '#/explore' }, 'Khám phá'), h('a', { class: 'btn primary', href: '#/new' }, 'Nạp bài'), h('a', { class: 'btn primary song', href: '#/song' }, '♪ Nạp bài hát'));
const kindOf = l => (l.kind === 'song' ? 'song' : l.lang === 'yue' ? 'yue' : 'text');
const cover = l => h('div', { class: `cover ${kindOf(l)}`, lang: zhLang(l.lang), 'aria-hidden': 'true' }, (l.title.match(/\p{Script=Han}/gu) || l.sentences[0]?.text.match(/\p{Script=Han}/gu) || ['文']).slice(0, 2).join(''));

async function addYueSample() {
  try { await loadYue(); } catch { return toast('Không tải được từ điển tiếng Quảng. Kiểm tra mạng rồi thử lại.'); }
  const l = { id: newId(), title: SAMPLE_YUE.title, kind: 'text', lang: 'yue', tags: SAMPLE_YUE.tags, youtube: '', created: Date.now(), page: 0, sentences: parseText(SAMPLE_YUE.text) };
  await saveLesson(l);
  location.hash = `#/read/${l.id}`;
}

function week() {
  const names = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'], goal = S().goal;
  return h('div', { class: 'week' }, [6, 5, 4, 3, 2, 1, 0].map(k => {
    const d = new Date(); d.setDate(d.getDate() - k);
    const m = state.log[store.dayKey(d)]?.min || 0, text = `${names[d.getDay()]}: ${Math.round(m)} phút`;
    return h('div', { class: k ? '' : 'now', title: text, role: 'img', 'aria-label': text }, h('i', {}, h('b', { style: `height:${m ? Math.max(12, Math.min(100, m / goal * 100)) : 0}%`, class: m >= goal ? 'full' : '' })), names[d.getDay()]);
  }));
}

function today() {
  const min = state.log[store.dayKey()]?.min || 0, goal = S().goal, due = dueWords().length;
  const last = [...state.lessons.values()].filter(l => l.opened).sort((a, b) => b.opened - a.opened)[0];
  const pages = last && Math.ceil(last.sentences.length / PAGE);
  return h('section', { class: 'today', 'aria-label': 'Hôm nay' },
    h('div', { class: 'card' }, h('h2', {}, 'Hôm nay'),
      h('p', {}, h('b', { class: 'num' }, Math.floor(min)), ` / ${goal} phút`, min >= goal && h('span', { class: 'ok' }, ' ✓ đủ mục tiêu')), week()),
    h('div', { class: 'card' }, h('h2', {}, 'Ôn từ'),
      h('p', {}, due ? [h('b', { class: 'num' }, due), ' từ đến hạn'] : 'Không có từ nào đến hạn.'),
      due ? h('a', { class: 'btn primary', href: '#/quiz' }, 'Ôn ngay') : h('a', { class: 'btn', href: '#/review' }, 'Ôn thêm theo bài')),
    last ? h('div', { class: 'card' }, h('h2', {}, 'Đọc tiếp'),
      h('p', { class: 'clip', lang: zhLang(last.lang) }, last.title, pages > 1 && h('span', { class: 'hint' }, ` · trang ${last.page + 1}/${pages}`)), h('a', { class: 'btn primary', href: `#/read/${last.id}` }, 'Mở bài'))
      : h('div', { class: 'card' }, h('h2', {}, 'Bắt đầu'), h('p', {}, 'Chọn bài có sẵn theo cấp HSK, hoặc nạp bài của bạn.'), h('a', { class: 'btn primary', href: '#/explore' }, 'Khám phá')));
}

const trashLink = () => state.trash.size > 0 && h('p', { style: 'margin-top:1rem' }, h('a', { href: '#/trash' }, `Thùng rác (${state.trash.size})`));

export function library() {
  if (!state.lessons.size) {
    return view.replaceChildren(h('div', { class: 'empty' }, h('h1', {}, 'Chưa có bài nào'),
      h('p', {}, 'Dán một đoạn hội thoại, bài báo, phụ đề YouTube hoặc lời bài hát để bắt đầu.'), newButtons(), trashLink()));
  }
  const list = h('ul', { class: 'lessons' });
  const tags = [...new Set([...state.lessons.values()].flatMap(l => l.tags))].sort();
  const options = o => o.map(([v, t]) => h('option', { value: v }, t));
  const q = h('input', { type: 'search', placeholder: 'Tìm theo tên hoặc nội dung', 'aria-label': 'Tìm bài', oninput: draw });
  const pick = h('select', { 'aria-label': 'Lọc theo loại hoặc nhãn', onchange: draw }, options([['', 'Tất cả'], ['@text', 'Bài đọc'], ['@song', 'Bài hát'], ['@cmn', 'Tiếng Phổ thông'], ['@yue', 'Tiếng Quảng'], ...tags.map(t => [t, '#' + t])]));
  const sort = h('select', { 'aria-label': 'Sắp xếp', onchange: async () => { await store.saveSettings({ sort: sort.value }); draw(); } }, options([['opened', 'Mở gần đây'], ['created', 'Nạp gần đây'], ['easy', 'Dễ trước'], ['title', 'Tên A–Z'], ['manual', 'Tự sắp xếp']]));
  sort.value = S().sort;
  const is = { '': () => true, '@text': l => l.kind !== 'song', '@song': l => l.kind === 'song', '@cmn': l => l.lang !== 'yue', '@yue': l => l.lang === 'yue' };
  const by = {
    opened: (a, b) => (b.l.opened || b.l.created) - (a.l.opened || a.l.created), created: (a, b) => b.l.created - a.l.created,
    easy: (a, b) => b.st.coverage - a.st.coverage, title: (a, b) => a.l.title.localeCompare(b.l.title, 'zh'),
    manual: (a, b) => place(a.l.id) - place(b.l.id) || b.l.created - a.l.created,
  };
  const place = id => S().order.indexOf(id); // bài mới nạp chưa có chỗ (-1) nên nằm trên cùng
  let shown = []; // id các bài đang hiện, theo đúng thứ tự trên màn hình
  /** Đổi chỗ với bài ngay trên (-1) hoặc ngay dưới (1) đang hiện. Đang xem kiểu khác thì lấy thứ tự đó làm gốc. */
  async function move(id, step) {
    const near = shown[shown.indexOf(id) + step];
    if (!near) return;
    const order = [...state.lessons.values()].map(l => ({ l, st: S().sort === 'easy' ? study.lessonStats(study.lessonTokens(l), state.words) : null })).sort(by[S().sort] || by.opened).map(x => x.l.id).filter(x => x !== id);
    order.splice(order.indexOf(near) + (step > 0 ? 1 : 0), 0, id);
    const from = S().sort;
    await store.saveSettings({ order, sort: 'manual' });
    sort.value = 'manual';
    draw();
    // Giữ con trỏ bàn phím ở bài vừa chuyển để bấm tiếp được.
    const [up, down] = list.children[shown.indexOf(id)]?.querySelectorAll('.move button') || [];
    const b = step < 0 ? up : down;
    (b?.disabled ? (step < 0 ? down : up) : b)?.focus();
    if (from !== 'manual') toast('Đã chuyển sang kiểu Tự sắp xếp.');
  }
  function draw() {
    const s = q.value.trim().toLowerCase(), f = is[pick.value] || (l => l.tags.includes(pick.value));
    const found = [...state.lessons.values()].filter(l => f(l) && (!s || l.title.toLowerCase().includes(s) || l.sentences.some(x => x.text.includes(s) || x.vi?.toLowerCase().includes(s))))
      .map(l => ({ l, st: study.lessonStats(study.lessonTokens(l), state.words) })).sort(by[S().sort] || by.opened);
    shown = found.map(x => x.l.id);
    list.replaceChildren(...found.map(card));
    if (!found.length) list.append(h('li', { class: 'empty' }, pick.value === '@yue' && !s
      ? [h('p', {}, 'Chưa có bài tiếng Quảng nào. Khi nạp bài, chọn "Tiếng Quảng Đông", hoặc thử bài mẫu.'), h('button', { class: 'primary', onclick: addYueSample }, 'Thêm bài mẫu tiếng Quảng')] : 'Không có bài nào khớp.'));
  }
  function card({ l, st }, i) {
    const learn = st.by.learning.reduce((n, w) => n + st.count.get(w), 0) / (st.total || 1);
    return h('li', { class: 'card lesson' }, cover(l),
      h('div', { class: 'about' },
        h('a', { class: 'title', href: `#/read/${l.id}`, lang: zhLang(l.lang) }, l.title),
        h('div', { class: 'meta' }, l.kind === 'song' && h('span', { class: 'badge song' }, '♪ Bài hát'), h('span', { class: `badge ${l.lang === 'yue' ? 'yue' : ''}` }, levelText(l, st)),
          h('span', {}, `${st.total} từ`), h('span', {}, `${st.by.new.length} từ mới`), l.youtube && h('span', {}, 'YouTube'), !ai.pending(l).length && h('span', {}, 'Đã phân tích AI'), l.tags.map(t => h('span', {}, '#' + t))),
        h('div', { class: 'bar', role: 'img', 'aria-label': `Đã biết ${pct(st.coverage)}, đang học ${pct(learn)}` }, h('i', { style: `width:${pct(st.coverage)}` }), h('i', { class: 'learn', style: `width:${pct(learn)}` })),
        h('div', { class: 'hint' }, `Đã biết ${pct(st.coverage)} · Nạp ${ago(l.created)}`, l.opened && ` · Mở ${ago(l.opened)}`)),
      h('div', { class: 'move' }, h('button', { title: 'Chuyển lên', 'aria-label': `Chuyển lên: ${l.title}`, disabled: i === 0, onclick: () => move(l.id, -1) }, '↑'),
        h('button', { title: 'Chuyển xuống', 'aria-label': `Chuyển xuống: ${l.title}`, disabled: i === shown.length - 1, onclick: () => move(l.id, 1) }, '↓')),
      h('div', { class: 'row acts' }, h('a', { class: 'btn', href: `#/quiz/${l.id}` }, 'Ôn'), h('a', { class: 'btn', href: `#/drill/${l.id}` }, 'Nghe nói'), h('a', { class: 'btn', href: `#/edit/${l.id}` }, 'Sửa'),
        h('button', { class: 'btn danger', 'aria-label': `Xóa bài ${l.title}`, onclick: () => remove(l) }, 'Xóa')));
  }
  /** Vẽ lại sau khi xóa hoặc hoàn tác, giữ nguyên ô tìm, bộ lọc và chỗ đang cuộn. */
  let top = today();
  const bin = h('div', {}, trashLink());
  function refresh() {
    if (!list.isConnected) return; // đã sang trang khác
    if (!state.lessons.size || !top.isConnected) return library();
    const next = today(); top.replaceWith(next); top = next;
    bin.replaceChildren(trashLink() || '');
    draw();
  }
  async function remove({ id, title }) {
    if (!confirm(`Xóa bài "${title}"? Bài sẽ nằm trong Thùng rác 30 ngày.`)) return;
    await store.trashLesson(id);
    refresh();
    toast('Đã chuyển bài vào thùng rác.', 'Hoàn tác', async () => { await store.restoreLesson(id); if (/^(#\/?)?$/.test(location.hash)) (list.isConnected ? refresh : library)(); });
  }
  draw();
  const risky = state.words.size >= 20 && Date.now() - S().lastBackup > 7 * 864e5;
  view.replaceChildren(...[top,
    risky && h('div', { class: 'card notice row' }, h('span', {}, S().lastBackup ? `Lần sao lưu gần nhất: ${ago(S().lastBackup)}.` : 'Bạn chưa sao lưu lần nào.', ' Dữ liệu chỉ nằm trong trình duyệt này.'), h('button', { onclick: async () => { await backup(); library(); } }, 'Tải bản sao lưu')),
    h('div', { class: 'head' }, h('h1', {}, 'Thư viện'), newButtons()),
    h('div', { class: 'filters' }, q, pick, sort), list, bin].filter(Boolean));
}

export function trash() {
  const items = [...state.trash.values()].sort((a, b) => b.deleted - a.deleted);
  const row = l => h('li', { class: 'card lesson' }, cover(l), h('div', { class: 'about' }, h('b', { lang: zhLang(l.lang) }, l.title), h('div', { class: 'hint' }, `Xóa ${ago(l.deleted)}`)),
    h('div', { class: 'row acts' }, h('button', { onclick: async () => { await store.restoreLesson(l.id); page.route(); toast('Đã khôi phục bài.'); } }, 'Khôi phục'),
      h('button', { class: 'danger', onclick: async () => { if (confirm(`Xóa hẳn "${l.title}"? Không thể lấy lại.`)) { await store.purgeLesson(l.id); trash(); } } }, 'Xóa hẳn')));
  view.replaceChildren(h('div', { class: 'narrow' }, h('div', { class: 'head' }, h('h1', {}, 'Thùng rác'), h('a', { class: 'btn', href: '#/' }, 'Về thư viện')),
    h('p', { class: 'hint' }, 'Bài tự xóa hẳn sau 30 ngày. Từ vựng đã học không bị ảnh hưởng.'),
    items.length ? h('ul', { class: 'lessons' }, items.map(row)) : h('p', { class: 'empty' }, 'Không có bài nào trong thùng rác.')));
}

export function journal() {
  const days = Object.entries(state.log).sort((a, b) => (a[0] < b[0] ? 1 : -1));
  const since = new Date(); since.setDate(since.getDate() - 29);
  const recent = days.filter(([k, d]) => k >= store.dayKey(since) && (d.min >= 1 || d.ok + d.no > 0)), sum = f => recent.reduce((n, [, d]) => n + f(d), 0);
  const ok = sum(d => d.ok), asked = ok + sum(d => d.no), ws = [...state.words.values()];
  const stat = (n, t) => h('div', { class: 'card' }, h('b', { class: 'num' }, n), h('div', { class: 'hint' }, t));
  const cap = s => s[0].toUpperCase() + s.slice(1);
  const lesson = id => { const l = state.lessons.get(id); return l ? h('a', { href: `#/read/${id}`, lang: zhLang(l.lang) }, l.title) : h('span', {}, state.trash.has(id) ? `${state.trash.get(id).title} (trong thùng rác)` : 'Bài đã xóa'); };
  view.replaceChildren(h('div', { class: 'narrow' }, h('div', { class: 'head' }, h('h1', {}, 'Nhật ký học')),
    h('div', { class: 'stats' }, stat(recent.length, 'ngày có học trong 30 ngày'), stat(Math.round(sum(d => d.min)), 'phút học trong 30 ngày'), stat(asked ? pct(ok / asked) : '–', 'trả lời đúng ngay'),
      stat(ws.filter(w => w.status === 'known' || (w.status === 'learning' && study.stage(w) >= 3)).length, 'từ đã thuộc hoặc sắp thuộc')),
    days.length ? h('ul', { class: 'lessons' }, days.slice(0, 90).map(([k, d]) => h('li', { class: 'card' }, h('div', { class: 'head', style: 'margin:0' }, h('b', {}, cap(ago(k + 'T12:00'))),
      h('span', { class: 'hint' }, [`${Math.round(d.min)} phút`, d.ok + d.no > 0 && `ôn ${d.ok + d.no} từ, đúng ${d.ok}`, d.add > 0 && `thêm ${d.add} từ`].filter(Boolean).join(' · '))),
      d.read.length > 0 && h('div', { class: 'meta' }, d.read.map(lesson)))))
      : h('p', { class: 'empty' }, 'Nhật ký bắt đầu ghi từ hôm nay. Mở một bài để có dòng đầu tiên.')));
}
