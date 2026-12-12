"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useAccount } from "../base";
import { useCamera } from "../face-scan";
import { ApiError, mutation } from "../http";
import { useSession } from "../session";
import { BackLink, Header } from "./kit";
import { FanError } from "./states";

/**
 * B7 · Staff · Validate code (237:15691). The QR on the fan's reward screen holds the reward code.
 * Redemption is one atomic call, so the card says "Code scanned" before it is marked as used and
 * only shows a check after the server accepted it.
 */
interface Detector {
  detect: (source: HTMLVideoElement) => Promise<{ rawValue: string }[]>;
}
type DetectorClass = new (options: { formats: string[] }) => Detector;
const Barcode = () => (globalThis as { BarcodeDetector?: DetectorClass }).BarcodeDetector;

type Result =
  { state: "used"; title: string; code: string } | { state: "failed"; text: string; code: string };

const failures: Record<string, string> = {
  REWARD_ALREADY_REDEEMED: "This code was already used.",
  REWARD_CODE_EXPIRED: "This code has expired.",
  REWARD_CODE_REVOKED: "This code was cancelled.",
  INVALID_REWARD_CODE: "This code is not valid for this brand.",
  RATE_LIMITED: "Too many tries. Wait a minute, then try again.",
};

export function FanStaff({ brandId }: { brandId: string }) {
  const { identity, ready, call } = useSession();
  const account = useAccount();
  const back = `/brand/${brandId}`;
  const staff = Boolean(account.data?.brandRoles.some((row) => row.brandId === brandId));
  const [manual, setManual] = useState(!Barcode());
  const [code, setCode] = useState("");
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const scanning = staff && !manual && !code && !result;
  const camera = useCamera(scanning, "environment");
  const { video, ready: live } = camera;

  useEffect(() => {
    const Detector = Barcode();
    if (!scanning || !live || !Detector) return;
    const detector = new Detector({ formats: ["qr_code"] });
    let stopped = false;
    const timer = window.setInterval(() => {
      const el = video.current;
      if (!el || stopped) return;
      void detector
        .detect(el)
        .then((found) => {
          const value = found[0]?.rawValue.trim();
          if (!value || stopped) return;
          stopped = true;
          setCode(value);
        })
        .catch(() => undefined);
    }, 350);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [live, scanning, video]);

  async function redeem() {
    if (!code || busy) return;
    setBusy(true);
    try {
      const output = await call<{ rewardTitle: string }>(
        `/brands/${brandId}/rewards/redeem`,
        mutation("POST", { code }),
      );
      setResult({ state: "used", title: output.rewardTitle, code });
    } catch (error) {
      const known = error instanceof ApiError && error.code ? failures[error.code] : undefined;
      setResult({
        state: "failed",
        code,
        text: known ?? (error instanceof Error ? error.message : "The code could not be checked."),
      });
    } finally {
      setBusy(false);
    }
  }
  const next = () => {
    setCode("");
    setTyped("");
    setResult(null);
  };

  if (ready && !identity)
    return (
      <FanError
        base="/"
        back="/"
        tape="FOR BAR STAFF ONLY"
        title="Log in to validate codes"
        text="Use the account the brand invited."
      >
        <Link
          className="fan-button primary"
          href={`/auth/login?next=${encodeURIComponent(`${back}/redeem`)}`}
        >
          Log in
        </Link>
      </FanError>
    );
  if (account.data && !staff)
    return (
      <FanError
        base="/"
        back={back}
        tape="FOR BAR STAFF ONLY"
        title="Only brand staff can do this"
        text="Ask the brand owner to invite your account."
      >
        <Link className="fan-button primary" href={back}>
          Back
        </Link>
      </FanError>
    );

  const badge = result ? (result.state === "used" ? "✓  Marked as used" : "✕  Not accepted") : "Code scanned";
  return (
    <div className="fan">
      <div className="fan-screen fan-screen-white">
        <main id="content">
          <Header tape={["FOR BAR STAFF ONLY"]} left={<BackLink href={back} />} />
          <section className="fan-page">
            <h1 className="fan-title">Validate reward</h1>
            <div className="fan-staff-scanner">
              <img className="fan-shape" src="/ui/staff-scanner-fill.svg" alt="" />
              {scanning && (
                <video
                  ref={video}
                  className="fan-staff-video"
                  playsInline
                  muted
                  autoPlay
                  onLoadedData={camera.onFrame}
                  onPlaying={camera.onFrame}
                  aria-label="Live camera preview"
                />
              )}
              <i className="tl" />
              <i className="tr" />
              <i className="bl" />
              <i className="br" />
              {manual ? (
                <form
                  className="fan-staff-type"
                  onSubmit={(event) => {
                    event.preventDefault();
                    setResult(null);
                    setCode(typed.trim());
                  }}
                >
                  <label htmlFor="staff-code">Reward code</label>
                  <input
                    id="staff-code"
                    value={typed}
                    autoComplete="off"
                    autoCapitalize="characters"
                    spellCheck={false}
                    minLength={4}
                    maxLength={64}
                    onChange={(event) => {
                      setTyped(event.target.value);
                    }}
                  />
                  <button type="submit" disabled={typed.trim().length < 4}>
                    Check
                  </button>
                </form>
              ) : (
                <p role="status">
                  {code
                    ? "Code scanned"
                    : camera.issue
                      ? "The camera is off. Type the code instead."
                      : live
                        ? "Point at the fan code"
                        : "Starting the camera…"}
                </p>
              )}
            </div>
            {code && (
              <div
                className={`fan-staff-result${result?.state === "failed" ? " failed" : ""}`}
                role={result ? "alert" : undefined}
              >
                <img className="fan-shape" src="/ui/staff-result-fill.svg" alt="" />
                <img className="fan-staff-texture" src="/ui/staff-result-texture.svg" alt="" />
                <span className="fan-staff-badge">{badge}</span>
                <h2>{result?.state === "used" ? result.title : result ? result.text : "Ready to check"}</h2>
                <p>{code} · one use only</p>
              </div>
            )}
            <div className="fan-actions">
              {result ? (
                <button type="button" className="fan-button primary" onClick={next}>
                  Next code
                </button>
              ) : (
                <button
                  type="button"
                  className="fan-button primary"
                  disabled={!code || busy}
                  onClick={() => void redeem()}
                >
                  {busy ? "Checking…" : "Mark as used"}
                </button>
              )}
              <button
                type="button"
                className="fan-button secondary"
                onClick={() => {
                  next();
                  setManual((value) => !value || !Barcode());
                }}
              >
                {manual && Barcode() ? "Scan the code instead" : "Type the code instead"}
              </button>
            </div>
          </section>
        </main>
      </div>
    </div>
  );
}
