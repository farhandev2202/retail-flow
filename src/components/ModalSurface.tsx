import {useEffect,useRef,type ReactNode} from 'react';

export function ModalSurface({labelledBy,onClose,children,drawer=false,busy=false,wide=false}:{labelledBy:string;onClose:()=>void;children:ReactNode;drawer?:boolean;busy?:boolean;wide?:boolean}){
 const ref=useRef<HTMLDialogElement>(null);
 useEffect(()=>{
  const dialog=ref.current;
  if(!dialog)return;
  const trigger=document.activeElement;
  dialog.showModal();
  return ()=>{if(dialog.open)dialog.close();if(trigger instanceof HTMLElement&&trigger.isConnected&&!dialog.contains(trigger))trigger.focus({preventScroll:true});};
 },[]);
 return <dialog ref={ref} aria-labelledby={labelledBy} aria-busy={busy} onCancel={e=>{e.preventDefault();if(e.target!==e.currentTarget)return;e.stopPropagation();if(!busy)onClose();}} className={drawer?'workspace-drawer':wide?'workspace-dialog workspace-dialog-wide':'workspace-dialog'}>
  {busy&&<p role="status" className="border-b border-[#DCE2E7] bg-[#E3EFEA] px-4 py-2 text-sm text-[#202D35]">Memeriksa atau menyimpan data...</p>}
  <div inert={busy} className="flex min-h-0 max-h-full flex-col overflow-hidden">{children}</div>
 </dialog>;
}
