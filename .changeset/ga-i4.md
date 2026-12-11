---
"@attest-toolkit/store-redis": patch
---

Redis keys no longer use the `{attest}` hash tag: `${prefix}nonce:<n>`, `${prefix}key:<id>`, `${prefix}rl:<key>`. This layout replaces the rc.0 layout (`${prefix}{attest}:...`) and its migration steps; ignore the rc.0 changelog migration notes. Existing rc.0 keys are not migrated, so devices re-attest; in-flight nonces expire. Expect a burst of re-attestation, which counts against `registerPerIpPerMinute`.

Upgrading from rc.0 needs a stop-the-world cutover, because the two layouts cannot read each other's nonces (a mixed fleet gives 403 `NONCE_UNKNOWN`). In this order:

1. Stop or drain every rc.0 instance.
2. Delete the rc.0 hash-tagged keys (`SCAN MATCH '<prefix>{attest}:*'` plus `UNLINK`; they have no TTL by default) and any untagged `<prefix>key:*` records left from before rc.0 (the rc.0 migration copied them and may have kept the originals).
3. Start rc.1. Requests in flight during the cutover get 403 `NONCE_UNKNOWN`; clients must resend them.
