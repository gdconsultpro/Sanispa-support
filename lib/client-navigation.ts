export const clientPrimaryViews = [
  ["accueil", "Mon spa"], ["demandes", "Mes demandes"],
  ["entretien", "Entretien"], ["coordonnees", "Compte"],
] as const;
export type ClientPrimaryView = typeof clientPrimaryViews[number][0];
export type ClientView = ClientPrimaryView | "spas" | "documents";
export function readClientView(search: string): ClientView {
  const value = new URLSearchParams(search).get("view");
  return ["spas", "documents", "demandes", "entretien", "coordonnees"].includes(value ?? "") ? value as ClientView : "accueil";
}
export function clientPrimaryView(view: ClientView): ClientPrimaryView {
  return view === "spas" || view === "documents" ? "accueil" : view;
}
export function clientViewPath(view: ClientView) {
  return "/espace-client" + (view === "accueil" ? "" : "?view=" + view);
}
