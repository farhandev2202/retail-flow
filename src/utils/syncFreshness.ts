export const SYNC_INTERVAL_MS=30_000;
export const STALE_AFTER_MS=60_000;
export function isStale(lastSyncedAt:number,now:number){return lastSyncedAt<=0||now-lastSyncedAt>STALE_AFTER_MS;}
export function canAutoSyncWorkspace(s:{busy:boolean;pending:boolean;mode:string}){return !s.busy&&!s.pending&&s.mode==='ready';}
export function canAutoRefreshQueue(s:{checking:boolean;busy:boolean;active:boolean;realizationBusy:boolean;realizationActive:boolean}){
 return !s.checking&&!s.busy&&!s.active&&!s.realizationBusy&&!s.realizationActive;
}
export function formatSyncedAt(ts:number){
 return new Date(ts).toLocaleTimeString('id-ID',{timeZone:'Asia/Jakarta',hour:'2-digit',minute:'2-digit',second:'2-digit'});
}
