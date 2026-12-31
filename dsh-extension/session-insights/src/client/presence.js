/**
 * Chat View presence, derived from Chat-only slot entries rather than from DOM
 * inspection. The composer dock stays mounted for every Conversation View, so
 * the resource panel mounts a marker in two Chat-only message action lists;
 * while at least one marker is mounted for a Session, the Chat View is active.
 */
export function createChatPresenceStore() {
  const counts = new Map()
  const reporters = new Map()
  const listeners = new Set()
  let disposed = false
  let snapshot = { bySession: {} }

  const notify = () => {
    for (const listener of [...listeners]) {
      try {
        listener()
      } catch (error) {
        console.error('[session-insights] chat presence subscriber failed', error)
      }
    }
  }

  const update = (sessionId, delta) => {
    if (disposed) return
    const next = (counts.get(sessionId) ?? 0) + delta
    if (next > 0) counts.set(sessionId, next)
    else counts.delete(sessionId)
    snapshot = { bySession: Object.fromEntries(counts) }
    notify()
  }

  return {
    reporter(sessionId) {
      let reporter = reporters.get(sessionId)
      if (reporter === undefined) {
        reporter = {
          enter: () => { update(sessionId, 1) },
          leave: () => { update(sessionId, -1) },
        }
        reporters.set(sessionId, reporter)
      }
      return reporter
    },
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    dispose() {
      disposed = true
      counts.clear()
      reporters.clear()
      listeners.clear()
      snapshot = { bySession: {} }
    },
  }
}
