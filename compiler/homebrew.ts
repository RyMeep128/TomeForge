import { randomUUID } from 'node:crypto';
import { emptyContent, markUnknowns, validateCatalogRecord, type CatalogRecord } from './catalog-schema.js';

/** Authoring API shared by future editors and CLI callers. No official identity is reused. */
export function createHomebrewRecord(options: {
  type: CatalogRecord['type']; name: string; author: string; description: string;
  content?: Record<string, unknown>; license?: { type: string; redistributable: boolean };
}): CatalogRecord {
  if (!options.name.trim() || !options.author.trim()) throw new Error('Homebrew name and author are required');
  const record = {
    id: `homebrew-${randomUUID()}`, name: options.name, type: options.type, subtype: null, ruleset: '2014', schemaVersion: 1,
    source: { book: 'Homebrew', bookCode: null, pages: null, publisher: null, publicationYear: null },
    origin: 'homebrew', author: options.author, license: options.license ?? { type: null, redistributable: null },
    tags: [], aliases: [], relationships: [], replaces: [], replacedBy: [],
    status: { transcribed: true, reviewed: false, verified: false }, unknowns: {},
    enrichment: { version: 1, inputHash: null, verifiedFields: [], evidence: [] }, provenance: null, transcription: null,
    sections: [], tables: [], content: { ...emptyContent(options.type), ...options.content, description: options.description },
  } as unknown as CatalogRecord;
  markUnknowns(record, 'not_stated');
  for (const field of ['source.bookCode','source.pages','source.publisher','source.publicationYear']) record.unknowns[field] = 'not_applicable';
  return validateCatalogRecord(record);
}
