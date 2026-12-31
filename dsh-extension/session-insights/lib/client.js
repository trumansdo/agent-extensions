
window.__ModuleLoader__.load({id:"@trumansdo/dsh-session-insights",factory:require=>{var module={exports:{}};var exports=module.exports;Object.defineProperty(exports,Symbol.toStringTag,{value:`Module`});var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// src/client/index.jsx
var index_exports = {};
__export(index_exports, {
  apply: () => apply,
  inject: () => inject
});
module.exports = __toCommonJS(index_exports);

// src/client/components.jsx
var import_react = __toESM(require("react"), 1);

// shared.js
var PROJECTION_KEY = "sessionInsights";
var API_SIZES = "/api/session-insights/sizes";
var API_GIT = "/api/session-insights/git";
var API_GIT_BRANCHES = "/api/session-insights/git/branches";
var API_GIT_SWITCH = "/api/session-insights/git/switch";
var API_SNAPSHOT = "/api/session-insights/snapshot";

// src/client/format.js
var BYTE_UNITS = ["KB", "MB", "GB", "TB", "PB"];
function formatBytes(bytes) {
  if (typeof bytes !== "number" || !Number.isFinite(bytes) || bytes < 0) return "\u2014";
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  let value = bytes;
  let unit = -1;
  do {
    value /= 1024;
    unit += 1;
  } while (value >= 1024 && unit < BYTE_UNITS.length - 1);
  const digits = value >= 100 ? 0 : value >= 10 ? 1 : 2;
  return `${value.toFixed(digits)} ${BYTE_UNITS[unit]}`;
}
function formatCount(count) {
  if (typeof count !== "number" || !Number.isFinite(count)) return "0";
  try {
    return new Intl.NumberFormat().format(count);
  } catch {
    return String(count);
  }
}
function sortInsightItems(items) {
  return [...items].sort((left, right) => {
    const active = Number(right.active) - Number(left.active);
    if (active !== 0) return active;
    const used = Number(right.used) - Number(left.used);
    if (used !== 0) return used;
    if (right.uses !== left.uses) return right.uses - left.uses;
    return left.name.localeCompare(right.name);
  });
}

// src/client/icons.jsx
var import_jsx_runtime = require("react/jsx-runtime");
function BranchIcon({ size = 14 }) {
  return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("svg", { width: size, height: size, viewBox: "0 0 16 16", fill: "none", stroke: "currentColor", strokeWidth: "1.4", strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": "true", children: [
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("circle", { cx: "4", cy: "3.5", r: "1.5" }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("circle", { cx: "4", cy: "12.5", r: "1.5" }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("circle", { cx: "12", cy: "6.5", r: "1.5" }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("path", { d: "M4 5v6" }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("path", { d: "M12 8c0 2.4-2.4 4.5-6 4.5" })
  ] });
}
function PanelIcon({ size = 14 }) {
  return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("svg", { width: size, height: size, viewBox: "0 0 16 16", fill: "none", stroke: "currentColor", strokeWidth: "1.4", strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": "true", children: [
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("rect", { x: "2.25", y: "2.75", width: "11.5", height: "10.5", rx: "2" }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("path", { d: "M5 5.75h6M5 8h4.5M5 10.25h3" })
  ] });
}
function ChevronIcon({ direction = "up", size = 12 }) {
  return /* @__PURE__ */ (0, import_jsx_runtime.jsx)("svg", { width: size, height: size, viewBox: "0 0 12 12", fill: "none", stroke: "currentColor", strokeWidth: "1.5", strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": "true", children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)("path", { d: direction === "up" ? "M2.5 7.5 6 4l3.5 3.5" : "M2.5 4.5 6 8l3.5-3.5" }) });
}

// src/client/components.jsx
var import_jsx_runtime2 = require("react/jsx-runtime");
var COLLAPSED_STORAGE_KEY = "dsh.sessionInsights.panelCollapsed.v3";
var GEOMETRY_STORAGE_KEY = "dsh.sessionInsights.panelGeometry.v5";
var SECTIONS_STORAGE_KEY = "dsh.sessionInsights.collapsedSections.v3";
var GIT_REFRESH_MS = 15e3;
var PANEL_MARGIN = 8;
var MIN_PANEL_WIDTH = 240;
var MIN_PANEL_HEIGHT = 140;
var RESIZE_DIRECTIONS = ["n", "s", "e", "w", "ne", "nw", "se", "sw"];
var SECTION_KEYS = ["skills", "tools", "mcp"];
function readCollapsed() {
  if (typeof window === "undefined") return true;
  try {
    const stored = window.localStorage.getItem(COLLAPSED_STORAGE_KEY);
    if (stored === "1") return true;
    if (stored === "0") return false;
  } catch {
  }
  return true;
}
function rememberCollapsed(collapsed) {
  try {
    window.localStorage.setItem(COLLAPSED_STORAGE_KEY, collapsed ? "1" : "0");
  } catch {
  }
}
function readGeometry() {
  try {
    const raw = window.localStorage.getItem(GEOMETRY_STORAGE_KEY);
    if (raw === null) return null;
    const parsed = JSON.parse(raw);
    if (Number.isFinite(parsed?.x) && Number.isFinite(parsed?.y) && Number.isFinite(parsed?.width) && Number.isFinite(parsed?.height) && parsed.width > 0 && parsed.height > 0) {
      return { x: parsed.x, y: parsed.y, width: parsed.width, height: parsed.height };
    }
  } catch {
  }
  return null;
}
function rememberGeometry(geometry) {
  try {
    window.localStorage.setItem(GEOMETRY_STORAGE_KEY, JSON.stringify(geometry));
  } catch {
  }
}
function readCollapsedSections() {
  try {
    const raw = window.localStorage.getItem(SECTIONS_STORAGE_KEY);
    if (raw !== null) {
      const parsed = JSON.parse(raw);
      if (parsed !== null && typeof parsed === "object") {
        const result = {};
        for (const key of SECTION_KEYS) result[key] = parsed[key] === true;
        return result;
      }
    }
  } catch {
  }
  return { skills: false, tools: false, mcp: false };
}
function rememberCollapsedSections(collapsed) {
  try {
    window.localStorage.setItem(SECTIONS_STORAGE_KEY, JSON.stringify(collapsed));
  } catch {
  }
}
function clampNumber(value, min, max) {
  return Math.min(Math.max(value, min), Math.max(min, max));
}
function clampGeometry(geometry) {
  const width = Math.min(geometry.width, Math.max(120, window.innerWidth - PANEL_MARGIN * 2));
  const height = Math.min(geometry.height, Math.max(100, window.innerHeight - PANEL_MARGIN * 2));
  return {
    x: Math.round(clampNumber(geometry.x, PANEL_MARGIN, window.innerWidth - width - PANEL_MARGIN)),
    y: Math.round(clampNumber(geometry.y, PANEL_MARGIN, window.innerHeight - height - PANEL_MARGIN)),
    width: Math.round(width),
    height: Math.round(height)
  };
}
function resizedGeometry(start, direction, dx, dy) {
  let { x, y, width, height } = start;
  if (direction.includes("e")) {
    width = clampNumber(start.width + dx, MIN_PANEL_WIDTH, window.innerWidth - start.x - PANEL_MARGIN);
  }
  if (direction.includes("w")) {
    width = clampNumber(start.width - dx, MIN_PANEL_WIDTH, start.x + start.width - PANEL_MARGIN);
    x = start.x + start.width - width;
  }
  if (direction.includes("s")) {
    height = clampNumber(start.height + dy, MIN_PANEL_HEIGHT, window.innerHeight - start.y - PANEL_MARGIN);
  }
  if (direction.includes("n")) {
    height = clampNumber(start.height - dy, MIN_PANEL_HEIGHT, start.y + start.height - PANEL_MARGIN);
    y = start.y + start.height - height;
  }
  return {
    x: Math.round(x),
    y: Math.round(y),
    width: Math.round(width),
    height: Math.round(height)
  };
}
function sizeDetail(entry, t) {
  const size = formatBytes(entry.sizeBytes);
  if (typeof entry.eventCount === "number") {
    return t("size.detail", {
      size,
      events: t("size.events", { count: formatCount(entry.eventCount) })
    });
  }
  return t("size.detailPlain", { size });
}
var GIT_ERROR_REASONS = /* @__PURE__ */ new Set([
  "request-failed",
  "bad-request",
  "bad-session",
  "bad-branch",
  "session-running",
  "no-workspace",
  "not-a-repo",
  "git-unavailable",
  "git-timeout",
  "dirty-worktree",
  "branch-checked-out",
  "branch-not-found",
  "switch-failed"
]);
function gitErrorMessage(reason, t) {
  return t(GIT_ERROR_REASONS.has(reason) ? `git.error.${reason}` : "git.error.switch-failed");
}
function SessionSizeBadge({ sessionId, useSessionSizes, t }) {
  const entry = useSessionSizes((state) => state.byId[sessionId]);
  if (entry === void 0 || typeof entry.sizeBytes !== "number") return null;
  const size = formatBytes(entry.sizeBytes);
  return /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(
    "span",
    {
      className: "dsh-si-badge",
      "aria-label": t("size.aria", { size }),
      "data-session-insights-size": "",
      children: size
    }
  );
}
function SessionSizeHover({ sessionId, useSessionSizes, t }) {
  const state = useSessionSizes((snapshot) => snapshot);
  const entry = state.byId[sessionId];
  if (entry === void 0 || typeof entry.sizeBytes !== "number") return null;
  return /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { className: "dsh-si-hover", "data-session-insights-size-hover": "", children: [
    /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { children: t("size.label") }),
    /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { className: "dsh-si-hover-value", children: sizeDetail(entry, t) })
  ] });
}
function ChatPresenceMarker({ enterChat, leaveChat }) {
  (0, import_react.useEffect)(() => {
    enterChat();
    return () => {
      leaveChat();
    };
  }, [enterChat, leaveChat]);
  return null;
}
function itemMeta(item, t) {
  if (item.active) {
    return item.used ? t("meta.activeUsed", { count: formatCount(item.uses) }) : null;
  }
  return item.used ? t("meta.removedUsed", { count: formatCount(item.uses) }) : t("meta.removed");
}
function InsightSections({ insight, unavailable, t }) {
  const [collapsedSections, setCollapsedSections] = (0, import_react.useState)(readCollapsedSections);
  const sections = [
    { key: "skills", title: t("section.skills"), items: insight?.skills ?? [] },
    { key: "tools", title: t("section.tools"), items: insight?.tools ?? [] },
    { key: "mcp", title: t("section.mcp"), items: insight?.mcp ?? [] }
  ].map((section) => {
    const items = sortInsightItems(section.items);
    return {
      ...section,
      items,
      active: items.filter((item) => item.active).length
    };
  }).filter((section) => section.items.length > 0);
  const toggleSection = (key) => {
    setCollapsedSections((previous) => {
      const next = { ...previous, [key]: !previous[key] };
      rememberCollapsedSections(next);
      return next;
    });
  };
  if (insight === void 0) {
    return /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { className: "dsh-si-empty", children: [
      /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("div", { children: t("panel.loading") }),
      unavailable && /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)(import_jsx_runtime2.Fragment, { children: [
        /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("div", { className: "dsh-si-empty-hint", children: t("panel.loadingHint") }),
        /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(
          "button",
          {
            type: "button",
            className: "dsh-si-retry",
            onClick: () => {
              window.location.reload();
            },
            children: t("panel.reload")
          }
        )
      ] })
    ] });
  }
  if (sections.length === 0) {
    return /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("div", { className: "dsh-si-empty", children: t("panel.empty") });
  }
  return sections.map((section) => {
    const folded = collapsedSections[section.key] === true;
    return /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("section", { className: "dsh-si-section", "aria-label": section.title, children: [
      /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)(
        "button",
        {
          type: "button",
          className: "dsh-si-section-head",
          onClick: () => {
            toggleSection(section.key);
          },
          "aria-expanded": !folded,
          children: [
            /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { children: section.title }),
            /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("span", { className: "dsh-si-section-meta", children: [
              /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { className: "dsh-si-section-count", children: t("section.count", { active: section.active, total: section.items.length }) }),
              /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(ChevronIcon, { direction: folded ? "down" : "up", size: 10 })
            ] })
          ]
        }
      ),
      !folded && /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("ul", { className: "dsh-si-list", role: "list", children: section.items.map((item) => {
        const meta = itemMeta(item, t);
        return /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("li", { className: "dsh-si-item", "data-active": String(item.active), children: [
          /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { className: "dsh-si-dot", "aria-hidden": "true" }),
          /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("span", { className: "dsh-si-item-text", children: [
            /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { className: "dsh-si-name", title: item.name, children: item.name }),
            meta !== null && /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { className: "dsh-si-meta", children: meta }),
            meta === null && item.active && /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { className: "dsh-si-visually-hidden", children: t("meta.active") })
          ] })
        ] }, item.name);
      }) })
    ] }, section.key);
  });
}
function insightCounts(insight) {
  const items = [...insight?.skills ?? [], ...insight?.tools ?? [], ...insight?.mcp ?? []];
  return {
    active: items.filter((item) => item.active).length,
    used: items.filter((item) => item.used).length,
    total: items.length
  };
}
function insightHasData(value) {
  return value !== void 0 && (value.tools?.length ?? 0) + (value.skills?.length ?? 0) + (value.mcp?.length ?? 0) > 0;
}
function SessionInsightPanel({
  sessionId,
  useProjection,
  useDocumentPortal,
  useChatPresence,
  t
}) {
  const projection = useProjection(PROJECTION_KEY);
  const Portal = useDocumentPortal();
  const chatActive = useChatPresence((state) => (state.bySession[sessionId] ?? 0) > 0);
  const [collapsed, setCollapsed] = (0, import_react.useState)(readCollapsed);
  const [geometry, setGeometry] = (0, import_react.useState)(readGeometry);
  const [active, setActive] = (0, import_react.useState)(false);
  const [timedOut, setTimedOut] = (0, import_react.useState)(false);
  const [fallback, setFallback] = (0, import_react.useState)({ status: "idle", value: null });
  const geometryRef = (0, import_react.useRef)(geometry);
  const floatingRef = (0, import_react.useRef)(null);
  const gestureRef = (0, import_react.useRef)(null);
  const projectionHasData = insightHasData(projection);
  const insight = projectionHasData ? projection : fallback.status === "ready" ? fallback.value ?? void 0 : void 0;
  const hasInsight = insight !== void 0;
  const positioned = geometry !== null;
  const applyGeometry = (next) => {
    geometryRef.current = next;
    setGeometry(next);
  };
  (0, import_react.useEffect)(() => {
    if (!chatActive || projectionHasData) {
      setFallback({ status: "idle", value: null });
      return void 0;
    }
    let cancelled = false;
    const controller = new AbortController();
    let loaded = false;
    const load = () => {
      if (!loaded) {
        loaded = true;
        setFallback({ status: "loading", value: null });
      }
      const query = `?sessionId=${encodeURIComponent(sessionId)}`;
      void fetch(`${API_SNAPSHOT}${query}`, {
        method: "GET",
        credentials: "same-origin",
        cache: "no-store",
        signal: controller.signal,
        headers: { accept: "application/json" }
      }).then(async (response) => {
        const data = await response.json().catch(() => null);
        if (cancelled) return;
        if (data?.available === true) setFallback({ status: "ready", value: data.state ?? null });
        else setFallback({ status: "error", value: null });
      }).catch(() => {
        if (!cancelled) setFallback({ status: "error", value: null });
      });
    };
    const timer = window.setTimeout(load, 800);
    const refresh = window.setInterval(load, 15e3);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      window.clearInterval(refresh);
      controller.abort();
    };
  }, [chatActive, projectionHasData, sessionId]);
  (0, import_react.useEffect)(() => {
    if (!chatActive || hasInsight) {
      setTimedOut(false);
      return void 0;
    }
    const timer = window.setTimeout(() => {
      setTimedOut(true);
    }, 8e3);
    return () => {
      window.clearTimeout(timer);
    };
  }, [chatActive, hasInsight]);
  (0, import_react.useEffect)(() => {
    if (!positioned || !chatActive) return void 0;
    const clamp = () => {
      const current = geometryRef.current;
      if (current === null) return;
      const next = clampGeometry(current);
      if (next.x !== current.x || next.y !== current.y || next.width !== current.width || next.height !== current.height) {
        applyGeometry(next);
        rememberGeometry(next);
      }
    };
    clamp();
    let observer;
    if (typeof ResizeObserver !== "undefined" && floatingRef.current !== null) {
      observer = new ResizeObserver(clamp);
      observer.observe(floatingRef.current);
    }
    window.addEventListener("resize", clamp);
    return () => {
      window.removeEventListener("resize", clamp);
      observer?.disconnect();
    };
  }, [chatActive, collapsed, positioned]);
  const toggle = () => {
    setCollapsed((previous) => {
      const next = !previous;
      rememberCollapsed(next);
      return next;
    });
  };
  const beginGesture = (event, direction) => {
    if (event.button !== 0) return;
    if (direction === "move" && event.target instanceof Element && event.target.closest("button") !== null) {
      return;
    }
    const element = floatingRef.current;
    if (element === null) return;
    const rect = element.getBoundingClientRect();
    const start = { x: rect.left, y: rect.top, width: rect.width, height: rect.height };
    applyGeometry(start);
    if (direction === "move") {
      gestureRef.current = {
        mode: "move",
        pointerId: event.pointerId,
        offsetX: event.clientX - rect.left,
        offsetY: event.clientY - rect.top,
        width: rect.width,
        height: rect.height
      };
    } else {
      gestureRef.current = {
        mode: "resize",
        direction,
        pointerId: event.pointerId,
        start,
        startX: event.clientX,
        startY: event.clientY
      };
    }
    setActive(true);
    event.currentTarget.setPointerCapture?.(event.pointerId);
    event.preventDefault();
    event.stopPropagation();
  };
  const moveGesture = (event) => {
    const gesture = gestureRef.current;
    if (gesture === null || gesture.pointerId !== event.pointerId) return;
    if (gesture.mode === "move") {
      applyGeometry({
        x: Math.round(clampNumber(
          event.clientX - gesture.offsetX,
          PANEL_MARGIN,
          window.innerWidth - gesture.width - PANEL_MARGIN
        )),
        y: Math.round(clampNumber(
          event.clientY - gesture.offsetY,
          PANEL_MARGIN,
          window.innerHeight - gesture.height - PANEL_MARGIN
        )),
        width: Math.round(gesture.width),
        height: Math.round(gesture.height)
      });
      return;
    }
    applyGeometry(resizedGeometry(
      gesture.start,
      gesture.direction,
      event.clientX - gesture.startX,
      event.clientY - gesture.startY
    ));
  };
  const endGesture = (event) => {
    const gesture = gestureRef.current;
    if (gesture === null) return;
    gestureRef.current = null;
    setActive(false);
    event.currentTarget.releasePointerCapture?.(gesture.pointerId);
    if (geometryRef.current !== null) rememberGeometry(geometryRef.current);
  };
  const counts = insightCounts(insight);
  const sections = insight === void 0 ? [] : [...insight.skills ?? [], ...insight.tools ?? [], ...insight.mcp ?? []];
  const positionStyle = geometry === null ? void 0 : { left: geometry.x, top: geometry.y, right: "auto", bottom: "auto" };
  const panelStyle = geometry === null ? positionStyle : {
    ...positionStyle,
    width: geometry.width,
    height: geometry.height,
    maxHeight: "none"
  };
  const gestureHandlers = {
    onPointerMove: moveGesture,
    onPointerUp: endGesture,
    onPointerCancel: endGesture
  };
  if (!chatActive) return null;
  return /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(Portal, { children: collapsed ? /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)(
    "button",
    {
      ref: floatingRef,
      type: "button",
      className: "dsh-si-pill",
      style: positionStyle,
      onClick: toggle,
      title: t("panel.expand"),
      "aria-label": t("panel.expandWithCount", { count: counts.active }),
      "aria-expanded": "false",
      children: [
        /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(PanelIcon, { size: 14 }),
        /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { children: t("panel.pill", { count: counts.active }) }),
        /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(ChevronIcon, { direction: "down", size: 11 })
      ]
    }
  ) : /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)(
    "aside",
    {
      ref: floatingRef,
      className: "dsh-si-panel",
      style: panelStyle,
      "aria-label": t("panel.title"),
      "data-session-insights-panel": "",
      children: [
        /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)(
          "header",
          {
            className: "dsh-si-head",
            title: t("panel.drag"),
            "data-active": active ? "true" : "false",
            onPointerDown: (event) => {
              beginGesture(event, "move");
            },
            ...gestureHandlers,
            children: [
              /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { className: "dsh-si-head-text", children: [
                /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { className: "dsh-si-head-row", children: [
                  /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { className: "dsh-si-title", children: t("panel.title") }),
                  insight !== void 0 && /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { className: "dsh-si-count", children: t("panel.activeCount", { count: counts.active }) }),
                  insight !== void 0 && counts.used > 0 && /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { className: "dsh-si-count", children: t("panel.usedCount", { count: counts.used }) })
                ] }),
                /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("div", { className: "dsh-si-subtitle", children: t("panel.subtitle") })
              ] }),
              /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(
                "button",
                {
                  type: "button",
                  className: "dsh-si-icon-btn",
                  onClick: toggle,
                  title: t("panel.collapse"),
                  "aria-label": t("panel.collapse"),
                  "aria-expanded": "true",
                  children: /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(ChevronIcon, { direction: "up" })
                }
              )
            ]
          }
        ),
        /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("div", { className: "dsh-si-body", children: /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(InsightSections, { insight, unavailable: timedOut, t }) }),
        sections.length > 0 && /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("footer", { className: "dsh-si-legend", children: [
          /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("span", { className: "dsh-si-legend-item", "data-active": "true", children: [
            /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { className: "dsh-si-dot", "aria-hidden": "true" }),
            t("legend.active")
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("span", { className: "dsh-si-legend-item", children: [
            /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { className: "dsh-si-dot", "aria-hidden": "true" }),
            t("legend.removed")
          ] })
        ] }),
        RESIZE_DIRECTIONS.map((direction) => /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(
          "div",
          {
            className: "dsh-si-resize",
            "data-dir": direction,
            title: direction === "se" || direction === "nw" ? t("panel.resize") : void 0,
            "aria-hidden": "true",
            onPointerDown: (event) => {
              beginGesture(event, direction);
            },
            ...gestureHandlers
          },
          direction
        ))
      ]
    }
  ) });
}
function GitBranch({ sessionId, useDocumentPortal, t }) {
  const Portal = useDocumentPortal();
  const [state, setState] = (0, import_react.useState)(null);
  const [open, setOpen] = (0, import_react.useState)(false);
  const [menuPos, setMenuPos] = (0, import_react.useState)(null);
  const [branches, setBranches] = (0, import_react.useState)(null);
  const [loading, setLoading] = (0, import_react.useState)(false);
  const [switching, setSwitching] = (0, import_react.useState)(null);
  const [listError, setListError] = (0, import_react.useState)(null);
  const [switchError, setSwitchError] = (0, import_react.useState)(null);
  const chipRef = (0, import_react.useRef)(null);
  const menuRef = (0, import_react.useRef)(null);
  const sessionRef = (0, import_react.useRef)(sessionId);
  (0, import_react.useEffect)(() => {
    sessionRef.current = sessionId;
    setOpen(false);
    setBranches(null);
    setSwitching(null);
    setListError(null);
    setSwitchError(null);
  }, [sessionId]);
  (0, import_react.useEffect)(() => {
    let cancelled = false;
    let inFlight = false;
    setState(null);
    const load = async () => {
      if (cancelled || inFlight) return;
      inFlight = true;
      try {
        const query = `?sessionId=${encodeURIComponent(sessionId)}`;
        const response = await fetch(`${API_GIT}${query}`, {
          method: "GET",
          credentials: "same-origin",
          cache: "no-store",
          headers: { accept: "application/json" }
        });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const data = await response.json();
        if (!cancelled) setState(data);
      } catch {
        if (!cancelled) setState({ available: false, reason: "request-failed" });
      } finally {
        inFlight = false;
      }
    };
    const onFocus = () => {
      void load();
    };
    const onVisibility = () => {
      if (document.visibilityState === "visible") void load();
    };
    void load();
    const timer = window.setInterval(() => {
      void load();
    }, GIT_REFRESH_MS);
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [sessionId]);
  (0, import_react.useEffect)(() => {
    if (!open) return void 0;
    const closeOnOutside = (event) => {
      if (menuRef.current?.contains(event.target)) return;
      if (chipRef.current?.contains(event.target)) return;
      setOpen(false);
    };
    const closeOnEscape = (event) => {
      if (event.key !== "Escape") return;
      setOpen(false);
      chipRef.current?.focus();
    };
    const close = () => {
      setOpen(false);
    };
    document.addEventListener("pointerdown", closeOnOutside, true);
    document.addEventListener("keydown", closeOnEscape, true);
    window.addEventListener("resize", close);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutside, true);
      document.removeEventListener("keydown", closeOnEscape, true);
      window.removeEventListener("resize", close);
    };
  }, [open]);
  const positionMenu = () => {
    const rect = chipRef.current?.getBoundingClientRect();
    if (rect === void 0) return null;
    const left = Math.max(8, Math.min(rect.left, window.innerWidth - 276));
    const bottom = Math.max(8, window.innerHeight - rect.top + 8);
    const next = { left, bottom };
    setMenuPos(next);
    return next;
  };
  const toggleMenu = async () => {
    if (open) {
      setOpen(false);
      return;
    }
    if (positionMenu() === null) return;
    setOpen(true);
    setBranches(null);
    setListError(null);
    setSwitchError(null);
    setLoading(true);
    try {
      const query = `?sessionId=${encodeURIComponent(sessionId)}`;
      const response = await fetch(`${API_GIT_BRANCHES}${query}`, {
        method: "GET",
        credentials: "same-origin",
        cache: "no-store",
        headers: { accept: "application/json" }
      });
      const data = await response.json().catch(() => null);
      if (sessionRef.current !== sessionId) return;
      if (data?.available !== true) {
        setListError(data?.reason ?? "request-failed");
        setBranches([]);
        return;
      }
      setBranches(Array.isArray(data.branches) ? data.branches : []);
      setState({
        available: true,
        cwd: data.cwd,
        branch: data.branch ?? null,
        detached: data.detached === true,
        ...typeof data.commit === "string" ? { commit: data.commit } : {}
      });
    } catch {
      if (sessionRef.current !== sessionId) return;
      setListError("request-failed");
      setBranches([]);
    } finally {
      if (sessionRef.current === sessionId) setLoading(false);
    }
  };
  const switchTo = async (branch) => {
    if (switching !== null) return;
    setSwitching(branch);
    setSwitchError(null);
    try {
      const response = await fetch(API_GIT_SWITCH, {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
        headers: { accept: "application/json", "content-type": "application/json" },
        body: JSON.stringify({ sessionId, branch })
      });
      const data = await response.json().catch(() => null);
      if (sessionRef.current !== sessionId) return;
      if (data?.ok !== true) {
        setSwitchError(data?.reason ?? "switch-failed");
        return;
      }
      if (data.branch !== void 0) setState(data.branch);
      setOpen(false);
      window.requestAnimationFrame(() => {
        chipRef.current?.focus();
      });
    } catch {
      if (sessionRef.current === sessionId) setSwitchError("request-failed");
    } finally {
      if (sessionRef.current === sessionId) setSwitching(null);
    }
  };
  if (state?.available !== true) return null;
  const label = state.detached === true ? typeof state.commit === "string" && state.commit.length > 0 ? t("git.detachedAt", { commit: state.commit }) : t("git.detached") : state.branch;
  if (typeof label !== "string" || label.length === 0) return null;
  return /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)(import_jsx_runtime2.Fragment, { children: [
    /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)(
      "button",
      {
        ref: chipRef,
        type: "button",
        className: "dsh-si-git",
        onClick: () => {
          void toggleMenu();
        },
        title: t("git.switchTitle"),
        "aria-label": t("git.chipAria", { branch: label }),
        "aria-haspopup": "menu",
        "aria-expanded": open,
        "data-session-insights-git": "",
        children: [
          /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(BranchIcon, { size: 14 }),
          /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { className: "dsh-si-git-name", children: label })
        ]
      }
    ),
    open && /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(Portal, { children: /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)(
      "div",
      {
        ref: menuRef,
        className: "dsh-si-branch-menu",
        role: "menu",
        "aria-label": t("git.menuTitle"),
        style: menuPos === null ? void 0 : { left: menuPos.left, bottom: menuPos.bottom },
        children: [
          /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("div", { className: "dsh-si-branch-menu-title", children: t("git.menuTitle") }),
          switching !== null && /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("div", { className: "dsh-si-branch-status", role: "status", children: t("git.switching", { branch: switching }) }),
          /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("div", { className: "dsh-si-branch-list", children: loading ? /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("div", { className: "dsh-si-branch-note", children: t("git.loading") }) : listError === null && branches !== null && branches.length === 0 ? /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("div", { className: "dsh-si-branch-note", children: t("git.empty") }) : (branches ?? []).map((branch) => /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)(
            "button",
            {
              type: "button",
              role: "menuitemradio",
              "aria-checked": branch.current === true,
              className: "dsh-si-branch-item",
              "data-current": branch.current === true ? "true" : "false",
              disabled: switching !== null,
              onClick: () => {
                void switchTo(branch.name);
              },
              children: [
                /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { className: "dsh-si-branch-dot", "aria-hidden": "true" }),
                /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { className: "dsh-si-branch-name", children: branch.name }),
                branch.current === true && /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { className: "dsh-si-branch-current", children: t("git.current") })
              ]
            },
            branch.name
          )) }),
          listError !== null && /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("div", { className: "dsh-si-branch-error", role: "alert", children: gitErrorMessage(listError, t) }),
          switchError !== null && /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("div", { className: "dsh-si-branch-error", role: "alert", children: gitErrorMessage(switchError, t) }),
          /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("div", { className: "dsh-si-branch-hint", children: t("git.switchHint") })
        ]
      }
    ) })
  ] });
}

// src/client/locales.js
var NS = "sessionInsights";
var zh = {
  "size.label": "\u4F1A\u8BDD\u5927\u5C0F",
  "size.aria": "\u4F1A\u8BDD\u5927\u5C0F {size}",
  "size.events": "{count} \u6761\u4E8B\u4EF6",
  "size.detail": "{size} \xB7 {events}",
  "size.detailPlain": "{size}",
  "panel.title": "\u4F1A\u8BDD\u8D44\u6E90",
  "panel.subtitle": "\u5F53\u524D\u4F1A\u8BDD\u7684\u6280\u80FD\u3001\u5DE5\u5177\u4E0E MCP",
  "panel.pill": "\u4F1A\u8BDD\u8D44\u6E90 \xB7 {count}",
  "panel.collapse": "\u6536\u8D77\u4F1A\u8BDD\u8D44\u6E90\u9762\u677F",
  "panel.expand": "\u5C55\u5F00\u4F1A\u8BDD\u8D44\u6E90\u9762\u677F",
  "panel.expandWithCount": "\u5C55\u5F00\u4F1A\u8BDD\u8D44\u6E90\u9762\u677F\uFF0C\u5F53\u524D {count} \u9879\u542F\u7528",
  "panel.drag": "\u62D6\u52A8\u79FB\u52A8\u9762\u677F",
  "panel.resize": "\u62D6\u52A8\u8C03\u6574\u9762\u677F\u5927\u5C0F",
  "panel.loading": "\u6B63\u5728\u8BFB\u53D6\u4F1A\u8BDD\u8D44\u6E90\u2026",
  "panel.loadingHint": "\u5982\u679C\u957F\u65F6\u95F4\u6CA1\u6709\u6570\u636E\uFF0C\u53EF\u4EE5\u91CD\u65B0\u52A0\u8F7D\u9875\u9762\u3002",
  "panel.reload": "\u91CD\u65B0\u52A0\u8F7D\u9875\u9762",
  "panel.empty": "\u5C1A\u672A\u53D1\u73B0\u6280\u80FD\u3001\u5DE5\u5177\u6216 MCP\u3002",
  "panel.activeCount": "{count} \u9879\u5F53\u524D\u542F\u7528",
  "panel.usedCount": "\u672C\u4F1A\u8BDD\u5DF2\u7528 {count} \u9879",
  "section.skills": "\u6280\u80FD",
  "section.tools": "\u5DE5\u5177",
  "section.mcp": "MCP",
  "section.count": "{active}/{total}",
  "legend.active": "\u5F53\u524D\u542F\u7528",
  "legend.removed": "\u5DF2\u79FB\u9664",
  "meta.active": "\u5F53\u524D\u542F\u7528",
  "meta.activeUsed": "\u672C\u4F1A\u8BDD\u5DF2\u7528 {count} \u6B21",
  "meta.removed": "\u5DF2\u79FB\u9664",
  "meta.removedUsed": "\u5DF2\u79FB\u9664 \xB7 \u5DF2\u7528 {count} \u6B21",
  "git.tooltip": "Git \u5206\u652F\uFF1A{branch}\n{path}",
  "git.detached": "\u6E38\u79BB HEAD",
  "git.detachedAt": "\u6E38\u79BB HEAD @ {commit}",
  "git.aria": "\u5F53\u524D Git \u5206\u652F\uFF1A{branch}",
  "git.chipAria": "\u5F53\u524D Git \u5206\u652F\uFF1A{branch}\uFF0C\u70B9\u51FB\u5207\u6362",
  "git.switchTitle": "\u5207\u6362 Git \u5206\u652F",
  "git.menuTitle": "\u5207\u6362 Git \u5206\u652F",
  "git.switchHint": "\u5207\u6362\u5206\u652F\u4F1A\u66F4\u65B0\u5F53\u524D\u5DE5\u4F5C\u533A\u7684\u6587\u4EF6\u3002",
  "git.loading": "\u6B63\u5728\u8BFB\u53D6\u5206\u652F\u2026",
  "git.empty": "\u6CA1\u6709\u53EF\u5207\u6362\u7684\u672C\u5730\u5206\u652F\u3002",
  "git.current": "\u5F53\u524D",
  "git.switching": "\u6B63\u5728\u5207\u6362\u5230 {branch}\u2026",
  "git.error.request-failed": "\u65E0\u6CD5\u8BFB\u53D6 Git \u5206\u652F\u4FE1\u606F\u3002",
  "git.error.bad-request": "\u8BF7\u6C42\u65E0\u6548\u3002",
  "git.error.bad-session": "\u4F1A\u8BDD\u65E0\u6548\u3002",
  "git.error.bad-branch": "\u5206\u652F\u540D\u79F0\u65E0\u6548\u3002",
  "git.error.session-running": "\u4F1A\u8BDD\u6B63\u5728\u8FD0\u884C\uFF0C\u8BF7\u7ED3\u675F\u540E\u518D\u5207\u6362\u5206\u652F\u3002",
  "git.error.no-workspace": "\u5F53\u524D\u4F1A\u8BDD\u6CA1\u6709\u53EF\u7528\u7684\u5DE5\u4F5C\u76EE\u5F55\u3002",
  "git.error.not-a-repo": "\u5F53\u524D\u76EE\u5F55\u4E0D\u662F Git \u4ED3\u5E93\u3002",
  "git.error.git-unavailable": "\u672A\u627E\u5230 git\uFF0C\u65E0\u6CD5\u5207\u6362\u5206\u652F\u3002",
  "git.error.git-timeout": "Git \u547D\u4EE4\u8D85\u65F6\u3002",
  "git.error.dirty-worktree": "\u5DE5\u4F5C\u533A\u6709\u672A\u63D0\u4EA4\u6539\u52A8\uFF0C\u5207\u6362\u4F1A\u8986\u76D6\u5B83\u4EEC\u3002\u8BF7\u5148\u63D0\u4EA4\u6216\u6682\u5B58\u3002",
  "git.error.branch-checked-out": "\u8BE5\u5206\u652F\u5DF2\u5728\u5176\u4ED6\u5DE5\u4F5C\u533A\u68C0\u51FA\u3002",
  "git.error.branch-not-found": "\u5206\u652F\u4E0D\u5B58\u5728\uFF0C\u53EF\u80FD\u5DF2\u88AB\u5220\u9664\u3002",
  "git.error.switch-failed": "\u5207\u6362\u5206\u652F\u5931\u8D25\u3002"
};
var en = {
  "size.label": "Session size",
  "size.aria": "Session size {size}",
  "size.events": "{count} events",
  "size.detail": "{size} \xB7 {events}",
  "size.detailPlain": "{size}",
  "panel.title": "Session resources",
  "panel.subtitle": "Skills, tools, and MCP in this session",
  "panel.pill": "Resources \xB7 {count}",
  "panel.collapse": "Collapse session resources",
  "panel.expand": "Expand session resources",
  "panel.expandWithCount": "Expand session resources, {count} active",
  "panel.drag": "Drag to move",
  "panel.resize": "Drag to resize",
  "panel.loading": "Reading session resources\u2026",
  "panel.loadingHint": "If no data arrives, reload the page.",
  "panel.reload": "Reload page",
  "panel.empty": "No skills, tools, or MCP found yet.",
  "panel.activeCount": "{count} active",
  "panel.usedCount": "Used {count}",
  "section.skills": "Skills",
  "section.tools": "Tools",
  "section.mcp": "MCP",
  "section.count": "{active}/{total}",
  "legend.active": "Active",
  "legend.removed": "Removed",
  "meta.active": "Active",
  "meta.activeUsed": "Used {count}\xD7 in this session",
  "meta.removed": "Removed",
  "meta.removedUsed": "Removed \xB7 used {count}\xD7",
  "git.tooltip": "Git branch: {branch}\n{path}",
  "git.detached": "Detached HEAD",
  "git.detachedAt": "Detached HEAD @ {commit}",
  "git.aria": "Current Git branch: {branch}",
  "git.chipAria": "Current Git branch: {branch}, click to switch",
  "git.switchTitle": "Switch Git branch",
  "git.menuTitle": "Switch Git branch",
  "git.switchHint": "Switching branches updates files in this workspace.",
  "git.loading": "Reading branches\u2026",
  "git.empty": "No local branches to switch to.",
  "git.current": "Current",
  "git.switching": "Switching to {branch}\u2026",
  "git.error.request-failed": "Could not read Git branch information.",
  "git.error.bad-request": "Invalid request.",
  "git.error.bad-session": "Invalid session.",
  "git.error.bad-branch": "Invalid branch name.",
  "git.error.session-running": "This session is running. Stop it before switching branches.",
  "git.error.no-workspace": "This session has no working directory.",
  "git.error.not-a-repo": "This folder is not a Git repository.",
  "git.error.git-unavailable": "Git is unavailable, so branches cannot be switched.",
  "git.error.git-timeout": "Git timed out.",
  "git.error.dirty-worktree": "Uncommitted changes would be overwritten. Commit or stash them first.",
  "git.error.branch-checked-out": "That branch is already checked out in another worktree.",
  "git.error.branch-not-found": "That branch no longer exists.",
  "git.error.switch-failed": "Could not switch branches."
};

// src/client/presence.js
function createChatPresenceStore() {
  const counts = /* @__PURE__ */ new Map();
  const reporters = /* @__PURE__ */ new Map();
  const listeners = /* @__PURE__ */ new Set();
  let disposed = false;
  let snapshot = { bySession: {} };
  const notify = () => {
    for (const listener of [...listeners]) {
      try {
        listener();
      } catch (error) {
        console.error("[session-insights] chat presence subscriber failed", error);
      }
    }
  };
  const update = (sessionId, delta) => {
    if (disposed) return;
    const next = (counts.get(sessionId) ?? 0) + delta;
    if (next > 0) counts.set(sessionId, next);
    else counts.delete(sessionId);
    snapshot = { bySession: Object.fromEntries(counts) };
    notify();
  };
  return {
    reporter(sessionId) {
      let reporter = reporters.get(sessionId);
      if (reporter === void 0) {
        reporter = {
          enter: () => {
            update(sessionId, 1);
          },
          leave: () => {
            update(sessionId, -1);
          }
        };
        reporters.set(sessionId, reporter);
      }
      return reporter;
    },
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    dispose() {
      disposed = true;
      counts.clear();
      reporters.clear();
      listeners.clear();
      snapshot = { bySession: {} };
    }
  };
}

// src/client/store.js
var REFRESH_MS = 2e4;
function emptySnapshot() {
  return { status: "idle", byId: {}, error: null };
}
function createSessionSizeStore() {
  let snapshot = emptySnapshot();
  let inFlight = null;
  let timer = null;
  let started = false;
  let disposed = false;
  const listeners = /* @__PURE__ */ new Set();
  const emit = () => {
    for (const listener of [...listeners]) {
      try {
        listener();
      } catch (error) {
        console.error("[session-insights] size subscriber failed", error);
      }
    }
  };
  const setSnapshot = (next) => {
    snapshot = next;
    emit();
  };
  async function load() {
    if (disposed) return;
    if (inFlight !== null) return inFlight;
    if (snapshot.status === "idle") setSnapshot({ ...snapshot, status: "loading" });
    inFlight = (async () => {
      try {
        const response = await fetch(API_SIZES, {
          method: "GET",
          credentials: "same-origin",
          headers: { accept: "application/json" }
        });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const data = await response.json();
        if (!Array.isArray(data?.items)) throw new Error("invalid size response");
        const byId = {};
        for (const item of data.items) {
          if (typeof item?.sessionId !== "string") continue;
          byId[item.sessionId] = {
            sizeBytes: typeof item.sizeBytes === "number" ? item.sizeBytes : null,
            eventCount: typeof item.eventCount === "number" ? item.eventCount : null
          };
        }
        if (!disposed) setSnapshot({ status: "ready", byId, error: null });
      } catch (error) {
        if (!disposed) {
          setSnapshot({
            status: snapshot.status === "ready" ? "ready" : "error",
            byId: snapshot.byId,
            error: String(error?.message ?? error)
          });
        }
      } finally {
        inFlight = null;
      }
    })();
    return inFlight;
  }
  const onFocus = () => {
    void load();
  };
  function start() {
    if (started || disposed) return;
    started = true;
    void load();
    timer = window.setInterval(() => {
      void load();
    }, REFRESH_MS);
    window.addEventListener("focus", onFocus);
  }
  function stop() {
    if (!started) return;
    started = false;
    if (timer !== null) {
      window.clearInterval(timer);
      timer = null;
    }
    window.removeEventListener("focus", onFocus);
  }
  return {
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener);
      start();
      return () => {
        listeners.delete(listener);
        if (listeners.size === 0) stop();
      };
    },
    refresh() {
      return load();
    },
    dispose() {
      disposed = true;
      stop();
      listeners.clear();
    }
  };
}

// src/client/styles.js
var STYLES = `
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
`;

// src/client/index.jsx
var inject = ["slots", "locale"];
function apply(ctx) {
  ctx.effect(() => ctx.locale.register(NS, { zh, en }), "session-insights: locale");
  ctx.effect(() => {
    if (typeof document === "undefined") return () => {
    };
    const style = document.createElement("style");
    style.setAttribute("data-session-insights", "");
    style.textContent = STYLES;
    document.head.append(style);
    return () => {
      style.remove();
    };
  }, "session-insights: styles");
  const sizes = createSessionSizeStore();
  const chatPresence = createChatPresenceStore();
  ctx.effect(() => () => {
    sizes.dispose();
  }, "session-insights: size store");
  ctx.effect(() => () => {
    chatPresence.dispose();
  }, "session-insights: chat presence store");
  const chatMarker = (slot, id) => () => ctx.slots.inject(slot, () => ctx.slots.register({
    name: slot,
    id,
    order: 0,
    inject: (sessionId) => {
      const reporter = chatPresence.reporter(sessionId);
      return { enterChat: reporter.enter, leaveChat: reporter.leave };
    }
  }, ChatPresenceMarker));
  ctx.effect(
    chatMarker("conversation.chat.user-actions", "session-insights.chat-presence.user"),
    "session-insights: chat presence in user actions"
  );
  ctx.effect(
    chatMarker("conversation.chat.assistant-actions", "session-insights.chat-presence.assistant"),
    "session-insights: chat presence in assistant actions"
  );
  ctx.effect(() => ctx.slots.inject("sidebar.session.row.trailing", () => ctx.slots.register({
    name: "sidebar.session.row.trailing",
    id: "session-insights.size",
    order: 0,
    locale: NS,
    inject: () => ({ hooks: { sessionSizes: sizes } })
  }, SessionSizeBadge)), "session-insights: session row size badge");
  ctx.effect(() => ctx.slots.inject("sidebar.session.row.hover", () => ctx.slots.register({
    name: "sidebar.session.row.hover",
    id: "session-insights.size-hover",
    order: 20,
    locale: NS,
    inject: () => ({ hooks: { sessionSizes: sizes } })
  }, SessionSizeHover)), "session-insights: session row size hover");
  ctx.effect(() => ctx.slots.inject("conversation.composer.dock", () => ctx.slots.register({
    name: "conversation.composer.dock",
    id: "session-insights.git-branch",
    order: 2,
    locale: NS
  }, GitBranch)), "session-insights: Git branch under composer");
  ctx.effect(() => ctx.slots.inject("conversation.composer.dock", () => ctx.slots.register({
    name: "conversation.composer.dock",
    id: "session-insights.panel",
    order: 50,
    locale: NS,
    inject: () => ({ hooks: { chatPresence } })
  }, SessionInsightPanel)), "session-insights: floating resource panel");
}

return module.exports}})
