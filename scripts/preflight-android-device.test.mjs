import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { preflightAndroidDevice } from "./preflight-android-device.mjs";

const SCRIPT = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "preflight-android-device.mjs",
);

const tmpDir = (prefix = "attest-preflight-") => fs.mkdtempSync(path.join(os.tmpdir(), prefix));

const minimalValidEnv = (recordDir) => ({
  ATTEST_MODE: "real",
  NODE_ENV: "development",
  ANDROID_PACKAGE: "com.bankhost",
  GCP_PROJECT_NUMBER: "123456789",
  GOOGLE_APPLICATION_CREDENTIALS_JSON: '{"type":"service_account"}',
  ATTEST_RECORD_DIR: recordDir,
  TRUST_PROXY: "1",
});

const validAppEnv = {
  ATTEST_MODE: "real",
  ANDROID_CLOUD_PROJECT_NUMBER: "123456789",
  BANK_API_URL: "https://example.test",
};

const validLines = (recordDir) => [
  "ATTEST_MODE=real",
  "NODE_ENV=development",
  "ANDROID_PACKAGE=com.bankhost",
  "GCP_PROJECT_NUMBER=123456789",
  `GOOGLE_APPLICATION_CREDENTIALS_JSON={"type":"service_account"}`,
  `ATTEST_RECORD_DIR=${recordDir}`,
  "TRUST_PROXY=1",
];

/** Writes lines to a temp .env file and returns its path. */
function writeEnv(lines, eol = "\n") {
  const file = path.join(tmpDir("attest-preflight-env-"), ".env");
  fs.writeFileSync(file, lines.join(eol) + eol);
  return file;
}

/** A temp app .env, so CLI tests never read examples/bank-host/.env. */
const validAppEnvFile = () => writeEnv(Object.entries(validAppEnv).map(([k, v]) => `${k}=${v}`));

test("preflightAndroidDevice fails when ATTEST_MODE=mock", async () => {
  const env = { ...minimalValidEnv(tmpDir()), ATTEST_MODE: "mock" };
  const result = await preflightAndroidDevice({ env, processEnv: {}, appEnv: validAppEnv });
  assert.equal(result.ok, false);
  assert.ok(result.errors.some((e) => e.includes("ATTEST_MODE")));
});

test("preflightAndroidDevice fails when NODE_ENV=production", async () => {
  const env = { ...minimalValidEnv(tmpDir()), NODE_ENV: "production" };
  const result = await preflightAndroidDevice({ env, processEnv: {}, appEnv: validAppEnv });
  assert.equal(result.ok, false);
  assert.ok(result.errors.some((e) => e.includes("NODE_ENV")));
});

test("preflightAndroidDevice fails when record dir missing", async () => {
  const env = minimalValidEnv(path.join(tmpDir(), "missing"));
  const result = await preflightAndroidDevice({ env, processEnv: {}, appEnv: validAppEnv });
  assert.equal(result.ok, false);
  assert.ok(result.errors.includes("ATTEST_RECORD_DIR is not a writable directory"));
});

test("preflightAndroidDevice passes with minimal valid fixture env object + temp writable dir", async () => {
  const result = await preflightAndroidDevice({
    env: minimalValidEnv(tmpDir()),
    processEnv: {},
    appEnv: validAppEnv,
  });
  assert.deepEqual(result.errors, []);
  assert.equal(result.ok, true);
});

test("quoted values and inline comments parse like node --env-file", async () => {
  const dir = tmpDir();
  const lines = [
    'ATTEST_MODE="real"',
    "TRUST_PROXY='1'",
    "NODE_ENV=development # dev only",
    "ANDROID_PACKAGE=com.bankhost",
    "GCP_PROJECT_NUMBER=123456789",
    `GOOGLE_APPLICATION_CREDENTIALS_JSON='{"type":"service_account"}'`,
    `ATTEST_RECORD_DIR="${dir}"`,
  ];
  const r = await preflightAndroidDevice({
    envPath: writeEnv(lines),
    processEnv: {},
    appEnv: validAppEnv,
  });
  assert.deepEqual(r.errors, []);
});

test("CRLF env file parses like LF", async () => {
  const r = await preflightAndroidDevice({
    envPath: writeEnv(validLines(tmpDir()), "\r\n"),
    processEnv: {},
    appEnv: validAppEnv,
  });
  assert.deepEqual(r.errors, []);
});

test("shell variable overriding the file fails without printing its value", async () => {
  const r = await preflightAndroidDevice({
    env: minimalValidEnv(tmpDir()),
    processEnv: { ATTEST_MODE: "mock" },
  });
  assert.ok(r.errors.some((e) => e.includes("Shell variable ATTEST_MODE overrides")));
  assert.ok(!r.errors.join("\n").includes("mock"));
});

test("GCP_PROJECT_NUMBER must be a positive integer", async () => {
  const env = { ...minimalValidEnv(tmpDir()), GCP_PROJECT_NUMBER: "0" };
  const r = await preflightAndroidDevice({ env, processEnv: {}, appEnv: validAppEnv });
  assert.ok(r.errors.includes("GCP_PROJECT_NUMBER must be a positive integer"));
});

test("writable regular file as ATTEST_RECORD_DIR fails", async () => {
  const file = path.join(tmpDir(), "f");
  fs.writeFileSync(file, "");
  const r = await preflightAndroidDevice({
    env: minimalValidEnv(file),
    processEnv: {},
    appEnv: validAppEnv,
  });
  assert.ok(r.errors.includes("ATTEST_RECORD_DIR is not a writable directory"));
});

test("relative ATTEST_RECORD_DIR fails", async () => {
  const r = await preflightAndroidDevice({
    env: minimalValidEnv("fixtures"),
    processEnv: {},
    appEnv: validAppEnv,
  });
  assert.ok(r.errors.includes("ATTEST_RECORD_DIR must be an absolute path"));
});

test("double-quoted credentials with \\n are reported invalid", async () => {
  const lines = validLines(tmpDir()).map((l) =>
    l.startsWith("GOOGLE_APPLICATION_CREDENTIALS_JSON=")
      ? 'GOOGLE_APPLICATION_CREDENTIALS_JSON="{\\"private_key\\":\\"a\\nb\\"}"'
      : l,
  );
  const r = await preflightAndroidDevice({
    envPath: writeEnv(lines),
    processEnv: {},
    appEnv: validAppEnv,
  });
  assert.ok(
    r.errors.some((e) =>
      e.startsWith("GOOGLE_APPLICATION_CREDENTIALS_JSON is not a valid JSON object"),
    ),
    r.errors.join("\n"),
  );
  assert.ok(!r.errors.join("\n").includes("private_key"));
});

test("health check times out with a fixed message", async () => {
  const never = () => new Promise(() => {});
  const r = await preflightAndroidDevice({
    env: minimalValidEnv(tmpDir()),
    processEnv: {},
    appEnv: validAppEnv,
    healthUrl: "http://host.test/health",
    fetch: never,
    healthTimeoutMs: 50,
  });
  assert.deepEqual(r.errors, ["Health check failed: no response (network error or timeout)"]);
});

test("health errors never contain the URL or exception text", async () => {
  const boom = async () => {
    throw new Error("http://private-host.test/health refused");
  };
  const r = await preflightAndroidDevice({
    env: minimalValidEnv(tmpDir()),
    processEnv: {},
    appEnv: validAppEnv,
    healthUrl: "http://private-host.test/health",
    fetch: boom,
  });
  assert.deepEqual(r.errors, ["Health check failed: no response (network error or timeout)"]);
});

test("health URL with a user name or password, or not http(s), is named as the cause", async () => {
  let calls = 0;
  const spy = async () => {
    calls++;
    return Response.json({ ok: true });
  };
  const run = (healthUrl) =>
    preflightAndroidDevice({
      env: minimalValidEnv(tmpDir()),
      processEnv: {},
      appEnv: validAppEnv,
      healthUrl,
      fetch: spy,
    });
  assert.deepEqual((await run("https://user:pw@host.test/health")).errors, [
    "Health URL must not contain a user name or password",
  ]);
  for (const bad of ["not a url", "ftp://host.test/health"]) {
    assert.deepEqual((await run(bad)).errors, ["Health URL must be an http or https URL"]);
  }
  assert.equal(calls, 0);
});

test("CLI health timeout still reports when fetch never settles", () => {
  const dir = tmpDir("attest-preflight-cli-timeout-");
  const envPath = writeEnv(validLines(dir));
  const appEnvPath = validAppEnvFile();
  const neverFetch = "data:text/javascript,globalThis.fetch=()=>new Promise(()=>{})";
  const { stdout, stderr, status } = spawnSync(
    process.execPath,
    [
      "--import",
      neverFetch,
      SCRIPT,
      "--env",
      envPath,
      "--app-env",
      appEnvPath,
      "--health",
      "http://host.test/health",
    ],
    { encoding: "utf8", env: { PATH: process.env.PATH } },
  );
  assert.equal(status, 1, `${stdout}${stderr}`);
  assert.match(
    `${stdout}${stderr}`,
    /Health check failed: no response \(network error or timeout\)/,
  );
});

test("health non-2xx and bad body give fixed messages", async () => {
  const base = {
    env: minimalValidEnv(tmpDir()),
    processEnv: {},
    appEnv: validAppEnv,
    healthUrl: "http://h/health",
  };
  const r503 = await preflightAndroidDevice({
    ...base,
    fetch: async () => new Response("{}", { status: 503 }),
  });
  assert.deepEqual(r503.errors, ["Health check failed: HTTP 503"]);
  const rBody = await preflightAndroidDevice({
    ...base,
    fetch: async () => Response.json({ ok: false }),
  });
  assert.deepEqual(rBody.errors, ['Health check failed: response is not {"ok":true}']);
});

test("CLI never prints GOOGLE_APPLICATION_CREDENTIALS_JSON body", () => {
  const secret = '{"type":"service_account","client_email":"x@y.iam.gserviceaccount.com"}';
  const dir = tmpDir("attest-preflight-cli-");
  const envPath = path.join(dir, ".env");
  fs.writeFileSync(
    envPath,
    [
      "ATTEST_MODE=mock",
      "NODE_ENV=development",
      "ANDROID_PACKAGE=com.bankhost",
      "GCP_PROJECT_NUMBER=1",
      `GOOGLE_APPLICATION_CREDENTIALS_JSON=${secret}`,
      `ATTEST_RECORD_DIR=${dir}`,
      "TRUST_PROXY=1",
      "",
    ].join("\n"),
  );
  const { stdout, stderr, status } = spawnSync(
    process.execPath,
    [SCRIPT, "--env", envPath, "--app-env", validAppEnvFile()],
    {
      encoding: "utf8",
    },
  );
  assert.equal(status, 1);
  const out = `${stdout}${stderr}`;
  assert.ok(!out.includes(secret));
  assert.ok(!out.includes("gserviceaccount.com"));
});

test("CLI never prints the --env path or ATTEST_RECORD_DIR", () => {
  const dir = tmpDir("attest-preflight-cli-paths-");
  const missingRecord = path.join(dir, "no-such-record-dir");
  const envPath = writeEnv([
    ...validLines(missingRecord).filter((l) => !l.startsWith("ATTEST_RECORD_DIR=")),
    `ATTEST_RECORD_DIR=${missingRecord}`,
  ]);
  const missingEnv = path.join(dir, "missing.env");
  for (const target of [envPath, missingEnv]) {
    const { stdout, stderr, status } = spawnSync(
      process.execPath,
      [SCRIPT, "--env", target, "--app-env", validAppEnvFile()],
      {
        encoding: "utf8",
      },
    );
    assert.equal(status, 1);
    const out = `${stdout}${stderr}`;
    assert.ok(!out.includes(missingRecord), out);
    assert.ok(!out.includes(target), out);
  }
});

test("missing app env file is reported", async () => {
  const dir = tmpDir();
  const r = await preflightAndroidDevice({
    env: minimalValidEnv(dir),
    processEnv: {},
    appEnvPath: path.join(dir, "none"),
  });
  assert.ok(r.errors.some((e) => e.startsWith("Cannot read the app env file")));
  assert.ok(!r.errors.join("\n").includes(dir));
});

const withApp = async (appEnv, extra = {}) =>
  (
    await preflightAndroidDevice({
      env: minimalValidEnv(tmpDir()),
      processEnv: {},
      appEnv: { ...validAppEnv, ...appEnv },
      ...extra,
    })
  ).errors;

test("app project number 0 fails", async () => {
  const errors = await withApp({ ANDROID_CLOUD_PROJECT_NUMBER: "0" });
  assert.ok(errors.includes("App ANDROID_CLOUD_PROJECT_NUMBER must be a positive integer"));
});

test("app project number differs from server", async () => {
  const errors = await withApp({ ANDROID_CLOUD_PROJECT_NUMBER: "987" });
  assert.ok(
    errors.includes("App ANDROID_CLOUD_PROJECT_NUMBER does not match server GCP_PROJECT_NUMBER"),
  );
});

test("app ATTEST_MODE mock fails", async () => {
  const errors = await withApp({ ATTEST_MODE: "mock" });
  assert.ok(errors.includes("App ATTEST_MODE must be real"));
});

test("empty BANK_API_URL fails", async () => {
  const errors = await withApp({ BANK_API_URL: "" });
  assert.ok(
    errors.includes("App BANK_API_URL is empty (the emulator default does not reach a phone)"),
  );
});

test("--play requires https BANK_API_URL; http is fine without it", async () => {
  const http = { BANK_API_URL: "http://192.168.1.5:3001" };
  assert.deepEqual(await withApp(http, { localAddresses: ["192.168.1.5"] }), []);
  assert.ok(
    (await withApp(http, { play: true })).includes(
      "App BANK_API_URL must be https for the Play build (--play)",
    ),
  );
});

test("app env file is read with node --env-file rules", async () => {
  const appEnvPath = writeEnv([
    'ATTEST_MODE="real"',
    "ANDROID_CLOUD_PROJECT_NUMBER=123456789 # same as server",
    "BANK_API_URL='https://example.test'",
  ]);
  const r = await preflightAndroidDevice({
    env: minimalValidEnv(tmpDir()),
    processEnv: {},
    appEnvPath,
    play: true,
  });
  assert.deepEqual(r.errors, []);
});

test("shell PORT, REDIS_URL and Apple keys are rejected as overrides", async () => {
  const r = await preflightAndroidDevice({
    env: minimalValidEnv(tmpDir()),
    appEnv: validAppEnv,
    processEnv: {
      PORT: "4000",
      REDIS_URL: "redis://x",
      APPLE_APP_ID: "T.b",
      APPLE_VALIDATION_CATEGORIES: "4",
    },
  });
  for (const key of ["PORT", "REDIS_URL", "APPLE_APP_ID", "APPLE_VALIDATION_CATEGORIES"]) {
    assert.ok(
      r.errors.some((e) => e.startsWith(`Shell variable ${key} overrides`)),
      key,
    );
  }
});

test("CLI rejects an unknown argument instead of ignoring it", () => {
  const { stdout, stderr, status } = spawnSync(process.execPath, [SCRIPT, "--paly"], {
    encoding: "utf8",
  });
  assert.equal(status, 1);
  assert.ok(
    stderr.includes("Unknown argument (run with --env, --app-env, --health, --play or --sideload)"),
  );
  assert.ok(!`${stdout}${stderr}`.includes("--paly"));
});

test("shell DEMO_ALLOW_SIDELOAD is rejected as an override", async () => {
  const r = await preflightAndroidDevice({
    env: minimalValidEnv(tmpDir()),
    processEnv: { DEMO_ALLOW_SIDELOAD: "1" },
    appEnv: validAppEnv,
  });
  assert.ok(
    r.errors.includes(
      "Shell variable DEMO_ALLOW_SIDELOAD overrides the server .env file; unset it before demo:server:real",
    ),
  );
});

test("--sideload requires DEMO_ALLOW_SIDELOAD=1 in the server .env", async () => {
  const dir = tmpDir();
  const base = minimalValidEnv(dir);
  const httpApp = { ...validAppEnv, BANK_API_URL: "http://192.168.1.5:3001" };
  const without = await preflightAndroidDevice({
    env: { ...base, TRUST_PROXY: "" },
    processEnv: {},
    appEnv: httpApp,
    sideload: true,
    localAddresses: ["192.168.1.5"],
  });
  assert.ok(without.errors.includes("Server DEMO_ALLOW_SIDELOAD must be 1 for --sideload"));
  const withFlag = await preflightAndroidDevice({
    env: { ...base, DEMO_ALLOW_SIDELOAD: "1", TRUST_PROXY: "" },
    processEnv: {},
    appEnv: httpApp,
    sideload: true,
    localAddresses: ["192.168.1.5"],
  });
  assert.deepEqual(withFlag.errors, []);
});

test("DEMO_ALLOW_SIDELOAD without --sideload is reported", async () => {
  const dir = tmpDir();
  const r = await preflightAndroidDevice({
    env: { ...minimalValidEnv(dir), DEMO_ALLOW_SIDELOAD: "1" },
    processEnv: {},
    appEnv: validAppEnv,
  });
  assert.ok(r.errors.includes("Server DEMO_ALLOW_SIDELOAD is set; run preflight with --sideload"));
});

const TUNNEL_ERROR = "TRUST_PROXY must be 1 when the sideload app uses an https tunnel URL";

async function sideloadRun(trustProxy, bankApiUrl) {
  return preflightAndroidDevice({
    env: { ...minimalValidEnv(tmpDir()), DEMO_ALLOW_SIDELOAD: "1", TRUST_PROXY: trustProxy },
    processEnv: {},
    appEnv: { ...validAppEnv, BANK_API_URL: bankApiUrl },
    sideload: true,
    localAddresses: ["192.168.1.5"],
  });
}

test("--sideload with an https app URL requires TRUST_PROXY=1", async () => {
  const r = await sideloadRun("", "https://x.trycloudflare.com");
  assert.deepEqual(r.errors, [TUNNEL_ERROR]);
});

test("--sideload with an https app URL and TRUST_PROXY=1 passes", async () => {
  const r = await sideloadRun("1", "https://x.trycloudflare.com");
  assert.deepEqual(r.errors, []);
});

test("--sideload with a LAN http URL does not need TRUST_PROXY", async () => {
  const r = await sideloadRun("", "http://192.168.1.5:3001");
  assert.deepEqual(r.errors, []);
});

test("a white-space-only app BANK_API_URL counts as empty", async () => {
  const r = await sideloadRun("", "   ");
  assert.ok(
    r.errors.includes("App BANK_API_URL is empty (the emulator default does not reach a phone)"),
  );
});

test("an https app URL with padding or upper case still needs TRUST_PROXY=1", async () => {
  for (const url of [" https://x.trycloudflare.com", "HTTPS://x.trycloudflare.com"]) {
    const r = await sideloadRun("", url);
    assert.deepEqual(r.errors, [TUNNEL_ERROR]);
  }
});

const INVALID_SIDELOAD = "Server DEMO_ALLOW_SIDELOAD must be 1 or unset";

test("an invalid server DEMO_ALLOW_SIDELOAD fails every preflight mode", async () => {
  const cases = [
    ["0", {}],
    ["true", {}],
    ["0", { sideload: true }],
    ["0", { play: true }],
  ];
  for (const [value, mode] of cases) {
    const r = await preflightAndroidDevice({
      env: { ...minimalValidEnv(tmpDir()), DEMO_ALLOW_SIDELOAD: value },
      processEnv: {},
      appEnv: validAppEnv,
      ...mode,
    });
    assert.ok(r.errors.includes(INVALID_SIDELOAD), `${value} ${JSON.stringify(mode)}`);
    assert.ok(!r.errors.includes("Server DEMO_ALLOW_SIDELOAD must be 1 for --sideload"));
  }
});

test("an empty server DEMO_ALLOW_SIDELOAD is fine without --sideload", async () => {
  const r = await preflightAndroidDevice({
    env: { ...minimalValidEnv(tmpDir()), DEMO_ALLOW_SIDELOAD: "" },
    processEnv: {},
    appEnv: validAppEnv,
  });
  assert.deepEqual(r.errors, []);
});

test("CLI rejects --sideload with --play", () => {
  const { stderr, status } = spawnSync(process.execPath, [SCRIPT, "--sideload", "--play"], {
    encoding: "utf8",
  });
  assert.equal(status, 1);
  assert.ok(stderr.includes("--sideload and --play cannot be used together"));
});

test("CLI rejects a flag that needs a value when the value is missing", () => {
  const { stderr, status } = spawnSync(process.execPath, [SCRIPT, "--health"], {
    encoding: "utf8",
  });
  assert.equal(status, 1);
  assert.ok(stderr.includes("Missing value for --health"));
});

test("CLI accepts the bare -- that pnpm run forwards", () => {
  const envPath = writeEnv(validLines(tmpDir()));
  const { stdout, stderr, status } = spawnSync(
    process.execPath,
    [SCRIPT, "--", "--play", "--env", envPath, "--app-env", validAppEnvFile()],
    { encoding: "utf8", env: { PATH: process.env.PATH } },
  );
  assert.equal(status, 0, `${stdout}${stderr}`);
});

const STALE_ADDRESS = "App BANK_API_URL is not a current address of this computer";

test("a LAN http URL for another address fails without printing it", async () => {
  assert.deepEqual((await sideloadRun("1", "http://192.168.1.77:3001")).errors, [STALE_ADDRESS]);
});

test("a LAN http URL for a current address passes", async () => {
  assert.deepEqual((await sideloadRun("1", "http://192.168.1.5:3001")).errors, []);
});

test("localhost and 127.0.0.1 fail: a phone cannot reach them", async () => {
  for (const url of [
    "http://localhost:3001",
    "http://localhost.:3001",
    "http://127.0.0.1:3001",
    "http://[::1]:3001",
  ]) {
    assert.deepEqual((await sideloadRun("1", url)).errors, [STALE_ADDRESS]);
  }
});

test("a .local host name and an https URL skip the address check", async () => {
  for (const url of ["http://my-mac.local:3001", "https://example.test"]) {
    assert.deepEqual((await sideloadRun("1", url)).errors, []);
  }
});

test("an app URL without http or https is reported", async () => {
  for (const url of [
    "192.168.1.5:3001",
    "my-mac.local:3001",
    "ftp://192.168.1.5",
    "http:192.168.1.5:3001",
    "http:/192.168.1.5:3001",
  ]) {
    assert.deepEqual((await sideloadRun("1", url)).errors, [
      "App BANK_API_URL must be an http or https URL",
    ]);
  }
});

test("an http app URL must use the server port", async () => {
  const message = "App BANK_API_URL port does not match the server PORT (default 3001)";
  for (const url of ["http://192.168.1.5", "http://192.168.1.5:3000", "http://my-mac.local"]) {
    assert.deepEqual((await sideloadRun("1", url)).errors, [message]);
  }
  const custom = await preflightAndroidDevice({
    env: { ...minimalValidEnv(tmpDir()), DEMO_ALLOW_SIDELOAD: "1", PORT: "4000" },
    processEnv: {},
    appEnv: { ...validAppEnv, BANK_API_URL: "http://192.168.1.5:4000" },
    sideload: true,
    localAddresses: ["192.168.1.5"],
  });
  assert.deepEqual(custom.errors, []);
});
