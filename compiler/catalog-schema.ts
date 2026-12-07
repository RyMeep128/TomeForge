import { readFileSync } from 'node:fs';
import { Ajv } from 'ajv';
import type { CatalogRecord } from './catalog-types.js';
export type { CatalogRecord, Expression } from './catalog-types.js';

export const catalogSchema = JSON.parse(readFileSync(new URL('../data/schemas/content-v1.schema.json', import.meta.url), 'utf8'));
const ajv = new Ajv({ allErrors: true, strict: true });
const validate = ajv.compile(catalogSchema);
export const catalogTypes: string[] = catalogSchema.oneOf.map((s: any) => s.properties.type.const);
export function emptyContent(type: string): Record<string, any> {
  const schema = catalogSchema.oneOf.find((s: any) => s.properties.type.const === type);
  if (!schema) throw new Error(`unsupported catalog type ${type}`);
  return Object.fromEntries(Object.keys(schema.properties.content.properties).map(k => [k, k === 'description' ? '' : null]));
}
export function validateCatalogRecord(value: unknown, file = 'catalog'): CatalogRecord {
  if (!validate(value)) throw new Error(`${file}: ${ajv.errorsText(validate.errors, { separator: '; ' })}`);
  const record = value as CatalogRecord;
  if (record.transcription && (record.transcription.id !== record.id || record.transcription.edition !== record.ruleset || record.transcription.name !== record.name ||
    (record.transcription.source as any)?.book !== record.source.book)) throw new Error(`${file}: transcription identity does not match catalog identity`);
  for (const [field, reason] of Object.entries(record.unknowns)) {
    const current = field.split('.').reduce((v: any, k) => v?.[k], record);
    if (current !== null) throw new Error(`${file}: unknown ${field} (${reason}) must have a null value`);
  }
  const checkNulls = (v: any, prefix: string) => {
    if (v === null) {
      if (!record.unknowns[prefix]) throw new Error(`${file}: missing unknown reason for ${prefix}`);
    } else if (v && typeof v === 'object') {
      for (const [k, child] of Object.entries(v)) checkNulls(child, prefix ? `${prefix}.${k}` : k);
    }
  };
  // Transcription/provenance are preserved opaque evidence, not newly asserted facts.
  for (const k of ['content', 'source', 'author', 'subtype', 'license', 'tags', 'aliases', 'replaces', 'replacedBy']) checkNulls((record as any)[k], k);
  for (const field of record.enrichment.verifiedFields) {
    if (field.split('.').reduce((v: any, k) => v?.[k], record) === undefined) throw new Error(`${file}: verified field ${field} does not exist`);
    if (!record.enrichment.evidence.some(e => e.field === field && e.sourceHash)) throw new Error(`${file}: verified field ${field} has no evidence`);
  }
  if (record.status.verified && (Object.values(record.unknowns).includes('not_extracted') || !['content','source','origin','license'].every(f => record.enrichment.verifiedFields.includes(f)))) {
    throw new Error(`${file}: verified metadata requires evidence and no unextracted facts`);
  }
  return record;
}
export function markUnknowns(record: CatalogRecord, reason: 'not_extracted' | 'not_stated' | 'not_applicable' = 'not_extracted'): void {
  const walk = (v: any, prefix: string) => {
    if (v === null) record.unknowns[prefix] ??= reason;
    else if (v && typeof v === 'object') for (const [k, child] of Object.entries(v)) walk(child, `${prefix}.${k}`);
  };
  record.unknowns = Object.fromEntries(Object.entries(record.unknowns).filter(([p]) => p.split('.').reduce((v: any, k) => v?.[k], record) === null));
  for (const k of ['content', 'source', 'author', 'subtype', 'license', 'tags', 'aliases', 'replaces', 'replacedBy']) walk((record as any)[k], k);
}
