// Playback in React (refactor_aghangout p2): the room's messages one at a time, with the speaker's
// character — the partner's portrait in a one-to-one room, everyone at the table otherwise — in the same
// room as reading: one conversation, one composer, one delivery. The cursor belongs to the room
// (RoomPage), so switching to reading and back keeps it. A short character line stands in for an agent
// message as in the reader; reply, 原文 and citations address the original message. Following the newest
// line, a new one plays as it arrives; reading an older one, new lines wait behind ▶ with a count.
import { useEffect, useRef, useState } from 'react'
import type { BraindumpAttachment, ChallengeAttachment, ConversationView, DialogueItem, Message } from '../../api.ts'
import { asset } from '../../dom.ts'
import { characterOf, MEETING_ROOM, personAccent, sharedAccent } from '../../characters.ts'
import { openRequests, projectMembers, reached, speakerOf } from '../../conversation.ts'
import * as local from '../../local.ts'
import { KIND_WORDS, reveal, step, unseenAfter, type Cursor } from '../../model.ts'
import { agoJa } from '../../reading.ts'
import { services } from '../../shell/services.ts'
import type { Participant } from '../../api.ts'
import { Text } from './MessageSlip.tsx'
import { citeLabel, citeNote, SentFiles } from './Attachments.tsx'
import { filesOf } from '../../files.ts'

export interface PlayerProps {
  v: ConversationView | null
  exists: boolean | null
  partner: string | null
  participants: Participant[]
  members: string[] // a room not created yet: those chosen (and the facilitator)
  cursor: Cursor
  setCursor: (c: Cursor) => void
  nameOf: (p: string) => string
  line: (m: Message) => DialogueItem | null // the ready short line, if any
  opened: Set<number>
  onToggle: (id: number) => void
  onReply: (id: number) => void
  onRecord: (m: Message) => void
  openChallenge: (id: string, commit: string) => void
  jump: (id: number) => void
}

const charOf = (participants: Participant[], ws: string) => { const p = participants.find(x => x.participant === ws); return characterOf({ workspace: ws, projectName: p?.projectName ?? null, intent: p?.intent ?? null }) }

export function Player(p: PlayerProps) {
  const { v, cursor } = p
  const items = v?.messages ?? []
  const m = cursor.index >= 0 ? items[cursor.index] ?? null : null
  const shared = v ? v.conversation.mode !== 'direct' : !p.partner
  const pc = p.partner ? charOf(p.participants, p.partner) : null
  const lineItem = m ? p.line(m) : null
  const text = m ? (lineItem && !p.opened.has(m.id) ? lineItem.text! : m.text) : ''
  const [shown, setShown] = useState<{ id: number; text: string; done: boolean } | null>(null)
  const raf = useRef(0)
  const box = useRef<HTMLDivElement>(null)
  const lineEl = useRef<HTMLDivElement>(null)

  // Typing: a new agent line not seen before plays; anything else is shown at once.
  useEffect(() => {
    cancelAnimationFrame(raf.current)
    if (!m) { setShown(null); return }
    const cps = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : local.charsPerSecond(local.prefs().speed)
    const animate = m.role === 'agent' && m.id > local.seen(v!.conversation.id) && cps > 0 && shown?.id !== m.id
    if (!animate) { setShown({ id: m.id, text, done: true }); return }
    const start = performance.now()
    const tick = () => { const r = reveal(text, performance.now() - start, cps); setShown({ id: m.id, text: r.shown, done: r.done }); if (!r.done) raf.current = requestAnimationFrame(tick) }
    raf.current = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf.current)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [m?.id, text])
  useEffect(() => { if (v && cursor.seen) local.setSeen(v.conversation.id, cursor.seen) }, [v, cursor.seen])
  const finish = () => { cancelAnimationFrame(raf.current); if (m) setShown({ id: m.id, text, done: true }) }
  const move = (by: number) => { p.setCursor(step(cursor, items, by)); if (lineEl.current) lineEl.current.scrollTop = 0 }

  // Arrow keys move through the lines (not while writing); Enter or Space on the line finishes typing.
  useEffect(() => {
    const onKeys = (e: KeyboardEvent) => {
      const a = document.activeElement
      if (a instanceof HTMLTextAreaElement || a instanceof HTMLInputElement || a instanceof HTMLSelectElement || e.altKey || e.metaKey || e.ctrlKey || e.isComposing) return
      if (a && !box.current?.contains(a) && a !== document.body) return
      if (e.key === 'ArrowLeft') { e.preventDefault(); move(-1) }
      else if (e.key === 'ArrowRight') { e.preventDefault(); move(1) }
      else if ((e.key === 'Enter' || e.key === ' ') && (a === lineEl.current || a === document.body)) { e.preventDefault(); finish() }
    }
    window.addEventListener('keydown', onKeys)
    return () => window.removeEventListener('keydown', onKeys)
  })

  const speaking = m ? speakerOf(m) : null
  const c = m && m.role !== 'person' ? charOf(p.participants, speakerOf(m)) : null
  const accent = c?.accent ?? (m ? personAccent() : pc?.accent ?? sharedAccent())
  const fac = p.participants.find(x => x.kind === 'facilitator')?.participant ?? null
  const members = v ? projectMembers(v) : p.members
  const open = openRequests(v)
  const run = m?.run ? v?.runs.find(r => r.key === m.run) : null
  const unseen = unseenAfter(cursor, items)
  const background = `url("${asset(!shared && pc ? pc.room : MEETING_ROOM)}")`
  return (
    <section className={`ag-player${shared ? ' meeting' : ''}`} ref={box} aria-label="再生" style={{ ['--room' as string]: background, ['--accent' as string]: !shared && pc ? pc.accent : sharedAccent() }}>
      <div className={`stage${shared ? ' meeting-stage' : ''}`}>
        {shared ? <div className="seats">{members.map(ws => {
          const ch = charOf(p.participants, ws)
          const busy = open.find(l => l.invitation.participant === ws)
          const leads = v?.conversation.facilitation?.workspace === ws || (!v && fac === ws)
          return <div key={ws} className={`seat${ws === speaking ? ' speaking' : ''}`} style={{ ['--accent' as string]: ch.accent }} title={`${ch.name} (${ws})${leads ? ' — 進行役' : ''}`}>
            {ch.face ? <img className="seat-face" src={ch.faceSmall ?? ch.face} alt="" /> : <div className="seat-face plain">{ch.name.slice(0, 2)}</div>}
            <span className="seat-name">{ch.name}{leads ? <span className="seat-role"> 進行</span> : null}</span>
            {busy ? <span className={`seat-state ${busy.phase}`}>{busy.phase === 'working' ? '対応中…' : '順番待ち'}</span> : null}
          </div>
        })}</div> : pc ? (pc.face ? <img className="portrait" src={pc.face} alt={pc.name} /> : <div className="portrait plain" aria-label={pc.name}>{pc.name.slice(0, 2)}</div>) : null}
        <div className={`dialogue${m?.kind === 'synthesis' ? ' synthesis' : ''}${m?.kind === 'announce' ? ' announce' : ''}`} style={{ ['--accent' as string]: accent }} aria-live="polite">
          {!m ? <>
            <div className="plate"><span className="name">{pc?.name ?? 'Meeting room'}</span></div>
            <div className="line" tabIndex={0} ref={lineEl}><p className="narration">{p.exists === null ? '会話を開いています…'
              : p.exists === false && pc ? `${pc.name}がいます。${pc.role} 下の欄から話しかけてください。返答、質問、頼んだ作業の結果はここに届きます。`
                : p.exists === false ? '新しい会話です。参加するプロジェクトを選んで、あなたの願いを書いてください（タイトルは自動で付きます）。'
                  : 'まだ誰も発言していません。'}</p></div>
          </> : <>
            <div className="plate">
              <span className="name">{m.role === 'person' ? p.nameOf(m.author) : c!.name}</span>
              {m.role === 'agent' ? <span className="author" title="この発言を書いたエージェント">{m.author}</span> : m.via ? <span className="author">via {m.via}</span> : null}
              {m.addressed.length && shared ? <span className="re">→ {m.addressed.map(x => x.includes('/') ? x : p.nameOf(x)).join('、')}</span> : null}
              {KIND_WORDS[m.kind] ? <span className={`kind k-${m.kind}`}>{m.kind === 'synthesis' ? '要約（解釈）' : KIND_WORDS[m.kind]}</span> : null}
              {m.re.length ? <span className="re">返信先 {m.re.map(n => <button key={n} type="button" className="cite" onClick={() => p.jump(n)}>#{n}</button>)}</span> : null}
              <span className="at" title={m.at}>#{m.id} · {agoJa(m.at)}</span>
            </div>
            <div className={`line${shown && !shown.done ? ' typing' : ''}${text !== m.text ? ' short-line' : ''}`} tabIndex={0} ref={lineEl} onClick={finish}
              aria-label={text !== m.text ? `${c?.name ?? ''}の短い表示（原文は「原文を表示」）` : undefined}>
              <Text text={shown?.id === m.id ? shown.text : text} />
            </div>
            <div className="chips">
              {m.runUrl ? <a className="chip" href={m.runUrl} target="_blank" rel="noopener" title={m.run ?? ''}>run {m.run!.split('/').slice(1).join('/')}{run?.status ? ` · ${run.status.label}` : ''} ↗</a> : null}
              {(run?.presentations ?? []).map(x => <a key={x.url} className="chip review" href={x.url} target="_blank" rel="noopener">review: {x.title} ↗</a>)}
              {(m.role === 'person' ? reached(v, m) : []).map((r, i) => <span key={i} className={`chip inv-${r.state}`}>→ {p.nameOf(r.participant)}: {r.state}</span>)}
              {(m.attachments ?? []).filter((x): x is ChallengeAttachment => x.kind === 'challenge').map(a => <button key={a.id} type="button" className="chip attach-sent" onClick={() => p.openChallenge(a.id, a.commit)}>課題 {a.id}「{a.title}」{a.latest && a.latest.commit !== a.commit ? '・最新版あり' : ''}</button>)}
              {(m.attachments ?? []).filter((x): x is BraindumpAttachment => x.kind === 'braindump').map(a => <a key={a.id} className="chip attach-sent cite-sent" href={`${services.home}#/catalog`} target="_blank" rel="noopener">{citeLabel(a)}{citeNote(a)}</a>)}
              {filesOf(m.attachments).length ? <SentFiles compact files={filesOf(m.attachments)} url={(a, d) => services.api.attachmentUrl(a, d)} /> : null}
              {lineItem ? <button type="button" className="chip dl-chip" aria-pressed={p.opened.has(m.id)} onClick={() => p.onToggle(m.id)}>{p.opened.has(m.id) ? '短い表示に戻す' : '原文を表示'}</button> : null}
              <button type="button" className="chip record" title="この発言を出どころにして課題を記録します" onClick={() => p.onRecord(m)}>課題に記録</button>
              <button type="button" className="chip answer" onClick={() => p.onReply(m.id)}>{m.kind === 'question' && v?.asking.includes(m.id) ? `答える（#${m.id}）` : `#${m.id} に返信`}</button>
            </div>
          </>}
          <div className="box-foot">
            <div className="pager">
              <button type="button" className="nav" disabled={cursor.index <= 0} onClick={() => move(-1)} aria-label="前の発言">◀</button>
              <span className="count">{items.length ? `${cursor.index + 1} / ${items.length}` : '0 / 0'}</span>
              <button type="button" className="nav" disabled={cursor.index >= items.length - 1} onClick={() => move(1)} aria-label={unseen ? `次の発言（新しい発言 ${unseen}件）` : '次の発言'}>{unseen ? `▶ 新しい発言 ${unseen}件` : '▶'}</button>
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}
