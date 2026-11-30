import { redirect } from "next/navigation";
export default function InstallationPage() {
  redirect("/diagnostic?new=1&problemType=installation");
}
