"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import Brand from "@/components/Brand";
import { useAuth } from "@/components/AuthProvider";
import api from "@/lib/api";

export default function AcceptInvitation() {
  const { state } = useAuth();
  const router = useRouter();
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    const linkToken = new URLSearchParams(window.location.hash.slice(1)).get("token");
    if (linkToken) sessionStorage.setItem("caflow-pending-invitation", linkToken);
    const saved = linkToken ?? sessionStorage.getItem("caflow-pending-invitation") ?? "";
    window.history.replaceState(null, "", window.location.pathname);
    queueMicrotask(() => setToken(saved));
  }, []);
  async function accept() {
    setBusy(true); setError("");
    try {
      await api.post("/invitations/accept", { token });
      sessionStorage.removeItem("caflow-pending-invitation");
      router.replace("/dashboard");
    } catch { setError("Invitation could not be accepted. It may have expired or belongs to another email address."); }
    finally { setBusy(false); }
  }
  return <main className="account-page"><Brand/><section className="account-card"><h1>Join a business</h1>
    {!token ? <p className="notice error">This invitation link is missing or expired.</p> : state.status === "loading" ? <p role="status">Checking your account…</p>
      : state.status !== "authenticated" ? <><p>Sign in with the invited email address and verify it first. New to CAFlow? Create an account using that address.</p>
        <p><Link href="/login">Log in</Link> · <Link href="/register">Create account</Link></p></>
      : <><p>Signed in as {state.user.email}. Accept to join the invited business.</p>
        {error && <p className="notice error" role="alert">{error}</p>}
        <button className="primary" disabled={busy} onClick={() => void accept()}>{busy ? "Joining…" : "Accept invitation"}</button></>}
  </section></main>;
}
