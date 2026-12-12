import { FestivalHome } from "@/ui/festival";

export default function Home() {
  const slug =
    process.env.HOME_FESTIVAL_SLUG || (process.env.APP_ENV === "local" ? "festival-a" : "beach-please");
  return <FestivalHome slug={slug} />;
}
