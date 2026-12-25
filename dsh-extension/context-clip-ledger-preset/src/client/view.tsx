/** Main conversation view: real API message order plus recursively expandable clipping columns. */
import * as React from 'react';
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { BlockView, CheckpointView, ClipContextSnapshot, ClipContextModel, EventView, PageKind, SurfaceBandKind, SurfaceBandView } from './model.ts';

const CLIP_REF_RE = /^(?:R\d+(?:-\d+)?|c\d+|fc\d+)$/i;

const CSS = `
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

function fmtTime(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '';
  try { return new Date(ms).toLocaleTimeString('zh-CN', { hour12: false }); } catch { return ''; }
}
function shortId(id: string): string {
  if (id.length <= 16) return id || '—';
  return `${id.slice(0, 10)}…${id.slice(-4)}`;
}
function fmtNum(n: number | undefined): string {
  if (typeof n !== 'number' || !Number.isFinite(n)) return '—';
  try { return n.toLocaleString('zh-CN'); } catch { return String(n); }
}
function kindLabel(kind: PageKind): string {
  switch (kind) {
    case 'rebase': return '整本重编';
    case 'clip': return '日常补页';
    case 'force': return '强制收桌';
    default: return '剪报页';
  }
}
function displayText(text: string): string {
  return text
    .replace(/^<ctx\s+ref\s*=\s*(?:"[^"]+"|[^\s/>]+)\s*\/?>[ \t]*(?:\r?\n)?/u, '')
    .replace(/(?:\r?\n)?<ctx\s+ref\s*=\s*(?:"[^"]+"|[^\s/>]+)\s*\/?>[ \t]*$/u, '')
    .replace(/\n?<ctx\s+ref\s*=\s*(?:"[^"]+"|[^\s/>]+)\s*\/?>/gu, '')
    .replace(/[ \t]+$/gmu, '')
    .trimEnd();
}
function uniqueCtxRefs(refs: readonly string[] | undefined): string[] {
  if (!refs || refs.length === 0) return [];
  return [...new Set(refs.map((ref) => ref.trim()).filter((ref) => ref !== ''))];
}

/** 引用列表数组形式：[m1-m2,m5,m7-m9]；连续段折叠为范围。 */
function formatRefRangeList(refs: readonly string[] | undefined): string {
  const unique = uniqueCtxRefs(refs);
  if (unique.length === 0) return '';
  const parts: string[] = [];
  for (let index = 0; index < unique.length;) {
    const head = /^(.*?)(\d+)$/u.exec(unique[index]!);
    if (head === null || head[1] === '') {
      parts.push(unique[index]!);
      index += 1;
      continue;
    }
    const prefix = head[1];
    const runStart = Number(head[2]);
    let end = runStart;
    let cursor = index + 1;
    while (cursor < unique.length) {
      const next = /^(.*?)(\d+)$/u.exec(unique[cursor]!);
      if (next === null || next[1] !== prefix || Number(next[2]) !== end + 1) break;
      end = Number(next[2]);
      cursor += 1;
    }
    if (cursor - index >= 2) parts.push(`${prefix}${runStart}-${prefix}${end}`);
    else parts.push(unique[index]!);
    index = cursor;
  }
  return `[${parts.join(',')}]`;
}
function previewText(text: string, max = 96): string {
  const clean = displayText(text).replace(/\s+/g, ' ').trim();
  if (clean.length <= max) return clean;
  return `${clean.slice(0, max)}…`;
}
function clipNumber(ref: string): number {
  const match = /(\d+)/.exec(ref);
  return match ? Number(match[1]) : Number.MAX_SAFE_INTEGER;
}
function compareClipRefs(left: string, right: string): number {
  const delta = clipNumber(left) - clipNumber(right);
  if (delta !== 0) return delta;
  return left.localeCompare(right);
}
function extractClipRefs(text: string): string[] {
  const found = new Set<string>();
  for (const match of text.matchAll(/<ctx\s+ref\s*=\s*(?:"([^"]+)"|([^\s/>]+))/gu)) {
    const token = (match[1] ?? match[2] ?? '').trim();
    if (CLIP_REF_RE.test(token)) found.add(token);
  }
  return [...found];
}
function clipRefsForView(view: EventView, snap: ClipContextSnapshot): string[] {
  const found = new Set<string>();
  if (view.checkpointRef && snap.pagesByRef.has(view.checkpointRef)) found.add(view.checkpointRef);
  for (const ref of extractClipRefs(view.plainText)) {
    if (snap.pagesByRef.has(ref)) found.add(ref);
  }
  return [...found].sort(compareClipRefs);
}
function nestedPagesOfPage(page: CheckpointView, snap: ClipContextSnapshot): CheckpointView[] {
  const refs = new Set<string>();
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
  return [...refs]
    .sort(compareClipRefs)
    .map((ref) => snap.pagesByRef.get(ref))
    .filter((item): item is CheckpointView => item !== undefined);
}
function originalsOfPage(page: CheckpointView, snap: ClipContextSnapshot): EventView[] {
  const originals: EventView[] = [];
  for (const seq of page.shadowedSeqs) {
    if (snap.pagesByNodeSeq.has(seq)) continue;
    const view = snap.eventsBySeq.get(seq);
    if (view) originals.push(view);
  }
  return originals.sort((a, b) => a.seq - b.seq);
}
function subtypeLabel(view: EventView): string {
  if (view.category === 'checkpoint') return view.checkpointRef ? `剪报页 · ${view.checkpointRef}` : '内置压缩（无剪报编号）';
  if (view.category === 'runtime') return view.sourceKind || 'runtime-context';
  if (view.category === 'skill-catalog') return 'skill-catalog';
  if (view.category === 'nudge') return view.sourceKind || 'plugin';
  if (view.category === 'skill') return view.toolName ? `skill · ${view.toolName}` : 'skill';
  if (view.role === 'tool') return view.toolName || '';
  if (view.role === 'assistant') return view.sourceKind && view.sourceKind !== 'model' ? view.sourceKind : '';
  if (view.role === 'system') return view.sourceKind || '';
  if (view.role === 'developer') return view.sourceKind || '';
  return view.sourceKind && view.sourceKind !== 'user' ? view.sourceKind : '';
}
function RawDetails({ raw }: { raw: unknown }) {
  const [open, setOpen] = useState(false);
  return (
    <details className="clp-raw" open={open} onToggle={(event: React.SyntheticEvent<HTMLDetailsElement>) => setOpen(event.currentTarget.open)}>
      <summary>原始事件 JSON</summary>
      {open ? <pre>{JSON.stringify(raw, null, 2)}</pre> : null}
    </details>
  );
}

function BlockList({ blocks, ctxRefs = [] }: { blocks: BlockView[]; ctxRefs?: string[] }) {
  let textIndex = 0;
  const refByBlock = blocks.map((block) => (block.kind === 'text' ? (ctxRefs[textIndex++] ?? '') : ''));
  const hasTextBlock = blocks.some((block) => block.kind === 'text');
  const fallbackRef = !hasTextBlock ? (ctxRefs.find((ref) => ref.trim() !== '') ?? '') : '';
  if (blocks.length === 0 && fallbackRef === '') return <div className="clp-empty">（无文本内容块）</div>;
  return (
    <>
      {blocks.map((block, index) => (
        <div key={`${block.kind}-${index}`} className="clp-block">
          {block.kind === 'text' ? (
            <>
              <div className="clp-text">{displayText(block.text)}</div>
              {refByBlock[index] ? <div className="clp-ctx-tag" data-clp-ctx-tag={refByBlock[index]}>{`<ctx ref="${refByBlock[index]}" />`}</div> : null}
            </>
          ) : (
            <>
              <div className="clp-block-label">{block.label}</div>
              {block.kind === 'reasoning' ? (
                <div className="clp-text clp-reasoning">{displayText(block.text)}</div>
              ) : (
                <pre className="clp-code">{displayText(block.text) || (block.json !== undefined ? JSON.stringify(block.json, null, 2) : '')}</pre>
              )}
            </>
          )}
        </div>
      ))}
      {fallbackRef ? (
        <div className="clp-block">
          <div className="clp-ctx-tag" data-clp-ctx-tag={fallbackRef}>{`<ctx ref="${fallbackRef}" />`}</div>
        </div>
      ) : null}
    </>
  );
}

function ToolCard({ tool }: { tool: { name: string; description: string; parametersJson: string } }) {
  const [open, setOpen] = useState(true);
  return (
    <details className="clp-tool" open={open} onToggle={(event: React.SyntheticEvent<HTMLDetailsElement>) => setOpen(event.currentTarget.open)}>
      <summary>{tool.name}</summary>
      <div className="clp-tool-body">
        <div className="clp-block-label">工具说明</div>
        <div className="clp-text">{tool.description || '（无说明）'}</div>
        <div className="clp-block-label">参数 Schema</div>
        <pre className="clp-code">{tool.parametersJson}</pre>
      </div>
    </details>
  );
}

function pageRangeLabel(page: CheckpointView): string {
  const start = page.rangeStartRef?.trim() ?? '';
  const end = page.rangeEndRef?.trim() ?? '';
  const refs = start && end ? (start === end ? start : `${start} → ${end}`) : (start || end);
  const seqs = page.shadowedRange ? `seq ${page.shadowedRange.start}–${page.shadowedRange.end}` : '';
  if (refs && seqs) return `${refs} · ${seqs}`;
  return refs || seqs;
}

function PageCard({ page, snap, onOpenNestedPage }: {
  page: CheckpointView;
  snap: ClipContextSnapshot;
  onOpenNestedPage: (ref: string, fromRef: string) => void;
}) {
  const nested = nestedPagesOfPage(page, snap);
  const originals = originalsOfPage(page, snap);
  const range = pageRangeLabel(page);
  return (
    <article className="clp-page-card" data-clip-page-ref={page.ref}>
      <div className="clp-page-head">
        <span className="clp-ref">{page.ref}</span>
        <span className="clp-kind">{kindLabel(page.kind)}</span>
        <span className={`clp-status${page.onSurface ? '' : ' clp-status-old'}`}>{page.onSurface ? '当前桌面' : '旧报存档'}</span>
      </div>
      <div className="clp-page-meta">
        {range ? <span className="clp-range" data-clp-clip-range={range}>范围 {range}</span> : null}
        {typeof page.shadowedTokenCount === 'number' ? <span data-clp-page-original-tokens={page.shadowedTokenCount}>原 {fmtNum(page.shadowedTokenCount)} tok</span> : null}
        {typeof page.pageTokenCount === 'number' ? <span data-clp-page-tokens={page.pageTokenCount}>剪报 {fmtNum(page.pageTokenCount)} tok</span> : null}
        {typeof page.shadowedTokenCount === 'number' && typeof page.pageTokenCount === 'number' ? (
          <span data-clp-page-saved-tokens={Math.max(0, page.shadowedTokenCount - page.pageTokenCount)}>
            净省 {fmtNum(Math.max(0, page.shadowedTokenCount - page.pageTokenCount))} tok
            {page.shadowedTokenCount > 0
              ? `（-${((Math.max(0, page.shadowedTokenCount - page.pageTokenCount) / page.shadowedTokenCount) * 100).toFixed(1)}%）`
              : ''}
          </span>
        ) : null}
        {page.shadowedSeqs.length > 0 ? <span>剪下 {page.shadowedSeqs.length} 项</span> : null}
      </div>
      <div className="clp-page-text">{displayText(page.pageText) || '（空剪报页）'}</div>
      {page.summaryText && page.summaryText !== page.pageText ? (
        <details className="clp-raw">
          <summary>compaction 摘要事件原文</summary>
          <pre>{page.summaryText}</pre>
        </details>
      ) : null}
      {nested.length > 0 || originals.length > 0 ? (
        <div className="clp-page-section">
          {nested.length > 0 ? (
            <>
              <div className="clp-page-section-title">其中的旧剪报（{nested.length}）· 点击旁开下一列</div>
              {nested.map((nestedPage) => (
                <button
                  key={nestedPage.ref}
                  type="button"
                  className="clp-nested-btn"
                  data-clp-open-clip={nestedPage.ref}
                  title={`打开旧剪报 ${nestedPage.ref}`}
                  onClick={() => onOpenNestedPage(nestedPage.ref, page.ref)}
                >
                  <span className="clp-ref">{nestedPage.ref}</span>
                  <span className="clp-kind">{kindLabel(nestedPage.kind)}</span>
                  <span className="clp-nested-preview">{previewText(nestedPage.pageText, 38)}</span>
                  <span className="clp-nested-go">旁开一列 →</span>
                </button>
              ))}
            </>
          ) : null}
          {originals.length > 0 ? (
            <>
              <div className="clp-page-section-title">剪下来的旧报原文（{originals.length}）</div>
              {originals.map((original) => (
                <details className="clp-old-original" key={original.seq} data-clp-old-seq={original.seq}>
                  <summary>
                    <span className={`clp-role-badge clp-role-badge-${original.role}`}>{original.role}</span>{' '}
                    {original.ctxRefs && original.ctxRefs.length > 0 ? <><span className="clp-seq">{formatRefRangeList(original.ctxRefs)}</span>{' '}</> : null}
                    {subtypeLabel(original) ? <span>{subtypeLabel(original)}</span> : null} · {previewText(original.plainText, 52)}
                  </summary>
                  <div className="clp-original-body">
                    <div className="clp-original-meta">
                      {original.ctxRefs && original.ctxRefs.length > 0 ? <span>{formatRefRangeList(original.ctxRefs)}</span> : null}
                      <span>{original.type}</span>
                      {original.toolName ? <span>tool {original.toolName}</span> : null}
                      {original.time ? <span>{new Date(original.time).toLocaleString('zh-CN', { hour12: false })}</span> : null}
                    </div>
                    <BlockList blocks={original.blocks} ctxRefs={original.ctxRefs} />
                    <RawDetails raw={original.raw} />
                  </div>
                </details>
              ))}
            </>
          ) : null}
        </div>
      ) : (
        <div className="clp-page-section">
          <div className="clp-page-section-title">剪下来的旧报</div>
          <div className="clp-empty">无</div>
        </div>
      )}
      {page.raw ? <RawDetails raw={page.raw} /> : null}
    </article>
  );
}

const BAND_LABELS: Record<SurfaceBandKind, string> = {
  system: 'system',
  raw: 'raw',
  checkpoint: '检查点',
  protected: '保护区',
};
const BAND_KINDS: readonly SurfaceBandKind[] = ['system', 'raw', 'checkpoint', 'protected'];

function bandRefText(band: SurfaceBandView): string {
  if (band.kind === 'checkpoint') {
    const page = band.pageRef ? `页 ${band.pageRef}` : formatRefRangeList(band.refs);
    const range = band.rangeStartRef && band.rangeEndRef
      ? `${band.rangeStartRef} → ${band.rangeEndRef}`
      : (band.rangeStartRef ?? band.rangeEndRef ?? '');
    const seqs = band.shadowedRange ? `seq ${band.shadowedRange.start}–${band.shadowedRange.end}` : '';
    return [page, range ? `范围 ${range}` : '', seqs].filter((part) => part !== '').join(' · ') || `seq ${band.seq}`;
  }
  if (band.kind === 'system') return `system · seq ${band.seq}`;
  if (band.refs.length > 0) return formatRefRangeList(band.refs);
  return `seq ${band.seq}（无 m 编号）`;
}

function bandTitle(band: SurfaceBandView): string {
  return `${BAND_LABELS[band.kind]} · ${bandRefText(band)} · ${band.roleLabel || band.role} · seq ${band.seq} · ${fmtNum(band.tokens)} tokens`;
}
function MessageCard({ view, snap, onOpenClips, linked, onHover, onSelect }: {
  view: EventView;
  snap: ClipContextSnapshot;
  onOpenClips: (view: EventView) => void;
  linked: boolean;
  onHover: (seq: number | null) => void;
  onSelect: (seq: number) => void;
}) {
  const refs = clipRefsForView(view, snap);
  const clickable = refs.length > 0;
  const subtype = subtypeLabel(view);
  const page = snap.pagesByNodeSeq.get(view.seq);
  const range = page ? pageRangeLabel(page) : '';
  // 剪报页替换节点自身的三个文本块（页首/正文/页尾）不当作普通消息编号展示；
  // 页面内旧报原文保留各自剪下时的 m 编号。
  const ctxRefs = view.category === 'checkpoint' ? [] : uniqueCtxRefs(view.ctxRefs);
  const [expanded, setExpanded] = useState(false);
  const [overflowing, setOverflowing] = useState(false);
  const bodyRef = useRef<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    const element = bodyRef.current;
    if (element === null || expanded) return undefined;
    const check = () => {
      setOverflowing(element.scrollHeight > element.clientHeight + 2);
    };
    check();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(check);
    observer.observe(element);
    return () => observer.disconnect();
  }, [expanded, view.seq, view.plainText.length]);
  const handleCardClick = (event: React.MouseEvent<HTMLElement>) => {
    if (!clickable) return;
    const target = event.target as HTMLElement;
    if (target.closest('button,details,summary,a,pre')) return;
    onOpenClips(view);
  };
  return (
    <article
      className={`clp-msg clp-msg-${view.role}${clickable ? ' clp-msg-clickable' : ''}${linked ? ' clp-msg-linked' : ''}`}
      data-clp-message-seq={view.seq}
      data-clp-message-linked={linked ? 'true' : undefined}
      data-clp-role={view.role}
      data-clp-clip-refs={refs.join(',')}
      onClick={(event) => { onSelect(view.seq); handleCardClick(event); }}
      onMouseEnter={() => onHover(view.seq)}
      onMouseLeave={() => onHover(null)}
      title={clickable ? '点击旁开剪报列' : undefined}
    >
      <div className="clp-msg-head">
        <span className={`clp-role-badge clp-role-badge-${view.role}`}>{view.role}</span>
        {subtype ? <span className="clp-subtag">{subtype}</span> : null}
        {range ? <span className="clp-range" data-clp-clip-range={range}>范围 {range}</span> : null}
        {view.isError ? <span className="clp-subtag" style={{ color: 'var(--dsw-alias-state-error-primary,#c62828)', borderColor: 'currentColor' }}>error</span> : null}
        {ctxRefs.length > 0 ? <span className="clp-seq" data-clp-ctx-refs={ctxRefs.join(',')}>{formatRefRangeList(ctxRefs)}</span> : null}
        <span className="clp-time">{fmtTime(view.time)}</span>
      </div>
      {clickable ? (
        <button
          type="button"
          className="clp-clip-cta"
          onClick={(event) => { event.stopPropagation(); onOpenClips(view); }}
        >
          有剪报 {formatRefRangeList(refs)} · 点击旁开一列 →
        </button>
      ) : null}
      <div ref={bodyRef} className={`clp-msg-body${expanded ? '' : ' clp-msg-body-collapsed'}`}>
        <BlockList blocks={view.blocks} ctxRefs={ctxRefs} />
      </div>
      {(overflowing || expanded) ? (
        <button
          type="button"
          className="clp-msg-toggle"
          aria-expanded={expanded}
          onClick={(event) => { event.stopPropagation(); setExpanded((value) => !value); }}
        >
          {expanded ? '收起详情 ▲' : `展开全文 ▼（${fmtNum(view.plainText.length)} 字）`}
        </button>
      ) : null}
      <RawDetails raw={view.raw} />
    </article>
  );
}
interface ClipColumn {
  id: string;
  kind: 'message' | 'page';
  refs: string[];
  sourceSeq?: number;
  parentRef?: string;
}

function ClipColumnView({ column, displayIndex, snap, onClose, onOpenNestedPage }: {
  column: ClipColumn;
  displayIndex: number;
  snap: ClipContextSnapshot;
  onClose: () => void;
  onOpenNestedPage: (ref: string, fromRef: string) => void;
}) {
  const refs = [...column.refs].sort(compareClipRefs);
  const sourceView = column.kind === 'message' && column.sourceSeq !== undefined ? snap.eventsBySeq.get(column.sourceSeq) : undefined;
  const title = column.kind === 'page' ? `${refs[0] ?? '剪报'} · 旧剪报` : '剪报展开';
  return (
    <section className="clp-col clp-col-side" data-clp-col={column.kind} data-clp-col-refs={refs.join(',')}>
      <div className="clp-col-head">
        <span className="clp-col-index">{String(displayIndex).padStart(2, '0')}</span>
        <span className="clp-col-title">{title}</span>
        <span className="clp-col-sub">{refs.length} 份剪报</span>
        <button type="button" className="clp-close-btn" onClick={onClose} title="关闭此列及右侧列" aria-label="关闭此列">✕</button>
      </div>
      <div className="clp-col-body">
        {sourceView ? (
          sourceView.category === 'checkpoint' ? (
            <div className="clp-empty" style={{ marginBottom: 8 }}>
              <div>
                当前显示：剪报页 {sourceView.checkpointRef
                  ? <span className="clp-ref">{sourceView.checkpointRef}</span>
                  : (refs.length > 0 ? formatRefRangeList(refs) : '—')}（页面替换节点）
              </div>
              <div>页面内旧报原文保留剪下时的规范 m 编号；与当前页面节点自身的文本块编号无关。</div>
            </div>
          ) : (
            <div className="clp-empty" style={{ marginBottom: 8 }}>
              <div>
                来源：<span className={`clp-role-badge clp-role-badge-${sourceView.role}`}>{sourceView.role}</span> 消息
                {sourceView.ctxRefs && sourceView.ctxRefs.length > 0
                  ? <>（文本块 <span className="clp-seq">{formatRefRangeList(sourceView.ctxRefs)}</span>）</>
                  : null}
              </div>
              <div>
                引用剪报页：{refs.length > 0 ? formatRefRangeList(refs) : '—'}（按剪报序号排列）
              </div>
            </div>
          )
        ) : null}
        {refs.length === 0 ? <div className="clp-empty">这条消息没有可展开的剪报页。</div> : null}
        {refs.map((ref) => {
          const page = snap.pagesByRef.get(ref);
          return page
            ? <PageCard key={ref} page={page} snap={snap} onOpenNestedPage={onOpenNestedPage} />
            : <div className="clp-empty" key={ref}>找不到剪报页 {ref}</div>;
        })}
      </div>
    </section>
  );
}

export function ClipLedgerView({ model }: { model: ClipContextModel }) {
  const snap = useSyncExternalStore(model.subscribe, model.getSnapshot, model.getSnapshot);
  const [columns, setColumns] = useState<ClipColumn[]>([]);
  const [toolsOpen, setToolsOpen] = useState(false);
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [diagnosticsOpen, setDiagnosticsOpen] = useState(false);
  const [bandHover, setBandHover] = useState<SurfaceBandView | null>(null);
  const [messageHoverSeq, setMessageHoverSeq] = useState<number | null>(null);
  const [linkedSeq, setLinkedSeq] = useState<number | null>(null);
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const mainBodyRef = useRef<HTMLDivElement | null>(null);
  const previousWindowStart = useRef<number | null>(null);
  useEffect(() => { model.mount(); return () => model.unmount(); }, [model]);
  useEffect(() => {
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
  useEffect(() => {
    if (columns.length === 0) return;
    const scroller = scrollerRef.current;
    if (scroller === null) return;
    const frame = requestAnimationFrame(() => {
      scroller.scrollTo({ left: scroller.scrollWidth, behavior: 'smooth' });
    });
    return () => cancelAnimationFrame(frame);
  }, [columns.length, lastColumnId]);
  // 消息从第一条开始展示：初次进入或窗口向前补齐（windowStartSeq 变小）时回到首条。
  useEffect(() => {
    const currentStart = snap.observability.windowStartSeq;
    const previous = previousWindowStart.current;
    previousWindowStart.current = currentStart;
    if (previous === null || (currentStart !== null && currentStart < previous)) {
      const frame = requestAnimationFrame(() => {
        const body = mainBodyRef.current;
        if (body !== null) body.scrollTop = 0;
      });
      return () => cancelAnimationFrame(frame);
    }
    return undefined;
  }, [snap.observability.windowStartSeq, model.sessionId]);

  const req = snap.request;
  const modelText = req?.model ? `${req.provider ? `${req.provider} / ` : ''}${req.model}` : '等待首个请求';
  const surfaceMissing = snap.surfaceMissingSeqs.length;
  const isHostOrder = snap.surfaceOrderSource === 'host-projection';
  const catchUpRunning = snap.observability.catchUpStatus === 'running';
  const columnCountLabel = isHostOrder
    ? (surfaceMissing === 0
        ? `${snap.surfaceTotal} 条 · 按真实顺序`
        : `已载入 ${snap.surfaceLoaded} / ${snap.surfaceTotal} 条 · 按真实顺序`)
    : `${snap.surface.length} 条 · 当前窗口折叠`;
  let historyLabel: string;
  if (isHostOrder) {
    if (catchUpRunning || snap.loadingHistory) {
      historyLabel = `正在补齐接口上下文… 已载入 ${snap.surfaceLoaded}/${snap.surfaceTotal} 条`;
    } else if (surfaceMissing === 0) {
      historyLabel = `接口上下文完整 · ${snap.surfaceTotal} 条`;
    } else if (snap.observability.catchUpStatus === 'capped') {
      historyLabel = `接口消息 ${snap.surfaceLoaded}/${snap.surfaceTotal} · 自动补齐已达 ${snap.observability.catchUpLimit} 页上限`;
    } else {
      historyLabel = `接口消息 ${snap.surfaceLoaded}/${snap.surfaceTotal} · 缺更早 ${surfaceMissing} 条`;
    }
  } else {
    historyLabel = snap.historyComplete
      ? `完整历史 · ${snap.loadedEventCount} 条事件`
      : snap.loadingHistory
        ? `正在加载更早历史… 已载入 ${snap.loadedEventCount} 条`
        : `当前窗口 · ${snap.loadedEventCount} 条（本地折叠）`;
  }
  // 只为补齐当前接口消息/本地折叠缺口提供手动加载；不提供仅浏览更早旧报存档的入口。
  const showLoadOlder = surfaceMissing > 0 || (!isHostOrder && !snap.historyComplete);
  const loadOlderLabel = snap.loadingHistory || catchUpRunning
    ? '加载中…'
    : (surfaceMissing > 0 ? '加载更早接口消息' : '加载更早历史');
  const obs = snap.observability;
  const diagRows: [string, string][] = [
    ['sessionId', snap.sessionId],
    ['surfaceOrderSource', snap.surfaceOrderSource],
    ['surfaceLoaded / surfaceTotal', `${snap.surfaceLoaded} / ${snap.surfaceTotal}`],
    ['surfaceMissing', String(obs.surfaceMissing)],
    ['earliestSurfaceSeq', obs.earliestSurfaceSeq === null ? '—' : String(obs.earliestSurfaceSeq)],
    ['windowStartSeq .. windowEndSeq', `${obs.windowStartSeq === null ? '—' : String(obs.windowStartSeq)} .. ${obs.windowEndSeq === null ? '—' : String(obs.windowEndSeq)}`],
    ['windowEntries / durableEvents', `${obs.windowEntries} / ${obs.durableEvents}`],
    ['messageEvents', String(obs.messageEvents)],
    ['localSurfaceNodes / hostSurfaceNodes', `${obs.localSurfaceNodes} / ${obs.hostSurfaceNodes === null ? '—' : obs.hostSurfaceNodes}`],
    ['windowHasMore', String(obs.windowHasMore)],
    ['historyRevision', String(obs.historyRevision)],
    ['replacements (exact/repaired/unresolved)', `${obs.replacements} (${obs.exactReplacements} / ${obs.repairedReplacements} / ${obs.unresolvedReplacements})`],
    ['catchUpStatus / pages / limit', `${obs.catchUpStatus} / ${obs.catchUpPages} / ${obs.catchUpLimit}`],
    ['lastHistoryAction', obs.lastHistoryAction],
    ['lastHistoryAt', obs.lastHistoryAt === null ? '—' : new Date(obs.lastHistoryAt).toLocaleString('zh-CN', { hour12: false })],
    ['loadingHistory / historyError', `${snap.loadingHistory} / ${snap.historyError ?? '—'}`],
  ];

  const scrollMainToTail = () => {
    const body = mainBodyRef.current;
    if (body !== null) body.scrollTop = body.scrollHeight;
  };
  const selectMessageSeq = (seq: number | null) => {
    setLinkedSeq(seq);
    if (seq === null) return;
    const body = mainBodyRef.current;
    if (body === null) return;
    const target = body.querySelector<HTMLElement>(`[data-clp-message-seq="${seq}"]`);
    if (target === null) return;
    const bodyRect = body.getBoundingClientRect();
    const targetRect = target.getBoundingClientRect();
    const top = body.scrollTop + (targetRect.top - bodyRect.top) - Math.max(0, (body.clientHeight - targetRect.height) / 2);
    body.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
  };
  const focusedSeq = messageHoverSeq ?? bandHover?.seq ?? linkedSeq;
  const focusedBand = focusedSeq === null
    ? null
    : (snap.surfaceBands.find((band) => band.seq === focusedSeq) ?? null);
  const handleLoadOlder = () => { void model.loadOlderOnce(); };
  const openClipsForView = (view: EventView) => {
    const refs = clipRefsForView(view, snap);
    if (refs.length === 0) return;
    setToolsOpen(false);
    setArchiveOpen(false);
    setDiagnosticsOpen(false);
    setColumns([{
      id: `msg-${view.seq}-${Date.now()}`,
      kind: 'message',
      refs,
      sourceSeq: view.seq,
    }]);
  };
  const openNestedPage = (ref: string, fromRef: string) => {
    setColumns((previous) => {
      if (previous.some((column) => column.kind === 'page' && column.refs.length === 1 && column.refs[0] === ref)) return previous;
      return [...previous, {
        id: `page-${ref}-${Date.now()}`,
        kind: 'page',
        refs: [ref],
        parentRef: fromRef,
      }];
    });
  };
  const scrollToColumn = (index: number) => {
    const scroller = scrollerRef.current;
    if (scroller === null) return;
    const target = scroller.querySelectorAll<HTMLElement>('.clp-col')[index];
    if (!target) return;
    const delta = target.getBoundingClientRect().left - scroller.getBoundingClientRect().left;
    scroller.scrollBy({ left: delta, behavior: 'smooth' });
  };
  const scrollByColumns = (direction: number) => {
    const scroller = scrollerRef.current;
    if (scroller === null) return;
    scroller.scrollBy({ left: direction * Math.max(240, Math.round(scroller.clientWidth * 0.65)), behavior: 'smooth' });
  };
  const closeColumn = (index: number) => setColumns((previous) => previous.slice(0, index));
  const closeAllColumns = () => setColumns([]);
  const pagesByClipOrder = [...snap.pages].sort((left, right) => compareClipRefs(left.ref, right.ref));
  const bandTotals: Record<SurfaceBandKind, number> = { system: 0, raw: 0, checkpoint: 0, protected: 0 };
  for (const band of snap.surfaceBands) bandTotals[band.kind] += band.tokens;
  const bandTotalTokens = snap.surfaceBands.reduce((sum, band) => sum + Math.max(0, band.tokens), 0);

  return (
    <div
      className="clp-root"
      data-clip-ledger-view
      data-session-id={snap.sessionId}
      data-clp-order-source={snap.surfaceOrderSource}
      data-clp-surface-loaded={snap.surfaceLoaded}
      data-clp-surface-total={snap.surfaceTotal}
      data-conversation-composer-overlay=""
    >
      <style>{CSS}</style>
      <header className="clp-topbar">
        <div className="clp-title-wrap">
          <span className="clp-kicker">CONTEXT CLIP LEDGER</span>
          <h1 className="clp-title">剪报上下文</h1>
          <span className="clp-live"><i className="clp-dot" />{snap.running ? '实时 · 会话运行中' : '实时'}</span>
        </div>
        <div className="clp-topmeta" title={snap.sessionId}>
          <span>会话 {shortId(snap.sessionId)}</span>
          <span>{modelText}</span>
          {req?.reasoningEffort ? <span>reasoning {req.reasoningEffort}</span> : null}
          {req?.contextWindow ? <span>窗口 {fmtNum(req.contextWindow)}</span> : null}
          {req?.latestUsage?.totalTokens !== undefined ? <span>最近用量 {fmtNum(req.latestUsage.totalTokens)} tokens</span> : null}
          <span>{historyLabel}</span>
        </div>
        <div className="clp-topbar-actions">
          {showLoadOlder ? (
            <button type="button" className="clp-toolbar-btn" disabled={snap.loadingHistory || catchUpRunning} onClick={handleLoadOlder}>
              {loadOlderLabel}
            </button>
          ) : null}
          <button type="button" className="clp-toolbar-btn" onClick={() => { setToolsOpen((open) => !open); setArchiveOpen(false); setDiagnosticsOpen(false); }}>工具定义 {snap.tools.length}</button>
          {snap.pages.length > 0 ? (
            <button type="button" className="clp-toolbar-btn" onClick={() => { setArchiveOpen((open) => !open); setToolsOpen(false); setDiagnosticsOpen(false); }}>全部剪报 {snap.pages.length}</button>
          ) : null}
          {columns.length > 0 ? <button type="button" className="clp-toolbar-btn" onClick={closeAllColumns}>收起旁列</button> : null}
          <button type="button" className="clp-toolbar-btn" onClick={() => { setDiagnosticsOpen((open) => !open); setToolsOpen(false); setArchiveOpen(false); }}>诊断</button>
        </div>
        <div className="clp-subline">
          <span>接口消息严格按模型收到的真实顺序排列（system / user / assistant / tool / developer）。点击带「有剪报」标记的消息会在右侧旁开剪报列；列内找到旧剪报可继续旁开，横向滚动查看。</span>
          {snap.historyError ? (
            <span className="clp-error">
              更早历史调阅失败：{snap.historyError}
              <button type="button" className="clp-btn-sm" onClick={() => model.retryHistory()}>重试</button>
            </span>
          ) : null}
          {snap.surfaceUncertain && !isHostOrder ? <span className="clp-warning">当前窗口未包含更早的折叠端点，本地折叠可能不完整；可点击「加载更早接口消息」或查看诊断。</span> : null}
        </div>
      </header>

      {snap.surfaceBands.length > 0 ? (
        <section className="clp-band-panel" data-clp-surface-band>
          <div className="clp-band-head">
            <span className="clp-band-title">会话表面构成</span>
            {BAND_KINDS.map((kind) => (
              <span key={kind} className={`clp-band-legend clp-band-legend-${kind}`}>
                <i />{BAND_LABELS[kind]} {fmtNum(bandTotals[kind])} tok
              </span>
            ))}
            <span className="clp-band-total">
              共 {fmtNum(bandTotalTokens)} tok · {snap.surfaceBands.length} 节点
            </span>
          </div>
          <div className="clp-band-track" data-clp-band-track role="group" aria-label="会话表面构成色条">
            {snap.surfaceBands.map((band) => {
              const active = band.seq === focusedSeq;
              return (
                <div
                  key={band.seq}
                  role="button"
                  tabIndex={0}
                  className={`clp-band-seg clp-band-seg-${band.kind}${active ? ' clp-band-seg-active' : ''}`}
                  style={{ flexGrow: Math.max(1, band.tokens) }}
                  data-clp-band-kind={band.kind}
                  data-clp-band-seq={band.seq}
                  data-clp-band-active={active ? 'true' : undefined}
                  data-clp-band-ref={band.pageRef ?? band.refs.join(',')}
                  data-clp-band-range={band.rangeStartRef && band.rangeEndRef ? `${band.rangeStartRef}→${band.rangeEndRef}` : ''}
                  aria-label={bandTitle(band)}
                  title={bandTitle(band)}
                  onMouseEnter={() => setBandHover(band)}
                  onMouseLeave={() => setBandHover((current) => (current?.seq === band.seq ? null : current))}
                  onFocus={() => setBandHover(band)}
                  onBlur={() => setBandHover((current) => (current?.seq === band.seq ? null : current))}
                  onClick={() => selectMessageSeq(band.seq)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault();
                      selectMessageSeq(band.seq);
                    }
                  }}
                />
              );
            })}
          </div>
          <div className="clp-band-readout" data-clp-band-readout>
            {focusedBand ? bandTitle(focusedBand) : '悬浮或点击色块定位对应消息；悬浮消息也会高亮对应色块。宽度按 heuristic token 占比。'}
          </div>
        </section>
      ) : null}
      {columns.length > 0 ? (
        <div className="clp-col-rail" data-clp-col-rail>
          <span className="clp-mini-label">剪报列</span>
          <button type="button" className="clp-col-tab clp-col-tab-active" onClick={() => scrollToColumn(0)}>01 接口消息</button>
          {columns.map((column, index) => (
            <button
              type="button"
              className="clp-col-tab"
              key={`rail-${column.id}`}
              onClick={() => scrollToColumn(index + 1)}
              title="滚动到这一列"
            >
              {String(index + 2).padStart(2, '0')} {column.kind === 'page' ? `${column.refs[0] ?? '剪报'} · 旧剪报` : '剪报展开'}
            </button>
          ))}
          <span className="clp-rail-spacer" />
          <button type="button" className="clp-toolbar-btn" onClick={() => scrollByColumns(-1)} title="横向向左滚动" aria-label="横向向左滚动">←</button>
          <button type="button" className="clp-toolbar-btn" onClick={() => scrollByColumns(1)} title="横向向右滚动" aria-label="横向向右滚动">→</button>
        </div>
      ) : null}
      <div className="clp-columns" ref={scrollerRef} data-clp-columns>
        <section className="clp-col clp-col-main" data-clp-col="messages">
          <div className="clp-col-head">
            <span className="clp-col-index">01</span>
            <span className="clp-col-title">接口消息</span>
            <span className="clp-col-sub">{columnCountLabel}</span>
            <button type="button" className="clp-toolbar-btn clp-jump-tail" onClick={scrollMainToTail} title="跳到最新一条接口消息">直达尾部 ↓</button>
          </div>
          <div ref={mainBodyRef} className="clp-col-body" data-clp-main-body>
            {surfaceMissing > 0 ? (
              <div className="clp-missing-banner" data-clp-missing-banner>
                <span>
                  当前窗口已载入 {snap.surfaceLoaded}/{snap.surfaceTotal} 条接口消息；最早一条仍在更早历史中。
                </span>
                {catchUpRunning || snap.loadingHistory ? <span>正在加载更早历史…</span> : null}
                {snap.observability.catchUpStatus === 'capped' ? <span>自动补齐已达 {snap.observability.catchUpLimit} 页上限，可继续手动加载。</span> : null}
                <button type="button" className="clp-btn-sm" disabled={snap.loadingHistory || catchUpRunning} onClick={handleLoadOlder}>加载更早历史</button>
              </div>
            ) : null}
            {snap.surface.length === 0 ? <div className="clp-empty">等待当前会话的首个接口消息…</div> : null}
            {snap.surface.map((view) => (
              <MessageCard
                key={view.seq}
                view={view}
                snap={snap}
                linked={focusedSeq === view.seq}
                onOpenClips={openClipsForView}
                onHover={setMessageHoverSeq}
                onSelect={setLinkedSeq}
              />
            ))}
          </div>
        </section>
        {columns.map((column, index) => (
          <ClipColumnView
            key={column.id}
            column={column}
            displayIndex={index + 2}
            snap={snap}
            onClose={() => closeColumn(index)}
            onOpenNestedPage={openNestedPage}
          />
        ))}
      </div>

      {toolsOpen ? (
        <div className="clp-modal" role="dialog" aria-label="工具定义">
          <div className="clp-modal-head">
            <span className="clp-modal-title">工具定义 · {snap.tools.length}</span>
            <span className="clp-modal-sub">{modelText}{req?.contextWindow ? ` · 窗口 ${fmtNum(req.contextWindow)}` : ''}</span>
            <button type="button" className="clp-close-btn" onClick={() => setToolsOpen(false)} aria-label="关闭工具定义">关闭 ✕</button>
          </div>
          <div className="clp-modal-body">
            {snap.tools.length === 0 ? <div className="clp-empty">尚未记录到 request/header 工具定义。</div> : null}
            {snap.tools.map((tool) => <ToolCard key={tool.name} tool={tool} />)}
          </div>
        </div>
      ) : null}

      {archiveOpen ? (
        <div className="clp-modal" role="dialog" aria-label="全部剪报页">
          <div className="clp-modal-head">
            <span className="clp-modal-title">全部剪报页 · {snap.pages.length}</span>
            <span className="clp-modal-sub">按剪报序号排列 · 点击一页旁开剪报列</span>
            <button type="button" className="clp-close-btn" onClick={() => setArchiveOpen(false)} aria-label="关闭剪报索引">关闭 ✕</button>
          </div>
          <div className="clp-modal-body">
            {pagesByClipOrder.length === 0 ? <div className="clp-empty">当前会话还没有剪报页。</div> : null}
            {pagesByClipOrder.map((page) => (
              <button
                type="button"
                className="clp-archive-page"
                key={`${page.ref}-${page.nodeSeq}`}
                onClick={() => {
                  setArchiveOpen(false);
                  setToolsOpen(false);
                  setDiagnosticsOpen(false);
                  setColumns([{ id: `page-${page.ref}-${Date.now()}`, kind: 'page', refs: [page.ref] }]);
                }}
              >
                <span className="clp-ref">{page.ref}</span>
                <span className="clp-kind">{kindLabel(page.kind)}</span>
                <span className={`clp-status${page.onSurface ? '' : ' clp-status-old'}`}>{page.onSurface ? '当前桌面' : '旧报'}</span>
                <span>剪下 {page.shadowedSeqs.length} 项</span>
                <span className="clp-preview">{previewText(page.pageText, 72)}</span>
              </button>
            ))}
          </div>
        </div>
      ) : null}

      {diagnosticsOpen ? (
        <div className="clp-modal" role="dialog" aria-label="剪报上下文诊断">
          <div className="clp-modal-head">
            <span className="clp-modal-title">诊断 · 剪报上下文</span>
            <span className="clp-modal-sub">只读可观测数据</span>
            <button type="button" className="clp-close-btn" onClick={() => setDiagnosticsOpen(false)} aria-label="关闭诊断">关闭 ✕</button>
          </div>
          <div className="clp-modal-body">
            <div className="clp-diag-grid" data-clp-diagnostics>
              {diagRows.map(([key, value]) => (
                <React.Fragment key={key}>
                  <span className="clp-diag-key">{key}</span>
                  <span className="clp-diag-val">{value}</span>
                </React.Fragment>
              ))}
            </div>
            <div className="clp-empty" style={{ marginTop: 10 }}>
              接口消息顺序优先来自 Host 投影 clipLedgerSurface；投影未到达时退回本地窗口折叠。replace 修复数表示窗口起点缺失的端点已按 compaction shadowedSeqs / sourceEventSeqs 修复。
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
