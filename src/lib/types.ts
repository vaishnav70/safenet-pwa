export type Level = 1|2|3|4;
export interface Guardian{id:string;remoteId?:string;name:string;relation:string;phone:string;priority:number;sharing:boolean;status?:'invited'|'accepted'|'revoked'}
export interface Zone{id:string;remoteId?:string;name:string;lat:number;lng:number;radiusM:number}
export interface Loc{lat:number;lng:number;accuracy:number;at:number}
export interface TimelineEvent{at:number;text:string}
export interface Acknowledgement{guardianName:string;status:string;note?:string;at:number}
export interface DispatchStep{guardianId:string;guardianRemoteId?:string;name:string;phone:string;priority:number;state:'queued'|'next'|'calling'|'no-answer'|'fallback'|'acknowledged';updatedAt:number}
export interface Incident{dispatch?:DispatchStep[];id:string;remoteId?:string;startedAt:number;endedAt?:number;level:Level;status:'active'|'stood-down'|'closed';trigger:string;owner?:string;ackBy?:string;acknowledgements?:Acknowledgement[];timeline:TimelineEvent[];trail:Loc[];standDownReason?:string}
export interface Journey{id:string;remoteId?:string;destination:string;minutes:number;startedAt:number;dueAt:number;status:'active'|'arrived'|'overdue'|'escalated'|'cancelled'}
export interface Audit{at:number;text:string}
export interface Evidence{id:string;at:number;note:string;loc?:Loc}
export interface SyncOp{
  table:string;
  method:'POST'|'PATCH'|'DELETE';
  query?:string;
  body?:Record<string,unknown>;
  kind?:'guardian'|'zone'|'incident'|'journey';
  localId?:string;
  incidentLocalId?:string;
  journeyLocalId?:string;
}
export interface Queued{id:string;at:number;text:string;href?:string;op?:SyncOp}
export interface SupportQuery{id:string;remoteId?:string;subject:string;message:string;status:string;irisReply?:string;at:number}
export interface Settings{triggerPhrase:string;safeWord:string;duressPin:string;standDownPin:string;lang:'hi'|'en';largeText:boolean;highContrast:boolean;silenceSeconds:number;fallDetection:boolean;voiceWake:boolean}
export interface Profile{name:string;phone:string;city:string;onboarded:boolean}
export interface State{profile:Profile;guardians:Guardian[];zones:Zone[];incidents:Incident[];journey:Journey|null;audit:Audit[];evidence:Evidence[];queue:Queued[];supportQueries:SupportQuery[];settings:Settings}
