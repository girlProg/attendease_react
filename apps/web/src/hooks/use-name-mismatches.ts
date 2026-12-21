import { useMemo } from "react"
import { useQuery } from "@tanstack/react-query"

import { getNameMismatches, type NameMismatch, type NameScope } from "@/api/payee-names"

/**
 * The students of this scope whose account is a name mismatch, by student id,
 * for the Payments list to mark them and show both names. Empty while the name
 * check is off.
 */
export function useNameMismatches(scope: NameScope, ready: boolean): Map<number, NameMismatch> {
  const names: NameScope = { cohort: scope.cohort, lga: scope.lga, school: scope.school }
  const { data } = useQuery({
    queryKey: ["payee-names-mismatches", names],
    queryFn: () => getNameMismatches(names),
    enabled: ready,
  })
  return useMemo(() => new Map((data?.results ?? []).map((row) => [row.student, row])), [data])
}
