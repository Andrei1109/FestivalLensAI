"use client";
import Link from "next/link";
import type { ReactNode } from "react";

/** Mobile fan UI from Figma "Section 1" (FestivalLens AI file, node 220:20881). Coordinates follow the 390×844 frames. */

export type Tab = "home" | "gallery" | "challenges" | "menu" | null;

const columns: [number, number, "a" | "b"][] = [
  [-8, -40, "a"],
  [50, -137, "b"],
  [108, -54, "a"],
  [166, -151, "b"],
  [224, -68, "a"],
  [282, -165, "b"],
  [340, -82, "a"],
];

/** Texture variants: asset prefix and column length (px) of the rotated festival-name columns. */
export const textures = { home: ["texture", 4315.77], gallery: ["texture-gallery", 1951.46] } as const;
export type TextureName = keyof typeof textures;

/** Side text texture: seven rotated festival-name columns behind the coloured header. */
export function Texture({ name = "home" }: { name?: TextureName }) {
  const [prefix, length] = textures[name];
  return (
    <div className="fan-texture" aria-hidden="true">
      {columns.map(([left, top, kind]) => (
        <img
          key={left}
          src={`/ui/${prefix}-${kind}.svg`}
          alt=""
          className={`fan-texture-col fan-texture-${kind}`}
          style={{ left: left + 25 - length / 2, top: top + length / 2 - 25, width: length }}
        />
      ))}
    </div>
  );
}

export function PosterTape({ items }: { items: string[] }) {
  const length = items.reduce((sum, item) => sum + item.length * 8 + 36, 0);
  const copies = Math.ceil(831 / Math.max(1, length));
  return (
    <div className="fan-tape" aria-hidden="true">
      <div className="fan-marquee" style={{ animationDuration: `${(copies * length) / 18}s` }}>
        {Array.from({ length: copies * 2 }, (_, i) =>
          items.map((word, j) => (
            <span key={`${i}-${j}`}>
              <b>{word}</b>
              <i>✦</i>
            </span>
          )),
        )}
      </div>
    </div>
  );
}

const sparkleSets = {
  menu: [
    [231, 4, 8, 0],
    [294, -0.38, 9, -25],
    [272.67, 34, 12, 18],
    [253, 1.36, 21, -8],
    [237, 30.92, 10, -20],
    [209.26, 6, 15, 12],
    [196, 35.61, 9, -10],
  ],
} as const;

export function Sparkles({
  set,
  count,
  light,
}: {
  set: keyof typeof sparkleSets;
  count?: number;
  light?: boolean;
}) {
  return (
    <span className={`fan-sparkles${light ? " light" : ""}`} aria-hidden="true">
      {sparkleSets[set].slice(0, count).map(([left, top, size, rotate]) => (
        <i
          key={`${String(left)}-${String(top)}`}
          style={{ left, top, fontSize: size, rotate: `${String(rotate)}deg` }}
        >
          ✦
        </i>
      ))}
    </span>
  );
}

/** Pink header with the texture, poster tape and the round header buttons. */
export function Header({
  tape,
  texture,
  tone = "pink",
  left,
  right,
}: {
  tape: string[];
  texture?: TextureName;
  tone?: "pink";
  left?: ReactNode;
  right?: ReactNode;
}) {
  return (
    <header className={`fan-header fan-header-${tone}`}>
      <div className="rolling-words" aria-hidden="true">
        {columns.map(([left, , kind], i) => (
          <span
            key={left}
            style={{ left, backgroundImage: `url(/ui/words-${kind}.svg)`, backgroundPositionY: -i * 97 }}
          />
        ))}
      </div>
      <Texture name={texture} />
      <PosterTape items={tape} />
      {left && <div className="fan-header-left">{left}</div>}
      {right && <div className="fan-header-right">{right}</div>}
    </header>
  );
}

export function BackLink({ href, label = "Back" }: { href: string; label?: string }) {
  return (
    <Link className="fan-round fan-round-quiet" href={href} aria-label={label}>
      <img src="/ui/back.svg" alt="" width={20} height={20} />
    </Link>
  );
}

/** Same look as BackLink, for steps inside one route. */
export function BackButton({ onClick, label = "Back" }: { onClick: () => void; label?: string }) {
  return (
    <button type="button" className="fan-round fan-round-quiet" onClick={onClick} aria-label={label}>
      <img src="/ui/back.svg" alt="" width={20} height={20} />
    </button>
  );
}

/** Round hamburger button that opens the menu screen. */
export function MenuLink({ base }: { base: string }) {
  return (
    <Link className="fan-round fan-round-white fan-hamburger" href={`${base}/menu`} aria-label="Menu">
      <i />
      <i />
      <i />
    </Link>
  );
}

export function PhotoSkeleton() {
  return (
    <div className="photo-skeleton" role="status" aria-label="Loading photos">
      {[1, 2, 3, 4].map((n) => (
        <span key={n} />
      ))}
    </div>
  );
}
