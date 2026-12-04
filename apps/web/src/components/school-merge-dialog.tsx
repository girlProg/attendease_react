import { useMemo, useState } from "react"
import { isAxiosError } from "axios"
import { GitMerge, AlertCircle, CheckCircle, Search, MoveRight } from "lucide-react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"

import {
  Dialog,
  DialogPopup,
  DialogTitle,
  DialogDescription,
  DialogClose,
} from "@workspace/ui/components/dialog"
import { Input } from "@workspace/ui/components/input"
import { PrimaryButton } from "@/components/primary-button"
import { FilterSelect } from "@/components/filter-select"
import {
  getLGAs,
  getSchoolsForMerge,
  mergeSchools,
  moveSchool,
  type MergeSchoolsResult,
  type MoveSchoolResult,
} from "@/api/attendance"
import type { School } from "@/types"

type Destination = "here" | "other"

function errorText(error: unknown): string {
  if (isAxiosError(error)) {
    const message = error.response?.data?.error
    if (typeof message === "string") return message
    if (error.response?.status === 403) return "You don't have the School merge permission."
  }
  return "Could not merge. Please try again."
}

function bySearch(schools: School[], search: string): School[] {
  const query = search.trim().toLowerCase()
  const list = query
    ? schools.filter((school) => school.name.toLowerCase().includes(query))
    : schools
  return [...list].sort((first, second) => first.name.localeCompare(second.name))
}

function SearchBox({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  return (
    <div className="relative">
      <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
      <Input
        placeholder="Filter schools by name"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="h-10 rounded-full border-sidebar/30 !bg-white pl-9"
      />
    </div>
  )
}

/** One row per school; a checkbox and/or a "keep" radio. */
function SchoolRows({
  schools,
  isLoading,
  checked,
  onCheck,
  keeper,
  onKeep,
  keepNeedsCheck,
  radioName,
}: {
  schools: School[]
  isLoading: boolean
  checked?: Set<number>
  onCheck?: (id: number) => void
  keeper: number | null
  onKeep: (id: number) => void
  keepNeedsCheck: boolean
  radioName: string
}) {
  if (isLoading) return <p className="p-4 text-sm text-muted-foreground">Loading schools…</p>
  if (schools.length === 0) return <p className="p-4 text-sm text-muted-foreground">No schools found.</p>
  return (
    <ul className="divide-y divide-border/60">
      {schools.map((school) => {
        const ticked = checked?.has(school.id) ?? false
        const canKeep = !keepNeedsCheck || ticked
        return (
          <li
            key={school.id}
            className={`flex items-center gap-3 px-3 py-2 text-sm ${
              ticked || keeper === school.id ? "bg-sidebar/5" : ""
            }`}
          >
            {onCheck && (
              <input
                type="checkbox"
                checked={ticked}
                onChange={() => onCheck(school.id)}
                className="size-4 shrink-0 accent-sidebar"
              />
            )}
            <span className="flex-1 truncate text-foreground" title={school.name}>
              {school.name}
            </span>
            <span className="shrink-0 text-xs text-muted-foreground">
              {school.student_count ?? 0} students
            </span>
            <label
              className={`flex shrink-0 items-center gap-1 text-xs ${
                canKeep ? "text-sidebar" : "text-muted-foreground/40"
              }`}
            >
              <input
                type="radio"
                name={radioName}
                disabled={!canKeep}
                checked={keeper === school.id}
                onChange={() => onKeep(school.id)}
                className="size-3.5 accent-sidebar"
              />
              keep
            </label>
          </li>
        )
      })}
    </ul>
  )
}

export function SchoolMergeDialog({
  lga,
  lgaName,
  cohort,
  cohortName,
}: {
  lga?: number
  lgaName?: string
  cohort?: number
  cohortName?: string
}) {
  const queryClient = useQueryClient()
  const [open, setOpen] = useState(false)
  const [search, setSearch] = useState("")
  // Schools ticked to merge, and where they go.
  const [selected, setSelected] = useState<Set<number>>(new Set())
  const [destination, setDestination] = useState<Destination>("here")
  const [keeper, setKeeper] = useState<number | null>(null)
  const [otherLga, setOtherLga] = useState<number | null>(null)
  const [otherSearch, setOtherSearch] = useState("")
  const [otherKeeper, setOtherKeeper] = useState<number | null>(null)

  const { data: schools = [], isLoading } = useQuery({
    queryKey: ["schools-for-merge", lga, cohort],
    queryFn: () => getSchoolsForMerge(lga as number, cohort as number),
    enabled: open && Boolean(lga) && Boolean(cohort),
  })
  const { data: lgas = [] } = useQuery({
    queryKey: ["lga"],
    queryFn: getLGAs,
    enabled: open && destination === "other",
  })
  const { data: otherSchools = [], isLoading: otherLoading } = useQuery({
    queryKey: ["schools-for-merge", otherLga],
    queryFn: () => getSchoolsForMerge(otherLga as number),
    enabled: open && destination === "other" && otherLga !== null,
  })

  const filtered = useMemo(() => bySearch(schools, search), [schools, search])
  const otherFiltered = useMemo(() => bySearch(otherSchools, otherSearch), [otherSchools, otherSearch])
  const otherLgas = lgas.filter((item) => item.id !== lga)
  const otherLgaName = lgas.find((item) => item.id === otherLga)?.name

  const across = destination === "other"
  const target = across ? otherKeeper : keeper
  const sources = [...selected].filter((id) => across || id !== keeper)

  function refresh() {
    for (const key of ["school", "schools-for-merge", "schools-for-stats", "students", "students-summary"]) {
      queryClient.invalidateQueries({ queryKey: [key] })
    }
    setSelected(new Set())
    setKeeper(null)
    setOtherKeeper(null)
  }

  const merge = useMutation({
    mutationFn: ({ force, ids }: { force?: boolean; ids?: number[] }) =>
      mergeSchools({
        into_id: target as number,
        from_ids: ids ?? sources,
        across_lgas: across,
        force,
      }),
    onSuccess: refresh,
  })
  const move = useMutation({
    mutationFn: () => moveSchool(sources[0], otherLga as number),
    onSuccess: refresh,
  })
  const mergeResult = merge.data as MergeSchoolsResult | undefined
  const moveResult = move.data as MoveSchoolResult | undefined
  const busy = merge.isPending || move.isPending

  function resetResults() {
    merge.reset()
    move.reset()
  }

  function toggle(id: number) {
    setSelected((previous) => {
      const next = new Set(previous)
      if (next.has(id)) {
        next.delete(id)
        if (keeper === id) setKeeper(null)
      } else {
        next.add(id)
      }
      return next
    })
    resetResults()
  }

  function handleOpenChange(next: boolean) {
    setOpen(next)
    if (!next) {
      setSelected(new Set())
      setKeeper(null)
      setSearch("")
      setDestination("here")
      setOtherLga(null)
      setOtherSearch("")
      setOtherKeeper(null)
      resetResults()
    }
  }

  const ready = Boolean(lga) && Boolean(cohort)
  const canMerge = ready && target !== null && sources.length >= 1 && !busy
  const canMove = ready && across && otherLga !== null && sources.length === 1 && !busy

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex h-11 items-center gap-2 rounded-full border border-sidebar bg-white px-5 text-sm font-medium text-sidebar hover:bg-sidebar/5"
      >
        <GitMerge className="size-4" />
        Merge Schools
      </button>

      <DialogPopup className="flex max-h-[90vh] flex-col overflow-hidden">
        <DialogTitle>Merge or move schools</DialogTitle>
        <DialogDescription>
          Tick the schools, then choose where they go: one of them, or a school in
          another LGA. Students, attendance, registers and payments move onto the
          school you keep, and the others are deleted. A school entered under the
          wrong LGA can also be moved there whole.
        </DialogDescription>

        <div className="mt-4 space-y-3 overflow-y-auto">
          {!ready && (
            <div className="flex items-center gap-2 rounded-lg bg-amber-50 p-3 text-sm text-amber-700">
              <AlertCircle className="size-4 shrink-0" />
              Select an LGA and a cohort on the page first.
            </div>
          )}

          {ready && (
            <>
              <div className="rounded-lg bg-muted/30 p-2 text-xs text-muted-foreground">
                LGA: <span className="font-semibold text-foreground">{lgaName ?? lga}</span>
                {" · "}Cohort: <span className="font-semibold text-foreground">{cohortName ?? cohort}</span>
              </div>

              <SearchBox value={search} onChange={setSearch} />
              <div className="max-h-[30vh] overflow-y-auto rounded-xl border border-border/60">
                <SchoolRows
                  schools={filtered}
                  isLoading={isLoading}
                  checked={selected}
                  onCheck={toggle}
                  keeper={across ? null : keeper}
                  onKeep={(id) => {
                    setDestination("here")
                    setKeeper(id)
                    resetResults()
                  }}
                  keepNeedsCheck
                  radioName="keeper"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="font-medium text-muted-foreground">Keep</span>
                <div className="inline-flex rounded-lg border border-border/60 p-0.5">
                  {(
                    [
                      ["here", `a school in ${lgaName ?? "this LGA"}`],
                      ["other", "a school in another LGA"],
                    ] as const
                  ).map(([value, label]) => (
                    <button
                      key={value}
                      type="button"
                      aria-pressed={destination === value}
                      onClick={() => {
                        setDestination(value)
                        resetResults()
                      }}
                      className={`rounded-md px-3 py-1 font-medium transition-colors ${
                        destination === value
                          ? "bg-foreground text-background"
                          : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              {across && (
                <div className="space-y-2 rounded-xl border border-dashed border-sidebar/40 p-3">
                  <FilterSelect
                    placeholder="LGA the schools belong to"
                    items={otherLgas.map((item) => item.name)}
                    value={otherLgaName}
                    onValueChange={(name) => {
                      setOtherLga(otherLgas.find((item) => item.name === name)?.id ?? null)
                      setOtherKeeper(null)
                      resetResults()
                    }}
                  />
                  {otherLga !== null && (
                    <>
                      <SearchBox value={otherSearch} onChange={setOtherSearch} />
                      <div className="max-h-[25vh] overflow-y-auto rounded-xl border border-border/60">
                        <SchoolRows
                          schools={otherFiltered}
                          isLoading={otherLoading}
                          keeper={otherKeeper}
                          onKeep={(id) => {
                            setOtherKeeper(id)
                            resetResults()
                          }}
                          keepNeedsCheck={false}
                          radioName="other-keeper"
                        />
                      </div>
                      <p className="text-xs text-muted-foreground">
                        {otherLgaName} doesn't have the school? Tick just that one school
                        above and move it to {otherLgaName} instead.
                      </p>
                    </>
                  )}
                </div>
              )}

              {mergeResult && (
                <div className="space-y-2 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-700">
                  <p className="flex items-center gap-2 font-medium">
                    <CheckCircle className="size-4 shrink-0" />
                    Merged {mergeResult.merged} school(s): {mergeResult.moved} student(s) moved.
                  </p>
                  {mergeResult.skipped.length > 0 && (
                    <div className="space-y-1 text-xs text-amber-700">
                      <p className="font-medium">{mergeResult.skipped.length} not merged:</p>
                      <ul className="list-disc pl-5">
                        {mergeResult.skipped.map((item) => (
                          <li key={String(item.from_id)}>{item.error}</li>
                        ))}
                      </ul>
                      {mergeResult.skipped.some((item) => item.error.includes("cohort")) && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            merge.mutate({
                              force: true,
                              ids: mergeResult.skipped.map((item) => Number(item.from_id)),
                            })
                          }
                          className="rounded-full border border-amber-600 px-3 py-1 font-medium text-amber-700 hover:bg-amber-100"
                        >
                          Merge them anyway
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )}

              {moveResult && (
                <div className="flex items-center gap-2 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-700">
                  <CheckCircle className="size-4 shrink-0" />
                  Moved {moveResult.name} from {moveResult.from_lga.name} to {moveResult.lga.name},
                  with its {moveResult.students} student(s).
                </div>
              )}

              {(merge.isError || move.isError) && (
                <div className="flex items-center gap-2 rounded-lg bg-red-50 p-3 text-sm text-red-700">
                  <AlertCircle className="size-4 shrink-0" />
                  {errorText(merge.error ?? move.error)}
                </div>
              )}
            </>
          )}
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-border/60 pt-3">
          <span className="text-xs text-muted-foreground">
            {target === null
              ? "Choose the school to keep"
              : `${sources.length} school(s) will merge into the kept one`}
          </span>
          <div className="flex flex-wrap gap-3">
            <DialogClose className="inline-flex h-10 items-center rounded-full border border-border px-6 text-sm font-medium text-muted-foreground hover:bg-muted/50">
              Close
            </DialogClose>
            {across && (
              <button
                type="button"
                disabled={!canMove}
                onClick={() => move.mutate()}
                className="inline-flex h-10 items-center gap-2 rounded-full border border-sidebar px-5 text-sm font-medium text-sidebar hover:bg-sidebar/5 disabled:opacity-40"
              >
                <MoveRight className="size-4" />
                {move.isPending ? "Moving…" : `Move school to ${otherLgaName ?? "LGA"}`}
              </button>
            )}
            <PrimaryButton
              className="h-10 w-auto px-6"
              disabled={!canMerge}
              onClick={() => merge.mutate({})}
            >
              {merge.isPending ? "Merging…" : "Merge"}
            </PrimaryButton>
          </div>
        </div>
      </DialogPopup>
    </Dialog>
  )
}
