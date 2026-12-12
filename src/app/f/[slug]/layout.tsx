import type { ReactNode } from "react";
import { SelfiePreview } from "@/ui/fan/preview";

export default function FestivalLayout({ children }: { children: ReactNode }) {
  return <SelfiePreview>{children}</SelfiePreview>;
}
