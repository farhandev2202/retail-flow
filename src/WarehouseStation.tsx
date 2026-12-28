import {useCallback,useEffect,useRef,useState} from 'react';
import {WarehouseIncoming} from './components/RealizationView';
import type {companyBrand} from './utils/companyProfile';
import {bootstrapWarehouseQueue} from './utils/warehouseSession';
import {canAutoRefreshQueue,formatSyncedAt,isStale,SYNC_INTERVAL_MS} from './utils/syncFreshness';
import {WarehouseHistoryView,type CorrectionInput} from './components/WarehouseHistoryView';
import type {PurchaseOrder,WarehouseHistoryOrder} from './types/inventory';

type Brand=ReturnType<typeof companyBrand>;
type Queue={revision:number;orders:PurchaseOrder[];warning:string;brand?:Brand};
type History={revision:number;orders:WarehouseHistoryOrder[];brand?:Brand};
export default function WarehouseStation(){
 const [pin,setPin]=useState('');
 const [queue,setQueue]=useState<Queue|null>(null);
 const [checking,setChecking]=useState(true);
 const [bootError,setBootError]=useState('');
 const [lastSyncedAt,setLastSyncedAt]=useState(0);
 const [clock,setClock]=useState(()=>Date.now());
 const [tab,setTab]=useState<'incoming'|'history'>('incoming');
 const [history,setHistory]=useState<History|null>(null);
 const [incomingKey,setIncomingKey]=useState(0);
 const [incomingBusy,setIncomingBusy]=useState(false);
 const [incomingActive,setIncomingActive]=useState(false);
 const [notice,setNotice]=useState('');
 const [error,setError]=useState('');
 const inFlight=useRef(false);
 const incomingActivity=useRef({active:false,busy:false});
 const onIncomingActivity=useCallback((active:boolean,busy:boolean)=>{incomingActivity.current={active,busy};setIncomingActive(active);setIncomingBusy(busy);},[]);
 const leaveIncoming=()=>!incomingActivity.current.busy&&(!incomingActivity.current.active||window.confirm('Buang pemeriksaan yang belum tersimpan?'));
 const brand=(tab==='history'?history?.brand:queue?.brand)??queue?.brand;
 useEffect(()=>{document.title=(brand?.companyName??'Retail Workbench')+' | Gudang';},[brand?.companyName]);
 const request=useCallback(async(path:string,options:RequestInit={},markSynced=true)=>{
  const r=await fetch('/api/warehouse/'+path,{...options,cache:'no-store',headers:{'Content-Type':'application/json'}});
  const result=await r.json();
  if(r.status===401)setQueue(null);
  if(!r.ok)throw Object.assign(new Error(result.error??'Permintaan gagal.'),{status:r.status});
  if(markSynced)setLastSyncedAt(Date.now());
  return result;
 },[]);
 const boot=async()=>{
  const result=await bootstrapWarehouseQueue(()=>request('queue') as Promise<Queue>);
  if(result.ok)setQueue(result.queue);
  else if(result.reason==='expired')setQueue(null);
  else setBootError(result.message);
  setChecking(false);
 };
 const retryBoot=()=>{setChecking(true);setBootError('');void boot();};
 useEffect(()=>{
  let alive=true;
  bootstrapWarehouseQueue(()=>request('queue') as Promise<Queue>).then(result=>{
   if(!alive)return;
   if(result.ok)setQueue(result.queue);
   else if(result.reason==='expired')setQueue(null);
   else setBootError(result.message);
   setChecking(false);
  });
  return()=>{alive=false;};
 },[request]);
 const silentRefresh=useCallback(async()=>{
  if(inFlight.current||!queue||!canAutoRefreshQueue({checking,busy:incomingBusy,active:incomingActivity.current.active,realizationBusy:incomingBusy,realizationActive:incomingActivity.current.active}))return;
  try{
   const next=await request('queue',{},false) as Queue;
   if(next.revision!==queue.revision)setIncomingKey(n=>n+1);
   else setLastSyncedAt(Date.now());
   setQueue(old=>old&&old.revision===next.revision?old:next);
  }catch{/* keep lastSyncedAt so the stale indicator stays visible */}
 },[queue,checking,incomingBusy,request]);
 useEffect(()=>{
  const resume=()=>{setClock(Date.now());if(document.visibilityState==='visible')void silentRefresh();};
  const timer=setInterval(resume,SYNC_INTERVAL_MS);
  document.addEventListener('visibilitychange',resume);
  window.addEventListener('focus',resume);
  return()=>{clearInterval(timer);document.removeEventListener('visibilitychange',resume);window.removeEventListener('focus',resume);};
 },[silentRefresh]);
 const login=async()=>{
  if(inFlight.current||!pin.trim())return;
  inFlight.current=true;setIncomingBusy(true);setError('');setNotice('');
  try{
   const r=await fetch('/api/warehouse/login',{method:'POST',cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify({pin:pin.trim()})});
   const result=await r.json();
   if(!r.ok)throw new Error(result.error??'PIN gudang salah.');
   setPin('');setTab('incoming');setHistory(null);setQueue(await request('queue'));
  }catch(e){setError(e instanceof Error?e.message:'PIN gudang salah.');}
  finally{inFlight.current=false;setIncomingBusy(false);}
 };
 const logout=async()=>{
  if(!leaveIncoming())return;
  try{await fetch('/api/warehouse/logout',{method:'POST',cache:'no-store',headers:{'Content-Type':'application/json'}});}catch{/* ignore */}
  setQueue(null);setHistory(null);setTab('incoming');setPin('');setNotice('');setError('');
 };
 const reloadQueue=async()=>{try{setQueue(await request('queue') as Queue);}catch{/* keep last brand */}};
 const refresh=async()=>{
  if(inFlight.current||!leaveIncoming())return;
  inFlight.current=true;setIncomingBusy(true);setError('');setNotice('');
  try{setQueue(await request('queue') as Queue);setTab('incoming');setIncomingKey(n=>n+1);}
  catch(e){setError(e instanceof Error?e.message:'Antrean tidak tersedia.');}
  finally{inFlight.current=false;setIncomingBusy(false);}
 };
 const loadHistory=async()=>{
  if(inFlight.current||!leaveIncoming())return;
  inFlight.current=true;setIncomingBusy(true);setError('');setNotice('');setTab('history');setHistory(null);
  try{setHistory(await request('history'));}catch(e){setError(e instanceof Error?e.message:'Riwayat gagal dibaca.');}
  finally{inFlight.current=false;setIncomingBusy(false);}
 };
 const correct=async(input:CorrectionInput)=>{
  if(inFlight.current||!history)return false;
  inFlight.current=true;setIncomingBusy(true);setError('');setNotice('');
  try{
   await request('correction',{method:'POST',body:JSON.stringify({...input,revision:history.revision})});
   setNotice('Koreksi berhasil tersimpan.');
   try{setHistory(await request('history'));}catch{setHistory(null);setError('Koreksi tersimpan. Muat ulang riwayat untuk data terbaru.');}
   return true;
  }catch(e){setError(e instanceof Error?e.message:'Koreksi gagal.');return false;}
  finally{inFlight.current=false;setIncomingBusy(false);}
 };
 return <div className="min-h-screen bg-[#F2F6F5]">
  <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[#DCE2E7] bg-white px-4 py-3 sm:px-6">
   <div className="flex min-w-0 items-center gap-3">{brand?.logo&&<img src={brand.logo} alt="" className="h-10 w-10 shrink-0 rounded-md border object-contain"/>}<div className="min-w-0"><p className="break-words font-semibold text-[#202D35]">{brand?.companyName??'Retail Workbench'} · Gudang</p><p className="text-xs text-[#52616E]">{brand?.branch?brand.branch+' · ':''}Terminal penerimaan barang</p></div></div>
   {queue&&<div className="flex flex-wrap gap-2"><button type="button" disabled={incomingBusy||incomingActive} onClick={()=>void (tab==='history'?loadHistory():refresh())} className="min-h-11 rounded-md border border-[#BCC8D1] px-3 text-sm disabled:opacity-50">Muat ulang</button><button type="button" disabled={incomingBusy||incomingActive} onClick={()=>void logout()} className="min-h-11 rounded-md border border-[#BCC8D1] px-3 text-sm disabled:opacity-50">Keluar</button></div>}
  </header>
  <main className="mx-auto max-w-[1800px] space-y-3 p-3 sm:p-5">
   {queue&&<nav aria-label="Menu gudang" className="flex flex-wrap gap-2 border-b border-[#DCE2E7]"><button type="button" aria-current={tab==='incoming'?'page':undefined} disabled={incomingBusy||incomingActive} onClick={()=>void refresh()} className={'min-h-11 border-b-2 px-3 text-sm font-medium '+(tab==='incoming'?'border-[#216B57] text-[#216B57]':'border-transparent text-[#52616E]')}>Kedatangan Barang</button><button type="button" aria-current={tab==='history'?'page':undefined} disabled={incomingBusy||incomingActive} onClick={()=>void loadHistory()} className={'min-h-11 border-b-2 px-3 text-sm font-medium '+(tab==='history'?'border-[#216B57] text-[#216B57]':'border-transparent text-[#52616E]')}>Riwayat Penerimaan</button></nav>}
   {error&&<div role="alert" className="rounded-md border border-[#DFA4A4] bg-[#FFF1F1] p-3 text-sm text-[#9B2C2C]">{error}</div>}
   {notice&&<p role="status" className="rounded-md bg-[#E3EFEA] p-3 font-medium text-[#175E47]">{notice}</p>}
   {incomingBusy&&<p role="status" className="text-sm font-medium text-[#52616E]">Memproses data...</p>}
   {checking?<p role="status" className="mx-auto mt-12 max-w-md text-sm text-[#52616E]">Memeriksa sesi...</p>:bootError?<div role="alert" className="mx-auto mt-12 max-w-md space-y-3 rounded-lg border border-[#DFA4A4] bg-[#FFF1F1] p-4 text-sm text-[#9B2C2C]"><p>{bootError}</p><button type="button" onClick={retryBoot} className="min-h-11 rounded-md bg-[#216B57] px-4 text-sm font-medium text-white">Coba lagi</button></div>:!queue?<form onSubmit={e=>{e.preventDefault();void login();}} className="mx-auto mt-12 max-w-md space-y-4 rounded-lg border border-[#DCE2E7] bg-white p-5">
    <h1 className="text-xl font-semibold">Masuk terminal gudang</h1><p className="text-sm text-[#52616E]">Masukkan PIN gudang untuk melanjutkan.</p>
    <label className="block text-sm font-medium">PIN gudang<input type="password" inputMode="numeric" required autoComplete="off" aria-label="PIN gudang" value={pin} onChange={e=>setPin(e.target.value)} className="warehouse-field mt-1"/></label>
    <button type="submit" disabled={incomingBusy||!pin.trim()} className="min-h-11 w-full rounded-md bg-[#216B57] text-sm font-medium text-white disabled:opacity-50">Masuk</button>
   </form>:tab==='history'?history?<WarehouseHistoryView orders={history.orders} busy={incomingBusy} error={error} onCorrect={correct}/>:<p className="text-sm text-[#52616E]">{incomingBusy?'Memuat riwayat...':'Riwayat belum tersedia. Klik Muat ulang.'}</p>:<><p role="status" className="text-xs text-[#52616E]">Data PO terhubung ke SQLite retail · revisi {queue.revision} · sinkron {lastSyncedAt?formatSyncedAt(lastSyncedAt):'-'}{isStale(lastSyncedAt,clock)?' · data mungkin tertinggal':''}</p>{queue.warning&&<p role="status" className="text-sm text-[#7C460C]">{queue.warning}</p>}
    <div inert={incomingBusy}><WarehouseIncoming key={incomingKey} request={request} onActivityChange={onIncomingActivity} onChanged={()=>void reloadQueue()} defaultCheckedBy={queue.brand?.warehouseOfficer}/></div></>}
  </main>
  <footer className="px-4 pb-5 text-center text-xs text-[#52616E]">© 2026 FarhanDev. Seluruh hak dilindungi.</footer>
 </div>;
}
