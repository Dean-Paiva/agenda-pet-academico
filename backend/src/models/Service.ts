import mongoose from "mongoose";

const { model, models, Schema } = mongoose;

const serviceSchema = new Schema(
  {
    ownerId: {
      type: Schema.Types.ObjectId,
      ref: "Owner",
      required: true,
      index: true,
    },
    name: { type: String, required: true, trim: true },
    slug: { type: String, required: true, trim: true, lowercase: true },
    durationMinutes: { type: Number, required: true, min: 5, default: 30 },
    price: { type: Number, required: true, min: 0, default: 0 },
    active: { type: Boolean, required: true, default: true },
  },
  { timestamps: true },
);

serviceSchema.index({ ownerId: 1, slug: 1 }, { unique: true });

export const Service = models.Service ?? model("Service", serviceSchema);
