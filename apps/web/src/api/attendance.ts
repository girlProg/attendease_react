import { api } from "../lib/api";
import { downloadFile, type ExportSpec } from "../lib/blob-download";
import type { FilterScope } from "@/hooks/use-attendance-filters";
import type {
  PaginatedResponse,
  Cohort,
  DayName,
  LGA,
  School,
  Student,
  AttendanceRecord,
  AttendanceSummary,
  AttendanceOverview,
  PaymentRecord,
  Payee,
} from "@/types";


// The Real-Time tab's own filters on the attendance rows' reason and remark.
export interface NoteFilters {
  // Reason OR remark contains this (any case).
  note?: string;
  // Exactly this reason, as the common-reasons list groups it.
  reason?: string;
  // Only rows with a reason or remark written.
  hasNote?: boolean;
  // A school picked from the By school view (narrows the bar's scope).
  school?: number;
}

function attendanceParams(search: string, scope: FilterScope, notes: NoteFilters = {}) {
  // Cohort, LGA and school by ID — the name filters are substring matches.
  const filterParams: Record<string, string | number> = {};
  if (search) filterParams.student__name = search;
  if (scope.cohort) filterParams.cohort = scope.cohort;
  if (scope.lga) filterParams.lga = scope.lga;
  const school = notes.school ?? scope.school;
  if (school) filterParams.student__school = school;
  if (scope.year) filterParams.year = scope.year;
  if (scope.term) filterParams.term = scope.term;
  if (scope.week) filterParams.week = scope.week;
  if (notes.note) filterParams.note = notes.note;
  if (notes.reason) filterParams.reason = notes.reason;
  if (notes.hasNote) filterParams.has_note = "true";
  return filterParams;
}

export const getAttendance = (
  page = 1,
  pageSize = 100,
  search = "",
  scope: FilterScope = {},
  notes: NoteFilters = {},
) =>
  api
    .get<PaginatedResponse<AttendanceRecord>>("/attendance/", {
      params: { page, page_size: pageSize, ...attendanceParams(search, scope, notes) },
    })
    .then((r) => r.data);

export interface CommonReason {
  // Lower-cased and trimmed, as the server groups (and `reason` matches) it.
  reason: string;
  count: number;
}

/** The most common reasons under the filters (the chosen reason left out). */
export const getAttendanceReasons = (search: string, scope: FilterScope, notes: NoteFilters) =>
  api
    .get<CommonReason[]>("/attendance/reasons/", {
      params: attendanceParams(search, scope, { ...notes, reason: undefined }),
    })
    .then((r) => r.data);

export interface AttendanceSchoolCount {
  school: number;
  school_name: string;
  lga: string | null;
  rows: number;
  students: number;
}

/** One week of the filtered rows: how it counts, and why it went badly. */
export interface AttendanceWeekSummary {
  year: number | null;
  term: number;
  week: number;
  rows: number;
  students: number;
  // As qualification counts it (over the days schools were open); null when
  // the week doesn't count at all (closed, all holidays, or after the term).
  counted_average: number | null;
  // The registers as recorded.
  register_average: number | null;
  closed_schools: number;
  holiday_days: number;
  after_term: boolean;
  reasons: CommonReason[];
}

export const getAttendanceByWeek = (search: string, scope: FilterScope, notes: NoteFilters) =>
  api
    .get<AttendanceWeekSummary[]>("/attendance/by-week/", {
      params: attendanceParams(search, scope, notes),
    })
    .then((r) => r.data);

/** A school with attendance in one week, for marking closures from By week. */
export interface WeekSchool {
  school: number;
  school_name: string;
  lga: string | null;
  // The cohorts its students are in (school rows are per cohort).
  cohorts: string[];
  students: number;
  register_average: number;
  top_reason: CommonReason | null;
  closed: boolean;
  closure_reason: string | null;
}

/** Every school in the page filters with attendance that week, lowest first. */
export const getWeekSchools = (
  scope: FilterScope,
  week: { year: number; term: number; week: number },
) =>
  api
    .get<WeekSchool[]>("/attendance/week-schools/", {
      params: {
        ...attendanceParams("", { ...scope, year: undefined, term: undefined, week: undefined }),
        year: week.year,
        term: week.term,
        week: week.week,
      },
    })
    .then((r) => r.data);

/** The filtered attendance rows counted per school, most first. */
export const getAttendanceBySchool = (
  page: number,
  pageSize: number,
  search: string,
  scope: FilterScope,
  notes: NoteFilters,
) =>
  api
    .get<PaginatedResponse<AttendanceSchoolCount>>("/attendance/by-school/", {
      params: { page, page_size: pageSize, ...attendanceParams(search, scope, notes) },
    })
    .then((r) => r.data);

export interface AttendanceUploadHistoryRow {
  id: number;
  school: string;
  lga: string;
  cohort: string;
  year: number | null;
  term: number;
  week: number;
  student_count: number;
  average_attendance: number | null;
  uploaded_by: string | null;
  has_source_file: boolean;
  created_at: string;
  updated_at: string;
}

// Download the original uploaded attendance file for a submission (LGA-scoped
// on the server; only present when has_source_file is true).
export const downloadAttendanceFile = (submissionId: number) =>
  downloadFile(
    `/attendance-submission/${submissionId}/file/`,
    `attendance_${submissionId}.csv`,
  );

/**
 * Fetch the uploaded attendance file as raw text, for previewing it in-app.
 * Browsers can't render a CSV inline the way they do a PDF — they always
 * download it — so we pull the text and render it as a table instead.
 */
export const fetchAttendanceFileText = (submissionId: number) =>
  api
    .get(`/attendance-submission/${submissionId}/file/`, {
      responseType: "text",
      transformResponse: [(data) => data],
    })
    .then((response) => response.data as string);

// Attendance upload history: one row per submission (school/cohort/week) with
// the number of students recorded and the average attendance. Filters are by ID
// so same-named schools/LGAs don't leak in.
export const getAttendanceUploadHistory = (
  page = 1,
  pageSize = 50,
  filters: {
    cohort?: number;
    lga?: number;
    school?: number;
    year?: string;
    term?: string;
    week?: string;
  } = {},
) => {
  const params: Record<string, string | number> = { page, page_size: pageSize };
  if (filters.cohort) params.cohort = filters.cohort;
  if (filters.lga) params.lga = filters.lga;
  if (filters.school) params.school = filters.school;
  if (filters.year) params.year = filters.year;
  if (filters.term) params.term = filters.term;
  if (filters.week && filters.week !== "All Weeks") params.week = filters.week;

  return api
    .get<PaginatedResponse<AttendanceUploadHistoryRow>>(
      "/attendance-submission/history/",
      { params },
    )
    .then((r) => r.data);
};

/** One beneficiary with its nested caregiver and enrolment (the list is trimmed). */
export const getStudent = (id: number) =>
  api.get<Student>(`/student/${id}/`).then((r) => r.data);

export interface ReplacementRecord {
  id: number;
  outgoing: { id: number; name: string };
  incoming: { id: number; name: string };
  reason: string;
  reason_label: string;
  note: string;
  replaced_at: string;
  replaced_by: string | null;
}

export interface ReplaceStudentPayload {
  name: string;
  reason: string;
  note?: string;
  admission_number?: string;
  current_class?: string;
  date_of_birth?: string;
  nin?: string;
  caregiver_relationship?: string;
  caregiver_relationship_other?: string;
  disability_status?: string;
  disability_details?: string;
}

export interface StudentStatusSummary {
  total: number;
  active: number;
  graduated: number;
  dropped_out: number;
  replaced: number;
}

/** How many students in a school (and cohort) still count, and why the rest
 *  do not — so an empty attendance list can say which it is. */
export const getStudentStatusSummary = (params: { school: number; cohort?: number }) =>
  api
    .get<StudentStatusSummary>("/student/status-summary/", { params })
    .then((response) => response.data);

/** Hand a student's beneficiary slot to another child. Staff only. */
export const replaceStudent = (studentId: number, payload: ReplaceStudentPayload) =>
  api
    .post<{ replacement: ReplacementRecord; student: Student }>(
      `/student/${studentId}/replace/`,
      payload,
    )
    .then((response) => response.data);

export interface HistoryEvent {
  at: string;
  kind:
    | "enrolled"
    | "verified"
    | "replaced"
    | "replaces"
    | "dropped_out"
    | "caregiver_replaced"
    | "case_opened"
    | "case_resolved";
  title: string;
  detail: string;
  by?: string | null;
  // The other student involved, for student replacements.
  student?: { id: number; name: string };
  // The caregivers involved, for caregiver replacements.
  caregiver?: { id: number; name: string };
  previous_caregiver?: { id: number; name: string };
}

export interface ReplaceCaregiverPayload {
  name: string;
  reason: string;
  note?: string;
  phone_number?: string;
  address?: string;
  gender?: string;
  date_of_birth?: string;
  nin?: string;
  bvn?: string;
  bank_name?: string;
  bank_account_number?: string;
  relationship?: string;
  relationship_other?: string;
  whole_household?: boolean;
}

/** Give a student (or her whole household) a new caregiver. Staff only. */
export const replaceCaregiver = (studentId: number, payload: ReplaceCaregiverPayload) =>
  api
    .post<{ students_affected: number; student: Student }>(
      `/student/${studentId}/replace-caregiver/`,
      payload,
    )
    .then((response) => response.data);

/** How many students share a caregiver — tells the dialog whether to offer
 *  the household-wide change. */
export const getHouseholdSize = (caregiverId: number) =>
  api
    .get<PaginatedResponse<Student>>("/student/", {
      params: { caregiver: caregiverId, page_size: 1 },
    })
    .then((response) => response.data.count);

/** What has happened to one student, oldest first. */
export const getStudentHistory = (studentId: number) =>
  api
    .get<{ events: HistoryEvent[] }>(`/student/${studentId}/history/`)
    .then((response) => response.data.events);

/** Every attendance week recorded for one student, newest year/term first. */
export const getStudentAttendance = (studentId: number) =>
  api
    .get<PaginatedResponse<AttendanceRecord>>("/attendance/", {
      params: { student: studentId, page_size: 200 },
    })
    .then((response) => response.data.results);

/** One student's payment history across every term and year. */
export const getStudentPayments = (studentId: number) =>
  api
    .get<PaginatedResponse<PaymentRecord>>("/payment/", {
      params: { student: studentId, page_size: 100 },
    })
    .then((response) => response.data.results);

export const getStudents = (
  page = 1,
  pageSize = 100,
  query: FilterScope & { name?: string; graduated?: string; active?: string } = {},
) => {
  // Cohort, LGA and school by ID, so the list matches the CSV template exactly
  // — the name filters are substring matches and leak similar names.
  const filterParams: Record<string, string | number> = {};
  if (query.cohort) filterParams.cohort = query.cohort;
  if (query.lga) filterParams.lga = query.lga;
  if (query.school) filterParams.school = query.school;
  if (query.name) filterParams.name = query.name;
  // "true"/"false" are both truthy strings — pass either through.
  if (query.graduated) filterParams.graduated = query.graduated;
  if (query.active) filterParams.active = query.active;

  return api
    .get<PaginatedResponse<Student>>("/student/", {
      params: { page, page_size: pageSize, ...filterParams },
    })
    .then((r) => r.data);
};

/** The most rows the server sends in one page. */
const LARGEST_PAGE = 1000;

/**
 * Every student the filters match, however many pages that takes. Fails rather
 * than come back short: New Attendance saves exactly the students it lists, and
 * one left off would have no attendance for the week.
 */
export const getAllStudents = async (
  query: FilterScope & { active?: string },
): Promise<PaginatedResponse<Student>> => {
  const first = await getStudents(1, LARGEST_PAGE, query);
  const students = new Map(first.results.map((student) => [student.id, student]));
  for (let page = 2; page <= Math.ceil(first.count / LARGEST_PAGE); page += 1) {
    const next = await getStudents(page, LARGEST_PAGE, query);
    for (const student of next.results) students.set(student.id, student);
  }
  if (students.size !== first.count) {
    throw new Error(`Loaded ${students.size} of ${first.count} students`);
  }
  return { ...first, results: [...students.values()] };
};

// Student ids go in the address, which the server caps in length.
const IDS_PER_REQUEST = 200;

export const getAttendanceByStudentIds = async (
  studentIds: number[],
  scope: FilterScope = {},
) => {
  const filterParams: Record<string, string> = {};
  if (scope.year) filterParams.year = scope.year;
  if (scope.term) filterParams.term = scope.term;
  if (scope.week) filterParams.week = scope.week;

  const batches: number[][] = [];
  for (let start = 0; start < studentIds.length; start += IDS_PER_REQUEST) {
    batches.push(studentIds.slice(start, start + IDS_PER_REQUEST));
  }
  const responses = await Promise.all(
    batches.map((ids) =>
      api.get<PaginatedResponse<AttendanceRecord>>("/attendance/", {
        params: { student__id__in: ids.join(","), page_size: ids.length, ...filterParams },
      }),
    ),
  );

  const map = new Map<number, AttendanceRecord>();
  for (const { data } of responses) {
    for (const record of data.results) map.set(record.student.id, record);
  }
  return map;
};

/** Of the students counted, how many showed up in one following year. */
export interface TransitionYear {
  year: number;
  // With attendance entered that year, whether or not they were present.
  entered: number;
  showed_up: number;
  // Percent of those entered who showed up; null with nobody entered.
  rate: number | null;
}

export interface TransitionTally {
  attended: number;
  years: TransitionYear[];
}

export interface TransitionRow extends TransitionTally {
  id: number;
  name: string;
  // The school's cohort; empty for an LGA.
  cohort?: string;
}

export interface TransitionReport {
  year: number;
  following_years: number[];
  by: "lga" | "school";
  total: TransitionTally;
  cohorts: TransitionRow[];
  places: TransitionRow[];
}

export const getTransition = (scope: FilterScope) =>
  api
    .get<TransitionReport>("/student/transition/", { params: scope })
    .then((response) => response.data);

/** The Transition tab as a CSV: one row per cohort and school. */
export const transitionExport = (scope: FilterScope): ExportSpec => ({
  path: "/student/export-transition/",
  filename: "transition.csv",
  params: { ...scope },
});

export const downloadExcelTemplate = (params: {
  school: number;
  cohort: number;
  term: string;
  week: string;
  year: string;
}) => {
  return downloadFile("/attendance/download-template/", "attendance_template.xlsx", {
    params,
  });
};

export const downloadLgaTemplates = (params: {
  lga: number;
  cohort: number;
  term: string;
  week: string;
  year: string;
}) => {
  return downloadFile("/attendance/download-lga-templates/", "lga_templates.zip", {
    params,
  });
};

export interface AttendanceUploadReport {
  valid: boolean;
  committed: boolean;
  created: number;
  updated: number;
  total_processed: number;
  total_errors: number;
  errors: { row: number; beneficiary_id?: string; error: string }[];
  // Set when the file is missing students for the school — the upload is blocked
  // until every student is included; `template` drives the re-download button.
  missing_students?: { beneficiary_id: string; name: string }[];
  missing_count?: number;
  template?: {
    school: number;
    cohort: number;
    year: number;
    term: number;
    week: number;
  } | null;
  error_type?: string;
  // Committed uploads: each school-term recorded, to ask for its register.
  register_requests?: RegisterRequest[];
}

export interface RegisterRequest {
  school: number;
  school_name: string;
  year: number;
  term: number;
  weeks: number[];
}

// commit=false is the "Check file" preview: validates every row and reports
// problem rows without writing anything. commit=true records the attendance.
export const uploadAttendanceCsv = (file: File, commit = true) => {
  const formData = new FormData();
  formData.append("file", file);
  formData.append("commit", commit ? "true" : "false");
  return api
    .post<AttendanceUploadReport>("/attendance/upload-csv/", formData, {
      headers: { "Content-Type": "multipart/form-data" },
    })
    .then((response) => response.data);
};

export const submitAttendanceSubmission = (payload: {
  school_id: number;
  cohort_id: number;
  year: number;
  term: number;
  week: number;
  // Day booleans are per-deployment (Kaduna Mon-Thu, Niger Mon-Fri) so the set
  // is dynamic; the backend only accepts the active days for its deployment.
  records: ({
    student_id: number;
    reason?: string;
    remark?: string;
  } & Partial<Record<DayName, boolean>>)[];
}) => api.post("/attendance-submission/", payload).then((response) => response.data);

export const getCohorts = () =>
  api.get<PaginatedResponse<Cohort>>("/cohort/", { params: { page_size: 100 } }).then((r) => r.data.results);

// Admin-only: a cohort defines who gets enrolled and paid.
export const createCohort = (data: { name: string; year: number; payee: Payee }) =>
  api.post<Cohort>("/cohort/", data).then((response) => response.data);

export const getLGAs = () =>
  api.get<PaginatedResponse<LGA>>("/lga/", { params: { page_size: 100 } }).then((r) => r.data.results);

/**
 * Schools, optionally scoped to an LGA and cohort.
 *
 * Filters by **ID, never by name**. The name filters on the server are
 * `icontains`, so `lga__name=Kaura` also matches "Kaura Namoda" and drags in
 * every school from the other LGA — which is how one LGA came back with a
 * thousand-plus schools. School names also repeat legitimately (one School row
 * per cohort), so name filtering can never be exact here.
 */
export const getSchools = (lgaId?: number, cohortId?: number) => {
  const params: Record<string, string | number> = { page_size: 1000 };
  if (lgaId) params.lga = lgaId;
  if (cohortId) params.cohort = cohortId;
  return api.get<PaginatedResponse<School>>("/school/", { params }).then((r) => r.data.results);
};

// Schools in one LGA with students the cohort shows, each with a
// student_count — for the merge UI. No cohort: every school of the LGA (a
// school to keep in another LGA may hold none of this cohort yet).
export const getSchoolsForMerge = (lgaId: number, cohortId?: number) =>
  api
    .get<PaginatedResponse<School>>("/school/", {
      params: { lga: lgaId, ...(cohortId ? { cohort: cohortId } : {}), page_size: 1000 },
    })
    .then((r) => r.data.results);

export interface MoveSchoolResult {
  id: number;
  name: string;
  lga: LGA;
  from_lga: LGA;
  students: number;
}

// Moves one school, with all its students, to another LGA (school_merge).
export const moveSchool = (schoolId: number, lgaId: number) =>
  api
    .post<MoveSchoolResult>(`/school/${schoolId}/move/`, { lga: lgaId })
    .then((r) => r.data);

export interface MergeSchoolsResult {
  merged: number;
  moved: number;
  skipped: { from_id: number | string; error: string }[];
}

// Merge from_ids schools into into_id (the keeper). across_lgas: the keeper
// was chosen from another LGA; force: join schools of different cohorts.
export const mergeSchools = (input: {
  into_id: number;
  from_ids: number[];
  across_lgas?: boolean;
  force?: boolean;
}) =>
  api
    .post<MergeSchoolsResult>("/school/merge/", input)
    .then((r) => r.data);

export const getAttendanceYears = () =>
  api.get<string[]>("/attendance/years/").then((response) => response.data);

export const studentsExport = (scope: { cohort?: number; lga?: number }): ExportSpec => ({
  path: "/student/export/",
  filename: "students_export.csv",
  params: {
    ...(scope.cohort ? { cohort: scope.cohort } : {}),
    ...(scope.lga ? { lga: scope.lga } : {}),
  },
});

/** Every active student's term attendance, whether or not they qualify. */
export const studentAttendanceExport = (scope: FilterScope): ExportSpec => ({
  path: "/student/export-attendance/",
  filename: "student_attendance.csv",
  params: { ...scope },
});

export const paymentsExport = (params: Record<string, string | number>): ExportSpec => ({
  path: "/student/export-payments/",
  filename: "payments_export.csv",
  params,
});

export interface NoObjectionResult {
  id: number;
  created: boolean;
  students_added: number;
  total_students: number;
  not_found: string[];
}

// A proportional No Objection list: every LGA, and every school within it, gets
// the same percentage of its qualifying students (highest attendance first).
export interface ProportionalSchool {
  school: number | null;
  school_name: string;
  qualifying: number;
  with_account: number;
  // The school's fair share, and the students actually picked from it (more
  // or fewer when places moved to account holders elsewhere in the LGA).
  share: number;
  allocated: number;
  without_account: number;
  // Already paid for the term: always placed, so the share is never fewer.
  paid: number;
}

export interface ProportionalLga {
  lga: number | null;
  lga_name: string;
  qualifying: number;
  with_account: number;
  // The LGA's fair share, and the students actually picked from it.
  share: number;
  allocated: number;
  without_account: number;
  paid: number;
  percent: number;
  schools: ProportionalSchool[];
}

// The order places are filled in.
export interface ProportionalTiers {
  paid: number;
  attendance: number;
  sc_ins_not_paid: number;
  sc_ins_paid: number;
}

export interface ProportionalAllocation {
  // Everyone who can take a place: who qualifies, plus who's already paid.
  qualifying: number;
  target: number;
  percent: number;
  // Picked students without a usable account (where an LGA ran out, or
  // already paid).
  without_account: number;
  // Already paid for the term; all of them are on the list.
  paid: number;
  by_tier: ProportionalTiers;
  committed: boolean;
  id?: number;
  lgas: ProportionalLga[];
}

/** Staff only. Previews unless `commit`; give `target` students or `percent`. */
export const proportionalNoObjection = (input: {
  cohort: number;
  year: string;
  term: string;
  target?: number;
  percent?: number;
  commit?: boolean;
}) =>
  api
    .post<ProportionalAllocation>("/no-objection/proportional/", input)
    .then((response) => response.data);

export interface EveryoneNoObjection {
  // Every active student of the cohort, whatever their attendance (only the
  // verified ones while `verified_only`).
  students: number;
  without_account: number;
  already_on_list: number;
  verified_only: boolean;
  committed: boolean;
  id?: number;
  students_added?: number;
  total_students?: number;
}

/** Staff only. Previews unless `commit`; extends an existing list. Verified
 * students only unless `verified_only` is false. */
export const everyoneNoObjection = (input: {
  cohort: number;
  year: string;
  term: string;
  verified_only: boolean;
  commit?: boolean;
}) =>
  api
    .post<EveryoneNoObjection>("/no-objection/everyone/", input)
    .then((response) => response.data);

// Admin-only: mark students as having no objection for a (cohort, year, term).
// With a CSV file, students are matched on the "Beneficiary ID" column;
// otherwise the qualifying students for the scope are used.
export const buildNoObjection = (input: {
  cohort: number;
  year: string;
  term: string;
  file?: File | null;
}) => {
  if (input.file) {
    const data = new FormData();
    data.append("cohort", String(input.cohort));
    data.append("year", input.year);
    data.append("term", input.term);
    data.append("file", input.file);
    return api
      .post<NoObjectionResult>("/no-objection/build/", data)
      .then((response) => response.data);
  }
  return api
    .post<NoObjectionResult>("/no-objection/build/", {
      cohort: input.cohort,
      year: input.year,
      term: input.term,
      from_qualifying: true,
    })
    .then((response) => response.data);
};

export interface NoObjectionStatus {
  exists: boolean
  id: number | null
  total_students: number
}

// Does a no-objection submission already exist for this (cohort, year, term)?
export const getNoObjectionStatus = (params: {
  cohort?: number
  year?: string
  term?: string
}) =>
  api
    .get<NoObjectionStatus>("/no-objection/status/", { params })
    .then((response) => response.data)

// Superuser-only: delete the no-objection submission for a (cohort, year, term).
export const deleteNoObjection = (params: {
  cohort: number
  year: string
  term: string
}) =>
  api
    .delete<{ deleted: boolean }>("/no-objection/remove/", { params })
    .then((response) => response.data)

// Card figures for the payments page, computed server-side over the WHOLE
// filtered scope (the page is only a window onto it).
export interface TermAveragesSummary {
  students: number;
  successful: number;
  failed: number;
  awaiting: number;
  total_amount: string;
  // How the payments list was decided (only with qualifying=true): a No
  // Objection list or the attendance rule, and how many that made eligible.
  scope?: {
    source: "no_objection" | "qualifying";
    eligible: number;
  };
}

export const getTermAverages = (params: {
  year?: string;
  school?: number;
  cohort?: number;
  // LGA by id — the name filter is a substring match.
  lga?: number;
  term?: string;
  name?: string;
  graduated?: string;
  qualifying?: string;
  page?: number;
  page_size?: number;
}) =>
  api.get<PaginatedResponse<{
    id: number;
    name: string;
    current_class: string;
    graduated: boolean;
    school: string;
    cohort: string;
    photo_url: string;
    has_photo?: boolean;
    // A case-management case is open for this student.
    open_case?: boolean;
    term_1: number;
    term_2: number;
    term_3: number;
    // Terms shown as SC-INS (school closed all term) instead of their 0%, and
    // the text each shows, by term ("SC-INS", or a superuser's percentage).
    sc_ins_terms?: number[];
    sc_ins_labels?: Record<string, string>;
    average: number;
    account_number?: string;
    bank_name?: string;
    bank_code?: string;
    caregiver_name?: string;
    caregiver_phone?: string;
    bank_account_name?: string;
    payments?: {
      id: number;
      term: number;
      disbursed: boolean;
      disbursement_status?: string | null;
      disbursement_bank_status?: string | null;
      // Latest transaction's provider code + description, e.g. "30 Benef Acct
      // is not Active" — the bank's own words for a reject.
      disbursement_reason?: string | null;
      amount_received: string;
      batch_reference: string;
      bvn: string;
      nin: string;
      bank_name: string;
      bank_account_number: string;
      // The account holder's name the bank resolved for the latest transfer,
      // saved when a statement is reconciled. Not sent to viewers.
      disbursement_account_name?: string | null;
    }[];
  }> & { summary?: TermAveragesSummary }>("/student/term-averages/", { params }).then((response) => response.data);

export const getAttendanceSummary = (schoolId: number, cohortId?: number, year?: string) => {
  const params: Record<string, string | number> = {};
  if (cohortId) params.cohort = cohortId;
  if (year) params.year = year;
  return api
    .get<AttendanceSummary>(`/school/${schoolId}/attendance-summary/`, { params })
    .then((r) => r.data);
};

export const getAttendanceOverview = (params: {
  cohort?: string | number;
  year?: string;
  term?: string;
  lga?: string | number;
  school?: string | number;
}) =>
  api
    .get<AttendanceOverview>("/attendance/overview/", { params })
    .then((response) => response.data);

export const bulkChangeClass = (payload: {
  cohort: number;
  // Optional: change this LGA only (the page's LGA filter, when chosen).
  lga?: number;
  target_class: string;
  destination_class: string;
}) =>
  api
    .post<{ updated: number }>("/student/bulk-change-class/", payload)
    .then((response) => response.data);


export interface SchoolRegisterPage {
  id: number;
  original_filename: string;
  uploaded_by: string | null;
  created_at: string;
}

export interface SchoolRegisterRow {
  id: number;
  school: string;
  school_id: number;
  lga: string;
  year: number;
  term: number;
  pages: SchoolRegisterPage[];
  page_count: number;
  uploaded_by: string | null;
  created_at: string;
  updated_at: string;
}

// Termly school attendance registers, held as a set of scanned photos. One
// register per (school, year, term); an upload REPLACES its photos (the same
// book, a week further on). The server enforces LGA scoping and file type/size
// limits.
export const getSchoolRegisters = (
  page = 1,
  pageSize = 50,
  filters: {
    cohort?: number;
    lga?: number;
    school?: number;
    year?: string;
    term?: string;
    search?: string;
  } = {},
) => {
  const params: Record<string, string | number> = { page, page_size: pageSize };
  if (filters.cohort) params.cohort = filters.cohort;
  if (filters.lga) params.lga = filters.lga;
  if (filters.school) params.school = filters.school;
  if (filters.year) params.year = filters.year;
  if (filters.term) params.term = filters.term;
  if (filters.search) params.search = filters.search;
  return api
    .get<PaginatedResponse<SchoolRegisterRow>>("/school-register/", { params })
    .then((r) => r.data);
};

export interface RegisterCoverage {
  year: number;
  term: number;
  uploaded: {
    school: number;
    name: string;
    lga: string | null;
    register: number;
    page_count: number;
    updated_at: string;
  }[];
  missing: { school: number; name: string; lga: string | null }[];
  uploaded_count: number;
  missing_count: number;
  total: number;
}

// Staff-only: which schools have submitted a register for a year+term.
export const getRegisterCoverage = (filters: {
  year: string;
  term: string;
  lga?: string;
  cohort?: string;
}) =>
  api
    .get<RegisterCoverage>("/school-register/coverage/", { params: filters })
    .then((r) => r.data);

/**
 * Fetch a protected register page as an object URL, for showing it inline.
 * The endpoint requires auth, so an <img src> can't hit it directly — we pull
 * the bytes through axios and wrap them in a blob URL. Callers MUST revoke the
 * URL when done or the blobs leak for the life of the tab.
 */
export const fetchRegisterPageObjectUrl = (
  registerId: number,
  pageId: number,
) =>
  api
    .get(`/school-register/${registerId}/page/${pageId}/`, {
      params: { inline: 1 },
      responseType: "blob",
    })
    .then((response) => ({
      url: URL.createObjectURL(response.data as Blob),
      type: (response.data as Blob).type,
    }));

export const uploadSchoolRegister = (
  schoolId: number,
  year: number | string,
  term: number | string,
  files: File[],
) => {
  const form = new FormData();
  form.append("school", String(schoolId));
  form.append("year", String(year));
  form.append("term", String(term));
  files.forEach((file) => form.append("files", file));
  return api
    .post<SchoolRegisterRow>("/school-register/", form)
    .then((r) => r.data);
};

export const downloadRegisterPage = (
  registerId: number,
  pageId: number,
  filename: string,
) => downloadFile(`/school-register/${registerId}/page/${pageId}/`, filename);

export const deleteRegisterPage = (registerId: number, pageId: number) =>
  api
    .delete(`/school-register/${registerId}/page/${pageId}/delete/`)
    .then((r) => r.data);
