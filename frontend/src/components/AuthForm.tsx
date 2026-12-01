"use client";
import {useState,type FormEvent} from "react";
import Link from "next/link";
import {useRouter} from "next/navigation";
import {isAxiosError} from "axios";
import {useAuth} from "./AuthProvider";
import Brand from "./Brand";

export default function AuthForm({registering=false,registered=false}:{registering?:boolean;registered?:boolean}){
  const [visible,setVisible]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const auth=useAuth();
  const router=useRouter();
  async function submit(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    if(busy)return;
    const form=new FormData(event.currentTarget);
    const name=String(form.get("name")??"").trim();
    const email=String(form.get("email")??"").trim();
    const password=String(form.get("password")??"");
    if(registering && name.length<2)return setError("Enter a full name of at least two characters.");
    if(new TextEncoder().encode(password).length>72)return setError("Password exceeds 72 UTF-8 bytes.");
    if(registering && (password.length<8 || !/[a-z]/.test(password) || !/[A-Z]/.test(password) || !/[0-9]/.test(password)))return setError("Use at least 8 characters with uppercase and lowercase letters and a number.");
    if(registering && password!==form.get("confirm"))return setError("The passwords do not match.");
    setBusy(true);
    setError("");
    try{
      if(registering){await auth.register({name,email,password});router.replace(`/verification-required?email=${encodeURIComponent(email)}`);}
      else{await auth.login({email,password});router.replace(sessionStorage.getItem("caflow-pending-invitation") ? "/accept-invitation" : "/dashboard");}
    }catch(failure){
      const status=isAxiosError(failure)?failure.response?.status:undefined;
      if(status===429)setError("Too many attempts. Please try again later.");
      else if(status===409 && registering)setError("This email is already registered. Log in to continue.");
      else if(status===401)setError("Invalid email or password.");
      else if(status===403 && !registering){router.replace(`/verification-required?email=${encodeURIComponent(email)}`);return;}
      else if(status===400)setError("Check your details and try again.");
      else setError("We couldn’t reach your workspace. Please try again.");
      setBusy(false);
    }
  }
  return <main className="account-page"><Brand/><section className="account-card">
    <h1>{registering?"Create your account":"Welcome back"}</h1>
    <p className="intro">{registering?"Set up your CAFlow workspace.":"Log in to your CAFlow workspace."}</p>
    {registered && <p className="notice success" role="status">Check your email to verify your account before logging in.</p>}
    <form onSubmit={submit} aria-busy={busy}>
      {registering && <label>Full name<input name="name" autoComplete="name" required minLength={2} maxLength={100}/></label>}
      <label>Email<input name="email" type="email" autoComplete="email" required maxLength={255}/></label>
      <div><label htmlFor="password">Password</label><div className="password-wrap">
        <input id="password" name="password" type={visible?"text":"password"} required autoComplete={registering?"new-password":"current-password"} aria-describedby={registering?"password-help":undefined}/>
        <button type="button" className="visibility" aria-label={visible?"Hide password":"Show password"} aria-pressed={visible} onClick={()=>setVisible(!visible)}>{visible?"Hide":"Show"}</button>
      </div>{registering && <p id="password-help" className="hint">Use 8 or more characters with uppercase, lowercase and a number. Maximum 72 UTF-8 bytes.</p>}</div>
      {registering && <label>Confirm password<input name="confirm" type={visible?"text":"password"} required autoComplete="new-password"/></label>}
      {error && <p className="notice error" role="alert">{error}</p>}
      <button className="primary" disabled={busy}>{busy?(registering?"Creating account…":"Logging in…"):(registering?"Create account":"Log in")}</button>
    </form>
    <p className="account-switch">{registering?"Already have an account? ":"New to CAFlow? "}<Link href={registering?"/login":"/register"}>{registering?"Log in":"Create an account"}</Link></p>
    {!registering && <p className="account-switch"><Link href="/forgot-password">Forgot password?</Link></p>}
  </section></main>;
}
