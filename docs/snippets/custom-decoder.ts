import { AttestDependencyError } from "@attest-toolkit/core";
import { createPlayIntegrityDecodeHooks, type PlayIntegrityPayload } from "@attest-toolkit/google";

declare function callMyDecoder(token: string): Promise<PlayIntegrityPayload>;
declare function isDecoderOutage(e: unknown): boolean;

// A plain Error from the hook means the token is bad: the request is denied.
// An AttestDependencyError means your decoder is down: the server answers 503.
export const googleHooks = createPlayIntegrityDecodeHooks(async (token) => {
  try {
    return await callMyDecoder(token);
  } catch (cause) {
    // Wrap only outages. A token rejection stays a plain Error, which means deny.
    if (isDecoderOutage(cause)) {
      throw new AttestDependencyError("decoder unavailable", { cause });
    }
    throw cause;
  }
});
