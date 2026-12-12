"use client";
import type { ReactNode } from "react";
import { TitledScreen } from "./browse";

/**
 * Shared error screen (Figma "Error states", 237:16026): tilted pink tile with ✕, centred title and
 * text, a yellow tip card and the actions at the bottom.
 */
export function FanError({
  base,
  back,
  tape,
  title,
  text,
  tip,
  children,
}: {
  base: string;
  back: string;
  tape: string;
  title: string;
  text: string;
  tip?: string;
  children: ReactNode;
}) {
  return (
    <TitledScreen base={base} active="home" back={back} tape={[tape]} title={null}>
      <div className="fan-error" role="alert">
        <span className="fan-error-tile" aria-hidden="true">
          <i />
          <b>✕</b>
        </span>
        <h1>{title}</h1>
        <p>{text}</p>
        {tip && <p className="fan-error-tip">{tip}</p>}
      </div>
      <div className="fan-actions">{children}</div>
    </TitledScreen>
  );
}

/** "Error · No connection" (237:16403). */
export function FanOffline({ base, onRetry }: { base: string; onRetry: () => void }) {
  return (
    <FanError
      base={base}
      back={base}
      tape="NO SIGNAL"
      title="You are offline"
      text="Festival networks get busy. Check your connection, then try again."
      tip="Nothing is lost. Try again when the signal is back."
    >
      <button type="button" className="fan-button primary" onClick={onRetry}>
        Try again
      </button>
      <a className="fan-button secondary" href={base}>
        Back home
      </a>
    </FanError>
  );
}

/** A network failure, as opposed to an API answer. */
export function isOffline(error: unknown) {
  return (
    error instanceof TypeError || (typeof navigator !== "undefined" && !navigator.onLine && Boolean(error))
  );
}

/** A0 · Loading (237:15842): yellow screen with the framed wordmark. */
export function FanLoading() {
  return (
    <div className="fan">
      <div className="fan-screen fan-screen-yellow fan-loading" aria-busy="true">
        <main id="content">
          <div className="fan-wordmark">
            <img className="fan-wordmark-logo" src="/ui/wordmark.svg" alt="FestivalLens AI" />
            <img className="tl" src="/ui/wordmark-corner-tl.svg" alt="" />
            <img className="tr" src="/ui/wordmark-corner-tr.svg" alt="" />
            <img className="bl" src="/ui/wordmark-corner-bl.svg" alt="" />
            <img className="br" src="/ui/wordmark-corner-br.svg" alt="" />
          </div>
          <p className="fan-loading-line" role="status">
            Find yourself in the crowd.
          </p>
        </main>
      </div>
    </div>
  );
}
