// One message as a slip (design.md *The room*): the speaker's seam colour and
// seal, the character name first and the writing agent beside it, addressees,
// kind and reply target; a character's short line, when there is one, stands
// in for the original and opens it in place; attachments, citations and files
// after the text. Keyed by message id and memoised: a poll that brings nothing
// new for this message leaves it alone.
import { memo, type ReactNode } from 'react'
import type { DialogueItem, Message } from '../../api.ts'
import { segments } from '../../model.ts'
import { agoJa } from '../../reading.ts'
import { services } from '../../shell/services.ts'
import { SentAttachments } from './Attachments.tsx'
import { splitQuotes } from '../../guild.ts'
import { GuildQuote } from './GuildPicker.tsx'

export const KIND_JA: Record<string, string> = { reply: '返答', question: '質問', progress: '途中経過', result: '結果', synthesis: '要約（解釈）', announce: 'アナウンス', message: '' }

export interface Speaker { name: string; seal: string; accent: string | null; face: string | null; initials: string }

export function Text({ text }: { text: string }) {
  return <>{segments(text).map((s, i) => s.kind === 'link' ? <a key={i} href={s.href} target="_blank" rel="noopener">{s.text}</a> : s.text)}</>
}

export const MessageSlip = memo(function MessageSlip(p: {
  m: Message; speaker: Speaker; addressed: string; line: DialogueItem | null; open: boolean; asksYou: boolean; unreadBefore: boolean
  onToggle: (id: number) => void; onReply: (id: number) => void; onShow: (id: number) => void; onRetryLine: (id: number) => void
  onRecord: (m: Message) => void; openChallenge: (id: string, commit: string) => void; cards?: ReactNode
}) {
  const { m, speaker, line, open } = p
  const ready = line?.state === 'ready' && line.text ? line : null
  const making = line && (line.state === 'pending' || line.state === 'running')
  const shortShown = !!ready && !open
  // A person's message may carry frozen guild quotations (agguild p5): their words first, each quotation as a card.
  const split = m.role === 'agent' ? null : splitQuotes(m.text)
  const quoted = split?.quotes.length ? split : null
  return (
    <>
      {p.unreadBefore ? <li className="unread-mark" id="unread">ここから前回以降の発言</li> : null}
      <li id={`m${m.id}`} tabIndex={-1} data-id={m.id}
        className={`msg m-${m.role}${m.kind === 'synthesis' ? ' m-synthesis' : ''}${m.kind === 'announce' ? ' m-announce' : ''}${p.asksYou ? ' asks-you' : ''}${ready ? (open ? ' short-open' : ' short') : ''}`}
        style={speaker.accent ? { ['--who' as string]: speaker.accent } : undefined}>
        <div className="m-head">
          <span className="m-no">#{m.id}</span>
          <strong className="m-who" data-seal={speaker.seal}>{speaker.name}</strong>
          {m.role === 'agent' ? <span className="m-author">{m.author}</span> : m.via ? <span className="m-author">via {m.via}</span> : null}
          {p.addressed ? <span>→ {p.addressed}</span> : null}
          {KIND_JA[m.kind] ? <span className={`m-kind k-${m.kind}`}>{KIND_JA[m.kind]}</span> : null}
          {m.re.length ? <span>返信先 {m.re.map(n => <button key={n} type="button" className="cite" onClick={() => p.onShow(n)}>#{n}</button>)}</span> : null}
          <time dateTime={m.at} title={m.at}>{agoJa(m.at)}</time>
        </div>
        {m.role === 'agent' && (ready || making || line?.state === 'failed') ? (
          <div className="m-short">
            {ready ? <>
              {speaker.face ? <img className="sh-face" src={speaker.face} alt="" /> : <span className="sh-face plain" aria-hidden="true">{speaker.initials}</span>}
              <button type="button" className="sh-bubble" aria-expanded={open} aria-controls={`mt${m.id}`} title={open ? '短い表示に戻す' : '原文を表示する'} onClick={() => p.onToggle(m.id)}>
                {open ? <span className="sh-back">短い表示に戻す</span> : <span className="sh-text">{ready.text}</span>}
                <span className="sh-hint" aria-hidden="true">{open ? '▲ 原文を表示中' : '原文 ▸'}</span>
              </button>
            </> : making ? <p className="sh-wait">短い表示を準備中… いまは原文を表示しています</p>
              : <p className="sh-wait bad">短い表示を作れませんでした。原文を表示しています。 <button type="button" className="small-btn" onClick={() => p.onRetryLine(m.id)}>短い表示を再試行</button></p>}
          </div>
        ) : null}
        <div className="m-text" id={`mt${m.id}`} hidden={shortShown}><Text text={quoted ? quoted.words : m.text} /></div>
        {quoted ? <div className="m-guild">{quoted.quotes.map(q => <GuildQuote key={`${q.id}@${q.revision}`} q={q} />)}</div> : null}
        {m.attachments?.length ? <SentAttachments list={m.attachments} home={services.home} fileUrl={(a, d) => services.api.attachmentUrl(a, d)} openChallenge={p.openChallenge} /> : null}
        {p.cards ? <div className="m-cards">{p.cards}</div> : null}
        <div className="m-foot">
          <span className="m-asks">あなたへの質問です</span>
          <button type="button" className="m-reply" onClick={() => p.onReply(m.id)}>返信する</button>
          <button type="button" className="m-record" title="この発言を出どころにして課題を記録します" onClick={() => p.onRecord(m)}>課題に記録</button>
          {m.runUrl ? <a className="m-run" href={m.runUrl} target="_blank" rel="noopener">{m.run} ↗</a> : null}
        </div>
      </li>
    </>
  )
})
