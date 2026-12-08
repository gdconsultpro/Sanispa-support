import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fullDatabase } from './helpers/full-database';
import { partnerRegistrationSchema } from '../lib/partner-registration';
const owner='81000000-0000-4000-8000-000000000001',tech='81000000-0000-4000-8000-000000000002',other='81000000-0000-4000-8000-000000000003',admin='81000000-0000-4000-8000-000000000004';
const invitation='81000000-0000-4000-8000-000000000010',second='81000000-0000-4000-8000-000000000011';
const profile={mode:'create',companyName:'Atelier Fictif',contactName:'Responsable Exemple',phone:'0600000000',siret:'00000000000000',address:'1 voie fictive',postalCode:'67000',city:'Ville de test',departments:['67'],technicianCount:3};

test('registration creates one manager and the requested planning slots atomically, without creating technician identities',async()=>{
 const db=await fullDatabase();try{
  assert.equal(partnerRegistrationSchema.parse(profile).technicianCount,3);
  for(const count of [-1,51,1.5])assert.equal(partnerRegistrationSchema.safeParse({...profile,technicianCount:count}).success,false);
  await db.query('insert into auth.users(id,email,email_confirmed_at) values($1,\'owner@example.invalid\',now())',[owner]);
  await db.exec('set role service_role');
  const register=()=>db.query<any>('select register_partner_self($1,$2,$3) id',[owner,'owner@example.invalid',profile]);
  const company=(await register()).rows[0].id;
  assert.equal((await register()).rows[0].id,company);
  const rows=(await db.query<any>('select id,name from partner_planning_technicians where partner_id=$1',[company])).rows;
  assert.equal(rows.length,3);assert.equal(new Set(rows.map(r=>r.id)).size,3);
  await db.exec('reset role');
  assert.equal((await db.query<any>('select count(*)::int n from auth.users')).rows[0].n,1);
  assert.deepEqual((await db.query<any>('select role,active from partner_users')).rows,[{role:'owner',active:true}]);
  assert.equal((await db.query<any>('select count(*)::int n from lead_purchases')).rows[0].n,0);
 }finally{await db.close();}
});

test('only the company manager invites; acceptance requires the exact verified email and proof, and cannot steal a line or an existing role',async()=>{
 const db=await fullDatabase(),hash='a'.repeat(64),wrong='b'.repeat(64);try{
  await db.query("insert into auth.users(id,email,email_confirmed_at) values($1,'owner@example.invalid',now()),($2,'tech@example.invalid',now()),($3,'other@example.invalid',now()),($4,'admin@example.invalid',now())",[owner,tech,other,admin]);
  await db.query('insert into admin_users(user_id) values($1)',[admin]);
  const company=(await db.query<any>('select register_partner_self($1,$2,$3) id',[owner,'owner@example.invalid',profile])).rows[0].id;
  await db.query("update partners set verification_status='verified' where id=$1",[company]);
  const lines=(await db.query<any>('select id from partner_planning_technicians where partner_id=$1 order by id',[company])).rows;
  const prepare=(id=invitation,line=lines[0].id,actor=owner,email='tech@example.invalid')=>db.query('select prepare_partner_team_invitation($1,$2,$3,$4,$5,$6,$7)',[id,company,actor,line,'Technicien Exemple',email,hash]);
  const accept=(user=tech,email='tech@example.invalid',proof=hash,id=invitation)=>db.query<any>('select accept_partner_team_invitation($1,$2,$3,$4) accepted',[id,proof,user,email]);
  await db.exec('set role anon');await assert.rejects(prepare(),/permission denied/);
  await db.exec('reset role;set role service_role');
  await assert.rejects(prepare(invitation,lines[0].id,other),/FIELD_ACCESS_REQUIRED/);
  await prepare();
  await assert.rejects(accept(other,'other@example.invalid'),/INVITATION_INVALID/);
  await assert.rejects(accept(tech,'tech@example.invalid',wrong),/INVITATION_INVALID/);
  assert.equal((await accept()).rows[0].accepted,true);assert.equal((await accept()).rows[0].accepted,true);
  assert.deepEqual((await db.query<any>('select role,active,technician_id from partner_users where user_id=$1',[tech])).rows[0],{role:'technician',active:true,technician_id:lines[0].id});
  await assert.rejects(prepare(second,lines[1].id,tech),/PARTNER_OWNER_REQUIRED/);
  await assert.rejects(prepare(second,lines[0].id),/TECHNICIAN_LINE_LINKED/);
  await prepare(second,lines[1].id,owner,'admin@example.invalid');
  await assert.rejects(accept(admin,'admin@example.invalid',hash,second),/ACCOUNT_LINKED_ELSEWHERE/);
  await db.query('select manage_partner_team_invitation($1,$2,$3,$4)',[company,owner,second,'cancel']);
  await assert.rejects(accept(admin,'admin@example.invalid',hash,second),/INVITATION_INVALID/);
  await prepare('81000000-0000-4000-8000-000000000012',lines[1].id,owner,'other@example.invalid');
  await db.exec('reset role');
  await db.query("update private.partner_team_invitations set expires_at=now()-interval '1 minute' where accepted_at is null");
  await db.exec('set role service_role');
  await assert.rejects(accept(other,'other@example.invalid',hash,'81000000-0000-4000-8000-000000000012'),/INVITATION_INVALID/);
  await db.exec('reset role');
  await db.query('update partners set active=false where id=$1',[company]);
  await db.exec('set role service_role');await assert.rejects(accept(),/PARTNER_REQUIRED/);
 }finally{await db.close();}
});

test('manager invitations send the one-time token only by email and never return it to the manager; technicians cannot invite',async()=>{
 const {POST}=await import('../app/api/partner/planning/team/invitations/route');
 const old=globalThis.fetch,env={...process.env};
 const app='https://app.example.invalid',db='https://db.example.invalid';
 Object.assign(process.env,{NEXT_PUBLIC_APP_URL:app,NEXT_PUBLIC_SUPABASE_URL:db,SUPABASE_SERVICE_ROLE_KEY:'fixture',RESEND_API_KEY:'fixture',EMAIL_PROVIDER:'resend'});
 const jwt='e30.'+Buffer.from(JSON.stringify({sub:owner,session_id:other,role:'authenticated',aal:'aal1',exp:Math.floor(Date.now()/1000)+600})).toString('base64url')+'.fixture';
 let role='owner',prepared:any=null,sent:any=null;
 globalThis.fetch=async(input,init)=>{
  const url=new URL(String(input)),body=JSON.parse(String(init?.body||'{}'));
  if(url.pathname==='/auth/v1/user')return Response.json({id:owner,email:'owner@example.invalid',email_confirmed_at:'2026-01-01'});
  if(url.pathname.endsWith('/rpc/private_session_status'))return Response.json({account_space:'partner',active:true,is_admin:false});
  if(url.pathname==='/rest/v1/partner_users')return Response.json([{role,active:true,partners:{id:invitation,company_name:'Atelier Fictif',email:'owner@example.invalid',active:true,verification_status:'verified'}}]);
  if(url.pathname.endsWith('/rpc/consume_request_limit'))return Response.json(true);
  if(url.pathname.endsWith('/rpc/prepare_partner_team_invitation')){prepared=body;return Response.json(null);}
  if(url.pathname.endsWith('/admin/generate_link'))return Response.json({id:tech,email:'tech@example.invalid',hashed_token:'t'.repeat(64),action_link:'https://unused.invalid',verification_type:'magiclink'});
  if(url.origin==='https://api.resend.com'){sent=body;return Response.json({id:'local-delivery'});}
  if(url.pathname.endsWith('/rpc/manage_partner_team_invitation'))return Response.json(null);
  throw new Error('Unexpected '+url.pathname);
 };
 const call=(origin=app)=>POST(new Request(app+'/api/partner/planning/team/invitations',{method:'POST',headers:{Authorization:'Bearer '+jwt,Origin:origin},body:JSON.stringify({name:'Technicien Exemple',email:'tech@example.invalid',technician_id:second})}));
 try{
  role='technician';assert.equal((await call()).status,403);assert.equal(prepared,null);
  role='owner';assert.equal((await call('https://elsewhere.invalid')).status,403);assert.equal(prepared,null);
  const response=await call();assert.equal(response.status,200);assert.deepEqual(await response.json(),{sent:true});
  assert.equal((prepared as any).p_actor,owner);assert.equal((prepared as any).p_email,'tech@example.invalid');assert.equal((prepared as any).p_hash.length,64);
  assert.equal(sent.to,'tech@example.invalid');assert.match(sent.html,/next=equipe/);assert.match(sent.html,/token_hash/);
 }finally{globalThis.fetch=old;for(const k of Object.keys(process.env))if(!(k in env))delete process.env[k];Object.assign(process.env,env);}
});
