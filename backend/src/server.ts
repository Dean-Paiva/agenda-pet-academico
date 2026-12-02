import "dotenv/config";

import { app } from "./app.js";
import {
  connectToDatabase,
  disconnectFromDatabase,
} from "./config/database.js";
import { env } from "./config/env.js";
import { attachRealtimeServer } from "./services/realtime.js";

async function startServer() {
  await connectToDatabase();
  const server = app.listen(env.port, "0.0.0.0", () => {
    console.info(`Pet Shop Quilate API listening on port ${env.port}`);
  });
  attachRealtimeServer(server);

  async function shutdown() {
    server.close(async () => {
      await disconnectFromDatabase();
      process.exit(0);
    });
  }

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

void startServer().catch((error: unknown) => {
  console.error("[api-diagnostic]", {
    event: "startup_failed",
    errorType: error instanceof Error ? error.name : "UnknownError",
  });
  process.exit(1);
});
