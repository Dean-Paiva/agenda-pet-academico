import mongoose from "mongoose";

const { model, models, Schema } = mongoose;

const availabilityBlockSchema = new Schema(
  {
    ownerId: { type: Schema.Types.ObjectId, ref: "Owner", required: true, index: true },
    date: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    time: { type: String, default: null, match: /^(?:[01]\d|2[0-3]):[0-5]\d$/ },
    reason: { type: String, default: "", maxlength: 300 },
  },
  { timestamps: true },
);

availabilityBlockSchema.index({ ownerId: 1, date: 1, time: 1 }, { unique: true });

export const AvailabilityBlock =
  models.AvailabilityBlock ?? model("AvailabilityBlock", availabilityBlockSchema);
