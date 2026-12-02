import mongoose from "mongoose";

import { AgendaNotification } from "../models/AgendaNotification.js";
import { PushDevice } from "../models/PushDevice.js";
import { publishOwnerUpdate } from "./realtime.js";

type AgendaNotificationInput = {
  category: "appointments" | "availability" | "customers";
  type:
    | "appointment_added"
    | "appointment_updated"
    | "appointment_rescheduled"
    | "appointment_deleted"
    | "availability_blocked"
    | "availability_unblocked";
  title: string;
  body: string;
  petName?: string;
  tutorName?: string;
  date?: string;
  time?: string;
  serviceName?: string;
  reason?: string;
};

type PushTicket = { status?: string; details?: { error?: string } };

async function sendPushNotifications(
  ownerId: mongoose.Types.ObjectId,
  notification: { _id: mongoose.Types.ObjectId } & AgendaNotificationInput,
) {
  const devices = await PushDevice.find({ ownerId }).select("expoPushToken").lean();
  if (devices.length === 0) return;

  for (let index = 0; index < devices.length; index += 100) {
    const batch = devices.slice(index, index + 100);
    const messages = batch.map(({ expoPushToken }) => ({
      to: expoPushToken,
      title: notification.title,
      body: notification.body,
      sound: "default",
      priority: "high",
      channelId: "agenda-updates",
      data: {
        notificationId: notification._id.toString(),
        category: notification.category,
        type: notification.type,
      },
    }));

    const response = await fetch("https://exp.host/--/api/v2/push/send", {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Accept-encoding": "gzip, deflate",
        "Content-Type": "application/json",
      },
      body: JSON.stringify(messages),
    });
    if (!response.ok) continue;

    const result = (await response.json()) as { data?: PushTicket[] };
    const invalidTokens = batch.flatMap((device, ticketIndex) => {
      const ticket = result.data?.[ticketIndex];
      return ticket?.status === "error" && ticket.details?.error === "DeviceNotRegistered"
        ? [device.expoPushToken]
        : [];
    });
    if (invalidTokens.length) {
      await PushDevice.deleteMany({ ownerId, expoPushToken: { $in: invalidTokens } });
    }
  }
}

export async function createAgendaNotification(
  ownerId: mongoose.Types.ObjectId,
  input: AgendaNotificationInput,
) {
  const notification = await AgendaNotification.create({ ownerId, ...input });
  publishOwnerUpdate(ownerId, [input.category, "notifications"], notification._id.toString());

  void sendPushNotifications(ownerId, {
    _id: notification._id,
    ...input,
  }).catch(() => undefined);

  return notification;
}
