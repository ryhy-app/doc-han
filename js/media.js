// Giọng đọc của trình duyệt, bản thu giọng người thật và trình phát YouTube.

const synth = globalThis.speechSynthesis;
const all = () => synth?.getVoices() || [];
synth?.addEventListener?.('voiceschanged', all);
let prefs = {}; // { cmnA, cmnB, yueA, yueB } -> voiceURI người dùng chọn
export const setVoices = p => { prefs = p || {}; };

const isYue = v => /^yue|^zh.*HK/i.test(v.lang); // không lấy en-HK
export const dialect = v => /liaoning|shaanxi|sichuan|henan|shandong|guangxi/i.test(v.lang) || /Northeastern|Zhongyuan|Southwestern|Jilu/i.test(v.name);
const rank = v => (/natural|neural|online/i.test(v.name) ? 0 : /google/i.test(v.name) ? 2 : 4) + (/TW|Hant/i.test(v.lang) ? 1 : 0) + (dialect(v) ? 9 : 0);
/** Giọng dùng được cho một thứ tiếng, tự nhiên nhất đứng trước. */
export const voicesFor = lang => all().filter(v => (lang === 'yue' ? isYue(v) : /^(zh|cmn)/i.test(v.lang) && !isYue(v))).sort((a, b) => rank(a) - rank(b));

export const onVoices = fn => { synth?.addEventListener?.('voiceschanged', fn); return () => synth?.removeEventListener?.('voiceschanged', fn); };
/** Đợi giọng của thứ tiếng này tối đa 1,5 giây: Chrome nạp trễ, Edge thêm giọng trực tuyến sau giọng máy. */
export async function voicesReady(lang) {
  for (let i = 0; i < 15 && !voicesFor(lang).length; i++) await new Promise(r => setTimeout(r, 100));
  return voicesFor(lang).length > 0;
}

const MALE = /Yun(xi|yang|jian|feng|hao|ze|ye|xia|jhe|long)|[云雲]|Kangkang|WanLung|Danny|Li-?Mu/i;
export function pickVoice(lang, second) {
  const list = voicesFor(lang), a = list.find(v => v.voiceURI === prefs[(lang || 'cmn') + 'A']) || list[0];
  if (!second) return a;
  // Người thứ hai mặc định lấy giọng khác giới nếu nhận ra tên giọng.
  return list.find(v => v.voiceURI === prefs[(lang || 'cmn') + 'B']) || list.find(v => MALE.test(v.name) !== MALE.test(a.name) && rank(v) === rank(a)) || list.find(v => v !== a) || a;
}

const player = globalThis.Audio && new Audio();
let endClip = null;
export function stopSpeech() { synth?.cancel(); player?.pause(); endClip?.(); }
export const speaking = () => !!synth?.speaking || !!(player && !player.paused);

export function speak(text, { rate = 0.9, second = false, lang, voice } = {}) {
  stopSpeech();
  const v = voice || pickVoice(lang, second);
  // Không có giọng đúng thứ tiếng thì im lặng, đừng để giọng khác đọc sai âm.
  if (!synth || !v) return Promise.resolve(false);
  return new Promise(done => {
    const u = new SpeechSynthesisUtterance(text);
    if (v) u.voice = v;
    u.lang = v?.lang || (lang === 'yue' ? 'zh-HK' : 'zh-CN');
    u.rate = rate;
    if (second && voicesFor(lang).length < 2) u.pitch = 0.7;
    u.onend = () => done(true);
    u.onerror = e => done(/interrupted|canceled/.test(e.error)); // bị câu sau ngắt không phải là lỗi
    speak.current = u; // giữ tham chiếu, nếu không Chrome có thể bỏ mất sự kiện onend
    synth.speak(u);
  });
}

// Bản thu người thật: https://github.com/hugolpz/audio-cmn (CC BY-SA), tải khi cần.
const CLIPS = 'https://cdn.jsdelivr.net/gh/hugolpz/audio-cmn@master/64k/';
let words = new Set(), syllables = new Set();
export function loadClips(text) { [words, syllables] = text.split('\n').map(l => new Set(l.split(' '))); }
/** Chữ đơn lấy theo âm tiết (num, ví dụ dei3) để không đọc nhầm chữ đa âm. '' nếu không có bản thu. */
export function clipUrl(word, num) {
  if ([...word].length > 1) return words.has(word) ? `${CLIPS}hsk/cmn-${encodeURIComponent(word)}.mp3` : '';
  const s = (num || '').toLowerCase().replace(/u:|ü/g, 'v');
  return syllables.has(s) ? `${CLIPS}syllabs/cmn-${s}.mp3` : '';
}
/** Phát bản thu; trả về false nếu không tải được để chuyển sang giọng máy. */
export function playClip(url, rate = 0.9) {
  stopSpeech();
  return new Promise(done => {
    const end = ok => { endClip = null; player.onended = player.onerror = null; done(ok); };
    const cancel = endClip = () => end(true);
    player.onended = () => end(true);
    player.onerror = () => end(false);
    player.crossOrigin = 'anonymous';
    player.src = url;
    player.playbackRate = rate < 0.8 ? 0.7 : 1;
    player.play().catch(e => { if (endClip === cancel && e.name !== 'AbortError') end(false); });
  });
}

let api;
function loadApi() {
  return api ||= new Promise((ok, no) => {
    if (window.YT?.Player) return ok(window.YT);
    window.onYouTubeIframeAPIReady = () => ok(window.YT);
    const s = document.createElement('script');
    s.src = 'https://www.youtube.com/iframe_api';
    s.onerror = () => { api = null; no(new Error('Không tải được trình phát YouTube. Kiểm tra kết nối mạng.')); };
    document.head.append(s);
  });
}

export class Video {
  constructor(host, id, { onTime, onError, onState, rate = 1, ownKeys = false }) {
    // Trang dùng phím tắt riêng: bấm chuột vào video làm khung YouTube giữ bàn phím, nên phải lấy lại.
    const back = () => { const el = document.activeElement; if (ownKeys && el?.tagName === 'IFRAME' && host.contains(el)) { el.blur(); window.focus(); } };
    if (ownKeys) { this.onBlur = () => setTimeout(back, 250); addEventListener('blur', this.onBlur); }
    this.until = null;
    this.from = 0;
    this.loop = false; // lặp lại đoạn vừa phát
    this.dead = false;
    loadApi().then(YT => {
      if (this.dead) return;
      const el = document.createElement('div');
      host.append(el);
      this.player = new YT.Player(el, {
        videoId: id, host: 'https://www.youtube-nocookie.com', playerVars: { playsinline: 1, rel: 0, disablekb: ownKeys ? 1 : 0 },
        events: {
          onReady: () => {
            if (this.dead) return this.player.destroy();
            this.ready = true;
            this.rate(rate);
            if (this.pending) this.play(...this.pending);
            this.timer = setInterval(() => {
              const t = this.player.getCurrentTime?.() || 0;
              // Vừa tua: YouTube còn báo giờ cũ một lúc, chưa được coi là đã hết đoạn.
              // Quá 2 giây mà giờ đã chạy khỏi chỗ cũ thì thôi chờ; còn đứng yên ở chỗ cũ là đang tải.
              if (this.wait && ((t >= this.from - 0.5 && (this.until === null || t < this.until)) || (performance.now() > this.wait && Math.abs(t - this.stale) > 0.3))) this.wait = 0;
              if (this.until !== null && !this.wait && t >= this.until) { if (this.loop) this.jump(this.from); else { this.until = null; this.halt(); this.player.pauseVideo(); } }
              // Người dùng tua lúc video đang dừng. Giây đầu sau khi dừng, giờ còn xê dịch nhẹ nên chỉ tính bước nhảy lớn.
              const moved = Math.abs(t - (this.last ?? t)) > (performance.now() - (this.haltAt || 0) > 1000 ? 0.05 : 1);
              this.last = t;
              if (this.wait) return;
              if (this.playing) onTime?.(this.smooth(t)); else if (moved) onTime?.(t);
            }, 80);
          },
          onStateChange: e => { if (this.dead) return; if (e.data === 1 && performance.now() < (this.hush || 0)) { this.hush = 0; return this.player.pauseVideo(); } if (e.data === 1) this.playing = true; else this.halt(); if (e.data === 3) this.going = true; else if (e.data === 0 || e.data === 2) this.going = false; this.seen = null; back(); onState?.(this.playing); },
          onError: e => this.dead || onError([101, 150].includes(e.data)
            ? 'Chủ video không cho phát ngoài YouTube. Bạn vẫn đọc và nghe bằng giọng máy được.'
            : 'YouTube không phát được video này. Kiểm tra lại link.'),
        },
      });
    }).catch(e => this.dead || onError(e.message));
  }
  play(from, until = null) {
    if (!this.ready) { this.pending = [from, until]; return; }
    this.until = until;
    this.from = from;
    this.jump(from);
    this.going = true; // đã bảo phát, có thể còn đang tải
    this.hush = 0;
    this.player.playVideo();
  }
  halt() { if (this.playing) this.haltAt = performance.now(); this.playing = false; }
  jump(t) { this.wait = performance.now() + 2000; this.stale = this.time; this.seen = null; this.player.seekTo(t, true); }
  toggle() { if (this.ready) { this.until = null; this.wait = 0; if (this.playing) this.player.pauseVideo(); else if (this.player.getPlayerState?.() === 3) this.pause(); else { this.going = true; this.hush = 0; this.player.playVideo(); } } }
  /** YouTube chỉ báo giờ vài lần mỗi giây; tự đếm tiếp ở giữa để chữ chạy đều. */
  smooth(t) {
    const now = performance.now(), r = this.player.getPlaybackRate?.() || 1, run = () => this.base + Math.min(0.6, (now - this.seenAt) / 1000) * this.speed;
    if (t !== this.seen) { this.seen = this.base = t; this.seenAt = now; }
    else if (r !== this.speed) { this.base = run(); this.seenAt = now; } // đổi tốc độ: tính tiếp từ chỗ đang đọc, không giật lùi
    this.speed = r;
    return run();
  }
  get time() { return this.player?.getCurrentTime?.() || 0; }
  seek(t) { if (this.ready) this.player.seekTo(Math.max(0, t), true); }
  pause() { this.pending = null; this.until = null; this.wait = 0; if (this.ready && (this.playing || this.going)) { if (!this.playing) this.hush = performance.now() + 3000; /* đang tải: YouTube có thể bỏ qua lệnh dừng rồi mới phát */ this.halt(); this.going = false; this.player.pauseVideo(); } }
  rate(r) { this.player?.setPlaybackRate?.(r); }
  destroy() { this.dead = true; removeEventListener('blur', this.onBlur); clearInterval(this.timer); this.player?.destroy?.(); }
}
