import { GitBranch, SessionInsightPanel, SessionSizeBadge, SessionSizeHover } from './components.jsx'
import { NS, en, zh } from './locales.js'
import { createSessionSizeStore } from './store.js'
import { STYLES } from './styles.js'

export const inject = ['slots', 'locale']

export function apply(ctx) {
  ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'session-insights: locale')

  ctx.effect(() => {
    if (typeof document === 'undefined') return () => {}
    const style = document.createElement('style')
    style.setAttribute('data-session-insights', '')
    style.textContent = STYLES
    document.head.append(style)
    return () => { style.remove() }
  }, 'session-insights: styles')

  const sizes = createSessionSizeStore()
  ctx.effect(() => () => { sizes.dispose() }, 'session-insights: size store')

  ctx.effect(() => ctx.slots.inject('sidebar.session.row.trailing', () => ctx.slots.register({
    name: 'sidebar.session.row.trailing',
    id: 'session-insights.size',
    order: 0,
    locale: NS,
    inject: () => ({ hooks: { sessionSizes: sizes } }),
  }, SessionSizeBadge)), 'session-insights: session row size badge')

  ctx.effect(() => ctx.slots.inject('sidebar.session.row.hover', () => ctx.slots.register({
    name: 'sidebar.session.row.hover',
    id: 'session-insights.size-hover',
    order: 20,
    locale: NS,
    inject: () => ({ hooks: { sessionSizes: sizes } }),
  }, SessionSizeHover)), 'session-insights: session row size hover')

  ctx.effect(() => ctx.slots.inject('conversation.composer.dock', () => ctx.slots.register({
    name: 'conversation.composer.dock',
    id: 'session-insights.git-branch',
    order: 2,
    locale: NS,
  }, GitBranch)), 'session-insights: Git branch under composer')

  ctx.effect(() => ctx.slots.inject('conversation.composer.dock', () => ctx.slots.register({
    name: 'conversation.composer.dock',
    id: 'session-insights.panel',
    order: 50,
    locale: NS,
  }, SessionInsightPanel)), 'session-insights: floating resource panel')
}
