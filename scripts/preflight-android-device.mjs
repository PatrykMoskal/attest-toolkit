import { fileURLToPath } from "node:url";
import {
  checkAppUrl,
  checkRecordDir,
  checkRequired,
  runCli,
  runPreflight,
} from "./preflight-common.mjs";

// Output policy: see preflight-common.mjs. Never print a value, path or URL.

const REQUIRED_KEYS = [
  "ANDROID_PACKAGE",
  "GCP_PROJECT_NUMBER",
  "GOOGLE_APPLICATION_CREDENTIALS_JSON",
  "ATTEST_RECORD_DIR",
];

const POSITIVE_INT = /^[1-9]\d*$/;

function isJsonObject(text) {
  try {
    const value = JSON.parse(text);
    return typeof value === "object" && value !== null && !Array.isArray(value);
  } catch {
    return false;
  }
}

function checkServerEnv(env, errors, sideload) {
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
  checkRequired(env, REQUIRED_KEYS, errors);
  if (env.GCP_PROJECT_NUMBER && !POSITIVE_INT.test(env.GCP_PROJECT_NUMBER)) {
    errors.push("GCP_PROJECT_NUMBER must be a positive integer");
  }
  const credentials = env.GOOGLE_APPLICATION_CREDENTIALS_JSON;
  if (credentials && !isJsonObject(credentials)) {
    errors.push("GOOGLE_APPLICATION_CREDENTIALS_JSON is not a valid JSON object (value not shown)");
  }
  checkRecordDir(env.ATTEST_RECORD_DIR, errors);
}

/** The app bakes these into its bundle at build time; a mistake costs a rebuild and re-upload. */
function checkAppEnv(app, serverEnv, { play, sideload, localAddresses }, errors) {
  if (app.ATTEST_MODE !== "real") {
    errors.push("App ATTEST_MODE must be real");
  }
  const number = app.ANDROID_CLOUD_PROJECT_NUMBER;
  if (!number || !POSITIVE_INT.test(number)) {
    errors.push("App ANDROID_CLOUD_PROJECT_NUMBER must be a positive integer");
  } else if (number !== serverEnv.GCP_PROJECT_NUMBER) {
    errors.push("App ANDROID_CLOUD_PROJECT_NUMBER does not match server GCP_PROJECT_NUMBER");
  }
  const { https } = checkAppUrl(app.BANK_API_URL, { localAddresses, port: serverEnv.PORT }, errors);
  if (play && !https && app.BANK_API_URL?.trim()) {
    errors.push("App BANK_API_URL must be https for the Play build (--play)");
  } else if (sideload && https && serverEnv.TRUST_PROXY !== "1") {
    // Behind a tunnel every client shares the tunnel's address, so one rate-limit bucket.
    errors.push("TRUST_PROXY must be 1 when the sideload app uses an https tunnel URL");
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
 *   localAddresses?: string[];
 *   healthUrl?: string;
 *   healthTimeoutMs?: number;
 *   fetch?: typeof fetch;
 * }} options
 * @returns {Promise<{ ok: boolean; errors: string[] }>}
 */
export function preflightAndroidDevice(options = {}) {
  const sideload = options.sideload === true;
  const play = options.play === true;
  return runPreflight(options, ({ env, appEnv, localAddresses, errors }) => {
    checkServerEnv(env, errors, sideload);
    if (appEnv) checkAppEnv(appEnv, env, { play, sideload, localAddresses }, errors);
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await runCli(preflightAndroidDevice, {
    flags: { "--play": "play", "--sideload": "sideload" },
    usage: "--env, --app-env, --health, --play or --sideload",
    validate: ({ play, sideload }) =>
      play && sideload ? "--sideload and --play cannot be used together" : undefined,
  });
}
