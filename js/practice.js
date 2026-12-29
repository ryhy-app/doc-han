// Ôn tập trắc nghiệm, luyện nghe nói từng câu, khớp lời với video.
import * as store from './store.js';
import { state } from './store.js';
import * as dict from './dict.js';
import * as study from './study.js';
import * as media from './media.js';
import { align, parseCaptions } from './align.js';
import * as ai from './analysis.js';
import { h, S, SESSION, view, toast, page, pct, ago, missing, zh, zhLang, langOf, dueWords, refreshDue, say, sayRec, setStatus, reading } from './ui.js';

const LANGS = [['cmn', 'tiếng Phổ thông'], ['yue', 'tiếng Quảng']];

export function review() {
  const all = [...state.words.values()].filter(r => r.status === 'learning'), due = dueWords();
  const next = all.map(r => +new Date(r.card.due)).filter(t => t > Date.now()).sort((a, b) => a - b)[0];
  const starts = LANGS.map(([k, name]) => [k, name, dueWords(k).length]).filter(x => x[2]);
  view.replaceChildren(h('div', { class: 'narrow' }, h('h1', {}, 'Ôn tập'),
    h('div', { class: 'card', style: 'margin:1rem 0' },
      h('p', {}, due.length ? `${due.length} từ đến hạn hôm nay.` : all.length ? `Hôm nay đã xong. Lượt tiếp theo: ${ago(next)}.` : 'Chưa có từ nào đang học. Mở một bài và chọn "Đang học" cho từ bạn muốn nhớ.'),
      h('div', { class: 'row' }, starts.length ? starts.map(([k, name, n]) => h('a', { class: 'btn primary', href: `#/quiz/@${k}` }, `Ôn ${Math.min(n, SESSION)} từ` + (starts.length > 1 ? ` ${name}` : ''))) : h('a', { class: 'btn', href: '#/' }, 'Mở thư viện'))),
    all.length > 0 && [h('h2', {}, 'Ôn theo bài'), h('ul', { class: 'lessons' }, [...state.lessons.values()].map(l => {
      const n = study.lessonStats(study.lessonTokens(l), state.words).by.learning;
      return n.length ? h('li', { class: 'card head', style: 'margin:0' }, h('div', {}, h('b', { lang: zhLang(l.lang) }, l.title), h('div', { class: 'meta' }, h('span', {}, `${n.length} từ đang học`), h('span', {}, `${n.filter(w => study.isDue(state.words.get(w))).length} đến hạn`))), h('a', { class: 'btn', href: `#/quiz/${l.id}` }, 'Ôn')) : null;
    }))]));
}

/** id là id bài, "@cmn"/"@yue", hoặc bỏ trống để ôn thứ tiếng có nhiều từ đến hạn hơn. */
export async function quiz(id) {
  const all = !id || id[0] === '@';
  const l = all ? null : state.lessons.get(id);
  if (!all && !l) return missing();
  const code = l ? l.lang || 'cmn' : id ? id.slice(1) : dueWords('yue').length > dueWords('cmn').length ? 'yue' : 'cmn', lang = code === 'yue' ? 'yue' : undefined;
  const st = l && study.lessonStats(study.lessonTokens(l), state.words);
  let recs = l ? st.by.learning.map(w => state.words.get(w)) : dueWords(code);
  if (!recs.length) {
    return view.replaceChildren(h('div', { class: 'empty' }, h('h1', {}, l ? 'Bài này chưa có từ đang học' : 'Không còn từ nào đến hạn'),
      h('p', {}, l ? 'Mở bài, chạm vào từ rồi chọn "Đang học", hoặc bấm "Thêm 10 từ mới nên học" ở cuối bài.' : 'Quay lại sau, hoặc ôn thêm theo từng bài.'),
      h('a', { class: 'btn primary', href: l ? `#/read/${id}` : '#/review' }, l ? 'Mở bài đọc' : 'Ôn theo bài')));
  }
  recs = study.shuffle(recs).sort((a, b) => study.isDue(b) - study.isDue(a)).slice(0, SESSION);
  const pool = [...new Set([...(l ? [...st.count.keys()].filter(w => dict.lookup(w)) : []), ...[...state.words.values()].filter(r => r.status !== 'ignored').map(r => r.w)])];
  let gone = false; // đã rời trang trong lúc chờ
  page.cleanup = () => { gone = true; };
  const audio = await media.voicesReady(lang);
  if (gone) return;
  if (!audio) toast(`Không có giọng đọc tiếng ${lang ? 'Quảng' : 'Trung'} nên phần nghe tạm tắt.`);

  const queue = recs.map(r => ({ w: r.w, first: true })), missed = [], skipped = [];
  let done = 0, total = queue.length, onKey = null;
  const keys = e => { if (!e.ctrlKey && !e.altKey && !e.metaKey) onKey?.(e); };
  addEventListener('keydown', keys);
  page.cleanup = () => { gone = true; removeEventListener('keydown', keys); media.stopSpeech(); };

  function ask() {
    if (!queue.length) return finish();
    const item = queue.shift(), rec = state.words.get(item.w);
    const q = rec && study.makeQuestion(rec, pool, state.words, { audio, kind: item.kind });
    if (!q) { total--; if (rec) skipped.push(rec.w); return ask(); }
    const listen = q.kind.startsWith('listen'), order = q.kind === 'order', zl = zhLang(lang);
    const hz = q.kind === 'listenWord' || q.kind === 'cloze';
    const box = h('div', { class: 'after', 'aria-live': 'polite' });
    const bar = h('div', { class: 'bar' }, h('i', { style: `width:${pct(done / total)}` }));
    let locked = false, buttons = [], play = null, body, prompt;

    if (order) {
      const line = h('div', { class: 'built', lang: zl, 'aria-label': 'Câu của bạn' }), picked = [];
      const draw = () => {
        line.replaceChildren(...(picked.length ? picked.map((k, i) => h('button', { onclick: () => { if (!locked) { picked.splice(i, 1); draw(); } } }, q.options[k])) : [h('span', { class: 'hint', lang: 'vi' }, 'Chạm các từ bên dưới theo đúng thứ tự')]));
        buttons.forEach((b, k) => { b.disabled = locked || picked.includes(k); });
        if (picked.length === q.options.length && !locked) settle(picked.map(k => q.options[k]).join('') === q.answer, line);
      };
      buttons = q.options.map((o, k) => h('button', { class: 'hz', lang: zl, onclick: () => { picked.push(k); draw(); } }, o));
      prompt = h('div', {}, q.ctx.vi && h('p', { class: 'vi' }, q.ctx.vi), line);
      body = h('div', { class: 'tiles' }, buttons);
      draw();
    } else {
      buttons = q.options.map((o, i) => h('button', { onclick: () => answer(i) }, h('kbd', {}, i + 1), h('span', hz ? { class: 'hz', lang: zl } : {}, o)));
      if (listen) play = () => sayRec(rec);
      prompt = listen ? h('button', { class: 'speaker primary', onclick: () => play() }, 'Nghe')
        : q.kind === 'cloze' ? h('div', { class: 'sentence', lang: zl }, q.prompt.map(t => (t.w === q.w ? h('span', { class: 'blank' }, '\u00a0') : t.t)))
        : h('div', { class: 'big', lang: zl }, q.prompt);
      body = h('div', { class: 'opts' }, buttons);
    }

    function answer(i) {
      if (locked) return;
      buttons.forEach((b, k) => { b.disabled = true; if (q.options[k] === q.answer) b.classList.add('right'); else if (k === i) b.classList.add('wrong'); });
      settle(q.options[i] === q.answer);
    }
    async function settle(right, line) {
      if (locked) return;
      locked = true;
      buttons.forEach(b => { b.disabled = true; });
      line?.classList.add(right ? 'right' : 'wrong');
      // Một câu có thể có hai trật tự đúng, nên xếp sai không bị tính là quên từ; hỏi lại bằng dạng khác.
      const counts = item.first && (right || !order);
      if (counts) {
        await store.patchWord(rec.w, cur => cur && study.grade(cur, right));
        store.bump(right ? { ok: 1 } : { no: 1 });
      }
      refreshDue();
      if (gone) return;
      if (right) done++;
      else {
        if (counts) missed.push(q.w);
        queue.splice(Math.min(3, queue.length), 0, { w: q.w, first: order && item.first, kind: order ? 'cloze' : undefined });
      }
      bar.firstChild.style.width = pct(done / total);
      const next = h('button', { class: 'primary', onclick: ask }, 'Tiếp tục');
      const replay = () => (q.ctx?.text ? say(q.ctx.text, { lang }) : sayRec(rec));
      box.replaceChildren(h('div', { class: 'card' },
        h('p', { class: `res ${right ? 'ok' : 'no'}` }, right ? '✓ Đúng rồi' : order ? '✗ Khác với câu gốc bên dưới. Không tính là quên từ.' : '✗ Chưa đúng, từ này sẽ quay lại'),
        h('p', {}, zh(q.w, 'b', { style: 'font-size:1.4rem' }), ' ', study.pinyinOf(rec), dict.hanViet(q.w, rec.ctx?.p) && h('span', { class: 'hint' }, ` (${dict.hanViet(q.w, rec.ctx?.p)})`), ' · ', study.meaningOf(q.w, state.words)),
        q.ctx?.text && h('p', { lang: zl, style: 'font-size:1.15rem;margin:0' }, q.ctx.text), q.ctx?.vi && h('p', { class: 'vi' }, q.ctx.vi),
        h('div', { class: 'row' }, next, audio && h('button', { onclick: replay }, q.ctx?.text ? 'Nghe câu' : 'Nghe từ'),
          right && h('button', { onclick: async e => { e.target.disabled = true; onKey = null; await setStatus(q.w, 'known'); if (gone) return; toast(`${dict.textOf(q.w)}: đã thuộc, không hỏi nữa.`, 'Hoàn tác', () => setStatus(q.w, 'learning')); ask(); } }, 'Quá dễ, đã thuộc'))));
      next.focus();
      box.scrollIntoView({ block: 'nearest' });
      if (audio) q.kind === 'cloze' || order ? replay() : sayRec(rec);
      onKey = e => {
        if (e.key === 'r' || e.key === 'R') replay();
        else if ((e.key === 'Enter' || e.key === ' ') && !/BUTTON|^A$/.test(e.target.tagName)) { e.preventDefault(); ask(); }
      };
    }
    onKey = e => {
      const i = +e.key - 1;
      if (buttons[i] && !buttons[i].disabled) buttons[i].click();
      else if (play && (/^r$/i.test(e.key) || (e.key === ' ' && e.target.tagName !== 'BUTTON'))) { e.preventDefault(); play(); }
    };
    view.replaceChildren(h('div', { class: 'quiz' }, h('div', { class: 'head', style: 'margin:0' }, h('span', { class: 'hint' }, `${done}/${total} từ`), h('a', { href: l ? `#/read/${id}` : '#/review' }, 'Dừng ôn')), bar,
      h('h1', {}, q.kind === 'pinyin' && lang ? 'Chọn Jyutping đúng' : study.KINDS[q.kind]), h('div', { class: 'card ask' }, prompt), body, box));
    play?.();
  }
  function finish() {
    onKey = null;
    const ok = total - missed.length, words = ws => ws.map((w, i) => [i ? '、' : '', zh(w, 'b')]);
    view.replaceChildren(h('div', { class: 'quiz empty' }, h('h1', {}, total ? `Đúng ngay lần đầu ${ok}/${total} từ` : 'Chưa hỏi được từ nào'),
      missed.length ? h('p', {}, 'Cần để ý thêm: ', words(missed)) : total > 0 && h('p', {}, 'Không sai từ nào.'),
      skipped.length > 0 && h('p', {}, 'Bỏ qua vì chưa có nghĩa: ', words(skipped), '. Mở bài và ghi nghĩa của bạn cho các từ này.'),
      h('div', { class: 'row', style: 'justify-content:center' }, dueWords().length > skipped.length && h('button', { class: 'primary', onclick: () => { page.cleanup(); if (location.hash === '#/quiz') quiz(); else location.hash = '#/quiz'; } }, 'Ôn tiếp từ đến hạn'), h('a', { class: 'btn', href: '#/' }, 'Về thư viện'))));
  }
  ask();
}

// ---------- Luyện nghe nói ----------
export function drill(id) {
  const l = state.lessons.get(id);
  if (!l) return missing();
  const lang = l.lang === 'yue' ? 'yue' : undefined, zl = zhLang(lang), tokens = study.lessonTokens(l);
  const seen = new Set(), list = l.sentences.map((s, i) => ({ s, i })).filter(({ s }) => !seen.has(s.text) && seen.add(s.text)); // bỏ điệp khúc lặp
  const who = [...new Set(l.sentences.map(x => x.speaker).filter(Boolean))];
  store.bump({ read: id });
  let at = 0, shown = false, video = null, stream = null, rec = null, clip = null, gone = false;
  const host = h('div', { class: 'video', hidden: !l.youtube }), card = h('div', {}), mine = h('audio', { controls: true, hidden: true });
  const cur = () => list[at].s;
  const play = rate => {
    const s = cur();
    media.stopSpeech(); mine.pause();
    if (video && s.start !== null) { video.rate(rate ? 0.75 : 1); const d = l.shift || 0; return video.play(Math.max(0, s.start + d), s.end + d); }
    video?.pause();
    return say(s.text, { lang, second: who.indexOf(s.speaker) % 2 === 1, ...(rate && { rate }) });
  };
  const freeClip = () => { if (clip) URL.revokeObjectURL(clip); clip = null; mine.removeAttribute('src'); mine.hidden = true; };
  const go = d => { if (list[at + d]) { stopRec(true); at += d; shown = false; freeClip(); draw(); play(); } };

  function stopRec(drop) { if (rec?.state === 'recording') { rec.drop = drop; rec.stop(); } }
  let asking = false; // đang chờ quyền dùng micro
  async function record() {
    if (asking) return;
    if (rec?.state === 'recording') return stopRec();
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) return toast('Trình duyệt chỉ cho thu âm khi mở app qua localhost hoặc https.');
    media.stopSpeech(); video?.pause();
    asking = true;
    try { stream ||= await navigator.mediaDevices.getUserMedia({ audio: true }); } catch { return toast('Chưa được phép dùng micro. Bấm biểu tượng ổ khóa cạnh địa chỉ web để cho phép.'); } finally { asking = false; }
    if (gone) return release(); // rời trang trong lúc hộp hỏi quyền đang mở
    const parts = [];
    rec = new MediaRecorder(stream); // để trình duyệt tự chọn định dạng (webm hoặc mp4)
    rec.ondataavailable = e => parts.push(e.data);
    rec.onstop = () => {
      release();
      if (!rec.drop && !gone) { freeClip(); clip = URL.createObjectURL(new Blob(parts, { type: rec.mimeType })); mine.src = clip; mine.hidden = false; mine.play().catch(() => {}); }
      if (!gone) draw();
    };
    rec.start();
    draw();
  }
  function release() { stream?.getTracks().forEach(t => t.stop()); stream = null; }

  function draw() {
    const s = cur(), recording = rec?.state === 'recording', vi = ai.viOf(s);
    const focus = card.contains(document.activeElement) && document.activeElement.dataset.k;
    card.replaceChildren(h('div', { class: 'card ask' },
      shown ? [h('div', { class: 'sentence', lang: zl }, tokens[list[at].i].map(t => (t.w ? h('ruby', {}, t.t, h('rt', {}, t.p || dict.lookup(t.w) ? reading(t.p || dict.lookup(t.w).readings[0].p) : '')) : t.t))), vi && h('p', { class: 'vi' }, vi)]
        : h('p', { class: 'hint' }, 'Nghe và thử hiểu trước, rồi hiện chữ để kiểm tra.')),
      h('div', { class: 'row mid' }, h('button', { 'data-k': 'a', class: 'primary', onclick: () => play() }, '▶ Nghe'), h('button', { 'data-k': 'b', onclick: () => play(0.6) }, 'Nghe chậm'), h('button', { 'data-k': 'c', 'aria-pressed': String(shown), onclick: () => { shown = !shown; draw(); } }, shown ? 'Giấu chữ' : 'Hiện chữ')),
      h('div', { class: 'row mid' }, h('button', { 'data-k': 'd', class: recording ? 'recording' : '', onclick: record }, recording ? '■ Dừng và nghe lại' : '● Thu giọng bạn'), mine),
      h('div', { class: 'pager' }, h('button', { 'data-k': 'e', disabled: at === 0, onclick: () => go(-1) }, 'Câu trước'), h('span', {}, `${at + 1} / ${list.length}`), h('button', { 'data-k': 'f', disabled: at === list.length - 1, onclick: () => go(1) }, 'Câu sau')));
    if (focus) card.querySelector(`[data-k="${focus}"]`)?.focus();
  }
  const keys = e => {
    if (e.ctrlKey || e.metaKey || e.altKey || (e.repeat && e.key === 'r')) return;
    const f = { ' ': () => play(), Enter: () => { shown = !shown; draw(); }, ArrowLeft: () => go(-1), ArrowRight: () => go(1), r: record }[e.key];
    if (f && !(/BUTTON|^A$|AUDIO/.test(e.target.tagName) && (e.key === ' ' || e.key === 'Enter'))) { e.preventDefault(); f(); }
  };
  addEventListener('keydown', keys);
  page.cleanup = () => { gone = true; stopRec(true); release(); freeClip(); media.stopSpeech(); video?.destroy(); removeEventListener('keydown', keys); };
  view.replaceChildren(h('div', { class: 'quiz' }, h('div', { class: 'head' }, h('h1', { lang: zl }, 'Nghe nói: ', l.title), h('a', { class: 'btn', href: `#/read/${id}` }, 'Mở bài đọc')), host, card,
    h('p', { class: 'hint' }, 'Phím tắt: cách = nghe, Enter = hiện chữ, R = thu âm, ← → = đổi câu. Bản thu chỉ nằm trong bộ nhớ và mất khi sang câu khác.')));
  draw();
  if (l.youtube && l.sentences.some(s => s.start !== null)) video = new media.Video(host, l.youtube, { ownKeys: true, onError: m => { host.hidden = true; video?.destroy(); video = null; toast(m); } });
  else host.hidden = true;
  media.voicesReady(lang).then(ok => { if (!ok && !video && !gone) toast(`Trình duyệt này chưa có giọng đọc tiếng ${lang ? 'Quảng' : 'Trung'}. Thử mở app bằng Microsoft Edge.`); });
}

// ---------- Khớp lời với video ----------
export function sync(id) {
  const l = state.lessons.get(id);
  if (!l?.youtube) return missing();
  const zl = zhLang(l.lang), marks = []; // { start, end? } theo thứ tự câu
  const host = h('div', { class: 'video' }), now = h('div', { class: 'card ask' }), save = h('button', { onclick: done }, 'Lưu mốc thời gian');
  const startBtn = h('button', { onclick: mark }, 'Câu này bắt đầu (phím cách)'), endBtn = h('button', { onclick: gap }, 'Hết câu (Enter)');
  let video = null;
  const REACT = 0.25; // bù thời gian phản xạ khi bấm
  // Câu đã bấm bắt đầu mà chưa bấm hết thì vẫn đứng ở câu đó.
  const open = () => { const m = marks.at(-1); return m && m.end === undefined ? m : null; };
  function draw() {
    const on = !!open(), i = marks.length - (on ? 1 : 0), s = l.sentences[i];
    now.classList.toggle('on', on);
    now.replaceChildren(h('p', { class: 'hint' }, `Đã khớp ${i}/${l.sentences.length} câu`),
      ...(s ? [h('p', { class: 'state', role: 'status' }, on ? '● Đang ghi. Hết câu này thì bấm Enter' : 'Chờ câu này bắt đầu thì bấm phím cách'), h('div', { class: 'sentence', lang: zl }, s.text),
        h('p', { class: 'hint', lang: zl }, 'Câu sau: ' + (l.sentences[i + 1]?.text || '(hết bài)'))] : [h('p', {}, 'Đã khớp hết. Bấm lưu để dùng.')]));
    startBtn.classList.toggle('primary', !on && !!s); endBtn.classList.toggle('primary', on); save.classList.toggle('primary', !s);
    save.disabled = !marks.length;
  }
  function mark() {
    if (open()) return toast('Câu này đang ghi rồi. Hết câu thì bấm "Hết câu" để sang câu sau.');
    if (marks.length >= l.sentences.length) return;
    if (!video?.playing) return toast('Bấm phát video trước đã.');
    marks.push({ start: Math.max(0, marks.at(-1)?.end ?? 0, video.time - REACT) });
    draw();
  }
  function gap() {
    const m = open();
    if (!m) return marks.length < l.sentences.length && toast('Bấm "Câu này bắt đầu" trước đã.');
    m.end = Math.max(m.start + 0.05, video.time - REACT);
    draw();
  }
  function undo() { const m = marks.pop(); if (m) { video?.seek(m.start - 3); draw(); } }
  let saving = false;
  /** Ghi mốc vào bản mới nhất; lời hoặc video đã bị đổi ở tab khác thì mốc không còn đúng nên không ghi. */
  async function keepMarks(marks) {
    if (saving) return false;
    saving = true;
    try { return await putMarks(structuredClone(marks)); } finally { saving = false; }
  }
  async function putMarks(list) {
    const texts = x => JSON.stringify([x.youtube, x.sentences.map(s => s.text)]);
    const { cur, hit } = await store.patchLesson(id, x => { if (texts(x) !== texts(l)) return false; study.applyMarks(x.sentences, list); x.shift = 0; });
    if (hit) { state.lessons.set(id, cur); return true; }
    toast(cur ? 'Lời hoặc video của bài này vừa được sửa ở tab khác nên chưa lưu mốc. Tải lại trang rồi khớp lại.' : 'Bài này đã bị xóa ở tab khác nên không lưu được mốc.');
    return false;
  }
  async function done() {
    const left = l.sentences.length - marks.length;
    if (left && !confirm(`Còn ${left} câu chưa khớp, các câu đó sẽ đọc bằng giọng máy. Lưu luôn?`)) return;
    if (!await keepMarks(marks)) return;
    location.hash = `#/read/${id}`;
  }
  // Cách nhanh: dán bản chép lời có mốc, app tự so với bài đã nạp.
  const caps = h('textarea', { id: 'f-caps', rows: 5, lang: 'zh', placeholder: '0:05\n大家好…\n0:09\n今天我们…' }), note = h('p', { role: 'status' });
  const file = h('input', { type: 'file', id: 'f-capfile', accept: '.srt,.vtt,.lrc,.txt,text/plain', onchange: async () => { if (file.files[0]) { caps.value = await file.files[0].text(); auto(); } } });
  async function auto() {
    const rows = parseCaptions(caps.value, l.kind === 'song');
    if (!rows.length) { note.textContent = !caps.value.trim() ? 'Dán bản chép lời vào ô trên trước.' : /\p{Script=Han}/u.test(caps.value) ? 'Chưa thấy mốc thời gian như 0:05. Khi bôi đen trên YouTube, hãy chép cả cột thời gian.' : 'Bản chép này không có chữ Hán. Trong khung bản chép lời của YouTube, chọn ngôn ngữ là tiếng Trung.'; return caps.focus(); }
    const r = align(l.sentences, rows, { song: l.kind === 'song', same: dict.simplify });
    if (r.rate < 0.3) { note.textContent = `Chỉ khớp được ${pct(r.rate)} số chữ nên chưa lưu. Kiểm tra xem bản chép có đúng của video này không.`; return; }
    if (r.rate < 0.6 && !confirm(`Chỉ khớp được ${pct(r.rate)} số chữ, chữ có thể chạy lệch nhiều. Vẫn lưu?`)) return;
    if (!await keepMarks(r.marks)) return;
    location.hash = `#/read/${id}`;
    setTimeout(() => toast(`Đã khớp ${pct(r.rate)} số chữ.` + (r.guessed ? ` ${r.guessed} câu không thấy trong bản chép nên mốc là ước lượng.` : '') + ' Bấm phát video để xem chữ chạy.'), 50);
  }
  const keys = e => {
    if (e.target.closest('.auto')) return; // đang dán chữ, không phải đang bấm nhịp
    const f = { ' ': mark, Enter: gap, Backspace: undo }[e.key];
    if (f && e.repeat) return e.preventDefault(); // đang giữ phím
    if (f && !e.ctrlKey && e.target.tagName !== 'A' && !(e.key !== 'Backspace' && e.target === save)) { e.preventDefault(); f(); }
  };
  addEventListener('keydown', keys);
  page.cleanup = () => { video?.destroy(); removeEventListener('keydown', keys); };
  view.replaceChildren(h('div', { class: 'quiz' }, h('div', { class: 'head' }, h('h1', {}, 'Khớp lời với video'), h('a', { class: 'btn', href: `#/read/${id}` }, 'Hủy')),
    h('section', { class: 'card auto' }, h('h2', {}, 'Tự khớp bằng bản chép lời'),
      h('ol', {}, h('li', {}, h('a', { href: `https://www.youtube.com/watch?v=${l.youtube}`, target: '_blank', rel: 'noopener' }, 'Mở video trên YouTube'), ', bấm "…thêm" ở phần mô tả rồi chọn "Hiện bản chép lời".'),
        h('li', {}, 'Bôi đen toàn bộ bản chép, gồm cả cột thời gian, rồi chép.'), h('li', {}, h('label', { for: 'f-caps' }, 'Dán vào đây. Bài của bạn giữ nguyên chữ, app chỉ lấy thời gian.'), caps)),
      note, h('div', { class: 'row' }, h('button', { class: 'primary', onclick: auto }, 'Tự khớp và lưu')),
      h('label', { for: 'f-capfile', class: 'hint' }, 'Hoặc mở file SRT, VTT, LRC'), file),
    h('h2', {}, 'Hoặc bấm tay theo từng câu'),
    h('p', {}, 'Video không có bản chép lời thì dùng cách này. Phát video. Câu đang hiện bắt đầu được nói hoặc hát thì bấm phím cách, hết câu thì bấm Enter để sang câu sau.'), host, now,
    h('div', { class: 'row mid' }, startBtn, endBtn, h('button', { onclick: undo }, 'Lùi 1 câu (⌫)')),
    h('div', { class: 'row mid' }, h('button', { onclick: () => video?.toggle() }, 'Phát / dừng video'), save)));
  draw();
  video = new media.Video(host, l.youtube, { ownKeys: true, onError: m => { video?.destroy(); video = null; toast(m); } });
}
