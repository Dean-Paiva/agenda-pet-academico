import mongoose from "mongoose";

const { model, models, Schema } = mongoose;

const petSchema = new Schema(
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
      index: true,
    },
    name: { type: String, required: true, trim: true },
    normalizedName: { type: String, required: true, trim: true },
    species: { type: String, default: "Cão", trim: true },
    breed: { type: String, default: "", trim: true },
    size: { type: String, enum: ["Pequeno", "Medio", "Grande"], default: "Medio" },
    price: { type: Number, min: 0, default: 0 },
    notes: { type: String, default: "", trim: true },
  },
  { timestamps: true },
);

petSchema.index(
  { ownerId: 1, customerId: 1, normalizedName: 1 },
  { unique: true },
);
petSchema.index({ ownerId: 1, name: 1 });

export const Pet = models.Pet ?? model("Pet", petSchema);
