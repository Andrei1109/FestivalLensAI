"use client";
import { createContext, useContext, useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { usePathname } from "next/navigation";

const Preview = createContext<{
  pending: { current: File | null };
  frame: string | null;
  setFrame: (url: string | null) => void;
}>({
  pending: { current: null },
  frame: null,
  setFrame: () => {},
});
export function usePreview() {
  return useContext(Preview);
}

// Keep only the temporary browser URL while moving between the camera and search.
export function SelfiePreview({ children }: { children: ReactNode }) {
  const pending = useRef<File | null>(null);
  const path = usePathname();
  const [frame, setFrame] = useState<string | null>(null);
  useEffect(() => {
    if (!path.endsWith("/find-photos/selfie")) pending.current = null;
    if (!path.endsWith("/find-photos") && !path.endsWith("/find-photos/selfie")) setFrame(null);
  }, [path]);
  useEffect(() => {
    if (!frame) return;
    return () => {
      URL.revokeObjectURL(frame);
    };
  }, [frame]);
  return <Preview.Provider value={{ frame, setFrame, pending }}>{children}</Preview.Provider>;
}
