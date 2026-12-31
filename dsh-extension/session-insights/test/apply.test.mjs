import test from 'node:test'
import assert from 'node:assert/strict'
import { apply } from '../index.js'
import {
  API_GIT, API_GIT_BRANCHES, API_GIT_SWITCH, API_SIZES, API_SNAPSHOT, PROJECTION_KEY,
} from '../shared.js'

test('apply registers the Session projection and all fetch routes', async () => {
  const projections = []
  const routes = []
  let disposedProjection = false
  const scope = {
    logger: { warn() {} },
    effect(callback) {
      return callback()
    },
    sessionProjections: {
      register(definition) {
        projections.push(definition)
        return Promise.resolve({
          dispose: async () => { disposedProjection = true },
        })
      },
    },
    connection: {
      fetch: {
        register(route) {
          routes.push(route)
          return async () => {}
        },
      },
    },
    get(key) {
      if (key === 'sessionPersistence') return { list: async () => [], stat: async () => undefined }
      return undefined
    },
  }
  const ctx = {
    inject(keys, callback) {
      callback(scope)
    },
  }

  apply(ctx)
  await Promise.resolve()

  assert.equal(projections.length, 1)
  assert.equal(projections[0].key, PROJECTION_KEY)
  assert.equal(projections[0].wire.summary, false)
  assert.deepEqual(
    routes.map((route) => route.path),
    [API_SIZES, API_GIT, API_GIT_BRANCHES, API_GIT_SWITCH, API_SNAPSHOT],
  )
  assert.deepEqual(routes.find((route) => route.path === API_GIT_SWITCH).methods, ['POST'])
  assert.equal(disposedProjection, false)
})
