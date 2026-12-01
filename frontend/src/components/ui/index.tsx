"use client";
import { useEffect, useId, useRef, type ButtonHTMLAttributes, type HTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes } from "react";

const cx = (...parts: (string | undefined | false)[]) => parts.filter(Boolean).join(" ");
export function Button({ variant = "primary", className, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "secondary" | "ghost" }) {
  return <button className={cx("ui-button", `ui-button-${variant}`, className)} {...props}/>;
}
export function Input({ className, ...props }: InputHTMLAttributes<HTMLInputElement>) { return <input className={cx("ui-input", className)} {...props}/>; }
export function Select({ className, ...props }: SelectHTMLAttributes<HTMLSelectElement>) { return <select className={cx("ui-input", className)} {...props}/>; }
export function Card({ className, ...props }: HTMLAttributes<HTMLElement>) { return <section className={cx("ui-card", className)} {...props}/>; }
export function Badge({ tone = "neutral", children }: { tone?: "neutral" | "success" | "warning" | "error"; children: ReactNode }) { return <span className={`ui-badge ui-badge-${tone}`}>{children}</span>; }
export function Table({ className, ...props }: HTMLAttributes<HTMLTableElement>) { return <div className="ui-table-scroll" tabIndex={0} role="region" aria-label="Scrollable data table"><table className={cx("ui-table", className)} {...props}/></div>; }
export function EmptyState({ title, description, action }: { title: string; description: string; action?: ReactNode }) { return <div className="ui-empty"><strong>{title}</strong><p>{description}</p>{action}</div>; }
export function Skeleton({ className }: { className?: string }) { return <span className={cx("ui-skeleton", className)} aria-hidden="true"/>; }
export function Notice({ tone = "success", children }: { tone?: "success" | "warning" | "error"; children: ReactNode }) { return <p className={`ui-notice ui-notice-${tone}`} role={tone === "error" ? "alert" : "status"}>{children}</p>; }
export function Tooltip({ label, children }: { label: string; children: ReactNode }) { return <span className="ui-tooltip" title={label} aria-label={label}>{children}</span>; }
export function Dialog({ open, title, children, close }: { open: boolean; title: string; children: ReactNode; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => { const dialog = ref.current; if (!dialog) return; if (open && !dialog.open) dialog.showModal(); if (!open && dialog.open) dialog.close(); }, [open]);
  return <dialog ref={ref} className="ui-dialog" aria-labelledby={titleId} onClose={close}>
      <div className="ui-dialog-heading"><h2 id={titleId}>{title}</h2><Button type="button" variant="ghost" autoFocus onClick={close} aria-label="Close dialog">Close</Button></div>{children}
  </dialog>;
}
export function ConfirmDialog({ open, title, description, confirmLabel, close, confirm, busy = false }: {
  open: boolean; title: string; description: string; confirmLabel: string;
  close: () => void; confirm: () => void; busy?: boolean;
}) {
  return <Dialog open={open} title={title} close={close}>
    <p className="ui-dialog-description">{description}</p>
    <div className="ui-dialog-actions">
      <Button type="button" variant="secondary" disabled={busy} onClick={close}>Keep current</Button>
      <button type="button" className="ui-button ui-button-danger" disabled={busy} onClick={confirm}>{busy ? "Working…" : confirmLabel}</button>
    </div>
  </Dialog>;
}
