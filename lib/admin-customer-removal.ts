import type { SupabaseClient } from "@supabase/supabase-js";
import { HttpError } from "./http";

export async function manageCustomerAccount(supabase: SupabaseClient, actor: string, id: string, action: "block" | "unblock" | "delete") {
  const { error } = await supabase.rpc("manage_admin_customer_account", { p_actor: actor, p_user: id, p_action: action });
  if (error?.message === "ACCOUNT_SHARED") throw new HttpError(409, "Ce compte possède aussi un accès administrateur ou partenaire.");
  if (error?.message === "ACCOUNT_REMOVAL_PENDING") throw new HttpError(409, "La suppression de ce compte a commencé. Réessayez sa suppression pour la terminer.");
  if (error?.message === "ACCOUNT_NOT_FOUND") throw new HttpError(404, "Compte client introuvable.");
  if (error?.message === "ADMIN_REQUIRED") throw new HttpError(403, "Accès administrateur requis.");
  if (error) throw error;
  if (action === "delete") {
    // Soft delete removes the login identity while keeping document foreign keys.
    const removed = await supabase.auth.admin.deleteUser(id, true);
    if (removed.error && removed.error.status !== 404)
      throw new HttpError(503, "L’accès est coupé et les coordonnées ont été anonymisées. La suppression du compte reste à confirmer : réessayez.");
  }
}
