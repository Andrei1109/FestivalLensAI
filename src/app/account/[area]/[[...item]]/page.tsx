import { notFound } from "next/navigation";
import { AccountArea } from "@/ui/participation";
export default async function AccountPage({
  params,
}: {
  params: Promise<{ area: string; item?: string[] }>;
}) {
  const { area, item = [] } = await params;
  if (
    (area !== "submissions" && area !== "rewards") ||
    item.length > 1 ||
    (area === "rewards" && item.length)
  )
    notFound();
  return <AccountArea area={area} id={item[0]} />;
}
