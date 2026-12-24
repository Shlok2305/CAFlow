import Link from "next/link";
import Brand from "@/components/Brand";

const modules = [
  ["01", "Stock on hand.", "Products, sizes, colours and every stock movement. Know what is available before the next sale.", "/products", "Inventory"],
  ["02", "Every sale recorded.", "Purchases, invoices and partial payments, with outstanding balances kept alongside each record.", "/sales", "Transactions"],
  ["03", "The numbers behind it.", "Revenue, costs and expenses for the period you choose. See where historical costing needs review.", "/reports", "Reports"],
];
const questions = [
  ["Can I manage more than one business?", "Yes. Switch between your businesses while keeping their records and team permissions separate."],
  ["Do I need a GST number?", "No. Unregistered retail and clothing businesses can use CAFlow without a GSTIN."],
  ["Does CAFlow file GST returns?", "No. Registers and preparation summaries support professional review; they are not official filing-ready returns."],
  ["What can the AI assistant do?", "Authorized owners, administrators and accountants can ask read-only questions about their recorded business data. Availability depends on the configured provider and its privacy restrictions."],
];
export default function Home() {
  return <main className="editorial-home">
    <header className="editorial-header"><Brand/><nav aria-label="Public navigation"><a href="#product">The workspace</a><a href="#questions">Questions</a><Link href="/login">Log in</Link></nav></header>
    <section className="editorial-hero">
      <p className="editorial-caption">CAFlow / For independent Indian businesses</p>
      <h1>Mind the shop.<br/><span>Know the numbers.</span></h1>
      <div className="editorial-hero-bottom"><div className="editorial-intro"><p>From your first product to the day’s last invoice. One place for stock, sales and the records that keep your business moving.</p><Link className="primary" href="/register">Create your workspace</Link><a className="editorial-text-link" href="#product">See how it works</a></div>
        <div className="editorial-receipt" aria-label="Illustration of connected business records"><div className="receipt-top"><strong>CAFlow</strong><span>THE DAILY RECORD</span></div><p>Every detail.<br/>Accounted for.</p><dl><div><dt>On the shelf</dt><dd>Inventory</dd></div><div><dt>Across the counter</dt><dd>Sales</dd></div><div><dt>In the books</dt><dd>Reports</dd></div></dl><div className="receipt-bottom">Retail & clothing<span>One connected workspace</span></div></div>
      </div>
      <div className="editorial-footline"><span>Built around the working day.</span><span>Stock / Sales / Accounts</span></div>
    </section>
    <section id="product" className="editorial-products"><div className="editorial-section-head"><p className="editorial-caption">The workspace</p><h2>A place for<br/>the whole business.</h2></div>{modules.map(([number,title,copy,href,label])=><article className="editorial-module" key={number}><span className="editorial-index">{number}</span><h3>{title}</h3><div><p>{copy}</p><Link href={href}>Explore {label.toLowerCase()}</Link></div></article>)}</section>
    <section className="editorial-stores"><p className="editorial-caption">Different shelves. Same clarity.</p><div><h2>From everyday goods<br/>to every size & colour.</h2><div className="editorial-store-columns"><article><h3>Retail</h3><p>A simple default variant, clear pricing and stock that follows your posted transactions.</p></article><article><h3>Clothing</h3><p>Size and colour combinations with individual SKUs, prices and quantities.</p></article></div></div></section>
    <section className="editorial-ai"><div><p className="editorial-caption">Business intelligence</p><h2>Ask a question.<br/>Start with your records.</h2></div><div><p>The AI assistant helps authorized team members explore sales, inventory, balances and reporting limitations in plain language.</p><Link className="secondary" href="/assistant">Explore the AI assistant</Link><small>Read-only assistance. Provider availability and privacy restrictions apply.</small></div></section>
    <section id="questions" className="editorial-questions"><div><p className="editorial-caption">Before you start</p><h2>A few details.</h2></div><div>{questions.map(([q,a])=><details key={q}><summary>{q}<span aria-hidden="true">+</span></summary><p>{a}</p></details>)}</div></section>
    <section className="editorial-close"><p className="editorial-caption">Your next working day</p><h2>Keep the business.<br/>Lose the loose ends.</h2><Link className="primary" href="/register">Get started with CAFlow</Link></section>
    <footer className="editorial-footer"><Brand/><span>For Indian retail & clothing businesses.</span><Link href="/status">System status</Link></footer>
  </main>;
}
