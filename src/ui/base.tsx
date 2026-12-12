"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { useSession } from "./session";
import { useQuery } from "@tanstack/react-query";
import type { Account } from "./session";

export function Header() {
  const session = useSession();
  return (
    <header className="top">
      <Link className="logo" href="/" aria-label="FestivalLens, acasă">
        <span className="logo-mark" aria-hidden="true">
          ✷
        </span>
        <span>
          FestivalLens<span className="logo-dot">.</span>
        </span>
      </Link>
      <Link className="button outline small" href={session.identity ? "/account" : "/auth/login"}>
        {session.identity ? "Contul meu" : "Intră în cont"} <span aria-hidden="true">↗</span>
      </Link>
    </header>
  );
}
export function Frame({
  children,
  variant = "default",
}: {
  children: ReactNode;
  variant?: "default" | "home" | "festival" | "auth" | "work";
}) {
  return (
    <>
      <Header />
      <main id="content" className={`container frame-${variant}`}>
        {children}
      </main>
      <footer className="footer">
        <Link href="/">FestivalLens AI</Link>
        <span className="checker" aria-hidden="true" />
      </footer>
    </>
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
        {error instanceof Error ? error.message : "Ceva nu a funcționat."}
      </p>
    );
  return children ? (
    <p className="feedback" role="status">
      {children}
    </p>
  ) : null;
}
export function Status({ value }: { value?: string | null }) {
  const labels: Record<string, string> = {
    ACTIVE: "Activ",
    PUBLISHED: "Publicat",
    COMPLETED: "Procesat",
    PENDING_REVIEW: "În moderare",
    APPROVED: "Aprobat",
    REJECTED: "Respins",
    HIDDEN: "Ascuns",
    PENDING: "În așteptare",
    FAILED: "Eșuat",
    PROCESSING: "În procesare",
    QUEUED: "În coadă",
    DRAFT: "Ciornă",
    ENDED: "Încheiat",
    ARCHIVED: "Arhivat",
    REDEEMED: "Revendicat",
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
  if (!ready) return <Feedback>Se pregătește sesiunea…</Feedback>;
  if (!identity)
    return (
      <section className="panel">
        <h2>Intră în cont</h2>
        <p>Ai nevoie de o sesiune pentru această pagină.</p>
        <Link className="button" href={`/auth/login?next=${encodeURIComponent(path)}`}>
          Autentificare
        </Link>
      </section>
    );
  return children;
}
export function date(value: string, zone?: string) {
  return new Intl.DateTimeFormat("ro-RO", { dateStyle: "medium", timeStyle: "short", timeZone: zone }).format(
    new Date(value),
  );
}
