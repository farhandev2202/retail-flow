import {
  Boxes,
  ChartNoAxesCombined,
  Info,
  ClipboardCheck,
  FileText,
  LayoutDashboard,
  Settings,
  Wallet,
  Store,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { CatalogStockView } from './components/CatalogStockView';
import { CreatePOModal } from './components/CreatePOModal';
import { DashboardView } from './components/DashboardView';
import { RetailAnalysisView } from './components/RetailAnalysisView';
import {MinMaxAnalysisView} from './components/MinMaxAnalysisView';
import type {SupplierStockParameters} from './utils/minMaxAnalysis';
import { FinanceView } from './components/FinanceView';
import {AdminRealization} from './components/RealizationView';
import {SupplierTermsView} from './components/SupplierTermsView';
import {setSupplierTerm,requireSupplierTerm,supplierTerm} from './utils/supplierTerms';
import { ReturnsView } from './components/ReturnsView';
import {jakartaDate} from './utils/dates';
import { catalogSuppliers } from './utils/retailSync';
import { readLiveCatalog,useLiveCatalog } from './utils/useLiveCatalog';
import { validateCurrentSelection,validateDraftMaster } from './utils/liveCatalog';
import { receiveReplacement } from './utils/supplierOperations';
import {reviseSentOrder,type OrderRevisionInput} from './utils/orderRevision';
import { PurchaseOrderList } from './components/PurchaseOrderList';
import { BackupSettings } from './components/BackupSettings';
import { UpdateSettings } from './components/UpdateSettings';
import {CompanyProfileSettings} from './components/CompanyProfileSettings';
import {resolveCompanyProfile,documentHeaderFromProfile,nextPOSequence,formatPONumber} from './utils/companyProfile';
import type { POItem, Product, PurchaseOrder, TabView, CompanyProfile, SupplierTerm } from './types/inventory';
import { groupSelectedOrderItems,overlappingOrders,openOrderIndex,indexedOpenQuantity,recommendedFromOpen } from './utils/workflow';
import {orderBaseQuantity} from './utils/units';
import { canCancelOrder, correctReceiptQuantity, canReceiveOrder, pendingRealizationCount } from './utils/operations';
import type { SelectedOrderItem } from './utils/workflow';
import { downloadWorkspace, useWorkspaceDatabase } from './utils/workspaceDatabase';
import {formatSyncedAt} from './utils/syncFreshness';
import {useAdminSession} from './utils/adminSession';


export function App() {
  const adminSession = useAdminSession();
  const [activeTab, setActiveTab] = useState<TabView>('dashboard');
  const [dashboardView,setDashboardView]=useState<'operations'|'retail'>('operations');
  const [backupName,setBackupName]=useState('');
  const [warehouseTab,setWarehouseTab]=useState<'realization'|'returns'>('realization');
  const [financePO,setFinancePO]=useState<string>();
  const [financeTab,setFinanceTab]=useState<'invoices'|'terms'>('invoices');
  const [supplierTerms,setSupplierTerms]=useState<SupplierTerm[]>([]);
  const [orders,setOrders]=useState<PurchaseOrder[]>([]);
  const [catalogVisit,setCatalogVisit]=useState(0);
  const live=useLiveCatalog(activeTab==='finance'&&financeTab==='terms'?'finance-terms':activeTab,catalogVisit);
  const products=live.products;
  const suppliers=catalogSuppliers(products,[]);
  const [companyProfile,setCompanyProfile]=useState<CompanyProfile>();
  const [stockParameters,setStockParameters]=useState<SupplierStockParameters[]>([]);
  const profile=resolveCompanyProfile({companyProfile,orders});
  const documentHeader=documentHeaderFromProfile(profile);
  const replaceWorkspace=useCallback((state:{orders:PurchaseOrder[];products:Product[];supplierTerms?:SupplierTerm[];companyProfile?:CompanyProfile;stockParameters?:SupplierStockParameters[]})=>{setOrders(state.orders);setSupplierTerms(state.supplierTerms??[]);setCompanyProfile(state.companyProfile);setStockParameters(state.stockParameters??[]);},[]);
  const workspace = useWorkspaceDatabase({orders,products:[],supplierTerms,companyProfile,stockParameters},replaceWorkspace,adminSession?.expire);

  const [isCreatePOOpen, setIsCreatePOOpen] = useState(false);
  const [editingDraftId, setEditingDraftId] = useState<string | null>(null);
  const [prefillProductId, setPrefillProductId] = useState<string | undefined>(undefined);
  const [selectedPOId, setSelectedPOId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const validating=useRef(false);
  const [validatingPO,setValidatingPO]=useState(false);
  const navigate=(tab:TabView)=>{if(tab!==activeTab){setCatalogVisit(n=>n+1);setActiveTab(tab);}};
  const confirmOverlap=(items:Pick<POItem,'productId'>[],excludeId?:string)=>{
    const conflicts=overlappingOrders(items,orders,excludeId);
    return !conflicts.length||window.confirm('Barang sudah tercantum di PO aktif: '+conflicts.map(o=>o.poNumber).join(', ')+'. Tetap pesan tambahan?');
  };
  const confirmStock=(items:POItem[],latest:Product[],excludeId?:string)=>{
    const map=new Map(latest.map(p=>[p.id,p]));
    const index=openOrderIndex(orders,excludeId);
    const above=items.filter(i=>{const p=map.get(i.productId);return p&&orderBaseQuantity(i)>recommendedFromOpen(p,indexedOpenQuantity(p,index));});
    return !above.length||window.confirm(above.length+' barang melebihi saran order berdasarkan stok dan PO aktif terbaru. Tetap lanjut?');
  };
  const checkPO=async(ids:string[],items?:POItem[],sending=false,excludeId?:string)=>{
    if(validating.current)return false;
    validating.current=true;setValidatingPO(true);
    try{const latest=await readLiveCatalog();validateCurrentSelection(products,latest.products,ids);if(items){validateDraftMaster(items,latest.products);if(sending&&!confirmStock(items,latest.products,excludeId))return false;}return true;}
    catch(e){setToast(e instanceof Error?e.message:'Validasi MySQL gagal.');return false;}
    finally{validating.current=false;setValidatingPO(false);}
  };

  useEffect(()=>{document.title=profile.companyName+' | Retail Workbench';},[profile.companyName]);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3500);
    return () => clearTimeout(t);
  }, [toast]);
  useEffect(() => {
    if (workspace.mode !== 'ready') return;
    const t = setTimeout(() => setToast(null), 0);
    return () => clearTimeout(t);
  }, [workspace.mode]);

  const waitingCount = orders.filter(canReceiveOrder).length;
  const pendingRealizations = pendingRealizationCount(orders);
  const previousPending = useRef(0);
  useEffect(()=>{
    if(pendingRealizations>previousPending.current){
      const t=setTimeout(()=>setToast(`${pendingRealizations} pengajuan realisasi menunggu keputusan Admin.`),0);
      previousPending.current=pendingRealizations;
      return ()=>clearTimeout(t);
    }
    previousPending.current=pendingRealizations;
  },[pendingRealizations]);

  const handleOpenCreatePO = (productId?: string) => {
    if(!live.ready){setToast('Katalog MySQL belum tersedia.');return;}
    if(workspace.mode!=='ready'){setToast('SQLite belum siap.');return;}
    setEditingDraftId(null);
    setPrefillProductId(productId);
    setIsCreatePOOpen(true);
  };

  const handleSaveTerm=(id:string,days:number):boolean=>{
    if(workspace.mode!=='ready'||!suppliers.some(s=>s.id===id)){setToast('Supplier atau SQLite belum siap.');return false;}
    try{setSupplierTerm(supplierTerms,id,days);setSupplierTerms(prev=>setSupplierTerm(prev,id,days));setToast('Termin supplier: menunggu penyimpanan SQLite.');return true;}
    catch(e){setToast(e instanceof Error?e.message:'Termin gagal disimpan.');return false;}
  };
  const handleSavePO = async (newPOData: Omit<PurchaseOrder, 'id' | 'poNumber' | 'createdAt'>) => {
    const editing = orders.find(o=>o.id===editingDraftId && o.status==='draft');
    if(workspace.mode!=='ready'){setToast('SQLite belum siap.');return;}
    if(!live.ready){setToast('Katalog MySQL belum tersedia.');return;}
    if (editingDraftId && !editing) {setToast('Draft sudah tidak tersedia.');return;}
    let paymentTermDays:number;
    try{paymentTermDays=editing?.supplierId===newPOData.supplierId&&editing.paymentTermDays!==undefined?editing.paymentTermDays:requireSupplierTerm(supplierTerms,newPOData.supplierId);}
    catch(e){setToast(e instanceof Error?e.message:'Termin wajib diatur.');return;}
    if(!confirmOverlap(newPOData.items,editing?.id))return;
    if(!await checkPO(newPOData.items.map(i=>i.productId),newPOData.items,newPOData.status==='sent',editing?.id))return;
    if (editing) {
      setOrders(prev=>prev.map(o=>o.id===editing.id ? {...o,...newPOData,paymentTermDays,documentHeader} : o));
      setEditingDraftId(null);setIsCreatePOOpen(false);setToast('Perubahan PO: menunggu penyimpanan SQLite.');return;
    }
    const year = jakartaDate().slice(0,4);
    const nextSeq = nextPOSequence(orders,year);
    const newPO: PurchaseOrder = {
      ...newPOData,
      paymentTermDays,
      documentHeader,
      id: 'po-' + Array.from(crypto.getRandomValues(new Uint32Array(3))).join('-'),
      poNumber: formatPONumber(profile.poPrefix,year,nextSeq),
      createdAt: new Date().toISOString(),
    };
    setOrders((prev) => [newPO, ...prev]);
    setIsCreatePOOpen(false);
    setPrefillProductId(undefined);
    setToast(
      newPO.status === 'sent'
        ? `${newPO.poNumber}: menunggu penyimpanan status terkirim.`
        : `${newPO.poNumber}: menunggu penyimpanan draft.`
    );
  };

  const handleSendDraftPO = async (poId: string) => {
    if(workspace.mode!=='ready'){setToast('SQLite belum siap.');return;}
    const po=orders.find(o=>o.id===poId&&o.status==='draft');if(!po)return;
    const days=po.paymentTermDays??supplierTerm(supplierTerms,po.supplierId);
    if(days===undefined){setEditingDraftId(poId);setPrefillProductId(undefined);setSelectedPOId(null);setIsCreatePOOpen(true);setToast('Atur termin sebelum menandai PO terkirim.');return;}
    if(validating.current||!confirmOverlap(po.items,poId))return;
    validating.current=true;setValidatingPO(true);
    try{
      const latest=await readLiveCatalog();validateDraftMaster(po.items,latest.products);
      if(!confirmStock(po.items,latest.products,poId))return;
      setOrders(prev=>prev.map(o=>o.id===poId&&o.status==='draft'?{...o,status:'sent',paymentTermDays:days,documentHeader}:o));
    }catch(e){setToast(e instanceof Error?e.message:'Validasi MySQL gagal.');return;}
    finally{validating.current=false;setValidatingPO(false);}
    setToast('Status PO: menunggu penyimpanan SQLite.');
  };

  const handleStartReceiving = (poId: string) => {
    const order=orders.find(o=>o.id===poId);
    if(!order||order.status!=='sent'){setToast('PO tidak tersedia untuk pengecekan kedatangan.');return;}
    setWarehouseTab('realization');
    navigate('warehouse');
  };

  const handleSelectPOFromDashboard = (poId: string) => {
    setSelectedPOId(poId);
    navigate('po');
  };

  const handleCancelPO = (id:string,reason:string) => {
    if(workspace.mode!=='ready'){setToast('SQLite belum siap.');return;}
    const po=orders.find(o=>o.id===id);
    if(!po||!canCancelOrder(po)||!reason.trim()){setToast('PO tidak dapat dibatalkan.');return;}
    setOrders(prev=>prev.map(o=>o.id===id?{...o,status:'cancelled',cancelledAt:new Date().toISOString(),cancelReason:reason.trim()}:o));
    setToast('Pembatalan PO: menunggu penyimpanan SQLite.');
  };
  const handleReviseSentOrder=(id:string,input:OrderRevisionInput):boolean=>{
    if(workspace.mode!=='ready'){setToast('SQLite belum siap.');return false;}
    try{const po=orders.find(o=>o.id===id);if(!po)throw new Error('PO tidak ditemukan.');const next=reviseSentOrder(po,input);setOrders(prev=>prev.map(o=>o.id===id?next:o));setToast('Koreksi PO: menunggu penyimpanan SQLite.');return true;}
    catch(e){setToast(e instanceof Error?e.message:'Koreksi gagal.');return false;}
  };
  const handleCorrectReceipt = (id:string,productId:string,qty:number,reason:string) => {
    const po=orders.find(o=>o.id===id);
    if(!po)return;
    try {
      if(workspace.mode!=='ready')throw new Error('SQLite belum siap.');
      const result=correctReceiptQuantity(po,productId,qty,reason);
      setOrders(prev=>prev.map(o=>o.id===id?result.order:o));
      setToast('Koreksi penerimaan: menunggu penyimpanan SQLite.');
    }catch(error){setToast(error instanceof Error?error.message:'Koreksi gagal.');}
  };

  const openFinance=(id:string)=>{setFinanceTab('invoices');setFinancePO(id);navigate('finance');setSelectedPOId(null);};
  const handleUpdateOrder=(po:PurchaseOrder)=>{
    if(workspace.mode!=='ready'){setToast('Tunggu SQLite siap.');return;}
    setOrders(prev=>prev.map(o=>o.id===po.id?po:o));setToast('Transaksi: menunggu penyimpanan SQLite.');
  };
  const handleReplacement=(id:string,returnId:string,ref:string)=>{
    if(workspace.mode!=='ready')return;
    try{
      const po=orders.find(o=>o.id===id);if(!po)throw new Error('PO tidak ditemukan.');
      const result=receiveReplacement(po,returnId,ref);
      setOrders(prev=>prev.map(o=>o.id===id?result.order:o));setToast('Retur pengganti: menunggu penyimpanan SQLite.');
    }catch(e){setToast(e instanceof Error?e.message:'Retur gagal.');}
  };
  const handleBulkDraft = async (selected: SelectedOrderItem[]): Promise<boolean> => {
    if(!live.ready){setToast('Katalog MySQL belum tersedia.');return false;}
    if(workspace.mode!=='ready'){setToast('Aktifkan SQLite sebelum membuat PO retail.');return false;}
    let groups: Map<string, POItem[]>;
    try { groups = groupSelectedOrderItems(products, selected); }
    catch (error) {setToast(error instanceof Error ? error.message : 'Pilihan tidak valid.'); return false;}
    if ([...groups.keys()].some(id => !suppliers.some(s => s.id === id))) {
      setToast('Supplier barang tidak ditemukan.'); return false;
    }
    try{for(const id of groups.keys())requireSupplierTerm(supplierTerms,id);}catch(e){setToast(e instanceof Error?e.message:'Termin wajib diatur.');return false;}
    const year = jakartaDate().slice(0,4);
    let seq = nextPOSequence(orders,year)-1;
    const drafts: PurchaseOrder[] = [];
    for (const [supplierId, items] of groups) {
      const supplier = suppliers.find(s => s.id === supplierId);
      if (!supplier) continue;
      const date = jakartaDate(supplier.leadTimeDays);
      drafts.push({ id: 'po-' + Array.from(crypto.getRandomValues(new Uint32Array(3))).join('-'), poNumber: formatPONumber(profile.poPrefix,year,++seq), supplierId, supplierName: supplier.name, paymentTermDays:requireSupplierTerm(supplierTerms,supplierId), status:'draft', createdAt:new Date().toISOString(), expectedDate:date, includeTax:false, documentHeader, notes:profile.defaultNote, items });
    }
    if (!drafts.length) {setToast('Tidak ada barang yang bisa dipesan.'); return false;}
    if(!confirmOverlap(drafts.flatMap(o=>o.items)))return false;
    if(!await checkPO(selected.map(i=>i.productId),drafts.flatMap(o=>o.items)))return false;
    setOrders(prev => [...drafts,...prev]); navigate('po'); setToast(`${drafts.length} draft PO: menunggu penyimpanan SQLite.`); return true;
  };

  const navItems: {
    id: TabView;
    label: string;
    icon: typeof LayoutDashboard;
    badge?: number;
    alert?: number;
  }[] = [
    { id: 'dashboard', label: 'Ringkasan', icon: LayoutDashboard },
    { id: 'catalog', label: 'Katalog Barang', icon: Boxes },
    { id: 'minmax', label: 'Analisis Stok', icon: ChartNoAxesCombined },
    { id: 'po', label: 'Purchase Order', icon: FileText },
    { id: 'warehouse', label: 'Penerimaan', icon: ClipboardCheck, badge: waitingCount, alert: pendingRealizations },
    { id: 'finance', label: 'Keuangan', icon: Wallet },
    { id: 'settings', label: 'Pengaturan', icon: Settings },
  ];

  return (
    <div className="min-h-screen bg-[#F4F6F8] text-[#202D35]">
      <a className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:bg-white focus:p-3" href="#main-content">Lewati ke konten</a>
      <header className="workspace-header border-b border-[#DCE2E7] bg-white">
        <div className="mx-auto flex max-w-[1800px] items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            {profile.logo?<img src={profile.logo} alt="" className="h-10 w-10 shrink-0 rounded-md border border-[#DCE2E7] object-contain"/>:<span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-[#216B57] text-white"><Store className="h-5 w-5" aria-hidden="true"/></span>}
            <div className="min-w-0"><p className="max-w-[55vw] break-words font-semibold">{profile.companyName}</p><p className="text-xs text-[#52616E]">{profile.branch||'Retail Workbench'}</p></div>
          </div>
          <span role="status" className={'workspace-state '+(workspace.mode==='ready'?'workspace-state-ready':'workspace-state-pending')}>{workspace.mode==='ready'?'SQLite lokal':workspace.mode==='saving'?'Menyimpan ke SQLite…':'SQLite belum siap'}</span>
          {workspace.mode==='ready'&&workspace.lastSyncedAt>0&&<span role="status" className={'text-xs '+(workspace.stale?'font-medium text-[#7C460C]':'text-[#52616E]')}>{workspace.stale?'Data mungkin tertinggal · ':'Sinkron '}{formatSyncedAt(workspace.lastSyncedAt)}</span>}
          {adminSession&&<button type="button" disabled={workspace.mode==='saving'||workspace.mode==='connecting'} title={workspace.mode==='saving'?'Tunggu penyimpanan SQLite selesai.':undefined} onClick={()=>void adminSession.logout()} className="min-h-10 rounded-md border border-[#BCC8D1] bg-white px-3 text-xs font-medium text-[#202D35] disabled:opacity-50">Keluar</button>}
        </div>
        <nav aria-label="Menu utama" className="workspace-nav mx-auto max-w-[1800px] px-3 sm:px-6">
          {navItems.map(({id,label,icon:Icon,badge,alert}) => <button key={id} type="button" disabled={workspace.mode==='connecting'||workspace.mode==='saving'||validatingPO} aria-current={activeTab===id?'page':undefined} onClick={()=>{navigate(id);if(id==='finance'){setFinancePO(undefined);setFinanceTab('invoices');}}} className={'workspace-nav-item '+(activeTab===id?'workspace-nav-active':'')}><Icon className="h-4 w-4" aria-hidden="true"/>{label}{!!badge&&<span className="text-xs tabular-nums">({badge})</span>}{!!alert&&<span aria-label={`${alert} menunggu keputusan Admin`} className="ml-0.5 inline-flex min-w-5 items-center justify-center rounded-full bg-amber-500 px-1.5 text-[11px] font-bold tabular-nums text-white">{alert}</span>}</button>)}
        </nav>
      </header>
      {pendingRealizations>0&&<div role="alert" className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-300 bg-amber-50 px-4 py-2.5 text-sm text-amber-950 sm:px-6"><span><strong>{pendingRealizations} pengajuan realisasi</strong> menunggu keputusan Admin.</span><button type="button" onClick={()=>{setWarehouseTab('realization');navigate('warehouse');}} className="min-h-9 rounded-md border border-amber-400 bg-white px-3 text-xs font-semibold text-amber-900">Buka Penerimaan</button></div>}
      {(workspace.mode==='error'||workspace.mode==='conflict')&&<div role="alert" className="mx-auto max-w-[1800px] border-b border-amber-300 bg-amber-50 px-6 py-3 text-sm text-amber-900">Penyimpanan SQLite terhenti. Unduh backup JSON sebelum memuat ulang. <button type="button" onClick={()=>navigate('settings')} className="font-semibold underline">Periksa pengaturan</button></div>}
          <main id="main-content" tabIndex={-1} inert={workspace.mode==='connecting'||validatingPO} className="mx-auto w-full min-w-0 max-w-[1800px] p-3 sm:p-6 lg:p-8">
            {activeTab === 'dashboard' && <div className="mb-4 flex flex-wrap gap-2"><button type="button" aria-pressed={dashboardView==='operations'} onClick={()=>setDashboardView('operations')} className={'workspace-subtab '+(dashboardView==='operations'?'bg-[#216B57] text-white':'border bg-white')}>Ringkasan operasional</button><button type="button" aria-pressed={dashboardView==='retail'} onClick={()=>setDashboardView('retail')} className={'workspace-subtab '+(dashboardView==='retail'?'bg-[#216B57] text-white':'border bg-white')}>Analisis retail</button></div>}
            {activeTab==='dashboard'&&dashboardView==='retail'&&<RetailAnalysisView/>}
            {activeTab==='dashboard'&&dashboardView==='operations'&&live.error&&<p role="alert" className="mb-4 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">Koneksi MySQL gagal. Ringkasan stok belum aktual.</p>}
            {activeTab === 'dashboard' && dashboardView==='operations' && (
              <DashboardView
                companyName={profile.companyName} branch={profile.branch}
                orders={orders}
                products={products}
                onNavigate={navigate}
                onOpenCreatePO={handleOpenCreatePO}
                onStartReceiving={handleStartReceiving}
                onSelectPO={handleSelectPOFromDashboard}
              />
            )}

            {activeTab === 'po' && (
              <PurchaseOrderList
                documentHeader={documentHeader}
                orders={orders}
                selectedPOId={selectedPOId}
                onSelectPO={setSelectedPOId}
                onOpenCreatePO={() => handleOpenCreatePO()}
                onSendDraftPO={handleSendDraftPO}
                onCancelPO={handleCancelPO}
                onCorrectReceipt={handleCorrectReceipt}
                onReviseSentOrder={handleReviseSentOrder}
                revisionEnabled={workspace.mode==='ready'}
                busy={validatingPO||workspace.mode==='saving'}
                onOpenFinance={openFinance}
                onEditDraft={(id)=>{if(!live.ready||workspace.mode!=='ready'){setToast('Database atau katalog belum siap.');return;}setEditingDraftId(id);setPrefillProductId(undefined);setSelectedPOId(null);setIsCreatePOOpen(true);}}
                onStartReceiving={handleStartReceiving}
              />
            )}

            {activeTab === 'warehouse' && <div className="mb-4 flex flex-wrap gap-2">{(['realization','returns'] as const).map(tab=><button key={tab} type="button" aria-pressed={warehouseTab===tab} onClick={()=>{setWarehouseTab(tab);if(tab==='realization'&&workspace.mode==='ready')void workspace.connect();}} className={'workspace-subtab '+(warehouseTab===tab?'bg-[#216B57] text-white':'border bg-white')}>{tab==='realization'?'Kedatangan & Realisasi':'Retur Supplier'}</button>)}</div>}
            {activeTab==='warehouse'&&warehouseTab==='realization'&&<AdminRealization orders={orders} products={products} enabled={workspace.mode==='ready'} defaultAdminName={(profile.adminName||profile.signatory||'').trim()} onRefresh={workspace.connect}/>}
            {activeTab==='warehouse'&&warehouseTab==='returns'&&<ReturnsView orders={orders} enabled={workspace.mode==='ready'} onUpdate={handleUpdateOrder} onReplace={handleReplacement}/>}

            {activeTab==='finance'&&<div className="mb-4 flex flex-wrap gap-2">{(['invoices','terms'] as const).map(tab=><button key={tab} type="button" aria-pressed={financeTab===tab} onClick={()=>{if(tab!==financeTab){setFinanceTab(tab);setCatalogVisit(n=>n+1);setFinancePO(undefined);}}} className={'workspace-subtab '+(financeTab===tab?'bg-[#216B57] text-white':'border bg-white')}>{tab==='invoices'?'Faktur & pembayaran':'Termin Supplier'}</button>)}</div>}
            {activeTab==='finance'&&financeTab==='invoices'&&<FinanceView key={financePO??'finance'} orders={orders} supplierTerms={supplierTerms} initialPOId={financePO} enabled={workspace.mode==='ready'} onUpdate={handleUpdateOrder}/>}
            {activeTab==='finance'&&financeTab==='terms'&&<SupplierTermsView suppliers={suppliers} terms={supplierTerms} enabled={workspace.mode==='ready'&&live.ready} loading={live.loading} error={live.error} onSave={handleSaveTerm}/>}
            {activeTab==='minmax'&&<MinMaxAnalysisView orders={orders} parameters={stockParameters} enabled={workspace.mode==='ready'} onSave={p=>{if(workspace.mode==='ready')setStockParameters(old=>[...old.filter(x=>x.supplierCode!==p.supplierCode),p]);}}/>}
            {activeTab === 'catalog' && (
              <CatalogStockView products={products} suppliers={suppliers} orders={orders} supplierTerms={supplierTerms} onSaveTerm={handleSaveTerm}
                onMinMaxSaved={live.applyStockLimits} onBulkDraft={handleBulkDraft} ready={live.ready&&workspace.mode==='ready'}
                loading={live.loading} error={live.error}/>
            )}
            {activeTab === 'settings' && <section className="settings-page space-y-4">
              <header><h1 className="text-2xl font-semibold tracking-tight">Pengaturan</h1><p className="mt-1 text-sm text-[#52616E]">Kelola koneksi data, cadangan, dan identitas dokumen pembelian.</p></header>
              <section aria-labelledby="settings-storage" className="settings-surface">
                <div className="settings-heading">
                  <div><h2 id="settings-storage" className="font-semibold">Penyimpanan data</h2><p role="status" className="mt-1 text-sm text-[#52616E]">{workspace.message}</p></div>
                  <span className={'settings-status '+(workspace.mode==='ready'?'settings-status-ready':'')}>{workspace.mode==='ready'?'Terhubung':workspace.mode==='saving'?'Menyimpan':workspace.mode==='connecting'?'Memuat':'Periksa koneksi'}</span>
                </div>
                <dl className="settings-storage-grid"><div><dt>SQLite</dt><dd>Transaksi PO, penerimaan, keuangan, dan histori edit Min/Max</dd></div><div><dt>MySQL</dt><dd>Master barang baca saja; Min/Max edit terbatas</dd></div></dl>
                <details className="settings-details">
                  <summary>Koneksi dan muat ulang database</summary>
                  <p className="mt-2 text-xs text-[#52616E]">Akses administrasi database hanya dari PC server. Terminal gudang menggunakan API terpisah.</p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button type="button" disabled={['ready','saving','connecting'].includes(workspace.mode)} onClick={()=>void workspace.connect()} className="settings-button settings-primary">Hubungkan SQLite</button>
                    <button type="button" disabled={['saving','connecting'].includes(workspace.mode)} onClick={()=>void workspace.load()} className="settings-button">Muat SQLite</button>
                  </div>
                </details>
              </section>
              <UpdateSettings />
              <BackupSettings manualActions={<div className="flex flex-wrap gap-2">
                <button type="button" disabled={workspace.mode!=='ready'} onClick={()=>void workspace.backup()} className="settings-button settings-primary">Backup SQLite</button>
                <button type="button" onClick={()=>downloadWorkspace({orders,products:[],supplierTerms,companyProfile,stockParameters})} className="settings-button">Unduh backup JSON</button>
              </div>}>
                {workspace.mode==='ready'&&<details className="settings-details">
                  <summary>Pemulihan backup</summary>
                  <p className="mt-2 text-xs text-[#52616E]">Pulihkan database dari cadangan lokal. Sistem memeriksa integritas file dan membuat backup keselamatan sebelum mengganti data.</p>
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <button type="button" onClick={()=>void workspace.listBackups()} className="settings-button">Tampilkan backup</button>
                    <select aria-label="Pilih backup" value={backupName} onChange={e=>setBackupName(e.target.value)} className="settings-select"><option value="">Pilih backup</option>{workspace.backupNames.map(n=><option key={n}>{n}</option>)}</select>
                    <button type="button" disabled={!backupName} onClick={()=>void workspace.restore(backupName)} className="settings-button settings-warning">Pulihkan backup</button>
                  </div>
                </details>}
              </BackupSettings>
              <CompanyProfileSettings key={JSON.stringify(profile)} profile={profile} configured={!!companyProfile} enabled={workspace.mode==='ready'} onSave={setCompanyProfile}/>
            </section>}

          </main>
      <footer className="mx-auto max-w-[1800px] px-4 pb-5 text-center text-xs text-[#52616E]">© 2026 FarhanDev. Seluruh hak dilindungi.</footer>
      {/* Create PO Modal */}
      {isCreatePOOpen && (
        <div inert={validatingPO}><CreatePOModal
          suppliers={suppliers}
          supplierTerms={supplierTerms} onSaveTerm={handleSaveTerm} termEnabled={workspace.mode==='ready'&&live.ready} busy={validatingPO}
          products={products}
          orders={orders}
          defaultNote={profile.defaultNote}
          initialDraft={orders.find(o=>o.id===editingDraftId && o.status==='draft')}
          prefillProductId={prefillProductId}
          onClose={() => {
            setIsCreatePOOpen(false);
            setEditingDraftId(null);
            setPrefillProductId(undefined);
          }}
          onSavePO={handleSavePO}
        /></div>
      )}

      {validatingPO&&<div role="status" className="fixed bottom-6 right-4 z-50 rounded-md bg-[#202D35] px-4 py-3 text-sm text-white">Memeriksa data PO...</div>}
      {/* Toast Notification */}
      {toast && (
        <div role="status" className="workspace-toast fixed bottom-4 right-3 z-50 flex max-w-[calc(100%-1.5rem)] items-start gap-2.5 rounded-md border border-[#BFE3D4] bg-[#202D35] px-4 py-3 text-sm text-white shadow-lg lg:bottom-6 lg:right-6">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#BFE3D4]" aria-hidden="true"/>
          <span className="min-w-0 flex-1 break-words">{toast}</span><button type="button" aria-label="Tutup pemberitahuan" onClick={()=>setToast(null)} className="min-h-8 shrink-0 px-2 underline">Tutup</button>
        </div>
      )}
    </div>
  );
}

export default App;
