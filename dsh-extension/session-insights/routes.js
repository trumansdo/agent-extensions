// Host-owned endpoints for the sidebar size badge and the Git branch controls.
// The routes are registered through ctx.connection.fetch, so only owner peers reach them.
import { execFile } from 'node:child_process'
import { isAbsolute } from 'node:path'
import { promisify } from 'node:util'
import { foldSessionInsightsEvents } from './projection.js'
import { API_GIT, API_GIT_BRANCHES, API_GIT_SWITCH, API_SIZES, API_SNAPSHOT } from './shared.js'

const execFileAsync = promisify(execFile)
const GIT_TIMEOUT_MS = 4000
const GIT_MAX_BUFFER = 64 * 1024

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'private, no-store',
    },
  })
}

function nonNegativeNumberOrNull(value) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null
}

async function runGit(cwd, args) {
  const { stdout } = await execFileAsync('git', ['-C', cwd, ...args], {
    timeout: GIT_TIMEOUT_MS,
    windowsHide: true,
    encoding: 'utf8',
    maxBuffer: GIT_MAX_BUFFER,
    env: {
      ...process.env,
      GIT_OPTIONAL_LOCKS: '0',
      GIT_TERMINAL_PROMPT: '0',
      LC_ALL: 'C',
    },
  })
  return String(stdout).trim()
}

function gitFailureReason(error) {
  if (error?.code === 'ENOENT') return 'git-unavailable'
  if (error?.killed === true || error?.signal === 'SIGTERM') return 'git-timeout'
  const stderr = String(error?.stderr ?? '')
  if (/not a git repository/i.test(stderr)) return 'not-a-repo'
  return 'git-failed'
}

function switchFailureReason(error) {
  if (error?.code === 'ENOENT') return 'git-unavailable'
  if (error?.killed === true || error?.signal === 'SIGTERM') return 'git-timeout'
  const stderr = String(error?.stderr ?? error?.message ?? '')
  if (/local changes.*would be overwritten|overwritten by checkout|commit your changes or stash them/i.test(stderr)) {
    return 'dirty-worktree'
  }
  if (/already checked out at|is already checked out/i.test(stderr)) return 'branch-checked-out'
  if (/did not match any|no such branch|invalid reference|not a valid object name/i.test(stderr)) {
    return 'branch-not-found'
  }
  if (/not a git repository/i.test(stderr)) return 'not-a-repo'
  return 'switch-failed'
}

function gitErrorDetail(error) {
  const stderr = String(error?.stderr ?? '').trim()
  if (stderr.length === 0) return undefined
  return stderr.split(/\r?\n/).filter(Boolean).slice(-2).join(' ').slice(0, 240)
}

function isSafeBranchName(name) {
  if (typeof name !== 'string' || name.length === 0 || name.length > 255) return false
  if (name.startsWith('-') || name.includes('\0')) return false
  return !/[\s~^:?*[\\]/.test(name)
}

/**
 * Read the checked-out branch or detached commit for one working directory.
 * Uses git so linked worktrees and `.git` files resolve exactly as git does.
 */
export async function readGitBranch(cwd) {
  if (typeof cwd !== 'string' || cwd.length === 0 || !isAbsolute(cwd)) {
    return { available: false, reason: 'no-workspace' }
  }
  try {
    const inside = await runGit(cwd, ['rev-parse', '--is-inside-work-tree'])
    if (inside !== 'true') return { available: false, reason: 'not-a-repo' }
  } catch (error) {
    return { available: false, reason: gitFailureReason(error) }
  }

  try {
    const branch = await runGit(cwd, ['symbolic-ref', '--short', '-q', 'HEAD'])
    if (branch.length > 0) {
      return { available: true, cwd, branch, detached: false }
    }
  } catch (error) {
    // `symbolic-ref -q` exits 1 for a detached HEAD; any other failure is real.
    if (error?.code !== 1) return { available: false, reason: gitFailureReason(error) }
  }

  try {
    const commit = await runGit(cwd, ['rev-parse', '--short=7', 'HEAD'])
    return { available: true, cwd, branch: null, detached: true, commit }
  } catch (error) {
    return { available: false, reason: gitFailureReason(error) }
  }
}

/** List local branches for one working directory. */
export async function listLocalBranches(cwd) {
  try {
    const output = await runGit(cwd, [
      'for-each-ref',
      '--format=%(refname:short)',
      'refs/heads',
    ])
    return output.split(/\r?\n/).map((line) => line.trim()).filter((line) => line.length > 0)
  } catch (error) {
    return { error: gitFailureReason(error) }
  }
}

async function resolveSessionDirectory(scope, sessionId) {
  const sessions = scope.get('sessions')
  const workingDirectory = scope.get('workingDirectory')
  const live = sessions?.get?.(sessionId)
  if (live !== undefined && typeof workingDirectory?.get === 'function') {
    try {
      const cwd = workingDirectory.get(live)
      if (typeof cwd === 'string' && cwd.length > 0) return cwd
    } catch {
      // Fall through to persisted metadata.
    }
  }
  const persistence = scope.get('sessionPersistence')
  if (typeof persistence?.stat === 'function') {
    try {
      const snapshot = await persistence.stat(sessionId)
      if (typeof snapshot?.header?.cwd === 'string') return snapshot.header.cwd
    } catch {
      // The session may be a live-only, unmaterialized session.
    }
  }
  return undefined
}

/** Build the route handlers from the current Host scope; exported for tests. */
export function createSessionInsightsHandlers(scope) {
  return {
    async sizes() {
      const persistence = scope.get('sessionPersistence')
      if (typeof persistence?.list !== 'function') {
        return json({ error: 'session-persistence-unavailable' }, 503)
      }
      try {
        const snapshots = await persistence.list()
        return json({
          items: snapshots.map((snapshot) => ({
            sessionId: snapshot.header.id,
            sizeBytes: nonNegativeNumberOrNull(snapshot.sizeBytes),
            eventCount: nonNegativeNumberOrNull(snapshot.eventCount),
          })),
        })
      } catch {
        return json({ error: 'session-size-read-failed' }, 500)
      }
    },

    async git(request) {
      const sessionId = new URL(request.url).searchParams.get('sessionId') ?? ''
      if (sessionId.length === 0 || sessionId.length > 256) {
        return json({ available: false, reason: 'bad-session' }, 400)
      }
      const cwd = await resolveSessionDirectory(scope, sessionId)
      if (cwd === undefined) return json({ available: false, reason: 'no-workspace' })
      return json(await readGitBranch(cwd))
    },

    async branches(request) {
      const sessionId = new URL(request.url).searchParams.get('sessionId') ?? ''
      if (sessionId.length === 0 || sessionId.length > 256) {
        return json({ available: false, reason: 'bad-session' }, 400)
      }
      const cwd = await resolveSessionDirectory(scope, sessionId)
      if (cwd === undefined) return json({ available: false, reason: 'no-workspace' })
      const current = await readGitBranch(cwd)
      if (!current.available) return json({ available: false, reason: current.reason })
      const listed = await listLocalBranches(cwd)
      if (!Array.isArray(listed)) {
        return json({ available: false, reason: listed.error ?? 'git-failed' })
      }
      return json({
        available: true,
        cwd,
        branch: current.branch,
        detached: current.detached,
        ...(current.commit === undefined ? {} : { commit: current.commit }),
        branches: listed.map((name) => ({
          name,
          current: current.branch === name,
        })),
      })
    },

    async switchBranch(request) {
      let body
      try {
        body = await request.json()
      } catch {
        return json({ ok: false, reason: 'bad-request' }, 400)
      }
      const sessionId = typeof body?.sessionId === 'string' ? body.sessionId : ''
      const branch = typeof body?.branch === 'string' ? body.branch : ''
      if (sessionId.length === 0 || sessionId.length > 256) {
        return json({ ok: false, reason: 'bad-session' }, 400)
      }
      if (!isSafeBranchName(branch)) {
        return json({ ok: false, reason: 'bad-branch' }, 400)
      }

      const agent = scope.get('agents')?.get?.(sessionId)
      if (agent?.status === 'running') {
        return json({ ok: false, reason: 'session-running' })
      }
      const cwd = await resolveSessionDirectory(scope, sessionId)
      if (cwd === undefined) return json({ ok: false, reason: 'no-workspace' })
      const current = await readGitBranch(cwd)
      if (!current.available) return json({ ok: false, reason: current.reason })
      if (current.branch === branch) return json({ ok: true, branch: current })

      try {
        await runGit(cwd, ['switch', branch])
      } catch (error) {
        return json({
          ok: false,
          reason: switchFailureReason(error),
          ...(gitErrorDetail(error) === undefined ? {} : { detail: gitErrorDetail(error) }),
        })
      }
      return json({ ok: true, branch: await readGitBranch(cwd) })
    },

    async snapshot(request) {
      const sessionId = new URL(request.url).searchParams.get('sessionId') ?? ''
      if (sessionId.length === 0 || sessionId.length > 256) {
        return json({ available: false, reason: 'bad-session' }, 400)
      }
      const live = scope.get('sessions')?.get?.(sessionId)
      if (live !== undefined) {
        try {
          const events = typeof live.snapshotEvents === 'function' ? live.snapshotEvents() : []
          return json({ available: true, state: foldSessionInsightsEvents(events) })
        } catch {
          return json({ available: false, reason: 'snapshot-failed' })
        }
      }
      const query = scope.get('sessionQuery')
      if (typeof query?.observeSession !== 'function') {
        return json({ available: false, reason: 'session-query-unavailable' }, 503)
      }
      let observation
      try {
        observation = await query.observeSession(sessionId, { projectionMode: 'none' })
        const events = Array.isArray(observation?.events) ? observation.events : []
        return json({ available: true, state: foldSessionInsightsEvents(events) })
      } catch {
        return json({ available: false, reason: 'session-not-found' })
      } finally {
        try {
          observation?.[Symbol.dispose]?.()
        } catch {
          // The read lease is best-effort cleanup after the snapshot was produced.
        }
      }
    },
  }
}

/** Register the exact Fetch routes, returning one combined disposer. */
export function registerSessionInsightsRoutes(scope) {
  const handlers = createSessionInsightsHandlers(scope)
  const connection = scope.connection
  if (typeof connection?.fetch?.register !== 'function') {
    throw new Error('session-insights: connection.fetch.register is unavailable')
  }
  const disposers = [
    connection.fetch.register({
      path: API_SIZES,
      methods: ['GET'],
      requestBody: 'buffered',
      fetch: async () => handlers.sizes(),
    }),
    connection.fetch.register({
      path: API_GIT,
      methods: ['GET'],
      requestBody: 'buffered',
      fetch: async (request) => handlers.git(request),
    }),
    connection.fetch.register({
      path: API_GIT_BRANCHES,
      methods: ['GET'],
      requestBody: 'buffered',
      fetch: async (request) => handlers.branches(request),
    }),
    connection.fetch.register({
      path: API_GIT_SWITCH,
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: async (request) => handlers.switchBranch(request),
    }),
    connection.fetch.register({
      path: API_SNAPSHOT,
      methods: ['GET'],
      requestBody: 'buffered',
      fetch: async (request) => handlers.snapshot(request),
    }),
  ]
  return async () => {
    for (const dispose of disposers.reverse()) {
      try {
        await dispose()
      } catch {
        // Route cleanup is best-effort during profile teardown.
      }
    }
  }
}

export { gitErrorDetail, isSafeBranchName, json, resolveSessionDirectory, switchFailureReason }
