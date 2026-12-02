import mongoose from "mongoose";

const { model, models, Schema } = mongoose;

const pushDeviceSchema = new Schema(
  {
    ownerId: { type: Schema.Types.ObjectId, ref: "Owner", required: true, index: true },
    expoPushToken: { type: String, required: true, unique: true },
    platform: { type: String, enum: ["android", "ios"], required: true },
    lastRegisteredAt: { type: Date, default: Date.now },
  },
  { timestamps: true },
);

pushDeviceSchema.index({ ownerId: 1, expoPushToken: 1 }, { unique: true });

export const PushDevice = models.PushDevice ?? model("PushDevice", pushDeviceSchema);
