"use client";
import {createContext,useCallback,useContext,useEffect,useRef,useState,type ReactNode} from "react";
import {isAxiosError} from "axios";
import api from "@/lib/api";

type User = {id:string; name:string; email:string; createdAt:string};
type State = {status:"loading"|"anonymous"|"unavailable"} | {status:"authenticated"; user:User};
type Credentials = {email:string; password:string};
type Auth = {state:State; verify:()=>Promise<void>; login:(input:Credentials)=>Promise<void>; register:(input:Credentials & {name:string})=>Promise<void>; logout:()=>Promise<void>};
const Context = createContext<Auth|null>(null);

export function AuthProvider({children}:{children:ReactNode}) {
  const [state,setState] = useState<State>({status:"loading"});
  const revision = useRef(0);
  const invalidate = useCallback(() => { revision.current++; }, []);
  const verify = useCallback(async () => {
    const request = ++revision.current;
    try {
      const {data} = await api.get<{data:User}>("/auth/me",{timeout:10000});
      if(request === revision.current) setState({status:"authenticated",user:data.data});
    } catch(error) {
      if(request === revision.current) setState({status:isAxiosError(error) && error.response?.status===401 ? "anonymous":"unavailable"});
      throw error;
    }
  },[]);
  useEffect(()=>{
    const refresh = () => {if(!document.hidden) void verify().catch(()=>{});};
    refresh();
    const timer=window.setInterval(refresh,60000);
    window.addEventListener("pageshow",refresh);
    window.addEventListener("caflow-session-check",refresh);
    document.addEventListener("visibilitychange",refresh);
    return ()=>{invalidate(); window.clearInterval(timer); window.removeEventListener("pageshow",refresh); window.removeEventListener("caflow-session-check",refresh); document.removeEventListener("visibilitychange",refresh);};
  },[invalidate,verify]);
  async function login(input:Credentials) {
    try {await api.post("/auth/login",input);}
    catch(error){
      if(isAxiosError(error) && error.response?.status===401){revision.current++; setState({status:"anonymous"});}
      throw error;
    }
    await verify();
  }
  async function register(input:Credentials & {name:string}) {await api.post("/auth/register",input);}
  async function logout() {await api.post("/auth/logout"); revision.current++; setState({status:"anonymous"});}
  return <Context.Provider value={{state,verify,login,register,logout}}>{children}</Context.Provider>;
}
export function useAuth() {
  const auth=useContext(Context);
  if(!auth) throw new Error("Missing authentication provider");
  return auth;
}
