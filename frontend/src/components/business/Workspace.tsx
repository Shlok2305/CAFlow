"use client";
import Sidebar from "./Sidebar";
import Select from "@/components/ui/Select";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import Brand from "@/components/Brand";
import { useAuth } from "@/components/AuthProvider";
import { BusinessProvider, roleLabels, typeLabels, useBusiness } from "./BusinessProvider";
import { Badge, Button } from "@/components/ui";
import { Boxes, ChartNoAxesCombined, ContactRound, CreditCard, FileText, House, Package, ShieldCheck, Truck, Users, Building2, ChevronDown, ChevronRight, MessageSquareText, Menu, Moon, Plus, Settings2, Sun, X } from "lucide-react";

const navIcons = { "/dashboard": House, "/products": Package, "/inventory": Boxes, "/sales": FileText, "/purchases": Truck, "/customers": ContactRound, "/suppliers": Users, "/expenses": CreditCard, "/reports": ChartNoAxesCombined, "/compliance": ShieldCheck };

type NavItem = { href: string; label: string; restricted?: boolean };
const groups: { label: string; items: NavItem[] }[] = [
  { label: "Workspace", items: [{ href: "/dashboard", label: "Overview" }, { href: "/products", label: "Products" }, { href: "/inventory", label: "Inventory" }] },
  { label: "Transactions", items: [{ href: "/sales", label: "Sales" }, { href: "/purchases", label: "Purchases", restricted: true }, { href: "/customers", label: "Customers" }, { href: "/suppliers", label: "Suppliers", restricted: true }, { href: "/expenses", label: "Expenses", restricted: true }] },
  { label: "Insights", items: [{ href: "/reports", label: "Reports", restricted: true }, { href: "/compliance", label: "GST & compliance", restricted: true }] },
];

function Navigation({ close, hideCostRoutes }: { close?: () => void; hideCostRoutes: boolean }) {
  const current = usePathname();
  return <nav className="workspace-nav" aria-label="Workspace navigation">{!hideCostRoutes && <Link href="/assistant" className="nav-assistant" aria-label="AI assistant" onClick={close} aria-current={current === "/assistant" ? "page" : undefined}><MessageSquareText size={18} aria-hidden="true"/><span>AI assistant</span><span className="nav-ai-badge" aria-hidden="true">AI</span></Link>}{groups.map(group => {
    const items = group.items.filter(item => !hideCostRoutes || !item.restricted);
    if (!items.length) return null;
    return <div className="nav-group" key={group.label}><p className="nav-label">{group.label}</p>{items.map(({ href, label }) => { const Icon = navIcons[href as keyof typeof navIcons]; return <Link href={href} key={href} onClick={close} aria-current={current === href || current.startsWith(`${href}/`) ? "page" : undefined} aria-label={label}>
        <Icon className="nav-module-icon" size={18} aria-hidden="true"/><span className="nav-text">{label}</span><ChevronRight size={15} strokeWidth={1.6} aria-hidden="true"/>
      </Link>; })}</div>;
  })}</nav>;
}

function WorkspaceShell({ children, name, email }: { children: ReactNode; name: string; email: string }) {
  const { active, businesses, status, reload, select } = useBusiness();
  const { logout, verify } = useAuth();
  const pathname = usePathname();
  const router = useRouter();
  const drawer = useRef<HTMLDialogElement>(null);


  const [theme, setTheme] = useState<"light" | "dark">("light");

  const [collapsed, setCollapsed] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [logoutError, setLogoutError] = useState(false);
  const onboarding = pathname === "/onboarding";
  const accountSettings = pathname === "/account-settings";

  useEffect(() => {
    const closeAccountMenus = (event: PointerEvent) => {
      document.querySelectorAll<HTMLDetailsElement>(".sidebar-account[open]").forEach(menu => {
        if (!menu.contains(event.target as Node)) menu.open = false;
      });
    };
    document.addEventListener("pointerdown", closeAccountMenus);
    return () => document.removeEventListener("pointerdown", closeAccountMenus);
  }, []);

  useEffect(() => {
    const saved = localStorage.getItem("caflow-theme");
    const resolved = saved === "dark" || saved === "light" ? saved : window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
    document.documentElement.dataset.theme = resolved;
    queueMicrotask(() => setTheme(resolved));
  }, []);
  function toggleTheme() {
    const next = theme === "light" ? "dark" : "light";
    setTheme(next); document.documentElement.dataset.theme = next; localStorage.setItem("caflow-theme", next);
  }

  useEffect(() => {
    if (status === "ready" && !active && !onboarding && !accountSettings) router.replace("/onboarding");
    if (status === "error") void verify().catch(() => {});
  }, [active, onboarding, accountSettings, router, status, verify]);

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

  function closeAccountMenu(event: React.MouseEvent<HTMLAnchorElement>) {
    drawer.current?.close();
    event.currentTarget.closest("details")?.removeAttribute("open");
  }

  const ready = status === "ready" && (active || onboarding);
  const sidebarContents = <><div className="sidebar-brand"><Brand /><button type="button" className="sidebar-collapse icon-button" aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"} aria-expanded={!collapsed} aria-controls="business-sidebar" onClick={() => setCollapsed(value => !value)}>{collapsed ? <Menu size={20}/> : <X size={20}/>}</button></div><button type="button" className="collapsed-business icon-button" aria-label="Expand sidebar to switch business" onClick={() => setCollapsed(false)}><Building2 size={18}/></button><div className="sidebar-business-controls">            <label className="sidebar-business-picker">
              <span className="sr-only">Switch business</span>
              <Select aria-label="Switch business" value={active?.id ?? ""} onChange={event => {
                select(event.target.value);
                if (/^\/products\/[^/]+(?:\/edit)?$/.test(pathname) &&
                  !["/products/new", "/products/categories"].includes(pathname)) router.replace("/products");
                const tradePage = /^\/(sales|purchases)\/(?!new$)[^/]+$/.exec(pathname);
                if (tradePage) router.replace(`/${tradePage[1]}`);
              }}>
                {businesses.map(business => <option key={business.id} value={business.id}>{business.name}</option>)}
              </Select>
            </label>
            <Link href="/onboarding" onClick={() => drawer.current?.close()} className="shell-button add-business" aria-label="Add business"><Plus size={17}/><span>Add business</span></Link>
</div>{active && <Navigation close={() => drawer.current?.close()} hideCostRoutes={active.role === "EMPLOYEE"} />}<div className="sidebar-account-slot">          <details className="sidebar-account" onKeyDown={event => { if (event.key === "Escape") { event.currentTarget.open = false; event.currentTarget.querySelector("summary")?.focus(); } }}><summary className="profile-trigger" aria-label="Account menu"><span className="profile-avatar" aria-hidden="true">{name.slice(0, 1).toUpperCase()}</span><span className="profile-summary"><strong>{name}</strong><small>{email}</small></span><ChevronDown size={16}/></summary>
            <div className="profile-popover"><Link href="/account-settings" onClick={closeAccountMenu}><Settings2 size={16}/> Account settings</Link><Link href="/settings" onClick={closeAccountMenu}><Building2 size={16}/> Business settings</Link><button disabled={loggingOut} onClick={() => void signOut()}>{loggingOut ? "Logging out…" : "Log out"}</button></div>
          </details></div></>;
  return <div className={`business-shell simplified-shell${collapsed ? " sidebar-compact" : ""}`}>
    <Sidebar key={collapsed ? "compact" : "expanded"} collapsed={collapsed}>{sidebarContents}</Sidebar>
    <div className="business-main">
      <header className="business-header quiet-header">
        <button className="shell-button mobile-toggle icon-button" type="button" aria-label="Open navigation" onClick={() => drawer.current?.showModal()}><Menu size={20}/></button>
        <Button variant="ghost" className="icon-button theme-button" onClick={toggleTheme} aria-label={`Switch to ${theme === "light" ? "dark" : "light"} theme`}>{theme === "light" ? <Moon size={19}/> : <Sun size={19}/>}</Button>
      </header>
      <dialog ref={drawer} className="business-drawer" aria-label="Workspace menu"><button className="drawer-close shell-button icon-button" aria-label="Close navigation" onClick={() => drawer.current?.close()}><X size={20}/></button>{sidebarContents}</dialog>
      <main className="business-content">
        {logoutError && <p role="alert" className="notice error">Logout could not be confirmed. Try again.</p>}
        {accountSettings ? children : status === "error" ? <section className="business-card">
          <h1>Businesses unavailable</h1><p role="alert">We couldn’t load your businesses.</p>
          <button className="secondary" onClick={reload}>Try again</button>
        </section> : !ready ? <p role="status">Loading your workspace…</p> : <>
          {active && !onboarding && <div className="business-context"><Badge>{typeLabels[active.businessType]}</Badge><Badge tone="success">{roleLabels[active.role]}</Badge></div>}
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
