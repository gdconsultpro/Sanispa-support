import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { fullDatabase } from "./helpers/full-database";
import { emptyFollowup, followupSchema, followupDue, followupCasePath } from "../lib/partner-followup";

test("follow-up validates dates, quantities, unique parts and unresolved purchases before closing", () => {
  const { version, history, ...value } = emptyFollowup();
  void version; void history;
  assert.equal(followupSchema.safeParse({ ...value, dueOn: "2026-02-30" }).success, false);
  assert.equal(followupSchema.safeParse({ ...value, dueOn: "2026-12-08" }).success, false);
  const part = { id: randomUUID(), label: "Pompe fictive", reference: "TEST-1", quantity: 1, status: "needed" };
  assert.equal(followupSchema.safeParse({ ...value, parts: [part, part] }).success, false);
  assert.equal(followupSchema.safeParse({ ...value, parts: [{ ...part, quantity: 0 }] }).success, false);
  assert.equal(followupSchema.safeParse({ ...value, status: "closed", parts: [part] }).success, false);
  assert.equal(followupSchema.safeParse({ ...value, status: "closed", parts: [{ ...part, status: "ready" }] }).success, true);
  assert.equal(followupDue({ status: "callback", dueOn: "2026-12-08" }, "2026-12-08"), true);
  assert.equal(followupDue({ status: "closed", dueOn: "2026-12-08" }, "2026-12-08"), false);
  assert.match(followupCasePath({ source: "private", id: "test" }), /interventions\/privees\/test$/);
});

test("follow-up is private, assignment-scoped, concurrent-safe and independent from inventory, appointments and signed reports", async () => {
  const db = await fullDatabase();
  const [company, otherCompany, owner, tech, colleague, line, otherLine, client, visit, future, customer, dossier, part] = Array.from({ length: 13 }, () => randomUUID());
  try {
    await db.query("insert into auth.users(id,email) values($1,'owner@example.invalid'),($2,'tech@example.invalid'),($3,'colleague@example.invalid')", [owner, tech, colleague]);
    await db.query("insert into partners(id,company_name,email) values($1,'Atelier test','company@example.invalid'),($2,'Autre atelier','other@example.invalid')", [company, otherCompany]);
    await db.query("insert into partner_planning_technicians(partner_id,id,name) values($1,$2,'A'),($1,$3,'B')", [company, line, otherLine]);
    await db.query("insert into partner_users(partner_id,user_id,role,technician_id) values($1,$2,'owner',null),($1,$3,'technician',$4),($1,$5,'technician',$6)", [company, owner, tech, line, colleague, otherLine]);
    await db.query("insert into partner_private_clients(partner_id,id,name,street,postal_code,city) values($1,$2,'Client exemple','Voie test','67000','Ville test')", [company, client]);
    await db.query("insert into partner_private_visits(partner_id,id,client_id,title,starts_at,ends_at,technician_id) values($1,$2,$3,'SAV test',null,null,null),($1,$4,$3,'Installation test',now()+interval '2 days',now()+interval '2 days 1 hour',$5)", [company, visit, client, future, line]);
    await db.query("insert into customers(id,name,phone,email,address,spa_brand,spa_year,installation_type,power_supply) values($1,'Client exemple','0600000000','client@example.invalid','Ville test','Test','2024','exterieur','230V')", [customer]);
    await db.query("insert into diagnostics(id,customer_id,problem_type,status,assigned_partner_id) values($1,$2,'installation','ASSIGNED',$3)", [dossier, customer, company]);
    const value = { status: "waiting_parts", nextAction: "Recevoir la pompe puis rappeler", dueOn: "2026-12-08", responsibleId: line, parts: [{ id: part, label: "Pompe test", reference: "TEST-1", quantity: 2, status: "ordered" }] };
    const save = (source = "private", id = visit, actor = owner, expected = 0, payload: any = value, partner = company) => db.query("select save_partner_case_followup($1,$2,$3,$4,$5,$6)", [partner, actor, source, id, expected, payload]);
    const get = (source = "private", id = visit, actor = owner) => db.query<any>("select get_partner_case_followup($1,$2,$3,$4) value", [company, actor, source, id]);
    const list = (status = "all", search = "", category = "sav", actor = owner) => db.query<any>("select list_partner_case_followups($1,$2,$3,$4,$5,0) value", [company, actor, status, search, category]);
    await db.exec("set role anon"); await assert.rejects(get(), /permission denied/); await assert.rejects(save(), /permission denied/);
    await db.exec("reset role; set role authenticated"); await assert.rejects(get(), /permission denied/);
    await db.exec("reset role; set role service_role");
    assert.equal((await get()).rows[0].value.followup.version, 0);
    const initial = (await list()).rows[0].value;
    assert.equal(initial.total, 1); assert.equal(initial.items[0].followup.status, "pending");
    assert.deepEqual(initial.items[0].followup.parts, []); assert.equal(initial.items[0].followup.version, 0);
    await assert.rejects(get("private", visit, tech), /FIELD_NOT_FOUND/);
    await assert.rejects(save("private", visit, owner, 0, value, otherCompany), /FIELD_ACCESS_REQUIRED/);
    await save();
    let followup = (await get()).rows[0].value.followup;
    assert.equal(followup.version, 1); assert.equal(followup.parts[0].quantity, 2); assert.equal(followup.history.length, 1);
    await assert.rejects(save(), /FOLLOWUP_CHANGED/);
    assert.equal((await list("waiting_parts")).rows[0].value.total, 1);
    assert.equal((await list("overdue")).rows[0].value.total, 1);
    assert.equal((await list("all", "TEST-1")).rows[0].value.total, 1);
    assert.equal((await list("all", "introuvable")).rows[0].value.total, 0);
    await assert.rejects(list("all", "", "sav", tech), /PARTNER_OWNER_REQUIRED/);
    await assert.rejects(save("private", visit, owner, 1, { ...value, status: "closed" }), /FOLLOWUP_OPEN_PARTS/);
    await assert.rejects(save("private", visit, owner, 1, { ...value, parts: [{ ...value.parts[0], quantity: -1 }] }), /FOLLOWUP_INVALID/);
    await save("private", visit, owner, 1, { ...value, parts: [{ ...value.parts[0], status: "ready" }] });
    assert.equal((await list("parts_ready")).rows[0].value.total, 1);
    await save("private", future, owner);
    assert.equal((await get("private", future, tech)).rows[0].value.followup.version, 1);
    await assert.rejects(get("private", future, colleague), /FIELD_NOT_FOUND/);
    await assert.rejects(save("private", future, tech, 1, { ...value, responsibleId: otherLine }), /PARTNER_OWNER_REQUIRED/);
    await save("private", future, tech, 1, { ...value, nextAction: "Pièce demandée par le technicien" });
    await save("sanispa", dossier, owner);
    assert.equal((await list("waiting_parts", "", "installation")).rows[0].value.total, 1);
    await assert.rejects(get("sanispa", dossier, tech), /FIELD_NOT_FOUND/);
    await db.query("insert into partner_appointments(partner_id,diagnostic_id,starts_at,ends_at,technician_id) values($1,$2,now()+interval '3 days',now()+interval '3 days 1 hour',$3)", [company, dossier, line]);
    assert.equal((await get("sanispa", dossier, tech)).rows[0].value.followup.version, 1);
    await save("private", visit, owner, 2, { ...value, status: "closed", dueOn: null, parts: [{ ...value.parts[0], status: "ready" }] });
    assert.equal((await list("closed")).rows[0].value.total, 1);
    assert.equal((await db.query<any>("select starts_at,field_started_at,completed_at from partner_private_visits where id=$1", [visit])).rows[0].starts_at, null);
    assert.equal((await db.query<any>("select count(*)::int n from partner_stock_movements")).rows[0].n, 0);
    assert.equal((await db.query<any>("select count(*)::int n from intervention_reports")).rows[0].n, 0);
    await db.query("update partner_private_visits set technician_id=$1 where id=$2", [otherLine, future]);
    await assert.rejects(get("private", future, tech), /FIELD_NOT_FOUND/);
    await db.query("update diagnostics set assigned_partner_id=null where id=$1", [dossier]);
    await assert.rejects(get("sanispa", dossier), /FIELD_NOT_FOUND/);
    assert.equal((await list("all", "", "installation")).rows[0].value.total, 0);
    followup = (await get()).rows[0].value.followup;
    assert.equal(followup.history.length, 3);
  } finally { await db.close(); }
});

test("follow-up API derives the actor and company from the session, rejects foreign origins and forged fields, and returns conflicts", async () => {
  const { GET, POST } = await import('../app/api/partner/followup/[source]/[id]/route');
  const { GET: LIST } = await import('../app/api/partner/followup/route');
  const env = { ...process.env }, old = globalThis.fetch;
  Object.assign(process.env, { NEXT_PUBLIC_SUPABASE_URL: 'https://db.example.invalid', SUPABASE_SERVICE_ROLE_KEY: 'fixture', NEXT_PUBLIC_APP_URL: 'https://app.example.invalid' });
  const [user, session, company, visit] = Array.from({ length: 4 }, () => randomUUID());
  const token = 'e30.' + Buffer.from(JSON.stringify({ sub: user, session_id: session, role: 'authenticated', aal: 'aal1', exp: Math.floor(Date.now()/1000)+600 })).toString('base64url') + '.fixture';
  const calls: { name: string; args: any }[] = [];
  let conflict = false, role = 'owner';
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input)), args = JSON.parse(String(init?.body || '{}'));
    if (url.pathname === '/auth/v1/user') return Response.json({ id: user, email: 'owner@example.invalid', email_confirmed_at: new Date().toISOString(), app_metadata: {} });
    if (url.pathname.endsWith('/rpc/private_session_status')) return Response.json({ account_space: 'partner', active: true, is_admin: false });
    if (url.pathname === '/rest/v1/partner_users') return Response.json([{ active: true, role, technician_id: null, partners: { id: company, active: true, verification_status: 'verified' } }]);
    if (url.pathname.endsWith('/rpc/consume_request_limit')) return Response.json(true);
    if (url.pathname.includes('/rpc/')) {
      const name = url.pathname.split('/').pop()!; calls.push({ name, args });
      if (name === 'save_partner_case_followup' && conflict) return Response.json({ message: 'FOLLOWUP_CHANGED' }, { status: 400 });
      return Response.json(name === 'get_partner_case_followup' ? { followup: emptyFollowup(), technicians: [], canManage: true } : name === 'list_partner_case_followups' ? { total: 0, items: [] } : null);
    }
    return Response.json([]);
  };
  try {
    const auth = { Authorization: 'Bearer ' + token };
    const context = { params: Promise.resolve({ source: 'private', id: visit }) };
    const { version, history, ...value } = emptyFollowup(); void version; void history;
    const save = (fields: object, origin = 'https://app.example.invalid') => POST(new Request('https://app.example.invalid/api/partner/followup/private/' + visit, { method: 'POST', headers: { ...auth, Origin: origin }, body: JSON.stringify(fields) }), context);
    assert.equal((await GET(new Request('https://app.example.invalid/api/partner/followup/private/' + visit), context)).status, 401);
    assert.equal((await save({ expected: 0, value }, 'https://foreign.example.invalid')).status, 403);
    assert.equal((await save({ expected: 0, value, partnerId: randomUUID() })).status, 400);
    assert.equal((await save({ expected: 0, value: { ...value, actor: randomUUID() } })).status, 400);
    assert.equal(calls.length, 0);
    assert.equal((await save({ expected: 0, value })).status, 200);
    assert.deepEqual(calls[0], { name: 'save_partner_case_followup', args: { p_partner: company, p_actor: user, p_source: 'private', p_id: visit, p_expected: 0, p_value: value } });
    conflict = true;
    const stale = await save({ expected: 0, value }); assert.equal(stale.status, 409); assert.equal((await stale.json()).code, 'FOLLOWUP_CHANGED');
    assert.equal((await LIST(new Request('https://app.example.invalid/api/partner/followup?category=installation&status=waiting_parts', { headers: auth }))).status, 200);
    const list = calls.find(call => call.name === 'list_partner_case_followups')!;
    assert.equal(list.args.p_partner, company); assert.equal(list.args.p_category, 'installation');
    role = 'technician';
    assert.equal((await LIST(new Request('https://app.example.invalid/api/partner/followup', { headers: auth }))).status, 403);
  } finally { globalThis.fetch = old; for (const key of Object.keys(process.env)) if (!(key in env)) delete process.env[key]; Object.assign(process.env, env); }
});
