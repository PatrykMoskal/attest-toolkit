import type { AttestServerConfig } from "attest-core";
import type { AppleVerifierConfig } from "attest-apple";

export function parseAppleAppId(appId?: string): {
  teamIdentifier: string;
  bundleIdentifier: string;
} {
  if (!appId) {
    return {
      teamIdentifier: process.env.APPLE_TEAM_ID ?? "",
      bundleIdentifier: process.env.APPLE_BUNDLE_ID ?? "com.example.app",
    };
  }
  const dot = appId.indexOf(".");
  if (dot === -1) {
    return { teamIdentifier: "", bundleIdentifier: appId };
  }
  return {
    teamIdentifier: appId.slice(0, dot),
    bundleIdentifier: appId.slice(dot + 1),
  };
}

export function appleVerifierConfig(
  config: AttestServerConfig,
): AppleVerifierConfig {
  const ids = parseAppleAppId(config.apple?.appIds?.[0]);
  return {
    appIds: config.apple?.appIds ?? [],
    bundleIdentifier: ids.bundleIdentifier,
    teamIdentifier: ids.teamIdentifier,
    allowDevelopmentEnvironment:
      config.apple?.allowDevelopmentEnvironment ??
      config.allowDevelopmentEnvironment,
  };
}