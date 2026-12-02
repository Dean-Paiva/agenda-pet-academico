import { AppState } from "react-native";
import { getRealtimeConnectionConfig } from "@/services/api";

type AgendaUpdate = { categories: string[]; notificationId?: string };
type RealtimeState = "connected" | "disconnected";

export function subscribeAgendaRealtime(
  onUpdate: (update: AgendaUpdate) => void,
  onStateChange: (state: RealtimeState) => void = () => undefined,
) {
  const config = getRealtimeConnectionConfig();
  if (!config) return () => undefined;

  let disposed = false;
  let socket: WebSocket | null = null;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  let retryDelay = 1_000;
  let heartbeat: ReturnType<typeof setInterval> | null = null;
  let missedHeartbeats = 0;

  const connect = () => {
    if (disposed || AppState.currentState !== "active") return;
    socket = new WebSocket(config.url);
    socket.onopen = () => {
      retryDelay = 1_000;
      socket?.send(JSON.stringify({ type: "authenticate", appKey: config.appKey }));
    };
    socket.onmessage = (event) => {
      try {
        const message = JSON.parse(String(event.data)) as { type?: string; categories?: string[]; notificationId?: string };
        if (message.type === "ready") {
          onStateChange("connected");
          onUpdate({ categories: ["appointments", "availability", "customers", "notifications"] });
          missedHeartbeats = 0;
          if (heartbeat) clearInterval(heartbeat);
          heartbeat = setInterval(() => {
            if (!socket || socket.readyState !== WebSocket.OPEN) return;
            missedHeartbeats += 1;
            if (missedHeartbeats > 2) {
              socket.close();
              return;
            }
            socket.send(JSON.stringify({ type: "ping" }));
          }, 20_000);
        } else if (message.type === "pong") {
          missedHeartbeats = 0;
        }
        if (message.type === "agenda_updated" && Array.isArray(message.categories)) {
          onUpdate({ categories: message.categories, notificationId: message.notificationId });
        }
      } catch {
        // Ignore malformed server messages and keep the connection alive.
      }
    };
    socket.onclose = () => {
      onStateChange("disconnected");
      if (heartbeat) clearInterval(heartbeat);
      heartbeat = null;
      socket = null;
      if (disposed || AppState.currentState !== "active") return;
      retryTimer = setTimeout(connect, retryDelay);
      retryDelay = Math.min(retryDelay * 2, 30_000);
    };
    socket.onerror = () => socket?.close();
  };

  const appStateSubscription = AppState.addEventListener("change", (state) => {
    if (state === "active") {
      onUpdate({ categories: ["appointments", "availability", "customers", "notifications"] });
      if (!socket) connect();
    } else {
      onStateChange("disconnected");
      if (retryTimer) clearTimeout(retryTimer);
      retryTimer = null;
      if (heartbeat) clearInterval(heartbeat);
      heartbeat = null;
      socket?.close();
      socket = null;
    }
  });

  connect();
  return () => {
    disposed = true;
    appStateSubscription.remove();
    if (retryTimer) clearTimeout(retryTimer);
    if (heartbeat) clearInterval(heartbeat);
    socket?.close();
    socket = null;
  };
}
