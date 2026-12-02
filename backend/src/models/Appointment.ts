import mongoose from "mongoose";

const { model, models, Schema } = mongoose;

const appointmentSchema = new Schema(
  {
    ownerId: {
      type: Schema.Types.ObjectId,
      ref: "Owner",
      required: true,
      index: true,
    },
    customerId: {
      type: Schema.Types.ObjectId,
      ref: "Customer",
      required: true,
    },
    petId: { type: Schema.Types.ObjectId, ref: "Pet", required: true },
    serviceId: { type: Schema.Types.ObjectId, ref: "Service", required: true },
    customerName: { type: String, required: true, trim: true },
    customerPhone: { type: String, default: "", trim: true },
    petName: { type: String, required: true, trim: true },
    petBreed: { type: String, default: "", trim: true },
    serviceName: { type: String, required: true, trim: true },
    price: { type: Number, min: 0, default: 0, required: true },
    date: {
      type: String,
      required: true,
      match: /^\d{4}-\d{2}-\d{2}$/,
    },
    time: {
      type: String,
      required: true,
      match: /^(?:[01]\d|2[0-3]):[0-5]\d$/,
    },
    status: {
      type: String,
      enum: ["Aguardando", "Em andamento", "Concluído"],
      default: "Aguardando",
      required: true,
    },
    notes: { type: String, default: "", trim: true },
  },
  { timestamps: true },
);

appointmentSchema.index({ ownerId: 1, date: 1, time: 1 }, { unique: true });
appointmentSchema.index({ ownerId: 1, date: 1, status: 1, time: 1 });

export const Appointment =
  models.Appointment ?? model("Appointment", appointmentSchema);
