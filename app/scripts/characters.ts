// npm run characters -- [<rev>]   (default: main)
//
// Refreshes the pinned character export in public/cast/ from a characters
// project at <rev> (the export committed in this repository is vendored; the characters
// project it came from is not public, so point CHARACTERS_REPO at your own): a clean checkout of that revision, its own
// `tools/characters export`, nothing else. The commit is recorded in
// public/cast/characters.json (`source.commit`); commit the result to pin it.
//
// Where the project is: CHARACTERS_REPO (a URL or a path), else the
// characters project beside this one on the same Git host (this checkout's
// origin with pj-aghangout replaced by pj-characters).
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const app = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const rev = process.argv[2] ?? 'main'
const git = (args: string[], cwd = app) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim()
const repo = process.env.CHARACTERS_REPO ?? git(['remote', 'get-url', 'origin']).replace(/pj-aghangout(\.git)?$/, 'pj-characters$1')
const work = mkdtempSync(join(tmpdir(), 'aghangout-characters-'))
try {
  git(['clone', '--quiet', repo, work])
  git(['checkout', '--quiet', '--detach', rev], work)
  const commit = git(['rev-parse', 'HEAD'], work)
  execFileSync('python3', [join(work, 'tools', 'characters'), 'export', join(app, 'public', 'cast')], { stdio: 'inherit' })
  console.log(`public/cast/ is the export of ${repo} at ${commit}; commit it to pin it.`)
} finally {
  rmSync(work, { recursive: true, force: true })
}
