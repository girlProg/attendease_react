export interface PaginatedResponse<T> {
  count: number;
  next: string | null;
  previous: string | null;
  results: T[];
}

export type Payee = "student" | "caregiver";

export interface Cohort {
  id: number;
  name: string;
  year: string;
  // Whose identity/name the disbursement uses for this cohort (Niger=student,
  // Kaduna=caregiver). Present once the backend cohort serializer exposes it.
  payee?: Payee;
}

export interface LGA {
  id: number;
  name: string;
}

export interface School {
  id: number;
  name: string;
  // The state's own school code, from the enrolment form.
  code?: string;
  school_type?: "primary" | "secondary" | "";
  student_count?: number;
  lga?: { id: number; name: string };
}

export interface Caregiver {
  id: number;
  name: string;
  phone_number: string;
  address: string;
  gender?: string;
  gender_label?: string;
  date_of_birth?: string | null;
  photo_url?: string;
  // A local copy of the enrolment photo exists on the server.
  has_photo?: boolean;
  // Financial/identity fields are absent for viewer accounts.
  bvn?: string;
  nin?: string;
  bank_name?: string;
  bank_account_number?: string;
  resolved_account_name?: string;
}

export interface Enrolment {
  id: number;
  beneficiary_id: string;
  serial_number: number;
  enrolment_class: string;
  enumerator_name: string;
  enumerator_phone: string;
  submitted_at?: string | null;
  form_started_at?: string | null;
  form_ended_at?: string | null;
  device_id?: string;
  consent_form_serial?: string;
  consent_form_photo_url?: string;
  // Admins can fetch the signed form from /enrolments/{id}/consent-form/.
  has_consent_form?: boolean;
  gps_latitude?: string | null;
  gps_longitude?: string | null;
  gps_altitude?: string | null;
  gps_precision?: string | null;
  kobo_submission_id?: number | null;
  kobo_uuid?: string;
  verified: boolean;
  verified_at?: string | null;
  // The payee's account. Withheld from viewers by the API.
  bank_name?: string;
  bank_account_number?: string;
  resolved_account_name?: string;
}

export interface Student {
  id: number;
  name: string;
  admission_number?: string;
  current_class: string;
  class_name: string;
  cohort: Cohort;
  school: School;
  lga: string;
  photo_url: string;
  // A local copy (and thumbnail) of the photo exists on the server.
  has_photo?: boolean;
  caregiver_name: string;
  caregiver_phone: string;
  caregiver?: Caregiver;
  enrolment?: Enrolment;
  graduated?: boolean;
  dropped_out?: boolean;
  // Another child took this beneficiary slot; see /student/{id}/history/.
  replaced?: boolean;
  replaced_at?: string | null;
  // From the enrolment form. The identity numbers are absent for viewers.
  date_of_birth?: string | null;
  nin?: string;
  bvn?: string;
  nin_from_agile?: boolean | null;
  disability_status?: string;
  disability_status_label?: string;
  disability_details?: string;
  caregiver_relationship?: string;
  caregiver_relationship_label?: string;
  caregiver_relationship_other?: string;
}

export interface AttendanceOverviewClass {
  class: string;
  recorded: number;
  average_attendance: number;
  qualifying_students: number;
  // With the overview's approved figures only.
  approved_students?: number;
}

// The same three attendance figures, over the rows that arrived in an uploaded
// register rather than being keyed in, seeded or migrated. Staff only — the
// backend omits the block for everyone else.
export interface SubmittedAttendanceStats {
  students_with_attendance: number;
  average_attendance: number;
  qualifying_students: number;
  qualifying_percentage: number;
  // Set with the overview's approved figures (see AttendanceOverview).
  approved_students?: number;
  approved_percentage?: number;
  submissions: number;
}

export interface AttendanceOverview {
  total_beneficiaries: number;
  graduated_students: number;
  total_schools: number;
  payments_made: number;
  failed_payments: number;
  total_disbursed_amount: number;
  active_students: number;
  students_with_attendance: number;
  average_attendance: number;
  // How much of those totals is from before the MIS.
  historic: { payments: number; amount: number; students: number };
  qualifying_students: number;
  qualifying_percentage: number;
  // Of the qualifying, those closed all term who qualify as SC-INS.
  sc_ins_students?: number;
  // Students on the No Objection list, when the filters name one cohort, year
  // and term that has one; null otherwise. Shown as "Approved" in place of
  // the qualifying figures.
  approved_students: number | null;
  approved_percentage: number | null;
  by_class: AttendanceOverviewClass[];
  submitted?: SubmittedAttendanceStats;
  // Absent unless a superuser switched the cards on (Settings > Display).
  enrolled_by_cohort?: CohortEnrolment[];
}

export interface CohortEnrolment {
  cohort: number;
  name: string;
  year: number;
  enrolled: number;
  active: number;
}

export interface PaymentRecord {
  id: number;
  disbursed: boolean;
  amount_received: string;
  batch_reference: string;
  term: number | null;
  year: number | null;
  bank_name?: string;
  bank_account_number?: string;
  created_at: string;
}

export interface AttendanceRecord {
  id: number;
  student: Student;
  year: string;
  term: string;
  week: string;
  monday: boolean;
  tuesday: boolean;
  wednesday: boolean;
  thursday: boolean;
  friday?: boolean;
  reason: string | null;
  remark: string | null;
  // The register as captured: days present out of the week's school days.
  attendance_average: number;
  // How the week counts towards qualification (see the Settings page): over
  // the days the school was open, null when the school was closed that week.
  counted_average?: string | null;
  // School days the week lost to public holidays (or before the term began).
  holiday_days?: number;
  school_closed?: boolean;
  // After the term's length set on Settings: doesn't count.
  after_term?: boolean;
}

export type DayName =
  | "monday"
  | "tuesday"
  | "wednesday"
  | "thursday"
  | "friday";

// Per-deployment config from GET /api/config/. The school week is state-specific
// (Kaduna Mon-Thu, Niger Mon-Fri) and must come from here, never hardcoded.
export interface ChoiceOption {
  value: string;
  label: string;
}

export type ScInsDisplayMode = "label" | "hundred" | "range_screen" | "range_everywhere";

export interface DeploymentConfig {
  active_days: DayName[];
  day_labels: Partial<Record<DayName, string>>;
  qualifying_attendance_average: number;
  // For naming files the browser makes itself.
  state?: string;
  // Per-deployment feature switches. One build serves every state, so a page
  // only some states have is advertised here rather than guessed from the URL.
  features?: {
    monthly_reports: boolean;
    // The redesigned Payments page, switched on for everyone by a superuser
    // (Settings > Display).
    new_payments_page?: boolean;
  };
  // The Disburse window's dropdown, for a term with no fixed amount.
  disburse_amounts?: string[];
  // How SC-INS terms read (Settings > Display). Anything but "label" means
  // counts and tier names stop using the word SC-INS.
  sc_ins_display?: ScInsDisplayMode;
  // The enrolment form's choice lists, so dropdowns never hardcode them.
  choices?: {
    disability_status: ChoiceOption[];
    caregiver_relationship: ChoiceOption[];
    caregiver_gender: ChoiceOption[];
    school_type: ChoiceOption[];
    replacement_reason: ChoiceOption[];
    caregiver_replacement_reason: ChoiceOption[];
  };
}

export interface AttendanceSummaryWeek {
  week: number;
  submitted: number;
  total: number;
  coverage: number;
  average: number;
}

export interface AttendanceSummaryTerm {
  term: number;
  weeks: AttendanceSummaryWeek[];
}

export interface AttendanceSummaryYear {
  year: string;
  terms: AttendanceSummaryTerm[];
}

export interface AttendanceSummary {
  school: { id: number; name: string; lga: string };
  total_enrolled: number;
  overall_average: number;
  years: AttendanceSummaryYear[];
}

// One per duty; users/capabilities.py on the server is the list.
export type CapabilityKey =
  | "view_payments"
  | "disburse"
  | "no_objection"
  | "payment_audit"
  | "reconciliation"
  | "approve_payee_names"
  | "upload_records"
  | "replace_students"
  | "school_merge"
  | "upload_registers"
  | "edit_attendance"
  | "case_management"
  | "reports"
  | "ask"
  | "logs"
  | "manage_users"
  | "me_stats"
  | "term_settings";

export interface UserCapability {
  key: CapabilityKey;
  label: string;
  group: string;
  allowed: boolean;
  // What the person's role gives without a tick being changed.
  default: boolean;
}

export interface UserProfile {
  id: number;
  email: string;
  first_name: string;
  last_name: string;
  phone_number: string;
  photo: string | null;
  role?: string;
  is_superuser?: boolean;
  is_staff?: boolean;
  lgas?: string[];
  // Staff only: the Statistics tab counts only uploaded registers for them.
  statistics_uploaded_only?: boolean;
  capabilities?: CapabilityKey[];
  // Signed in with a password a superuser set: choose your own before going on.
  must_change_password?: boolean;
}

export interface AppUser {
  id: number;
  first_name: string;
  last_name: string;
  email: string;
  phone_number: string;
  photo: string | null;
  role: string;
  lgas: string[];
  last_active: string | null;
  is_active: boolean;
  is_superuser: boolean;
}

export interface LoginCredentials {
  email: string;
  password: string;
}

export interface TokenPair {
  access: string;
  refresh: string;
}
