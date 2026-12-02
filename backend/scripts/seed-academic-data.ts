import "dotenv/config";

import mongoose from "mongoose";

import { env } from "../src/config/env.js";
import { Appointment } from "../src/models/Appointment.js";
import { Customer } from "../src/models/Customer.js";
import { Owner } from "../src/models/Owner.js";
import { Pet } from "../src/models/Pet.js";
import { PushDevice } from "../src/models/PushDevice.js";
import { Service } from "../src/models/Service.js";
import { ensureDefaultServices } from "../src/services/service-catalog.js";

const expectedMongoHost = "agendaacademico.0pdxhze.mongodb.net";
const expectedDatabase = "Agenda_Acadêmico";
const markerPrefix = "[agenda-pet-academico-seed-v1:";
const appointmentStatuses = ["Aguardando", "Em andamento", "Concluído"] as const;
const appointmentMarkers = Array.from(
  { length: 50 },
  (_, index) => `${markerPrefix}appointment:${String(index + 1).padStart(2, "0")}]`,
);

const tutors = [
  "Ana Clara Souza", "Bruno Almeida", "Camila Oliveira", "Daniel Ferreira",
  "Eduarda Santos", "Felipe Costa", "Gabriela Lima", "Henrique Carvalho",
  "Isabela Rodrigues", "João Pedro Martins", "Karina Barbosa", "Leonardo Gomes",
  "Mariana Ribeiro", "Nicolas Araújo", "Olivia Nascimento", "Pedro Henrique Dias",
  "Queila Moreira", "Rafael Teixeira", "Sofia Cardoso", "Thiago Monteiro",
];

const petNames = [
  "Luna", "Pipoca", "Tobias", "Amora", "Bento", "Mel", "Nino", "Cacau", "Chico", "Jade",
  "Theo", "Nala", "Zeca", "Belinha", "Fred", "Mimi", "Ozzy", "Frida", "Pingo", "Kiara",
  "Romeu", "Dora", "Simba", "Paçoca", "Max", "Lola", "Tom", "Estrela", "Bidu", "Nuvem",
];

const petBreeds = [
  ["Vira-lata", "Poodle"], ["Shih-tzu"], ["Beagle", "Vira-lata"], ["Persa"],
  ["Labrador", "Golden Retriever"], ["Vira-lata"], ["Siamês", "Vira-lata"], ["Bulldog Francês"],
  ["Pinscher", "Dachshund"], ["Border Collie"], ["Vira-lata"], ["Maine Coon"],
  ["Lhasa Apso", "Vira-lata"], ["Calopsita"], ["Yorkshire Terrier"], ["Coelho Mini Lop"],
  ["Schnauzer", "Vira-lata"], ["Ragdoll"], ["Spitz Alemão"], ["Pug"],
];

const species = [
  "Cão", "Cão", "Gato", "Cão", "Cão", "Gato", "Cão", "Coelho", "Cão", "Cão",
  "Gato", "Gato", "Cão", "Ave", "Cão", "Coelho", "Cão", "Gato", "Cão", "Cão",
  "Gato", "Cão", "Cão", "Cão", "Cão", "Gato", "Cão", "Ave", "Cão", "Cão",
];

const sizes = ["Pequeno", "Medio", "Grande"] as const;
const fictionalTutorNote = "Demonstração acadêmica com dados inteiramente fictícios.";
const fictionalPetNote = "Pet fictício criado para demonstração acadêmica.";

function normalizedName(value: string) {
  return value.trim().replace(/\s+/g, " ").toLocaleLowerCase("pt-BR");
}

function saoPauloToday() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function addDays(date: string, amount: number) {
  const value = new Date(`${date}T12:00:00.000Z`);
  value.setUTCDate(value.getUTCDate() + amount);
  return value.toISOString().slice(0, 10);
}

function assertAcademicTarget() {
  let uri: URL;
  try {
    uri = new URL(env.mongoUri);
  } catch {
    throw new Error("MONGODB_URI inválida; nenhuma inserção foi iniciada.");
  }
  if (uri.hostname.toLowerCase() !== expectedMongoHost) {
    throw new Error("Host MongoDB não é o cluster acadêmico esperado; nenhuma inserção foi iniciada.");
  }
  if (env.mongoDatabase !== expectedDatabase) {
    throw new Error("Banco MongoDB não é o banco acadêmico esperado; nenhuma inserção foi iniciada.");
  }
  if (!env.appOwnerEmail) {
    throw new Error("APP_OWNER_EMAIL acadêmico não foi resolvido; nenhuma inserção foi iniciada.");
  }
}

async function runSeed() {
  assertAcademicTarget();
  await mongoose.connect(env.mongoUri, { dbName: env.mongoDatabase, serverSelectionTimeoutMS: 15_000 });

  const owner = await Owner.findOne({ email: env.appOwnerEmail }).select("_id");
  if (!owner) {
    throw new Error("Proprietário configurado não foi encontrado no banco acadêmico; nenhuma inserção foi iniciada.");
  }
  const ownerId = owner._id;

  if (process.argv.includes("--check-only")) {
    const [tutorsCount, petsCount, appointmentsCount, pushDeviceCount] = await Promise.all([
      Customer.countDocuments({ ownerId }),
      Pet.countDocuments({ ownerId }),
      Appointment.countDocuments({ ownerId }),
      PushDevice.countDocuments({ ownerId }),
    ]);
    console.log(JSON.stringify({
      academicHostVerified: true,
      academicDatabaseVerified: true,
      academicOwnerFound: true,
      existingCounts: { tutors: tutorsCount, pets: petsCount, appointments: appointmentsCount },
      registeredPushDevices: pushDeviceCount,
      insertsPerformed: false,
    }));
    return;
  }

  let insertedTutors = 0;
  let insertedPets = 0;
  let insertedAppointments = 0;

  const customers = [] as Array<{ _id: mongoose.Types.ObjectId; name: string }>;
  for (let index = 0; index < tutors.length; index += 1) {
    const name = `Acadêmico ${String(index + 1).padStart(2, "0")} — ${tutors[index]}`;
    const normalized = normalizedName(name);
    let customer = await Customer.findOne({ ownerId, normalizedName: normalized });
    if (customer) {
      if (customer.notes !== fictionalTutorNote) {
        throw new Error(`O tutor demonstrativo ${index + 1} já existe sem o marcador do seed; nenhuma alteração foi feita nele.`);
      }
    } else {
      customer = await Customer.create({
        ownerId,
        name,
        normalizedName: normalized,
        phone: `(00) 00000-${String(index + 1).padStart(4, "0")}`,
        email: "",
        notes: fictionalTutorNote,
      });
      insertedTutors += 1;
    }
    customers.push({ _id: customer._id, name: customer.name });
  }

  const pets = [] as Array<{
    _id: mongoose.Types.ObjectId;
    customerId: mongoose.Types.ObjectId;
    customerName: string;
    name: string;
    breed: string;
  }>;
  for (let index = 0; index < petNames.length; index += 1) {
    const customerIndex = index < 20 ? Math.floor(index / 2) : index - 10;
    const customer = customers[customerIndex];
    const name = `Demo ${String(index + 1).padStart(2, "0")} ${petNames[index]}`;
    const normalized = normalizedName(name);
    let pet = await Pet.findOne({ ownerId, customerId: customer._id, normalizedName: normalized });
    if (pet) {
      if (pet.notes !== fictionalPetNote) {
        throw new Error(`O pet demonstrativo ${index + 1} já existe sem o marcador do seed; nenhuma alteração foi feita nele.`);
      }
    } else {
      pet = await Pet.create({
        ownerId,
        customerId: customer._id,
        name,
        normalizedName: normalized,
        species: species[index],
        breed: petBreeds[index % petBreeds.length][index < 20 ? index % petBreeds[index % petBreeds.length].length : 0],
        size: sizes[index % sizes.length],
        price: 35 + (index % 8) * 10,
        notes: fictionalPetNote,
      });
      insertedPets += 1;
    }
    pets.push({
      _id: pet._id,
      customerId: customer._id,
      customerName: customer.name,
      name: pet.name,
      breed: pet.breed,
    });
  }

  await ensureDefaultServices(ownerId);
  const services = await Service.find({ ownerId, active: true }).sort({ name: 1 }).lean();
  if (services.length === 0) throw new Error("Nenhum serviço ativo foi encontrado para criar agendamentos.");

  const baseDate = saoPauloToday();
  for (let index = 0; index < 50; index += 1) {
    const marker = appointmentMarkers[index];
    const existing = await Appointment.findOne({ ownerId, notes: marker });
    if (existing) continue;

    const date = addDays(baseDate, -7 + (index % 38));
    const hour = 8 + ((index * 3) % 10);
    const time = `${String(hour).padStart(2, "0")}:00`;
    const occupiedSlot = await Appointment.exists({ ownerId, date, time });
    if (occupiedSlot) {
      throw new Error(`O horário demonstrativo ${date} ${time} já está ocupado; execução interrompida sem sobrescrever dados.`);
    }

    const pet = pets[index % pets.length];
    const service = services[index % services.length];
    await Appointment.create({
      ownerId,
      customerId: pet.customerId,
      petId: pet._id,
      serviceId: service._id,
      customerName: pet.customerName,
      customerPhone: `(00) 00000-${String((index % tutors.length) + 1).padStart(4, "0")}`,
      petName: pet.name,
      petBreed: pet.breed,
      serviceName: service.name,
      price: service.price || [45, 80, 60, 30][index % 4],
      date,
      time,
      status: appointmentStatuses[index % appointmentStatuses.length],
      notes: marker,
    });
    insertedAppointments += 1;
  }

  const [totalTutors, totalPets, totalAppointments] = await Promise.all([
    Customer.countDocuments({ ownerId, notes: fictionalTutorNote }),
    Pet.countDocuments({ ownerId, notes: fictionalPetNote }),
    Appointment.countDocuments({ ownerId, notes: { $in: appointmentMarkers } }),
  ]);

  console.log(JSON.stringify({
    academicHostVerified: true,
    academicDatabaseVerified: true,
    academicOwnerFound: true,
    inserted: { tutors: insertedTutors, pets: insertedPets, appointments: insertedAppointments },
    totals: { tutors: totalTutors, pets: totalPets, appointments: totalAppointments },
    notificationsSent: false,
  }));
}

runSeed()
  .catch((error: unknown) => {
    console.error(JSON.stringify({
      event: "academic_seed_failed",
      errorType: error instanceof Error ? error.name : "UnknownError",
    }));
    process.exitCode = 1;
  })
  .finally(async () => {
    await mongoose.disconnect();
  });
