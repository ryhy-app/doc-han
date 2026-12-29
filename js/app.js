// Khởi động và chuyển trang.
import * as store from './store.js';
import { state } from './store.js';
import * as dict from './dict.js';
import { parseText } from './importer.js';
import { SAMPLES } from './sample.js';
import { h, S, view, page, toast, clearToast, refreshDue, applyCustom, applyVoices, applyTheme, newId, loadMain, loadHanViet, loadClips, loadYue, keepOffline } from './ui.js';
import { library, trash, journal } from './home.js';
import { explore } from './explore.js';
import { editor } from './editor.js';
import { reader } from './reader.js';
import { review, quiz, drill, sync } from './practice.js';
import { dictation } from './dictation.js';
import { words, settings } from './more.js';
import { catchKey } from './keylink.js';

const PAGES = {
  '': library, explore, trash, journal, new: () => editor(), song: () => editor(null, 'song'), edit: editor, read: reader, drill, write: dictation, sync, review, quiz, words, settings,
};
const TAB = { review: 'review', quiz: 'review', words: 'words', journal: 'journal', settings: 'settings' };

page.route = () => {
  catchKey();
  page.cleanup(); page.cleanup = () => {};
  clearToast();
  const [, name = '', ...args] = location.hash.split('/');
  document.querySelectorAll('[data-nav]').forEach(a => (a.dataset.nav === (TAB[name] || 'library') ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')));
  page.active = ['read', 'drill', 'write', 'sync', 'quiz'].includes(name);
  scrollTo(0, 0);
  refreshDue();
  (PAGES[name] || library)(...(name === 'edit' ? [args[0]] : args));
};

async function start() {
  try {
    // Âm Hán Việt và danh sách bản thu chỉ là phần thêm, thiếu thì app vẫn chạy.
    await Promise.all([loadMain(), store.open(), loadHanViet().catch(() => {}), loadClips().catch(() => {})]);
    applyTheme(); applyVoices(); applyCustom();
    matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);
    if (!S().seeded) {
      const now = Date.now();
      for (const [i, s] of SAMPLES.entries()) await store.saveLesson({ id: newId(), title: s.title, tags: s.tags, youtube: '', created: now - i, page: 0, sentences: parseText(s.text) });
      await store.saveSettings({ seeded: true });
    }
    let yueFail = false;
    if ([...state.lessons.values(), ...state.trash.values()].some(l => l.lang === 'yue') || [...state.words.keys()].some(dict.isYue)) await loadYue().catch(() => { yueFail = true; });
    addEventListener('hashchange', page.route);
    page.route();
    if (yueFail) toast('Không tải được từ điển tiếng Quảng nên bài tiếng Quảng chưa tra được. Kiểm tra mạng rồi tải lại trang.');
  } catch (e) {
    console.error(e);
    view.replaceChildren(h('div', { class: 'empty' }, h('h1', {}, 'Không mở được ứng dụng'), h('p', {}, location.protocol === 'file:' ? 'Hãy chạy qua máy chủ web (xem README), không mở trực tiếp file.' : 'Kiểm tra kết nối mạng, và tắt chế độ ẩn danh nếu đang bật.'), h('button', { onclick: () => location.reload() }, 'Thử lại')));
  }
}
start().then(() => { if ('serviceWorker' in navigator) keepOffline().catch(() => {}); });
