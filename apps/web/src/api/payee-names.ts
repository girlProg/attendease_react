import { api } from "@/lib/api"
import type { FilterScope } from "@/hooks/use-attendance-filters"

// The name check before payment: the name the bank holds for each payout
// account is compared with the name on record, in the background. The same and
// similar enough names are paid; the rest are a name mismatch, shown on the
// Payments page for someone to approve.

/** An account whose name at the bank is not the name on record. */
export interface NameMismatch {
  id: number
  student: number
  // Blank for viewers, like bank details everywhere.
  bank_name: string
  account_ending: string
  expected_name: string
  bank_account_name: string
  source: "paystack" | "statement" | ""
  lookup_label: string
  lookup_detail: string
  suggestion: "same" | "likely" | "check" | "different" | ""
  reason: string
  // Only an account the bank returned a name for can be approved.
  can_approve: boolean
  // Paying a different name needs a reason.
  needs_note: boolean
}

export interface PayeeNameSummary {
  counts: { cleared: number; mismatch: number; not_checked: number }
  // Whether Disburse reads the check (Settings › Payments).
  required: boolean
  // Whether this system can look names up at all.
  lookup_set_up: boolean
  checking: boolean
}

export type NameScope = Pick<FilterScope, "cohort" | "lga" | "school">

/** Opening a school's summary also starts its lookups, if any are left. */
export const getPayeeNameSummary = (scope: NameScope) =>
  api.get<PayeeNameSummary>("/payee-names/summary/", { params: scope }).then((response) => response.data)

/** The name mismatches of this scope (none while the check is off). */
export const getNameMismatches = (scope: NameScope) =>
  api
    .get<{ required: boolean; results: NameMismatch[] }>("/payee-names/mismatches/", { params: scope })
    .then((response) => response.data)

/** Approve a mismatch for payment. */
export const approvePayeeName = (id: number, note = "") =>
  api
    .post<{ changed: number }>("/payee-names/decide/", { ids: [id], decision: "approved", note })
    .then((response) => response.data)
