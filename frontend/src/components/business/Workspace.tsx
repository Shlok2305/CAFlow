"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import Brand from "@/components/Brand";
import { useAuth } from "@/components/AuthProvider";
import { BusinessProvider, roleLabels, typeLabels, useBusiness } from "./BusinessProvider";
import { Badge, Button } from "@/components/ui";
import { Boxes, ChartNoAxesCombined, ChevronDown, ChevronRight, CircleHelp, ContactRound, CreditCard, FileText, House, Menu, Moon, Package, PanelLeftClose, PanelLeftOpen, Plus, Settings2, ShieldCheck, Shirt, Sun, Truck, Users, Wallet, X, type LucideIcon } from "lucide-react";

type NavItem = { href: string; label: string; icon: LucideIcon; restricted?: boolean };
const groups: { label: string; items: NavItem[] }[] = [
  { label: "Workspace", items: [{ href: "/dashboard", label: "Overview", icon: House }, { href: "/products", label: "Products", icon: Package }, { href: "/inventory", label: "Inventory", icon: Boxes }] },
  { label: "Transactions", items: [{ href: "/sales", label: "Sales", icon: FileText }, { href: "/purchases", label: "Purchases", icon: Truck, restricted: true }, { href: "/customers", label: "Customers", icon: ContactRound }, { href: "/suppliers", label: "Suppliers", icon: Users, restricted: true }, { href: "/expenses", label: "Expenses", icon: CreditCard, restricted: true }] },
  { label: "Insights", items: [{ href: "/reports", label: "Reports", icon: ChartNoAxesCombined, restricted: true }, { href: "/compliance", label: "GST & compliance", icon: ShieldCheck, restricted: true }, { href: "/assistant", label: "AI assistant", icon: CircleHelp, restricted: true }] },
  { label: "Account", items: [{ href: "/settings", label: "Settings", icon: Settings2 }] },
];

function Navigation({ close, hideCostRoutes }: { close?: () => void; hideCostRoutes: boolean }) {
  const current = usePathname();
  return <nav className="workspace-nav" aria-label="Workspace navigation">{groups.map(group => {
    const items = group.items.filter(item => !hideCostRoutes || !item.restricted);
    return <div className="nav-group" key={group.label}><p className="nav-label">{group.label}</p>{items.map(({ href, label, icon: Icon }) =>
      <Link href={href} key={href} onClick={close} aria-current={current === href || current.startsWith(`${href}/`) ? "page" : undefined} title={label}>
        <Icon size={18} strokeWidth={1.8} aria-hidden="true"/><span className="nav-text">{label}</span>
      </Link>)}</div>;
  })}</nav>;
}

function WorkspaceShell({ children, name, email }: { children: ReactNode; name: string; email: string }) {
  const { active, businesses, status, reload, select } = useBusiness();
  const { logout, verify } = useAuth();
  const pathname = usePathname();
  const router = useRouter();
  const drawer = useRef<HTMLDialogElement>(null);
  const profileRef = useRef<HTMLDivElement>(null);
  const [collapsed, setCollapsed] = useState(false);
  const [theme, setTheme] = useState<"light" | "dark">("light");
  const [profileOpen, setProfileOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [logoutError, setLogoutError] = useState(false);
  const onboarding = pathname === "/onboarding";
  const currentLabel = groups.flatMap(group => group.items).filter(item => pathname === item.href || pathname.startsWith(`${item.href}/`)).sort((a, b) => b.href.length - a.href.length)[0]?.label ?? "Workspace";

  useEffect(() => {
    const saved = localStorage.getItem("caflow-theme");
    const resolved = saved === "dark" || saved === "light" ? saved : window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
    document.documentElement.dataset.theme = resolved;
    queueMicrotask(() => setTheme(resolved));
  }, []);
  useEffect(() => {
    if (!profileOpen) return;
    const dismiss = (event: PointerEvent) => { if (!profileRef.current?.contains(event.target as Node)) setProfileOpen(false); };
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") setProfileOpen(false); };
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("keydown", escape);
    return () => { document.removeEventListener("pointerdown", dismiss); document.removeEventListener("keydown", escape); };
  }, [profileOpen]);
  function toggleTheme() {
    const next = theme === "light" ? "dark" : "light";
    setTheme(next); document.documentElement.dataset.theme = next; localStorage.setItem("caflow-theme", next);
  }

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
    {active && <aside id="business-sidebar" className="business-sidebar">
      <div className="sidebar-brand"><Brand /><span className="sidebar-brand-caption">BUSINESS OS</span></div>
      <div className="sidebar-workspace"><span className="sidebar-workspace-icon">{active.businessType === "CLOTHING" ? <Shirt size={18}/> : <Wallet size={18}/>}</span><div><strong>{active.name}</strong><small>{typeLabels[active.businessType]} workspace</small></div></div>
      <Navigation hideCostRoutes={active.role === "EMPLOYEE"} />
      <div className="sidebar-footer"><ShieldCheck size={15}/><span>Secure workspace</span></div>
    </aside>}
    <div className="business-main">
      <header className="business-header">
        <div className="business-header-start">
          {!active && <Brand />}
          {active && <>
            <button className="shell-button desktop-toggle icon-button" type="button" title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
              aria-controls="business-sidebar" aria-expanded={!collapsed}
              onClick={() => setCollapsed(previous => !previous)}>
              {collapsed ? <PanelLeftOpen size={19}/> : <PanelLeftClose size={19}/>}<span className="sr-only">{collapsed ? "Show navigation" : "Hide navigation"}</span>
            </button>
            <button className="shell-button mobile-toggle icon-button" type="button" aria-label="Open navigation" aria-haspopup="dialog"
              onClick={() => drawer.current?.showModal()}><Menu size={20}/></button>
            <div className="shell-breadcrumb" aria-label="Breadcrumb"><span>Workspace</span><ChevronRight size={15} aria-hidden="true"/><strong>{currentLabel}</strong></div>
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
            <Link href="/onboarding" className="shell-button add-business" title="Add business"><Plus size={17}/><span>Add business</span></Link>
          </>}
        </div>
        <div className="business-profile">
          <Button variant="ghost" className="icon-button theme-button" onClick={toggleTheme} aria-label={`Switch to ${theme === "light" ? "dark" : "light"} theme`} title="Toggle theme">{theme === "light" ? <Moon size={19}/> : <Sun size={19}/>}</Button>
          <div className="profile-menu" ref={profileRef}><button className="profile-trigger" type="button" aria-expanded={profileOpen} aria-controls="profile-actions" onClick={() => setProfileOpen(value => !value)}><span className="profile-avatar" aria-hidden="true">{name.slice(0, 1).toUpperCase()}</span><span className="profile-summary"><strong>{name}</strong><small>{email}</small></span><ChevronDown size={16}/></button>
            {profileOpen && <div className="profile-popover" id="profile-actions"><Link href="/settings" onClick={() => setProfileOpen(false)}><Settings2 size={16}/> Account settings</Link><button disabled={loggingOut} onClick={() => { setProfileOpen(false); void signOut(); }}>{loggingOut ? "Logging out…" : "Log out"}</button></div>}
          </div>
        </div>
      </header>
      {active && <dialog ref={drawer} className="business-drawer" aria-label="Workspace menu">
        <div className="drawer-header"><Brand /><button className="shell-button icon-button" aria-label="Close navigation" onClick={() => drawer.current?.close()}><X size={20}/></button></div>
        <Navigation close={() => drawer.current?.close()} hideCostRoutes={active.role === "EMPLOYEE"} />
      </dialog>}
      <main className="business-content">
        {logoutError && <p role="alert" className="notice error">Logout could not be confirmed. Try again.</p>}
        {status === "error" ? <section className="business-card">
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
