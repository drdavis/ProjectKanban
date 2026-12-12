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
const tasks = [
  { owner: 'Don', branch: 'codex/fixture-guide', path: 'guide.txt' },
  { owner: 'Gunjan', branch: 'codex/fixture-notes', path: 'notes.txt' },
]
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

// Each worker owns one flat text file in this disposable repository.
function validatePair(pair) {
  assert.equal(pair.length, 2, 'Two workers required')
  for (const task of pair) {
    assert.ok(['Don', 'Gunjan'].includes(task.owner), 'Unknown fixture owner')
    assert.match(task.path, /^[a-z-]+[.]txt$/, 'Invalid fixture path')
    assert.match(task.branch, /^codex\/fixture-[a-z-]+$/, 'Invalid fixture branch')
  }
  for (const key of ['owner', 'path', 'branch']) {
    assert.notEqual(pair[0][key], pair[1][key], `Conflicting ${key}`)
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
    idleTimeoutSeconds: 15,
    prompt: 'Verify the offline fixture only.',
  }

  for (const key of ['owner', 'path', 'branch']) {
    const conflict = { ...tasks[1], [key]: tasks[0][key] }
    assert.throws(() => validatePair([tasks[0], conflict]), new RegExp(`Conflicting ${key}`))
  }
  validatePair(tasks)

  // This two-party barrier in shared scratch Git metadata makes a serialized
  // run fail. Each worker must see its peer start before either can finish.
  const implementations = await Promise.allSettled(tasks.map((task, index) => {
    const peer = tasks[1 - index]
    return run({
      ...options,
      branchStrategy: { type: 'branch', branch: task.branch },
      agent: worker(`fixture-${task.owner}`, `
        set -eu
        if /usr/bin/printenv PROJECTKANBAN_FIXTURE_HOST_CANARY >/dev/null; then exit 90; fi
        if cat ${quote(canary)} >/dev/null 2>&1; then exit 91; fi
        if (printf 'changed' > ${quote(canary)}) 2>/dev/null; then exit 92; fi
        /usr/bin/curl --version >/dev/null
        if /usr/bin/curl --noproxy '*' --max-time 2 -fsS ${quote(url)} >/dev/null 2>&1; then exit 93; fi
        printf '%s\\n' ${quote(task.owner)} > ${quote(task.path)}
        git update-ref refs/fixture/${task.owner} HEAD
        for attempt in 1 2 3 4 5 6 7 8 9 10; do
          if git show-ref --verify --quiet refs/fixture/${peer.owner}; then break; fi
          sleep 1
        done
        git show-ref --verify --quiet refs/fixture/${peer.owner}
        test ! -e ${quote(peer.path)}
        git add -- ${quote(task.path)}
        git -c user.name=Fixture -c user.email=fixture@example.invalid commit -qm 'Implement fixture'
      `),
    })
  }))
  for (const [index, implementation] of implementations.entries()) {
    if (implementation.status === 'rejected') throw implementation.reason
    const { branch, path, owner } = tasks[index]
    const { commits } = implementation.value
    assert.equal(commits.length, 1)
    assert.equal(commits[0].sha, git('rev-parse', branch))
    assert.equal(git('rev-parse', `${branch}^`), base)
    assert.equal(git('diff', '--name-only', base, branch), path)
    const review = await run({
      ...options,
      branchStrategy: { type: 'branch', branch },
      agent: worker('fixture-reviewer', `
        set -eu
        test "$(cat ${quote(path)})" = ${quote(owner)}
        git diff --check HEAD^ HEAD
      `),
    })
    assert.equal(review.commits.length, 0)
    assert.equal(git('rev-parse', branch), commits[0].sha)
  }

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

  assert.equal(git('rev-parse', `${failedBranch}^`), base)
  assert.equal(git('diff', '--name-only', base, failedBranch), 'incomplete.txt')
  assert.equal(git('show', `${failedBranch}:incomplete.txt`), 'partial work')
  assert.equal(git('branch', '--show-current'), 'main')
  assert.equal(git('rev-parse', 'HEAD'), base)
  assert.equal(git('remote'), '')
  assert.equal(await readFile(canary, 'utf8'), 'host only\n')
  console.log('Sandcastle fixture passed: parallel branches, assignment checks, separate reviews, failed-branch handoff, unchanged base, and denied host file, environment and loopback access.')
  await rm(root, { recursive: true, force: true })
} catch (error) {
  console.error(`Fixture diagnostics are available in ${root}`)
  throw error
} finally {
  delete process.env.PROJECTKANBAN_FIXTURE_HOST_CANARY
  server.close()
}
