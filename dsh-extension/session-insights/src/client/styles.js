export const STYLES = `
.dsh-si-panel {
  position: fixed;
  z-index: 900;
  bottom: 200px;
  right: 16px;
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  width: 286px;
  max-width: calc(100vw - 24px);
  max-height: min(34vh, 260px);
  overflow: hidden;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 12px;
  background: var(--dsw-alias-bg-overlay);
  color: var(--dsw-alias-label-primary);
  font-family: inherit;
  font-size: 12px;
  line-height: 18px;
}

.dsh-si-panel *, .dsh-si-pill, .dsh-si-badge, .dsh-si-git, .dsh-si-hover { box-sizing: border-box; }

.dsh-si-head {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 10px 8px 9px 22px;
  border-bottom: 1px solid var(--dsw-alias-border-l1);
  background: var(--dsw-alias-bg-layer-1);
  cursor: grab;
  touch-action: none;
  user-select: none;
}

.dsh-si-head[data-active="true"] { cursor: grabbing; }

.dsh-si-head-text { min-width: 0; flex: 1; }

.dsh-si-head-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px 8px;
}

.dsh-si-title {
  color: var(--dsw-alias-label-primary);
  font-size: 13px;
  font-weight: 600;
  line-height: 18px;
}

.dsh-si-count {
  padding: 0 6px;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 999px;
  background: var(--dsw-alias-bg-layer-2);
  color: var(--dsw-alias-label-secondary);
  font-size: 10px;
  font-variant-numeric: tabular-nums;
  line-height: 16px;
  white-space: nowrap;
}

.dsh-si-subtitle {
  margin-top: 2px;
  color: var(--dsw-alias-label-secondary);
  font-size: 11px;
  line-height: 16px;
}

.dsh-si-icon-btn {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  padding: 0;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--dsw-alias-label-secondary);
  cursor: pointer;
}

.dsh-si-icon-btn:hover {
  background: var(--dsw-alias-bg-layer-2);
  color: var(--dsw-alias-label-primary);
}

.dsh-si-icon-btn:focus-visible,
.dsh-si-pill:focus-visible {
  outline: 2px solid var(--dsw-alias-brand-primary);
  outline-offset: 1px;
}

.dsh-si-body {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  padding: 8px;
}

.dsh-si-resize {
  position: absolute;
  z-index: 4;
  touch-action: none;
}

.dsh-si-resize[data-dir="n"] {
  top: 0;
  left: 12px;
  right: 12px;
  height: 5px;
  cursor: ns-resize;
}

.dsh-si-resize[data-dir="s"] {
  bottom: 0;
  left: 12px;
  right: 12px;
  height: 5px;
  cursor: ns-resize;
}

.dsh-si-resize[data-dir="e"] {
  top: 12px;
  right: 0;
  bottom: 12px;
  width: 5px;
  cursor: ew-resize;
}

.dsh-si-resize[data-dir="w"] {
  top: 12px;
  left: 0;
  bottom: 12px;
  width: 5px;
  cursor: ew-resize;
}

.dsh-si-resize[data-dir="ne"],
.dsh-si-resize[data-dir="nw"],
.dsh-si-resize[data-dir="se"],
.dsh-si-resize[data-dir="sw"] {
  width: 14px;
  height: 14px;
}

.dsh-si-resize[data-dir="ne"] { top: 0; right: 0; cursor: nesw-resize; }
.dsh-si-resize[data-dir="nw"] { top: 0; left: 0; cursor: nwse-resize; }
.dsh-si-resize[data-dir="sw"] { bottom: 0; left: 0; cursor: nesw-resize; }
.dsh-si-resize[data-dir="se"] { right: 0; bottom: 0; cursor: nwse-resize; }

.dsh-si-resize[data-dir="se"]::after {
  content: "";
  position: absolute;
  right: 3px;
  bottom: 3px;
  width: 7px;
  height: 7px;
  border-right: 1.5px solid var(--dsw-alias-label-secondary);
  border-bottom: 1.5px solid var(--dsw-alias-label-secondary);
  opacity: 0.75;
}

.dsh-si-resize[data-dir="nw"]::after {
  content: "";
  position: absolute;
  left: 3px;
  top: 3px;
  width: 7px;
  height: 7px;
  border-left: 1.5px solid var(--dsw-alias-label-secondary);
  border-top: 1.5px solid var(--dsw-alias-label-secondary);
  opacity: 0.75;
}

.dsh-si-section + .dsh-si-section { margin-top: 4px; }

.dsh-si-section-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  width: 100%;
  margin: 0;
  padding: 4px 6px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--dsw-alias-label-secondary);
  font: inherit;
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.02em;
  line-height: 16px;
  text-align: start;
  cursor: pointer;
}

.dsh-si-section-head:hover {
  background: var(--dsw-alias-bg-layer-2);
  color: var(--dsw-alias-label-primary);
}

.dsh-si-section-head:focus-visible {
  outline: 2px solid var(--dsw-alias-brand-primary);
  outline-offset: -2px;
}

.dsh-si-section-meta {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  color: var(--dsw-alias-label-secondary);
}

.dsh-si-section-count {
  font-weight: 400;
  font-variant-numeric: tabular-nums;
}

.dsh-si-list {
  display: flex;
  flex-direction: column;
  gap: 1px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.dsh-si-item {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  min-width: 0;
  padding: 5px 6px;
  border-radius: 6px;
}

.dsh-si-dot {
  flex: none;
  width: 7px;
  height: 7px;
  margin-top: 5.5px;
  border-radius: 50%;
  background: var(--dsw-alias-state-idle-primary);
}

.dsh-si-item[data-active="true"] .dsh-si-dot {
  background: var(--dsw-alias-state-success-primary);
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--dsw-alias-state-success-primary) 18%, transparent);
}

.dsh-si-item-text {
  display: flex;
  flex-direction: column;
  min-width: 0;
  flex: 1;
}

.dsh-si-name {
  overflow-wrap: anywhere;
  color: var(--dsw-alias-label-primary);
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace;
  font-size: 12px;
  line-height: 18px;
}

.dsh-si-item[data-active="false"] .dsh-si-name { color: var(--dsw-alias-label-secondary); }

.dsh-si-meta {
  color: var(--dsw-alias-label-secondary);
  font-size: 11px;
  line-height: 16px;
}

.dsh-si-visually-hidden {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
  border: 0;
}

.dsh-si-empty {
  padding: 14px 8px;
  color: var(--dsw-alias-label-secondary);
  font-size: 11.5px;
  text-align: center;
}

.dsh-si-empty-hint {
  margin-top: 4px;
  font-size: 10.5px;
  line-height: 15px;
}

.dsh-si-retry {
  margin-top: 8px;
  padding: 4px 10px;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 6px;
  background: var(--dsw-alias-bg-layer-2);
  color: var(--dsw-alias-label-primary);
  font: inherit;
  font-size: 11.5px;
  cursor: pointer;
}

.dsh-si-retry:hover { background: var(--dsw-alias-bg-base); }

.dsh-si-retry:focus-visible {
  outline: 2px solid var(--dsw-alias-brand-primary);
  outline-offset: 1px;
}

.dsh-si-legend {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px 14px;
  padding: 6px 14px 8px;
  border-top: 1px solid var(--dsw-alias-border-l1);
  background: var(--dsw-alias-bg-layer-1);
  color: var(--dsw-alias-label-secondary);
  font-size: 10.5px;
  line-height: 15px;
}

.dsh-si-legend-item {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}

.dsh-si-legend-item .dsh-si-dot { margin-top: 0; }
.dsh-si-legend-item[data-active="true"] .dsh-si-dot { background: var(--dsw-alias-state-success-primary); }

.dsh-si-pill {
  position: fixed;
  z-index: 900;
  bottom: 200px;
  right: 16px;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  max-width: calc(100vw - 24px);
  padding: 5px 10px;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 999px;
  background: var(--dsw-alias-bg-overlay);
  color: var(--dsw-alias-label-primary);
  font: inherit;
  font-size: 12px;
  line-height: 18px;
  white-space: nowrap;
  cursor: pointer;
}

.dsh-si-pill:hover { background: var(--dsw-alias-bg-layer-2); }

.dsh-si-badge {
  display: inline-flex;
  align-items: center;
  color: var(--dsw-alias-label-secondary);
  font-size: 10px;
  font-variant-numeric: tabular-nums;
  line-height: 16px;
  white-space: nowrap;
}

.dsh-si-hover {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  color: var(--dsw-alias-label-secondary);
  font-size: 12px;
  line-height: 18px;
}

.dsh-si-hover-value {
  color: var(--dsw-alias-label-primary);
  font-variant-numeric: tabular-nums;
  text-align: end;
}

.dsh-si-git {
  display: inline-flex;
  flex: none;
  align-items: center;
  gap: 5px;
  max-width: min(240px, 42vw);
  padding: 1px 8px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--dsw-alias-label-secondary);
  font: inherit;
  font-size: 12px;
  line-height: 20px;
  white-space: nowrap;
  cursor: pointer;
}

.dsh-si-git svg { flex: none; }

.dsh-si-git:hover,
.dsh-si-git[aria-expanded="true"] {
  background: var(--dsw-alias-bg-layer-2);
  color: var(--dsw-alias-label-primary);
}

.dsh-si-git:focus-visible {
  outline: 2px solid var(--dsw-alias-brand-primary);
  outline-offset: 1px;
}

.dsh-si-git-name {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
}

.dsh-si-branch-menu {
  position: fixed;
  z-index: 950;
  box-sizing: border-box;
  width: min(260px, calc(100vw - 16px));
  max-height: min(320px, 50vh);
  overflow-y: auto;
  overscroll-behavior: contain;
  padding: 6px;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 10px;
  background: var(--dsw-alias-bg-overlay);
  color: var(--dsw-alias-label-primary);
  font-family: inherit;
  font-size: 12px;
  line-height: 18px;
}

.dsh-si-branch-menu-title {
  padding: 3px 6px 5px;
  color: var(--dsw-alias-label-secondary);
  font-size: 11px;
  font-weight: 600;
}

.dsh-si-branch-status {
  padding: 2px 6px 5px;
  color: var(--dsw-alias-label-secondary);
  font-size: 11px;
}

.dsh-si-branch-list {
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.dsh-si-branch-note {
  padding: 8px 6px;
  color: var(--dsw-alias-label-secondary);
  font-size: 11.5px;
}

.dsh-si-branch-item {
  display: flex;
  align-items: center;
  gap: 7px;
  width: 100%;
  min-height: 28px;
  padding: 4px 6px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--dsw-alias-label-primary);
  font: inherit;
  text-align: start;
  cursor: pointer;
}

.dsh-si-branch-item:hover:not(:disabled) {
  background: var(--dsw-alias-bg-layer-2);
}

.dsh-si-branch-item:disabled {
  color: var(--dsw-alias-label-secondary);
  cursor: default;
  opacity: 0.7;
}

.dsh-si-branch-item:focus-visible {
  outline: 2px solid var(--dsw-alias-brand-primary);
  outline-offset: -2px;
}

.dsh-si-branch-dot {
  flex: none;
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: transparent;
}

.dsh-si-branch-item[data-current="true"] .dsh-si-branch-dot {
  background: var(--dsw-alias-state-success-primary);
}

.dsh-si-branch-name {
  min-width: 0;
  flex: 1;
  overflow: hidden;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace;
  font-size: 11.5px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dsh-si-branch-current {
  flex: none;
  color: var(--dsw-alias-label-secondary);
  font-size: 10.5px;
}

.dsh-si-branch-error {
  margin-top: 5px;
  padding: 6px 7px;
  border: 1px solid var(--dsw-alias-state-error-primary);
  border-radius: 6px;
  color: var(--dsw-alias-state-error-primary);
  font-size: 11px;
  line-height: 16px;
}

.dsh-si-branch-hint {
  margin-top: 5px;
  padding: 6px 6px 2px;
  border-top: 1px solid var(--dsw-alias-border-l1);
  color: var(--dsw-alias-label-secondary);
  font-size: 10.5px;
  line-height: 15px;
}

@media (max-width: 640px) {
  .dsh-si-panel {
    bottom: 140px;
    right: 12px;
    width: min(300px, calc(100vw - 24px));
    max-height: min(36vh, 260px);
  }
  .dsh-si-pill {
    bottom: 140px;
    right: 12px;
  }
  .dsh-si-git { max-width: 55vw; }
}
`
