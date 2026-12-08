import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID as uuid} from 'node:crypto';
import {readFile,mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {fullDatabase} from './helpers/full-database';
import {reviewedFieldReport,type ReportReview} from '../lib/partner-report-review';
import {photoZip} from '../lib/photo-zip';
import {matchesPlannerMapFilters} from '../lib/partner-planner';

test('owner corrections are append-only, retryable and versioned, with original signatures and content preserved',async()=>{
 const db=await fullDatabase();const [company,foreign,owner,tech,line,client,visit,report]=Array.from({length:8},uuid);
 try{
 await db.query('insert into auth.users(id) values($1),($2)',[owner,tech]);await db.query("insert into partners(id,company_name,email) values($1,'Atelier test','owner@example.invalid'),($2,'Autre','other@example.invalid')",[company,foreign]);await db.query("insert into partner_planning_technicians(partner_id,id,name) values($1,$2,'A')",[company,line]);await db.query("insert into partner_users(partner_id,user_id,role,technician_id) values($1,$2,'owner',null),($1,$3,'technician',$4)",[company,owner,tech,line]);await db.query("insert into partner_private_clients(partner_id,id,name,street,postal_code,city) values($1,$2,'Client exemple','1 rue fictive','67000','Ville test')",[company,client]);await db.query("insert into partner_private_visits(partner_id,id,client_id,title,starts_at,ends_at,technician_id) values($1,$2,$3,'SAV',now()+interval '1 day',now()+interval '25 hours',$4)",[company,visit,client,line]);await db.exec('set role service_role');
 const session=(await db.query<{id:string}>("select start_partner_field_visit($1,$2,'private',$3) id",[company,tech,visit])).rows[0].id;
 await db.query("select submit_partner_field_report($1,$2,$3,$4,now(),'Constat initial détaillé pour essai','Travaux initiaux détaillés pour essai','Aucune suite à prévoir.')",[company,tech,session,report]);
 const original=(await db.query('select findings,actions,customer_signature from partner_field_sessions where id=$1',[session])).rows[0];
 const operation=uuid(),content={performed_at:new Date().toISOString(),findings:'Constat corrigé',actions:'Travaux corrigés',next_steps:'Contrôle ultérieur',details:null};
 const review=(actor=owner,expected=0,op=operation,partner=company)=>db.query('select review_partner_field_report($1,$2,\'private\',$3,$4,$5,$6,$7,$8,$9,$10)',[partner,actor,visit,report,op,expected,JSON.stringify(content),'Note interne sensible','internal','Précision du constat']);
 await assert.rejects(review(tech),/REPORT_REVIEW_OWNER_REQUIRED/);await assert.rejects(review(owner,0,uuid(),foreign),/REPORT_REVIEW_OWNER_REQUIRED/);
 await review();await review();assert.equal((await db.query('select * from partner_report_reviews')).rows.length,1);
 await assert.rejects(review(owner,0,uuid()),/REPORT_REVIEW_CHANGED/);await review(owner,1,uuid());
 assert.deepEqual((await db.query('select findings,actions,customer_signature from partner_field_sessions where id=$1',[session])).rows[0],original);
 await assert.rejects(db.query("update partner_report_reviews set comment='effacé'"),/permission denied/);await assert.rejects(db.query('delete from partner_report_reviews'),/permission denied/);
 await db.exec('set role authenticated');await assert.rejects(db.query('select * from partner_report_reviews'),/permission denied/);
 }finally{await db.close();}
});
test('customer exports include customer comments only and never reuse a signature after a correction',()=>{
 const report={id:uuid(),performed_at:new Date().toISOString(),submitted_at:new Date().toISOString(),findings:'Original',actions:'Original',next_steps:'Original',customerSigner:'Client'};
 const row={id:uuid(),actor_id:uuid(),actor_label:'Responsable',created_at:new Date().toISOString(),revision:1,content:{performed_at:report.performed_at,findings:'Corrigé',actions:'Corrigé',next_steps:'Contrôle',details:null},comment:'SECRET INTERNE',visibility:'internal',reason:'SECRET MOTIF'} as ReportReview;
 const output=reviewedFieldReport(report,[row,{...row,revision:2,content:null,comment:'Conseil destiné au client',visibility:'customer'}]);
 assert.equal(output.findings,'Corrigé');assert.equal(output.customerSigner,null);assert.ok(output.correctionNote);assert.deepEqual(output.customerComments,['Conseil destiné au client']);assert.equal(JSON.stringify(output).includes('SECRET'),false);assert.equal(report.customerSigner,'Client');
});
test('photo archive is a valid ZIP and rejects unsafe entry names',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'sanispa-photo-zip-'));try{const file=join(dir,'photos.zip');await writeFile(file,photoZip([{name:'finish-test.jpg',bytes:new Uint8Array([255,216,255,217])},{name:'serial-test.jpg',bytes:new Uint8Array([1,2,3])}]));const result=execFileSync('unzip',['-t',file],{encoding:'utf8'});assert.match(result,/No errors detected/);assert.throws(()=>photoZip([{name:'../secret',bytes:new Uint8Array()}]));}finally{await rm(dir,{recursive:true,force:true});}
});
test('map filters depend on appointment presence and technician, including unscheduled addresses',()=>{
 const records=[{startsAt:null,technicianId:null},{startsAt:'2030-01-07',technicianId:'a'},{startsAt:'2020-01-07',technicianId:'b'}];
 assert.equal(records.filter(item=>matchesPlannerMapFilters(item,'all','all')).length,3);assert.equal(records.filter(item=>matchesPlannerMapFilters(item,'pending','all')).length,1);assert.equal(records.filter(item=>matchesPlannerMapFilters(item,'scheduled','all')).length,2);assert.equal(records.filter(item=>matchesPlannerMapFilters(item,'all','a')).length,1);
});
