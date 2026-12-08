import { HttpError } from "./http";
export function followupError(error: { message?: string }) {
  switch (error.message) {
    case "FIELD_NOT_FOUND": return new HttpError(404, "Ce dossier est introuvable ou ne vous est plus affecté.");
    case "FIELD_ACCESS_REQUIRED": return new HttpError(403, "Votre accès à cette entreprise n’est plus actif.");
    case "PARTNER_OWNER_REQUIRED": return new HttpError(403, "Cette action est réservée au responsable.");
    case "FOLLOWUP_CHANGED": return new HttpError(409, "Le suivi a été modifié entre-temps. Votre saisie est conservée. Rechargez le suivi avant de recommencer.", "FOLLOWUP_CHANGED");
    case "TECHNICIAN_RETIRED": return new HttpError(409, "Choisissez un intervenant actif dans votre entreprise.");
    case "FOLLOWUP_OPEN_PARTS": return new HttpError(409, "Des pièces restent à commander ou à recevoir. Corrigez la liste avant de terminer le suivi.");
    case "FOLLOWUP_INVALID": return new HttpError(400, "Vérifiez le suivi et les pièces saisies.");
    default: return error;
  }
}
