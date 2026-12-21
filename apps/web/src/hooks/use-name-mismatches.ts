import { useMemo } from "react"
import { useQuery } from "@tanstack/react-query"

import { getSetAsideNames, type NameScope } from "@/api/payee-names"

/**
 * The students of this scope whose account was set aside on Payments › Names,
 * for the Payments list to show them as Name mismatch. Empty while the name
 * check is off.
 */
export function useNameMismatches(scope: NameScope, ready: boolean): Set<number> {
  const names: NameScope = { cohort: scope.cohort, lga: scope.lga, school: scope.school }
  const { data } = useQuery({
    queryKey: ["payee-names-set-aside", names],
    queryFn: () => getSetAsideNames(names),
    enabled: ready,
  })
  return useMemo(() => new Set(data?.students ?? []), [data])
}
