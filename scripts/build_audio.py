"""Dựng data/audio.txt: danh sách file có sẵn trong https://github.com/hugolpz/audio-cmn (CC BY-SA),
để app biết ngay từ nào có giọng người thật. Dòng 1: từ HSK. Dòng 2: âm tiết. Cách nhau bằng dấu cách."""
import json, re, urllib.request
from pathlib import Path

def pick(folder):
    req = urllib.request.Request(f"https://api.github.com/repos/hugolpz/audio-cmn/git/trees/master:64k/{folder}", headers={"User-Agent": "Mozilla/5.0"})
    tree = json.load(urllib.request.urlopen(req, timeout=60))
    assert not tree["truncated"]
    return sorted({m[1] for f in tree["tree"] if (m := re.fullmatch(r"cmn-(\S+)\.mp3", f["path"]))})


a, b = pick("hsk"), pick("syllabs")
out = Path(__file__).resolve().parent.parent / "data/audio.txt"
out.write_text(" ".join(a) + "\n" + " ".join(b) + "\n", encoding="utf-8", newline="\n")
print(len(a), "từ,", len(b), "âm tiết,", out.stat().st_size, "byte")
