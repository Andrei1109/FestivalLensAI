import type { Metadata } from "next";
import type { ReactNode } from "react";
import { Providers } from "@/ui/session";
import "./street-pink.css";
import "./fan.css";

export const metadata: Metadata = {
  title: { default: "FestivalLens AI", template: "%s · FestivalLens" },
  description: "Fotografii, program și provocări de la festival.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="ro">
      <body>
        <Providers>
          <a className="skip" href="#content">
            Sari la conținut
          </a>
          {children}
        </Providers>
      </body>
    </html>
  );
}
