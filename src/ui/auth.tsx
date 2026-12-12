"use client";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { SubmitEvent } from "react";
import { Feedback, Frame, Masthead, Protected, useAccount } from "./base";
import { formText, mutation, request, safeReturn } from "./http";
import { useSession } from "./session";
import type { Tokens } from "./session";

type Mode = "login" | "register" | "recover" | "reset-password";
const labels: Record<Mode, string> = {
  login: "Intră în cont",
  register: "Creează un cont",
  recover: "Recuperează contul",
  "reset-password": "Alege o parolă nouă",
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
        setNotice("Dacă adresa poate fi folosită pentru recuperare, vei primi un link.");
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
        setNotice("Verifică mesajul de confirmare înainte de a te autentifica.");
        return;
      }
      save(answer);
      router.replace(safeReturn(next));
    } catch (problem) {
      setError(problem);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Frame variant="auth">
      <div className="auth-layout">
        <div className="auth-art" aria-hidden="true">
          <Image
            src="/festival/sunset.webp"
            alt=""
            fill
            sizes="(max-width: 720px) 100vw, 46vw"
            loading="eager"
          />
          <span className="viewfinder top-left" />
          <span className="viewfinder bottom-right" />
          <span className="auth-spark">✷</span>
        </div>
        <section className="auth-content">
          <h1>{labels[mode]}</h1>
          {mode !== "reset-password" && (
            <p className="muted">Folosește adresa de e-mail a contului sau din invitație.</p>
          )}
          {mode === "reset-password" && !recovery ? (
            <Feedback>Deschide linkul de recuperare din e-mail. Dacă a expirat, solicită unul nou.</Feedback>
          ) : (
            <form className="form" onSubmit={(event) => void submit(event)}>
              {mode !== "reset-password" && (
                <label className="field">
                  E-mail
                  <input type="email" name="email" autoComplete="email" required />
                </label>
              )}
              {mode !== "recover" && (
                <label className="field">
                  Parolă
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
                {busy ? "Se trimite…" : labels[mode]}
              </button>
            </form>
          )}
          <Feedback error={error}>{notice}</Feedback>
          <nav className="auth-links" aria-label="Acces la cont">
            {mode !== "login" && (
              <Link href={`/auth/login${next ? `?next=${encodeURIComponent(next)}` : ""}`}>
                Autentificare
              </Link>
            )}
            {mode === "login" && (
              <Link href={`/auth/register${next ? `?next=${encodeURIComponent(next)}` : ""}`}>Cont nou</Link>
            )}
            {mode !== "recover" && <Link href="/auth/recover">Am uitat parola</Link>}
          </nav>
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
      <Masthead label="Contul meu">{account.data?.displayName ?? "Cont"}</Masthead>
      {account.isPending && <Feedback>Se încarcă datele contului…</Feedback>}
      <Feedback error={account.error} />
      {account.data && (
        <>
          <p>{account.data.email}</p>
          <div className="grid section">
            <Link className="panel link" href="/account/submissions">
              Participările mele →
            </Link>
            <Link className="panel yellow link" href="/account/rewards">
              Recompense →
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
                Organizator →
              </Link>
            )}
            {account.data.isPlatformAdmin && (
              <Link className="panel link" href="/admin">
                Administrare platformă →
              </Link>
            )}
          </div>
          <div className="section">
            <button
              className="button outline"
              onClick={() => {
                void logout()
                  .finally(() => {
                    router.replace("/");
                  })
                  .catch(() => undefined);
              }}
            >
              Ieși din cont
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

function InviteForm() {
  const { call } = useSession();
  const [token, setToken] = useState("");
  const [error, setError] = useState<unknown>(null);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    setToken(sessionStorage.getItem("festivallens.invite") ?? "");
  }, []);
  return (
    <>
      <Masthead>Invitație</Masthead>
      {done ? (
        <Link className="button" href="/account">
          Deschide contul →
        </Link>
      ) : (
        <form
          className="form"
          onSubmit={(event) => {
            event.preventDefault();
            setBusy(true);
            setError(null);
            void call("/invitations/accept", mutation("POST", { token }))
              .then(() => {
                sessionStorage.removeItem("festivallens.invite");
                setToken("");
                setDone(true);
              })
              .catch(setError)
              .finally(() => {
                setBusy(false);
              });
          }}
        >
          <label className="field">
            Codul invitației
            <input
              value={token}
              onChange={(event) => {
                setToken(event.target.value);
              }}
              minLength={32}
              maxLength={128}
              required
            />
          </label>
          <button className="button" disabled={busy}>
            Acceptă invitația
          </button>
        </form>
      )}
      <Feedback error={error} />
    </>
  );
}
export function Invitation() {
  useEffect(() => {
    const token = new URLSearchParams(location.hash.slice(1)).get("token");
    if (token) {
      sessionStorage.setItem("festivallens.invite", token);
      history.replaceState(null, "", location.pathname);
    }
  }, []);
  return (
    <Frame>
      <Protected>
        <InviteForm />
      </Protected>
    </Frame>
  );
}
