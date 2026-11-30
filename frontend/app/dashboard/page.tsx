"use client";
import {useEffect,useState} from "react";
import {useRouter} from "next/navigation";
import Brand from "@/components/Brand";
import {useAuth} from "@/components/AuthProvider";

export default function Dashboard(){
  const {state,verify,logout}=useAuth();
  const router=useRouter();
  const [checking,setChecking]=useState(true);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  useEffect(()=>{
    let active=true;
    void verify().catch(()=>{}).finally(()=>{if(active)setChecking(false);});
    return ()=>{active=false;};
  },[verify]);
  useEffect(()=>{if(!checking && state.status==="anonymous")router.replace("/login");},[checking,state.status,router]);
  async function signOut(){
    setBusy(true);setError("");
    try{await logout();router.replace("/login");}
    catch{setBusy(false);setError("Logout could not be confirmed. Please try again.");}
  }
  if(checking || state.status==="loading" || state.status==="anonymous")return <main className="account-page"><Brand/><p role="status">Checking your session…</p></main>;
  if(state.status==="unavailable")return <main className="account-page"><Brand/><section className="account-card"><h1>Connection interrupted</h1><p className="intro" role="alert">We couldn’t verify your session. Check your connection and try again.</p><button className="primary" onClick={()=>{setChecking(true);void verify().catch(()=>{}).finally(()=>setChecking(false));}}>Try again</button></section></main>;
  if(state.status!=="authenticated")return null;
  return <main className="site-shell"><header className="topbar"><Brand/><button className="secondary" onClick={signOut} disabled={busy}>{busy?"Logging out…":"Log out"}</button></header>
    <section className="workspace"><p className="eyebrow">Dashboard</p><h1>Welcome, {state.user.name}</h1>{error && <p className="notice error" role="alert">{error}</p>}
    <div className="workspace-card"><h2>Business onboarding</h2><p>Business setup is coming soon. This is where you’ll add your retail or clothing business.</p></div></section></main>;
}
