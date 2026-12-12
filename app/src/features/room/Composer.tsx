// The room's composer (design.md *The room*): whom the words reach, shown before sending as WFE will
// route them; the reply target; the trays (challenges, citations, files); the outbox with each message's
// delivery; the text. Mounted once for the room's life — reading and playback share it — so a poll never
// replaces the element the person types in (or composes in with an IME). The text, the addressing, the
// trays, the pending files and the outbox are kept per conversation in this browser until WFE has the
// message.
//
// A room not created yet (refactor_aghangout p2): its first words create it. The setup (who joins,
// ponderer leading, 動作確認) is chosen above and travels in the outbox message (`create`) with the
// pending files and the submission token, so a retry creates the same room once and posts the same
// message once. A partner's room (`?with=`) names the partner with its first words.
import { useEffect, useRef, useState, type RefObject } from 'react'
import { newToken, type ConversationView, type Participant } from '../../api.ts'
import { addressable, recipients, titleFrom, type Recipients } from '../../conversation.ts'
import { admit, canAttach, nameFor } from '../../files.ts'
import { citation, excerpt, quote } from '../../guild.ts'
import { dropFiles, filesFor, keepFiles } from '../../filestore.ts'
import * as local from '../../local.ts'
import { services } from '../../shell/services.ts'
import { Feedback } from '../../ui/ui.tsx'
import { ChallengeTray, CiteTray, GuildTray, PendingFiles } from './Attachments.tsx'
import { deliver, drop, put, useOutbox } from './outbox.ts'
import { bumpTrays, useTrays } from './trays.ts'

export interface ComposerProps {
  conv: string
  view: ConversationView | null
  exists: boolean | null
  partner: string | null // a new one-to-one room's project (?with=)
  setup: local.Setup | null // a new room with several projects: its setup (null otherwise)
  setSetup: (s: local.Setup) => void
  participants: Participant[]
  nameOf: (participant: string) => string
  addressing: local.Addressing
  setAddressing: (a: local.Addressing) => void
  input: RefObject<HTMLTextAreaElement | null>
  sent: () => void // the reader follows the end
  refresh: () => Promise<void>
  openChallenge: (id: string, commit: string) => void
}

export function Composer(p: ComposerProps) {
  const { conv, view: v, addressing: addr, setup } = p
  const api = services.api
  const [text, setText] = useState(() => local.draft(conv))
  const [pending, setPending] = useState<File[]>([])
  const [note, setNote] = useState('')
  const [dropping, setDropping] = useState(false)
  useTrays()
  const outbox = useOutbox(conv)
  const fileInput = useRef<HTMLInputElement>(null)

  // Files chosen before a reload are still here (IndexedDB); messages left 'sending' are sent again with their token.
  useEffect(() => {
    void filesFor(`pending.${conv}`).then(f => { if (f.length) setPending(cur => cur.length ? cur : f) })
    for (const o of local.outbox(conv)) if (o.state === 'sending') void deliver(api, o).then(ok => { if (ok) void p.refresh() })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conv])

  const facilitator = p.participants.find(x => x.kind === 'facilitator')?.participant ?? null
  const creating = p.exists === false && !p.partner && !!setup
  const to = new Set(addr.to)
  const lead = !creating && !!addr.lead && !!facilitator
  const r: Recipients = creating
    ? setup!.facilitate && facilitator ? { kind: 'conductor', to: facilitator }
      : to.size ? { kind: 'chosen', to: [...to] }
        : setup!.members.length === 1 ? { kind: 'default', to: setup!.members[0]! } : { kind: 'none' }
    : recipients(v, { to, replying: addr.re, facilitator, lead, partner: p.exists !== true ? p.partner : null })
  const choices = creating ? setup!.members.map(m => ({ participant: m, kind: 'project' as const })) : addressable(v, p.participants.filter(x => x.kind === 'project'))
  const led = v?.conversation.facilitation?.workspace ?? null
  const limits = v?.attachmentFiles ?? services.listing.get().listing?.attachmentFiles ?? null
  const attached = local.attached(conv)
  const cited = local.cited(conv)
  const guilds = local.guildCited(conv)
  const partnerDown = !!p.partner && p.exists === false && p.participants.find(x => x.participant === p.partner)?.state === 'unavailable'

  const words = (x: Recipients): string => {
    switch (x.kind) {
      case 'chosen': return x.to.map(p.nameOf).join('、')
      case 'answer': return `${p.nameOf(x.to)}（#${x.message} の質問への答え）`
      case 'conductor': return `${p.nameOf(x.to)}（進行役）`
      case 'default': return p.nameOf(x.to)
      case 'none': return '（宛先なし）'
    }
  }
  const setTo = (next: string[]) => p.setAddressing({ ...addr, to: next })
  const keepPending = (files: File[]) => { setPending(files); void keepFiles(`pending.${conv}`, files) }
  const noFilesWhy = () => limits ? `いまファイルは送れません：${limits.problem ?? '保存先が使えません'}` : 'この WFE はまだメッセージへのファイル添付に対応していません'
  const addFiles = (files: File[]) => {
    if (!canAttach(limits)) { setNote(noFilesWhy()); return }
    const named = files.map(f => new File([f], nameFor(f, limits.nameLength), { type: f.type, lastModified: f.lastModified }))
    const res = admit(pending, named, limits)
    keepPending(res.files)
    setNote(res.refused.join(' ／ '))
    p.input.current?.focus()
  }

  const submit = async () => {
    const body = text.trim()
    if (!body && !pending.length && !guilds.length) return
    if (creating && !setup!.members.length && !setup!.facilitate) { setNote('参加するプロジェクトを選ぶか、進行を頼んでください。'); return }
    if (r.kind === 'none') { document.querySelector<HTMLElement>('.ag-to button')?.focus(); setNote('宛先を選んでください。'); return }
    if (lead && pending.length) { setNote('進行の依頼にはファイルを付けられません。ファイルを外すか、進行の依頼をやめてください。'); return }
    if (lead && !body && !guilds.length) return
    if (partnerDown) return
    // Cited guild requests are read now, at the revision chosen, and frozen into the message before it enters the
    // outbox: a retry, a reload or a later edit of the post never changes what this message quoted.
    let quotes: NonNullable<local.Outgoing['quotes']> = []
    if (guilds.length) {
      setNote('ギルド依頼の引用を読み込んでいます…')
      try {
        quotes = await Promise.all(guilds.map(async g => { const c = await citation(services.home, g.id, g.revision); return { id: g.id, revision: c.revision, title: excerpt(c.text, 40), text: quote(c) } }))
      } catch (e) { setNote(`ギルド依頼を読めませんでした（送信していません）：${(e as Error).message}`); return }
    }
    const token = newToken()
    const out: local.Outgoing = {
      conv, token, text: body, at: new Date().toISOString(), state: 'sending', error: null, refused: false,
      // a partner's room not read yet may be new: its first words name whom it is with
      ...(p.exists !== true && p.partner ? { with: p.partner } : {}),
      // the title is fixed with the words, so a retry creates the same room
      ...(creating ? { create: { title: titleFrom(body) || (quotes[0] ? `ギルド依頼: ${quotes[0].title}` : '') || pending[0]?.name || '', members: setup!.members, facilitate: setup!.facilitate && !!facilitator, check: setup!.check } } : {}),
      ...(lead ? { lead: true } : addr.to.length ? { to: addr.to } : {}),
      ...(addr.re ? { re: [addr.re] } : {}),
      ...(attached.length ? { challenges: attached.map(a => `${a.id}@${a.commit}`) } : {}),
      ...(cited.length ? { cites: cited.map(a => a.id) } : {}),
      ...(pending.length ? { files: pending.map(f => ({ name: f.name, size: f.size, type: f.type })) } : {}),
      ...(quotes.length ? { quotes } : {}),
    }
    if (pending.length) await keepFiles(token, pending)
    put(out)
    setPending([]); void dropFiles(`pending.${conv}`); setNote('')
    setText(''); local.setDraft(conv, '')
    local.setAttached(conv, []); local.setCited(conv, []); local.setGuildCited(conv, []); bumpTrays()
    p.setAddressing({ re: null, to: [] })
    p.sent()
    if (await deliver(api, out)) { await p.refresh(); p.sent() }
  }

  // A failed message back into the composer: its words (unless something new is being written), trays,
  // files, addressing — and for a room not created yet, its setup.
  const edit = async (o: local.Outgoing) => {
    drop(o.token)
    if (!text.trim()) { setText(o.text); local.setDraft(conv, o.text) }
    if (o.quotes?.length) local.setGuildCited(conv, [...guilds, ...o.quotes.filter(q => !guilds.some(g => g.id === q.id)).map(q => ({ id: q.id, revision: q.revision, title: q.title }))])
    if (o.cites?.length) local.setCited(conv, [...cited, ...o.cites.filter(id => !cited.some(c => c.id === id)).map(id => ({ id, title: id }))])
    if (o.challenges?.length) local.setAttached(conv, [...attached, ...o.challenges.map(c => c.split('@')).filter(([id, commit]) => id && commit && !attached.some(a => a.id === id)).map(([id, commit]) => ({ id: id!, commit: commit!, title: id! }))])
    bumpTrays()
    if (o.create) p.setSetup({ members: o.create.members, facilitate: o.create.facilitate, check: o.create.check })
    p.setAddressing({ re: o.re?.[0] ?? null, to: o.to ?? [], ...(o.lead ? { lead: true } : {}) })
    if (o.files?.length) {
      const held = await filesFor(o.token)
      await dropFiles(o.token)
      if (held.length) keepPending([...pending, ...held]); else setNote('前回のファイルの中身が残っていません。もう一度選んでください')
    }
    p.input.current?.focus()
  }

  const autosize = (el: HTMLTextAreaElement) => { el.style.height = 'auto'; el.style.height = `${Math.min(el.scrollHeight, Math.round(window.innerHeight * 0.3))}px` }
  useEffect(() => { if (p.input.current) autosize(p.input.current) }, [text, p.input])

  const chooser = !lead && !(creating && setup!.facilitate) && (choices.length >= 2 || !!led || r.kind === 'none')
  const placeholder = creating ? (setup!.facilitate ? 'あなたの願いを、あなたの言葉でそのまま…（ponderer が最初に読みます。タイトルは自動で付きます）' : 'あなたの願いや最初の発言を…（タイトルは自動で付きます）')
    : r.kind === 'none' ? '宛先を選んでから書いてください…' : lead ? '進行の依頼：何を話し合いたいか、あなたの言葉で…' : `${words(r)}へ…`
  return (
    <footer className={`ag-composer${dropping ? ' dropping' : ''}`}
      onDragOver={e => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setDropping(true) } }}
      onDragLeave={e => { if (e.target === e.currentTarget) setDropping(false) }}
      onDrop={e => { setDropping(false); const files = [...e.dataTransfer.files]; if (!files.length) return; e.preventDefault(); addFiles(files) }}>
      {creating ? <NewRoomSetup setup={setup!} setSetup={p.setSetup} participants={p.participants} nameOf={p.nameOf} facilitator={facilitator} /> : null}
      <div className="ag-to" role="group" aria-label="宛先">
        <span className={`ag-route r-${r.kind}`}>{r.kind === 'none' ? '宛先を選んでください' : lead ? `→ ${words(r)}：進行の依頼（この発言が依頼文になります）` : `→ ${words(r)}`}</span>
        {lead ? <button type="button" className="x" aria-label="進行の依頼をやめる" onClick={() => p.setAddressing({ ...addr, lead: false })}>✕</button> : null}
        {chooser ? <>
          <span className="ag-to-label">宛先:</span>
          <button type="button" className="ag-chip" aria-pressed={!addr.to.length} onClick={() => setTo([])}>{led ? '進行役に任せる' : v?.conversation.defaultTo ? `既定（${p.nameOf(v.conversation.defaultTo)}）` : '既定'}</button>
          {choices.map(m => <button key={m.participant} type="button" className="ag-chip" aria-pressed={to.has(m.participant)}
            onClick={() => setTo(to.has(m.participant) ? addr.to.filter(x => x !== m.participant) : [...addr.to, m.participant])}>
            {p.nameOf(m.participant)}{m.participant === led ? '（進行役）' : ''}</button>)}
        </> : null}
      </div>
      {partnerDown ? <Feedback phase="bad">{p.nameOf(p.partner!)}は今は応答できません：{p.participants.find(x => x.participant === p.partner)?.problem ?? '理由不明'}。ほかの誰かが代わりに受け取ることはありません。</Feedback> : null}
      {addr.re ? <div className="ag-replyto"><span>#{addr.re} への返信</span><button type="button" className="x" aria-label="返信先を外す" onClick={() => p.setAddressing({ ...addr, re: null })}>✕</button></div> : null}
      {attached.length || cited.length || guilds.length ? <div className="ag-trays">
        <GuildTray items={guilds} remove={id => { local.setGuildCited(conv, local.guildCited(conv).filter(g => g.id !== id)); bumpTrays() }} />
        <ChallengeTray items={attached} remove={id => { local.setAttached(conv, local.attached(conv).filter(a => a.id !== id)); bumpTrays() }} open={a => p.openChallenge(a.id, a.commit)} />
        <CiteTray items={cited} remove={id => { local.setCited(conv, local.cited(conv).filter(a => a.id !== id)); bumpTrays() }} />
      </div> : null}
      <PendingFiles files={pending} remove={i => { keepPending(pending.filter((_, j) => j !== i)); setNote('') }} />
      {note ? <p className="ag-fb ag-fb-quiet" role="status">{note}</p> : null}
      {outbox.length ? <div className="ag-outbox">
        {outbox.map(o => {
          const whom = o.create ? '新しい会話を作って: ' : o.lead ? 'ponderer に進行の依頼: ' : o.to?.length ? `→ ${o.to.map(p.nameOf).join('、')}: ` : ''
          const said = `${whom}${o.text.length > 140 ? `${o.text.slice(0, 140)}…` : o.text}${o.files?.length ? ` 📎${o.files.map(f => f.name).join('、')}` : ''}${o.quotes?.length ? ` 🔖ギルド依頼 ${o.quotes.map(q => `「${q.title}」r${q.revision}`).join('、')}` : ''}`
          return <div key={o.token} className={`ag-out ag-out-${o.state}`} data-token={o.token}>
            <span className="ag-out-text">{said}</span>
            {o.state === 'sending'
              ? <Feedback phase="pending">{o.create ? '会話を作っています…' : '送信中…'}</Feedback>
              : <Feedback phase="bad" retry={o.refused ? undefined : () => void deliver(api, o).then(ok => { if (ok) { void p.refresh(); p.sent() } })} edit={() => void edit(o)}>
                {o.refused ? `送れません（再試行では解決しません）：${o.error ?? '理由不明'}` : `送れませんでした（入力は残してあります）：${o.error ?? '理由不明'}`}
              </Feedback>}
          </div>
        })}
      </div> : null}
      <div className="ag-compose-row">
        {canAttach(limits) ? <button type="button" className="ag-btn ag-btn-secondary ag-attach" title="ファイルを選ぶ（画像は貼り付け、ドロップもできます）" aria-label="ファイルを添付" disabled={lead} onClick={() => fileInput.current?.click()}>📎</button> : null}
        <input ref={fileInput} type="file" multiple hidden aria-label="ファイルを選ぶ" onChange={e => { addFiles([...(e.target.files ?? [])]); e.target.value = '' }} />
        <textarea ref={p.input} className="input ag-input" rows={2} aria-label="あなたの発言" enterKeyHint="send" title="Enter で送信 · Shift+Enter で改行"
          placeholder={placeholder} value={text}
          onChange={e => { setText(e.target.value); local.setDraft(conv, e.target.value) }}
          onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && e.keyCode !== 229) { e.preventDefault(); void submit() } }}
          onPaste={e => { const files = [...e.clipboardData.files]; if (!files.length) return; if (!canAttach(limits)) { setNote(noFilesWhy()); return } e.preventDefault(); addFiles(files) }} />
        <button type="button" className="ag-btn ag-btn-primary ag-send" disabled={r.kind === 'none' || partnerDown} onClick={() => void submit()}>送信</button>
      </div>
    </footer>
  )
}

// Who joins a room not created yet, whether ponderer leads from the start, and whether it is a check.
// It has no title: the first words name the room (challenge p4).
function NewRoomSetup({ setup, setSetup, participants, nameOf, facilitator }: { setup: local.Setup; setSetup: (s: local.Setup) => void; participants: Participant[]; nameOf: (p: string) => string; facilitator: string | null }) {
  const projects = participants.filter(p => p.kind === 'project' && (p.participant !== facilitator || p.converse || p.discuss))
  const flip = (id: string, on: boolean) => setSetup({ ...setup, members: on ? [...setup.members.filter(x => x !== id), id] : setup.members.filter(x => x !== id) })
  return (
    <div className="ag-setup" role="group" aria-label="新しい会話の設定">
      <div className="ag-setup-row" role="group" aria-label="参加するプロジェクト">
        <span className="ag-to-label">参加:</span>
        {projects.map(p => {
          const ok = p.state === 'available'
          return <label key={p.participant} className="ag-pick" title={ok ? p.agent ?? '' : `利用不可: ${p.problem ?? ''}`}>
            <input type="checkbox" checked={setup.members.includes(p.participant)} disabled={!ok} onChange={e => flip(p.participant, e.target.checked)} /> {nameOf(p.participant)}{ok ? '' : '（利用不可）'}
          </label>
        })}
      </div>
      <div className="ag-setup-row">
        {facilitator ? <label className="ag-pick ag-lead-pick" title="ponderer が最初の発言を依頼文として読み、参加者に声をかけて進めます">
          <input type="checkbox" checked={setup.facilitate} onChange={e => setSetup({ ...setup, facilitate: e.target.checked })} /> {nameOf(facilitator)}に進行を頼む</label> : null}
        <label className="ag-pick ag-check-pick" title="システムの確認やフィクスチャのための会話は、一覧の「動作確認」に分けて表示されます">
          <input type="checkbox" checked={setup.check} onChange={e => setSetup({ ...setup, check: e.target.checked })} /> 動作確認として作成</label>
      </div>
    </div>
  )
}
