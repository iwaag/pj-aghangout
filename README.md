# aghangout

A place to casually meet and talk with the project agents of an agdev installation. You pick a partner (Front, Forge, Archsage, …), talk in their room, and follow the work
they do for you. It is a small visual novel you talk in: the partner stands in their room, their lines
play in a dialogue box, and their questions, progress and results are a click away. The same page also
lists and reads multi-party discussions, and records and reads *challenges* (problems worth keeping).

aghangout is a **web page for an agdev installation**, not a stand-alone chat application. All
conversations, runs and results belong to the installation's workflow editor (WFE) service; this page
only uses WFE's documented conversation contract (`/wfe/api/conversations`) and posts what you type. It
holds no credential, invents no reply, and stores no second copy of a conversation (your unsent drafts
and display preferences stay in your browser). Without a WFE to talk to it shows the lobby as
unavailable.

## What it fills in agdev

| Role | What it is |
| --- | --- |
| `conversation-page` | the page, served at `/hangout/` on the installation's origin |
| `dialogue-renderer` | `renderer/render.ts`: turns one discussion message into one short line in its speaker's voice, called by WFE's dialogue worker |

`devdocs/workflows/change.yaml` is the workflow for changing the page. The owner's installation also
gives the project a shared `discuss` workflow (so its agent can take part in conversations) from its own
private catalog; that workflow is not part of this repository and `project.yaml` does not name it, so the
page and the project work without it (the agent simply does not join discussions).

## Notices (お知らせ)

The top page is a head (title, the Ponderer chip, 「＋ 新しい会話」) and a row of icons, one per view: お知らせ,
対応待ち, 進行中の会話, ワーカーPC, すべての会話, 課題, カタログ. An icon opens its view below the row, one view at a time; another
icon switches, the same icon, ✕ or Esc closes it. A view is read when it opens and when you press 「↻ 更新」 (its header
says how long ago it was read); an open view is re-read every 15 s, except すべての会話, which is not read by a timer.
Only the small badges on the icons are refreshed every 60 s, and nothing is read while the tab is hidden. The checks
for this are scripted against the page's stand-in for WFE (Chromium, including a 390 px width); they have not been
run on WebKit or a phone, with a screen reader, or against another installation.

The お知らせ view shows the notices that a **signaller** holds for you
(<https://github.com/iwaag/pj-signaller>, its `schedule` service). The page finds that service through WFE's
service directory (`GET api/services?project=signaller`), reads `GET <schedule url>api/notices`
(`app/src/notices.ts`) and lists one line per notice: the title (a link, if it is an http(s) address),
who posted it and when. Without a running signaller `schedule` service, or when it cannot be read, nothing
is shown (a line in the browser console only). Install signaller in the same installation to see notices
(for example requests that other projects raise for you). The behaviour is covered by unit tests on the
reader (`app/test/notices.test.ts`); it has not been reproduced against another installation.

## Catalog (カタログ)

The カタログ view shows the person's catalog of braindumps as WFE serves it (`GET api/catalog`): the latest ten,
newest first, and a search box over the whole list (path, title, tags and the excerpt WFE sends, which is not
necessarily the full text; every word must match). An entry opens WFE's Catalog page in a new tab, or starts a
conversation citing it. 「＋ 新しいブレインダンプ」 opens this page's own editor (Markdown with preview, tags, an
optional path): it saves drafts through WFE (`POST api/catalog/drafts`, then `PUT api/catalog/drafts/<id>`) and
「登録する」 registers one (`POST api/catalog/drafts/<id>/register`), which makes one catalog commit in the person's
name. This is the only thing the page writes to the catalog; it does not edit, archive or remove braindumps. Covered
by unit tests and the stand-in; not reproduced against another installation.

## Citing a guild request

If the installation also runs the guild service of <https://github.com/iwaag/pj-agguild>, a conversation's
ギルド依頼 panel lists this site's incoming requests, and you can cite one revision in a message to talk it over
before deciding anything. Citing posts and accepts nothing: at Send the revision is read and frozen into the
message as a labelled quotation (request id and revision, requester, input file names, sizes and SHA-256, and the
text), shown as a card with the request's current state. Without the guild service the panel says so and the rest
of the page is unaffected. Covered by unit tests and the stand-in; not reproduced against another installation.

## Summon it

In an agdev installation, add an entry to a summonplan and apply it with `agdev core summon apply` (see agdev's
`core/docs/summon.md`):

```yaml
- project: aghangout
  source: https://github.com/iwaag/pj-aghangout.git
  commit: <an exact commit of this repository>
  roles: {conversation-page: true, dialogue-renderer: true}
```

Apply fetches that commit, pushes the history unchanged into the installation's own Git server,
registers the project, obtains a workspace and, for both roles, runs `scripts/deploy.sh` with
`AGDEV_DEPLOY_DIR` set. The script builds from `HEAD` into `$AGDEV_DEPLOY_DIR/current/` (the page) and
leaves the renderer at `$AGDEV_DEPLOY_DIR/renderer-current/renderer/render.ts`.

## What the host needs

- **Node.js 24 or newer** (the scripts and renderer run TypeScript directly) and **npm**, with network
  access for `npm ci`.
- `git` (the deploy script builds from a committed revision).
- For the renderer only: the **Claude Code CLI** (`claude` on `PATH`, or `AGHANGOUT_CLAUDE`); it is
  called without tools, in print mode, with only its prompt. See `renderer/README.md`.
- For the browser checks only (`npm run browser-check`): Playwright's Chromium and/or WebKit.

## Build and try it by yourself

```sh
cd app
npm ci
npm run check            # typecheck, build, unit tests
npm run build && npm run fixture   # the page under /hangout/ with a scripted stand-in for WFE, on :5190
npm run browser-check              # drives the built page against the stand-in (needs Playwright browsers)
```

`npm run dev` serves the page on :5180 and proxies `/wfe/` to `WFE_ORIGIN` (default
`http://localhost:8093`). `scripts/deploy.sh status` lists installed releases and
`scripts/deploy.sh activate <commit>` switches back to one.

## Characters

Which character stands for which participant, and in which room, is `app/cast.json`. The characters
(names, lore, speaking style, portraits, room pictures) are a pinned export in `app/public/cast/`
(`characters.json`, schema `ag.characters.v1`). A partner WFE offers without a character is shown
plainly. The export is **vendored**: it is committed here and was made from a characters project
that is not public. `npm run characters -- <rev>` (`app/scripts/characters.ts`) refreshes it from a
characters project of your own (`CHARACTERS_REPO`). See `app/public/cast/README.md` for the terms
of the images.

## What it does not cover

- It is not usable without an agdev installation's WFE; the fixture is a stand-in for development and
  checks, not a server.
- Unit tests and the browser checks run on the fixture. They have been run by the author on one
  development host (Chromium and WebKit); no independent reproduction exists. Nothing here shows how it
  behaves against every WFE version.
- The interface text is mostly Japanese; the dialogue lines can be rendered in Japanese or English.
- Where the dialogue renderer's output varies: lines are produced by a language model and are a
  presentation of the original message, never a replacement for it.

## Licence

CC0-1.0 (public domain dedication); see `LICENSE`.
