import {createHash,randomUUID} from 'node:crypto';
import {createReadStream,existsSync,mkdirSync,readFileSync,writeFileSync,renameSync,unlinkSync,readdirSync,lstatSync} from 'node:fs';
import {copyFile,mkdir,realpath,lstat,unlink} from 'node:fs/promises';
import {constants} from 'node:fs';
import {join,resolve,relative,isAbsolute,sep} from 'node:path';
import {jakartaDate,validDate} from '../src/utils/dates.ts';

const slots=[8,12,17];
export const backupNamePattern=/^(daily|manual|safety)-[\dTZ.-]+\.sqlite$/;
export function dueBackupName(now=new Date()):string|null{
 const hour=Number(new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Jakarta',hour:'2-digit',hourCycle:'h23'}).format(now));
 const slot=slots.filter(h=>h<=hour).at(-1);
 return slot===undefined?null:'daily-'+jakartaDate(0,now)+'-'+String(slot).padStart(2,'0')+'00.sqlite';
}
export function expiredScheduledBackup(name:string,now=new Date()):boolean{
 const date=/^daily-(\d{4}-\d{2}-\d{2})(?:-(?:0800|1200|1700))?\.sqlite$/.exec(name)?.[1];
 return !!date&&validDate(date)&&date<=jakartaDate(-30,now);
}
type Config={enabled:boolean;folder:string};
type BackupStore={read:()=>{state:unknown};backup:(target:string)=>void};
const inside=(parent:string,child:string)=>{const r=relative(parent,child);return !r||(r!=='..'&&!r.startsWith('..'+sep)&&!isAbsolute(r));};
const digest=async(path:string)=>{const hash=createHash('sha256');for await(const chunk of createReadStream(path))hash.update(chunk);return hash.digest('hex');};
const message=(e:unknown)=>e instanceof Error?e.message:'Operasi backup gagal.';
export function createBackupManager(root:string,store:()=>BackupStore,project=process.cwd()){
 const dir=join(root,'backups'),settings=join(root,'backup-settings.json');
 let config:Config={enabled:false,folder:''},configError='',localError='',driveError='',lastRun='',lastCopy='',busy=false,pending=0;
 const names=()=>existsSync(dir)?readdirSync(dir,{withFileTypes:true}).filter(e=>e.isFile()&&backupNamePattern.test(e.name)).map(e=>e.name):[];
 try{
  if(existsSync(settings)){
   const v=JSON.parse(readFileSync(settings,'utf8'));
   if(typeof v.enabled!=='boolean'||typeof v.folder!=='string'||(v.enabled&&!isAbsolute(v.folder)))throw new Error('Konfigurasi backup tidak valid.');
   config={enabled:v.enabled,folder:v.folder};
  }
 }catch(e){configError=message(e);}
 const destination=async(folder:string)=>{
  if(!isAbsolute(folder)||folder.length>1024)throw new Error('Masukkan path folder Google Drive yang lengkap.');
  const base=await realpath(folder);
  if(!(await lstat(base)).isDirectory())throw new Error('Folder Google Drive tidak ditemukan.');
  const protectedPaths=[resolve(root),resolve(project)];
  for(const p of protectedPaths)if(inside(p,base)||inside(base,p))throw new Error('Gunakan folder Drive terpisah dari folder aplikasi dan database.');
  const target=join(base,'FarhanDev Retail Backups');
  await mkdir(target,{recursive:false}).catch(e=>{if(e.code!=='EEXIST')throw e;});
  const info=await lstat(target);
  if(!info.isDirectory()||info.isSymbolicLink())throw new Error('Folder tujuan backup tidak valid.');
  const actual=await realpath(target);
  if(!inside(base,actual)||protectedPaths.some(p=>inside(p,actual)||inside(actual,p)))throw new Error('Folder tujuan backup tidak valid.');
  return actual;
 };
 const status=()=>{
  let latest:string|null=null;
  try{latest=names().map(name=>({name,at:lstatSync(join(dir,name)).mtimeMs})).sort((a,b)=>b.at-a.at)[0]?.name??null;}catch{}
  return {enabled:config.enabled,folder:config.folder,localDirectory:dir,latest,localError:localError||configError,driveError,lastRun,lastCopy,pending,busy};
 };
 const configure=async(value:unknown)=>{
  if(busy)throw new Error('Backup sedang berjalan. Coba lagi setelah selesai.');
  if(!value||typeof value!=='object'||!('enabled' in value)||!('folder' in value)||typeof value.enabled!=='boolean'||typeof value.folder!=='string'||value.folder.length>1024)throw new Error('Pengaturan backup tidak valid.');
  busy=true;
  try{
   const next={enabled:value.enabled,folder:value.folder.trim()};
   if(next.enabled)await destination(next.folder);
   mkdirSync(root,{recursive:true});
   const temp=settings+'.'+randomUUID()+'.tmp';
   try{writeFileSync(temp,JSON.stringify(next),{flag:'wx',mode:0o600});renameSync(temp,settings);}finally{if(existsSync(temp))unlinkSync(temp);}
   config=next;configError='';driveError='';lastCopy='';pending=next.enabled?names().length:0;
   return status();
  }finally{busy=false;}
 };
 const run=async(now=new Date())=>{
  lastRun=now.toISOString();localError='';
  // Local schedule must not depend on an in-flight copy to the synced folder.
  try{
   const name=dueBackupName(now);
   if(name&&!existsSync(join(dir,name))){
    const db=store();if(db.read().state)db.backup(join(dir,name));
   }
  }catch(e){localError=message(e);}
  if(busy)return;
  busy=true;driveError='';
  try{
   const files=names(),verified=new Set<string>();
   pending=config.enabled?files.length:0;
   if(config.enabled){
    try{
     const dest=await destination(config.folder);
     for(const name of files){
      try{
       const source=join(dir,name),target=join(dest,name);
       const sourceHash=await digest(source);
       let existing=true;
       try{const info=await lstat(target);if(!info.isFile()||info.isSymbolicLink())throw new Error('File tujuan bukan file biasa.');}
       catch(e){if((e as NodeJS.ErrnoException).code==='ENOENT')existing=false;else throw e;}
       if(!existing){
        const staging=join(dest,'.'+name+'.'+randomUUID()+'.partial');
        try{
         await copyFile(source,staging,constants.COPYFILE_EXCL);
         if(await digest(staging)!==sourceHash)throw new Error('Verifikasi salinan gagal.');
         await copyFile(staging,target,constants.COPYFILE_EXCL);
        }finally{await unlink(staging).catch(()=>{});}
       }
       if(await digest(target)!==sourceHash)throw new Error('File tujuan berbeda; tidak ditimpa.');
       verified.add(name);pending--;lastCopy=new Date().toISOString();
      }catch(e){driveError=name+': '+message(e);}
     }
    }catch(e){driveError=message(e);}
   }
   // Do not prune unverified local snapshots while the Drive destination is enabled.
   if(!configError)for(const name of files)if(expiredScheduledBackup(name,now)&&(!config.enabled||verified.has(name))){
    try{unlinkSync(join(dir,name));}catch(e){localError=message(e);}
   }
  }catch(e){localError=message(e);}
  finally{busy=false;}
 };
 return {status,configure,run};
}
