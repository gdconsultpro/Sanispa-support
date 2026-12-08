import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fullDatabase } from './helpers/full-database';
import { pushEndpointSchema,pushSubscriptionSchema,pushPayload } from '../lib/technician-push';
const company='82000000-0000-4000-8000-000000000001',owner='82000000-0000-4000-8000-000000000002',tech='82000000-0000-4000-8000-000000000003',other='82000000-0000-4000-8000-000000000004';
const line='82000000-0000-4000-8000-000000000005',line2='82000000-0000-4000-8000-000000000006',session='82000000-0000-4000-8000-000000000007',client='82000000-0000-4000-8000-000000000008',visit='82000000-0000-4000-8000-000000000009';
const endpoint='https://fcm.googleapis.com/fcm/send/local-fixture-only';

test('push URLs and encryption keys reject arbitrary destinations; lock-screen messages contain no client data',()=>{
 for(const value of ['http://fcm.googleapis.com/test','https://127.0.0.1/push','https://fcm.googleapis.com.attacker.invalid/a','https://attacker.invalid','https://user@fcm.googleapis.com/test','https://fcm.googleapis.com:444/test'])assert.equal(pushEndpointSchema.safeParse(value).success,false);
 assert.equal(pushSubscriptionSchema.safeParse({endpoint,keys:{p256dh:'A'.repeat(87),auth:'B'.repeat(22)}}).success,true);
 assert.equal(pushSubscriptionSchema.safeParse({endpoint,keys:{p256dh:'short',auth:'short'}}).success,false);
 const payload=pushPayload({source:'sanispa',kind:'assigned',appointmentId:visit});
 assert.equal(payload.url,'/partenaire/interventions/'+visit);assert.equal(payload.body,'Une intervention vous a été affectée.');
 assert.equal(pushPayload({source:'private',kind:'cancelled',appointmentId:visit}).url,'/partenaire/ma-journee');
});

test('planning changes queue atomic technician-only alerts; stale, reassigned, revoked and inactive access cannot receive dossiers',async()=>{
 const db=await fullDatabase();try{
  await db.query('insert into auth.users(id,email,email_confirmed_at) values($1,\'owner@example.invalid\',now()),($2,\'tech@example.invalid\',now()),($3,\'other@example.invalid\',now())',[owner,tech,other]);
  await db.query('insert into auth.sessions(id,user_id,aal) values($1,$2,\'aal1\')',[session,tech]);
  await db.query("insert into partners(id,company_name,email,verification_status) values($1,'Atelier Fictif','owner@example.invalid','verified')",[company]);
  await db.query("insert into partner_planning_technicians(partner_id,id,name) values($1,$2,'Technicien Exemple'),($1,$3,'Autre technicien')",[company,line,line2]);
  await db.query("insert into partner_users(partner_id,user_id,role,active,technician_id) values($1,$2,'owner',true,null),($1,$3,'technician',true,$4),($1,$5,'technician',true,$6)",[company,owner,tech,line,other,line2]);
  await db.query("insert into partner_private_clients(partner_id,id,name,street,postal_code,city) values($1,$2,'Client Exemple','1 voie fictive','67000','Ville de test')",[company,client]);
  const subscribe=()=>db.query('select save_technician_push_subscription($1,$2,$3,$4,$5)',[tech,session,endpoint,'A'.repeat(87),'B'.repeat(22)]);
  await db.exec('set role anon');await assert.rejects(subscribe(),/permission denied/);
  await db.exec('reset role;set role service_role');await subscribe();
  await db.query("insert into partner_private_visits(partner_id,id,client_id,title,starts_at,ends_at,technician_id) values($1,$2,$3,'Intervention Exemple','2030-12-10T09:00:00Z','2030-12-10T10:00:00Z',$4)",[company,visit,client,line]);
  const jobs=async()=> (await db.query<any>('select claim_technician_push_jobs($1) jobs',[company])).rows[0].jobs;
  const first=(await jobs())[0];assert.equal(first.user_id,tech);assert.equal(first.kind,'assigned');assert.equal((await jobs()).length,0);
  const delivery=async(id=first.id)=>(await db.query<any>('select technician_push_delivery($1) delivery',[id])).rows[0].delivery;
  assert.equal((await delivery()).appointmentId,visit);assert.equal((await delivery()).subscriptions.length,1);
  await db.query("update partner_private_visits set starts_at='2030-12-10T11:00:00Z',ends_at='2030-12-10T12:00:00Z' where partner_id=$1 and id=$2",[company,visit]);
  assert.equal(await delivery(),null);const changed=(await jobs())[0];assert.equal(changed.kind,'updated');assert.ok(await delivery(changed.id));
  await db.exec('reset role');await db.query('delete from auth.sessions where id=$1',[session]);await db.exec('set role service_role');
  assert.equal(await delivery(changed.id),null);
  await db.exec('reset role');await db.query("insert into auth.sessions(id,user_id,aal) values($1,$2,'aal1')",[session,tech]);await db.exec('set role service_role');
  await db.query('update partner_private_visits set technician_id=$1 where partner_id=$2 and id=$3',[line2,company,visit]);
  assert.equal(await delivery(changed.id),null);
  const removed=(await jobs())[0];assert.equal(removed.kind,'cancelled');assert.equal((await delivery(removed.id)).kind,'cancelled');
  await db.query('update partners set active=false where id=$1',[company]);assert.equal(await delivery(removed.id),null);
  await db.exec('reset role;set role authenticated');await assert.rejects(db.query('select * from private.technician_push_subscriptions'),/permission denied/);
 }finally{await db.close();}
});

test('push sender checks live Auth, suppresses stale jobs and removes expired devices without external messages',async()=>{
 const {processTechnicianPush}=await import('../lib/technician-push');
 const old=globalThis.fetch,env={...process.env};
 Object.assign(process.env,{NEXT_PUBLIC_SUPABASE_URL:'https://db.example.invalid',SUPABASE_SERVICE_ROLE_KEY:'fixture',VAPID_PUBLIC_KEY:'fixture',VAPID_PRIVATE_KEY:'fixture'});
 const states:any[]=[],removed:any[]=[],sent:any[]=[];let banned=false,expired=false;
 globalThis.fetch=async(input,init)=>{
  const url=new URL(String(input)),body=JSON.parse(String(init?.body||'{}'));
  if(url.pathname.endsWith('/rpc/claim_technician_push_jobs'))return Response.json([{id:'job',user_id:tech}]);
  if(url.pathname.endsWith('/admin/users/'+tech))return Response.json({id:tech,email:'tech@example.invalid',email_confirmed_at:'2026-01-01',banned_until:banned?'2099-01-01':null});
  if(url.pathname.endsWith('/rpc/technician_push_delivery'))return Response.json({kind:'assigned',source:'private',appointmentId:visit,subscriptions:[{endpoint,keys:{p256dh:'A'.repeat(87),auth:'B'.repeat(22)}}]});
  if(url.pathname.endsWith('/rpc/finish_technician_push_job')){states.push(body.p_state);return Response.json(null);}
  if(url.pathname.endsWith('/rpc/remove_technician_push_subscription')){removed.push(body);return Response.json(null);}
  throw new Error('Unexpected request '+url.origin+url.pathname);
 };
 try{
  const transport=async(subscription:any,payload:any)=>{if(expired)throw {statusCode:410};sent.push({subscription,payload});return {statusCode:201,body:'',headers:{}};};
  await processTechnicianPush(company,transport);assert.deepEqual(states,['sent']);assert.equal(sent.length,1);
  expired=true;await processTechnicianPush(company,transport);assert.equal(states[1],'cancelled');assert.equal(removed[0].p_user,tech);
  banned=true;await processTechnicianPush(company,transport);assert.equal(states[2],'cancelled');assert.equal(sent.length,1);
 }finally{globalThis.fetch=old;for(const k of Object.keys(process.env))if(!(k in env))delete process.env[k];Object.assign(process.env,env);}
});

test('service worker shows an alert when the application is closed and opens only a same-origin professional page',async()=>{
 const {readFile}=await import('node:fs/promises'),{runInNewContext}=await import('node:vm');
 const handlers:Record<string,any>={},shown:any[]=[],opened:string[]=[],messages:any[]=[];
 const self={location:{origin:'https://app.example.invalid'},addEventListener:(type:string,handler:any)=>{handlers[type]=handler;},
  registration:{showNotification:async(...args:any[])=>{shown.push(args);}},skipWaiting:()=>{},
  clients:{claim:async()=>{},matchAll:async()=>[],openWindow:async(url:string)=>{opened.push(url);}}};
 runInNewContext(await readFile('public/sw.js','utf8'),{self,URL,Promise});
 let pending:Promise<unknown>=Promise.resolve();
 handlers.push({data:{json:()=>({body:'Une intervention vous a été affectée.',url:'/partenaire/interventions/'+visit})},waitUntil:(value:Promise<unknown>)=>{pending=value;}});
 await pending;assert.equal(shown[0][0],'SANISPA Support');assert.equal(shown[0][1].body,'Une intervention vous a été affectée.');
 handlers.notificationclick({notification:{close:()=>{},data:{url:'/partenaire/interventions/'+visit}},waitUntil:(value:Promise<unknown>)=>{pending=value;}});
 await pending;assert.equal(opened[0],'https://app.example.invalid/partenaire/interventions/'+visit);
 handlers.notificationclick({notification:{close:()=>{},data:{url:'https://attacker.invalid/'}},waitUntil:(value:Promise<unknown>)=>{pending=value;}});
 await pending;assert.equal(opened[1],'https://app.example.invalid/partenaire/ma-journee');
 assert.deepEqual(messages,[]);
});
