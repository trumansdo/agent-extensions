const BYTE_UNITS = ['KB', 'MB', 'GB', 'TB', 'PB']

/** Format a byte count with binary units; invalid values render as a dash. */
export function formatBytes(bytes) {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes < 0) return '—'
  if (bytes < 1024) return `${Math.round(bytes)} B`
  let value = bytes
  let unit = -1
  do {
    value /= 1024
    unit += 1
  } while (value >= 1024 && unit < BYTE_UNITS.length - 1)
  const digits = value >= 100 ? 0 : value >= 10 ? 1 : 2
  return `${value.toFixed(digits)} ${BYTE_UNITS[unit]}`
}

export function formatCount(count) {
  if (typeof count !== 'number' || !Number.isFinite(count)) return '0'
  try {
    return new Intl.NumberFormat().format(count)
  } catch {
    return String(count)
  }
}

/** Active entries first, then used entries, then most-used, then name. */
export function sortInsightItems(items) {
  return [...items].sort((left, right) => {
    const active = Number(right.active) - Number(left.active)
    if (active !== 0) return active
    const used = Number(right.used) - Number(left.used)
    if (used !== 0) return used
    if (right.uses !== left.uses) return right.uses - left.uses
    return left.name.localeCompare(right.name)
  })
}
