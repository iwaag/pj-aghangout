// 進行中の会話 (the top page's working list) in React (refactor_aghangout p2): one compact row per open
// conversation — what is happening now, what comes next, what the person has to do — with an inline
// reply and the review action. Derivation is board.ts (`briefOf`); this file draws and wires. A reply
// is the room's own delivery (features/room/outbox.ts): the same stored outbox and token, `re` naming
// the question when one is awaited, so the room shows the same message on its way. Editors are keyed
// by conversation; while one has the focus the rows keep their order, so a row that updates does not
// move the one being written in.
import { useRef, useState } from 'react'
import { newToken, type ConversationRow } from '../../api.ts'
import { briefOf, iconUrl, type Brief, type IconName, type Tone } from '../../board.ts'
import { characterOf } from '../../characters.ts'
import * as local from '../../local.ts'
import { agoJa, titleOf } from '../../reading.ts'
import * as nav from '../../shell/nav.ts'
import { href } from '../../shell/route.ts'
import { services, useStore } from '../../shell/services.ts'
import { Feedback } from '../../ui/ui.tsx'
import { deliver, drop, put, useOutbox } from '../room/outbox.ts'
import { ReviewAction, roundOf } from '../room/ReviewAction.tsx'
import { forgetRow, lobby, readBoard, version } from './feeds.ts'

const nameOf = (workspace: string) => characterOf({ workspace }).name
const weight = (b: Brief) => b.human.kind === 'review' ? 0 : b.wantsReply ? 1 : b.current.tone === 'bad' ? 2 : b.current.tone === 'busy' ? 3 : b.current.tone === 'wait' ? 4 : 5

function Cell({ kind, label, s }: { kind: string; label: string; s: { icon: IconName; text: string; detail?: string | undefined; tone: Tone } }) {
  return (
    <div className={`bd-cell bd-${kind} bd-t-${s.tone}`}>
      <img className="bd-ic" src={iconUrl(s.icon)} alt="" width={20} height={20} loading="lazy" decoding="async" />
      <span className="bd-txt"><span className="bd-lab">{label}</span><span className="bd-main">{s.text}</span>{s.detail ? <span className="bd-sub">{s.detail}</span> : null}</span>
    </div>
  )
}

// How many open conversations wait for the person (the board's "your turn" mark on its icon).
export function yourTurn(): number {
  return (lobby.board.data?.rows ?? []).filter(d => briefOf(d, lobby.views.get(d.id) ?? null, nameOf).human.kind !== 'none').length
}

export function Board({ person }: { person: string | null }) {
  useStore(version)
  const [open, setOpen] = useState<Set<string>>(() => new Set())
  const editing = useRef(false)
  const order = useRef<string[]>([])
  const f = lobby.board
  const rows = f.data?.rows ?? []
  const items = rows.map(d => ({ d, b: briefOf(d, lobby.views.get(d.id) ?? null, nameOf) }))
    .sort((x, y) => weight(x.b) - weight(y.b) || y.d.updated.localeCompare(x.d.updated))
  // While an editor has the focus, rows already shown keep their places (new ones go last).
  if (editing.current) {
    const at = new Map(order.current.map((id, i) => [id, i]))
    items.sort((x, y) => (at.get(x.d.id) ?? 1e9) - (at.get(y.d.id) ?? 1e9))
  }
  order.current = items.map(x => x.d.id)
  const mine = items.filter(x => x.b.human.kind !== 'none').length
  const flip = (id: string) => setOpen(s => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n })
  return (
    <section className="board" aria-labelledby="board-heading"
      onFocus={e => { if ((e.target as HTMLElement).tagName === 'TEXTAREA') editing.current = true }}
      onBlur={e => { if ((e.target as HTMLElement).tagName === 'TEXTAREA') editing.current = false }}>
      <div className="bd-head">
        <h2 id="board-heading">進行中の会話</h2>
        <span className="bd-count">{f.data ? `${f.data.total}件${mine ? ` · あなたの対応 ${mine}件` : ''}` : ''}</span>
      </div>
      {f.error ? <Feedback phase="stale" retry={() => void readBoard()}>WFE が応答しません（{f.error}）。{f.data ? '前回読んだ一覧を表示しています。' : '再試行します。'}</Feedback> : null}
      {!f.data ? (f.error ? null : <p className="empty">読み込んでいます…</p>)
        : !items.length ? <p className="empty bd-empty">進行中の会話はありません。上のパートナーに話しかけるか、終了済みの会話を表示してください。</p>
          : <ol className="bd-list">{items.map(x => <BoardRow key={x.d.id} d={x.d} b={x.b} open={open.has(x.d.id)} flip={() => flip(x.d.id)} person={person} close={() => setOpen(s => { const n = new Set(s); n.delete(x.d.id); return n })} />)}</ol>}
      {f.data && f.data.total > rows.length ? <p className="small bd-more">ほかに {f.data.total - rows.length}件の会話があります。「すべての会話」から見られます。</p> : null}
    </section>
  )
}

function BoardRow({ d, b, open, flip, person, close }: { d: ConversationRow; b: Brief; open: boolean; flip: () => void; person: string | null; close: () => void }) {
  const who = d.participants.map(nameOf).join('・')
  const review = b.human.kind === 'review' ? b.human.review : null
  const reread = () => { forgetRow(d.id); void readBoard() }
  return (
    <li className={`bd-row bd-t-${b.human.kind === 'none' ? b.current.tone : 'you'}${open ? ' is-open' : ''}`} data-conversation={d.id} data-human={b.human.kind}>
      <div className="bd-line" onClick={e => { if (!(e.target as HTMLElement).closest('button, a, textarea, input')) flip() }}>
        <button type="button" className="bd-toggle" aria-expanded={open} data-control={`reply-${d.id}`} onClick={flip}>
          <span className="bd-title">{titleOf(d)}</span>
          <span className="bd-who">{who || '会話'} · {agoJa(d.updated)}</span>
        </button>
        <Cell kind="now" label="今" s={b.current} />
        <Cell kind="next" label="次" s={b.next} />
        <div className="bd-human">
          <Cell kind="you" label="あなた" s={{ icon: b.human.icon, text: b.human.text, tone: b.human.kind === 'none' ? 'quiet' : 'you' }} />
          {review ? <ReviewAction round={roundOf(review)} by={person} done={reread} label={review.state === 'reviewing' ? 'レビューを続ける' : 'レビューへ'} /> : null}
        </div>
      </div>
      {open ? <BoardReply d={d} b={b} done={() => { close(); reread() }} /> : null}
    </li>
  )
}

// The inline reply: the answer wording only when a question is really awaited from the person.
function BoardReply({ d, b, done }: { d: ConversationRow; b: Brief; done: () => void }) {
  const [text, setText] = useState(() => local.draft(d.id))
  const outbox = useOutbox(d.id).filter(o => !o.create)
  const ask = b.ask
  const ctx = ask ? null : contextOf(d)
  const quote = ask ? (ask.question ? { who: `質問 #${ask.message}（${ask.from}）`, text: ask.question } : null) : ctx
  const sending = outbox.some(o => o.state === 'sending')
  const send = async () => {
    const body = text.trim()
    if (!body || sending) return
    const out: local.Outgoing = { conv: d.id, token: newToken(), text: body, at: new Date().toISOString(), state: 'sending', error: null, refused: false, ...(ask ? { re: [ask.message] } : {}) }
    put(out)
    setText(''); local.setDraft(d.id, '')
    if (await deliver(services.api, out)) done()
  }
  return (
    <div className="bd-reply">
      {quote ? <blockquote className="bd-q"><span className="bd-qwho">{quote.who}</span>{quote.text.length > 400 ? `${quote.text.slice(0, 400)}…` : quote.text}</blockquote> : null}
      <textarea className="bd-input" rows={3} data-conv={d.id} aria-label={`「${titleOf(d)}」への返信`} value={text}
        placeholder={ask ? '質問への答えを書く（Enterで送信、Shift+Enterで改行）' : '返信を書く（Enterで送信、Shift+Enterで改行）'}
        onChange={e => { setText(e.target.value); local.setDraft(d.id, e.target.value) }}
        onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && e.keyCode !== 229) { e.preventDefault(); void send() } }} />
      <div className="bd-actions">
        <button type="button" className="ag-btn ag-btn-primary ag-btn-small bd-send" aria-busy={sending} disabled={sending || !text.trim()} onClick={() => void send()}>{sending ? '送信中…' : ask ? '答える' : '送る'}</button>
        <span className="ag-muted">{ask ? `質問 #${ask.message} への答えとして、質問した run に届きます` : '会話への返信として届きます'}</span>
        <a className="bd-open" href={href({ conv: d.id })} onClick={e => { if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return; e.preventDefault(); nav.go(href({ conv: d.id })) }}>会話を開く →</a>
      </div>
      {outbox.map(o => o.state === 'sending' ? <Feedback key={o.token} phase="pending">送信中…</Feedback>
        : <Feedback key={o.token} phase="bad" retry={o.refused ? undefined : () => void deliver(services.api, o).then(ok => { if (ok) done() })}
          edit={() => { if (!text.trim()) { setText(o.text); local.setDraft(d.id, o.text) } drop(o.token) }}>
          {o.refused ? `送れません（再試行では解決しません）：${o.error ?? '理由不明'}` : `送れませんでした（入力は残してあります）：${o.error ?? '理由不明'}`}「{o.text.length > 60 ? `${o.text.slice(0, 60)}…` : o.text}」
        </Feedback>)}
    </div>
  )
}

// What a reply answers when no question is awaited: the newest agent message (the row carries only the
// newest message; when that is the person's own, the few before it are read once per newest message).
const context = new Map<string, { newest: number; said: { who: string; text: string } | null }>()
const reading = new Set<string>()
function contextOf(d: ConversationRow): { who: string; text: string } | null {
  const l = d.last
  if (l && l.role === 'agent') return { who: `最新の発言（${nameOf(l.participant ?? l.author)}）`, text: l.text }
  const c = context.get(d.id)
  if (c && c.newest === d.newest) return c.said
  if (!reading.has(d.id)) {
    reading.add(d.id)
    void services.api.view(d.id, Math.max(0, d.newest - 12)).then(v => {
      const m = [...(v?.messages ?? [])].reverse().find(x => x.role === 'agent')
      context.set(d.id, { newest: d.newest, said: m ? { who: `直近の発言（${nameOf(m.participant ?? m.author)}）`, text: m.text } : null })
    }).catch(() => context.set(d.id, { newest: d.newest, said: null })).finally(() => { reading.delete(d.id); version.set(version.get() + 1) })
  }
  return null
}
