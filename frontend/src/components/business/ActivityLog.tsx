"use client";
import { useEffect, useState } from "react";
import api from "@/lib/api";

type Entry = { id: string; action: string; entityType: string; entityId: string; actorId: string | null; createdAt: string; requestId: string };
export default function ActivityLog({ businessId }: { businessId: string }) {
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [rows, setRows] = useState<Entry[]>([]);
  const [pages, setPages] = useState(0);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    const controller = new AbortController();
    void api.get<{ data: { items: Entry[]; pages: number } }>(`/businesses/${businessId}/audit-logs`, { params: { page, search: query }, signal: controller.signal })
      .then(({ data }) => { if (!controller.signal.aborted) { setRows(data.data.items); setPages(data.data.pages); setLoading(false); } })
      .catch(() => { if (!controller.signal.aborted) { setError("Activity could not be loaded."); setLoading(false); } });
    return () => controller.abort();
  }, [businessId, page, query]);
  return <section className="business-card catalogue-panel"><h2>Activity log</h2>
    <form onSubmit={event => { event.preventDefault(); setPage(1); setQuery(search); }}><label>Search actions and entities<input value={search} onChange={event => setSearch(event.target.value)} maxLength={100}/></label><button className="secondary">Search</button></form>
    {loading ? <p role="status">Loading activity…</p> : error ? <p className="notice error" role="alert">{error}</p> : rows.length ? <div className="catalogue-scroll"><table className="catalogue-table"><thead><tr><th>When</th><th>Action</th><th>Entity</th><th>Actor ID</th></tr></thead><tbody>
      {rows.map(row => <tr key={row.id}><td>{new Date(row.createdAt).toLocaleString("en-IN")}</td><td>{row.action}</td><td>{row.entityType} · {row.entityId}</td><td>{row.actorId ?? "System"}</td></tr>)}
    </tbody></table></div> : <p>No activity recorded yet.</p>}
    <div><button type="button" className="secondary" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button> Page {page} of {Math.max(1, pages)} <button type="button" className="secondary" disabled={page >= pages} onClick={() => setPage(page + 1)}>Next</button></div>
  </section>;
}
