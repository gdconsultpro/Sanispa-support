import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { fullDatabase } from "./helpers/full-database";

test("assigned technicians start and finish before or after their appointment without moving the planned slot", async () => {
  const db = await fullDatabase();
  const [partner, other, owner, technician, colleague, line, otherLine, client, customer, clientUser] = Array.from({ length: 10 }, () => randomUUID());
  try {
    for (const id of [owner, technician, colleague, clientUser]) await db.query("insert into auth.users(id,email) values($1,$2)", [id, id + "@example.invalid"]);
    await db.query("insert into partners(id,company_name,email) values($1,'Entreprise fictive','company@example.invalid'),($2,'Autre','other@example.invalid')", [partner, other]);
    await db.query("insert into partner_planning_technicians(partner_id,id,name) values($1,$2,'Technicien'),($1,$3,'Collègue')", [partner,line,otherLine]);
    await db.query("insert into partner_users(partner_id,user_id,role,technician_id) values($1,$2,'owner',null),($1,$3,'technician',$4),($1,$5,'technician',$6)", [partner,owner,technician,line,colleague,otherLine]);
    await db.query("insert into partner_private_clients(partner_id,id,name,street,postal_code,city) values($1,$2,'Client fictif','1 rue fictive','67000','Ville fictive')", [partner,client]);
    await db.query("insert into customers(id,name,phone,email,address,spa_brand,spa_year,installation_type,power_supply) values($1,'Client fictif','0600000000','client@example.invalid','1 rue fictive - 67000 - Ville fictive','Test','2020','exterieur','230V')", [customer]);
    for (const source of ["private", "sanispa"] as const) for (const hours of [24, -48]) {
      const id=randomUUID(), report=randomUUID();
      const plannedHours=hours+(source==="sanispa"?3:0);
      if(source==="private") await db.query("insert into partner_private_visits(partner_id,id,client_id,title,starts_at,ends_at,technician_id) values($1,$2,$3,'Intervention',now()+$5*interval '1 hour',now()+($5+1)*interval '1 hour',$4)",[partner,id,client,line,plannedHours]);
      else {
        await db.query("insert into diagnostics(id,customer_id,user_id,problem_type,status,assigned_partner_id,created_at) values($1,$2,$3,'fuite','ASSIGNED',$4,now()-interval '7 days')",[id,customer,clientUser,partner]);
        await db.query("insert into partner_appointments(diagnostic_id,partner_id,starts_at,ends_at,technician_id) values($1,$2,now()+$4*interval '1 hour',now()+($4+1)*interval '1 hour',$3)",[id,partner,line,plannedHours]);
      }
      const table=source==="private"?"partner_private_visits":"partner_appointments", key=source==="private"?"id":"diagnostic_id";
      const slot=()=>db.query(`select starts_at,ends_at from ${table} where ${key}=$1`,[id]);
      const before=(await slot()).rows;
      await db.exec("set role service_role");
      const start=(actor=technician,company=partner)=>db.query<{id:string}>("select start_partner_field_visit($1,$2,$3,$4) id",[company,actor,source,id]);
      await assert.rejects(start(colleague), /FIELD_NOT_FOUND/);
      await assert.rejects(start(technician,other), /FIELD_ACCESS_REQUIRED/);
      const session=(await start()).rows[0].id;
      assert.equal((await start()).rows[0].id,session);
      const saved=(await db.query<{early:boolean}>("select started_at<appointment_start early from partner_field_sessions where id=$1",[session])).rows[0];
      assert.equal(saved.early,hours>0);
      await db.query("select submit_partner_field_report($1,$2,$3,$4,now(),'Constat détaillé de cette intervention','Travaux réalisés pour cette intervention','Contrôler le fonctionnement')",[partner,technician,session,report]);
      assert.deepEqual((await slot()).rows,before);
      assert.ok((await db.query<{submitted_at:string}>("select submitted_at from partner_field_sessions where id=$1",[session])).rows[0].submitted_at);
      await db.exec("reset role");
    }
    const pending=randomUUID();
    await db.query("insert into partner_private_visits(partner_id,id,client_id,title) values($1,$2,$3,'Sans rendez-vous')",[partner,pending,client]);
    await db.exec("set role service_role");
    await assert.rejects(db.query("select start_partner_field_visit($1,$2,'private',$3)",[partner,owner,pending]),/FIELD_APPOINTMENT_REQUIRED/);
    await db.exec("set role authenticated");
    await assert.rejects(db.query("select start_partner_field_visit($1,$2,'private',$3)",[partner,owner,pending]),/permission denied/);
  } finally { await db.close(); }
});
