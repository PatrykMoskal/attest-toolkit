import { accessSync, constants, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseEnv } from "node:util";

// Output policy: key names and fixed text only. Never print a value, a path from the
// arguments or the environment, a URL, or text from a caught exception.

const DEFAULT_ENV_PATH = "examples/bank-server/.env";
const DEFAULT_APP_ENV_PATH = "examples/bank-host/.env";
const DEFAULT_HEALTH_TIMEOUT_MS = 5000;

const REQUIRED_KEYS = [
  "ANDROID_PACKAGE",
  "GCP_PROJECT_NUMBER",
  "GOOGLE_APPLICATION_CREDENTIALS_JSON",
  "ATTEST_RECORD_DIR",
];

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
  ...REQUIRED_KEYS,
];

const POSITIVE_INT = /^[1-9]\d*$/;

/** Reads an env file with the same rules as `node --env-file`; undefined when unreadable. */
function readEnvFile(file) {
  try {
    return parseEnv(readFileSync(file, "utf8"));
  } catch {
    return undefined;
  }
}

function isJsonObject(text) {
  try {
    const value = JSON.parse(text);
    return typeof value === "object" && value !== null && !Array.isArray(value);
  } catch {
    return false;
  }
}

function checkServerEnv(env, processEnv, errors, sideload) {
  for (const key of OVERRIDE_KEYS) {
    if (processEnv[key] !== undefined) {
      errors.push(
        `Shell variable ${key} overrides the server .env file; unset it before demo:server:real`,
      );
    }
  }
  if (env.ATTEST_MODE !== "real") {
    errors.push("ATTEST_MODE must be real (not mock)");
  }
  if (env.NODE_ENV !== "development") {
    errors.push("NODE_ENV must be development for Android real gate");
  }
  const sideloadValue = env.DEMO_ALLOW_SIDELOAD;
  const sideloadInFile = sideloadValue === "1";
  if (sideloadValue !== undefined && sideloadValue !== "" && !sideloadInFile) {
    // Same rule and wording as createBankServer, which refuses to start otherwise.
    errors.push("Server DEMO_ALLOW_SIDELOAD must be 1 or unset");
  } else if (sideload) {
    if (!sideloadInFile) {
      errors.push("Server DEMO_ALLOW_SIDELOAD must be 1 for --sideload");
    }
  } else if (sideloadInFile) {
    errors.push("Server DEMO_ALLOW_SIDELOAD is set; run preflight with --sideload");
  }
  if (!sideload && env.TRUST_PROXY !== "1") {
    errors.push("TRUST_PROXY must be 1 when the app hits the server through a tunnel");
  }
  for (const key of REQUIRED_KEYS) {
    if (env[key] === undefined || env[key] === "") {
      errors.push(`Missing or empty: ${key}`);
    }
  }
  if (env.GCP_PROJECT_NUMBER && !POSITIVE_INT.test(env.GCP_PROJECT_NUMBER)) {
    errors.push("GCP_PROJECT_NUMBER must be a positive integer");
  }
  const credentials = env.GOOGLE_APPLICATION_CREDENTIALS_JSON;
  if (credentials && !isJsonObject(credentials)) {
    errors.push("GOOGLE_APPLICATION_CREDENTIALS_JSON is not a valid JSON object (value not shown)");
  }
  const recordDir = env.ATTEST_RECORD_DIR;
  if (recordDir) {
    if (!path.isAbsolute(recordDir)) {
      errors.push("ATTEST_RECORD_DIR must be an absolute path");
    } else {
      try {
        if (!statSync(recordDir).isDirectory()) throw new Error("not a directory");
        accessSync(recordDir, constants.W_OK);
      } catch {
        errors.push("ATTEST_RECORD_DIR is not a writable directory");
      }
    }
  }
}

/** The app bakes these into its bundle at build time; a mistake costs a rebuild and re-upload. */
function checkAppEnv(app, serverEnv, play, sideload, errors) {
  if (app.ATTEST_MODE !== "real") {
    errors.push("App ATTEST_MODE must be real");
  }
  const number = app.ANDROID_CLOUD_PROJECT_NUMBER;
  if (!number || !POSITIVE_INT.test(number)) {
    errors.push("App ANDROID_CLOUD_PROJECT_NUMBER must be a positive integer");
  } else if (number !== serverEnv.GCP_PROJECT_NUMBER) {
    errors.push("App ANDROID_CLOUD_PROJECT_NUMBER does not match server GCP_PROJECT_NUMBER");
  }
  // The app trims BANK_API_URL (resolveApiUrl); check the same value it will use.
  const url = app.BANK_API_URL?.trim();
  const https = /^https:\/\//i.test(url ?? "");
  if (!url) {
    errors.push("App BANK_API_URL is empty (the emulator default does not reach a phone)");
  } else if (play && !https) {
    errors.push("App BANK_API_URL must be https for the Play build (--play)");
  } else if (sideload && https && serverEnv.TRUST_PROXY !== "1") {
    // Behind a tunnel every client shares the tunnel's address, so one rate-limit bucket.
    errors.push("TRUST_PROXY must be 1 when the sideload app uses an https tunnel URL");
  }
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
 * @param {{
 *   envPath?: string;
 *   env?: Record<string, string>;
 *   processEnv?: Record<string, string | undefined>;
 *   appEnvPath?: string;
 *   appEnv?: Record<string, string>;
 *   play?: boolean;
 *   sideload?: boolean;
 *   healthUrl?: string;
 *   healthTimeoutMs?: number;
 *   fetch?: typeof fetch;
 * }} options
 * @returns {Promise<{ ok: boolean; errors: string[] }>}
 */
export async function preflightAndroidDevice(options = {}) {
  const errors = [];
  const processEnv = options.processEnv ?? process.env;

  let env = options.env;
  if (!env) {
    env = readEnvFile(options.envPath ?? DEFAULT_ENV_PATH);
    if (!env) {
      errors.push("Cannot read the server env file");
      env = {};
    }
  }
  const sideload = options.sideload === true;
  const play = options.play === true;
  checkServerEnv(env, processEnv, errors, sideload);

  let appEnv = options.appEnv;
  if (!appEnv) {
    appEnv = readEnvFile(options.appEnvPath ?? DEFAULT_APP_ENV_PATH);
    if (!appEnv) {
      // The default path is a constant; a caller-supplied path is never printed.
      errors.push(`Cannot read the app env file (${DEFAULT_APP_ENV_PATH})`);
    }
  }
  if (appEnv) checkAppEnv(appEnv, env, play, sideload, errors);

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

const VALUE_FLAGS = { "--health": "healthUrl", "--env": "envPath", "--app-env": "appEnvPath" };

/** Returns the options, or `{ error }` with a fixed message (the argument itself is never echoed). */
function parseCliArgs(argv) {
  const out = {
    healthUrl: undefined,
    envPath: DEFAULT_ENV_PATH,
    appEnvPath: DEFAULT_APP_ENV_PATH,
    play: false,
    sideload: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i];
    if (flag === "--") {
      continue; // `pnpm run <script> -- <args>` forwards the separator
    } else if (flag === "--play") {
      out.play = true;
    } else if (flag === "--sideload") {
      out.sideload = true;
    } else if (Object.hasOwn(VALUE_FLAGS, flag)) {
      const value = argv[i + 1];
      if (value === undefined || value.startsWith("--")) {
        return { error: `Missing value for ${flag}` };
      }
      out[VALUE_FLAGS[flag]] = value;
      i++;
    } else {
      return {
        error: "Unknown argument (run with --env, --app-env, --health, --play or --sideload)",
      };
    }
  }
  if (out.play && out.sideload) {
    return { error: "--sideload and --play cannot be used together" };
  }
  return out;
}

async function main() {
  const args = parseCliArgs(process.argv.slice(2));
  if (args.error) {
    console.error(args.error);
    console.log("preflight: failed");
    process.exit(1);
  }
  const { healthUrl, envPath, appEnvPath, play, sideload } = args;
  const result = await preflightAndroidDevice({ envPath, appEnvPath, play, sideload, healthUrl });
  for (const line of result.errors) {
    console.error(line);
  }
  console.log(result.ok ? "preflight: ok" : "preflight: failed");
  process.exit(result.ok ? 0 : 1);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await main();
}
