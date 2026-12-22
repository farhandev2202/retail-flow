import {validDate} from './dates.ts';
import type {RetailRow} from './retailSync.ts';
export const periods=[7,30,90,365] as const;
export type StockPeriod=typeof periods[number];
export type StockParameters={leadDays:number;cycleDays:number;safetyDays:number};
export type SupplierStockParameters=StockParameters&{supplierCode:string};
export const defaultStockParameters:StockParameters={leadDays:3,cycleDays:7,safetyDays:2};
export type StockResearchRow=RetailRow&{sales:Record<StockPeriod,number>;salesDays:Record<StockPeriod,number>;fractional:number;invalidSales:number;purchaseQty:number;purchaseDays:number;firstPurchase:string|null;lastPurchase:string|null;purchaseInterval:number|null;invalidPurchase:number;returnsSold:number;returnsBought:number;mutations:number;corrections:number};
export type StockResearchReport={asOf:string;latestSale:string;latestPurchase:string|null;at:string;coverage:Record<StockPeriod,number>;rows:StockResearchRow[];stale?:boolean;warning?:string};
export type StockResearchDetail={months:{month:string;sales:number;purchases:number}[];purchases:{date:string;supplier:string;unit:string;qty:number;factor:number;received:number;location:string}[]};
export function stockWindow(end:string,days:number){
 if(!validDate(end)||!Number.isInteger(days)||days<1||days>366)throw Error('Periode riset tidak valid.');
 const date=new Date(end+'T00:00:00Z');date.setUTCDate(date.getUTCDate()-days+1);return date.toISOString().slice(0,10);
}
export function researchCoverage(asOf:string,days:number,earliestSale:string|null){
 const start=stockWindow(asOf,days);
 if(!validDate(earliestSale)||earliestSale>asOf)return 0;
 const dataStart=earliestSale>start?earliestSale:start;
 return Math.min(days,Math.round((Date.parse(asOf+'T00:00:00Z')-Date.parse(dataStart+'T00:00:00Z'))/86400000)+1);
}
export function isDeadStockRow(row:Pick<StockResearchRow,'stock'|'sales'|'invalidSales'>,coverage90:number){
 return coverage90===90&&!row.invalidSales&&row.stock!==null&&row.stock>0&&row.sales[90]===0;
}
export function validStockParameters(v:unknown):v is SupplierStockParameters[]{
 if(!Array.isArray(v)||v.length>10000)return false;
 const seen=new Set<string>();
 return v.every(p=>{
  if(!p||typeof p!=='object'||Array.isArray(p)||Object.keys(p).some(k=>!['supplierCode','leadDays','cycleDays','safetyDays'].includes(k))||typeof p.supplierCode!=='string'||!p.supplierCode.trim()||p.supplierCode.length>100||seen.has(p.supplierCode))return false;
  seen.add(p.supplierCode);
  return Number.isInteger(p.leadDays)&&p.leadDays>=0&&p.leadDays<=90&&Number.isInteger(p.cycleDays)&&p.cycleDays>=1&&p.cycleDays<=90&&Number.isInteger(p.safetyDays)&&p.safetyDays>=0&&p.safetyDays<=30;
 });
}
export function recommendStock(row:StockResearchRow,period:StockPeriod,p:StockParameters,open:number,complete:boolean){
 const avg=row.sales[period]/period;
 const blocked=!complete?'Periode data belum lengkap':row.invalidSales||row.invalidPurchase?'Periksa kualitas transaksi':row.fractional||/^(KG|ONS|GRAM|GR|LITER|LTR|ML|METER|M)$/i.test(row.unit)?'Satuan pecahan - review manual':!row.supplierCode||!row.supplier||!row.unit||row.units[row.unit]!==1||row.stock===null||row.min===null||row.max===null||![row.stock,row.min,row.max,open].every(n=>Number.isSafeInteger(n)&&n>=0)||row.max<row.min?'Periksa master barang':!Number.isFinite(avg)||avg<=0||row.salesDays[period]<3?'Histori penjualan belum memadai':'';
 const no={avg,min:null,max:null,order:null,capital:null,reason:blocked};
 if(blocked)return no;
 const min=Math.ceil(avg*(p.leadDays+p.safetyDays)),max=Math.ceil(avg*(p.leadDays+p.safetyDays+p.cycleDays));
 const order=Math.max(0,max-row.stock!-open);
 if(![min,max,order].every(Number.isSafeInteger))return {...no,reason:'Jumlah melebihi batas'};
 const capital=row.price!==null&&Number.isFinite(row.price)&&row.price>0?order*row.price:null;
 return {avg,min,max,order,capital,reason:''};
}

export function researchUnitOptions(row:Pick<RetailRow,'unit'|'units'>):{unit:string;factor:number}[]{
 if(!row.unit||!Object.hasOwn(row.units,row.unit)||row.units[row.unit]!==1)return [];
 return [{unit:row.unit,factor:1},...Object.entries(row.units).filter(([unit,factor])=>unit!==row.unit&&!!unit.trim()&&Number.isFinite(factor)&&factor>0).map(([unit,factor])=>({unit,factor}))];
}
export function formatResearchQuantity(value:number|null|undefined,factor:number):string{
 if(value==null||!Number.isFinite(value)||!Number.isFinite(factor)||factor<=0)return '-';
 const qty=value/factor;
 if(!Number.isFinite(qty))return '-';
 const rounded=Math.round(qty*1000)/1000;
 const approximate=Math.abs(qty-rounded)>Number.EPSILON*Math.max(1,Math.abs(qty))*4;
 return (approximate?'≈':'')+qty.toLocaleString('id-ID',{maximumFractionDigits:3});
}

export function formatDailySales(value:number|null|undefined,factor=1):string{
 if(value==null||!Number.isFinite(value)||value<0||!Number.isFinite(factor)||factor<=0)return '-';
 const daily=value/factor;
 if(!Number.isFinite(daily))return '-';
 if(value>0&&daily<0.005)return '<0,01';
 return daily.toLocaleString('id-ID',{maximumFractionDigits:2});
}