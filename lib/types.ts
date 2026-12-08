export type ProblemType =
  | "fuite"
  | "electrique"
  | "traitement-eau"
  | "pompe"
  | "chauffage"
  | "clavier-ecran"
  | "filtration"
  | "bruit-anormal"
  | "autre"
  | "demenagement"
  | "installation";
export type ChoiceType = "intervention" | "devis" | "remote" | "callback";
export type PaymentPlan = "photo" | "guided" | "premium" | "water";
export type DiagnosticStatus =
  | "nouvelle"
  | "en analyse"
  | "devis envoyé"
  | "RDV demandé"
  | "terminé"
  | "NEW"
  | "AVAILABLE"
  | "ASSIGNED"
  | "CLOSED"
  | "WATER_ANALYSIS";
export type RequestType = "TECHNICAL_REQUEST" | "WATER_ANALYSIS";
export type CustomerInfo = {
  name: string;
  phone: string;
  email: string;
  address: string;
  postalCode: string;
  city: string;
  spaBrand: string;
  spaModel: string;
  spaYear: string;
  installationType: "interieur" | "exterieur" | "";
  powerSupply: "230V" | "400V" | "je ne sais pas" | "";
};
export type AnswerValue = string | string[];
export type DiagnosticDraft = CustomerInfo & {
  problemType: ProblemType | "";
  answers: Record<string, AnswerValue>;
  photos: Record<string, string>;
  choice: ChoiceType | "";
  paymentPlan: PaymentPlan | "";
  diagnosticId?: string;
  guestSubmission?: boolean;
  draftId?: string;
  version?: number;
  spaId?: string;
};
export type AnswerCondition = {
  questionId: string;
  values: string[];
  legacyWhenUnanswered?: boolean;
};
export type Question = {
  id: string;
  label: string;
  type: "radio" | "checkbox" | "text" | "number" | "textarea";
  required?: boolean;
  options?: string[];
  legacyOptions?: string[];
  unknownOptions?: string[];
  showWhen?: AnswerCondition;
  showWhenAny?: AnswerCondition[];
  hideWhen?: AnswerCondition;
  hideWhenAny?: AnswerCondition[];
  exclusiveGroups?: string[][];
  section?: string;
  help?: string;
  legacyOnly?: boolean;
  integer?: boolean;
  min?: number;
  max?: number;
};
export type AdminDiagnostic = import("./admin-intervention-summary").AdminInterventionSummary & {
  public_reference?: string;
  internal_notes?: string;
  user_id: string | null;
  next_action_text: string | null;
  next_action_at: string | null;
  next_action_state: "pending" | "done" | "cancelled" | null;
  next_action_version: number;
  id: string;
  created_at: string;
  status: DiagnosticStatus;
  request_type: RequestType | null;
  department: string | null;
  matched_partner_ids: string[] | null;
  partner_released_at?: string | null;
  partner_kept_at?: string | null;
  matched_partners?: string[];
  assigned_partner_id: string | null;
  assigned_at: string | null;
  assigned_partner?: string | null;
  lead_purchase?: {
    status: string | null;
    paid_at: string | null;
    stripe_checkout_session_id: string | null;
  } | null;
  problem_type: string;
  choice: string | null;
  payment_status: string | null;
  customer_email_status: string | null;
  customer_email_error: string | null;
  archived_at: string | null;
  customers: {
    name: string;
    phone: string;
    email: string;
    address: string;
    spa_brand: string;
    spa_model: string | null;
  } | null;
  diagnostic_answers: Array<{
    question_key?: string;
    question_label: string;
    answer: string;
  }>;
  diagnostic_photos: Array<{
    photo_type: string;
    storage_path: string;
    public_url: string | null;
  }>;
};
export type PartnerApprovalEmail = {
  state: string;
  sent_at: string | null;
};

export type PartnerAdminItem = {
  siret?: string | null;
  verification_status?: "existing" | "pending" | "verified";
  verified_at?: string | null;
  approval_email?: PartnerApprovalEmail | null;
  registered_at: string | null;
  id: string;
  company_name: string;
  contact_name: string | null;
  email: string;
  phone: string | null;
  address: string | null;
  postal_code: string | null;
  city: string | null;
  active: boolean;
  leads_paid: boolean;
  created_at: string;
  departments: string[];
};

export type AdminClientAccount = {
  id: string;
  email: string;
  name: string | null;
  created_at: string | null;
  email_confirmed_at: string | null;
  banned_until: string | null;
  shared_access: boolean;
  has_history: boolean;
};
