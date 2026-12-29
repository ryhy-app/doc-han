// Chép chính tả: nghe từng câu, gõ lại chữ Hán hoặc pinyin, app tô chỗ sai.
import * as store from './store.js';
import { state } from './store.js';
import * as dict from './dict.js';
import * as study from './study.js';
import * as media from './media.js';
import * as ai from './analysis.js';
import { hasHan } from './importer.js';
import { units } from './align.js';
import { check } from './spell.js';
import { h, PAGE, view, toast, page, missing, zhLang, say, setStatus, reading } from './ui.js';

const PIECE = /(\p{Script=Han}|\d|[a-z']+)/iu;

export function dictation(id, from) {
  const l = state.lessons.get(id);
  if (!l) return missing();
  const lang = l.lang === 'yue' ? 'yue' : undefined, zl = zhLang(lang), PY = lang ? 'Jyutping' : 'pinyin', tokens = study.lessonTokens(l);
  const seen = new Set(), all = l.sentences.map((s, i) => ({ s, i })).filter(({ s }) => hasHan(s.text) && !seen.has(s.text) && seen.add(s.text)); // bỏ điệp khúc lặp
  if (!all.length) return missing();
  const who = [...new Set(l.sentences.map(x => x.speaker).filter(Boolean))];
  store.bump({ read: id });
  const start = l.sentences[+from] ? +from : (l.page || 0) * PAGE; // bắt đầu từ trang đang đọc
  const done = new Map(); // số câu -> { text, r }
  let list = all, at = Math.max(0, all.findIndex(x => x.i >= start)), video = null, gone = false, veil = true, ending = false;
  const host = h('div', { class: 'video veil', hidden: !l.youtube }), card = h('div', {});
  const box = h('textarea', { rows: 2, lang: zl, autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', 'aria-label': 'Gõ lại câu vừa nghe', placeholder: `Gõ chữ Hán hoặc ${PY}` });
  // Bài không đặt tên thì tên là câu đầu: hiện ra là lộ đáp án.
  const bare = x => units(x).join(''), leak = all.some(({ s }) => bare(s.text).includes(bare(l.title)) || bare(l.title).includes(bare(s.text)));
  const cur = () => list[at];
  function play(slow) {
    const { s } = cur();
    media.stopSpeech();
    if (video && s.start !== null) { video.rate(slow ? 0.75 : 1); const d = l.shift || 0; return video.play(Math.max(0, s.start + d), s.end + d); }
    video?.pause();
    return say(s.text, { lang, second: who.indexOf(s.speaker) % 2 === 1, ...(slow && { rate: 0.6 }) });
  }
  function hush() { media.stopSpeech(); video?.pause(); }
  function go(k) { at = k; ending = false; box.value = done.get(cur().i)?.text || ''; draw(); play(); }
  function mark() {
    if (!box.value.trim()) { toast('Gõ câu bạn nghe được trước, hoặc bấm "Xem đáp án".'); return box.focus(); }
    reveal();
  }
  function reveal() { done.set(cur().i, { text: box.value.trim(), r: check(tokens[cur().i], box.value, lang) }); draw(); }
  function again() { done.delete(cur().i); draw(); play(); }
  const next = () => (at < list.length - 1 ? go(at + 1) : finish());

  /** Câu gốc, từng chữ tô theo kết quả, có cách đọc ở trên từng từ. */
  function answer(i, { marks }) {
    let k = 0;
    return h('div', { class: 'sentence', lang: zl }, tokens[i].map(t => {
      const text = t.t.split(PIECE).filter(Boolean).map(x => (PIECE.test(x) ? h('span', { class: `m-${marks[k++]}` }, x) : x));
      const p = t.w && (t.p || dict.lookup(t.w)?.readings[0].p);
      return t.w ? h('ruby', {}, text, h('rt', {}, p ? reading(p) : '')) : text;
    }));
  }
  /** Các từ nghe sai mà chưa đưa vào học. */
  function missed(i, { goal, marks }) {
    const ns = new Set(goal.filter((u, k) => marks[k] === 'no' || marks[k] === 'tone').map(u => u.n)), out = new Map();
    for (const n of ns) { const t = tokens[i][n]; if (t.w && dict.lookup(t.w) && !state.words.has(t.w)) out.set(t.w, t); }
    return [...out.values()];
  }
  function addButton(i, r) {
    const ts = missed(i, r);
    if (!ts.length) return null;
    const x = l.sentences[i], names = ts.map(t => dict.textOf(t.w)).join('、');
    return h('button', { onclick: async () => {
      for (const t of ts) if (!state.words.has(t.w)) await setStatus(t.w, 'learning', { text: x.text, vi: ai.viOf(x), lesson: id, ...(t.m && { m: t.m }), ...(t.p && !t.q && { p: dict.pinyin(t.p) }) });
      if (!gone) draw();
      toast(`Đã thêm ${names} vào phần ôn tập.`);
    } }, ts.length > 3 ? `Học ${ts.length} từ nghe sai` : `Học từ nghe sai: ${names}`);
  }
  const verdict = ({ marks, extra, pass }) => {
    if (pass) return h('p', { class: 'ok', role: 'status' }, marks.includes('sound') ? 'Nghe đúng! Có chữ cùng âm nhưng khác mặt chữ.' : 'Đúng hết!');
    const n = k => marks.filter(m => m === k).length;
    return h('p', { class: 'no', role: 'status' }, [n('no') && `${n('no')} chữ sai hoặc thiếu`, n('tone') && `${n('tone')} chữ sai thanh`, extra && !n('no') && 'có phần gõ thừa'].filter(Boolean).join(', ') + '.');
  };

  function draw() {
    if (ending) return finish();
    const { s, i } = cur(), d = done.get(i), vi = ai.viOf(s), last = at === list.length - 1;
    const nextBtn = h('button', { class: d ? 'primary' : '', onclick: next }, last ? 'Xem kết quả' : 'Câu sau');
    card.replaceChildren(h('div', { class: 'card ask' }, d
      ? [verdict(d.r), answer(i, d.r), vi && h('p', { class: 'vi' }, vi),
        d.text && h('p', { class: 'typed' }, h('span', { class: 'hint' }, 'Bạn gõ: '), h('span', { lang: zl }, d.r.typed.length ? d.r.typed.map(x => h('span', { class: `m-${x.mark}` }, x.t)) : d.text)),
        d.r.marks.some(m => m !== 'ok') && h('p', { class: 'legend' }, [['no', 'sai hoặc thiếu'], ['tone', 'sai thanh'], ['sound', 'đúng âm, khác chữ']].filter(([m]) => d.r.marks.includes(m)).map(([m, t]) => h('span', { class: `m-${m}` }, t)))]
      : [h('p', { class: 'hint' }, `Nghe rồi gõ lại bằng chữ Hán hoặc ${PY}. Không cần dấu câu, ${PY} không cần ghi thanh.`), box]),
      h('div', { class: 'row mid' }, h('button', { class: d ? '' : 'primary', onclick: mark, hidden: !!d }, 'Kiểm tra'),
        h('button', { onclick: () => { play(); if (!d) box.focus(); } }, '▶ Nghe lại'), h('button', { onclick: () => { play(true); if (!d) box.focus(); } }, 'Nghe chậm'),
        d ? h('button', { onclick: again }, 'Gõ lại') : h('button', { onclick: reveal }, 'Xem đáp án'), d && addButton(i, d.r),
        video && h('button', { 'aria-pressed': String(veil), title: 'Nhiều video có sẵn phụ đề trên hình', onclick: () => { veil = !veil; host.classList.toggle('veil', veil); draw(); } }, veil ? 'Hình: đang làm mờ' : 'Hình: rõ')),
      h('div', { class: 'pager' }, h('button', { disabled: at === 0, onclick: () => go(at - 1) }, 'Câu trước'), h('span', {}, `${at + 1} / ${list.length}`), nextBtn));
    (d ? nextBtn : box).focus({ preventScroll: true });
  }

  function finish() {
    ending = true;
    hush();
    const tried = all.filter(x => done.has(x.i)), bad = tried.filter(x => !done.get(x.i).r.pass);
    const redo = (rows, text, cls) => h('button', { class: cls, onclick: () => { rows.forEach(x => done.delete(x.i)); list = rows; go(0); } }, text);
    card.replaceChildren(h('div', { class: 'card ask' }, h('p', {}, h('b', { class: 'num' }, tried.length - bad.length), ` / ${tried.length} câu nghe đúng`),
      tried.length < all.length && h('p', { class: 'hint' }, `Còn ${all.length - tried.length} câu trong bài bạn chưa làm.`)),
      h('div', { class: 'row mid' }, bad.length > 0 && redo(bad, `Làm lại ${bad.length} câu chưa đúng`, 'primary'), redo(all, 'Làm lại từ đầu'), h('a', { class: 'btn', href: `#/read/${id}` }, 'Mở bài đọc')),
      bad.length > 0 && h('div', { class: 'card' }, bad.map(x => h('div', { class: 'miss' }, answer(x.i, done.get(x.i).r)))) || '');
    card.querySelector('button').focus({ preventScroll: true });
  }

  const keys = e => {
    if (e.isComposing || e.keyCode === 229) return; // đang chọn chữ trong bộ gõ
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); if (!ending) play(); return; }
    if (e.target === box) { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); mark(); } return; }
    // Vừa bấm vào video thì con trỏ rời ô gõ; gõ phím là quay lại ô.
    if (document.activeElement === document.body && box.isConnected && !e.ctrlKey && !e.metaKey && !e.altKey && (e.key.length === 1 || e.key === 'Process')) box.focus();
  };
  addEventListener('keydown', keys);
  page.cleanup = () => { gone = true; media.stopSpeech(); video?.destroy(); removeEventListener('keydown', keys); };
  view.replaceChildren(h('div', { class: 'quiz dictation' }, h('div', { class: 'head' }, h('h1', { lang: zl }, 'Chép chính tả', !leak && `: ${l.title}`), h('a', { class: 'btn', href: `#/read/${id}` }, 'Mở bài đọc')), host, card,
    h('p', { class: 'hint' }, 'Phím tắt: Enter = kiểm tra rồi sang câu sau, Ctrl + Enter = nghe lại.')));
  if (l.youtube && l.sentences.some(s => s.start !== null)) video = new media.Video(host, l.youtube, { ownKeys: true, onError: m => { host.hidden = true; video?.destroy(); video = null; toast(m); if (!gone) draw(); } });
  else host.hidden = true;
  draw();
  media.voicesReady(lang).then(ok => { if (!ok && !video && !gone) toast(`Trình duyệt này chưa có giọng đọc tiếng ${lang ? 'Quảng' : 'Trung'}. Thử mở app bằng Microsoft Edge.`); });
}
