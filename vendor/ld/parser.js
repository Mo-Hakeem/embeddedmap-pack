"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.parseLinkerScript = parseLinkerScript;
exports.serializeLinkerScript = serializeLinkerScript;
function evalSizeLiteral(raw) {
    const s = raw.trim();
    if (!s)
        return undefined;
    let i = 0;
    const skip = () => { while (i < s.length && /\s/.test(s[i]))
        i++; };
    const mult = (c) => ({ k: 1024, m: 1048576, g: 1073741824 }[c.toLowerCase()] ?? 1);
    function parsePrimary() {
        skip();
        let sign = 1;
        while (i < s.length && (s[i] === '+' || s[i] === '-')) {
            if (s[i] === '-')
                sign *= -1;
            i++;
            skip();
        }
        let base;
        if (s[i] === '(') {
            i++;
            base = parseExpr();
            skip();
            if (s[i] !== ')')
                return undefined;
            i++;
        }
        else {
            const m = /^(0x[0-9a-fA-F]+|0b[01]+|\d+(?:\.\d+)?)/.exec(s.slice(i));
            if (!m)
                return undefined;
            i += m[0].length;
            const str = m[0].toLowerCase();
            base = str.startsWith('0x') ? parseInt(str, 16) : str.startsWith('0b') ? parseInt(str.slice(2), 2) : parseFloat(str);
        }
        skip();
        if (i < s.length && /[KkMmGg]/.test(s[i])) {
            base = (base ?? 0) * mult(s[i]);
            i++;
        }
        return base === undefined ? undefined : base * sign;
    }
    function parseTerm() {
        let v = parsePrimary();
        if (v === undefined)
            return undefined;
        for (;;) {
            skip();
            const op = s[i];
            if (op !== '*' && op !== '/')
                break;
            i++;
            const r = parsePrimary();
            if (r === undefined || (op === '/' && r === 0))
                return undefined;
            v = op === '*' ? v * r : v / r;
        }
        return v;
    }
    function parseExpr() {
        let v = parseTerm();
        if (v === undefined)
            return undefined;
        for (;;) {
            skip();
            const op = s[i];
            if (op !== '+' && op !== '-')
                break;
            i++;
            const r = parseTerm();
            if (r === undefined)
                return undefined;
            v = op === '+' ? v + r : v - r;
        }
        return v;
    }
    const val = parseExpr();
    skip();
    return i === s.length && val !== undefined && Number.isFinite(val) ? val : undefined;
}
function stripBlockAndLineComments(text) {
    return text
        .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
        .replace(/\/\/.*$/gm, '')
        .replace(/^[ \t]*#[^\n]*/gm, '');
}
function parseKeilScatter(clean) {
    const regions = [];
    const sections = [];
    const lines = clean.split(/\r?\n/);
    let currentLoad = '';
    let currentSec = null;
    let depth = 0;
    for (const raw of lines) {
        const trimmed = raw.trim();
        if (!trimmed)
            continue;
        const openB = (trimmed.match(/\{/g) || []).length;
        const closeB = (trimmed.match(/\}/g) || []).length;
        if (depth === 0) {
            const lrM = /^(\S+)\s+(0x[0-9a-fA-F]+)\s*(?:(0x[0-9a-fA-F]+|[0-9]+[KkMmGg]?)\s*)?\{?/.exec(trimmed);
            if (lrM) {
                currentLoad = lrM[1];
                regions.push({
                    name: lrM[1],
                    attributes: 'LR',
                    originRaw: lrM[2],
                    origin: evalSizeLiteral(lrM[2]),
                    lengthRaw: lrM[3] || '',
                    length: lrM[3] ? evalSizeLiteral(lrM[3]) : undefined,
                });
            }
        }
        else if (depth === 1) {
            const erM = /^(\S+)\s+(0x[0-9a-fA-F]+|\+0x[0-9a-fA-F]+|\+[0-9xXa-fA-F]+)\s*(?:(EMPTY|FIXED|ZEROPAD|UNINIT|OVERLAY|ALIGN\s+\S+)\s*)?(0x[0-9a-fA-F]+|[0-9]+[KkMmGg]?)?/.exec(trimmed);
            if (erM && !trimmed.startsWith('}')) {
                currentSec = {
                    name: erM[1],
                    flags: erM[3] ? erM[3].trim() : '',
                    vmaRegion: currentLoad,
                    lmaRegion: currentLoad,
                    inputs: [],
                    symbols: [],
                };
                sections.push(currentSec);
            }
        }
        else if (depth >= 2 && currentSec && !trimmed.startsWith('}')) {
            currentSec.inputs.push(trimmed);
        }
        depth = Math.max(0, depth + openB - closeB);
        if (closeB > 0 && depth <= 1)
            currentSec = null;
        if (depth === 0)
            currentLoad = '';
    }
    return { regions, sections, symbols: [], asserts: [] };
}
function parseIarIcf(clean) {
    const regions = [];
    const sections = [];
    const symbols = [];
    const lines = clean.split(/\r?\n/);
    for (const raw of lines) {
        const trimmed = raw.trim();
        if (!trimmed)
            continue;
        const regM = /^define\s+region\s+([A-Za-z_][A-Za-z0-9_]*)\s*=\s*mem:\[from\s+(0x[0-9a-fA-F']+)\s+(?:to\s+(0x[0-9a-fA-F']+)|size\s+(0x[0-9a-fA-F']+|[0-9]+[KkMmGg]?))\]/i.exec(trimmed);
        if (regM) {
            const orgStr = regM[2].replace(/'/g, '');
            const org = evalSizeLiteral(orgStr);
            let lenRaw = regM[4] ? regM[4].replace(/'/g, '') : '';
            let len = lenRaw ? evalSizeLiteral(lenRaw) : undefined;
            if (!len && regM[3] && org !== undefined) {
                const end = evalSizeLiteral(regM[3].replace(/'/g, ''));
                if (end !== undefined && end >= org) {
                    len = end - org + 1;
                    lenRaw = '0x' + len.toString(16).toUpperCase();
                }
            }
            regions.push({ name: regM[1], attributes: '', originRaw: orgStr, origin: org, lengthRaw: lenRaw || (regM[3] || ''), length: len });
            continue;
        }
        const symM = /^define\s+symbol\s+([A-Za-z_][A-Za-z0-9_]*)\s*=\s*([^;]+);/.exec(trimmed);
        if (symM) {
            symbols.push({ name: symM[1], expr: symM[2].trim(), provide: false });
        }
    }
    const extractBlocks = (startRe) => {
        const out = [];
        const re = new RegExp(startRe.source, 'gi');
        let m;
        while ((m = re.exec(clean)) !== null) {
            const open = clean.indexOf('{', m.index);
            if (open === -1)
                continue;
            let depth = 0;
            let j = open;
            for (; j < clean.length; j++) {
                if (clean[j] === '{')
                    depth++;
                else if (clean[j] === '}') {
                    depth--;
                    if (depth === 0)
                        break;
                }
            }
            if (depth !== 0)
                continue;
            out.push({ name: m[1], body: clean.slice(open + 1, j) });
            re.lastIndex = j + 1;
        }
        return out;
    };
    for (const b of extractBlocks(/define\s+block\s+([A-Za-z_][A-Za-z0-9_]*)\s*\{/g)) {
        const inputs = [];
        const secRe = /section\s+[`'"]?([^\s`'"]+)[`'"]?/g;
        let sm;
        while ((sm = secRe.exec(b.body)) !== null)
            inputs.push(sm[1]);
        sections.push({ name: b.name, flags: '', vmaRegion: '', lmaRegion: '', inputs, symbols: [] });
    }
    for (const p of extractBlocks(/place\s+(?:in|at)\s+([A-Za-z_][A-Za-z0-9_]*)\s*\{/g)) {
        const inputs = [];
        const itemRe = /(?:block|section)\s+[`'"]?([^\s`'"]+)[`'"]?/g;
        let sm;
        while ((sm = itemRe.exec(p.body)) !== null)
            inputs.push(sm[1]);
        sections.push({ name: 'place in ' + p.name, flags: '', vmaRegion: p.name, lmaRegion: '', inputs, symbols: [] });
    }
    return { regions, sections, symbols, asserts: [] };
}
function parseLinkerScript(text) {
    const clean = stripBlockAndLineComments(text);
    if (/define\s+(?:symbol|region|memory|block)\b/i.test(clean) && /\bplace\s+(?:in|at)\b/i.test(clean)) {
        return parseIarIcf(clean);
    }
    if (/^\s*LR_\w+\s+0x[0-9a-fA-F]+/m.test(clean) && !/\bMEMORY\b/.test(clean)) {
        return parseKeilScatter(clean);
    }
    const lines = clean.split(/\r?\n/);
    let entry;
    const regions = [];
    const sections = [];
    const symbols = [];
    const asserts = [];
    let inBlock = null;
    let braceDepth = 0;
    let currentSec = null;
    for (let i = 0; i < lines.length; i++) {
        const trimmed = lines[i].trim();
        if (!trimmed)
            continue;
        const openBraces = (trimmed.match(/\{/g) || []).length;
        const closeBraces = (trimmed.match(/\}/g) || []).length;
        if (braceDepth === 0) {
            const entryM = /^ENTRY\s*\(\s*([A-Za-z_][A-Za-z0-9_]*)\s*\)/.exec(trimmed);
            if (entryM) {
                entry = entryM[1];
            }
            else if (/^MEMORY\b/.test(trimmed)) {
                inBlock = 'MEMORY';
            }
            else if (/^SECTIONS\b/.test(trimmed)) {
                inBlock = 'SECTIONS';
            }
            else {
                const assertM = /^ASSERT\s*\(\s*(.+?)\s*,\s*"([^"]*)"\s*\)/.exec(trimmed);
                if (assertM) {
                    asserts.push({ condition: assertM[1], message: assertM[2] });
                }
                else {
                    const provM = /^(PROVIDE(?:_HIDDEN)?)\s*\(\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*([^;)]+)\)/.exec(trimmed);
                    if (provM) {
                        symbols.push({ name: provM[2], expr: provM[3].trim(), provide: true });
                    }
                    else {
                        const assignM = /^([A-Za-z_][A-Za-z0-9_]*)\s*=\s*([^;]+);?/.exec(trimmed);
                        if (assignM) {
                            symbols.push({ name: assignM[1], expr: assignM[2].trim(), provide: false });
                        }
                    }
                }
            }
        }
        else if (inBlock === 'MEMORY' && braceDepth === 1) {
            const memM = /^([A-Za-z_][A-Za-z0-9_]*)\s*(?:\(([^)]*)\))?\s*:\s*(.+)$/.exec(trimmed);
            if (memM) {
                const rest = memM[3];
                const orgM = /\b(?:ORIGIN|org|o)\s*=\s*([^,]+)/i.exec(rest);
                const lenM = /\b(?:LENGTH|len|l)\s*=\s*([^,\n}]+)/i.exec(rest);
                const originRaw = orgM ? orgM[1].trim() : '';
                const lengthRaw = lenM ? lenM[1].trim() : '';
                regions.push({
                    name: memM[1],
                    attributes: memM[2] ? memM[2].trim() : '',
                    originRaw,
                    origin: evalSizeLiteral(originRaw),
                    lengthRaw,
                    length: evalSizeLiteral(lengthRaw),
                });
            }
        }
        else if (inBlock === 'SECTIONS') {
            if (braceDepth === 1) {
                // Single-line form: .name [(flags)] [addr] : [AT(addr)] { inputs } [> region] [AT> region]
                const inlineM = /^(\.[A-Za-z0-9_.*-]+|\/DISCARD\/|[A-Za-z_][A-Za-z0-9_.$]*)\s*(?:\(([^)]*)\))?\s*(?:([^\s:{][^:{]*?)\s+)?:\s*(?:AT\s*\(([^)]*)\)\s*)?\{(.*)\}\s*(?:>\s*([A-Za-z_][A-Za-z0-9_]*))?\s*(?:AT\s*>\s*([A-Za-z_][A-Za-z0-9_]*))?/.exec(trimmed);
                if (inlineM && trimmed.includes('}')) {
                    currentSec = {
                        name: inlineM[1],
                        flags: inlineM[2] ? inlineM[2].trim() : '',
                        vmaRegion: inlineM[6] || '',
                        lmaRegion: inlineM[7] || '',
                        vmaAddr: inlineM[3] ? inlineM[3].trim() : undefined,
                        lmaAddr: inlineM[4] ? inlineM[4].trim() : undefined,
                        inputs: [],
                        symbols: [],
                    };
                    sections.push(currentSec);
                    const inner = inlineM[5];
                    const symIM = /^(?:PROVIDE(?:_HIDDEN)?\s*\(\s*)?([A-Za-z_][A-Za-z0-9_]*)\s*=/.exec(inner.trim());
                    if (symIM) {
                        currentSec.symbols.push(symIM[1]);
                    }
                    else if (inner.includes('*(') || /\bKEEP\b/.test(inner) || inner.includes('. =') || inner.includes('.=')) {
                        currentSec.inputs.push(inner.trim());
                    }
                    if (braceDepth + openBraces - closeBraces <= 1) {
                        currentSec = null;
                    }
                }
                else {
                    const secM = /^(\.[A-Za-z0-9_.*-]+|\/DISCARD\/|[A-Za-z_][A-Za-z0-9_.$]*)\s*(?:\(([^)]*)\))?\s*(?:([^\s:][^:{]*?)\s+)?:\s*(?:AT\s*\(([^)]*)\))?(?:\s*>\s*([A-Za-z_][A-Za-z0-9_]*))?(?:\s*AT\s*>\s*([A-Za-z_][A-Za-z0-9_]*))?/.exec(trimmed);
                    if (secM) {
                        currentSec = {
                            name: secM[1],
                            flags: secM[2] ? secM[2].trim() : '',
                            vmaRegion: secM[5] || '',
                            lmaRegion: secM[6] || '',
                            vmaAddr: secM[3] ? secM[3].trim() : undefined,
                            lmaAddr: secM[4] ? secM[4].trim() : undefined,
                            inputs: [],
                            symbols: [],
                        };
                        sections.push(currentSec);
                    }
                    else {
                        const assertM = /^ASSERT\s*\(\s*(.+?)\s*,\s*"([^"]*)"\s*\)/.exec(trimmed);
                        if (assertM) {
                            asserts.push({ condition: assertM[1], message: assertM[2] });
                        }
                    }
                }
            }
            else if (braceDepth >= 2 && currentSec) {
                if (trimmed.startsWith('}')) {
                    const redir = /\}(?:\s*>\s*([A-Za-z_][A-Za-z0-9_]*))?(?:\s*AT\s*>\s*([A-Za-z_][A-Za-z0-9_]*))?/.exec(trimmed);
                    if (redir) {
                        if (redir[1])
                            currentSec.vmaRegion = redir[1];
                        if (redir[2])
                            currentSec.lmaRegion = redir[2];
                    }
                    if (braceDepth + openBraces - closeBraces <= 1) {
                        currentSec = null;
                    }
                }
                else {
                    const symM = /^(?:PROVIDE(?:_HIDDEN)?\s*\(\s*)?([A-Za-z_][A-Za-z0-9_]*)\s*=/.exec(trimmed);
                    if (symM) {
                        currentSec.symbols.push(symM[1]);
                    }
                    else if (trimmed.includes('*(') || trimmed.startsWith('KEEP') || trimmed.startsWith('SORT') || trimmed.startsWith('. =') || trimmed.startsWith('.=')) {
                        currentSec.inputs.push(trimmed);
                    }
                }
            }
        }
        braceDepth = Math.max(0, braceDepth + openBraces - closeBraces);
        if (closeBraces > 0 && braceDepth === 0) {
            inBlock = null;
            currentSec = null;
        }
    }
    return { entry, regions, sections, symbols, asserts };
}
function serializeLinkerScript(d) {
    const lines = [];
    if (d.entry) {
        lines.push(`ENTRY(${d.entry})`);
        lines.push('');
    }
    for (const s of d.symbols) {
        if (s.provide) {
            lines.push(`PROVIDE(${s.name} = ${s.expr});`);
        }
        else {
            lines.push(`${s.name} = ${s.expr};`);
        }
    }
    if (d.symbols.length)
        lines.push('');
    if (d.regions.length) {
        lines.push('MEMORY');
        lines.push('{');
        for (const r of d.regions) {
            const attr = r.attributes ? ` (${r.attributes})` : '';
            lines.push(`  ${r.name}${attr} : ORIGIN = ${r.originRaw}, LENGTH = ${r.lengthRaw}`);
        }
        lines.push('}');
        lines.push('');
    }
    if (d.sections.length) {
        lines.push('SECTIONS');
        lines.push('{');
        for (const s of d.sections) {
            const flg = s.flags ? ` (${s.flags})` : '';
            const vmaAddr = s.vmaAddr ? ` ${s.vmaAddr}` : '';
            const lmaAddr = s.lmaAddr ? ` AT(${s.lmaAddr})` : '';
            lines.push(`  ${s.name}${flg}${vmaAddr} :${lmaAddr}`);
            lines.push('  {');
            for (const inp of s.inputs) {
                lines.push(`    ${inp}`);
            }
            for (const sym of s.symbols) {
                lines.push(`    ${sym} = .;`);
            }
            const vma = s.vmaRegion ? ` > ${s.vmaRegion}` : '';
            const lma = s.lmaRegion ? ` AT> ${s.lmaRegion}` : '';
            lines.push(`  }${vma}${lma}`);
            lines.push('');
        }
        lines.push('}');
        lines.push('');
    }
    for (const a of d.asserts) {
        lines.push(`ASSERT(${a.condition}, "${a.message}")`);
    }
    return lines.join('\n');
}
//# sourceMappingURL=parser.js.map