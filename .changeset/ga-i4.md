---
"@attest-toolkit/store-redis": patch
---

Redis keys no longer use the `{attest}` hash tag: `${prefix}nonce:<n>`, `${prefix}key:<id>`, `${prefix}rl:<key>`. Redis key layout changed from rc.0; existing keys are not migrated, so devices re-attest; in-flight nonces expire.
