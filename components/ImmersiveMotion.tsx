"use client";
import { useEffect, useState } from "react";
import { Pause, Play } from "lucide-react";
const preferenceKey = "sanispa-ambient-motion";
const preferenceEvent = "sanispa-motion-change";
export function useImmersiveMotion(active: boolean) {
  const [enabled, setEnabled] = useState(false);
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    if (!active) return;
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => {
      let wanted = true;
      try { wanted = window.localStorage.getItem(preferenceKey) !== "off"; } catch { /* Preference storage is optional. */ }
      setReduced(query.matches);
      setEnabled(wanted && !query.matches && !document.hidden);
    };
    update();
    query.addEventListener("change", update);
    window.addEventListener(preferenceEvent, update);
    window.addEventListener("storage", update);
    document.addEventListener("visibilitychange", update);
    return () => {
      query.removeEventListener("change", update);
      window.removeEventListener(preferenceEvent, update);
      window.removeEventListener("storage", update);
      document.removeEventListener("visibilitychange", update);
    };
  }, [active]);
  const toggle = () => {
    try { window.localStorage.setItem(preferenceKey, enabled ? "off" : "on"); window.dispatchEvent(new Event(preferenceEvent)); }
    catch { setEnabled(value => !value && !reduced); }
  };
  return { enabled: active && enabled, reduced, toggle };
}
export function ImmersiveMotionControl({ enabled, reduced, toggle }: ReturnType<typeof useImmersiveMotion>) {
  const Icon = enabled ? Pause : Play;
  return <button type="button" className="night-motion-control focus-ring" onClick={toggle} disabled={reduced}
    aria-pressed={enabled} aria-label={reduced ? "Animations réduites selon votre réglage système" : enabled ? "Désactiver les animations du décor" : "Activer les animations du décor"}
    title={reduced ? "La réduction des animations est activée sur cet appareil" : enabled ? "Désactiver les animations" : "Activer les animations"}>
    <Icon size={16} aria-hidden="true" /><span>{reduced ? "Animations réduites" : enabled ? "Animation active" : "Animation en pause"}</span>
  </button>;
}
