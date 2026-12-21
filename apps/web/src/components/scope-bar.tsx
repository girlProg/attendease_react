import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@workspace/ui/components/select"
import { ordinal } from "@/lib/formatters"

// The pieces of the scope bar on the redesigned pages (Payments, Names): one
// white card with a small label over each choice.

/** A cohort or term picked from a row of segments; picking the chosen one clears it. */
export function Segments({
  items,
  value,
  onPick,
  label,
}: {
  items: string[]
  value?: string
  onPick: (value: string) => void
  label: string
}) {
  return (
    <div className="flex gap-0.5 rounded-[10px] bg-sidebar/5 p-[3px]" role="group" aria-label={label}>
      {items.map((item) => {
        const chosen = item === value
        return (
          <button
            key={item}
            type="button"
            aria-pressed={chosen}
            title={chosen ? `Clear the ${label.toLowerCase()}` : undefined}
            onClick={() => onPick(chosen ? "__clear__" : item)}
            className={`whitespace-nowrap rounded-lg px-3 py-1.5 text-[12.5px] font-semibold transition ${
              chosen
                ? "bg-white text-sidebar shadow-[0_2px_6px_rgb(75_63_214/0.16)]"
                : "text-muted-foreground hover:text-sidebar"
            }`}
          >
            {ordinal(item)}
          </button>
        )
      })}
    </div>
  )
}

/** One dropdown of the scope bar: a small label over the chosen value. */
export function ScopeSelect({
  placeholder,
  noun,
  items,
  value,
  onPick,
  disabled,
  format,
}: {
  placeholder: string
  // How the choice reads in a sentence ("Choose an LGA", "Any school").
  noun: string
  items: string[]
  value?: string
  onPick: (value: string) => void
  disabled?: boolean
  format?: (value: string) => string
}) {
  return (
    <Select
      value={value ?? null}
      onValueChange={(next) => next !== null && onPick(next)}
      disabled={disabled || items.length === 0}
    >
      <SelectTrigger
        aria-label={placeholder}
        className="h-[30px] w-full min-w-0 gap-2 border-0 bg-transparent px-0 text-[13.5px] font-semibold text-sidebar-accent-foreground shadow-none focus-visible:ring-0 data-[placeholder]:font-medium data-[placeholder]:text-muted-foreground"
      >
        <SelectValue placeholder={`Choose ${noun}`}>
          {value ? (format ? format(value) : value) : undefined}
        </SelectValue>
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="__clear__" className="text-muted-foreground">
          Any {noun}
        </SelectItem>
        {items.map((item) => (
          <SelectItem key={item} value={item}>
            {format ? format(item) : item}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

export function ScopeLabel({ children }: { children: React.ReactNode }) {
  return (
    <div className="mb-1 whitespace-nowrap text-[10px] font-bold uppercase tracking-[0.08em] text-muted-foreground/70">
      {children}
    </div>
  )
}
