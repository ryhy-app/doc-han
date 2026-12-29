// Thứ tự nét và tập viết (Hanzi Writer, MIT). Dữ liệu nét tải từng chữ khi mở.
import { h } from './ui.js';

const DATA = 'https://cdn.jsdelivr.net/npm/hanzi-writer-data@2.0/';

export function strokeBox(chars) {
  const box = h('details', { ontoggle: async () => {
    if (!box.open || box.children.length > 1) return;
    const target = h('div', { class: 'strokes' }), note = h('p', { class: 'hint', role: 'status' }, 'Đang tải…'), acts = h('div', { class: 'row' });
    const tabs = h('div', { class: 'row' }, chars.length > 1 && chars.map(c => h('button', { lang: 'zh', onclick: () => show(c) }, c)));
    box.append(tabs, target, note, acts);
    let Writer;
    try { Writer = (await import('../vendor/hanzi-writer.mjs')).default; } catch { note.textContent = 'Không tải được phần vẽ nét.'; return; }
    const css = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
    function show(c) {
      target.replaceChildren(); acts.replaceChildren();
      note.textContent = 'Đang tải…';
      [...tabs.children].forEach(b => b.setAttribute('aria-pressed', String(b.textContent === c)));
      let failed = false;
      const w = Writer.create(target, c, {
        width: 180, height: 180, padding: 8, strokeColor: css('--ink'), radicalColor: css('--accent'), outlineColor: css('--line'),
        drawingColor: css('--accent'), highlightColor: css('--accent'), strokeAnimationSpeed: 1.3, delayBetweenStrokes: 150,
        charDataLoader: (ch, ok, no) => { fetch(DATA + encodeURIComponent(ch) + '.json').then(r => (r.ok ? r.json() : Promise.reject(new Error(r.status)))).then(ok, no); },
        onLoadCharDataSuccess: () => {
          note.textContent = 'Phần tô màu khác là bộ thủ.';
          acts.replaceChildren(
            h('button', { onclick: () => { w.cancelQuiz(); w.showCharacter(); w.animateCharacter(); } }, 'Xem nét'),
            h('button', { onclick: () => {
              note.textContent = 'Viết từng nét bằng chuột hoặc ngón tay.';
              w.quiz({ onComplete: r => { note.textContent = r.totalMistakes ? `Xong, sai ${r.totalMistakes} lần.` : 'Xong, không sai nét nào.'; } });
            } }, 'Tập viết'));
        },
        onLoadCharDataError: () => {
          failed = true;
          target.replaceChildren();
          note.textContent = navigator.onLine ? `Chưa có dữ liệu nét cho chữ ${c}.` : 'Cần mạng để tải nét chữ lần đầu.';
        },
      });
      if (!failed) Promise.resolve(w.animateCharacter()).catch(() => {});
    }
    show(chars[0]);
  } }, h('summary', {}, 'Cách viết'));
  return box;
}
