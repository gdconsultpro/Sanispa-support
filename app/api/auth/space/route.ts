import { NextResponse } from "next/server";
import { requireAuthenticatedSession } from "@/lib/client-auth";
import { accountSpaces } from "@/lib/account-space";
import { apiError, HttpError } from "@/lib/http";

export async function GET(request: Request) {
  try {
    const { user, accountSpace } = await requireAuthenticatedSession(request);
    if (!accountSpace) throw new HttpError(503, "Votre espace ne peut pas être vérifié. Réessayez dans un instant.");
    return NextResponse.json({ space: accountSpace, email: user.email, destination: accountSpaces[accountSpace].home }, {
      headers: { "Cache-Control": "private, no-store", Vary: "Authorization" },
    });
  } catch (error) { return apiError(error); }
}
