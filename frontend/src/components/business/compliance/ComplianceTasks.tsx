"use client";
import Select from "@/components/ui/Select";

import { useState, type FormEvent } from "react";
import api from "@/lib/api";
import { Badge, ConfirmDialog } from "@/components/ui";
import { base, requestError, ResourceNotice, useResource } from "../catalogue/client";
import { documentDate } from "../transactions/document";
import type { BusinessSummary } from "../BusinessProvider";

type Task = {
  id: string; title: string; description: string; taxPeriod: string; dueDate: string;
  sourceUrl: string | null; ruleEffectiveDate: string | null; verifiedOn: string | null;
  notes: string | null; status: "PENDING" | "COMPLETED" | "OVERDUE"; kind: "REVIEW" | "REMINDER";
};
const statuses = { PENDING: "Pending", COMPLETED: "Completed", OVERDUE: "Overdue" };

export function ComplianceTasks({ business }: { business: BusinessSummary }) {
  const url = `${base(business.id)}/compliance/tasks`;
  const resource = useResource<Task[]>(url);
  const [editing, setEditing] = useState<Task | "new">();
  const [remove, setRemove] = useState<Task>();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const task = editing === "new" ? undefined : editing;
  const onlyReview = business.role === "ACCOUNTANT";

  async function change(action: () => Promise<unknown>) {
    setPending(true); setError("");
    try {
      await action();
      setEditing(undefined); setRemove(undefined); resource.reload();
    } catch (failure) { setError(requestError(failure)); }
    finally { setPending(false); }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const field = (key: string) => String(fields.get(key) ?? "").trim();
    const data = {
      title: field("title"), description: field("description"), taxPeriod: field("taxPeriod"), dueDate: field("dueDate"),
      sourceUrl: field("sourceUrl") || null, ruleEffectiveDate: field("ruleEffectiveDate") || null,
      verifiedOn: field("verifiedOn") || null, notes: field("notes") || null, kind: onlyReview ? "REVIEW" : field("kind"),
    };
    void change(() => task ? api.patch(`${url}/${task.id}`, data) : api.post(url, data));
  }

  return <section className="business-card catalogue-panel">
    <div className="catalogue-subheading"><h2>Compliance calendar</h2>
      {!editing && <button className="secondary" disabled={pending} onClick={() => { setEditing("new"); setError(""); setRemove(undefined); }}>Add task</button>}
    </div>
    <p className="business-lede">Tasks are configured manually. Verify applicability and due dates against the official sources.</p>
    {onlyReview && <p className="hint">Accountants can manage review tasks.</p>}
    {editing && <form onSubmit={submit} key={task?.id ?? "new"} className="catalogue-inline-form" aria-busy={pending}>
      <fieldset className="business-fields" disabled={pending}>
        <label>Task title<input name="title" required maxLength={150} defaultValue={task?.title} /></label>
        {!onlyReview && <label>Task type<Select name="kind" defaultValue={task?.kind ?? "REVIEW"}>
          <option value="REVIEW">Review</option><option value="REMINDER">Manual reminder</option>
        </Select></label>}
        <label>Tax period<input name="taxPeriod" required placeholder="YYYY-MM or YYYY-QN" pattern="[0-9]{4}-(0[1-9]|1[0-2]|Q[1-4])" defaultValue={task?.taxPeriod} /></label>
        <label>Due date<input name="dueDate" required type="date" defaultValue={task?.dueDate} /></label>
        <label className="field-wide">Description<textarea name="description" required maxLength={2000} rows={2} defaultValue={task?.description} /></label>
        <label className="field-wide">Official source URL<input name="sourceUrl" type="url" maxLength={2000} defaultValue={task?.sourceUrl ?? ""} /></label>
        <label>Rule effective date<input name="ruleEffectiveDate" type="date" defaultValue={task?.ruleEffectiveDate ?? ""} /></label>
        <label>Source verification date<input name="verifiedOn" type="date" defaultValue={task?.verifiedOn ?? ""} /></label>
        <label className="field-wide">Notes<textarea name="notes" maxLength={2000} rows={2} defaultValue={task?.notes ?? ""} /></label>
      </fieldset>
      <div className="business-actions"><button className="primary" disabled={pending}>Save task</button>
        <button type="button" className="secondary" disabled={pending} onClick={() => { setEditing(undefined); setError(""); }}>Discard changes</button>
      </div>
    </form>}
    <ConfirmDialog open={!!remove} title="Delete task" description={`Delete ${remove?.title ?? "this task"}?`}
      confirmLabel="Delete task" busy={pending} close={() => setRemove(undefined)}
      confirm={() => { if (remove) void change(() => api.delete(`${url}/${remove.id}`)); }} />
    {error && <p className="notice error" role="alert">{error}</p>}
    <ResourceNotice {...resource} />
    {resource.response?.data.length === 0 && <p className="catalogue-empty">No compliance tasks yet.</p>}
    {!!resource.response?.data.length && <div className="catalogue-scroll" tabIndex={0} role="region" aria-label="Scrollable data table"><table className="catalogue-table">
      <thead><tr><th>Task</th><th>Period and due date</th><th>Status</th><th>Source and notes</th><th>Actions</th></tr></thead>
      <tbody>{resource.response.data.map(item => <tr key={item.id}>
        <th scope="row">{item.title}<small>{item.description}</small></th>
        <td>{item.taxPeriod}<small>{documentDate(item.dueDate)}</small></td><td><Badge tone={item.status === "COMPLETED" ? "success" : item.status === "OVERDUE" ? "error" : "warning"}>{statuses[item.status]}</Badge></td>
        <td>{item.sourceUrl && <a className="text-link" href={item.sourceUrl} target="_blank" rel="noreferrer">Official source</a>}
          {item.ruleEffectiveDate && <small>Effective {documentDate(item.ruleEffectiveDate)}</small>}
          {item.verifiedOn && <small>Checked {documentDate(item.verifiedOn)}</small>}
          {item.notes && <small>{item.notes}</small>}
          {!item.sourceUrl && !item.notes && "—"}
        </td>
        <td><div className="business-actions">
          <button className="shell-button" disabled={pending} onClick={() => void change(() => api.patch(`${url}/${item.id}`, {
            completed: item.status !== "COMPLETED",
          }))}>{item.status === "COMPLETED" ? "Reopen" : "Complete"}</button>
          <button className="shell-button" disabled={pending} onClick={() => { setEditing(item); setRemove(undefined); setError(""); }}>Edit</button>
          <button className="shell-button" disabled={pending} onClick={() => { setRemove(item); setEditing(undefined); setError(""); }}>Delete</button>
        </div></td>
      </tr>)}</tbody>
    </table></div>}
  </section>;
}
