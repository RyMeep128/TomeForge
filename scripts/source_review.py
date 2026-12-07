"""Hash-bound source-review proofs shared by review tools. No approval by count."""
import copy
import hashlib
import json
from functools import lru_cache
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def fingerprint(record):
    def stable(value):
        if isinstance(value, dict):
            return {k: stable(v) for k, v in value.items() if k not in ['reviewStatus', 'reviewEvidence']}
        if isinstance(value, list):
            return [stable(v) for v in value]
        if isinstance(value, float) and value.is_integer():
            return int(value)
        return value
    text = json.dumps(stable(record), sort_keys=True, separators=(',', ':'), ensure_ascii=False)
    return hashlib.sha256(text.encode('utf8')).hexdigest()


def proof(record, patch, source, method, checks):
    result = copy.deepcopy(record)
    result.update(patch)
    existing = existing_proofs().get(record['id'])
    if existing and fingerprint(record) == existing['outputHash']:
        if fingerprint(result) == existing['outputHash']:
            return existing
        record = baseline(record)
        patch = {**existing['patch'], **patch}
        result = copy.deepcopy(record)
        result.update(patch)
    return dict(inputHash=fingerprint(record), outputHash=fingerprint(result), patch=patch,
                previous={k: record.get(k) for k in patch}, source=source, method=method, checks=checks)


def baseline(record):
    existing = existing_proofs().get(record['id'])
    if not existing or fingerprint(record) != existing['outputHash']:
        return copy.deepcopy(record)
    result = copy.deepcopy(record)
    for key, value in existing['previous'].items():
        if value is None:
            result.pop(key, None)
        else:
            result[key] = copy.deepcopy(value)
    result.pop('reviewEvidence', None)
    result.pop('reviewStatus', None)
    if fingerprint(result) != existing['inputHash']:
        raise ValueError(f"{record['id']}: cannot reconstruct original review baseline")
    return result


def apply(record, reviews):
    evidence = reviews.get(record['id'])
    if not evidence:
        return record
    current = fingerprint(record)
    result = copy.deepcopy(record)
    if current == evidence['inputHash']:
        if set(evidence['patch']) & {'id', 'kind', 'edition', 'reviewStatus', 'reviewEvidence'}:
            raise ValueError(f"{record['id']}: review cannot change identity or approve itself")
        result.update(evidence['patch'])
    elif current != evidence['outputHash']:
        raise ValueError(f"{record['id']}: stale source review; content changed after verification")
    if fingerprint(result) != evidence['outputHash']:
        raise ValueError(f"{record['id']}: source review output hash mismatch")
    result.update(reviewStatus='reviewed', reviewEvidence=dict(source=evidence['source'],
        contentHash=evidence['outputHash'], method=evidence['method'], checks=evidence['checks']))
    return result


def load(private=False):
    file = ROOT / ('private/reference/source-reviews.json' if private else 'data/research/source-reviews.json')
    return json.loads(file.read_text(encoding='utf8')) if file.exists() else dict(version=1, records={})


@lru_cache(maxsize=1)
def existing_proofs():
    return {**load()['records'], **load(private=True)['records']}


def save(data, private=False):
    file = ROOT / ('private/reference/source-reviews.json' if private else 'data/research/source-reviews.json')
    file.parent.mkdir(parents=True, exist_ok=True)
    file.write_text(json.dumps(data, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
