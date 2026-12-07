export interface SubclassFeatureDraft { id?:string; name:string; level:number|null; description:string }
export interface SubclassGrantDraft { level:number|null; spellIds:string[]; alwaysPrepared:boolean|null; condition:string }
export interface SubclassDraft {
  id?:string; revision:number; name:string; author:string; parentClassId:string; selectionLevel:number;
  description:string; tags:string[]; features:SubclassFeatureDraft[]; spellGrants:SubclassGrantDraft[];
  expandedSpellList:string[]; templateId?:string;
}
export interface SavedSubclassDraft extends SubclassDraft { id:string }
