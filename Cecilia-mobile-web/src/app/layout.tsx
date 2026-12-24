import type { Metadata, Viewport } from "next";
import "@fontsource-variable/bricolage-grotesque/opsz.css";
import "@fontsource-variable/figtree";
import "./mayfly.css";
import { APP_NAME, APP_TAGLINE } from "@/lib/app";

export const metadata: Metadata = {
  title: APP_NAME,
  manifest: "/manifest.webmanifest",
  description: APP_TAGLINE,
};

export const viewport: Viewport = {
  interactiveWidget: "resizes-content",
  viewportFit: "cover",
  themeColor: "#10142b",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en">
      <body className="min-h-dvh antialiased">{children}</body>
    </html>
  );
}
