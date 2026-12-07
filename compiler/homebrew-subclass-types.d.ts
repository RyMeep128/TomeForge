export interface SubclassFeatureDraft { id?:string; name:string; level:number|null; description:string; blocks?:ContentBlock[] }
export interface SubclassGrantDraft { level:number|null; spellIds:string[]; alwaysPrepared:boolean|null; condition:string; behavior?:'prepared'|'known'|'prepared-free'|'known-free'|'available'|'custom' }
export interface SubclassDraft {
  id?:string; revision:number; name:string; author:string; parentClassId:string; selectionLevel:number;
  description:string; tags:string[]; features:SubclassFeatureDraft[]; spellGrants:SubclassGrantDraft[];
  expandedSpellList:string[]; templateId?:string; collection?:string; artwork?:string;
}
export interface SavedSubclassDraft extends SubclassDraft { id:string }

export type ContentBlock =
  | {type:'paragraph'|'subheading'|'bullets'|'numbered'; text:string}
  | {type:'table'; headers:string[]; rows:string[][]; align:('left'|'center'|'right')[]}
  | {type:'reference'; targetId:string; pageReference:boolean}
  | {type:'spells'; grantIndex:number};
