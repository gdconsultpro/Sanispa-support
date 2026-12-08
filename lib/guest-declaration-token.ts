import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { z } from "zod";

export const guestCookieName = "sanispa-guest-declaration";
export const guestCookieSeconds = 7 * 24 * 3600;
const proofSchema = z.object({ id: z.string().uuid(), secret: z.string().regex(/^[a-f0-9]{64}$/), expires: z.number() });
export type GuestProof = z.infer<typeof proofSchema>;
function signature(body: string, key: string) {
  return createHmac("sha256", key).update("sanispa:guest-declaration:v1:" + body).digest("base64url");
}
function key() {
  const value = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!value) throw new Error("Guest declaration unavailable");
  return value;
}
export function createGuestProof(id: string, now = Date.now()) {
  const proof: GuestProof = { id: z.string().uuid().parse(id), secret: randomBytes(32).toString("hex"), expires: now + guestCookieSeconds * 1000 };
  const body = Buffer.from(JSON.stringify(proof)).toString("base64url");
  return { proof, cookie: body + "." + signature(body, key()) };
}
export function readGuestProof(headers: Headers, now = Date.now()): GuestProof | null {
  const cookie = headers.get("cookie")?.split(";").map(v => v.trim()).find(v => v.startsWith(guestCookieName + "="))?.slice(guestCookieName.length + 1);
  if (!cookie || cookie.length > 1000) return null;
  const [body, mac, extra] = cookie.split(".");
  if (!body || !mac || extra) return null;
  const expected = signature(body, key());
  if (mac.length !== expected.length || !timingSafeEqual(Buffer.from(mac), Buffer.from(expected))) return null;
  try {
    const proof = proofSchema.parse(JSON.parse(Buffer.from(body, "base64url").toString()));
    return proof.expires > now && proof.expires <= now + guestCookieSeconds * 1000 ? proof : null;
  } catch { return null; }
}
export const guestProofHash = (proof: GuestProof) => createHash("sha256").update(proof.secret).digest("hex");
