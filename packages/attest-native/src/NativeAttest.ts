import type { TurboModule } from "react-native";
import { NativeModules, TurboModuleRegistry } from "react-native";

export type AttestationMode = "real" | "mock";

export interface SignRequestInput {
  method: string;
  path: string;
  body: string;
}

export interface ConfigureOptions {
  baseUrl: string;
  mode: AttestationMode;
  androidCloudProjectNumber?: string;
}

export interface Spec extends TurboModule {
  configure(options: ConfigureOptions): Promise<void>;
  isSupported(): Promise<boolean>;
  attest(): Promise<void>;
  // `Object` (not `object`) is what the React Native codegen spec parser accepts here.
  // eslint-disable-next-line @typescript-eslint/no-wrapper-object-types
  signRequest(req: SignRequestInput): Promise<Object>;
  computeHashHex(method: string, path: string, nonce: string, body: string): Promise<string>;
}

function loadAttestModule(): Spec {
  const turbo = TurboModuleRegistry.get<Spec>("Attest");
  if (turbo) {
    return turbo;
  }
  const legacy = NativeModules.Attest as Spec | undefined;
  if (legacy) {
    return legacy;
  }
  throw new Error('attest-native: link the native module "Attest" (see examples/bank-host)');
}

const AttestModule = loadAttestModule();

export default AttestModule;
