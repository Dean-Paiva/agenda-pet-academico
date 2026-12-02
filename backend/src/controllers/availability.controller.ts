import type { RequestHandler } from "express";
import mongoose from "mongoose";
import { z } from "zod";

import { AvailabilityBlock } from "../models/AvailabilityBlock.js";
import { createAgendaNotification } from "../services/agenda-notifications.js";
import { publishOwnerUpdate } from "../services/realtime.js";

const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const timeSchema = z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/);

export const listAvailabilityBlocks: RequestHandler = async (request, response) => {
  const blocks = await AvailabilityBlock.find({
    ownerId: new mongoose.Types.ObjectId(request.owner!.userId),
  }).select("_id date time reason").sort({ date: 1, time: 1 }).lean();
  response.json(blocks.map(({ _id, date, time, reason }) => ({ id: String(_id), date, time: time ?? null, reason: reason ?? "" })));
};

export const createAvailabilityBlock: RequestHandler = async (request, response) => {
  const input = z.object({ date: dateSchema, time: timeSchema.nullish(), reason: z.string().trim().max(300).optional().default("") }).parse(request.body);
  const ownerId = new mongoose.Types.ObjectId(request.owner!.userId);
  if (!input.time) {
    await AvailabilityBlock.deleteMany({ ownerId, date: input.date, time: { $ne: null } });
  }
  const existing = await AvailabilityBlock.findOne({ ownerId, date: input.date, time: input.time ?? null }).lean();
  const block = await AvailabilityBlock.findOneAndUpdate(
    { ownerId, date: input.date, time: input.time ?? null },
    { $set: { reason: input.reason }, $setOnInsert: { ownerId, date: input.date, time: input.time ?? null } },
    { upsert: true, new: true, setDefaultsOnInsert: true },
  );

  if (!existing) {
    const dateLabel = new Intl.DateTimeFormat("pt-BR", { dateStyle: "long", timeZone: "UTC" })
      .format(new Date(`${input.date}T12:00:00.000Z`));
    const timeLabel = input.time ? ` às ${input.time}` : " (dia inteiro)";
    await createAgendaNotification(ownerId, {
      category: "availability", type: "availability_blocked", title: "Agenda bloqueada",
      body: `${dateLabel}${timeLabel}${input.reason ? ` · Motivo: ${input.reason}` : ""}`,
      date: input.date, time: input.time ?? "", reason: input.reason,
    });
  } else {
    publishOwnerUpdate(ownerId, ["availability"]);
  }

  response.status(201).json({ id: String(block._id), date: block.date, time: block.time ?? null, reason: block.reason ?? "" });
};

export const deleteAvailabilityBlock: RequestHandler = async (request, response) => {
  const id = Array.isArray(request.params.id) ? request.params.id[0] : request.params.id;
  if (!mongoose.Types.ObjectId.isValid(id)) {
    response.status(400).json({ message: "Identificador invalido." });
    return;
  }
  const ownerId = new mongoose.Types.ObjectId(request.owner!.userId);
  const block = await AvailabilityBlock.findOneAndDelete({
    _id: id,
    ownerId,
  });
  if (block) {
    if (!block.time) {
      await AvailabilityBlock.deleteMany({ ownerId, date: block.date });
    }
    await createAgendaNotification(ownerId, {
      category: "availability", type: "availability_unblocked", title: "Bloqueio removido",
      body: `${block.date}${block.time ? ` às ${block.time}` : " (dia inteiro)"}${block.reason ? ` · Motivo: ${block.reason}` : ""}`,
      date: block.date, time: block.time ?? "", reason: block.reason ?? "",
    });
  }
  response.status(204).end();
};
