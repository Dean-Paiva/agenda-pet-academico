import mongoose from "mongoose";

const { model, models, Schema } = mongoose;

const customerSchema = new Schema(
  {
    ownerId: {
      type: Schema.Types.ObjectId,
      ref: "Owner",
      required: true,
      index: true,
    },
    name: { type: String, required: true, trim: true },
    normalizedName: { type: String, required: true, trim: true },
    email: { type: String, lowercase: true, trim: true, default: "" },
    phone: { type: String, trim: true, default: "" },
    notes: { type: String, trim: true, default: "" },
  },
  { timestamps: true },
);

customerSchema.index({ ownerId: 1, normalizedName: 1 }, { unique: true });
customerSchema.index({ ownerId: 1, name: 1 });

export const Customer = models.Customer ?? model("Customer", customerSchema);
