import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdir, readdir, readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { chromium } from "playwright-core";

// Run against a freshly built frontend using its default localhost API URL.
const backend = fileURLToPath(new URL("../../backend/", import.meta.url));
const frontend = fileURLToPath(new URL("../", import.meta.url));
const require = createRequire(new URL("../../backend/package.json", import.meta.url));
const { Client } = require("pg");
const configured = process.env.TEST_DATABASE_URL;
assert.ok(configured, "Set TEST_DATABASE_URL to the local caflow_test database");
const target = new URL(configured);
assert.ok(["postgres:", "postgresql:"].includes(target.protocol)
  && ["localhost", "127.0.0.1", "[::1]"].includes(target.hostname)
  && target.pathname === "/caflow_test" && !target.hash
  && [...target.searchParams].every(([k,v]) => k === "schema" && v === "public"),
  "Unexpected browser test database");
for (const key of Object.keys(process.env)) if (/^PG/i.test(key)) delete process.env[key];
const db = new Client({ connectionString: target.href, connectionTimeoutMillis: 5000 });
const email = `browser-${randomUUID()}@example.test`;
const password = randomUUID() + "Aa1!";
const name = "Browser Test";
const apiPort = Number(process.env.CAFLOW_TEST_API_PORT ?? 5000);
const webPort = Number(process.env.CAFLOW_TEST_WEB_PORT ?? 3000);
assert.ok(Number.isInteger(apiPort) && apiPort > 0 && Number.isInteger(webPort) && webPort > 0 && apiPort !== webPort);
const origin = `http://localhost:${webPort}`;
const catalogueOnly = process.argv.includes("--catalogue");
const transactionsOnly = process.argv.includes("--transactions");
const focusedRun = catalogueOnly || transactionsOnly;
const children = [];
let verified = false;
let browser;
async function launch(cwd, args, port, env, path) {
  const url = "http://localhost:" + port + path;
  if (await fetch(url).then(() => true, () => false)) throw Error("Test port occupied: " + port);
  const child = spawn(process.execPath, args, { cwd, windowsHide: true, stdio: "ignore", env });
  children.push(child);
  for (let i=0; i<80; i++) {
    assert.equal(child.exitCode, null, "Test service exited");
    if (await fetch(url).then(r => r.ok, () => false)) return;
    await delay(150);
  }
  throw Error("Test service unavailable: " + port);
}

async function chooseOption(page, trigger, name) {
  await trigger.locator("..").locator("option").filter({ hasText: name }).waitFor({ state: "attached" });
  await trigger.scrollIntoViewIfNeeded();
  await trigger.click();
  await trigger.waitFor({ state: "visible" });
  await page.getByRole("option", { name, exact: true }).click();
}

function businessSwitcher(page) {
  return page.getByRole("combobox", { name: "Switch business" });
}

async function createCatalogueFixture(page) {
  await page.goto(origin + "/products/new");
  await page.getByLabel("Product name", { exact: true }).fill("Canvas Tote");
  await page.getByLabel("SKU", { exact: true }).fill("TOTE-01");
  await page.getByLabel(/^Purchase cost/).fill("80.50");
  await page.getByLabel("Selling price", { exact: true }).fill("149.99");
  await page.getByLabel("Opening stock", { exact: true }).fill("5");
  await page.getByLabel("Low-stock threshold", { exact: true }).fill("8");
  const [created] = await Promise.all([
    page.waitForResponse(response =>
      response.request().method() === "POST" && new URL(response.url()).pathname.endsWith("/products")),
    page.getByRole("button", { name: "Create product", exact: true }).click(),
  ]);
  assert.equal(created.status(), 201);
  await page.getByRole("heading", { name: "Canvas Tote", exact: true }).waitFor();
}

async function checkCatalogue(page, screenshots) {
  await createCatalogueFixture(page);
  await page.goto(origin + "/inventory/adjust");
  await chooseOption(page, page.locator('.custom-select:has(select[name="variant"]) button'), /^TOTE-01/);
  await chooseOption(page, page.locator('.custom-select:has(select[name="type"]) button'), "Adjustment");
  await page.locator('input[name="quantity"]').fill("3");
  await page.getByLabel("Reason", { exact: true }).fill("Browser fixture stock receipt");
  const [recorded] = await Promise.all([
    page.waitForResponse(response =>
      response.request().method() === "POST" && new URL(response.url()).pathname.endsWith("/inventory/movements")),
    page.getByRole("button", { name: "Record movement", exact: true }).click(),
  ]);
  assert.equal(recorded.status(), 201);
  assert.equal(Number((await recorded.json()).data.balanceAfter), 8);

  await page.goto(origin + "/inventory/movements");
  await page.getByText("Browser fixture stock receipt", { exact: true }).waitFor();
  await page.goto(origin + "/dashboard");
  await page.getByRole("link", { name: /^Active products 1$/ }).waitFor();
  await page.getByRole("link", { name: /^Stock quantity across variants 8/ }).waitFor();
  await page.getByRole("link", { name: /^Low-stock variants 1$/ }).waitFor();
  await page.goto(origin + "/inventory");
  const stockRow = page.getByRole("row").filter({ hasText: "TOTE-01" });
  await stockRow.waitFor();
  await page.screenshot({path:screenshots+"/inventory.png"});
  const [otherInventory] = await Promise.all([
    page.waitForResponse(response =>
      response.request().method() === "GET" && new URL(response.url()).pathname.endsWith("/inventory")),
    chooseOption(page, businessSwitcher(page), "Clothing Studio"),
  ]);
  assert.equal(otherInventory.status(), 200);
  assert.deepEqual((await otherInventory.json()).data, []);
  await stockRow.waitFor({ state: "hidden" });
  await chooseOption(page, businessSwitcher(page), "Corner Retail");
  await stockRow.waitFor();
  await page.setViewportSize({width:390,height:850});
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.screenshot({path:screenshots+"/inventory-mobile.png"});
}

async function checkTransactions(page, screenshots) {
  await createCatalogueFixture(page);
  const write = async (path, button, status) => {
    const [response] = await Promise.all([
      page.waitForResponse(result =>
        result.request().method() === "POST" && new URL(result.url()).pathname.endsWith(path)),
      page.getByRole("button", { name: button, exact: true }).click(),
    ]);
    assert.equal(response.status(), status, path);
    return (await response.json()).data;
  };
  await page.goto(origin + "/suppliers");
  await page.getByRole("button", { name: "Add supplier", exact: true }).click();
  await page.getByLabel("Name", { exact: true }).fill("Fixture Supplier");
  await write("/suppliers", "Save supplier", 201);
  await page.getByRole("row").filter({ hasText: "Fixture Supplier" }).waitFor();

  const createDraft = async (kind, quantity, price) => {
    await page.goto(origin + "/" + kind + "/new");
    if (kind === "purchases") {
      await chooseOption(page, page.locator('.custom-select:has(select[name="supplierId"]) button'), "Fixture Supplier");
    }
    await chooseOption(page, page.getByRole("combobox", { name: "Variant", exact: true }), /^TOTE-01/);
    await page.getByLabel(/^Quantity/).fill(quantity);
    await page.getByLabel(/^Unit price/).fill(price);
    const draft = await write("/" + kind, "Save draft", 201);
    assert.equal(draft.status, "DRAFT");
    await page.waitForURL("**/" + kind + "/" + draft.id);
    return draft;
  };
  const purchase = await createDraft("purchases", "4", "80.50");
  const postedPurchase = await write("/purchases/" + purchase.id + "/post", "Post purchase", 200);
  assert.equal(postedPurchase.status, "POSTED");
  assert.equal(Number(postedPurchase.total), 322);
  const sale = await createDraft("sales", "2", "149.99");
  const postedSale = await write("/sales/" + sale.id + "/post", "Post sale", 200);
  assert.equal(postedSale.status, "POSTED");
  assert.equal(Number(postedSale.total), 299.98);
  await page.getByText("Document posted.", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Print invoice", exact: true }).waitFor();
  await page.screenshot({ path: screenshots + "/sales-detail.png", fullPage: true });
  await page.emulateMedia({ media: "print" });
  assert.equal(await page.getByRole("button", { name: "Print invoice", exact: true }).isVisible(), false);
  assert.equal(await page.locator(".print-invoice").isVisible(), true);
  await page.screenshot({ path: screenshots + "/sales-invoice.png", fullPage: true });
  await page.emulateMedia({ media: "screen" });
  await page.getByRole("button", { name: "Cancel document", exact: true }).click();
  const [cancelResponse] = await Promise.all([
    page.waitForResponse(result => result.request().method() === "POST" && new URL(result.url()).pathname.endsWith("/sales/" + sale.id + "/cancel")),
    page.getByRole("dialog").getByRole("button", { name: "Cancel document", exact: true }).click(),
  ]);
  assert.equal(cancelResponse.status(), 200);
  const cancelled = (await cancelResponse.json()).data;
  assert.equal(cancelled.status, "CANCELLED");

  await page.goto(origin + "/inventory");
  const stockRow = page.getByRole("row").filter({ hasText: "TOTE-01" });
  await stockRow.getByText("9 piece", { exact: true }).waitFor();
  await page.goto(origin + "/dashboard");
  await page.getByRole("link", { name: /Posted purchases ₹322\.00/ }).waitFor();
  await page.getByRole("link", { name: /Posted sales ₹0\.00/ }).waitFor();
  await page.goto(origin + "/purchases");
  await page.getByRole("row").filter({ hasText: purchase.number }).waitFor();
  const [otherPurchases] = await Promise.all([
    page.waitForResponse(response =>
      response.request().method() === "GET" && new URL(response.url()).pathname.endsWith("/purchases")),
    chooseOption(page, businessSwitcher(page), "Clothing Studio"),
  ]);
  assert.equal(otherPurchases.status(), 200);
  assert.deepEqual((await otherPurchases.json()).data, []);
  await page.getByRole("row").filter({ hasText: purchase.number }).waitFor({ state: "hidden" });
}

try {
  await db.connect();
  const result = await db.query("SELECT current_database()='caflow_test' AND current_schema()='public' AND (inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr()=inet '::1') AS ok");
  assert.equal(result.rows[0].ok,true);
  verified = true;
  await launch(backend, ["dist/server.js"], apiPort, { ...process.env, DATABASE_URL:target.href,
    JWT_SECRET:randomUUID()+randomUUID(), FRONTEND_URL:origin, PORT:String(apiPort), NODE_ENV:"development" }, "/api/v1/health");
  await launch(frontend, ["node_modules/next/dist/bin/next","start","-H","127.0.0.1","-p",String(webPort)], webPort, process.env, "/");
  browser = await chromium.launch({ channel:"chrome", headless:true });
  const page = await browser.newPage({viewport:{width:1280,height:850}});
  await page.context().route("**/*", route => {
    const requestOrigin = new URL(route.request().url()).origin;
    return [origin, `http://localhost:${apiPort}`].includes(requestOrigin) ? route.continue() : route.abort();
  });
  const errors = [];
  page.setDefaultTimeout(8000); page.on("pageerror", e => errors.push(e.name));
  const consoleErrors = [];
  page.on("console", msg => {
    if (msg.type() === "error") consoleErrors.push(msg.text().match(/\b[45]\d\d\b/)?.[0] ?? "other");
  });
  const failures = [];
  page.on("requestfailed", req => failures.push(
    `${req.method()} ${new URL(req.url()).pathname} ${req.failure()?.errorText}`
  ));
  const screenshots = fileURLToPath(new URL(
    transactionsOnly ? "../../out/caf011/" : catalogueOnly ? "../../out/caf009/" : "../../out/caf005/",
    import.meta.url
  ));
  await mkdir(screenshots,{recursive:true});
  await page.goto(origin);
  await page.screenshot({path:screenshots+"/home.png"});
  await page.goto(origin+"/register");
  if (!focusedRun) {
    await page.getByRole("button",{name:"Create account",exact:true}).click();
    assert.equal(new URL(page.url()).pathname,"/register");
  }
  await page.screenshot({path:screenshots+"/register.png"});
  const fields = page.locator("form input");
  for(const [i,value] of [name,email,password,password].entries()) await fields.nth(i).fill(value);
  await page.getByRole("button",{name:"Create account",exact:true}).click();
  await page.waitForURL("**/verification-required**");
  let verificationLink;
  for (let attempt=0; attempt<40 && !verificationLink; attempt++) {
    for (const file of await readdir(resolve(backend,".local-mail"))) {
      const mail=JSON.parse(await readFile(resolve(backend,".local-mail",file),"utf8"));
      if (mail.to===email && mail.subject==="Verify your CAFlow email")
        verificationLink=mail.text.match(/https?:\/\/\S+/)?.[0];
    }
    if (!verificationLink) await delay(100);
  }
  assert.ok(verificationLink,"Local verification mail was not captured");
  await page.goto(verificationLink);
  await page.getByRole("button",{name:"Verify email"}).click();
  await page.getByRole("status").waitFor();
  await page.goto(origin+"/login");
  const login = async (value) => {
    await page.locator('input[type=email]:visible').fill(email);
    await page.locator('input[type=password]:visible').fill(value);
    await page.getByRole("button",{name:"Log in",exact:true}).click();
  };
  await page.getByRole("heading",{name:"Log in to CAFlow"}).waitFor();
  if (!focusedRun) {
    const rejected=page.waitForResponse(r=>r.url().endsWith("/auth/login") && r.request().method()==="POST");
    const [invalidResponse] = await Promise.all([rejected, login("WrongPassword1")]);
    assert.equal(invalidResponse.status(),401);
  }
  await page.screenshot({path:screenshots+"/login.png"});
  await login(password);
  await page.waitForURL("**/onboarding");
  await page.getByRole("heading", { name: "Set up your business" }).waitFor();
  const createBusiness = async (businessName, type) => {
    await page.getByLabel("Business name").fill(businessName);
    await chooseOption(page, page.locator('.custom-select:has(select[name="businessType"]) button'), type === "RETAIL" ? "Retail" : "Clothing");
    await page.getByRole("button", { name: "Create business" }).click();
    await page.waitForURL("**/dashboard");
    await businessSwitcher(page).getByText(businessName, { exact: true }).waitFor();
  };
  await createBusiness("Corner Retail", "RETAIL");
  await page.getByRole("link", { name: "Add business" }).click();
  await createBusiness("Clothing Studio", "CLOTHING");
  const switcher = businessSwitcher(page);
  await chooseOption(page, switcher, "Corner Retail");
  await businessSwitcher(page).getByText("Corner Retail", { exact: true }).waitFor();
  if (transactionsOnly) {
    await checkTransactions(page, screenshots);
  } else if (catalogueOnly) {
    await checkCatalogue(page, screenshots);
  } else {
    await page.locator("aside .profile-trigger").click();
    await page.getByRole("link", { name: "Business settings", exact: true }).click();
    await page.getByRole("heading", { name: "Business settings", exact: true }).waitFor();
    await page.locator('input[name="name"]:visible').fill("Corner Market");
    await page.getByRole("button", { name: "Save changes" }).click();
    await page.getByText("Business profile saved.").waitFor();
    await page.getByRole("link", { name: "Overview", exact: true }).click();
    await businessSwitcher(page).getByText("Corner Market", { exact: true }).waitFor();
    await page.getByRole("button", { name: "Collapse sidebar" }).click();
    await page.getByRole("button", { name: "Expand sidebar", exact: true }).click();
    await page.setViewportSize({width:390,height:850});
    await page.getByRole("button", { name: "Open navigation", exact: true }).click();
    await page.getByRole("dialog").locator(".profile-trigger").click();
    await page.getByRole("dialog").getByRole("link", { name: "Business settings" }).click();
    await page.getByRole("heading", { name: "Business settings" }).waitFor();
    await page.setViewportSize({width:1280,height:850});
    await page.getByRole("link", { name: "Overview", exact: true }).click();
    await page.waitForURL("**/dashboard");
    await page.getByText(name,{exact:false}).first().waitFor();
    await chooseOption(page, switcher, "Clothing Studio");
    await page.reload();
    await businessSwitcher(page).getByText("Clothing Studio", { exact: true }).waitFor();
    await page.evaluate(() => localStorage.setItem("caflow-selected-business", crypto.randomUUID()));
    await page.reload();
    await businessSwitcher(page).getByText("Corner Market", { exact: true }).waitFor();
    let release;
    const pending = new Promise(resolve => { release = resolve; });
    const meRoute = "**/api/v1/auth/me";
    await page.route(meRoute, async route => {
      await pending;
      await route.fulfill({ status:503, contentType:"application/json", body:'{"success":false}' });
    });
    await page.reload({waitUntil:"domcontentloaded"});
    await page.getByText("Checking your session…").waitFor();
    release();
    await page.getByRole("heading",{name:"Connection interrupted"}).waitFor();
    assert.equal(new URL(page.url()).pathname,"/dashboard");
    await page.unroute(meRoute);
    await page.getByRole("button",{name:"Try again"}).click();
    await page.locator(".profile-trigger:visible").click();
    await page.getByRole("button",{name:"Log out"}).waitFor();
    const cookie=(await page.context().cookies()).find(c=>c.name==="token");
    assert.ok(cookie?.httpOnly && !cookie.secure && cookie.sameSite==="Lax" &&
      cookie.domain==="localhost" && cookie.path==="/");
    assert.ok(await page.evaluate(() => ![...Object.values(localStorage),...Object.values(sessionStorage)].some(v=>/eyJ[\w-]+\.[\w-]+\./.test(v))));
    await page.locator(".profile-trigger:visible").click();
    for(const width of [1280,390]){
      await page.setViewportSize({width,height:850});
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      await page.screenshot({path:screenshots+"/dashboard-"+width+".png"});
    }
    await page.getByRole("button", { name: "Open navigation" }).click();
    await page.locator(".profile-trigger:visible").click();
    const profileBounds = await page.locator(".profile-popover:visible").boundingBox();
    assert.ok(profileBounds && profileBounds.x >= 0 && profileBounds.x + profileBounds.width <= 390);
    await page.locator(".profile-trigger:visible").click();
    for (const route of ["products", "reports", "assistant", "expenses", "settings"]) {
      await page.goto(`${origin}/${route}`);
      await page.getByRole("heading", {level:1}).first().waitFor();
      await page.waitForFunction(() => !document.querySelector(".ui-skeleton"));
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), route);
      await page.screenshot({path:`${screenshots}/${route}-390.png`});
    }
    await page.getByRole("button", { name: "Open navigation" }).click();
    await page.locator(".profile-trigger:visible").click();
    await page.getByRole("button",{name:"Log out"}).click();
    await page.waitForURL("**/login**");
    assert.equal((await page.context().cookies(origin)).some(c=>c.name==="token"), false);
    await page.goto(origin+"/dashboard");
    await page.waitForURL("**/login**");
    await login(password);
    await page.waitForURL("**/dashboard");
    await db.query('UPDATE "Session" SET "expiresAt"=$2 WHERE "userId"=(SELECT id FROM "User" WHERE email=$1)',[email,"2000-01-01T00:00:00"]);
    await page.reload();
    await page.waitForURL("**/login**");
  }
  assert.deepEqual(errors,[]);
  console.log("Browser journey passed. Console error categories:", [...new Set(consoleErrors)], "failed requests:", [...new Set(failures)]);
} catch (error) {
  if (browser) {
    const page = browser.contexts()[0]?.pages()[0];
    if (page) console.log("Visible headings at failure:", await page.getByRole("heading").allTextContents());
  }
  throw error;
} finally {
  await browser?.close();
  for(const child of children.reverse()) if(child.exitCode===null && child.signalCode===null){
    const stopped=once(child,"exit"); child.kill(); await stopped;
  }
  if(verified) {
    try { await db.query(`DELETE FROM "Business" WHERE id IN (
      SELECT bm."businessId" FROM "BusinessMember" bm JOIN "User" u ON u.id=bm."userId"
      WHERE u.email=$1 AND bm.role='OWNER'
    )`, [email]);
    await db.query('DELETE FROM "User" WHERE email=$1',[email]); }
    catch (error) { if (error.code !== "23001") throw error; console.warn("Browser test fixtures retained because append-only audit references prevent deletion."); }
  }
  await db.end();
}
