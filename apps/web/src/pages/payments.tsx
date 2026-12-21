import { StudentLink } from "@/components/student-link"
import { useState } from "react"
import { useNavigate } from "react-router-dom"
import {
  Download,
  Users,
  CheckCircle2,
  XCircle,
  Banknote,
  RefreshCw,
  History,
  Info,
  FileCheck2,
  UserCheck,
} from "lucide-react"
import { useQuery, useMutation, useQueryClient, keepPreviousData } from "@tanstack/react-query"

import { useLogVisit } from "@/hooks/use-log-visit"
import { useAuth } from "@/contexts/auth-context"
import { NoObjectionDialog } from "@/components/no-objection-dialog"
import { Button } from "@workspace/ui/components/button"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@workspace/ui/components/table"
import { AttendanceFilterBar } from "@/components/attendance-filter-bar"
import { HistoricPanel } from "@/components/historic-panel"
import { PercentageBadge } from "@/components/percentage-badge"
import { SearchBar } from "@/components/search-bar"
import { QueryError } from "@/components/query-error"
import { StatusBadge } from "@/components/status-badge"
import { StudentPhoto } from "@/components/student-photo"
import { TableEmptyState } from "@/components/table-empty-state"
import { TableSkeletonRows } from "@/components/skeleton"
import { StatCard } from "@/components/stat-card"
import { PaginationBar } from "@/components/pagination-bar"
import { useAttendanceFilters, type FilterKey } from "@/hooks/use-attendance-filters"
import { useHistoricPayments } from "@/hooks/use-historic-payments"
import { includesHistoric } from "@/lib/historic-format"
import { usePagination } from "@/hooks/use-pagination"
import { getTermAverages, getCohorts, paymentsExport } from "@/api/attendance"
import {
  findPayableTerm,
  getCurrentDisbursement,
  getPayableTerms,
  pollPendingDisbursements,
} from "@/api/payments"
import { anyRunInProgress, rereadAfterRefresh } from "@/lib/payout-run"
import { useColumnDownload } from "@/hooks/use-column-download"
import { DisburseDialog } from "@/components/disburse-dialog"
import { NameCheckGate } from "@/components/name-check-gate"
import { useNameMismatches } from "@/hooks/use-name-mismatches"
import { DownloadPdfButton } from "@/components/download-pdf-button"
import { DisbursementSwitch } from "@/components/disbursement-switch"
import { DisbursementStatusStrip } from "@/components/disbursement-status-strip"
import { formatNaira, getTermLabel } from "@/lib/formatters"
import { NAME_MISMATCH_BADGE, NAME_MISMATCH_TITLE, paymentStatusBadge } from "@/lib/payment-status"
import type { Payee } from "@/types"

const PAYMENT_FILTERS: readonly FilterKey[] = ["cohort", "term", "year", "lga", "school"]

export function PaymentsPage() {
  useLogVisit("Payments", "Visited Payments")
  const navigate = useNavigate()
  const { can } = useAuth()
  const { filters, setFilter, scope, options } = useAttendanceFilters()
  const { params: scopeParams, ready: scopeReady } = scope(PAYMENT_FILTERS)
  const mismatches = useNameMismatches(scopeParams, scopeReady)

  const [appliedSearch, setAppliedSearch] = useState("")
  const { page, setPage, pageSize, handleRowsChange } = usePagination([appliedSearch, filters], 300)
  const paymentsDownload = useColumnDownload(
    paymentsExport({
      ...scopeParams,
      ...(appliedSearch && { name: appliedSearch }),
      graduated: "false",
      qualifying: "true",
    }),
  )

  // Payee defaults to the selected cohort's setting (Niger=student, Kaduna=
  // caregiver) and can be overridden per disbursement. The override is keyed to
  // the cohort so switching cohorts falls back to that cohort's default.
  const { data: cohorts } = useQuery({ queryKey: ["cohort"], queryFn: getCohorts })
  // The payment guard: what each student is paid is the selected term's
  // amount on Settings › Payments; a term not opened there can't be paid.
  const { data: payableTerms } = useQuery({ queryKey: ["payable-terms"], queryFn: getPayableTerms })
  const openTerm = findPayableTerm(payableTerms, scopeParams.cohort, scopeParams.year, scopeParams.term)
  // Default payee for the selected cohort (Niger=student, Kaduna=caregiver); the
  // Disburse dialog lets you override it per disbursement.
  const cohortPayee: Payee =
    cohorts?.find((cohort) => cohort.id === scopeParams.cohort)?.payee ?? "caregiver"

  // The schools being disbursed (the strip above reads the same query). Their
  // rows reach the bank a few seconds after Disburse, so follow them from the
  // press, not only once a row shows a bank status.
  const current = useQuery({
    queryKey: ["disbursement-current"],
    queryFn: () => getCurrentDisbursement(),
    refetchInterval: (query) => (anyRunInProgress(query.state.data) ? 5000 : 60000),
    refetchIntervalInBackground: true,
  })
  const running = anyRunInProgress(current.data)

  const { data, isError, isLoading } = useQuery({
    queryKey: ["term-averages", scopeParams, appliedSearch, page, pageSize],
    queryFn: () => getTermAverages({
      ...scopeParams,
      ...(appliedSearch && { name: appliedSearch }),
      graduated: "false",  // graduated students are not paid
      qualifying: "true",  // only students who qualify in the filtered scope
      page,
      page_size: pageSize,
    }),
    enabled: scopeReady,
    placeholderData: keepPreviousData,
    // Live-refresh while any disbursement is still in-flight so the status
    // badges advance on their own (SUBMITTED -> AWAITING APPROVAL -> SUCCESS)
    // without a manual reload. Stops polling once everything is terminal.
    // Not for Unknown: the bank is only asked about those when someone
    // presses Refresh.
    refetchInterval: (query) => {
      const rows = query.state.data?.results ?? []
      const inFlight = rows.some((record) =>
        (record.payments ?? []).some(
          (payment) =>
            !payment.disbursed &&
            ["pending", "sending", "submitted", "processing"].includes(
              payment.disbursement_status ?? "",
            ),
        ),
      )
      // 5s matches the server's poll cadence, so a SUCCESS lands on
      // the page within seconds of the bank confirming it.
      return inFlight || running ? 5000 : false
    },
    // Keep refetching even when this tab is in the background (e.g. while the
    // admin is open in another tab), so the badges are current on return —
    // the app-wide default disables refetch-on-focus.
    refetchIntervalInBackground: true,
  })

  // Manual "check now": force a bank status poll of all in-flight batches, then
  // refetch the list so the badges reflect the freshest state.
  const queryClient = useQueryClient()
  const refreshStatuses = useMutation({
    mutationFn: pollPendingDisbursements,
    onSettled: () => rereadAfterRefresh(queryClient),
  })

  const records = data?.results ?? []
  const totalCount = data?.count ?? 0
  const totalPages = data ? Math.ceil(totalCount / pageSize) : 0
  const termSelected = !!filters.term
  const selectedTerm = filters.term ? parseInt(filters.term, 10) : null

  // Card figures come from the server over the whole filtered scope — not from
  // the loaded page — so they stay right across pagination and every filter.
  const summary = data?.summary
  // Only ever added to the cards: the list and Disburse read the summary alone.
  const historic = useHistoricPayments(scopeParams, scopeReady)
  const listScope = summary?.scope
  // Why the list is short or empty, in the server's own counts.
  const scopeNotes: string[] = []
  // Staff only: everyone else just sees the list.
  if (can("no_objection") && listScope?.source === "no_objection") {
    scopeNotes.push("No Objection list active.")
  }
  const emptyMessage =
    listScope?.eligible !== 0
      ? undefined
      : listScope.source === "no_objection"
        ? "None of the students in this selection are on the No Objection list."
        : "No student in this selection meets the attendance threshold for this year and term."

  // Clicking a card narrows the (loaded) rows to that outcome for the
  // selected term. Same rules as the server: disbursed = successful; latest
  // attempt failed = failed; anything else = awaiting.
  const paymentForTerm = (record: (typeof records)[number]) =>
    selectedTerm
      ? record.payments?.find((payment) => payment.term === selectedTerm)
      : record.payments?.find((payment) => payment.disbursed) ?? record.payments?.[0]
  const isDisbursed = (record: (typeof records)[number]) =>
    selectedTerm
      ? (record.payments?.some((payment) => payment.term === selectedTerm && payment.disbursed) ?? false)
      : (record.payments?.some((payment) => payment.disbursed) ?? false)
  const isFailed = (record: (typeof records)[number]) => {
    if (isDisbursed(record)) return false
    const status = paymentForTerm(record)?.disbursement_status
    return status === "failed" || status === "failed_retryable"
  }
  const isAwaiting = (record: (typeof records)[number]) =>
    !isDisbursed(record) && !isFailed(record)

  const [activeCard, setActiveCard] = useState<string | null>(null)
  const displayedRecords =
    activeCard === "successful"
      ? records.filter(isDisbursed)
      : activeCard === "awaiting"
        ? records.filter(isAwaiting)
        : activeCard === "failed"
          ? records.filter(isFailed)
          : records

  const stats = [
    {
      key: "all",
      label: "Number of Students",
      value: (summary?.students ?? totalCount).toLocaleString(),
      icon: Users,
      color: "bg-sidebar",
    },
    {
      key: "successful",
      label: "Successful Disbursements",
      value: ((summary?.successful ?? 0) + historic.payments).toLocaleString(),
      sub: includesHistoric(undefined, historic.payments),
      icon: CheckCircle2,
      color: "bg-[var(--stat-accent-2)]",
    },
    {
      key: "failed",
      label: "Failed Disbursements",
      value: (summary?.failed ?? 0).toLocaleString(),
      icon: XCircle,
      color: "bg-[var(--stat-accent-1)]",
    },
    {
      label: "Total Amount Disbursed",
      value: formatNaira(Number(summary?.total_amount ?? 0) + historic.amount),
      sub: includesHistoric(undefined, historic.amount, formatNaira(historic.amount)),
      icon: Banknote,
      color: "bg-[var(--stat-accent-2)]",
    },
  ]

  return (
    <div className="space-y-6">
      {/* Filters */}
      <AttendanceFilterBar filters={filters} setFilter={setFilter} options={options} keys={PAYMENT_FILTERS} />

      <HistoricPanel kind="payment" scope={scopeParams} ready={scopeReady} />

      {scopeNotes.length > 0 && (
        <div className="space-y-1 rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 text-sm text-sky-800">
          {scopeNotes.map((note) => (
            <p key={note} className="flex items-start gap-2">
              <Info className="mt-0.5 size-4 shrink-0" />
              {note}
            </p>
          ))}
        </div>
      )}

      {/* Summary Stats — clickable cards filter the list below */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {stats.map((stat) => (
          <StatCard
            key={stat.label}
            {...stat}
            loading={isLoading}
            active={Boolean(stat.key) && activeCard === stat.key}
            // Only the cards that stand for a filterable set are clickable.
            onClick={
              stat.key
                ? () =>
                    setActiveCard((current) =>
                      current === stat.key ? null : (stat.key as string),
                    )
                : undefined
            }
          />
        ))}
      </div>

      {activeCard && (
        <div className="flex items-center justify-between rounded-xl border border-sidebar/30 bg-sidebar/5 px-4 py-2 text-sm text-sidebar">
          <span>
            Showing <span className="font-semibold">{displayedRecords.length.toLocaleString()}</span>{" "}
            {activeCard === "successful"
              ? "successful"
              : activeCard === "awaiting"
                ? "awaiting / ineligible"
                : activeCard === "failed"
                  ? "failed"
                  : "student"}{" "}
            record(s) on this page.
          </span>
          <button
            type="button"
            onClick={() => setActiveCard(null)}
            className="font-medium underline underline-offset-2 hover:no-underline"
          >
            Clear
          </button>
        </div>
      )}

      {/* Search + Actions */}
      <div className="flex flex-col gap-3 sm:flex-row">
        <SearchBar onSearch={setAppliedSearch} />
        {/* The term's amount (Settings › Payments) with the Disburse button inside */}
        <div className="relative flex items-center">
          <span
            className="flex h-11 w-72 items-center rounded-full border border-sidebar/30 bg-white pr-32 pl-4 text-sm shadow-sm"
            title="Set per cohort, year and term on Settings › Payments"
          >
            {openTerm ? (
              <span className="text-foreground">
                {openTerm.amount === null
                  ? "Amount chosen at Disburse"
                  : `${formatNaira(Number(openTerm.amount))} per student`}
              </span>
            ) : (
              <span className="text-muted-foreground">
                {termSelected ? "Term not open for payment" : "Amount per student"}
              </span>
            )}
          </span>
          <NameCheckGate
            scope={scopeParams}
            className="ml-2 inline-flex h-11 items-center gap-2 whitespace-nowrap rounded-full bg-sidebar px-5 text-sm font-semibold text-white hover:bg-sidebar/90 disabled:cursor-not-allowed disabled:bg-muted disabled:text-muted-foreground/70"
            reviewClassName="ml-2 inline-flex h-11 items-center gap-2 whitespace-nowrap rounded-full border border-amber-300 bg-amber-50 px-5 text-sm font-semibold text-amber-800 hover:bg-amber-100"
          >
            <DisburseDialog
              cohort={scopeParams.cohort}
              year={scopeParams.year}
              term={scopeParams.term}
              school={scopeParams.school}
              lga={scopeParams.lga}
              scopeReady={scopeReady}
              name={appliedSearch || undefined}
              defaultPayee={cohortPayee}
              termLabel={termSelected ? getTermLabel(filters.term) : null}
              termSelected={termSelected}
              triggerLabel="Disburse"
              triggerClassName="absolute left-[10.625rem] inline-flex h-8 w-28 items-center justify-center rounded-full bg-emerald-600 text-sm font-semibold text-white hover:bg-emerald-700"
            />
          </NameCheckGate>
        </div>
        <Button
          variant="outline"
          className="h-11 gap-2 rounded-full border-sidebar !bg-white px-5 text-sidebar hover:bg-sidebar/5"
          {...paymentsDownload.press}
        >
          <Download className="size-4" />
          Download Data
        </Button>
        {paymentsDownload.dialog}
        <DownloadPdfButton
          path="/student/payments-pdf/"
          params={{ ...scopeParams, ...(appliedSearch && { name: appliedSearch }) }}
          filename="Payments.pdf"
          missing={
            scopeParams.cohort && scopeParams.year && scopeParams.term
              ? null
              : "Choose a cohort, year and term first"
          }
          className="inline-flex h-11 items-center gap-2 rounded-full border border-sidebar !bg-white px-5 text-sm font-medium text-sidebar hover:bg-sidebar/5 disabled:cursor-not-allowed disabled:opacity-50"
        />
      </div>

      {/* Disbursement switch + Refresh Status + No Objection — centered on one row */}
      <div className="flex flex-wrap items-center justify-center gap-3">
        <DisbursementSwitch />
        {can("disburse") && (
          <Button
            variant="outline"
            className="h-11 gap-2 rounded-full border-sidebar !bg-white px-5 text-sidebar hover:bg-sidebar/5"
            disabled={refreshStatuses.isPending}
            onClick={() => refreshStatuses.mutate()}
            title="Check the bank for the latest status of in-flight disbursements"
          >
            <RefreshCw className={`size-4 ${refreshStatuses.isPending ? "animate-spin" : ""}`} />
            {refreshStatuses.isPending ? "Checking…" : "Refresh Status"}
          </Button>
        )}
        {can("no_objection") && (
          <NoObjectionDialog
            cohort={scopeParams.cohort}
            cohortName={cohorts?.find((cohort) => cohort.id === scopeParams.cohort)?.name}
            year={scopeParams.year}
            term={scopeParams.term}
          />
        )}
        {can("payment_audit") && (
          <Button
            variant="outline"
            className="h-11 gap-2 rounded-full border-sidebar !bg-white px-5 text-sidebar hover:bg-sidebar/5"
            title="Who did what to these payments, and what the bank said"
            onClick={() => {
              // Carry the page's scope across so the trail opens on the same
              // term/cohort/school the user is looking at.
              const params = new URLSearchParams()
              if (scopeParams.year) params.set("year", scopeParams.year)
              if (scopeParams.term) params.set("term", scopeParams.term)
              if (scopeParams.cohort) {
                params.set("cohort", String(scopeParams.cohort))
                const cohortName = cohorts?.find((cohort) => cohort.id === scopeParams.cohort)?.name
                if (cohortName) params.set("cohort_name", cohortName)
              }
              if (scopeParams.school) {
                params.set("school", String(scopeParams.school))
                if (filters.school) params.set("school_name", filters.school)
              }
              navigate({ pathname: "/payments/audit", search: params.toString() })
            }}
          >
            <History className="size-4" />
            Audit Trail
          </Button>
        )}
        {can("reconciliation") && (
          <Button
            variant="outline"
            className="h-11 gap-2 rounded-full border-sidebar !bg-white px-5 text-sidebar hover:bg-sidebar/5"
            title="Match a bank statement against the payments sent"
            onClick={() => navigate("/payments/reconciliation")}
          >
            <FileCheck2 className="size-4" />
            Reconciliation
          </Button>
        )}
        <Button
          variant="outline"
          className="h-11 gap-2 rounded-full border-sidebar !bg-white px-5 text-sidebar hover:bg-sidebar/5"
          title="The name the bank holds for each account, beside the name on record"
          onClick={() => navigate("/payments/names")}
        >
          <UserCheck className="size-4" />
          Names
        </Button>
      </div>

      <DisbursementStatusStrip />

      {/* Pagination */}
      <PaginationBar
            totalPages={totalPages}
            currentPage={page}
            onPageChange={setPage}
            rowOptions={["100", "300", "500", "1000"]}
            defaultRows={String(pageSize)}
            onRowsChange={handleRowsChange}
          />

          {isError && <QueryError />}

          {/* Table */}
          <div className="overflow-x-auto rounded-2xl border border-border/40 bg-white">
            <Table>
              <TableHeader>
                <TableRow className="border-border/40 bg-muted/30 hover:bg-muted/30">
                  <TableHead className="w-16 text-center text-xs font-semibold text-sidebar">S/N</TableHead>
                  <TableHead className="text-xs font-semibold text-sidebar">Name</TableHead>
                  <TableHead className="text-xs font-semibold text-sidebar">Class</TableHead>
                  <TableHead className="text-xs font-semibold text-sidebar">Year</TableHead>
                  <TableHead className="text-xs font-semibold text-sidebar">Account No.</TableHead>
                  <TableHead className="text-xs font-semibold text-sidebar">Bank Name</TableHead>
                  <TableHead className="text-xs font-semibold text-sidebar">Bank Code</TableHead>
                  <TableHead className="text-xs font-semibold text-sidebar">Name Of Caregiver</TableHead>
                  <TableHead className="text-xs font-semibold text-sidebar">Phone No. Of Caregiver</TableHead>
                  <TableHead className="text-xs font-semibold text-sidebar">Bank Account Name</TableHead>
                  {termSelected ? (
                    <>
                      <TableHead className="text-center text-xs font-semibold text-sidebar">{getTermLabel(filters.term)}</TableHead>
                      <TableHead className="text-center text-xs font-semibold text-sidebar">Amount(₦)</TableHead>
                      <TableHead className="text-center text-xs font-semibold text-sidebar">Status</TableHead>
                    </>
                  ) : (
                    <>
                      <TableHead className="text-center text-xs font-semibold text-sidebar">1st Term</TableHead>
                      <TableHead className="text-center text-xs font-semibold text-sidebar">2nd Term</TableHead>
                      <TableHead className="text-center text-xs font-semibold text-sidebar">3rd Term</TableHead>
                      <TableHead className="text-center text-xs font-semibold text-sidebar">Average</TableHead>
                    </>
                  )}
                </TableRow>
              </TableHeader>
              <TableBody>
                {isLoading ? (
                  <TableSkeletonRows columns={9} />
                ) : displayedRecords.length === 0 ? (
                  <TableEmptyState colSpan={9} message={emptyMessage} />
                ) : displayedRecords.map((record, index) => (
                  <TableRow key={record.id} className="border-border/40">
                    <TableCell className="text-center text-xs text-muted-foreground">
                      {activeCard ? index + 1 : (page - 1) * pageSize + index + 1}
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center gap-2">
                        <StudentPhoto url={record.photo_url} name={record.name} size="sm" studentId={record.id} hasPhoto={record.has_photo} />
                        {record.open_case && (
                          <button
                            type="button"
                            title="A case-management case is open for this student"
                            onClick={() => navigate(`/cases/${record.id}`)}
                            className="rounded-full bg-amber-100 px-1.5 py-0.5 text-[9px] font-bold text-amber-700 hover:bg-amber-200"
                          >
                            CASE
                          </button>
                        )}
                        <StudentLink studentId={record.id} className="text-xs font-semibold text-foreground">{record.name}</StudentLink>
                      </div>
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">{record.current_class}</TableCell>
                    <TableCell className="text-xs text-muted-foreground">{filters.year}</TableCell>
                    <TableCell className="text-xs text-muted-foreground">{record.account_number || "—"}</TableCell>
                    <TableCell className="text-xs text-muted-foreground">{record.bank_name ?? "—"}</TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {record.bank_code ? (
                        record.bank_code
                      ) : record.bank_name ? (
                        // A bank name we can't map to a Zenith code — this
                        // student can't be paid until the name is corrected.
                        <span className="font-semibold text-red-600" title={`"${record.bank_name}" is not a bank Zenith recognises — correct the bank name to pay this student`}>
                          UNKNOWN BANK
                        </span>
                      ) : (
                        "—"
                      )}
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">{record.caregiver_name ?? "—"}</TableCell>
                    <TableCell className="text-xs text-muted-foreground">{record.caregiver_phone ?? "—"}</TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {record.bank_account_name || "—"}
                      {(() => {
                        // Whose account the bank says it paid this term, from a
                        // reconciled statement.
                        const atBank = termSelected
                          ? record.payments?.find((payment) => payment.term === selectedTerm)?.disbursement_account_name
                          : null
                        return atBank ? (
                          <div className="mt-0.5 text-[10px] text-sidebar" title="The account holder's name the bank resolved, from the bank statement">
                            At bank: {atBank}
                          </div>
                        ) : null
                      })()}
                    </TableCell>
                    {termSelected ? (
                      <>
                        <TableCell className="text-center">
                          <PercentageBadge
                            value={
                              filters.term === "1" ? record.term_1
                              : filters.term === "2" ? record.term_2
                              : record.term_3
                            }
                            scIns={selectedTerm !== null && record.sc_ins_terms?.includes(selectedTerm)}
                            label={selectedTerm !== null ? record.sc_ins_labels?.[String(selectedTerm)] : undefined}
                          />
                        </TableCell>
                        {(() => {
                          const payment = record.payments?.find((payment) => payment.term === selectedTerm)
                          return (
                            <>
                              <TableCell className="text-center text-xs text-muted-foreground">
                                {payment ? formatNaira(parseFloat(payment.amount_received)) : "—"}
                              </TableCell>
                              <TableCell className="text-center">
                                {(() => {
                                  // Set aside on Payments › Names and not sent.
                                  const heldForName =
                                    mismatches.has(record.id) &&
                                    !payment?.disbursed &&
                                    !payment?.disbursement_status
                                  const badge = heldForName ? NAME_MISMATCH_BADGE : paymentStatusBadge(payment)
                                  return (
                                    <StatusBadge
                                      variant={badge.variant}
                                      label={badge.label}
                                      title={
                                        heldForName
                                          ? NAME_MISMATCH_TITLE
                                          : (payment?.disbursement_reason ?? undefined)
                                      }
                                    />
                                  )
                                })()}
                              </TableCell>
                            </>
                          )
                        })()}
                      </>
                    ) : (
                      <>
                        <TableCell className="text-center"><PercentageBadge value={record.term_1} scIns={record.sc_ins_terms?.includes(1)} label={record.sc_ins_labels?.["1"]} /></TableCell>
                        <TableCell className="text-center"><PercentageBadge value={record.term_2} scIns={record.sc_ins_terms?.includes(2)} label={record.sc_ins_labels?.["2"]} /></TableCell>
                        <TableCell className="text-center"><PercentageBadge value={record.term_3} scIns={record.sc_ins_terms?.includes(3)} label={record.sc_ins_labels?.["3"]} /></TableCell>
                        <TableCell className="text-center"><PercentageBadge value={record.average} /></TableCell>
                      </>
                    )}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
    </div>
  )
}
