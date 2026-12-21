import { api } from "../lib/api"
import type { Payee } from "@/types"

export interface DisbursementBatchCounts {
  total: number
  successful: number
  failed: number
  in_flight: number
}

export interface DisbursementBatch {
  id: number
  reference: string
  provider: string
  status: string
  provider_code: string
  provider_description: string
  amount: string
  use_single_debit: boolean
  submitted_at: string | null
  created_by: string
  counts: DisbursementBatchCounts
  created_at: string
  updated_at: string
}

export type DisbursementRunStatus = "queued" | "sending" | "sent" | "stopped"

// One press of Disburse: one school's payments, sent in the background as one
// or more uploads. The latest run is "the last school disbursed".
export interface DisbursementRun {
  id: number
  school: number
  school_name: string
  lga_name: string
  cohort: number | null
  cohort_name: string | null
  year: number | null
  term: number | null
  amount: string
  status: DisbursementRunStatus
  status_label: string
  uploads_total: number
  uploads_sent: number
  payment_count: number
  // Payments left ready to send when the run stopped early.
  not_sent_count: number
  // Payments that couldn't go (already paid, in flight, no account...).
  skipped_count: number
  // Its transfers still being worked on at the bank (they hold up the next school).
  waiting_at_bank: number
  // Why it stopped, in words.
  detail: string
  created_by: string
  created_at: string
  started_at: string | null
  finished_at: string | null
  uploads: {
    reference: string
    status: string
    counts: DisbursementBatchCounts
    // Times the bank has been asked about this upload, and when last.
    checks: number
    last_checked_at: string | null
  }[]
}

export interface CurrentDisbursement {
  // The last school disbursed, in progress or not.
  run: DisbursementRun | null
  // Every school in progress (being sent, or waiting for the bank), oldest first.
  runs: DisbursementRun[]
  // How many schools may be in progress at once (Settings › Payments).
  schools_at_a_time: number
  // Why the next Disburse can't start yet; null when it can.
  refusal: string | null
  // Only when a school was asked about: the last time it was disbursed.
  school_run?: DisbursementRun | null
}

export interface CreateDisbursementBatchParams {
  payment_ids: number[]
  // A Disburse pays one school; every payment must be in it.
  school: number
  // Only for a term with no fixed amount on Settings › Payments: the one
  // chosen from the dropdown.
  amount?: string
  use_single_debit?: boolean
  payee?: Payee
}

/**
 * Disburse one school: saves the run and returns at once; the uploads are sent
 * in the background (follow them with `getCurrentDisbursement`). Refused (409)
 * while as many schools as Settings › Payments allows are still being sent or
 * worked on at the bank, or while this school is.
 */
export const createDisbursementBatch = (params: CreateDisbursementBatchParams) =>
  api
    .post<DisbursementRun>("/disbursement-batch/", params)
    .then((response) => response.data)

/**
 * The last school disbursed, every school in progress, and whether the next
 * can start (`school`: whether that one can).
 */
export const getCurrentDisbursement = (school?: number) =>
  api
    .get<CurrentDisbursement>("/disbursement-batch/current/", {
      params: school ? { school } : undefined,
    })
    .then((response) => response.data)

export interface DisbursementSettings {
  enabled: boolean
  // Diagnostic: every bank status check is written to the audit trail.
  poll_logging: boolean
  // A bigger disbursement goes as several uploads of equal size; null = no limit.
  max_transfers_per_upload: number | null
  // How many schools can be in progress at once, 1 to 10.
  max_schools_at_a_time: number
  // An account is paid only when the bank's name for it is the name on record,
  // or someone has approved it on Payments › Names.
  name_check_required: boolean
  updated_at: string | null
  updated_by: string | null
}

// The payment guard: a cohort, year and term open for payment, and what each
// student is paid for it. Disburse sends nothing else.
export interface PayableTerm {
  id: number
  cohort: number
  cohort_name: string
  year: number
  term: number
  // null: chosen from the dropdown when Disburse is pressed.
  amount: string | null
  updated_at: string
  updated_by: string | null
}

export const getPayableTerms = () =>
  api.get<PayableTerm[]>("/payable-terms/").then((response) => response.data)

/** The open term for this cohort/year/term, if any. */
export function findPayableTerm(
  terms: PayableTerm[] | undefined,
  cohort?: number,
  year?: string | number,
  term?: string | number,
): PayableTerm | undefined {
  return terms?.find(
    (open) => open.cohort === cohort && open.year === Number(year) && open.term === Number(term),
  )
}

/** Superusers only; every change goes to the payment audit trail. */
export const createPayableTerm = (term: Pick<PayableTerm, "cohort" | "year" | "term" | "amount">) =>
  api.post<PayableTerm>("/payable-terms/", term).then((response) => response.data)

export const updatePayableTerm = (id: number, amount: string | null) =>
  api.patch<PayableTerm>(`/payable-terms/${id}/`, { amount }).then((response) => response.data)

export const deletePayableTerm = (id: number) => api.delete(`/payable-terms/${id}/`)

/** Read the disbursement and status-check logging switches (admins). */
export const getDisbursementSettings = () =>
  api
    .get<DisbursementSettings>("/disbursement-settings/")
    .then((response) => response.data)

/** Change a setting (superusers only); send just the one that changes. */
export const setDisbursementSettings = (
  changes: Partial<
    Pick<
      DisbursementSettings,
      | "enabled"
      | "poll_logging"
      | "max_transfers_per_upload"
      | "max_schools_at_a_time"
      | "name_check_required"
    >
  >,
) =>
  api
    .put<DisbursementSettings>("/disbursement-settings/", changes)
    .then((response) => response.data)

/** Who is emailed about payments, and for which moments (superuser + staff). */
export interface PaymentNotifications {
  recipients: string[]
  notify_coming: boolean
  notify_sent: boolean
  notify_paid: boolean
  notify_failed: boolean
}

export const getPaymentNotifications = () =>
  api
    .get<PaymentNotifications>("/payment-notifications/")
    .then((response) => response.data)

export const setPaymentNotifications = (changes: Partial<PaymentNotifications>) =>
  api
    .put<PaymentNotifications>("/payment-notifications/", changes)
    .then((response) => response.data)

// Where a school's payout for the term is: the school being paid now (or
// transfers still at the bank), everyone with an account paid or tried, some,
// nothing sent yet, everyone tried and nobody paid, no one with an account,
// or no one to pay.
export type SchoolPayoutStatus =
  | "running"
  | "failed"
  | "paid"
  | "partial"
  | "not_started"
  | "no_account"
  | "nobody"

export interface SchoolPayout {
  id: number
  name: string
  // The students the Payments page lists for it (No Objection list, else who qualifies).
  students: number
  paid: number
  // Failures a retry can fix (the student has a usable account): a red dot.
  failed: number
  in_flight: number
  // No usable account on record: Disburse skips them, so they aren't still to pay.
  no_account: number
  status: SchoolPayoutStatus
}

/** Every school of an LGA with how far this term's payout has got, unpaid first. */
export const getSchoolPayouts = (scope: {
  cohort: number
  lga: number
  year: string
  term: string
}) =>
  api
    .get<{ source: "no_objection" | "qualifying"; schools: SchoolPayout[] }>(
      "/student/school-payouts/",
      { params: scope },
    )
    .then((response) => response.data)

export interface GeneratePaymentsResult {
  created: number
  would_create: number
  to_disburse: number
  skipped_existing: number
  skipped_no_account: number
  total_candidates: number
  committed: boolean
}

/**
 * Create pending (undisbursed) Payment rows for the disbursable students in the
 * current payments-page scope. The filters (cohort, year, term, school, search)
 * go as query params so the backend applies the same scoping as the list —
 * letting generation target a single school. Dry run unless `commit` is true;
 * idempotent (skips students already paid or without a usable account).
 */
/**
 * Manually kick a bank status-check for every in-flight disbursement batch.
 * Returns how many were queued. Advancing to terminal still depends on the
 * bank; this just forces a check now instead of waiting for the schedule.
 */
export const pollPendingDisbursements = () =>
  api
    .post<{ queued: number }>("/disbursement-batch/poll-pending/")
    .then((response) => response.data)

/**
 * Every payment the Disburse button should send for the page's filters, in
 * full (gathered on the server, so never limited to one page of the list):
 * the term's undisbursed payments of the students the page lists, minus any
 * already in flight at the bank.
 */
export const getPendingPayments = (scope: {
  cohort: number | string
  year: string | number
  term: string | number
  school?: number | string
  lga?: number
  name?: string
}) =>
  api
    .get<{ payment_ids: number[]; count: number; students: number }>(
      "/student/pending-payments/",
      { params: scope },
    )
    .then((response) => response.data)

export const generatePayments = ({
  commit,
  ...scope
}: {
  cohort: number | string
  year: string | number
  term: string | number
  school?: number | string
  lga?: number
  name?: string
  commit?: boolean
}) =>
  api
    .post<GeneratePaymentsResult>(
      "/student/generate-payments/",
      { commit },
      { params: scope },
    )
    .then((response) => response.data)
