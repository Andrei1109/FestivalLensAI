import { ZodError } from "zod";
import { AppError, type FieldIssue } from "./app-error";

/** RFC 9457 Problem Details, extended with stable `code`, `requestId` and `errors`. */
export interface ProblemDetails {
  type: string;
  title: string;
  status: number;
  detail: string;
  code: string;
  instance?: string;
  requestId: string;
  errors?: FieldIssue[];
}

const TYPE_BASE = "https://festivallens.app/problems/";

export function zodIssuesToFieldIssues(error: ZodError): FieldIssue[] {
  return error.issues.map((issue) => ({
    path: issue.path.map(String).join(".") || "(root)",
    message: issue.message,
  }));
}

/** Normalize any thrown value into an AppError. Unknown errors become INTERNAL_ERROR. */
export function normalizeError(err: unknown): AppError {
  if (err instanceof AppError) return err;
  if (err instanceof ZodError) {
    return new AppError("VALIDATION_FAILED", "The request is invalid.", {
      fieldIssues: zodIssuesToFieldIssues(err),
      cause: err,
    });
  }
  return new AppError("INTERNAL_ERROR", "An unexpected error occurred.", { cause: err });
}

export function toProblemDetails(error: AppError, requestId: string, instance?: string): ProblemDetails {
  const title = error.code
    .toLowerCase()
    .split("_")
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");
  const problem: ProblemDetails = {
    type: `${TYPE_BASE}${error.code.toLowerCase().replaceAll("_", "-")}`,
    title,
    status: error.status,
    detail: error.detail,
    code: error.code,
    requestId,
  };
  if (instance) problem.instance = instance;
  if (error.options.fieldIssues?.length) problem.errors = error.options.fieldIssues;
  return problem;
}
