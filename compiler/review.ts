import path from 'node:path';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import type { Content } from './model.js';

export interface SourceReview {
  inputHash: string;
  outputHash: string;
  patch: Record<string, unknown>;
  previous: Record<string, unknown>;
  source: { book: string; sha256: string; pages: number[]; url: string };
  method: string;
  checks: string[];
}
export type SourceReviews = Record<string, SourceReview>;
const stable = (value: any): any => Array.isArray(value) ? value.map(stable) : value && typeof value === 'object'
  ? Object.fromEntries(Object.keys(value).sort().map(k => [k, stable(value[k])])) : value;
export function contentFingerprint(record: Content): string {
  const { reviewStatus: _status, reviewEvidence: _evidence, ...content } = record;
  return createHash('sha256').update(JSON.stringify(stable(content))).digest('hex');
}
export async function loadSourceReviews(root: string, includePrivate = false): Promise<SourceReviews> {
  const reviews: SourceReviews = {};
  for (const relative of ['data/research/source-reviews.json', ...(includePrivate ? ['private/reference/source-reviews.json'] : [])]) {
    let data: { records: SourceReviews };
    try { data = JSON.parse(await readFile(path.join(root, relative), 'utf8')); }
    catch (e) { if ((e as NodeJS.ErrnoException).code === 'ENOENT') continue; throw e; }
    for (const [id, proof] of Object.entries(data.records)) {
      if (reviews[id]) throw new Error(`duplicate source review: ${id}`);
      reviews[id] = proof;
    }
  }
  return reviews;
}
export function applySourceReview(record: Content, reviews: SourceReviews): Content {
  const proof = reviews[record.id];
  if (!proof) return record;
  const current = contentFingerprint(record);
  let result = record;
  if (current === proof.inputHash) {
    if (Object.keys(proof.patch).some(k => ['id', 'kind', 'edition', 'reviewStatus', 'reviewEvidence'].includes(k))) throw new Error(`${record.id}: review cannot change content identity or approve itself`);
    result = { ...record, ...proof.patch } as Content;
  } else if (current !== proof.outputHash) {
    throw new Error(`${record.id}: stale source review; content changed after verification`);
  }
  if (contentFingerprint(result) !== proof.outputHash) throw new Error(`${record.id}: source review output hash mismatch`);
  return { ...result, reviewStatus: 'reviewed', reviewEvidence: {
    source: proof.source, contentHash: proof.outputHash, method: proof.method, checks: proof.checks,
  } } as Content;
}
