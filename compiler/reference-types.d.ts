export type ReferencePolicy = 'strict' | 'include-dependency' | 'external-citation';
export interface PageReference {
  id: string; originContentId: string; fieldPath: string; start: number; end: number; line: number;
  originalText: string; context: string; originRevision: string; originContentRevision?: string;
  sourceReference: { sourceId: string; edition: string; printedPageStart?: number; printedPageEnd?: number; chapter?: string; section?: string };
  targetContentIds: string[]; candidateIds: string[];
  status: 'resolved' | 'unresolved' | 'ambiguous' | 'external' | 'stale' | 'missing-target';
  relationship: 'rules-reference'; resolutionMethod: string; reviewStatus: 'pending' | 'verified';
  targetRevisions?: Record<string,string>; notes?: string; occurrence?: number;
}
export type ReferenceDecisions = Record<string, PageReference>;
