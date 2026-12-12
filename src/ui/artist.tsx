"use client";
import { Suspense } from "react";
import { FanArtist } from "./fan/artist";

/** Artist area (/artist): the mobile screens Ar3–Ar5 from Figma "Section 1". */
export function ArtistScreen({ sections }: { sections: string[] }) {
  return (
    <Suspense>
      <FanArtist sections={sections} />
    </Suspense>
  );
}
