import { z } from "zod";
import { problemTypes } from "./questions";
import { missingRequiredPhotos, normalizeDiagnostic, validateAnswers } from "./diagnostic-answers";
import { missingContactFields } from "./diagnostic-contact";
import type { ProblemType } from "./types";
const text = z.string().max(500);
export const draftInputSchema = z.object({
    name: text.default(""), phone: text.default(""), email: z.string().trim().toLowerCase().email(),
    address: text.default(""), postalCode: text.default(""), city: text.default(""),
    spaBrand: text.default(""), spaModel: text.default(""), spaYear: text.default(""),
    installationType: z.enum(["interieur", "exterieur", ""]).default(""),
    powerSupply: z.enum(["230V", "400V", "je ne sais pas", ""]).default(""),
    problemType: z.enum(problemTypes.map(p => p.value) as [
        ProblemType,
        ...ProblemType[]
    ]),
    answers: z.record(z.union([z.string().max(3000), z.array(z.string().max(3000)).max(20)])).refine(v => Object.keys(v).length <= 60),
    photos: z.record(z.string().max(450000)).refine(v => Object.keys(v).length <= 5),
    choice: z.enum(["intervention", "devis", "remote", "callback", ""]).default(""),
    paymentPlan: z.enum(["water", "photo", "guided", "premium", ""]).default(""),
    spaId: z.string().uuid().optional()
});
export const draftSchema = draftInputSchema.transform(normalizeDiagnostic);
export function validateSubmission(input: unknown) {
    const p = draftSchema.parse(input);
    if (missingContactFields(p).length || !p.installationType)
        throw new Error("Complétez vos coordonnées et l'installation du spa.");
    if (!p.choice || (p.choice === "remote" && (p.paymentPlan !== "water" || p.problemType !== "traitement-eau")))
        throw new Error("Choisissez une prestation disponible.");
    validateAnswers(p);
    const missing = missingRequiredPhotos(p);
    if (missing.length) throw new Error(p.problemType === "installation" ? "Ajoutez les photos du passage et de l’emplacement final pour préparer votre installation." : "Ajoutez la photo du clavier ou indiquez pourquoi elle est impossible à fournir.");
    return p;
}
export { draftSteps } from "./client-drafts";
