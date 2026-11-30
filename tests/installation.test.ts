import { test } from "node:test";
import assert from "node:assert/strict";
import { validateSubmission } from "../lib/draft-schema";
import { serializeAnswers, questionsFor } from "../lib/diagnostic-answers";
import { emptyDraft } from "../lib/storage";
import { serviceCategory } from "../lib/service-category";
import type { DiagnosticDraft } from "../lib/types";

const draft: DiagnosticDraft = {
  ...emptyDraft, problemType: "installation", choice: "intervention",
  name: "Client Test", email: "installation@example.invalid", phone: "0600000000",
  address: "Rue fictive", postalCode: "67000", city: "Strasbourg", installationType: "exterieur",
  answers: { installation_service: "Installation et mise en service", installation_access: "De plain-pied",
    installation_access_details: "Portail de 2,5 m, virage à droite, 15 m jusqu’à la dalle.", installation_base: "Oui" },
  photos: { installation_gate: "fixture", installation_place: "fixture" },
};

test("an installation accepts unknown equipment dimensions, needs access details and the two site photos, and has no breakdown questions", () => {
  assert.doesNotThrow(() => validateSubmission(draft));
  const questions = questionsFor(draft);
  assert.ok(questions.some(q => q.id === "installation_dimensions" && !q.required));
  assert.ok(!questions.some(q => ["problem_duration", "pump_symptoms", "spa_access"].includes(q.id)));
  assert.throws(() => validateSubmission({ ...draft, answers: { ...draft.answers, installation_access_details: "" } }), /Réponse requise/);
  assert.throws(() => validateSubmission({ ...draft, photos: { installation_gate: "fixture" } }), /photos/);
  assert.throws(() => validateSubmission({ ...draft, photos: { installation_place: "fixture" } }), /photos/);
  assert.throws(() => validateSubmission({ ...draft, choice: "remote", paymentPlan: "water" }), /prestation/);
  const saved = serializeAnswers(validateSubmission({ ...draft, spaBrand: "Marque Test", spaModel: "Modèle Test",
    answers: { ...draft.answers, installation_dimensions: "Je ne sais pas", installation_weight: "Valeur inconnue" } }));
  assert.ok(saved.some(row => row.question_key === "installation_access_details" && row.answer.includes("Portail")));
  assert.ok(saved.some(row => row.question_key === "installation_dimensions" && row.answer === "Je ne sais pas"));
  assert.equal(serviceCategory("installation"), "installation");
  for (const problem of ["pompe", "fuite", "demenagement", "chauffage", undefined]) assert.equal(serviceCategory(problem), "sav");
});
