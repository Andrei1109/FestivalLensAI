import { notFound } from "next/navigation";
import { FestivalScreen } from "@/ui/festival";

export const dynamic = "force-dynamic";
export default async function FestivalPage({
  params,
}: {
  params: Promise<{ slug: string; section?: string[] }>;
}) {
  const { slug, section = [] } = await params;
  if (
    section.length > (section[0] === "challenges" ? 4 : 2) ||
    !["home", "menu", "gallery", "rewards", "upload", "photos", "challenges", "find-photos"].includes(
      section[0] ?? "home",
    )
  )
    notFound();
  return (
    <FestivalScreen
      slug={slug}
      section={section}
      config={{
        photoTerms: process.env.PHOTO_TERMS_VERSION ?? "2026-12",
        challengeTerms: process.env.CHALLENGE_TERMS_VERSION ?? "2026-12",
        faceEnabled: ["true", "1"].includes(process.env.FEATURE_FACE_SEARCH_ENABLED ?? "false"),
        faceTerms: process.env.FACE_CONSENT_VERSION ?? "2026-12",
      }}
    />
  );
}
