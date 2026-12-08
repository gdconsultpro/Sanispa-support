import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { partnerCalendarRange } from '../lib/partner-day';
import { fullDatabase } from './helpers/full-database';

test('technician calendar is Monday to Sunday in Paris, including DST and year changes',()=>{
 const spring=partnerCalendarRange('2027-03-28','week');
 assert.equal(spring.day,'2027-03-22');assert.equal(spring.days.at(-1),'2027-03-28');
 assert.equal(Date.parse(spring.to)-Date.parse(spring.from),167*3600000);
 const autumn=partnerCalendarRange('2027-10-31','week');assert.equal(Date.parse(autumn.to)-Date.parse(autumn.from),169*3600000);
 assert.deepEqual(partnerCalendarRange('2027-01-01','week').days,['2026-12-28','2026-12-29','2026-12-30','2026-12-31','2027-01-01','2027-01-02','2027-01-03']);
});

test('personal absences derive the live technician line, are retryable, and block SAV and installation bookings',async()=>{
 const db=await fullDatabase();const [company,tech,owner,colleague,line,otherLine,absence,client,visit,customer,dossier]=Array.from({length:11},()=>randomUUID());
 try{
  await db.query('insert into auth.users(id) values($1),($2),($3)',[tech,owner,colleague]);
  await db.query("insert into partners(id,company_name,email) values($1,'Atelier Fictif','owner@example.invalid')",[company]);
  await db.query("insert into partner_planning_technicians(partner_id,id,name) values($1,$2,'A'),($1,$3,'B')",[company,line,otherLine]);
  await db.query("insert into partner_users(partner_id,user_id,role,technician_id) values($1,$2,'technician',$3),($1,$4,'owner',null),($1,$5,'technician',$6)",[company,tech,line,owner,colleague,otherLine]);
  await db.query("insert into partner_private_clients(partner_id,id,name,street,postal_code,city) values($1,$2,'Client Exemple','1 voie fictive','67000','Ville de test')",[company,client]);
  await db.query("insert into customers(id,name,phone,email,address,spa_brand,spa_year,installation_type,power_supply) values($1,'Client Exemple','0600000000','client@example.invalid','Ville de test','Test','2024','exterieur','230V')",[customer]);
  await db.query("insert into diagnostics(id,customer_id,problem_type,status,assigned_partner_id) values($1,$2,'installation','ASSIGNED',$3)",[dossier,customer,company]);
  const save=(actor=tech,remove=false)=>db.query('select set_partner_personal_absence($1,$2,$3,$4,$5,$6,$7)',[company,actor,absence,'2030-01-07T08:00:00Z','2030-01-07T18:00:00Z','Indisponible',remove]);
  await db.exec('set role authenticated');await assert.rejects(save(),/permission denied/);
  await db.exec('reset role;set role service_role');await assert.rejects(save(owner),/TECHNICIAN_ACCOUNT_REQUIRED/);
  await save();await save();assert.equal((await db.query('select * from partner_technician_absences')).rows.length,1);
  await save(colleague,true);assert.equal((await db.query('select * from partner_technician_absences')).rows.length,1);
  await assert.rejects(db.query("insert into partner_private_visits(partner_id,id,client_id,title,starts_at,ends_at,technician_id) values($1,$2,$3,'SAV','2030-01-07T09:00:00Z','2030-01-07T10:00:00Z',$4)",[company,visit,client,line]),/TECHNICIAN_ABSENT/);
  await assert.rejects(db.query("insert into partner_appointments(partner_id,diagnostic_id,starts_at,ends_at,technician_id) values($1,$2,'2030-01-07T10:00:00Z','2030-01-07T11:00:00Z',$3)",[company,dossier,line]),/TECHNICIAN_ABSENT/);
  await save(tech,true);
  await db.query("insert into partner_private_visits(partner_id,id,client_id,title,starts_at,ends_at,technician_id) values($1,$2,$3,'SAV','2030-01-07T09:00:00Z','2030-01-07T10:00:00Z',$4)",[company,visit,client,line]);
  await assert.rejects(save(),/ABSENCE_OVERLAPS_APPOINTMENT/);
  assert.equal((await db.query('select * from partner_private_visits where id=$1',[visit])).rows.length,1);
  await db.query('update partner_users set active=false where user_id=$1',[tech]);await assert.rejects(save(),/FIELD_ACCESS_REQUIRED/);
 }finally{await db.close();}
});

test('weekly API scopes both sources and absences to the live technician and Paris week, ignoring forged line ids',async()=>{
 const {GET}=await import('../app/api/partner/day/route');const {POST}=await import('../app/api/partner/day/absences/route');
 const env={...process.env},old=globalThis.fetch;Object.assign(process.env,{NEXT_PUBLIC_SUPABASE_URL:'https://db.example.invalid',SUPABASE_SERVICE_ROLE_KEY:'fixture',NEXT_PUBLIC_APP_URL:'https://app.example.invalid'});
 const [user,session,company,line,id]=Array.from({length:5},()=>randomUUID());
 const token='e30.'+Buffer.from(JSON.stringify({sub:user,session_id:session,role:'authenticated',aal:'aal1',exp:Math.floor(Date.now()/1000)+600})).toString('base64url')+'.fixture';
 const queried:URL[]=[];let mutation:any=null;let role="technician";
 globalThis.fetch=async(input,init)=>{
  const url=new URL(String(input)),body=JSON.parse(String(init?.body||'{}'));
  if(url.pathname==='/auth/v1/user')return Response.json({id:user,email:'tech@example.invalid',email_confirmed_at:new Date().toISOString(),app_metadata:{}});
  if(url.pathname.endsWith('/rpc/private_session_status'))return Response.json({account_space:'partner',active:true,is_admin:false});
  if(url.pathname==='/rest/v1/partner_users')return Response.json([{active:true,role,technician_id:role==='owner'?null:line,partners:{id:company,company_name:'Atelier Fictif',email:'owner@example.invalid',active:true,verification_status:'verified'}}]);
  if(url.pathname.endsWith('/rpc/consume_request_limit'))return Response.json(true);
  if(url.pathname.endsWith('/rpc/set_partner_personal_absence')){mutation=body;return Response.json(null);}
  queried.push(url);return Response.json([]);
 };
 try{
  const auth={Authorization:'Bearer '+token};const response=await GET(new Request('https://app.example.invalid/api/partner/day?view=week&day=2027-03-28&technician=forged',{headers:auth}));
  assert.equal(response.status,200);const data=await response.json();assert.equal(data.days.length,7);assert.equal(data.scope,'personal');
  assert.equal(queried.length,3);for(const q of queried){assert.equal(q.searchParams.get('partner_id'),'eq.'+company);assert.equal(q.searchParams.get('technician_id'),'eq.'+line);assert.equal(q.searchParams.get('starts_at'),'lt.2027-03-28T22:00:00.000Z');assert.equal(q.searchParams.get('ends_at'),'gt.2027-03-21T23:00:00.000Z');}
  assert.equal((await GET(new Request('https://app.example.invalid/api/partner/day?view=week&day=2027-02-31',{headers:auth}))).status,400);
  const payload={action:'save',id,starts_at:'2030-01-07T08:00:00Z',ends_at:'2030-01-07T18:00:00Z',label:'Indisponible'};
  const call=(fields:object,origin='https://app.example.invalid')=>POST(new Request('https://app.example.invalid/api/partner/day/absences',{method:'POST',headers:{...auth,Origin:origin},body:JSON.stringify(fields)}));
  assert.equal((await call({...payload,technician_id:randomUUID()})).status,400);assert.equal(mutation,null);
  assert.equal((await call(payload,'https://foreign.example.invalid')).status,403);assert.equal(mutation,null);
  assert.equal((await call(payload)).status,200);assert.equal((mutation as any).p_actor,user);assert.equal((mutation as any).p_partner,company);assert.equal('p_technician' in (mutation as any),false);
  role="owner";
  for(const view of ["upcoming","history"]){
    queried.length=0;
    const response=await GET(new Request("https://app.example.invalid/api/partner/day?view="+view,{headers:auth}));
    assert.equal(response.status,200);assert.equal((await response.json()).scope,"team");
    const jobs=queried.filter(url=>["/rest/v1/partner_private_visits","/rest/v1/partner_appointments"].includes(url.pathname));
    assert.equal(jobs.length,2);
    for(const url of jobs){assert.equal(url.searchParams.get("partner_id"),"eq."+company);assert.equal(url.searchParams.has("technician_id"),false);}
  }
 }finally{globalThis.fetch=old;for(const k of Object.keys(process.env))if(!(k in env))delete process.env[k];Object.assign(process.env,env);}
});
