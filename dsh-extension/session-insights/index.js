// Host half of the Session insights bundle. It contributes a Session projection
// and two authenticated read-only Fetch routes; the browser half lives in ./client.
import { createSessionInsightsProjection } from './projection.js'
import { registerSessionInsightsRoutes } from './routes.js'

export const name = 'session-insights'

export function apply(ctx) {
  ctx.inject(['sessionProjections'], (scope) => {
    scope.effect(() => {
      let active = true
      let handle
      const pending = scope.sessionProjections.register(createSessionInsightsProjection())
      void pending.then((registered) => {
        if (active) handle = registered
        else void registered.dispose()
      }).catch((error) => {
        scope.logger?.warn?.('session-insights: failed to register sessionInsights projection: %s', String(error))
      })
      return () => {
        active = false
        if (handle !== undefined) void handle.dispose()
      }
    }, 'session-insights: sessionInsights projection')
  })

  ctx.inject(['connection', 'sessionPersistence'], (scope) => {
    scope.effect(
      () => registerSessionInsightsRoutes(scope),
      'session-insights: size and Git routes',
    )
  })
}
