import { attestRawBodyVerify } from "@attest-toolkit/middleware-express";
import express from "express";

const app = express();
// A global parser must keep the raw bytes, or attest() denies with HASH_MISMATCH.
app.use(express.json({ verify: attestRawBodyVerify }));
