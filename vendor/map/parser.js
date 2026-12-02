"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.parseLinkerMap = parseLinkerMap;
const demangle_1 = require("./demangle");
function parseHex(s) {
    return parseInt(s, 16);
}
function findRegion(regions, addr) {
    for (const r of regions) {
        if (r.name === '*default*')
            continue;
        if (addr >= r.origin && addr < r.origin + r.length) {
            return r.name;
        }
    }
    return '';
}
function classifyBucket(outName, inName) {
    const i = inName.toLowerCase();
    if (i.startsWith('.rodata') || i.startsWith('.const'))
        return 'rodata';
    if (i.startsWith('.text') || i.startsWith('.isr_vector') || i.startsWith('.intvecs') || i.startsWith('.resetvecs') || i.startsWith('.fixed_vectors') || i.startsWith('.application_vectors') || i.startsWith('.init') || i.startsWith('.fini') || i.includes('_code'))
        return 'text';
    if (i.startsWith('.data') || i.startsWith('.cinit') || i.startsWith('.pinit') || i.startsWith('.ram_from_'))
        return 'data';
    if (i.startsWith('.bss') || i.startsWith('.ebss') || i === 'common' || i.startsWith('.noinit') || i.startsWith('.stack') || i.startsWith('.heap') || i.startsWith('.esysmem'))
        return 'bss';
    const o = outName.toLowerCase();
    if (o.startsWith('.rodata') || o.startsWith('.const'))
        return 'rodata';
    if (o.startsWith('.text') || o.includes('readonly') || o.includes('vectors') || o.startsWith('.intvecs') || o.startsWith('.resetvecs'))
        return 'text';
    if (o.startsWith('.data') || o.startsWith('.cinit') || o.startsWith('.pinit') || o.includes('ram_from_'))
        return 'data';
    if (o.startsWith('.bss') || o.startsWith('.ebss') || o.includes('zero') || o.includes('noinit') || o.includes('stack') || o.includes('heap'))
        return 'bss';
    return 'other';
}
function isAllocatableOutputSection(sec) {
    if (sec.size === 0)
        return false;
    if (sec.name.startsWith('.debug_') || sec.name === '.comment' || sec.name === '.ARM.attributes')
        return false;
    return true;
}
function buildObjectSummaries(outputSections) {
    const objMap = new Map();
    for (const sec of outputSections) {
        if (!isAllocatableOutputSection(sec))
            continue;
        for (const inp of sec.inputs) {
            if (inp.size === 0 || inp.isFill || inp.file === '*fill*')
                continue;
            const bucket = classifyBucket(sec.name, inp.name);
            const key = inp.file;
            let obj = objMap.get(key);
            if (!obj) {
                obj = { file: key, text: 0, rodata: 0, data: 0, bss: 0, other: 0, total: 0, count: 0 };
                objMap.set(key, obj);
            }
            obj[bucket] += inp.size;
            obj.total += inp.size;
            obj.count += 1;
        }
    }
    return Array.from(objMap.values()).sort((a, b) => b.total - a.total);
}
function parseTiMap(lines) {
    const regions = [];
    const outputSections = [];
    const symbols = [];
    let phase = 'none';
    let currentOut = null;
    let pendingOutName = null;
    for (let i = 0; i < lines.length; i++) {
        const raw = lines[i];
        const trimmed = raw.trim();
        if (trimmed === 'MEMORY CONFIGURATION') {
            phase = 'memory';
            continue;
        }
        if (trimmed === 'SECTION ALLOCATION MAP') {
            phase = 'sections';
            currentOut = null;
            pendingOutName = null;
            continue;
        }
        if (trimmed.startsWith('GLOBAL SYMBOLS: SORTED ALPHABETICALLY')) {
            phase = 'symbols';
            continue;
        }
        if (trimmed.startsWith('GLOBAL SYMBOLS: SORTED BY') ||
            trimmed === 'SEGMENT ALLOCATION MAP' ||
            trimmed.startsWith('MODULE SUMMARY')) {
            phase = 'none';
            continue;
        }
        if (!trimmed || /^[-=]+$/.test(trimmed))
            continue;
        if (phase === 'memory') {
            if (/^name\s+origin\s+length/i.test(trimmed))
                continue;
            const m = /^\s*([A-Za-z_.$][A-Za-z0-9_.$]*)\s+([0-9a-fA-F]{8,16})\s+([0-9a-fA-F]{8,16})\s+([0-9a-fA-F]{8,16})\s+([0-9a-fA-F]{8,16})(?:\s+([RWXI\s]+?))?(?:\s+[0-9a-fA-F]+)?\s*$/.exec(raw);
            if (m) {
                regions.push({
                    name: m[1],
                    origin: parseHex(m[2]),
                    length: parseHex(m[3]),
                    used: parseHex(m[4]),
                    attributes: (m[6] || '').replace(/\s+/g, ''),
                });
            }
            continue;
        }
        if (phase === 'sections') {
            if (/^output\s+attributes/i.test(trimmed) || /^section\s+page\s+origin/i.test(trimmed))
                continue;
            // Output section on one line: .text   0   000000f0   00002340   ...
            const outM = /^([A-Za-z_.$][A-Za-z0-9_.*$-]*)\s+(\d+)\s+([0-9a-fA-F]{8,16})\s+([0-9a-fA-F]{8,16})(?:\s+(.*))?$/.exec(raw);
            if (outM) {
                const addr = parseHex(outM[3]);
                const size = parseHex(outM[4]);
                currentOut = {
                    name: outM[1],
                    addr,
                    size,
                    region: findRegion(regions, addr),
                    inputs: [],
                };
                outputSections.push(currentOut);
                pendingOutName = null;
                continue;
            }
            // Wrapped output section name at col 0
            if (/^([A-Za-z_.$][A-Za-z0-9_.*$-]*)\s*$/.test(raw)) {
                pendingOutName = trimmed;
                continue;
            }
            // Continuation of wrapped output section:    0    000000f0    00002340
            if (pendingOutName) {
                const contM = /^\s+(\d+)\s+([0-9a-fA-F]{8,16})\s+([0-9a-fA-F]{8,16})(?:\s+(.*))?$/.exec(raw);
                if (contM) {
                    const addr = parseHex(contM[2]);
                    const size = parseHex(contM[3]);
                    currentOut = {
                        name: pendingOutName,
                        addr,
                        size,
                        region: findRegion(regions, addr),
                        inputs: [],
                    };
                    outputSections.push(currentOut);
                    pendingOutName = null;
                    continue;
                }
                pendingOutName = null;
            }
            // Input section line:     000000f0    00000410     driverlib.a : dl_gpio.o (.text.DL_GPIO_init)
            const inM = /^\s+([0-9a-fA-F]{8,16})\s+([0-9a-fA-F]{8,16})\s+(.+)$/.exec(raw);
            if (inM && currentOut) {
                const addr = parseHex(inM[1]);
                const size = parseHex(inM[2]);
                const desc = inM[3].trim();
                if (desc.startsWith('--HOLE--')) {
                    currentOut.inputs.push({ name: '*fill*', addr, size, file: '*fill*', isFill: true, symbols: [] });
                }
                else {
                    // Match: "archive.a : member.o (.sec)" or "file.o (.sec)" or "(.common:sym)"
                    const parM = /^(.*)\s*\(([^()]*)\)\s*$/.exec(desc);
                    let file = parM ? parM[1].trim() : desc;
                    const secName = parM ? parM[2].trim() : currentOut.name;
                    if (/\s+:\s+/.test(file)) {
                        file = file.replace(/\s+:\s+/, '(') + ')';
                    }
                    if (!file)
                        file = currentOut.name;
                    currentOut.inputs.push({ name: secName, addr, size, file, isFill: false, symbols: [] });
                }
            }
            continue;
        }
        if (phase === 'symbols') {
            if (/^address\s+name/i.test(trimmed))
                continue;
            const symM = /^\s*([0-9a-fA-F]{8,16})\s+(.+?)\s*$/.exec(raw);
            if (symM) {
                const addr = parseHex(symM[1]);
                const name = symM[2].trim();
                const sec = outputSections.find((s) => s.size > 0 && addr >= s.addr && addr < s.addr + s.size);
                symbols.push({
                    name,
                    addr,
                    section: sec ? sec.name : '',
                    file: '',
                    size: 0,
                });
            }
        }
    }
    return {
        regions,
        outputSections,
        objects: buildObjectSummaries(outputSections),
        symbols,
        discarded: [],
        archiveMembers: [],
        crossRefs: [],
        discardedBytes: 0,
    };
}
function parseHexClean(s) {
    return parseInt(s.replace(/['H\s]/gi, ''), 16);
}
function parseIarMap(lines) {
    const regions = [];
    const outputSections = [];
    const symbols = [];
    let phase = 'none';
    let currentOut = null;
    for (const raw of lines) {
        const trimmed = raw.trim();
        if (trimmed.startsWith('*** PLACEMENT SUMMARY')) {
            phase = 'placement';
            continue;
        }
        if (trimmed.startsWith('*** ENTRY LIST')) {
            phase = 'entry';
            continue;
        }
        if (trimmed.startsWith('*** ')) {
            phase = 'none';
            continue;
        }
        if (!trimmed || /^[-=]+$/.test(trimmed))
            continue;
        if (phase === 'placement') {
            // Region hint: "P1":  place in [from 0x08000000 to 0x0803ffff] { ... };
            const regM = /^"([^"]+)"\s*:\s*place\s+in\s+\[from\s+(0x[0-9a-fA-F']+)\s+to\s+(0x[0-9a-fA-F']+)\]/i.exec(trimmed);
            if (regM) {
                const start = parseHexClean(regM[2]);
                const end = parseHexClean(regM[3]);
                if (end >= start) {
                    regions.push({ name: regM[1], origin: start, length: end - start + 1, attributes: '', used: 0 });
                }
                continue;
            }
            // Group header: "P1":                                         0x4a20
            const grpM = /^"([^"]+)"\s*:\s*(0x[0-9a-fA-F']+)?\s*$/.exec(trimmed);
            if (grpM) {
                currentOut = {
                    name: grpM[1],
                    addr: 0,
                    size: grpM[2] ? parseHexClean(grpM[2]) : 0,
                    region: grpM[1],
                    inputs: [],
                };
                outputSections.push(currentOut);
                continue;
            }
            // Input section: .text  ro code  0x08000180  0x1200  main.o [1]
            const inM = /^\s*(\S+)\s+(ro code|ro data|ro|const|rw data|rw|noinit|zero|uninit|inited)\s+(0x[0-9a-fA-F']+)\s+(0x[0-9a-fA-F']+)\s+(.+)$/i.exec(raw);
            if (inM) {
                const addr = parseHexClean(inM[3]);
                const size = parseHexClean(inM[4]);
                const obj = inM[5].replace(/\s+\[\d+\]\s*$/, '').trim();
                if (!currentOut) {
                    currentOut = { name: inM[1], addr, size: 0, region: findRegion(regions, addr), inputs: [] };
                    outputSections.push(currentOut);
                }
                else if (currentOut.addr === 0) {
                    currentOut.addr = addr;
                }
                currentOut.inputs.push({ name: inM[1], addr, size, file: obj, isFill: false, symbols: [] });
                continue;
            }
            // Fill line: -  0x08001580  0x4  <fill>
            const fillM = /^\s*-\s+(0x[0-9a-fA-F']+)\s+(0x[0-9a-fA-F']+)\s+<fill>/i.exec(raw);
            if (fillM && currentOut) {
                currentOut.inputs.push({
                    name: '*fill*',
                    addr: parseHexClean(fillM[1]),
                    size: parseHexClean(fillM[2]),
                    file: '*fill*',
                    isFill: true,
                    symbols: [],
                });
            }
            continue;
        }
        if (phase === 'entry') {
            const symM = /^\s*(.+?)\s+(0x[0-9a-fA-F']+)\s+(0x[0-9a-fA-F']+)?\s+(?:Code|Data)\s+\S+\s+(.+)$/i.exec(raw);
            if (symM) {
                const addr = parseHexClean(symM[2]);
                const size = symM[3] ? parseHexClean(symM[3]) : 0;
                const file = symM[4].replace(/\s+\[\d+\]\s*$/, '').trim();
                symbols.push({ name: symM[1].trim(), addr, size, section: '', file });
            }
        }
    }
    for (const r of regions) {
        const grp = outputSections.find((s) => s.name === r.name);
        if (grp)
            r.used = grp.size;
    }
    return {
        regions,
        outputSections,
        objects: buildObjectSummaries(outputSections),
        symbols,
        discarded: [],
        archiveMembers: [],
        crossRefs: [],
        discardedBytes: 0,
    };
}
function parseKeilMap(lines) {
    const regions = [];
    const outputSections = [];
    const symbols = [];
    let phase = 'none';
    let currentOut = null;
    for (const raw of lines) {
        const trimmed = raw.trim();
        if (trimmed.startsWith('Memory Map of the image')) {
            phase = 'memmap';
            continue;
        }
        if (trimmed === 'Global Symbols' || trimmed === 'Local Symbols') {
            phase = 'symbols';
            continue;
        }
        if (trimmed.startsWith('Image component sizes') || trimmed.startsWith('Section Cross References')) {
            phase = 'none';
            continue;
        }
        if (!trimmed)
            continue;
        if (phase === 'memmap') {
            const execM = /Execution Region\s+(\S+)\s+\([^)]*Exec base:\s*(0x[0-9a-fA-F]+),\s*Load base:\s*(0x[0-9a-fA-F]+),\s*Size:\s*(0x[0-9a-fA-F]+),\s*Max:\s*(0x[0-9a-fA-F]+)/i.exec(trimmed);
            if (execM) {
                const origin = parseHex(execM[2]);
                const lma = parseHex(execM[3]);
                const size = parseHex(execM[4]);
                const max = parseHex(execM[5]);
                // Keil "Max" is a max address; 0xffffffff (and near-top values) are
                // sentinel/unbounded, so fall back to the region size.
                const length = max >= 0xfffffff0 ? size : Math.max(0, max - origin + 1);
                regions.push({ name: execM[1], origin, length, attributes: '', used: size });
                currentOut = { name: execM[1], addr: origin, size, lma: lma !== origin ? lma : undefined, region: execM[1], inputs: [] };
                outputSections.push(currentOut);
                continue;
            }
            // Input: 0x08000188   0x08000188   0x00000008   Code   RO   1234  * .text  main.o
            const inM = /^\s*(0x[0-9a-fA-F]+)\s+(0x[0-9a-fA-F]+)\s+(0x[0-9a-fA-F]+)\s+(Code|Data|Zero|XO)\s+(RO|RW|ZI|XO|Ven|AT|PI)\s+\d+\s+\*?\s*(\S+)\s+(.+)$/i.exec(raw);
            if (inM && currentOut) {
                currentOut.inputs.push({
                    name: inM[6],
                    addr: parseHex(inM[1]),
                    size: parseHex(inM[3]),
                    file: inM[7].trim(),
                    isFill: false,
                    symbols: [],
                });
                continue;
            }
            const padM = /^\s*(0x[0-9a-fA-F]+)\s+(?:0x[0-9a-fA-F]+)\s+(0x[0-9a-fA-F]+)\s+PAD\b/i.exec(raw);
            if (padM && currentOut) {
                currentOut.inputs.push({ name: '*fill*', addr: parseHex(padM[1]), size: parseHex(padM[2]), file: '*fill*', isFill: true, symbols: [] });
            }
            continue;
        }
        if (phase === 'symbols') {
            const symM = /^\s*(\S+)\s+(0x[0-9a-fA-F]+)\s+(?:Thumb Code|ARM Code|Data|Number)\s+(\d+)\s+(.+)$/i.exec(raw);
            if (symM) {
                symbols.push({
                    name: symM[1],
                    addr: parseHex(symM[2]),
                    size: parseInt(symM[3], 10),
                    section: '',
                    file: symM[4].trim(),
                });
            }
        }
    }
    return {
        regions,
        outputSections,
        objects: buildObjectSummaries(outputSections),
        symbols,
        discarded: [],
        archiveMembers: [],
        crossRefs: [],
        discardedBytes: 0,
    };
}
function parseMsvcMap(lines) {
    const outputSections = [];
    const symbols = [];
    const sectionIndex = new Map();
    let baseAddr = 0;
    for (const raw of lines) {
        const trimmed = raw.trim();
        const baseM = /Preferred load address is\s+([0-9a-fA-F]+)/i.exec(trimmed);
        if (baseM) {
            baseAddr = parseHex(baseM[1]);
            continue;
        }
        // Section: 0001:00000000 00012340H .text$mn                CODE
        const secM = /^\s*([0-9a-fA-F]{4}):([0-9a-fA-F]{8})\s+([0-9a-fA-F]+)H\s+(\S+)\s+(\S+)/i.exec(raw);
        if (secM) {
            // PE section index (secM[1]) selects a distinct section; offsets are
            // section-relative so identical offsets across indices would collide.
            const idx = sectionIndex.get(secM[1]) ?? sectionIndex.size;
            sectionIndex.set(secM[1], idx);
            const addr = baseAddr + parseHex(secM[2]) + idx * 0x100000000;
            const size = parseHex(secM[3]);
            outputSections.push({ name: secM[4], addr, size, region: `${secM[1]}:${secM[5]}`, inputs: [] });
            continue;
        }
        // Public symbol: 0001:00000010    _main                         0000000140001010 f     main.obj
        const symM = /^\s*[0-9a-fA-F]{4}:[0-9a-fA-F]{8}\s+(\S+)\s+([0-9a-fA-F]{8,16})\s+(?:f\s+|i\s+)*(\S+)\s*$/i.exec(raw);
        if (symM) {
            symbols.push({ name: symM[1], addr: parseHex(symM[2]), size: 0, section: '', file: symM[3] });
        }
    }
    return {
        regions: [],
        outputSections,
        objects: buildObjectSummaries(outputSections),
        symbols,
        discarded: [],
        archiveMembers: [],
        crossRefs: [],
        discardedBytes: 0,
    };
}
function parseLinkerMapImpl(text) {
    if (text.includes('SECTION ALLOCATION MAP')) {
        return parseTiMap(text.split(/\r?\n/));
    }
    if (text.includes('*** PLACEMENT SUMMARY')) {
        return parseIarMap(text.split(/\r?\n/));
    }
    if (text.includes('Memory Map of the image')) {
        return parseKeilMap(text.split(/\r?\n/));
    }
    if (text.includes('Preferred load address is') || /Start\s+Length\s+Name\s+Class/.test(text)) {
        return parseMsvcMap(text.split(/\r?\n/));
    }
    const gnuMarkers = [
        'Linker script and memory map',
        'Memory Configuration',
        'Cross Reference Table',
        'Archive member included',
        'As-needed library included',
        'Allocating common symbols',
        'Discarded input sections',
        '/DISCARD/',
        '.text',
        '.data',
        'LOAD ',
    ];
    if (!gnuMarkers.some((m) => text.includes(m))) {
        return {
            regions: [],
            outputSections: [],
            objects: [],
            symbols: [],
            discarded: [],
            archiveMembers: [],
            crossRefs: [],
            discardedBytes: 0,
            warning: 'Unsupported linker map format. Supported formats: GNU LD, TI ARM Clang, IAR ILINK, Keil/armlink, MSVC.',
        };
    }
    const lines = text.split(/\r?\n/);
    const regions = [];
    const outputSections = [];
    const symbols = [];
    const discarded = [];
    const archiveMembers = [];
    const crossRefs = [];
    let phase = 'none';
    let currentOut = null;
    let currentIn = null;
    let pendingSectionName = null;
    let pendingArchiveMember = null;
    let currentXref = null;
    for (let i = 0; i < lines.length; i++) {
        const raw = lines[i];
        const trimmed = raw.trim();
        if (trimmed === 'Archive member included to satisfy reference by file (symbol)' ||
            trimmed === 'As-needed library included to satisfy reference by file (symbol)') {
            phase = 'archive';
            pendingArchiveMember = null;
            continue;
        }
        if (trimmed === 'Allocating common symbols') {
            phase = 'common';
            pendingSectionName = null;
            continue;
        }
        if (trimmed === 'Discarded input sections') {
            phase = 'discarded';
            pendingSectionName = null;
            continue;
        }
        if (trimmed === 'Memory Configuration') {
            phase = 'memory';
            continue;
        }
        if (trimmed === 'Linker script and memory map') {
            phase = 'map';
            currentOut = null;
            currentIn = null;
            pendingSectionName = null;
            continue;
        }
        if (trimmed === 'Cross Reference Table') {
            phase = 'xref';
            currentXref = null;
            continue;
        }
        if (!trimmed)
            continue;
        if (phase === 'memory') {
            if (trimmed.startsWith('Name'))
                continue;
            const m = /^(\S+)\s+(0x[0-9a-fA-F]+)\s+(0x[0-9a-fA-F]+)(?:\s+(\S+))?/.exec(trimmed);
            if (m) {
                regions.push({
                    name: m[1],
                    origin: parseHex(m[2]),
                    length: parseHex(m[3]),
                    attributes: m[4] || '',
                    used: 0,
                });
            }
            continue;
        }
        if (phase === 'archive') {
            if (!raw.startsWith(' ') && !raw.startsWith('\t')) {
                const sameLine = /^(\S+)\s+(\S+\s+\([^)]+\))$/.exec(trimmed);
                if (sameLine) {
                    const refM = /^(\S+)\s+\(([^)]+)\)$/.exec(sameLine[2]);
                    archiveMembers.push({
                        member: sameLine[1],
                        referencedBy: refM ? refM[1] : sameLine[2],
                        symbol: refM ? refM[2] : '',
                    });
                    pendingArchiveMember = null;
                }
                else {
                    pendingArchiveMember = trimmed;
                }
            }
            else if (pendingArchiveMember) {
                const refM = /^(\S+)\s+\(([^)]+)\)$/.exec(trimmed);
                archiveMembers.push({
                    member: pendingArchiveMember,
                    referencedBy: refM ? refM[1] : trimmed,
                    symbol: refM ? refM[2] : '',
                });
                pendingArchiveMember = null;
            }
            continue;
        }
        if (phase === 'discarded') {
            // Single-line:  .text.foo   0x00000000   0x14 file.o
            const single = /^\s*(\S+)\s+(0x[0-9a-fA-F]+)\s+(0x[0-9a-fA-F]+)\s+(.+)$/.exec(raw);
            if (single) {
                discarded.push({
                    name: single[1],
                    size: parseHex(single[3]),
                    file: single[4].trim(),
                });
                pendingSectionName = null;
                continue;
            }
            // Wrapped first line:  .text.very_long_name
            if (/^\s+\S+$/.test(raw)) {
                pendingSectionName = trimmed;
                continue;
            }
            // Wrapped second line:                 0x00000000       0x14 file.o
            if (pendingSectionName) {
                const cont = /^\s+(0x[0-9a-fA-F]+)\s+(0x[0-9a-fA-F]+)\s+(.+)$/.exec(raw);
                if (cont) {
                    discarded.push({
                        name: pendingSectionName,
                        size: parseHex(cont[2]),
                        file: cont[3].trim(),
                    });
                }
                pendingSectionName = null;
            }
            continue;
        }
        if (phase === 'common') {
            if (trimmed.startsWith('Common symbol'))
                continue;
            const single = /^(\S+)\s+(0x[0-9a-fA-F]+)\s+(.+)$/.exec(trimmed);
            if (single) {
                symbols.push({
                    name: single[1],
                    addr: 0,
                    size: parseHex(single[2]),
                    section: 'COMMON',
                    file: single[3].trim(),
                });
                pendingSectionName = null;
            }
            else if (!raw.startsWith(' ')) {
                pendingSectionName = trimmed;
            }
            else if (pendingSectionName) {
                const cont = /^(0x[0-9a-fA-F]+)\s+(.+)$/.exec(trimmed);
                if (cont) {
                    symbols.push({
                        name: pendingSectionName,
                        addr: 0,
                        size: parseHex(cont[1]),
                        section: 'COMMON',
                        file: cont[2].trim(),
                    });
                }
                pendingSectionName = null;
            }
            continue;
        }
        if (phase === 'xref') {
            if (trimmed.startsWith('Symbol'))
                continue;
            if (!raw.startsWith(' ') && !raw.startsWith('\t')) {
                const m = /^(\S+)\s+(.+)$/.exec(trimmed);
                if (m) {
                    currentXref = { symbol: m[1], definedIn: m[2].trim(), referencedIn: [] };
                    crossRefs.push(currentXref);
                }
                else {
                    currentXref = { symbol: trimmed, definedIn: '', referencedIn: [] };
                    crossRefs.push(currentXref);
                }
            }
            else if (currentXref) {
                if (!currentXref.definedIn)
                    currentXref.definedIn = trimmed;
                else
                    currentXref.referencedIn.push(trimmed);
            }
            continue;
        }
        if (phase === 'map') {
            // Top-level output section (column 0, not LOAD/START GROUP/END GROUP/OUTPUT/etc.)
            if (/^([A-Za-z_.$][A-Za-z0-9_.*$-]*|\/DISCARD\/)(?:\s|$)/.test(raw) &&
                !/^(LOAD|START GROUP|END GROUP|OUTPUT|AS_NEEDED|INPUT|GROUP)\b/.test(raw)) {
                pendingSectionName = null;
                currentIn = null;
                const m = /^([A-Za-z_.$][A-Za-z0-9_.*$-]*|\/DISCARD\/)\s+(0x[0-9a-fA-F]+)\s+(0x[0-9a-fA-F]+)(?:\s+load address\s+(0x[0-9a-fA-F]+))?/.exec(raw);
                if (m) {
                    const addr = parseHex(m[2]);
                    const size = parseHex(m[3]);
                    currentOut = {
                        name: m[1],
                        addr,
                        size,
                        lma: m[4] ? parseHex(m[4]) : undefined,
                        region: findRegion(regions, addr),
                        inputs: [],
                    };
                    outputSections.push(currentOut);
                }
                else if (!raw.includes('=') && !/[(){};=]/.test(trimmed)) {
                    // Wrapped output section name on its own line (skip directives like
                    // PROVIDE/ASSERT that reach column 0 without '=').
                    pendingSectionName = trimmed;
                    currentOut = {
                        name: trimmed,
                        addr: 0,
                        size: 0,
                        region: '',
                        inputs: [],
                    };
                    outputSections.push(currentOut);
                }
                continue;
            }
            // Continuation of wrapped output section header
            if (pendingSectionName && currentOut && currentOut.name === pendingSectionName && /^\s+(0x[0-9a-fA-F]+)\s+(0x[0-9a-fA-F]+)/.test(raw)) {
                const m = /^\s+(0x[0-9a-fA-F]+)\s+(0x[0-9a-fA-F]+)(?:\s+load address\s+(0x[0-9a-fA-F]+))?/.exec(raw);
                if (m) {
                    currentOut.addr = parseHex(m[1]);
                    currentOut.size = parseHex(m[2]);
                    currentOut.lma = m[3] ? parseHex(m[3]) : undefined;
                    currentOut.region = findRegion(regions, currentOut.addr);
                }
                pendingSectionName = null;
                continue;
            }
            // Input section: *fill* 0xaddr 0xsize
            const fillM = /^\s+\*fill\*\s+(0x[0-9a-fA-F]+)\s+(0x[0-9a-fA-F]+)/.exec(raw);
            if (fillM && currentOut) {
                currentIn = {
                    name: '*fill*',
                    addr: parseHex(fillM[1]),
                    size: parseHex(fillM[2]),
                    file: '*fill*',
                    isFill: true,
                    symbols: [],
                };
                currentOut.inputs.push(currentIn);
                pendingSectionName = null;
                continue;
            }
            // Input section single-line:  .text.foo   0x08000100   0x40 path/file.o
            const inSingle = /^\s+(\S+)\s+(0x[0-9a-fA-F]+)\s+(0x[0-9a-fA-F]+)\s+(.+)$/.exec(raw);
            if (inSingle && currentOut && !inSingle[1].startsWith('0x')) {
                currentIn = {
                    name: inSingle[1],
                    addr: parseHex(inSingle[2]),
                    size: parseHex(inSingle[3]),
                    file: inSingle[4].trim(),
                    isFill: false,
                    symbols: [],
                };
                currentOut.inputs.push(currentIn);
                pendingSectionName = null;
                continue;
            }
            // Input section wrapped line 1:  .text.very_long_section_name
            if (/^\s+([A-Za-z0-9_.$@:+*~-][A-Za-z0-9_.$@:+*~-]*)\s*$/.test(raw) && currentOut) {
                pendingSectionName = trimmed;
                continue;
            }
            // Input section wrapped line 2:                 0x08000100       0x40 path/file.o
            if (pendingSectionName && currentOut) {
                const inCont = /^\s+(0x[0-9a-fA-F]+)\s+(0x[0-9a-fA-F]+)\s+(.+)$/.exec(raw);
                if (inCont) {
                    currentIn = {
                        name: pendingSectionName,
                        addr: parseHex(inCont[1]),
                        size: parseHex(inCont[2]),
                        file: inCont[3].trim(),
                        isFill: false,
                        symbols: [],
                    };
                    currentOut.inputs.push(currentIn);
                    pendingSectionName = null;
                    continue;
                }
                pendingSectionName = null;
            }
            // Symbol line inside an input section:                 0x08000100                Reset_Handler
            const symM = /^\s{4,}(0x[0-9a-fA-F]+)\s+(.+?)\s*$/.exec(raw);
            if (symM && currentOut) {
                const addr = parseHex(symM[1]);
                const name = symM[2];
                if (currentIn) {
                    currentIn.symbols.push({ name, addr });
                }
                symbols.push({
                    name,
                    addr,
                    section: currentOut.name,
                    file: currentIn ? currentIn.file : '',
                    size: currentIn ? currentIn.size : 0,
                });
            }
        }
    }
    // Compute memory region usage
    for (const sec of outputSections) {
        if (!isAllocatableOutputSection(sec))
            continue;
        const isNoLoad = /^(?:\.bss|\.ebss|\.noinit|\.sbss|common)(?:\.|$)/i.test(sec.name) || /(?:^|\.)(?:noinit|stack|heap)(?:\.|$)/i.test(sec.name);
        for (const r of regions) {
            if (r.name === '*default*')
                continue;
            const inVma = sec.addr >= r.origin && sec.addr < r.origin + r.length;
            const inLma = !isNoLoad && sec.lma !== undefined && sec.lma >= r.origin && sec.lma < r.origin + r.length;
            if (inVma || inLma) {
                r.used += sec.size;
            }
        }
    }
    const objects = buildObjectSummaries(outputSections);
    const discardedBytes = discarded.reduce((acc, d) => acc + d.size, 0);
    return {
        regions,
        outputSections,
        objects,
        symbols,
        discarded,
        archiveMembers,
        crossRefs,
        discardedBytes,
    };
}
function parseLinkerMap(text) {
    const map = parseLinkerMapImpl(text);
    for (const s of map.symbols) {
        const d = (0, demangle_1.demangle)(s.name);
        if (d !== s.name) {
            s.rawName = s.name;
            s.name = d;
        }
    }
    return map;
}
//# sourceMappingURL=parser.js.map