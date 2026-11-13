# The character dialogue renderer

`render.ts` turns one recorded discussion message into one short line in its
speaker's character voice (argue p5). aghangout owns this contract and how it
reads; WFE's dialogue worker (agdevworld `workflow_editor/docs/dialogue.md`)
assembles the input, calls it, and keeps the results beside the archive.

```sh
node renderer/render.ts describe            # version, model, character export, cast, voice hashes
node renderer/render.ts prompt < req.json   # the prompt it would send (no model call)
node renderer/render.ts render < req.json   # one ag.dialogue-result.v1 on stdout
```

- **Input** (`ag.dialogue-request.v1`):
  - the language;
  - the discussion's id and title;
  - the participants (WFE's kind and project name);
  - the target message;
  - the context: earlier originals only.
- **Output** (`ag.dialogue-result.v1`):
  - `text`;
  - `renderer` and `voice`, which say which inputs it answers for;
  - `character`, `language`;
  - `usage`, as the model call reported it: model, cost and its basis,
    tokens, durations.
- **Characters** come from the pinned export in `app/public/cast/` and the
  mapping `app/cast.json`. A participant without a mapping or a character
  speaks in a neutral voice. `voice` is the hash of what the line depends
  on (name, nickname, lore, style), so a change in the characters project
  renders affected lines again and nothing else.
- **The model call** is Claude Code in print mode, with:
  - no tools, no MCP servers and no setting sources;
  - no session persistence;
  - a JSON schema for the answer;
  - the home directory as its working directory.

  It reads nothing but its prompt and can do nothing but answer.

  | Variable | Default |
  | --- | --- |
  | `AGHANGOUT_CLAUDE` | `claude` on `PATH`, else `~/.local/bin/claude` |
  | `AGHANGOUT_RENDER_MODEL` | `PROFILE.model` |
  | `AGHANGOUT_RENDER_TIMEOUT_MS` | 180000 |
- **`RENDERER`** names what the output depends on (prompt, schema, how
  input is read). Change it whenever any of these changes; cached lines are
  keyed by it.

`scripts/deploy.sh` installs the renderer with each release as
`<deploy dir>/renderer/<commit>/` (with the release's `cast.json` and export),
and points `<deploy dir>/renderer-current` at it. That folder is not served.

## Choices and their evidence (argue p5 step 3)

- **Model `sonnet`.** On p16-s3-room's 14 agent messages with the same
  prompt, `haiku` was about ten times cheaper at the same latency (7.9 s
  mean). It still broke the rules:
  - kept file paths and ran to 304 characters (#139);
  - misread the subject (#134 「会議室3枚」 for the three room images);
  - mistranslated a name (#136 「正面の部屋」 for the `front` room).

  `sonnet` kept the stance, questions and uncertainty of every line. Its
  measures are in step 3's report.
- **Length.** The first prompt let lines run to 286 characters; the
  current one aims for 60–120 Japanese characters and passes 160 only to
  keep an essential question or condition.
