"use client";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";
import { Feedback, Status } from "./base";
import { ApiError, mutation, request } from "./http";
import { useSession } from "./session";
import { FanHome, FanMenu } from "./fan/screens";
import { FanChallenges, FanGallery, FanPhoto, FanRewards } from "./fan/browse";
import { FanFindPhotos } from "./fan/discover";
import { FanUpload } from "./fan/upload";
import dynamic from "next/dynamic";
import { FanError, FanLoading, FanOffline, isOffline } from "./fan/states";

const FanChallenge = dynamic(() => import("./fan/challenge").then((module) => module.FanChallenge), {
  loading: FanLoading,
});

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
                alt="Photo preview"
                referrerPolicy="no-referrer"
                loading="lazy"
              />
            ) : (
              <div className="image-placeholder" aria-hidden="true">
                Photo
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
                Download
              </button>
            )}
            {action?.(item)}
          </article>
        ))}
      </div>
    </>
  );
}

function useFestival(slug: string) {
  return useQuery({
    staleTime: 60_000,
    retry: (count, error) =>
      count < 2 && (error instanceof TypeError || (error instanceof ApiError && error.status >= 500)),
    queryKey: ["public-festival", slug],
    queryFn: () => request<Festival>(`/public/festivals/${encodeURIComponent(slug)}`),
  });
}

// Render the poster immediately while the event details warm the shared query cache.
export function FestivalHome({ slug }: { slug: string }) {
  const query = useFestival(slug);
  return <FanHome base={`/f/${slug}`} festivalId={query.data?.id} />;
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
  const query = useFestival(slug);
  if (
    !query.data &&
    (query.isPaused ||
      isOffline(query.error) ||
      (query.error instanceof ApiError && query.error.status >= 500))
  )
    return (
      <FanOffline
        base="/"
        onRetry={() => {
          void query.refetch();
        }}
      />
    );
  if (!query.data)
    return query.isPending ? (
      <FanLoading />
    ) : (
      <FanError
        base="/"
        back="/"
        tape="NOT FOUND"
        title="This festival is not here"
        text="Check the link or scan the festival QR code again."
      >
        <Link className="fan-button primary" href="/">
          Back
        </Link>
      </FanError>
    );
  const f = query.data;
  const href = `/f/${f.slug}`;
  const current = section[0] ?? "home";
  if (current === "menu") return <FanMenu base={href} />;
  if (current === "gallery" || current === "photos")
    return section[1] ? (
      <FanPhoto base={href} festivalId={f.id} photoId={section[1]} tape={f.name} />
    ) : (
      <FanGallery base={href} festivalId={f.id} tape={f.name} />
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
  return <FanHome base={href} festivalId={f.id} />;
}
