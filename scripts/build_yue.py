"""Dựng data/dict-yue.txt (tiếng Quảng Đông).

  python scripts/build_yue.py <thư mục chứa essay.txt, jp-chars.yaml, jp-words.yaml, canto/>

Nguồn: rime-cantonese (CC BY 4.0), CC-Canto và CC-CEDICT Cantonese readings (CC BY-SA 3.0).
Mỗi dòng: phồn \t giản (nếu khác) \t tần suất \t jyutping[;jyutping] \t nghĩa Anh (chỉ từ riêng của CC-Canto)
"""
import re, sys
from collections import Counter, defaultdict
from pathlib import Path

raw, out = Path(sys.argv[1]), Path(__file__).resolve().parent.parent / "data"
HAN = re.compile(r"^[\u3400-\u9fff\U00020000-\U0003ffff]+$")
CANTO = re.compile(r"^(\S+) (\S+) \[[^\]]*\] \{([^}]*)\}(?: /(.*)/)?")


# Dạng chữ của Rime -> dạng thường gõ ở Hồng Kông.
NORM = str.maketrans("爲裏綫牀衞説臺啓麪污着", "為裡線床衛說台啟麵污著")
FIRST = {k: v.split() for k, v in (x.split("=") for x in (
    "聲=seng1 sing1,驚=geng1 ging1,名=meng2 ming4,命=meng6 ming6,輕=heng1 hing1,平=peng4 ping4,咁=gam3 gam2,嚟=lai4 lei4,呢=ni1 ne1,聽=teng1 ting1,話=waa6 waa2,正=zeng3 zing3,重=cung5 zung6,"
    "下=haa6 haa5,呀=aa3 aa4,喂=wai2,上=soeng6 soeng5,俾=bei2,畀=bei2,仔=zai2,女=neoi5 neoi2,晒=saai3,咋=zaa3,咩=me1,咪=mai5 mai6 mai1").split(","))}
FIRST.update((k, [v]) for k, v in (x.split("=") for x in (
    "咁樣=gam2 joeng2,爸爸=baa4 baa1,媽媽=maa4 maa1,哥哥=go4 go1,妹妹=mui4 mui1,公公=gung4 gung1,婆婆=po4 po2").split(",")))
KEEP = {x.split("=")[0] for x in re.split(r"[|\n`]", (Path(__file__).resolve().parent.parent / "js/gloss-yue.js").read_text("utf-8")) if "=" in x}


def yaml(name):
    body = (raw / name).open(encoding="utf-8").read().split("\n...\n", 1)[1]
    for l in body.splitlines():
        p = l.split("\t")
        if len(p) >= 2 and not l.startswith("#"):
            yield p[0].translate(NORM), p[1].strip(), float(p[2].rstrip("%")) if len(p) > 2 and p[2].strip().endswith("%") else 100.0


chars = defaultdict(dict)
for c, j, w in yaml("jp-chars.yaml"):
    chars[c][j] = max(w, chars[c].get(j, 0))
words = defaultdict(list)
for w, j, _ in yaml("jp-words.yaml"):
    words[w].append(j)

freq = {}
for l in (raw / "essay.txt").open(encoding="utf-8"):
    p = l.rstrip("\n").split("\t")
    if len(p) == 2 and HAN.match(p[0]):
        w = p[0].translate(NORM)
        freq[w] = max(freq.get(w, 0), int(p[1]))

t2s = defaultdict(Counter)
official, english = {}, defaultdict(list)
for name in ("cccedict-canto-readings-150923.txt", "cccanto-webdist.txt"):
    for l in (raw / "canto" / name).open(encoding="utf-8"):
        m = CANTO.match(l)
        if not m:
            continue
        t, s, j, defs = m.groups()
        t = t.translate(NORM)
        if not HAN.match(t):
            continue
        if len(t) == len(s):
            for a, b in zip(t, s):
                t2s[a][b] += 1
        if j and len(j.split()) == len(t):
            official.setdefault(t, j.strip().lower())
        for d in (defs or "").split("/"):
            d = d.strip()
            if d and d not in english[t]:
                english[t].append(d)


def readings(w):
    if w in FIRST:
        return FIRST[w]
    if len(w) == 1:
        rs = sorted(chars.get(w, {}).items(), key=lambda x: -x[1])
        return [j for j, p in rs if p >= 3][:4]
    rs = list(dict.fromkeys(words.get(w, [])))
    # Ưu tiên cách đọc ghép từ âm chính của từng chữ, rồi đến cách đọc CC-CEDICT.
    rank = lambda j: (-sum(chars.get(c, {}).get(x, 0) for c, x in zip(w, j.split())), j != official.get(w))
    rs.sort(key=rank)
    return rs[:2] or ([official[w]] if w in official else [" ".join(readings(c)[0] for c in w)] if w in KEEP else [])


simp = lambda w: "".join(t2s[c].most_common(1)[0][0] if t2s[c] else c for c in w)
rows = []
for w in freq.keys() | english.keys() | chars.keys() | {k for k in KEEP if HAN.match(k)}:
    f = freq.get(w, 0)
    # essay của Rime có nhiều cụm n-gram (噉我, 就唔) chỉ hữu ích cho bộ gõ; giữ lại mục từ thật.
    real = w in official or w in english or w in KEEP
    if len(w) > 6 or (len(w) > 1 and not real) or (f < 40 and w not in english and w not in KEEP):
        continue
    js = readings(w)
    if js:
        s = simp(w)
        rows.append((w, s if s != w else "", f, ";".join(js), "/".join(english.get(w, []))[:300]))
rows.sort(key=lambda r: (-r[2], r[0]))
with (out / "dict-yue.txt").open("w", encoding="utf-8", newline="\n") as fo:
    for r in rows:
        fo.write("\t".join(map(str, r)) + "\n")
print(len(rows), "từ; tổng tần suất", sum(r[2] for r in rows))
