import { z } from "zod";
import { plannerDate } from "./partner-planner";

export const followupLabels = {
  pending: "À planifier", waiting_parts: "En attente de pièces", callback: "À rappeler",
  followup: "Nouveau passage nécessaire", closed: "Suivi terminé",
} as const;
export const partProgressLabels = { needed: "À commander", ordered: "Commandée", received: "Reçue", ready: "Prête à poser" } as const;
export const followupFilters = { all: "Tous les suivis actifs", ...followupLabels, overdue: "Relances à faire", parts_ready: "Pièces prêtes" } as const;
export type FollowupStatus = keyof typeof followupLabels;
export type FollowupFilter = keyof typeof followupFilters;
export type PartProgress = keyof typeof partProgressLabels;
export const followupPartSchema = z.object({
  id: z.string().uuid(), label: z.string().trim().min(1).max(180), reference: z.string().trim().max(120),
  quantity: z.number().int().min(1).max(10000), status: z.enum(["needed", "ordered", "received", "ready"]),
}).strict();
const date = z.string().regex(/^20\d{2}-\d{2}-\d{2}$/).refine(value => {
  const parsed = new Date(value + "T12:00:00Z");
  return Number.isFinite(+parsed) && parsed.toISOString().slice(0, 10) === value;
});
export const followupSchema = z.object({
  status: z.enum(["pending", "waiting_parts", "callback", "followup", "closed"]),
  nextAction: z.string().trim().max(2000), dueOn: date.nullable(), responsibleId: z.string().uuid().nullable(),
  parts: z.array(followupPartSchema).max(50).refine(parts => new Set(parts.map(part => part.id)).size === parts.length),
}).strict().superRefine((value, context) => {
  if (value.status !== "closed" && value.dueOn && !value.nextAction)
    context.addIssue({ code: "custom", path: ["nextAction"], message: "Précisez l’action à effectuer." });
  if (value.status === "closed" && value.parts.some(part => part.status === "needed" || part.status === "ordered"))
    context.addIssue({ code: "custom", path: ["status"], message: "Des pièces restent à commander ou à recevoir. Corrigez la liste avant de terminer le suivi." });
});
export type FollowupDraft = z.infer<typeof followupSchema>;
export type CaseFollowup = FollowupDraft & { version: number; updatedAt?: string; history: { at: string; status: FollowupStatus; action: string; parts?: z.infer<typeof followupPartSchema>[] }[] };
export type FollowupCase = {
  source: "private" | "sanispa"; id: string; title: string; customer: string; address: string;
  category: string; startsAt: string | null; followup: CaseFollowup;
};
export const emptyFollowup = (): CaseFollowup => ({ status: "pending", nextAction: "", dueOn: null, responsibleId: null, parts: [], version: 0, history: [] });
export function followupDue(item: Pick<FollowupDraft, "status" | "dueOn">, today = plannerDate(new Date())) {
  return item.status !== "closed" && Boolean(item.dueOn && item.dueOn <= today);
}
export function followupCasePath(item: Pick<FollowupCase, "source" | "id">) {
  return item.source === "private" ? "/partenaire/interventions/privees/" + item.id : "/partenaire/interventions/" + item.id;
}
