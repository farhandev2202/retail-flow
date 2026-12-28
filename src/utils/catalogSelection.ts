export const CATALOG_SELECTION_KEY='retail-flow.catalog-selection.v1';
export type CatalogSelection={selected:string[];quantities:Record<string,string>;chosenSuppliers:Record<string,string>;chosenUnits:Record<string,string>};

const emptySelection=():CatalogSelection=>({selected:[],quantities:{},chosenSuppliers:{},chosenUnits:{}});
const stringMap=(value:unknown):Record<string,string>=>{
 if(!value||typeof value!=='object'||Array.isArray(value))return {};
 const entries=Object.entries(value).filter((entry):entry is [string,string]=>typeof entry[1]==='string');
 return Object.fromEntries(entries);
};

export function parseCatalogSelection(value:unknown):CatalogSelection{
 if(!value||typeof value!=='object'||Array.isArray(value))return emptySelection();
 const v=value as Record<string,unknown>;
 const selected=Array.isArray(v.selected)?[...new Set(v.selected.filter((id):id is string=>typeof id==='string'&&!!id))]:[];
 return {selected,quantities:stringMap(v.quantities),chosenSuppliers:stringMap(v.chosenSuppliers),chosenUnits:stringMap(v.chosenUnits)};
}

type SelectionStorage=Pick<Storage,'getItem'|'setItem'|'removeItem'>;

function browserStorage():SelectionStorage|null{
 try{return typeof localStorage==='undefined'?null:localStorage;}catch{return null;}
}

export function readCatalogSelection(storage:SelectionStorage|null=browserStorage()):CatalogSelection{
 if(!storage)return emptySelection();
 try{return parseCatalogSelection(JSON.parse(storage.getItem(CATALOG_SELECTION_KEY)??'null'));}catch{return emptySelection();}
}

export function saveCatalogSelection(selection:CatalogSelection,storage:SelectionStorage|null=browserStorage()):void{
 if(!storage)return;
 try{
  if(!selection.selected.length){storage.removeItem(CATALOG_SELECTION_KEY);return;}
  const ids=new Set(selection.selected),pick=(map:Record<string,string>)=>Object.fromEntries(Object.entries(map).filter(([id])=>ids.has(id)));
  storage.setItem(CATALOG_SELECTION_KEY,JSON.stringify({selected:selection.selected,quantities:pick(selection.quantities),chosenSuppliers:pick(selection.chosenSuppliers),chosenUnits:pick(selection.chosenUnits)}));
 }catch{/* storage penuh atau diblokir: pilihan tetap berjalan di memori */}
}

export function clearCatalogSelection(storage:SelectionStorage|null=browserStorage()):void{
 try{storage?.removeItem(CATALOG_SELECTION_KEY);}catch{/* abaikan */}
}
