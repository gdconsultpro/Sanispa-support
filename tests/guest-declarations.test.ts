import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGuestProof,guestCookieName,guestProofHash,readGuestProof } from '../lib/guest-declaration-token';
import { validateGuestDeclaration } from '../lib/guest-declaration';
import { emptyDraft } from '../lib/storage';
import { fullDatabase } from './helpers/full-database';
const id='61000000-0000-4000-8000-000000000001';
const owner='61000000-0000-4000-8000-000000000002';
const other='61000000-0000-4000-8000-000000000003';
const input={...emptyDraft,name:'Client Exemple',phone:'0600000000',postalCode:'67000',city:'Ville de test',installationType:'exterieur',problemType:'pompe',choice:'callback',
  answers:{pump_symptoms:['Je ne sais pas'],pump_jets_affected:'Je ne sais pas',problem_duration:'Je ne sais pas'}};

test('a visitor can request a callback without email or account; invalid contact and project categories are refused',()=>{
  const draft=validateGuestDeclaration(input);
  assert.equal(draft.email,'');assert.equal(draft.choice,'callback');
  for(const field of ['name','phone','postalCode','city']) assert.throws(()=>validateGuestDeclaration({...input,[field]:''}));
  assert.throws(()=>validateGuestDeclaration({...input,email:'invalid'}));
  assert.throws(()=>validateGuestDeclaration({...input,problemType:'installation'}));
  assert.throws(()=>validateGuestDeclaration({...input,choice:'remote'}));
});

test('visitor proof cannot be forged, transplanted to another id or reused after expiry',()=>{
  const previous=process.env.SUPABASE_SERVICE_ROLE_KEY;process.env.SUPABASE_SERVICE_ROLE_KEY='local-proof-test-only';
  try {
    const issued=createGuestProof(id,1000);
    const headers=new Headers({cookie:guestCookieName+'='+issued.cookie});
    assert.equal(readGuestProof(headers,2000)?.id,id);
    assert.equal(guestProofHash(issued.proof).length,64);
    assert.equal(readGuestProof(new Headers(),2000),null);
    const [body,signature]=issued.cookie.split('.');
    const forged=Buffer.from(JSON.stringify({...issued.proof,id:other})).toString('base64url');
    assert.equal(readGuestProof(new Headers({cookie:guestCookieName+'='+forged+'.'+signature}),2000),null);
    assert.equal(readGuestProof(new Headers({cookie:guestCookieName+'='+body+'.'+signature.slice(0,-1)+'x'}),2000),null);
    assert.equal(readGuestProof(headers,issued.proof.expires+1),null);
  } finally {if(previous===undefined)delete process.env.SUPABASE_SERVICE_ROLE_KEY;else process.env.SUPABASE_SERVICE_ROLE_KEY=previous;}
});

test('guest submission is atomic and idempotent, creates no Auth account, keeps media private and requires verified ownership before claiming',async()=>{
  const db=await fullDatabase();const hash='a'.repeat(64),wrong='b'.repeat(64);
  const payload={...input,email:'client@example.invalid'};
  const submit=(receipt=hash,p=payload)=>db.query<{receipt:{diagnosticId:string;reference:string;choice:string}}>(
    'select submit_guest_declaration($1,$2,$3,$4,$5,$6,$7) as receipt',
    [id,receipt,p,'67',[{question_key:'observation',question_label:'Observation',answer:'Exemple'}],
      [{photo_type:'visible_problem',storage_path:id+'/private-fixture.jpg',public_url:'https://must-not-be-saved.invalid'}],
      [{key:id+':admin',kind:'admin',payload:{diagnosticId:id}},{key:id+':partner',kind:'partner',payload:{diagnosticId:id}}]]);
  try {
    await db.exec('set role anon');await assert.rejects(submit(),/permission denied/);
    await db.exec('reset role;set role service_role');
    const first=(await submit()).rows[0].receipt;
    assert.equal(first.choice,'callback');assert.ok(first.reference);assert.equal(first.diagnosticId,id);
    assert.deepEqual((await submit(hash,{...payload,name:'Changed retry'})).rows[0].receipt,first);
    await assert.rejects(submit(wrong),/GUEST_ACCESS_DENIED/);
    assert.equal((await db.query<any>('select guest_declaration_receipt($1,$2) as receipt',[id,wrong])).rows[0].receipt,null);
    await db.exec('reset role');
    assert.equal((await db.query<{n:number}>('select count(*)::int as n from auth.users')).rows[0].n,0);
    assert.equal((await db.query<{n:number}>('select count(*)::int as n from public.customers')).rows[0].n,1);
    const dossier=(await db.query<any>('select user_id,matched_partner_ids,assigned_partner_id,partner_released_at from public.diagnostics where id=$1',[id])).rows[0];
    assert.equal(dossier.user_id,null);assert.deepEqual(dossier.matched_partner_ids,[]);assert.equal(dossier.assigned_partner_id,null);assert.equal(dossier.partner_released_at,null);
    assert.equal((await db.query<any>('select public_url from public.diagnostic_photos')).rows[0].public_url,null);
    assert.deepEqual((await db.query<any>('select kind from public.notification_jobs')).rows.map(r=>r.kind),['admin']);
    await db.query<any>("insert into auth.users(id,email,email_confirmed_at) values($1,'client@example.invalid',now()),($2,'other@example.invalid',now())",[owner,other]);
    const claim=(user:string,email:string)=>db.query<any>('select claim_guest_declaration($1,$2,$3,$4) as claimed',[id,hash,user,email]);
    await db.exec('set role service_role');
    assert.equal((await claim(other,'other@example.invalid')).rows[0].claimed,false);
    assert.equal((await claim(owner,'client@example.invalid')).rows[0].claimed,true);
    assert.equal((await claim(other,'client@example.invalid')).rows[0].claimed,false);
    await db.exec('reset role');
    assert.equal((await db.query<any>('select user_id from public.diagnostics where id=$1',[id])).rows[0].user_id,owner);
  } finally {await db.close();}
});
