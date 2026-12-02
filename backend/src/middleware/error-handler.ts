import type { ErrorRequestHandler } from "express";
import mongoose from "mongoose";
import { ZodError } from "zod";

export const errorHandler: ErrorRequestHandler = (
  error,
  _request,
  response,
  _next,
) => {
  if (error instanceof ZodError) {
    response.status(400).json({
      message: "Dados inválidos.",
      issues: error.issues.map((issue) => ({
        path: issue.path.join("."),
        message: issue.message,
      })),
    });
    return;
  }

  if (error instanceof mongoose.Error.ValidationError) {
    response
      .status(400)
      .json({ message: "Os dados não passaram na validação." });
    return;
  }

  if (error instanceof mongoose.Error.CastError) {
    response.status(400).json({ message: "Identificador inválido." });
    return;
  }

  if (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === 11000
  ) {
    const keyPattern =
      "keyPattern" in error &&
      typeof error.keyPattern === "object" &&
      error.keyPattern !== null
        ? error.keyPattern
        : undefined;
    const message =
      keyPattern && "email" in keyPattern
        ? "Já existe um cadastro para este e-mail. Entre com e-mail e senha."
        : "Já existe um agendamento nesse horário.";
    response.status(409).json({ message });
    return;
  }

  const statusCode =
    typeof error === "object" && error !== null && "statusCode" in error
      ? Number(error.statusCode)
      : 500;
  const message =
    statusCode < 500 &&
    typeof error === "object" &&
    error !== null &&
    "message" in error
      ? String(error.message)
      : "Erro interno do servidor.";

  const logError = statusCode >= 500 ? console.error : console.warn;
  logError("[api-diagnostic]", {
    event: "controller_error",
    status: statusCode,
    errorType: error instanceof Error ? error.name : "UnknownError",
  });
  response.status(statusCode).json({ message });
};
