"use client";
import Image from "next/image";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";
import { date, Feedback, Frame, Masthead, Status } from "./base";
import { cursor, mutation, request } from "./http";
import type { PageData } from "./http";
import { useSession } from "./session";
import { FanHome, FanMenu } from "./fan/screens";
import { FanChallenges, FanGallery, FanPhoto, FanRewards } from "./fan/browse";
import { FanFindPhotos } from "./fan/discover";
import { FanUpload } from "./fan/upload";
import { FanChallenge } from "./fan/challenge";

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
  if (current === "home") return <FanHome base={href} festivalId={f.id} />;
  if (current === "menu") return <FanMenu base={href} />;
  if (current === "gallery")
    return section[1] ? (
      <FanPhoto base={href} festivalId={f.id} photoId={section[1]} />
    ) : (
      <FanGallery base={href} festivalId={f.id} />
    );
  if (current === "rewards") return <FanRewards base={href} />;
  if (current === "challenges" && !section[1]) return <FanChallenges base={href} slug={f.slug} />;
  if (current === "challenges" && section[1])
    return (
      <FanChallenge
        base={href}
        slug={f.slug}
        id={section[1]}
        step={section.slice(2)}
        version={config.challengeTerms}
      />
    );
  if (current === "upload") return <FanUpload base={href} festivalId={f.id} version={config.photoTerms} />;
  if (current === "find-photos")
    return (
      <FanFindPhotos
        base={href}
        festivalId={f.id}
        version={config.faceTerms}
        enabled={config.faceEnabled}
        step={section[1]}
      />
    );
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
      {current === "photos" &&
        (section[1] ? (
          <PhotoDetail festivalId={f.id} photoId={section[1]} />
        ) : (
          <MyPhotos festivalId={f.id} slug={f.slug} />
        ))}
    </Frame>
  );
}
