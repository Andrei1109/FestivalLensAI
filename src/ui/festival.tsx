"use client";
import Image from "next/image";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";
import { date, Feedback, Frame, Masthead, Status } from "./base";
import { cursor, mutation, request, transfer } from "./http";
import type { PageData, SignedUpload } from "./http";
import { useSession } from "./session";
import { Challenges } from "./participation";
import { Discovery } from "./discovery";

interface Festival {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  status: string;
  startsAt: string;
  endsAt: string;
  timezone: string;
  stages: { id: string; name: string }[];
  schedule: {
    performanceId: string;
    stageId: string;
    artistName: string | null;
    startsAt: string;
    endsAt: string;
  }[];
}
export interface Guest {
  sessionId: string;
  token: string;
  expiresAt: string;
}
export interface Photo {
  photoId: string;
  processingStatus: string;
  moderationStatus: string;
  reasonCodes: string[];
  thumbnailUrl?: string | null;
  previewUrl?: string | null;
  createdAt?: string;
}
export type Caller = <T>(path: string, init?: RequestInit) => Promise<T>;
interface Config {
  photoTerms: string;
  challengeTerms: string;
  faceEnabled: boolean;
  faceTerms: string;
}

function storedGuest(key: string): Guest | null {
  const stored = sessionStorage.getItem(key);
  if (!stored) return null;
  try {
    const value = JSON.parse(stored) as Guest;
    if (Date.parse(value.expiresAt) > Date.now()) return value;
  } catch {
    /* Corrupt browser state is discarded. */
  }
  sessionStorage.removeItem(key);
  return null;
}

export function useParticipant(festivalId: string) {
  const { identity, call, ready } = useSession();
  const [guest, setGuest] = useState<Guest | null>(null);
  const pending = useRef<Promise<Guest> | null>(null);
  const key = `festivallens.guest.${festivalId}`;
  useEffect(() => {
    setGuest(storedGuest(key));
  }, [key]);
  const asParticipant = useCallback(
    async <T,>(path: string, init?: RequestInit) => {
      if (identity) return call<T>(path, init);
      // Read the stored principal for every step, including calls from an existing upload closure.
      const active = storedGuest(key);
      if (active) return request<T>(path, init, undefined, active.token);
      pending.current ??= request<Guest>(`/festivals/${festivalId}/guest-sessions`, mutation("POST"))
        .then((value) => {
          sessionStorage.setItem(key, JSON.stringify(value));
          setGuest(value);
          return value;
        })
        .finally(() => {
          pending.current = null;
        });
      const value = await pending.current;
      return request<T>(path, init, undefined, value.token);
    },
    [call, festivalId, identity, key],
  );
  const end = async () => {
    const active = storedGuest(key);
    if (active)
      await request(
        `/festivals/${festivalId}/guest-sessions/${active.sessionId}`,
        mutation("DELETE"),
        undefined,
        active.token,
      );
    sessionStorage.removeItem(key);
    setGuest(null);
  };
  return {
    call: asParticipant,
    guest,
    end,
    ready,
    principal: identity ?? guest?.sessionId ?? null,
    getPrincipal: () => identity ?? storedGuest(key)?.sessionId ?? null,
  };
}

export function PhotoGrid({
  items,
  download,
  action,
}: {
  items: Photo[];
  download?: (id: string) => Promise<void>;
  action?: (photo: Photo) => React.ReactNode;
}) {
  const [error, setError] = useState<unknown>(null);
  return (
    <>
      <Feedback error={error} />
      <div className="grid photo-grid">
        {items.map((item) => (
          <article className="panel photo-card" key={item.photoId}>
            {item.thumbnailUrl ? (
              <img
                className="media"
                src={item.thumbnailUrl}
                alt="Previzualizare fotografie"
                referrerPolicy="no-referrer"
                loading="lazy"
              />
            ) : (
              <div className="image-placeholder" aria-hidden="true">
                Foto
              </div>
            )}
            <div className="actions">
              <Status value={item.moderationStatus} />
              <Status value={item.processingStatus} />
            </div>
            {item.reasonCodes.length > 0 && (
              <p className="muted">
                {item.reasonCodes.map((reason) => reason.replaceAll("_", " ").toLowerCase()).join(" · ")}
              </p>
            )}
            {download && item.moderationStatus === "APPROVED" && (
              <button
                className="button outline small"
                onClick={() => {
                  setError(null);
                  void download(item.photoId).catch(setError);
                }}
              >
                Descarcă
              </button>
            )}
            {action?.(item)}
          </article>
        ))}
      </div>
    </>
  );
}

function MyPhotos({ festivalId, slug }: { festivalId: string; slug: string }) {
  const participant = useParticipant(festivalId);
  const [page, setPage] = useState<string | null>(null);
  const [error, setError] = useState<unknown>(null);
  const photos = useQuery({
    queryKey: ["my-photos", festivalId, participant.principal, page],
    queryFn: () => participant.call<PageData<Photo>>(cursor(`/festivals/${festivalId}/photos/mine`, page)),
    enabled: Boolean(participant.principal),
    refetchInterval: (query) =>
      query.state.data?.items.some((photo) =>
        ["QUEUED", "PROCESSING", "AWAITING_UPLOAD"].includes(photo.processingStatus),
      )
        ? 2000
        : query.state.data?.items.some((photo) => photo.moderationStatus === "PENDING_REVIEW")
          ? 12000
          : false,
  });
  return (
    <>
      <Masthead>Pozele mele</Masthead>
      <Feedback error={photos.error ?? error} />
      {participant.principal && photos.isPending && <Feedback>Se încarcă pozele…</Feedback>}
      {!photos.data?.items.length && !photos.isFetching && (
        <Feedback>Nu ai fotografii în această sesiune.</Feedback>
      )}
      <PhotoGrid
        items={photos.data?.items ?? []}
        action={(photo) => (
          <Link className="link" href={`/f/${slug}/photos/${photo.photoId}`}>
            Detalii fotografie
          </Link>
        )}
        download={async (id) => {
          const output = await participant.call<{ url: string }>(
            `/festivals/${festivalId}/photos/${id}/download`,
            mutation("POST"),
          );
          location.assign(output.url);
        }}
      />
      <div className="section actions">
        {page && (
          <button
            className="button outline"
            onClick={() => {
              setPage(null);
            }}
          >
            Prima pagină
          </button>
        )}
        {photos.data?.nextCursor && (
          <button
            className="button outline"
            onClick={() => {
              setPage(photos.data.nextCursor ?? null);
            }}
          >
            Pagina următoare
          </button>
        )}
        {participant.principal && (
          <button className="button outline" onClick={() => void photos.refetch()}>
            Actualizează
          </button>
        )}
        {participant.guest && (
          <button
            className="button outline"
            onClick={() => {
              if (confirm("Închizi sesiunea de vizitator?")) void participant.end().catch(setError);
            }}
          >
            Încheie sesiunea de vizitator
          </button>
        )}
      </div>
    </>
  );
}

function PhotoDetail({ festivalId, photoId }: { festivalId: string; photoId: string }) {
  const participant = useParticipant(festivalId);
  const detail = useQuery({
    queryKey: ["photo-detail", festivalId, participant.principal, photoId],
    queryFn: () =>
      participant.call<Photo & { checks: { type: string; outcome: string; reasonCode: string | null }[] }>(
        `/festivals/${festivalId}/photos/${encodeURIComponent(photoId)}/status`,
      ),
    enabled: Boolean(participant.principal),
    refetchInterval: (query) =>
      query.state.data?.moderationStatus === "PENDING_REVIEW"
        ? 12000
        : query.state.data && ["QUEUED", "PROCESSING"].includes(query.state.data.processingStatus)
          ? 2000
          : false,
  });
  return (
    <>
      <Masthead>Starea fotografiei</Masthead>
      <Feedback error={detail.error}>
        {!participant.principal
          ? "Deschide această fotografie din sesiunea în care ai încărcat-o."
          : detail.isPending
            ? "Se încarcă…"
            : null}
      </Feedback>
      {detail.data && (
        <>
          <PhotoGrid
            items={[detail.data]}
            download={async (id) => {
              const output = await participant.call<{ url: string }>(
                `/festivals/${festivalId}/photos/${id}/download`,
                mutation("POST"),
              );
              location.assign(output.url);
            }}
          />
          <div className="rows section">
            {detail.data.checks.map((check) => (
              <div className="row" key={check.type}>
                <span>{check.type.replaceAll("_", " ")}</span>
                <Status value={check.outcome} />
                <span>{check.reasonCode?.replaceAll("_", " ")}</span>
              </div>
            ))}
          </div>
        </>
      )}
    </>
  );
}

interface Batch {
  uploadId: string;
  items: { photoId: string; upload: SignedUpload | null }[];
}
const photoFormats = ["image/jpeg", "image/png", "image/webp"];

function SelectedPhoto({ file }: { file: File }) {
  const [preview, setPreview] = useState("");
  useEffect(() => {
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [file]);

  return (
    <li className="selected-photo">
      <div>{preview && <img src={preview} alt="" />}</div>
      <span>{file.name}</span>
    </li>
  );
}

function UploadPhotos({ festival, version }: { festival: Festival; version: string }) {
  const participant = useParticipant(festival.id);
  const [files, setFiles] = useState<File[]>([]);
  const [accepted, setAccepted] = useState(false);
  const [artist, setArtist] = useState(false);
  const [completed, setCompleted] = useState(0);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const pending = useRef<{ key: string; sent: Set<number> }>({ key: "", sent: new Set() });
  const base = `/festivals/${festival.id}/photos/uploads`;
  function chooseFiles(incoming: File[]) {
    if (busy) return;
    const supported = incoming.filter((file) => photoFormats.includes(file.type));
    setFiles(supported);
    pending.current = { key: "", sent: new Set() };
    setCompleted(0);
    setDone(false);
    setError(
      supported.length < incoming.length ? new Error("Poți încărca doar fișiere JPEG, PNG sau WebP.") : null,
    );
  }
  async function submit() {
    setBusy(true);
    setError(null);
    try {
      pending.current.key ||= crypto.randomUUID();
      const batch = await participant.call<Batch>(
        base,
        mutation(
          "POST",
          {
            files: files.map((file) => ({ contentType: file.type, sizeBytes: file.size })),
            termsAccepted: accepted,
            termsVersion: version,
            allowArtistPublication: artist,
          },
          pending.current.key,
        ),
      );
      const failed: string[] = [];
      for (const [index, item] of batch.items.entries()) {
        const file = files[index];
        if (!file || pending.current.sent.has(index)) continue;
        try {
          if (item.upload) await transfer(item.upload, file);
          pending.current.sent.add(index);
          setCompleted(pending.current.sent.size);
        } catch {
          failed.push(file.name);
        }
      }
      if (failed.length && pending.current.sent.size === 0)
        throw new Error(`Transferul a eșuat pentru ${failed.join(", ")}. Încearcă din nou.`);
      await participant.call(`${base}/${batch.uploadId}/complete`, mutation("POST"));
      if (failed.length)
        setError(
          new Error(
            `Unele fișiere nu s-au transferat: ${failed.join(", ")}. Selectează-le pentru o nouă încărcare.`,
          ),
        );
      setDone(true);
    } catch (problem) {
      setError(problem);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <Masthead>Alege pozele</Masthead>
      <div className="upload-layout">
        <section className="panel upload-panel">
          <form
            className="form"
            onSubmit={(event) => {
              event.preventDefault();
              void submit();
            }}
          >
            <label
              className="upload-drop"
              onDragOver={(event) => {
                event.preventDefault();
              }}
              onDrop={(event) => {
                event.preventDefault();
                chooseFiles(Array.from(event.dataTransfer.files));
              }}
            >
              <input
                type="file"
                aria-label="Fotografii JPEG, PNG sau WebP"
                accept={photoFormats.join(",")}
                multiple
                disabled={busy}
                onChange={(event) => {
                  chooseFiles(Array.from(event.target.files ?? []));
                  event.target.value = "";
                }}
              />
              <span className="upload-symbol" aria-hidden="true">
                ↑
              </span>
              <strong>{files.length ? "Schimbă selecția" : "Alege fotografii"}</strong>
              <span className="muted">
                JPEG, PNG sau WebP<span className="drag-hint"> · Poți trage fișierele aici</span>
              </span>
            </label>
            {files.length > 0 && (
              <ul className="selected-photos" aria-label="Fotografii selectate">
                {files.map((file, index) => (
                  <SelectedPhoto key={`${file.name}-${String(index)}`} file={file} />
                ))}
              </ul>
            )}
            <label className="check">
              <input
                type="checkbox"
                required
                checked={accepted}
                disabled={busy || Boolean(pending.current.key && !done)}
                onChange={(event) => {
                  setAccepted(event.target.checked);
                }}
              />{" "}
              Am dreptul să încarc aceste poze și accept verificarea lor pentru festival.
            </label>
            <label className="check">
              <input
                type="checkbox"
                checked={artist}
                disabled={busy || Boolean(pending.current.key && !done)}
                onChange={(event) => {
                  setArtist(event.target.checked);
                }}
              />{" "}
              Permit publicarea de către artist atunci când fotografia este eligibilă.
            </label>
            <button
              className="button"
              disabled={!participant.ready || !files.length || !accepted || busy || done}
            >
              {busy ? "Se încarcă…" : "Încarcă fotografiile"}
            </button>
          </form>
        </section>
        <aside className="panel upload-status">
          <h2>{done ? "Transfer încheiat" : "Verificare foto"}</h2>
          <p>
            <strong>{festival.name}</strong> · Verificăm fișierele și conținutul înainte de aprobare. Nu ai
            nevoie de localizare sau de data capturii.
          </p>
          {files.length > 0 && (
            <div className="upload-progress">
              <p role="status">
                {completed} din {files.length} fișiere transferate
              </p>
              <progress max={files.length} value={completed} aria-label="Progresul transferului" />
            </div>
          )}
          {done && (
            <Link className="button" href={`/f/${festival.slug}/photos`}>
              Vezi starea pozelor →
            </Link>
          )}
          <Feedback error={error} />
        </aside>
      </div>
    </>
  );
}

export function FestivalScreen({
  slug,
  section,
  config,
}: {
  slug: string;
  section: string[];
  config: Config;
}) {
  const query = useQuery({
    queryKey: ["public-festival", slug],
    queryFn: () => request<Festival>(`/public/festivals/${encodeURIComponent(slug)}`),
  });
  if (!query.data)
    return (
      <Frame variant="festival">
        <Feedback error={query.error}>{query.isPending ? "Se încarcă festivalul…" : null}</Feedback>
        <Link href="/">Înapoi la intrarea festivalului</Link>
      </Frame>
    );
  const f = query.data;
  const href = `/f/${f.slug}`;
  const current = section[0] ?? "home";
  const tabs = [
    ["home", "Festival", href],
    ["upload", "Încarcă", `${href}/upload`],
    ["photos", "Pozele mele", `${href}/photos`],
    ["challenges", "Provocări", `${href}/challenges`],
    ["find-photos", "Selfie · Găsește poze", `${href}/find-photos`],
  ];
  return (
    <Frame variant="festival">
      <nav className="tabs" aria-label="Festival">
        {tabs.map(([id, label, target]) => (
          <Link key={id} href={target ?? href} aria-current={current === id ? "page" : undefined}>
            {label}
          </Link>
        ))}
      </nav>
      {current === "home" && (
        <>
          <section className="event-hero">
            <div className="event-art">
              <Image
                src="/festival/stage.jpg"
                alt="Scenă de festival ilustrativă"
                fill
                sizes="(max-width: 720px) 100vw, 56vw"
                preload
              />
              <span className="viewfinder top-left" aria-hidden="true" />
              <span className="viewfinder bottom-right" aria-hidden="true" />
              <span className="checker event-checker" aria-hidden="true" />
            </div>
            <div className="event-copy">
              <div className="event-meta">
                <Status value={f.status} />
                <time dateTime={f.startsAt}>{date(f.startsAt, f.timezone)}</time>
              </div>
              <h1>{f.name}</h1>
              {f.description && <p>{f.description}</p>}
              <div className="actions">
                <Link className="button" href={`${href}/find-photos`}>
                  Încarcă un selfie
                </Link>
                <Link className="button outline" href={`${href}/upload`}>
                  Încarcă fotografii <span aria-hidden="true">↗</span>
                </Link>
                <Link className="button outline" href={`${href}/challenges`}>
                  Vezi provocările
                </Link>
              </div>
            </div>
          </section>
          <section className="section event-schedule">
            <h2>Program</h2>
            {f.schedule.length ? (
              <div className="rows">
                {f.schedule.map((row) => (
                  <article className="row" key={row.performanceId}>
                    <strong>{row.artistName ?? "Spectacol"}</strong>
                    <span>{f.stages.find((stage) => stage.id === row.stageId)?.name}</span>
                    <span>{date(row.startsAt, f.timezone)}</span>
                  </article>
                ))}
              </div>
            ) : (
              <Feedback>Programul nu este disponibil momentan.</Feedback>
            )}
          </section>
        </>
      )}
      {current === "upload" && <UploadPhotos festival={f} version={config.photoTerms} />}
      {current === "photos" &&
        (section[1] ? (
          <PhotoDetail festivalId={f.id} photoId={section[1]} />
        ) : (
          <MyPhotos festivalId={f.id} slug={f.slug} />
        ))}
      {current === "challenges" && (
        <Challenges slug={f.slug} selected={section[1]} version={config.challengeTerms} />
      )}
      {current === "find-photos" &&
        (config.faceEnabled ? (
          <Discovery id={f.id} version={config.faceTerms} />
        ) : (
          <Feedback>Căutarea prin selfie nu este disponibilă momentan. Revino mai târziu.</Feedback>
        ))}
    </Frame>
  );
}
