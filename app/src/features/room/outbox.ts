// The person's messages on their way (local.ts *the outbox*): kept from Send
// until WFE confirms them, each with its submit token, so a retry — after a
// failure, a reload or a trip elsewhere — is the same message to WFE. The
// React room and the legacy room share the stored outbox; this module tells
// the React room when it changes and never delivers one token twice at once.
import { ApiError, type Api, type Category } from '../../api.ts'
import { titleFrom } from '../../conversation.ts'
import { sendError, toSendFiles } from '../../files.ts'
import { compose } from '../../guild.ts'
import { dropFiles, filesFor } from '../../filestore.ts'
import * as local from '../../local.ts'
import { Store, useStore } from '../../shell/services.ts'

const version = new Store(0)
const bump = () => version.set(version.get() + 1)
const inFlight = new Set<string>()

export function useOutbox(conv: string): local.Outgoing[] {
  useStore(version)
  return local.outbox(conv)
}
export function put(o: local.Outgoing) { local.putOutgoing(o); bump() }
export function drop(token: string) { local.dropOutgoing(token); void dropFiles(token); bump() }

// Sends one message (a facilitation start when it asks ponderer to lead). On a
// failure it stays, failed, with WFE's reason; a 4xx other than a timeout or a
// rate limit is a refusal that the same words will not get past.
export async function deliver(api: Api, out: local.Outgoing): Promise<boolean> {
  if (inFlight.has(out.token)) return false
  inFlight.add(out.token)
  put({ ...out, state: 'sending', error: null })
  try {
    // A room made by its first words (refactor_aghangout p2): created first, with the members, the facilitation
    // choice and the category kept in the message; once WFE has it the message no longer creates, so a retry
    // after a failed send posts to the room already made, with the same token.
    if (out.create) {
      const c = out.create
      await api.create({ id: out.conv, title: c.title || titleFrom(out.text) || (out.quotes?.[0] ? `ギルド依頼: ${out.quotes[0].title}` : '') || out.files?.[0]?.name || '', members: c.members, facilitate: c.facilitate, ...(c.check ? { category: 'check' as Category } : {}) })
      const { create: _, ...rest } = out
      out = rest
      put({ ...out, state: 'sending', error: null })
    }
    let files: Awaited<ReturnType<typeof toSendFiles>> = []
    if (out.files?.length) {
      const held = await filesFor(out.token)
      if (held.length !== out.files.length) throw new ApiError('添付ファイルの中身がこのブラウザに残っていません。編集してファイルを選び直してください', 400, 'files-gone', false)
      files = await toSendFiles(held)
    }
    // The words and any frozen guild quotation go as one text, the same on every retry.
    const text = compose(out.text, out.quotes)
    if (out.lead) await api.facilitation(out.conv, { action: 'start', text, token: out.token, ...(out.re ? { re: out.re } : {}), ...(out.challenges ? { challenges: out.challenges } : {}), ...(out.cites ? { cites: out.cites } : {}) })
    else await api.post(out.conv, { text, token: out.token, ...(out.with ? { with: out.with } : {}), ...(out.to ? { to: out.to } : {}), ...(out.re ? { re: out.re } : {}), ...(out.challenges ? { challenges: out.challenges } : {}), ...(out.cites ? { cites: out.cites } : {}), ...(files.length ? { files } : {}) })
    drop(out.token)
    return true
  } catch (e) {
    const err = e as ApiError
    const why = err.code === 'choose-recipient' ? '宛先を選んでください（既定の宛先がありません）' : sendError(err)
    put({ ...out, state: 'failed', error: why, refused: err.status !== null && err.status >= 400 && err.status < 500 && err.status !== 408 && err.status !== 429 })
    return false
  } finally { inFlight.delete(out.token) }
}
