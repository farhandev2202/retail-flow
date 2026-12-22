import type {CompanyProfile,DocumentHeader,PurchaseOrder} from '../types/inventory.ts';

const string=(v:unknown,max:number)=>typeof v==='string'&&v.length<=max;
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const email=(v:unknown)=>string(v,200)&&(!v||/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v as string));
export function validLogo(v:unknown):v is string{
 if(v==='')return true;
 if(typeof v!=='string'||v.length>160000||!/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+={0,2}$/.test(v))return false;
 try{const bytes=atob(v.slice(v.indexOf(',')+1));return bytes.length>=4&&bytes.charCodeAt(0)===255&&bytes.charCodeAt(1)===216&&bytes.charCodeAt(bytes.length-2)===255&&bytes.charCodeAt(bytes.length-1)===217;}catch{return false;}
}
export function validDocumentHeader(v:unknown):v is DocumentHeader{
 if(!object(v)||!string(v.companyName,200)||!string(v.address,500)||!string(v.contact,200))return false;
 for(const k of ['branch','npwp','signatory','signatoryTitle'])if(v[k]!==undefined&&!string(v[k],200))return false;
 if(v.email!==undefined&&!email(v.email)||v.logo!==undefined&&!validLogo(v.logo))return false;
 for(const k of ['showLogo','showNpwp'])if(v[k]!==undefined&&typeof v[k]!=='boolean')return false;
 return true;
}
export function profileFromHeader(h?:DocumentHeader):CompanyProfile{
 const v=h&&validDocumentHeader(h)?h:{companyName:'Retail Workbench',address:'',contact:''};
 return {companyName:v.companyName,address:v.address,contact:v.contact,branch:v.branch??'',email:v.email??'',npwp:v.npwp??'',logo:v.logo??'',showLogo:v.showLogo??true,showNpwp:v.showNpwp??false,signatory:v.signatory??'',signatoryTitle:v.signatoryTitle??'Admin Purchasing',poPrefix:'PO',defaultNote:'Mohon kirim sesuai jadwal; sertakan faktur dan surat jalan.',adminName:'',warehouseOfficerName:''};
}
export function validCompanyProfile(v:unknown):v is CompanyProfile{
 const validNames=object(v)&&(v.adminName===undefined||string(v.adminName,120))&&(v.warehouseOfficerName===undefined||string(v.warehouseOfficerName,120));
 return validDocumentHeader(v)&&object(v)&&validNames&&!!v.companyName.trim()&&!!v.address.trim()&&['branch','email','npwp','logo','signatory','signatoryTitle'].every(k=>typeof v[k]==='string')&&typeof v.showLogo==='boolean'&&typeof v.showNpwp==='boolean'&&typeof v.poPrefix==='string'&&/^[A-Z0-9]{1,12}(?:-[A-Z0-9]{1,12})?$/.test(v.poPrefix)&&string(v.defaultNote,1000)&&Object.keys(v).every(k=>['companyName','address','contact','branch','email','npwp','logo','showLogo','showNpwp','signatory','signatoryTitle','poPrefix','defaultNote','adminName','warehouseOfficerName'].includes(k));
}
export function documentHeaderFromProfile(p:CompanyProfile):DocumentHeader{
 const {poPrefix:_,defaultNote:__,adminName:___,warehouseOfficerName:____,...header}=p;
 void _;void __;void ___;void ____;
 return {...header,logo:p.showLogo?p.logo:'',npwp:p.showNpwp?p.npwp:''};
}
export function companyBrand(h:DocumentHeader&{warehouseOfficerName?:string}){return {companyName:h.companyName||'Retail Workbench',branch:h.branch??'',logo:h.logo&&validLogo(h.logo)?h.logo:'',...(h.warehouseOfficerName?{warehouseOfficer:h.warehouseOfficerName}:{})};}
export function resolveCompanyProfile(state:{companyProfile?:CompanyProfile;orders:PurchaseOrder[]}){
 return state.companyProfile??profileFromHeader(state.orders.find(o=>o.documentHeader)?.documentHeader);
}
export function nextPOSequence(orders:Pick<PurchaseOrder,'poNumber'>[],year:string){
 let seq=0;
 for(const o of orders){const m=/-(\d{4})-(\d+)$/.exec(o.poNumber);if(m?.[1]===year){const n=Number(m[2]);if(Number.isSafeInteger(n))seq=Math.max(seq,n);}}
 if(!Number.isSafeInteger(seq+1))throw new Error('Nomor PO melebihi batas.');
 return seq+1;
}
export function formatPONumber(prefix:string,year:string,seq:number){return prefix+'-'+year+'-'+String(seq).padStart(4,'0');}
