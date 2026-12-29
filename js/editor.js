// Trang nạp và sửa bài.
import * as store from './store.js';
import { state } from './store.js';
import * as study from './study.js';
import { isYue, textOf, simplify } from './dict.js';
import { parseText, toText, youtubeId, looksYue } from './importer.js';
import { keepGaps } from './align.js';
import { parseSong, songToText } from './song.js';
import { h, view, toast, page, PAGE, newId, copy, missing, saveLesson, loadYue, aiRunner } from './ui.js';
import { ask, aiName } from './llm.js';

const LEVELS = ['HSK 1', 'HSK 2', 'HSK 3', 'HSK 4', 'HSK 5', 'HSK 6'];
const FORMAT = `Mỗi câu một dòng, đúng định dạng:\nA: câu tiếng Trung giản thể | bản dịch tiếng Việt\nChỉ trả về các dòng đó, không thêm tiêu đề, pinyin hay giải thích.`;

export function editor(id, kind) {
  const old = id && state.lessons.get(id);
  if (id && !old) return missing();
  const song = (old?.kind || kind) === 'song';
  const lang = h('select', { id: 'f-lang', onchange: () => { lang.dataset.touched = 1; preview(); } }, h('option', { value: 'cmn' }, 'Tiếng Phổ thông (pinyin)'), h('option', { value: 'yue' }, 'Tiếng Quảng Đông (Jyutping)'));
  lang.value = old?.lang || 'cmn';
  if (old) lang.dataset.touched = 1;
  const yue = () => lang.value === 'yue';
  const names = [...new Set(old?.sentences.map(s => s.speaker).filter(Boolean))];
  const parse = t => (song ? parseSong(t) : { title: '', sentences: parseText(t, names) });
  const title = h('input', { id: 'f-title', value: old?.title || '', placeholder: 'Để trống sẽ lấy câu đầu tiên' });
  const yt = h('input', { id: 'f-yt', value: old?.youtube ? `https://youtu.be/${old.youtube}` : '', placeholder: 'https://www.youtube.com/watch?v=…', inputmode: 'url' });
  const tags = h('input', { id: 'f-tags', value: old?.tags.join(', ') || '', placeholder: song ? 'ballad, HSK4' : 'podcast, HSK4' });
  const text = h('textarea', { id: 'f-text', rows: 14, lang: 'zh', value: old ? (song ? songToText : toText)(old.sentences) : '', oninput: preview });
  const info = h('p', { class: 'hint', role: 'status' });
  const undo = h('div', {}); // nút lấy lại nội dung trước khi AI thay, ở đó tới khi bấm hoặc rời trang
  const file = h('input', { type: 'file', id: 'f-file', accept: song ? '.lrc,.txt,.srt,.vtt,text/plain' : '.txt,.srt,.vtt,text/plain', onchange: async () => {
    const f = file.files[0];
    if (!f) return;
    text.value = await f.text();
    if (!title.value) title.value = parse(text.value).title || f.name.replace(/\.\w+$/, '');
    preview();
  } });

  function preview() {
    if (!lang.dataset.touched) lang.value = looksYue(text.value) ? 'yue' : 'cmn';
    const s = parse(text.value).sentences;
    const who = new Set(s.map(x => x.speaker).filter(Boolean));
    info.textContent = !text.value.trim() ? '' : !s.length ? 'Chưa thấy chữ Hán nào trong nội dung.'
      : `Nhận ra ${s.length} ${song ? 'dòng lời' : 'câu'}` + (who.size ? `, ${who.size} người nói` : '') + (s[0].start !== null ? ', có mốc thời gian' : '') + (s.some(x => x.vi) ? ', có bản dịch' : '') + '.' + (yue() && !lang.dataset.touched ? ' Có vẻ là tiếng Quảng nên đã chọn sẵn ngôn ngữ.' : '');
  }

  // Những gì đang hiện lúc mở trang. Chỉ ghi phần người dùng thật sự đổi, phần còn lại giữ theo kho.
  const shown = { title: title.value, youtube: yt.value, tags: tags.value, lang: lang.value, sentences: text.value };
  const was = old && structuredClone(old);
  let saving = false;
  const gaps = []; // câu AI gộp qua khoảng lặng, có mốc từng chữ
  async function save(e) {
    e.preventDefault();
    if (saving) return;
    saving = true;
    try { await commit(); } catch (err) { console.error(err); toast('Trình duyệt không lưu được bài, có thể do hết chỗ trống trên ổ đĩa. Nội dung vẫn còn ở đây: dọn bớt ổ đĩa rồi bấm lưu lại.'); } finally { saving = false; }
  }
  async function commit() {
    const now = { title: title.value, youtube: yt.value, tags: tags.value, lang: lang.value, sentences: text.value };
    const { sentences, title: found } = old && now.sentences === shown.sentences ? was : parse(text.value);
    if (!sentences.length) { toast('Nội dung cần có chữ Hán.'); return text.focus(); }
    const youtube = youtubeId(yt.value);
    if (yt.value.trim() && !youtube) { toast('Link YouTube không đúng.'); return yt.focus(); }
    if (yue()) try { await loadYue(); } catch { return toast('Không tải được từ điển tiếng Quảng. Kiểm tra mạng rồi bấm lưu lại.'); }
    const full = {
      title: title.value.trim() || found || sentences[0].text.slice(0, 30), youtube, lang: lang.value, sentences,
      tags: [...new Set(tags.value.split(',').map(t => t.trim()).filter(Boolean))],
    };
    let l = { id: newId(), created: Date.now(), page: 0, kind: song ? 'song' : 'text', sentences: [] };
    const cur = old && await store.fresh(id);
    if (cur) {
      const f = Object.fromEntries(Object.entries(full).filter(([k]) => now[k] !== shown[k]));
      const part = (x, k) => JSON.stringify(k === 'sentences' ? x.sentences.map(s => [s.text, s.vi || '', s.speaker || '', s.start ?? null, s.end ?? null]) : k === 'lang' ? x.lang || 'cmn' : x[k]);
      const seen = x => Object.keys(f).map(k => part(x, k)).join();
      if (seen(cur) !== seen(was) && !confirm('Bài này vừa được sửa ở tab khác. Lưu sẽ thay phần đó bằng nội dung ở trang này. Tiếp tục?')) return;
      const r = await store.patchLesson(id, x => {
        if (seen(x) !== seen(cur)) return false; // vừa bị sửa thêm lần nữa
        study.applyEdit(x, f, gaps);
        x.page = Math.max(0, Math.min(x.page, Math.ceil(x.sentences.length / PAGE) - 1));
      });
      if (!r.hit) return toast('Bài này vừa được sửa hoặc xóa ở tab khác nên chưa lưu. Bấm lưu lại để kiểm tra.');
      l = r.cur;
      state.lessons.set(id, l);
      if (l.lang === 'yue') await loadYue().catch(() => {});
    } else {
      if (old && !confirm('Bài này đã bị xóa ở tab khác. Lưu nội dung ở trang này thành một bài mới?')) return;
      if (was) Object.assign(l, { lang: was.lang || 'cmn', sentences: was.sentences }); // để giữ phân tích AI và mốc từng chữ
      study.applyEdit(l, full, gaps);
      await saveLesson(l);
    }
    location.hash = `#/read/${l.id}`;
  }

  async function remove() {
    if (!confirm(`Xóa bài "${old.title}"? Bài sẽ nằm trong Thùng rác 30 ngày.`)) return;
    await store.trashLesson(id);
    location.hash = '#/';
    setTimeout(() => toast('Đã chuyển bài vào thùng rác.', 'Hoàn tác', async () => { await store.restoreLesson(id); page.route(); }), 50);
  }

  const topic = h('input', { id: 'ai-topic', placeholder: 'đi phỏng vấn xin việc' });
  const level = h('select', { id: 'ai-level' }, LEVELS.map(x => h('option', { value: x }, x)));
  level.value = 'HSK 3';
  const genre = h('select', { id: 'ai-kind' }, h('option', { value: 'hội thoại giữa hai người A và B' }, 'Hội thoại 2 người'), h('option', { value: 'truyện ngắn' }, 'Truyện ngắn'), h('option', { value: 'bản tin' }, 'Bản tin'));
  const writePrompt = () => {
    const review = study.shuffle([...state.words.values()].filter(r => r.status === 'learning' && isYue(r.w) === yue()).map(r => textOf(r.w))).slice(0, 15);
    return (`Viết một ${genre.value} bằng ${yue() ? 'tiếng Quảng Đông khẩu ngữ Hồng Kông, chữ phồn thể (嘅, 喺, 佢, 唔…)' : 'tiếng Trung'} cho người Việt học ở trình độ ${level.value}, chủ đề: ${topic.value.trim() || 'đời sống hằng ngày'}. Dài 15–20 câu, tự nhiên như người bản xứ, khoảng 95% từ nằm trong trình độ này.`
      + (review.length ? ` Cố gắng dùng lại tự nhiên các từ tôi đang học: ${review.join('、')}.` : '')
      + `\n\n${yue() ? FORMAT.replace('câu tiếng Trung giản thể', 'câu tiếng Quảng') : FORMAT}${genre.value.startsWith('hội') ? '' : '\nKhông phải hội thoại nên bỏ phần "A:".'}`);
  };
  const cleanPrompt = () => {
    if (!text.value.trim()) { toast('Dán transcript vào ô nội dung trước.'); text.focus(); return ''; }
    return (`Dưới đây là transcript một cuộc trò chuyện tiếng ${yue() ? 'Quảng Đông' : 'Trung'}. Hãy ghép các mẩu bị ngắt thành câu trọn vẹn, thêm dấu câu, sửa lỗi nhận dạng rõ ràng, ${yue() ? 'giữ chữ phồn thể và khẩu ngữ Quảng, không đổi sang văn viết' : 'chuyển sang chữ giản thể'}, xác định người nói (A, B…) và dịch sang tiếng Việt. Không tóm tắt, không bỏ câu nào. Giữ mốc thời gian bắt đầu của mỗi câu.\n\nMỗi câu một dòng, đúng định dạng:\n[0:05] A: câu tiếng Trung | bản dịch tiếng Việt\nChỉ trả về các dòng đó.\n\nTranscript:\n${text.value.trim()}`);
  };
  const copyOf = make => () => { const t = make(); if (t) copy(t); };
  /** Gọi AI rồi thay ô nội dung. Chỉ thay khi nhận đủ, và luôn hoàn tác được. */
  const fill = (make, done, clean) => async ({ signal, status }) => {
    const prompt = make(), before = text.value;
    if (!prompt) return '';
    // Khóa ô trong lúc chờ: sửa giữa chừng thì kết quả đã trả tiền sẽ phải bỏ.
    text.readOnly = file.disabled = true;
    const a = await ask(prompt, { signal, onWait: s => status(`Google giới hạn số lượt mỗi phút, tự chạy tiếp sau ${s} giây…`), onText: t => status(`Đang nhận câu ${t.split('\n').filter(x => x.trim()).length}…`) });
    text.readOnly = file.disabled = false;
    const out = a.text.replace(/^```.*$/gm, '').trim();
    if (a.error) return a.error + (before ? ' Nội dung cũ được giữ nguyên.' : '');
    const got = parseText(out);
    if (!got.length) return 'AI không trả về câu tiếng Trung nào. Nội dung cũ được giữ nguyên.';
    if (a.cut) return 'Transcript dài quá nên câu trả lời bị cắt giữa chừng, nội dung cũ được giữ nguyên. Hãy chia thành hai bài.';
    if (text.value !== before) return 'Bạn đã sửa ô nội dung trong lúc chờ nên kết quả không được ghi đè. Bấm lại để làm với nội dung mới.';
    if (clean) { keepGaps(got, parseText(before), simplify); gaps.push(...got.filter(s => s.t)); }
    text.value = clean ? toText(got) : out;
    preview();
    const after = text.value;
    undo.replaceChildren(h('button', { type: 'button', onclick: () => {
      if (text.value !== after && !confirm('Bạn đã sửa thêm sau khi AI thay nội dung. Vẫn quay về nội dung cũ?')) return;
      text.value = before; preview(); undo.replaceChildren(); text.focus();
    } }, 'Hoàn tác, lấy lại nội dung cũ'));
    return done;
  };
  const field = (id, name, el, hint) => h('div', { class: 'field' }, h('label', { for: id }, name), el, hint && h('p', { class: 'hint' }, hint));

  view.replaceChildren(h('form', { onsubmit: save, style: 'max-width:760px;margin:auto' },
    h('div', { class: 'head' }, h('h1', {}, (old ? 'Sửa ' : 'Nạp ') + (song ? 'bài hát' : 'bài đọc')), old && h('button', { type: 'button', class: 'danger', onclick: remove }, 'Xóa bài')),
    field('f-lang', 'Ngôn ngữ', lang),
    field('f-title', song ? 'Tên bài hát' : 'Tên bài', title),
    field('f-yt', 'Link YouTube (không bắt buộc)', yt, song ? 'Dán link để nghe nhạc khi đọc lời. Lời chưa có mốc thời gian thì lưu xong bấm "Tự khớp với video" để chữ chạy theo nhạc.' : 'Trên YouTube bằng máy tính: mở phần mô tả video, chọn "Hiện bản chép lời", bôi đen cả mốc thời gian rồi dán vào ô dưới. Đã có sẵn văn bản đẹp thì cứ dán văn bản đó, lưu xong bấm "Tự khớp với video".'),
    h('div', { class: 'field' }, h('label', { for: 'f-text' }, song ? 'Lời bài hát' : 'Nội dung'), text, info, undo,
      h('p', { class: 'hint' }, song ? 'Mỗi dòng là một câu hát, dòng trống ngăn các khổ. Nhận lời thường, file LRC có mốc như [00:12.34], SRT/VTT, "lời | bản dịch" và song ca "男: …", "女: …". Dòng ghi tác giả hoặc [Chorus] sẽ tự bỏ.' : 'Nhận văn bản thường, "A: …" cho hội thoại, "中文 | bản dịch", transcript YouTube, hoặc file SRT/VTT.'),
      h('label', { for: 'f-file', class: 'hint' }, 'Hoặc mở file'), file),
    song ? h('p', {}, 'Lưu xong, bấm "Phân tích bằng AI" trong bài để có bản dịch và giải thích ẩn dụ.') : [h('details', {}, h('summary', {}, 'Transcript lộn xộn? Nhờ AI chia câu, tách người nói và dịch'),
      aiRunner(`Làm sạch bằng ${aiName()}`, fill(cleanPrompt, 'Xong. Xem lại ô nội dung ở trên rồi bấm Lưu và đọc.', true), 'Kết quả thay vào ô nội dung ở trên, bấm Hoàn tác ngay dưới ô đó nếu không ưng.'),
      h('p', { class: 'hint' }, 'Hoặc chép prompt, gửi cho AI khác, rồi dán kết quả đè lên ô nội dung.'), h('button', { type: 'button', onclick: copyOf(cleanPrompt) }, 'Chép prompt làm sạch')),
    h('details', {}, h('summary', {}, 'Chưa có bài? Nhờ AI viết theo trình độ'),
      field('ai-topic', 'Chủ đề', topic), h('div', { class: 'row', style: 'flex-wrap:nowrap' }, level, genre),
      h('p', { class: 'hint' }, 'Prompt tự thêm tối đa 15 từ bạn đang học để gặp lại chúng trong bài.'),
      aiRunner(`Viết bằng ${aiName()}`, fill(writePrompt, 'Xong. Xem lại ô nội dung ở trên rồi bấm Lưu và đọc.')), h('button', { type: 'button', onclick: copyOf(writePrompt) }, 'Chép prompt viết bài'))],
    field('f-tags', 'Nhãn, cách nhau bằng dấu phẩy', tags),
    h('div', { class: 'row' }, h('button', { class: 'primary' }, old ? 'Lưu thay đổi' : 'Lưu và đọc'), h('a', { class: 'btn', href: old ? `#/read/${id}` : '#/' }, 'Hủy'))));
  preview();
}
