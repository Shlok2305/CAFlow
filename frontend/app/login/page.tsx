import {Suspense} from "react";
import AuthForm from "@/components/AuthForm";
type Props={searchParams:Promise<{registered?:string}>};
async function LoginForm({searchParams}:Props){return <AuthForm registered={(await searchParams).registered==="1"}/>;}
export default function Login(props:Props){return <Suspense fallback={<main className="account-page" role="status">Loading login…</main>}><LoginForm {...props}/></Suspense>;}
