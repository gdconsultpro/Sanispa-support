import { z } from "zod";
import { draftInputSchema } from "./draft-schema";
import { missingRequiredPhotos, normalizeDiagnostic, validateAnswers } from "./diagnostic-answers";

export const guestOrientations = ["intervention", "callback"] as const;
const schema = draftInputSchema.omit({ spaId: true }).extend({
  email: z.string().trim().toLowerCase().pipe(z.union([z.literal(""), z.string().email().max(254)])).default(""),
  choice: z.enum(guestOrientations),
  paymentPlan: z.literal("").default(""),
});

export function validateGuestDeclaration(input: unknown) {
  const draft = normalizeDiagnostic(schema.parse(input));
  if (["installation", "demenagement"].includes(draft.problemType))
    throw new Error("Utilisez le formulaire de projet pour cette demande.");
  if (!draft.name.trim() || !draft.city.trim() || !/^\d{5}$/.test(draft.postalCode.trim()) ||
      draft.phone.replace(/\D/g, "").length < 8 || !draft.installationType)
    throw new Error("Renseignez votre nom, votre téléphone, votre code postal et votre ville.");
  validateAnswers(draft);
  if (missingRequiredPhotos(draft).length)
    throw new Error("Ajoutez la photo demandée ou indiquez pourquoi elle est impossible à fournir.");
  return draft;
}
