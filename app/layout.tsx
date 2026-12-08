import type { Metadata, Viewport } from "next";
import "./globals.css";
import "./partner-workspace.css";
import "./night.css";
import { PWARegister } from "@/components/PWARegister";
import { SessionPrivacy } from "@/components/SessionPrivacy";
import { ProfessionalAccountProvider } from "@/components/ProfessionalAccountLink";
import { AccountSpaceProvider } from "@/components/AccountSpace";

export const metadata: Metadata = {
  title: "SANISPA Diagnostic",
  description: "Pré-diagnostic de pannes de spas avec photos, devis et accompagnement à distance.",
  applicationName: "SANISPA",
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    title: "SANISPA",
    statusBarStyle: "default"
  },
  icons: {
    icon: [{ url: "/icons/icon.svg", type: "image/svg+xml" }],
    apple: [{ url: "/sanispa-logo.png", type: "image/png" }]
  }
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#0A2342"
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="fr">
      <body>
        <PWARegister />
        <SessionPrivacy><AccountSpaceProvider><ProfessionalAccountProvider>{children}</ProfessionalAccountProvider></AccountSpaceProvider></SessionPrivacy>
      </body>
    </html>
  );
}
