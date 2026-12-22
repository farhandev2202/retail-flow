import { useEffect, useRef, useState } from 'react';
import type { Product, PurchaseOrder, SupplierTerm, CompanyProfile } from '../types/inventory';
import { canAutoSyncWorkspace, isStale, SYNC_INTERVAL_MS } from './syncFreshness';

import type {SupplierStockParameters} from './minMaxAnalysis';
type Workspace={products:Product[];orders:PurchaseOrder[];supplierTerms?:SupplierTerm[];companyProfile?:CompanyProfile;stockParameters?:SupplierStockParameters[]};
type RemoteWorkspace={revision:number;state:Workspace|null};
const serializeWorkspace=(state:Workspace)=>JSON.stringify({orders:state.orders,products:state.products,supplierTerms:state.supplierTerms??[],companyProfile:state.companyProfile,stockParameters:state.stockParameters??[]});
type Mode='local'|'connecting'|'ready'|'saving'|'conflict'|'error';

async function request<T>(method:string,path='/api/workspace',payload?:unknown,onUnauthorized?:()=>void):Promise<T>{
 const response=await fetch(path,{method,cache:'no-store',headers:{'Content-Type':'application/json','X-Workspace-Client':'tester'},...(payload===undefined?{}:{body:JSON.stringify(payload)})});
 const data=await response.json();
 if(!response.ok){if(response.status===401)onUnauthorized?.();throw Object.assign(new Error(data.error??'Database tidak tersedia.'),{status:response.status});}
 return data as T;
}
export function downloadWorkspace(state:Workspace){
 const url=URL.createObjectURL(new Blob([JSON.stringify(state,null,2)],{type:'application/json'}));
 const a=document.createElement('a');a.href=url;a.download='tester-backup-'+new Date().toISOString().replace(/[:.]/g,'-')+'.json';a.click();URL.revokeObjectURL(url);
}
export function useWorkspaceDatabase(state:Workspace,replace:(state:Workspace)=>void,onUnauthorized?:()=>void){
 const payload=serializeWorkspace(state);
 const revision=useRef(0);
 const baseline=useRef('');
 const [savedPayload,setSavedPayload]=useState('');
 const busy=useRef(false);
 const [mode,setMode]=useState<Mode>('connecting');
 const [backupNames,setBackupNames]=useState<string[]>([]);
 const [message,setMessage]=useState('Memuat database SQLite lokal.');
 const [lastSyncedAt,setLastSyncedAt]=useState(0);
 const [clock,setClock]=useState(()=>Date.now());
 function fail(error:unknown){
  const msg=error instanceof Error?error.message:'Database tidak tersedia.';
  setMode(msg.includes('Konflik')?'conflict':'error');setMessage(msg);
 }
 function accept(remote:RemoteWorkspace){
  if(!remote.state)throw new Error('Database belum berisi data.');
  revision.current=remote.revision;baseline.current=serializeWorkspace(remote.state);setSavedPayload(baseline.current);
  setMode('ready');setMessage('SQLite aktif. Perubahan disimpan otomatis.');setLastSyncedAt(Date.now());
 }
 useEffect(()=>{
  let cancelled=false;
  request<RemoteWorkspace>('GET','/api/workspace',undefined,onUnauthorized).then(remote=>{
   if(cancelled)return;
   if(!remote.state){setMode('error');setMessage('Database transaksi belum siap.');return;}
   revision.current=remote.revision;baseline.current=serializeWorkspace(remote.state);setSavedPayload(baseline.current);replace(remote.state);setMode('ready');setMessage('SQLite aktif. Data dimuat dari database.');setLastSyncedAt(Date.now());
  }).catch(error=>{if(!cancelled){setMode('error');setMessage(error instanceof Error?error.message:'Database tidak tersedia.');}});
  return()=>{cancelled=true;};
 },[replace,onUnauthorized]);
 async function connect(){
  if(busy.current)return;
  busy.current=true;setMode('connecting');
  try{
   const remote=await request<RemoteWorkspace>('GET','/api/workspace',undefined,onUnauthorized);
   if(!remote.state)throw new Error('Database transaksi belum siap.');
   if(baseline.current&&payload!==baseline.current&&payload!==serializeWorkspace(remote.state))throw new Error('Konflik versi. Unduh backup JSON lalu pilih Muat SQLite.');
   replace(remote.state);accept(remote);
  }catch(error){fail(error);}finally{busy.current=false;}
 }
 async function load(){
  if(busy.current||!window.confirm('Muat ulang SQLite? Salinan data yang sedang terbuka akan diunduh sebelum diganti.'))return;
  busy.current=true;setMode('connecting');
  try{
   const remote=await request<RemoteWorkspace>('GET','/api/workspace',undefined,onUnauthorized);
   if(!remote.state)throw new Error('Database belum berisi data.');
   downloadWorkspace(state);replace(remote.state);accept(remote);
  }catch(error){fail(error);}finally{busy.current=false;}
 }
 async function backup(){
  if(busy.current||mode!=='ready'||payload!==baseline.current){setMessage('Tunggu hingga perubahan tersimpan.');return;}
  try{const result=await request<{name:string}>('POST','/api/workspace/backup',{},onUnauthorized);setMessage('Backup tersimpan: '+result.name);await listBackups();}
  catch(error){setMessage(error instanceof Error?error.message:'Backup gagal.');}
 }
 async function listBackups(){
  try{const data=await request<{names:string[]}>('GET','/api/workspace/backups',undefined,onUnauthorized);setBackupNames(data.names);}
  catch(error){setMessage(error instanceof Error?error.message:'Tidak dapat membaca daftar backup.');}
 }
 async function restore(name:string){
  if(!name||mode!=='ready'||busy.current||payload!==baseline.current){setMessage('Simpan perubahan dahulu sebelum restore.');return;}
  if(!window.confirm('Pulihkan '+name+'? Database saat ini akan dicadangkan sebelum dipulihkan.'))return;
  busy.current=true;setMode('connecting');
  try{
   downloadWorkspace(state);
   const remote=await request<RemoteWorkspace>('POST','/api/workspace/restore',{revision:revision.current,name},onUnauthorized);
   if(!remote.state)throw new Error('Backup tidak berisi data.');
   replace(remote.state);accept(remote);setMessage('Restore berhasil. Backup keselamatan tersimpan di PC.');await listBackups();
  }catch(error){fail(error);}finally{busy.current=false;}
 }
 useEffect(()=>{
  const sync=async()=>{
   if(!canAutoSyncWorkspace({busy:busy.current,pending:payload!==baseline.current,mode}))return;
   try{
    const remote=await request<RemoteWorkspace>('GET','/api/workspace',undefined,onUnauthorized);
    if(!remote.state)return;
    if(remote.revision!==revision.current&&payload===baseline.current){
     revision.current=remote.revision;baseline.current=serializeWorkspace(remote.state);setSavedPayload(baseline.current);replace(remote.state);
    }
    setLastSyncedAt(Date.now());
   }catch{/* keep lastSyncedAt so the stale indicator stays visible */}
  };
  const resume=()=>{setClock(Date.now());if(document.visibilityState==='visible')void sync();};
  const timer=setInterval(resume,SYNC_INTERVAL_MS);
  document.addEventListener('visibilitychange',resume);
  window.addEventListener('focus',resume);
  return()=>{clearInterval(timer);document.removeEventListener('visibilitychange',resume);window.removeEventListener('focus',resume);};
 },[mode,payload,replace,onUnauthorized]);
 useEffect(()=>{
  if(mode!=='ready'||payload===baseline.current||busy.current)return;
  const timer=setTimeout(()=>{
   busy.current=true;setMode('saving');
   request<RemoteWorkspace>('PUT','/api/workspace',{revision:revision.current,state:JSON.parse(payload)},onUnauthorized).then(remote=>{
    revision.current=remote.revision;baseline.current=payload;setSavedPayload(payload);setMode('ready');setMessage('Perubahan tersimpan di SQLite.');setLastSyncedAt(Date.now());
   }).catch(error=>{const msg=error instanceof Error?error.message:'Penyimpanan gagal.';setMode(msg.includes('Konflik')?'conflict':'error');setMessage(msg+' Unduh backup JSON sebelum memuat ulang.');}).finally(()=>{busy.current=false;});
  },200);
  return()=>clearTimeout(timer);
 },[mode,payload,onUnauthorized]);
 useEffect(()=>{
  if(mode==='local'||mode==='connecting'||!baseline.current||payload===baseline.current)return;
  const warn=(e:BeforeUnloadEvent)=>{e.preventDefault();e.returnValue='';};
  window.addEventListener('beforeunload',warn);
  return()=>window.removeEventListener('beforeunload',warn);
 },[mode,payload]);
 const pending=mode==='ready'&&payload!==savedPayload;
 return {mode:pending?'saving' as const:mode,message:pending?'Menunggu penyimpanan SQLite...':message,connect,load,backup,backupNames,listBackups,restore,lastSyncedAt,stale:isStale(lastSyncedAt,clock)};
}
