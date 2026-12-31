import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { API_GIT, API_GIT_BRANCHES, API_GIT_SWITCH, API_SIZES, API_SNAPSHOT } from '../shared.js'
import {
  createSessionInsightsHandlers,
  isSafeBranchName,
  readGitBranch,
  registerSessionInsightsRoutes,
  switchFailureReason,
} from '../routes.js'

function tempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix))
}

function git(cwd, args) {
  return execFileSync('git', ['-C', cwd, ...args], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0', LC_ALL: 'C' },
  }).toString()
}

test('size handler returns persisted log bytes and event counts', async () => {
  const snapshots = [
    { header: { id: 's1' }, sizeBytes: 2048, eventCount: 12 },
    { header: { id: 's2' }, sizeBytes: undefined, eventCount: 3 },
  ]
  const scope = { get: (key) => key === 'sessionPersistence' ? { list: async () => snapshots } : undefined }
  const response = await createSessionInsightsHandlers(scope).sizes()
  assert.equal(response.status, 200)
  assert.deepEqual(await response.json(), {
    items: [
      { sessionId: 's1', sizeBytes: 2048, eventCount: 12 },
      { sessionId: 's2', sizeBytes: null, eventCount: 3 },
    ],
  })
})

test('size handler reports an unavailable persistence service', async () => {
  const response = await createSessionInsightsHandlers({ get: () => undefined }).sizes()
  assert.equal(response.status, 503)
  assert.equal((await response.json()).error, 'session-persistence-unavailable')
})

test('routes register on the shared API channel', async () => {
  const registered = []
  const scope = {
    connection: {
      fetch: {
        register(route) {
          registered.push(route)
          return async () => {}
        },
      },
    },
    get: () => undefined,
  }
  const dispose = registerSessionInsightsRoutes(scope)
  assert.deepEqual(
    registered.map((route) => route.path),
    [API_SIZES, API_GIT, API_GIT_BRANCHES, API_GIT_SWITCH, API_SNAPSHOT],
  )
  assert.deepEqual(registered.find((route) => route.path === API_GIT_SWITCH).methods, ['POST'])
  assert.ok(registered.filter((route) => route.path !== API_GIT_SWITCH).every((route) => route.methods.includes('GET')))
  await dispose()
})

test('Git handler reads a branch, detached HEAD, and non-repository directories', async (t) => {
  const repo = tempDir('dsh-si-repo-')
  const plain = tempDir('dsh-si-plain-')
  t.after(() => {
    fs.rmSync(repo, { recursive: true, force: true })
    fs.rmSync(plain, { recursive: true, force: true })
  })
  git(repo, ['init', '-b', 'main'])
  git(repo, ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '--allow-empty', '-m', 'init'])

  assert.deepEqual(await readGitBranch(repo), { available: true, cwd: repo, branch: 'main', detached: false })

  git(repo, ['checkout', '--detach', 'HEAD'])
  const detached = await readGitBranch(repo)
  assert.equal(detached.available, true)
  assert.equal(detached.detached, true)
  assert.equal(detached.branch, null)
  assert.match(detached.commit, /^[0-9a-f]{7}$/)

  assert.deepEqual(await readGitBranch(plain), { available: false, reason: 'not-a-repo' })
  assert.deepEqual(await readGitBranch(''), { available: false, reason: 'no-workspace' })
})

test('Git handler resolves a live Session working directory from the Host scope', async (t) => {
  const dir = tempDir('dsh-si-handler-')
  t.after(() => { fs.rmSync(dir, { recursive: true, force: true }) })
  const session = { id: 's1' }
  const scope = {
    get(key) {
      if (key === 'sessions') return { get: () => session }
      if (key === 'workingDirectory') return { get: () => dir }
      return undefined
    },
  }
  const handlers = createSessionInsightsHandlers(scope)
  const response = await handlers.git(new Request(`http://127.0.0.1${API_GIT}?sessionId=s1`))
  assert.equal(response.status, 200)
  const body = await response.json()
  assert.equal(body.available, false)
  assert.equal(body.reason, 'not-a-repo')
})

test('Git handler rejects a missing Session id', async () => {
  const response = await createSessionInsightsHandlers({ get: () => undefined })
    .git(new Request(`http://127.0.0.1${API_GIT}`))
  assert.equal(response.status, 400)
  assert.equal((await response.json()).reason, 'bad-session')
})

test('branch handler lists local branches and switches the workspace', async (t) => {
  const repo = tempDir('dsh-si-switch-')
  t.after(() => { fs.rmSync(repo, { recursive: true, force: true }) })
  git(repo, ['init', '-b', 'main'])
  git(repo, ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '--allow-empty', '-m', 'init'])
  git(repo, ['branch', 'feature'])

  const agent = { status: 'idle' }
  const session = { id: 's1' }
  const scope = {
    get(key) {
      if (key === 'sessions') return { get: () => session }
      if (key === 'workingDirectory') return { get: () => repo }
      if (key === 'agents') return { get: () => agent }
      return undefined
    },
  }
  const handlers = createSessionInsightsHandlers(scope)

  const listedResponse = await handlers.branches(
    new Request(`http://127.0.0.1${API_GIT_BRANCHES}?sessionId=s1`),
  )
  const listed = await listedResponse.json()
  assert.equal(listed.available, true)
  assert.equal(listed.branch, 'main')
  assert.deepEqual(listed.branches.map((branch) => branch.name).sort(), ['feature', 'main'])
  assert.equal(listed.branches.find((branch) => branch.name === 'main').current, true)

  agent.status = 'running'
  const blockedResponse = await handlers.switchBranch(new Request(`http://127.0.0.1${API_GIT_SWITCH}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ sessionId: 's1', branch: 'feature' }),
  }))
  assert.equal((await blockedResponse.json()).reason, 'session-running')
  assert.equal(git(repo, ['branch', '--show-current']).trim(), 'main')

  agent.status = 'idle'
  const switchedResponse = await handlers.switchBranch(new Request(`http://127.0.0.1${API_GIT_SWITCH}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ sessionId: 's1', branch: 'feature' }),
  }))
  const switched = await switchedResponse.json()
  assert.equal(switched.ok, true)
  assert.equal(switched.branch.branch, 'feature')
  assert.equal(git(repo, ['branch', '--show-current']).trim(), 'feature')

  const invalidResponse = await handlers.switchBranch(new Request(`http://127.0.0.1${API_GIT_SWITCH}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ sessionId: 's1', branch: '--force' }),
  }))
  assert.equal(invalidResponse.status, 400)
  assert.equal((await invalidResponse.json()).reason, 'bad-branch')
})

test('branch validation and switch failure reasons cover the common Git refusals', () => {
  assert.equal(isSafeBranchName('feature/login'), true)
  assert.equal(isSafeBranchName('--force'), false)
  assert.equal(isSafeBranchName('has space'), false)
  assert.equal(
    switchFailureReason({ stderr: 'error: Your local changes would be overwritten by checkout' }),
    'dirty-worktree',
  )
  assert.equal(
    switchFailureReason({ stderr: "fatal: 'feature' is already checked out at 'C:/work'" }),
    'branch-checked-out',
  )
  assert.equal(
    switchFailureReason({ stderr: "fatal: invalid reference: missing" }),
    'branch-not-found',
  )
})

test('snapshot handler folds committed events when a projection baseline is missing', async () => {
  const events = [
    { seq: 0, type: 'request/header', data: { header: { tools: [{ name: 'read' }, { name: 'mcp__github__search' }] } } },
    { seq: 1, type: 'user/message', data: { source: { kind: 'skill-catalog', entries: [{ name: 'dsh-doc' }] } } },
    { seq: 2, type: 'tool/call', data: { name: 'read', arguments: '{}' } },
  ]
  const scope = {
    get(key) {
      if (key === 'sessionQuery') {
        return {
          observeSession: async () => ({
            events,
            [Symbol.dispose]() {},
          }),
        }
      }
      return undefined
    },
  }
  const response = await createSessionInsightsHandlers(scope)
    .snapshot(new Request(`http://127.0.0.1${API_SNAPSHOT}?sessionId=s1`))
  assert.equal(response.status, 200)
  const body = await response.json()
  assert.equal(body.available, true)
  assert.deepEqual(body.state.activeTools, ['read', 'mcp__github__search'])
  assert.equal(body.state.tools.find((item) => item.name === 'read').used, true)
  assert.equal(body.state.mcp[0].name, 'mcp__github__search')
  assert.deepEqual(body.state.activeSkills, ['dsh-doc'])
})

test('snapshot handler reads a live Session without touching projections', async () => {
  const live = {
    snapshotEvents: () => [
      { seq: 0, type: 'request/header', data: { header: { tools: [{ name: 'bash' }] } } },
    ],
  }
  const scope = { get: (key) => key === 'sessions' ? { get: () => live } : undefined }
  const response = await createSessionInsightsHandlers(scope)
    .snapshot(new Request(`http://127.0.0.1${API_SNAPSHOT}?sessionId=s1`))
  const body = await response.json()
  assert.equal(body.available, true)
  assert.deepEqual(body.state.activeTools, ['bash'])
})
