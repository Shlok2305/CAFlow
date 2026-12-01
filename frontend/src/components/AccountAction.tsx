"use client";
import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import api from "@/lib/api";
import Brand from "./Brand";

type Mode = "required" | "verify" | "forgot" | "reset";
export default function AccountAction({ mode }: { mode: Mode }) {
  const [token, setToken] = useState("");
  const [initialEmail, setInitialEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const router = useRouter();
  useEffect(() => {
    if (mode === "required") queueMicrotask(() => setInitialEmail(new URLSearchParams(window.location.search).get("email") ?? ""));
    if (mode === "verify" || mode === "reset") {
      const value = new URLSearchParams(window.location.hash.slice(1)).get("token") ?? "";
      queueMicrotask(() => setToken(value));
      window.history.replaceState(null, "", window.location.pathname);
    }
  }, [mode]);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true); setError(""); setMessage("");
    const data = new FormData(event.currentTarget);
    const email = String(data.get("email") ?? "");
    const password = String(data.get("password") ?? "");
    if (mode === "reset" && (password !== data.get("confirm") || new TextEncoder().encode(password).length > 72)) {
      setError("Passwords must match and stay within 72 UTF-8 bytes."); setBusy(false); return;
    }
    try {
      if (mode === "verify") await api.post("/auth/verify-email", { token });
      if (mode === "reset") await api.post("/auth/reset-password", { token, password });
      if (mode === "forgot") await api.post("/auth/forgot-password", { email });
      if (mode === "required") await api.post("/auth/resend-verification", { email });
      if (mode === "verify" || mode === "reset") { router.replace("/login"); return; }
      setMessage("If the account is eligible, an email has been sent. Check your inbox.");
    } catch { setError("The request could not be completed. Check the link or try again later."); }
    finally { setBusy(false); }
  }
  const title = { required: "Verify your email", verify: "Email verification", forgot: "Reset your password", reset: "Choose a new password" }[mode];
  return <main className="account-page"><Brand/><section className="account-card">
    <h1>{title}</h1>
    <p className="intro">{mode === "required" ? "Check your email for a verification link. You can request another below." : mode === "forgot" ? "Enter your email address to receive a password reset link." : "Use the secure link from your email."}</p>
    {(mode === "verify" || mode === "reset") && !token ? <p className="notice error">This link is missing its token.</p> :
      <form onSubmit={submit} aria-busy={busy} aria-describedby={error ? "account-action-error" : undefined}>
        {(mode === "required" || mode === "forgot") && <label>Email<input name="email" type="email" autoComplete="email" required maxLength={255} value={mode === "required" ? initialEmail : undefined} onChange={mode === "required" ? e => setInitialEmail(e.target.value) : undefined}/></label>}
        {mode === "reset" && <><label>New password<input name="password" type="password" autoComplete="new-password" required minLength={8}/></label><label>Confirm password<input name="confirm" type="password" autoComplete="new-password" required/></label><p className="hint">Use uppercase and lowercase letters and a number.</p></>}
        {message && <p className="notice success" role="status">{message}</p>}
        {error && <p id="account-action-error" className="notice error" role="alert">{error}</p>}
        <button className="primary" disabled={busy}>{busy ? "Working…" : mode === "required" ? "Resend verification" : mode === "forgot" ? "Send reset link" : mode === "verify" ? "Verify email" : "Reset password"}</button>
      </form>}
    <p className="account-switch"><Link href="/login">Back to login</Link></p>
  </section></main>;
}
