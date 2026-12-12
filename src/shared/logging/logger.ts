import pino, { type Logger } from "pino";

/**
 * Structured JSON logger.
 *
 * Never log: selfies, biometric embeddings, auth tokens, signed URLs, passwords,
 * secrets or unnecessary personal data. Redaction below is a safety net, not a licence
 * to pass such values to the logger.
 */
export const REDACTED_PATHS = [
  "password",
  "*.password",
  "token",
  "*.token",
  "accessToken",
  "*.accessToken",
  "refreshToken",
  "*.refreshToken",
  "authorization",
  "*.authorization",
  "headers.authorization",
  "headers.cookie",
  "cookie",
  "signedUrl",
  "*.signedUrl",
  "uploadUrl",
  "*.uploadUrl",
  "downloadUrl",
  "*.downloadUrl",
  "embedding",
  "*.embedding",
  "selfie",
  "*.selfie",
  "email",
  "*.email",
  "secret",
  "*.secret",
  "apiKey",
  "*.apiKey",
];

export function createLogger(options: { level?: string } = {}): Logger {
  return pino({
    level: options.level ?? process.env.LOG_LEVEL ?? "info",
    base: { service: "festivallens-backend", env: process.env.APP_ENV ?? "local" },
    redact: { paths: REDACTED_PATHS, censor: "[REDACTED]" },
    timestamp: pino.stdTimeFunctions.isoTime,
    formatters: { level: (label) => ({ level: label }) },
  });
}

export const logger = createLogger();

export interface LogContext {
  requestId?: string;
  correlationId?: string;
  festivalId?: string;
  jobId?: string;
}

export function childLogger(ctx: LogContext): Logger {
  return logger.child(ctx);
}
