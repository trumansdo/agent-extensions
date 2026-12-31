import test from 'node:test'
import assert from 'node:assert/strict'
import { createChatPresenceStore } from '../src/client/presence.js'

test('chat presence counts mounted Chat-only markers per session', () => {
  const store = createChatPresenceStore()
  let notifications = 0
  const stop = store.subscribe(() => { notifications += 1 })
  const user = store.reporter('s1')
  const assistant = store.reporter('s1')
  const other = store.reporter('s2')

  user.enter()
  assistant.enter()
  other.enter()
  assert.deepEqual(store.getSnapshot(), { bySession: { s1: 2, s2: 1 } })

  user.leave()
  assert.deepEqual(store.getSnapshot(), { bySession: { s1: 1, s2: 1 } })
  assistant.leave()
  other.leave()
  assert.deepEqual(store.getSnapshot(), { bySession: {} })
  assert.equal(notifications, 6)

  stop()
  store.dispose()
  user.enter()
  assert.deepEqual(store.getSnapshot(), { bySession: {} })
})
