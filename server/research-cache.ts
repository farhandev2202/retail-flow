import {DatabaseSync} from 'node:sqlite';
import type {StockResearchReport} from '../src/utils/minMaxAnalysis.ts';
export function createResearchCache(file:string|DatabaseSync){
 const owns=typeof file!=='string';
 const db=owns?file:new DatabaseSync(file);
 db.exec('PRAGMA busy_timeout=5000; CREATE TABLE IF NOT EXISTS research_cache_v1(id INTEGER PRIMARY KEY CHECK(id=1), report TEXT NOT NULL)');
 let pending:Promise<StockResearchReport>|null=null;
 return {
 read(){const row=db.prepare('SELECT report FROM research_cache_v1 WHERE id=1').get();return row?JSON.parse(String(row.report)) as StockResearchReport:null;},
 refresh(load:()=>Promise<StockResearchReport>){
 if(!pending)pending=Promise.resolve().then(load).then(report=>{db.prepare('INSERT INTO research_cache_v1 VALUES(1,?) ON CONFLICT(id) DO UPDATE SET report=excluded.report').run(JSON.stringify(report));return report;}).finally(()=>{pending=null;});
 return pending;
 },
 close(){if(!owns)db.close();}
 };
}