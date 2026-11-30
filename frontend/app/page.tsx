import Link from "next/link";
import Brand from "@/components/Brand";
export default function Home(){
  return <main className="site-shell min-h-screen"><header className="topbar"><Brand/><Link className="secondary" href="/login">Log in</Link></header>
    <section className="hero"><div><p className="eyebrow">Retail &amp; clothing</p><h1>Your business<br/><em>workspace.</em></h1><p className="hero-copy">Create your CAFlow account for your retail or clothing business.</p>
      <div className="actions"><Link className="primary" href="/register">Create an account <span aria-hidden="true">↗</span></Link><Link className="text-link" href="/login">Log in →</Link></div></div>
      <div className="ledger-art" aria-hidden="true"><div className="ledger-cover"><span className="ledger-tab"/><span className="ledger-name">CAFlow</span><div className="ledger-lines"/></div></div>
    </section><footer><span>CAFlow</span><Link href="/status">System status</Link></footer></main>;
}
