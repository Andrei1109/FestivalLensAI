import { describe, expect, it } from "vitest";
import { z } from "zod";
import { AppError, errors } from "@/shared/errors/app-error";
import { normalizeError, toProblemDetails } from "@/shared/errors/problem-details";
import { CORRELATION_ID_HEADER, REQUEST_ID_HEADER, json, withHandler } from "@/shared/http/handler";

const noParams = { params: Promise.resolve({}) };

describe("problem details", () => {
  it("renders AppError as RFC 9457 with a stable code", () => {
    const problem = toProblemDetails(errors.notFound("Festival"), "req-1", "/api/v1/festivals/x");
    expect(problem).toMatchObject({
      status: 404,
      code: "NOT_FOUND",
      title: "Not Found",
      detail: "Festival was not found.",
      requestId: "req-1",
      instance: "/api/v1/festivals/x",
    });
    expect(problem.type).toMatch(/\/not-found$/);
  });

  it("maps ZodError to VALIDATION_FAILED with field issues", () => {
    const result = z.object({ name: z.string().min(2) }).safeParse({ name: "a" });
    expect(result.success).toBe(false);
    if (result.success) return;
    const appError = normalizeError(result.error);
    expect(appError.status).toBe(422);
    expect(appError.options.fieldIssues?.[0]?.path).toBe("name");
  });

  it("hides unknown error details behind INTERNAL_ERROR", () => {
    const appError = normalizeError(new Error("db password=hunter2 leaked"));
    expect(appError.code).toBe("INTERNAL_ERROR");
    expect(toProblemDetails(appError, "r").detail).not.toContain("hunter2");
  });
});

describe("withHandler", () => {
  it("adds request and correlation ids to successful responses", async () => {
    const handler = withHandler(() => Promise.resolve(json({ ok: true })));
    const res = await handler(new Request("http://localhost/api/v1/x"), noParams);
    expect(res.status).toBe(200);
    expect(res.headers.get(REQUEST_ID_HEADER)).toMatch(/^[0-9a-f-]{36}$/);
    expect(res.headers.get(CORRELATION_ID_HEADER)).toBe(res.headers.get(REQUEST_ID_HEADER));
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  it("propagates a well-formed incoming correlation id and rejects malformed ones", async () => {
    const handler = withHandler(() => Promise.resolve(json({})));
    const good = await handler(
      new Request("http://localhost/x", { headers: { [CORRELATION_ID_HEADER]: "corr-12345678" } }),
      noParams,
    );
    expect(good.headers.get(CORRELATION_ID_HEADER)).toBe("corr-12345678");
    const bad = await handler(
      new Request("http://localhost/x", {
        headers: { [CORRELATION_ID_HEADER]: "<script>alert(1)</script>" },
      }),
      noParams,
    );
    expect(bad.headers.get(CORRELATION_ID_HEADER)).not.toContain("<script>");
  });

  it("renders thrown AppErrors as problem+json with retry-after", async () => {
    const handler = withHandler(() => Promise.reject(errors.rateLimited(30)));
    const res = await handler(new Request("http://localhost/x"), noParams);
    expect(res.status).toBe(429);
    expect(res.headers.get("content-type")).toBe("application/problem+json");
    expect(res.headers.get("retry-after")).toBe("30");
    const body = (await res.json()) as { code: string; requestId: string };
    expect(body.code).toBe("RATE_LIMITED");
    expect(body.requestId).toBe(res.headers.get(REQUEST_ID_HEADER));
  });

  it("renders unexpected errors as 500 without leaking the message", async () => {
    const handler = withHandler(() => Promise.reject(new Error("secret internals")));
    const res = await handler(new Request("http://localhost/x"), noParams);
    expect(res.status).toBe(500);
    expect(await res.text()).not.toContain("secret internals");
  });

  it("AppError keeps the status mapping", () => {
    expect(new AppError("FEATURE_DISABLED", "x").status).toBe(403);
  });
});
