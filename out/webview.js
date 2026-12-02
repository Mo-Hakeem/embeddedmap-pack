"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.showIndexPanel = showIndexPanel;
const vscode = __importStar(require("vscode"));
const suite_1 = require("./suite");
function showIndexPanel(items, title) {
    const panel = vscode.window.createWebviewPanel('embeddedmap.index', title, vscode.ViewColumn.One, { enableScripts: false });
    const rows = items.map((a) => {
        const status = a.ok ? '<span class="ok">ok</span>' : `<span class="err">ERROR</span>`;
        const metrics = a.ok ? Object.entries(a.metrics).map(([k, v]) => `${k}=${(0, suite_1.fmtNum)(v)}`).join(', ') : (a.error || '');
        const warns = a.warnings.length ? `<div class="warn">${a.warnings.slice(0, 3).map((w) => esc(w)).join('<br>')}</div>` : '';
        return `<tr><td>${esc(a.file)}</td><td>${esc(a.type)}</td><td>${(0, suite_1.fmtNum)(a.size)}</td><td>${status}</td><td>${esc(metrics)}</td></tr>${warns ? `<tr class="warnrow"><td colspan="5">${warns}</td></tr>` : ''}`;
    }).join('');
    panel.webview.html = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
body{font-family:var(--vscode-font-family);padding:16px;color:var(--vscode-foreground)}
table{border-collapse:collapse;width:100%}td,th{border:1px solid var(--vscode-panel-border);padding:4px 8px;text-align:left;font-size:12px}
.ok{color:var(--vscode-testing-iconPassed);font-weight:600}.err{color:var(--vscode-errorForeground);font-weight:600}
.warn{color:var(--vscode-editorWarning-foreground);font-size:11px}.warnrow td{background:var(--vscode-inputValidation-warningBackground)}
h1{font-size:16px}#sum{margin:8px 0 16px;color:var(--vscode-descriptionForeground)}
</style></head><body><h1>EmbeddedMap Artifact Index</h1>
<div id="sum">${items.length} artifacts — ${items.filter((a) => a.ok).length} parsed, ${items.filter((a) => !a.ok).length} errors, ${items.reduce((n, a) => n + a.warnings.length, 0)} warnings</div>
<table><thead><tr><th>File</th><th>Type</th><th>Size</th><th>Status</th><th>Metrics</th></tr></thead><tbody>${rows}</tbody></table></body></html>`;
    return panel;
}
function esc(s) {
    return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
//# sourceMappingURL=webview.js.map