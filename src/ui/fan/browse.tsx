"use client";
import Link from "next/link";
import { useState } from "react";
import type { ReactNode } from "react";
import { useQuery, useInfiniteQuery } from "@tanstack/react-query";
import { cursor, mutation, request } from "../http";
import type { PageData } from "../http";
import type { Photo } from "../festival";
import { useParticipant } from "../festival";
import { useSession } from "../session";
import { BackLink, Header, MenuLink, PhotoSkeleton } from "./kit";
import type { TextureName } from "./kit";
import { FanScreen } from "./screens";
import type { Tab } from "./kit";

/** Screen with the pink header, back and menu buttons and a 28 px title (A6, A7, B6 …). */
export function TitledScreen({
  base,
  active,
  back,
  tape,
  texture = "gallery",
  title,
  right,
  left,
  bar = true,
  children,
}: {
  base: string;
  active: Tab;
  back: string;
  tape: string[];
  texture?: TextureName;
  title: ReactNode;
  right?: ReactNode;
  /** Replaces the back link, e.g. with a BackButton for steps inside one route. */
  left?: ReactNode;
  bar?: boolean;
  children: ReactNode;
}) {
  return (
    <FanScreen base={base} active={active} bar={bar}>
      <Header
        tape={tape}
        texture={texture}
        left={left ?? <BackLink href={back} />}
        right={right ?? (base.startsWith("/f/") ? <MenuLink base={base} /> : null)}
      />
      <section className="fan-page">
        {title !== null && <h1 className="fan-title">{title}</h1>}
        {children}
      </section>
    </FanScreen>
  );
}

const tiles = [
  { height: 160, cut: 1 },
  { height: 140, cut: 3 },
  { height: 154, cut: 2 },
  { height: 174, cut: 4 },
];

function PhotoTile({ photo, index, href }: { photo?: Photo; index: number; href?: string }) {
  const tile = tiles[index % tiles.length] ?? { height: 160, cut: 1 };
  const body = (
    <>
      {photo?.thumbnailUrl ? (
        <img src={photo.thumbnailUrl} alt="Festival photo" referrerPolicy="no-referrer" loading="lazy" />
      ) : (
        <span className="fan-photo-empty" />
      )}
      <img className="fan-edge-cut" src={`/ui/edge-cut-${String(tile.cut)}.svg`} alt="" />
    </>
  );
  return href ? (
    <Link className="fan-photo" style={{ height: tile.height }} href={href}>
      {body}
    </Link>
  ) : (
    <span className="fan-photo" style={{ height: tile.height }} aria-hidden="true">
      {body}
    </span>
  );
}

/** A6 · Festival gallery (220:16871). Until a public gallery API exists it lists the participant's own photos. */
export function FanGallery({ base, festivalId, tape }: { base: string; festivalId: string; tape: string }) {
  const participant = useParticipant(festivalId);
  const [filter, setFilter] = useState("All");
  const photos = useInfiniteQuery({
    queryKey: ["fan-gallery", festivalId, participant.principal],
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) =>
      participant.call<PageData<Photo>>(cursor(`/festivals/${festivalId}/photos/mine?limit=30`, pageParam)),
    getNextPageParam: (page) => page.nextCursor,
    enabled: Boolean(participant.principal),
  });
  const items = photos.data?.pages.flatMap((page) => page.items).filter((photo) => photo.thumbnailUrl) ?? [];
  const shown = items.filter(
    (photo) =>
      filter === "All" ||
      (filter === "Approved"
        ? photo.moderationStatus === "APPROVED"
        : photo.moderationStatus === "PENDING_REVIEW"),
  );
  const columns = [shown.filter((_, i) => i % 2 === 0), shown.filter((_, i) => i % 2 === 1)];
  return (
    <TitledScreen
      base={base}
      active="gallery"
      back={base}
      tape={[tape.toUpperCase()]}
      title="Festival gallery"
    >
      <div className="fan-chips" role="group" aria-label="Filter">
        {["All", "Approved", "Needs review"].map((label) => (
          <button
            type="button"
            key={label}
            className="fan-chip"
            aria-pressed={filter === label}
            onClick={() => {
              setFilter(label);
            }}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="fan-masonry">
        {columns.map((column, c) => (
          <div key={c}>
            {column.map((photo, i) => (
              <PhotoTile
                key={photo.photoId}
                photo={photo}
                index={i * 2 + c}
                href={`${base}/gallery/${photo.photoId}`}
              />
            ))}
          </div>
        ))}
      </div>
      {participant.principal && photos.isPending ? (
        <PhotoSkeleton />
      ) : photos.error ? (
        <p className="fan-note" role="alert">
          Could not load your photos. <button onClick={() => void photos.refetch()}>Retry</button>
        </p>
      ) : (
        !shown.length && (
          <p className="fan-note">
            {items.length ? "No photos in this filter." : "Your festival uploads will appear here."}
          </p>
        )
      )}
      {photos.hasNextPage && (
        <button
          className="fan-button secondary"
          disabled={photos.isFetchingNextPage}
          onClick={() => void photos.fetchNextPage()}
        >
          Load more
        </button>
      )}
      <div className="fan-actions">
        <Link className="fan-button primary" href={`${base}/find-photos`}>
          Find my photos
        </Link>
        <Link className="fan-button secondary" href={`${base}/upload`}>
          Upload photos
        </Link>
      </div>
    </TitledScreen>
  );
}

/** A7 · Photo detail (220:17033). */
export function FanPhoto({
  base,
  festivalId,
  photoId,
  tape,
}: {
  base: string;
  festivalId: string;
  photoId: string;
  tape: string;
}) {
  const participant = useParticipant(festivalId);
  const [notice, setNotice] = useState<string | null>(null);
  const detail = useQuery({
    queryKey: ["fan-photo", festivalId, participant.principal, photoId],
    queryFn: () =>
      participant.call<Photo>(`/festivals/${festivalId}/photos/${encodeURIComponent(photoId)}/status`),
    enabled: Boolean(participant.principal),
  });
  const photo = detail.data;
  return (
    <TitledScreen
      base={base}
      active="gallery"
      back={`${base}/gallery`}
      tape={[tape.toUpperCase()]}
      title="Photo"
    >
      <div className="fan-photo-large">
        {photo?.previewUrl || photo?.thumbnailUrl ? (
          <img
            src={photo.previewUrl ?? photo.thumbnailUrl ?? ""}
            alt="Festival photo"
            referrerPolicy="no-referrer"
          />
        ) : (
          <span className="fan-photo-empty" />
        )}
        <img className="fan-edge-cut" src="/ui/edge-cut-detail.svg" alt="" />
      </div>
      <div className="fan-privacy-card">
        <img className="fan-shape" src="/ui/card-fill-quiet.svg" alt="" />
        <strong>In this photo?</strong>
        <span>Contact the organizer.</span>
        <button
          type="button"
          className="fan-badge-button"
          onClick={() => {
            void navigator.clipboard
              .writeText(photoId)
              .then(() => {
                setNotice("Photo ID copied. Send it to the organizer to request removal.");
              })
              .catch(() => {
                setNotice(`Photo ID: ${photoId}`);
              });
          }}
        >
          Copy ID
        </button>
      </div>
      {notice && (
        <p className="fan-note" role="status">
          {notice}
        </p>
      )}
      {detail.error && (
        <p className="fan-note" role="alert">
          {detail.error instanceof Error ? detail.error.message : "Something went wrong."}
        </p>
      )}
      <div className="fan-actions">
        <button
          type="button"
          className="fan-button primary"
          disabled={photo?.moderationStatus !== "APPROVED"}
          onClick={() => {
            void participant
              .call<{ url: string }>(`/festivals/${festivalId}/photos/${photoId}/download`, mutation("POST"))
              .then((output) => {
                location.assign(output.url);
              })
              .catch((problem: unknown) => {
                setNotice(problem instanceof Error ? problem.message : "Download failed.");
              });
          }}
        >
          Save photo
        </button>
        <Link className="fan-button secondary" href={`${base}/gallery`}>
          Back to gallery
        </Link>
      </div>
    </TitledScreen>
  );
}

interface Reward {
  allocationId: string;
  status: string;
  code: string | null;
  reward: { title: string; description: string | null; redemptionLocation: string | null };
  challenge: { id: string; title: string | null; brandName: string | null };
}

/** v2 (238:652) alternates a green and a navy card for usable rewards; brand colours are not in the API. */
const rewardStyles = ["green", "navy"] as const;

/** B6 · My rewards (220:17187). */
export function FanRewards({ base }: { base: string }) {
  const { identity, call, ready } = useSession();
  const rewards = useQuery({
    queryKey: ["fan-rewards", identity],
    queryFn: () => call<{ items: Reward[] }>("/me/rewards"),
    enabled: Boolean(identity),
  });
  const items = rewards.data?.items ?? [];
  const empty = Boolean(identity) && rewards.isSuccess && items.length === 0;
  let usableCount = 0;
  return (
    <TitledScreen
      base={base}
      active="menu"
      back={base}
      tape={["SHOW THE CODE AT THE BAR"]}
      title={empty ? null : "My rewards"}
    >
      {empty && (
        <>
          <p className="fan-eyebrow fan-eyebrow-top">NOTHING WON YET</p>
          <h1 className="fan-title">My rewards</h1>
          <div className="fan-empty">
            <h2>No rewards yet</h2>
            <p>Win a challenge and your code shows up here.</p>
          </div>
        </>
      )}
      <div className="fan-rewards">
        {ready && !identity && (
          <p className="fan-note">
            Log in to see your rewards.{" "}
            <Link href={`/auth/login?next=${encodeURIComponent(`${base}/rewards`)}`}>Log in</Link>
          </p>
        )}
        {items.map((item, index) => {
          const usable = item.status === "ALLOCATED";
          const style = usable ? (rewardStyles[usableCount++ % 2] ?? "navy") : "ink";
          const content = (
            <>
              <img className="fan-shape" src={`/ui/reward-fill-${style}.svg`} alt="" />
              {style === "green" && (
                <img className="fan-reward-burst" src="/ui/reward-texture-green.svg" alt="" />
              )}
              {style === "ink" && (
                <img className="fan-reward-waves" src="/ui/reward-texture-waves.svg" alt="" />
              )}
              <span className="fan-reward-brand">
                {(item.challenge.brandName ?? "Festival").toUpperCase()}
              </span>
              <strong>{item.reward.title}</strong>
              <span className="fan-reward-note">
                {usable && item.code
                  ? `Code ${item.code}`
                  : item.status === "REDEEMED"
                    ? "Already used"
                    : "No longer valid"}
              </span>
              <span className="fan-reward-badge">
                {usable ? "Ready" : item.status === "REDEEMED" ? "Used" : "Expired"}
              </span>
            </>
          );
          return usable ? (
            <Link
              key={item.allocationId}
              style={{ animationDelay: `${120 + Math.min(index, 8) * 90}ms` }}
              className={`fan-reward ${style}`}
              href={`${base}/challenges/${item.challenge.id}`}
            >
              {content}
            </Link>
          ) : (
            <div
              key={item.allocationId}
              style={{ animationDelay: `${120 + Math.min(index, 8) * 90}ms` }}
              className="fan-reward ink"
            >
              {content}
            </div>
          );
        })}
      </div>
      <div className="fan-actions">
        <Link className="fan-button primary" href={`${base}/challenges`}>
          See challenges
        </Link>
      </div>
    </TitledScreen>
  );
}

interface PublicChallenge {
  id: string;
  title: string;
  description: string | null;
  brand: { name: string };
  reward: { title: string; available: boolean } | null;
  requiresAgeConfirmation: boolean;
}

/** Challenges list (238:3685). */
export function FanChallenges({ base, slug }: { base: string; slug: string }) {
  const list = useQuery({
    queryKey: ["fan-challenges", slug],
    queryFn: () =>
      request<PageData<PublicChallenge>>(`/public/festivals/${encodeURIComponent(slug)}/challenges`),
  });
  const items = list.data?.items ?? [];
  return (
    <FanScreen base={base} active="challenges">
      <Header
        tape={["BEACH, PLEASE! COLLECTION"]}
        left={<BackLink href={base} />}
        right={<MenuLink base={base} />}
      />
      <section className="fan-page fan-challenges">
        <p className="fan-eyebrow">
          {items.length} {items.length === 1 ? "CHALLENGE" : "CHALLENGES"} LIVE NOW
        </p>
        <h1 className="fan-title">
          Snap a photo,
          <br />
          win a reward
        </h1>
        {list.error && (
          <p className="fan-note" role="alert">
            {list.error instanceof Error ? list.error.message : "Something went wrong."}
          </p>
        )}
        {list.isPending && <PhotoSkeleton />}
        {items.map((challenge, index) => (
          <Link
            key={challenge.id}
            className="fan-challenge-card"
            style={{ maskImage: `url(/ui/challenge-mask-${String((index % 2) + 1)}.png)` }}
            href={`${base}/challenges/${challenge.id}`}
          >
            <span className="fan-challenge-brand">
              {challenge.brand.name.toUpperCase()}
              {challenge.requiresAgeConfirmation ? " · 18+" : ""}
            </span>
            <strong>{challenge.title}</strong>
            {challenge.reward && (
              <span className="fan-challenge-reward">{challenge.reward.title} for one photo</span>
            )}
            <span className="fan-challenge-join">Join challenge</span>
          </Link>
        ))}
        {!list.isPending && !items.length && <p className="fan-note">No challenges are live right now.</p>}
      </section>
    </FanScreen>
  );
}
