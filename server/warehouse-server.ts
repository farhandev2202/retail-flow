import {createServer,type IncomingMessage} from 'node:http';
import {readFile,stat} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {timingSafeEqual} from 'node:crypto';
import {submitRealization,confirmRealization} from './realization-api.ts';
import {createWorkspaceStore} from './workspace.ts';
import {projectWarehouseOrders,postWarehouseReceipt,projectWarehouseHistory,postWarehouseCorrection} from './warehouse-api.ts';
import {readRetailMaster} from './retail-read.ts';
import {liveCatalog} from '../src/utils/liveCatalog.ts';
import {companyBrand,resolveCompanyProfile} from '../src/utils/companyProfile.ts';
import {readEmbeddedAsset} from './static-assets.ts';
import {createPinAuth, requestOrigin} from './pin-auth.ts';

export function createWarehouseServer(options:{host:string;port:number;key:string;pin?:string;dbFile:string;distDir:string}){
 const {host,key,pin,dbFile,distDir}=options;
 if(!host.trim()||key.length<32)throw new Error('Konfigurasi gudang tidak valid.');
 const auth=pin?createPinAuth({pin,cookieName:'rf_warehouse_session'}):undefined;
 const db=createWorkspaceStore(dbFile);
 const assetRoot=resolve(distDir);
 const matchKey=(value:string|undefined)=>{
  const actual=Buffer.from(value??''),expected=Buffer.from('Bearer '+key);
  return actual.length===expected.length&&timingSafeEqual(actual,expected);
 };
 const readBody=async(req:IncomingMessage)=>{
  const chunks:Buffer[]=[];let length=0;
  for await(const chunk of req){const part=Buffer.from(chunk);length+=part.length;if(length>1024*1024)throw new Error('Data terlalu besar.');chunks.push(part);}
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
 };
 const server=createServer(async(req,res)=>{
  const json=(status:number,value:unknown)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end(JSON.stringify(value));};
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('X-Frame-Options','DENY');
  res.setHeader('Referrer-Policy','no-referrer');
  res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
  if(req.headers.origin&&req.headers.origin!==requestOrigin(req)||req.headers['sec-fetch-site']==='cross-site'){json(403,{error:'Akses jaringan tidak diizinkan.'});return;}
  const path=(req.url??'').split('?')[0];
  try{
   if(path.startsWith('/api/')){
    if(path==='/api/warehouse/login'){
     if(req.method!=='POST'||(req.headers.origin&&req.headers.origin!==requestOrigin(req))||String(req.headers['content-type']).split(';')[0].trim().toLowerCase()!=='application/json'){json(403,{error:'Permintaan tidak diizinkan.'});return;}
     if(!auth){json(503,{error:'PIN gudang belum diatur.'});return;}
     const value=await readBody(req) as {pin?:unknown};
     const result=auth.attempt(req,value?.pin);
     if(!result.ok){json(result.status,{error:result.error});return;}
     auth.startSession(req,res);json(200,{ok:true});return;
    }
    if(path==='/api/warehouse/logout'){
     if(req.method!=='POST'){json(405,{error:'Metode tidak didukung.'});return;}
     auth?.endSession(req,res);json(200,{ok:true});return;
    }
    if(path!=='/api/warehouse/queue'&&path!=='/api/warehouse/receipt'&&path!=='/api/warehouse/history'&&path!=='/api/warehouse/correction'&&path!=='/api/warehouse/realization'&&path!=='/api/warehouse/realization-confirm'&&path!=='/api/warehouse/realization-catalog'){json(404,{error:'Endpoint tidak tersedia.'});return;}
    if(!(auth?.authenticated(req)||matchKey(req.headers.authorization))){json(401,{error:'Sesi gudang berakhir. Masukkan PIN kembali.'});return;}

    if(req.method==='GET'&&path==='/api/warehouse/realization'){
     const w=db.read();
     const orders=(w.state?.orders??[]).filter(o=>o.realizations?.length||o.status==='sent'&&!o.receivingLog&&!o.receipts?.length&&!o.invoices?.length&&!o.corrections?.length&&!o.replacementReturns?.length&&!o.items.some(i=>i.receivedGoodQty||i.damagedQty)).map(o=>({
      ...projectWarehouseOrders([{...o,status:'sent',realizations:undefined}],[])[0],
      status:o.status,
      realizations:o.realizations
     }));
     json(200,{revision:w.revision,orders});return;
    }
    if(req.method==='GET'&&path==='/api/warehouse/realization-catalog'){
     const query=(new URL(req.url??'','http://localhost').searchParams.get('q')??'').trim().toLowerCase();
     if(!query||query.length>120){json(400,{error:'Masukkan SKU, barcode atau nama barang.'});return;}
     const master=await readRetailMaster();
     const products=liveCatalog(master.rows,master.at).products;
     const exact=products.filter(p=>p.sku.toLowerCase()===query||p.barcode.toLowerCase()===query||p.purchaseUnits?.some(u=>u.barcode?.toLowerCase()===query));
     const matches=exact.length?exact:products.filter(p=>p.name.toLowerCase().includes(query));
     json(200,{products:matches.slice(0,30).map(p=>({id:p.id,sku:p.sku,barcode:p.barcode,name:p.name,unit:p.unit,stock:p.stock,buyPrice:p.buyPrice,purchaseUnits:p.purchaseUnits})),total:matches.length});return;
    }
    if(req.method==='GET'&&path==='/api/warehouse/queue'){
     let products:ReturnType<typeof liveCatalog>['products']=[],warning='';
     try{const master=await readRetailMaster();products=liveCatalog(master.rows,master.at).products;}catch{warning='Master MySQL tidak tersedia. Gunakan barcode/SKU snapshot PO.';}
     const w=db.read();json(200,{revision:w.revision,orders:projectWarehouseOrders(w.state?.orders??[],products),brand:companyBrand(resolveCompanyProfile(w.state??{orders:[]})),warning});return;
    }
    if(req.method==='GET'&&path==='/api/warehouse/history'){const w=db.read();json(200,{revision:w.revision,orders:projectWarehouseHistory(w.state?.orders??[]),brand:companyBrand(resolveCompanyProfile(w.state??{orders:[]}))});return;}
    if(req.method==='POST'&&(path==='/api/warehouse/receipt'||path==='/api/warehouse/correction'||path==='/api/warehouse/realization'||path==='/api/warehouse/realization-confirm')){
     if(req.headers.origin!==requestOrigin(req)||String(req.headers['content-type']).split(';')[0].trim().toLowerCase()!=='application/json'){json(403,{error:'Permintaan tidak diizinkan.'});return;}
     const data=await readBody(req);
     if(path==='/api/warehouse/realization'){
      let products:ReturnType<typeof liveCatalog>['products']=[];
      try{const master=await readRetailMaster();products=liveCatalog(master.rows,master.at).products;}catch{/* Snapshot PO tetap bisa divalidasi; barang tambahan ditolak. */}
      json(200,submitRealization(db,data,products));return;
     }
     if(path==='/api/warehouse/realization-confirm'){json(200,confirmRealization(db,data));return;}
     json(200,path==='/api/warehouse/correction'?postWarehouseCorrection(db,data):postWarehouseReceipt(db,data));return;
    }
    json(405,{error:'Metode tidak didukung.'});return;
   }
   if(req.method!=='GET'){json(405,{error:'Metode tidak didukung.'});return;}
   if(path==='/'){res.writeHead(302,{Location:'/warehouse'});res.end();return;}
   const file=path==='/warehouse'?'index.html':path==='/favicon.svg'?'favicon.svg':/^\/assets\/[A-Za-z0-9_.-]+\.(js|css|woff2?)$/.test(path)?path.slice(1):null;
   if(!file){json(404,{error:'Halaman tidak ditemukan.'});return;}
   const ext=file.split('.').at(-1);
   const mime=ext==='html'?'text/html; charset=utf-8':ext==='js'?'text/javascript; charset=utf-8':ext==='css'?'text/css; charset=utf-8':ext==='svg'?'image/svg+xml':'font/'+ext;
   const embedded=readEmbeddedAsset(file);
   if(embedded){res.writeHead(200,{'Content-Type':mime,'Cache-Control':ext==='html'?'no-store':'public, max-age=3600'});res.end(embedded);return;}
   const location=join(assetRoot,file);
   if(!(await stat(location)).isFile()){json(404,{error:'File tidak ditemukan.'});return;}
   res.writeHead(200,{'Content-Type':mime,'Cache-Control':ext==='html'?'no-store':'public, max-age=3600'});res.end(await readFile(location));
  }catch(error){
   if(res.headersSent){res.end();return;}
   const msg=error instanceof Error?error.message:'Operasi gagal.';
   if(path==='/api/warehouse/login'||path==='/api/warehouse/receipt'||path==='/api/warehouse/correction'||path==='/api/warehouse/realization'||path==='/api/warehouse/realization-confirm')json(msg.includes('Konflik versi')?409:400,{error:msg});
   else json(404,{error:'Data atau halaman tidak tersedia.'});
  }
 });
 server.once('close',()=>db.close());
 server.requestTimeout=30000;
 return server;
}
