import { useState } from "react"
import { useNavigate } from "react-router-dom"
import { AlertCircle, ArrowLeft, Check, Search, ShieldAlert } from "lucide-react"
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query"

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@workspace/ui/components/select"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@workspace/ui/components/table"
import { QueryError } from "@/components/query-error"
import { ScopeLabel, ScopeSelect, Segments } from "@/components/scope-bar"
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
  getPayeeNames,
  getPayeeNameSummary,
  type BulkDecision,
  type NameDecision,
  type NameState,
  type PayeeNameCheck,
} from "@/api/payee-names"

const NAME_FILTERS: readonly FilterKey[] = ["cohort", "lga", "school"]
const COLUMN_COUNT = 6
const ROW_CHOICES = ["50", "100", "300"]

type Tab = NameState | "all"

// Everything first (the server lists the ones with a problem at the top), then
// each kind on its own. The first four always show; the rest when in use.
const TABS: readonly { value: Tab; label: string; always?: boolean }[] = [
  { value: "all", label: "All", always: true },
  { value: "different", label: "Different", always: true },
  { value: "no_answer", label: "No name found" },
  { value: "check", label: "Look at both", always: true },
  { value: "likely", label: "Likely the same", always: true },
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
  set_aside: "name_mismatch",
}

// A problem is tinted so it can't be missed in the whole list.
const ROW_TINTS: Partial<Record<NameState, string>> = {
  different: "bg-red-50/60 hover:bg-red-50",
  no_answer: "bg-orange-50/60 hover:bg-orange-50",
  check: "bg-amber-50/50 hover:bg-amber-50",
}

const CARD = "rounded-2xl bg-white shadow-[0_4px_14px_rgb(75_63_214/0.06)]"
const HEADING = "px-3.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-muted-foreground/70"
const ACTION =
  "inline-flex h-10 items-center gap-2 whitespace-nowrap rounded-xl px-4 text-[13px] font-semibold disabled:cursor-not-allowed disabled:bg-muted disabled:text-muted-foreground/70"
const SMALL =
  "inline-flex h-8 items-center whitespace-nowrap rounded-lg px-3 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-50"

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
 * Payments › Names, in the look of the redesigned Payments page. For each
 * account that would be paid: the name on record beside the name the bank
 * holds, and a suggestion. The same names pass on their own; the others wait
 * here for someone to approve them or set them aside, and a school can't be
 * paid until none is waiting. Whether Disburse reads any of it is a switch on
 * Settings › Payments.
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
    queryClient.invalidateQueries({ queryKey: ["payee-names-set-aside"] })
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
  const totalCount = names.data?.count ?? 0
  const totalPages = Math.max(Math.ceil(totalCount / pageSize), 1)
  const firstShown = totalCount === 0 ? 0 : (page - 1) * pageSize + 1
  const waiting = counts ? counts.likely + counts.check + counts.different + counts.no_answer : 0
  const cleared = counts ? counts.same + counts.approved : 0
  const recommended = counts?.likely ?? 0
  const approvable = counts ? counts.likely + counts.check + counts.different : 0
  const problems = counts ? counts.different + counts.no_answer : 0
  const different = counts?.different ?? 0
  const toLookUp = counts?.not_checked ?? 0
  const deciding = decide.isPending || decideAll.isPending
  const cohortChosen = scopeParams.cohort !== undefined
  const lookupOff = summary.data ? !summary.data.lookup_set_up : false
  const cohortOptions = [...options.cohorts].sort(
    (first, second) => Number(first) - Number(second) || first.localeCompare(second),
  )
  const shownTabs = TABS.filter(
    (entry) =>
      entry.always || entry.value === tab || (entry.value !== "all" && (counts?.[entry.value] ?? 0) > 0),
  )
  const where = scopeParams.school !== undefined ? "this school" : "everything chosen above"

  return (
    <div className="space-y-3.5">
      <button
        type="button"
        onClick={() => navigate("/payments")}
        className="inline-flex items-center gap-1.5 px-1 text-[13px] font-medium text-muted-foreground hover:text-sidebar"
      >
        <ArrowLeft className="size-4" />
        Back to Payments
      </button>

      {/* Scope bar: cohort, LGA, school */}
      <div className={`relative z-20 flex flex-wrap items-stretch ${CARD}`}>
        <div className="shrink-0 px-4 pt-2.5 pb-3 pl-[18px]">
          <ScopeLabel>Cohort</ScopeLabel>
          <Segments
            label="Cohort"
            items={cohortOptions}
            value={filters.cohort}
            onPick={(value) => setFilter("cohort", value)}
          />
        </div>
        <div className="w-44 shrink-0 border-l border-border/40 px-4 pt-2.5 pb-3">
          <ScopeLabel>LGA</ScopeLabel>
          <ScopeSelect
            placeholder="LGA"
            noun="LGA"
            items={options.lgas}
            value={filters.lga}
            onPick={(value) => setFilter("lga", value)}
          />
        </div>
        <div className="min-w-64 flex-1 border-l border-border/40 px-4 pt-2.5 pb-3">
          <ScopeLabel>School</ScopeLabel>
          <ScopeSelect
            placeholder="School"
            noun="school"
            items={options.schools}
            value={filters.school}
            disabled={!filters.lga}
            onPick={(value) => setFilter("school", value)}
          />
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3 px-1">
        <p className="text-xs text-muted-foreground">
          {summary.data?.required
            ? "A school can be paid once every name here is approved or set aside."
            : "The name check is off: Disburse pays without reading this page (Settings › Payments)."}
          {lookupOff && " Names can't be looked up yet: this system has no Paystack key."}
        </p>
        <span
          className={`ml-auto inline-flex items-center gap-2 rounded-full px-3 py-1 text-xs font-semibold ${
            summary.data?.required ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-600"
          }`}
        >
          <span className="size-[7px] rounded-full bg-current" />
          {summary.data?.required ? "Name check on" : "Name check off"}
        </span>
      </div>

      {/* Stat strip */}
      <div className={`grid grid-cols-2 md:grid-cols-4 ${CARD}`}>
        {[
          { label: "Waiting for a decision", value: waiting, className: "text-amber-600" },
          { label: "Cleared to pay", value: cleared, className: "text-emerald-700" },
          { label: "Set aside", value: counts?.set_aside ?? 0, className: "text-rose-700" },
          { label: "Not checked", value: toLookUp, className: "text-sidebar-accent-foreground" },
        ].map((stat, index) => (
          <div
            key={stat.label}
            className={`px-5 py-3 ${index > 0 ? "border-l border-border/40" : ""} ${index === 2 ? "max-md:border-l-0 max-md:border-t" : ""} ${index === 3 ? "max-md:border-t" : ""}`}
          >
            <div className="text-xs text-muted-foreground">{stat.label}</div>
            <div className={`text-xl font-bold ${stat.className} ${summary.isLoading ? "opacity-40" : ""}`}>
              {stat.value.toLocaleString()}
            </div>
          </div>
        ))}
      </div>

      {/* Action bar */}
      {canDecide && (
        <div className={`relative z-10 space-y-2.5 py-3 pr-3.5 pl-[18px] ${CARD}`}>
          <div className="flex flex-wrap items-center gap-3">
            {toLookUp > 0 || checking ? (
              <button
                type="button"
                className={`${ACTION} bg-sidebar text-white hover:bg-sidebar/90`}
                disabled={!cohortChosen || checking || check.isPending || lookupOff}
                title={cohortChosen ? undefined : "Choose a cohort first"}
                onClick={() => check.mutate(true)}
              >
                <Search className="size-[18px]" />
                {checking || check.isPending
                  ? "Checking names…"
                  : `Check ${toLookUp.toLocaleString()} name${toLookUp === 1 ? "" : "s"} with the bank`}
              </button>
            ) : waiting === 0 ? (
              <span className="inline-flex items-center gap-2 text-[13px] font-semibold text-emerald-700">
                <Check className="size-[18px]" />
                {(summary.data?.total ?? 0) === 0
                  ? "No accounts here yet"
                  : `Every name in ${where} is decided`}
              </span>
            ) : (
              <span className="whitespace-nowrap text-[13px] text-muted-foreground">
                {waiting.toLocaleString()} waiting in {where}
              </span>
            )}
            {waiting > 0 && (
              <>
                <button
                  type="button"
                  className={`${ACTION} bg-emerald-700 text-white hover:bg-emerald-800`}
                  disabled={!cohortChosen || deciding || recommended === 0}
                  title="The ones suggested for payment: the same name, spelt or spaced differently"
                  onClick={() => decideAll.mutate("recommended")}
                >
                  <Check className="size-[18px]" />
                  Approve all recommended ({recommended.toLocaleString()})
                </button>
                <button
                  type="button"
                  className={`${ACTION} border border-border/60 bg-white text-sidebar hover:bg-sidebar/5`}
                  disabled={
                    !cohortChosen || deciding || approvable === 0 || (different > 0 && reason.trim() === "")
                  }
                  title={
                    different > 0
                      ? "Includes different names: give the reason first"
                      : "Every account the bank returned a name for"
                  }
                  onClick={() => decideAll.mutate("all")}
                >
                  Approve all ({approvable.toLocaleString()})
                </button>
                <button
                  type="button"
                  className={`${ACTION} border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100`}
                  disabled={!cohortChosen || deciding || problems === 0}
                  title="Different names, and accounts the bank has no name for"
                  onClick={() => decideAll.mutate("problems")}
                >
                  <ShieldAlert className="size-[18px]" />
                  Set aside all with problems ({problems.toLocaleString()})
                </button>
              </>
            )}
          </div>
          {waiting > 0 && different > 0 && (
            <input
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              placeholder={`Approve all includes ${different.toLocaleString()} different name${different === 1 ? "" : "s"}: why pay them?`}
              className="h-[38px] w-full max-w-xl rounded-[11px] border border-border/60 px-3 text-[13px] text-foreground placeholder:text-muted-foreground/70 focus:outline-none"
            />
          )}
          {!cohortChosen && (
            <p className="text-xs text-muted-foreground">Choose a cohort to check or decide its names.</p>
          )}
          {(check.isError || decide.isError || decideAll.isError) && (
            <p className="flex items-center gap-2 text-[13px] text-red-700">
              <AlertCircle className="size-4 shrink-0" />
              {errorText(
                check.error ?? decide.error ?? decideAll.error,
                "That didn't work. Please try again.",
              )}
            </p>
          )}
        </div>
      )}

      {/* Table card */}
      <div className={`flex flex-col overflow-hidden ${CARD}`}>
        <div className="flex flex-wrap items-center gap-1 border-b border-border/40 px-3.5 py-2.5">
          {shownTabs.map((entry) => {
            const chosen = entry.value === tab
            const count = entry.value === "all" ? summary.data?.total : counts?.[entry.value]
            return (
              <button
                key={entry.value}
                type="button"
                aria-pressed={chosen}
                onClick={() => setTab(entry.value)}
                className={`inline-flex items-center gap-1.5 rounded-[10px] px-3 py-2 text-[13px] ${
                  chosen
                    ? "bg-sidebar/10 font-semibold text-sidebar"
                    : "font-medium text-muted-foreground hover:text-sidebar"
                }`}
              >
                {entry.label}
                <span
                  className={`rounded-full px-[7px] py-px text-[11px] font-bold ${
                    chosen ? "bg-sidebar text-white" : "bg-muted text-muted-foreground"
                  }`}
                >
                  {(count ?? 0).toLocaleString()}
                </span>
              </button>
            )
          })}
        </div>

        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow className="border-border/40 hover:bg-transparent">
                {["Student", "Name on record", "Name at the bank", "Account", "Suggestion", "Decision"].map(
                  (heading) => (
                    <TableHead key={heading} className={HEADING}>
                      {heading}
                    </TableHead>
                  ),
                )}
              </TableRow>
            </TableHeader>
            <TableBody>
              {names.isLoading ? (
                <TableSkeletonRows rows={6} columns={COLUMN_COUNT} />
              ) : rows.length === 0 ? (
                <TableEmptyState colSpan={COLUMN_COUNT} message="No accounts here." />
              ) : (
                rows.map((row) => (
                  <NameRow
                    key={row.id}
                    row={row}
                    canDecide={canDecide}
                    busy={deciding}
                    onDecide={(decision, note) => decide.mutate({ ids: [row.id], decision, note })}
                  />
                ))
              )}
            </TableBody>
          </Table>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 border-t border-border/40 px-4 py-2.5 text-xs text-muted-foreground">
          <span>
            {totalCount === 0
              ? "Nothing to show"
              : `Showing ${firstShown.toLocaleString()} to ${(firstShown + rows.length - 1).toLocaleString()} of ${totalCount.toLocaleString()}`}
            {tab === "all" && totalCount > 0 && " · problems first"}
          </span>
          <span className="ml-auto">Rows</span>
          <Select value={String(pageSize)} onValueChange={handleRowsChange}>
            <SelectTrigger className="h-7 w-auto rounded-lg border-border/60 px-2.5 text-xs font-semibold text-sidebar-accent-foreground shadow-none">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {ROW_CHOICES.map((choice) => (
                <SelectItem key={choice} value={choice}>
                  {choice}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => setPage(page - 1)}
            className="rounded-lg px-2 py-1 font-semibold text-sidebar disabled:text-muted-foreground/50"
          >
            Previous
          </button>
          <span>
            {page} of {totalPages}
          </span>
          <button
            type="button"
            disabled={page >= totalPages}
            onClick={() => setPage(page + 1)}
            className="rounded-lg px-2 py-1 font-semibold text-sidebar disabled:text-muted-foreground/50"
          >
            Next
          </button>
        </div>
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
    <TableRow className={`border-border/30 ${ROW_TINTS[row.state] ?? ""}`}>
      <TableCell className="px-3.5 py-2.5">
        <StudentLink
          studentId={row.student}
          className="text-[13px] font-semibold text-sidebar-accent-foreground"
        >
          {row.student_name}
        </StudentLink>
        <div className="text-[11.5px] text-muted-foreground">
          {row.beneficiary_id} · {row.school_name}
        </div>
      </TableCell>
      <TableCell className="px-3.5 py-2.5 text-[13px] font-semibold text-sidebar-accent-foreground">
        {row.expected_name || "None"}
      </TableCell>
      <TableCell className="px-3.5 py-2.5 text-[13px] font-semibold text-sidebar-accent-foreground">
        {row.bank_account_name || <span className="font-medium text-muted-foreground">None</span>}
        {row.source === "statement" && (
          <div className="text-[11.5px] font-normal text-muted-foreground">From a bank statement</div>
        )}
      </TableCell>
      <TableCell className="whitespace-nowrap px-3.5 py-2.5 text-[13px] text-sidebar-accent-foreground">
        {row.account_ending}
        <div className="text-[11.5px] text-muted-foreground">{row.bank_name}</div>
      </TableCell>
      <TableCell className="max-w-xs whitespace-normal px-3.5 py-2.5">
        <StatusBadge variant={BADGES[row.state]} label={row.advice.toUpperCase()} />
        <div className="mt-0.5 text-[11.5px] text-muted-foreground">
          {row.reason || row.lookup_detail || row.lookup_label}
        </div>
      </TableCell>
      <TableCell className="px-3.5 py-2.5">
        <div className="flex min-w-52 flex-col gap-1.5">
          {row.decision && (
            <div className="text-[11.5px] text-muted-foreground">
              {row.decision === "approved" ? "Approved" : "Set aside"}
              {row.decided_by ? ` by ${row.decided_by}` : ""}
              {row.decision_note ? `: ${row.decision_note}` : ""}
            </div>
          )}
          {canDecide && (
            <>
              {needsNote && canApprove && (
                <input
                  value={note}
                  onChange={(event) => setNote(event.target.value)}
                  placeholder="Why pay a different name?"
                  className="h-8 rounded-lg border border-border/60 bg-white px-2.5 text-xs text-foreground placeholder:text-muted-foreground/70 focus:outline-none"
                />
              )}
              <div className="flex flex-wrap gap-1.5">
                {canApprove && (
                  <button
                    type="button"
                    className={`${SMALL} bg-emerald-700 text-white hover:bg-emerald-800`}
                    disabled={busy || (needsNote && note.trim() === "")}
                    onClick={() => onDecide("approved", note.trim())}
                  >
                    Approve
                  </button>
                )}
                {row.decision !== "set_aside" && (
                  <button
                    type="button"
                    className={`${SMALL} bg-sidebar/5 text-sidebar hover:bg-sidebar/10`}
                    disabled={busy}
                    onClick={() => onDecide("set_aside", note.trim())}
                  >
                    Set aside
                  </button>
                )}
                {row.decision && (
                  <button
                    type="button"
                    className={`${SMALL} text-muted-foreground hover:text-sidebar`}
                    disabled={busy}
                    onClick={() => onDecide("")}
                  >
                    Undo
                  </button>
                )}
              </div>
            </>
          )}
        </div>
      </TableCell>
    </TableRow>
  )
}
