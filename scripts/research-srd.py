"""Rebuild the independent base-class spell inventory from official SRD pages.
Optional research tool: requires pypdf and the official CC SRD in tmp/pdfs/.
"""
import hashlib
import json
from pathlib import Path
import re
from pypdf import PdfReader

ROOT = Path(__file__).resolve().parents[1]
URL = 'https://media.dndbeyond.com/compendium-images/srd/5.1/SRD_CC_v5.1.pdf'


def main():
    pdf = ROOT / 'tmp/pdfs/SRD_CC_v5.1.pdf'
    reader = PdfReader(pdf)
    entries = []
    current_class = None
    level = None
    for i in range(104, 113):
        for line in reader.pages[i].extract_text().split('\n'):
            line = re.sub(r'\s+', ' ', line).strip()
            if not line or line.startswith('System Reference') or line == 'Spell Lists':
                continue
            match = re.fullmatch(r'(Bard|Cleric|Druid|Paladin|Ranger|Sorcerer|Warlock|Wizard) Spells', line)
            if match:
                current_class = match[1]
                level = None
            elif line == 'Cantrips (0 Level)':
                level = 0
            elif re.fullmatch(r'[1-9](st|nd|rd|th) Level', line):
                level = int(line[0])
            elif current_class is not None and level is not None:
                entries.append({'name': line, 'class': current_class, 'level': level, 'page': i + 1})
            else:
                raise ValueError(f'Unexpected inventory line on p. {i+1}: {line}')
    data = {'source': URL, 'license': 'CC-BY-4.0', 'pdfSha256': hashlib.sha256(pdf.read_bytes()).hexdigest(),
            'scope': 'Base class spell lists in SRD 5.1 pp. 105-113; not the full PHB or supplements.', 'entries': entries}
    dest = ROOT / 'data/research/srd-class-spells.json'
    dest.parent.mkdir(parents=True, exist_ok=True)
    dest.write_text(json.dumps(data, indent=2, ensure_ascii=False) + '\n', encoding='utf8')
    print(f'Extracted {len(entries)} independently sourced class/spell associations.')


if __name__ == '__main__':
    main()
