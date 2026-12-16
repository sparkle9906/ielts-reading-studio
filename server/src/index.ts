import dns from "node:dns";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { createAppServer } from "./app.ts";
import { GenerateJobManager } from "./jobs.ts";
import { PushScheduler } from "./scheduler.ts";
import { CloudStore } from "./store.ts";

// GCP 机器无公网 IPv6 出口，关闭 Happy Eyeballs 并优先 IPv4 以免 Node fetch 触发 ETIMEDOUT
dns.setDefaultResultOrder("ipv4first");
net.setDefaultAutoSelectFamily(false);

function loadEnvFile(envPath: string): void {
  if (!fs.existsSync(envPath)) return;
  const lines = fs.readFileSync(envPath, "utf-8").split("\n");
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    const val = line.slice(eq + 1).trim();
    if (!(key in process.env)) {
      process.env[key] = val;
    }
  }
}

loadEnvFile(path.resolve(process.cwd(), ".env"));

const PORT = Number(process.env.PORT ?? 8787);
const HOST = process.env.HOST ?? "127.0.0.1";
const DATA_DIR = path.resolve(process.env.DATA_DIR ?? "./data");
const SYNC_TOKEN = (process.env.SYNC_TOKEN ?? "").trim();

if (!SYNC_TOKEN) {
  console.error("ERROR: SYNC_TOKEN environment variable is required.");
  process.exit(1);
}

const store = new CloudStore(DATA_DIR);
const jobs = new GenerateJobManager(store);
const scheduler = new PushScheduler(store);
const server = createAppServer({ store, jobs, syncToken: SYNC_TOKEN });

server.listen(PORT, HOST, () => {
  console.log(`[ielts-sync] listening on http://${HOST}:${PORT} (data: ${DATA_DIR})`);
  scheduler.start();
});

process.on("SIGTERM", () => {
  scheduler.stop();
  server.close(() => process.exit(0));
});
