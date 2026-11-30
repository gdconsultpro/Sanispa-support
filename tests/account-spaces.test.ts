import { test } from "node:test";
import assert from "node:assert/strict";
import { GET as space } from "../app/api/auth/space/route";
import { GET as customerDashboard } from "../app/api/client/dashboard/route";
import { GET as partnerSession } from "../app/api/partner/session/route";
import { adminDenied } from "../lib/admin-auth";
import { mayOpenAccountSpace } from "../lib/account-space";

test("server roles separate the three interfaces despite client-selected metadata or URLs", async () => {
  const previousFetch = globalThis.fetch;
  const oldUrl = process.env.NEXT_PUBLIC_SUPABASE_URL, oldKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://space-fixture.invalid";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "fixture-only";
  let role = "customer", active = true;
  const id = "00000000-0000-4000-8000-000000000001";
  const jwt = `e30.${Buffer.from(JSON.stringify({ sub:id, session_id:"00000000-0000-4000-8000-000000000050", role:"authenticated", aal:"aal2", exp:Math.floor(Date.now()/1000)+3600 })).toString("base64url")}.fixture`;
  const request = () => new Request("https://app-fixture.invalid/api/auth/space?space=admin", { headers:{ Authorization:`Bearer ${jwt}` } });
  globalThis.fetch = async input => {
    const url = new URL(String(input));
    if(url.pathname === "/auth/v1/user") return Response.json({ id, email:"reference@example.invalid", email_confirmed_at:"2026-11-30", user_metadata:{ role:"admin", account_space:"admin" } });
    if(url.pathname === "/rest/v1/rpc/private_session_status") return Response.json({ active, is_admin:role==="admin", account_space:role, mfa_verified:role==="admin" });
    if(url.pathname === "/rest/v1/partner_users") return Response.json(role === "partner" ? [{ role:"owner",active:true,partners:{ id,company_name:"Entreprise",active:true } }] : []);
    throw new Error("Unexpected data access: "+url.pathname);
  };
  try {
    assert.equal((await space(new Request("https://app-fixture.invalid/api/auth/space"))).status,401);
    for (const current of ["customer","partner","admin"]) {
      role=current;
      const response=await space(request());assert.equal(response.status,200);
      assert.equal((await response.json()).space,current);
      assert.match(response.headers.get("cache-control")!,/no-store/);
      assert.equal((await partnerSession(request())).status,current==="partner"?200:403);
      if(current!=="customer") assert.equal((await customerDashboard(request())).status,403);
      assert.equal((await adminDenied(request()))?.status,current==="admin"?undefined:403);
    }
    active=false;assert.equal((await space(request())).status,401);
    role="unknown";active=true;assert.equal((await space(request())).status,503);
    assert.equal(mayOpenAccountSpace("customer","/admin"),false);
    assert.equal(mayOpenAccountSpace("partner","/espace-client"),false);
    assert.equal(mayOpenAccountSpace("admin","/partenaire/connexion"),false);
    assert.equal(mayOpenAccountSpace("customer","/partenaire/inscription"),true);
  } finally {
    globalThis.fetch=previousFetch;
    if(oldUrl===undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;else process.env.NEXT_PUBLIC_SUPABASE_URL=oldUrl;
    if(oldKey===undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY;else process.env.SUPABASE_SERVICE_ROLE_KEY=oldKey;
  }
});
