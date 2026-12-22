import { resolve, join } from 'node:path';
import {createBackupManager,backupNamePattern} from './backup-manager.ts';
import {renderOrderPdf} from './order-pdf.ts';
import {orderDocumentVersion} from '../src/utils/orderDocument.ts';
import {validDocumentHeader} from '../src/utils/companyProfile.ts';
import type {DocumentHeader} from '../src/types/inventory.ts';
import { existsSync, readdirSync,lstatSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Plugin, Connect } from 'vite';
import {validateWorkspaceTransition} from './workspace-transition.ts';
import { createWorkspaceStore,validWorkspace } from './workspace.ts';
import {liveCatalog,transactionsOnly,validateDraftMaster} from '../src/utils/liveCatalog.ts';
import {catalogSuppliers} from '../src/utils/retailSync.ts';
import { readRetailMaster, readRetailReport,readRetailSales,readStockResearch,readStockResearchDetail } from './retail-read.ts';

import {configuredMinMaxWriter,createMinMaxAudit,editStockLimits} from './minmax-write.ts';
import {stockLimitCode} from '../src/utils/stockLimitEdit.ts';

import {submitRealization,reviewRealization} from './realization-api.ts';
import {createResearchCache} from './research-cache.ts';
import {createPinAuth, requestOrigin} from './pin-auth.ts';
import {isPrivatePath} from './private-paths.ts';
import {loadRetailEnv} from './config.ts';
import {APP_VERSION} from './app-version.ts';
import type {UpdateManager} from './updater.ts';
const root=resolve(process.env.TESTER_DATA_DIR || resolve(process.cwd(),'.local-data'));
const limit=16*1024*1024;
function reply(res:ServerResponse,status:number,body:unknown){
 res.statusCode=status;res.setHeader('Content-Type','application/json; charset=utf-8');res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');res.end(JSON.stringify(body));
}
async function body(req:IncomingMessage,maxBytes=limit):Promise<unknown>{
 const length=Number(req.headers['content-length']??0);
 if(!Number.isSafeInteger(length)||length<0||length>maxBytes)throw new Error('Ukuran data terlalu besar.');
 const chunks:Buffer[]=[];let total=0;
 for await(const part of req){const b=Buffer.isBuffer(part)?part:Buffer.from(part);total+=b.length;if(total>maxBytes)throw new Error('Ukuran data terlalu besar.');chunks.push(b);}
 return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}
export function createWorkspaceHandler(dataDir?: string, options?: {pin?: string; updater?: UpdateManager; onApplyUpdate?: () => void}) {
 const root = resolve(dataDir || process.env.TESTER_DATA_DIR || resolve(process.cwd(), '.local-data'));
 const auth = options?.pin ? createPinAuth({pin: options.pin, cookieName: 'rf_admin_session'}) : undefined;
 const updater = options?.updater;
 const updateStatus = () => updater?.status() ?? {enabled: false, currentVersion: APP_VERSION, status: 'disabled' as const, feedUrl: '', progress: 0, downloadedBytes: 0, totalBytes: 0};
 let researchCache:ReturnType<typeof createResearchCache>|undefined; let store:ReturnType<typeof createWorkspaceStore>|undefined;
 const ensure=()=>{
  if(store)return store;
  const db=createWorkspaceStore(join(root,'tester.sqlite'));
  try{
   const current=db.read();
   if(current.state?.products.length){
    const stamp=new Date().toISOString().replace(/[:.]/g,'-');
    db.backup(join(root,'backups','safety-'+stamp+'.sqlite'));
    db.save(current.revision,transactionsOnly(current.state));
   }else if(!current.state)db.save(current.revision,{products:[],orders:[]});
   store=db;return db;
  }catch(e){db.close();throw e;}
 };
 const backups=createBackupManager(root,ensure);
 const startScheduler=()=>{const timer=setInterval(()=>void backups.run(),30000);void backups.run();return ()=>clearInterval(timer);};
 const middleware:Connect.NextHandleFunction=async(req,res,next)=>{
  let pathname:string;
  try{pathname=decodeURIComponent((req.url??'').split('?')[0]).replace(/\\/g,'/').toLowerCase();}catch{reply(res,400,{error:'URL tidak valid.'});return;}
  if(isPrivatePath(pathname)){reply(res,403,{error:'File privat tidak dapat diakses melalui HTTP.'});return;}
  if(!['/api/workspace','/api/workspace/backup','/api/workspace/backups','/api/workspace/restore','/api/workspace/backup-settings','/api/workspace/backup-sync','/api/workspace/po-pdf','/api/workspace/realization','/api/workspace/realization-review','/api/retail','/api/retail/master','/api/retail/catalog','/api/retail/sales','/api/retail/minmax','/api/retail/minmax-cache','/api/retail/minmax-detail','/api/retail/minmax-edit','/api/auth/login','/api/auth/logout','/api/auth/status','/api/update/status','/api/update/check','/api/update/download','/api/update/apply'].includes(req.url?.split('?')[0]??'')){next();return;}
  if(req.headers.origin && req.headers.origin!==requestOrigin(req)){reply(res,403,{error:'Origin tidak diizinkan.'});return;}
  if(pathname==='/api/auth/status'){
   if(req.method!=='GET'){reply(res,405,{error:'Metode tidak didukung.'});return;}
   reply(res,200,{authenticated:auth?auth.authenticated(req):true});return;
  }
  if(pathname==='/api/auth/login'||pathname==='/api/auth/logout'){
   if(req.method!=='POST'||String(req.headers['content-type']).split(';')[0].trim().toLowerCase()!=='application/json'){reply(res,403,{error:'Permintaan tidak diizinkan.'});return;}
   if(!auth){reply(res,503,{error:'PIN admin belum diatur.'});return;}
   if(pathname==='/api/auth/logout'){auth.endSession(req,res);reply(res,200,{ok:true});return;}
   try{
    const value=await body(req,4096) as {pin?:unknown};
    const result=auth.attempt(req,value?.pin);
    if(!result.ok){reply(res,result.status,{error:result.error});return;}
    auth.startSession(req,res);reply(res,200,{ok:true});
   }catch(error){reply(res,400,{error:error instanceof Error?error.message:'Permintaan tidak valid.'});}
   return;
  }
  if(auth&&!auth.authenticated(req)){reply(res,401,{error:'Sesi admin berakhir. Masukkan PIN kembali.'});return;}
  if(req.method!=='GET'&&(req.headers['x-workspace-client']!=='tester'||req.headers.origin!==requestOrigin(req)||String(req.headers['content-type']).split(';')[0].trim().toLowerCase()!=='application/json')){reply(res,403,{error:'Permintaan tidak diizinkan.'});return;}
  try{
   if(pathname==='/api/update/status'){
    if(req.method!=='GET'){reply(res,405,{error:'Metode tidak didukung.'});return;}
    reply(res,200,updateStatus());return;
   }
   if(pathname==='/api/update/check'||pathname==='/api/update/download'||pathname==='/api/update/apply'){
    if(req.method!=='POST'){reply(res,405,{error:'Metode tidak didukung.'});return;}
    if(!updater){reply(res,503,{error:'Pembaruan otomatis hanya tersedia pada versi EXE.'});return;}
    if(pathname==='/api/update/check'){reply(res,200,await updater.check(false));return;}
    if(pathname==='/api/update/download'){reply(res,200,updater.startDownload());return;}
    const db=ensure(),current=db.read();
    if(current.state)db.backup(join(root,'backups','safety-'+new Date().toISOString().replace(/[:.]/g,'-')+'.sqlite'));
    const applied=await updater.apply();
    reply(res,200,applied);
    setTimeout(()=>options?.onApplyUpdate?.(),500);
    return;
   }
   if(pathname==='/api/retail/minmax-edit'){
    const writer=configuredMinMaxWriter();
    if(req.method==='GET'){
     const code=new URL(req.url??'','http://localhost').searchParams.get('code');
     if(code===null){reply(res,200,{enabled:!!writer,history:[]});return;}
     if(!stockLimitCode(code))throw Error('SKU tidak valid.');
     ensure();const audit=createMinMaxAudit(join(root,'tester.sqlite'));
     try{reply(res,200,{enabled:!!writer,history:audit.history(code)});}finally{audit.close();}
     return;
    }
    if(req.method==='POST'){
     if(!writer){reply(res,503,{error:'Edit Min/Max MySQL tidak tersedia pada sesi ini.'});return;}
     const value=await body(req,4096);
     ensure();const audit=createMinMaxAudit(join(root,'tester.sqlite'));
     try{reply(res,200,await editStockLimits(value,writer,audit));}finally{audit.close();}
     return;
    }
    reply(res,405,{error:'Metode tidak didukung.'});return;
   }
   if(req.method==='GET'&&(pathname==='/api/retail/minmax'||pathname==='/api/retail/minmax-cache')){
    ensure();const cache=researchCache??=createResearchCache(join(root,'tester.sqlite'));
    if(pathname==='/api/retail/minmax'){reply(res,200,await cache.refresh(readStockResearch));return;}
    const report=cache.read();
    if(!report){reply(res,200,null);return;}
    try{
     const master=await readRetailMaster();
     const current=new Map(master.rows.map(r=>[r.code,r]));
     reply(res,200,{...report,rows:report.rows.flatMap(r=>{const live=current.get(r.code);return live&&live.unit===r.unit?[{...r,...live}]:[];})});
    }catch{
     reply(res,200,{...report,stale:true,warning:'Master MySQL tidak tersedia; menampilkan riset terakhir.'});
    }
    return;
   }
   if(req.method==='GET'&&pathname==='/api/retail/minmax-detail'){const p=new URL(req.url??'','http://localhost').searchParams;reply(res,200,await readStockResearchDetail(p.get('code')??'',p.get('asOf')??''));return;}
   if(req.method==='GET'&&pathname==='/api/retail/sales'){const params=new URL(req.url??'','http://localhost').searchParams;reply(res,200,await readRetailSales(params.get('from')??'',params.get('to')??''));return;}
   if(req.method==='GET'&&req.url==='/api/retail/catalog'){const source=await readRetailMaster();reply(res,200,liveCatalog(source.rows,source.at));return;}
   if(req.method==='GET'&&req.url==='/api/retail/master'){reply(res,200,await readRetailMaster());return;}
   if(req.method==='GET'&&req.url?.split('?')[0]==='/api/retail'){const params=new URL(req.url,'http://localhost').searchParams;reply(res,200,await readRetailReport(params.get('from')??'',params.get('to')??''));return;}
   if(req.method==='GET'&&pathname==='/api/workspace/backup-settings'){reply(res,200,backups.status());return;}
   if(req.method==='PUT'&&pathname==='/api/workspace/backup-settings'){await backups.configure(await body(req));void backups.run();reply(res,200,backups.status());return;}
   if(req.method==='POST'&&pathname==='/api/workspace/backup-sync'){await backups.run();reply(res,200,backups.status());return;}
   const db=ensure();

   if(req.method==='POST'&&pathname==='/api/workspace/realization'){
    const value=await body(req,1024*1024);
    let products:ReturnType<typeof liveCatalog>['products']=[];
    try{const master=await readRetailMaster();products=liveCatalog(master.rows,master.at).products;}catch{/* Snapshot PO tetap bisa divalidasi; barang tambahan akan ditolak. */}
    reply(res,200,submitRealization(db,value,products));return;
   }
   if(req.method==='POST'&&pathname==='/api/workspace/realization-review'){
    const value=await body(req,1024*1024);
    let products:ReturnType<typeof liveCatalog>['products']=[];
    try{const master=await readRetailMaster();products=liveCatalog(master.rows,master.at).products;}catch{/* Barang PO tetap tervalidasi dari snapshot. */}
    reply(res,200,reviewRealization(db,value,products));return;
   }
   if(req.method==='POST'&&pathname==='/api/workspace/po-pdf'){
    const input=await body(req) as {poId?:unknown;status?:unknown;header?:unknown;version?:unknown};
    if(!input||typeof input.poId!=='string'||input.poId.length>200||!input.header||typeof input.header!=='object')throw new Error('Permintaan dokumen tidak valid.');
    const order=db.read().state?.orders.find(o=>o.id===input.poId);
    if(!order||order.status!==input.status)throw new Error('PO berubah atau belum tersimpan. Muat ulang data.');
    const h=input.header as DocumentHeader;
    if(!validDocumentHeader(h))throw new Error('Identitas dokumen tidak valid.');
    const header=h;
    if(input.version!==orderDocumentVersion(order,header))throw new Error('Konflik versi dokumen. Muat ulang PO sebelum mencetak.');
    const pdf=await renderOrderPdf(order,header);
    res.writeHead(200,{'Content-Type':'application/pdf','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(pdf);return;
   }
   if(req.method==='GET'&&req.url==='/api/workspace'){reply(res,200,db.read());return;}
   if(req.method==='PUT'&&req.url==='/api/workspace'){
    const value=await body(req) as {revision:number;state:unknown};
    if(typeof value.state!=='object'||value.state===null||!('products' in value.state)||!Array.isArray(value.state.products)||value.state.products.length!==0)throw new Error('Katalog MySQL tidak disimpan ke SQLite. Muat ulang aplikasi.');
    const state=transactionsOnly(value.state);
    if(!validWorkspace(state))throw new Error('Data workspace tidak valid.');
    const old=db.read();if(old.revision!==value.revision)throw new Error('Konflik versi database. Muat ulang data.');
    if(old.state?.companyProfile&&!state.companyProfile)throw new Error('Profil perusahaan tidak boleh terhapus. Muat ulang aplikasi.');
    if(old.state?.stockParameters&&!state.stockParameters)throw new Error('Parameter riset tidak boleh terhapus. Muat ulang aplikasi.');
    validateWorkspaceTransition(old.state??{products:[],orders:[]},state);
    const previous=new Map((old.state?.orders??[]).map(o=>[o.id,o]));
    const changedDrafts=state.orders.filter(o=>{
     const prior=previous.get(o.id);
     return !prior||prior.status==='draft'&&(o.status==='sent'||o.status==='draft'&&JSON.stringify(prior.items)!==JSON.stringify(o.items));
    });
    if(changedDrafts.length){
     const source=await readRetailMaster();
     const products=liveCatalog(source.rows,source.at).products;
     validateDraftMaster(changedDrafts.flatMap(o=>o.items),products);
     const suppliers=new Set(catalogSuppliers(products,[]).map(s=>s.id));
     if(changedDrafts.some(o=>!suppliers.has(o.supplierId)))throw new Error('Pilih supplier yang tersedia pada master MySQL.');
    }
    reply(res,200,db.save(value.revision,state));return;
   }
   if(req.method==='GET'&&req.url==='/api/workspace/backups'){
    const dir=join(root,'backups');
    const names=existsSync(dir)?readdirSync(dir,{withFileTypes:true}).filter(e=>e.isFile()&&backupNamePattern.test(e.name)).map(e=>e.name).sort().reverse():[];
    reply(res,200,{names});return;
   }
   if(req.method==='POST'&&req.url==='/api/workspace/restore'){
    const value=await body(req) as {revision:number;name:string};
    if(typeof value.name!=='string'||!backupNamePattern.test(value.name))throw new Error('Nama backup tidak valid.');
    const source=join(root,'backups',value.name);
    if(!existsSync(source)||!lstatSync(source).isFile()||lstatSync(source).isSymbolicLink())throw new Error('Backup tidak ditemukan atau bukan file biasa.');
    const safety=join(root,'backups','safety-'+new Date().toISOString().replace(/[:.]/g,'-')+'.sqlite');
    reply(res,200,db.restore(value.revision,source,safety,transactionsOnly));void backups.run();return;
   }
   if(req.method==='POST'&&req.url==='/api/workspace/backup'){
    if(!db.read().state)throw new Error('Database belum berisi data.');
    const name='manual-'+new Date().toISOString().replace(/[:.]/g,'-')+'.sqlite';
    db.backup(join(root,'backups',name));reply(res,200,{name});void backups.run();return;
   }
   reply(res,405,{error:'Metode tidak didukung.'});
  }catch(error){const msg=error instanceof Error?error.message:'Operasi database gagal.';reply(res,msg.includes('Konflik versi')?409:400,{error:msg});}
 };
 return {middleware,startScheduler,close:()=>{store?.close();store=undefined;researchCache?.close();researchCache=undefined;}};
}
export function localWorkspacePlugin():Plugin {
 loadRetailEnv(process.cwd());
 const handler=createWorkspaceHandler(root);
 return {name:'tester-local-workspace',configureServer(server){server.middlewares.use(handler.middleware);const stop=handler.startScheduler();server.httpServer?.once('close',()=>{stop();handler.close();});},configurePreviewServer(server){server.middlewares.use(handler.middleware);const stop=handler.startScheduler();server.httpServer?.once('close',()=>{stop();handler.close();});}};
}
