import type { Server } from "node:http";
import { timingSafeEqual } from "node:crypto";
import mongoose from "mongoose";
import { WebSocket, WebSocketServer } from "ws";

import { env } from "../config/env.js";
import { Owner } from "../models/Owner.js";

type RealtimeClient = { socket: WebSocket; ownerId: string | null };

const clients = new Set<RealtimeClient>();

function hasValidAppKey(value: unknown) {
  if (typeof value !== "string" || !value) return false;
  const provided = Buffer.from(value);
  const expected = Buffer.from(env.appAccessKey);
  return provided.length === expected.length && timingSafeEqual(provided, expected);
}

export function attachRealtimeServer(server: Server) {
  const webSocketServer = new WebSocketServer({ server, path: "/api/realtime" });

  webSocketServer.on("connection", (socket, request) => {
    const origin = request.headers.origin;
    if (origin && !env.corsOrigins.includes(origin)) {
      socket.close(1008, "Origin not allowed");
      return;
    }

    const client: RealtimeClient = { socket, ownerId: null };
    clients.add(client);
    const authenticationTimeout = setTimeout(() => socket.close(1008, "Authentication required"), 10_000);

    socket.on("message", async (message) => {
      let payload: unknown;
      try {
        payload = JSON.parse(message.toString());
      } catch {
        socket.close(1008, "Invalid authentication message");
        return;
      }

      if (client.ownerId) {
        if (typeof payload === "object" && payload !== null && "type" in payload && payload.type === "ping" && socket.readyState === WebSocket.OPEN) {
          socket.send(JSON.stringify({ type: "pong" }));
        }
        return;
      }

      if (
        typeof payload !== "object" || payload === null ||
        !("type" in payload) || payload.type !== "authenticate" ||
        !("appKey" in payload) || !hasValidAppKey(payload.appKey)
      ) {
        socket.close(1008, "Unauthorized");
        return;
      }

      try {
        const owner = await Owner.findOne({ email: env.appOwnerEmail }).select("_id");
        if (!owner) {
          socket.close(1011, "Owner unavailable");
          return;
        }
        clearTimeout(authenticationTimeout);
        client.ownerId = owner._id.toString();
        socket.send(JSON.stringify({ type: "ready" }));
      } catch {
        socket.close(1011, "Authentication failed");
      }
    });

    socket.on("close", () => {
      clearTimeout(authenticationTimeout);
      clients.delete(client);
    });
    socket.on("error", () => {
      clearTimeout(authenticationTimeout);
      clients.delete(client);
    });
  });

  return webSocketServer;
}

export function publishOwnerUpdate(ownerId: string | mongoose.Types.ObjectId, categories: string[], notificationId?: string) {
  const message = JSON.stringify({ type: "agenda_updated", categories, notificationId });
  const normalizedOwnerId = ownerId.toString();
  for (const client of clients) {
    if (client.ownerId === normalizedOwnerId && client.socket.readyState === WebSocket.OPEN) {
      client.socket.send(message);
    }
  }
}
