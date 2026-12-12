import { FanInvite } from "@/ui/fan/artist";
export default async function InvitePage({ searchParams }: { searchParams: Promise<{ role?: string }> }) {
  return <FanInvite brand={(await searchParams).role === "brand"} />;
}
