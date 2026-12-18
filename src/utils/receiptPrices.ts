import type {POItem} from '../types/inventory.ts';
import {itemFactor,orderBaseQuantity} from './units.ts';

export function receiptReferenceAmount(item:POItem,baseQty:number):number{
 if(!Number.isSafeInteger(baseQty)||baseQty<0||baseQty>orderBaseQuantity(item)||!Number.isSafeInteger(item.unitPrice)||item.unitPrice<0)throw new Error('Nilai pemeriksaan tidak valid.');
 const denominator=BigInt(itemFactor(item));
 const amount=(BigInt(baseQty)*BigInt(item.unitPrice)+denominator/2n)/denominator;
 const result=Number(amount);
 if(!Number.isSafeInteger(result))throw new Error('Nilai pemeriksaan terlalu besar.');
 return result;
}
