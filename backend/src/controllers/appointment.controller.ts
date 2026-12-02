import type { RequestHandler } from "express";
import mongoose from "mongoose";
import { z } from "zod";

import { Appointment } from "../models/Appointment.js";
import { Customer } from "../models/Customer.js";
import { Pet } from "../models/Pet.js";
import { resolveService } from "../services/service-catalog.js";
import { createAgendaNotification } from "../services/agenda-notifications.js";
import { publishOwnerUpdate } from "../services/realtime.js";

const dateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((value) => {
    const parsed = new Date(`${value}T00:00:00.000Z`);
    return (
      !Number.isNaN(parsed.getTime()) &&
      parsed.toISOString().slice(0, 10) === value
    );
  }, "Informe uma data válida.");

const timeSchema = z
  .string()
  .regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/, "Informe um horário válido.");

function currentSaoPauloDateTime() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date());
  const part = (type: string) => parts.find((item) => item.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}T${part("hour")}:${part("minute")}`;
}

function isPastAppointment(date: string, time: string) {
  return `${date}T${time}` <= currentSaoPauloDateTime();
}

const appointmentInputSchema = z.object({
  date: dateSchema,
  time: timeSchema,
  petName: z.string().trim().min(1).max(80),
  ownerName: z.string().trim().min(1).max(120),
  serviceName: z.string().trim().min(1).max(80),
  price: z.number().min(0).max(1000000).default(0),
  customerId: z.string().optional(),
  petId: z.string().optional(),
  ownerPhone: z.string().trim().max(30).refine(
    (value) => !value || /^\(\d{2}\) \d{4,5}-\d{4}$/.test(value),
    "Informe um telefone com DDD e 10 ou 11 dÃ­gitos.",
  ).default(""),
  petBreed: z.string().trim().max(80).default(""),
}).superRefine((value, context) => {
  if (isPastAppointment(value.date, value.time)) {
    context.addIssue({
      code: "custom",
      path: ["time"],
      message: "NÃ£o Ã© possÃ­vel agendar em uma data ou horÃ¡rio que jÃ¡ passou.",
    });
  }
  if (Boolean(value.customerId) !== Boolean(value.petId)) {
    context.addIssue({ code: "custom", message: "Selecione o tutor e o pet juntos." });
  }
});

const rescheduleSchema = z.object({ date: dateSchema, time: timeSchema }).superRefine(
  (value, context) => {
    if (isPastAppointment(value.date, value.time)) {
      context.addIssue({
        code: "custom",
        path: ["time"],
        message: "NÃ£o Ã© possÃ­vel agendar em uma data ou horÃ¡rio que jÃ¡ passou.",
      });
    }
  },
);

function ownerObjectId(userId: string) {
  return new mongoose.Types.ObjectId(userId);
}

function parseObjectId(value: string | string[] | undefined) {
  const id = Array.isArray(value) ? value[0] : value;
  return id && mongoose.Types.ObjectId.isValid(id) ? new mongoose.Types.ObjectId(id) : null;
}

function normalizeName(value: string) {
  return value.trim().replace(/\s+/g, " ").toLocaleLowerCase("pt-BR");
}

async function resolveAppointmentRelations(
  ownerId: mongoose.Types.ObjectId,
  input: z.infer<typeof appointmentInputSchema>,
) {
  const customerName = input.ownerName.trim().replace(/\s+/g, " ");
  const petName = input.petName.trim().replace(/\s+/g, " ");
  const customer = input.customerId
    ? await Customer.findOne({ _id: input.customerId, ownerId })
    : await Customer.findOneAndUpdate(
    { ownerId, normalizedName: normalizeName(customerName) },
    {
      $set: { name: customerName, ...(input.ownerPhone ? { phone: input.ownerPhone } : {}) },
      $setOnInsert: { ownerId, normalizedName: normalizeName(customerName) },
    },
    { upsert: true, new: true, setDefaultsOnInsert: true, runValidators: true },
  );
  if (!customer) throw new Error("Tutor nao encontrado para esta loja.");
  const pet = input.petId
    ? await Pet.findOne({ _id: input.petId, customerId: customer._id, ownerId })
    : await Pet.findOneAndUpdate(
    {
      ownerId,
      customerId: customer._id,
      normalizedName: normalizeName(petName),
    },
    {
      $set: { name: petName, ...(input.petBreed ? { breed: input.petBreed } : {}) },
      $setOnInsert: {
        ownerId,
        customerId: customer._id,
        normalizedName: normalizeName(petName),
        species: "Cão",
      },
    },
    { upsert: true, new: true, setDefaultsOnInsert: true, runValidators: true },
  );
  if (!pet) throw new Error("Pet nao encontrado para este tutor.");
  const service = await resolveService(ownerId, input.serviceName);

  return { customer, pet, service, customerName, petName };
}

function serializeAppointment(appointment: {
  _id: mongoose.Types.ObjectId;
  customerId: mongoose.Types.ObjectId;
  date: string;
  time: string;
  petName: string;
  petBreed: string;
  customerName: string;
  customerPhone?: string;
  serviceName: string;
  price?: number;
  status: string;
}) {
  return {
    id: appointment._id.toString(),
    customerId: appointment.customerId.toString(),
    date: appointment.date,
    time: appointment.time,
    pet: appointment.petName,
    breed: appointment.petBreed || "Sem raça informada",
    owner: appointment.customerName,
    phone: appointment.customerPhone ?? "",
    service: appointment.serviceName,
    price: appointment.price ?? 0,
    status: appointment.status,
    color: "#FFD94B",
  };
}

export const listAppointments: RequestHandler = async (request, response) => {
  const querySchema = z.object({ date: dateSchema.optional() });
  const query = querySchema.parse(request.query);
  const appointments = await Appointment.find({
    ownerId: ownerObjectId(request.owner!.userId),
    ...(query.date ? { date: query.date } : {}),
  })
    .select("_id customerId date time petName petBreed customerName customerPhone serviceName price status")
    .sort({ date: 1, time: 1 })
    .limit(500)
    .lean();
  response.json(
    appointments.map((appointment) =>
      serializeAppointment(
        appointment as unknown as Parameters<typeof serializeAppointment>[0],
      ),
    ),
  );
};

export const createAppointment: RequestHandler = async (request, response) => {
  const input = appointmentInputSchema.parse(request.body);
  const ownerId = ownerObjectId(request.owner!.userId);
  const relations = await resolveAppointmentRelations(ownerId, input);
  const appointment = await Appointment.create({
    ownerId,
    customerId: relations.customer._id,
    petId: relations.pet._id,
    serviceId: relations.service._id,
    customerName: relations.customerName,
    customerPhone: relations.customer.phone || input.ownerPhone,
    petName: relations.petName,
    petBreed: relations.pet.breed,
    serviceName: relations.service.name,
    price: input.price,
    date: input.date,
    time: input.time,
    status: "Aguardando",
  });

  await createAgendaNotification(ownerId, {
    category: "appointments", type: "appointment_added", title: "Novo agendamento",
    body: `${appointment.petName} · Tutor: ${appointment.customerName} · ${appointment.date} às ${appointment.time} · ${appointment.serviceName}`,
    petName: appointment.petName, tutorName: appointment.customerName,
    date: appointment.date, time: appointment.time, serviceName: appointment.serviceName,
  });
  publishOwnerUpdate(ownerId, ["customers"]);

  response.status(201).json(serializeAppointment(appointment));
};

export const updateAppointment: RequestHandler = async (request, response) => {
  const input = appointmentInputSchema.parse(request.body);
  const ownerId = ownerObjectId(request.owner!.userId);
  const appointmentId = parseObjectId(request.params.id);
  if (!appointmentId) {
    response.status(400).json({ message: "Identificador inválido." });
    return;
  }
  const relations = await resolveAppointmentRelations(ownerId, input);
  const appointment = await Appointment.findOneAndUpdate(
    { _id: appointmentId, ownerId },
    {
      $set: {
        customerId: relations.customer._id,
        petId: relations.pet._id,
        serviceId: relations.service._id,
        customerName: relations.customerName,
        customerPhone: relations.customer.phone || input.ownerPhone,
        petName: relations.petName,
        petBreed: relations.pet.breed,
        serviceName: relations.service.name,
        price: input.price,
        date: input.date,
        time: input.time,
      },
    },
    { new: true, runValidators: true },
  );

  if (!appointment) {
    response.status(404).json({ message: "Agendamento não encontrado." });
    return;
  }
  await createAgendaNotification(ownerId, {
    category: "appointments", type: "appointment_updated", title: "Agendamento atualizado",
    body: `${appointment.petName} · Tutor: ${appointment.customerName} · ${appointment.date} às ${appointment.time} · ${appointment.serviceName}`,
    petName: appointment.petName, tutorName: appointment.customerName,
    date: appointment.date, time: appointment.time, serviceName: appointment.serviceName,
  });
  publishOwnerUpdate(ownerId, ["customers"]);
  response.json(serializeAppointment(appointment));
};

export const updateAppointmentStatus: RequestHandler = async (request, response) => {
  const input = z.object({ status: z.enum(["Aguardando", "Em andamento", "Concluído"]) }).parse(request.body);
  const appointmentId = parseObjectId(request.params.id);
  if (!appointmentId) {
    response.status(400).json({ message: "Identificador inválido." });
    return;
  }
  const ownerId = ownerObjectId(request.owner!.userId);
  const appointment = await Appointment.findOneAndUpdate(
    { _id: appointmentId, ownerId },
    { $set: { status: input.status } },
    { new: true, runValidators: true },
  );
  if (!appointment) {
    response.status(404).json({ message: "Agendamento não encontrado." });
    return;
  }
  publishOwnerUpdate(ownerId, ["appointments"]);
  response.json(serializeAppointment(appointment));
};

export const rescheduleAppointment: RequestHandler = async (
  request,
  response,
) => {
  const input = rescheduleSchema.parse(request.body);
  const appointmentId = parseObjectId(request.params.id);
  if (!appointmentId) {
    response.status(400).json({ message: "Identificador inválido." });
    return;
  }
  const appointment = await Appointment.findOneAndUpdate(
    {
      _id: appointmentId,
      ownerId: ownerObjectId(request.owner!.userId),
    },
    { $set: input },
    { new: true, runValidators: true },
  );

  if (!appointment) {
    response.status(404).json({ message: "Agendamento não encontrado." });
    return;
  }
  const ownerId = ownerObjectId(request.owner!.userId);
  await createAgendaNotification(ownerId, {
    category: "appointments", type: "appointment_rescheduled", title: "Agendamento remarcado",
    body: `${appointment.petName} · Tutor: ${appointment.customerName} · ${appointment.date} às ${appointment.time} · ${appointment.serviceName}`,
    petName: appointment.petName, tutorName: appointment.customerName,
    date: appointment.date, time: appointment.time, serviceName: appointment.serviceName,
  });
  response.json(serializeAppointment(appointment));
};

export const deleteAppointment: RequestHandler = async (request, response) => {
  const appointmentId = parseObjectId(request.params.id);
  if (!appointmentId) {
    response.status(400).json({ message: "Identificador inválido." });
    return;
  }
  const ownerId = ownerObjectId(request.owner!.userId);
  const appointment = await Appointment.findOneAndDelete({
    _id: appointmentId,
    ownerId,
  });

  if (!appointment) {
    response.status(404).json({ message: "Agendamento não encontrado." });
    return;
  }
  await createAgendaNotification(ownerId, {
    category: "appointments", type: "appointment_deleted", title: "Agendamento excluído",
    body: `${appointment.petName} · Tutor: ${appointment.customerName} · ${appointment.date} às ${appointment.time} · ${appointment.serviceName}`,
    petName: appointment.petName, tutorName: appointment.customerName,
    date: appointment.date, time: appointment.time, serviceName: appointment.serviceName,
  });
  response.status(204).end();
};
