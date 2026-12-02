import mongoose from "mongoose";
import type { InferSchemaType } from "mongoose";

const { model, models, Schema } = mongoose;

const ownerSchema = new Schema(
  {
    email: { type: String, required: true, lowercase: true, trim: true },
    name: { type: String, required: true, trim: true },
    picture: { type: String, default: "" },
  },
  { timestamps: true },
);

ownerSchema.index({ email: 1 }, { unique: true });

export type OwnerRecord = InferSchemaType<typeof ownerSchema>;
export const Owner = models.Owner ?? model("Owner", ownerSchema);


