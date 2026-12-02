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
exports.scanDir = scanDir;
exports.fmtNum = fmtNum;
exports.buildReport = buildReport;
exports.crossArtifactSymbols = crossArtifactSymbols;
const fs = __importStar(require("fs"));
const path = __importStar(require("path"));
// Compiled parsers vendored from the sibling EmbeddedMap extensions.
// They are pure JS (no vscode dependency) so they run inside the pack.
const P = {
    elf: require('../vendor/elf/parser.js'),
    map: require('../vendor/map/parser.js'),
    svd: require('../vendor/svd/parser.js'),
    su: require('../vendor/su/parser.js'),
    dbc: require('../vendor/dbc/parser.js'),
    ld: require('../vendor/ld/parser.js'),
    ldf: require('../vendor/ldf/parser.js'),
    hex: require('../vendor/hex/parsers.js'),
};
const EXT = new Set([
    '.elf', '.a', '.axf', '.out', '.hex', '.ihex', '.mot', '.srec', '.bin',
    '.map', '.txt', '.svd', '.su', '.dbc', '.ld', '.lds', '.ldscript',
    '.sct', '.icf', '.ldf',
]);
function walk(dir, out = []) {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        if (e.name.startsWith('.') || e.name === 'node_modules' || e.name === 'out' || e.name === 'dist')
            continue;
        const p = path.join(dir, e.name);
        if (e.isDirectory())
            walk(p, out);
        else if (EXT.has(path.extname(e.name).toLowerCase()))
            out.push(p);
    }
    return out;
}
function scanDir(dir) {
    return walk(path.resolve(dir)).map(parseFile);
}
function parseFile(file) {
    const ext = path.extname(file).toLowerCase();
    const size = fs.statSync(file).size;
    const a = { file, abs: file, type: ext.slice(1), size, ok: true, metrics: {}, warnings: [] };
    try {
        const buf = fs.readFileSync(file);
        const text = buf.toString('utf8');
        if (ext === '.elf' || ext === '.a' || ext === '.axf' || ext === '.out') {
            const d = P.elf.parseElf(buf);
            a.metrics = { sections: d.sections.length, symbols: d.symbols.length, text: d.totals.text, rodata: d.totals.rodata, data: d.totals.data, bss: d.totals.bss, flash: d.totals.flash, ram: d.totals.ram };
        }
        else if (ext === '.map') {
            const d = P.map.parseLinkerMap(text);
            a.metrics = { regions: d.regions.length, sections: d.outputSections.length, objects: d.objects.length, symbols: d.symbols.length, discardedBytes: d.discardedBytes };
            if (d.warning)
                a.warnings.push(d.warning);
        }
        else if (ext === '.svd') {
            const d = P.svd.parseSvd(text);
            const regs = d.peripherals.reduce((n, p) => n + p.registers.length, 0);
            a.metrics = { device: d.deviceName, peripherals: d.peripherals.length, registers: regs };
        }
        else if (ext === '.su') {
            const d = P.su.parseStackUsage(text);
            a.metrics = { entries: d.length, max: d[0] ? d[0].bytes : 0 };
        }
        else if (ext === '.dbc') {
            const d = P.dbc.parseDbc(text);
            const sig = d.messages.reduce((n, m) => n + m.signals.length, 0);
            a.metrics = { messages: d.messages.length, signals: sig, ecus: d.ecus.length, diagnostics: (d.diagnostics || []).length };
            for (const w of (d.diagnostics || []).slice(0, 10))
                a.warnings.push(w);
        }
        else if (['.ld', '.lds', '.ldscript', '.sct', '.icf'].includes(ext)) {
            const d = P.ld.parseLinkerScript(text);
            a.metrics = { regions: d.regions.length, sections: d.sections.length, symbols: d.symbols.length, asserts: d.asserts.length };
        }
        else if (ext === '.ldf') {
            const d = P.ldf.parseLdf(text);
            a.metrics = { signals: d.signals.length, frames: d.frames.length, schedules: d.schedules.length, encodings: d.encodings.length };
        }
        else if (['.hex', '.ihex', '.mot', '.srec', '.bin'].includes(ext)) {
            const d = P.hex.parseImage(buf, path.basename(file));
            a.metrics = { format: d.format, segments: d.segments.length, entry: d.entryPoint };
            a.warnings.push(...d.warnings);
        }
    }
    catch (e) {
        a.ok = false;
        a.error = String(e?.message || e);
    }
    return a;
}
function fmtNum(n) {
    return typeof n === 'number' ? n.toLocaleString() : String(n ?? '-');
}
function buildReport(items) {
    let md = '# EmbeddedMap Unified Memory Report\n\n';
    md += '## Artifact Index\n\n| File | Type | Size | Status | Key metrics |\n|---|---|---:|---|---|\n';
    for (const a of items) {
        md += `| ${a.file} | ${a.type} | ${fmtNum(a.size)} | ${a.ok ? 'ok' : 'ERROR'} | ${a.ok ? Object.entries(a.metrics).map(([k, v]) => `${k}=${fmtNum(v)}`).join(', ') : (a.error || '')} |\n`;
    }
    const elf = items.find((a) => a.ok && a.type === 'elf' && a.metrics.flash !== undefined);
    const map = items.find((a) => a.ok && a.type === 'map');
    const svd = items.find((a) => a.ok && a.type === 'svd');
    const su = items.find((a) => a.ok && a.type === 'su');
    const dbc = items.find((a) => a.ok && a.type === 'dbc');
    md += '\n## Memory Summary\n\n';
    if (elf)
        md += `- ELF flash: **${fmtNum(elf.metrics.flash)} B**, RAM: **${fmtNum(elf.metrics.ram)} B** (text ${fmtNum(elf.metrics.text)}, rodata ${fmtNum(elf.metrics.rodata)}, data ${fmtNum(elf.metrics.data)}, bss ${fmtNum(elf.metrics.bss)})\n`;
    if (map)
        md += `- Map regions: **${fmtNum(map.metrics.regions)}**, output sections: **${fmtNum(map.metrics.sections)}**, objects: **${fmtNum(map.metrics.objects)}**, symbols: **${fmtNum(map.metrics.symbols)}**\n`;
    if (svd)
        md += `- SVD ${svd.metrics.device}: **${fmtNum(svd.metrics.peripherals)}** peripherals, **${fmtNum(svd.metrics.registers)}** registers\n`;
    if (su)
        md += `- Stack usage: **${fmtNum(su.metrics.entries)}** entries, max frame **${fmtNum(su.metrics.max)} B**\n`;
    if (dbc)
        md += `- DBC: **${fmtNum(dbc.metrics.messages)}** messages, **${fmtNum(dbc.metrics.signals)}** signals, **${fmtNum(dbc.metrics.ecus)}** ECUs\n`;
    return md;
}
function crossArtifactSymbols(items) {
    const elfSyms = new Set();
    for (const a of items.filter((x) => x.ok && (x.type === 'elf' || x.type === 'a' || x.type === 'axf' || x.type === 'out'))) {
        try {
            const d = P.elf.parseElf(fs.readFileSync(a.abs));
            for (const s of d.symbols)
                if (s.name)
                    elfSyms.add(s.name);
        }
        catch { /* skip */ }
    }
    const out = [];
    for (const a of items.filter((x) => x.ok && x.type === 'map')) {
        try {
            const d = P.map.parseLinkerMap(fs.readFileSync(a.abs, 'utf8'));
            for (const s of d.symbols) {
                if (s.name && elfSyms.has(s.name))
                    out.push({ symbol: s.name, mapFile: a.file, elfFile: '' });
            }
        }
        catch { /* skip */ }
    }
    return out;
}
//# sourceMappingURL=suite.js.map