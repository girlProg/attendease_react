import { useState } from "react"
import { useNavigate } from "react-router-dom"
import { AlertCircle, ArrowLeft, Info, Search } from "lucide-react"
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query"

import { Button } from "@workspace/ui/components/button"
import { Input } from "@workspace/ui/components/input"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@workspace/ui/components/table"
import { AttendanceFilterBar } from "@/components/attendance-filter-bar"
import { PaginationBar } from "@/components/pagination-bar"
import { PillTabs } from "@/components/pill-tabs"
import { QueryError } from "@/components/query-error"
import { StatusBadge, type StatusVariant } from "@/components/status-badge"
import { StudentLink } from "@/components/student-link"
import { TableEmptyState } from "@/components/table-empty-state"
import { TableSkeletonRows } from "@/components/skeleton"
import { useAuth } from "@/contexts/auth-context"
import { useAttendanceFilters, type FilterKey } from "@/hooks/use-attendance-filters"
import { useLogVisit } from "@/hooks/use-log-visit"
import { usePagination } from "@/hooks/use-pagination"
import {
  checkPayeeNames,
  decideAllPayeeNames,
  decidePayeeNames,
  type BulkDecision,
  getPayeeNames,
  getPayeeNameSummary,
  type NameDecision,
  type NameState,
  type PayeeNameCheck,
} from "@/api/payee-names"

const NAME_FILTERS: readonly FilterKey[] = ["cohort", "lga", "school"]
const COLUMN_COUNT = 6

type Tab = NameState | "all"

// Everything first (the server lists the ones with a problem at the top), then
// each kind on its own.
const TABS: readonly { value: Tab; label: string }[] = [
  { value: "all", label: "All" },
  { value: "different", label: "Different" },
  { value: "no_answer", label: "No name found" },
  { value: "check", label: "Look at both" },
  { value: "likely", label: "Likely the same" },
  { value: "not_checked", label: "Not checked" },
  { value: "same", label: "Same" },
  { value: "approved", label: "Approved" },
  { value: "set_aside", label: "Set aside" },
]

const BADGES: Record<NameState, StatusVariant> = {
  same: "success",
  approved: "success",
  likely: "info",
  check: "warning",
  different: "error",
  no_answer: "retry",
  not_checked: "muted",
  set_aside: "neutral",
}

// A problem is tinted so it can't be missed in the whole list.
const ROW_TINTS: Partial<Record<NameState, string>> = {
  different: "bg-red-50/70 hover:bg-red-50",
  no_answer: "bg-orange-50/70 hover:bg-orange-50",
  check: "bg-amber-50/60 hover:bg-amber-50",
}

function errorText(error: unknown, fallback: string): string {
  const data = (error as { response?: { data?: unknown } })?.response?.data
  if (data && typeof data === "object") {
    const first = Object.values(data as Record<string, unknown>)[0]
    if (Array.isArray(first) && typeof first[0] === "string") return first[0]
    if (typeof first === "string") return first
  }
  return fallback
}

/**
 * Payments › Names. For each account that would be paid: the name on record
 * beside the name the bank holds, and a suggestion. The same names pass on
 * their own; the others wait here for someone to approve them or set them
 * aside. Whether Disburse reads any of it is a switch on Settings › Payments.
 */
export function PayeeNamesPage() {
  useLogVisit("Payments", "Visited Payment Names")
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { can } = useAuth()
  const canDecide = can("approve_payee_names")
  const { filters, setFilter, options, scope } = useAttendanceFilters()
  const { params: scopeParams, ready } = scope(NAME_FILTERS)
  const [tab, setTab] = useState<Tab>("all")
  const [reason, setReason] = useState("")
  const { page, setPage, pageSize, handleRowsChange } = usePagination([scopeParams, tab])

  const summary = useQuery({
    queryKey: ["payee-names-summary", scopeParams],
    queryFn: () => getPayeeNameSummary(scopeParams),
    enabled: ready,
    // While names are being looked up, the counts move.
    refetchInterval: (query) => (query.state.data?.checking ? 4000 : false),
  })
  const checking = summary.data?.checking ?? false
  const names = useQuery({
    queryKey: ["payee-names", scopeParams, tab, page, pageSize],
    queryFn: () => getPayeeNames(scopeParams, tab, page, pageSize),
    enabled: ready,
    placeholderData: keepPreviousData,
    refetchInterval: checking ? 4000 : false,
  })

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ["payee-names"] })
    queryClient.invalidateQueries({ queryKey: ["payee-names-summary"] })
    queryClient.invalidateQueries({ queryKey: ["payment-audit"] })
  }
  const check = useMutation({
    mutationFn: (again: boolean) => checkPayeeNames(scopeParams, again),
    onSettled: refresh,
  })
  const decide = useMutation({
    mutationFn: (change: { ids: number[]; decision: NameDecision; note?: string }) =>
      decidePayeeNames(change.ids, change.decision, change.note),
    onSuccess: refresh,
  })
  const decideAll = useMutation({
    mutationFn: (which: BulkDecision) => decideAllPayeeNames(scopeParams, which, reason.trim()),
    onSuccess: () => {
      setReason("")
      refresh()
    },
  })

  if (summary.isError || names.isError) return <QueryError />

  const counts = summary.data?.counts
  const rows = names.data?.results ?? []
  const totalPages = names.data ? Math.ceil(names.data.count / pageSize) : 0
  const waiting = counts
    ? counts.likely + counts.check + counts.different + counts.no_answer
    : 0
  const recommended = counts?.likely ?? 0
  const approvable = counts ? counts.likely + counts.check + counts.different : 0
  const problems = counts ? counts.different + counts.no_answer : 0
  const different = counts?.different ?? 0
  const deciding = decide.isPending || decideAll.isPending
  const toLookUp = counts?.not_checked ?? 0
  const cohortChosen = scopeParams.cohort !== undefined

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Button
          variant="ghost"
          className="gap-2 px-2 text-muted-foreground"
          onClick={() => navigate("/payments")}
        >
          <ArrowLeft className="size-4" />
          Payments
        </Button>
        {canDecide && (
          <Button
            className="h-11 gap-2 rounded-full px-6"
            disabled={!cohortChosen || checking || check.isPending || !summary.data?.lookup_set_up}
            title={cohortChosen ? undefined : "Choose a cohort first"}
            onClick={() => check.mutate(false)}
          >
            <Search className="size-4" />
            {checking ? "Checking names…" : "Check names with the bank"}
          </Button>
        )}
      </div>

      <AttendanceFilterBar
        filters={filters}
        setFilter={setFilter}
        options={options}
        keys={NAME_FILTERS}
      />

      {summary.data && (
        <p className="flex items-start gap-2 rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 text-sm text-sky-800">
          <Info className="mt-0.5 size-4 shrink-0" />
          <span>
            {summary.data.required
              ? "The name check is on: an account is paid only when its names are the same, or someone has approved it here."
              : "The name check is off: Disburse pays without reading this page. A superuser switches it on in Settings › Payments."}{" "}
            {waiting > 0 && `${waiting.toLocaleString()} waiting for a decision. `}
            {toLookUp > 0 && `${toLookUp.toLocaleString()} not checked yet. `}
            {!summary.data.lookup_set_up &&
              "Names can't be looked up yet: this system has no Paystack key."}
          </span>
        </p>
      )}
      {!cohortChosen && canDecide && (
        <p className="text-sm text-muted-foreground">Choose a cohort to check its names.</p>
      )}
      {(check.isError || decide.isError || decideAll.isError) && (
        <p className="flex items-center gap-2 rounded-lg bg-red-50 p-3 text-sm text-red-700">
          <AlertCircle className="size-4 shrink-0" />
          {errorText(
            check.error ?? decide.error ?? decideAll.error,
            "That didn't work. Please try again.",
          )}
        </p>
      )}

      {canDecide && cohortChosen && waiting > 0 && (
        <div className="space-y-3 rounded-2xl border border-border/40 bg-white p-4">
          <p className="text-sm font-semibold text-foreground">
            {waiting.toLocaleString()} waiting for a decision
            {scopeParams.school === undefined ? " in everything chosen above" : " in this school"}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              className="h-10 rounded-full px-5"
              disabled={deciding || recommended === 0}
              title="The ones suggested for payment: the same name, spelt or spaced differently"
              onClick={() => decideAll.mutate("recommended")}
            >
              Approve all recommended ({recommended.toLocaleString()})
            </Button>
            <Button
              variant="outline"
              className="h-10 rounded-full px-5"
              disabled={deciding || approvable === 0 || (different > 0 && reason.trim() === "")}
              title={
                different > 0
                  ? "Includes different names: give the reason first"
                  : "Every account the bank returned a name for"
              }
              onClick={() => decideAll.mutate("all")}
            >
              Approve all ({approvable.toLocaleString()})
            </Button>
            <Button
              variant="outline"
              className="h-10 rounded-full border-red-200 px-5 text-red-700 hover:bg-red-50"
              disabled={deciding || problems === 0}
              title="Different names, and accounts the bank has no name for"
              onClick={() => decideAll.mutate("problems")}
            >
              Set aside all with problems ({problems.toLocaleString()})
            </Button>
          </div>
          {different > 0 && (
            <Input
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              placeholder={`Approve all includes ${different.toLocaleString()} different name${different === 1 ? "" : "s"}: why pay them?`}
              className="h-10 max-w-xl text-sm"
            />
          )}
        </div>
      )}

      <PillTabs
        tabs={TABS.map((entry) => ({
          ...entry,
          count: entry.value === "all" ? summary.data?.total : counts?.[entry.value],
        }))}
        active={tab}
        onChange={setTab}
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <PaginationBar
          totalPages={totalPages}
          currentPage={page}
          onPageChange={setPage}
          defaultRows={String(pageSize)}
          onRowsChange={handleRowsChange}
        />
        {canDecide && tab === "not_checked" && toLookUp > 0 && cohortChosen && (
          <Button
            variant="outline"
            className="h-10 rounded-full px-5"
            disabled={checking || check.isPending || !summary.data?.lookup_set_up}
            onClick={() => check.mutate(true)}
          >
            Try these again
          </Button>
        )}
      </div>

      <div className="overflow-x-auto rounded-2xl border bg-white">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Student</TableHead>
              <TableHead>Name on record</TableHead>
              <TableHead>Name at the bank</TableHead>
              <TableHead>Account</TableHead>
              <TableHead>Suggestion</TableHead>
              <TableHead>{canDecide ? "Decision" : "Decided"}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {names.isLoading && <TableSkeletonRows rows={6} columns={COLUMN_COUNT} />}
            {rows.map((row) => (
              <NameRow
                key={row.id}
                row={row}
                canDecide={canDecide}
                busy={deciding}
                onDecide={(decision, note) => decide.mutate({ ids: [row.id], decision, note })}
              />
            ))}
            {names.data && rows.length === 0 && (
              <TableEmptyState colSpan={COLUMN_COUNT} message="No accounts here." />
            )}
          </TableBody>
        </Table>
      </div>
    </div>
  )
}

function NameRow({
  row,
  canDecide,
  busy,
  onDecide,
}: {
  row: PayeeNameCheck
  canDecide: boolean
  busy: boolean
  onDecide: (decision: NameDecision, note?: string) => void
}) {
  const [note, setNote] = useState("")
  // Paying a different name is the exception: it needs a reason.
  const needsNote = row.suggestion === "different"
  // The same name needs nobody: it is paid unless someone sets it aside.
  const canApprove =
    row.bank_account_name !== "" && row.decision !== "approved" && row.state !== "same"

  return (
    <TableRow className={ROW_TINTS[row.state]}>
      <TableCell>
        <StudentLink studentId={row.student} className="font-medium">
          {row.student_name}
        </StudentLink>
        <p className="text-xs text-muted-foreground">
          {row.beneficiary_id} · {row.school_name}, {row.lga_name}
        </p>
      </TableCell>
      <TableCell className="font-medium">{row.expected_name || "None"}</TableCell>
      <TableCell className="font-medium">
        {row.bank_account_name || <span className="text-muted-foreground">None</span>}
        {row.source === "statement" && (
          <p className="text-xs font-normal text-muted-foreground">From a bank statement</p>
        )}
      </TableCell>
      <TableCell className="whitespace-nowrap text-sm">
        {row.bank_name}
        <p className="text-xs text-muted-foreground">{row.account_ending}</p>
      </TableCell>
      <TableCell className="max-w-xs whitespace-normal">
        <StatusBadge variant={BADGES[row.state]} label={row.advice} />
        <p className="mt-1 text-xs text-muted-foreground">
          {row.reason || row.lookup_detail || row.lookup_label}
        </p>
      </TableCell>
      <TableCell>
        <div className="flex min-w-52 flex-col gap-2">
          {row.decision && (
            <p className="text-xs text-muted-foreground">
              {row.decision === "approved" ? "Approved" : "Set aside"}
              {row.decided_by ? ` by ${row.decided_by}` : ""}
              {row.decision_note ? `: ${row.decision_note}` : ""}
            </p>
          )}
          {canDecide && (
            <>
              {needsNote && canApprove && (
                <Input
                  value={note}
                  onChange={(event) => setNote(event.target.value)}
                  placeholder="Why pay a different name?"
                  className="h-9 text-sm"
                />
              )}
              <div className="flex flex-wrap gap-2">
                {canApprove && (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busy || (needsNote && note.trim() === "")}
                    onClick={() => onDecide("approved", note.trim())}
                  >
                    Approve
                  </Button>
                )}
                {row.decision !== "set_aside" && (
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={busy}
                    onClick={() => onDecide("set_aside", note.trim())}
                  >
                    Set aside
                  </Button>
                )}
                {row.decision && (
                  <Button size="sm" variant="ghost" disabled={busy} onClick={() => onDecide("")}>
                    Undo
                  </Button>
                )}
              </div>
            </>
          )}
        </div>
      </TableCell>
    </TableRow>
  )
}
