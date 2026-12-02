import { timingSafeEqual } from "node:crypto";
import type { RequestHandler } from "express";
import mongoose from "mongoose";

import { env } from "../config/env.js";
import { Owner } from "../models/Owner.js";

let configuredOwnerRequest: Promise<{ id: mongoose.Types.ObjectId; email: string } | null> | null = null;

function hasValidAppKey(value: string | undefined) {
  if (!value) return false;
  const provided = Buffer.from(value);
  const expected = Buffer.from(env.appAccessKey);
  return provided.length === expected.length && timingSafeEqual(provided, expected);
}

async function getConfiguredOwner() {
  if (!configuredOwnerRequest) {
    const ownerQuery = Owner.findOne({ email: env.appOwnerEmail })
      .select("_id email")
      .lean()
      .exec() as unknown as Promise<{ _id: mongoose.Types.ObjectId; email: string } | null>;
    configuredOwnerRequest = ownerQuery
      .then((owner) => owner ? { id: owner._id, email: owner.email } : null)
      .catch((error: unknown) => {
        configuredOwnerRequest = null;
        throw error;
      });
  }
  return configuredOwnerRequest;
}

export const requireAppAccess: RequestHandler = async (request, response, next) => {
  if (!hasValidAppKey(request.header("x-app-key"))) {
    response.status(401).json({ message: "Acesso não autorizado." });
    return;
  }

  try {
    const owner = await getConfiguredOwner();
    if (!owner) {
      response.status(503).json({ message: "Conta proprietária não configurada." });
      return;
    }
    request.owner = { userId: owner.id.toString(), email: owner.email };
    next();
  } catch (error) {
    next(error);
  }
};
