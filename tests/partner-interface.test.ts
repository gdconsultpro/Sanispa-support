import assert from "node:assert/strict";
import test from "node:test";
import { isTechnicianScreen, partnerAdminMenu, partnerFieldMenu } from "../lib/partner-interface";
import { partnerLoginDestination } from "../lib/partner-navigation";
import { requestedAccountSpace, mayOpenAccountSpace } from "../lib/account-space";
import { fieldTemplate } from "../lib/partner-field-forms";
test("office and field navigation are separate and a technician login cannot open company management",()=>{
  assert.equal(partnerFieldMenu.length,4);
  assert.equal(requestedAccountSpace("/terrain/planning"),"partner");
  assert.equal(mayOpenAccountSpace("customer","/terrain"),false);
  assert.equal(partnerLoginDestination("/terrain/planning","technician"),"/terrain/planning");
  for(const item of partnerFieldMenu)assert.equal(isTechnicianScreen(item.href),true);
  for(const href of ["/partenaire/leads","/partenaire/suivi","/partenaire/planning?view=clients","/partenaire/planning?view=stock","/partenaire/planning?modifier=00000000-0000-4000-8000-000000000001"]){
    const [path,search]=href.split("?");assert.equal(isTechnicianScreen(path,search),false);assert.equal(partnerLoginDestination(href,"technician"),"/terrain");
  }
  assert.equal(partnerLoginDestination(null,"owner"),"/partenaire/planning");
  assert.equal(partnerLoginDestination(null,"technician"),"/terrain");
  assert.ok(partnerAdminMenu.some(item=>item.href==="/partenaire/suivi"));
  assert.equal(isTechnicianScreen("/partenaire/interventions/privees/00000000-0000-4000-8000-000000000001"),true);
  assert.equal(isTechnicianScreen("/partenaire/interventions/00000000-0000-4000-8000-000000000001/gestion"),false);
});
test("report category wins over the free-form job title and produces an installation or SAV template",()=>{
  assert.equal(fieldTemplate("private","Intervention standard","sav"),"sav");
  assert.equal(fieldTemplate("private","Livraison chez un client","installation"),"installation");
  assert.equal(fieldTemplate("private","Installation citée dans le titre","sav"),"sav");
  assert.equal(fieldTemplate("sanispa","installation"),"installation");
  assert.equal(fieldTemplate("sanispa","fuite"),"sav");
});
