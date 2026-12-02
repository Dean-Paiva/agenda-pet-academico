import mongoose from "mongoose";

import { Service } from "../models/Service.js";

const defaultServices = [
  { name: "Banho e tosa", slug: "banho-e-tosa", durationMinutes: 90 },
  { name: "Tosa higiênica", slug: "tosa-higienica", durationMinutes: 30 },
  { name: "Banho", slug: "banho", durationMinutes: 60 },
  { name: "Corte de unha", slug: "corte-de-unha", durationMinutes: 15 },
];

function normalizeSlug(name: string) {
  return name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

export async function ensureDefaultServices(ownerId: mongoose.Types.ObjectId) {
  await Service.bulkWrite(
    defaultServices.map((service) => ({
      updateOne: {
        filter: { ownerId, slug: service.slug },
        update: { $setOnInsert: { ownerId, ...service, price: 0 } },
        upsert: true,
      },
    })),
    { ordered: false },
  );
}

export async function resolveService(ownerId: mongoose.Types.ObjectId, name: string) {
  const trimmedName = name.trim();
  const slug = normalizeSlug(trimmedName);
  const defaultService = defaultServices.find(
    (service) => service.slug === slug,
  );

  return Service.findOneAndUpdate(
    { ownerId, slug },
    {
      $setOnInsert: {
        ownerId,
        name: defaultService?.name ?? trimmedName,
        slug,
        durationMinutes: defaultService?.durationMinutes ?? 30,
        price: 0,
        active: true,
      },
    },
    { upsert: true, new: true, setDefaultsOnInsert: true, runValidators: true },
  );
}
