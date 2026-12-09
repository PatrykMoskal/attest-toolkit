import { spawnSync } from "node:child_process";

const port = Number(process.argv[2] ?? process.env.PORT ?? 3001);

const list = spawnSync("lsof", ["-ti", `:${port}`], { encoding: "utf8" });
if (list.status !== 0 || !list.stdout.trim()) {
  console.log(`No process listening on port ${port}.`);
  process.exit(0);
}

for (const pid of list.stdout.trim().split("\n")) {
  if (!pid) continue;
  const killed = spawnSync("kill", [pid], { encoding: "utf8" });
  if (killed.status === 0) {
    console.log(`Stopped process ${pid} on port ${port}.`);
  }
}
