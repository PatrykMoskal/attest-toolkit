import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { parseEnvFile, preflightAndroidDevice } from "./preflight-android-device.mjs";

test("parseEnvFile ignores comments and blank lines", () => {
  const parsed = parseEnvFile(`
# comment
ATTEST_MODE=real

NODE_ENV=development
`);
  assert.equal(parsed.ATTEST_MODE, "real");
  assert.equal(parsed.NODE_ENV, "development");
  assert.equal(parsed.comment, undefined);
});

const minimalValidEnv = (recordDir) => ({
  ATTEST_MODE: "real",
  NODE_ENV: "development",
  ANDROID_PACKAGE: "com.bankhost",
  GCP_PROJECT_NUMBER: "123456789",
  GOOGLE_APPLICATION_CREDENTIALS_JSON: '{"type":"service_account"}',
  ATTEST_RECORD_DIR: recordDir,
  TRUST_PROXY: "1",
});

test("preflightAndroidDevice fails when ATTEST_MODE=mock", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "attest-preflight-"));
  const env = { ...minimalValidEnv(dir), ATTEST_MODE: "mock" };
  const result = await preflightAndroidDevice({ env });
  assert.equal(result.ok, false);
  assert.ok(result.errors.some((e) => e.includes("ATTEST_MODE")));
});

test("preflightAndroidDevice fails when NODE_ENV=production", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "attest-preflight-"));
  const env = { ...minimalValidEnv(dir), NODE_ENV: "production" };
  const result = await preflightAndroidDevice({ env });
  assert.equal(result.ok, false);
  assert.ok(result.errors.some((e) => e.includes("NODE_ENV")));
});

test("preflightAndroidDevice fails when record dir missing", async () => {
  const env = minimalValidEnv(path.join(os.tmpdir(), "nonexistent-attest-record-dir"));
  const result = await preflightAndroidDevice({ env });
  assert.equal(result.ok, false);
  assert.ok(result.errors.some((e) => e.includes("ATTEST_RECORD_DIR")));
});

test("preflightAndroidDevice passes with minimal valid fixture env object + temp writable dir", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "attest-preflight-"));
  const result = await preflightAndroidDevice({ env: minimalValidEnv(dir) });
  assert.equal(result.ok, true);
  assert.deepEqual(result.errors, []);
});
