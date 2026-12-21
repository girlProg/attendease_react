import { api } from "@/lib/api"
import type { FilterScope } from "@/hooks/use-attendance-filters"
import type { PaginatedResponse } from "@/types"

// Payments › Names: the name the bank holds for each payout account beside the
// name on record, with a suggestion. The same names pass on their own; the rest
// wait for someone to approve them or set them aside.

export type NameState =
  | "likely"
  | "check"
  | "different"
  | "no_answer"
  | "not_checked"
  | "same"
  | "approved"
  | "set_aside"

export type NameDecision = "approved" | "set_aside" | ""

export interface PayeeNameCheck {
  id: number
  student: number
  student_name: string
  beneficiary_id: string
  school_name: string
  lga_name: string
  // Blank for viewers, like bank details everywhere.
  bank_name: string
  account_ending: string
  expected_name: string
  bank_account_name: string
  source: "paystack" | "statement" | ""
  lookup_label: string
  lookup_detail: string
  checked_at: string | null
  // What the rules made of the two names, whatever was decided since.
  suggestion: "same" | "likely" | "check" | "different" | ""
  reason: string
  state: NameState
  advice: string
  decision: NameDecision
  decision_note: string
  decided_at: string | null
  decided_by: string | null
}

export interface PayeeNameSummary {
  counts: Record<NameState, number>
  total: number
  // Whether Disburse reads the check (Settings › Payments).
  required: boolean
  // Whether this system can look names up at all.
  lookup_set_up: boolean
  checking: boolean
}

export type NameScope = Pick<FilterScope, "cohort" | "lga" | "school">

/** `state` "all": every account, the ones with a problem first. */
export const getPayeeNames = (
  scope: NameScope,
  state: NameState | "all",
  page: number,
  pageSize: number,
) =>
  api
    .get<PaginatedResponse<PayeeNameCheck>>("/payee-names/", {
      params: { ...scope, state: state === "all" ? undefined : state, page, page_size: pageSize },
    })
    .then((response) => response.data)

/**
 * Decide every waiting account of the scope at once: approve the ones
 * suggested for payment, approve every one with a name (a note is needed if any
 * is different), or set aside the ones with a problem.
 */
export type BulkDecision = "recommended" | "all" | "problems"

export const decideAllPayeeNames = (scope: NameScope, which: BulkDecision, note = "") =>
  api
    .post<{ changed: number }>("/payee-names/decide-all/", { ...scope, which, note })
    .then((response) => response.data)

export const getPayeeNameSummary = (scope: NameScope) =>
  api.get<PayeeNameSummary>("/payee-names/summary/", { params: scope }).then((response) => response.data)

/** The students whose account is set aside (none while the check is off). */
export const getSetAsideNames = (scope: NameScope) =>
  api
    .get<{ required: boolean; students: number[] }>("/payee-names/set-aside/", { params: scope })
    .then((response) => response.data)

/** Look up the accounts of this scope that have no answer yet (in the background). */
export const checkPayeeNames = (scope: NameScope, again: boolean) =>
  api.post("/payee-names/check/", { ...scope, again })

export const decidePayeeNames = (ids: number[], decision: NameDecision, note = "") =>
  api
    .post<{ changed: number }>("/payee-names/decide/", { ids, decision, note })
    .then((response) => response.data)
