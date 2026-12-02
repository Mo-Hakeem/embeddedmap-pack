"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.parseStackUsage = parseStackUsage;
exports.parseCallGraph = parseCallGraph;
exports.computeWcss = computeWcss;
function parseStackUsage(text) {
    const entries = [];
    for (const raw of text.split(/\r?\n/)) {
        const line = raw.trim();
        if (!line)
            continue;
        // Format: file:line:col:func<tab>bytes<tab>kind
        const m = /^(.+?):(\d+):(\d+):([^\t]+)\t(\d+)\t(\S+)/.exec(line);
        if (m) {
            entries.push({
                file: m[1],
                line: parseInt(m[2], 10),
                func: m[4].trim(),
                bytes: parseInt(m[5], 10),
                kind: m[6],
            });
        }
    }
    return entries.sort((a, b) => b.bytes - a.bytes);
}
// Parses common call-graph text formats: "caller -> callee",
// "caller: callee1 callee2", "caller calls callee".
function parseCallGraph(text) {
    const edges = [];
    const seen = new Set();
    for (const raw of text.split(/\r?\n/)) {
        const line = raw.trim();
        if (!line || line.startsWith(';') || line.startsWith('#'))
            continue;
        const unq = (s) => s.replace(/^"|"$/g, '');
        let m = /^"?([A-Za-z_.$][\w.$ ]*)"?\s*->\s*"?([A-Za-z_.$][\w.$ ]*)"?/.exec(line);
        if (m) {
            pushEdge(edges, seen, unq(m[1]).trim(), unq(m[2]).trim());
            continue;
        }
        m = /^([A-Za-z_.$][\w.$]*)\s+calls?\s+([A-Za-z_.$][\w.$]*)/.exec(line);
        if (m) {
            pushEdge(edges, seen, m[1], m[2]);
            continue;
        }
        m = /^([A-Za-z_.$][\w.$]*)\s*:\s*(.+)$/.exec(line);
        if (m) {
            for (const c of m[2].split(/[\s,]+/)) {
                if (/^[A-Za-z_.$][\w.$]*$/.test(c))
                    pushEdge(edges, seen, m[1], c);
            }
        }
    }
    return edges;
}
function pushEdge(edges, seen, caller, callee) {
    if (caller === callee)
        return;
    const k = caller + '>' + callee;
    if (seen.has(k))
        return;
    seen.add(k);
    edges.push({ caller, callee });
}
// Worst-case stack consumption along the deepest call chain.
// ownBytes: func name -> own stack bytes. Returns func -> wcss bytes.
function computeWcss(ownBytes, edges) {
    const callees = new Map();
    for (const e of edges) {
        const arr = callees.get(e.caller);
        if (arr)
            arr.push(e.callee);
        else
            callees.set(e.caller, [e.callee]);
    }
    const memo = new Map();
    const visiting = new Set();
    const wcss = (f) => {
        const hit = memo.get(f);
        if (hit !== undefined)
            return hit;
        if (visiting.has(f))
            return ownBytes.get(f) ?? 0;
        visiting.add(f);
        let best = 0;
        for (const c of callees.get(f) ?? [])
            best = Math.max(best, wcss(c));
        visiting.delete(f);
        const v = (ownBytes.get(f) ?? 0) + best;
        memo.set(f, v);
        return v;
    };
    const out = new Map();
    for (const f of ownBytes.keys())
        out.set(f, wcss(f));
    return out;
}
//# sourceMappingURL=parser.js.map