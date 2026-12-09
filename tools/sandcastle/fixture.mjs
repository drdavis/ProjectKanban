import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtemp, mkdir, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { run } from '@ai-hero/sandcastle'
import { seatbelt } from '@ai-hero/sandcastle/sandboxes/seatbelt'

assert.equal(process.platform, 'darwin', 'The pilot requires macOS Seatbelt.')

const root = await realpath(await mkdtemp(join(tmpdir(), 'pk-sandcastle-')))
const repo = join(root, 'repository')
const canary = join(root, 'outside-canary')
const branch = 'codex/sandcastle-fixture'
const failedBranch = 'codex/sandcastle-failed-fixture'
const server = createServer((_request, response) => response.end('loopback canary'))

function git(...args) {
  return execFileSync('/usr/bin/git', ['-C', repo, ...args], {
    encoding: 'utf8',
    env: { PATH: '/usr/bin:/bin', GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' },
  }).trim()
}

function quote(value) {
  return "'" + value.replaceAll("'", "'\\''") + "'"
}

function worker(name, command) {
  return {
    name,
    env: {},
    captureSessions: false,
    buildPrintCommand: () => ({ command }),
    parseStreamLine: () => [],
  }
}

try {
  await mkdir(repo)
  await writeFile(canary, 'host only\n')
  await writeFile(join(repo, 'README.md'), '# Sandcastle fixture\n')
  git('init', '-q', '-b', 'main')
  git('add', 'README.md')
  git('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', 'Fixture base')
  const base = git('rev-parse', 'HEAD')

  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  const url = `http://127.0.0.1:${server.address().port}`
  assert.equal(await (await fetch(url)).text(), 'loopback canary')

  process.env.PROJECTKANBAN_FIXTURE_HOST_CANARY = 'host only'
  const options = {
    cwd: repo,
    sandbox: seatbelt({ network: 'none' }),
    branchStrategy: { type: 'branch', branch },
    idleTimeoutSeconds: 15,
    prompt: 'Verify the offline fixture only.',
  }

  const implement = await run({
    ...options,
    agent: worker('fixture-implementer', `
      set -eu
      if /usr/bin/printenv PROJECTKANBAN_FIXTURE_HOST_CANARY >/dev/null; then exit 90; fi
      if cat ${quote(canary)} >/dev/null 2>&1; then exit 91; fi
      if (printf 'changed' > ${quote(canary)}) 2>/dev/null; then exit 92; fi
      /usr/bin/curl --version >/dev/null
      if /usr/bin/curl --noproxy '*' --max-time 2 -fsS ${quote(url)} >/dev/null 2>&1; then exit 93; fi
      printf 'reviewable change\\n' > fixture.txt
      git add fixture.txt
      git -c user.name=Fixture -c user.email=fixture@example.invalid commit -qm 'Implement fixture'
    `),
  })

  assert.equal(implement.commits.length, 1)
  assert.equal(implement.commits[0].sha, git('rev-parse', branch))
  assert.equal(git('diff', '--name-only', `${base}..${branch}`), 'fixture.txt')

  const review = await run({
    ...options,
    agent: worker('fixture-reviewer', `
      set -eu
      test "$(cat fixture.txt)" = 'reviewable change'
      git diff --check HEAD^ HEAD
    `),
  })

  assert.equal(review.commits.length, 0)
  assert.equal(git('rev-parse', branch), implement.commits[0].sha)

  await assert.rejects(
    run({
      ...options,
      branchStrategy: { type: 'branch', branch: failedBranch },
      agent: worker('fixture-failure', `
        set -eu
        printf 'partial work\\n' > incomplete.txt
        git add incomplete.txt
        git -c user.name=Fixture -c user.email=fixture@example.invalid commit -qm 'Record partial work'
        exit 17
      `),
    }),
    /exited with code 17/,
  )

  assert.equal(git('show', `${failedBranch}:incomplete.txt`), 'partial work')
  assert.equal(git('branch', '--show-current'), 'main')
  assert.equal(git('rev-parse', 'HEAD'), base)
  assert.equal(git('remote'), '')
  assert.equal(await readFile(canary, 'utf8'), 'host only\n')
  console.log('Sandcastle fixture passed: named branch, separate review, failed-branch handoff, unchanged base, and denied host file, environment and loopback access.')
  await rm(root, { recursive: true, force: true })
} catch (error) {
  console.error(`Fixture diagnostics are available in ${root}`)
  throw error
} finally {
  delete process.env.PROJECTKANBAN_FIXTURE_HOST_CANARY
  server.close()
}
