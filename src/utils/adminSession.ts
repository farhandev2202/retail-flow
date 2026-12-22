import {createContext,useContext} from 'react';

export type AdminSession={logout:()=>Promise<void>;expire:(message?:string)=>void};
export const AdminSessionContext=createContext<AdminSession|null>(null);
export function useAdminSession(){return useContext(AdminSessionContext);}
