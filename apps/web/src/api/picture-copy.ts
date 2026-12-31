import { api } from "@/lib/api"
import { downloadFile } from "@/lib/blob-download"

// Settings > Pictures (superusers): copying the forms' pictures from Kobo onto
// this server, how they are saved, and the copy in progress.
export type PictureKind = "student" | "caregiver" | "consent"
export type PictureFormat = "webp" | "original"
export type PictureOutcome = "downloaded" | "failed" | "refused" | "skipped"

export interface PictureOptions {
  format: PictureFormat
  // null keeps the size a picture arrives at.
  longest_side: number | null
  quality: number
  consent_separate: boolean
  consent_longest_side: number | null
  consent_quality: number
  nightly: boolean
  updated_at: string | null
  updated_by: string | null
}

export type PictureOptionChanges = Partial<
  Omit<PictureOptions, "updated_at" | "updated_by">
>

export interface PictureKindSummary {
  linked: number
  copied: number
  left: number
  refused: number
  // Pictures a search found on Kobo again, whatever their saved link.
  found_on_kobo: number
}

// One pass over every form the Kobo accounts hold, matching pictures to
// records by file name. Form names and counts only.
export interface KoboPictureSearch {
  id: number
  status: "queued" | "running" | "stopping" | "stopped" | "finished"
  in_progress: boolean
  forms: {
    uid: string
    name: string
    submissions: number
    read: number
    found: number
    done: boolean
    error: string
  }[]
  counts: Record<string, { found: number; ambiguous: number }>
  students_linked: number
  note: string
  started_at: string
  updated_at: string
  finished_at: string | null
  started_by: string | null
}

// One reading of the Kobo record of every student tied to a submission: the
// record is kept whole, missing picture links are saved and blanks are filled.
// Form names and counts only.
export interface KoboRecordRun {
  id: number
  status: "queued" | "running" | "stopping" | "stopped" | "finished"
  in_progress: boolean
  forms: {
    uid: string
    name: string
    students: number
    read: number
    done: boolean
    error: string
  }[]
  counts: {
    saved: number
    filled: number
    differ: number
    links: { caregiver: number; consent: number }
    // How many records differ from the MIS, per field.
    fields: Record<string, number>
  }
  note: string
  started_at: string
  updated_at: string
  finished_at: string | null
  started_by: string | null
}

export interface PictureCopyRun {
  id: number
  status: "queued" | "running" | "stopping" | "stopped" | "finished"
  in_progress: boolean
  kinds: PictureKind[]
  cohort: number | null
  cohort_name: string | null
  redo: boolean
  limit: number | null
  automatic: boolean
  totals: Record<string, number>
  counts: Record<string, Record<PictureOutcome, number>>
  started_at: string
  updated_at: string
  finished_at: string | null
  started_by: string | null
}

export interface PictureCopyState {
  options: PictureOptions
  choices: {
    longest_sides: number[]
    lowest_quality: number
    highest_quality: number
    kinds: PictureKind[]
  }
  summary: {
    kinds: Record<PictureKind, PictureKindSummary>
    used_bytes: Record<PictureKind, number>
    used_total_bytes: number
    free_bytes: number
    disk_bytes: number
  }
  run: PictureCopyRun | null
  search: KoboPictureSearch | null
  records: {
    // Students who know their Kobo form and submission.
    tied: number
    // Of those, whose record has been read and kept.
    saved: number
    // Of those, where the MIS and Kobo say different things.
    differ: number
    run: KoboRecordRun | null
  }
}

export interface PicturePreview {
  kind: PictureKind
  // Each picture as it came from Kobo and as it would be saved.
  pictures: { before_bytes: number; after_bytes: number; before: string; after: string }[]
  average_after_bytes: number
  linked: number
  estimated_total_bytes: number
}

export const getPictureCopy = () =>
  api.get<PictureCopyState>("/picture-copy/").then((response) => response.data)

export const savePictureOptions = (changes: PictureOptionChanges) =>
  api.put<PictureCopyState>("/picture-copy/", changes).then((response) => response.data)

export const startPictureCopy = (copy: {
  kinds: PictureKind[]
  cohort: number | null
  redo: boolean
  // Stop after this many pictures, to try a few first. null copies them all.
  limit: number | null
}) => api.post<PictureCopyState>("/picture-copy/start/", copy).then((response) => response.data)

export const stopPictureCopy = () =>
  api.post<PictureCopyState>("/picture-copy/stop/").then((response) => response.data)

// One of the newest copies: whose picture it is, and what was saved.
export interface CopiedPicture {
  kind: PictureKind
  id: number
  student: string
  beneficiary_id: string
  cohort: string
  bytes: number
  width: number
  height: number
  format: string
}

export const getLatestCopies = () =>
  api
    .get<{ copies: CopiedPicture[] }>("/picture-copy/latest/")
    .then((response) => response.data.copies)

export const startPictureSearch = () =>
  api.post<PictureCopyState>("/picture-copy/find/").then((response) => response.data)

export const stopPictureSearch = () =>
  api.post<PictureCopyState>("/picture-copy/find/stop/").then((response) => response.data)

export const startKoboRecords = () =>
  api.post<PictureCopyState>("/picture-copy/records/").then((response) => response.data)

export const stopKoboRecords = () =>
  api.post<PictureCopyState>("/picture-copy/records/stop/").then((response) => response.data)

export const downloadKoboDifferences = () =>
  downloadFile("/picture-copy/records/differences/", "kobo-record-differences.csv")

// Fetches a few real pictures and shows them; nothing is saved.
export const tryPictureOptions = (options: {
  kind: PictureKind
  format: PictureFormat
  longest_side: number | null
  quality: number
}) => api.post<PicturePreview>("/picture-copy/preview/", options).then((response) => response.data)

export const downloadRefusedPictures = () =>
  downloadFile("/picture-copy/refused/", "pictures-kobo-refused.csv")
