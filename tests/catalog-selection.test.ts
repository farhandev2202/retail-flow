import {test} from 'node:test';
import assert from 'node:assert/strict';
import {CATALOG_SELECTION_KEY,clearCatalogSelection,parseCatalogSelection,readCatalogSelection,saveCatalogSelection} from '../src/utils/catalogSelection.ts';

function fakeStorage(initial:string|null=null){
 const data=new Map<string,string>();
 if(initial!==null)data.set(CATALOG_SELECTION_KEY,initial);
 return {getItem:(key:string)=>data.get(key)??null,setItem:(key:string,value:string)=>{data.set(key,value);},removeItem:(key:string)=>{data.delete(key);}};
}

test('catalog selection parser keeps valid entries and ignores corrupted values',()=>{
 assert.deepEqual(parseCatalogSelection(null),{selected:[],quantities:{},chosenSuppliers:{},chosenUnits:{}});
 assert.deepEqual(parseCatalogSelection({selected:['a','a',1,''],quantities:{a:'2',b:3},chosenSuppliers:{a:'s'},chosenUnits:null}),{selected:['a'],quantities:{a:'2'},chosenSuppliers:{a:'s'},chosenUnits:{}});
 assert.deepEqual(readCatalogSelection(fakeStorage('{bad json')),{selected:[],quantities:{},chosenSuppliers:{},chosenUnits:{}});
});

test('catalog selection survives save and reload, drops unselected maps, and clears on draft/reset',()=>{
 const storage=fakeStorage();
 const selection={selected:['p1','p2'],quantities:{p1:'3',p2:'1',p3:'9'},chosenSuppliers:{p1:'s1',p2:'s2'},chosenUnits:{p1:'BOX',p2:'PCS',p3:'PCS'}};
 saveCatalogSelection(selection,storage);
 assert.deepEqual(readCatalogSelection(storage),{selected:['p1','p2'],quantities:{p1:'3',p2:'1'},chosenSuppliers:{p1:'s1',p2:'s2'},chosenUnits:{p1:'BOX',p2:'PCS'}});
 clearCatalogSelection(storage);
 assert.equal(storage.getItem(CATALOG_SELECTION_KEY),null);
 saveCatalogSelection({selected:[],quantities:{p1:'3'},chosenSuppliers:{},chosenUnits:{}},storage);
 assert.equal(storage.getItem(CATALOG_SELECTION_KEY),null);
});
