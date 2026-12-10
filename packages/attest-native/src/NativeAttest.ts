import type { TurboModule } from "react-native";
import { TurboModuleRegistry } from "react-native";
import { AttestError } from "./errors";

export type AttestationMode = "real" | "mock";

/**
 * Bridge encoding: every `body` crossing the bridge is the base64 of the exact bytes
 * (a string is base64 of its UTF-8 bytes). The public client takes `Uint8Array | string`.
 */
export interface SignRequestInput {
  method: string;
  path: string;
  /** base64 of the exact request bytes */
  body: string;
}

export interface ConfigureOptions {
  baseUrl: string;
  /** "real" | "mock" (AttestationMode). Typed `string` because codegen rejects union types in object structs. */
  mode: string;
  androidCloudProjectNumber?: string;
}

export interface Spec extends TurboModule {
  configure(options: ConfigureOptions): Promise<void>;
  isSupported(): Promise<boolean>;
  attest(): Promise<void>;
  resetKey(): Promise<void>;
  // `Object` (not `object`) is what the React Native codegen spec parser accepts here.
  // eslint-disable-next-line @typescript-eslint/no-wrapper-object-types
  signRequest(req: SignRequestInput): Promise<Object>;
  /** Tests only. `body` is base64 of the exact bytes. */
  computeHashHexForTest(method: string, path: string, nonce: string, body: string): Promise<string>;
}

let cached: Spec | undefined;

/** Lazy: the native module is looked up on first use, so importing this file never throws. */
export function getAttestModule(): Spec {
  if (cached) {
    return cached;
  }
  try {
    cached = TurboModuleRegistry.getEnforcing<Spec>("Attest");
  } catch {
    throw new AttestError(
      "E_UNSUPPORTED",
      '@attest-toolkit/native: native module "Attest" is not linked',
    );
  }
  return cached;
}
