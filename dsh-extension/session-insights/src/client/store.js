import { API_SIZES } from '../../shared.js'

const REFRESH_MS = 20_000

function emptySnapshot() {
  return { status: 'idle', byId: {}, error: null }
}

/**
 * One shared size index for every sidebar row. Fetching starts with the first
 * subscriber and stops when the last row unsubscribes or the plugin unloads.
 */
export function createSessionSizeStore() {
  let snapshot = emptySnapshot()
  let inFlight = null
  let timer = null
  let started = false
  let disposed = false
  const listeners = new Set()

  const emit = () => {
    for (const listener of [...listeners]) {
      try {
        listener()
      } catch (error) {
        console.error('[session-insights] size subscriber failed', error)
      }
    }
  }
  const setSnapshot = (next) => {
    snapshot = next
    emit()
  }

  async function load() {
    if (disposed) return
    if (inFlight !== null) return inFlight
    if (snapshot.status === 'idle') setSnapshot({ ...snapshot, status: 'loading' })
    inFlight = (async () => {
      try {
        const response = await fetch(API_SIZES, {
          method: 'GET',
          credentials: 'same-origin',
          headers: { accept: 'application/json' },
        })
        if (!response.ok) throw new Error(`HTTP ${response.status}`)
        const data = await response.json()
        if (!Array.isArray(data?.items)) throw new Error('invalid size response')
        const byId = {}
        for (const item of data.items) {
          if (typeof item?.sessionId !== 'string') continue
          byId[item.sessionId] = {
            sizeBytes: typeof item.sizeBytes === 'number' ? item.sizeBytes : null,
            eventCount: typeof item.eventCount === 'number' ? item.eventCount : null,
          }
        }
        if (!disposed) setSnapshot({ status: 'ready', byId, error: null })
      } catch (error) {
        if (!disposed) {
          setSnapshot({
            status: snapshot.status === 'ready' ? 'ready' : 'error',
            byId: snapshot.byId,
            error: String(error?.message ?? error),
          })
        }
      } finally {
        inFlight = null
      }
    })()
    return inFlight
  }

  const onFocus = () => { void load() }

  function start() {
    if (started || disposed) return
    started = true
    void load()
    timer = window.setInterval(() => { void load() }, REFRESH_MS)
    window.addEventListener('focus', onFocus)
  }

  function stop() {
    if (!started) return
    started = false
    if (timer !== null) {
      window.clearInterval(timer)
      timer = null
    }
    window.removeEventListener('focus', onFocus)
  }

  return {
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener)
      start()
      return () => {
        listeners.delete(listener)
        if (listeners.size === 0) stop()
      }
    },
    refresh() { return load() },
    dispose() {
      disposed = true
      stop()
      listeners.clear()
    },
  }
}
