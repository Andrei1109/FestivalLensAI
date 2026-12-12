"use client";

import Link from "next/link";
import { Texture } from "./fan/kit";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { useSession } from "./session";
import { useQuery } from "@tanstack/react-query";
import type { Account } from "./session";

export function Frame({
  children,
  variant = "default",
  tape = "FestivalLens",
  badge,
}: {
  children: ReactNode;
  variant?: "default" | "auth" | "work";
  tape?: string;
  badge?: string;
}) {
  const { identity } = useSession();
  const path = usePathname();
  return (
    <div className="console">
      <header className="console-header">
        <div aria-hidden="true" className="console-pattern">
          {Array.from({ length: 6 }, (_, index) => (
            <Texture key={index} />
          ))}
        </div>
        <Link
          className="console-badge"
          href={
            identity
              ? "/account"
              : variant === "work"
                ? `/auth/login?next=${encodeURIComponent(path)}`
                : "/auth/login"
          }
        >
          {badge ?? (identity ? "My account" : "Log in")}
        </Link>
        <div aria-hidden="true" className="console-tape">
          {Array.from({ length: 20 }, (_, i) => (
            <span key={i}>
              {tape} <b>✦</b>
            </span>
          ))}
        </div>
      </header>
      <main id="content" className={`container frame-${variant}`}>
        {children}
      </main>
    </div>
  );
}
export function Masthead({ label, children }: { label?: string; children: ReactNode }) {
  return (
    <div className="masthead">
      {label && <p className="eyebrow">{label}</p>}
      <h1>{children}</h1>
    </div>
  );
}
export function Feedback({ error, children }: { error?: unknown; children?: ReactNode }) {
  if (error)
    return (
      <p className="feedback error" role="alert">
        {error instanceof Error ? error.message : "Something went wrong."}
      </p>
    );
  if (typeof children === "string" && children.startsWith("Loading"))
    return (
      <div role="status" aria-label={children} className="panel-skeleton">
        <i />
        <i />
        <i />
      </div>
    );
  return children ? (
    <p className="feedback" role="status">
      {children}
    </p>
  ) : null;
}
export function Status({ value }: { value?: string | null }) {
  const labels: Record<string, string> = {
    ACTIVE: "Active",
    PUBLISHED: "Published",
    COMPLETED: "Processed",
    PENDING_REVIEW: "Needs review",
    APPROVED: "Approved",
    REJECTED: "Rejected",
    HIDDEN: "Hidden",
    PENDING: "Pending",
    FAILED: "Failed",
    PROCESSING: "Processing",
    QUEUED: "Queued",
    DRAFT: "Draft",
    ENDED: "Ended",
    ARCHIVED: "Archived",
    REDEEMED: "Redeemed",
  };
  const tone =
    value && ["ACTIVE", "PUBLISHED", "COMPLETED", "APPROVED", "REDEEMED"].includes(value)
      ? "positive"
      : value && ["REJECTED", "FAILED"].includes(value)
        ? "negative"
        : value && ["PENDING_REVIEW", "PENDING", "PROCESSING", "QUEUED"].includes(value)
          ? "pending"
          : "neutral";
  return (
    <span className={`status status-${tone}`}>
      {value ? (labels[value] ?? value.replaceAll("_", " ").toLowerCase()) : "—"}
    </span>
  );
}
export function useAccount() {
  const { identity, call } = useSession();
  return useQuery({
    queryKey: ["account", identity],
    queryFn: () => call<Account>("/auth/me"),
    enabled: Boolean(identity),
  });
}
export function Protected({ children }: { children: ReactNode }) {
  const { ready, identity } = useSession();
  const path = usePathname();
  if (!ready) return <Feedback>Preparing your session…</Feedback>;
  if (!identity)
    return (
      <section className="panel">
        <h2>Log in</h2>
        <p>Log in to access this page.</p>
        <Link className="button" href={`/auth/login?next=${encodeURIComponent(path)}`}>
          Log in
        </Link>
      </section>
    );
  return children;
}
export function date(value: string, zone?: string) {
  return new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: zone }).format(
    new Date(value),
  );
}
