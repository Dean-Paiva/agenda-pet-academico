import type { RequestHandler } from "express";
import mongoose from "mongoose";

import { Customer } from "../models/Customer.js";
import { Pet } from "../models/Pet.js";
import { Service } from "../models/Service.js";
import { z } from "zod";
import { publishOwnerUpdate } from "../services/realtime.js";

function getOwnerId(userId: string) {
  return new mongoose.Types.ObjectId(userId);
}

export const listCustomers: RequestHandler = async (request, response) => {
  const ownerId = getOwnerId(request.owner!.userId);
  const [customers, pets] = await Promise.all([
    Customer.find({ ownerId }).select("_id name email phone notes").sort({ name: 1 }).lean(),
    Pet.find({ ownerId }).select("_id customerId name breed size price species notes").sort({ name: 1 }).lean(),
  ]);
  const petsByCustomer = new Map<string, (typeof pets)[number][]>();
  for (const pet of pets) {
    const customerId = String(pet.customerId);
    const customerPets = petsByCustomer.get(customerId) ?? [];
    customerPets.push(pet);
    petsByCustomer.set(customerId, customerPets);
  }
  response.json(
    customers.map(({ _id, name, email, phone, notes }) => ({
      id: String(_id),
      name,
      email,
      phone,
      notes,
      pets: (petsByCustomer.get(String(_id)) ?? []).map((pet) => ({
        id: String(pet._id),
        name: pet.name,
        breed: pet.breed,
        size: pet.size ?? "Medio",
        price: pet.price ?? 0,
        species: pet.species,
        notes: pet.notes,
      })),
    })),
  );
};

const customerInputSchema = z.object({
  name: z.string().trim().min(2).max(120),
  phone: z.string().trim().regex(/^\(\d{2}\) \d{4,5}-\d{4}$/, "Informe um telefone com DDD e 10 ou 11 dÃ­gitos."),
  notes: z.string().trim().max(1000).default(""),
  pets: z.array(z.object({
    id: z.string().optional(),
    name: z.string().trim().min(1).max(80),
    breed: z.string().trim().max(80).default(""),
    size: z.enum(["Pequeno", "Medio", "Grande"]).default("Medio"),
    price: z.number().min(0).max(1000000).default(0),
    notes: z.string().trim().max(1000).default(""),
  })).min(1).max(20),
});

export const createCustomer: RequestHandler = async (request, response) => {
  const input = customerInputSchema.parse(request.body);
  const ownerId = getOwnerId(request.owner!.userId);
  const normalizedName = input.name.trim().replace(/\s+/g, " ").toLocaleLowerCase("pt-BR");
  const existingCustomer = await Customer.findOne({ ownerId, normalizedName }).lean();
  if (existingCustomer) {
    response.status(409).json({ message: "Ja existe um tutor cadastrado com esse nome." });
    return;
  }
  const customer = await Customer.create({
    ownerId,
    name: input.name.trim().replace(/\s+/g, " "),
    normalizedName,
    phone: input.phone.trim(),
    notes: input.notes.trim(),
  });
  try {
    const pets = await Pet.insertMany(input.pets.map((pet) => ({
      ownerId,
      customerId: customer._id,
      name: pet.name.trim().replace(/\s+/g, " "),
      normalizedName: pet.name.trim().replace(/\s+/g, " ").toLocaleLowerCase("pt-BR"),
      species: "Cao",
      breed: pet.breed.trim(),
      size: pet.size,
      price: pet.price,
      notes: pet.notes.trim(),
    })), { ordered: true });
    publishOwnerUpdate(ownerId, ["customers"]);
    response.status(201).json({
      id: String(customer._id),
      name: customer.name,
      phone: customer.phone,
      notes: customer.notes,
      pets: pets.map((pet) => ({ id: String(pet._id), name: pet.name, breed: pet.breed, size: pet.size, price: pet.price, species: pet.species, notes: pet.notes })),
    });
  } catch (error) {
    await Pet.deleteMany({ ownerId, customerId: customer._id });
    await Customer.deleteOne({ _id: customer._id, ownerId });
    throw error;
  }
};

export const updateCustomer: RequestHandler = async (request, response) => {
  const input = customerInputSchema.parse(request.body);
  const ownerId = getOwnerId(request.owner!.userId);
  const customerId = Array.isArray(request.params.id)
    ? request.params.id[0]
    : request.params.id;
  if (!mongoose.Types.ObjectId.isValid(customerId)) {
    response.status(400).json({ message: "Identificador de tutor invÃ¡lido." });
    return;
  }

  const customer = await Customer.findOne({ _id: customerId, ownerId });
  if (!customer) {
    response.status(404).json({ message: "Tutor nÃ£o encontrado." });
    return;
  }
  const normalizedName = input.name.replace(/\s+/g, " ").toLocaleLowerCase("pt-BR");
  const duplicate = await Customer.findOne({
    ownerId,
    normalizedName,
    _id: { $ne: customer._id },
  }).lean();
  if (duplicate) {
    response.status(409).json({ message: "JÃ¡ existe um tutor cadastrado com esse nome." });
    return;
  }

  const petIds = input.pets.flatMap((pet) =>
    pet.id ? [pet.id] : [],
  );
  if (petIds.some((id) => !mongoose.Types.ObjectId.isValid(id))) {
    response.status(400).json({ message: "Identificador de pet invÃ¡lido." });
    return;
  }
  if (new Set(petIds).size !== petIds.length) {
    response.status(400).json({ message: "Um pet foi informado mais de uma vez." });
    return;
  }
  const ownedPetCount = await Pet.countDocuments({
    _id: { $in: petIds },
    customerId: customer._id,
    ownerId,
  });
  if (ownedPetCount !== petIds.length) {
    response.status(400).json({ message: "Um dos pets nÃ£o pertence a este tutor." });
    return;
  }

  customer.name = input.name.replace(/\s+/g, " ");
  customer.normalizedName = normalizedName;
  customer.phone = input.phone;
  customer.notes = input.notes;
  await customer.save();

  const pets = await Promise.all(input.pets.map(async (petInput) => {
    const petValues = {
      name: petInput.name.replace(/\s+/g, " "),
      normalizedName: petInput.name.replace(/\s+/g, " ").toLocaleLowerCase("pt-BR"),
      species: "CÃ£o",
      breed: petInput.breed,
      size: petInput.size,
      price: petInput.price,
      notes: petInput.notes,
    };
    if (petInput.id) {
      const pet = await Pet.findOneAndUpdate(
        { _id: petInput.id, customerId: customer._id, ownerId },
        { $set: petValues },
        { new: true, runValidators: true },
      );
      if (!pet) throw Object.assign(new Error("One of the pets no longer belongs to this customer."), { statusCode: 400 });
      return pet;
    } else {
      const pet = await Pet.create({
        ownerId,
        customerId: customer._id,
        ...petValues,
      });
      return pet;
    }
  }));

  await Pet.deleteMany({
    ownerId,
    customerId: customer._id,
    _id: { $nin: pets.map((pet) => pet._id) },
  });

  publishOwnerUpdate(ownerId, ["customers"]);

  response.json({
    id: String(customer._id),
    name: customer.name,
    phone: customer.phone,
    notes: customer.notes,
    pets: pets.map((pet) => ({
      id: String(pet._id),
      name: pet.name,
      breed: pet.breed,
      size: pet.size,
      price: pet.price,
      species: pet.species,
      notes: pet.notes,
    })),
  });
};

export const deleteCustomer: RequestHandler = async (request, response) => {
  const ownerId = getOwnerId(request.owner!.userId);
  const customerId = Array.isArray(request.params.id)
    ? request.params.id[0]
    : request.params.id;
  if (!mongoose.Types.ObjectId.isValid(customerId)) {
    response.status(400).json({ message: "Identificador de tutor invÃ¡lido." });
    return;
  }

  const customer = await Customer.findOneAndDelete({ _id: customerId, ownerId });
  if (!customer) {
    response.status(404).json({ message: "Tutor nÃ£o encontrado." });
    return;
  }

  await Pet.deleteMany({ ownerId, customerId: customer._id });
  publishOwnerUpdate(ownerId, ["customers"]);
  response.status(204).end();
};

export const listPets: RequestHandler = async (request, response) => {
  const pets = await Pet.find({ ownerId: getOwnerId(request.owner!.userId) })
    .select("_id name breed species size price customerId")
    .populate("customerId", "name")
    .sort({ name: 1 })
    .lean();
  response.json(
    pets.map(({ _id, name, breed, species, size, price, customerId }) => ({
      id: String(_id),
      name,
      breed,
      species,
      size: size ?? "Medio",
      price: price ?? 0,
      customer: customerId,
    })),
  );
};

export const listServices: RequestHandler = async (request, response) => {
  const services = await Service.find({
    ownerId: getOwnerId(request.owner!.userId),
    active: true,
  })
    .select("_id name slug durationMinutes price")
    .sort({ name: 1 })
    .lean();
  response.json(
    services.map(({ _id, name, slug, durationMinutes, price }) => ({
      id: String(_id),
      name,
      slug,
      durationMinutes,
      price,
    })),
  );
};
