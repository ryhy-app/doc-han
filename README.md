# Đọc Hán

Web app học tiếng Trung (Phổ thông và Quảng Đông) qua bài đọc của chính bạn: nạp bài, chạm để tra từ, nghe, rồi ôn lại bằng trắc nghiệm.
Chạy hoàn toàn trong trình duyệt, không cần máy chủ, không cần build.

## Chạy trên máy

```
python -m http.server 8080 --bind 127.0.0.1
```

Mở http://localhost:8080. Không mở trực tiếp `index.html` vì trình duyệt chặn module và từ điển.

## Đưa lên GitHub Pages

Đẩy thư mục này lên một repo, vào **Settings → Pages → Deploy from a branch**, chọn `main` và `/ (root)`.

## Tính năng

- **Nạp bài:** văn bản, hội thoại `A: …`, `中文 | bản dịch`, transcript YouTube, file SRT/VTT. Có sẵn prompt nhờ AI làm sạch transcript hoặc viết bài.
- **Khám phá:** bài có sẵn theo cấp HSK và chủ đề, có bản dịch, ghi rõ nguồn và giấy phép.
- **Nạp bài hát:** lời thường hoặc LRC, giữ khổ và câu lặp. Lời chưa có mốc thì gõ nhịp để khớp với video YouTube. Khi sửa bài mới khớp một phần, dòng có `[--:--]` là câu chưa có mốc, cứ để nguyên.
- **Karaoke:** bài có video thì từ đang nói được tô theo tiếng. Bài chưa có mốc: bấm "Tự khớp với video", dán bản chép lời YouTube (hoặc SRT/VTT/LRC), app so với bài đã nạp để lấy thời gian, giữ nguyên chữ của bài.
- **Tiếng Quảng Đông:** chữ phồn thể, Jyutping, từ điển và mức thuộc riêng, giọng zh-HK.
- **Phân tích bằng AI:** một nút gọi Gemini hoặc Claude bằng khóa API của bạn (Cài đặt → AI; Gemini có gói miễn phí), hoặc chép prompt sang AI khác rồi dán kết quả. AI cũng làm sạch transcript và viết bài. App đối chiếu với nguyên văn và từ điển rồi mới lưu.
- **Đọc:** tách từ, pinyin, âm Hán Việt, đường thanh điệu, cấp HSK 2.0/3.0, nghĩa Việt/Anh, thứ tự nét và tập viết, các câu khác có cùng từ, lặp câu, chỉnh tốc độ, che bản dịch rồi chạm từng câu để tự kiểm tra, gợi ý bài đọc tiếp.
- **Nghe nói:** nghe từng câu, giấu/hiện chữ, thu giọng mình để so sánh.
- **Dịch cả câu:** kéo chuột (hoặc chạm giữ rồi kéo) qua một đoạn để xem pinyin, nghĩa từng từ và bản dịch AI theo ngữ cảnh.
- **Chọn nhiều từ:** ở trang Từ vựng và khi đọc, chọn nhiều từ rồi đổi mức thuộc một lần, có hoàn tác.
- **Chép chính tả:** nghe từng câu (theo video nếu bài đã khớp lời), gõ lại chữ Hán hoặc pinyin/Jyutping, app tô chỗ sai, sai thanh, hoặc đúng âm khác chữ.
- **Giọng đọc:** chọn giọng cho người A và B; từ HSK có bản thu người thật.
- **Ôn:** 6 dạng câu hỏi (nghĩa, nghe chọn nghĩa, nghe chọn từ, điền câu, cách đọc, xếp câu), lịch FSRS.
- **Quản lý:** mức thuộc của từng từ dùng chung cho mọi bài, ghi chú, ghép/tách từ, nhãn, nhật ký học, thùng rác 30 ngày, sao lưu, thêm vài bài từ file sao lưu mà không đụng dữ liệu đang có, sắp thứ tự bài bằng nút ↑ ↓, xuất Anki.
- **Dùng được khi mất mạng** sau lần mở đầu tiên (trừ YouTube, giọng trực tuyến, nét chữ và bản thu chưa tải).

Bài và tiến độ nằm trong IndexedDB của trình duyệt. Khóa API nằm riêng trong localStorage, không có trong file sao lưu. Cài đặt → AI → **Chuyển khóa sang máy khác** tạo mã QR để máy khác dùng cùng khóa Google; khóa nằm sau dấu `#` của link nên không gửi tới GitHub, nhưng ai có mã hay link đều dùng được khóa, và link có thể còn trong lịch sử trình duyệt của máy quét. App chỉ gọi ra ngoài khi bấm nút AI (gửi nội dung bài tới Google hoặc Anthropic, tùy bên bạn chọn; với khóa Google miễn phí, Google được dùng nội dung đó để cải thiện sản phẩm), khi phát YouTube, và tới jsDelivr khi nghe bản thu hoặc xem nét chữ (tên file chứa chữ đang xem). Giọng trực tuyến của trình duyệt gửi câu cần đọc tới hãng trình duyệt.

## Mã nguồn

| File | Việc |
|---|---|
| `js/app.js` | Khởi động, chuyển trang |
| `js/ui.js` | Phần dùng chung: dựng phần tử, thông báo, đọc to, tính giờ học, nạp dữ liệu |
| `js/home.js`, `editor.js`, `reader.js`, `practice.js`, `more.js` | Các trang |
| `js/explore.js`, `data/explore.txt` | Trang Khám phá và nội dung các bài |
| `js/dictation.js`, `js/spell.js` | Trang chép chính tả, phần chấm |
| `js/strokes.js` | Thứ tự nét |
| `js/importer.js`, `js/song.js` | Văn bản, lời bài hát → danh sách câu |
| `js/align.js` | So bản chép lời với bài để gắn mốc từng chữ, vị trí chữ karaoke |
| `js/analysis.js` | Prompt AI, đọc và kiểm tra kết quả |
| `js/llm.js` | Chọn Gemini hay Claude |
| `js/google.js` | Gọi Gemini API, khóa, đợi khi chạm giới hạn, câu báo lỗi |
| `js/keylink.js` | Link và mã QR chuyển khóa Google sang máy khác |
| `js/claude.js` | Gọi Claude API, khóa, ước tính tiền, câu báo lỗi |
| `js/dict.js`, `js/gloss.js`, `js/gloss-yue.js` | Từ điển, tách từ, cách đọc, Hán Việt, nghĩa ngắn |
| `js/study.js` | Mức thuộc, FSRS, tạo câu hỏi |
| `js/store.js` | IndexedDB, nhật ký, thùng rác, sao lưu |
| `js/media.js` | Giọng đọc, bản thu, YouTube |
| `sw.js` | Dùng khi mất mạng |
| `scripts/` | Dựng lại `data/` |

Từ tiếng Quảng có khóa `yue:` (ví dụ `yue:係`) trong cùng kho với từ Phổ thông. Dựng lại `data/` thì tăng số `?v=` trong `js/ui.js`.

Chạy test: `node --test`

## Nguồn dữ liệu

- `data/explore.txt`: mỗi bài ghi nguồn ở dòng `src` và `url`.
  - `du`: nguyên văn từ [Du Chinese, That's Mandarin, GoEast Mandarin](https://duchinese.net/l/oer), **CC BY-NC-SA 4.0**, đã tách câu và thêm bản dịch tiếng Việt (cùng giấy phép). Không dùng để kinh doanh.
  - `voa`: rút gọn từ bài do VOA tự làm (phạm vi công cộng). `gv`: rút gọn từ [Global Voices](https://zht.globalvoices.org/), CC BY 3.0.
  - `goc`: bài tự viết. Bài có `ref` chỉ lấy dữ kiện từ The Reporter và Trung tâm Thông tin Môi trường Đài Loan. Hai nơi này cấm sửa đổi (CC BY-NC-ND) nên không chép, rút gọn hay dịch bài của họ.

- [CVDICT](https://github.com/ph0ngp/CVDICT) (Phong Phan) và [CC-CEDICT](https://www.mdbg.net/chinese/dictionary?page=cc-cedict), CC BY-SA 4.0. `data/dict.txt`, `data/dict-en.txt` là bản đã chỉnh sửa, cùng giấy phép.
- `data/dict-yue.txt`: [rime-cantonese](https://github.com/rime/rime-cantonese) (CC BY 4.0), [CC-Canto](https://cantonese.org/) và CC-CEDICT Cantonese Readings (CC BY-SA 3.0), đã gộp và chỉnh sửa.
- `data/hanviet.txt`: [hanviet-pinyin-wordlist](https://github.com/ph0ngp/hanviet-pinyin-wordlist), MIT.
- Bản thu: [audio-cmn](https://github.com/hugolpz/audio-cmn) (Yue Tan, Chen Wang), CC BY-SA.
- Mã QR: [QRCode.js](https://github.com/davidshimjs/qrcodejs), MIT.
- Nét chữ: [Hanzi Writer](https://github.com/chanind/hanzi-writer), MIT; dữ liệu từ Make Me a Hanzi, Arphic Public License.
- [complete-hsk-vocabulary](https://github.com/drkameleon/complete-hsk-vocabulary), [jieba](https://github.com/fxsjy/jieba), [ts-fsrs](https://github.com/open-spaced-repetition/ts-fsrs), MIT.
