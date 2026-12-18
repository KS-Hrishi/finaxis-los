// `role` is the primary role (for display); `roles` is the full set that drives permissions.
export interface User {
  id: number; name: string; role: string; roles: string[]; department: string; email: string;
  active?: number;
  must_change_password?: number; // 1 = signed in with an admin-issued temp password
}

export interface Permissions { createCase: boolean; deleteAny: boolean; manageUsers: boolean; approve: boolean; reject: boolean; }
export interface CaseCaps { advance: boolean; approve: boolean; reject: boolean; delete: boolean; edit: boolean; }

export interface LightMeta { key: string; emoji: string; label: string; }

export interface Stage {
  seq: number; name: string; phase: string; ownerRole: string;
  slaHours: number; wait: string; approval: boolean; subtasks: string[];
}

export interface CaseRow {
  id: number; code: string; client_id: number; client_name?: string;
  constitution?: string; industry?: string;
  product: string; amount_sought: number; fund_based: number; non_fund_based: number;
  purpose: string; urgency: string; source: string; bank: string | null;
  connector_id: number | null; connector_code: string | null; connector_name: string | null;
  current_stage_seq: number; stage_name: string; phase: string; owner_role: string;
  light: string; light_meta: LightMeta; days_in_stage: number; age_days: number; progress_pct: number;
  rm_id: number; ca_id: number; rm_name?: string; ca_name?: string;
  approval_pending: number; risk_grade: string; outcome: string | null;
  sanctioned_amount: number | null; disbursed_amount: number | null;
  fee_status: string; next_action: string; remarks: string;
  created_at: string; closed_at: string | null;
}

/** Who sourced the case. Identified by the firm's own code (AT001…, FIN01 = in-house). */
export interface Connector { id: number; code: string; name: string; }

export interface Promoter { id: number; name: string; pan: string; din: string | null; shareholding_pct: number; net_worth: number; cibil: number; guarantor: number; age: number | null; }
export interface Client {
  id: number; name: string; constitution: string; industry: string; vintage_years: number;
  pan: string; gstin: string; udyam: string; address: string; contact_person: string; email: string; mobile: string;
  turnover: number; ebitda: number; ebitda_margin: number; net_worth: number;
  current_ratio: number; tol_tnw: number; dscr: number; wc_gap: number; mpbf: number; drawing_power: number;
  gst_status: string; itr_status: string; credit_rating: string; commercial_cibil: string; promoter_cibil: number;
  banking_vintage: number; existing_cc_od: number; cc_od_utilization: number; current_banker: string;
  existing_exposure: number; security_available: string; collateral_details: string;
  case_count?: number; pipeline_amount?: number;
}

export interface HistoryRow { id: number; from_seq: number | null; to_seq: number; from_name: string | null; to_name: string; moved_by_name: string | null; note: string; sla_met: number | null; created_at: string; }
export interface DocFile {
  id: number; file_name: string; file_size: number | null; mime_type: string | null;
  uploaded_by: number | null; uploaded_by_name: string | null; uploaded_at: string | null;
}
export interface DocRow {
  id: number; case_id: number; doc_type: string; mandatory: number; status: string; received_at: string | null;
  files: DocFile[];
}
export interface QueryRow { id: number; code: string; case_id: number; case_code?: string; client_name?: string; type: string; category: string; description: string; raised_by: string; responsible_id: number; responsible_name?: string; priority: string; expected_resolution: string | null; status: string; resolution_notes: string | null; pending_days?: number; overdue?: boolean; created_at: string; }
export interface TaskRow { id: number; case_id: number; stage_seq: number; title: string; owner_id: number; owner_name?: string; done: number; }

export interface CaseDetail extends CaseRow {
  client: Client; promoters: Promoter[]; history: HistoryRow[]; documents: DocRow[]; queries: QueryRow[]; tasks: TaskRow[];
  rm_name: string; ca_name: string; credit_mgr_name: string; next_stage: Stage | null; doc_progress: number;
  pendency_count: number;
  caps: CaseCaps;
}

// ----- Partner portal & document pendencies -----
export interface Partner { id: number; name: string; active?: number; }
export interface PendencyFile {
  id: number; file_name: string; file_size: number | null; mime_type: string | null;
  superseded?: number;
  uploaded_by_name: string | null; uploaded_at: string | null;
}
export interface PendencyEvent { id: number; type: string; note: string | null; actor: string | null; actor_side: string | null; created_at: string; }
export interface Pendency {
  id: number; case_id: number; partner_id: number; partner_name?: string;
  title: string; description: string | null; status: string; reject_reason: string | null;
  raised_by_name?: string; raised_at: string | null; updated_at: string | null; resolved_at: string | null;
  due_date?: string | null; sla_light?: string; sla_meta?: LightMeta;
  files: PendencyFile[];
  old_files?: PendencyFile[];
  events?: PendencyEvent[];
  case_code?: string; client_name?: string;
}
export interface DsaSection { heading: string; body: string; }
export interface PartnerAgreement {
  version: string; effectiveDate: string; title: string; intro: string;
  sections: DsaSection[]; acknowledgement: string;
  accepted: boolean; accepted_at: string | null; accepted_by_name: string | null;
}

export interface SharedPartner { id: number; partner_id: number; partner_name: string; shared_at: string | null; shared_by_name: string | null; }
export interface PartnerCase { id: number; code: string; client_name: string; product: string; bank: string | null; }
export interface InboxPendency {
  id: number; case_id: number; partner_id: number; partner_name: string;
  title: string; description: string | null; status: string; reject_reason: string | null;
  raised_at: string | null; updated_at: string | null;
  due_date?: string | null; sla_light?: string; sla_meta?: LightMeta;
  case_code: string; client_name: string; file_count: number;
}

export interface KanbanColumn { key: string; label: string; phases: string[]; cases: CaseRow[]; }

export interface Dashboard {
  kpis: Record<string, number>;
  funnel: { label: string; count: number; value: number }[];
  rm_wise: { label: string; count: number }[];
  ca_wise: { label: string; count: number }[];
  bank_wise: { bank: string; submitted: number; sanctioned: number; approval_pct: number }[];
  industry_wise: { label: string; count: number }[];
  pipeline_value: { label: string; value: number }[];
  light_counts: Record<string, number>;
  escalations: { id: number; code: string; client_name: string; light: string; light_meta: LightMeta; stage_name: string; days_in_stage: number; owner: string }[];
  total_pipeline_value: number;
}
