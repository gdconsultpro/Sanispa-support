import { NextResponse } from "next/server";
import { requireSameOrigin } from "@/lib/admin-auth";
import { requireUser } from "@/lib/client-auth";
import { guestProofHash, readGuestProof } from "@/lib/guest-declaration-token";
import { apiError } from "@/lib/http";
export async function POST(request: Request) {
  try {
    requireSameOrigin(request);
    const { user, supabase } = await requireUser(request);
    const proof = readGuestProof(request.headers);
    if (!proof) return NextResponse.json({ claimed: false });
    const result = await supabase.rpc("claim_guest_declaration", { p_id: proof.id, p_receipt_hash: guestProofHash(proof), p_user: user.id, p_email: user.email });
    if (result.error) throw result.error;
    return NextResponse.json({ claimed: result.data === true }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return apiError(error); }
}
