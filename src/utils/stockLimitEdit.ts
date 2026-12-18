export type StockLimitEdit={
 code:string;unit:string;expectedMin:string|null;expectedMax:string|null;min:string;max:string;
};
export type StockLimits={code:string;unit:string;min:string|null;max:string|null};
export type StockLimitAudit=StockLimitEdit&{id:number;at:string;status:'pending'|'applied'|'conflict'|'uncertain'};

function decimal(value:unknown,signed=false):string{
 if(typeof value!=='string'||!/^[-]?[0-9]{1,13}(?:\.[0-9]{1,2})?$/.test(value)||(!signed&&value.startsWith('-')))throw Error('Nilai Min/Max harus angka nonnegatif, maksimal 13 digit dan 2 desimal.');
 const negative=value.startsWith('-'),[whole,fraction='']=value.replace(/^-/,'').split('.');
 const magnitude=BigInt(whole)*100n+BigInt(fraction.padEnd(2,'0'));
 const normalized=(magnitude/100n).toString()+'.'+(magnitude%100n).toString().padStart(2,'0');
 return negative&&magnitude!==0n?'-'+normalized:normalized;
}
export function stockLimitCode(value:unknown):value is string{
 return typeof value==='string'&&!!value.trim()&&value.length<=25&&[...value].every(c=>c.charCodeAt(0)>=32&&c.charCodeAt(0)!==127);
}
export function normalizeStockLimitEdit(value:unknown):StockLimitEdit{
 if(!value||typeof value!=='object'||Array.isArray(value))throw Error('Permintaan edit Min/Max tidak valid.');
 const v=value as Record<string,unknown>,keys=['code','unit','expectedMin','expectedMax','min','max'];
 if(Object.keys(v).length!==keys.length||keys.some(k=>!Object.hasOwn(v,k))||!stockLimitCode(v.code)||!stockLimitCode(v.unit))throw Error('Hanya satu SKU dan nilai Min/Max yang boleh diubah.');
 const min=decimal(v.min),max=decimal(v.max),expectedMin=v.expectedMin===null?null:decimal(v.expectedMin,true),expectedMax=v.expectedMax===null?null:decimal(v.expectedMax,true);
 if(BigInt(min.replace('.',''))>BigInt(max.replace('.','')))throw Error('Min tidak boleh melebihi Max.');
 if(min===expectedMin&&max===expectedMax)throw Error('Tidak ada perubahan Min/Max.');
 return {code:v.code,unit:v.unit,expectedMin,expectedMax,min,max};
}
