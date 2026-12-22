import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { preflightIosDevice } from "./preflight-ios-device.mjs";

const SCRIPT = fileURLToPath(new URL("./preflight-ios-device.mjs", import.meta.url));
const tmpDir = () => fs.mkdtempSync(path.join(os.tmpdir(), "attest-preflight-ios-"));

const validServer = (dir) => ({
  ATTEST_MODE: "real",
  NODE_ENV: "development",
  APPLE_APP_ID: "TEAM123456.com.bankhost",
  ATTEST_RECORD_DIR: dir,
});
const validApp = { ATTEST_MODE: "real", BANK_API_URL: "http://192.168.1.5:3001" };

const run = async (server = {}, app = {}, extra = {}) =>
  (
    await preflightIosDevice({
      env: { ...validServer(tmpDir()), ...server },
      appEnv: { ...validApp, ...app },
      processEnv: {},
      localAddresses: ["192.168.1.5"],
      ...extra,
    })
  ).errors;

const BUNDLE_MISMATCH =
  "APPLE_APP_ID bundle ID does not match the app (pass --bundle-id if you build with your own)";
const CATEGORIES =
  "APPLE_VALIDATION_CATEGORIES must be integers that include 3 (development-signed builds) or be empty";

test("passes with no Android keys and no TRUST_PROXY", async () => {
  assert.deepEqual(await run(), []);
});

test("each rule reports its fixed message", async () => {
  const cases = [
    [{ ATTEST_MODE: "mock" }, {}, "ATTEST_MODE must be real (not mock)"],
    [{ NODE_ENV: "production" }, {}, "NODE_ENV must be development for the iOS real gate"],
    [{ APPLE_APP_ID: "" }, {}, "Missing or empty: APPLE_APP_ID"],
    [{ APPLE_APP_ID: "com.bankhost" }, {}, "APPLE_APP_ID must be <TeamID>.<bundle id>"],
    [{ APPLE_APP_ID: "TEAM123456.com.other" }, {}, BUNDLE_MISMATCH],
    [{ APPLE_VALIDATION_CATEGORIES: "4" }, {}, CATEGORIES],
    [{ ATTEST_RECORD_DIR: "" }, {}, "Missing or empty: ATTEST_RECORD_DIR"],
    [{}, { ATTEST_MODE: "mock" }, "App ATTEST_MODE must be real"],
    [
      {},
      { BANK_API_URL: "https://x.test" },
      "TRUST_PROXY must be 1 when the app uses an https tunnel URL",
    ],
  ];
  for (const [server, app, message] of cases) {
    assert.deepEqual(await run(server, app), [message]);
  }
});

test("--bundle-id accepts a custom bundle ID", async () => {
  const server = { APPLE_APP_ID: "TEAM123456.org.example.bank" };
  assert.deepEqual(await run(server), [BUNDLE_MISMATCH]);
  assert.deepEqual(await run(server, {}, { bundleId: "org.example.bank" }), []);
});

test("validation categories must include 3", async () => {
  for (const ok of ["3", "3,4", "4, 3", ""]) {
    assert.deepEqual(await run({ APPLE_VALIDATION_CATEGORIES: ok }), []);
  }
  for (const bad of ["2, 4", "13", "3,", "3,abc"]) {
    assert.deepEqual(await run({ APPLE_VALIDATION_CATEGORIES: bad }), [CATEGORIES]);
  }
});

test("a stale LAN address fails", async () => {
  assert.deepEqual(await run({}, {}, { localAddresses: ["10.0.0.9"] }), [
    "App BANK_API_URL is not a current address of this computer",
  ]);
});

test("a shell APPLE_APP_ID is rejected as an override", async () => {
  const [error] = await run({}, {}, { processEnv: { APPLE_APP_ID: "x" } });
  assert.match(error, /^Shell variable APPLE_APP_ID overrides/);
});

test("CLI prints no Team ID, path or URL on failure", () => {
  const dir = tmpDir();
  const write = (name, env) => {
    const file = path.join(dir, name);
    fs.writeFileSync(
      file,
      Object.entries(env)
        .map(([k, v]) => `${k}=${v}\n`)
        .join(""),
    );
    return file;
  };
  const server = write("server", { ...validServer(dir), APPLE_APP_ID: "TEAM123456.com.other" });
  const { stdout, stderr, status } = spawnSync(
    process.execPath,
    [SCRIPT, "--", "--env", server, "--app-env", write("app", validApp)],
    { encoding: "utf8", env: { PATH: process.env.PATH } },
  );
  const out = `${stdout}${stderr}`;
  assert.equal(status, 1);
  assert.ok(out.includes(BUNDLE_MISMATCH) && out.includes("preflight: failed"));
  for (const secret of ["TEAM123456", dir, "192.168.1.5"]) assert.ok(!out.includes(secret));
});
