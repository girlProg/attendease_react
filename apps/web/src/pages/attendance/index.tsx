import { useState } from "react"
import { useNavigate } from "react-router-dom"
import { Download, Plus } from "lucide-react"

import { studentAttendanceExport, transitionExport } from "@/api/attendance"
import { Button } from "@workspace/ui/components/button"
import { AttendanceFilterBar } from "@/components/attendance-filter-bar"
import { DownloadPdfButton } from "@/components/download-pdf-button"
import { PillTabs } from "@/components/pill-tabs"
import { SearchBar } from "@/components/search-bar"
import { useAuth } from "@/contexts/auth-context"
import { useAttendanceFilters, type FilterKey } from "@/hooks/use-attendance-filters"
import { useColumnDownload } from "@/hooks/use-column-download"
import { useLogVisit } from "@/hooks/use-log-visit"

import { Overview } from "./overview"
import { RealTime } from "./real-time"
import { Registers } from "./registers"
import { Statistics } from "./statistics"
import { Transition } from "./transition"
import { UploadHistory } from "./upload-history"

const tabs = [
  "Overview",
  "Upload History",
  "Registers",
  "Real-Time",
  "Statistics",
  "Transition",
] as const

// Which filters each tab shows — and therefore applies. Kept as data so the
// bar is rendered once, in one place (the tabs must sit immediately after it
// in every tab, or the strip jumps vertically as you switch between them), and
// so a tab's requests are built from exactly the filters it shows.
const TAB_FILTERS: Record<(typeof tabs)[number], readonly FilterKey[]> = {
  Overview: ["cohort", "term", "year", "lga", "school"],
  "Upload History": ["cohort", "term", "year", "lga", "school", "week"],
  Registers: ["cohort", "term", "year", "lga", "school"],
  "Real-Time": ["cohort", "term", "year", "lga", "school", "week"],
  Statistics: ["cohort", "lga"],
  Transition: ["cohort", "term", "year", "lga", "school"],
}

export function AttendancePage() {
  const [activeTab, setActiveTab] = useState<(typeof tabs)[number]>("Overview")
  const [appliedSearch, setAppliedSearch] = useState("")
  const navigate = useNavigate()

  useLogVisit("Attendance", "Visited Attendance")
  const { can, isAdmin } = useAuth()
  const canEditAttendance = can("edit_attendance")
  const { filters, setFilter, options, scope } = useAttendanceFilters()
  const tabFilters = TAB_FILTERS[activeTab]
  const { params: scopeParams, ready: scopeReady } = scope(tabFilters)
  const attendanceDownload = useColumnDownload(studentAttendanceExport(scopeParams))
  const transitionDownload = useColumnDownload(transitionExport(scopeParams))

  const newAttendanceButton = canEditAttendance && (
    <Button
      variant="outline"
      className="h-11 w-full shrink-0 gap-2 rounded-full border-sidebar !bg-white px-5 text-sidebar hover:bg-sidebar/5 sm:w-auto"
      onClick={() => navigate("/attendance/new")}
    >
      <Plus className="size-4" />
      New Attendance
    </Button>
  )

  return (
    <div className="space-y-6">
      {/* Filters — always first, and always the only thing above the tabs. */}
      <AttendanceFilterBar
        filters={filters}
        setFilter={setFilter}
        options={options}
        keys={tabFilters}
      />

      {/* Tabs — directly after the filters in every tab so the strip never
          shifts position. */}
      <PillTabs
        tabs={tabs.map((tab) => ({ value: tab, label: tab }))}
        active={activeTab}
        onChange={setActiveTab}
      />

      {/* Per-tab actions now live BELOW the tabs, so they can't push the strip
          around. */}
      {activeTab === "Overview" && (
        <div className="flex flex-col gap-3 sm:flex-row sm:justify-end">
          <Button
            variant="outline"
            className="h-11 w-full shrink-0 gap-2 rounded-full border-sidebar !bg-white px-5 text-sidebar hover:bg-sidebar/5 sm:w-auto"
            {...attendanceDownload.press}
            title={
              scopeParams.year
                ? "Every student's attendance, whatever the percentage (CSV). Hold to choose the columns."
                : "Choose a year first"
            }
            disabled={!scopeReady || !scopeParams.year}
          >
            <Download className="size-4" />
            Download attendance
          </Button>
          {attendanceDownload.dialog}
          {isAdmin && (
            <DownloadPdfButton
              path="/attendance/overview/report-pdf/"
              params={{ ...scopeParams }}
              filename="Attendance.pdf"
              missing={scopeReady ? null : "Loading the filters…"}
              className="inline-flex h-11 w-full shrink-0 items-center justify-center gap-2 rounded-full border border-sidebar bg-white px-5 text-sm font-medium text-sidebar hover:bg-sidebar/5 disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto"
            />
          )}
          {newAttendanceButton}
        </div>
      )}
      {activeTab === "Transition" && (
        <div className="flex flex-col gap-3 sm:flex-row sm:justify-end">
          <Button
            variant="outline"
            className="h-11 w-full shrink-0 gap-2 rounded-full border-sidebar !bg-white px-5 text-sidebar hover:bg-sidebar/5 sm:w-auto"
            {...transitionDownload.press}
            title={
              scopeParams.year
                ? "These figures for every school (CSV). Hold to choose the columns."
                : "Choose a year first"
            }
            disabled={!scopeReady || !scopeParams.year}
          >
            <Download className="size-4" />
            Download by school
          </Button>
          {transitionDownload.dialog}
        </div>
      )}
      {activeTab === "Real-Time" && (
        <div className="flex flex-col gap-3 sm:flex-row">
          <SearchBar onSearch={setAppliedSearch} />
          {newAttendanceButton}
        </div>
      )}

      {/* Tab content */}
      {activeTab === "Overview" && <Overview scope={scopeParams} ready={scopeReady} />}
      {activeTab === "Real-Time" && (
        <RealTime
          search={appliedSearch}
          scope={scopeParams}
          ready={scopeReady}
          schoolName={filters.school}
        />
      )}
      {activeTab === "Upload History" && <UploadHistory scope={scopeParams} ready={scopeReady} />}
      {activeTab === "Registers" && (
        <Registers scope={scopeParams} ready={scopeReady} schoolName={filters.school} />
      )}
      {activeTab === "Statistics" && (
        <Statistics scope={scopeParams} ready={scopeReady} />
      )}
      {activeTab === "Transition" && (
        <Transition scope={scopeParams} ready={scopeReady} />
      )}
    </div>
  )
}
