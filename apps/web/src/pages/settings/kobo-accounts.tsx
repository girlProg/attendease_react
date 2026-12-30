import { useState } from "react"
import { AlertCircle, Info } from "lucide-react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { AxiosError } from "axios"

import { Button } from "@workspace/ui/components/button"
import { Dialog, DialogPopup, DialogTitle } from "@workspace/ui/components/dialog"
import { LabeledInput } from "@/components/form-fields"
import {
  addKoboAccount,
  deleteKoboAccount,
  getKoboAccounts,
  getKoboServerFileTokens,
  updateKoboAccount,
  type KoboAccount,
} from "@/api/kobo"

const SHORTEST_TOKEN = 20

/** What the server said was wrong with the name or the token, if it said. */
function refusal(error: unknown, fallback: string): string {
  if (error instanceof AxiosError) {
    const answer = error.response?.data as { token?: string[]; name?: string[] } | undefined
    return answer?.token?.[0] ?? answer?.name?.[0] ?? fallback
  }
  return fallback
}

/**
 * The Kobo accounts this state's forms sit in. A token is typed in once and
 * never shown again: only its last four characters. Every account is tried
 * for a form or a picture until one is let in. Superusers only; each change
 * goes to the activity log, without the token.
 */
export function KoboAccountsSection() {
  const queryClient = useQueryClient()
  const accounts = useQuery({ queryKey: ["kobo-accounts"], queryFn: getKoboAccounts })
  const inServerFile = useQuery({
    queryKey: ["kobo-accounts", "server-file"],
    queryFn: getKoboServerFileTokens,
  })
  const [name, setName] = useState("")
  const [token, setToken] = useState("")
  const add = useMutation({
    mutationFn: () => addKoboAccount(name.trim(), token.trim()),
    onSuccess: () => {
      setName("")
      setToken("")
      queryClient.invalidateQueries({ queryKey: ["kobo-accounts"] })
      queryClient.invalidateQueries({ queryKey: ["kobo-forms"] })
    },
  })

  if (!accounts.data) return null
  const noneAtAll = accounts.data.length === 0 && inServerFile.data === 0

  return (
    <section className="space-y-3 rounded-2xl border bg-white p-5">
      <h2 className="font-semibold">Kobo accounts</h2>
      <p className="flex items-start gap-2 text-sm text-muted-foreground">
        <Info className="mt-0.5 size-4 shrink-0" />
        The token is under Account settings › Security in Kobo. Once saved it is not shown again,
        only its last four characters. If forms sit in more than one Kobo account, add each: every
        account is tried until one opens the form or picture.
      </p>
      {noneAtAll && (
        <p className="flex items-center gap-2 text-sm text-destructive">
          <AlertCircle className="size-4" />
          No Kobo account is set up yet, so no form or picture can be read.
        </p>
      )}
      {accounts.data.map((account) => (
        <AccountRow key={account.id} account={account} />
      ))}
      {Boolean(inServerFile.data) && (
        <p className="text-sm text-muted-foreground">
          {inServerFile.data === 1 ? "1 more token is" : `${inServerFile.data} more tokens are`} set
          in the server's own settings file and still used.
        </p>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <LabeledInput label="Name, for example Niger main account" value={name} onChange={setName} />
        <LabeledInput label="Token" type="password" value={token} onChange={setToken} />
      </div>
      {add.isError && (
        <p className="text-sm text-destructive">
          {refusal(add.error, "This account could not be added.")}
        </p>
      )}
      <Button
        disabled={!name.trim() || token.trim().length < SHORTEST_TOKEN || add.isPending}
        onClick={() => add.mutate()}
      >
        {add.isPending ? "Checking with Kobo…" : "Add account"}
      </Button>
    </section>
  )
}

function AccountRow({ account }: { account: KoboAccount }) {
  const [open, setOpen] = useState<"edit" | "remove" | null>(null)

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3">
      <div>
        <p className="font-medium">{account.name}</p>
        <p className="text-sm text-muted-foreground">
          Token ending {account.token_ending} · set {new Date(account.updated_at).toLocaleString()}
          {account.updated_by_name ? ` by ${account.updated_by_name}` : ""}
        </p>
      </div>
      <div className="flex items-center gap-2">
        <Button variant="outline" onClick={() => setOpen("edit")}>
          Change
        </Button>
        <Button variant="outline" onClick={() => setOpen("remove")}>
          Remove
        </Button>
      </div>
      {open === "edit" && <ChangeAccountDialog account={account} onClose={() => setOpen(null)} />}
      {open === "remove" && <RemoveAccountDialog account={account} onClose={() => setOpen(null)} />}
    </div>
  )
}

function ChangeAccountDialog({ account, onClose }: { account: KoboAccount; onClose: () => void }) {
  const queryClient = useQueryClient()
  const [name, setName] = useState(account.name)
  const [token, setToken] = useState("")
  const newToken = token.trim()
  const save = useMutation({
    mutationFn: () =>
      updateKoboAccount(account.id, { name: name.trim(), ...(newToken ? { token: newToken } : {}) }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["kobo-accounts"] })
      onClose()
    },
  })

  return (
    <Dialog open onOpenChange={(isOpen) => !isOpen && onClose()}>
      <DialogPopup>
        <DialogTitle>Change {account.name}</DialogTitle>
        <div className="mt-4 space-y-3">
          <LabeledInput label="Name" value={name} onChange={setName} />
          <LabeledInput
            label={`New token (leave empty to keep the one ending ${account.token_ending})`}
            type="password"
            value={token}
            onChange={setToken}
          />
          {save.isError && (
            <p className="text-sm text-destructive">
              {refusal(save.error, "This could not be saved.")}
            </p>
          )}
          <Button
            disabled={
              !name.trim() || (newToken.length > 0 && newToken.length < SHORTEST_TOKEN) || save.isPending
            }
            onClick={() => save.mutate()}
          >
            {save.isPending ? "Checking with Kobo…" : "Save"}
          </Button>
        </div>
      </DialogPopup>
    </Dialog>
  )
}

function RemoveAccountDialog({ account, onClose }: { account: KoboAccount; onClose: () => void }) {
  const queryClient = useQueryClient()
  const remove = useMutation({
    mutationFn: () => deleteKoboAccount(account.id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["kobo-accounts"] })
      queryClient.invalidateQueries({ queryKey: ["kobo-forms"] })
      onClose()
    },
  })

  return (
    <Dialog open onOpenChange={(isOpen) => !isOpen && onClose()}>
      <DialogPopup>
        <DialogTitle>Remove {account.name}?</DialogTitle>
        <div className="mt-4 space-y-3">
          <p className="text-sm text-muted-foreground">
            Forms and pictures in this Kobo account can no longer be read until it is added again.
            Nothing already brought in is changed.
          </p>
          {remove.isError && <p className="text-sm text-destructive">This could not be removed.</p>}
          <Button variant="destructive" disabled={remove.isPending} onClick={() => remove.mutate()}>
            Remove account
          </Button>
        </div>
      </DialogPopup>
    </Dialog>
  )
}
