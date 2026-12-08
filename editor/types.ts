export type BlockType = 'intro' | 'class' | 'spells' | 'bestiary' | 'feats' | 'races' | 'entry' | 'notes';
export interface BaseBlock { id: string; type: BlockType; title: string; front: boolean }
export type BookBlock = BaseBlock & (
  | { type: 'intro'; guideId: string }
  | { type: 'class'; className: string; subclass: string | string[]; includeHomebrew: boolean }
  | { type: 'spells' | 'bestiary'; filters: Record<string, string>; excludedIds: string[] }
  | { type: 'feats' | 'races'; recordIds: string[]; chosenSpellIds: string[] }
  | { type: 'entry'; recordId: string }
  | { type: 'notes'; markdown: string }
);
export interface BookProject {
  schemaVersion: 1; ruleset: '2014'; id: string; revision: number; title: string;
  settings: { referencePolicy?: 'strict' | 'include-dependency' | 'external-citation'; referenceResolutions?: import('../compiler/reference-types.js').ReferenceDecisions; toc: boolean; includePrivate: boolean; sourcePriority: string[]; cover?: { imageId:string; title:string; subtitle:string } };
  blocks: BookBlock[];
}
export interface RecordSummary { id: string; name: string; type: string; source: string; reviewed: boolean; verified: boolean; level?: number; cr?: number; origin?:string; author?:string|null }
export interface Resolution { blocks: { id: string; records: RecordSummary[]; candidates?: RecordSummary[]; warnings: string[]; error?: string }[]; count: number; warnings: string[]; valid: boolean }
export interface BuildJob { referenceAudit?: {verified:boolean;counts:Record<string,number>}; id: string; projectId: string; revision: number; state: 'queued' | 'building' | 'succeeded' | 'failed'; error?: string; pages?: number; warnings?: string[]; catalogVersion: number }
export const introductions = [
  { id: 'general', name: 'Getting started', file: 'guides/2014/general/section.brew' },
  { id: 'combat', name: 'Combat basics', file: 'guides/2014/combat/section.brew' },
  { id: 'magic', name: 'Understanding magic', file: 'guides/2014/magic/section.brew' },
  { id: 'druid', name: 'Playing a Druid', file: 'guides/2014/classes/druid/section.brew' },
];
