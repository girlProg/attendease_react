import { useState } from "react"
import { AlertCircle, Info } from "lucide-react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"

import { Button } from "@workspace/ui/components/button"
import { QueryError } from "@/components/query-error"
import { useLogVisit } from "@/hooks/use-log-visit"
import { getCohorts } from "@/api/attendance"
import { Dialog, DialogPopup, DialogTitle } from "@workspace/ui/components/dialog"
import { useProtectedImage } from "@/hooks/use-protected-image"
import {
  downloadKoboDifferences,
  downloadRefusedPictures,
  getLatestCopies,
  getPictureCopy,
  savePictureOptions,
  startPictureCopy,
  startKoboRecords,
  startPictureSearch,
  stopKoboRecords,
  stopPictureCopy,
  stopPictureSearch,
  tryPictureOptions,
  type CopiedPicture,
  type PictureCopyRun,
  type PictureCopyState,
  type PictureFormat,
  type PictureKind,
  type PictureOptionChanges,
  type PictureOutcome,
} from "@/api/picture-copy"

const QUERY_KEY = ["picture-copy"]
const WHILE_COPYING_MS = 3000
const OTHERWISE_MS = 20000
const OUTCOMES: PictureOutcome[] = ["downloaded", "failed", "refused", "skipped"]

const KIND_NAMES: Record<PictureKind, string> = {
  student: "Student photos",
  caregiver: "Caregiver photos",
  consent: "Consent forms",
}

function size(bytes: number): string {
  if (bytes >= 1e9) return `${(bytes / 1e9).toFixed(1)} GB`
  if (bytes >= 1e6) return `${(bytes / 1e6).toFixed(1)} MB`
  return `${Math.round(bytes / 1e3)} KB`
}

function duration(seconds: number): string {
  if (seconds < 90) return "about a minute"
  if (seconds < 5400) return `about ${Math.round(seconds / 60)} minutes`
  return `about ${(seconds / 3600).toFixed(1)} hours`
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
 * The forms' pictures (student, caregiver, signed consent form) copied from
 * Kobo onto this server: how many are here, how they are saved, and the copy
 * in progress. Superusers only; starting, stopping and changing the options
 * go to the activity log.
 */
export function PictureSettingsPage() {
  useLogVisit("Settings", "Visited Picture Settings")
  const state = useQuery({
    queryKey: QUERY_KEY,
    queryFn: getPictureCopy,
    refetchInterval: (query) =>
      query.state.data?.run?.in_progress ||
      query.state.data?.search?.in_progress ||
      query.state.data?.records?.run?.in_progress
        ? WHILE_COPYING_MS
        : OTHERWISE_MS,
  })

  if (state.isError) return <QueryError />
  if (!state.data) return null
  return (
    <div className="space-y-5">
      <SummarySection state={state.data} />
      <SearchSection state={state.data} />
      <RecordsSection state={state.data} />
      <CopySection state={state.data} />
      <LatestSection state={state.data} />
      <OptionsSection key={state.data.options.updated_at ?? "new"} state={state.data} />
    </div>
  )
}

function Bar({ done, total }: { done: number; total: number }) {
  const percent = total ? Math.min(100, (done / total) * 100) : 0
  return (
    <div
      className="h-2 w-full overflow-hidden rounded-full bg-muted"
      role="progressbar"
      aria-valuenow={Math.round(percent)}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      <div className="h-full rounded-full bg-emerald-600 transition-all" style={{ width: `${percent}%` }} />
    </div>
  )
}

function SummarySection({ state }: { state: PictureCopyState }) {
  const { summary } = state
  const refused = state.choices.kinds.reduce((sum, kind) => sum + summary.kinds[kind].refused, 0)

  return (
    <section className="space-y-4 rounded-2xl border bg-white p-5">
      <h2 className="font-semibold">Pictures on this server</h2>
      <div className="grid gap-3 sm:grid-cols-3">
        {state.choices.kinds.map((kind) => {
          const figures = summary.kinds[kind]
          return (
            <div key={kind} className="space-y-2 rounded-xl border p-4">
              <p className="text-sm text-muted-foreground">{KIND_NAMES[kind]}</p>
              <p className="text-2xl font-bold">
                {figures.copied.toLocaleString()}
                <span className="text-sm font-normal text-muted-foreground">
                  {" "}
                  of {figures.linked.toLocaleString()} copied
                </span>
              </p>
              <Bar done={figures.copied} total={figures.linked} />
              <p className="text-sm text-muted-foreground">
                {figures.left.toLocaleString()} left on Kobo
                {figures.refused > 0 && ` · ${figures.refused.toLocaleString()} Kobo refused`}
                {figures.found_on_kobo > 0 &&
                  ` · ${figures.found_on_kobo.toLocaleString()} found on Kobo again`}
                {summary.used_bytes[kind] > 0 && ` · ${size(summary.used_bytes[kind])}`}
              </p>
            </div>
          )
        })}
      </div>
      <p className="text-sm">
        The pictures use {size(summary.used_total_bytes)}. {size(summary.free_bytes)} is free on
        this server, of {size(summary.disk_bytes)}. Space is measured once a minute.
      </p>
      {refused > 0 && (
        <div className="flex flex-wrap items-center gap-3">
          <p className="flex items-center gap-2 text-sm text-destructive">
            <AlertCircle className="size-4" />
            Kobo refused {refused.toLocaleString()} pictures: they are in a Kobo account not added
            here, or were deleted on Kobo.
          </p>
          <Button variant="outline" onClick={() => downloadRefusedPictures()}>
            Download the list
          </Button>
        </div>
      )}
    </section>
  )
}

/**
 * Older links stop working when Kobo changes its addresses. A search reads
 * every form the Kobo accounts hold and finds each picture again by its file
 * name, so the copy below can fetch it, and each student gets their Kobo ID.
 */
function SearchSection({ state }: { state: PictureCopyState }) {
  const queryClient = useQueryClient()
  const { search } = state
  const start = useMutation({
    mutationFn: startPictureSearch,
    onSuccess: (newState) => queryClient.setQueryData(QUERY_KEY, newState),
  })
  const stop = useMutation({
    mutationFn: stopPictureSearch,
    onSuccess: (newState) => queryClient.setQueryData(QUERY_KEY, newState),
  })
  const inProgress = Boolean(search?.in_progress)
  const formsRead = search?.forms.filter((form) => form.done).length ?? 0
  const submissions = search?.forms.reduce((sum, form) => sum + form.submissions, 0) ?? 0
  const read = search?.forms.reduce((sum, form) => sum + form.read, 0) ?? 0
  const found = (outcome: "found" | "ambiguous") =>
    state.choices.kinds.reduce((sum, kind) => sum + (search?.counts[kind]?.[outcome] ?? 0), 0)
  const heading = search && {
    queued: "Starting the search…",
    running: search.forms.length ? "Reading the forms on Kobo" : "Asking Kobo for its forms…",
    stopping: "Stopping…",
    stopped: "The last search was stopped",
    finished: "The last search finished",
  }[search.status]

  return (
    <section className="space-y-4 rounded-2xl border bg-white p-5">
      <h2 className="font-semibold">Find the pictures on Kobo</h2>
      <p className="flex items-start gap-2 text-sm text-muted-foreground">
        <Info className="mt-0.5 size-4 shrink-0" />
        Kobo has changed where it keeps older pictures, so their saved links no longer open. This
        reads every form in your Kobo accounts and finds each picture again by its file name. The
        copy below then fetches it from there, and each student is given their Kobo form and
        submission ID. Run it before copying; it can be run again at any time.
      </p>
      {search && (
        <div className="space-y-3 rounded-xl border p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="font-medium">{heading}</p>
              <p className="text-sm text-muted-foreground">
                Started {new Date(search.started_at).toLocaleString()}
                {search.started_by ? ` by ${search.started_by}` : ""}
              </p>
            </div>
            {(search.status === "queued" || search.status === "running") && (
              <Button variant="outline" disabled={stop.isPending} onClick={() => stop.mutate()}>
                Stop
              </Button>
            )}
          </div>
          {search.note && (
            <p className="flex items-center gap-2 text-sm text-destructive">
              <AlertCircle className="size-4" />
              {search.note}
            </p>
          )}
          {search.forms.length > 0 && (
            <>
              <Bar done={read} total={submissions} />
              <p className="text-sm">
                {formsRead} of {search.forms.length} forms read · {read.toLocaleString()} of{" "}
                {submissions.toLocaleString()} submissions · {found("found").toLocaleString()}{" "}
                pictures found
                {found("ambiguous") > 0 &&
                  ` · ${found("ambiguous").toLocaleString()} left out (the same file name in two submissions)`}
                {search.status === "finished" &&
                  ` · ${search.students_linked.toLocaleString()} students given their Kobo ID`}
              </p>
              {inProgress && (
                <p className="text-sm text-muted-foreground">
                  You can leave this page; the search carries on.
                </p>
              )}
              <div className="max-h-64 overflow-y-auto rounded-lg border">
                <table className="w-full text-sm">
                  <thead className="sticky top-0 bg-muted text-left text-xs text-muted-foreground">
                    <tr>
                      <th className="px-3 py-2 font-medium">Form</th>
                      <th className="px-3 py-2 text-right font-medium">Read</th>
                      <th className="px-3 py-2 text-right font-medium">Pictures found</th>
                      <th className="px-3 py-2 font-medium">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {search.forms.map((form) => (
                      <tr key={form.uid} className="border-t">
                        <td className="px-3 py-2">{form.name || form.uid}</td>
                        <td className="px-3 py-2 text-right">
                          {form.read.toLocaleString()} of {form.submissions.toLocaleString()}
                        </td>
                        <td className="px-3 py-2 text-right">{form.found.toLocaleString()}</td>
                        <td className="px-3 py-2">
                          {form.error ? (
                            <span className="text-destructive">{form.error}</span>
                          ) : form.done ? (
                            "Read"
                          ) : form.read > 0 ? (
                            "Reading…"
                          ) : (
                            "Waiting"
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      )}
      {start.isError && (
        <p className="text-sm text-destructive">
          {errorText(start.error, "The search could not be started.")}
        </p>
      )}
      {!inProgress && (
        <Button disabled={start.isPending} onClick={() => start.mutate()}>
          {search ? "Search again" : "Find the pictures"}
        </Button>
      )}
    </section>
  )
}

/**
 * The old system kept only part of what the form collected. Once a search has
 * tied students to their Kobo submissions, this reads each one whole: the
 * record is kept, the caregiver picture and consent form links are saved for
 * the copy, and what is empty on the MIS is filled. The MIS is never changed.
 */
function RecordsSection({ state }: { state: PictureCopyState }) {
  const queryClient = useQueryClient()
  const { records } = state
  const { run } = records
  const start = useMutation({
    mutationFn: startKoboRecords,
    onSuccess: (newState) => queryClient.setQueryData(QUERY_KEY, newState),
  })
  const stop = useMutation({
    mutationFn: stopKoboRecords,
    onSuccess: (newState) => queryClient.setQueryData(QUERY_KEY, newState),
  })
  const inProgress = Boolean(run?.in_progress)
  const heading = run && {
    queued: "Starting…",
    running: "Reading the records on Kobo",
    stopping: "Stopping…",
    stopped: "The last reading was stopped",
    finished: "The last reading finished",
  }[run.status]
  const fields = run ? Object.entries(run.counts.fields).sort((one, other) => other[1] - one[1]) : []

  return (
    <section className="space-y-4 rounded-2xl border bg-white p-5">
      <h2 className="font-semibold">Read the records from Kobo</h2>
      <p className="flex items-start gap-2 text-sm text-muted-foreground">
        <Info className="mt-0.5 size-4 shrink-0" />
        The old system kept only part of what the enrolment form collected. This reads the Kobo
        record of every student the search above tied to one, and keeps all of it. Where a
        caregiver picture or consent form has no link here, the link is saved so the copy below
        can fetch it. What is empty here (the visit, GPS, the caregiver's details) is filled.
        Nothing already on the MIS is changed: where the two differ, it is counted and listed.
      </p>
      <p className="text-sm">
        {records.saved.toLocaleString()} of {records.tied.toLocaleString()} students tied to a
        Kobo record have been read
        {records.differ > 0 &&
          ` · ${records.differ.toLocaleString()} differ from the MIS in some way`}
      </p>
      {run && (
        <div className="space-y-3 rounded-xl border p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="font-medium">{heading}</p>
              <p className="text-sm text-muted-foreground">
                Started {new Date(run.started_at).toLocaleString()}
                {run.started_by ? ` by ${run.started_by}` : ""}
              </p>
            </div>
            {(run.status === "queued" || run.status === "running") && (
              <Button variant="outline" disabled={stop.isPending} onClick={() => stop.mutate()}>
                Stop
              </Button>
            )}
          </div>
          <Bar
            done={run.counts.saved}
            total={run.forms.reduce((sum, form) => sum + form.students, 0)}
          />
          <p className="text-sm">
            {run.counts.saved.toLocaleString()} records kept ·{" "}
            {run.counts.links.caregiver.toLocaleString()} caregiver picture links saved ·{" "}
            {run.counts.links.consent.toLocaleString()} consent form links saved ·{" "}
            {run.counts.filled.toLocaleString()} students had something filled ·{" "}
            {run.counts.differ.toLocaleString()} differ from the MIS
          </p>
          {inProgress && (
            <p className="text-sm text-muted-foreground">
              You can leave this page; the reading carries on.
            </p>
          )}
          <div className="max-h-64 overflow-y-auto rounded-lg border">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-muted text-left text-xs text-muted-foreground">
                <tr>
                  <th className="px-3 py-2 font-medium">Form</th>
                  <th className="px-3 py-2 text-right font-medium">Students tied</th>
                  <th className="px-3 py-2 text-right font-medium">Submissions read</th>
                  <th className="px-3 py-2 font-medium">Status</th>
                </tr>
              </thead>
              <tbody>
                {run.forms.map((form) => (
                  <tr key={form.uid} className="border-t">
                    <td className="px-3 py-2">{form.name || form.uid}</td>
                    <td className="px-3 py-2 text-right">{form.students.toLocaleString()}</td>
                    <td className="px-3 py-2 text-right">{form.read.toLocaleString()}</td>
                    <td className="px-3 py-2">
                      {form.error ? (
                        <span className="text-destructive">{form.error}</span>
                      ) : form.done ? (
                        "Read"
                      ) : form.read > 0 ? (
                        "Reading…"
                      ) : (
                        "Waiting"
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {fields.length > 0 && (
            <div className="space-y-2">
              <p className="text-sm font-medium">Where Kobo and the MIS differ</p>
              <ul className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
                {fields.map(([field, count]) => (
                  <li key={field} className="flex justify-between gap-3">
                    <span>{field}</span>
                    <span className="font-medium">{count.toLocaleString()}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
      {start.isError && (
        <p className="text-sm text-destructive">
          {errorText(start.error, "The reading could not be started.")}
        </p>
      )}
      <div className="flex flex-wrap gap-3">
        {!inProgress && (
          <Button disabled={start.isPending || records.tied === 0} onClick={() => start.mutate()}>
            {run ? "Read again" : "Read the records"}
          </Button>
        )}
        {records.differ > 0 && (
          <Button variant="outline" onClick={() => downloadKoboDifferences()}>
            Download the differences
          </Button>
        )}
      </div>
    </section>
  )
}

function done(run: PictureCopyRun): number {
  return run.kinds.reduce(
    (sum, kind) => sum + OUTCOMES.reduce((inner, outcome) => inner + run.counts[kind][outcome], 0),
    0
  )
}

function count(run: PictureCopyRun, outcome: PictureOutcome): number {
  return run.kinds.reduce((sum, kind) => sum + run.counts[kind][outcome], 0)
}

function RunCard({ run }: { run: PictureCopyRun }) {
  const queryClient = useQueryClient()
  const stop = useMutation({
    mutationFn: stopPictureCopy,
    onSuccess: (state) => queryClient.setQueryData(QUERY_KEY, state),
  })
  const total = run.kinds.reduce((sum, kind) => sum + run.totals[kind], 0)
  const finished = done(run)
  const seconds =
    (new Date(run.finished_at ?? run.updated_at).getTime() - new Date(run.started_at).getTime()) /
    1000
  const each = finished && seconds > 0 ? seconds / finished : 0
  const heading = {
    queued: "Starting the copy…",
    running: "Copying pictures",
    stopping: "Stopping…",
    stopped: "The last copy was stopped",
    finished: "The last copy finished",
  }[run.status]

  return (
    <div className="space-y-3 rounded-xl border p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="font-medium">{heading}</p>
          <p className="text-sm text-muted-foreground">
            {run.kinds.map((kind) => KIND_NAMES[kind]).join(", ")} ·{" "}
            {run.cohort_name ? `Cohort ${run.cohort_name}` : "every cohort"}
            {run.redo ? " · copying again what was already here" : ""}
            {run.limit ? ` · only the first ${run.limit.toLocaleString()} of each kind` : ""} · started{" "}
            {new Date(run.started_at).toLocaleString()}{" "}
            {run.automatic ? "by the nightly copy" : run.started_by ? `by ${run.started_by}` : ""}
          </p>
        </div>
        {(run.status === "queued" || run.status === "running") && (
          <Button variant="outline" disabled={stop.isPending} onClick={() => stop.mutate()}>
            Stop
          </Button>
        )}
      </div>
      <Bar done={finished} total={total} />
      <p className="text-sm">
        {finished.toLocaleString()} of {total.toLocaleString()} ·{" "}
        {count(run, "downloaded").toLocaleString()} copied ·{" "}
        {count(run, "refused").toLocaleString()} Kobo refused ·{" "}
        {count(run, "failed").toLocaleString()} failed
        {count(run, "skipped") > 0 && ` · ${count(run, "skipped").toLocaleString()} empty`}
      </p>
      {run.in_progress && each > 0 && (
        <p className="text-sm text-muted-foreground">
          {Math.round(60 / each).toLocaleString()} a minute · {duration((total - finished) * each)}{" "}
          left. You can leave this page; the copy carries on.
        </p>
      )}
      {!run.in_progress && count(run, "failed") > 0 && (
        <p className="text-sm text-muted-foreground">
          A failed picture is usually Kobo being slow. Start the copy again and it is tried again.
        </p>
      )}
    </div>
  )
}

function CopySection({ state }: { state: PictureCopyState }) {
  const queryClient = useQueryClient()
  const cohorts = useQuery({ queryKey: ["cohorts"], queryFn: getCohorts })
  const [kinds, setKinds] = useState<PictureKind[]>(state.choices.kinds)
  const [cohort, setCohort] = useState("")
  const [redo, setRedo] = useState(false)
  const [onlyFirst, setOnlyFirst] = useState("")
  const limit = onlyFirst.trim() ? Number(onlyFirst) : null
  const limitIsWrong = limit !== null && (!Number.isInteger(limit) || limit < 1)
  const start = useMutation({
    mutationFn: () =>
      startPictureCopy({ kinds, cohort: cohort ? Number(cohort) : null, redo, limit }),
    onSuccess: (newState) => queryClient.setQueryData(QUERY_KEY, newState),
  })
  const inProgress = Boolean(state.run?.in_progress)

  return (
    <section className="space-y-4 rounded-2xl border bg-white p-5">
      <h2 className="font-semibold">Copy from Kobo</h2>
      {state.run && <RunCard run={state.run} />}
      {!inProgress && (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-x-6 gap-y-2">
            {state.choices.kinds.map((kind) => (
              <label key={kind} className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={kinds.includes(kind)}
                  onChange={(event) =>
                    setKinds(
                      event.target.checked
                        ? [...kinds, kind]
                        : kinds.filter((chosen) => chosen !== kind)
                    )
                  }
                />
                {KIND_NAMES[kind]}
              </label>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
            <label className="flex items-center gap-2 text-sm">
              Cohort
              <select
                aria-label="Cohort"
                className="h-10 rounded-lg border bg-white px-3 text-sm"
                value={cohort}
                onChange={(event) => setCohort(event.target.value)}
              >
                <option value="">Every cohort</option>
                {cohorts.data?.map((item) => (
                  <option key={item.id} value={String(item.id)}>
                    Cohort {item.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex items-center gap-2 text-sm">
              Only the first
              <input
                type="number"
                min={1}
                aria-label="Only the first"
                placeholder="all"
                className="h-10 w-24 rounded-lg border bg-white px-3 text-sm"
                value={onlyFirst}
                onChange={(event) => setOnlyFirst(event.target.value)}
              />
              of each kind
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={redo}
                onChange={(event) => setRedo(event.target.checked)}
              />
              Copy again the ones already here, with the options below
            </label>
          </div>
          {redo && (
            <p className="flex items-start gap-2 text-sm text-muted-foreground">
              <Info className="mt-0.5 size-4 shrink-0" />
              Each picture is fetched from Kobo again, so nothing is squeezed twice. A picture Kobo
              no longer has keeps the copy already here.
            </p>
          )}
          {start.isError && (
            <p className="text-sm text-destructive">
              {errorText(start.error, "The copy could not be started.")}
            </p>
          )}
          <Button
            disabled={kinds.length === 0 || limitIsWrong || start.isPending}
            onClick={() => start.mutate()}
          >
            Start copying
          </Button>
        </div>
      )}
    </section>
  )
}

const KIND_LABELS: Record<PictureKind, string> = {
  student: "Student photo",
  caregiver: "Caregiver photo",
  consent: "Consent form",
}

/** A saved copy, fetched with the sign-in; `bytes` refetches one copied again. */
function useCopiedPicture(copy: CopiedPicture) {
  return useProtectedImage("/picture-copy/picture/", true, {
    kind: copy.kind,
    id: String(copy.id),
    saved: String(copy.bytes),
  })
}

function saved(copy: CopiedPicture): string {
  return `${copy.width} × ${copy.height} · ${size(copy.bytes)} · ${copy.format}`
}

function CopyTile({ copy, onOpen }: { copy: CopiedPicture; onOpen: () => void }) {
  const picture = useCopiedPicture(copy)
  return (
    <button
      type="button"
      onClick={onOpen}
      className="overflow-hidden rounded-xl border text-left hover:border-foreground"
    >
      <div className="flex aspect-square items-center justify-center bg-muted">
        {picture.data ? (
          <img src={picture.data} alt="" className="size-full object-cover" />
        ) : (
          <span className="text-xs text-muted-foreground">
            {picture.isError ? "Could not be opened" : "Loading…"}
          </span>
        )}
      </div>
      <div className="space-y-0.5 p-2 text-xs">
        <p className="truncate font-medium">{copy.student}</p>
        <p className="text-muted-foreground">
          {copy.beneficiary_id} · {KIND_LABELS[copy.kind]}
        </p>
        <p className="text-muted-foreground">{saved(copy)}</p>
      </div>
    </button>
  )
}

function CopyDialog({ copy, onClose }: { copy: CopiedPicture; onClose: () => void }) {
  const picture = useCopiedPicture(copy)
  return (
    <Dialog open onOpenChange={(isOpen) => !isOpen && onClose()}>
      <DialogPopup className="max-h-[95vh] max-w-5xl overflow-y-auto">
        <DialogTitle>
          {copy.student} · {KIND_LABELS[copy.kind]}
        </DialogTitle>
        <p className="mt-1 text-sm text-muted-foreground">
          {copy.beneficiary_id} · {copy.cohort} · saved as {saved(copy)}
        </p>
        {/* Shown at its own size, not stretched, so what you see is what was saved. */}
        <div className="mt-4 overflow-auto rounded-lg border bg-muted">
          {picture.data && <img src={picture.data} alt="" className="mx-auto max-w-none" />}
        </div>
      </DialogPopup>
    </Dialog>
  )
}

/** The newest copies, as saved on this server, to judge how they came out. */
function LatestSection({ state }: { state: PictureCopyState }) {
  const [open, setOpen] = useState<CopiedPicture | null>(null)
  const copied = state.run ? count(state.run, "downloaded") : 0
  const latest = useQuery({
    // Asked again as a copy brings more in.
    queryKey: [...QUERY_KEY, "latest", state.run?.id, copied],
    queryFn: getLatestCopies,
    placeholderData: (previous) => previous,
  })
  if (!latest.data?.length) return null
  return (
    <section className="space-y-4 rounded-2xl border bg-white p-5">
      <h2 className="font-semibold">Latest copies</h2>
      <p className="text-sm text-muted-foreground">
        The last {latest.data.length} pictures copied, exactly as they are saved here. Click one
        to see it at its full size.
      </p>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {latest.data.map((copy) => (
          <CopyTile key={`${copy.kind}-${copy.id}`} copy={copy} onOpen={() => setOpen(copy)} />
        ))}
      </div>
      {open && <CopyDialog copy={open} onClose={() => setOpen(null)} />}
    </section>
  )
}

function SizeChoice({
  label,
  value,
  sizes,
  onChange,
}: {
  label: string
  value: number | null
  sizes: number[]
  onChange: (value: number | null) => void
}) {
  return (
    <label className="space-y-1 text-sm">
      <span className="block text-xs text-muted-foreground">{label}</span>
      <select
        aria-label={label}
        className="h-10 w-full rounded-lg border bg-white px-3 text-sm"
        value={value ?? ""}
        onChange={(event) => onChange(event.target.value ? Number(event.target.value) : null)}
      >
        <option value="">As they arrive</option>
        {sizes.map((pixels) => (
          <option key={pixels} value={pixels}>
            {pixels} pixels
          </option>
        ))}
      </select>
    </label>
  )
}

function QualityChoice({
  label,
  value,
  lowest,
  highest,
  onChange,
}: {
  label: string
  value: number
  lowest: number
  highest: number
  onChange: (value: number) => void
}) {
  return (
    <label className="space-y-1 text-sm">
      <span className="block text-xs text-muted-foreground">
        {label}: {value}
      </span>
      <input
        type="range"
        aria-label={label}
        className="h-10 w-full"
        min={lowest}
        max={highest}
        step={5}
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
      />
    </label>
  )
}

function OptionsSection({ state }: { state: PictureCopyState }) {
  const queryClient = useQueryClient()
  const { choices } = state
  const [draft, setDraft] = useState<Required<PictureOptionChanges>>({
    format: state.options.format,
    longest_side: state.options.longest_side,
    quality: state.options.quality,
    consent_separate: state.options.consent_separate,
    consent_longest_side: state.options.consent_longest_side,
    consent_quality: state.options.consent_quality,
    nightly: state.options.nightly,
  })
  const [tryKind, setTryKind] = useState<PictureKind>("student")
  const change = (changes: PictureOptionChanges) => setDraft({ ...draft, ...changes })
  const unsaved = (Object.keys(draft) as (keyof typeof draft)[]).some(
    (field) => draft[field] !== state.options[field]
  )
  const webp = draft.format === "webp"
  const ownConsent = tryKind === "consent" && draft.consent_separate
  const save = useMutation({
    mutationFn: () => savePictureOptions(draft),
    onSuccess: (newState) => queryClient.setQueryData(QUERY_KEY, newState),
  })
  const preview = useMutation({
    mutationFn: () =>
      tryPictureOptions({
        kind: tryKind,
        format: draft.format,
        longest_side: ownConsent ? draft.consent_longest_side : draft.longest_side,
        quality: ownConsent ? draft.consent_quality : draft.quality,
      }),
  })

  return (
    <section className="space-y-4 rounded-2xl border bg-white p-5">
      <h2 className="font-semibold">How pictures are saved</h2>
      <p className="flex items-start gap-2 text-sm text-muted-foreground">
        <Info className="mt-0.5 size-4 shrink-0" />
        These apply to pictures copied from now on. A picture is never made larger than it arrives.
        Lower quality and a smaller size take less space; try them on real pictures before saving.
      </p>
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="space-y-1 text-sm">
          <span className="block text-xs text-muted-foreground">Format</span>
          <select
            aria-label="Format"
            className="h-10 w-full rounded-lg border bg-white px-3 text-sm"
            value={draft.format}
            onChange={(event) => change({ format: event.target.value as PictureFormat })}
          >
            <option value="webp">WebP (smaller)</option>
            <option value="original">As they come from Kobo</option>
          </select>
        </label>
        {webp && (
          <>
            <SizeChoice
              label="Largest size"
              value={draft.longest_side}
              sizes={choices.longest_sides}
              onChange={(longest_side) => change({ longest_side })}
            />
            <QualityChoice
              label="Quality"
              value={draft.quality}
              lowest={choices.lowest_quality}
              highest={choices.highest_quality}
              onChange={(quality) => change({ quality })}
            />
          </>
        )}
      </div>
      {webp && (
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={draft.consent_separate}
            onChange={(event) => change({ consent_separate: event.target.checked })}
          />
          Consent forms have their own setting, so the writing stays sharp
        </label>
      )}
      {webp && draft.consent_separate && (
        <div className="grid gap-3 sm:grid-cols-3">
          <SizeChoice
            label="Consent form largest size"
            value={draft.consent_longest_side}
            sizes={choices.longest_sides}
            onChange={(consent_longest_side) => change({ consent_longest_side })}
          />
          <QualityChoice
            label="Consent form quality"
            value={draft.consent_quality}
            lowest={choices.lowest_quality}
            highest={choices.highest_quality}
            onChange={(consent_quality) => change({ consent_quality })}
          />
        </div>
      )}
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={draft.nightly}
          onChange={(event) => change({ nightly: event.target.checked })}
        />
        Copy the pictures of new students every night
      </label>
      {save.isError && (
        <p className="text-sm text-destructive">
          {errorText(save.error, "The options could not be saved.")}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <Button disabled={!unsaved || save.isPending} onClick={() => save.mutate()}>
          Save
        </Button>
        <select
          aria-label="Pictures to try on"
          className="h-10 rounded-lg border bg-white px-3 text-sm"
          value={tryKind}
          onChange={(event) => setTryKind(event.target.value as PictureKind)}
        >
          {choices.kinds.map((kind) => (
            <option key={kind} value={kind}>
              {KIND_NAMES[kind]}
            </option>
          ))}
        </select>
        <Button variant="outline" disabled={preview.isPending} onClick={() => preview.mutate()}>
          {preview.isPending ? "Fetching from Kobo…" : "Try on real pictures"}
        </Button>
        {state.options.updated_by && (
          <p className="text-sm text-muted-foreground">
            Last changed by {state.options.updated_by}
          </p>
        )}
      </div>
      {preview.isError && (
        <p className="text-sm text-destructive">
          {errorText(preview.error, "The pictures could not be fetched.")}
        </p>
      )}
      {preview.data && (
        <div className="space-y-3 rounded-xl border p-4">
          <p className="text-sm">
            About {size(preview.data.average_after_bytes)} a picture, so{" "}
            {size(preview.data.estimated_total_bytes)} for all{" "}
            {preview.data.linked.toLocaleString()} {KIND_NAMES[preview.data.kind].toLowerCase()}.
            Nothing was saved.
          </p>
          {preview.data.pictures.map((picture, index) => (
            <div key={index} className="grid gap-3 sm:grid-cols-2">
              <figure className="space-y-1">
                <img src={picture.before} alt="As it came from Kobo" className="w-full rounded-lg" />
                <figcaption className="text-xs text-muted-foreground">
                  From Kobo · {size(picture.before_bytes)}
                </figcaption>
              </figure>
              <figure className="space-y-1">
                <img src={picture.after} alt="As it would be saved" className="w-full rounded-lg" />
                <figcaption className="text-xs text-muted-foreground">
                  As saved · {size(picture.after_bytes)}
                </figcaption>
              </figure>
            </div>
          ))}
        </div>
      )}
    </section>
  )
}
