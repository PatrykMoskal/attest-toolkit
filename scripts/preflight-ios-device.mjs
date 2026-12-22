import { fileURLToPath } from "node:url";
import {
  checkAppUrl,
  checkRecordDir,
  checkRequired,
  runCli,
  runPreflight,
} from "./preflight-common.mjs";

// Output policy: see preflight-common.mjs. Never print a value, path or URL.

/** BANK_HOST_BUNDLE_ID in the Xcode project. */
const DEFAULT_BUNDLE_ID = "com.bankhost";
const APP_ID = /^[A-Z0-9]{10}\.([A-Za-z0-9.-]+)$/;

function checkServerEnv(env, bundleId, errors) {
  if (env.ATTEST_MODE !== "real") {
    errors.push("ATTEST_MODE must be real (not mock)");
  }
  if (env.NODE_ENV !== "development") {
    errors.push("NODE_ENV must be development for the iOS real gate");
  }
  checkRequired(env, ["APPLE_APP_ID", "ATTEST_RECORD_DIR"], errors);
  if (env.APPLE_APP_ID) {
    const match = APP_ID.exec(env.APPLE_APP_ID);
    if (!match) {
      errors.push("APPLE_APP_ID must be <TeamID>.<bundle id>");
    } else if (match[1] !== bundleId) {
      errors.push(
        "APPLE_APP_ID bundle ID does not match the app (pass --bundle-id if you build with your own)",
      );
    }
  }
  // The server refuses a list with a part that is not an integer.
  const categories = env.APPLE_VALIDATION_CATEGORIES?.split(",").map((c) => c.trim());
  if (
    env.APPLE_VALIDATION_CATEGORIES &&
    !(categories.includes("3") && categories.every((c) => /^\d+$/.test(c)))
  ) {
    errors.push(
      "APPLE_VALIDATION_CATEGORIES must be integers that include 3 (development-signed builds) or be empty",
    );
  }
  checkRecordDir(env.ATTEST_RECORD_DIR, errors);
}

/**
 * Options as preflightAndroidDevice, without `play` and `sideload`, plus `bundleId`.
 * @returns {Promise<{ ok: boolean; errors: string[] }>}
 */
export function preflightIosDevice(options = {}) {
  return runPreflight(options, ({ env, appEnv, localAddresses, errors }) => {
    checkServerEnv(env, options.bundleId ?? DEFAULT_BUNDLE_ID, errors);
    if (!appEnv) return;
    if (appEnv.ATTEST_MODE !== "real") {
      errors.push("App ATTEST_MODE must be real");
    }
    const { https } = checkAppUrl(appEnv.BANK_API_URL, { localAddresses, port: env.PORT }, errors);
    if (https && env.TRUST_PROXY !== "1") {
      errors.push("TRUST_PROXY must be 1 when the app uses an https tunnel URL");
    }
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await runCli(preflightIosDevice, {
    values: { "--bundle-id": "bundleId" },
    usage: "--env, --app-env, --health or --bundle-id",
  });
}
