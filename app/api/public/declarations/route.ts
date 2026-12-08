import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { requireSameOrigin } from "@/lib/admin-auth";
import { rateLimit } from "@/lib/client-auth";
import { serializeAnswers } from "@/lib/diagnostic-answers";
import { validateGuestDeclaration } from "@/lib/guest-declaration";
import { guestProofHash, readGuestProof } from "@/lib/guest-declaration-token";
import { apiError, HttpError, readJson } from "@/lib/http";
import { processNotifications } from "@/lib/notifications";
import { getDepartmentFromPostalCode } from "@/lib/partners";
import { decodePhoto } from "@/lib/photos";
import { getPhotoRequirements } from "@/lib/questions";
import { getSupabaseAdmin } from "@/lib/supabase";

export async function POST(request: Request) {
  try {
    requireSameOrigin(request);
    const proof = readGuestProof(request.headers);
    if (!proof) throw new HttpError(401, "Réessayez l’envoi depuis le formulaire. Votre saisie est conservée.");
    const supabase = getSupabaseAdmin();
    // Retry an uncertain submission without uploading again or notifying twice.
    const receipt = await supabase.rpc("guest_declaration_receipt", { p_id: proof.id, p_receipt_hash: guestProofHash(proof) });
    if (receipt.error) throw receipt.error;
    if (receipt.data) return NextResponse.json(receipt.data, { headers: { "Cache-Control": "no-store" } });
    const ip = (request.headers.get("x-vercel-forwarded-for") || request.headers.get("x-forwarded-for") || "unknown").split(",")[0].trim().slice(0,120);
    await rateLimit(supabase, "guest:submit:global", 100, 3600);
    await rateLimit(supabase, `guest:submit:${createHash("sha256").update(ip).digest("hex")}`, 5, 900);
    await rateLimit(supabase, `guest:proof:${proof.id}`, 10, 3600);
    const body = z.object({ draft: z.unknown(), website: z.string().max(200).default("") }).strict().parse(await readJson(request));
    if (body.website) throw new HttpError(400, "Envoi impossible.");
    let payload;
    try { payload = validateGuestDeclaration(body.draft); }
    catch (error) { throw new HttpError(400, error instanceof Error ? error.message : "Vérifiez votre demande."); }
    const answers = serializeAnswers(payload);
    const photos = [];
    for (const photo of getPhotoRequirements(payload.problemType, payload.photos)) {
      if (!payload.photos[photo.id]) continue;
      let upload;
      try { upload = decodePhoto(payload.photos[photo.id]); }
      catch { throw new HttpError(400, "Une photo ne peut pas être lue. Ajoutez-la de nouveau."); }
      // The unguessable proof namespace prevents a second visitor overwriting a dossier's images.
      const path = `${proof.id}/guest-${guestProofHash(proof).slice(0,24)}-${photo.id}-${upload.hash}`;
      const result = await supabase.storage.from("diagnostic-photos").upload(path, upload.buffer, { contentType: upload.contentType, upsert: true });
      if (result.error) throw result.error;
      photos.push({ photo_type: photo.id, storage_path: path, public_url: null });
    }
    const emailPayload = { diagnosticId: proof.id, guest: true, customer: { name: payload.name, phone: payload.phone, email: payload.email,
      address: [payload.address,payload.postalCode,payload.city].filter(Boolean).join(" - "), spaBrand: payload.spaBrand, spaModel: payload.spaModel, spaYear: payload.spaYear },
      problemType: payload.problemType, choice: payload.choice, paymentPlan: null, status: "Demande enregistrée", answers, photos, appUrl: process.env.NEXT_PUBLIC_APP_URL };
    const jobs = [{ key: `${proof.id}:admin`, kind: "admin", payload: emailPayload },
      ...(payload.email ? [{ key: `${proof.id}:customer`, kind: "customer", payload: emailPayload }] : [])];
    const result = await supabase.rpc("submit_guest_declaration", { p_id: proof.id, p_receipt_hash: guestProofHash(proof),
      p_payload: { ...payload, photos: {} }, p_department: getDepartmentFromPostalCode(payload.postalCode), p_answers: answers, p_photos: photos, p_jobs: jobs });
    if (result.error) throw result.error;
    try { await processNotifications(proof.id); } catch { console.error("Guest notifications pending"); }
    return NextResponse.json(result.data, { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return apiError(error); }
}

export async function GET(request: Request) {
  try {
    const proof = readGuestProof(request.headers);
    if (!proof || new URL(request.url).searchParams.get("id") !== proof.id) throw new HttpError(404, "Confirmation indisponible sur cet appareil.");
    const result = await getSupabaseAdmin().rpc("guest_declaration_receipt", { p_id: proof.id, p_receipt_hash: guestProofHash(proof) });
    if (result.error) throw result.error;
    if (!result.data) throw new HttpError(404, "Demande introuvable.");
    return NextResponse.json(result.data, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) { return apiError(error); }
}
