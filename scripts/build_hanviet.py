"""Dựng data/hanviet.txt từ hanviet.csv của https://github.com/ph0ngp/hanviet-pinyin-wordlist (MIT).

Dòng: chữ phồn \\t pinyin=âm,âm;pinyin=âm   (pinyin '*' = mọi cách đọc)
"""
import ast, csv, sys
from collections import defaultdict
from pathlib import Path

rows = defaultdict(list)
with open(sys.argv[1], encoding="utf-8", newline="") as f:
    for r in csv.DictReader(f):
        hv = ast.literal_eval(r["hanviet"])
        if hv:
            rows[r["char"]].append(f"{r['pinyin']}={','.join(hv)}")
out = Path(__file__).resolve().parent.parent / "data/hanviet.txt"
out.write_text("".join(f"{c}\t{';'.join(v)}\n" for c, v in rows.items()), encoding="utf-8", newline="\n")
print(len(rows), "chữ", out.stat().st_size, "byte")
