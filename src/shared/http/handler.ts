import { randomUUID } from "node:crypto";
import type { Logger } from "pino";
import { childLogger } from "@/shared/logging/logger";
import { normalizeError, toProblemDetails } from "@/shared/errors/problem-details";

export const REQUEST_ID_HEADER = "x-request-id";
export const CORRELATION_ID_HEADER = "x-correlation-id";

const SAFE_ID = /^[A-Za-z0-9._-]{8,128}$/;

export interface RequestContext {
  requestId: string;
  correlationId: string;
  log: Logger;
}

type RouteParams = Record<string, string | string[]>;

export type RouteHandler<P extends RouteParams = RouteParams> = (
  req: Request,
  ctx: RequestContext & { params: P },
) => Promise<Response>;

function pickId(value: string | null): string | undefined {
  return value && SAFE_ID.test(value) ? value : undefined;
}

/**
 * Wraps a Next.js route handler with request/correlation IDs, structured logging,
 * timing and centralized RFC 9457 error rendering. Route handlers stay thin:
 * parse input, call a module service, return a response.
 */
export function withHandler<P extends RouteParams = RouteParams>(handler: RouteHandler<P>) {
  return async (req: Request, nextCtx: { params: Promise<P> }): Promise<Response> => {
    const started = performance.now();
    const requestId = randomUUID();
    const correlationId = pickId(req.headers.get(CORRELATION_ID_HEADER)) ?? requestId;
    const path = new URL(req.url).pathname;
    const log = childLogger({ requestId, correlationId });

    let response: Response;
    try {
      const params = await nextCtx.params;
      response = await handler(req, { requestId, correlationId, log, params });
    } catch (err) {
      const appError = normalizeError(err);
      if (appError.status >= 500) {
        log.error(
          { err: appError.options.cause ?? appError, code: appError.code, status: appError.status, path },
          "request failed",
        );
      } else {
        // Expected client errors: code only, no stack traces.
        log.warn({ code: appError.code, status: appError.status, path }, "request rejected");
      }
      const headers = new Headers({ "content-type": "application/problem+json" });
      if (appError.options.retryAfter !== undefined) {
        headers.set("retry-after", String(appError.options.retryAfter));
      }
      response = new Response(JSON.stringify(toProblemDetails(appError, requestId, path)), {
        status: appError.status,
        headers,
      });
    }

    response.headers.set(REQUEST_ID_HEADER, requestId);
    response.headers.set(CORRELATION_ID_HEADER, correlationId);
    log.info(
      {
        method: req.method,
        path,
        status: response.status,
        durationMs: Math.round(performance.now() - started),
      },
      "request completed",
    );
    return response;
  };
}

export function json(body: unknown, init: ResponseInit = {}): Response {
  const headers = new Headers(init.headers);
  headers.set("content-type", "application/json");
  if (!headers.has("cache-control")) headers.set("cache-control", "no-store");
  return new Response(JSON.stringify(body), { ...init, headers });
}
