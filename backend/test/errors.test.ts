import assert from "node:assert/strict";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { test, type TestContext } from "node:test";
import express from "express";
import { AppError, errorHandler, notFoundHandler } from "../src/middleware/errorHandler.js";
import { loginSchema, registerSchema } from "../src/modules/auth/auth.validation.js";

const marker = "private-test-marker";

async function listen(t: TestContext, app: express.Express) {
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise<void>((resolve, reject) => {
    server.close(error => error ? reject(error) : resolve());
  }));
  return "http://127.0.0.1:" + (server.address() as AddressInfo).port;
}

test("client errors preserve their contracts and unknown errors use safe statuses and messages", async t => {
  const logs = t.mock.method(console, "error", () => {});
  const app = express();
  app.use(express.json());
  app.get("/duplicate", () => { throw new AppError("Email is already registered", 409); });
  const cases = [
    { code: 503, expected: 503 }, { code: 999, expected: 500 },
    { code: 499, expected: 500 }, { code: "400", expected: 500 },
    { code: 400.5, expected: 500 }, { code: 302, expected: 500 },
    { code: undefined, expected: 500 }, { code: 400, expected: 400 },
  ];
  for (const [i, entry] of cases.entries()) {
    app.get("/failure/" + i, () => {
      throw Object.assign(new Error(marker), { status: entry.code });
    });
  }
  app.use(notFoundHandler);
  app.use(errorHandler);
  const base = await listen(t, app);
  const headers = { Authorization: "Bearer " + marker, Cookie: "token=" + marker };
  const duplicate = await fetch(base + "/duplicate?token=" + marker, { headers });
  assert.equal(duplicate.status, 409);
  assert.deepEqual(await duplicate.json(), { success: false, message: "Email is already registered" });
  for (const [i, entry] of cases.entries()) {
    const response = await fetch(base + "/failure/" + i + "?key=" + marker, { headers });
    assert.equal(response.status, entry.expected);
    assert.deepEqual(await response.json(), {
      success: false, message: entry.expected === 400 ? "Bad Request" : "Internal server error",
    });
  }
  const missing = await fetch(base + "/" + marker + "?password=" + marker);
  assert.equal(missing.status, 404);
  assert.deepEqual(await missing.json(), { success: false, message: "Route not found" });
  const malformed = await fetch(base, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: marker,
  });
  assert.equal(malformed.status, 400);
  assert.deepEqual(await malformed.json(), { success: false, message: "Bad Request" });
  const output = JSON.stringify(logs.mock.calls.map(call => call.arguments));
  assert.ok(output.includes("503"));
  assert.ok(!output.includes(marker));
});

test("registration and login enforce the bcrypt boundary in UTF-8 bytes without rewriting input", () => {
  const sample = { name: "Test User", email: "test@example.test" };
  for (const password of ["Aa1" + "x".repeat(69), "Aa1" + "中".repeat(23), " Pässword1 "]) {
    for (const schema of [registerSchema, loginSchema]) {
      assert.equal(schema.parse({ ...sample, password }).password, password);
    }
  }
  for (const password of ["Aa1" + "x".repeat(70), "Aa1" + "中".repeat(23) + "x"]) {
    for (const schema of [registerSchema, loginSchema]) {
      const result = schema.safeParse({ ...sample, password });
      assert.ok(!result.success);
      assert.ok(result.error.issues.some(issue => issue.message.includes("72 UTF-8 bytes")));
    }
  }
});
