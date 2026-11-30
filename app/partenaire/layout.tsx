import { ServiceCategoryProvider } from "@/components/ServiceCategories";
export default function PartnerLayout({ children }: { children: React.ReactNode }) {
  return <ServiceCategoryProvider><div data-sanispa-space="partner">{children}</div></ServiceCategoryProvider>;
}
