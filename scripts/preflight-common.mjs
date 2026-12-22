import { accessSync, constants, readFileSync, statSync } from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { parseEnv } from "node:util";

// Shared by the Android and iOS device preflights.
// Output policy: key names and fixed text only. Never print a value, a path from the
// arguments or the environment, a URL, or text from a caught exception.

const DEFAULT_ENV_PATH = "examples/bank-server/.env";
const DEFAULT_APP_ENV_PATH = "examples/bank-host/.env";
const DEFAULT_HEALTH_TIMEOUT_MS = 5000;

/** Server keys a shell variable would silently override under `node --env-file`. */
const OVERRIDE_KEYS = [
  "ATTEST_MODE",
  "ATTEST_ALLOW_MOCK",
  "NODE_ENV",
  "TRUST_PROXY",
  "PORT",
  "REDIS_URL",
  "APPLE_APP_ID",
  "APPLE_VALIDATION_CATEGORIES",
  "DEMO_ALLOW_SIDELOAD",
  "ANDROID_PACKAGE",
  "GCP_PROJECT_NUMBER",
  "GOOGLE_APPLICATION_CREDENTIALS_JSON",
  "ATTEST_RECORD_DIR",
];

/** Reads an env file with the same rules as `node --env-file`; undefined when unreadable. */
function readEnvFile(file) {
  try {
    return parseEnv(readFileSync(file, "utf8"));
  } catch {
    return undefined;
  }
}

function checkShellOverrides(processEnv, errors) {
  for (const key of OVERRIDE_KEYS) {
    if (processEnv[key] !== undefined) {
      errors.push(
        `Shell variable ${key} overrides the server .env file; unset it before demo:server:real`,
      );
    }
  }
}

/** Pushes "Missing or empty" for each absent key. */
export function checkRequired(env, keys, errors) {
  for (const key of keys) {
    if (!env[key]) errors.push(`Missing or empty: ${key}`);
  }
}

/** An absent value is the caller's concern (checkRequired). */
export function checkRecordDir(recordDir, errors) {
  if (!recordDir) return;
  if (!path.isAbsolute(recordDir)) {
    errors.push("ATTEST_RECORD_DIR must be an absolute path");
    return;
  }
  try {
    if (!statSync(recordDir).isDirectory()) throw new Error("not a directory");
    accessSync(recordDir, constants.W_OK);
  } catch {
    errors.push("ATTEST_RECORD_DIR is not a writable directory");
  }
}

function localIPv4Addresses() {
  return Object.values(os.networkInterfaces())
    .flat()
    .filter((a) => a.family === "IPv4" && !a.internal)
    .map((a) => a.address);
}

const LOOPBACK = new Set(["localhost", "localhost.", "[::1]"]);

/** Checks the URL the app bakes into its bundle. Returns whether it is https. */
export function checkAppUrl(rawUrl, { localAddresses, port }, errors) {
  // The app trims BANK_API_URL (resolveApiUrl); check the same value it will use.
  const text = rawUrl?.trim();
  if (!text) {
    errors.push("App BANK_API_URL is empty (the emulator default does not reach a phone)");
    return { https: false };
  }
  // URL repairs a missing "//"; the app uses the raw text, so require it here.
  if (!/^https?:\/\//i.test(text) || !URL.canParse(text)) {
    errors.push("App BANK_API_URL must be an http or https URL");
    return { https: false };
  }
  const url = new URL(text);
  if (url.protocol === "https:") return { https: true };
  const host = url.hostname;
  // A DHCP change makes the baked-in address stale. Names such as <mac>.local cannot be checked.
  if (LOOPBACK.has(host) || (net.isIPv4(host) && !localAddresses.includes(host))) {
    errors.push("App BANK_API_URL is not a current address of this computer");
  } else if ((url.port || "80") !== (port || "3001")) {
    errors.push("App BANK_API_URL port does not match the server PORT (default 3001)");
  }
  return { https: false };
}

/** Returns a fixed message when the URL is unusable, before any request. Never echoes the URL. */
function checkHealthUrl(healthUrl) {
  let url;
  try {
    url = new URL(healthUrl);
  } catch {
    return "Health URL must be an http or https URL";
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    return "Health URL must be an http or https URL";
  }
  if (url.username || url.password) return "Health URL must not contain a user name or password";
  return undefined;
}

async function checkHealth(fetchFn, healthUrl, timeoutMs) {
  const urlError = checkHealthUrl(healthUrl);
  if (urlError) return urlError;
  const controller = new AbortController();
  // A referenced timer, unlike AbortSignal.timeout, keeps the process alive until it fires.
  let timer;
  const aborted = new Promise((_, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new Error("timeout"));
    }, timeoutMs);
  });
  try {
    // Race the timer too, so a fetch that ignores the signal still ends.
    const res = await Promise.race([fetchFn(healthUrl, { signal: controller.signal }), aborted]);
    if (!res.ok) return `Health check failed: HTTP ${res.status}`;
    const body = await Promise.race([res.json(), aborted]);
    if (body?.ok !== true) return 'Health check failed: response is not {"ok":true}';
    return undefined;
  } catch {
    return "Health check failed: no response (network error or timeout)";
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Loads both env files, runs `check` and then, if all is well, the optional health check.
 * @param {(ctx: { env: object; appEnv?: object; localAddresses: string[]; errors: string[] }) => void} check
 * @returns {Promise<{ ok: boolean; errors: string[] }>}
 */
export async function runPreflight(options, check) {
  const errors = [];
  let env = options.env ?? readEnvFile(options.envPath ?? DEFAULT_ENV_PATH);
  if (!env) {
    errors.push("Cannot read the server env file");
    env = {};
  }
  checkShellOverrides(options.processEnv ?? process.env, errors);
  const appEnv = options.appEnv ?? readEnvFile(options.appEnvPath ?? DEFAULT_APP_ENV_PATH);
  if (!appEnv) {
    // The default path is a constant; a caller-supplied path is never printed.
    errors.push(`Cannot read the app env file (${DEFAULT_APP_ENV_PATH})`);
  }
  check({ env, appEnv, localAddresses: options.localAddresses ?? localIPv4Addresses(), errors });

  if (options.healthUrl && errors.length === 0) {
    const failure = await checkHealth(
      options.fetch ?? globalThis.fetch,
      options.healthUrl,
      options.healthTimeoutMs ?? DEFAULT_HEALTH_TIMEOUT_MS,
    );
    if (failure) errors.push(failure);
  }
  return { ok: errors.length === 0, errors };
}

const COMMON_VALUES = { "--health": "healthUrl", "--env": "envPath", "--app-env": "appEnvPath" };

/**
 * `flags` and `values` map a CLI flag to an option name; the common value flags are built in.
 * Returns the options, or `{ error }` with a fixed message (the argument itself is never echoed).
 */
function parseCliArgs(argv, { flags = {}, values = {}, usage }) {
  const valueFlags = { ...COMMON_VALUES, ...values };
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i];
    if (flag === "--") {
      continue; // `pnpm run <script> -- <args>` forwards the separator
    } else if (Object.hasOwn(flags, flag)) {
      out[flags[flag]] = true;
    } else if (Object.hasOwn(valueFlags, flag)) {
      const value = argv[i + 1];
      if (value === undefined || value.startsWith("--")) {
        return { error: `Missing value for ${flag}` };
      }
      out[valueFlags[flag]] = value;
      i++;
    } else {
      return { error: `Unknown argument (run with ${usage})` };
    }
  }
  return out;
}

/** CLI entry: prints the errors and the result line, then exits 0 or 1. */
export async function runCli(preflight, spec) {
  const args = parseCliArgs(process.argv.slice(2), spec);
  const usageError = args.error ?? spec.validate?.(args);
  const errors = usageError ? [usageError] : (await preflight(args)).errors;
  for (const line of errors) console.error(line);
  console.log(errors.length === 0 ? "preflight: ok" : "preflight: failed");
  process.exit(errors.length === 0 ? 0 : 1);
}
