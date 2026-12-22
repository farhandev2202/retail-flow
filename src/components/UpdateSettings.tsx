import {useEffect,useState} from 'react';

type UpdateState='disabled'|'idle'|'checking'|'available'|'downloading'|'ready'|'up-to-date'|'error'|'applying';
type UpdateStatus={
 enabled:boolean;currentVersion:string;status:UpdateState;feedUrl:string;latestVersion?:string;notes?:string;publishedAt?:string;progress:number;downloadedBytes:number;totalBytes:number;error?:string;lastCheckedAt?:string;
};
const labels:Record<UpdateState,string>={disabled:'Hanya versi EXE',idle:'Siap',checking:'Memeriksa...',available:'Update tersedia',downloading:'Mengunduh...',ready:'Siap dipasang','up-to-date':'Sudah terbaru',error:'Gagal',applying:'Memasang...'};
const bytes=(n:number)=>n>0?(n/1024/1024).toLocaleString('id-ID',{maximumFractionDigits:1})+' MB':'0 MB';
const time=(v?:string)=>v?new Date(v).toLocaleString('id-ID',{timeZone:'Asia/Jakarta'}):'-';

export function UpdateSettings(){
 const [status,setStatus]=useState<UpdateStatus|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState('');
 useEffect(()=>{
  let alive=true;
  const poll=async()=>{try{const response=await fetch('/api/update/status',{cache:'no-store'});const data=await response.json();if(!response.ok)throw Error(data.error??'Status update gagal dibaca.');if(alive){setStatus(data as UpdateStatus);setError('');}}catch(e){if(alive)setError(e instanceof Error?e.message:'Status update gagal dibaca.');}};
  void poll();const timer=setInterval(()=>void poll(),3000);
  return()=>{alive=false;clearInterval(timer);};
 },[]);
 async function run(action:'check'|'download'|'apply'){
  if(busy)return;
  if(action==='apply'&&!window.confirm('Restart aplikasi dan pasang update sekarang? Terminal gudang akan terputus sementara.'))return;
  setBusy(action);setError('');
  try{
   const response=await fetch('/api/update/'+action,{method:'POST',cache:'no-store',headers:{'Content-Type':'application/json','X-Workspace-Client':'tester'},body:'{}'});
   const data=await response.json();if(!response.ok)throw Error(data.error??'Permintaan update gagal.');
   setStatus(data as UpdateStatus);
  }catch(e){setError(e instanceof Error?e.message:'Permintaan update gagal.');}
  finally{setBusy('');}
 }
 const active=busy||status?.status==='checking'||status?.status==='downloading'||status?.status==='applying';
 const canDownload=!!status&&status.enabled&&!!status.latestVersion&&status.status!=='ready'&&status.status!=='downloading'&&status.status!=='applying'&&(status.status==='available'||status.status==='error');
 return <section className="settings-surface" aria-label="Pembaruan aplikasi">
  <div className="settings-heading">
   <div><h2 className="font-semibold">Pembaruan Aplikasi</h2><p className="mt-1 text-xs text-[#52616E]">Cek dan pasang versi terbaru langsung dari aplikasi tanpa download manual.</p></div>
   {status&&<span className={'settings-status '+(status.status==='up-to-date'||status.status==='ready'||status.status==='idle'?'settings-status-ready':'')}>{labels[status.status]}</span>}
  </div>
  {!status?<p className="text-sm text-[#52616E]">Memuat status pembaruan...</p>:<div className="space-y-3">
   {!status.enabled&&<p className="rounded-md border border-[#DCE2E7] bg-[#F7F9FA] p-3 text-sm text-[#52616E]">Pembaruan otomatis hanya aktif pada aplikasi versi EXE. Di mode development, gunakan <code>npm run build:exe</code> untuk menguji updater.</p>}
   <dl className="settings-facts">
    <div><dt>Versi terpasang</dt><dd className="font-semibold">v{status.currentVersion}</dd></div>
    <div><dt>Versi terbaru</dt><dd className="font-semibold">{status.latestVersion?'v'+status.latestVersion:'-'}</dd></div>
    <div><dt>Terakhir dicek</dt><dd>{time(status.lastCheckedAt)}</dd></div>
    {status.totalBytes>0&&<div><dt>Ukuran update</dt><dd>{bytes(status.totalBytes)}</dd></div>}
   </dl>
   {status.status==='downloading'&&<div className="space-y-1"><progress max={100} value={status.progress} className="w-full"/><p className="text-xs text-[#52616E]">Mengunduh {bytes(status.downloadedBytes)} / {bytes(status.totalBytes)} ({status.progress}%)</p></div>}
   {status.status==='applying'&&<p role="status" className="rounded-md border border-sky-300 bg-sky-50 p-3 text-sm text-sky-900">Aplikasi akan ditutup dan dibuka ulang untuk memasang update...</p>}
   {status.notes&&<div className="rounded-md border border-[#DCE2E7] bg-[#F7F9FA] p-3 text-sm"><p className="text-xs font-medium text-[#52616E]">Catatan rilis</p><p className="mt-1 whitespace-pre-wrap break-words">{status.notes}</p></div>}
   {(error||status.error)&&<p role="alert" className="rounded-md border border-red-300 bg-red-50 p-3 text-sm text-red-800">{error||status.error}</p>}
   {status.enabled&&<div className="flex flex-wrap items-center gap-2">
    <button type="button" disabled={!!active} onClick={()=>void run('check')} className="settings-button">{busy==='check'?'Memeriksa...':'Cek Update'}</button>
    {canDownload&&<button type="button" disabled={!!active} onClick={()=>void run('download')} className="settings-button settings-primary">{busy==='download'?'Memulai...':'Unduh Update'}</button>}
    {status.status==='ready'&&<button type="button" disabled={!!active} onClick={()=>void run('apply')} className="settings-button settings-primary">{busy==='apply'?'Menyiapkan...':'Restart & Pasang Update'}</button>}
   </div>}
   {status.status==='ready'&&<p className="text-xs text-[#52616E]">Update sudah terunduh dan terverifikasi. Aplikasi akan membuat backup SQLite sebelum berganti versi.</p>}
  </div>}
 </section>;
}
