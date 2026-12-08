"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { createContext, useContext, useEffect, useState } from "react";
import { accountSpaces, isAccountSpace, mayOpenAccountSpace, requestedAccountSpace, type AccountSpace } from "@/lib/account-space";
import { getSupabaseBrowser } from "@/lib/supabase-browser";
import { useClientSession } from "./SessionPrivacy";

type Identity = { space: AccountSpace; email: string };
const AccountIdentity = createContext<Identity | null>(null);
export const useAccountIdentity = () => useContext(AccountIdentity);

export function AccountSpaceProvider({ children }: { children: React.ReactNode }) {
  const session = useClientSession();
  const path = usePathname();
  const token = session?.access_token;
  const [resolved, setResolved] = useState<{ token: string; identity?: Identity; error?: string } | null>(null);
  const identity = token && resolved?.token === token ? resolved.identity : undefined;

  useEffect(() => {
    if (!token) return;
    const controller = new AbortController();
    void fetch("/api/auth/space", { headers: { Authorization: `Bearer ${token}` }, cache: "no-store", signal: controller.signal })
      .then(async response => {
        const body = await response.json();
        if (!response.ok || !isAccountSpace(body.space) || typeof body.email !== "string")
          throw new Error(body.error || "Votre espace ne peut pas être vérifié.");
        if (!controller.signal.aborted) setResolved({ token, identity: { space: body.space, email: body.email } });
      }).catch(error => {
        if (!controller.signal.aborted) setResolved({ token, error: error instanceof Error ? error.message : "Votre espace ne peut pas être vérifié." });
      });
    return () => controller.abort();
  }, [token]);

  useEffect(() => {
    if (path === "/" && identity && !window.location.hash)
      window.location.replace(accountSpaces[identity.space].home);
  }, [identity, path]);

  if (token && !identity) return <main className="p-6"><p role={resolved?.token === token && resolved.error ? "alert" : "status"}>
    {resolved?.token === token && resolved.error ? resolved.error : "Vérification de votre espace…"}
  </p>{resolved?.token === token && resolved.error ? <button className="mt-4 underline" onClick={() => window.location.reload()}>Réessayer</button> : null}</main>;

  if (identity && !mayOpenAccountSpace(identity.space, path)) {
    const target = requestedAccountSpace(path)!;
    return <AccountIdentity.Provider value={identity}><main className="mx-auto max-w-xl space-y-5 p-6 sm:p-12">
      <p className="text-sm font-bold text-sanispa-blue">{accountSpaces[target].label}</p>
      <h1 className="text-2xl font-bold">Utilisez le compte de cet espace</h1>
      <p>Vous êtes connecté avec <strong className="break-all">{identity.email}</strong> dans <strong>{accountSpaces[identity.space].label.toLowerCase()}</strong>.</p>
      <p>Les espaces particulier, professionnel et administrateur sont distincts. Changez de compte pour ouvrir cet espace.</p>
      <div className="flex flex-wrap gap-4"><Link className="focus-ring rounded-lg border p-3 font-bold" href={accountSpaces[identity.space].home}>Revenir à mon espace</Link>
        <AccountSignOut destination={accountSpaces[target].login} label="Changer de compte" /></div>
    </main></AccountIdentity.Provider>;
  }
  return <AccountIdentity.Provider value={identity ?? null}>{children}</AccountIdentity.Provider>;
}

export function AccountSignOut({ destination, label = "Se déconnecter" }: { destination: string; label?: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function leave() {
    setBusy(true); setError("");
    try {
      if("serviceWorker" in navigator){
        try{const registration=await navigator.serviceWorker.getRegistration("/");const subscription=await registration?.pushManager.getSubscription();await subscription?.unsubscribe();}catch{/* Session revocation also prevents server delivery. */}
      }
      const { error } = await getSupabaseBrowser().auth.signOut({ scope: "local" });
      if (error) throw error;
      const response = await fetch("/api/admin/session", { method: "PATCH" });
      if (!response.ok) throw new Error("La déconnexion n’a pas pu être confirmée.");
      window.location.replace(destination);
    } catch { setError("La déconnexion n’a pas pu être confirmée. Réessayez."); setBusy(false); }
  }
  return <span><button type="button" disabled={busy} onClick={leave} className="focus-ring rounded-lg border border-sanispa-line bg-white p-3 text-sm font-bold">{busy ? "Déconnexion…" : label}</button>{error ? <span role="alert" className="block text-sm text-red-800">{error}</span> : null}</span>;
}
