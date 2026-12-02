import type { RequestHandler } from "express";
import mongoose from "mongoose";
import { z } from "zod";

import { AgendaNotification } from "../models/AgendaNotification.js";
import { PushDevice } from "../models/PushDevice.js";
import { publishOwnerUpdate } from "../services/realtime.js";

const ownerIdFrom = (userId: string) => new mongoose.Types.ObjectId(userId);

export const registerPushDevice: RequestHandler = async (request, response) => {
  const input = z.object({
    expoPushToken: z.string().min(20).max(200),
    platform: z.enum(["ios", "android"]),
  }).parse(request.body);
  const ownerId = ownerIdFrom(request.owner!.userId);
  await PushDevice.findOneAndUpdate(
    { expoPushToken: input.expoPushToken },
    { $set: { ownerId, platform: input.platform, lastRegisteredAt: new Date() } },
    { upsert: true, new: true, setDefaultsOnInsert: true },
  );
  response.status(204).end();
};

export const listNotifications: RequestHandler = async (request, response) => {
  const limit = z.coerce.number().int().min(1).max(100).default(100).parse(request.query.limit);
  const rows = await AgendaNotification.find({ ownerId: ownerIdFrom(request.owner!.userId) })
    .sort({ createdAt: -1 }).limit(limit).lean();
  response.json(rows.map((row) => ({
    id: String(row._id), type: row.type, category: row.category, title: row.title,
    body: row.body, petName: row.petName, tutorName: row.tutorName, date: row.date,
    time: row.time, serviceName: row.serviceName, reason: row.reason,
    readAt: row.readAt?.toISOString() ?? null, createdAt: row.createdAt.toISOString(),
  })));
};

export const markNotificationRead: RequestHandler = async (request, response) => {
  const id = Array.isArray(request.params.id) ? request.params.id[0] : request.params.id;
  if (!mongoose.Types.ObjectId.isValid(id)) {
    response.status(400).json({ message: "Identificador inválido." });
    return;
  }
  const ownerId = ownerIdFrom(request.owner!.userId);
  const result = await AgendaNotification.updateOne(
    { _id: id, ownerId, readAt: null },
    { $set: { readAt: new Date() } },
  );
  if (result.modifiedCount) publishOwnerUpdate(ownerId, ["notifications"]);
  response.status(204).end();
};

export const markAllNotificationsRead: RequestHandler = async (request, response) => {
  const ownerId = ownerIdFrom(request.owner!.userId);
  const result = await AgendaNotification.updateMany(
    { ownerId, readAt: null },
    { $set: { readAt: new Date() } },
  );
  if (result.modifiedCount) publishOwnerUpdate(ownerId, ["notifications"]);
  response.status(204).end();
};
