"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import Brand from "@/components/Brand";
import { useAuth } from "@/components/AuthProvider";
import { BusinessProvider, roleLabels, typeLabels, useBusiness } from "./BusinessProvider";

const upcoming = ["AI Assistant"];
const tradeLinks = [
  ["/sales", "Sales"], ["/purchases", "Purchases"], ["/customers", "Customers"], ["/suppliers", "Suppliers"], ["/expenses", "Expenses"],
] as const;

function Navigation({ close, hideCostRoutes }: { close?: () => void; hideCostRoutes: boolean }) {
  const current = usePathname();
  return <nav className="workspace-nav" aria-label="Workspace navigation">
    <Link href="/dashboard" onClick={close} aria-current={current === "/dashboard" ? "page" : undefined}>Overview</Link>
    <Link href="/products" onClick={close} aria-current={current.startsWith("/products") ? "page" : undefined}>Products</Link>
    <Link href="/inventory" onClick={close} aria-current={current.startsWith("/inventory") ? "page" : undefined}>Inventory</Link>
    {tradeLinks.filter(([href]) => !hideCostRoutes || href === "/sales" || href === "/customers")
      .map(([href, title]) => <Link key={href} href={href} onClick={close}
        aria-current={current.startsWith(href) ? "page" : undefined}>{title}</Link>)}
    {!hideCostRoutes && <Link href="/reports" onClick={close}
      aria-current={current === "/reports" ? "page" : undefined}>Reports</Link>}
    {!hideCostRoutes && <Link href="/compliance" onClick={close}
      aria-current={current === "/compliance" ? "page" : undefined}>GST and Compliance</Link>}
    <span className="nav-label">Coming soon</span>
    <ul>{upcoming.map(label => <li key={label}>{label}</li>)}</ul>
    <Link href="/settings" onClick={close} aria-current={current === "/settings" ? "page" : undefined}>Settings</Link>
  </nav>;
}

function WorkspaceShell({ children, name, email }: { children: ReactNode; name: string; email: string }) {
  const { active, businesses, status, reload, select } = useBusiness();
  const { logout, verify } = useAuth();
  const pathname = usePathname();
  const router = useRouter();
  const drawer = useRef<HTMLDialogElement>(null);
  const [collapsed, setCollapsed] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [logoutError, setLogoutError] = useState(false);
  const onboarding = pathname === "/onboarding";

  useEffect(() => {
    if (status === "ready" && !active && !onboarding) router.replace("/onboarding");
    if (status === "error") void verify().catch(() => {});
  }, [active, onboarding, router, status, verify]);

  async function signOut() {
    setLoggingOut(true);
    setLogoutError(false);
    try {
      await logout();
      router.replace("/login");
    } catch {
      setLogoutError(true);
      setLoggingOut(false);
    }
  }

  const ready = status === "ready" && (active || onboarding);
  return <div className={active ? `business-shell${collapsed ? " is-collapsed" : ""}` : "business-shell no-sidebar"}>
    {active && <aside id="business-sidebar" className="business-sidebar" inert={collapsed}>
      <Brand />
      <Navigation hideCostRoutes={active.role === "EMPLOYEE"} />
    </aside>}
    <div className="business-main">
      <header className="business-header">
        <div className="business-header-start">
          {!active && <Brand />}
          {active && <>
            <button className="shell-button desktop-toggle" type="button"
              aria-controls="business-sidebar" aria-expanded={!collapsed}
              onClick={() => setCollapsed(previous => !previous)}>
              {collapsed ? "Show navigation" : "Hide navigation"}
            </button>
            <button className="shell-button mobile-toggle" type="button" aria-haspopup="dialog"
              onClick={() => drawer.current?.showModal()}>Menu</button>
            <label className="business-picker">
              <span className="sr-only">Switch business</span>
              <select value={active.id} onChange={event => {
                select(event.target.value);
                if (/^\/products\/[^/]+(?:\/edit)?$/.test(pathname) &&
                  !["/products/new", "/products/categories"].includes(pathname)) router.replace("/products");
                const tradePage = /^\/(sales|purchases)\/(?!new$)[^/]+$/.exec(pathname);
                if (tradePage) router.replace(`/${tradePage[1]}`);
              }}>
                {businesses.map(business => <option key={business.id} value={business.id}>{business.name}</option>)}
              </select>
            </label>
            <Link href="/onboarding" className="shell-button">Add business</Link>
          </>}
        </div>
        <div className="business-profile">
          <div><strong>{name}</strong><small>{email}</small></div>
          <button className="shell-button" disabled={loggingOut} onClick={signOut}>
            {loggingOut ? "Logging out…" : "Log out"}
          </button>
        </div>
      </header>
      {active && <dialog ref={drawer} className="business-drawer" aria-label="Workspace menu">
        <div className="drawer-header"><Brand /><button className="shell-button" onClick={() => drawer.current?.close()}>Close</button></div>
        <Navigation close={() => drawer.current?.close()} hideCostRoutes={active.role === "EMPLOYEE"} />
      </dialog>}
      <main className="business-content">
        {logoutError && <p role="alert" className="notice error">Logout could not be confirmed. Try again.</p>}
        {status === "error" ? <section className="business-card">
          <h1>Businesses unavailable</h1><p role="alert">We couldn’t load your businesses.</p>
          <button className="secondary" onClick={reload}>Try again</button>
        </section> : !ready ? <p role="status">Loading your workspace…</p> : <>
          {active && !onboarding && <p className="business-context">{typeLabels[active.businessType]} <span>·</span> {roleLabels[active.role]}</p>}
          {children}
        </>}
      </main>
    </div>
  </div>;
}

export default function Workspace({ children }: { children: ReactNode }) {
  const { state, verify } = useAuth();
  const router = useRouter();
  useEffect(() => {
    if (state.status === "anonymous") router.replace("/login");
  }, [state.status, router]);

  if (state.status === "unavailable") return <main className="account-page"><Brand />
    <section className="account-card"><h1>Connection interrupted</h1>
      <p className="intro" role="alert">We couldn’t verify your session.</p>
      <button className="primary" onClick={() => void verify().catch(() => {})}>Try again</button>
    </section>
  </main>;
  if (state.status !== "authenticated") return <main className="account-page"><Brand /><p role="status">Checking your session…</p></main>;
  return <BusinessProvider key={state.user.id}>
    <WorkspaceShell name={state.user.name} email={state.user.email}>{children}</WorkspaceShell>
  </BusinessProvider>;
}
