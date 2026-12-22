export type WarehouseBootstrap<T>={ok:true;queue:T}|{ok:false;reason:'expired'|'retry';message:string};
export async function bootstrapWarehouseQueue<T>(load:()=>Promise<T>):Promise<WarehouseBootstrap<T>>{
 try{return {ok:true,queue:await load()};}
 catch(error){
  const status=typeof error==='object'&&error!==null&&'status' in error?(error as {status?:unknown}).status:undefined;
  if(status===401)return {ok:false,reason:'expired',message:''};
  return {ok:false,reason:'retry',message:'Tidak dapat memuat antrean. Periksa jaringan lalu coba lagi.'};
 }
}
