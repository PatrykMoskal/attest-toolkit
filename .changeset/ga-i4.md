---
"@attest-toolkit/store-redis": patch
---

Redis keys no longer use the `{attest}` hash tag: `${prefix}nonce:<n>`, `${prefix}key:<id>`, `${prefix}rl:<key>`. This layout replaces the rc.0 layout (`${prefix}{attest}:...`) and its migration steps; ignore the rc.0 changelog migration notes. Existing rc.0 keys are not migrated, so devices re-attest; in-flight nonces expire. rc.0 key records have no TTL by default, so delete them after upgrading: `SCAN MATCH '<prefix>{attest}:*'` plus `UNLINK`. Expect a burst of re-attestation, which counts against `registerPerIpPerMinute`.

Upgrading from rc.0 needs a stop-the-world cutover: stop or drain every rc.0 instance before starting rc.1, because the two layouts cannot read each other's nonces (a mixed fleet gives 403 `NONCE_UNKNOWN`). Before starting rc.1, delete any untagged `<prefix>key:*` records left from before rc.0 (the rc.0 migration copied them and may have kept the originals), as well as the rc.0 hash-tagged keys.
