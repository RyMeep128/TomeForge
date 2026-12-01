"""Explicit online maintenance command. Normal imports/builds never call this.

Uses only Python's standard library. Copies a pinned, unmodified upstream theme
subset and the five selected Open5e fixture records; records every file hash.
"""
import hashlib
import io
import json
from pathlib import Path
import urllib.request
import zipfile

ROOT = Path(__file__).resolve().parents[1]
HB = "c32dadfbc53f0dcdf23d2a6f53a3ee8300aa07ee"
OPEN = "7d21c969d9290259a04ab678addc6c758f4ffa03"
NAMES = {"Druidcraft", "Guidance", "Resistance", "Shillelagh", "Healing Word"}


def fetch(url):
    with urllib.request.urlopen(url, timeout=90) as response:
        return response.read()


def write(path, data):
    target = ROOT / path
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_bytes(data)


def json_bytes(value):
    return (json.dumps(value, ensure_ascii=False, indent=2) + "\n").encode("utf-8")


def main():
    archive = zipfile.ZipFile(io.BytesIO(fetch(
        f"https://codeload.github.com/naturalcrit/homebrewery/zip/{HB}")))
    lock_file = ROOT / 'data/sources.lock.json'
    existing = json.loads(lock_file.read_text(encoding='utf8')) if lock_file.exists() else {}
    files = dict(existing.get('files', {}))
    for info in archive.infolist():
        path = "/".join(info.filename.split("/")[1:])
        if info.is_dir() or not (path.startswith(("themes/assets/", "themes/fonts/"))
            or path in {"themes/V3/Blank/style.less", "themes/V3/5ePHB/style.less", "license"}):
            continue
        data = archive.read(info)
        dest = "vendor/homebrewery/" + path
        write(dest, data)
        files[dest] = hashlib.sha256(data).hexdigest()
    base = f"https://raw.githubusercontent.com/open5e/open5e-api/{OPEN}/"
    sources = {
        "spells.json": "data/v2/wizards-of-the-coast/srd-2014/Spell.json",
        "documents.json": "data/v2/wizards-of-the-coast/srd-2014/Document.json",
        "open5e-license.md": "LICENSE.md",
    }
    upstream = dict(existing.get('open5e', {}).get('upstream', {}))
    for name, path in sources.items():
        data = fetch(base + path)
        upstream[name] = {"url": base + path, "sha256": hashlib.sha256(data).hexdigest()}
        if name == "spells.json":
            data = json_bytes([x for x in json.loads(data) if x["fields"]["name"] in NAMES])
        dest = "data/open5e/" + name
        write(dest, data)
        files[dest] = hashlib.sha256(data).hexdigest()
    write("data/sources.lock.json", json_bytes({
        "homebrewery": {"revision": HB, "license": "MIT"},
        "open5e": {"revision": OPEN, "upstream": upstream},
        "files": dict(sorted(files.items())),
    }))
    print(f"Acquired {len(files)} pinned source files.")


if __name__ == "__main__":
    main()
