import {useEffect,useState,type ReactNode} from 'react';
import {formatDateTimeID} from '../utils/format';

type Status={enabled:boolean;folder:string;localDirectory:string;latest:string|null;localError:string;driveError:string;lastRun:string;lastCopy:string;pending:number;busy:boolean};
async function request(method='GET',path='backup-settings',payload?:unknown):Promise<Status>{
 const r=await fetch('/api/workspace/'+path,{method,cache:'no-store',headers:{'Content-Type':'application/json','X-Workspace-Client':'tester'},...(payload===undefined?{}:{body:JSON.stringify(payload)})});
 const data=await r.json();if(!r.ok)throw new Error(data.error??'Pengaturan backup tidak tersedia.');return data;
}
export function BackupSettings({manualActions,children}:{manualActions:ReactNode;children?:ReactNode}){
 const [status,setStatus]=useState<Status|null>(null),[enabled,setEnabled]=useState(false),[folder,setFolder]=useState('');
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 useEffect(()=>{
  let alive=true,first=true;
  const poll=async()=>{try{const data=await request();if(alive){setStatus(data);if(first){setEnabled(data.enabled);setFolder(data.folder);first=false;}}}catch(e){if(alive)setError(e instanceof Error?e.message:'Status backup gagal dibaca.');}};
  void poll();const timer=setInterval(()=>void poll(),10000);
  return()=>{alive=false;clearInterval(timer);};
 },[]);
 const action=async(save:boolean)=>{
  if(busy)return;setBusy(true);setError('');setNotice('');
  try{
   if(save)await request('PUT','backup-settings',{enabled,folder:folder.trim()});
   else await request('POST','backup-sync',{});
   const next=await request();setStatus(next);
   if(save){setEnabled(next.enabled);setFolder(next.folder);setNotice('Pengaturan backup tersimpan.');}
   else{const problem=next.driveError||next.localError;if(problem)setError(problem);else setNotice(next.busy?'Penyalinan sedang diproses.':'Pemeriksaan backup selesai.');}
  }catch(e){setError(e instanceof Error?e.message:'Operasi backup gagal.');}
  finally{setBusy(false);}
 };
 return <section className="settings-surface" aria-label="Jadwal dan tujuan backup">
  <div className="settings-heading"><div><h2 className="font-semibold">Backup &amp; pemulihan</h2><p className="mt-1 text-xs text-[#52616E]">Backup otomatis berjalan selama server retail aktif, meskipun browser ditutup.</p></div></div>
  <div className="settings-schedule">
    <div><h3 className="text-sm font-medium">Backup otomatis</h3><p className="mt-1 text-xs text-[#52616E]">Setiap hari · retensi lokal 30 hari</p></div>
    <div className="settings-times">{['08.00','12.00','17.00'].map((time,i)=><div key={time}><span>{['Pagi','Siang','Sore'][i]}</span><strong>{time}</strong><span>WIB</span></div>)}</div>
  </div>
  <div className="settings-backup-grid">
   <section className="min-w-0 space-y-3" aria-label="Penyimpanan lokal">
    <div className="settings-heading"><h3 className="text-sm font-semibold">Penyimpanan lokal</h3><span className={'settings-status '+(status?.latest&&!status.localError?'settings-status-ready':'')}>{status?.localError?'Periksa backup':status?.latest?'Tersedia':'Belum tersedia'}</span></div>
    <dl className="settings-facts"><div><dt>Backup terakhir</dt><dd className="break-all">{status?.latest??'Belum tersedia'}</dd></div><div><dt>Lokasi</dt><dd className="break-all text-xs">{status?.localDirectory??'.local-data/backups'}</dd></div></dl>
    <p className="text-xs text-[#52616E]">Backup manual dan keselamatan tidak dihapus otomatis.</p>
    {status?.localError&&<p role="alert" className="break-words text-sm text-[#9B2C2C]">{status.localError}</p>}
    {manualActions}
   </section>
   <form onSubmit={e=>{e.preventDefault();void action(true);}} className="settings-drive space-y-3">
    <div className="settings-heading"><h3 className="text-sm font-semibold">Google Drive</h3><span className={'settings-status '+(status?.enabled&&!status.driveError?'settings-status-ready':'')}>{status?.enabled?status.driveError?'Periksa folder':'Aktif':'Belum aktif'}</span></div>
    <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" aria-label="Aktifkan backup Google Drive" checked={enabled} onChange={e=>setEnabled(e.target.checked)} className="h-4 w-4 shrink-0 accent-[#216B57]"/>Salin backup lokal ke Google Drive</label>
    <label className="block text-xs font-medium">Folder Google Drive pada PC server<input aria-label="Folder Google Drive" value={folder} onChange={e=>setFolder(e.target.value)} disabled={!enabled} required={enabled} maxLength={1024} placeholder="Contoh: G:\My Drive" className="warehouse-field mt-1 disabled:opacity-50"/></label>
    {status?.enabled&&<dl className="settings-facts"><div><dt>Menunggu verifikasi</dt><dd>{status.pending}</dd></div><div><dt>Verifikasi terakhir</dt><dd>{status.lastCopy?formatDateTimeID(status.lastCopy):'Belum ada'}</dd></div></dl>}
    {status?.driveError&&<p role="alert" className="break-words text-sm text-[#9B2C2C]">{status.driveError.replace(/\.+$/,'')}. Backup lokal tetap tersedia.</p>}
    <div className="flex flex-wrap gap-2"><button type="submit" disabled={busy||!status||status.busy} className="settings-button settings-primary">Simpan pengaturan backup</button><button type="button" disabled={busy||!status?.enabled||status.busy} onClick={()=>void action(false)} className="settings-button">Salin ke Drive sekarang</button></div>
    {(busy||status?.busy)&&<p role="status" className="text-xs text-[#52616E]">Memproses backup...</p>}{notice&&<p role="status" className="text-sm text-[#175E47]">{notice}</p>}{error&&<p role="alert" className="break-words text-sm text-[#9B2C2C]">{error}</p>}
    <details className="settings-details"><summary>Panduan &amp; keamanan Google Drive</summary><div className="mt-2 space-y-2 text-xs text-[#52616E]"><p>Pasang dan login Google Drive for desktop. Pilih folder My Drive yang tersinkronisasi; aplikasi membuat subfolder FarhanDev Retail Backups.</p><p>Gunakan folder privat. File backup tidak dienkripsi oleh aplikasi. Backup lama turut disalin, dan file berbeda dengan nama sama tidak ditimpa.</p><p>Verifikasi folder bukan konfirmasi upload ke cloud Google.</p></div></details>
   </form>
  </div>
  {children}
 </section>;
}
