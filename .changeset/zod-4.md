---
"@attest-toolkit/core": major
---

Core now depends on zod 4 (`^4.6.7`), which fixes GHSA-mrhx-c7xc-m3w5. The exported schemas (`attestServerConfigSchema`, `iosAttestBodySchema`, `verdictSchema`) are now zod 4 schemas. If you compose them with your own zod schemas, use zod 4. `verdictSchema.reasons` now accepts at most one entry per reason code. Config errors keep the same `attest: invalid config:` prefix, but some zod issue messages have new text.
