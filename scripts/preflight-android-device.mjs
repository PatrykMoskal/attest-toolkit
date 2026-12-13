import { accessSync, constants, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
const DEFAULT_ENV_PATH = "examples/bank-server/.env";

const REQUIRED_KEYS = [
  "ANDROID_PACKAGE",
  "GCP_PROJECT_NUMBER",
  "GOOGLE_APPLICATION_CREDENTIALS_JSON",
  "ATTEST_RECORD_DIR",
];

/** Parse KEY=value lines; ignores blanks and # comments. Does not expand quotes. */
export function parseEnvFile(text) {
  const env = {};
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    const value = trimmed.slice(eq + 1).trim();
    env[key] = value;
  }
  return env;
}

function pushIfMissing(errors, key, value) {
  if (value === undefined || value === "") {
    errors.push(`Missing or empty: ${key}`);
  }
}

/**
 * @param {{ envPath?: string; env?: Record<string, string>; fetch?: typeof fetch; healthUrl?: string }} options
 */
export async function preflightAndroidDevice(options = {}) {
  const errors = [];
  let env = options.env;
  const envPath = options.envPath ?? DEFAULT_ENV_PATH;

  if (!env) {
    try {
      env = parseEnvFile(readFileSync(envPath, "utf8"));
    } catch {
      errors.push(`Cannot read env file: ${envPath}`);
      env = {};
    }
  }

  if (env.ATTEST_MODE !== "real") {
    errors.push("ATTEST_MODE must be real (not mock)");
  }
  if (env.NODE_ENV !== "development") {
    errors.push("NODE_ENV must be development for Android real gate");
  }
  if (env.TRUST_PROXY !== "1") {
    errors.push("TRUST_PROXY must be 1 when the app hits the server through a tunnel");
  }

  for (const key of REQUIRED_KEYS) {
    pushIfMissing(errors, key, env[key]);
  }

  const recordDir = env.ATTEST_RECORD_DIR;
  if (recordDir) {
    try {
      accessSync(recordDir, constants.W_OK);
    } catch {
      errors.push(`ATTEST_RECORD_DIR is not writable: ${recordDir}`);
    }
  }

  const healthUrl = options.healthUrl;
  const fetchFn = options.fetch ?? globalThis.fetch;
  if (healthUrl && errors.length === 0) {
    try {
      const res = await fetchFn(healthUrl);
      if (!res.ok) {
        errors.push(`Health check HTTP ${res.status}: ${healthUrl}`);
      } else {
        const body = await res.json();
        if (body?.ok !== true) {
          errors.push(`Health check JSON missing ok:true: ${healthUrl}`);
        }
      }
    } catch (err) {
      errors.push(
        `Health check failed: ${healthUrl} (${err instanceof Error ? err.message : String(err)})`,
      );
    }
  }

  return { ok: errors.length === 0, errors };
}

function parseCliArgs(argv) {
  const out = { healthUrl: undefined, envPath: DEFAULT_ENV_PATH };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--health" && argv[i + 1]) {
      out.healthUrl = argv[++i];
    } else if (argv[i] === "--env" && argv[i + 1]) {
      out.envPath = argv[++i];
    }
  }
  return out;
}

async function main() {
  const { healthUrl, envPath } = parseCliArgs(process.argv.slice(2));
  const result = await preflightAndroidDevice({ envPath, healthUrl });
  for (const line of result.errors) {
    console.error(line);
  }
  console.log(result.ok ? "preflight: ok" : "preflight: failed");
  process.exit(result.ok ? 0 : 1);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await main();
}
