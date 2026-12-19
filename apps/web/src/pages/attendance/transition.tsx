import { useQuery } from "@tanstack/react-query"

import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@workspace/ui/components/table"
import {
  getTransition,
  type TransitionRow,
  type TransitionTally,
  type TransitionYear,
} from "@/api/attendance"
import { QueryError } from "@/components/query-error"
import { Skeleton } from "@/components/skeleton"
import type { FilterScope } from "@/hooks/use-attendance-filters"
import { formatAcademicYear, getTermLabel } from "@/lib/formatters"

const session = (year: number) => formatAcademicYear(String(year))

/** Fewer than half the students have attendance entered: too few to go by. */
function isEarly(entered: number, attended: number) {
  return entered * 2 < attended
}

function enteredShare(entered: number, attended: number) {
  if (!attended) return 0
  // 100% only when every student has some.
  return entered === attended ? 100 : Math.min(Math.round((entered / attended) * 100), 99)
}

function Rate({ figures, attended }: { figures: TransitionYear; attended: number }) {
  if (figures.rate === null) {
    return <span className="text-xs text-muted-foreground">None entered</span>
  }
  const early = isEarly(figures.entered, attended)
  return (
    <span
      className={`font-semibold ${early ? "text-amber-700" : "text-foreground"}`}
      title={early ? "Fewer than half the students have attendance entered" : undefined}
    >
      {figures.rate}%{early && <span aria-label="early figure">*</span>}
    </span>
  )
}

function YearCard({ figures, attended }: { figures: TransitionYear; attended: number }) {
  const notEntered = attended - figures.entered
  return (
    <div className="rounded-2xl border border-border/40 bg-white p-5">
      <p className="text-xs text-muted-foreground">Back in {session(figures.year)}</p>
      <p className="mt-1 text-2xl font-bold text-foreground">
        {figures.rate === null ? "None entered" : `${figures.rate}%`}
      </p>
      <p className="mt-1 text-xs text-muted-foreground">
        {figures.showed_up.toLocaleString()} of {figures.entered.toLocaleString()} with attendance
        entered
      </p>
      {notEntered > 0 && (
        <p className="mt-0.5 text-xs text-amber-700">
          {notEntered.toLocaleString()} have none entered and aren't in the rate
        </p>
      )}
    </div>
  )
}

function TallyCells({ tally }: { tally: TransitionTally }) {
  return (
    <>
      <TableCell className="text-right text-sm">{tally.attended.toLocaleString()}</TableCell>
      {tally.years.map((figures) => (
        <FigureCells key={figures.year} figures={figures} attended={tally.attended} />
      ))}
    </>
  )
}

function FigureCells({ figures, attended }: { figures: TransitionYear; attended: number }) {
  return (
    <>
      <TableCell className="border-l border-border/40 text-right text-sm text-muted-foreground">
        {figures.entered.toLocaleString()}{" "}
        <span className="text-xs">({enteredShare(figures.entered, attended)}%)</span>
      </TableCell>
      <TableCell className="text-right text-sm">{figures.showed_up.toLocaleString()}</TableCell>
      <TableCell className="text-right text-sm">
        <Rate figures={figures} attended={attended} />
      </TableCell>
    </>
  )
}

function TransitionTable({
  title,
  heading,
  year,
  years,
  rows,
  total,
}: {
  title: string
  heading: string
  year: number
  years: number[]
  rows: TransitionRow[]
  total: TransitionTally
}) {
  const headStyle = "text-xs font-semibold text-sidebar"
  return (
    <section className="space-y-2">
      <h2 className="text-sm font-bold text-foreground">{title}</h2>
      <div className="overflow-x-auto rounded-2xl border border-border/40 bg-white">
        <Table>
          <TableHeader>
            <TableRow className="border-border/40 bg-muted/30 hover:bg-muted/30">
              <TableHead rowSpan={2} className={headStyle}>{heading}</TableHead>
              <TableHead rowSpan={2} className={`text-right ${headStyle}`}>
                Attended {session(year)}
              </TableHead>
              {years.map((later) => (
                <TableHead
                  key={later}
                  colSpan={3}
                  className={`border-l border-border/40 text-center ${headStyle}`}
                >
                  {session(later)}
                </TableHead>
              ))}
            </TableRow>
            <TableRow className="border-border/40 bg-muted/30 hover:bg-muted/30">
              {years.map((later) => [
                <TableHead key={`${later}-entered`} className={`border-l border-border/40 text-right ${headStyle}`}>
                  Attendance entered
                </TableHead>,
                <TableHead key={`${later}-back`} className={`text-right ${headStyle}`}>Showed up</TableHead>,
                <TableHead key={`${later}-rate`} className={`text-right ${headStyle}`}>Rate</TableHead>,
              ])}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => (
              <TableRow key={`${row.id}-${row.cohort ?? ""}`} className="border-border/40">
                <TableCell className="text-sm font-medium text-foreground">
                  {row.name}
                  {row.cohort && (
                    <span className="ml-2 text-xs font-normal text-muted-foreground">
                      {cohortLabel(row.cohort)}
                    </span>
                  )}
                </TableCell>
                <TallyCells tally={row} />
              </TableRow>
            ))}
            {rows.length > 1 && (
              <TableRow className="border-border/40 bg-muted/30 font-semibold hover:bg-muted/30">
                <TableCell className="text-sm">Total</TableCell>
                <TallyCells tally={total} />
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>
    </section>
  )
}

function cohortLabel(name: string) {
  return name.toLowerCase().includes("cohort") ? name : `Cohort ${name}`
}

function Message({ children }: { children: React.ReactNode }) {
  return (
    <p className="rounded-2xl border border-border/40 bg-white px-6 py-10 text-center text-sm text-muted-foreground">
      {children}
    </p>
  )
}

/**
 * Of the students who attended in the chosen year, how many showed up in each
 * following year: to the programme, both transitioned and retained. The term
 * filter narrows the chosen year only; later years count any term.
 */
export function Transition({ scope, ready }: { scope: FilterScope; ready: boolean }) {
  const { data, isError, isLoading } = useQuery({
    queryKey: ["transition", scope],
    queryFn: () => getTransition(scope),
    enabled: ready && Boolean(scope.year),
  })

  if (ready && !scope.year) {
    return <Message>Choose a year to see who came back in the years after it.</Message>
  }
  if (isError) return <QueryError />
  if (isLoading || !data) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-28 w-full max-w-sm rounded-2xl" />
        <Skeleton className="h-80 w-full rounded-2xl" />
      </div>
    )
  }

  const chosen = `${scope.term ? `${getTermLabel(scope.term)} ` : ""}${session(data.year)}`
  if (data.total.attended === 0) {
    return <Message>No student attended in {chosen} for these filters.</Message>
  }
  if (data.following_years.length === 0) {
    return (
      <Message>
        {data.total.attended.toLocaleString()} students attended in {chosen}. No later year has
        attendance yet.
      </Message>
    )
  }

  const tallies = [...data.places, ...data.cohorts]
  const anyEarly = tallies.some((row) =>
    row.years.some((figures) => figures.rate !== null && isEarly(figures.entered, row.attended)),
  )

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-border/40 bg-white p-5">
          <p className="text-xs text-muted-foreground">Attended {chosen}</p>
          <p className="mt-1 text-2xl font-bold text-foreground">
            {data.total.attended.toLocaleString()}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">Graduated students aren't counted</p>
        </div>
        {data.total.years.map((figures) => (
          <YearCard key={figures.year} figures={figures} attended={data.total.attended} />
        ))}
      </div>

      <p className="text-xs text-muted-foreground">
        A student who shows up in any term of a later year has moved to the next class, so she has
        transitioned and been retained. Rate: those who showed up, out of those with attendance
        entered that year.
        {anyEarly && " * Fewer than half the students have attendance entered yet."}
      </p>

      <TransitionTable
        title={data.by === "school" ? "By school" : "By LGA"}
        heading={data.by === "school" ? "School" : "LGA"}
        year={data.year}
        years={data.following_years}
        rows={scope.cohort ? data.places.map((row) => ({ ...row, cohort: "" })) : data.places}
        total={data.total}
      />
      {!scope.cohort && data.cohorts.length > 1 && (
        <TransitionTable
          title="By cohort"
          heading="Cohort"
          year={data.year}
          years={data.following_years}
          rows={data.cohorts.map((row) => ({ ...row, name: cohortLabel(row.name) }))}
          total={data.total}
        />
      )}
    </div>
  )
}
