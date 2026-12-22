import {useRef,useState} from 'react';
import type {CompanyProfile} from '../types/inventory';
import {validCompanyProfile,validLogo,formatPONumber} from '../utils/companyProfile';
import {jakartaDate} from '../utils/dates';

export function CompanyProfileSettings({profile,configured,enabled,onSave}:{profile:CompanyProfile;configured:boolean;enabled:boolean;onSave:(p:CompanyProfile)=>void}){
 const [draft,setDraft]=useState(profile),[error,setError]=useState(''),[processing,setProcessing]=useState(false);
 const upload=useRef<HTMLInputElement>(null);
 const change=<K extends keyof CompanyProfile>(key:K,value:CompanyProfile[K])=>{setError('');setDraft(p=>({...p,[key]:value}));};
 const logo=async(file:File|undefined)=>{
  if(!file)return;
  setError('');
  if(file.size>2*1024*1024||!['image/png','image/jpeg','image/webp'].includes(file.type)){setError('Pilih PNG, JPG atau WebP maksimal 2 MB.');return;}
  setProcessing(true);
  try{
   let img:ImageBitmap;
   try{img=await createImageBitmap(file);}catch{throw Error('File gambar tidak dapat dibaca. Gunakan PNG, JPG, atau WebP yang valid.');}
   try{
    if(img.width<1||img.height<1||img.width*img.height>40000000)throw Error('Ukuran gambar tidak valid.');
    const ratio=Math.min(1,240/Math.max(img.width,img.height));
    const canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(img.width*ratio));canvas.height=Math.max(1,Math.round(img.height*ratio));
    const ctx=canvas.getContext('2d');if(!ctx)throw Error('Gagal memproses logo.');
    ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(img,0,0,canvas.width,canvas.height);
    const data=canvas.toDataURL('image/jpeg',.82);
    if(!validLogo(data))throw Error('Logo terlalu besar setelah diproses.');
    change('logo',data);
   }finally{img.close();}
  }catch(e){setError(e instanceof Error?e.message:'Logo gagal dibaca.');}
  finally{setProcessing(false);if(upload.current)upload.current.value='';}
 };
 const dirty=JSON.stringify(profile)!==JSON.stringify(draft);
 const normalized={...draft,companyName:draft.companyName.trim(),address:draft.address.trim(),contact:draft.contact.trim(),branch:draft.branch.trim(),email:draft.email.trim(),npwp:draft.npwp.trim(),signatory:draft.signatory.trim(),signatoryTitle:draft.signatoryTitle.trim(),poPrefix:draft.poPrefix.trim().toUpperCase(),defaultNote:draft.defaultNote.trim(),adminName:(draft.adminName??'').trim(),warehouseOfficerName:(draft.warehouseOfficerName??'').trim()};
 const profileValid=validCompanyProfile(normalized);
 const prefixValid=/^[A-Z0-9]{1,12}(?:-[A-Z0-9]{1,12})?$/.test(normalized.poPrefix);
 const submit=(e:React.FormEvent)=>{e.preventDefault();if(!enabled||processing)return;if(!validCompanyProfile(normalized)){setError('Lengkapi nama dan alamat, periksa email serta prefix PO (huruf/angka, maksimal dua bagian).');return;}setError('');onSave(normalized);};
 return <form className="settings-surface" onSubmit={submit} aria-label="Profil perusahaan" noValidate>
  <div className="settings-heading"><div><h2 className="font-semibold">Profil Perusahaan</h2><p className="mt-1 text-xs text-[#52616E]">Satu identitas untuk admin, gudang, dan dokumen. Disimpan ke SQLite.</p></div><span className={'settings-status '+(configured?'settings-status-ready':'')}>{configured?enabled?'Tersimpan':'Menunggu SQLite':'Belum dikonfigurasi'}</span></div>
  {!configured&&<p className="text-xs text-[#754207]">Identitas PO lama dijadikan isian awal. Lengkapi profil lalu simpan.</p>}
  <div className="grid min-w-0 gap-5 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
   <div className="min-w-0 space-y-4">
    <div className="flex flex-wrap items-center gap-3"><div className="flex h-20 w-20 shrink-0 items-center justify-center rounded-md border border-[#DCE2E7] bg-[#F7F9FA]">{draft.logo?<img src={draft.logo} alt="Logo perusahaan" className="h-full w-full object-contain p-1"/>:<span className="text-xs text-[#52616E]">Logo</span>}</div><div className="min-w-0 flex-1 space-y-2"><label className="block text-xs font-medium">Logo perusahaan<input ref={upload} aria-label="Logo perusahaan" type="file" accept="image/png,image/jpeg,image/webp" disabled={processing||!enabled} onChange={e=>void logo(e.target.files?.[0])} className="mt-1 block w-full min-w-0 text-xs file:mr-2 file:rounded-md file:border file:border-[#BCC8D1] file:bg-white file:p-2"/></label><p className="text-xs text-[#52616E]">PNG, JPG, WebP hingga 2 MB; diperkecil untuk dokumen.</p>{draft.logo&&<button type="button" disabled={!enabled||processing} onClick={()=>change('logo','')} className="settings-button">Hapus logo</button>}</div></div>
    <div className="grid gap-3 sm:grid-cols-2">
     <label className="text-xs font-medium">Nama perusahaan / usaha *<input aria-label="Nama perusahaan" required maxLength={200} value={draft.companyName} onChange={e=>change('companyName',e.target.value)} className="warehouse-field mt-1"/></label>
     <label className="text-xs font-medium">Cabang / divisi<input aria-label="Cabang atau divisi" maxLength={200} value={draft.branch} onChange={e=>change('branch',e.target.value)} className="warehouse-field mt-1"/></label>
     <label className="text-xs font-medium sm:col-span-2">Alamat lengkap *<textarea aria-label="Alamat perusahaan" required maxLength={500} rows={2} value={draft.address} onChange={e=>change('address',e.target.value)} className="warehouse-field mt-1"/></label>
     <label className="text-xs font-medium">Telepon / WhatsApp<input aria-label="Telepon perusahaan" type="tel" maxLength={200} value={draft.contact} onChange={e=>change('contact',e.target.value)} className="warehouse-field mt-1"/></label>
     <label className="text-xs font-medium">Email<input aria-label="Email perusahaan" type="email" maxLength={200} value={draft.email} onChange={e=>change('email',e.target.value)} className="warehouse-field mt-1"/></label>
     <label className="text-xs font-medium sm:col-span-2">NPWP (opsional)<input aria-label="NPWP perusahaan" maxLength={200} value={draft.npwp} onChange={e=>change('npwp',e.target.value)} className="warehouse-field mt-1"/></label>
     <label className="text-xs font-medium">Nama Admin (default keputusan realisasi)<input aria-label="Nama admin default" maxLength={120} value={draft.adminName??''} onChange={e=>change('adminName',e.target.value)} className="warehouse-field mt-1"/></label>
     <label className="text-xs font-medium">Nama Petugas Gudang (default pengecekan)<input aria-label="Nama petugas gudang default" maxLength={120} value={draft.warehouseOfficerName??''} onChange={e=>change('warehouseOfficerName',e.target.value)} className="warehouse-field mt-1"/></label>
    </div>
   </div>
   <section className="min-w-0 space-y-2 rounded-md border border-[#DCE2E7] bg-[#F7F9FA] p-3" aria-label="Pratinjau identitas dokumen">
    <h3 className="text-xs font-medium text-[#52616E]">Pratinjau dokumen PO</h3>
    <div className="space-y-3 bg-white p-3 text-sm text-[#202D35]">
     <div className="flex flex-wrap items-start gap-3">{draft.showLogo&&draft.logo&&<img alt="Logo" src={draft.logo} className="h-12 w-12 shrink-0 object-contain"/>}<div className="min-w-0 flex-1 break-words"><p className="font-semibold">{draft.companyName||'Nama perusahaan'}</p>{draft.branch&&<p>{draft.branch}</p>}<p className="whitespace-pre-wrap text-xs">{draft.address}</p><p className="text-xs">{draft.contact}</p><p className="text-xs">{draft.email}</p>{draft.showNpwp&&draft.npwp&&<p className="text-xs">NPWP: {draft.npwp}</p>}</div></div>
     <div className="border-t border-[#52616E] pt-3 text-right"><p className="font-semibold">PURCHASE ORDER</p><p className="break-all text-xs">{formatPONumber(prefixValid?normalized.poPrefix:'PO',jakartaDate().slice(0,4),1)}</p>{!prefixValid&&<p className="mt-1 text-[10px] text-[#9B2C2C]">Prefix tidak valid; pratinjau memakai PO.</p>}</div>
     <div className="pt-5 text-center text-xs"><p>Dibuat oleh</p><div className="mx-auto mt-7 w-3/4 border-t border-[#52616E] pt-1 font-medium">{draft.signatory||'Nama / tanda tangan'}</div><p>{draft.signatoryTitle||'Admin Purchasing'}</p></div>
    </div>
   </section>
  </div>
  <details className="settings-details"><summary>Pengaturan dokumen tambahan</summary><div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
   <label className="text-xs font-medium">Prefix nomor PO<input aria-label="Prefix nomor PO" maxLength={25} value={draft.poPrefix} onChange={e=>change('poPrefix',e.target.value.toUpperCase())} className="warehouse-field mt-1"/><span className="mt-1 block text-[#52616E]">Berlaku untuk PO baru, nomor lama tetap.</span></label>
   <label className="text-xs font-medium">Penanggung jawab<input aria-label="Nama penanggung jawab" maxLength={200} value={draft.signatory} onChange={e=>change('signatory',e.target.value)} className="warehouse-field mt-1"/></label>
   <label className="text-xs font-medium">Jabatan penandatangan<input aria-label="Jabatan penandatangan" maxLength={200} value={draft.signatoryTitle} onChange={e=>change('signatoryTitle',e.target.value)} className="warehouse-field mt-1"/></label>
   <label className="text-xs font-medium sm:col-span-2 lg:col-span-3">Catatan standar PO<textarea aria-label="Catatan standar PO" maxLength={1000} rows={2} value={draft.defaultNote} onChange={e=>change('defaultNote',e.target.value)} className="warehouse-field mt-1"/></label>
   <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={draft.showLogo} onChange={e=>change('showLogo',e.target.checked)} className="h-4 w-4 accent-[#216B57]"/>Tampilkan logo di PDF</label>
   <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={draft.showNpwp} onChange={e=>change('showNpwp',e.target.checked)} className="h-4 w-4 accent-[#216B57]"/>Tampilkan NPWP di PDF</label>
  </div></details>
  {error&&<p role="alert" className="text-sm text-[#9B2C2C]">{error}</p>}
  {!error&&!profileValid&&<p role="status" className="text-sm text-[#7C460C]">Lengkapi nama dan alamat, periksa email serta prefix PO (huruf/angka, maksimal dua bagian).</p>}
  <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#DCE2E7] pt-3"><p className="text-xs text-[#52616E]">PO final lama tetap memakai identitas saat diterbitkan.</p><button type="submit" disabled={!enabled||processing||!profileValid||configured&&!dirty} className="settings-button settings-primary">{processing?'Memproses logo...':'Simpan Profil Perusahaan'}</button></div>
 </form>;
}
