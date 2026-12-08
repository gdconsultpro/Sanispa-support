import { test } from 'node:test';
import { createHmac } from 'node:crypto';
import assert from 'node:assert/strict';
import { fullDatabase } from './helpers/full-database';
import { appointmentUnplanLabel } from '../lib/partner-unplanning';
const company='83000000-0000-4000-8000-000000000001',owner='83000000-0000-4000-8000-000000000002',tech='83000000-0000-4000-8000-000000000003',other='83000000-0000-4000-8000-000000000004',line='83000000-0000-4000-8000-000000000005',client='83000000-0000-4000-8000-000000000006',visit='83000000-0000-4000-8000-000000000007';
async function fixture(){const db=await fullDatabase();
 await db.query('insert into auth.users(id) values($1),($2),($3)',[owner,tech,other]);
 await db.query("insert into partners(id,company_name,email,verification_status) values($1,'Atelier Fictif','owner@example.invalid','verified')",[company]);
 await db.query("insert into partner_planning_technicians(partner_id,id,name) values($1,$2,'Technicien Exemple')",[company,line]);
 await db.query("insert into partner_users(partner_id,user_id,role,active,technician_id) values($1,$2,'owner',true,null),($1,$3,'technician',true,$4)",[company,owner,tech,line]);
 await db.query("insert into partner_private_clients(partner_id,id,name,email,street,postal_code,city) values($1,$2,'Client Exemple','client@example.invalid','1 voie fictive','67000','Ville de test')",[company,client]);
 return db;
}
test('client confirmation waits until 48 hours before, sends immediately inside 48 hours and never auto-updates a confirmed client',async()=>{
 const db=await fixture();try{
  await db.exec('set role service_role');
  await db.query("insert into partner_private_visits(partner_id,id,client_id,title,starts_at,ends_at,technician_id) values($1,$2,$3,'Intervention Exemple',now()+interval '72 hours',now()+interval '73 hours',$4)",[company,visit,client,line]);
  let jobs=(await db.query<any>("select * from notification_jobs where kind='appointment_confirmation' order by created_at")).rows;
  assert.equal(jobs.length,1);assert.equal(new Date(jobs[0].payload.startsAt).getTime()-new Date(jobs[0].not_before).getTime(),48*3600000);
  assert.equal((await db.query("select * from claim_notifications('appointment:')")).rows.length,0);
  await db.query("update partner_private_visits set starts_at=now()+interval '6 hours',ends_at=now()+interval '7 hours' where partner_id=$1 and id=$2",[company,visit]);
  jobs=(await db.query<any>("select * from notification_jobs where kind='appointment_confirmation' and state='pending'")).rows;
  assert.equal(jobs.length,1);assert.ok(new Date(jobs[0].not_before).getTime()<=Date.now()+1000);
  const claimed=(await db.query<any>("select * from claim_notifications('appointment:')")).rows;
  assert.equal(claimed.length,1);assert.ok(claimed[0].first_delivery_attempt_at);
  const details=(await db.query<any>('select appointment_confirmation_delivery($1) value',[claimed[0].id])).rows[0].value;
  assert.equal(details.customer.email,'client@example.invalid');assert.equal(details.company,'Atelier Fictif');
  await db.query("update notification_jobs set state='sent',sent_at=now(),locked_until=null where id=$1",[claimed[0].id]);
  await db.query("update partner_private_visits set starts_at=now()+interval '96 hours',ends_at=now()+interval '97 hours' where partner_id=$1 and id=$2",[company,visit]);
  assert.equal((await db.query("select * from notification_jobs where kind='appointment_confirmation' and state='pending'")).rows.length,0);
  assert.equal((await db.query<any>('select payload from notification_jobs where id=$1',[claimed[0].id])).rows[0].payload.manualContactRequired,true);
  assert.equal((await db.query<any>('select appointment_confirmation_delivery($1) value',[claimed[0].id])).rows[0].value,null);
  await db.query('delete from partner_private_visits where partner_id=$1 and id=$2',[company,visit]);
  assert.equal((await db.query("select * from notification_jobs where kind='appointment_confirmation' and state='pending'")).rows.length,0);
 }finally{await db.close();}
});
test('technician decline preserves the company/client and history, clears the assignment, cancels the unsent client confirmation and is idempotent',async()=>{
 const db=await fixture();try{
  await db.query("insert into partner_private_visits(partner_id,id,client_id,title,starts_at,ends_at,technician_id) values($1,$2,$3,'Intervention Exemple',now()+interval '72 hours',now()+interval '73 hours',$4)",[company,visit,client,line]);
  const version=(await db.query<any>('select updated_at::text updated_at from partner_private_visits where id=$1',[visit])).rows[0].updated_at;
  const decline=(actor=tech)=>db.query('select decline_partner_technician_appointment($1,$2,$3,$4,$5,$6,$7)',[company,actor,'private',visit,version,'other','Indisponible']);
  await db.exec('set role anon');await assert.rejects(decline(),/permission denied/);
  await db.exec('reset role;set role service_role');await assert.rejects(decline(other),/FIELD_ACCESS_REQUIRED/);
  await decline();await decline();
  const row=(await db.query<any>('select * from partner_private_visits where partner_id=$1 and id=$2',[company,visit])).rows[0];
  assert.equal(row.starts_at,null);assert.equal(row.technician_id,null);assert.equal(row.client_id,client);
  assert.equal(row.unplanned_appointments.length,1);assert.equal(row.unplanned_appointments[0].declined,true);
  assert.match(appointmentUnplanLabel(row.unplanned_appointments[0]),/À réaffecter/);
  assert.equal((await db.query("select * from notification_jobs where kind='appointment_confirmation' and state='pending'")).rows.length,0);
  await db.query("update partner_private_visits set starts_at=now()+interval '80 hours',ends_at=now()+interval '81 hours',technician_id=$1,updated_at=clock_timestamp() where partner_id=$2 and id=$3",[line,company,visit]);
  await assert.rejects(decline(),/APPOINTMENT_CHANGED/);
 }finally{await db.close();}
});

test('appointment email uses the live recipient, a Paris time window and an idempotency key; obsolete slots never send',async()=>{
 const {processNotifications}=await import('../lib/notifications');const old=globalThis.fetch,env={...process.env};
 Object.assign(process.env,{NEXT_PUBLIC_SUPABASE_URL:'https://db.example.invalid',SUPABASE_SERVICE_ROLE_KEY:'fixture',RESEND_API_KEY:'fixture',EMAIL_PROVIDER:'resend'});
 let state='pending',obsolete=false;const messages:any[]=[];
 globalThis.fetch=async(input,init)=>{
  const url=new URL(String(input)),body=JSON.parse(String(init?.body||'{}'));
  if(url.pathname.endsWith('/rpc/claim_notifications'))return Response.json(state==='pending'?[{id:'job',kind:'appointment_confirmation',key:'appointment:fixture',first_delivery_attempt_at:new Date().toISOString(),payload:{}}]:[]);
  if(url.pathname.endsWith('/rpc/appointment_confirmation_delivery'))return Response.json(obsolete?null:{startsAt:'2030-12-10T09:00:00Z',endsAt:'2030-12-10T10:00:00Z',customer:{name:'Client Exemple',email:'client@example.invalid'},userId:null,company:'Atelier Fictif',phone:'0600000000'});
  if(url.origin==='https://api.resend.com'){messages.push({body,headers:init?.headers});return Response.json({id:'local-delivery'});}
  if(url.pathname==='/rest/v1/notification_jobs'){state=body.state||state;return new Response(null,{status:204});}
  throw new Error('Unexpected '+url.origin+url.pathname);
 };
 try{
  assert.equal((await processNotifications('appointment:')).sent,1);assert.equal(messages.length,1);
  assert.equal(messages[0].body.to,'client@example.invalid');assert.match(messages[0].body.html,/10:00/);assert.match(messages[0].body.html,/11:00/);
  assert.match(messages[0].body.html,/rien à valider/);assert.equal(new Headers(messages[0].headers).get('idempotency-key'),'appointment:fixture');
  await processNotifications('appointment:');assert.equal(messages.length,1);
  state='pending';obsolete=true;await processNotifications('appointment:');assert.equal(state,'cancelled');assert.equal(messages.length,1);
 }finally{globalThis.fetch=old;for(const k of Object.keys(process.env))if(!(k in env))delete process.env[k];Object.assign(process.env,env);}
});
test('the scheduled dispatcher rejects unauthenticated calls and drains only due appointment jobs',async()=>{
 const {POST}=await import('../app/api/cron/appointments/route');const old=globalThis.fetch,env={...process.env};let claims=0;
 Object.assign(process.env,{NEXT_PUBLIC_SUPABASE_URL:'https://db.example.invalid',SUPABASE_SERVICE_ROLE_KEY:'fixture',APPOINTMENT_CRON_SECRET:'local-cron-secret'});delete process.env.VAPID_PRIVATE_KEY;
 globalThis.fetch=async(input,init)=>{const url=new URL(String(input));assert.equal(url.pathname,'/rest/v1/rpc/claim_notifications');assert.equal(JSON.parse(String(init?.body)).p_key,'appointment:');claims++;return Response.json([]);};
 try{
  assert.equal((await POST(new Request('https://app.example.invalid/api/cron/appointments',{method:'POST'}))).status,401);assert.equal(claims,0);
  const signed=(seconds:number)=>{const timestamp=String(seconds);return{'x-sanispa-timestamp':timestamp,'x-sanispa-signature':createHmac('sha256','local-cron-secret').update('sanispa-appointments:'+timestamp).digest('hex')};};
  assert.equal((await POST(new Request('https://app.example.invalid/api/cron/appointments',{method:'POST',headers:{Authorization:'Bearer local-cron-secret'}}))).status,401);
  assert.equal((await POST(new Request('https://app.example.invalid/api/cron/appointments',{method:'POST',headers:signed(Math.floor(Date.now()/1000)-120)}))).status,401);assert.equal(claims,0);
  const tampered=signed(Math.floor(Date.now()/1000));tampered['x-sanispa-signature']='0'.repeat(64);
  assert.equal((await POST(new Request('https://app.example.invalid/api/cron/appointments',{method:'POST',headers:tampered}))).status,401);assert.equal(claims,0);
  assert.equal((await POST(new Request('https://app.example.invalid/api/cron/appointments',{method:'POST',headers:signed(Math.floor(Date.now()/1000))}))).status,200);assert.equal(claims,1);
 }finally{globalThis.fetch=old;for(const k of Object.keys(process.env))if(!(k in env))delete process.env[k];Object.assign(process.env,env);}
});

test('a declined SANISPA appointment keeps the dossier in the company and cannot cancel a later reassignment',async()=>{
 const db=await fixture();const dossier='83000000-0000-4000-8000-000000000008';try{
  const customer=(await db.query<any>("insert into customers(name,phone,email,address,spa_brand,spa_year,installation_type,power_supply) values('Client Exemple','0600000000','client@example.invalid','Ville de test','Exemple','2024','exterieur','230V') returning id")).rows[0].id;
  await db.query("insert into diagnostics(id,customer_id,problem_type,choice,status,assigned_partner_id) values($1,$2,'pompe','intervention','ASSIGNED',$3)",[dossier,customer,company]);
  await db.query("insert into partner_appointments(diagnostic_id,partner_id,starts_at,ends_at,technician_id) values($1,$2,now()+interval '72 hours',now()+interval '73 hours',$3)",[dossier,company,line]);
  const version=(await db.query<any>('select updated_at::text version from partner_appointments where diagnostic_id=$1',[dossier])).rows[0].version;
  const decline=()=>db.query('select decline_partner_technician_appointment($1,$2,$3,$4,$5,$6,$7)',[company,tech,'sanispa',dossier,version,'other','']);
  await db.exec('set role service_role');await decline();await decline();
  assert.equal((await db.query('select * from partner_appointments where diagnostic_id=$1',[dossier])).rows.length,0);
  assert.equal((await db.query<any>('select assigned_partner_id from diagnostics where id=$1',[dossier])).rows[0].assigned_partner_id,company);
  const history=(await db.query<any>("select metadata from diagnostic_activity where diagnostic_id=$1 and event_type='appointment_cancelled'",[dossier])).rows;
  assert.equal(history.length,1);assert.equal(history[0].metadata.declined,true);
  await db.query("insert into partner_appointments(diagnostic_id,partner_id,starts_at,ends_at,technician_id,updated_at) values($1,$2,now()+interval '80 hours',now()+interval '81 hours',$3,clock_timestamp())",[dossier,company,line]);
  await assert.rejects(decline(),/APPOINTMENT_CHANGED/);
  assert.equal((await db.query('select * from partner_appointments where diagnostic_id=$1',[dossier])).rows.length,1);
 }finally{await db.close();}
});
