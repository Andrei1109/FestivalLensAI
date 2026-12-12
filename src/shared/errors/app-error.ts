/**
 * Centralized application errors. Every error that crosses the HTTP boundary is
 * rendered as RFC 9457 Problem Details (see problem-details.ts).
 *
 * `code` is a stable, machine-readable identifier the frontend can switch on.
 * `detail` is a safe, user-facing message. Internal causes are logged, never returned.
 */
export const ERROR_CODES = {
  VALIDATION_FAILED: 422,
  BAD_REQUEST: 400,
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  INVALID_STATE_TRANSITION: 409,
  GONE: 410,
  PAYLOAD_TOO_LARGE: 413,
  UNSUPPORTED_MEDIA_TYPE: 415,
  RATE_LIMITED: 429,
  FEATURE_DISABLED: 403,
  FESTIVAL_NOT_ACCEPTING_UPLOADS: 409,
  OUTSIDE_ZONE: 422,
  LOCATION_INVALID: 422,
  CHALLENGE_NOT_ACTIVE: 409,
  CHALLENGE_NOT_READY: 409,
  PARTICIPATION_LIMIT_REACHED: 409,
  REWARD_ALREADY_RECEIVED: 409,
  ELIGIBILITY_DECLARATION_REQUIRED: 422,
  INVALID_REWARD_CODE: 404,
  REWARD_ALREADY_REDEEMED: 409,
  REWARD_CODE_EXPIRED: 410,
  REWARD_CODE_REVOKED: 409,
  DEPENDENCY_UNAVAILABLE: 503,
  INTERNAL_ERROR: 500,
} as const;

export type ErrorCode = keyof typeof ERROR_CODES;

export interface FieldIssue {
  path: string;
  message: string;
}

export class AppError extends Error {
  readonly status: number;

  constructor(
    readonly code: ErrorCode,
    readonly detail: string,
    readonly options: {
      cause?: unknown;
      fieldIssues?: FieldIssue[];
      /** Seconds, for 429 / 503 responses. */
      retryAfter?: number;
    } = {},
  ) {
    super(`${code}: ${detail}`, { cause: options.cause });
    this.name = "AppError";
    this.status = ERROR_CODES[code];
  }
}

export const errors = {
  validation: (fieldIssues: FieldIssue[], detail = "The request is invalid.") =>
    new AppError("VALIDATION_FAILED", detail, { fieldIssues }),
  unauthenticated: (detail = "Authentication is required.") => new AppError("UNAUTHENTICATED", detail),
  forbidden: (detail = "You do not have access to this resource.") => new AppError("FORBIDDEN", detail),
  /** Use notFound (not forbidden) for resources the caller must not learn exist. */
  notFound: (resource = "Resource") => new AppError("NOT_FOUND", `${resource} was not found.`),
  conflict: (detail: string, code: "CONFLICT" | "INVALID_STATE_TRANSITION" = "CONFLICT") =>
    new AppError(code, detail),
  featureDisabled: (feature: string) =>
    new AppError("FEATURE_DISABLED", `The feature '${feature}' is not enabled.`),
  rateLimited: (retryAfter: number) =>
    new AppError("RATE_LIMITED", "Too many requests. Please try again later.", { retryAfter }),
  dependencyUnavailable: (detail = "A required service is temporarily unavailable.", cause?: unknown) =>
    new AppError("DEPENDENCY_UNAVAILABLE", detail, { cause }),
};
