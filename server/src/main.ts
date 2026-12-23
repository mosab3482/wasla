import { createServer } from "node:http";
import { ensureShowcase } from "./api/showcase.ts";
import { createApp } from "./app.ts";
import { loadConfig } from "./config.ts";
import { log, reason } from "./lib/log.ts";
import { startServices } from "./services.ts";

/** Shorter than the 10 seconds Docker waits before it kills a container. */
const SHUTDOWN_MS = 8_000;

async function main(): Promise<void> {
  const config = loadConfig(process.env);
  const services = await startServices(config);
  await ensureShowcase();

  const server = createServer(createApp(services));
  server.listen(config.port, () => log("info", "Wasla is running", { url: config.publicUrl.href, port: config.port }));

  let stopping = false;
  const stop = (signal: string) => {
    if (stopping) return;
    stopping = true;
    log("info", "Stopping", { signal });
    setTimeout(() => process.exit(1), SHUTDOWN_MS).unref();
    // Finish open requests, end live streams, then store the last clicks.
    server.close(() => void services.close().then(() => process.exit(0)));
    setTimeout(() => server.closeAllConnections(), 1_000).unref();
  };
  process.on("SIGTERM", stop);
  process.on("SIGINT", stop);
}

main().catch((error) => {
  log("error", "Could not start", { reason: reason(error) });
  process.exit(1);
});
