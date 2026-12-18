import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {mkdtemp,writeFile,readFile,rm} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import type {PurchaseOrder,DocumentHeader} from '../src/types/inventory.ts';
import {orderDocumentHtml} from '../src/utils/orderDocument.ts';

const execute=promisify(execFile);
let running=false;
export async function renderOrderPdf(order:PurchaseOrder,header:DocumentHeader){
 if(running)throw new Error('PDF sedang dibuat. Coba kembali setelah selesai.');
 const chrome=process.env.CHROME_PATH??'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
 if(!existsSync(chrome))throw new Error('Chrome belum tersedia untuk membuat PDF.');
 running=true;let dir:string|undefined;
 try{
  dir=await mkdtemp(join(tmpdir(),'tester-po-pdf-'));
  const html=join(dir,'order.html'),pdf=join(dir,'order.pdf');
  await writeFile(html,orderDocumentHtml(order,header),'utf8');
  await execute(chrome,['--headless=new','--disable-gpu','--disable-extensions','--disable-background-networking','--no-first-run','--no-default-browser-check','--no-pdf-header-footer','--user-data-dir='+join(dir,'profile'),'--print-to-pdf='+pdf,pathToFileURL(html).href],{timeout:30000,windowsHide:true,maxBuffer:1024*1024});
  const data=await readFile(pdf);
  if(data.subarray(0,5).toString()!=='%PDF-')throw new Error('File PDF tidak valid.');
  return data;
 }finally{running=false;if(dir)await rm(dir,{recursive:true,force:true,maxRetries:4,retryDelay:250}).catch(()=>{});}
}
