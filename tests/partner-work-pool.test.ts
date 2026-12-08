import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID as uuid} from 'node:crypto';
import {fullDatabase} from './helpers/full-database';

test('team pool exclusively reserves both sources, enforces live company/line, books without changing the client and releases with history',async()=>{
 const db=await fullDatabase();const [company,foreign,owner,a,b,lineA,lineB,client,customer]=Array.from({length:9},uuid);
 try{
 await db.query('insert into auth.users(id) values($1),($2),($3)',[owner,a,b]);
 await db.query("insert into partners(id,company_name,email) values($1,'Atelier test','company@example.invalid'),($2,'Autre','other@example.invalid')",[company,foreign]);
 await db.query("insert into partner_planning_technicians(partner_id,id,name) values($1,$2,'A'),($1,$3,'B')",[company,lineA,lineB]);
 await db.query("insert into partner_users(partner_id,user_id,role,technician_id) values($1,$2,'owner',null),($1,$3,'technician',$4),($1,$5,'technician',$6)",[company,owner,a,lineA,b,lineB]);
 await db.query("insert into partner_private_clients(partner_id,id,name,street,postal_code,city) values($1,$2,'Client exemple','1 rue fictive','67000','Ville test')",[company,client]);
 await db.query("insert into customers(id,name,phone,email,address,spa_brand,spa_year,installation_type,power_supply) values($1,'Client exemple','0600000000','client@example.invalid','1 rue fictive - 67000 - Ville test','Test','2024','exterieur','230V')",[customer]);
 const pool=async(actor=a,partner=company)=>(await db.query<{pool:any}>('select get_partner_work_pool($1,$2) pool',[partner,actor])).rows[0].pool;
 const change=(source:string,id:string,action:string,actor=a,line:string|null=null,version:string|null=null,reason:string|null=null)=>db.query('select change_partner_work_claim($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',[company,actor,source,id,action,line,'2030-01-07T10:00:00Z','2030-01-07T11:00:00Z',version,reason]);
 for(const source of ['private','sanispa']){
 const id=uuid();await db.exec('reset role');
 if(source==='private')await db.query("insert into partner_private_visits(partner_id,id,client_id,title) values($1,$2,$3,'Installation fictive')",[company,id,client]);
 else await db.query("insert into diagnostics(id,customer_id,problem_type,status,assigned_partner_id) values($1,$2,'fuite','ASSIGNED',$3)",[id,customer,company]);
 await db.exec('set role authenticated');await assert.rejects(pool(),/permission denied/);
 await db.exec('reset role;set role service_role');await assert.rejects(pool(a,foreign),/FIELD_ACCESS_REQUIRED/);
 assert.ok((await pool()).available.some((item:any)=>item.id===id));
 await assert.rejects(change(source,id,'claim',a,lineB),/FIELD_ASSIGNMENT_REQUIRED/);
 const attempts=await Promise.allSettled([change(source,id,'claim'),change(source,id,'claim',b)]);
 assert.equal(attempts.filter(result=>result.status==='fulfilled').length,1);assert.match(String((attempts.find(result=>result.status==='rejected') as PromiseRejectedResult).reason),/POOL_ITEM_TAKEN/);
 await change(source,id,'claim');assert.equal((await pool()).mine.filter((item:any)=>item.id===id).length,1);
 assert.equal((await pool(b)).available.some((item:any)=>item.id===id),false);assert.equal((await pool(b)).mine.some((item:any)=>item.id===id),false);
 assert.ok((await pool(owner)).mine.some((item:any)=>item.id===id&&item.technician_id===lineA));
 await assert.rejects(change(source,id,'release',a,null,null,''),/INVALID_UNPLAN_REASON/);
 await assert.rejects(change(source,id,'release',b,null,null,'Déplacement impossible'),/POOL_ITEM_TAKEN/);
 await change(source,id,'release',a,null,null,'Matériel indisponible');await change(source,id,'release',a,null,null,'Matériel indisponible');assert.ok((await pool(b)).available.some((item:any)=>item.id===id));
 await change(source,id,'claim',b);const item=(await pool(b)).mine.find((item:any)=>item.id===id);
 if(source==='private')await assert.rejects(change(source,id,'book',b,null,'2020-01-01'),/APPOINTMENT_CHANGED/);
 // Separate lines avoid cross-source slot conflict for the second booking.
 if(source==='sanispa'){await change(source,id,'release',b,null,null,'Réaffectation');await change(source,id,'claim');}
 const actor=source==='private'?b:a;const booked=(await pool(actor)).mine.find((item:any)=>item.id===id);
 await change(source,id,'book',actor,null,booked.version);await change(source,id,'book',actor,null,booked.version);
 assert.equal((await pool(owner)).available.some((item:any)=>item.id===id),false);assert.equal((await pool(owner)).mine.some((item:any)=>item.id===id),false);
 }
 assert.equal((await db.query<{count:number}>('select count(*)::int count from partner_private_clients where partner_id=$1',[company])).rows[0].count,1);
 assert.ok((await db.query("select * from partner_work_claim_events where event='released' and reason='Matériel indisponible'")).rows.length===2);
 const pending=uuid();await db.query("insert into partner_private_visits(partner_id,id,client_id,title) values($1,$2,$3,'En attente')",[company,pending,client]);await change('private',pending,'claim');
 await db.query('update partner_planning_technicians set active=false where partner_id=$1 and id=$2',[company,lineA]);assert.ok((await pool(b)).available.some((item:any)=>item.id===pending));await assert.rejects(pool(),/TECHNICIAN_ACCOUNT_REQUIRED/);
 // Only the revision counter can be observed through Realtime, scoped by live membership.
 await db.exec('reset role');await db.exec(`create or replace function auth.uid() returns uuid language sql as $$select nullif(current_setting('test.user',true),'')::uuid$$;`);
 await db.query("select set_config('test.user',$1,false)",[b]);await db.exec('set role authenticated');assert.deepEqual((await db.query('select partner_id from partner_pool_revisions')).rows.map((row:any)=>row.partner_id),[company]);
 await db.exec('reset role');await db.query('update partner_users set active=false where user_id=$1',[b]);await db.exec('set role authenticated');assert.equal((await db.query('select * from partner_pool_revisions')).rows.length,0);
 }finally{await db.close();}
});

test('terrain creation retries safely, reuses matching accessible clients and rejects forged line, foreign contact and occupied slots',async()=>{
 const db=await fullDatabase();const [company,other,owner,a,b,line,lineB,client,foreignClient]=Array.from({length:9},uuid);
 try{
 await db.query('insert into auth.users(id) values($1),($2),($3)',[owner,a,b]);await db.query("insert into partners(id,company_name,email) values($1,'Test','owner@example.invalid'),($2,'Autre','other@example.invalid')",[company,other]);await db.query("insert into partner_planning_technicians(partner_id,id,name) values($1,$2,'A'),($1,$3,'B')",[company,line,lineB]);await db.query("insert into partner_users(partner_id,user_id,role,technician_id) values($1,$2,'owner',null),($1,$3,'technician',$4),($1,$5,'technician',$6)",[company,owner,a,line,b,lineB]);
 await db.query("insert into partner_private_clients(partner_id,id,name,street,postal_code,city) values($1,$2,'Autre client','2 rue test','67000','Ville')",[other,foreignClient]);await db.exec('set role service_role');
 const contact={id:client,name:'Client fictif',phone:'',email:'',street:'1 rue test',postal_code:'67000',city:'Ville'};
 const visit={id:uuid(),title:'Installation au titre SAV',description:'Essai',service_category:'installation',technician_id:line,starts_at:'2030-01-07T10:00:00Z',ends_at:'2030-01-07T11:00:00Z'};
 const create=(v=visit,actor=a,c:any=contact,existing:string|null=null)=>db.query<{id:string}>('select create_partner_terrain_visit($1,$2,$3,$4,$5) id',[company,actor,JSON.stringify(v),existing,c?JSON.stringify(c):null]);
 await assert.rejects(create({...visit,technician_id:lineB}),/FIELD_ASSIGNMENT_REQUIRED/);await assert.rejects(create(visit,a,null,foreignClient),/CLIENT_NOT_FOUND/);
 assert.equal((await create()).rows[0].id,visit.id);assert.equal((await create()).rows[0].id,visit.id);
 const next={...visit,id:uuid(),starts_at:'2030-01-07T12:00:00Z',ends_at:'2030-01-07T13:00:00Z'};await create(next,a,{...contact,id:uuid()});assert.equal((await db.query<{n:number}>('select count(*)::int n from partner_private_clients where partner_id=$1',[company])).rows[0].n,1);
 await assert.rejects(create({...next,id:uuid(),technician_id:lineB},b,{...contact,id:uuid()}),/CLIENT_ALREADY_EXISTS/);
 await assert.rejects(create({...visit,id:uuid()},a,null,client),/TECHNICIAN_SLOT_OCCUPIED/);
 assert.equal((await db.query<{service_category:string}>('select service_category from partner_private_visits where id=$1',[visit.id])).rows[0].service_category,'installation');
 await db.query('update partner_users set active=false where user_id=$1',[a]);await assert.rejects(create({...next,id:uuid()}),/FIELD_ACCESS_REQUIRED/);
 }finally{await db.close();}
});
