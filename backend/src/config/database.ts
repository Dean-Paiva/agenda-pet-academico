import mongoose from "mongoose";

import { env } from "./env.js";

export async function connectToDatabase() {
  await mongoose.connect(env.mongoUri, {
    dbName: env.mongoDatabase,
    serverSelectionTimeoutMS: 10_000,
    maxPoolSize: 10,
    minPoolSize: 0,
    maxIdleTimeMS: 30_000,
  });
  console.info("MongoDB connected");
}

export async function disconnectFromDatabase() {
  await mongoose.disconnect();
}
