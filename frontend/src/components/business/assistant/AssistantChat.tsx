"use client";

import { useEffect, useState, type FormEvent } from "react";
import api from "@/lib/api";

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
    setSelected(id); setMessages([]); setError(""); setLoading(true);
    try { const { data } = await api.get<Response<{ messages: Message[] }>>(`${base}/${id}`);
      setMessages(data.data.messages); }
    catch { setError("Could not load this conversation."); }
    finally { setLoading(false); }
  }
  async function create() {
    setError("");
    try { const { data } = await api.post<Response<Conversation>>(base, {});
      setConversations(previous => [data.data, ...previous]); setSelected(data.data.id); setMessages([]); }
    catch { setError("Could not start a conversation."); }
  }
  async function remove(id: string) {
    setError("");
    try { await api.delete(`${base}/${id}`);
      setConversations(previous => previous.filter(item => item.id !== id));
      if (selected === id) { setSelected(undefined); setMessages([]); } }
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
      const { data } = await api.post<Response<{ userMessage: Message; reply: Message }>>(`${base}/${id}/messages`, { content });
      setMessages(previous => [...previous, data.data.userMessage, data.data.reply]);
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
      <div className="catalogue-subheading"><h2>Conversations</h2><button className="secondary" onClick={() => void create()}>New</button></div>
      {loading && <p role="status">Loading…</p>}
      {!loading && !conversations.length && <p>No conversations yet.</p>}
      {conversations.map(item => <div key={item.id} className="assistant-history-row">
        <button className="shell-button" aria-current={selected === item.id ? "true" : undefined} onClick={() => void open(item.id)}>{item.title}</button>
        <button className="shell-button" aria-label={`Delete ${item.title}`} onClick={() => void remove(item.id)}>Delete</button>
      </div>)}
    </section>
    <section className="business-card assistant-chat" aria-label="Business assistant">
      <h1>AI Business Assistant</h1>
      <p>Answers use recorded CAFlow data. Check dates and source records before decisions.</p>
      {error && <p role="alert" className="notice error">{error}</p>}
      <div className="assistant-messages" aria-live="polite">
        {!messages.length && <div className="assistant-suggestions">{suggestions.map(item => <button key={item} className="secondary" disabled={sending} onClick={() => void send(undefined, item)}>{item}</button>)}</div>}
        {messages.map(item => <article className={`assistant-message ${item.role}`} key={item.id}>
          <strong>{item.role === "user" ? "You" : "Assistant"}</strong><Markdown content={item.content} />
        </article>)}
        {sending && <p role="status">Checking business data…</p>}
      </div>
      <form onSubmit={event => void send(event)} className="assistant-input"><label htmlFor="assistant-question">Ask a question</label>
        <textarea id="assistant-question" rows={3} maxLength={4000} value={draft} onChange={event => setDraft(event.target.value)} disabled={sending} />
        <button className="primary" disabled={sending || !draft.trim()}>Send</button></form>
    </section>
  </div>;
}
