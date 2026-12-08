import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fullDatabase } from './helpers/full-database';
import { partnerRegistrationSchema } from '../lib/partner-registration';
const profile={mode:'create',companyName:'Atelier Fictif',contactName:'Responsable Exemple',phone:'0600000000',siret:'00000000000000',address:'1 voie fictive',postalCode:'67000',city:'Ville de test',departments:['67'],technicianCount:1};
test('a solo registration has one owner and a named planning line, without any technician identity; extra lines remain account-free',async()=>{
 const db=await fullDatabase(),owner=randomUUID(),line=randomUUID();try{
  assert.equal(partnerRegistrationSchema.safeParse({...profile,technicianCount:0}).success,false);
  await db.query("insert into auth.users(id,email,email_confirmed_at) values($1,'owner@example.invalid',now())",[owner]);
  await db.exec('set role service_role');const company=(await db.query<any>('select register_partner_self($1,$2,$3) id',[owner,'owner@example.invalid',profile])).rows[0].id;
  assert.deepEqual((await db.query<any>('select name,active from partner_planning_technicians where partner_id=$1',[company])).rows,[{name:'Responsable Exemple',active:true}]);
  await db.exec('reset role');assert.equal((await db.query<any>('select count(*)::int n from auth.users')).rows[0].n,1);
  assert.deepEqual((await db.query<any>('select role from partner_users')).rows,[{role:'owner'}]);
  await db.query("update partners set verification_status='verified' where id=$1",[company]);await db.exec('set role service_role');
  const add=()=>db.query('select manage_partner_technician($1,$2,$3,$4,false)',[company,owner,line,'Intervenant Exemple']);
  await add();await add();assert.equal((await db.query<any>('select requested_technician_count from partners where id=$1',[company])).rows[0].requested_technician_count,2);
  assert.equal((await db.query('select * from partner_users')).rows.length,1);
  assert.equal((await db.query('select * from private.partner_team_invitations')).rows.length,0);
 }finally{await db.close();}
});
test('retiring a technician revokes only their company access, keeps history and appointment times, and prevents new use of the retired line',async()=>{
 const db=await fullDatabase();const [company,owner,tech,colleague,line,otherLine,client,past,future,customer,dossier]=Array.from({length:11},()=>randomUUID());
 try{
  await db.query("insert into auth.users(id,email,email_confirmed_at) values($1,'owner@example.invalid',now()),($2,'tech@example.invalid',now()),($3,'colleague@example.invalid',now())",[owner,tech,colleague]);
  await db.query("insert into partners(id,company_name,email) values($1,'Atelier Fictif','owner@example.invalid')",[company]);
  await db.query("insert into partner_planning_technicians(partner_id,id,name) values($1,$2,'A'),($1,$3,'B')",[company,line,otherLine]);
  await db.query("insert into partner_users(partner_id,user_id,role,technician_id) values($1,$2,'owner',null),($1,$3,'technician',$4),($1,$5,'technician',$6)",[company,owner,tech,line,colleague,otherLine]);
  await db.query("insert into partner_private_clients(partner_id,id,name,street,postal_code,city) values($1,$2,'Client Exemple','1 voie fictive','67000','Ville de test')",[company,client]);
  await db.query("insert into partner_private_visits(partner_id,id,client_id,title,starts_at,ends_at,technician_id) values($1,$2,$3,'Historique',now()-interval '72 hours',now()-interval '71 hours',$4),($1,$5,$3,'À venir',now()+interval '72 hours',now()+interval '73 hours',$4)",[company,past,client,line,future]);
  await db.query("insert into customers(id,name,phone,email,address,spa_brand,spa_year,installation_type,power_supply) values($1,'Client Exemple','0600000000','client@example.invalid','Ville de test','Test','2024','exterieur','230V')",[customer]);
  await db.query("insert into diagnostics(id,customer_id,problem_type,status,assigned_partner_id) values($1,$2,'installation','ASSIGNED',$3)",[dossier,customer,company]);
  await db.query("insert into partner_appointments(partner_id,diagnostic_id,starts_at,ends_at,technician_id) values($1,$2,now()+interval '74 hours',now()+interval '75 hours',$3)",[company,dossier,line]);
  const before=(await db.query<any>("select starts_at,ends_at from partner_private_visits where id=$1",[future])).rows[0];
  const emails=(await db.query<any>("select id,state from notification_jobs where kind='appointment_confirmation' order by id")).rows;
  const retire=(actor=owner,id=line)=>db.query<any>('select manage_partner_technician($1,$2,$3,null,true) result',[company,actor,id]);
  await db.exec('set role anon');await assert.rejects(retire(),/permission denied/);
  await db.exec('reset role;set role service_role');await assert.rejects(retire(tech),/PARTNER_OWNER_REQUIRED/);
  const result=(await retire()).rows[0].result;assert.equal(result.reassign,2);assert.equal(result.count,1);
  assert.equal((await retire()).rows[0].result.reassign,0);
  const current=(await db.query<any>('select starts_at,ends_at,technician_id from partner_private_visits where id=$1',[future])).rows[0];assert.deepEqual(current,{...before,technician_id:null});
  assert.equal((await db.query<any>('select technician_id from partner_private_visits where id=$1',[past])).rows[0].technician_id,line);
  assert.equal((await db.query<any>('select technician_id from partner_appointments where diagnostic_id=$1',[dossier])).rows[0].technician_id,null);
  assert.deepEqual((await db.query<any>('select active,technician_id from partner_users where user_id=$1',[tech])).rows[0],{active:false,technician_id:null});
  assert.equal((await db.query<any>('select active from partner_users where user_id=$1',[colleague])).rows[0].active,true);
  assert.deepEqual((await db.query<any>("select id,state from notification_jobs where kind='appointment_confirmation' order by id")).rows,emails);
  assert.equal((await db.query<any>("select count(*)::int n from partner_access_history where user_id=$1 and action='deactivated'",[tech])).rows[0].n,1);
  await assert.rejects(db.query('update partner_private_visits set technician_id=$1 where id=$2',[line,future]),/TECHNICIAN_RETIRED/);
  await assert.rejects(db.query('update partner_appointments set technician_id=$1 where diagnostic_id=$2',[line,dossier]),/TECHNICIAN_RETIRED/);
  await assert.rejects(db.query('update partner_users set technician_id=$1,active=true where user_id=$2',[line,tech]),/TECHNICIAN_RETIRED/);
  assert.equal((await db.query('select * from suggest_partner_appointment_slots($1,$2,current_date+7,60,null)',[company,line])).rows.length,0);
  await assert.rejects(retire(owner,randomUUID()),/TECHNICIAN_NOT_FOUND/);
  await db.exec('reset role');assert.equal((await db.query<any>('select count(*)::int n from auth.users')).rows[0].n,3);
 }finally{await db.close();}
});
test('retiring an unlinked line cancels its pending invitation and cannot grant access through that old invitation',async()=>{
 const db=await fullDatabase();const [company,owner,tech,line,invite]=Array.from({length:5},()=>randomUUID());const hash='a'.repeat(64);try{
  await db.query("insert into auth.users(id,email,email_confirmed_at) values($1,'owner@example.invalid',now()),($2,'tech@example.invalid',now())",[owner,tech]);
  await db.query("insert into partners(id,company_name,email) values($1,'Atelier Fictif','owner@example.invalid')",[company]);
  await db.query("insert into partner_users(partner_id,user_id,role) values($1,$2,'owner')",[company,owner]);
  await db.exec('set role service_role');await db.query('select manage_partner_technician($1,$2,$3,$4,false)',[company,owner,line,'Exemple']);
  await db.query('select prepare_partner_team_invitation($1,$2,$3,$4,$5,$6,$7)',[invite,company,owner,line,'Exemple','tech@example.invalid',hash]);
  await db.query('select manage_partner_technician($1,$2,$3,null,true)',[company,owner,line]);
  await assert.rejects(db.query('select accept_partner_team_invitation($1,$2,$3,$4)',[invite,hash,tech,'tech@example.invalid']),/INVITATION_INVALID/);
  await assert.rejects(db.query('select prepare_partner_team_invitation($1,$2,$3,$4,$5,$6,$7)',[randomUUID(),company,owner,line,'Exemple','tech@example.invalid',hash]),/TECHNICIAN_RETIRED/);
 }finally{await db.close();}
});
