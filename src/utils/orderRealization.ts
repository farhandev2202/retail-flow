import type {PurchaseOrder,OrderRevisionSnapshot} from '../types/inventory.ts';
import {orderRevisionSnapshot} from './orderRevision.ts';

// Existing revision history preserves the first sent order, including removed lines.
export function originalOrderSnapshot(order:PurchaseOrder):OrderRevisionSnapshot|null {
 if(order.status==='draft')return null;
 return structuredClone(order.orderRevisions?.[0]?.before??orderRevisionSnapshot(order));
}
