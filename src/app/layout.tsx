import type { Metadata, Viewport } from "next";
import { connection } from "next/server";
import { PwaClient } from "@/components/pwa-client";
import { appearanceBootScript, appearanceTokens } from "@/lib/appearance";
import { readDocumentAppearance } from "@/lib/preferences";
import "./globals.css";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "OpenDot",
  description: "自托管个人 AI 助手与团队",
  applicationName: "OpenDot",
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, title: "OpenDot", statusBarStyle: "default" },
  icons: { icon: "/icon.svg", apple: "/icon-180.png" },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: appearanceTokens.light.bg },
    { media: "(prefers-color-scheme: dark)", color: appearanceTokens.dark.bg },
  ],
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  await connection();
  const look = readDocumentAppearance();
  return (
    <html
      lang="zh-CN"
      data-theme={look.theme}
      data-palette={look.palette}
      data-font={look.font}
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: appearanceBootScript() }} />
      </head>
      <body>
        <PwaClient />
        {children}
      </body>
    </html>
  );
}
