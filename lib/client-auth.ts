import { getSupabaseAdmin } from "@/lib/supabase";
import { HttpError } from "./http";
import { verifySessionToken } from "./session-auth";
export async function getAuthenticatedSession(request: Request) {
    const token = request.headers.get("authorization")?.match(/^Bearer (.+)$/)?.[1];
    const supabase = getSupabaseAdmin();
    if (!token)
        return { user: null, supabase, accountSpace: undefined, sessionId: undefined };
    const session = await verifySessionToken(token, supabase);
    const user = session?.user ?? null;
    return { user, supabase, accountSpace: session?.accountSpace, sessionId: session?.claims.session_id };
}
export async function getAuthenticatedUser(request: Request) {
    const context = await getAuthenticatedSession(request);
    if (context.user && context.accountSpace && context.accountSpace !== "customer")
        throw new HttpError(403, "Ce compte possède un espace professionnel ou administrateur. Utilisez votre compte particulier pour accéder à cet espace.", "ACCOUNT_SPACE_MISMATCH");
    return context;
}
export async function requireAuthenticatedSession(request: Request) {
    const context = await getAuthenticatedSession(request);
    if (!context.user?.email) throw new HttpError(401, "Connectez-vous à votre compte.");
    return { ...context, user: context.user };
}
export async function requireUser(request: Request) {
    const context = await getAuthenticatedUser(request);
    if (!context.user?.email)
        throw new HttpError(401, "Reconnectez-vous pour retrouver votre diagnostic.");
    return { ...context, user: context.user };
}
export async function ownsDiagnostic(supabase: ReturnType<typeof getSupabaseAdmin>, id: string, userId: string) {
    const { data, error } = await supabase.from("diagnostics").select("id").eq("id", id).eq("user_id", userId).maybeSingle();
    if (error)
        throw error;
    return Boolean(data);
}
export async function rateLimit(supabase: ReturnType<typeof getSupabaseAdmin>, key: string, limit: number, seconds = 60) {
    const { data, error } = await supabase.rpc("consume_request_limit", { p_key: key, p_limit: limit, p_seconds: seconds });
    if (error)
        throw error;
    if (!data)
        throw new HttpError(429, "Trop de demandes. Réessayez dans une minute.");
}
