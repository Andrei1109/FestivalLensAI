"use client";
import { Celebration } from "./motion";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";
import QRCode from "qrcode";
import { useEffect, useRef, useState } from "react";
import type { CSSProperties, ChangeEvent, ReactNode } from "react";
import type { DeviceLocation } from "@/shared/contracts/geo";
import { cameraIssueText, useCamera } from "../face-scan";
import { ApiError, cursor, mutation, request, transfer } from "../http";
import type { PageData, SignedUpload } from "../http";
import { useSession } from "../session";
import { BackLink, Header, MenuLink } from "./kit";
import { FanError, FanLoading } from "./states";

/**
 * One challenge, Figma section 1: the Tuborg (249:1958…2128), Red Bull (249:2215…2364) and
 * Coca-Cola (249:3713…3859) frames are one flow with brand themes. Name and copy come from the
 * challenge data; the colours rotate per brand because the API has no brand colours, and the
 * art is a generic festival photo, never a brand logo. States: B4b Not accepted (237:15551) and
 * the errors Outside the zone, Under 18 and Reward already claimed (237:16651, 17023, 17147).
 */
interface Challenge {
  id: string;
  title: string;
  description: string | null;
  instructions: string;
  status: string;
  requiresAgeConfirmation: boolean;
  brand: { name: string; slug: string };
  reward: { title: string; description: string | null; available: boolean } | null;
  ruleTypes: string[] | null;
}
interface Submission {
  submissionId: string;
  challengeId: string;
  processingStatus: string;
  validationStatus: string;
  rewardStatus: string;
  reasonCodes: string[];
  rules: { ruleId: string; type: string; required: boolean; result: string; reasonCode: string | null }[];
}
interface Reward {
  allocationId: string;
  status: string;
  code: string | null;
  expiresAt: string | null;
  reward: { title: string; redemptionLocation: string | null };
  challenge: { id: string };
}

const themes = ["green", "navy", "red"] as const;
function theme(slug: string) {
  let hash = 0;
  for (const char of slug) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return themes[hash % themes.length] ?? "green";
}
const ageKey = (id: string) => `festivallens.age.${id}`;
/** Previews of photos sent in this tab, so the result screen can show them. Never stored. */
const previews = new Map<string, string>();

function useChallenge(slug: string, id: string) {
  return useQuery({
    queryKey: ["fan-challenge", slug, id],
    queryFn: async () => {
      const path = `/public/festivals/${encodeURIComponent(slug)}/challenges`;
      let next: string | null = null;
      const seen = new Set<string>();
      for (;;) {
        const page: PageData<Challenge> = await request<PageData<Challenge>>(cursor(path, next));
        const found = page.items.find((item) => item.id === id);
        if (found) return found;
        if (!page.nextCursor || seen.has(page.nextCursor)) return null;
        seen.add(page.nextCursor);
        next = page.nextCursor;
      }
    },
  });
}

function rule(type: string, brand: string): [string, string] {
  switch (type) {
    case "required_product":
      return [`${brand} product is visible`, "AI content check"];
    case "product_held":
      return ["Product in your hand", "AI content check"];
    case "required_logo":
      return [`${brand} logo is visible`, "AI content check"];
    case "brand_booth":
      return [`At the ${brand} spot`, "AI content check"];
    case "minimum_people":
      return ["Enough people in the photo", "AI content check"];
    case "visual_context":
      return ["The right scene", "AI content check"];
    case "required_zone":
      return ["Inside the challenge zone", "From your location"];
    case "capture_time_window":
      return ["Taken during the challenge", "From the photo time"];
    default:
      return ["Photo check", "AI content check"];
  }
}

/** Brand hero: festival art with the brand colour, brand name and the yellow tape. */
function BrandScreen({
  challenge,
  back,
  hero,
  children,
}: {
  challenge: Challenge;
  back: string;
  hero: number;
  children: ReactNode;
}) {
  const words = `${challenge.brand.name} ${challenge.title}${challenge.requiresAgeConfirmation ? " · 18+" : ""}`;
  return (
    <div className="fan">
      <div
        className={`fan-screen fan-brand fan-brand-${theme(challenge.brand.slug)}`}
        style={{ "--hero": `${String(hero)}px` } as CSSProperties}
      >
        <main id="content">
          <header className="fan-brand-hero">
            <img className="fan-brand-art" src="/ui/challenge-stage.webp" alt="" />
            <span className="fan-brand-shade" aria-hidden="true" />
            <div className="fan-header-left">
              <BackLink href={back} />
            </div>
            <p className="fan-brand-name">{challenge.brand.name.toUpperCase()}</p>
            <div className="fan-tape fan-tape-yellow" aria-hidden="true">
              {Array.from({ length: 4 }, (_, index) => (
                <span key={index}>
                  <b>{words.toUpperCase()}</b>
                  <i>✦</i>
                </span>
              ))}
            </div>
          </header>
          <section className="fan-page fan-brand-page">{children}</section>
        </main>
      </div>
    </div>
  );
}

function Rows({ rows }: { rows: [string, string, ("ok" | "no")?][] }) {
  return (
    <ul className="fan-brand-rows">
      {rows.map(([title, text, mark], index) => (
        <li key={title} className={mark ? `marked ${mark}` : undefined}>
          <img className="fan-shape" src={`/ui/brand-row-${index % 2 ? "b" : "a"}.svg`} alt="" />
          {mark && (
            <span className="fan-brand-mark" aria-label={mark === "ok" ? "Passed" : "Not passed"}>
              {mark === "ok" ? "✓" : "✕"}
            </span>
          )}
          <strong>{title}</strong>
          <span>{text}</span>
        </li>
      ))}
    </ul>
  );
}

export function FanChallenge({
  base,
  slug,
  id,
  step,
  version,
}: {
  base: string;
  slug: string;
  id: string;
  step: string[];
  version: string;
}) {
  const query = useChallenge(slug, id);
  const challenge = query.data;
  const list = `${base}/challenges`;
  if (!challenge)
    return query.isPending ? (
      <FanLoading />
    ) : (
      <FanError
        base={base}
        back={list}
        tape="NOT FOUND"
        title="This challenge is not here"
        text={query.error ? "We could not load it. Try again in a moment." : "It may have ended."}
      >
        <Link className="fan-button primary" href={list}>
          All challenges
        </Link>
      </FanError>
    );
  const here = `${list}/${challenge.id}`;
  if (step[0] === "age") return <AgeCheck base={base} challenge={challenge} here={here} />;
  if (step[0] === "join") return <Join challenge={challenge} here={here} />;
  if (step[0] === "snap") return <Snap base={base} challenge={challenge} here={here} version={version} />;
  if (step[0] === "check" && step[1])
    return <Check base={base} challenge={challenge} here={here} submissionId={step[1]} />;
  return <Intro challenge={challenge} back={list} here={here} />;
}

/** Where "Join challenge" goes: the age check first, then log in, then the camera. */
function useNext(challenge: Challenge, here: string) {
  const { identity } = useSession();
  return () => {
    if (challenge.requiresAgeConfirmation && sessionStorage.getItem(ageKey(challenge.id)) !== "yes")
      return `${here}/age`;
    return identity ? `${here}/snap` : `${here}/join`;
  };
}

/** Challenge (249:1958). */
function Intro({ challenge, back, here }: { challenge: Challenge; back: string; here: string }) {
  const router = useRouter();
  const next = useNext(challenge, here);
  const open = challenge.status === "ACTIVE";
  const reward = challenge.reward?.title;
  return (
    <BrandScreen challenge={challenge} back={back} hero={318}>
      <h1 className="fan-title">{challenge.title}</h1>
      <p className="fan-brand-lead">
        {challenge.description ?? (reward ? `${reward} for one validated photo.` : "One validated photo.")}
      </p>
      <Rows
        rows={[
          ["1. Snap the photo", challenge.instructions || "Follow the task on the camera screen"],
          ["2. AI checks it", "Photo content, place and time"],
          ["3. Get your code", reward ? `${reward}, saved in My rewards` : "Saved in My rewards"],
        ]}
      />
      <div className="fan-actions">
        <button
          type="button"
          className="fan-button primary"
          disabled={!open}
          onClick={() => {
            router.push(next());
          }}
        >
          {open ? "Join challenge" : "This challenge is closed"}
        </button>
      </div>
    </BrandScreen>
  );
}

/** Age check (249:1992) and "Error · Under 18" (237:17023). */
function AgeCheck({ base, challenge, here }: { base: string; challenge: Challenge; here: string }) {
  const router = useRouter();
  const { identity } = useSession();
  const [under, setUnder] = useState(false);
  if (under)
    return (
      <FanError
        base={base}
        back={here}
        tape="18+ ONLY"
        title="This challenge is 18+"
        text="It is only for adults. There is more to win."
      >
        <Link className="fan-button primary" href={`${base}/challenges`}>
          See other challenges
        </Link>
        <Link className="fan-button secondary" href={base}>
          Back home
        </Link>
      </FanError>
    );
  return (
    <BrandScreen challenge={challenge} back={here} hero={468}>
      <h1 className="fan-title fan-title-32">
        Are you 18
        <br />
        or older?
      </h1>
      <p className="fan-brand-lead">This challenge has an age limit. It is only for adults.</p>
      <div className="fan-actions">
        <button
          type="button"
          className="fan-button primary"
          onClick={() => {
            sessionStorage.setItem(ageKey(challenge.id), "yes");
            router.push(identity ? `${here}/snap` : `${here}/join`);
          }}
        >
          Yes, I am 18 or older
        </button>
        <button
          type="button"
          className="fan-button secondary"
          onClick={() => {
            setUnder(true);
          }}
        >
          No, take me back
        </button>
      </div>
    </BrandScreen>
  );
}

/** Log in (249:2016). Accounts use e-mail and password, so only those buttons are shown. */
function Join({ challenge, here }: { challenge: Challenge; here: string }) {
  const router = useRouter();
  const { identity, ready } = useSession();
  useEffect(() => {
    if (ready && identity) router.replace(`${here}/snap`);
  }, [here, identity, ready, router]);
  const next = encodeURIComponent(`${here}/snap`);
  return (
    <BrandScreen challenge={challenge} back={here} hero={340}>
      <h1 className="fan-title">Join the challenge</h1>
      <p className="fan-brand-lead">We save your reward to your account.</p>
      <Rows
        rows={[
          [challenge.reward?.title ?? "Your reward", "Saved in My rewards"],
          ["Your location is checked once", "When you send the photo. It is not saved."],
        ]}
      />
      <div className="fan-actions">
        <Link className="fan-button primary" href={`/auth/login?next=${next}`}>
          Log in with email
        </Link>
        <Link className="fan-button secondary" href={`/auth/register?next=${next}`}>
          Create an account
        </Link>
      </div>
    </BrandScreen>
  );
}

type Place =
  { state: "finding" } | { state: "ready"; location: DeviceLocation } | { state: "failed"; text: string };

function locate(): Promise<DeviceLocation> {
  return new Promise((resolve, reject) => {
    if (!("geolocation" in navigator) || !window.isSecureContext) {
      reject(new Error("Location needs HTTPS and a supported browser."));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      ({ coords, timestamp }) => {
        if (coords.accuracy <= 0 || coords.accuracy > 50) {
          reject(new Error("Your location is not precise enough. Turn on precise location and try again."));
          return;
        }
        resolve({
          latitude: coords.latitude,
          longitude: coords.longitude,
          accuracyMeters: coords.accuracy,
          observedAt: new Date(timestamp).toISOString(),
        });
      },
      (error) => {
        reject(
          new Error(
            error.code === 1
              ? "Allow location access in your browser settings to join."
              : error.code === 3
                ? "Finding your location took too long. Try again."
                : "Your location is not available. Check GPS and try again.",
          ),
        );
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 },
    );
  });
}

/** Snap (249:2050): rear camera, the task card, the gallery shortcut and the shutter. */
function Snap({
  base,
  challenge,
  here,
  version,
}: {
  base: string;
  challenge: Challenge;
  here: string;
  version: string;
}) {
  const router = useRouter();
  const { identity, ready, call } = useSession();
  const camera = useCamera(Boolean(identity), "environment");
  const picker = useRef<HTMLInputElement>(null);
  const attempt = useRef<{ key: string; sent: boolean }>({ key: "", sent: false });
  const [place, setPlace] = useState<Place>({ state: "finding" });
  const [sponsor, setSponsor] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<ApiError | Error | null>(null);
  const aged = !challenge.requiresAgeConfirmation;
  useEffect(() => {
    if (!ready) return;
    if (!identity) router.replace(`${here}/join`);
    else if (!aged && sessionStorage.getItem(ageKey(challenge.id)) !== "yes") router.replace(`${here}/age`);
  }, [aged, challenge.id, here, identity, ready, router]);
  const find = () => {
    setPlace({ state: "finding" });
    locate()
      .then((location) => {
        setPlace({ state: "ready", location });
      })
      .catch((error: unknown) => {
        setPlace({ state: "failed", text: error instanceof Error ? error.message : "Location is off." });
      });
  };
  useEffect(find, []);

  async function send(file: File) {
    setBusy(true);
    setProblem(null);
    try {
      // Always a fresh reading: the server checks the zone with the position at the moment of sending.
      const location = await locate().catch((error: unknown) => {
        setPlace({ state: "failed", text: error instanceof Error ? error.message : "Location is off." });
        throw error;
      });
      setPlace({ state: "ready", location });
      attempt.current.key ||= crypto.randomUUID();
      const result = await call<{ submissionId: string; upload: SignedUpload | null }>(
        `/challenges/${challenge.id}/submissions`,
        mutation(
          "POST",
          {
            location,
            contentType: file.type,
            sizeBytes: file.size,
            termsAccepted: true,
            termsVersion: version,
            ageConfirmed: !aged,
            sponsorPhotoAccessConsent: sponsor,
          },
          attempt.current.key,
        ),
      );
      if (result.upload && !attempt.current.sent) {
        await transfer(result.upload, file);
        attempt.current.sent = true;
      }
      await call(`/submissions/${result.submissionId}/complete`, mutation("POST"));
      previews.set(result.submissionId, URL.createObjectURL(file));
      router.push(`${here}/check/${result.submissionId}`);
    } catch (error) {
      if (error instanceof ApiError && error.status === 410) attempt.current = { key: "", sent: false };
      setProblem(error instanceof Error ? error : new Error("Something went wrong."));
      setBusy(false);
    }
  }
  const pick = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;
    attempt.current = { key: "", sent: false };
    camera.stop();
    void send(file);
  };
  const code = problem instanceof ApiError ? problem.code : undefined;
  const list = `${base}/challenges`;

  if (code === "OUTSIDE_ZONE")
    return (
      <FanError
        base={base}
        back={here}
        tape="TOO FAR AWAY"
        title="You are outside the challenge zone"
        text="Move to the challenge spot at the festival, then try again."
        tip="Your location is checked once and not saved."
      >
        <button
          type="button"
          className="fan-button primary"
          onClick={() => {
            setProblem(null);
            camera.retry();
            find();
          }}
        >
          Try again
        </button>
        <Link className="fan-button secondary" href={list}>
          All challenges
        </Link>
      </FanError>
    );
  if (code === "REWARD_ALREADY_RECEIVED")
    return (
      <FanError
        base={base}
        back={here}
        tape="ONE PER FAN"
        title="You already won this"
        text="One reward per fan. Your code is saved in My rewards."
      >
        <Link className="fan-button primary" href={`${base}/rewards`}>
          Open My rewards
        </Link>
        <Link className="fan-button secondary" href={list}>
          All challenges
        </Link>
      </FanError>
    );
  if (code === "PARTICIPATION_LIMIT_REACHED" || code === "CHALLENGE_NOT_ACTIVE")
    return (
      <FanError
        base={base}
        back={here}
        tape={code === "CHALLENGE_NOT_ACTIVE" ? "CLOSED" : "NO TRIES LEFT"}
        title={code === "CHALLENGE_NOT_ACTIVE" ? "This challenge is closed" : "No tries left"}
        text={
          code === "CHALLENGE_NOT_ACTIVE"
            ? "It does not accept photos right now."
            : "You used all your tries for this challenge."
        }
      >
        <Link className="fan-button primary" href={list}>
          See other challenges
        </Link>
        <Link className="fan-button secondary" href={base}>
          Back home
        </Link>
      </FanError>
    );
  if (camera.issue)
    return (
      <FanError
        base={base}
        back={here}
        tape="CAMERA IS OFF"
        title="We can’t open your camera"
        text={cameraIssueText[camera.issue]}
      >
        <input
          ref={picker}
          className="fan-sr"
          type="file"
          accept="image/jpeg,image/png,image/webp"
          aria-label="Choose a photo"
          tabIndex={-1}
          onChange={pick}
        />
        {problem && (
          <p className="fan-form-error" role="alert">
            {problem.message}
          </p>
        )}
        <button type="button" className="fan-button primary" disabled={busy} onClick={camera.retry}>
          Try again
        </button>
        <button
          type="button"
          className="fan-button secondary"
          disabled={busy}
          onClick={() => picker.current?.click()}
        >
          {busy ? "Sending…" : "Choose a photo"}
        </button>
      </FanError>
    );

  const chip =
    place.state === "ready"
      ? "Location ready"
      : place.state === "finding"
        ? "Finding your location…"
        : "Location is off";
  return (
    <div className="fan">
      <div className="fan-screen fan-snap">
        <main id="content">
          <video
            ref={camera.video}
            className="fan-snap-video"
            playsInline
            muted
            autoPlay
            onLoadedData={camera.onFrame}
            onPlaying={camera.onFrame}
            aria-label="Live camera preview"
          />
          <span className="fan-snap-dim" aria-hidden="true" />
          <div className="fan-header-left">
            <BackLink href={here} />
          </div>
          <div className="fan-tape fan-snap-tape" aria-hidden="true">
            {Array.from({ length: 5 }, (_, index) => (
              <span key={index}>
                <b>SNAP FOR {challenge.brand.name.toUpperCase()}</b>
                <i>✦</i>
              </span>
            ))}
          </div>
          {place.state === "failed" ? (
            <button type="button" className="fan-snap-chip off" onClick={find}>
              {chip} · Retry
            </button>
          ) : (
            <span className={`fan-snap-chip ${place.state}`} role="status">
              {chip}
            </span>
          )}
          {(["tl", "tr", "bl", "br"] as const).map((corner) => (
            <img
              key={corner}
              className={`fan-snap-corner ${corner}`}
              src={`/ui/snap-corner-${corner}.svg`}
              alt=""
            />
          ))}
          <section className="fan-snap-task" aria-live="polite">
            <img className="fan-shape" src="/ui/snap-task-fill.svg" alt="" />
            <img className="fan-shape" src="/ui/snap-task-texture.svg" alt="" />
            <p className="fan-kicker">YOUR TASK</p>
            <h1>{challenge.instructions || challenge.title}</h1>
            {problem || place.state === "failed" ? (
              <p role="alert">{problem?.message ?? (place.state === "failed" ? place.text : "")}</p>
            ) : (
              <label>
                <input
                  type="checkbox"
                  checked={sponsor}
                  disabled={busy}
                  onChange={(event) => {
                    setSponsor(event.target.checked);
                  }}
                />
                Let {challenge.brand.name} see my photo
              </label>
            )}
          </section>
          <p className="fan-snap-terms">Sending a photo means you agree to the photo check.</p>
          <input
            ref={picker}
            className="fan-sr"
            type="file"
            accept="image/jpeg,image/png,image/webp"
            aria-label="Choose a photo"
            tabIndex={-1}
            onChange={pick}
          />
          <button
            type="button"
            className="fan-snap-gallery"
            disabled={busy}
            onClick={() => picker.current?.click()}
          >
            Choose a photo
          </button>
          <button
            type="button"
            className="fan-snap-shutter"
            aria-label={busy ? "Sending your photo" : "Take the photo"}
            disabled={busy || camera.busy || !camera.ready}
            onClick={() => {
              void camera.capture().then((file) => {
                if (file) void send(file);
              });
            }}
          >
            <i />
          </button>
        </main>
      </div>
    </div>
  );
}

const running = (submission?: Submission) =>
  !submission || ["AWAITING_UPLOAD", "QUEUED", "PROCESSING"].includes(submission.processingStatus);

/** AI check (249:2095), then Reward (249:2128), B4b Not accepted (237:15551) or a review state. */
function Check({
  base,
  challenge,
  here,
  submissionId,
}: {
  base: string;
  challenge: Challenge;
  here: string;
  submissionId: string;
}) {
  const { call, identity, ready } = useSession();
  const router = useRouter();
  useEffect(() => {
    if (ready && !identity) router.replace(`${here}/join`);
  }, [here, identity, ready, router]);
  const submission = useQuery({
    queryKey: ["fan-submission", identity, submissionId],
    queryFn: () => call<Submission>(`/submissions/${encodeURIComponent(submissionId)}`),
    enabled: Boolean(identity),
    refetchInterval: (query) => {
      const data = query.state.data;
      if (running(data)) return 2000;
      if (data?.validationStatus === "APPROVED" && ["NOT_EVALUATED", "PENDING"].includes(data.rewardStatus))
        return 2000;
      return data?.validationStatus === "MANUAL_REVIEW" ? 15000 : false;
    },
  });
  const data = submission.data;
  const won = data?.validationStatus === "APPROVED" && data.rewardStatus === "ALLOCATED";
  const rewards = useQuery({
    queryKey: ["fan-challenge-reward", identity, challenge.id],
    queryFn: () => call<PageData<Reward>>("/me/rewards"),
    enabled: won,
  });
  const brand = challenge.brand.name;
  const list = `${base}/challenges`;

  if (won) {
    const reward = rewards.data?.items.find((item) => item.challenge.id === challenge.id && item.code);
    return <Unlocked base={base} challenge={challenge} reward={reward} />;
  }
  if (data?.validationStatus === "REJECTED") {
    if (data.reasonCodes.includes("UNSAFE_CONTENT"))
      return (
        <FanError
          base={base}
          back={here}
          tape="NOT THIS ONE"
          title="This photo can’t be used"
          text="It does not pass the content check."
          tip="Real festival photos, no unsafe content."
        >
          <Link className="fan-button primary" href={`${here}/snap`}>
            Retake photo
          </Link>
          <Link className="fan-button secondary" href={list}>
            All challenges
          </Link>
        </FanError>
      );
    const preview = previews.get(submissionId);
    return (
      <div className="fan">
        <div className="fan-screen fan-screen-white">
          <main id="content">
            <Header
              tape={["THE AI COULD NOT CONFIRM IT"]}
              left={<BackLink href={here} />}
              right={<MenuLink base={base} />}
            />
            <section className="fan-page">
              <h1 className="fan-title">Almost there</h1>
              {preview && (
                <figure className="fan-retake">
                  <img src={preview} alt="Your photo" />
                  <figcaption>Your photo</figcaption>
                </figure>
              )}
              <Rows
                rows={data.rules.map((item) => {
                  const [title] = rule(item.type, brand);
                  const passed = item.result === "PASS" || item.result === "SKIPPED";
                  return [title, passed ? "Looks good" : "Not found in this photo", passed ? "ok" : "no"];
                })}
              />
              <div className="fan-actions">
                <Link className="fan-button primary" href={`${here}/snap`}>
                  Retake photo
                </Link>
              </div>
            </section>
          </main>
        </div>
      </div>
    );
  }
  if (data?.validationStatus === "MANUAL_REVIEW")
    return (
      <FanError
        base={base}
        back={here}
        tape="A PERSON TAKES A LOOK"
        title="Your photo is in review"
        text={`The AI was not sure, so the ${brand} team checks it by hand.`}
        tip="If it passes, your reward appears in My rewards."
      >
        <Link className="fan-button primary" href={`${base}/rewards`}>
          Open My rewards
        </Link>
        <Link className="fan-button secondary" href={list}>
          All challenges
        </Link>
      </FanError>
    );
  if (data?.validationStatus === "APPROVED" && data.rewardStatus === "NOT_ELIGIBLE")
    return (
      <FanError
        base={base}
        back={here}
        tape="ALL GONE"
        title="Your photo counts"
        text="It passed the check, but there are no rewards left for this challenge."
      >
        <Link className="fan-button primary" href={list}>
          See other challenges
        </Link>
        <Link className="fan-button secondary" href={base}>
          Back home
        </Link>
      </FanError>
    );

  const types = data?.rules.length ? data.rules.map((item) => item.type) : (challenge.ruleTypes ?? []);
  return (
    <BrandScreen challenge={challenge} back={here} hero={364}>
      <h1 className="fan-title">Checking your photo</h1>
      <Rows rows={[...new Set(types)].slice(0, 4).map((type) => rule(type, brand))} />
      <div className="fan-actions">
        <button type="button" className="fan-button primary" disabled>
          {submission.error
            ? "We could not load the result"
            : data?.validationStatus === "APPROVED"
              ? "Unlocking your reward…"
              : `Checking for ${brand}…`}
        </button>
      </div>
    </BrandScreen>
  );
}

/** Reward (249:2128): the code as text and as a QR code for the staff scanner. */
function Unlocked({ base, challenge, reward }: { base: string; challenge: Challenge; reward?: Reward }) {
  const [qr, setQr] = useState("");
  const code = reward?.code ?? null;
  useEffect(() => {
    if (!code) return;
    void QRCode.toString(code, { type: "svg", margin: 0, color: { dark: "#151515", light: "#ffffff" } }).then(
      setQr,
    );
  }, [code]);
  const until = reward?.expiresAt
    ? `Valid until ${new Date(reward.expiresAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`
    : null;
  return (
    <BrandScreen challenge={challenge} back={`${base}/challenges`} hero={232}>
      {reward?.allocationId && <Celebration id={reward.allocationId} />}
      <h1 className="fan-title fan-title-reward">Reward unlocked</h1>
      <div className="fan-brand-reward">
        <span className="fan-brand-reward-fill" aria-hidden="true" />
        <h2>{reward?.reward.title ?? challenge.reward?.title ?? "Your reward"}</h2>
        <p>
          {reward?.reward.redemptionLocation
            ? `Show this code at ${reward.reward.redemptionLocation}.`
            : "Show this code to the staff."}
        </p>
        <span className="fan-brand-qr" aria-hidden="true">
          {qr && <img src={`data:image/svg+xml;utf8,${encodeURIComponent(qr)}`} alt="" />}
        </span>
        <strong aria-label="Reward code">{code ?? "…"}</strong>
        {until && <small>{until}</small>}
      </div>
      <div className="fan-actions fan-actions-pair">
        <Link className="fan-button primary" href={`${base}/rewards`}>
          My rewards
        </Link>
        <Link className="fan-button secondary" href={base}>
          Home
        </Link>
      </div>
    </BrandScreen>
  );
}
