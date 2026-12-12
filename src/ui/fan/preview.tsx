"use client";
import { createContext, useContext, useEffect, useState } from "react";
import type { ReactNode } from "react";
import { usePathname } from "next/navigation";

const Preview = createContext<{ frame: string | null; setFrame: (url: string | null) => void }>({
  frame: null,
  setFrame: () => {},
});
export function usePreview() {
  return useContext(Preview);
}

// Keep only the temporary browser URL while moving between the camera and search.
export function SelfiePreview({ children }: { children: ReactNode }) {
  const path = usePathname();
  const [frame, setFrame] = useState<string | null>(null);
  useEffect(() => {
    if (!path.endsWith("/find-photos") && !path.endsWith("/find-photos/selfie")) setFrame(null);
  }, [path]);
  useEffect(() => {
    if (!frame) return;
    const timer = window.setTimeout(() => {
      setFrame(null);
    }, 60000);
    return () => {
      window.clearTimeout(timer);
      URL.revokeObjectURL(frame);
    };
  }, [frame]);
  return <Preview.Provider value={{ frame, setFrame }}>{children}</Preview.Provider>;
}
