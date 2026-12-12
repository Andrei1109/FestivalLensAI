import { AppError, errors } from "@/shared/errors/app-error";

interface DbErrorLike {
  code?: string | undefined;
  message?: string | undefined;
  hint?: string | null | undefined;
  details?: string | null | undefined;
}

/**
 * Maps PostgREST / Postgres errors to stable AppErrors. Messages from the database
 * are not passed to clients except hints we set ourselves (stable reason codes).
 */
export function mapDbError(error: DbErrorLike, resource = "Resource"): AppError {
  const hint = error.hint ?? undefined;
  switch (error.code) {
    case "P0002":
    case "PGRST116":
      return errors.notFound(resource);
    case "42501":
      return errors.notFound(resource);
    case "23505":
      return new AppError("CONFLICT", `${resource} already exists.`, { cause: error });
    case "23P01":
      return new AppError("CONFLICT", "The change conflicts with an existing schedule.", { cause: error });
    case "23503":
      return new AppError("VALIDATION_FAILED", "A referenced resource does not exist.", { cause: error });
    case "23514":
      return new AppError("VALIDATION_FAILED", "The request violates a business rule.", {
        cause: error,
        fieldIssues: [{ path: "(root)", message: hint ?? "Constraint violated." }],
      });
    case "22023":
    case "22P02":
    case "22007":
    case "22008":
      return new AppError("VALIDATION_FAILED", hint ? `Invalid request: ${hint}.` : "Invalid request.", {
        cause: error,
        fieldIssues: hint ? [{ path: "(root)", message: hint }] : [],
      });
    default:
      return new AppError("INTERNAL_ERROR", "An unexpected error occurred.", { cause: error });
  }
}

/** Unwraps a Supabase result, throwing mapped AppErrors. */
export function must<R extends { data: unknown; error: DbErrorLike | null }>(
  result: R,
  resource = "Resource",
): NonNullable<R["data"]> {
  if (result.error) throw mapDbError(result.error, resource);
  if (result.data === null || result.data === undefined) throw errors.notFound(resource);
  return result.data;
}

/** Like `must` but allows null data (e.g. maybeSingle). */
export function maybe<R extends { data: unknown; error: DbErrorLike | null }>(
  result: R,
  resource = "Resource",
): R["data"] | null {
  if (result.error) throw mapDbError(result.error, resource);
  return result.data;
}
