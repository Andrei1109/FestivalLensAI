"use client";

import Link from "next/link";
import { Intro } from "./motion";
import type { ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import type { PageData } from "../http";
import type { Photo } from "../festival";
import { useParticipant } from "../festival";
import { Header, MenuLink, Sparkles } from "./kit";
import type { Tab } from "./kit";

export const homeTape = ["FIND YOUR PHOTOS", "BRAND CHALLENGES", "WIN REWARDS"];

/** Screen frame: one 390 px content column. The v2 design (frames 238:*) has no tab bar. */
export function FanScreen({
  tone = "white",
  children,
}: {
  base?: string;
  active?: Tab;
  tone?: "white" | "yellow";
  bar?: boolean;
  children: ReactNode;
}) {
  return (
    <div className="fan">
      <div className={`fan-screen fan-screen-${tone}`}>
        <main id="content">{children}</main>
      </div>
    </div>
  );
}

/** Home (249:3311). */
export function FanHome({ base, festivalId }: { base: string; festivalId?: string | undefined }) {
  return (
    <FanScreen base={base} active="home">
      <Intro />
      <Header tape={homeTape} right={<MenuLink base={base} />} />
      <section className="fan-home">
        <h1 className="fan-display">
          Find yourself
          <br />
          in the crowd
        </h1>
        <div
          className="fan-polaroids"
          aria-hidden="true"
          onPointerMove={(event) => {
            const node = event.currentTarget;
            const bounds = node.getBoundingClientRect();
            node.style.setProperty("--lean", String((event.clientX - bounds.left) / bounds.width - 0.5));
          }}
          onPointerLeave={(event) => {
            event.currentTarget.style.removeProperty("--lean");
          }}
          onClick={(event) => {
            if (
              !(event.target instanceof HTMLImageElement) ||
              matchMedia("(prefers-reduced-motion: reduce)").matches
            )
              return;
            const node = event.target;
            const frames = [
              { scale: "1", rotate: "0deg" },
              { scale: "1.12", rotate: "3deg", offset: 0.35 },
              { scale: ".97", rotate: "-2deg", offset: 0.7 },
              { scale: "1", rotate: "0deg" },
            ];
            node.animate(frames, { duration: 620, easing: "ease-out" });
            if (node.classList.contains("main"))
              node.nextElementSibling?.animate(frames, { duration: 620, easing: "ease-out" });
            else node.animate([{ zIndex: 2 }, { zIndex: 2 }], 900);
          }}
        >
          <img className="fan-polaroid left" src="/ui/snapshot-0.webp" alt="" width={209} height={219} />
          <img className="fan-polaroid right" src="/ui/snapshot-1.webp" alt="" width={206} height={217} />
          <img
            className="fan-polaroid main"
            src="/ui/snapshot-2.webp"
            alt=""
            width={308}
            height={285}
            fetchPriority="high"
          />
          <img className="fan-viewfinder" src="/ui/viewfinder.svg" alt="" width={148} height={148} />
        </div>
        <Link className="fan-find" href={`${base}/find-photos`}>
          <img src="/ui/scan.svg" alt="" width={28} height={28} />
          <span>Find my photos</span>
          <img className="fan-find-arrow" src="/ui/arrow-white.svg" alt="" width={24} height={24} />
        </Link>
        <div className="fan-tiles">
          <Link className="fan-tile pink" href={`${base}/upload`}>
            <img src="/ui/camera-ink.svg" alt="" width={28} height={28} />
            <span>
              Upload
              <br />
              photos
            </span>
            <img className="fan-tile-arrow" src="/ui/arrow-ink.svg" alt="" width={20} height={20} />
          </Link>
          <Link className="fan-tile ink" href={`${base}/challenges`}>
            <img src="/ui/laurel.svg" alt="" width={28} height={28} />
            <span>
              Brand
              <br />
              challenges
            </span>
            <img className="fan-tile-arrow" src="/ui/arrow-white-20.svg" alt="" width={20} height={20} />
          </Link>
        </div>
        {festivalId && <RecentPhotos base={base} festivalId={festivalId} />}
      </section>
    </FanScreen>
  );
}

function RecentPhotos({ base, festivalId }: { base: string; festivalId: string }) {
  const participant = useParticipant(festivalId);
  const recent = useQuery({
    queryKey: ["fan-recent", festivalId, participant.principal],
    queryFn: () => participant.call<PageData<Photo>>(`/festivals/${festivalId}/photos/mine?limit=3`),
    enabled: Boolean(participant.principal),
  });
  const tiles = (recent.data?.items ?? []).filter((photo) => photo.thumbnailUrl).slice(0, 3);
  return tiles.length > 0 ? (
    <>
      <div className="fan-row-head">
        <h2>Your photos</h2>
        <Link href={`${base}/gallery`}>See all →</Link>
      </div>
      <Link className="fan-strip" href={`${base}/gallery`} aria-label="Open the festival gallery">
        {tiles.map((photo) => {
          return photo.thumbnailUrl ? (
            <img
              key={photo.photoId}
              src={photo.thumbnailUrl}
              alt=""
              referrerPolicy="no-referrer"
              loading="lazy"
            />
          ) : null;
        })}
      </Link>
    </>
  ) : null;
}
const menuRows = [
  ["Find my photos", "/find-photos", "camera-pink", "pink", 7],
  ["Upload photos", "/upload", "upload-white", "white-a", 7],
  ["Festival gallery", "/gallery", "grid-white", "white-b", 7],
  ["Brand challenges", "/challenges", "star-ink", "ink", 6],
  ["My rewards", "/rewards", "gift-white", "white-b", 7],
  ["Privacy and my data", "/find-photos/privacy", "lock-white", "white-a", 6],
  ["Artist access", "/artist", "mic-white", "white-a", 7],
] as const;

/** A8 · Menu (220:16742). */
export function FanMenu({ base }: { base: string }) {
  return (
    <FanScreen base={base} active="menu" tone="yellow">
      <section className="fan-menu">
        <div className="fan-menu-head">
          <h1>Menu</h1>
          <Link className="fan-menu-close" href={base} aria-label="Close menu">
            <img src="/ui/close-yellow.svg" alt="" width={20} height={20} />
          </Link>
        </div>
        <nav aria-label="Menu">
          {menuRows.map(([label, path, icon, fill, count]) => (
            <Link
              key={label}
              className={`fan-menu-row ${fill}`}
              href={path === "/artist" ? path : `${base}${path}`}
            >
              <img className="fan-shape" src={`/ui/row-fill-${fill}.svg`} alt="" />
              {fill.startsWith("white") && (
                <img className="fan-shape" src={`/ui/row-outline-${fill.slice(6)}.svg`} alt="" />
              )}
              <Sparkles set="menu" count={count} light={fill === "ink"} />
              <span>{label}</span>
              <span className="fan-menu-icon">
                <img src={`/ui/${icon}.svg`} alt="" width={18} height={18} />
              </span>
            </Link>
          ))}
        </nav>
      </section>
    </FanScreen>
  );
}
