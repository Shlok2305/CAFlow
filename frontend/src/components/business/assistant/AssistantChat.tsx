"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import api from "@/lib/api";
import { BookOpen, MessageSquareText, Plus, Send, Sparkles, Trash2 } from "lucide-react";
import { Skeleton } from "@/components/ui";

type Conversation = { id: string; title: string; updatedAt: string };
type Message = { id: string; role: string; content: string };
type History = { messages: Message[]; nextCursor: string | null };
type Response<T> = { data: T };
const suggestions = ["Summarize this month's sales and purchases", "Which products have low stock?", "What is outstanding from customers?", "Show pending compliance tasks"];

function Markdown({ content }: { content: string }) {
  return <div className="assistant-answer">{content.split("\n").map((line, index) => <p key={index}>
    {line.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).map((part, partIndex) => part.startsWith("**") && part.endsWith("**")
      ? <strong key={partIndex}>{part.slice(2, -2)}</strong> : part.startsWith("`") && part.endsWith("`")
        ? <code key={partIndex}>{part.slice(1, -1)}</code> : part)}
  </p>)}</div>;
}

export function AssistantChat({ businessId }: { businessId: string }) {
  const base = `/businesses/${businessId}/assistant/conversations`;
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [listCursor, setListCursor] = useState<string | null>(null);
  const [moreLoading, setMoreLoading] = useState(false);
  const [selected, setSelected] = useState<string>();
  const [messages, setMessages] = useState<Message[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [sourcesByMessage, setSourcesByMessage] = useState<Record<string, string[]>>({});
  const [draft, setDraft] = useState("");
  const [listResult, setListResult] = useState<{ key: string; error?: string }>();
  const [messageLoading, setMessageLoading] = useState(false);
  const [olderLoading, setOlderLoading] = useState(false);
  const [creating, setCreating] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [listVersion, setListVersion] = useState(0);
  const historyRequest = useRef<AbortController | null>(null);
  const messagePane = useRef<HTMLDivElement>(null);
  const sendingLock = useRef(false);
  const creatingLock = useRef(false);
  const listKey = `${base}:${listVersion}`;
  const listLoading = listResult?.key !== listKey;
  const listError = listLoading ? "" : listResult?.error ?? "";
  useEffect(() => {
    const controller = new AbortController();
    void api.get<Response<Conversation[]> & { nextCursor: string | null }>(base, { signal: controller.signal })
      .then(({ data }) => { if (!controller.signal.aborted) { setConversations(data.data); setListCursor(data.nextCursor); setListResult({ key: listKey }); } })
      .catch(() => { if (!controller.signal.aborted) setListResult({ key: listKey, error: "Could not load conversations." }); });
    return () => controller.abort();
  }, [base, listKey]);
  useEffect(() => () => historyRequest.current?.abort(), []);
  async function loadMore() {
    if (!listCursor || moreLoading) return;
    setMoreLoading(true);
    try {
      const { data } = await api.get<Response<Conversation[]> & { nextCursor: string | null }>(base, { params: { before: listCursor } });
      setConversations(previous => [...previous, ...data.data.filter(item => !previous.some(existing => existing.id === item.id))]);
      setListCursor(data.nextCursor);
    } catch { setError("Could not load older conversations. Try again."); }
    finally { setMoreLoading(false); }
  }

  async function open(id: string) {
    historyRequest.current?.abort();
    const controller = new AbortController();
    historyRequest.current = controller;
    setSelected(id); setMessages([]); setNextCursor(null); setSourcesByMessage({}); setError(""); setOlderLoading(false); setMessageLoading(true);
    try {
      const { data } = await api.get<Response<History>>(`${base}/${id}`, { signal: controller.signal });
      if (controller.signal.aborted) return;
      setMessages(data.data.messages); setNextCursor(data.data.nextCursor);
      requestAnimationFrame(() => messagePane.current?.scrollTo({ top: messagePane.current.scrollHeight }));
    } catch { if (!controller.signal.aborted) setError("Could not load this conversation. Select it to retry."); }
    finally { if (!controller.signal.aborted) setMessageLoading(false); }
  }
  async function loadEarlier() {
    if (!selected || !nextCursor || olderLoading) return;
    const controller = new AbortController();
    historyRequest.current?.abort();
    historyRequest.current = controller;
    setOlderLoading(true); setError("");
    const height = messagePane.current?.scrollHeight ?? 0;
    try {
      const { data } = await api.get<Response<History>>(`${base}/${selected}`, { params: { before: nextCursor }, signal: controller.signal });
      if (controller.signal.aborted) return;
      setMessages(previous => [...data.data.messages, ...previous]); setNextCursor(data.data.nextCursor);
      requestAnimationFrame(() => { if (messagePane.current) messagePane.current.scrollTop += messagePane.current.scrollHeight - height; });
    } catch { if (!controller.signal.aborted) setError("Could not load earlier messages. Try again."); }
    finally { if (!controller.signal.aborted) setOlderLoading(false); }
  }
  async function create() {
    if (creatingLock.current) return;
    creatingLock.current = true;
    setCreating(true);
    historyRequest.current?.abort();
    setError("");
    try { const { data } = await api.post<Response<Conversation>>(base, {});
      setConversations(previous => [data.data, ...previous]); setSelected(data.data.id); setMessages([]); setNextCursor(null); setSourcesByMessage({}); setMessageLoading(false); setOlderLoading(false); }
    catch { setError("Could not start a conversation."); }
    finally { creatingLock.current = false; setCreating(false); }
  }
  async function remove(id: string) {
    if (selected === id) historyRequest.current?.abort();
    setError("");
    try { await api.delete(`${base}/${id}`);
      setConversations(previous => previous.filter(item => item.id !== id));
      if (selected === id) { setSelected(undefined); setMessages([]); setNextCursor(null); setSourcesByMessage({}); setMessageLoading(false); setOlderLoading(false); } }
    catch { setError("Could not delete the conversation."); }
  }
  async function send(event?: FormEvent, suggested?: string) {
    event?.preventDefault();
    const content = (suggested ?? draft).trim();
    if (!content || sendingLock.current || messageLoading) return;
    sendingLock.current = true;
    setSending(true); setError(""); setDraft("");
    try {
      let id = selected;
      if (!id) { const { data } = await api.post<Response<Conversation>>(base, {});
        id = data.data.id; setSelected(id); setConversations(previous => [data.data, ...previous]); }
      const { data } = await api.post<Response<{ userMessage: Message; reply: Message; sources?: string[] }>>(`${base}/${id}/messages`, { content });
      setMessages(previous => [...previous, data.data.userMessage, data.data.reply]);
      requestAnimationFrame(() => messagePane.current?.scrollTo({ top: messagePane.current.scrollHeight }));
      if (data.data.sources?.length) setSourcesByMessage(previous => ({ ...previous, [data.data.reply.id]: data.data.sources ?? [] }));
      setConversations(previous => previous.map(item => item.id === id && item.title === "New conversation"
        ? { ...item, title: content.slice(0, 80) } : item));
    } catch (failure) {
      setDraft(content);
      const status = (failure as { response?: { status?: number } }).response?.status;
      setError(status === 429 ? "Assistant quota reached. Try again later." : "Could not send this message. Check the assistant configuration and try again.");
    } finally { sendingLock.current = false; setSending(false); }
  }
  return <div className="assistant-layout">
    <section className="business-card assistant-history" aria-label="Conversation history">
      <div className="catalogue-subheading"><div><span className="page-kicker">Your workspace</span><h2>Conversations</h2></div>
        <button type="button" className="secondary" disabled={sending || creating || listLoading} onClick={() => void create()}><Plus size={16} aria-hidden="true" /> New</button></div>
      {listLoading && <div role="status" aria-label="Loading conversations" className="resource-loading"><Skeleton /><Skeleton /><Skeleton /></div>}
      {listError && <div role="alert" className="catalogue-empty"><p>{listError}</p><button type="button" className="secondary" onClick={() => setListVersion(value => value + 1)}>Retry</button></div>}
      {!listLoading && !listError && !conversations.length && <p className="catalogue-empty">Start with a question about this business.</p>}
      {conversations.map(item => <div key={item.id} className="assistant-history-row">
        <button type="button" className="assistant-history-link" disabled={sending || creating} aria-current={selected === item.id ? "true" : undefined} onClick={() => void open(item.id)}>
          <MessageSquareText size={16} aria-hidden="true" /><span>{item.title}</span></button>
        <button type="button" className="assistant-delete" disabled={sending || creating} aria-label={`Delete ${item.title}`} title="Delete conversation" onClick={() => void remove(item.id)}><Trash2 size={16} aria-hidden="true" /></button>
      </div>)}
      {listCursor && <button type="button" className="secondary" disabled={moreLoading || sending} onClick={() => void loadMore()}>{moreLoading ? "Loading…" : "Load older conversations"}</button>}
    </section>
    <section className="business-card assistant-chat" aria-label="Business assistant">
      <header className="assistant-chat-header"><div className="assistant-mark"><Sparkles size={21} aria-hidden="true" /></div>
        <div><span className="page-kicker">Business intelligence</span><h1>AI Business Assistant</h1>
          <p>Ask about recorded business data, reporting periods and source records.</p></div></header>
      {error && <p id="assistant-error" role="alert" className="notice error">{error}</p>}
      <div className="assistant-messages" ref={messagePane} role="log" aria-label="Conversation messages" aria-live="polite" aria-relevant="additions">
        {messageLoading && <div role="status" aria-label="Loading messages" className="resource-loading"><Skeleton /><Skeleton /><Skeleton /></div>}
        {nextCursor && !messageLoading && <button type="button" className="secondary assistant-load-older" disabled={olderLoading} onClick={() => void loadEarlier()}>{olderLoading ? "Loading…" : "Load earlier messages"}</button>}
        {!messages.length && !messageLoading && <div className="assistant-welcome"><Sparkles size={28} aria-hidden="true" />
          <h2>What would you like to understand?</h2><p>Explore the figures and activity recorded for this workspace.</p>
          <div className="assistant-suggestions">{suggestions.map(item => <button type="button" key={item} className="secondary" disabled={sending} onClick={() => void send(undefined, item)}>{item}</button>)}</div></div>}
        {messages.map(item => <article className={`assistant-message ${item.role}`} key={item.id}>
          <div className="assistant-message-heading"><span className="assistant-avatar">{item.role === "user" ? "You" : <Sparkles size={15} aria-hidden="true" />}</span>
            <strong>{item.role === "user" ? "You" : "CAFlow assistant"}</strong></div><Markdown content={item.content} />
          {!!sourcesByMessage[item.id]?.length && <div className="assistant-sources" aria-label="CAFlow data sources">
            <BookOpen size={14} aria-hidden="true" />{sourcesByMessage[item.id].map(source => <span key={source}>{source.replaceAll("_", " ")}</span>)}
          </div>}
        </article>)}
        {sending && <div role="status" className="assistant-thinking"><Skeleton /><span>Checking business data…</span></div>}
      </div>
      <form onSubmit={event => void send(event)} className="assistant-input" aria-busy={sending} aria-describedby={error ? "assistant-error" : undefined}><label htmlFor="assistant-question">Your question</label>
        <div className="assistant-composer"><textarea id="assistant-question" rows={2} maxLength={4000} placeholder="Ask about sales, stock, balances or compliance…" value={draft} onChange={event => setDraft(event.target.value)} disabled={sending || messageLoading} />
          <button className="primary" disabled={sending || messageLoading || !draft.trim()}><Send size={16} aria-hidden="true" /> Send</button></div>
        <p className="assistant-source-note"><BookOpen size={14} aria-hidden="true" /> Check source records and dates before making decisions.</p></form>
    </section>
  </div>;
}
