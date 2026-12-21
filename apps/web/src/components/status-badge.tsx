// One distinct colour per state so no two disbursement stages share a badge.
const variantClasses = {
  success: "border border-emerald-200 bg-emerald-50 text-emerald-700",
  error: "border border-red-200 bg-red-50 text-red-600",
  warning: "border border-amber-200 bg-amber-50 text-amber-700",
  info: "border border-sky-200 bg-sky-50 text-sky-700",
  neutral: "border border-slate-200 bg-slate-50 text-slate-600",
  // Retryable failure: orange sits between "failed" red and "waiting" amber.
  retry: "border border-orange-200 bg-orange-50 text-orange-700",
  // Bank returned nothing we can interpret; needs a look, not an action.
  unknown: "border border-violet-200 bg-violet-50 text-violet-700",
  // Uploaded to the bank, awaiting its first status.
  submitted: "border border-indigo-200 bg-indigo-50 text-indigo-700",
  // The bank couldn't confirm it; held, never sent again, until it does.
  awaiting_bank: "border border-teal-200 bg-teal-50 text-teal-700",
  // Set aside before sending: the bank's name isn't the name on record.
  name_mismatch: "border border-rose-300 bg-rose-50 text-rose-700",
  // No transaction at all — dashed outline, deliberately quieter.
  muted: "border border-dashed border-slate-300 bg-white text-slate-500",
} as const

export type StatusVariant = keyof typeof variantClasses

export function StatusBadge({
  variant,
  label,
  title,
}: {
  variant: StatusVariant
  label: string
  // Hover text — e.g. the bank's rejection reason behind a FAILED badge.
  title?: string
}) {
  return (
    <span
      title={title}
      className={`inline-flex items-center rounded-full px-3 py-1 text-xs font-semibold ${title ? "cursor-help" : ""} ${variantClasses[variant]}`}
    >
      {label}
    </span>
  )
}
