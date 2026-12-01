"use client";

import { useEffect, useState, type FormEvent } from "react";
import api from "@/lib/api";
import { BookOpen, MessageSquareText, Plus, Send, Sparkles, Trash2 } from "lucide-react";
import { Skeleton } from "@/components/ui";

type Conversation = { id: string; title: string; updatedAt: string };
type Message = { id: string; role: string; content: string };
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
  const [selected, setSelected] = useState<string>();
  const [messages, setMessages] = useState<Message[]>([]);
  const [sourcesByMessage, setSourcesByMessage] = useState<Record<string, string[]>>({});
  const [draft, setDraft] = useState("");
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    void api.get<Response<Conversation[]>>(base, { signal: controller.signal })
      .then(({ data }) => { if (!controller.signal.aborted) setConversations(data.data); })
      .catch(() => { if (!controller.signal.aborted) setError("Could not load conversations."); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [base]);

  async function open(id: string) {
    setSelected(id); setMessages([]); setSourcesByMessage({}); setError(""); setLoading(true);
    try { const { data } = await api.get<Response<{ messages: Message[] }>>(`${base}/${id}`);
      setMessages(data.data.messages); }
    catch { setError("Could not load this conversation."); }
    finally { setLoading(false); }
  }
  async function create() {
    setError("");
    try { const { data } = await api.post<Response<Conversation>>(base, {});
      setConversations(previous => [data.data, ...previous]); setSelected(data.data.id); setMessages([]); setSourcesByMessage({}); }
    catch { setError("Could not start a conversation."); }
  }
  async function remove(id: string) {
    setError("");
    try { await api.delete(`${base}/${id}`);
      setConversations(previous => previous.filter(item => item.id !== id));
      if (selected === id) { setSelected(undefined); setMessages([]); setSourcesByMessage({}); } }
    catch { setError("Could not delete the conversation."); }
  }
  async function send(event?: FormEvent, suggested?: string) {
    event?.preventDefault();
    const content = (suggested ?? draft).trim();
    if (!content || sending) return;
    setSending(true); setError(""); setDraft("");
    try {
      let id = selected;
      if (!id) { const { data } = await api.post<Response<Conversation>>(base, {});
        id = data.data.id; setSelected(id); setConversations(previous => [data.data, ...previous]); }
      const { data } = await api.post<Response<{ userMessage: Message; reply: Message; sources?: string[] }>>(`${base}/${id}/messages`, { content });
      setMessages(previous => [...previous, data.data.userMessage, data.data.reply]);
      if (data.data.sources?.length) setSourcesByMessage(previous => ({ ...previous, [data.data.reply.id]: data.data.sources ?? [] }));
      setConversations(previous => previous.map(item => item.id === id && item.title === "New conversation"
        ? { ...item, title: content.slice(0, 80) } : item));
    } catch (failure) {
      setDraft(content);
      const status = (failure as { response?: { status?: number } }).response?.status;
      setError(status === 429 ? "Assistant quota reached. Try again later." : "Could not send this message. Check the assistant configuration and try again.");
    } finally { setSending(false); }
  }
  return <div className="assistant-layout">
    <section className="business-card assistant-history" aria-label="Conversation history">
      <div className="catalogue-subheading"><div><span className="page-kicker">Your workspace</span><h2>Conversations</h2></div>
        <button type="button" className="secondary" onClick={() => void create()}><Plus size={16} aria-hidden="true" /> New</button></div>
      {loading && <div role="status" aria-label="Loading conversations" className="resource-loading"><Skeleton /><Skeleton /><Skeleton /></div>}
      {!loading && !conversations.length && <p className="catalogue-empty">Start with a question about this business.</p>}
      {conversations.map(item => <div key={item.id} className="assistant-history-row">
        <button type="button" className="assistant-history-link" aria-current={selected === item.id ? "true" : undefined} onClick={() => void open(item.id)}>
          <MessageSquareText size={16} aria-hidden="true" /><span>{item.title}</span></button>
        <button type="button" className="assistant-delete" aria-label={`Delete ${item.title}`} title="Delete conversation" onClick={() => void remove(item.id)}><Trash2 size={16} aria-hidden="true" /></button>
      </div>)}
    </section>
    <section className="business-card assistant-chat" aria-label="Business assistant">
      <header className="assistant-chat-header"><div className="assistant-mark"><Sparkles size={21} aria-hidden="true" /></div>
        <div><span className="page-kicker">Business intelligence</span><h1>AI Business Assistant</h1>
          <p>Ask about recorded business data, reporting periods and source records.</p></div></header>
      {error && <p role="alert" className="notice error">{error}</p>}
      <div className="assistant-messages" aria-live="polite">
        {!messages.length && !loading && <div className="assistant-welcome"><Sparkles size={28} aria-hidden="true" />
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
      <form onSubmit={event => void send(event)} className="assistant-input"><label htmlFor="assistant-question">Your question</label>
        <div className="assistant-composer"><textarea id="assistant-question" rows={2} maxLength={4000} placeholder="Ask about sales, stock, balances or compliance…" value={draft} onChange={event => setDraft(event.target.value)} disabled={sending} />
          <button className="primary" disabled={sending || !draft.trim()}><Send size={16} aria-hidden="true" /> Send</button></div>
        <p className="assistant-source-note"><BookOpen size={14} aria-hidden="true" /> Check source records and dates before making decisions.</p></form>
    </section>
  </div>;
}
