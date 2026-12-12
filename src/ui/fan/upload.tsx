"use client";
import { useQueries } from "@tanstack/react-query";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { ChangeEvent } from "react";
import { ApiError, mutation, transfer } from "../http";
import type { SignedUpload } from "../http";
import { useParticipant } from "../festival";
import { TitledScreen } from "./browse";
import { FanError, FanOffline, isOffline } from "./states";

/**
 * Upload photos, Figma section 1 (A2 Pick photos 249:1263, A3 AI check 249:1414, A5 Live 249:1782,
 * "Error · Photo rejected" 237:16527). A4 Zone check (249:1585) is not built: festival photo uploads
 * have no location check in the backend, so there is nothing true to show there.
 */
interface Batch {
  uploadId: string;
  items: { photoId: string; upload: SignedUpload | null }[];
}
interface Status {
  photoId: string;
  processingStatus: string;
  moderationStatus: string;
  reasonCodes: string[];
}
interface Picked {
  key: string;
  file: File;
  url: string;
  selected: boolean;
}
interface Sent {
  photoId: string;
  name: string;
  url: string;
}

const formats = ["image/jpeg", "image/png", "image/webp"];
const plural = (count: number) => `${String(count)} ${count === 1 ? "photo" : "photos"}`;
const message = (problem: unknown) => (problem instanceof Error ? problem.message : "Something went wrong.");

export function FanUpload({
  base,
  festivalId,
  version,
}: {
  base: string;
  festivalId: string;
  version: string;
}) {
  const participant = useParticipant(festivalId);
  const [picked, setPicked] = useState<Picked[]>([]);
  const [sent, setSent] = useState<Sent[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const urls = useRef<string[]>([]);
  const pending = useRef<{ selection: string; key: string; done: Set<string>; batch?: Batch } | null>(null);
  const sending = useRef(false);
  const [progress, setProgress] = useState("");
  useEffect(
    () => () => {
      urls.current.forEach((url) => {
        URL.revokeObjectURL(url);
      });
    },
    [],
  );

  function add(files: File[]) {
    const supported = files.filter((file) => formats.includes(file.type));
    const next = supported.map((file) => {
      const url = URL.createObjectURL(file);
      urls.current.push(url);
      return { key: `${file.name}-${String(file.lastModified)}-${url}`, file, url, selected: true };
    });
    setPicked((current) => [...current, ...next]);
    setError(
      supported.length < files.length ? new Error("Only JPEG, PNG or WebP photos can be uploaded.") : null,
    );
  }

  async function upload(accepted: boolean, artist: boolean) {
    const chosen = picked.filter((item) => item.selected);
    if (!chosen.length || sending.current) return;
    sending.current = true;
    const selection = JSON.stringify([accepted, artist, ...chosen.map((item) => item.key)]);
    if (pending.current?.selection !== selection)
      pending.current = { selection, key: crypto.randomUUID(), done: new Set() };
    const attempt = pending.current;
    setProgress("Preparing upload…");
    setBusy(true);
    setError(null);
    try {
      const api = `/festivals/${festivalId}/photos/uploads`;
      const batch = (attempt.batch ??= await participant.call<Batch>(
        api,
        mutation(
          "POST",
          {
            files: chosen.map(({ file }) => ({ contentType: file.type, sizeBytes: file.size })),
            termsAccepted: accepted,
            termsVersion: version,
            allowArtistPublication: artist,
          },
          attempt.key,
        ),
      ));
      const delivered: Sent[] = [];
      let index = 0;
      let failed = false;
      const update = () => {
        setProgress("Uploading " + String(attempt.done.size) + " of " + String(chosen.length) + "…");
      };
      update();
      const worker = async () => {
        while (!failed && index < batch.items.length) {
          const n = index++;
          const item = batch.items[n],
            pick = chosen[n];
          if (!item || !pick) {
            failed = true;
            return;
          }
          if (item.upload && !attempt.done.has(item.photoId)) {
            try {
              await transfer(item.upload, pick.file);
            } catch (problem) {
              if (!(problem instanceof ApiError && problem.status === 409)) {
                failed = true;
                return;
              }
            }
          }
          attempt.done.add(item.photoId);
          delivered[n] = { photoId: item.photoId, name: pick.file.name, url: pick.url };
          update();
        }
      };
      // Keep upload order stable, with at most two concurrent transfers.
      await Promise.all([worker(), worker()]);
      if (delivered.filter(Boolean).length !== chosen.length)
        throw new Error("Upload interrupted. Tap upload to resume the remaining photos.");
      setProgress("Finishing upload…");
      await participant.call(`${api}/${batch.uploadId}/complete`, mutation("POST"));
      pending.current = null;
      setSent(delivered);
    } catch (problem) {
      setError(problem);
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }

  if (sent)
    return (
      <Checking
        base={base}
        festivalId={festivalId}
        participant={participant}
        sent={sent}
        onMore={() => {
          urls.current.splice(0).forEach((url) => {
            URL.revokeObjectURL(url);
          });
          setPicked([]);
          setSent(null);
        }}
      />
    );
  if (error && isOffline(error))
    return (
      <FanOffline
        base={base}
        onRetry={() => {
          setError(null);
        }}
      />
    );
  return (
    <Pick
      base={base}
      picked={picked}
      progress={progress}
      busy={busy || !participant.ready}
      error={error ? message(error) : null}
      onAdd={add}
      onToggle={(key) => {
        setPicked((current) =>
          current.map((item) => (item.key === key ? { ...item, selected: !item.selected } : item)),
        );
      }}
      onUpload={(accepted, artist) => void upload(accepted, artist)}
    />
  );
}

/** A2 · Pick photos (249:1263). The browser's picker stands in for the camera roll. */
function Pick({
  base,
  picked,
  progress,
  busy,
  error,
  onAdd,
  onToggle,
  onUpload,
}: {
  base: string;
  picked: Picked[];
  progress: string;
  busy: boolean;
  error: string | null;
  onAdd: (files: File[]) => void;
  onToggle: (key: string) => void;
  onUpload: (accepted: boolean, artist: boolean) => void;
}) {
  const roll = useRef<HTMLInputElement>(null);
  const camera = useRef<HTMLInputElement>(null);
  const [source, setSource] = useState<"roll" | "camera">("roll");
  const [accepted, setAccepted] = useState(false);
  const [artist, setArtist] = useState(false);
  const order = picked.filter((item) => item.selected).map((item) => item.key);
  const take = (event: ChangeEvent<HTMLInputElement>) => {
    onAdd(Array.from(event.currentTarget.files ?? []));
    event.currentTarget.value = "";
  };
  return (
    <TitledScreen
      base={base}
      active="home"
      back={base}
      tape={["PICK YOUR BEST PHOTOS"]}
      title={
        <span className="fan-title-row">
          Upload photos
          <Link className="fan-title-link" href={base}>
            Cancel
          </Link>
        </span>
      }
    >
      <div className="fan-tabs" role="group" aria-label="Photo source">
        {(
          [
            ["roll", "Camera roll", roll],
            ["camera", "Take photo", camera],
          ] as const
        ).map(([key, label, input]) => (
          <button
            key={key}
            type="button"
            className={source === key ? "active" : undefined}
            aria-pressed={source === key}
            disabled={busy}
            onClick={() => {
              setSource(key);
              input.current?.click();
            }}
          >
            {label}
          </button>
        ))}
      </div>
      <input
        ref={roll}
        className="fan-sr"
        type="file"
        accept={formats.join(",")}
        multiple
        tabIndex={-1}
        aria-label="Choose photos"
        onChange={take}
      />
      <input
        ref={camera}
        className="fan-sr"
        type="file"
        accept="image/*"
        capture="environment"
        tabIndex={-1}
        aria-label="Take a photo"
        onChange={take}
      />
      <p className="fan-upload-label">YOUR PICKS</p>
      <p className="fan-upload-note">AI checks every photo before it goes live.</p>
      <ul className="fan-picks" aria-label="Picked photos">
        {picked.map((item) => {
          const position = order.indexOf(item.key) + 1;
          return (
            <li key={item.key}>
              <button
                type="button"
                className={item.selected ? "selected" : undefined}
                aria-pressed={item.selected}
                aria-label={`${item.file.name}${item.selected ? `, selected ${String(position)}` : ""}`}
                disabled={busy}
                onClick={() => {
                  onToggle(item.key);
                }}
              >
                <img src={item.url} alt="" />
                <span className="fan-pick-check" aria-hidden="true">
                  {item.selected ? position : ""}
                </span>
              </button>
            </li>
          );
        })}
        <li>
          <button
            type="button"
            className="fan-pick-add"
            disabled={busy}
            onClick={() => roll.current?.click()}
          >
            <span aria-hidden="true">+</span>
            Add photos
          </button>
        </li>
      </ul>
      <label className="fan-check">
        <input
          type="checkbox"
          checked={accepted}
          disabled={busy}
          onChange={(event) => {
            setAccepted(event.target.checked);
          }}
        />
        I may share these photos and I agree to the festival photo check.
      </label>
      <label className="fan-check">
        <input
          type="checkbox"
          checked={artist}
          disabled={busy}
          onChange={(event) => {
            setArtist(event.target.checked);
          }}
        />
        Artists may repost a photo when it is eligible.
      </label>
      {error && (
        <p className="fan-form-error" role="alert">
          {error}
        </p>
      )}
      <div className="fan-actions">
        <button
          type="button"
          className="fan-button primary"
          aria-live="polite"
          disabled={busy || !order.length || !accepted}
          onClick={() => {
            onUpload(accepted, artist);
          }}
        >
          {busy && order.length
            ? progress || "Uploading…"
            : order.length
              ? `Upload ${plural(order.length)}`
              : "Pick photos"}
        </button>
      </div>
    </TitledScreen>
  );
}

const finished = (status?: Status) =>
  Boolean(status && !["AWAITING_UPLOAD", "QUEUED", "PROCESSING"].includes(status.processingStatus));

function chip(status?: Status): [string, string] {
  if (!status || status.processingStatus === "QUEUED" || status.processingStatus === "AWAITING_UPLOAD")
    return ["In queue", "queue"];
  if (status.processingStatus === "PROCESSING") return ["Checking…", "checking"];
  if (status.moderationStatus === "APPROVED") return ["Festival photo", "approved"];
  if (status.moderationStatus === "PENDING_REVIEW") return ["Waiting for a person", "review"];
  return ["Not accepted", "rejected"];
}

/** A3 · AI check (249:1414), then A5 · Live (249:1782) or the "Photo rejected" error (237:16527). */
function Checking({
  base,
  festivalId,
  participant,
  sent,
  onMore,
}: {
  base: string;
  festivalId: string;
  participant: ReturnType<typeof useParticipant>;
  sent: Sent[];
  onMore: () => void;
}) {
  const results = useQueries({
    queries: sent.map((item) => ({
      queryKey: ["upload-status", festivalId, participant.principal, item.photoId],
      queryFn: () =>
        participant.call<Status>(
          `/festivals/${festivalId}/photos/${encodeURIComponent(item.photoId)}/status`,
        ),
      enabled: participant.ready,
      refetchInterval: (query: { state: { data?: Status } }) => (finished(query.state.data) ? false : 2000),
    })),
  });
  const statuses = results.map((result) => result.data);
  const done = statuses.filter(finished).length;
  const approved = sent.filter((_, index) => statuses[index]?.moderationStatus === "APPROVED");
  const review = statuses.filter(
    (status) => finished(status) && status?.moderationStatus === "PENDING_REVIEW",
  );

  if (done === sent.length && approved.length)
    return (
      <TitledScreen
        base={base}
        active="home"
        back={base}
        tape={["YOUR PHOTOS ARE LIVE"]}
        title={null}
        left={
          <Link className="fan-round fan-round-white" href={base} aria-label="Close">
            <img src="/ui/close-ink.svg" alt="" width={20} height={20} />
          </Link>
        }
      >
        <div className="fan-live">
          {approved.slice(0, 3).map((item, index) => (
            <img
              key={item.photoId}
              className={`fan-live-photo p${String(index + 1)}`}
              src={item.url}
              alt=""
            />
          ))}
          <div className="fan-live-card">
            <img className="fan-shape" src="/ui/live-fill.svg" alt="" />
            <img className="fan-shape" src="/ui/live-confetti.svg" alt="" />
            <h1>
              <b>{approved.length}</b> {approved.length === 1 ? "photo" : "photos"}
            </h1>
            <span className="fan-live-badge">{approved.length === 1 ? "is live now" : "are live now"}</span>
            <p>
              {review.length
                ? `In the festival gallery. ${plural(review.length)} still waiting for a person.`
                : "They are now in the festival gallery."}
            </p>
          </div>
        </div>
        <div className="fan-actions">
          <Link className="fan-button primary" href={`${base}/gallery`}>
            See festival gallery
          </Link>
          <button type="button" className="fan-button secondary" onClick={onMore}>
            Upload more
          </button>
        </div>
      </TitledScreen>
    );

  if (done === sent.length && review.length)
    return (
      <FanError
        base={base}
        back={base}
        tape="A PERSON TAKES A LOOK"
        title={`${plural(review.length)} waiting for review`}
        text="The festival team checks these by hand. They go live as soon as they are approved."
        tip="You can follow them in My photos."
      >
        <Link className="fan-button primary" href={`${base}/photos`}>
          See my photos
        </Link>
        <button type="button" className="fan-button secondary" onClick={onMore}>
          Upload more
        </button>
      </FanError>
    );

  if (done === sent.length)
    return (
      <FanError
        base={base}
        back={base}
        tape="NOT THIS ONE"
        title={sent.length === 1 ? "This photo can’t go live" : "These photos can’t go live"}
        text={
          statuses.some((status) => status?.reasonCodes.includes("DUPLICATE_IMAGE"))
            ? "You already uploaded this photo."
            : "It does not look like a festival photo."
        }
        tip="Real festival photos, no unsafe content."
      >
        <button type="button" className="fan-button primary" onClick={onMore}>
          Pick another photo
        </button>
        <Link className="fan-button secondary" href={base}>
          Back home
        </Link>
      </FanError>
    );

  const percent = Math.round((done / sent.length) * 100);
  return (
    <TitledScreen
      base={base}
      active="home"
      back={base}
      tape={["AI CHECKS EVERY PHOTO"]}
      title="Checking photos"
    >
      <div
        className="fan-progress-card"
        role="progressbar"
        aria-label="Photos checked"
        aria-valuemin={0}
        aria-valuemax={sent.length}
        aria-valuenow={done}
      >
        <img className="fan-shape" src="/ui/check-progress-fill.svg" alt="" />
        <img className="fan-progress-texture" src="/ui/check-progress-texture.svg" alt="" />
        <strong>
          {done} of {sent.length}
        </strong>
        <span className="fan-progress-badge">photos checked</span>
        <span className="fan-progress-track">
          <i style={{ width: `${String(percent)}%` }} />
        </span>
        <span className="fan-progress-percent">{percent}%</span>
      </div>
      <ul className="fan-checks" aria-live="polite">
        {sent.map((item, index) => {
          const [label, tone] = chip(statuses[index]);
          return (
            <li key={item.photoId}>
              <img src={item.url} alt="" />
              <span>{item.name}</span>
              <em className={tone}>{label}</em>
              {tone === "approved" && (
                <b className="fan-checks-ok" aria-hidden="true">
                  ✓
                </b>
              )}
            </li>
          );
        })}
      </ul>
      <div className="fan-check-info">
        <img className="fan-shape" src="/ui/check-info-fill.svg" alt="" />
        <img className="fan-shape" src="/ui/check-info-texture.svg" alt="" />
        <p className="fan-kicker">WHAT WE CHECK</p>
        <p>Real photo, a festival scene, no unsafe content.</p>
      </div>
    </TitledScreen>
  );
}
