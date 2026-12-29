// Trình đọc: chạm để tra từ, nghe, đánh dấu mức thuộc, phân tích bằng AI.
import * as store from './store.js';
import { state } from './store.js';
import * as dict from './dict.js';
import * as study from './study.js';
import * as media from './media.js';
import { sourceNote } from './explore.js';
import * as ai from './analysis.js';
import { ask, aiName, getKey } from './llm.js';
import { units, unitAt } from './align.js';
import { h, S, PAGE, view, toast, page, pct, copy, missing, zhLang, levelText, hskLabel, hskText, statusKey, setStatus, bulkBar, refreshDue, applyCustom, say, sayWord, reading, contour, loadEnglish, prettyDef, aiRunner, loadYue } from './ui.js';
import { strokeBox } from './strokes.js';

export function reader(id, jump) {
  const l = state.lessons.get(id);
  if (!l) return missing();
  const inRange = p => Math.max(0, Math.min(p || 0, Math.ceil(l.sentences.length / PAGE) - 1));
  l.page = inRange(l.sentences[+jump] ? Math.floor(+jump / PAGE) : l.page);
  store.bump({ read: id });
  const lang = l.lang === 'yue' ? 'yue' : undefined, zl = zhLang(lang), PY = lang ? 'Jyutping' : 'Pinyin';
  const who = [...new Set(l.sentences.map(x => x.speaker).filter(Boolean))];
  let tokens = study.lessonTokens(l);
  /** Tab khác đã sửa hoặc xóa bài này: dùng bản của họ, không ghi đè. */
  async function reopen(cur, msg = 'Bài này vừa được sửa ở tab khác nên đã mở lại bản mới.') {
    if (cur) state.lessons.set(id, cur); else { state.lessons.delete(id); msg = 'Bài này đã bị xóa ở tab khác.'; }
    if (cur?.lang === 'yue') await loadYue().catch(() => {}); // tab này có thể chưa tải từ điển tiếng Quảng
    if (!root.isConnected) return;
    if (cur) page.route(); else location.hash = '#/';
    setTimeout(() => toast(msg), 50);
  }
  /** Sửa bài: đổi ngay trên màn hình, rồi đổi đúng phần đó trong kho. fn chạy hai lần nên phải gán giá trị cố định. */
  let edits = 0; // số lần sửa đang ghi dở
  async function edit(fn) {
    const was = store.signature(l);
    fn(l);
    study.dropTokens(l);
    edits++;
    let r;
    try { r = await store.patchLesson(id, x => { if (store.signature(x) !== was) return false; fn(x); }); } finally { edits--; }
    const { cur, hit } = r;
    if (!hit) reopen(cur);
    return hit;
  }
  let cutting = false, sel = null, video = null, only = -1, playing = false, run = 0, loop = false;

  const lines = h('div', { onclick: pick, onpointerdown: grab, oncontextmenu: e => { if (drag?.on || eaten) e.preventDefault(); }, onkeydown: e => { if ((e.key === 'Enter' || e.key === ' ') && e.target.closest('.tok')) { e.preventDefault(); pick(e); } } });
  const panel = h('aside', { class: 'card panel idle', 'aria-label': 'Chi tiết từ' });
  const root = h('div', { class: l.youtube ? 'reader vid' : 'reader' });
  const stats = h('div', { class: 'meta' });
  const legend = h('div', { class: 'legend' });
  const pager = h('div', { class: 'pager' });
  const videoBox = h('div', { class: 'video', hidden: !l.youtube });
  const playBtn = h('button', { onclick: playAll }, 'Nghe cả bài');
  const aiBox = h('div', { class: 'card ai', hidden: true });
  const isB = s => who.indexOf(s.speaker) % 2 === 1;

  function toggles() {
    const cyc = (key, opts) => { const i = Math.max(0, opts.findIndex(o => o[0] === S()[key])); return h('button', { onclick: async () => { await store.saveSettings({ [key]: opts[(i + 1) % opts.length][0] }); drawTools(); drawLines(); } }, opts[i][1]); };
    const box = (name, key, opts, use) => {
      const el = h('select', { 'aria-label': name, onchange: async () => { await store.saveSettings({ [key]: +el.value }); use(); } }, opts.map(([v, t]) => h('option', { value: v }, t)));
      el.value = S()[key];
      return el;
    };
    return [playBtn,
      h('button', { 'aria-pressed': String(loop), title: 'Bật rồi bấm ▶ ở một câu để nghe lặp lại câu đó', onclick: () => { loop = !loop; if (video) video.loop = loop; if (!loop && !video) stop(); drawTools(); } }, 'Lặp câu'),
      h('button', { 'aria-pressed': String(!!bar), title: 'Chạm nhiều từ rồi đổi mức thuộc một lần', onclick: () => many(!bar) }, 'Chọn nhiều từ'),
      video ? box('Tốc độ video', 'vrate', [[0.5, 'Tốc độ 0,5×'], [0.75, 'Tốc độ 0,75×'], [1, 'Tốc độ 1×']], () => video?.rate(S().vrate))
        : box('Tốc độ đọc', 'rate', [[0.6, 'Đọc chậm'], [0.9, 'Đọc vừa'], [1.1, 'Đọc nhanh']], () => {}),
      video && hasTimes() && h('button', { 'aria-pressed': String(S().karaoke), title: 'Tô từng từ theo tiếng trong video', onclick: async () => { await store.saveSettings({ karaoke: !S().karaoke }); unpaint(); drawTools(); } }, 'Karaoke'),
      video && hasTimes() && shiftBox(),
      box('Cỡ chữ', 'size', [[22, 'Chữ nhỏ'], [26, 'Chữ vừa'], [32, 'Chữ lớn'], [40, 'Chữ rất lớn']], drawLines),
      cyc('pinyin', [['all', `${PY}: tất cả`], ['learn', `${PY}: từ chưa thuộc`], ['none', `${PY}: ẩn`]]),
      cyc('color', [['status', 'Màu: mức thuộc'], ...(lang ? [] : [['hsk', 'Màu: cấp HSK']]), ['tone', 'Màu: thanh điệu'], ['none', 'Màu: tắt']]),
      h('button', { 'aria-expanded': String(!aiBox.hidden), onclick: () => { aiBox.hidden = !aiBox.hidden; drawAi(); drawTools(); } }, 'Phân tích bằng AI'),
      l.sentences.some(ai.viOf) && viButton()];
  }
  /** Bản dịch: ẩn → che, chạm từng câu để tự kiểm tra → hiện hết. */
  function viButton() {
    const now = S().showVi, next = !now ? 'peek' : now === 'peek' ? true : false;
    return h('button', { 'aria-pressed': String(!!now), title: 'Bấm để đổi: ẩn, chạm từng câu để xem, hiện hết', onclick: async () => { peeked.clear(); await store.saveSettings({ showVi: next }); drawTools(); drawLines(); } },
      (l.sentences.some(s => s.ai) ? 'Dịch và giải thích' : 'Bản dịch') + (now === 'peek' ? ': chạm để xem' : now ? ': hiện' : ': ẩn'));
  }
  const peeked = new Set(); // các câu đã chạm xem nghĩa
  function meaning(x, i) {
    const vi = ai.viOf(x), all = [vi && h('p', { class: 'vi' }, vi), explain(x)].filter(Boolean);
    if (!S().showVi || !all.length) return null;
    if (S().showVi !== 'peek' || peeked.has(i)) return all;
    const b = h('button', { class: 'peek', onclick: () => { peeked.add(i); b.replaceWith(h('div', { class: 'peeked', tabindex: -1 }, all)); lines.querySelector(`[data-i="${i}"] .peeked`)?.focus({ preventScroll: true }); } }, 'Xem nghĩa');
    return b;
  }
  /** Gợi ý bài đọc tiếp: chưa mở trước, rồi tới bài nhiều từ đã biết nhất. */
  function nextBox() {
    const list = [...state.lessons.values()].filter(o => o !== l && o.id !== id && (o.lang === 'yue') === !!lang)
      .map(o => ({ o, know: study.lessonStats(study.lessonTokens(o), state.words).coverage })).sort((a, b) => !!a.o.opened - !!b.o.opened || b.know - a.know);
    if (!list.length) return null;
    let k = 0;
    const box = h('div', { class: 'card row next' });
    const draw = () => {
      const { o, know } = list[k];
      box.replaceChildren(h('div', { class: 'grow' }, h('div', { class: 'hint' }, `Đọc gì tiếp? · ${o.opened ? 'đã mở' : 'chưa đọc'} · đã biết ${pct(know)}`), h('a', { href: `#/read/${o.id}`, lang: zl }, o.title)),
        ...(list.length > 1 ? [h('button', { onclick: () => { k = (k + 1) % list.length; draw(); box.querySelector('button').focus(); } }, 'Bài khác')] : []));
    };
    draw();
    return box;
  }
  const hasTimes = () => l.sentences.some(x => x.start !== null);
  /** Chỉnh cả bài sớm hoặc trễ hơn khi mốc bị lệch đều. */
  function shiftBox() {
    const el = h('select', { 'aria-label': 'Chỉnh chữ sớm hoặc trễ', onchange: () => { const v = +el.value; edit(x => { x.shift = v; }); } },
      [-2, -1.5, -1, -0.6, -0.3, 0, 0.3, 0.6, 1, 1.5, 2].map(v => h('option', { value: v }, v ? `Chữ ${v < 0 ? 'sớm' : 'trễ'} hơn ${String(Math.abs(v)).replace('.', ',')}s` : 'Chữ đúng mốc')));
    el.value = l.shift || 0;
    return el;
  }
  let aiBusy = null; // khối đang chạy; trong lúc đó không vẽ lại khung AI
  /** Khung phân tích AI: gọi AI, hoặc chép prompt từng phần và dán kết quả. Kiểm tra rồi mới lưu. */
  function drawAi(msg = '') {
    const left = ai.pending(l).length, total = ai.uniqueCount(l), n = Math.min(left, ai.BATCH);
    const note = h('p', { role: 'status' }, msg);
    const box = h('textarea', { id: 'ai-out', rows: 5, placeholder: '{"i":1,"w":[…' });
    const redraw = () => { tokens = study.lessonTokens(l); closePanel(); drawTools(); drawLines(); drawStats(); };
    if (aiBusy) return aiBox.replaceChildren(h('h2', {}, 'Phân tích bằng AI'), aiBusy);
    const auto = async ({ signal, status }) => {
      let ok = 0, doubt = 0, err = '';
      // Chốt tên bài và các câu được gửi ngay lúc bấm. Mỗi câu chỉ gửi một lần: câu lệch nguyên văn, hoặc câu bị xóa phân tích ở tab khác, phải bấm lại.
      const name = aiName(), title = l.title, todo = new Set(ai.pending(l).map(s => s.text)), missed = new Set();
      const skip = new Set(l.sentences.map(s => s.text).filter(t => !todo.has(t)));
      aiBusy = runner;
      drawAi();
      try {
        for (let sent; (sent = ai.pending(l, skip).slice(0, ai.BATCH).map(s => s.text)).length;) {
          const size = sent.length;
          const at = k => `Đã xong ${total - ai.pending(l).length}/${total} câu. ` + (k ? `Đang nhận câu ${k}/${size} của phần này…` : `${name} đang đọc và suy nghĩ…`);
          status(at(0));
          const a = await ask(ai.buildPrompt({ ...l, title }, skip), { signal, onWait: s => status(`Google giới hạn số lượt mỗi phút, tự chạy tiếp sau ${s} giây…`), onText: t => status(at(Math.min(size, t.split(/"i"\s*:/).length - 1))) });
          // Dừng hoặc rớt mạng giữa chừng vẫn giữ các câu đã nhận trọn vẹn.
          const r = await take(a.text, skip);
          ok += r.ok; doubt += r.doubt;
          if (a.error) { err = a.error; break; }
          if (!r.ok) { err = `${name} trả lời không khớp với bài. Hãy bấm lại, hoặc chọn mô hình khác trong Cài đặt.`; break; }
          if (a.cut) { err = `${name} dừng giữa chừng. Bấm lại để làm tiếp các câu còn lại.`; break; }
          const still = new Set(ai.pending(l).map(s => s.text));
          sent.forEach(t => { skip.add(t); if (still.has(t)) missed.add(t); });
        }
      } catch (e) { err = e.message; } finally { aiBusy = null; }
      const rest = missed.size;
      drawAi([ok > 0 && `Đã nhận ${ok} câu.`, err, !err && rest > 0 && `Còn ${rest} câu ${name} tách lệch với nguyên văn, bấm lại để thử tiếp.`, doubt > 0 && doubtText(doubt)].filter(Boolean).join(' '));
    };
    const doubtText = k => `${k} từ có pinyin khác từ điển, được gạch chân đỏ để bạn kiểm tra.`;
    const runner = aiRunner(`Phân tích ${left} câu bằng ${aiName()}`, auto);
    const apply = async () => {
      if (!box.value.trim()) return box.focus();
      let r;
      try { r = await take(box.value); } catch (e) { note.textContent = e.message; return; }
      if (!r.ok) {
        note.textContent = r.bad ? 'Không câu nào khớp với bài này. Kiểm tra xem có dán nhầm kết quả của bài khác hoặc phần khác không.'
          : 'Không đọc được kết quả. Hãy chép toàn bộ câu trả lời của AI, gồm các dòng bắt đầu bằng {.';
        return;
      }
      drawAi(`Đã nhận ${r.ok} câu.` + (r.bad ? ` ${r.bad} câu lệch với nguyên văn nên bị bỏ, sẽ có lại trong prompt tiếp theo.` : '')
        + (r.doubt ? ' ' + doubtText(r.doubt) : ''));
    };
    /** Nhận kết quả AI, lưu và vẽ lại bài. Không lưu được thì bỏ luôn trong bộ nhớ, để không báo nhầm là đã xong. */
    const take = async (text, skip) => {
      const before = new Set(ai.pending(l).map(s => s.text)), r = ai.applyResult(l, text, skip);
      if (!r.ok) return r;
      const got = new Map(l.sentences.filter(s => s.ai && before.has(s.text)).map(s => [s.text, s.ai]));
      const undo = () => l.sentences.forEach(s => { if (before.has(s.text)) delete s.ai; });
      let now, saved;
      try { ({ cur: now, saved } = await store.saveAi(l, got)); } catch (e) { undo(); console.error(e); throw new Error('Trình duyệt không lưu được phân tích, có thể do hết chỗ trống trên ổ đĩa. Dọn bớt rồi thử lại.'); }
      // Người dùng vừa đổi người nói, chỉnh lệch… trong lúc lưu: chờ ghi xong rồi lấy bản có cả thay đổi đó.
      while (now && edits) { await new Promise(ok => { setTimeout(ok, 20); }); now = await store.fresh(id); }
      if (!now) { undo(); reopen(null); throw new Error('Bài này đã bị xóa ở tab khác nên không lưu phân tích.'); }
      // Nội dung đã khác thì dừng hẳn: không tự gửi nội dung mới mà người dùng chưa bấm phân tích.
      if (store.signature(now) !== store.signature(l)) {
        const msg = `Bài này vừa được sửa ở tab khác nên AI dừng lại. Đã lưu phân tích của ${saved} câu còn khớp.`;
        undo(); reopen(now, msg); throw new Error(msg);
      }
      Object.assign(l, now, { page: l.page });
      study.dropTokens(l);
      tokens = study.lessonTokens(l);
      if (!S().showVi) await store.saveSettings({ showVi: true });
      if (root.isConnected) redraw(); else tokens = study.lessonTokens(l);
      // Từ đang học lấy từ bài này nhận luôn nghĩa theo ngữ cảnh.
      const upd = [];
      for (const rec of state.words.values()) {
        if (rec.ctx?.lesson !== l.id) continue;
        const i = l.sentences.findIndex(s => s.text === rec.ctx.text);
        const t = i >= 0 && l.sentences[i].ai && tokens[i].find(x => x.w === rec.w);
        if (t) upd.push({ ...rec, ctx: ctxOf(i, t) });
      }
      if (upd.length) await store.saveCtx(upd);
      return r;
    };
    const clear = async () => {
      if (!confirm('Xóa toàn bộ phân tích AI của bài này để làm lại?')) return;
      if (!await edit(x => x.sentences.forEach(s => { delete s.ai; }))) return;
      redraw();
      drawAi('Đã xóa phân tích.');
    };
    aiBox.replaceChildren(...[
      h('h2', {}, `Phân tích bằng AI: ${total - left}/${total} câu`), note,
      left > 0 && runner,
      left > 0 && h('details', {}, h('summary', {}, 'Cách khác: chép prompt sang AI bất kỳ'), h('ol', {},
        h('li', {}, h('button', { class: 'primary', onclick: () => copy(ai.buildPrompt(l)) }, `Chép prompt cho ${n} câu${total > left ? ' tiếp theo' : left > n ? ' đầu' : ''}`)),
        h('li', {}, 'Dán vào Claude, ChatGPT hoặc Gemini và gửi.'),
        h('li', {}, h('label', { for: 'ai-out' }, 'Chép toàn bộ câu trả lời, dán vào đây'), box, h('button', { style: 'margin-top:.5rem', onclick: apply }, 'Kiểm tra và lưu')))),
      left === 0 && h('p', {}, 'Cả bài đã được phân tích. AI vẫn có thể sai, nhất là ở ẩn dụ và sắc thái.'),
      total > left && h('button', { class: 'danger', onclick: clear }, 'Xóa phân tích'),
    ].filter(Boolean));
  }
  const tools = h('div', { class: 'row tools' });
  function drawTools() {
    const at = [...tools.children].indexOf(document.activeElement);
    tools.replaceChildren(...toggles().filter(Boolean));
    if (at >= 0) tools.children[at]?.focus(); // vẽ lại nhưng giữ chỗ đang đứng của bàn phím
    const L = S().color === 'status' ? [['var(--new)', 'Từ mới'], ['var(--l1)', 'Mới học'], ['var(--l3)', 'Sắp thuộc'], ['transparent', 'Đã thuộc hoặc bỏ qua']]
      : S().color === 'tone' ? (lang ? ['1 cao bằng', '2 lên cao', '3 giữa bằng', '4 xuống thấp', '5 lên thấp', '6 thấp bằng'] : ['1 ngang cao', '2 đi lên', '3 thấp rồi lên', '4 đi xuống', 'Thanh nhẹ']).map((t, i) => [`var(--t${i + 1})`, t])
      : S().color === 'hsk' && !lang ? [['#3f9e63', 'HSK 1–2'], ['#3d83d1', 'HSK 3–4'], ['#d98a1f', 'HSK 5–6'], ['#c2483d', S().hsk === 'hsk3' ? 'HSK 7–9 hoặc ngoài HSK' : 'Ngoài HSK']] : [];
    legend.replaceChildren(...L.map(([c, t]) => h('span', {}, h('i', { style: `background:${c}` }), t)));
  }
  function drawStats() {
    const st = study.lessonStats(tokens, state.words);
    stats.replaceChildren(...[levelText(l, st), `${st.total} từ`, `${st.by.new.length} từ mới`, `${st.by.learning.length} đang học`, `Đã biết ${pct(st.coverage)}`].map(t => h('span', {}, t)));
  }

  function drawLines() {
    const s = S(), from = l.page * PAGE, pages = Math.ceil(l.sentences.length / PAGE);
    lines.className = `c-${s.color} ${s.pinyin === 'none' ? 'nopy' : s.pinyin === 'learn' ? 'learnpy' : ''}`;
    lines.style.setProperty('--size', s.size + 'px');
    painted = null;
    lines.replaceChildren(...l.sentences.slice(from, from + PAGE).map((x, k) => {
      const i = from + k;
      const stanza = l.kind === 'song' && k > 0 && l.sentences[i - 1].para !== x.para;
      return h('div', { class: `line${stanza ? ' stanza' : ''}`, 'data-i': i },
        h('button', { class: `who ${x.speaker ? (isB(x) ? 'b' : '') : 'none'}`, title: 'Đổi người nói: A, B, không ghi', 'aria-label': `Người nói: ${x.speaker || 'chưa ghi'}. Bấm để đổi`, 'data-who': '' }, x.speaker ? [...x.speaker].slice(0, 2).join('') : '·'),
        h('div', {}, h('div', { class: 'zh', lang: zl }, glue(tokens[i].map((t, n) => {
          if (!t.w) return h('span', { class: 'punc' }, t.t);
          const e = dict.lookup(t.w);
          return h('span', { class: 'tok', role: 'button', tabindex: 0, 'data-w': t.w, 'data-n': n, 'data-s': statusKey(t.w), 'data-h': e?.[s.hsk] || 0 }, h('span', { class: t.q ? 'py doubt' : 'py' }, t.p || e ? reading(t.p || e.readings[0].p) : ''), t.t);
        }))), meaning(x, i)),
        h('button', { class: 'play', 'aria-label': 'Nghe câu này', 'data-play': '' }, '▶'));
    }));
    const go = d => async () => { video?.pause(); stop(); const p = inRange(l.page + d); if (!await edit(x => { x.page = p; })) return; drawLines(); scrollTo(0, 0); };
    pager.hidden = pages < 2;
    pageBtn.hidden = pages < 2;
    pager.replaceChildren(h('button', { disabled: l.page === 0, onclick: go(-1) }, 'Trang trước'), `${l.page + 1} / ${pages}`, h('button', { disabled: l.page >= pages - 1, onclick: go(1) }, 'Trang sau'));
    mark();
    if (bar) marks();
  }
  const explain = x => (x.ai?.g || x.ai?.n) && h('div', { class: 'explain' },
    x.ai.g && h('p', {}, h('b', {}, 'Ngữ pháp: '), x.ai.g), x.ai.n && h('p', {}, h('b', {}, 'Hàm ý: '), x.ai.n));
  const ctxOf = (i, t) => ({
    text: l.sentences[i].text, vi: ai.viOf(l.sentences[i]), lesson: l.id,
    ...(t.m && { m: t.m }), ...(t.p && !t.q && { p: dict.pinyin(t.p) }),
  });
  /** Giữ dấu câu ngắn dính với từ đứng trước để không rớt xuống đầu dòng. */
  function glue(els) {
    const out = [];
    for (const el of els) {
      const prev = out.at(-1);
      if (prev?.className === 'tok' && el.className === 'punc' && /^[，。！？；：、…—”’」』）),.!?;:]{1,3}$/.test(el.textContent)) out[out.length - 1] = h('span', { class: 'grp' }, prev, el);
      else out.push(el);
    }
    return out;
  }
  const picks = new Map(); // chế độ chọn nhiều: từ → ngữ cảnh ở chỗ vừa chạm
  let bar = null;
  function many(on) {
    if (on && (sel || range)) closePanel();
    picks.clear();
    bar?.remove();
    bar = on ? bulkBar(picks, { done: after, extra: [
      h('button', { onclick: () => {
        tokens.slice(l.page * PAGE, (l.page + 1) * PAGE).forEach((r, k) => r.forEach(t => { if (t.w && !state.words.has(t.w) && !picks.has(t.w)) picks.set(t.w, ctxOf(l.page * PAGE + k, t)); }));
        if (!picks.size) toast('Trang này không còn từ mới.');
        marks();
      } }, 'Chọn từ mới trang này'),
      h('button', { onclick: () => { picks.clear(); marks(); } }, 'Bỏ chọn'),
      h('button', { onclick: () => many(false) }, 'Xong')] }) : null;
    if (bar) root.append(bar);
    drawTools(); marks();
  }
  function marks() {
    lines.querySelectorAll('.tok').forEach(x => {
      const on = !!bar && picks.has(x.dataset.w);
      x.classList.toggle('picked', on);
      if (bar) x.setAttribute('aria-pressed', String(on)); else x.removeAttribute('aria-pressed');
    });
    bar?.draw();
  }
  /**
   * Chọn một đoạn chữ. Chuột: kéo từ từ đầu tới từ cuối. Cảm ứng: chạm giữ rồi kéo (kéo ngay vẫn là cuộn trang);
   * giữ rồi thả tại chỗ thì lấy cả câu. Đang ở chế độ chọn nhiều từ thì kéo sẽ chọn các từ đi qua.
   */
  let range = null, drag = null, eaten = false, eatTimer = 0; // range: { a: [câu, từ], b: [câu, từ] }
  const before = (p, q) => p[0] - q[0] || p[1] - q[1];
  const spot = tok => [+tok.closest('.line').dataset.i, +tok.dataset.n];
  /** Từ nằm dưới con trỏ; rơi vào khoảng trống hoặc dấu câu thì lấy từ gần nhất cùng câu. */
  function tokAt(x, y) {
    const el = document.elementFromPoint(x, y), hit = el?.closest('.tok');
    if (hit && lines.contains(hit)) return hit;
    const row = el?.closest('.line');
    if (!row || !lines.contains(row)) return null;
    let best = null, min = Infinity;
    for (const t of row.querySelectorAll('.tok')) {
      const r = t.getBoundingClientRect(), dx = Math.max(r.left - x, 0, x - r.right), dy = Math.max(r.top - y, 0, y - r.bottom), d = dx + dy * 4;
      if (d < min) { min = d; best = t; }
    }
    return best;
  }
  function paintRange(r) {
    lines.querySelectorAll('.tok').forEach(t => { const p = r && spot(t); t.classList.toggle('inrange', !!r && before(r.a, p) <= 0 && before(p, r.b) <= 0); });
  }
  function grab(e) {
    eaten = false; // chạm lần mới
    if (drag || e.button || !e.isPrimary || !e.target.closest('.zh')) return;
    const mouse = e.pointerType === 'mouse', first = tokAt(e.clientX, e.clientY);
    if (!first) return;
    const from = spot(first), ctl = new AbortController(), opt = { signal: ctl.signal };
    const me = drag = { on: false, r: null };
    const to = p => { me.r = before(from, p) <= 0 ? { a: from, b: p } : { a: p, b: from }; paintRange(me.r); };
    const end = () => { clearTimeout(timer); ctl.abort(); drag = null; }, drop = () => { end(); paintRange(range); };
    me.drop = drop;
    const timer = mouse ? 0 : setTimeout(() => { me.on = true; navigator.vibrate?.(15); to(from); }, 380);
    addEventListener('pointermove', v => {
      if (v.pointerId !== e.pointerId) return;
      if (mouse && !(v.buttons & 1)) return drop(); // đã thả chuột ở ngoài trang hoặc trên khung video
      if (!me.on && !mouse) { if (Math.hypot(v.clientX - e.clientX, v.clientY - e.clientY) > 10) end(); return; }
      const t = tokAt(v.clientX, v.clientY);
      if (!t || (!me.on && !before(spot(t), from))) return;
      me.on = true;
      to(spot(t));
    }, opt);
    // Đang chọn thì trang không cuộn theo ngón tay.
    addEventListener('touchmove', v => { if (me.on && v.cancelable) v.preventDefault(); }, { ...opt, passive: false });
    addEventListener('pointercancel', v => { if (v.pointerId === e.pointerId) drop(); }, opt);
    addEventListener('blur', drop, opt);
    addEventListener('pointerup', v => {
      if (v.pointerId !== e.pointerId) return;
      end();
      if (!me.on) return;
      const still = !before(me.r.a, me.r.b);
      if (still && mouse) return paintRange(range); // kéo đi rồi quay về chỗ cũ: coi như bấm vào từ đó
      eaten = true; // cú bấm đi kèm lúc thả tay không được tính là tra từ
      clearTimeout(eatTimer);
      eatTimer = setTimeout(() => { eaten = false; }, 400); // máy chậm thì cú bấm tới trễ
      if (bar) {
        eachTok(me.r, (i, t) => { if (!picks.has(t.w)) picks.set(t.w, ctxOf(i, t)); });
        paintRange(null);
        return marks();
      }
      showRange(still ? whole(me.r) : me.r);
    }, opt);
  }
  function eachTok(r, fn) {
    for (let i = r.a[0]; i <= r.b[0]; i++) tokens[i].forEach((t, n) => { if (t.w && before(r.a, [i, n]) <= 0 && before([i, n], r.b) <= 0) fn(i, t, n); });
  }
  /** Mở rộng ra trọn các câu chạm tới. */
  const whole = r => ({ a: [r.a[0], tokens[r.a[0]].findIndex(t => t.w)], b: [r.b[0], tokens[r.b[0]].findLastIndex(t => t.w)] });
  /** Khung bên cạnh sắp vẽ lại: rời ô đang gõ để ghi chú kịp lưu. */
  const leaveField = () => { if (panel.contains(document.activeElement)) document.activeElement.blur(); };
  function showRange(r) {
    leaveField();
    trRun?.stop?.();
    sel = null; range = r;
    mark();
    drawRange();
    const first = lines.querySelector(`[data-i="${r.a[0]}"] [data-n="${r.a[1]}"]`);
    if (first && matchMedia('(max-width: 860px)').matches && first.getBoundingClientRect().bottom > innerHeight * 0.45) first.scrollIntoView({ block: 'start' });
  }
  const partVi = new Map(); // bản dịch của đoạn lẻ, chỉ giữ tới khi rời trang
  let trRun = null;
  /** Khung của đoạn đang chọn: nghe, bản dịch, nghĩa từng từ. */
  function drawRange(msg = '') {
    const r = range, parts = [];
    for (let i = r.a[0]; i <= r.b[0]; i++) {
      const row = tokens[i], first = row.findIndex(t => t.w), last = row.findLastIndex(t => t.w);
      if (first < 0) continue; // câu không có từ nào
      const lo = i === r.a[0] ? r.a[1] : first, hi = i === r.b[0] ? r.b[1] : last, all = lo <= first && hi >= last;
      parts.push({ i, full: all, text: all ? l.sentences[i].text : row.slice(lo, hi + 1).map(t => t.t).join('') });
    }
    const x = p => l.sentences[p.i], key = p => `${x(p).text}|${p.text}`;
    const viFor = p => (p.full ? ai.viOf(x(p)) : partVi.get(key(p)) || '');
    const todo = parts.filter(p => !viFor(p)), text = parts.map(p => p.text).join('\n');
    const quick = parts.filter(p => (p.full ? !x(p).vi && !x(p).ai?.vi && x(p).tr : partVi.has(key(p))));
    const run = async (list, { signal, status }) => {
      const a = await ask(ai.translatePrompt(l, list), { signal, onWait: s => status(`Google giới hạn số lượt mỗi phút, tự chạy tiếp sau ${s} giây…`) });
      const got = ai.readTranslation(a.text, list.length, !!(a.error || a.cut)), save = new Map();
      got.forEach((vi, k) => { const p = list[k]; if (p.full) save.set(x(p).text, vi); else partVi.set(key(p), vi); });
      if (save.size) {
        // Lưu vào mọi câu giống hệt (điệp khúc). Bài đã đổi ở tab khác thì edit tự mở lại bản mới.
        if (!await edit(o => o.sentences.forEach(s => { if (save.has(s.text)) s.tr = save.get(s.text); }))) return '';
        if (root.isConnected) { drawTools(); if (S().showVi) drawLines(); }
      }
      const out = a.error || (got.size < list.length ? `${aiName()} trả lời thiếu ${list.length - got.size} đoạn. Bấm lại để dịch tiếp.` : '');
      if (range === r && root.isConnected) drawRange(out);
      return out;
    };
    const runner = (list, label) => { trRun = aiRunner(label, o => run(list, o), msg || (getKey() ? '' : 'Cần một khóa AI, khóa Gemini có gói miễn phí.')); return trRun; };
    const listen = () => {
      const s0 = x(parts[0]), s1 = x(parts.at(-1)), d = l.shift || 0;
      if (parts.every(p => p.full && timed(x(p)))) {
        if (parts.length === 1) return playLine(parts[0].i);
        stop(); only = -1; video.loop = loop;
        return video.play(Math.max(0, s0.start + d), s1.end + d);
      }
      video?.pause(); stop();
      return say(text, { second: isB(s0), lang });
    };
    const chop = async () => { try { await navigator.clipboard.writeText(text); toast('Đã chép đoạn này.'); } catch { prompt('Trình duyệt chặn sao chép tự động. Nhấn Ctrl+C để chép:', text); } };
    const words = [], seen = new Set();
    eachTok(r, (i, t, n) => { if (!seen.has(t.w)) { seen.add(t.w); words.push({ i, t, n }); } });
    const partial = parts.some(p => !p.full);
    panel.classList.remove('idle');
    root.classList.add('open');
    panel.replaceChildren(...[
      h('div', { class: 'head', style: 'margin:0;flex-wrap:nowrap' }, h('h2', { style: 'margin:0' }, partial ? 'Đoạn đã chọn' : parts.length > 1 ? `${parts.length} câu` : 'Cả câu'),
        h('div', { class: 'row', style: 'flex-wrap:nowrap' }, h('button', { 'aria-label': 'Nghe đoạn này', onclick: listen }, '▶'), h('button', { class: 'close', onclick: closePanel }, 'Đóng'))),
      ...parts.map(p => {
        const vi = viFor(p), rest = !p.full && ai.viOf(x(p));
        const py = tokens[p.i].filter((t, n) => t.w && before(r.a, [p.i, n]) <= 0 && before([p.i, n], r.b) <= 0).map(t => { const q = t.p || dict.lookup(t.w)?.readings[0].p; return q ? dict.pinyin(q) : ''; }).join(' ');
        return h('div', { class: 'piece' }, h('div', { class: 'src', lang: zl }, p.text), h('div', { class: 'py' }, py), vi && h('p', { class: 'out' }, vi), !vi && rest && h('p', { class: 'hint' }, 'Cả câu: ', rest));
      }),
      todo.length > 0 ? runner(todo, `Dịch bằng ${aiName()}`) : msg && h('p', { class: 'hint', role: 'status' }, msg),
      h('div', { class: 'row' }, partial && h('button', { onclick: () => showRange(whole(r)) }, 'Lấy cả câu'), h('button', { onclick: chop }, 'Chép chữ Hán'),
        h('a', { class: 'btn', href: `https://translate.google.com/?sl=${lang || 'zh-CN'}&tl=vi&op=translate&text=${encodeURIComponent(text)}`, target: '_blank', rel: 'noopener' }, 'Mở Google Dịch')),
      h('details', { open: true }, h('summary', {}, `Nghĩa từng từ (${words.length})`), h('ul', { class: 'gloss' }, words.map(({ i, t, n }) => h('li', {},
        h('button', { class: 'plain', lang: zl, title: 'Tra từ này', onclick: () => openWord(i, n) }, dict.textOf(t.w)), h('span', {}, t.m || study.meaningOf(t.w, state.words) || '(không có trong từ điển)'))))),
      quick.length > 0 && !todo.length && h('details', {}, h('summary', {}, 'Bản dịch chưa ổn?'), h('p', { class: 'hint' }, 'Bản này do AI dịch nên có thể sai.'), runner(quick, `Dịch lại bằng ${aiName()}`)),
    ].filter(Boolean));
    panel.scrollTop = 0;
  }
  function openWord(i, n) { leaveField(); trRun?.stop?.(); range = null; sel = { i, n }; mark(); drawPanel(); }
  function mark() {
    paintRange(range);
    lines.querySelectorAll('.tok.sel').forEach(x => x.classList.remove('sel'));
    if (sel) lines.querySelector(`[data-i="${sel.i}"] [data-n="${sel.n}"]`)?.classList.add('sel');
  }
  function repaint(w) {
    lines.querySelectorAll('.tok').forEach(x => { if (x.dataset.w === w) x.dataset.s = statusKey(w); });
    drawStats();
  }
  /** Karaoke: tô từ đang đọc và gạch chân các từ đã đọc trong câu i. */
  let painted = null;
  function unpaint() { painted = null; lines.querySelectorAll('.sing, .sung').forEach(x => x.classList.remove('sing', 'sung')); }
  function paint(i, t) {
    if (!S().karaoke) return;
    const at = unitAt(l.sentences[i], t, l.kind === 'song');
    if (painted === `${i}:${at}`) return;
    if (painted?.split(':')[0] !== String(i)) unpaint();
    painted = `${i}:${at}`;
    const row = lines.querySelector(`.line[data-i="${i}"]`);
    let k = 0;
    tokens[i].forEach((tok, n) => {
      const from = k;
      k += units(tok.t).length;
      const el = tok.w && row?.querySelector(`[data-n="${n}"]`);
      if (!el) return;
      el.classList.toggle('sing', at >= from && at < k);
      el.classList.toggle('sung', at >= k);
    });
  }
  function highlight(i) {
    const cur = lines.querySelector('.line.now');
    if (cur?.dataset.i === String(i)) return;
    cur?.classList.remove('now');
    if (i < 0) unpaint();
    const el = lines.querySelector(`.line[data-i="${i}"]`);
    el?.classList.add('now');
    const r = el?.getBoundingClientRect();
    const roof = getComputedStyle(videoBox).position === 'sticky' ? Math.max(80, videoBox.getBoundingClientRect().bottom) : 80; // điện thoại: video nằm trên chữ
    if (r && (r.bottom > innerHeight * 0.85 || r.top < roof)) el.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }

  function stop() { run++; playing = false; media.stopSpeech(); playBtn.textContent = video?.playing ? 'Dừng video' : 'Nghe cả bài'; highlight(-1); }
  const timed = x => video && x.start !== null;
  async function playLine(i) {
    const x = l.sentences[i];
    if (!timed(x)) video?.pause(); // câu không có mốc thì đọc bằng giọng máy, đừng chồng lên tiếng video
    stop();
    highlight(i);
    if (timed(x)) { only = i; video.loop = loop; return video.play(Math.max(0, x.start + (l.shift || 0)), x.end + (l.shift || 0)); }
    const me = run;
    let ok;
    do ok = await say(x.text, { second: isB(x), lang });
    while (ok !== false && loop && me === run && await new Promise(ok => { setTimeout(() => ok(me === run), 600); }));
  }
  async function playAll() {
    if (video) { video.loop = false; return video.toggle(); }
    if (playing) return stop();
    stop();
    const me = ++run;
    playing = true;
    playBtn.textContent = 'Dừng';
    const end = Math.min(l.sentences.length, (l.page + 1) * PAGE);
    for (let i = l.page * PAGE; i < end && me === run; i++) { highlight(i); if (await say(l.sentences[i].text, { second: isB(l.sentences[i]), lang }) === false) break; }
    if (me === run) stop();
  }

  async function pick(e) {
    const row = e.target.closest('.line');
    if (!row) return;
    const i = +row.dataset.i, x = l.sentences[i];
    if (e.target.closest('[data-play]')) return playLine(i);
    if (e.target.closest('[data-who]')) {
      const next = !x.speaker ? 'A' : x.speaker === 'A' ? 'B' : '';
      return await edit(o => { o.sentences[i].speaker = next; }) && drawLines();
    }
    const tok = e.target.closest('.tok');
    if (eaten) { eaten = false; return; }
    if (!tok) return;
    if (bar) {
      const w = tok.dataset.w;
      if (!picks.delete(w)) picks.set(w, ctxOf(i, tokens[i][+tok.dataset.n]));
      return marks();
    }
    openWord(i, +tok.dataset.n);
    if (matchMedia('(max-width: 860px)').matches && tok.getBoundingClientRect().bottom > innerHeight * 0.45) tok.scrollIntoView({ block: 'start' });
    if (!video?.playing) { stop(); sayWord(tok.dataset.w, tokens[i][sel.n].p); }
  }

  function closePanel() {
    const back = sel && panel.contains(document.activeElement) && lines.querySelector(`[data-i="${sel.i}"] [data-n="${sel.n}"]`);
    leaveField();
    trRun?.stop?.(); trRun = null; range = null;
    sel = null; mark(); panel.classList.add('idle'); root.classList.remove('open'); idlePanel();
    if (back) back.focus({ preventScroll: true });
  }
  const onEsc = e => { if (e.key !== 'Escape') return; if (sel || range) closePanel(); else if (bar) many(false); };
  addEventListener('keydown', onEsc);
  function idlePanel() {
    const st = study.lessonStats(tokens, state.words);
    panel.replaceChildren(h('h2', {}, 'Chạm vào một từ để tra'), h('p', { class: 'hint' }, 'Chọn "Đang học" để từ đó vào phần ôn tập, kèm câu bạn vừa đọc.'), h('p', { class: 'hint' }, matchMedia('(hover: hover)').matches ? 'Giữ chuột kéo qua nhiều từ để dịch cả đoạn hoặc cả câu.' : 'Chạm giữ một từ để dịch cả câu, giữ rồi kéo để chọn một đoạn.'),
      h('p', {}, `Bài này có ${st.by.new.length} từ mới và ${st.by.learning.length} từ đang học.`));
  }
  function drawPanel() {
    const { i, n } = sel, x = l.sentences[i], t = tokens[i][n], w = t.w, e = dict.lookup(w), rec = state.words.get(w);
    const ctx = ctxOf(i, t), word = dict.textOf(w), hv = dict.hanViet(w, t.p), py0 = t.p || e?.readings[0].p;
    const ck = c => (lang ? 'yue:' : '') + c; // khóa tra của một chữ trong bài này
    const fits = r => !!t.p && ai.samePinyin(dict.pinyin(r.p), dict.pinyin(t.p));
    const chars = [...word], next = tokens[i][n + 1];
    const set = async s => {
      const cur = state.words.get(w); // ô nghĩa và ghi chú lưu tại chỗ nên rec có thể đã cũ
      if (s === 'new' && (cur?.card?.reps || own.value.trim() || note.value.trim()) && !confirm(`Đưa "${word}" về từ mới? Tiến độ ôn và ghi chú của từ này sẽ bị xóa.`)) return;
      await setStatus(w, s, ctx); repaint(w); drawPanel();
    };
    const btn = (s, name) => h('button', { 'data-st': s, 'aria-pressed': String((rec?.status || 'new') === s), onclick: () => set(s) }, name);
    // Lưu tại chỗ, không vẽ lại cả ô: vẽ lại sẽ làm mất ô ghi chú vừa bấm sang.
    const keep = async patch => {
      await store.patchWord(w, cur => ({ ...(cur || study.newWord(w, 'learning', ctx)), ...patch }));
      repaint(w); refreshDue();
      if (!sel || tokens[sel.i]?.[sel.n]?.w !== w) return; // đã chuyển sang từ khác
      if (!panel.contains(note) && !panel.contains(document.activeElement)) return drawPanel(); // khung đã vẽ lại trước khi ghi xong
      panel.querySelectorAll('[data-st]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.st === (state.words.get(w)?.status || 'new'))));
    };
    const own = h('input', { id: 'p-mean', value: rec?.meaning || '', placeholder: dict.shortMeaning(w), onchange: () => keep({ meaning: own.value.trim() }) });
    const note = h('textarea', { id: 'p-note', rows: 2, value: rec?.note || '', onchange: () => keep({ note: note.value.trim() }) });
    const enBox = h('details', { ontoggle: async () => {
      if (!enBox.open || enBox.dataset.done) return;
      enBox.dataset.done = 1;
      const out = h('div', {}, 'Đang tải…');
      enBox.append(out);
      try {
        await loadEnglish();
        out.replaceChildren(...(dict.english(w) || []).map(r => h('p', {}, h('b', {}, dict.pinyin(r.p) + ': '), r.defs.join('; '))));
        if (!out.childNodes.length) out.append('Không có nghĩa tiếng Anh.');
      } catch { delete enBox.dataset.done; out.replaceChildren('Không tải được. Đóng rồi mở lại để thử tiếp.'); }
    } }, h('summary', {}, 'Nghĩa tiếng Anh'));
    const reseg = async patch => { await store.saveSettings(patch); applyCustom(); tokens = study.lessonTokens(l); closePanel(); drawLines(); drawStats(); };
    // Câu đã có phân tích AI thì sửa ngay trên phân tích đó, không đụng tới từ điển chung.
    const editAi = async (count, items) => {
      if (cutting) return; // bấm đúp: lần sau sẽ cắt nhầm vào kết quả của lần trước
      const ws = structuredClone(x.ai.w);
      ws.splice(t.k, count, ...items);
      if (!ai.align(x.text, ws)) return toast('Không tách được chỗ này.');
      cutting = true;
      try { if (!await edit(o => o.sentences.forEach(s => { if (s.text === x.text && s.ai) s.ai.w = structuredClone(ws); }))) return; } finally { cutting = false; }
      tokens = study.lessonTokens(l); closePanel(); drawLines(); drawStats();
    };
    const merge = () => {
      if (t.k !== undefined) return editAi(2, [[t.t + next.t, `${t.p} ${next.p}`.trim(), '', 0]]);
      const nw = ck(t.t + next.t); reseg({ custom: { ...S().custom, [nw]: 1 }, split: S().split.filter(s => s !== nw) }); };
    const cutUp = () => {
      if (t.k !== undefined) {
        const syl = t.p.split(' '), cs = [...t.t];
        const read = (c, j) => (syl.length === cs.length ? syl[j] : dict.lookup(ck(c)) ? dict.pinyin(dict.lookup(ck(c)).readings[0].p) : '');
        return editAi(1, cs.map((c, j) => [c, read(c, j), '', 0]));
      }
      const custom = { ...S().custom }; delete custom[ck(t.t)]; reseg({ custom, split: [...new Set([...S().split, ck(t.t)])] }); };

    // Đã có nghĩa trong câu thì gập nghĩa từ điển lại để nút mức thuộc luôn trong tầm mắt.
    const dictPart = els => (t.m && e ? [h('details', {}, h('summary', {}, 'Mọi nghĩa trong từ điển'), els)] : els);
    panel.classList.remove('idle');
    root.classList.add('open');
    panel.replaceChildren(...[
      h('div', { class: 'head', style: 'margin:0;flex-wrap:nowrap' }, h('div', { class: 'word', lang: zl }, word),
        h('div', { class: 'row', style: 'flex-wrap:nowrap' }, h('button', { 'aria-label': 'Nghe từ này', onclick: () => sayWord(w, t.p) }, '▶'), h('button', { class: 'close', onclick: closePanel }, 'Đóng'))),
      hv && h('div', {}, h('span', { class: 'hint' }, 'Hán Việt: '), h('b', { class: 'hv' }, hv)),
      e?.yue && e.simp !== word && h('div', { class: 'hint', lang: 'zh' }, 'Giản thể: ' + e.simp),
      e && !lang && h('div', { class: 'row' }, e[S().hsk] ? h('span', { class: 'badge' }, `${hskLabel()} cấp ${hskText(e[S().hsk])}`) : h('span', { class: 'hint' }, 'Ngoài HSK'), e.readings[0].trad !== w && h('span', { class: 'hint', lang: 'zh' }, 'Phồn thể: ' + e.readings[0].trad)),
      t.k !== undefined && (t.m || t.p) && h('div', { class: 'incontext' }, h('div', { class: 'hint' }, 'Trong câu này (AI)'),
        h('span', { class: 'py' }, t.p), ' ', h('b', {}, t.m), t.q ? h('p', { class: 'no', style: 'margin:0' }, 'Cách đọc này khác từ điển, bạn nên kiểm tra lại.') : null),
      py0 && contour(py0, lang),
      rec?.meaning && h('p', {}, h('b', {}, rec.meaning)),
      e?.fromCmn && h('p', { class: 'hint' }, 'Nghĩa lấy từ chữ tương ứng trong tiếng Phổ thông, có thể lệch khi nói tiếng Quảng.'),
      ...dictPart(e ? [...e.readings].sort((a, b) => fits(b) - fits(a)).map(r => h('div', {}, h('div', { class: 'py' }, dict.pinyin(r.p)), r.defs.length > 0 && h('ol', { class: 'defs' }, r.defs.map(d => h('li', {}, prettyDef(d)))))) : [h('p', { class: 'hint' }, 'Không có trong từ điển. Bạn có thể tự ghi nghĩa bên dưới.')]),
      h('div', { class: 'statuses', role: 'group', 'aria-label': 'Mức thuộc' }, btn('learning', 'Đang học'), btn('known', 'Đã thuộc'), btn('ignored', 'Bỏ qua'), btn('new', 'Từ mới')),
      h('button', { onclick: () => showRange(whole({ a: [i, n], b: [i, n] })) }, 'Dịch cả câu'),
      rec?.status === 'learning' && h('p', { class: 'hint' }, study.isDue(rec) ? 'Đến hạn ôn.' : `Ôn lại ngày ${new Date(rec.card.due).toLocaleDateString('vi-VN')}.`),
      explain(x) && h('details', {}, h('summary', {}, 'Giải thích câu'), h('p', { class: 'vi' }, ai.viOf(x)), explain(x)),
      chars.length > 1 && h('div', { class: 'chars' }, chars.map((c, j) => h('p', {}, h('b', { lang: zl }, c), ' ', h('span', { class: 'py', style: 'font-size:1em' }, py0?.split(' ').length === chars.length ? dict.pinyin(py0.split(' ')[j]) : ''), ' ', dict.shortMeaning(ck(c), 60, py0?.split(' ').length === chars.length ? py0.split(' ')[j] : '')))),
      seenBox(w, i), strokeBox(chars),
      h('details', { open: !!rec?.note }, h('summary', {}, 'Nghĩa riêng và ghi chú'), h('label', { for: 'p-mean' }, 'Nghĩa của bạn'), own, h('label', { for: 'p-note', style: 'margin-top:.5rem' }, 'Ghi chú'), note),
      enBox,
      h('details', {}, h('summary', {}, 'Tách từ chưa đúng?'), h('div', { class: 'row' }, next?.w && h('button', { onclick: merge }, `Ghép thành ${t.t + next.t}`), chars.length > 1 && h('button', { onclick: cutUp }, 'Tách nhỏ ra'))),
    ].filter(Boolean));
    panel.scrollTop = 0;
  }

  async function addSuggested() {
    const ws = study.suggestWords(study.lessonStats(tokens, state.words), S().hsk);
    if (!ws.length) return toast('Bài này không còn từ mới để thêm.');
    const recs = ws.map(w => { const i = tokens.findIndex(r => r.some(t => t.w === w)); return study.newWord(w, 'learning', ctxOf(i, tokens[i].find(t => t.w === w))); });
    const { added, undo } = await store.addWords(recs);
    after();
    if (!added.length) return toast('Các từ này vừa được thêm ở tab khác.');
    store.bump({ add: added.length });
    toast(`Đã thêm ${added.map(dict.textOf).join('、')}`, 'Hoàn tác', async () => { const n = (await undo()).size; if (n) store.bump({ add: -n }); after(); });
  }
  /** Các câu khác trong thư viện có cùng từ này. */
  function seenBox(w, here) {
    const box = h('details', { ontoggle: () => {
      if (!box.open || box.children.length > 1) return;
      const hits = [], seen = new Set([l.sentences[here].text]);
      for (const o of state.lessons.values()) {
        if ((o.lang === 'yue') !== !!lang) continue;
        study.lessonTokens(o).forEach((row, k) => {
          const x = o.sentences[k];
          if (hits.length < 6 && !seen.has(x.text) && row.some(t => t.w === w)) { seen.add(x.text); hits.push([o, k, x]); }
        });
      }
      box.append(hits.length ? h('ul', { class: 'seen' }, hits.map(([o, k, x]) => h('li', {}, h('a', { href: `#/read/${o.id}/${k}`, lang: zl }, x.text), ai.viOf(x) && h('div', { class: 'vi' }, ai.viOf(x)), o !== l && h('div', { class: 'hint' }, o.title))))
        : h('p', { class: 'hint' }, 'Chưa gặp ở câu nào khác trong thư viện.'));
    } }, h('summary', {}, 'Gặp ở câu khác'));
    return box;
  }
  async function restKnown(onlyPage) {
    const part = onlyPage ? tokens.slice(l.page * PAGE, (l.page + 1) * PAGE).map(r => [...r]) : tokens;
    const ws = study.lessonStats(part, state.words).by.new, where = onlyPage ? 'trang này' : 'cả bài';
    if (!ws.length) return toast(`Không còn từ mới nào trong ${where}.`);
    if (!confirm(`Đánh dấu ${ws.length} từ mới còn lại trong ${where} là đã thuộc?`)) return;
    const { added, undo } = await store.addWords(ws.map(w => study.newWord(w, 'known')));
    after();
    if (!added.length) return toast('Các từ này vừa được thêm ở tab khác.');
    toast(`Đã đánh dấu ${added.length} từ.`, 'Hoàn tác', async () => { await undo(); after(); });
  }
  const pageBtn = h('button', { onclick: () => restKnown(true) }, 'Từ mới trang này đã thuộc');
  function after() { refreshDue(); if (!root.isConnected) return; drawLines(); drawStats(); sel ? drawPanel() : range ? trRun?.stop || drawRange() : idlePanel(); } // đang dịch thì đừng vẽ lại, sẽ mất nút Dừng

  root.append(h('div', {},
    h('div', { class: 'head', style: 'margin-bottom:.3rem' }, h('h1', { lang: zl }, l.title), h('div', { class: 'row' }, h('a', { class: 'btn', href: `#/drill/${id}` }, 'Luyện nghe nói'), h('a', { class: 'btn', href: `#/write/${id}` }, 'Chép chính tả'), l.youtube && h('a', { class: 'btn', href: `#/sync/${id}` }, l.sentences[0].start === null ? 'Tự khớp với video' : 'Khớp lại lời'), h('a', { class: 'btn', href: `#/edit/${id}` }, 'Sửa bài'))),
    stats, tools, aiBox, legend, lines, pager,
    h('div', { class: 'card row' }, h('a', { class: 'btn primary', href: `#/quiz/${id}` }, 'Ôn từ trong bài'), h('button', { onclick: addSuggested }, 'Thêm 10 từ mới nên học'), pageBtn, h('button', { onclick: () => restKnown() }, 'Mọi từ còn lại đã thuộc')), sourceNote(l.source), nextBox()), h('div', { class: 'side' }, videoBox, panel));
  view.replaceChildren(root);

  if (l.youtube) {
    video = new media.Video(videoBox, l.youtube, {
      rate: S().vrate,
      onTime: t => {
        t += 0.1 - (l.shift || 0);
        let i = -1;
        l.sentences.forEach((x, k) => { if (x.start !== null && x.start <= t) i = k; });
        if (video.until !== null && only >= 0) i = only; // đang nghe riêng một câu thì không chạy sang câu sau
        // Chưa tới câu đầu: về trang có câu đầu, nhưng chưa tô câu nào.
        const p = Math.floor((i < 0 ? l.sentences.findIndex(x => x.start !== null) : i) / PAGE);
        if (p >= 0 && p !== l.page) { edit(x => { x.page = p; }); drawLines(); }
        if (i < 0) return highlight(-1);
        highlight(i);
        paint(i, t);
      },
      onState: on => { playBtn.textContent = on ? 'Dừng video' : 'Nghe cả bài'; },
      onError: m => { videoBox.replaceChildren(); videoBox.hidden = true; root.classList.remove('vid'); video?.destroy(); video = null; if (root.isConnected) drawTools(); toast(m); },
    });
  } else media.voicesReady(lang).then(ok => { if (!ok && root.isConnected) toast(`Trình duyệt này chưa có giọng đọc tiếng ${lang ? 'Quảng' : 'Trung'}. Thử mở app bằng Microsoft Edge.`); });
  drawTools(); drawStats(); drawLines(); idlePanel();
  if (l.sentences[+jump]) { highlight(+jump); lines.querySelector(`.line[data-i="${+jump}"]`)?.scrollIntoView({ block: 'center' }); }
  page.cleanup = () => { leaveField(); drag?.drop(); stop(); video?.destroy(); removeEventListener('keydown', onEsc); };
  const at = Date.now(), first = l.page;
  edit(x => { x.opened = at; x.page = first; });
}
