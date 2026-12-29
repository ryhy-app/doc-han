"""Dựng data/dict.txt (nghĩa Việt) và data/dict-en.txt (nghĩa Anh).

  pip install pypinyin
  python scripts/build_dict.py <thư mục chứa CVDICT.u8, cedict.gz, hsk.json, jieba.txt>

dict.txt, mỗi dòng: giản \t tần suất \t HSK2.0 \t HSK3.0 \t cách đọc...
  cách đọc = phồn \x01 pinyin số \x01 nghĩa1/nghĩa2
dict-en.txt: giản \t pinyin số \x01 nghĩa \t ...
"""
import gzip, json, re, sys
from collections import defaultdict
from pathlib import Path
from pypinyin import lazy_pinyin, Style

raw, out = Path(sys.argv[1]), Path(__file__).resolve().parent.parent / "data"
LINE = re.compile(r"^(\S+) (\S+) \[([^\]]*)\] /(.*)/\s*$")

# Cách đọc thường gặp nhất khi chữ đứng một mình trong câu.
COMMON = dict(p.split(":") for p in (
    "了:le5 的:de5 着:zhe5 得:de5 地:de5 还:hai2 都:dou1 长:chang2 过:guo4 吧:ba5 呢:ne5 吗:ma5 "
    "啊:a5 个:ge4 没:mei2 和:he2 为:wei4 只:zhi3 种:zhong3 行:xing2 好:hao3 给:gei3 大:da4 上:shang4 "
    "下:xia4 那:na4 哪:na3 要:yao4 会:hui4 谁:shei2 教:jiao1 觉:jue2 便:bian4 分:fen1 们:men5 子:zi3 "
    "看:kan4 听:ting1 中:zhong1 少:shao3 几:ji3 重:zhong4 发:fa1 间:jian1 当:dang1 把:ba3 被:bei4 "
    "从:cong2 与:yu3 将:jiang1 应:ying1 倒:dao4 更:geng4 空:kong1 难:nan2 数:shu4 条:tiao2 "
    "头:tou2 干:gan4 差:cha4 乐:le4 弹:tan2 背:bei4 处:chu4 调:diao4 假:jia3 切:qie1 识:shi2 "
    "似:si4 相:xiang1 一:yi1 不:bu4 说:shuo1 吃:chi1 话:hua4 家:jia1 车:che1 啦:la5 嘛:ma5 哦:o5 "
    "喂:wei4 嗯:en4 哇:wa1 呀:ya5 里:li3 正:zheng4 打:da3 再:zai4 做:zuo4 找:zhao3 接:jie1").split())
COMMON.update({"东西": "dong1 xi5", "地道": "di4 dao5", "大意": "da4 yi5", "兄弟": "xiong1 di4", "卷子": "juan4 zi5"})
VARIANT = re.compile(r"variant of|biến thể|dạng cũ|^xem ")


def read(lines):
    for l in lines:
        if l.startswith("#"):
            continue
        m = LINE.match(l)
        if m:
            yield m.groups()


def merge(rows):
    d = defaultdict(dict)  # giản -> {pinyin: [phồn, [nghĩa]]}
    for t, s, p, defs in rows:
        e = d[s].setdefault(p, [t, []])
        # Dạng phồn thể chính được ưu tiên hơn chữ dị thể (和 trước 咊).
        if e[1] and VARIANT.search(e[1][0]) and not VARIANT.search(defs):
            e[0] = t
            e[1].insert(0, defs.split("/")[0].strip())
        for x in defs.split("/"):
            x = x.strip()
            if x and x not in e[1]:
                e[1].append(x)
    return d


vi = merge(read((raw / "CVDICT.u8").open(encoding="utf-8")))
en = merge(read(gzip.open(raw / "cedict.gz", "rt", encoding="utf-8")))
freq = {}
for l in (raw / "jieba.txt").open(encoding="utf-8"):
    w, f, *_ = l.split()
    freq[w] = int(f)
hsk = {}
for e in json.load((raw / "hsk.json").open(encoding="utf-8")):
    lv = lambda k: min((int(x[1:]) for x in e["l"] if x[0] == k), default="")
    hsk[e["s"]] = (lv("o"), lv("t") or lv("n"))


# Từ nhiều âm tiết có cả bản thanh nhẹ (告诉 gàosu "bảo" / gàosù "khởi kiện") thì bản thanh nhẹ thông dụng hơn.
FULL_TONE = set("过去 女人 老公 土地 精神 言语 说道 利害 冷战 款式 温和 开通 跟前".split())
# Mục tên riêng hiếm làm hỏng việc tách từ thường gặp.
DROP = {"山上"}


def order(word, readings):
    want = COMMON.get(word) or " ".join(lazy_pinyin(word, style=Style.TONE3, neutral_tone_with_five=True))
    norm = lambda p: p.replace("u:", "v").replace(" ", "").lower()
    def key(kv):
        p, (_, defs) = kv
        light = word not in COMMON and word not in FULL_TONE and len(word) > 1 and p.endswith("5")
        return (not light, norm(p) != norm(want), p[:1].isupper(), bool(VARIANT.search(defs[0])) if defs else True, -len(defs))
    return sorted(readings.items(), key=key)


words = [w for w in vi.keys() | en.keys() if w not in DROP and re.search(r"[\u3400-\u9fff\U00020000-\U0003ffff]", w)]
words.sort(key=lambda w: (-freq.get(w, 0), w))
with (out / "dict.txt").open("w", encoding="utf-8", newline="\n") as f, \
     (out / "dict-en.txt").open("w", encoding="utf-8", newline="\n") as g:
    for w in words:
        o, n = hsk.get(w, ("", ""))
        rs = ["\x01".join((t, p, "/".join(d))) for p, (t, d) in order(w, vi.get(w) or en[w])]
        f.write("\t".join([w, str(freq.get(w, 0)), str(o), str(n), *rs]) + "\n")
        if w in en:
            g.write("\t".join([w, *("\x01".join((p, "/".join(d))) for p, (_, d) in order(w, en[w]))]) + "\n")
print(len(words), "từ;", sum(w in hsk for w in words), "/", len(hsk), "từ HSK có trong từ điển")
