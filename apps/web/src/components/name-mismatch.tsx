import { useState } from "react"
import { useMutation, useQueryClient } from "@tanstack/react-query"

import { useAuth } from "@/contexts/auth-context"
import { approvePayeeName, type NameMismatch } from "@/api/payee-names"

function refusalText(error: unknown): string {
  const detail = (error as { response?: { data?: { detail?: unknown } } })?.response?.data?.detail
  return typeof detail === "string" ? detail : "That didn't work. Please try again."
}

/**
 * Under a NAME MISMATCH badge on Payments: the name the bank holds, why it
 * isn't taken as the name on record, and Approve for whoever may approve names
 * for payment. Paying a different name needs a reason; an account the bank
 * has no name for can't be approved (correct the account instead).
 */
export function NameMismatchDetail({ mismatch }: { mismatch: NameMismatch }) {
  const queryClient = useQueryClient()
  const { can } = useAuth()
  const [note, setNote] = useState("")
  const approve = useMutation({
    mutationFn: () => approvePayeeName(mismatch.id, note.trim()),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["payee-names-mismatches"] })
      queryClient.invalidateQueries({ queryKey: ["payee-names-summary"] })
      queryClient.invalidateQueries({ queryKey: ["payment-audit"] })
    },
  })
  const canApprove = can("approve_payee_names") && mismatch.can_approve

  return (
    <div
      className="mt-1 max-w-64 space-y-1 whitespace-normal text-[11.5px] text-muted-foreground"
      // The row opens the student's payment; working the name must not.
      onClick={(event) => event.stopPropagation()}
    >
      <div>
        On record: <span className="font-semibold text-foreground">{mismatch.expected_name || "None"}</span>
      </div>
      <div>
        At the bank:{" "}
        <span className="font-semibold text-foreground">
          {mismatch.bank_account_name || (mismatch.can_approve ? "Withheld" : "No name found")}
        </span>
      </div>
      <div>{mismatch.reason || mismatch.lookup_detail || mismatch.lookup_label}</div>
      {canApprove && (
        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
          {mismatch.needs_note && (
            <input
              value={note}
              onChange={(event) => setNote(event.target.value)}
              placeholder="Why pay a different name?"
              aria-label="Why pay a different name?"
              className="h-7 min-w-0 flex-1 rounded-lg border border-border/60 bg-white px-2 text-[11.5px] text-foreground placeholder:text-muted-foreground/70 focus:outline-none"
            />
          )}
          <button
            type="button"
            className="inline-flex h-7 items-center rounded-lg bg-emerald-700 px-2.5 text-[11.5px] font-semibold text-white hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50"
            disabled={approve.isPending || (mismatch.needs_note && note.trim() === "")}
            title="Pay this account although the names don't match"
            onClick={() => approve.mutate()}
          >
            Approve
          </button>
        </div>
      )}
      {approve.isError && <div className="text-red-700">{refusalText(approve.error)}</div>}
    </div>
  )
}
