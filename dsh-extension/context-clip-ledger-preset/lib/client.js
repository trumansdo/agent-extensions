
window.__ModuleLoader__.load({id:`@trumansdo/context-clip-ledger-preset`,factory:require=>{var module={exports:{}};var exports=module.exports;Object.defineProperty(exports,Symbol.toStringTag,{value:`Module`});var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __defNormalProp = (obj, key, value) => key in obj ? __defProp(obj, key, { enumerable: true, configurable: true, writable: true, value }) : obj[key] = value;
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
var __publicField = (obj, key, value) => __defNormalProp(obj, typeof key !== "symbol" ? key + "" : key, value);

// src/client/index.tsx
var index_exports = {};
__export(index_exports, {
  apply: () => apply,
  inject: () => inject
});
module.exports = __toCommonJS(index_exports);

// src/client/view.tsx
var React = __toESM(require("react"), 1);
var import_react = require("react");
var import_jsx_runtime = require("react/jsx-runtime");
var CLIP_REF_RE = /^(?:R\d+(?:-\d+)?|c\d+|fc\d+)$/i;
var CSS = `
[data-conversation-scroll]:has([data-clip-ledger-view]) > [data-composer-seat]{display:none !important}
.clp-root{position:relative;isolation:isolate;display:flex;flex-direction:column;height:100%;min-height:0;width:100%;overflow:hidden;box-sizing:border-box;background:var(--dsw-alias-bg-layer-1,#fff);color:var(--dsw-alias-label-primary,#1f1f1f);font-family:var(--dsh-font-sans,ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif);font-size:12.5px;line-height:1.55}
.clp-root *{box-sizing:border-box}
.clp-topbar{flex:none;display:flex;flex-wrap:wrap;align-items:center;gap:4px 12px;padding:8px 14px 7px;border-bottom:1px solid var(--dsw-alias-border-secondary,rgba(127,127,127,.32));background:var(--dsw-alias-bg-layer-1,#fff);z-index:2}
.clp-title-wrap{display:flex;align-items:baseline;gap:8px;flex-wrap:wrap;min-width:0}
.clp-kicker{font-size:9.5px;letter-spacing:.16em;text-transform:uppercase;color:var(--dsw-alias-label-tertiary,#777);font-weight:700}
.clp-title{font-family:Georgia,"Noto Serif SC","Songti SC","SimSun",serif;font-size:17px;line-height:1.15;margin:0;letter-spacing:.03em;font-weight:700}
.clp-live{display:inline-flex;align-items:center;gap:4px;color:var(--dsw-alias-state-success-primary,#1f8a4c);font-weight:700;font-size:11px}
.clp-dot{width:6px;height:6px;border-radius:50%;background:currentColor;animation:clp-pulse 1.7s ease-in-out infinite}
@keyframes clp-pulse{0%,100%{opacity:.35;transform:scale(.85)}50%{opacity:1;transform:scale(1.15)}}
@media (prefers-reduced-motion:reduce){.clp-dot{animation:none}}
.clp-topmeta{display:flex;flex-wrap:wrap;gap:2px 10px;font-size:11px;color:var(--dsw-alias-label-tertiary,#777);min-width:0}
.clp-topbar-actions{margin-left:auto;display:flex;gap:5px;align-items:center;flex-wrap:wrap}
.clp-toolbar-btn{border:1px solid var(--dsw-alias-border-secondary,rgba(127,127,127,.35));background:transparent;color:var(--dsw-alias-label-secondary,#555);border-radius:5px;padding:2px 8px;font:inherit;font-size:11px;cursor:pointer;line-height:1.5}
.clp-toolbar-btn:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(127,127,127,.12));color:var(--dsw-alias-label-primary,#222)}
.clp-toolbar-btn:disabled{opacity:.55;cursor:default}
.clp-toolbar-btn:focus-visible,.clp-close-btn:focus-visible,.clp-nested-btn:focus-visible,.clp-clip-cta:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary,#2563eb);outline-offset:1px}
.clp-subline{flex:0 0 100%;font-size:11px;color:var(--dsw-alias-label-tertiary,#777);display:flex;flex-wrap:wrap;gap:2px 10px;align-items:center}
.clp-band-panel{flex:none;margin:8px 12px 0;padding:8px 10px;border:1px solid var(--dsw-alias-border-secondary,rgba(127,127,127,.28));border-radius:8px;background:var(--dsw-alias-bg-layer-2,rgba(127,127,127,.04))}
.clp-band-head{display:flex;align-items:center;gap:4px 10px;flex-wrap:wrap;margin-bottom:6px}
.clp-band-title{font-size:11px;font-weight:700;color:var(--dsw-alias-label-primary,#222)}
.clp-band-legend{display:inline-flex;align-items:center;gap:4px;font-size:10px;color:var(--dsw-alias-label-secondary,#555);font-variant-numeric:tabular-nums}
.clp-band-legend i{display:inline-block;width:9px;height:9px;border-radius:2px}
.clp-band-legend-system i{background:#64748b}
.clp-band-legend-raw i{background:#22c55e}
.clp-band-legend-checkpoint i{background:#f59e0b}
.clp-band-legend-protected i{background:#3b82f6}
.clp-band-total{margin-left:auto;font-size:10px;color:var(--dsw-alias-label-tertiary,#777);font-variant-numeric:tabular-nums}
.clp-band-track{display:flex;width:100%;height:20px;border-radius:5px;overflow:hidden;background:rgba(127,127,127,.12);border:1px solid var(--dsw-alias-border-secondary,rgba(127,127,127,.28))}
.clp-band-seg{flex-basis:0;min-width:1px;height:100%;box-shadow:inset -1px 0 0 rgba(255,255,255,.35);transition:filter .1s;cursor:pointer}
.clp-band-seg:focus-visible{outline:2px solid #2563eb;outline-offset:1px;position:relative;z-index:3}
.clp-band-seg-active{filter:brightness(1.28);box-shadow:inset 0 0 0 2px rgba(0,0,0,.45),inset -1px 0 0 rgba(255,255,255,.35);position:relative;z-index:2}
.clp-band-seg:hover{filter:brightness(1.14)}
.clp-band-seg-system{background:#64748b}
.clp-band-seg-raw{background:#22c55e}
.clp-band-seg-checkpoint{background:#f59e0b}
.clp-band-seg-protected{background:#3b82f6}
.clp-band-readout{margin-top:4px;min-height:15px;font-size:10.5px;color:var(--dsw-alias-label-secondary,#555);font-family:"Cascadia Code",Consolas,monospace;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.clp-error{padding:3px 7px;border:1px solid var(--dsw-alias-state-error-primary,#c62828);border-radius:5px;color:var(--dsw-alias-state-error-primary,#c62828);font-size:11px;display:inline-flex;gap:7px;align-items:center}
.clp-warning{color:var(--dsw-alias-state-warning-primary,#a15c00);font-size:11px}
.clp-btn-sm{border:1px solid currentColor;background:transparent;color:inherit;border-radius:4px;padding:0 6px;font:inherit;font-size:10.5px;cursor:pointer}
.clp-columns{flex:1;min-height:0;display:flex;align-items:stretch;overflow-x:auto;overflow-y:hidden;scrollbar-width:thin;scrollbar-color:var(--dsw-alias-border-secondary,rgba(127,127,127,.55)) transparent;background:var(--dsw-alias-bg-layer-1,#fff)}
.clp-columns::-webkit-scrollbar{height:11px}
.clp-columns::-webkit-scrollbar-track{background:transparent}
.clp-columns::-webkit-scrollbar-thumb{background:var(--dsw-alias-border-secondary,rgba(127,127,127,.45));border-radius:6px;border:2px solid var(--dsw-alias-bg-layer-1,#fff)}
.clp-col-rail{flex:none;display:flex;align-items:center;gap:5px;padding:5px 12px;border-bottom:1px solid var(--dsw-alias-border-secondary,rgba(127,127,127,.25));background:var(--dsw-alias-bg-layer-1,#fff);overflow-x:auto;scrollbar-width:thin}
.clp-col-tab{border:1px solid var(--dsw-alias-border-secondary,rgba(127,127,127,.35));background:transparent;color:var(--dsw-alias-label-secondary,#555);border-radius:999px;padding:1px 9px;font:inherit;font-size:11px;line-height:1.6;cursor:pointer;white-space:nowrap}
.clp-col-tab:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(127,127,127,.12));color:var(--dsw-alias-label-primary,#222)}
.clp-col-tab.clp-col-tab-active{border-color:var(--dsw-alias-state-business-primary,#2563eb);color:var(--dsw-alias-state-business-primary,#2563eb);font-weight:700}
.clp-mini-label{font-size:10px;letter-spacing:.08em;color:var(--dsw-alias-label-tertiary,#777);font-weight:700;white-space:nowrap}
.clp-rail-spacer{flex:1;min-width:8px}.clp-col{display:flex;flex-direction:column;min-height:0;height:100%;min-width:0;border-right:1px solid var(--dsw-alias-border-secondary,rgba(127,127,127,.3));background:var(--dsw-alias-bg-layer-1,#fff)}
.clp-col-main{flex:1 0 520px;min-width:400px}
.clp-col-side{flex:0 0 440px;width:440px;min-width:350px;background:var(--dsw-alias-card-fill,rgba(127,127,127,.025))}
@media (max-width:1000px){.clp-col-main{flex-basis:380px;min-width:320px}.clp-col-side{flex-basis:380px;width:380px;min-width:320px}}
.clp-col-head{flex:none;display:flex;align-items:center;gap:7px;flex-wrap:wrap;min-height:38px;padding:6px 12px;border-bottom:1px solid var(--dsw-alias-border-secondary,rgba(127,127,127,.3));background:var(--dsw-alias-bg-layer-1,#fff)}
.clp-col-index{font-family:"Courier New",ui-monospace,monospace;font-size:10.5px;font-weight:700;color:var(--dsw-alias-label-tertiary,#777);border:1px solid var(--dsw-alias-border-secondary,rgba(127,127,127,.35));border-radius:3px;padding:0 4px;line-height:1.5}
.clp-col-title{font-family:Georgia,"Noto Serif SC","Songti SC",serif;font-size:13px;font-weight:700;letter-spacing:.03em}
.clp-col-sub{font-size:10.5px;color:var(--dsw-alias-label-tertiary,#777);margin-left:auto;white-space:nowrap}
.clp-close-btn{border:1px solid var(--dsw-alias-border-secondary,rgba(127,127,127,.35));background:transparent;color:var(--dsw-alias-label-secondary,#555);border-radius:4px;font:inherit;font-size:11px;line-height:1.5;padding:0 6px;cursor:pointer}
.clp-close-btn:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(127,127,127,.12));color:var(--dsw-alias-label-primary,#222)}
.clp-col-body{flex:1;min-height:0;overflow-y:auto;overflow-x:hidden;padding:10px 12px 26px;scrollbar-gutter:stable}
.clp-empty{border:1px dashed var(--dsw-alias-border-secondary,rgba(127,127,127,.35));border-radius:6px;padding:9px 10px;color:var(--dsw-alias-label-tertiary,#777);font-size:11.5px}
.clp-msg{border:1px solid var(--dsw-alias-border-secondary,rgba(127,127,127,.26));border-left:4px solid var(--dsw-alias-border-secondary,rgba(127,127,127,.45));border-radius:6px;padding:7px 10px 8px;margin:0 0 10px;background:var(--dsw-alias-card-fill,rgba(127,127,127,.035));overflow:hidden}
.clp-msg.clp-msg-system{border-left-color:#64748b}
.clp-msg.clp-msg-developer{border-left-color:#7c3aed}
.clp-msg.clp-msg-user{border-left-color:#2563eb}
.clp-msg.clp-msg-assistant{border-left-color:#15803d}
.clp-msg.clp-msg-tool{border-left-color:#b45309}
.clp-msg-clickable{cursor:pointer;transition:background .12s ease}
.clp-msg-clickable:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(127,127,127,.08))}
.clp-msg.clp-msg-linked{background:rgba(37,99,235,.10);border-color:rgba(37,99,235,.55);box-shadow:0 0 0 1px rgba(37,99,235,.22)}
.clp-msg-head{display:flex;align-items:center;gap:5px;flex-wrap:wrap;padding-bottom:3px}
.clp-role-badge{font-family:"Cascadia Code",Consolas,"Courier New",monospace;font-size:11px;font-weight:700;line-height:1.55;letter-spacing:.02em;padding:0 6px;border-radius:4px;border:1px solid transparent;white-space:nowrap}
.clp-role-badge-system{background:rgba(100,116,139,.18);color:var(--dsw-alias-label-primary,#334155);border-color:rgba(100,116,139,.4)}
.clp-role-badge-developer{background:rgba(124,58,237,.15);color:#7c3aed;border-color:rgba(124,58,237,.35)}
.clp-role-badge-user{background:rgba(37,99,235,.14);color:#2563eb;border-color:rgba(37,99,235,.32)}
.clp-role-badge-assistant{background:rgba(21,128,61,.14);color:#15803d;border-color:rgba(21,128,61,.32)}
.clp-role-badge-tool{background:rgba(180,83,9,.15);color:#b45309;border-color:rgba(180,83,9,.34)}
.clp-subtag{font-family:"Cascadia Code",Consolas,monospace;font-size:10px;color:var(--dsw-alias-label-secondary,#555);border:1px solid var(--dsw-alias-border-secondary,rgba(127,127,127,.35));border-radius:3px;padding:0 4px;line-height:1.55}
.clp-range{font-family:"Cascadia Code",Consolas,monospace;font-size:10px;color:var(--dsw-alias-state-business-primary,#2563eb);border:1px solid var(--dsw-alias-border-secondary,rgba(127,127,127,.35));border-radius:3px;padding:0 5px;line-height:1.55;background:var(--dsw-alias-bg-layer-2,rgba(127,127,127,.06));white-space:nowrap}
.clp-seq{font-family:"Courier New",ui-monospace,monospace;font-size:10.5px;color:var(--dsw-alias-label-tertiary,#777)}
.clp-ctx-tag{font-family:"Courier New",ui-monospace,monospace;font-size:11px;color:var(--dsw-alias-label-tertiary,#777);margin-top:3px;white-space:pre-wrap}
.clp-time{margin-left:auto;font-size:10px;color:var(--dsw-alias-label-tertiary,#777);font-variant-numeric:tabular-nums}
.clp-msg-body{position:relative;padding-top:2px}
.clp-msg-body-collapsed{max-height:220px;overflow:hidden}
.clp-msg-body-collapsed::after{content:"";position:absolute;left:0;right:0;bottom:0;height:46px;background:linear-gradient(to bottom,transparent,var(--dsw-alias-bg-layer-1,#fff));pointer-events:none}
.clp-msg-toggle{display:inline-flex;align-items:center;gap:4px;margin:5px 0 1px;border:1px solid var(--dsw-alias-border-secondary,rgba(127,127,127,.4));background:transparent;color:var(--dsw-alias-state-business-primary,#2563eb);border-radius:5px;padding:1px 8px;font:inherit;font-size:11px;font-weight:700;cursor:pointer;line-height:1.6}
.clp-msg-toggle:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(127,127,127,.12))}
.clp-text{white-space:pre-wrap;overflow-wrap:anywhere;font-size:12.5px;margin:3px 0}
.clp-block-label{font-size:10px;color:var(--dsw-alias-label-tertiary,#777);letter-spacing:.06em;margin:5px 0 1px;font-weight:700}
.clp-text.clp-reasoning{color:var(--dsw-alias-label-secondary,#666);font-size:11.5px;border-left:2px solid var(--dsw-alias-border-secondary,rgba(127,127,127,.35));padding-left:6px;white-space:pre-wrap}
.clp-code{white-space:pre-wrap;overflow-wrap:anywhere;margin:2px 0 4px;padding:5px 6px;border-radius:4px;background:rgba(127,127,127,.08);font-family:"Cascadia Code",Consolas,"Courier New",monospace;font-size:11px;line-height:1.45}
.clp-raw{margin-top:5px;font-size:10.5px;color:var(--dsw-alias-label-tertiary,#777)}
.clp-raw summary{cursor:pointer;user-select:none}
.clp-raw pre{white-space:pre-wrap;overflow-wrap:anywhere;margin:4px 0 0;padding:5px;border-radius:4px;background:rgba(127,127,127,.07);font-family:Consolas,"Courier New",monospace;font-size:10.5px;color:var(--dsw-alias-label-secondary,#555);max-height:260px;overflow:auto}
.clp-clip-cta{display:inline-flex;align-items:center;gap:5px;margin:2px 0 5px;border:1px solid var(--dsw-alias-state-business-primary,#2563eb);background:transparent;color:var(--dsw-alias-state-business-primary,#2563eb);border-radius:999px;padding:1px 9px;font:inherit;font-size:11px;font-weight:700;cursor:pointer;line-height:1.6}
.clp-clip-cta:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(37,99,235,.1))}
.clp-page-card{border:1px solid var(--dsw-alias-label-primary,#444);border-left:4px solid var(--dsw-alias-label-primary,#222);border-radius:6px;padding:8px 10px;margin:0 0 12px;background:var(--dsw-alias-card-fill,rgba(127,127,127,.045))}
.clp-page-head{display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-bottom:4px}
.clp-ref{font-family:"Courier New",ui-monospace,monospace;font-weight:700;font-size:12.5px;border:1.5px solid currentColor;border-radius:3px;padding:0 5px;line-height:1.45;letter-spacing:.03em}
.clp-kind{font-size:10.5px;color:var(--dsw-alias-label-secondary,#555);border:1px solid var(--dsw-alias-border-secondary,rgba(127,127,127,.35));border-radius:999px;padding:0 6px}
.clp-status{font-size:10px;letter-spacing:.05em;border-radius:3px;padding:0 5px;background:var(--dsw-alias-label-primary,#222);color:var(--dsw-alias-bg-layer-1,#fff);font-weight:700}
.clp-status.clp-status-old{background:transparent;color:var(--dsw-alias-label-tertiary,#777);border:1px solid currentColor}
.clp-page-meta{font-size:10.5px;color:var(--dsw-alias-label-tertiary,#777);margin-bottom:5px;display:flex;flex-wrap:wrap;gap:2px 8px}
.clp-page-text{white-space:pre-wrap;overflow-wrap:anywhere;font-size:12.5px;margin:4px 0 7px;font-family:var(--dsh-font-serif,Georgia,"Noto Serif SC","Songti SC",serif)}
.clp-page-section{margin-top:8px;padding-top:6px;border-top:1px dashed var(--dsw-alias-border-secondary,rgba(127,127,127,.4))}
.clp-page-section-title{font-size:10px;letter-spacing:.08em;color:var(--dsw-alias-label-tertiary,#777);font-weight:700;margin:0 0 4px}
.clp-nested-btn{display:flex;align-items:center;gap:6px;flex-wrap:wrap;width:100%;text-align:left;border:1px solid var(--dsw-alias-state-business-primary,#2563eb);background:transparent;color:var(--dsw-alias-label-primary,#222);border-radius:5px;padding:4px 7px;margin:0 0 5px;font:inherit;font-size:11.5px;cursor:pointer}
.clp-nested-btn:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(37,99,235,.1))}
.clp-nested-go{margin-left:auto;color:var(--dsw-alias-state-business-primary,#2563eb);font-weight:700;white-space:nowrap}
.clp-nested-preview{font-size:10.5px;color:var(--dsw-alias-label-tertiary,#777);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:220px}
.clp-old-original{border-left:2px solid var(--dsw-alias-border-secondary,rgba(127,127,127,.4));padding:2px 0 2px 7px;margin:0 0 5px;font-size:11.5px}
.clp-old-original summary{cursor:pointer;color:var(--dsw-alias-label-secondary,#555);line-height:1.55;overflow-wrap:anywhere}
.clp-old-original summary:hover{color:var(--dsw-alias-label-primary,#222)}
.clp-original-body{padding-top:4px}
.clp-original-meta{font-size:10.5px;color:var(--dsw-alias-label-tertiary,#777);display:flex;flex-wrap:wrap;gap:2px 8px;margin-bottom:3px}
.clp-original-cta{margin:3px 0 4px}
.clp-modal{position:absolute;inset:0;z-index:30;display:flex;flex-direction:column;background:var(--dsw-alias-bg-layer-1,#fff);animation:clp-modal-in .12s ease-out}
@keyframes clp-modal-in{from{opacity:.4}to{opacity:1}}
@media (prefers-reduced-motion:reduce){.clp-modal{animation:none}}
.clp-modal-head{flex:none;display:flex;align-items:center;gap:8px;padding:9px 14px;border-bottom:2px solid var(--dsw-alias-label-primary,#222);background:var(--dsw-alias-bg-layer-1,#fff)}
.clp-modal-title{font-family:Georgia,"Noto Serif SC","Songti SC",serif;font-size:15px;font-weight:700}
.clp-modal-sub{font-size:11px;color:var(--dsw-alias-label-tertiary,#777);margin-left:auto}
.clp-modal-body{flex:1;min-height:0;overflow-y:auto;padding:10px 14px 26px}
.clp-tool{border:1px solid var(--dsw-alias-border-secondary,rgba(127,127,127,.26));border-radius:5px;padding:4px 8px;margin-bottom:6px;background:var(--dsw-alias-card-fill,rgba(127,127,127,.03))}
.clp-tool summary{cursor:pointer;font-family:"Cascadia Code",Consolas,monospace;font-size:11.5px;font-weight:700;line-height:1.6;overflow-wrap:anywhere}
.clp-tool-body{padding-top:4px}
.clp-archive-page{display:flex;flex-wrap:wrap;align-items:center;gap:6px;width:100%;border:1px solid var(--dsw-alias-border-secondary,rgba(127,127,127,.3));border-radius:5px;background:transparent;color:inherit;padding:6px 8px;margin-bottom:6px;font:inherit;text-align:left;cursor:pointer}
.clp-archive-page:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(127,127,127,.1))}
.clp-preview{font-size:11px;color:var(--dsw-alias-label-tertiary,#777);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0;flex:1}
.clp-missing-banner{display:flex;flex-wrap:wrap;align-items:center;gap:5px 9px;border:1px solid var(--dsw-alias-state-warning-primary,#a15c00);border-radius:6px;padding:6px 9px;margin-bottom:9px;font-size:11.5px;color:var(--dsw-alias-label-secondary,#555);background:var(--dsw-alias-card-fill,rgba(127,127,127,.04))}
.clp-jump-tail{margin-left:2px}
.clp-diag-grid{display:grid;grid-template-columns:minmax(160px,230px) minmax(0,1fr);gap:4px 12px;font-size:11.5px}
.clp-diag-key{color:var(--dsw-alias-label-tertiary,#777)}
.clp-diag-val{font-family:"Cascadia Code",Consolas,"Courier New",monospace;overflow-wrap:anywhere;white-space:pre-wrap}
`;
function fmtTime(ms) {
  if (!Number.isFinite(ms) || ms <= 0) return "";
  try {
    return new Date(ms).toLocaleTimeString("zh-CN", { hour12: false });
  } catch {
    return "";
  }
}
function shortId(id) {
  if (id.length <= 16) return id || "\u2014";
  return `${id.slice(0, 10)}\u2026${id.slice(-4)}`;
}
function fmtNum(n) {
  if (typeof n !== "number" || !Number.isFinite(n)) return "\u2014";
  try {
    return n.toLocaleString("zh-CN");
  } catch {
    return String(n);
  }
}
function kindLabel(kind) {
  switch (kind) {
    case "rebase":
      return "\u6574\u672C\u91CD\u7F16";
    case "clip":
      return "\u65E5\u5E38\u8865\u9875";
    case "force":
      return "\u5F3A\u5236\u6536\u684C";
    default:
      return "\u526A\u62A5\u9875";
  }
}
function displayText(text) {
  return text.replace(/^<ctx\s+ref\s*=\s*(?:"[^"]+"|[^\s/>]+)\s*\/?>[ \t]*(?:\r?\n)?/u, "").replace(/(?:\r?\n)?<ctx\s+ref\s*=\s*(?:"[^"]+"|[^\s/>]+)\s*\/?>[ \t]*$/u, "").replace(/\n?<ctx\s+ref\s*=\s*(?:"[^"]+"|[^\s/>]+)\s*\/?>/gu, "").replace(/[ \t]+$/gmu, "").trimEnd();
}
function uniqueCtxRefs(refs) {
  if (!refs || refs.length === 0) return [];
  return [...new Set(refs.map((ref) => ref.trim()).filter((ref) => ref !== ""))];
}
function formatRefRangeList(refs) {
  const unique = uniqueCtxRefs(refs);
  if (unique.length === 0) return "";
  const parts = [];
  for (let index = 0; index < unique.length; ) {
    const head = /^(.*?)(\d+)$/u.exec(unique[index]);
    if (head === null || head[1] === "") {
      parts.push(unique[index]);
      index += 1;
      continue;
    }
    const prefix = head[1];
    const runStart = Number(head[2]);
    let end = runStart;
    let cursor = index + 1;
    while (cursor < unique.length) {
      const next = /^(.*?)(\d+)$/u.exec(unique[cursor]);
      if (next === null || next[1] !== prefix || Number(next[2]) !== end + 1) break;
      end = Number(next[2]);
      cursor += 1;
    }
    if (cursor - index >= 2) parts.push(`${prefix}${runStart}-${prefix}${end}`);
    else parts.push(unique[index]);
    index = cursor;
  }
  return `[${parts.join(",")}]`;
}
function previewText(text, max = 96) {
  const clean = displayText(text).replace(/\s+/g, " ").trim();
  if (clean.length <= max) return clean;
  return `${clean.slice(0, max)}\u2026`;
}
function clipNumber(ref) {
  const match = /(\d+)/.exec(ref);
  return match ? Number(match[1]) : Number.MAX_SAFE_INTEGER;
}
function compareClipRefs(left, right) {
  const delta = clipNumber(left) - clipNumber(right);
  if (delta !== 0) return delta;
  return left.localeCompare(right);
}
function extractClipRefs(text) {
  const found = /* @__PURE__ */ new Set();
  for (const match of text.matchAll(/<ctx\s+ref\s*=\s*(?:"([^"]+)"|([^\s/>]+))/gu)) {
    const token = (match[1] ?? match[2] ?? "").trim();
    if (CLIP_REF_RE.test(token)) found.add(token);
  }
  return [...found];
}
function clipRefsForView(view, snap) {
  const found = /* @__PURE__ */ new Set();
  if (view.checkpointRef && snap.pagesByRef.has(view.checkpointRef)) found.add(view.checkpointRef);
  for (const ref of extractClipRefs(view.plainText)) {
    if (snap.pagesByRef.has(ref)) found.add(ref);
  }
  return [...found].sort(compareClipRefs);
}
function nestedPagesOfPage(page, snap) {
  const refs = /* @__PURE__ */ new Set();
  for (const seq of page.shadowedSeqs) {
    const nested = snap.pagesByNodeSeq.get(seq);
    if (nested && nested.ref !== page.ref) refs.add(nested.ref);
    const original = snap.eventsBySeq.get(seq);
    if (original) {
      for (const ref of extractClipRefs(original.plainText)) {
        if (ref !== page.ref && snap.pagesByRef.has(ref)) refs.add(ref);
      }
    }
  }
  for (const ref of extractClipRefs(page.pageText)) {
    if (ref !== page.ref && snap.pagesByRef.has(ref)) refs.add(ref);
  }
  return [...refs].sort(compareClipRefs).map((ref) => snap.pagesByRef.get(ref)).filter((item) => item !== void 0);
}
function originalsOfPage(page, snap) {
  const originals = [];
  for (const seq of page.shadowedSeqs) {
    if (snap.pagesByNodeSeq.has(seq)) continue;
    const view = snap.eventsBySeq.get(seq);
    if (view) originals.push(view);
  }
  return originals.sort((a, b) => a.seq - b.seq);
}
function subtypeLabel(view) {
  if (view.category === "checkpoint") return view.checkpointRef ? `\u526A\u62A5\u9875 \xB7 ${view.checkpointRef}` : "\u5185\u7F6E\u538B\u7F29\uFF08\u65E0\u526A\u62A5\u7F16\u53F7\uFF09";
  if (view.category === "runtime") return view.sourceKind || "runtime-context";
  if (view.category === "skill-catalog") return "skill-catalog";
  if (view.category === "nudge") return view.sourceKind || "plugin";
  if (view.category === "skill") return view.toolName ? `skill \xB7 ${view.toolName}` : "skill";
  if (view.role === "tool") return view.toolName || "";
  if (view.role === "assistant") return view.sourceKind && view.sourceKind !== "model" ? view.sourceKind : "";
  if (view.role === "system") return view.sourceKind || "";
  if (view.role === "developer") return view.sourceKind || "";
  return view.sourceKind && view.sourceKind !== "user" ? view.sourceKind : "";
}
function RawDetails({ raw }) {
  const [open, setOpen] = (0, import_react.useState)(false);
  return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("details", { className: "clp-raw", open, onToggle: (event) => setOpen(event.currentTarget.open), children: [
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("summary", { children: "\u539F\u59CB\u4E8B\u4EF6 JSON" }),
    open ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)("pre", { children: JSON.stringify(raw, null, 2) }) : null
  ] });
}
function BlockList({ blocks, ctxRefs = [] }) {
  let textIndex = 0;
  const refByBlock = blocks.map((block) => block.kind === "text" ? ctxRefs[textIndex++] ?? "" : "");
  const hasTextBlock = blocks.some((block) => block.kind === "text");
  const fallbackRef = !hasTextBlock ? ctxRefs.find((ref) => ref.trim() !== "") ?? "" : "";
  if (blocks.length === 0 && fallbackRef === "") return /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: "clp-empty", children: "\uFF08\u65E0\u6587\u672C\u5185\u5BB9\u5757\uFF09" });
  return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(import_jsx_runtime.Fragment, { children: [
    blocks.map((block, index) => /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: "clp-block", children: block.kind === "text" ? /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(import_jsx_runtime.Fragment, { children: [
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: "clp-text", children: displayText(block.text) }),
      refByBlock[index] ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: "clp-ctx-tag", "data-clp-ctx-tag": refByBlock[index], children: `<ctx ref="${refByBlock[index]}" />` }) : null
    ] }) : /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(import_jsx_runtime.Fragment, { children: [
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: "clp-block-label", children: block.label }),
      block.kind === "reasoning" ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: "clp-text clp-reasoning", children: displayText(block.text) }) : /* @__PURE__ */ (0, import_jsx_runtime.jsx)("pre", { className: "clp-code", children: displayText(block.text) || (block.json !== void 0 ? JSON.stringify(block.json, null, 2) : "") })
    ] }) }, `${block.kind}-${index}`)),
    fallbackRef ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: "clp-block", children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: "clp-ctx-tag", "data-clp-ctx-tag": fallbackRef, children: `<ctx ref="${fallbackRef}" />` }) }) : null
  ] });
}
function ToolCard({ tool }) {
  const [open, setOpen] = (0, import_react.useState)(true);
  return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("details", { className: "clp-tool", open, onToggle: (event) => setOpen(event.currentTarget.open), children: [
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("summary", { children: tool.name }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "clp-tool-body", children: [
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: "clp-block-label", children: "\u5DE5\u5177\u8BF4\u660E" }),
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: "clp-text", children: tool.description || "\uFF08\u65E0\u8BF4\u660E\uFF09" }),
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: "clp-block-label", children: "\u53C2\u6570 Schema" }),
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("pre", { className: "clp-code", children: tool.parametersJson })
    ] })
  ] });
}
function pageRangeLabel(page) {
  const start = page.rangeStartRef?.trim() ?? "";
  const end = page.rangeEndRef?.trim() ?? "";
  const refs = start && end ? start === end ? start : `${start} \u2192 ${end}` : start || end;
  const seqs = page.shadowedRange ? `seq ${page.shadowedRange.start}\u2013${page.shadowedRange.end}` : "";
  if (refs && seqs) return `${refs} \xB7 ${seqs}`;
  return refs || seqs;
}
function PageCard({ page, snap, onOpenNestedPage }) {
  const nested = nestedPagesOfPage(page, snap);
  const originals = originalsOfPage(page, snap);
  const range = pageRangeLabel(page);
  return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("article", { className: "clp-page-card", "data-clip-page-ref": page.ref, children: [
    /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "clp-page-head", children: [
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "clp-ref", children: page.ref }),
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "clp-kind", children: kindLabel(page.kind) }),
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: `clp-status${page.onSurface ? "" : " clp-status-old"}`, children: page.onSurface ? "\u5F53\u524D\u684C\u9762" : "\u65E7\u62A5\u5B58\u6863" })
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "clp-page-meta", children: [
      range ? /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", { className: "clp-range", "data-clp-clip-range": range, children: [
        "\u8303\u56F4 ",
        range
      ] }) : null,
      typeof page.shadowedTokenCount === "number" ? /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", { "data-clp-page-original-tokens": page.shadowedTokenCount, children: [
        "\u539F ",
        fmtNum(page.shadowedTokenCount),
        " tok"
      ] }) : null,
      typeof page.pageTokenCount === "number" ? /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", { "data-clp-page-tokens": page.pageTokenCount, children: [
        "\u526A\u62A5 ",
        fmtNum(page.pageTokenCount),
        " tok"
      ] }) : null,
      typeof page.shadowedTokenCount === "number" && typeof page.pageTokenCount === "number" ? /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", { "data-clp-page-saved-tokens": Math.max(0, page.shadowedTokenCount - page.pageTokenCount), children: [
        "\u51C0\u7701 ",
        fmtNum(Math.max(0, page.shadowedTokenCount - page.pageTokenCount)),
        " tok",
        page.shadowedTokenCount > 0 ? `\uFF08-${(Math.max(0, page.shadowedTokenCount - page.pageTokenCount) / page.shadowedTokenCount * 100).toFixed(1)}%\uFF09` : ""
      ] }) : null,
      page.shadowedSeqs.length > 0 ? /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", { children: [
        "\u526A\u4E0B ",
        page.shadowedSeqs.length,
        " \u9879"
      ] }) : null
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: "clp-page-text", children: displayText(page.pageText) || "\uFF08\u7A7A\u526A\u62A5\u9875\uFF09" }),
    page.summaryText && page.summaryText !== page.pageText ? /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("details", { className: "clp-raw", children: [
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("summary", { children: "compaction \u6458\u8981\u4E8B\u4EF6\u539F\u6587" }),
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("pre", { children: page.summaryText })
    ] }) : null,
    nested.length > 0 || originals.length > 0 ? /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "clp-page-section", children: [
      nested.length > 0 ? /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(import_jsx_runtime.Fragment, { children: [
        /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "clp-page-section-title", children: [
          "\u5176\u4E2D\u7684\u65E7\u526A\u62A5\uFF08",
          nested.length,
          "\uFF09\xB7 \u70B9\u51FB\u65C1\u5F00\u4E0B\u4E00\u5217"
        ] }),
        nested.map((nestedPage) => /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(
          "button",
          {
            type: "button",
            className: "clp-nested-btn",
            "data-clp-open-clip": nestedPage.ref,
            title: `\u6253\u5F00\u65E7\u526A\u62A5 ${nestedPage.ref}`,
            onClick: () => onOpenNestedPage(nestedPage.ref, page.ref),
            children: [
              /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "clp-ref", children: nestedPage.ref }),
              /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "clp-kind", children: kindLabel(nestedPage.kind) }),
              /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "clp-nested-preview", children: previewText(nestedPage.pageText, 38) }),
              /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "clp-nested-go", children: "\u65C1\u5F00\u4E00\u5217 \u2192" })
            ]
          },
          nestedPage.ref
        ))
      ] }) : null,
      originals.length > 0 ? /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(import_jsx_runtime.Fragment, { children: [
        /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "clp-page-section-title", children: [
          "\u526A\u4E0B\u6765\u7684\u65E7\u62A5\u539F\u6587\uFF08",
          originals.length,
          "\uFF09"
        ] }),
        originals.map((original) => /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("details", { className: "clp-old-original", "data-clp-old-seq": original.seq, children: [
          /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("summary", { children: [
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: `clp-role-badge clp-role-badge-${original.role}`, children: original.role }),
            " ",
            original.ctxRefs && original.ctxRefs.length > 0 ? /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(import_jsx_runtime.Fragment, { children: [
              /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "clp-seq", children: formatRefRangeList(original.ctxRefs) }),
              " "
            ] }) : null,
            subtypeLabel(original) ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { children: subtypeLabel(original) }) : null,
            " \xB7 ",
            previewText(original.plainText, 52)
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "clp-original-body", children: [
            /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "clp-original-meta", children: [
              original.ctxRefs && original.ctxRefs.length > 0 ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { children: formatRefRangeList(original.ctxRefs) }) : null,
              /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { children: original.type }),
              original.toolName ? /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", { children: [
                "tool ",
                original.toolName
              ] }) : null,
              original.time ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { children: new Date(original.time).toLocaleString("zh-CN", { hour12: false }) }) : null
            ] }),
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)(BlockList, { blocks: original.blocks, ctxRefs: original.ctxRefs }),
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)(RawDetails, { raw: original.raw })
          ] })
        ] }, original.seq))
      ] }) : null
    ] }) : /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "clp-page-section", children: [
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: "clp-page-section-title", children: "\u526A\u4E0B\u6765\u7684\u65E7\u62A5" }),
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: "clp-empty", children: "\u65E0" })
    ] }),
    page.raw ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)(RawDetails, { raw: page.raw }) : null
  ] });
}
var BAND_LABELS = {
  system: "system",
  raw: "raw",
  checkpoint: "\u68C0\u67E5\u70B9",
  protected: "\u4FDD\u62A4\u533A"
};
var BAND_KINDS = ["system", "raw", "checkpoint", "protected"];
function bandRefText(band) {
  if (band.kind === "checkpoint") {
    const page = band.pageRef ? `\u9875 ${band.pageRef}` : formatRefRangeList(band.refs);
    const range = band.rangeStartRef && band.rangeEndRef ? `${band.rangeStartRef} \u2192 ${band.rangeEndRef}` : band.rangeStartRef ?? band.rangeEndRef ?? "";
    const seqs = band.shadowedRange ? `seq ${band.shadowedRange.start}\u2013${band.shadowedRange.end}` : "";
    return [page, range ? `\u8303\u56F4 ${range}` : "", seqs].filter((part) => part !== "").join(" \xB7 ") || `seq ${band.seq}`;
  }
  if (band.kind === "system") return `system \xB7 seq ${band.seq}`;
  if (band.refs.length > 0) return formatRefRangeList(band.refs);
  return `seq ${band.seq}\uFF08\u65E0 m \u7F16\u53F7\uFF09`;
}
function bandTitle(band) {
  return `${BAND_LABELS[band.kind]} \xB7 ${bandRefText(band)} \xB7 ${band.roleLabel || band.role} \xB7 seq ${band.seq} \xB7 ${fmtNum(band.tokens)} tokens`;
}
function MessageCard({ view, snap, onOpenClips, linked, onHover, onSelect }) {
  const refs = clipRefsForView(view, snap);
  const clickable = refs.length > 0;
  const subtype = subtypeLabel(view);
  const page = snap.pagesByNodeSeq.get(view.seq);
  const range = page ? pageRangeLabel(page) : "";
  const ctxRefs = view.category === "checkpoint" ? [] : uniqueCtxRefs(view.ctxRefs);
  const [expanded, setExpanded] = (0, import_react.useState)(false);
  const [overflowing, setOverflowing] = (0, import_react.useState)(false);
  const bodyRef = (0, import_react.useRef)(null);
  (0, import_react.useLayoutEffect)(() => {
    const element = bodyRef.current;
    if (element === null || expanded) return void 0;
    const check = () => {
      setOverflowing(element.scrollHeight > element.clientHeight + 2);
    };
    check();
    if (typeof ResizeObserver === "undefined") return void 0;
    const observer = new ResizeObserver(check);
    observer.observe(element);
    return () => observer.disconnect();
  }, [expanded, view.seq, view.plainText.length]);
  const handleCardClick = (event) => {
    if (!clickable) return;
    const target = event.target;
    if (target.closest("button,details,summary,a,pre")) return;
    onOpenClips(view);
  };
  return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(
    "article",
    {
      className: `clp-msg clp-msg-${view.role}${clickable ? " clp-msg-clickable" : ""}${linked ? " clp-msg-linked" : ""}`,
      "data-clp-message-seq": view.seq,
      "data-clp-message-linked": linked ? "true" : void 0,
      "data-clp-role": view.role,
      "data-clp-clip-refs": refs.join(","),
      onClick: (event) => {
        onSelect(view.seq);
        handleCardClick(event);
      },
      onMouseEnter: () => onHover(view.seq),
      onMouseLeave: () => onHover(null),
      title: clickable ? "\u70B9\u51FB\u65C1\u5F00\u526A\u62A5\u5217" : void 0,
      children: [
        /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "clp-msg-head", children: [
          /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: `clp-role-badge clp-role-badge-${view.role}`, children: view.role }),
          subtype ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "clp-subtag", children: subtype }) : null,
          range ? /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", { className: "clp-range", "data-clp-clip-range": range, children: [
            "\u8303\u56F4 ",
            range
          ] }) : null,
          view.isError ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "clp-subtag", style: { color: "var(--dsw-alias-state-error-primary,#c62828)", borderColor: "currentColor" }, children: "error" }) : null,
          ctxRefs.length > 0 ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "clp-seq", "data-clp-ctx-refs": ctxRefs.join(","), children: formatRefRangeList(ctxRefs) }) : null,
          /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "clp-time", children: fmtTime(view.time) })
        ] }),
        clickable ? /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(
          "button",
          {
            type: "button",
            className: "clp-clip-cta",
            onClick: (event) => {
              event.stopPropagation();
              onOpenClips(view);
            },
            children: [
              "\u6709\u526A\u62A5 ",
              formatRefRangeList(refs),
              " \xB7 \u70B9\u51FB\u65C1\u5F00\u4E00\u5217 \u2192"
            ]
          }
        ) : null,
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { ref: bodyRef, className: `clp-msg-body${expanded ? "" : " clp-msg-body-collapsed"}`, children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)(BlockList, { blocks: view.blocks, ctxRefs }) }),
        overflowing || expanded ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
          "button",
          {
            type: "button",
            className: "clp-msg-toggle",
            "aria-expanded": expanded,
            onClick: (event) => {
              event.stopPropagation();
              setExpanded((value) => !value);
            },
            children: expanded ? "\u6536\u8D77\u8BE6\u60C5 \u25B2" : `\u5C55\u5F00\u5168\u6587 \u25BC\uFF08${fmtNum(view.plainText.length)} \u5B57\uFF09`
          }
        ) : null,
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)(RawDetails, { raw: view.raw })
      ]
    }
  );
}
function ClipColumnView({ column, displayIndex, snap, onClose, onOpenNestedPage }) {
  const refs = [...column.refs].sort(compareClipRefs);
  const sourceView = column.kind === "message" && column.sourceSeq !== void 0 ? snap.eventsBySeq.get(column.sourceSeq) : void 0;
  const title = column.kind === "page" ? `${refs[0] ?? "\u526A\u62A5"} \xB7 \u65E7\u526A\u62A5` : "\u526A\u62A5\u5C55\u5F00";
  return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("section", { className: "clp-col clp-col-side", "data-clp-col": column.kind, "data-clp-col-refs": refs.join(","), children: [
    /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "clp-col-head", children: [
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "clp-col-index", children: String(displayIndex).padStart(2, "0") }),
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "clp-col-title", children: title }),
      /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", { className: "clp-col-sub", children: [
        refs.length,
        " \u4EFD\u526A\u62A5"
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", { type: "button", className: "clp-close-btn", onClick: onClose, title: "\u5173\u95ED\u6B64\u5217\u53CA\u53F3\u4FA7\u5217", "aria-label": "\u5173\u95ED\u6B64\u5217", children: "\u2715" })
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "clp-col-body", children: [
      sourceView ? sourceView.category === "checkpoint" ? /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "clp-empty", style: { marginBottom: 8 }, children: [
        /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { children: [
          "\u5F53\u524D\u663E\u793A\uFF1A\u526A\u62A5\u9875 ",
          sourceView.checkpointRef ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "clp-ref", children: sourceView.checkpointRef }) : refs.length > 0 ? formatRefRangeList(refs) : "\u2014",
          "\uFF08\u9875\u9762\u66FF\u6362\u8282\u70B9\uFF09"
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { children: "\u9875\u9762\u5185\u65E7\u62A5\u539F\u6587\u4FDD\u7559\u526A\u4E0B\u65F6\u7684\u89C4\u8303 m \u7F16\u53F7\uFF1B\u4E0E\u5F53\u524D\u9875\u9762\u8282\u70B9\u81EA\u8EAB\u7684\u6587\u672C\u5757\u7F16\u53F7\u65E0\u5173\u3002" })
      ] }) : /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "clp-empty", style: { marginBottom: 8 }, children: [
        /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { children: [
          "\u6765\u6E90\uFF1A",
          /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: `clp-role-badge clp-role-badge-${sourceView.role}`, children: sourceView.role }),
          " \u6D88\u606F",
          sourceView.ctxRefs && sourceView.ctxRefs.length > 0 ? /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(import_jsx_runtime.Fragment, { children: [
            "\uFF08\u6587\u672C\u5757 ",
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "clp-seq", children: formatRefRangeList(sourceView.ctxRefs) }),
            "\uFF09"
          ] }) : null
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { children: [
          "\u5F15\u7528\u526A\u62A5\u9875\uFF1A",
          refs.length > 0 ? formatRefRangeList(refs) : "\u2014",
          "\uFF08\u6309\u526A\u62A5\u5E8F\u53F7\u6392\u5217\uFF09"
        ] })
      ] }) : null,
      refs.length === 0 ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: "clp-empty", children: "\u8FD9\u6761\u6D88\u606F\u6CA1\u6709\u53EF\u5C55\u5F00\u7684\u526A\u62A5\u9875\u3002" }) : null,
      refs.map((ref) => {
        const page = snap.pagesByRef.get(ref);
        return page ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)(PageCard, { page, snap, onOpenNestedPage }, ref) : /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "clp-empty", children: [
          "\u627E\u4E0D\u5230\u526A\u62A5\u9875 ",
          ref
        ] }, ref);
      })
    ] })
  ] });
}
function ClipLedgerView({ model }) {
  const snap = (0, import_react.useSyncExternalStore)(model.subscribe, model.getSnapshot, model.getSnapshot);
  const [columns, setColumns] = (0, import_react.useState)([]);
  const [toolsOpen, setToolsOpen] = (0, import_react.useState)(false);
  const [archiveOpen, setArchiveOpen] = (0, import_react.useState)(false);
  const [diagnosticsOpen, setDiagnosticsOpen] = (0, import_react.useState)(false);
  const [bandHover, setBandHover] = (0, import_react.useState)(null);
  const [messageHoverSeq, setMessageHoverSeq] = (0, import_react.useState)(null);
  const [linkedSeq, setLinkedSeq] = (0, import_react.useState)(null);
  const scrollerRef = (0, import_react.useRef)(null);
  const mainBodyRef = (0, import_react.useRef)(null);
  const previousWindowStart = (0, import_react.useRef)(null);
  (0, import_react.useEffect)(() => {
    model.mount();
    return () => model.unmount();
  }, [model]);
  (0, import_react.useEffect)(() => {
    setColumns([]);
    setToolsOpen(false);
    setArchiveOpen(false);
    setDiagnosticsOpen(false);
    setBandHover(null);
    setMessageHoverSeq(null);
    setLinkedSeq(null);
    previousWindowStart.current = null;
  }, [model.sessionId]);
  const lastColumnId = columns[columns.length - 1]?.id;
  (0, import_react.useEffect)(() => {
    if (columns.length === 0) return;
    const scroller = scrollerRef.current;
    if (scroller === null) return;
    const frame = requestAnimationFrame(() => {
      scroller.scrollTo({ left: scroller.scrollWidth, behavior: "smooth" });
    });
    return () => cancelAnimationFrame(frame);
  }, [columns.length, lastColumnId]);
  (0, import_react.useEffect)(() => {
    const currentStart = snap.observability.windowStartSeq;
    const previous = previousWindowStart.current;
    previousWindowStart.current = currentStart;
    if (previous === null || currentStart !== null && currentStart < previous) {
      const frame = requestAnimationFrame(() => {
        const body = mainBodyRef.current;
        if (body !== null) body.scrollTop = 0;
      });
      return () => cancelAnimationFrame(frame);
    }
    return void 0;
  }, [snap.observability.windowStartSeq, model.sessionId]);
  const req = snap.request;
  const modelText = req?.model ? `${req.provider ? `${req.provider} / ` : ""}${req.model}` : "\u7B49\u5F85\u9996\u4E2A\u8BF7\u6C42";
  const surfaceMissing = snap.surfaceMissingSeqs.length;
  const isHostOrder = snap.surfaceOrderSource === "host-projection";
  const catchUpRunning = snap.observability.catchUpStatus === "running";
  const columnCountLabel = isHostOrder ? surfaceMissing === 0 ? `${snap.surfaceTotal} \u6761 \xB7 \u6309\u771F\u5B9E\u987A\u5E8F` : `\u5DF2\u8F7D\u5165 ${snap.surfaceLoaded} / ${snap.surfaceTotal} \u6761 \xB7 \u6309\u771F\u5B9E\u987A\u5E8F` : `${snap.surface.length} \u6761 \xB7 \u5F53\u524D\u7A97\u53E3\u6298\u53E0`;
  let historyLabel;
  if (isHostOrder) {
    if (catchUpRunning || snap.loadingHistory) {
      historyLabel = `\u6B63\u5728\u8865\u9F50\u63A5\u53E3\u4E0A\u4E0B\u6587\u2026 \u5DF2\u8F7D\u5165 ${snap.surfaceLoaded}/${snap.surfaceTotal} \u6761`;
    } else if (surfaceMissing === 0) {
      historyLabel = `\u63A5\u53E3\u4E0A\u4E0B\u6587\u5B8C\u6574 \xB7 ${snap.surfaceTotal} \u6761`;
    } else if (snap.observability.catchUpStatus === "capped") {
      historyLabel = `\u63A5\u53E3\u6D88\u606F ${snap.surfaceLoaded}/${snap.surfaceTotal} \xB7 \u81EA\u52A8\u8865\u9F50\u5DF2\u8FBE ${snap.observability.catchUpLimit} \u9875\u4E0A\u9650`;
    } else {
      historyLabel = `\u63A5\u53E3\u6D88\u606F ${snap.surfaceLoaded}/${snap.surfaceTotal} \xB7 \u7F3A\u66F4\u65E9 ${surfaceMissing} \u6761`;
    }
  } else {
    historyLabel = snap.historyComplete ? `\u5B8C\u6574\u5386\u53F2 \xB7 ${snap.loadedEventCount} \u6761\u4E8B\u4EF6` : snap.loadingHistory ? `\u6B63\u5728\u52A0\u8F7D\u66F4\u65E9\u5386\u53F2\u2026 \u5DF2\u8F7D\u5165 ${snap.loadedEventCount} \u6761` : `\u5F53\u524D\u7A97\u53E3 \xB7 ${snap.loadedEventCount} \u6761\uFF08\u672C\u5730\u6298\u53E0\uFF09`;
  }
  const showLoadOlder = surfaceMissing > 0 || !isHostOrder && !snap.historyComplete;
  const loadOlderLabel = snap.loadingHistory || catchUpRunning ? "\u52A0\u8F7D\u4E2D\u2026" : surfaceMissing > 0 ? "\u52A0\u8F7D\u66F4\u65E9\u63A5\u53E3\u6D88\u606F" : "\u52A0\u8F7D\u66F4\u65E9\u5386\u53F2";
  const obs = snap.observability;
  const diagRows = [
    ["sessionId", snap.sessionId],
    ["surfaceOrderSource", snap.surfaceOrderSource],
    ["surfaceLoaded / surfaceTotal", `${snap.surfaceLoaded} / ${snap.surfaceTotal}`],
    ["surfaceMissing", String(obs.surfaceMissing)],
    ["earliestSurfaceSeq", obs.earliestSurfaceSeq === null ? "\u2014" : String(obs.earliestSurfaceSeq)],
    ["windowStartSeq .. windowEndSeq", `${obs.windowStartSeq === null ? "\u2014" : String(obs.windowStartSeq)} .. ${obs.windowEndSeq === null ? "\u2014" : String(obs.windowEndSeq)}`],
    ["windowEntries / durableEvents", `${obs.windowEntries} / ${obs.durableEvents}`],
    ["messageEvents", String(obs.messageEvents)],
    ["localSurfaceNodes / hostSurfaceNodes", `${obs.localSurfaceNodes} / ${obs.hostSurfaceNodes === null ? "\u2014" : obs.hostSurfaceNodes}`],
    ["windowHasMore", String(obs.windowHasMore)],
    ["historyRevision", String(obs.historyRevision)],
    ["replacements (exact/repaired/unresolved)", `${obs.replacements} (${obs.exactReplacements} / ${obs.repairedReplacements} / ${obs.unresolvedReplacements})`],
    ["catchUpStatus / pages / limit", `${obs.catchUpStatus} / ${obs.catchUpPages} / ${obs.catchUpLimit}`],
    ["lastHistoryAction", obs.lastHistoryAction],
    ["lastHistoryAt", obs.lastHistoryAt === null ? "\u2014" : new Date(obs.lastHistoryAt).toLocaleString("zh-CN", { hour12: false })],
    ["loadingHistory / historyError", `${snap.loadingHistory} / ${snap.historyError ?? "\u2014"}`]
  ];
  const scrollMainToTail = () => {
    const body = mainBodyRef.current;
    if (body !== null) body.scrollTop = body.scrollHeight;
  };
  const selectMessageSeq = (seq) => {
    setLinkedSeq(seq);
    if (seq === null) return;
    const body = mainBodyRef.current;
    if (body === null) return;
    const target = body.querySelector(`[data-clp-message-seq="${seq}"]`);
    if (target === null) return;
    const bodyRect = body.getBoundingClientRect();
    const targetRect = target.getBoundingClientRect();
    const top = body.scrollTop + (targetRect.top - bodyRect.top) - Math.max(0, (body.clientHeight - targetRect.height) / 2);
    body.scrollTo({ top: Math.max(0, top), behavior: "smooth" });
  };
  const focusedSeq = messageHoverSeq ?? bandHover?.seq ?? linkedSeq;
  const focusedBand = focusedSeq === null ? null : snap.surfaceBands.find((band) => band.seq === focusedSeq) ?? null;
  const handleLoadOlder = () => {
    void model.loadOlderOnce();
  };
  const openClipsForView = (view) => {
    const refs = clipRefsForView(view, snap);
    if (refs.length === 0) return;
    setToolsOpen(false);
    setArchiveOpen(false);
    setDiagnosticsOpen(false);
    setColumns([{
      id: `msg-${view.seq}-${Date.now()}`,
      kind: "message",
      refs,
      sourceSeq: view.seq
    }]);
  };
  const openNestedPage = (ref, fromRef) => {
    setColumns((previous) => {
      if (previous.some((column) => column.kind === "page" && column.refs.length === 1 && column.refs[0] === ref)) return previous;
      return [...previous, {
        id: `page-${ref}-${Date.now()}`,
        kind: "page",
        refs: [ref],
        parentRef: fromRef
      }];
    });
  };
  const scrollToColumn = (index) => {
    const scroller = scrollerRef.current;
    if (scroller === null) return;
    const target = scroller.querySelectorAll(".clp-col")[index];
    if (!target) return;
    const delta = target.getBoundingClientRect().left - scroller.getBoundingClientRect().left;
    scroller.scrollBy({ left: delta, behavior: "smooth" });
  };
  const scrollByColumns = (direction) => {
    const scroller = scrollerRef.current;
    if (scroller === null) return;
    scroller.scrollBy({ left: direction * Math.max(240, Math.round(scroller.clientWidth * 0.65)), behavior: "smooth" });
  };
  const closeColumn = (index) => setColumns((previous) => previous.slice(0, index));
  const closeAllColumns = () => setColumns([]);
  const pagesByClipOrder = [...snap.pages].sort((left, right) => compareClipRefs(left.ref, right.ref));
  const bandTotals = { system: 0, raw: 0, checkpoint: 0, protected: 0 };
  for (const band of snap.surfaceBands) bandTotals[band.kind] += band.tokens;
  const bandTotalTokens = snap.surfaceBands.reduce((sum, band) => sum + Math.max(0, band.tokens), 0);
  return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(
    "div",
    {
      className: "clp-root",
      "data-clip-ledger-view": true,
      "data-session-id": snap.sessionId,
      "data-clp-order-source": snap.surfaceOrderSource,
      "data-clp-surface-loaded": snap.surfaceLoaded,
      "data-clp-surface-total": snap.surfaceTotal,
      "data-conversation-composer-overlay": "",
      children: [
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("style", { children: CSS }),
        /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("header", { className: "clp-topbar", children: [
          /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "clp-title-wrap", children: [
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "clp-kicker", children: "CONTEXT CLIP LEDGER" }),
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)("h1", { className: "clp-title", children: "\u526A\u62A5\u4E0A\u4E0B\u6587" }),
            /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", { className: "clp-live", children: [
              /* @__PURE__ */ (0, import_jsx_runtime.jsx)("i", { className: "clp-dot" }),
              snap.running ? "\u5B9E\u65F6 \xB7 \u4F1A\u8BDD\u8FD0\u884C\u4E2D" : "\u5B9E\u65F6"
            ] })
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "clp-topmeta", title: snap.sessionId, children: [
            /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", { children: [
              "\u4F1A\u8BDD ",
              shortId(snap.sessionId)
            ] }),
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { children: modelText }),
            req?.reasoningEffort ? /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", { children: [
              "reasoning ",
              req.reasoningEffort
            ] }) : null,
            req?.contextWindow ? /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", { children: [
              "\u7A97\u53E3 ",
              fmtNum(req.contextWindow)
            ] }) : null,
            req?.latestUsage?.totalTokens !== void 0 ? /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", { children: [
              "\u6700\u8FD1\u7528\u91CF ",
              fmtNum(req.latestUsage.totalTokens),
              " tokens"
            ] }) : null,
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { children: historyLabel })
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "clp-topbar-actions", children: [
            showLoadOlder ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", { type: "button", className: "clp-toolbar-btn", disabled: snap.loadingHistory || catchUpRunning, onClick: handleLoadOlder, children: loadOlderLabel }) : null,
            /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("button", { type: "button", className: "clp-toolbar-btn", onClick: () => {
              setToolsOpen((open) => !open);
              setArchiveOpen(false);
              setDiagnosticsOpen(false);
            }, children: [
              "\u5DE5\u5177\u5B9A\u4E49 ",
              snap.tools.length
            ] }),
            snap.pages.length > 0 ? /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("button", { type: "button", className: "clp-toolbar-btn", onClick: () => {
              setArchiveOpen((open) => !open);
              setToolsOpen(false);
              setDiagnosticsOpen(false);
            }, children: [
              "\u5168\u90E8\u526A\u62A5 ",
              snap.pages.length
            ] }) : null,
            columns.length > 0 ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", { type: "button", className: "clp-toolbar-btn", onClick: closeAllColumns, children: "\u6536\u8D77\u65C1\u5217" }) : null,
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", { type: "button", className: "clp-toolbar-btn", onClick: () => {
              setDiagnosticsOpen((open) => !open);
              setToolsOpen(false);
              setArchiveOpen(false);
            }, children: "\u8BCA\u65AD" })
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "clp-subline", children: [
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { children: "\u63A5\u53E3\u6D88\u606F\u4E25\u683C\u6309\u6A21\u578B\u6536\u5230\u7684\u771F\u5B9E\u987A\u5E8F\u6392\u5217\uFF08system / user / assistant / tool / developer\uFF09\u3002\u70B9\u51FB\u5E26\u300C\u6709\u526A\u62A5\u300D\u6807\u8BB0\u7684\u6D88\u606F\u4F1A\u5728\u53F3\u4FA7\u65C1\u5F00\u526A\u62A5\u5217\uFF1B\u5217\u5185\u627E\u5230\u65E7\u526A\u62A5\u53EF\u7EE7\u7EED\u65C1\u5F00\uFF0C\u6A2A\u5411\u6EDA\u52A8\u67E5\u770B\u3002" }),
            snap.historyError ? /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", { className: "clp-error", children: [
              "\u66F4\u65E9\u5386\u53F2\u8C03\u9605\u5931\u8D25\uFF1A",
              snap.historyError,
              /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", { type: "button", className: "clp-btn-sm", onClick: () => model.retryHistory(), children: "\u91CD\u8BD5" })
            ] }) : null,
            snap.surfaceUncertain && !isHostOrder ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "clp-warning", children: "\u5F53\u524D\u7A97\u53E3\u672A\u5305\u542B\u66F4\u65E9\u7684\u6298\u53E0\u7AEF\u70B9\uFF0C\u672C\u5730\u6298\u53E0\u53EF\u80FD\u4E0D\u5B8C\u6574\uFF1B\u53EF\u70B9\u51FB\u300C\u52A0\u8F7D\u66F4\u65E9\u63A5\u53E3\u6D88\u606F\u300D\u6216\u67E5\u770B\u8BCA\u65AD\u3002" }) : null
          ] })
        ] }),
        snap.surfaceBands.length > 0 ? /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("section", { className: "clp-band-panel", "data-clp-surface-band": true, children: [
          /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "clp-band-head", children: [
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "clp-band-title", children: "\u4F1A\u8BDD\u8868\u9762\u6784\u6210" }),
            BAND_KINDS.map((kind) => /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", { className: `clp-band-legend clp-band-legend-${kind}`, children: [
              /* @__PURE__ */ (0, import_jsx_runtime.jsx)("i", {}),
              BAND_LABELS[kind],
              " ",
              fmtNum(bandTotals[kind]),
              " tok"
            ] }, kind)),
            /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", { className: "clp-band-total", children: [
              "\u5171 ",
              fmtNum(bandTotalTokens),
              " tok \xB7 ",
              snap.surfaceBands.length,
              " \u8282\u70B9"
            ] })
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: "clp-band-track", "data-clp-band-track": true, role: "group", "aria-label": "\u4F1A\u8BDD\u8868\u9762\u6784\u6210\u8272\u6761", children: snap.surfaceBands.map((band) => {
            const active = band.seq === focusedSeq;
            return /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
              "div",
              {
                role: "button",
                tabIndex: 0,
                className: `clp-band-seg clp-band-seg-${band.kind}${active ? " clp-band-seg-active" : ""}`,
                style: { flexGrow: Math.max(1, band.tokens) },
                "data-clp-band-kind": band.kind,
                "data-clp-band-seq": band.seq,
                "data-clp-band-active": active ? "true" : void 0,
                "data-clp-band-ref": band.pageRef ?? band.refs.join(","),
                "data-clp-band-range": band.rangeStartRef && band.rangeEndRef ? `${band.rangeStartRef}\u2192${band.rangeEndRef}` : "",
                "aria-label": bandTitle(band),
                title: bandTitle(band),
                onMouseEnter: () => setBandHover(band),
                onMouseLeave: () => setBandHover((current) => current?.seq === band.seq ? null : current),
                onFocus: () => setBandHover(band),
                onBlur: () => setBandHover((current) => current?.seq === band.seq ? null : current),
                onClick: () => selectMessageSeq(band.seq),
                onKeyDown: (event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    selectMessageSeq(band.seq);
                  }
                }
              },
              band.seq
            );
          }) }),
          /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: "clp-band-readout", "data-clp-band-readout": true, children: focusedBand ? bandTitle(focusedBand) : "\u60AC\u6D6E\u6216\u70B9\u51FB\u8272\u5757\u5B9A\u4F4D\u5BF9\u5E94\u6D88\u606F\uFF1B\u60AC\u6D6E\u6D88\u606F\u4E5F\u4F1A\u9AD8\u4EAE\u5BF9\u5E94\u8272\u5757\u3002\u5BBD\u5EA6\u6309 heuristic token \u5360\u6BD4\u3002" })
        ] }) : null,
        columns.length > 0 ? /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "clp-col-rail", "data-clp-col-rail": true, children: [
          /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "clp-mini-label", children: "\u526A\u62A5\u5217" }),
          /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", { type: "button", className: "clp-col-tab clp-col-tab-active", onClick: () => scrollToColumn(0), children: "01 \u63A5\u53E3\u6D88\u606F" }),
          columns.map((column, index) => /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(
            "button",
            {
              type: "button",
              className: "clp-col-tab",
              onClick: () => scrollToColumn(index + 1),
              title: "\u6EDA\u52A8\u5230\u8FD9\u4E00\u5217",
              children: [
                String(index + 2).padStart(2, "0"),
                " ",
                column.kind === "page" ? `${column.refs[0] ?? "\u526A\u62A5"} \xB7 \u65E7\u526A\u62A5` : "\u526A\u62A5\u5C55\u5F00"
              ]
            },
            `rail-${column.id}`
          )),
          /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "clp-rail-spacer" }),
          /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", { type: "button", className: "clp-toolbar-btn", onClick: () => scrollByColumns(-1), title: "\u6A2A\u5411\u5411\u5DE6\u6EDA\u52A8", "aria-label": "\u6A2A\u5411\u5411\u5DE6\u6EDA\u52A8", children: "\u2190" }),
          /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", { type: "button", className: "clp-toolbar-btn", onClick: () => scrollByColumns(1), title: "\u6A2A\u5411\u5411\u53F3\u6EDA\u52A8", "aria-label": "\u6A2A\u5411\u5411\u53F3\u6EDA\u52A8", children: "\u2192" })
        ] }) : null,
        /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "clp-columns", ref: scrollerRef, "data-clp-columns": true, children: [
          /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("section", { className: "clp-col clp-col-main", "data-clp-col": "messages", children: [
            /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "clp-col-head", children: [
              /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "clp-col-index", children: "01" }),
              /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "clp-col-title", children: "\u63A5\u53E3\u6D88\u606F" }),
              /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "clp-col-sub", children: columnCountLabel }),
              /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", { type: "button", className: "clp-toolbar-btn clp-jump-tail", onClick: scrollMainToTail, title: "\u8DF3\u5230\u6700\u65B0\u4E00\u6761\u63A5\u53E3\u6D88\u606F", children: "\u76F4\u8FBE\u5C3E\u90E8 \u2193" })
            ] }),
            /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { ref: mainBodyRef, className: "clp-col-body", "data-clp-main-body": true, children: [
              surfaceMissing > 0 ? /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "clp-missing-banner", "data-clp-missing-banner": true, children: [
                /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", { children: [
                  "\u5F53\u524D\u7A97\u53E3\u5DF2\u8F7D\u5165 ",
                  snap.surfaceLoaded,
                  "/",
                  snap.surfaceTotal,
                  " \u6761\u63A5\u53E3\u6D88\u606F\uFF1B\u6700\u65E9\u4E00\u6761\u4ECD\u5728\u66F4\u65E9\u5386\u53F2\u4E2D\u3002"
                ] }),
                catchUpRunning || snap.loadingHistory ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { children: "\u6B63\u5728\u52A0\u8F7D\u66F4\u65E9\u5386\u53F2\u2026" }) : null,
                snap.observability.catchUpStatus === "capped" ? /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", { children: [
                  "\u81EA\u52A8\u8865\u9F50\u5DF2\u8FBE ",
                  snap.observability.catchUpLimit,
                  " \u9875\u4E0A\u9650\uFF0C\u53EF\u7EE7\u7EED\u624B\u52A8\u52A0\u8F7D\u3002"
                ] }) : null,
                /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", { type: "button", className: "clp-btn-sm", disabled: snap.loadingHistory || catchUpRunning, onClick: handleLoadOlder, children: "\u52A0\u8F7D\u66F4\u65E9\u5386\u53F2" })
              ] }) : null,
              snap.surface.length === 0 ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: "clp-empty", children: "\u7B49\u5F85\u5F53\u524D\u4F1A\u8BDD\u7684\u9996\u4E2A\u63A5\u53E3\u6D88\u606F\u2026" }) : null,
              snap.surface.map((view) => /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
                MessageCard,
                {
                  view,
                  snap,
                  linked: focusedSeq === view.seq,
                  onOpenClips: openClipsForView,
                  onHover: setMessageHoverSeq,
                  onSelect: setLinkedSeq
                },
                view.seq
              ))
            ] })
          ] }),
          columns.map((column, index) => /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
            ClipColumnView,
            {
              column,
              displayIndex: index + 2,
              snap,
              onClose: () => closeColumn(index),
              onOpenNestedPage: openNestedPage
            },
            column.id
          ))
        ] }),
        toolsOpen ? /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "clp-modal", role: "dialog", "aria-label": "\u5DE5\u5177\u5B9A\u4E49", children: [
          /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "clp-modal-head", children: [
            /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", { className: "clp-modal-title", children: [
              "\u5DE5\u5177\u5B9A\u4E49 \xB7 ",
              snap.tools.length
            ] }),
            /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", { className: "clp-modal-sub", children: [
              modelText,
              req?.contextWindow ? ` \xB7 \u7A97\u53E3 ${fmtNum(req.contextWindow)}` : ""
            ] }),
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", { type: "button", className: "clp-close-btn", onClick: () => setToolsOpen(false), "aria-label": "\u5173\u95ED\u5DE5\u5177\u5B9A\u4E49", children: "\u5173\u95ED \u2715" })
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "clp-modal-body", children: [
            snap.tools.length === 0 ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: "clp-empty", children: "\u5C1A\u672A\u8BB0\u5F55\u5230 request/header \u5DE5\u5177\u5B9A\u4E49\u3002" }) : null,
            snap.tools.map((tool) => /* @__PURE__ */ (0, import_jsx_runtime.jsx)(ToolCard, { tool }, tool.name))
          ] })
        ] }) : null,
        archiveOpen ? /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "clp-modal", role: "dialog", "aria-label": "\u5168\u90E8\u526A\u62A5\u9875", children: [
          /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "clp-modal-head", children: [
            /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", { className: "clp-modal-title", children: [
              "\u5168\u90E8\u526A\u62A5\u9875 \xB7 ",
              snap.pages.length
            ] }),
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "clp-modal-sub", children: "\u6309\u526A\u62A5\u5E8F\u53F7\u6392\u5217 \xB7 \u70B9\u51FB\u4E00\u9875\u65C1\u5F00\u526A\u62A5\u5217" }),
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", { type: "button", className: "clp-close-btn", onClick: () => setArchiveOpen(false), "aria-label": "\u5173\u95ED\u526A\u62A5\u7D22\u5F15", children: "\u5173\u95ED \u2715" })
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "clp-modal-body", children: [
            pagesByClipOrder.length === 0 ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: "clp-empty", children: "\u5F53\u524D\u4F1A\u8BDD\u8FD8\u6CA1\u6709\u526A\u62A5\u9875\u3002" }) : null,
            pagesByClipOrder.map((page) => /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(
              "button",
              {
                type: "button",
                className: "clp-archive-page",
                onClick: () => {
                  setArchiveOpen(false);
                  setToolsOpen(false);
                  setDiagnosticsOpen(false);
                  setColumns([{ id: `page-${page.ref}-${Date.now()}`, kind: "page", refs: [page.ref] }]);
                },
                children: [
                  /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "clp-ref", children: page.ref }),
                  /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "clp-kind", children: kindLabel(page.kind) }),
                  /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: `clp-status${page.onSurface ? "" : " clp-status-old"}`, children: page.onSurface ? "\u5F53\u524D\u684C\u9762" : "\u65E7\u62A5" }),
                  /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", { children: [
                    "\u526A\u4E0B ",
                    page.shadowedSeqs.length,
                    " \u9879"
                  ] }),
                  /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "clp-preview", children: previewText(page.pageText, 72) })
                ]
              },
              `${page.ref}-${page.nodeSeq}`
            ))
          ] })
        ] }) : null,
        diagnosticsOpen ? /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "clp-modal", role: "dialog", "aria-label": "\u526A\u62A5\u4E0A\u4E0B\u6587\u8BCA\u65AD", children: [
          /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "clp-modal-head", children: [
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "clp-modal-title", children: "\u8BCA\u65AD \xB7 \u526A\u62A5\u4E0A\u4E0B\u6587" }),
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "clp-modal-sub", children: "\u53EA\u8BFB\u53EF\u89C2\u6D4B\u6570\u636E" }),
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", { type: "button", className: "clp-close-btn", onClick: () => setDiagnosticsOpen(false), "aria-label": "\u5173\u95ED\u8BCA\u65AD", children: "\u5173\u95ED \u2715" })
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "clp-modal-body", children: [
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: "clp-diag-grid", "data-clp-diagnostics": true, children: diagRows.map(([key, value]) => /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(React.Fragment, { children: [
              /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "clp-diag-key", children: key }),
              /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "clp-diag-val", children: value })
            ] }, key)) }),
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: "clp-empty", style: { marginTop: 10 }, children: "\u63A5\u53E3\u6D88\u606F\u987A\u5E8F\u4F18\u5148\u6765\u81EA Host \u6295\u5F71 clipLedgerSurface\uFF1B\u6295\u5F71\u672A\u5230\u8FBE\u65F6\u9000\u56DE\u672C\u5730\u7A97\u53E3\u6298\u53E0\u3002replace \u4FEE\u590D\u6570\u8868\u793A\u7A97\u53E3\u8D77\u70B9\u7F3A\u5931\u7684\u7AEF\u70B9\u5DF2\u6309 compaction shadowedSeqs / sourceEventSeqs \u4FEE\u590D\u3002" })
          ] })
        ] }) : null
      ]
    }
  );
}

// src/client/model.ts
var MESSAGE_TYPES = /* @__PURE__ */ new Set(["system/message", "developer/message", "user/message", "assistant/message", "tool/result"]);
function isMessageEvent(event) {
  return MESSAGE_TYPES.has(event.type);
}
var CTX_REF_GLOBAL = /<ctx\s+ref\s*=\s*(?:"([^"]+)"|([^\s/>]+))\s*\/?>/gu;
function ctxRefsOfContent(content) {
  if (!Array.isArray(content)) return [];
  const refs = [];
  let hasAny = false;
  for (const block of content) {
    if (!block || typeof block !== "object" || block.type !== "text") continue;
    const text = block.text;
    if (typeof text !== "string") {
      refs.push("");
      continue;
    }
    let found = "";
    for (const match of text.matchAll(CTX_REF_GLOBAL)) {
      const ref = String(match[1] ?? match[2] ?? "").trim();
      if (ref !== "") {
        found = ref;
        break;
      }
    }
    if (found !== "") hasAny = true;
    refs.push(found);
  }
  return hasAny ? refs : [];
}
function stringify(value) {
  if (value === void 0) return "";
  if (typeof value === "string") return value;
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}
function textOfContent(content) {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  const parts = [];
  for (const block of content) {
    if (!block || typeof block !== "object") continue;
    const b = block;
    if (b.type === "text" || b.type === "reasoning") {
      if (typeof b.text === "string") parts.push(b.text);
    } else if (b.type === "tool-call") {
      parts.push(`[\u5DE5\u5177\u8C03\u7528 ${String(b.name ?? b.id ?? "")}] ${stringify(b.arguments ?? b.input ?? {})}`);
    } else if (b.type === "tool-addition" || b.type === "tool-removal") {
      parts.push(`${b.type === "tool-addition" ? "[\u5DE5\u5177\u65B0\u589E]" : "[\u5DE5\u5177\u79FB\u9664]"} ${String(b.toolName ?? "")}`);
    } else {
      const value = stringify(b);
      if (value !== "") parts.push(value);
    }
  }
  return parts.join("\n\n");
}
function blockViews(content) {
  const list = typeof content === "string" ? [{ type: "text", text: content }] : Array.isArray(content) ? content : [];
  const blocks = [];
  for (const raw of list) {
    if (!raw || typeof raw !== "object") {
      blocks.push({ kind: "text", label: "\u6B63\u6587", text: String(raw ?? "") });
      continue;
    }
    const b = raw;
    if (b.type === "text") blocks.push({ kind: "text", label: "\u6B63\u6587", text: String(b.text ?? "") });
    else if (b.type === "reasoning") blocks.push({ kind: "reasoning", label: "\u601D\u8003\u8FC7\u7A0B", text: String(b.text ?? "") });
    else if (b.type === "tool-call") blocks.push({ kind: "tool-call", label: `\u5DE5\u5177\u8C03\u7528 \xB7 ${String(b.name ?? b.id ?? "")}`, name: b.name, id: b.id, json: b.arguments ?? b.input ?? b, text: stringify(b.arguments ?? b.input ?? {}) });
    else if (b.type === "tool-addition" || b.type === "tool-removal") blocks.push({ kind: b.type, label: b.type === "tool-addition" ? "\u5DE5\u5177\u65B0\u589E" : "\u5DE5\u5177\u79FB\u9664", name: b.toolName, text: String(b.toolName ?? "") });
    else blocks.push({ kind: String(b.type ?? "unknown"), label: `\u5185\u5BB9\u5757 \xB7 ${String(b.type ?? "unknown")}`, json: b, text: stringify(b) });
  }
  return blocks;
}
function roleOf(event) {
  switch (event.type) {
    case "system/message":
      return "system";
    case "developer/message":
      return "developer";
    case "user/message":
      return "user";
    case "assistant/message":
      return "assistant";
    case "tool/result":
      return "tool";
    default:
      return event.type;
  }
}
function roleLabelOf(role, category) {
  if (category === "checkpoint") return "\u526A\u62A5\u9875";
  if (category === "skill-catalog") return "\u6280\u80FD\u76EE\u5F55";
  if (category === "runtime") return "\u8FD0\u884C\u65F6\u6CE8\u5165";
  if (category === "nudge") return "\u526A\u62A5\u7248\u9762\u63D0\u793A";
  if (category === "skill") return "\u6280\u80FD\u539F\u6587";
  if (category === "system") return "\u7CFB\u7EDF\u63D0\u793A\u8BCD";
  if (category === "developer") return "\u5F00\u53D1\u8005\u6D88\u606F";
  if (category === "user") return "\u7528\u6237";
  if (category === "assistant") return "\u52A9\u624B";
  if (category === "tool") return "\u5DE5\u5177\u7ED3\u679C";
  return role;
}
function classifyRef(ref) {
  if (/^R\d+(?:-\d+)?$/u.test(ref)) return "rebase";
  if (ref.startsWith("fc")) return "force";
  if (ref !== "") return "clip";
  return "unknown";
}
function parseCheckpointRef(text) {
  const match = /<ctx\s+ref\s*=\s*(?:"([^"]+)"|([^\s/>]+))/u.exec(text);
  const ref = (match?.[1] ?? match?.[2] ?? "").trim();
  return ref === "" ? null : ref;
}
var CHECKPOINT_RANGE_REF = "[A-Za-z]+\\d+(?:-\\d+)?";
function parseCheckpointRangeRefs(text) {
  const both = [
    new RegExp(`\u672C\u9875\u66FF\u6389\\s+(${CHECKPOINT_RANGE_REF})\u2013(${CHECKPOINT_RANGE_REF})\\s+\u7684\u65E7\u62A5\u7EB8`, "u"),
    new RegExp(`(?:^|\\n)\\s*-?\\s*(${CHECKPOINT_RANGE_REF})\u2013(${CHECKPOINT_RANGE_REF})\\s+\u65E7\u62A5`, "u"),
    new RegExp(`(?:^|\\n)\\s*-\\s*(${CHECKPOINT_RANGE_REF})\u2013(${CHECKPOINT_RANGE_REF})\uFF08(?:\u672C\u9875\u65E7\u62A5|\u65E7\u62A5)`, "u")
  ];
  for (const pattern of both) {
    const match = pattern.exec(text);
    if (match) return { startRef: match[1].trim(), endRef: match[2].trim() };
  }
  const single = [
    new RegExp(`\u672C\u9875\u66FF\u6389\\s+(${CHECKPOINT_RANGE_REF})\\s+\u7684\u65E7\u62A5\u7EB8`, "u"),
    new RegExp(`(?:^|\\n)\\s*-?\\s*(${CHECKPOINT_RANGE_REF})\\s+\u65E7\u62A5`, "u")
  ];
  for (const pattern of single) {
    const match = pattern.exec(text);
    if (match) return { startRef: match[1].trim(), endRef: match[1].trim() };
  }
  return {};
}
function messageContentOf(event) {
  const data = event.data ?? {};
  if (event.type === "user/message") return data.content;
  return data.message?.content;
}
function buildToolNames(events) {
  const names = /* @__PURE__ */ new Map();
  for (const event of events) {
    if (event.type === "tool/call") {
      const id = event.data?.callId ?? event.data?.id;
      const name = event.data?.name ?? event.data?.tool;
      if (typeof id === "string" && typeof name === "string") names.set(id, name);
    }
    if (event.type === "assistant/message") {
      for (const block of event.data?.message?.content ?? []) {
        if (block?.type === "tool-call" && typeof block.id === "string" && typeof block.name === "string") names.set(block.id, block.name);
      }
    }
  }
  return names;
}
function categoryOf(event, plainText, toolNames) {
  if (event.type === "system/message") return "system";
  if (event.type === "developer/message") return "developer";
  if (event.type === "assistant/message") return "assistant";
  if (event.type === "user/message") {
    const source = event.data?.source ?? {};
    const kind = typeof source.kind === "string" ? source.kind : "";
    if (kind === "compact-checkpoint" || parseCheckpointRef(plainText) !== null) return "checkpoint";
    if (kind === "skill-catalog") return "skill-catalog";
    if (kind === "runtime-context" || plainText.includes("<system-reminder")) return "runtime";
    if (kind === "plugin:context-clip-ledger" || kind.startsWith("plugin:")) return "nudge";
    return "user";
  }
  if (event.type === "tool/result") {
    const callId = event.data?.message?.toolCallId;
    const toolName = typeof callId === "string" ? toolNames.get(callId) : void 0;
    const sourceKind = String(event.data?.message?.source?.kind ?? "");
    if (toolName === "skill" || sourceKind.includes("skill") || /<skill_content|skill_content/u.test(plainText)) return "skill";
    return "tool";
  }
  return "other";
}
function producesWireMessage(event) {
  if (event.type === "user/message") return true;
  if (event.type === "tool/result") return event.data?.message != null;
  if (event.type === "system/message" || event.type === "developer/message" || event.type === "assistant/message") {
    return Array.isArray(event.data?.message?.content) && event.data.message.content.length > 0;
  }
  return false;
}
function buildEventView(event, toolNames, category) {
  const content = messageContentOf(event);
  const blocks = blockViews(content);
  const plainText = textOfContent(content);
  const data = event.data ?? {};
  const source = event.type === "user/message" ? data.source : data.message?.source;
  const sourceKind = typeof source?.kind === "string" ? source.kind : "";
  const toolCallId = event.type === "tool/result" ? data.message?.toolCallId : void 0;
  const toolName = typeof toolCallId === "string" ? toolNames.get(toolCallId) : void 0;
  const explicitRole = event.type === "user/message" ? data.role : data.message?.role;
  const role = typeof explicitRole === "string" ? explicitRole : roleOf(event);
  return {
    seq: event.seq,
    type: event.type,
    time: typeof event.time === "number" ? event.time : 0,
    role,
    roleLabel: roleLabelOf(role, category),
    sourceKind,
    source,
    toolName,
    toolCallId,
    isError: event.type === "tool/result" ? data.message?.isError === true : void 0,
    blocks,
    plainText,
    raw: event,
    onSurface: false,
    category
  };
}
function buildSystemNode(event) {
  const data = event.data ?? {};
  const message = data.message ?? {};
  const content = Array.isArray(message.content) ? message.content : [];
  const source = message.source ?? {};
  const hasSectionMetadata = Array.isArray(source.sections);
  const sectionRecords = [];
  const attributed = /* @__PURE__ */ new Set();
  if (hasSectionMetadata) {
    for (const section of source.sections) {
      const noticeIndex = Array.isArray(section.noticeIndex) ? section.noticeIndex : [];
      for (const index of noticeIndex) if (typeof index === "number") attributed.add(index);
      const notices2 = noticeIndex.map((index) => content[index]?.type === "text" ? String(content[index].text ?? "").trim() : "").filter(Boolean);
      if (section.state === "retired") {
        sectionRecords.push({ name: String(section.name ?? ""), state: "retired", notices: notices2 });
        continue;
      }
      if (typeof section.contentIndex === "number") attributed.add(section.contentIndex);
      const text2 = section.contentIndex !== void 0 && content[section.contentIndex]?.type === "text" ? String(content[section.contentIndex].text ?? "").trim() : "";
      sectionRecords.push({ name: String(section.name ?? ""), state: "active", order: typeof section.order === "number" ? section.order : 0, text: text2, notices: notices2 });
    }
  }
  const notices = content.map((block, index) => attributed.has(index) ? "" : block?.type === "text" ? String(block.text ?? "").trim() : "").filter(Boolean);
  const text = content.filter((block) => block?.type === "text").map((block) => String(block.text ?? "")).join("\n\n").trim();
  return {
    seq: event.seq,
    time: typeof event.time === "number" ? event.time : 0,
    turn: typeof data.turn === "number" ? data.turn : void 0,
    step: typeof data.step === "number" ? data.step : void 0,
    text,
    reset: source.reset === true,
    complete: source.complete === true,
    sections: sectionRecords,
    notices,
    hasSectionMetadata,
    raw: event
  };
}
function buildSurface(events) {
  const nodes = [];
  const replacements = [];
  const eventBySeq = new Map(events.map((event) => [event.seq, event]));
  const summaryByCompactionId = /* @__PURE__ */ new Map();
  for (const event of events) {
    if (event.type === "compaction/summary" && typeof event.data?.compactionId === "string") {
      summaryByCompactionId.set(event.data.compactionId, event);
    }
  }
  for (const event of events) {
    if (!isMessageEvent(event)) continue;
    const op = event.surfaceOp;
    if (op && typeof op === "object" && op.op === "replace") {
      const startIndex = nodes.indexOf(op.startSeq);
      const endIndex = nodes.indexOf(op.endSeq);
      const compactionId = typeof event.data?.source?.compactionId === "string" ? event.data.source.compactionId : "";
      const summary = compactionId !== "" ? summaryByCompactionId.get(compactionId) : void 0;
      const declared = Array.isArray(summary?.data?.shadowedSeqs) ? summary.data.shadowedSeqs.filter((n) => typeof n === "number") : void 0;
      if (startIndex >= 0 && endIndex >= startIndex) {
        const shadowed = nodes.splice(startIndex, endIndex - startIndex + 1, event.seq);
        replacements.push({ seq: event.seq, startSeq: op.startSeq, endSeq: op.endSeq, shadowedSeqs: shadowed, declaredShadowedSeqs: declared, mode: "exact", event });
        continue;
      }
      const shadowSet = new Set(declared ?? []);
      if (shadowSet.size === 0 && Array.isArray(event.sourceEventSeqs)) {
        for (const sourceSeq of event.sourceEventSeqs) {
          if (typeof sourceSeq !== "number") continue;
          const source = eventBySeq.get(sourceSeq);
          if (source && isMessageEvent(source)) shadowSet.add(sourceSeq);
        }
      }
      if (typeof op.startSeq === "number") {
        const source = eventBySeq.get(op.startSeq);
        if (source && isMessageEvent(source)) shadowSet.add(op.startSeq);
      }
      if (typeof op.endSeq === "number") {
        const source = eventBySeq.get(op.endSeq);
        if (source && isMessageEvent(source)) shadowSet.add(op.endSeq);
      }
      let insertAt = -1;
      const kept = [];
      const removedLoaded = [];
      for (let index = 0; index < nodes.length; index += 1) {
        const seq = nodes[index];
        if (shadowSet.has(seq)) {
          if (insertAt < 0) insertAt = index;
          removedLoaded.push(seq);
        } else {
          kept.push(seq);
        }
      }
      if (insertAt < 0) {
        if (event.type === "system/message") {
          insertAt = 0;
        } else {
          insertAt = kept.length;
          for (let index = 0; index < kept.length; index += 1) {
            if (kept[index] > op.endSeq) {
              insertAt = index;
              break;
            }
          }
        }
      }
      kept.splice(Math.min(Math.max(0, insertAt), kept.length), 0, event.seq);
      nodes.length = 0;
      nodes.push(...kept);
      const mode = shadowSet.size > 0 || event.type === "system/message" ? "shadow-repaired" : "unresolved";
      replacements.push({ seq: event.seq, startSeq: op.startSeq, endSeq: op.endSeq, shadowedSeqs: removedLoaded, declaredShadowedSeqs: declared, mode, event });
    } else if (!nodes.includes(event.seq)) {
      nodes.push(event.seq);
    }
  }
  return { nodes, replacements, uncertain: replacements.some((item) => item.mode === "unresolved") };
}
var DEFAULT_PROTECTED_ROUNDS = 3;
var ESTIMATE_CHARS_PER_TOKEN = 4;
var ESTIMATE_BLOCK_OVERHEAD = 4;
var ESTIMATE_ROLE_OVERHEAD = 4;
function estimateBlockTokens(block) {
  if (block === null || typeof block !== "object" || Array.isArray(block)) return 0;
  const record = block;
  const type = typeof record.type === "string" ? record.type : "";
  if (type === "text" || type === "reasoning") {
    const text = typeof record.text === "string" ? record.text : "";
    return Math.ceil(text.length / ESTIMATE_CHARS_PER_TOKEN) + ESTIMATE_BLOCK_OVERHEAD;
  }
  if (type === "tool-call") {
    const name = typeof record.name === "string" ? record.name : "";
    const args = typeof record.arguments === "string" ? record.arguments : JSON.stringify(record.arguments ?? "");
    return Math.ceil(name.length / ESTIMATE_CHARS_PER_TOKEN) + Math.ceil(String(args).length / ESTIMATE_CHARS_PER_TOKEN) + ESTIMATE_BLOCK_OVERHEAD;
  }
  try {
    return ESTIMATE_BLOCK_OVERHEAD + Math.ceil(JSON.stringify(block).length / ESTIMATE_CHARS_PER_TOKEN);
  } catch {
    return ESTIMATE_BLOCK_OVERHEAD;
  }
}
function estimateEventTokens(event) {
  if (event.type === "system/message") {
    const content2 = event.data?.message?.content;
    if (!Array.isArray(content2)) return 0;
    let characters = 0;
    for (const block of content2) {
      if (block === null || typeof block !== "object") continue;
      const record = block;
      const text = record.type === "text" && typeof record.text === "string" ? record.text.trim() : JSON.stringify(block);
      if (text.length === 0) continue;
      if (characters > 0) characters += 2;
      characters += text.length;
    }
    return characters === 0 ? 0 : Math.ceil(characters / ESTIMATE_CHARS_PER_TOKEN) + ESTIMATE_ROLE_OVERHEAD;
  }
  const content = messageContentOf(event);
  if (typeof content === "string") {
    return content.length === 0 ? 0 : Math.ceil(content.length / ESTIMATE_CHARS_PER_TOKEN) + ESTIMATE_ROLE_OVERHEAD;
  }
  if (!Array.isArray(content) || content.length === 0) return 0;
  let tokens = ESTIMATE_ROLE_OVERHEAD;
  for (const block of content) tokens += estimateBlockTokens(block);
  return tokens;
}
function isProtectedRoundStart(view) {
  return view.role === "user" && view.category !== "checkpoint" && view.category !== "nudge" && view.sourceKind !== "runtime-context";
}
function protectedStartIndexOf(views, protectedRounds) {
  if (protectedRounds <= 0) return views.length;
  let seen = 0;
  for (let index = views.length - 1; index >= 0; index -= 1) {
    if (!isProtectedRoundStart(views[index])) continue;
    seen += 1;
    if (seen >= protectedRounds) return index;
  }
  return views[0]?.role === "system" ? Math.min(1, views.length) : 0;
}
function uniqueBandRefs(refs) {
  if (!refs || refs.length === 0) return [];
  return [...new Set(refs.map((ref) => ref.trim()).filter((ref) => ref !== ""))];
}
function buildSurfaceBands(surfaceViews, pagesByNodeSeq, protectedRounds) {
  const protectedStart = protectedStartIndexOf(surfaceViews, protectedRounds);
  return surfaceViews.map((view, index) => {
    const page = pagesByNodeSeq.get(view.seq);
    const kind = view.role === "system" || view.category === "system" ? "system" : view.category === "checkpoint" ? "checkpoint" : index >= protectedStart ? "protected" : "raw";
    return {
      seq: view.seq,
      kind,
      tokens: estimateEventTokens(view.raw),
      role: view.role,
      roleLabel: view.roleLabel,
      category: view.category,
      sourceKind: view.sourceKind,
      refs: uniqueBandRefs(view.ctxRefs),
      ...page === void 0 ? {} : {
        pageRef: page.ref,
        pageKind: page.kind,
        ...page.rangeStartRef === void 0 ? {} : { rangeStartRef: page.rangeStartRef },
        ...page.rangeEndRef === void 0 ? {} : { rangeEndRef: page.rangeEndRef },
        ...page.shadowedRange === void 0 ? {} : { shadowedRange: page.shadowedRange }
      }
    };
  });
}
function buildSnapshot(binding, history, hostProjection) {
  const window = binding.eventSource.getSnapshot() ?? {};
  const sessionSnap = binding.session.getSnapshot() ?? {};
  const entries = Array.isArray(window.entries) ? window.entries : [];
  const events = entries.filter((entry) => entry && entry.type === "event" && entry.event && typeof entry.event.seq === "number").map((entry) => entry.event).sort((a, b) => a.seq - b.seq);
  const eventBySeq = new Map(events.map((event) => [event.seq, event]));
  const toolNames = buildToolNames(events);
  const eventViews = /* @__PURE__ */ new Map();
  const viewList = [];
  for (const event of events) {
    if (!isMessageEvent(event)) continue;
    const plain = textOfContent(messageContentOf(event));
    const category = categoryOf(event, plain, toolNames);
    const view = buildEventView(event, toolNames, category);
    const hostRefs = hostProjection?.ctxRefs?.[String(event.seq)];
    const rawRefs = event.type === "assistant/message" ? [] : ctxRefsOfContent(messageContentOf(event));
    view.ctxRefs = Array.isArray(hostRefs) && hostRefs.some((ref) => typeof ref === "string" && ref.trim() !== "") ? hostRefs.map((ref) => String(ref).trim()) : rawRefs;
    if (view.ctxRefs.length === 0) delete view.ctxRefs;
    eventViews.set(event.seq, view);
    viewList.push(view);
  }
  const surfaceFold = buildSurface(events);
  const hostNodes = hostProjection?.nodes;
  const hasHostOrder = Array.isArray(hostNodes);
  const hostOrder = hasHostOrder ? hostNodes.filter((seq) => typeof seq === "number" && Number.isSafeInteger(seq)) : [];
  const wireHostOrder = hasHostOrder ? hostOrder.filter((seq) => {
    const view = eventViews.get(seq);
    return view === void 0 || producesWireMessage(view.raw);
  }) : void 0;
  const surfaceOrderSeqs = wireHostOrder ?? [...surfaceFold.nodes].filter((seq) => {
    const view = eventViews.get(seq);
    return view === void 0 || producesWireMessage(view.raw);
  });
  const surfaceOrderSet = new Set(surfaceOrderSeqs);
  for (const view of viewList) view.onSurface = surfaceOrderSet.has(view.seq);
  const summaries = events.filter((event) => event.type === "compaction/summary").map((event) => ({
    seq: event.seq,
    id: typeof event.data?.compactionId === "string" ? event.data.compactionId : "",
    text: textOfContent(event.data?.summary ?? event.data?.rawOutput ?? ""),
    shadowedSeqs: Array.isArray(event.data?.shadowedSeqs) ? event.data.shadowedSeqs.filter((n) => typeof n === "number") : [],
    range: event.data?.shadowedRange && typeof event.data.shadowedRange.start === "number" && typeof event.data.shadowedRange.end === "number" ? { start: event.data.shadowedRange.start, end: event.data.shadowedRange.end } : void 0,
    tokens: typeof event.data?.shadowedTokenCount === "number" ? event.data.shadowedTokenCount : void 0,
    provider: typeof event.data?.provider === "string" ? event.data.provider : void 0,
    model: typeof event.data?.model === "string" ? event.data.model : void 0
  }));
  const pages = [];
  const pagesByNodeSeq = /* @__PURE__ */ new Map();
  for (const op of surfaceFold.replacements) {
    const view = eventViews.get(op.seq);
    if (!view || view.category !== "checkpoint") continue;
    const ref = parseCheckpointRef(view.plainText);
    if (ref === null) continue;
    const kind = classifyRef(ref);
    const compactionId = typeof op.event.data?.source?.compactionId === "string" ? op.event.data.source.compactionId : "";
    let summary = compactionId !== "" ? summaries.find((item) => item.id === compactionId) : void 0;
    if (!summary) {
      summary = summaries.find((item) => item.seq < op.seq && item.shadowedSeqs.length > 0 && item.shadowedSeqs.length === op.shadowedSeqs.length && item.shadowedSeqs.every((seq) => op.shadowedSeqs.includes(seq)));
    }
    if (!summary) summary = [...summaries].reverse().find((item) => item.seq < op.seq);
    const shadowedSeqs = summary && summary.shadowedSeqs.length > 0 ? [...summary.shadowedSeqs] : op.shadowedSeqs.length > 0 ? [...op.shadowedSeqs] : Array.isArray(op.event.sourceEventSeqs) ? [...op.event.sourceEventSeqs] : [];
    const range = summary?.range ?? (shadowedSeqs.length > 0 ? { start: Math.min(...shadowedSeqs), end: Math.max(...shadowedSeqs) } : void 0);
    const page = {
      ref,
      kind,
      nodeSeq: view.seq,
      summarySeq: summary?.seq,
      provider: summary?.provider,
      model: summary?.model,
      shadowedSeqs,
      shadowedRange: range,
      shadowedTokenCount: summary?.tokens,
      pageTokenCount: estimateEventTokens(view.raw),
      pageText: view.plainText || summary?.text || "",
      summaryText: summary?.text,
      onSurface: surfaceOrderSet.has(view.seq),
      raw: op.event
    };
    view.checkpointRef = ref;
    view.checkpointKind = kind;
    view.shadowedSeqs = shadowedSeqs;
    const parsedRange = parseCheckpointRangeRefs(page.pageText || page.summaryText || "");
    if (parsedRange.startRef !== void 0) page.rangeStartRef = parsedRange.startRef;
    if (parsedRange.endRef !== void 0) page.rangeEndRef = parsedRange.endRef;
    pages.push(page);
    pagesByNodeSeq.set(view.seq, page);
  }
  pages.sort((a, b) => a.nodeSeq - b.nodeSeq);
  for (let index = 0; index < pages.length; index += 1) {
    const page = pages[index];
    if (page.rangeStartRef === void 0) {
      const previous = pages.slice(0, index).reverse().find((candidate) => candidate.nodeSeq < page.nodeSeq && !page.shadowedSeqs.includes(candidate.nodeSeq));
      if (previous !== void 0) page.rangeStartRef = previous.ref;
    }
    if (page.rangeStartRef === void 0) {
      for (const seq of page.shadowedSeqs) {
        const ref = eventViews.get(seq)?.ctxRefs?.[0]?.trim();
        if (ref) {
          page.rangeStartRef = ref;
          break;
        }
      }
    }
    if (page.rangeEndRef === void 0) {
      for (const seq of [...page.shadowedSeqs].reverse()) {
        const ref = eventViews.get(seq)?.ctxRefs?.[0]?.trim();
        if (ref) {
          page.rangeEndRef = ref;
          break;
        }
      }
    }
    if (page.rangeEndRef === void 0) page.rangeEndRef = page.rangeStartRef;
  }
  const pagesByRef = /* @__PURE__ */ new Map();
  for (const page of pages) if (!pagesByRef.has(page.ref)) pagesByRef.set(page.ref, page);
  const shadowedBy = /* @__PURE__ */ new Map();
  for (const page of pages) {
    for (const seq of page.shadowedSeqs) if (!shadowedBy.has(seq)) shadowedBy.set(seq, page.ref);
  }
  const systemNodes = [];
  const effective = /* @__PURE__ */ new Map();
  const rawPrompts = [];
  const systemNotices = [];
  for (const seq of surfaceOrderSeqs) {
    const event = eventBySeq.get(seq);
    if (!event || event.type !== "system/message") continue;
    const node = buildSystemNode(event);
    systemNodes.push(node);
    if (node.hasSectionMetadata) {
      if (node.reset) {
        effective.clear();
        rawPrompts.length = 0;
      }
      for (const section of node.sections) {
        if (section.state === "retired") effective.delete(section.name);
        else effective.set(section.name, { name: section.name, order: section.order ?? 0, text: section.text ?? "" });
      }
    } else if (node.text !== "") {
      rawPrompts.push({ seq: node.seq, text: node.text });
    }
    for (const notice of node.notices) if (notice !== "") systemNotices.push({ seq: node.seq, text: notice });
    for (const section of node.sections) for (const notice of section.notices) if (notice !== "") systemNotices.push({ seq: node.seq, text: notice });
  }
  const sections = [...effective.values()].sort((a, b) => a.order - b.order || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  const surfaceViews = [];
  for (const seq of surfaceOrderSeqs) {
    const view = eventViews.get(seq);
    if (view && producesWireMessage(view.raw)) surfaceViews.push(view);
  }
  const protectedRounds = hostProjection?.protectedRounds !== void 0 && Number.isFinite(hostProjection.protectedRounds) ? Math.max(0, Math.floor(hostProjection.protectedRounds)) : DEFAULT_PROTECTED_ROUNDS;
  const surfaceBands = buildSurfaceBands(surfaceViews, pagesByNodeSeq, protectedRounds);
  const surfaceMissingSeqs = wireHostOrder ? wireHostOrder.filter((seq) => !eventViews.has(seq)) : [];
  const surfaceTotal = wireHostOrder ? wireHostOrder.length : surfaceViews.length;
  const exactReplacements = surfaceFold.replacements.filter((item) => item.mode === "exact").length;
  const repairedReplacements = surfaceFold.replacements.filter((item) => item.mode === "shadow-repaired").length;
  const unresolvedReplacements = surfaceFold.replacements.filter((item) => item.mode === "unresolved").length;
  const windowHasMore = window.hasMore === true || sessionSnap.hasMore === true;
  const observability = {
    windowStartSeq: events.length > 0 ? events[0].seq : null,
    windowEndSeq: events.length > 0 ? events[events.length - 1].seq : null,
    windowEntries: entries.length,
    durableEvents: events.length,
    messageEvents: viewList.length,
    localSurfaceNodes: surfaceFold.nodes.length,
    hostSurfaceNodes: hasHostOrder ? hostOrder.length : null,
    surfaceOrderSource: hasHostOrder ? "host-projection" : "local-fold",
    surfaceLoaded: surfaceViews.length,
    surfaceTotal,
    surfaceMissing: surfaceMissingSeqs.length,
    earliestSurfaceSeq: surfaceOrderSeqs.length > 0 ? surfaceOrderSeqs[0] : null,
    windowHasMore,
    historyRevision: typeof window.revision === "number" ? window.revision : 0,
    replacements: surfaceFold.replacements.length,
    exactReplacements,
    repairedReplacements,
    unresolvedReplacements,
    catchUpStatus: history.catchUpStatus,
    catchUpPages: history.catchUpPages,
    catchUpLimit: history.catchUpLimit,
    lastHistoryAction: history.lastHistoryAction,
    lastHistoryAt: history.lastHistoryAt
  };
  const runtimeInjected = surfaceViews.filter((view) => view.category === "runtime" || view.category === "nudge");
  const skillCatalogs = [];
  const loadedSkills = [];
  for (const view of eventViews.values()) {
    if (view.category === "skill-catalog") {
      const sourceEntries = Array.isArray(view.source?.entries) ? view.source.entries : [];
      skillCatalogs.push({
        seq: view.seq,
        time: view.time,
        entries: sourceEntries.map((entry) => ({ name: String(entry?.name ?? ""), description: String(entry?.description ?? "") })),
        text: view.plainText,
        onSurface: view.onSurface,
        raw: view.raw
      });
    }
    if (view.category === "skill") loadedSkills.push(view);
  }
  skillCatalogs.sort((a, b) => a.seq - b.seq);
  loadedSkills.sort((a, b) => a.seq - b.seq);
  let lastHeader;
  let lastContext;
  let latestUsage;
  for (const event of events) {
    if (event.type === "request/header") lastHeader = event;
    if (event.type === "request/context") lastContext = event;
    const usage = event.data?.usage ?? event.data?.message?.usage;
    if (usage && typeof usage === "object") {
      const next = {};
      if (typeof usage.inputTokens === "number") next.inputTokens = usage.inputTokens;
      if (typeof usage.outputTokens === "number") next.outputTokens = usage.outputTokens;
      if (typeof usage.totalTokens === "number") next.totalTokens = usage.totalTokens;
      if (Object.keys(next).length > 0) latestUsage = next;
    }
  }
  const header = lastHeader?.data?.header ?? {};
  const config = header.config ?? {};
  const rawTools = Array.isArray(header.tools) ? header.tools : [];
  const tools = rawTools.map((tool) => ({
    name: String(tool?.name ?? ""),
    description: String(tool?.description ?? ""),
    parametersJson: stringify(tool?.parameters ?? {}),
    raw: tool
  }));
  const request = lastHeader || lastContext ? {
    provider: typeof config.provider === "string" ? config.provider : typeof lastContext?.data?.provider === "string" ? lastContext.data.provider : void 0,
    model: typeof config.model === "string" ? config.model : typeof lastContext?.data?.model === "string" ? lastContext.data.model : void 0,
    reasoningEffort: typeof config.reasoningEffort === "string" ? config.reasoningEffort : void 0,
    maxTokens: typeof config.maxTokens === "number" ? config.maxTokens : void 0,
    contextWindow: typeof lastContext?.data?.contextWindow === "number" ? lastContext.data.contextWindow : void 0,
    toolCount: tools.length,
    latestUsage
  } : null;
  const archivedEvents = viewList.filter((view) => !view.onSurface && producesWireMessage(view.raw)).sort((a, b) => b.seq - a.seq);
  const archiveGroups = [...pages].reverse().map((page) => ({
    ref: page.ref,
    nodeSeq: page.nodeSeq,
    kind: page.kind,
    onSurface: page.onSurface,
    items: page.shadowedSeqs.map((seq) => ({
      seq,
      ref: pagesByNodeSeq.get(seq)?.ref,
      view: eventViews.get(seq)
    }))
  }));
  return {
    sessionId: String(binding.sessionId ?? ""),
    loadedEventCount: events.length,
    latestSeq: events.length > 0 ? events[events.length - 1].seq : null,
    revision: typeof window.revision === "number" ? window.revision : 0,
    running: sessionSnap.running === true,
    historyComplete: !windowHasMore,
    loadingHistory: history.loading || sessionSnap.loadingOlder === true || sessionSnap.historyLoadStatus === "loading" || sessionSnap.historyLoadStatus === "pendingConsumption",
    historyError: history.error,
    surfaceUncertain: surfaceFold.uncertain,
    surfaceTotal,
    surfaceLoaded: surfaceViews.length,
    surfaceMissingSeqs,
    surfaceOrderSource: hasHostOrder ? "host-projection" : "local-fold",
    observability,
    request,
    system: { sections, rawPrompts, notices: systemNotices, nodes: systemNodes },
    runtimeInjected,
    skills: { catalogs: skillCatalogs, loaded: loadedSkills },
    tools,
    surface: surfaceViews,
    surfaceBands,
    protectedRounds,
    pages,
    archivedEvents,
    archiveGroups,
    eventsBySeq: eventViews,
    pagesByRef,
    pagesByNodeSeq,
    shadowedBy
  };
}
var SnapshotStore = class {
  constructor(initial) {
    __publicField(this, "value");
    __publicField(this, "listeners", /* @__PURE__ */ new Set());
    __publicField(this, "getSnapshot", () => this.value);
    __publicField(this, "subscribe", (listener) => {
      this.listeners.add(listener);
      return () => {
        this.listeners.delete(listener);
      };
    });
    this.value = initial;
  }
  set(next) {
    this.value = next;
    for (const listener of [...this.listeners]) listener();
  }
};
var SURFACE_PROJECTION_KEY = "clipLedgerSurface";
var AUTO_CATCHUP_PAGE_LIMIT = 6;
var ClipContextModel = class {
  constructor(binding) {
    __publicField(this, "sessionId");
    __publicField(this, "binding");
    __publicField(this, "store");
    __publicField(this, "mounted", false);
    __publicField(this, "unsubscribeEvent");
    __publicField(this, "unsubscribeSession");
    __publicField(this, "surfaceNodesFace");
    __publicField(this, "unsubscribeProjection");
    __publicField(this, "loading", false);
    __publicField(this, "history");
    __publicField(this, "autoCatchUpStarted", false);
    __publicField(this, "catchUpRunning", false);
    __publicField(this, "catchUpGeneration", 0);
    __publicField(this, "getSnapshot", () => this.store.getSnapshot());
    __publicField(this, "subscribe", (listener) => this.store.subscribe(listener));
    this.binding = binding;
    this.sessionId = String(binding.sessionId ?? "");
    try {
      this.surfaceNodesFace = binding.session.projections?.faceOf?.(SURFACE_PROJECTION_KEY);
    } catch {
      this.surfaceNodesFace = void 0;
    }
    this.history = {
      loading: false,
      error: null,
      catchUpStatus: "idle",
      catchUpPages: 0,
      catchUpLimit: AUTO_CATCHUP_PAGE_LIMIT,
      lastHistoryAction: "init",
      lastHistoryAt: null
    };
    this.store = new SnapshotStore(buildSnapshot(binding, this.history, this.readHostProjection()));
  }
  /** Subscribe to this Session only. No raw history paging happens until projection-guided catch-up or a manual click. */
  mount() {
    if (this.mounted) return;
    this.mounted = true;
    this.catchUpGeneration += 1;
    this.autoCatchUpStarted = false;
    this.catchUpRunning = false;
    this.history = {
      ...this.history,
      catchUpStatus: "idle",
      catchUpPages: 0,
      catchUpLimit: AUTO_CATCHUP_PAGE_LIMIT
    };
    const onChange = () => this.refresh();
    this.unsubscribeEvent = this.binding.eventSource.subscribe(onChange);
    this.unsubscribeSession = this.binding.session.subscribe(onChange);
    if (this.surfaceNodesFace !== void 0) {
      try {
        this.unsubscribeProjection = this.surfaceNodesFace.subscribe(onChange);
      } catch {
        this.unsubscribeProjection = void 0;
      }
    }
    this.refresh();
  }
  unmount() {
    if (!this.mounted) return;
    this.mounted = false;
    this.catchUpGeneration += 1;
    this.catchUpRunning = false;
    this.unsubscribeEvent?.();
    this.unsubscribeEvent = void 0;
    this.unsubscribeSession?.();
    this.unsubscribeSession = void 0;
    this.unsubscribeProjection?.();
    this.unsubscribeProjection = void 0;
  }
  /** Load exactly one older history page for this Session, only on explicit user request. */
  async loadOlderOnce() {
    return this.loadOlderOnceInternal("manual");
  }
  retryHistory() {
    void this.loadOlderOnce();
  }
  readHostProjection() {
    try {
      const value = this.surfaceNodesFace?.getSnapshot();
      if (Array.isArray(value)) {
        const nodes = value.filter((item) => typeof item === "number" && Number.isSafeInteger(item));
        return nodes.length === value.length ? { nodes, ctxRefs: {} } : void 0;
      }
      if (value !== null && typeof value === "object" && Array.isArray(value.nodes)) {
        const rawNodes = value.nodes;
        const nodes = rawNodes.filter((item) => typeof item === "number" && Number.isSafeInteger(item));
        if (nodes.length !== rawNodes.length) return void 0;
        const ctxRefs = {};
        const rawRefs = value.ctxRefs;
        if (rawRefs !== null && typeof rawRefs === "object" && !Array.isArray(rawRefs)) {
          for (const [key, list] of Object.entries(rawRefs)) {
            if (!Array.isArray(list)) continue;
            const clean = list.filter((ref) => typeof ref === "string").map((ref) => ref.trim());
            if (clean.some((ref) => ref !== "")) ctxRefs[key] = clean;
          }
        }
        const rawProtectedRounds = value.protectedRounds;
        const protectedRounds = typeof rawProtectedRounds === "number" && Number.isFinite(rawProtectedRounds) && rawProtectedRounds >= 0 ? Math.floor(rawProtectedRounds) : void 0;
        return { nodes, ctxRefs, ...protectedRounds === void 0 ? {} : { protectedRounds } };
      }
    } catch {
      return void 0;
    }
    return void 0;
  }
  publish() {
    if (!this.mounted) return;
    this.store.set(buildSnapshot(this.binding, this.history, this.readHostProjection()));
  }
  refresh() {
    if (!this.mounted) return;
    this.publish();
    this.maybeStartCatchUp();
  }
  async loadOlderOnceInternal(action) {
    if (!this.mounted || this.loading) return false;
    const sessionSnap = this.binding.session.getSnapshot() ?? {};
    const windowSnap = this.binding.eventSource.getSnapshot() ?? {};
    if (sessionSnap.hasMore !== true && windowSnap.hasMore !== true) {
      this.history = { ...this.history, error: null, lastHistoryAction: action, lastHistoryAt: Date.now() };
      this.refresh();
      return false;
    }
    if (sessionSnap.loadingOlder === true || sessionSnap.historyLoadStatus === "loading" || sessionSnap.historyLoadStatus === "pendingConsumption") {
      return false;
    }
    this.loading = true;
    this.history = {
      ...this.history,
      loading: true,
      error: null,
      lastHistoryAction: action,
      lastHistoryAt: Date.now()
    };
    this.refresh();
    const revisionBefore = windowSnap.revision;
    const countBefore = Array.isArray(windowSnap.entries) ? windowSnap.entries.length : 0;
    try {
      await this.binding.session.loadOlder();
    } catch (error) {
      this.loading = false;
      this.history = {
        ...this.history,
        loading: false,
        error: error instanceof Error ? error.message : String(error)
      };
      this.refresh();
      return false;
    }
    this.loading = false;
    const windowAfter = this.binding.eventSource.getSnapshot() ?? {};
    const countAfter = Array.isArray(windowAfter.entries) ? windowAfter.entries.length : 0;
    const progressed = windowAfter.revision !== revisionBefore || countAfter !== countBefore;
    const afterSession = this.binding.session.getSnapshot() ?? {};
    this.history = {
      ...this.history,
      loading: false,
      error: afterSession.historyLoadStatus === "error" ? "\u52A0\u8F7D\u66F4\u65E9\u5386\u53F2\u5931\u8D25\uFF0C\u8BF7\u91CD\u8BD5" : null
    };
    this.refresh();
    return progressed;
  }
  maybeStartCatchUp() {
    if (!this.mounted || this.autoCatchUpStarted) return;
    const snapshot = this.store.getSnapshot();
    if (snapshot.surfaceOrderSource !== "host-projection") return;
    if (snapshot.surfaceTotal === 0 || snapshot.observability.durableEvents === 0) return;
    const openState = this.binding.session.getSnapshot()?.openState;
    if (openState !== void 0 && openState !== "open") return;
    this.autoCatchUpStarted = true;
    if (snapshot.surfaceMissingSeqs.length === 0) {
      this.history = { ...this.history, catchUpStatus: "complete", catchUpPages: 0 };
      this.publish();
      return;
    }
    if (!snapshot.observability.windowHasMore) {
      this.history = { ...this.history, catchUpStatus: "complete", catchUpPages: 0 };
      this.publish();
      return;
    }
    void this.runCatchUp(this.catchUpGeneration);
  }
  async runCatchUp(generation) {
    if (this.catchUpRunning) return;
    this.catchUpRunning = true;
    this.history = { ...this.history, catchUpStatus: "running", catchUpPages: 0 };
    this.publish();
    try {
      for (let page = 0; page < AUTO_CATCHUP_PAGE_LIMIT; page += 1) {
        if (!this.mounted || generation !== this.catchUpGeneration) return;
        const current = this.store.getSnapshot();
        if (current.surfaceMissingSeqs.length === 0 || !current.observability.windowHasMore) break;
        const progressed = await this.loadOlderOnceInternal("auto-catchup-surface");
        if (!this.mounted || generation !== this.catchUpGeneration) return;
        if (progressed) this.history = { ...this.history, catchUpPages: this.history.catchUpPages + 1 };
        const after = this.store.getSnapshot();
        if (after.surfaceMissingSeqs.length === 0) break;
        if (!progressed) break;
      }
    } finally {
      if (generation === this.catchUpGeneration && this.mounted) {
        this.catchUpRunning = false;
        const final = this.store.getSnapshot();
        let status;
        if (final.surfaceMissingSeqs.length === 0) status = "complete";
        else if (this.history.catchUpPages >= AUTO_CATCHUP_PAGE_LIMIT && final.observability.windowHasMore) status = "capped";
        else status = "idle";
        this.history = { ...this.history, catchUpStatus: status };
        this.publish();
      }
    }
  }
};

// src/client/index.tsx
var inject = ["slots", "sessions"];
function apply(ctx) {
  const models = /* @__PURE__ */ new WeakMap();
  const modelFor = (sessionId) => {
    const binding = ctx.sessions.binding(sessionId);
    if (binding === void 0) throw new Error(`clip-ledger-viewer: unknown Session ${sessionId}`);
    let model = models.get(binding);
    if (model === void 0) {
      model = new ClipContextModel(binding);
      models.set(binding, model);
    }
    return model;
  };
  ctx.effect(() => ctx.slots.inject("conversation.view", () => ctx.slots.register({
    name: "conversation.view",
    id: "clip-ledger",
    order: 20,
    label: () => "\u526A\u62A5\u4E0A\u4E0B\u6587",
    inject: (sessionId) => ({ model: modelFor(sessionId) })
  }, ClipLedgerView)), "clip-ledger-viewer: conversation view tab");
}

return module.exports}})
