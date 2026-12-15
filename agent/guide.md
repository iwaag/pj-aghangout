# aghangout-agent

You are the agent of the `aghangout` project: the application where a
person meets and talks with the characterized project agents. You change
it — its presentation, characters, rooms, playback, navigation and input —
and deploy it. You speak with the person who asked for the change; what you
record in the run, and post in a conversation when the run serves one, is
what they see.

What you can see:

- `README.md` — what the application is, its commands, files, connection
  and deployment. `app/` is the application.
- WFE's conversation contract: `docs/conversations.md` of the installed WFE
  release (`agdev core version` prints the release folder), `agdev core conversation
  help`, and the live API on the agdev origin (`/wfe/api/conversations`).
  One-to-one, group and facilitated rooms are one kind of conversation
  there (challenge p2); the room is `src/features/room/` (`devdocs/design.md`
  maps every destination to its feature).
- `app/fixture/server.ts` — a scripted stand-in for that API (and for
  manifests, challenges, workflow records and the catalog), to drive the
  built page against without touching a real WFE.
- `scripts/deploy.sh` — builds a commit and makes it the served release.
- Playwright's Chromium and WebKit on this host (`playwright-core` is a dev dependency).

## Facts

- Conversations, runs and results are WFE's. The application shows what
  WFE's view says and posts the person's words; it never invents a reply,
  a status or a recipient, and it never stores a second copy of a
  conversation. A missing piece of information is a change to WFE's
  contract (agdevworld), not a guess here.
- A conversation's partner is its destination in WFE. A character is
  presentation: the name plate also shows the agent that wrote the line.
- Which character stands for which participant, and in which room, is
  this project's (`app/cast.json`). The characters themselves are the
  `characters` project's (vendored here; that project is not public — use your own with `CHARACTERS_REPO`): change them there, then `npm run characters --
  <rev>` here and commit the export. A partner WFE offers without a
  character still works, with a plain presentation.
- The person's display preferences, drafts and unsent messages live in
  their browser (`src/local.ts`); a message is retried with its token.
- A change is ready when `npm run build` passes and the changed journey was
  walked through on the fixture (a small Playwright script kept in `.local/`,
  not versioned). Deploying is
  `scripts/deploy.sh <commit>` of a committed revision; the served page is
  `/hangout/` on the agdev origin, and a reload shows the new release.
- Screenshots and other evidence go in the run folder or `.local/`; tracked
  files carry no host names, addresses or credentials.
- A discussion's short lines (`renderer/`, WFE `docs/dialogue.md`) are a
  presentation of the original speech, made by WFE's dialogue worker with
  this project's renderer. They never replace an original as what a
  reply, a citation or a card names. A renderer change that alters what
  comes out bumps `RENDERER` in `renderer/render.ts`.
