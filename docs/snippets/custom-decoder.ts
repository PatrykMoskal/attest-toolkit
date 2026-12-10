import { AttestDependencyError } from "attest-core";
import { createPlayIntegrityDecodeHooks, type PlayIntegrityPayload } from "attest-google";

declare function callMyDecoder(token: string): Promise<PlayIntegrityPayload>;

// A plain Error from the hook means the token is bad: the request is denied.
// An AttestDependencyError means your decoder is down: the server answers 503.
export const googleHooks = createPlayIntegrityDecodeHooks(async (token) => {
  try {
    return await callMyDecoder(token);
  } catch (cause) {
    throw new AttestDependencyError("decoder unavailable", { cause });
  }
});
