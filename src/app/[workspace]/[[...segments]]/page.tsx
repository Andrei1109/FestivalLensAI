import { notFound } from "next/navigation";
import { OrganizerScreen } from "@/ui/organizer";
import { BrandScreen } from "@/ui/brand";
import { ArtistScreen } from "@/ui/artist";

export default async function WorkspacePage({
  params,
}: {
  params: Promise<{ workspace: string; segments?: string[] }>;
}) {
  const { workspace, segments = [] } = await params;
  if (segments.length > 4) notFound();
  if (workspace === "brand") return <BrandScreen sections={segments} />;
  if (workspace === "artist") return <ArtistScreen sections={segments} />;
  if (workspace === "organizer" || workspace === "admin")
    return <OrganizerScreen sections={segments} admin={workspace === "admin"} />;
  notFound();
}
