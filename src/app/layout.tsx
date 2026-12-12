import type { Metadata } from "next";
import type { ReactNode } from "react";
import { Providers } from "@/ui/session";
import "./console.css";
import "./fan.css";

export const metadata: Metadata = {
  title: { default: "FestivalLens AI", template: "%s · FestivalLens" },
  description: "Find your festival photos, join challenges and collect rewards.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <Providers>
          <a className="skip" href="#content">
            Skip to content
          </a>
          {children}
        </Providers>
      </body>
    </html>
  );
}
