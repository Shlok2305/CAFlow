"use client";
import Select from "@/components/ui/Select";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import api from "@/lib/api";
import { useAuth } from "@/components/AuthProvider";
import { roleLabels, type BusinessRole } from "./BusinessProvider";
import { Badge, ConfirmDialog } from "@/components/ui";

type Member = { id: string; role: BusinessRole; createdAt: string; user: { id: string; name: string; email: string } };
type Invitation = { id: string; email: string; role: BusinessRole; createdAt: string; expiresAt: string };
export default function TeamManagement({ id, role }: { id: string; role: BusinessRole }) {
  const { state } = useAuth();
  const [members, setMembers] = useState<Member[]>([]);
  const [invitations, setInvitations] = useState<Invitation[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [confirmation, setConfirmation] = useState<{ title: string; action: () => Promise<unknown>; success: string }>();
  const base = `/businesses/${id}/team`;
  const reload = useCallback(async () => {
    const [people, pending] = await Promise.all([
      api.get<{ data: Member[] }>(`${base}/members`), api.get<{ data: Invitation[] }>(`${base}/invitations`),
    ]);
    setMembers(people.data.data); setInvitations(pending.data.data);
  }, [base]);
  useEffect(() => {
    let active = true;
    void Promise.all([api.get<{ data: Member[] }>(`${base}/members`), api.get<{ data: Invitation[] }>(`${base}/invitations`)])
      .then(([people, pending]) => { if (active) { setMembers(people.data.data); setInvitations(pending.data.data); setLoading(false); } })
      .catch(() => { if (active) { setError("Team details could not be loaded."); setLoading(false); } });
    return () => { active = false; };
  }, [base]);
  const manageable = (target: BusinessRole) => target !== "OWNER" && (role === "OWNER" || target === "EMPLOYEE" || target === "ACCOUNTANT");
  async function run(work: () => Promise<unknown>, success: string) {
    setBusy(true); setError(""); setMessage("");
    try { await work(); await reload(); setMessage(success); return true; }
    catch { setError("Team update failed. Refresh and check your permissions."); await reload().catch(() => {}); return false; }
    finally { setBusy(false); }
  }
  function invite(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    void run(() => api.post(`${base}/invitations`, { email: String(data.get("email") ?? ""), role: String(data.get("role") ?? "") }), "Invitation sent.")
      .then(success => { if (success) form.reset(); });
  }
  return <section className="business-card catalogue-panel"><h2>Team management</h2>
    <p>Invite colleagues and manage their access to this business.</p>
    {error && <p className="notice error" role="alert">{error}</p>}{message && <p className="notice success" role="status">{message}</p>}
    {loading ? <p role="status">Loading team…</p> : <>
      <h3>Members</h3>
      {members.length ? <div className="catalogue-scroll" tabIndex={0} role="region" aria-label="Scrollable data table"><table className="catalogue-table"><thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Actions</th></tr></thead><tbody>
        {members.map(member => <tr key={member.id}><td>{member.user.name}</td><td>{member.user.email}</td><td><Badge tone={member.role === "OWNER" ? "success" : "neutral"}>{roleLabels[member.role]}</Badge></td><td>
          {manageable(member.role) && member.user.id !== (state.status === "authenticated" ? state.user.id : "") ? <>
            <Select aria-label={`Role for ${member.user.name}`} value={member.role} disabled={busy} onChange={event => {
              const nextRole = event.target.value as BusinessRole;
              setConfirmation({ title: `Change ${member.user.name} to ${roleLabels[nextRole]}?`, action: () => api.patch(`${base}/members/${member.id}`, { role: nextRole }), success: "Role updated." });
            }}><option value="EMPLOYEE">Employee</option><option value="ACCOUNTANT">Accountant</option>{role === "OWNER" && <option value="ADMIN">Admin</option>}</Select>
            <button type="button" className="secondary" disabled={busy} onClick={() => setConfirmation({ title: `Remove ${member.user.name} from this business?`, action: () => api.delete(`${base}/members/${member.id}`), success: "Member removed." })}>Remove</button>
          </> : "—"}
        </td></tr>)}
      </tbody></table></div> : <p>No members yet.</p>}
      <h3>Invite a member</h3>
      <form onSubmit={invite} aria-busy={busy}><label>Email<input name="email" type="email" required maxLength={255}/></label>
        <label>Role<Select name="role" defaultValue="EMPLOYEE"><option value="EMPLOYEE">Employee</option><option value="ACCOUNTANT">Accountant</option>{role === "OWNER" && <option value="ADMIN">Admin</option>}</Select></label>
        <button className="primary" disabled={busy}>Send invitation</button></form>
      <h3>Pending invitations</h3>
      {invitations.length ? <div className="catalogue-scroll" tabIndex={0} role="region" aria-label="Scrollable data table"><table className="catalogue-table"><thead><tr><th>Email</th><th>Role</th><th>Expires</th><th>Actions</th></tr></thead><tbody>
        {invitations.map(item => <tr key={item.id}><td>{item.email}</td><td><Badge tone="warning">{roleLabels[item.role]}</Badge></td><td>{new Date(item.expiresAt).toLocaleDateString("en-IN")}{new Date(item.expiresAt) <= new Date() ? " (expired)" : ""}</td><td>
          {manageable(item.role) ? <><button type="button" className="secondary" disabled={busy} onClick={() => void run(() => api.post(`${base}/invitations/${item.id}/resend`), "Invitation resent.")}>Resend</button>
            <button type="button" className="secondary" disabled={busy} onClick={() => setConfirmation({ title: `Revoke the invitation for ${item.email}?`, action: () => api.delete(`${base}/invitations/${item.id}`), success: "Invitation revoked." })}>Revoke</button></> : "—"}
        </td></tr>)}
      </tbody></table></div> : <p>No pending invitations.</p>}
    </>}
    <ConfirmDialog open={!!confirmation} title="Confirm team change" description={confirmation?.title ?? ""} confirmLabel="Confirm change" busy={busy}
      close={() => setConfirmation(undefined)} confirm={() => {
        if (!confirmation) return;
        void run(confirmation.action, confirmation.success).finally(() => setConfirmation(undefined));
      }} />
  </section>;
}
