import { useEffect } from "react"
import { Loader2 } from "lucide-react"
import { useQuery, useQueryClient } from "@tanstack/react-query"

import { getPayeeNameSummary, type NameScope } from "@/api/payee-names"

/**
 * Stands where Disburse is. While the name check is required (Settings ›
 * Payments), the bank's names for a school's accounts are looked up in the
 * background as soon as the school is opened: nobody presses anything. Until
 * that is done this shows "Checking names…", then Disburse (`children`).
 * Disburse pays the names that are the same or similar enough and leaves the
 * mismatches out; those are on the Name mismatch tab.
 *
 * With the check off, or no school chosen, this is just Disburse.
 */
export function NameCheckGate({
  scope,
  className,
  children,
}: {
  scope: NameScope
  /** How the button that stands in for Disburse looks (the trigger's own classes). */
  className: string
  children: React.ReactNode
}) {
  const queryClient = useQueryClient()
  const chosen = scope.cohort !== undefined && scope.school !== undefined
  const names: NameScope = { cohort: scope.cohort, lga: scope.lga, school: scope.school }
  const { data } = useQuery({
    queryKey: ["payee-names-summary", names],
    queryFn: () => getPayeeNameSummary(names),
    enabled: chosen,
    refetchInterval: (query) => {
      const summary = query.state.data
      return summary?.required && (summary.checking || summary.counts.not_checked > 0) ? 3000 : false
    },
  })
  const summary = chosen ? data : undefined
  const waiting = Boolean(summary?.required && (summary.checking || summary.counts.not_checked > 0))
  const mismatches = summary?.counts.mismatch

  // The list's Name mismatch marks follow the lookups as they finish.
  useEffect(() => {
    queryClient.invalidateQueries({ queryKey: ["payee-names-mismatches"] })
  }, [queryClient, waiting, mismatches])

  if (!summary || !waiting) return <>{children}</>
  return (
    <button
      type="button"
      className={className}
      disabled
      title={
        summary.lookup_set_up
          ? "The bank's names for this school's accounts are being checked. This takes a moment."
          : "Names can't be looked up yet: this system has no Paystack key"
      }
    >
      <Loader2 className={`size-[18px] ${summary.lookup_set_up ? "animate-spin" : ""}`} />
      {summary.lookup_set_up ? "Checking names…" : "Names can't be checked"}
    </button>
  )
}
