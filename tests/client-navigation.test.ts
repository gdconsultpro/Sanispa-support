import { test } from "node:test";
import assert from "node:assert/strict";
import { clientPrimaryView, clientPrimaryViews, clientViewPath, readClientView } from "../lib/client-navigation";
test("four customer sections preserve document, spa and account deep links", () => {
  assert.deepEqual(clientPrimaryViews.map(([,label]) => label), ["Mon spa", "Mes demandes", "Entretien", "Compte"]);
  for (const view of ["documents","spas","coordonnees","entretien","demandes"] as const) {
    assert.equal(readClientView(clientViewPath(view).split("?")[1]),view);
  }
  assert.equal(clientPrimaryView("documents"),"accueil");
  assert.equal(clientPrimaryView("spas"),"accueil");
  assert.equal(clientPrimaryView("coordonnees"),"coordonnees");
  assert.equal(readClientView("?view=unknown"),"accueil");
  assert.equal(clientViewPath("accueil"),"/espace-client");
});
