import assert from "node:assert/strict";
import test from "node:test";
import { isTechnicianScreen, partnerAdminMenu, partnerFieldMenu, partnerOfficeSections, partnerInterface, partnerScreenRedirect } from "../lib/partner-interface";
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
  assert.equal(partnerAdminMenu.length,3);
  assert.ok(partnerOfficeSections.some(item=>item.href==="/partenaire/suivi"));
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

test("the owner can open every terrain screen without being sent back to management, while technician restrictions remain",()=>{
  const visit="00000000-0000-4000-8000-000000000001";
  for(const path of ["/terrain","/terrain/planning","/terrain/interventions","/terrain/compte","/terrain/interventions/privees/"+visit]){
    assert.equal(partnerInterface("owner",path),"field");
    assert.equal(partnerScreenRedirect("owner",path),null);
    assert.equal(partnerScreenRedirect("technician",path),null);
    assert.equal(partnerLoginDestination(path,"owner"),path);
  }
  assert.equal(partnerInterface("owner","/partenaire/planning"),"admin");
  assert.equal(partnerScreenRedirect("owner","/partenaire/planning"),null);
  assert.equal(partnerScreenRedirect("technician","/partenaire/planning"),"/terrain/planning");
  assert.equal(partnerScreenRedirect("technician","/partenaire/planning","?view=clients"),"/terrain");
});
