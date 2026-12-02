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
exports.activate = activate;
exports.deactivate = deactivate;
const vscode = __importStar(require("vscode"));
const path = __importStar(require("path"));
const suite_1 = require("./suite");
const webview_1 = require("./webview");
let diagCollection;
let lastDir;
async function pickDir() {
    const ws = vscode.workspace.workspaceFolders;
    if (ws && ws.length === 1) {
        lastDir = ws[0].uri.fsPath;
        return lastDir;
    }
    if (lastDir && await dirExists(lastDir))
        return lastDir;
    const picked = await vscode.window.showOpenDialog({
        canSelectFiles: false,
        canSelectFolders: true,
        canSelectMany: false,
        openLabel: 'Scan this folder',
        title: 'EmbeddedMap: choose artifact folder',
    });
    if (picked && picked[0])
        lastDir = picked[0].fsPath;
    return lastDir;
}
async function dirExists(p) {
    try {
        return (await vscode.workspace.fs.stat(vscode.Uri.file(p))).type === vscode.FileType.Directory;
    }
    catch {
        return false;
    }
}
async function scanAndReport(kind) {
    const dir = await pickDir();
    if (!dir)
        return;
    await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: `EmbeddedMap: scanning ${path.basename(dir)}…`, cancellable: false }, async () => {
        const items = (0, suite_1.scanDir)(dir);
        if (kind === 'index') {
            (0, webview_1.showIndexPanel)(items, `EmbeddedMap Index — ${path.basename(dir)}`);
        }
        else if (kind === 'report') {
            const md = (0, suite_1.buildReport)(items);
            const doc = await vscode.workspace.openTextDocument({ content: md, language: 'markdown' });
            await vscode.window.showTextDocument(doc, { preview: false });
            const out = path.join(dir, 'unified_report.md');
            try {
                await vscode.workspace.fs.writeFile(vscode.Uri.file(out), Buffer.from(md, 'utf8'));
            }
            catch { /* read-only dir */ }
        }
        else {
            publishDiagnostics(items);
            const bad = items.filter((a) => !a.ok).length;
            const warns = items.reduce((n, a) => n + a.warnings.length, 0);
            vscode.window.showInformationMessage(`EmbeddedMap: ${items.length} artifacts scanned — ${bad} errors, ${warns} warnings (see Problems panel)`);
        }
    });
}
function publishDiagnostics(items) {
    diagCollection = diagCollection ?? vscode.languages.createDiagnosticCollection('embeddedmap');
    diagCollection.clear();
    for (const a of items) {
        const diags = [];
        const range = new vscode.Range(0, 0, 0, 0);
        if (!a.ok) {
            diags.push(new vscode.Diagnostic(range, `EmbeddedMap parse error: ${a.error || 'unknown'}`, vscode.DiagnosticSeverity.Error));
        }
        for (const w of a.warnings) {
            diags.push(new vscode.Diagnostic(range, `EmbeddedMap: ${w}`, vscode.DiagnosticSeverity.Warning));
        }
        if (diags.length)
            diagCollection.set(vscode.Uri.file(a.abs), diags);
    }
}
async function findSymbol() {
    const dir = await pickDir();
    if (!dir)
        return;
    const items = (0, suite_1.scanDir)(dir);
    const matches = (0, suite_1.crossArtifactSymbols)(items);
    if (!matches.length) {
        vscode.window.showInformationMessage('EmbeddedMap: no ELF ∩ Map symbol matches found.');
        return;
    }
    const picked = await vscode.window.showQuickPick(matches.slice(0, 200).map((m) => ({ label: m.symbol, description: `${m.mapFile} ↔ ELF`, detail: m.elfFile || undefined })), { placeHolder: 'EmbeddedMap: jump to symbol (ELF ∩ Map match)' });
    if (!picked)
        return;
    const m = matches.find((x) => x.symbol === picked.label);
    if (!m)
        return;
    const target = items.find((a) => a.file === m.mapFile || a.abs.endsWith(m.mapFile));
    if (target)
        await vscode.window.showTextDocument(vscode.Uri.file(target.abs));
}
class ArtifactSymbolProvider {
    constructor(getDir) {
        this.getDir = getDir;
    }
    async provideWorkspaceSymbols() {
        const dir = await this.getDir();
        if (!dir)
            return [];
        const items = (0, suite_1.scanDir)(dir);
        const out = [];
        for (const a of items) {
            if (!a.ok)
                continue;
            const kind = ['elf', 'a', 'axf', 'out'].includes(a.type) ? vscode.SymbolKind.Variable
                : a.type === 'map' ? vscode.SymbolKind.Function : vscode.SymbolKind.Field;
            const loc = new vscode.Location(vscode.Uri.file(a.abs), new vscode.Range(0, 0, 0, 0));
            for (const [k, v] of Object.entries(a.metrics)) {
                if (typeof v === 'number' && v > 0) {
                    out.push(new vscode.SymbolInformation(`${a.type}:${k}=${v}`, kind, path.basename(a.file), loc));
                }
            }
        }
        return out.slice(0, 500);
    }
}
function activate(context) {
    context.subscriptions.push(vscode.commands.registerCommand('embeddedmap.scanWorkspace', () => scanAndReport('index')), vscode.commands.registerCommand('embeddedmap.memoryReport', () => scanAndReport('report')), vscode.commands.registerCommand('embeddedmap.ciDiagnostics', () => scanAndReport('diagnostics')), vscode.commands.registerCommand('embeddedmap.findSymbol', () => findSymbol()), vscode.languages.registerWorkspaceSymbolProvider(new ArtifactSymbolProvider(pickDir)));
    context.subscriptions.push({ dispose: () => diagCollection?.dispose() });
}
function deactivate() {
    diagCollection?.dispose();
}
//# sourceMappingURL=extension.js.map