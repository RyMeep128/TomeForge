"""Explicit online maintenance: acquire the full pinned 2014 SRD fixture set.
Normal import/build commands use only the resulting local snapshots.
"""
import hashlib
import json
from pathlib import Path
import urllib.request

ROOT = Path(__file__).resolve().parents[1]
REV = '7d21c969d9290259a04ab678addc6c758f4ffa03'
BASE = f'https://raw.githubusercontent.com/open5e/open5e-api/{REV}/'


def main():
    lock_path = ROOT / 'data/sources.lock.json'
    lock = json.loads(lock_path.read_text(encoding='utf8'))
    files = ['Spell', 'Creature', 'CreatureTrait', 'CreatureAction', 'CreatureActionAttack', 'CharacterClass']
    urls = {f'{name}.json': f'data/v2/wizards-of-the-coast/srd-2014/{name}.json' for name in files}
    urls['Monster-legacy.json'] = 'data/v1/wotc-srd/Monster.json'
    dest = ROOT / 'data/open5e/srd-2014'
    dest.mkdir(parents=True, exist_ok=True)
    for name, upstream in urls.items():
        url = BASE + upstream
        data = urllib.request.urlopen(url, timeout=60).read()
        json.loads(data)
        (dest / name).write_bytes(data)
        key = f'data/open5e/srd-2014/{name}'
        lock['files'][key] = hashlib.sha256(data).hexdigest()
        lock['open5e']['upstream'][key] = {'url': url, 'sha256': lock['files'][key]}
    lock['files'] = dict(sorted(lock['files'].items()))
    lock_path.write_text(json.dumps(lock, indent=2) + '\n', encoding='utf8')
    print('Acquired full pinned spell/creature fixtures, including related records.')


if __name__ == '__main__':
    main()
