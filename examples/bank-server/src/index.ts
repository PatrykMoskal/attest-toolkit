import { createBankServer } from "./app.js";

const port = Number(process.env.PORT ?? 3001);

let bank: ReturnType<typeof createBankServer>;
try {
  bank = createBankServer(process.env);
} catch (err) {
  console.error(err instanceof Error ? err.message : "invalid configuration");
  process.exit(1);
}

const server = bank.app.listen(port, () => {
  console.log(`bank-server listening on :${port} (attest mode=${bank.mode})`);
});

server.on("error", (err: NodeJS.ErrnoException) => {
  if (err.code === "EADDRINUSE") {
    console.error(`Port ${port} is already in use. Stop the other process or set PORT.`);
  } else {
    console.error(err);
  }
  process.exit(1);
});
