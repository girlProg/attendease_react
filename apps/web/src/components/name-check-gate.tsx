import { useNavigate } from "react-router-dom"
import { Search, UserCheck } from "lucide-react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"

import { useAuth } from "@/contexts/auth-context"
import { checkPayeeNames, getPayeeNameSummary, type NameScope } from "@/api/payee-names"

function nameScope(scope: NameScope): NameScope {
  return { cohort: scope.cohort, lga: scope.lga, school: scope.school }
}

/** The name check of the chosen school; nothing is asked until one is chosen. */
function useSchoolNames(scope: NameScope) {
  const chosen = scope.cohort !== undefined && scope.school !== undefined
  const names = nameScope(scope)
  const summary = useQuery({
    queryKey: ["payee-names-summary", names],
    queryFn: () => getPayeeNameSummary(names),
    enabled: chosen,
    refetchInterval: (query) => (query.state.data?.checking ? 3000 : false),
  })
  return { names, summary: chosen ? summary.data : undefined }
}

/**
 * Stands where Disburse is. While the name check is required (Settings ›
 * Payments), a school is locked until its names are done: first the button
 * here checks them with the bank, then it sends whoever is paying to review
 * the ones waiting, and only when every name is approved or set aside does
 * Disburse (`children`) take its place. The server refuses the same way.
 *
 * With the check off, or no school chosen, this is just Disburse.
 */
export function NameCheckGate({
  scope,
  className,
  reviewClassName,
  children,
}: {
  scope: NameScope
  /** How the button that replaces Disburse looks (the trigger's own classes). */
  className: string
  reviewClassName: string
  children: React.ReactNode
}) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { can } = useAuth()
  const { names, summary } = useSchoolNames(scope)
  const check = useMutation({
    mutationFn: () => checkPayeeNames(names, true),
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ["payee-names-summary"] })
      queryClient.invalidateQueries({ queryKey: ["payee-names"] })
    },
  })

  if (!summary?.required) return <>{children}</>

  const { counts } = summary
  const checking = summary.checking || check.isPending
  if (checking || counts.not_checked > 0) {
    const cannot = !can("approve_payee_names")
      ? "Someone who can approve names for payment has to check them first"
      : !summary.lookup_set_up
        ? "Names can't be looked up yet: this system has no Paystack key"
        : undefined
    return (
      <button
        type="button"
        className={className}
        disabled={checking || cannot !== undefined}
        title={cannot ?? "Names are checked with the bank before a school can be paid"}
        onClick={() => check.mutate()}
      >
        <Search className="size-[18px]" />
        {checking
          ? "Checking names…"
          : `Check ${counts.not_checked.toLocaleString()} name${counts.not_checked === 1 ? "" : "s"} with the bank`}
      </button>
    )
  }

  const waiting = counts.likely + counts.check + counts.different + counts.no_answer
  if (waiting > 0) {
    return (
      <button
        type="button"
        className={reviewClassName}
        title="This school can be paid once every name is approved or set aside"
        onClick={() => navigate("/payments/names")}
      >
        <UserCheck className="size-[18px]" />
        Review {waiting.toLocaleString()} name{waiting === 1 ? "" : "s"} before paying
      </button>
    )
  }
  return <>{children}</>
}
