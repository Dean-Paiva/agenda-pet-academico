import mongoose from "mongoose";

const { model, models, Schema } = mongoose;

const agendaNotificationSchema = new Schema(
  {
    ownerId: { type: Schema.Types.ObjectId, ref: "Owner", required: true, index: true },
    category: { type: String, enum: ["appointments", "availability", "customers"], required: true },
    type: {
      type: String,
      enum: [
        "appointment_added",
        "appointment_updated",
        "appointment_rescheduled",
        "appointment_deleted",
        "availability_blocked",
        "availability_unblocked",
      ],
      required: true,
    },
    title: { type: String, required: true },
    body: { type: String, required: true },
    petName: { type: String, default: "" },
    tutorName: { type: String, default: "" },
    date: { type: String, default: "" },
    time: { type: String, default: "" },
    serviceName: { type: String, default: "" },
    reason: { type: String, default: "" },
    readAt: { type: Date, default: null },
  },
  { timestamps: true },
);

agendaNotificationSchema.index({ ownerId: 1, createdAt: -1 });

export const AgendaNotification =
  models.AgendaNotification ?? model("AgendaNotification", agendaNotificationSchema);
