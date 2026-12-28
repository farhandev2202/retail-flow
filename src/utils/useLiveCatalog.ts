import {useCallback,useEffect,useState} from 'react';
import type {Product} from '../types/inventory';
import {applyCatalogLimits} from './liveCatalog';
import type {StockLimits} from './stockLimitEdit';

type Catalog={products:Product[];skipped:{code:string;name:string;reason:string}[];at:string;total:number};
export async function readLiveCatalog(signal?:AbortSignal):Promise<Catalog>{
 const response=await fetch('/api/retail/catalog',{cache:'no-store',signal});
 const json=await response.json();
 if(!response.ok||!Array.isArray(json.products)||!Array.isArray(json.skipped)||!Number.isFinite(Date.parse(json.at)))throw new Error(json.error??'Katalog MySQL gagal dibaca.');
 return json;
}

export function useLiveCatalog(view:string,visit:number){
 const [result,setResult]=useState<{view:string;visit:number;data:Catalog|null;error:string}|null>(null);
 const active=['dashboard','catalog','po','warehouse','finance-terms'].includes(view);
 useEffect(()=>{
  if(!active)return;
  let stopped=false;
  const controller=new AbortController();
  readLiveCatalog(controller.signal).then(data=>{
   if(!stopped)setResult({view,visit,data,error:''});
  }).catch(e=>{
   if(!stopped)setResult({view,visit,data:null,error:e instanceof Error?e.message:'Katalog MySQL gagal dibaca.'});
  });
  return()=>{stopped=true;controller.abort();};
 },[view,active,visit]);
 const applyStockLimits=useCallback((limits:StockLimits)=>setResult(prev=>prev?.data?{...prev,data:{...prev.data,products:applyCatalogLimits(prev.data.products,limits)}}:prev),[]);
 const current=result?.view===view&&result.visit===visit?result:null;
 return {products:current?.data?.products??[],data:current?.data??null,error:current?.error??'',loading:active&&!current,ready:!!current?.data&&!current.error,applyStockLimits};
}
