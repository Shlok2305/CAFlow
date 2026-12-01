"use client";
import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import api from "@/lib/api";
import { useAuth } from "./AuthProvider";

export default function AccountSecurity() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const { verify } = useAuth();
  const router = useRouter();
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const currentPassword = String(form.get("currentPassword") ?? "");
    const password = String(form.get("password") ?? "");
    if (password !== form.get("confirm")) { setError("New passwords do not match."); return; }
    setBusy(true); setError("");
    try {
      await api.post("/auth/change-password", { currentPassword, password });
      await verify().catch(() => {});
      router.replace("/login");
    } catch { setError("Password change failed. Check your current and new passwords."); }
    finally { setBusy(false); }
  }
  return <section className="business-card"><h2>Account security</h2><p>Changing your password signs out all sessions.</p>
    <form onSubmit={submit} aria-busy={busy}>
      <label>Current password<input name="currentPassword" type="password" autoComplete="current-password" required/></label>
      <label>New password<input name="password" type="password" autoComplete="new-password" minLength={8} required/></label>
      <label>Confirm new password<input name="confirm" type="password" autoComplete="new-password" required/></label>
      <p className="hint">Use uppercase and lowercase letters and a number. Maximum 72 UTF-8 bytes.</p>
      {error && <p className="notice error" role="alert">{error}</p>}
      <button className="primary" disabled={busy}>{busy ? "Saving…" : "Change password"}</button>
    </form>
  </section>;
}
