import type { Metadata } from "next";
import { ServiceCategoryProvider } from "@/components/ServiceCategories";
export const metadata: Metadata = { title: "SANISPA Terrain", manifest: "/terrain/manifest.webmanifest", appleWebApp: { capable: true, title: "SANISPA Terrain", statusBarStyle: "default" } };
export default function TerrainLayout({children}: {children: React.ReactNode}) {
  return <ServiceCategoryProvider><div data-sanispa-space="partner">{children}</div></ServiceCategoryProvider>;
}
