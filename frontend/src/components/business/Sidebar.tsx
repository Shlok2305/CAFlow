"use client";

import { createPortal } from "react-dom";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";

export default function Sidebar({ children, collapsed }: { children: ReactNode; collapsed: boolean }) {
  const id = useId();
  const anchor = useRef<HTMLElement | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [tip, setTip] = useState<{ label: string; top: number; left: number }>();
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  function clearTimer() { if (timer.current) clearTimeout(timer.current); }
  function hide() {
    clearTimer();
    anchor.current?.removeAttribute("aria-describedby");
    anchor.current = null;
    setTip(undefined);
  }
  useEffect(() => {
    const dismiss = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (timer.current) clearTimeout(timer.current);
      anchor.current?.removeAttribute("aria-describedby");
      anchor.current = null;
      setTip(undefined);
    };
    document.addEventListener("keydown", dismiss);
    return () => document.removeEventListener("keydown", dismiss);
  }, []);
  function show(target: EventTarget) {
    if (!collapsed || !window.matchMedia("(min-width:821px)").matches) return;
    const element = (target as HTMLElement).closest<HTMLElement>("a[aria-label],button[aria-label],summary[aria-label]");
    if (!element) return;
    clearTimer();
    if (anchor.current !== element) anchor.current?.removeAttribute("aria-describedby");
    anchor.current = element;
    const rect = element.getBoundingClientRect();
    element.setAttribute("aria-describedby", id);
    setTip({ label: element.getAttribute("aria-label")!, top: Math.max(8, Math.min(rect.top + rect.height / 2 - 18, window.innerHeight - 44)), left: rect.right + 12 });
  }
  return <aside id="business-sidebar" className="business-sidebar"
    onMouseOver={event => show(event.target)} onFocus={event => show(event.target)}
    onMouseLeave={() => { clearTimer(); timer.current = setTimeout(hide, 120); }}
    onBlur={hide} onClick={hide} onScrollCapture={hide}
    onKeyDown={event => { if (event.key === "Escape") hide(); }}>
    {children}
    {collapsed && tip && createPortal(<div id={id} role="tooltip" className="sidebar-icon-tooltip"
      style={{ top: tip.top, left: tip.left }} onMouseEnter={clearTimer} onMouseLeave={hide}>{tip.label}</div>, document.body)}
  </aside>;
}
