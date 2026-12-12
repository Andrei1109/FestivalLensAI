"use client";
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { ChangeEvent } from "react";
import { ApiError, cursor, mutation, transfer } from "../http";
import type { PageData, SignedUpload } from "../http";
import { useParticipant } from "../festival";
import { cameraIssueText, useCamera } from "../face-scan";
import Link from "next/link";
import { BackButton, BackLink, PosterTape } from "./kit";
import { TitledScreen } from "./browse";
import { selectionFiles, makeArchive } from "./archive";
import { usePreview } from "./preview";
import { PhotoSkeleton } from "./kit";
import { prepareSelfie } from "./selfie";
import { FanError, FanOffline, isOffline } from "./states";

/**
 * Find my photos, Figma v2 (section 220:20881, frames 238:816…1274 and the states 237:15132…15405):
 * consent, full-screen guided scan (or one uploaded photo), searching, no photos / retry, found and
 * save or share. Same API flow as the guest selfie search (ADR-017, ADR-019).
 */
interface Search {
  searchId: string;
  status: string;
  failureReason: string | null;
  pendingPhotos?: number;
  upload: SignedUpload | null;
  uploads?: (SignedUpload & { frame: number })[];
}
interface Match {
  photoId: string;
  previewUrl: string | null;
  canDownload: boolean;
}

const countLabel = (count: number | string) =>
  `${String(count)} ${String(count) === "1" ? "photo" : "photos"}`;
const consentKey = (festivalId: string) => `festivallens.face-consent.${festivalId}`;
const message = (problem: unknown) => (problem instanceof Error ? problem.message : "Something went wrong.");

function useSearch(festivalId: string) {
  const participant = useParticipant(festivalId);
  const cache = useQueryClient();
  const prefix = `festivallens.search.${festivalId}.`;
  const key = `${prefix}${participant.principal ?? "none"}`;
  const api = `/festivals/${festivalId}/face-searches`;
  const [job, setJob] = useState<string | null>(null);
  const [ownerKey, setOwnerKey] = useState("");
  const loaded = ownerKey === key;
  useEffect(() => {
    setJob(participant.principal ? sessionStorage.getItem(key) : null);
    setOwnerKey(key);
  }, [key, participant.principal]);
  const check = useQuery({
    queryKey: ["search", festivalId, participant.principal, job],
    queryFn: () => participant.call<Search>(`${api}/${job ?? ""}`),
    enabled: Boolean(loaded && job && participant.principal),
    retry: (count, error) => count < 2 && (!(error instanceof ApiError) || error.status >= 500),
    refetchInterval: (query) =>
      query.state.data?.status === "PROCESSING" ? (query.state.dataUpdateCount < 5 ? 2000 : 6000) : false,
  });
  const forget = () => {
    sessionStorage.removeItem(key);
    cache.removeQueries({ queryKey: ["search-results"] });
    setJob(null);
  };
  // A withdrawn or expired search answers 404: start over.
  useEffect(() => {
    if (job && check.error instanceof ApiError && check.error.status === 404) forget();
  });
  return {
    participant,
    api,
    job,
    loaded,
    check,
    remember(searchId: string) {
      const owner = participant.getPrincipal();
      if (owner) sessionStorage.setItem(`${prefix}${owner}`, searchId);
      setJob(searchId);
    },
    forget,
    async withdraw() {
      if (job) await participant.call(`${api}/${job}`, mutation("DELETE"));
      forget();
    },
  };
}

export function FanFindPhotos({
  base,
  festivalId,
  version,
  enabled,
  step,
}: {
  base: string;
  festivalId: string;
  version: string;
  enabled: boolean;
  step?: string;
}) {
  const search = useSearch(festivalId);
  const { frame, setFrame } = usePreview();
  useEffect(() => {
    if (step !== "selfie" && search.loaded && search.participant.ready && !search.job) setFrame(null);
  }, [step, search.loaded, search.participant.ready, search.job, setFrame]);
  if (!enabled)
    return (
      <FanError
        base={base}
        back={base}
        tape="COMING SOON"
        title="Selfie search is off"
        text="The festival has not opened selfie search yet. Please come back later."
      >
        <Link className="fan-button primary" href={`${base}/gallery`}>
          Browse the gallery
        </Link>
      </FanError>
    );
  if (step === "privacy")
    return <Consent base={base} festivalId={festivalId} version={version} search={search} privacy />;
  if (step === "notify") return <Notify base={base} festivalId={festivalId} />;
  if (step === "selfie")
    return <Selfie base={base} festivalId={festivalId} version={version} search={search} />;
  if (!search.loaded || !search.participant.ready) return <SearchLoading base={base} />;
  if (!search.job) return <Consent base={base} festivalId={festivalId} version={version} search={search} />;
  if (search.check.isPaused || isOffline(search.check.error))
    return (
      <FanOffline
        base={base}
        onRetry={() => {
          void search.check.refetch();
        }}
      />
    );
  const status = search.check.data?.status;
  if (status === "COMPLETED") return <Found base={base} search={search} />;
  if (status === "FAILED") return <Retry base={base} search={search} frame={frame} />;
  return <Searching base={base} festivalId={festivalId} search={search} frame={frame} />;
}

type SearchState = ReturnType<typeof useSearch>;

/** C0 · Before your selfie (238:816). The privacy view adds deleting the current search. */
function Consent({
  base,
  festivalId,
  version,
  search,
  privacy = false,
}: {
  base: string;
  festivalId: string;
  version: string;
  search: SearchState;
  privacy?: boolean;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const rules = [
    ["1. Used only to find photos", "Never for ads or training"],
    ["2. Deleted after the event", "Your selfie is not kept"],
    ["3. You can say no", "Browse the gallery instead"],
  ];
  return (
    <TitledScreen
      base={base}
      active="home"
      back={privacy ? `${base}/menu` : base}
      tape={["YOUR FACE, YOUR CHOICE"]}
      title="Before your selfie"
    >
      <div className="fan-consent-hero">
        <img className="fan-shape" src="/ui/hero-fill-yellow.svg" alt="" />
        <img className="fan-consent-burst" src="/ui/hero-texture-burst.svg" alt="" />
        <img className="fan-shape" src="/ui/hero-outline.svg" alt="" />
        <p className="fan-kicker">PRIVACY FIRST</p>
        <h2>
          You stay
          <br />
          in control
        </h2>
        <p className="fan-consent-sub">Three simple rules.</p>
        <img className="fan-consent-person" src="/ui/consent-person.webp" alt="" />
      </div>
      <ol className="fan-rules">
        {rules.map(([title, text], index) => (
          <li key={title}>
            <img className="fan-shape" src={`/ui/check-fill-${index === 1 ? "b" : "a"}.svg`} alt="" />
            <strong>{title}</strong>
            <span>{text}</span>
          </li>
        ))}
      </ol>
      {notice && (
        <p className="fan-note" role="status">
          {notice}
        </p>
      )}
      <div className="fan-actions">
        <button
          type="button"
          className="fan-button primary"
          onClick={() => {
            sessionStorage.setItem(consentKey(festivalId), version);
            router.push(`${base}/find-photos/selfie`);
          }}
        >
          I agree, continue
        </button>
        {privacy && search.job && (
          <button
            type="button"
            className="fan-button secondary"
            disabled={busy}
            onClick={() => {
              if (!confirm("Delete your face search and its results?")) return;
              setBusy(true);
              void search
                .withdraw()
                .then(() => {
                  sessionStorage.removeItem(consentKey(festivalId));
                  setNotice("Your face search was deleted.");
                })
                .catch((problem: unknown) => {
                  setNotice(message(problem));
                })
                .finally(() => {
                  setBusy(false);
                });
            }}
          >
            Delete my face search
          </button>
        )}
      </div>
    </TitledScreen>
  );
}

/** C1 · Selfie (238:968): full-screen camera with the guided scan; the scan starts on arrival. */
function Selfie({
  base,
  festivalId,
  version,
  search,
}: {
  base: string;
  festivalId: string;
  version: string;
  search: SearchState;
}) {
  const router = useRouter();
  const [scanning, setScanning] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const attempt = useRef<{ key: string; file: File; uploaded: boolean; session?: Search } | null>(null);
  const lock = useRef(false);
  const [stage, setStage] = useState("");
  const { frame: preview, setFrame: setPreview, pending } = usePreview();
  const alive = useRef(true);
  const mounted = () => alive.current;
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const picker = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (sessionStorage.getItem(consentKey(festivalId)) !== version) router.replace(`${base}/find-photos`);
    else if (search.participant.ready && !lock.current) {
      const chosen = pending.current;
      pending.current = null;
      if (chosen) void submit(chosen, true);
      else setScanning(true);
    }
  }, [base, festivalId, router, version, search.participant.ready, pending]);

  async function submit(source?: File, fromPicker = false) {
    if (lock.current || !search.participant.ready) return;
    lock.current = true;
    setBusy(true);
    setError(null);
    const { participant, api } = search;
    try {
      if (source) {
        attempt.current = null;
        setPreview(URL.createObjectURL(source));
        setStage("Preparing your photo…");
        const file = fromPicker ? await prepareSelfie(source) : source;
        if (!mounted()) return;

        attempt.current = { key: crypto.randomUUID(), file, uploaded: false };
      }
      const current = attempt.current;
      if (!current) throw new Error("Select your selfie again.");
      setStage("Connecting securely…");
      const result = (current.session ??= await participant.call<Search>(
        api,
        mutation("POST", { consentAccepted: true, consentVersion: version, frames: 1 }, current.key),
      ));
      if (!mounted()) return;
      if (result.status === "AWAITING_SELFIE" && !current.uploaded) {
        const target = result.uploads?.[0] ?? result.upload;
        if (!target) throw new Error("Couldn’t start the upload. Try again.");
        setStage("Uploading your selfie…");
        try {
          await transfer(target, current.file);
        } catch (problem) {
          // A lost response can leave the file already present. The completion
          // endpoint verifies it in storage before queueing this same search.
          if (!(problem instanceof ApiError && (problem.status === 409 || problem.status === 400)))
            throw problem;
        }
        current.uploaded = true;
      }
      if (!mounted()) return;
      setStage("Starting your search…");
      if (result.status === "AWAITING_SELFIE" || result.status === "PROCESSING")
        await participant.call(api + "/" + result.searchId + "/complete", mutation("POST"));
      if (!mounted()) return;

      search.remember(result.searchId);
      router.replace(base + "/find-photos");
    } catch (problem) {
      if (!mounted()) return;
      if (problem instanceof ApiError && problem.status === 404) attempt.current = null;
      if (problem instanceof ApiError && problem.status === 409 && attempt.current)
        attempt.current.uploaded = false;
      setError(isOffline(problem) ? "Connection lost. Try again when you have signal." : message(problem));
      setBusy(false);
      lock.current = false;
    }
  }

  const camera = useCamera(scanning);
  const shoot = () => {
    void camera.capture().then((file) => {
      if (!file) return;
      setScanning(false);
      void submit(file);
    });
  };
  const failed = scanning ? camera.issue : null;
  const pick = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;
    camera.stop();
    setScanning(false);
    void submit(file, true);
  };
  const input = (
    <input
      ref={picker}
      className="fan-sr"
      type="file"
      accept="image/jpeg,image/png,image/webp"
      aria-label="Upload a selfie"
      tabIndex={-1}
      onChange={pick}
    />
  );
  const upload = () => {
    if (!failed) {
      camera.stop();
      setScanning(false);
    }
    picker.current?.click();
  };

  if (busy || (error && attempt.current))
    return (
      <TitledScreen
        base={base}
        active="home"
        back={base + "/find-photos"}
        tape={["AI LOOKS FOR YOU"]}
        title={busy ? "Sending your selfie" : "Upload paused"}
      >
        <ScanPoster frame={preview} />
        <p className="fan-note" role={error ? "alert" : "status"}>
          {error ?? stage}
        </p>
        {busy ? (
          <SlowConnection />
        ) : (
          <div className="fan-actions">
            <button
              type="button"
              className="fan-button primary"
              onClick={() => {
                void submit();
              }}
            >
              Try again
            </button>
            <button
              type="button"
              className="fan-button secondary"
              onClick={() => {
                attempt.current = null;
                setPreview(null);
                setError(null);
                setScanning(true);
              }}
            >
              Retake selfie
            </button>
          </div>
        )}
      </TitledScreen>
    );
  if (failed)
    return (
      <FanError
        base={base}
        back={`${base}/find-photos`}
        tape="CAMERA IS OFF"
        title="We can’t open your camera"
        text={cameraIssueText[failed]}
        tip="Only the photo you take is sent, and it is deleted after the search."
      >
        {input}
        <button
          type="button"
          className="fan-button primary"
          onClick={() => {
            camera.retry();
          }}
        >
          Try again
        </button>
        <button type="button" className="fan-button secondary" onClick={upload}>
          Upload a selfie
        </button>
      </FanError>
    );

  const hint = !scanning
    ? "The camera is off"
    : camera.ready
      ? "Just you in the frame, face well lit"
      : "Allow camera access in your browser…";
  return (
    <div className="fan">
      <div className="fan-screen fan-scan">
        <main id="content">
          <video
            ref={camera.video}
            className="fan-scan-video"
            playsInline
            muted
            autoPlay
            onLoadedData={camera.onFrame}
            onPlaying={camera.onFrame}
            aria-label="Live camera preview"
          />
          <span className="fan-scan-dim" aria-hidden="true" />
          <img className="fan-scan-oval" src="/ui/scan-oval.png" alt="" />
          {(["tl", "tr", "bl", "br"] as const).map((corner) => (
            <img
              key={corner}
              className={`fan-scan-corner ${corner}`}
              src={`/ui/scan-corner-${corner}.svg`}
              alt=""
            />
          ))}
          {camera.ready && <span className="fan-scan-line" aria-hidden="true" />}
          <PosterTape items={["ONE SELFIE, ALL YOUR PHOTOS"]} />
          <div className="fan-header-left">
            <BackLink href={`${base}/find-photos`} />
          </div>
          <section className="fan-scan-card" aria-live="polite">
            <h1>Look at the camera</h1>
            <p role={error || camera.captureError ? "alert" : "status"}>
              {error ?? camera.captureError ?? hint}
            </p>
            <button
              type="button"
              className="fan-scan-shoot"
              disabled={!search.participant.ready || camera.busy || (scanning && !camera.ready)}
              onClick={() => {
                if (scanning) shoot();
                else setScanning(true);
              }}
            >
              {camera.busy ? "Preparing…" : scanning ? "Take selfie" : "Turn camera on"}
            </button>
            {input}
            <button
              type="button"
              className="fan-scan-upload"
              disabled={!search.participant.ready || camera.busy}
              onClick={upload}
            >
              Upload instead
            </button>
          </section>
        </main>
      </div>
    </div>
  );
}

function RetryActions({ base }: { base: string }) {
  const { pending } = usePreview();
  const picker = useRef<HTMLInputElement>(null);
  const router = useRouter();
  const target = base + "/find-photos/selfie";
  return (
    <div className="retry-options">
      <Link
        className="fan-button secondary"
        href={target}
        onClick={() => {
          pending.current = null;
        }}
      >
        Take another selfie
      </Link>
      <input
        hidden
        ref={picker}
        type="file"
        aria-label="Choose another selfie"
        accept="image/jpeg,image/png,image/webp"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (!file) return;
          pending.current = file;
          router.push(target);
        }}
      />
      <button
        type="button"
        className="fan-button pink"
        onClick={() => {
          picker.current?.click();
        }}
      >
        Upload a selfie
      </button>
    </div>
  );
}

/** C1b · Selfie unclear (237:15132): the server rejected the selfie or the scan. */
function Retry({ base, search, frame }: { base: string; search: SearchState; frame: string | null }) {
  const reason = search.check.data?.failureReason ?? "";
  if (reason === "INVALID_SELFIE")
    return (
      <FanError
        base={base}
        back={base}
        tape="TRY THAT AGAIN"
        title="We can’t see your face"
        text="Move to better light and take off sunglasses or hats."
        tip="Hold the phone at eye level."
      >
        <RetryActions base={base} />
        <Link className="fan-button secondary" href={`${base}/gallery`}>
          Browse the gallery
        </Link>
      </FanError>
    );
  const badge = reason.includes("INCONSISTENT") ? "Not the same face" : "Too blurry";
  const tips = ["Face the light", "Take off sunglasses", "Only you in the frame"];
  return (
    <TitledScreen
      base={base}
      active="home"
      back={base}
      tape={["WE COULD NOT SEE YOUR FACE"]}
      title="Try that again"
    >
      <div className="fan-retry">
        <span className="fan-retry-photo">{frame && <img src={frame} alt="Your last selfie" />}</span>
        <img className="fan-retry-ring" src="/ui/retry-ring.svg" alt="" />
        <span className="fan-retry-badge" role="status">
          {badge}
        </span>
      </div>
      <div className="fan-tips">
        <img className="fan-shape" src="/ui/tips-fill.svg" alt="" />
        <p className="fan-kicker">FOR A CLEAR SELFIE</p>
        <ul>
          {tips.map((tip) => (
            <li key={tip}>
              <span aria-hidden="true">✓</span>
              {tip}
            </li>
          ))}
        </ul>
      </div>
      <div className="fan-actions">
        <RetryActions base={base} />
      </div>
    </TitledScreen>
  );
}

const notifyKey = (festivalId: string) => `festivallens.notify.${festivalId}`;

/** C2 · Searching (238:999). The API reports only the status, so the steps follow it. */
function ScanPoster({ frame }: { frame: string | null }) {
  return (
    <div className="scan-poster" aria-hidden="true">
      <div className="scan-print">
        <div>
          {frame ? <img src={frame} alt="" /> : <img className="scan-symbol" src="/ui/scan.svg" alt="" />}
        </div>
        <b>FESTIVALLENS ✦ AI</b>
      </div>
    </div>
  );
}
function SlowConnection() {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setSlow(true);
    }, 5000);
    return () => {
      window.clearTimeout(timer);
    };
  }, []);
  return (
    <div role="status" className="fan-wait">
      <span aria-hidden="true" />
      {slow && "Taking a little longer. Keep this tab open."}
    </div>
  );
}

function SearchLoading({ base, gallery = false }: { base: string; gallery?: boolean }) {
  const { frame } = usePreview();
  if (frame)
    return (
      <TitledScreen
        base={base}
        active="home"
        back={base}
        tape={["AI LOOKS FOR YOU"]}
        title="Finding your photos"
      >
        <ScanPoster frame={frame} />
        <SearchSteps gallery={gallery} />
      </TitledScreen>
    );
  return (
    <TitledScreen base={base} active="home" back={base} tape={["AI LOOKS FOR YOU"]} title="Your photos">
      <PhotoSkeleton />
    </TitledScreen>
  );
}

function SearchSteps({ gallery }: { gallery: boolean }) {
  return (
    <div className="match-progress" role="status">
      <ol aria-label="Search progress">
        {["Selfie", "Matching", "Gallery"].map((label, i) => {
          const current = gallery ? 2 : 1;
          return (
            <li
              key={label}
              aria-current={current === i ? "step" : undefined}
              className={i < current ? "complete" : ""}
            >
              <span>{i < current ? "✓" : i === current ? "✦" : i + 1}</span>
              {label}
            </li>
          );
        })}
      </ol>
      <p>{gallery ? "Getting your gallery ready…" : "Looking through festival photos…"}</p>
    </div>
  );
}
function Searching({
  base,
  festivalId,
  search,
  frame,
}: {
  base: string;
  festivalId: string;
  search: SearchState;
  frame: string | null;
}) {
  const data = search.check.data;
  const status = data?.status;
  useEffect(() => {
    if (status !== "COMPLETED" || !document.hidden) return;
    if (sessionStorage.getItem(notifyKey(festivalId)) !== "on") return;
    if (!("Notification" in window) || Notification.permission !== "granted") return;
    new Notification("Your festival photos are ready", { body: "Open FestivalLens to see them." });
  }, [festivalId, status]);
  const pending = data?.pendingPhotos ?? 0;
  return (
    <TitledScreen
      base={base}
      active="home"
      back={base}
      tape={["AI LOOKS FOR YOU"]}
      title="Finding your photos"
    >
      <ScanPoster frame={frame} />
      <SearchSteps gallery={false} />
      {pending > 0 && <p className="fan-note">{pending} more photos are being indexed.</p>}
      {search.check.error && !isOffline(search.check.error) && (
        <p className="fan-note" role="alert">
          {message(search.check.error)}
          <button
            type="button"
            className="fan-button secondary"
            onClick={() => {
              void search.check.refetch();
            }}
          >
            Try again
          </button>
        </p>
      )}
      <div className="fan-actions">
        <Link className="fan-button secondary" href={`${base}/find-photos/notify`}>
          Notify me when done
        </Link>
      </div>
    </TitledScreen>
  );
}

/** C2c · Notify me (237:15405). Only the phone notification: there is no e-mail alert backend. */
function Notify({ base, festivalId }: { base: string; festivalId: string }) {
  const router = useRouter();
  const [state, setState] = useState<string | null>(null);
  const supported = typeof window !== "undefined" && "Notification" in window;
  return (
    <TitledScreen
      base={base}
      active="home"
      back={`${base}/find-photos`}
      tape={["ONE PING WHEN WE FIND YOU"]}
      title="Get the alert"
    >
      <div className="fan-alert-card">
        <img className="fan-shape" src="/ui/alert-fill.svg" alt="" />
        <img className="fan-alert-texture" src="/ui/alert-texture.svg" alt="" />
        <h2>Phone notification</h2>
        <p>
          One alert in this browser tab.
          <br />
          No account needed.
        </p>
        <button
          type="button"
          className="fan-button primary"
          disabled={!supported}
          onClick={() => {
            void Notification.requestPermission().then((answer) => {
              if (answer !== "granted") {
                setState("Notifications are blocked in this browser.");
                return;
              }
              sessionStorage.setItem(notifyKey(festivalId), "on");
              router.push(`${base}/find-photos`);
            });
          }}
        >
          Allow notifications
        </button>
      </div>
      <p className="fan-note" role="status">
        {state ??
          (supported ? "Keep this tab open: the alert comes from it." : "This browser cannot notify you.")}
      </p>
    </TitledScreen>
  );
}

/** C2b · No photos yet (237:15265). */
function NoPhotos({ base, search }: { base: string; search: SearchState }) {
  const pending = Boolean(search.check.data?.pendingPhotos);
  return (
    <TitledScreen
      base={base}
      active="home"
      back={base}
      tape={[pending ? "MORE PHOTOS ON THE WAY" : "FIND YOUR PHOTOS"]}
      title={pending ? "No photos yet" : null}
    >
      {!pending ? (
        <>
          <h1 className="fan-title">No photos found</h1>
          <div className="fan-nophotos empty-search">
            <img className="fan-shape" src="/ui/nophotos-fill.svg" alt="" />
            <img className="fan-shape" src="/ui/nophotos-texture.svg" alt="" />
            <img className="fan-shape" src="/ui/nophotos-outline.svg" alt="" />
            <h2>
              Try a<br />
              new angle
            </h2>
            <img className="fan-nophotos-person" src="/ui/nophotos-person.webp" alt="" />
          </div>
          <p className="fan-nophotos-tip">
            Face the light and keep your whole face in view. You can also search again after the next show.
          </p>
        </>
      ) : (
        <>
          <div className="fan-nophotos">
            <img className="fan-shape" src="/ui/nophotos-fill.svg" alt="" />
            <img className="fan-shape" src="/ui/nophotos-texture.svg" alt="" />
            <img className="fan-shape" src="/ui/nophotos-outline.svg" alt="" />
            <h2>
              Still looking
              <br />
              for you
            </h2>
            <p>
              New photos
              <br />
              arrive all day.
            </p>
            <img className="fan-nophotos-person" src="/ui/nophotos-person.webp" alt="" />
          </div>
          <p className="fan-nophotos-tip">
            Some photos are still being processed. Search again in a few minutes.
          </p>
        </>
      )}
      <div className="fan-actions">
        <RetryActions base={base} />
        <Link className="fan-button secondary" href={`${base}/gallery`}>
          Browse the gallery
        </Link>
      </div>
    </TitledScreen>
  );
}

const frames = [
  { height: 196, frame: 1 },
  { height: 150, frame: 3 },
  { height: 154, frame: 2 },
  { height: 200, frame: 4 },
];

/** C3 · N photos of you (238:1136), then C4 · Save or share (238:1274). */
function Found({ base, search }: { base: string; search: SearchState }) {
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [sharing, setSharing] = useState(false);
  const [readyPhotos, setReadyPhotos] = useState<Set<string>>(() => new Set());
  const [showPartial, setShowPartial] = useState(false);
  const { participant, api, job } = search;
  const results = useInfiniteQuery({
    queryKey: ["search-results", participant.principal, job],
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) =>
      participant.call<PageData<Match>>(cursor(api + "/" + (job ?? "") + "/results?limit=24", pageParam)),
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    enabled: Boolean(job && participant.principal),
    retry: (count, error) => count < 2 && (!(error instanceof ApiError) || error.status >= 500),
    refetchOnWindowFocus: false,
  });
  const rows = results.data?.pages.flatMap((page) => page.items).filter((row) => row.previewUrl) ?? [];
  const waiting = rows.slice(0, 4).some((row) => !readyPhotos.has(row.photoId)) && !showPartial;
  useEffect(() => {
    if (!waiting) return;
    const timer = window.setTimeout(() => {
      setShowPartial(true);
    }, 3200);
    return () => {
      window.clearTimeout(timer);
    };
  }, [waiting]);
  const { setFrame } = usePreview();
  useEffect(() => {
    if (results.isSuccess) setFrame(null);
  }, [results.isSuccess, setFrame]);
  if (!rows.length && (results.error || results.isPaused))
    return (
      <FanOffline
        base={base}
        onRetry={() => {
          void results.refetch();
        }}
      />
    );
  if (results.isPending) return <SearchLoading base={base} gallery />;
  const empty = results.isSuccess && !rows.length && !results.hasNextPage;
  const count = String(rows.length) + (results.hasNextPage ? "+" : "");
  const picked = selected
    .map((id) => rows.find((row) => row.photoId === id))
    .filter((row) => row !== undefined);
  if (empty) return <NoPhotos base={base} search={search} />;
  if (sharing && picked.length)
    return (
      <Share
        base={base}
        search={search}
        photos={picked}
        onBack={() => {
          setSharing(false);
        }}
      />
    );
  const columns = [rows.filter((_, i) => i % 2 === 0), rows.filter((_, i) => i % 2 === 1)];
  return (
    <TitledScreen
      base={base}
      active="home"
      back={base}
      tape={[`FOUND YOU IN ${countLabel(count).toUpperCase()}`]}
      title={`${countLabel(count)} of you`}
    >
      <p className="fan-subtitle">From fans and official photographers.</p>
      <div className="fan-chips" role="group" aria-label="Filter">
        <button type="button" className="fan-chip" aria-pressed="true">
          All {count}
        </button>
      </div>
      {rows.length > 0 && (
        <div className="fan-masonry fan-found" aria-busy={waiting}>
          {columns.map((column, c) => (
            <div key={c}>
              {column.map((row, i) => {
                const tile = frames[(i * 2 + c) % frames.length] ?? { height: 196, frame: 1 };
                const order = selected.indexOf(row.photoId);
                return (
                  <button
                    type="button"
                    key={row.photoId}
                    className="fan-photo fan-found-tile"
                    style={{ height: tile.height }}
                    disabled={!selecting || !readyPhotos.has(row.photoId)}
                    aria-pressed={selecting ? order >= 0 : undefined}
                    onClick={() => {
                      setSelected((list) =>
                        list.includes(row.photoId)
                          ? list.filter((id) => id !== row.photoId)
                          : [...list, row.photoId],
                      );
                    }}
                  >
                    <img
                      src={row.previewUrl ?? ""}
                      alt="Festival photo of you"
                      className={readyPhotos.has(row.photoId) ? "loaded" : ""}
                      onLoad={() => {
                        setReadyPhotos((old) => new Set(old).add(row.photoId));
                      }}
                      loading={i < 2 ? "eager" : "lazy"}
                      decoding="async"
                      referrerPolicy="no-referrer"
                    />
                    <img className="fan-edge-cut" src={`/ui/found-frame-${String(tile.frame)}.svg`} alt="" />
                    {order >= 0 && <span className="fan-pick">{order + 1}</span>}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      )}
      {results.error && (
        <p className="fan-note" role="alert">
          {message(results.error)}
        </p>
      )}
      <div className="fan-actions">
        {!selecting && <RetryActions base={base} />}
        {rows.length > 0 && !selecting && (
          <button
            type="button"
            className="fan-button primary"
            onClick={() => {
              setSelecting(true);
            }}
          >
            Select photos
          </button>
        )}
        {selecting && (
          <button
            type="button"
            className="fan-button primary"
            disabled={!selected.length}
            onClick={() => {
              setSharing(true);
            }}
          >
            {selected.length ? `Continue with ${String(selected.length)}` : "Tap photos to select"}
          </button>
        )}
        {results.hasNextPage && (
          <button
            type="button"
            className="fan-button secondary"
            disabled={results.isFetchingNextPage}
            onClick={() => {
              void results.fetchNextPage();
            }}
          >
            {results.isFetchingNextPage ? "Loading…" : "Show more photos"}
          </button>
        )}
      </div>
    </TitledScreen>
  );
}

function Share({
  base,
  search,
  photos,
  onBack,
}: {
  base: string;
  search: SearchState;
  photos: Match[];
  onBack: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const allowed = photos.filter((photo) => photo.canDownload);
  const blocked = photos.length - allowed.length;
  const [progress, setProgress] = useState("");
  const selection = useRef<ReturnType<typeof selectionFiles> | null>(null);
  const controller = useRef<AbortController | null>(null);
  const key = allowed.map((p) => p.photoId).join(",");
  const {
    participant: { call },
    api,
    job,
  } = search;
  useEffect(() => {
    if (!key || !job) return;
    const abort = new AbortController();
    controller.current = abort;
    const batch = selectionFiles(call, api + "/" + job + "/results", key.split(","), abort.signal);
    selection.current = batch;
    batch.prepare();
    return () => {
      abort.abort();
      selection.current = null;
    };
  }, [key, call, api, job]);
  async function collect() {
    const batch = selection.current;
    if (!batch) throw new Error("Open your selection again.");
    const update = (done: number) => {
      setProgress("Preparing " + String(done) + " of " + String(allowed.length));
    };
    update(0);
    return batch.collect(update);
  }
  const run = (work: () => Promise<string | null>) => {
    if (busy) return;
    setBusy(true);
    setNotice(null);
    void work()
      .then(setNotice)
      .catch((problem: unknown) => {
        if (problem instanceof DOMException && problem.name === "AbortError") return;
        setNotice(message(problem));
      })
      .finally(() => {
        setProgress("");
        setBusy(false);
      });
  };
  const skipped = blocked ? ` ${countLabel(blocked)} · preview only.` : "";
  return (
    <TitledScreen
      base={base}
      active="home"
      back={base}
      left={<BackButton onClick={onBack} />}
      tape={["SAVE OR SHARE"]}
      title={`${countLabel(photos.length)} selected`}
    >
      <div className="fan-share-stack">
        {photos.slice(0, 3).map((photo, index) => (
          <span key={photo.photoId} className={`fan-share-photo p${String(index + 1)}`}>
            <img src={photo.previewUrl ?? ""} alt="Selected festival photo" referrerPolicy="no-referrer" />
            <img className="fan-edge-cut" src={`/ui/share-cut-${String(index + 1)}.svg`} alt="" />
            <span className="fan-pick">{index + 1}</span>
          </span>
        ))}
      </div>
      <div className="fan-share-card">
        <img className="fan-shape" src="/ui/share-fill-yellow.svg" alt="" />
        <img className="fan-shape" src="/ui/share-texture-waves.svg" alt="" />
        <p className="fan-kicker">READY TO GO</p>
        <h2>
          {allowed.length ? "Save or share your " + countLabel(allowed.length) : "Your private gallery"}
        </h2>
        <p className="fan-share-sub">
          {allowed.length
            ? "One ZIP with your selected photos."
            : "The festival link keeps your photos private."}
        </p>
      </div>
      {notice && (
        <p className="fan-note" role="status">
          {notice}
        </p>
      )}
      <div className="fan-actions fan-share-actions" aria-live="polite">
        {allowed.length > 0 && (
          <>
            <button
              type="button"
              className="fan-button primary"
              disabled={busy}
              onClick={() => {
                run(async () => {
                  const abort = controller.current;
                  if (!abort) throw new Error("Open your selection again.");
                  const files = await collect();
                  setProgress("Creating ZIP…");
                  const archive = await makeArchive(files, abort.signal);
                  abort.signal.throwIfAborted();
                  const link = document.createElement("a");
                  link.href = URL.createObjectURL(archive);
                  link.download = "FestivalLens-" + (base.split("/").at(-1) ?? "photos") + ".zip";
                  document.body.append(link);
                  link.click();
                  link.remove();
                  window.setTimeout(() => {
                    URL.revokeObjectURL(link.href);
                  }, 60000);
                  return "ZIP download started." + skipped;
                });
              }}
            >
              {progress || "Download ZIP"}
            </button>
            <button
              type="button"
              className="fan-button pink"
              disabled={busy}
              onClick={() => {
                run(async () => {
                  const files = await collect();
                  if (!("canShare" in navigator) || !navigator.canShare({ files }))
                    return "Sharing photos is not supported on this device. Save them first.";
                  await navigator.share({ files });
                  return skipped.trim() || null;
                });
              }}
            >
              Share photos
            </button>
          </>
        )}
        <button
          type="button"
          className="fan-button secondary"
          disabled={busy}
          onClick={() => {
            run(async () => {
              await navigator.clipboard.writeText(`${location.origin}${base}`);
              return "Festival link copied.";
            });
          }}
        >
          Copy link
        </button>
      </div>
    </TitledScreen>
  );
}
