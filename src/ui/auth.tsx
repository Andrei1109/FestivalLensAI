"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { SubmitEvent } from "react";
import { Feedback, Frame, Masthead, Protected, useAccount } from "./base";
import { ApiError, formText, mutation, request, safeReturn } from "./http";
import { TitledScreen } from "./fan/browse";
import { useSession } from "./session";
import type { Tokens } from "./session";

type Mode = "login" | "register" | "recover" | "reset-password";
const labels: Record<Mode, string> = {
  login: "Log in",
  register: "Create account",
  recover: "Reset password",
  "reset-password": "Choose a new password",
};
export function AuthForm({ mode, next }: { mode: Mode; next: string | null }) {
  const router = useRouter();
  const { save } = useSession();
  const [error, setError] = useState<unknown>(null);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [recovery, setRecovery] = useState("");
  useEffect(() => {
    if (mode !== "reset-password") return;
    const fragment = new URLSearchParams(location.hash.slice(1));
    if (fragment.get("type") === "recovery") setRecovery(fragment.get("access_token") ?? "");
    if (location.hash) history.replaceState(null, "", location.pathname);
  }, [mode]);
  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const values = new FormData(event.currentTarget);
    const email = formText(values, "email");
    const password = formText(values, "password");
    try {
      if (mode === "recover") {
        await request("/auth/password/reset", mutation("POST", { email }));
        setNotice("If the account exists, we’ll send you a reset link.");
        return;
      }
      if (mode === "reset-password") {
        await request("/auth/password/update", mutation("POST", { newPassword: password }), recovery);
        setRecovery("");
        router.replace("/auth/login");
        return;
      }
      const answer = await request<Tokens & { status?: string }>(
        `/auth/${mode}`,
        mutation("POST", { email, password }),
      );
      if (answer.status === "CONFIRMATION_PENDING") {
        setNotice("Check your email to confirm your account before logging in.");
        return;
      }
      save(answer);
      router.replace(safeReturn(next));
    } catch (problem) {
      setError(
        problem instanceof ApiError && problem.status === 401 && mode === "login"
          ? new Error("Incorrect email or password. Try again or reset your password.")
          : problem,
      );
    } finally {
      setBusy(false);
    }
  }
  const brand = next?.startsWith("/brand") || next === "/invite?role=brand";
  const admin = next?.startsWith("/admin");
  const organizer = next?.startsWith("/organizer") || admin;
  const studio = brand ? "Brand studio" : organizer ? "Organizer console" : "FestivalLens";
  const controls = (
    <>
      {" "}
      {mode === "reset-password" && !recovery ? (
        <Feedback>Open the reset link in your email. If it expired, request a new one.</Feedback>
      ) : (
        <form className="form" onSubmit={(event) => void submit(event)}>
          {mode !== "reset-password" && (
            <label className="field">
              Email
              <input type="email" name="email" autoComplete="email" required />
            </label>
          )}
          {mode !== "recover" && (
            <label className="field">
              Password
              <input
                name="password"
                type="password"
                autoComplete={mode === "login" ? "current-password" : "new-password"}
                minLength={mode === "login" ? 1 : 10}
                maxLength={128}
                required
              />
            </label>
          )}
          <button className="button" disabled={busy}>
            {busy ? "Submitting…" : labels[mode]}
          </button>
        </form>
      )}
      <Feedback error={error}>{notice}</Feedback>
      <nav className="auth-links" aria-label="Account access">
        {mode !== "login" && (
          <Link href={`/auth/login${next ? `?next=${encodeURIComponent(next)}` : ""}`}>Log in</Link>
        )}
        {mode === "login" && !organizer && (
          <Link href={`/auth/register${next ? `?next=${encodeURIComponent(next)}` : ""}`}>
            Create account
          </Link>
        )}
        {mode !== "recover" && (
          <Link href={`/auth/recover${next ? `?next=${encodeURIComponent(next)}` : ""}`}>
            Forgot password?
          </Link>
        )}
      </nav>
    </>
  );
  if (next?.startsWith("/f/")) {
    const base = next.split("/").slice(0, 3).join("/");
    return (
      <TitledScreen base={base} active="home" back={base} tape={["FESTIVALLENS"]} title={labels[mode]}>
        <div className="console fan-login">{controls}</div>
      </TitledScreen>
    );
  }
  return (
    <Frame
      variant="auth"
      tape={studio}
      badge={brand ? "FestivalLens · Brand" : organizer ? "FestivalLens · Admin" : "FestivalLens"}
    >
      <div className="auth-layout">
        <aside className={`auth-art${brand ? " brand-art" : ""}`} aria-hidden="true">
          <p className="eyebrow">{studio}</p>
          <strong>
            {brand
              ? "Your brand, your fans."
              : organizer
                ? "Your festival in one place."
                : "Your festival memories."}
          </strong>
          <p>
            {brand
              ? "Create photo challenges, get validated photos and clear stats."
              : organizer
                ? "Set the zone, invite brands and watch every photo live."
                : "Find your photos, join challenges and collect rewards."}
          </p>
          <span className="eyebrow">
            {brand
              ? "Validated photos only"
              : organizer
                ? "Zone, brands, photos"
                : "Photos, challenges, rewards"}
          </span>
          <img src={brand ? "/ui/console/brand.webp" : "/ui/console/login.webp"} alt="" />
        </aside>
        <section className="auth-content">
          <p className="eyebrow">
            {brand ? "Brand account" : admin ? "Admin" : organizer ? "Organizer" : "FestivalLens"}
          </p>
          <h1>
            {mode === "login" && organizer ? (admin ? "Admin login" : "Organizer login") : labels[mode]}
          </h1>
          {mode !== "reset-password" && (
            <p className="muted">
              {organizer
                ? "Use your festival team account."
                : brand
                  ? "Use the work email from your invitation."
                  : "Use the email for your account or invitation."}
            </p>
          )}
          {controls}
        </section>
      </div>
    </Frame>
  );
}

function AccountContent() {
  const account = useAccount();
  const { logout } = useSession();
  const router = useRouter();
  return (
    <>
      <Masthead label="My account">{account.data?.displayName ?? "Account"}</Masthead>
      {account.isPending && <Feedback>Loading your account…</Feedback>}
      <Feedback error={account.error} />
      {account.data && (
        <>
          <p>{account.data.email}</p>
          <div className="grid section">
            <Link className="panel link" href="/account/submissions">
              My submissions →
            </Link>
            <Link className="panel yellow link" href="/account/rewards">
              Rewards →
            </Link>
            {account.data.artistIds.length > 0 && (
              <Link className="panel link" href="/artist">
                Artist →
              </Link>
            )}
            {account.data.brandRoles.length > 0 && (
              <Link className="panel link" href="/brand">
                Brand →
              </Link>
            )}
            {account.data.festivalRoles.some((r) => r.role === "ORGANIZER") && (
              <Link className="panel link" href="/organizer">
                Organizer →
              </Link>
            )}
            {account.data.isPlatformAdmin && (
              <Link className="panel link" href="/admin">
                Platform admin →
              </Link>
            )}
          </div>
          <div className="section">
            <button
              className="button outline"
              onClick={() => {
                void logout()
                  .finally(() => {
                    router.replace("/auth/login");
                  })
                  .catch(() => undefined);
              }}
            >
              Log out
            </button>
          </div>
        </>
      )}
    </>
  );
}
export function AccountHome() {
  return (
    <Frame>
      <Protected>
        <AccountContent />
      </Protected>
    </Frame>
  );
}
