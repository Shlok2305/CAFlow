"use client";
import { useEffect, useState } from "react";
import api from "@/lib/api";
import { Search } from "lucide-react";
import { Skeleton } from "@/components/ui";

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
  return <section className="business-card catalogue-panel"><div className="catalogue-subheading"><h2>Activity log</h2></div>
    <form className="activity-search" onSubmit={event => { event.preventDefault(); if (page !== 1 || query !== search) setLoading(true); setError(""); setPage(1); setQuery(search); }}><label>Search actions and entities<input value={search} onChange={event => setSearch(event.target.value)} maxLength={100}/></label><button className="secondary"><Search size={16} aria-hidden="true" /> Search</button></form>
    {loading ? <div role="status" aria-label="Loading activity" className="resource-loading"><Skeleton /><Skeleton /><Skeleton /></div> : error ? <p className="notice error" role="alert">{error}</p> : rows.length ? <div className="catalogue-scroll" tabIndex={0} role="region" aria-label="Scrollable data table"><table className="catalogue-table"><thead><tr><th>When</th><th>Action</th><th>Entity</th><th>Actor ID</th></tr></thead><tbody>
      {rows.map(row => <tr key={row.id}><td>{new Date(row.createdAt).toLocaleString("en-IN")}</td><td>{row.action}</td><td>{row.entityType} · {row.entityId}</td><td>{row.actorId ?? "System"}</td></tr>)}
    </tbody></table></div> : <p className="catalogue-empty">No activity recorded for these filters.</p>}
    <div className="catalogue-pager"><span>Page {page} of {Math.max(1, pages)}</span><div className="business-actions"><button type="button" className="secondary" disabled={page <= 1 || loading} onClick={() => { setLoading(true); setPage(page - 1); }}>Previous</button><button type="button" className="secondary" disabled={page >= pages || loading} onClick={() => { setLoading(true); setPage(page + 1); }}>Next</button></div></div>
  </section>;
}
