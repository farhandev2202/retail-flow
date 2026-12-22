export type POStatus = 'draft' | 'sent' | 'partial' | 'completed' | 'discrepancy' | 'cancelled';

export type TabView = 'dashboard' | 'po' | 'warehouse' | 'catalog' | 'minmax' | 'finance' | 'settings';

export interface SupplierTerm {supplierId:string;days:number}

export interface Supplier {
  id: string;
  name: string;
  contactPerson: string;
  phone: string;
  category: string;
  leadTimeDays: number;
}

export interface PurchaseUnit {unit:string;factor:number;barcode?:string}

export interface RetailMovement {id:string;poId:string;reference:string;qty:number;at:string;matchedAt?:string;proof?:string}
export interface RetailProduct {code:string;supplierName:string;shop:number;warehouse:number;sourcePrice:number;syncedAt:string;active:boolean;movements:RetailMovement[];deletedAt?:string;localEdit?:Partial<Pick<Product,'name'|'barcode'|'category'|'minStock'|'maxStock'|'buyPrice'|'defaultSupplierId'|'purchaseUnits'>> & {supplierName?:string}}
export interface InvoiceLine {productId:string;qty:number}
export interface InvoicePayment {date:string;amount:number;reference:string}
export interface InvoiceAdjustment {kind:'credit'|'refund'|'reverse_payment';date:string;amount:number;reference:string;reason:string;paymentCount:number;targetReference?:string}
export interface SupplierInvoice {id:string;number:string;date:string;dueDate:string;termDays:number;amount:number;expectedAmount:number;lines:InvoiceLine[];payments:InvoicePayment[];varianceReason?:string;adjustments?:InvoiceAdjustment[]}
export interface ReplacementReturn {id:string;productId:string;qty:number;reason:string;reference:string;status:'requested'|'sent'|'replaced';createdAt:string;sentAt?:string;replacementReference?:string;replacedAt?:string;closure?:{reference:string;reason:string;at:string}}

export interface Product {
  id: string;
  sku: string;
  barcode: string;
  name: string;
  category: 'Sembako' | 'Minuman' | 'Kebersihan' | 'Snack' | 'Lainnya';
  unit: string;
  buyPrice: number;
  stock: number;
  minStock: number;
  maxStock: number;
  defaultSupplierId: string;
  purchaseUnits?: PurchaseUnit[];
  preferredPurchaseUnit?:string;
  manualOrder?:boolean;
  baseUnitOnly?:boolean;
  retail?:RetailProduct;
}

export interface POItem {
  productId: string;
  sku: string;
  barcode: string;
  name: string;
  unit: string;
  unitPrice: number;
  baseUnit?: string;
  unitFactor?: number;
  receivingUnits?: PurchaseUnit[];
  orderedQty: number;
  receivedGoodQty?: number;
  damagedQty?: number;
  qcNote?: string;
}

export interface ReceivingLog {
  checkedAt: string;
  checkedBy: string;
  deliveryNoteNo: string;
  summaryNote: string;
  hasDiscrepancy: boolean;
  items?: {productId:string;goodQty:number;damagedQty:number}[];
}

export interface DocumentHeader {companyName:string;address:string;contact:string;branch?:string;email?:string;npwp?:string;logo?:string;showLogo?:boolean;showNpwp?:boolean;signatory?:string;signatoryTitle?:string}
export interface CompanyProfile extends DocumentHeader {branch:string;email:string;npwp:string;logo:string;showLogo:boolean;showNpwp:boolean;signatory:string;signatoryTitle:string;poPrefix:string;defaultNote:string;adminName?:string;warehouseOfficerName?:string}

export interface OrderRevisionSnapshot {items:{productId:string;name:string;unit:string;orderedQty:number;unitPrice:number;baseUnit:string;baseQty:number}[];discount:number;taxAmount:number;total:number}
export interface OrderRevision {at:string;reason:string;before:OrderRevisionSnapshot;after:OrderRevisionSnapshot}

export interface RealizationLine {
 productId:string;name:string;sku:string;baseUnit:string;expectedBase:number;
 goodBase:number;damagedBase:number;basePrice:number;priceFactor?:number;reason:string;amount:number;
}
export interface OrderRealization {
 id:string;status:'pending'|'waiting_warehouse'|'returned'|'approved';submittedAt:string;
 checkedBy:string;deliveryNoteNo:string;invoiceNumber:string;invoiceDate:string;warehouseNote?:string;
 original:OrderRevisionSnapshot;lines:RealizationLine[];
 subtotal:number;discount:number;tax:number;total:number;
 reviewedBy?:string;reviewedAt?:string;reviewReason?:string;confirmedBy?:string;confirmedAt?:string;
}

export interface PurchaseOrder {
 realizations?:OrderRealization[];
  id: string;
  poNumber: string;
  supplierId: string;
  supplierName: string;
  paymentTermDays?:number;
  status: POStatus;
  createdAt: string;
  expectedDate: string;
  includeTax: boolean;
  documentHeader?:DocumentHeader;
  discount?: number;
  taxAmount?: number;
  cancelledAt?: string;
  cancelReason?: string;
  receipts?: ReceivingLog[];
  orderRevisions?:OrderRevision[];
  invoices?:SupplierInvoice[];
  replacementReturns?:ReplacementReturn[];
  corrections?: {productId:string;previous:number;qty:number;reason:string;at:string;checkedBy?:string}[];
  notes: string;
  items: POItem[];
  receivingLog?: ReceivingLog;
}

export interface WarehouseRealizationSummary {
 id:string;status:OrderRealization['status'];invoiceNumber:string;invoiceDate:string;checkedBy:string;deliveryNoteNo:string;subtotal:number;discount:number;tax:number;total:number;submittedAt:string;reviewedBy?:string;reviewedAt?:string;reviewReason?:string;
}
export interface WarehouseHistoryOrder {
 documentHeader?:DocumentHeader;
 id:string;poNumber:string;supplierName:string;status:POStatus;
 totals:{subtotal:number;discount:number;tax:number;total:number};
 receipts:ReceivingLog[];
 corrections:NonNullable<PurchaseOrder['corrections']>;
 realizations?:WarehouseRealizationSummary[];
 items:{productId:string;name:string;sku:string;unit:string;baseUnit:string;unitFactor:number;goodBase:number;damagedBase:number;orderedBase:number;unitPrice:number;lineTotal:number;goodValue:number;minGoodBase:number;canCorrect:boolean;lockReason:string}[];
}
