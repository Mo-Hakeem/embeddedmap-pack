"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.parseDbc = parseDbc;
exports.diffDbc = diffDbc;
function parseFloatOrZero(s) {
    const n = parseFloat(s);
    return Number.isFinite(n) ? n : 0;
}
function dbcBitPositions(s) {
    const bits = [];
    if (s.endian === 'Intel') {
        for (let i = 0; i < s.bitLen; i++)
            bits.push(s.startBit + i);
    }
    else {
        let bit = s.startBit;
        for (let i = 0; i < s.bitLen; i++) {
            bits.push(bit);
            bit = (bit % 8 === 0) ? bit + 15 : bit - 1;
        }
    }
    return bits;
}
function parseDbc(text) {
    const lines = text.split(/\r?\n/);
    let version;
    const ecus = [];
    const messages = [];
    const msgMap = new Map();
    let curMsg = null;
    for (const raw of lines) {
        const trimmed = raw.trim();
        if (!trimmed)
            continue;
        const verM = /^VERSION\s+"([^"]*)"/.exec(trimmed);
        if (verM) {
            version = verM[1];
            continue;
        }
        const buM = /^BU_:\s*(.*)$/.exec(trimmed);
        if (buM) {
            for (const n of buM[1].split(/\s+/))
                if (n)
                    ecus.push(n);
            continue;
        }
        const boM = /^BO_\s+(-?\d+)\s+([A-Za-z_][A-Za-z0-9_]*)\s*:\s*(\d+)\s+(\S+)/.exec(trimmed);
        if (boM) {
            const rawId = parseInt(boM[1], 10);
            const isExtended = (rawId & 0x80000000) !== 0;
            const id = isExtended ? (rawId & 0x1fffffff) >>> 0 : rawId;
            curMsg = {
                id,
                isExtended,
                name: boM[2],
                dlc: parseInt(boM[3], 10),
                transmitter: boM[4],
                signals: [],
            };
            messages.push(curMsg);
            msgMap.set(rawId, curMsg);
            continue;
        }
        const sgM = /^SG_\s+([A-Za-z_][A-Za-z0-9_]*)\s*(?:(M|m\d+M?)\s+)?:\s*(\d+)\|(\d+)@([01])([+-])\s*\(([^,]+),([^)]+)\)\s*\[([^|]*)\|([^\]]*)\]\s*"([^"]*)"\s*(.*)$/.exec(trimmed);
        if (sgM && curMsg) {
            curMsg.signals.push({
                name: sgM[1],
                multiplexer: sgM[2] || undefined,
                startBit: parseInt(sgM[3], 10),
                bitLen: parseInt(sgM[4], 10),
                endian: sgM[5] === '0' ? 'Motorola' : 'Intel',
                signed: sgM[6] === '-',
                scale: parseFloatOrZero(sgM[7]),
                offset: parseFloatOrZero(sgM[8]),
                min: parseFloatOrZero(sgM[9]),
                max: parseFloatOrZero(sgM[10]),
                unit: sgM[11],
                receivers: sgM[12].split(',').map((s) => s.trim()).filter(Boolean),
            });
            continue;
        }
        const sigValM = /^SIG_VALTYPE_\s+(-?\d+)\s+([A-Za-z_][A-Za-z0-9_]*)\s*:\s*(\d+)\s*;/.exec(trimmed);
        if (sigValM) {
            const msg = msgMap.get(parseInt(sigValM[1], 10));
            const sig = msg?.signals.find((s) => s.name === sigValM[2]);
            if (sig) {
                const t = parseInt(sigValM[3], 10);
                sig.valueType = t === 1 ? 'float' : t === 2 ? 'double' : 'integer';
            }
            continue;
        }
        const baCycleM = /^BA_\s+"GenMsgCycleTime"\s+BO_\s+(-?\d+)\s+(\d+)\s*;/.exec(trimmed);
        if (baCycleM) {
            const msg = msgMap.get(parseInt(baCycleM[1], 10));
            if (msg)
                msg.cycleTimeMs = parseInt(baCycleM[2], 10);
            continue;
        }
        const baSendM = /^BA_\s+"GenMsgSendType"\s+BO_\s+(-?\d+)\s+"([^"]*)"\s*;/.exec(trimmed);
        if (baSendM) {
            const msg = msgMap.get(parseInt(baSendM[1], 10));
            if (msg)
                msg.sendType = baSendM[2];
            continue;
        }
        const baGenM = /^BA_\s+"([^"]+)"\s+BO_\s+(-?\d+)\s+(.+?)\s*;/.exec(trimmed);
        if (baGenM) {
            const msg = msgMap.get(parseInt(baGenM[2], 10));
            if (msg) {
                if (!msg.attrs)
                    msg.attrs = {};
                msg.attrs[baGenM[1]] = baGenM[3].replace(/^"|"$/g, '');
            }
            continue;
        }
        const sigGrpM = /^SIG_GROUP_\s+(-?\d+)\s+([A-Za-z_][A-Za-z0-9_]*)\s*:\s*(.+?)\s*;/.exec(trimmed);
        if (sigGrpM) {
            const msg = msgMap.get(parseInt(sigGrpM[1], 10));
            if (msg) {
                if (!msg.sigGroups)
                    msg.sigGroups = [];
                msg.sigGroups.push({ name: sigGrpM[2], signals: sigGrpM[3].split(/\s+/).filter(Boolean) });
            }
            continue;
        }
        const valM = /^VAL_\s+(-?\d+)\s+([A-Za-z_][A-Za-z0-9_]*)\s+(.+?)\s*;/.exec(trimmed);
        if (valM) {
            const msg = msgMap.get(parseInt(valM[1], 10));
            const sig = msg?.signals.find((s) => s.name === valM[2]);
            if (sig) {
                const entries = [];
                const re = /(-?\d+)\s+"([^"]*)"/g;
                let m;
                while ((m = re.exec(valM[3])) !== null) {
                    entries.push({ val: parseInt(m[1], 10), label: m[2] });
                }
                sig.values = entries;
            }
            continue;
        }
    }
    const unescapeDbc = (s) => s.replace(/\\(["\\])/g, '$1').replace(/\\n/g, '\n').replace(/\\r/g, '\r');
    const cmBoRe = /CM_\s+BO_\s+(-?\d+)\s+"((?:[^"\\]|\\.)*)"\s*;/g;
    let cmM;
    while ((cmM = cmBoRe.exec(text)) !== null) {
        const msg = msgMap.get(parseInt(cmM[1], 10));
        if (msg)
            msg.comment = unescapeDbc(cmM[2]);
    }
    const cmSgRe = /CM_\s+SG_\s+(-?\d+)\s+([A-Za-z_][A-Za-z0-9_]*)\s+"((?:[^"\\]|\\.)*)"\s*;/g;
    while ((cmM = cmSgRe.exec(text)) !== null) {
        const cm = cmM;
        const msg = msgMap.get(parseInt(cm[1], 10));
        const sig = msg?.signals.find((s) => s.name === cm[2]);
        if (sig)
            sig.comment = unescapeDbc(cm[3]);
    }
    const diagnostics = [];
    const ecuSet = new Set(ecus);
    const seenMsg = new Map();
    for (const m of messages) {
        const key = (m.isExtended ? 'x' : 's') + ':' + m.id;
        const prev = seenMsg.get(key);
        if (prev !== undefined) {
            diagnostics.push('Duplicate message ID 0x' + m.id.toString(16).toUpperCase() + ' (' + m.name + ' duplicates ' + prev + ')');
        }
        else {
            seenMsg.set(key, m.name);
        }
        if (ecus.length && !ecuSet.has(m.transmitter)) {
            diagnostics.push('Message ' + m.name + ': unknown transmitter "' + m.transmitter + '"');
        }
        const sigNames = new Set();
        const bitOwner = new Map();
        for (const s of m.signals) {
            if (sigNames.has(s.name))
                diagnostics.push('Message ' + m.name + ': duplicate signal "' + s.name + '"');
            sigNames.add(s.name);
            if (s.bitLen <= 0 || s.bitLen > 64)
                diagnostics.push('Message ' + m.name + ' signal ' + s.name + ': invalid bit length ' + s.bitLen);
            if (s.startBit >= m.dlc * 8)
                diagnostics.push('Message ' + m.name + ' signal ' + s.name + ': start bit ' + s.startBit + ' exceeds DLC ' + m.dlc);
            const positions = dbcBitPositions(s);
            for (const p of positions) {
                const other = bitOwner.get(p);
                if (other && other !== s.name) {
                    diagnostics.push('Message ' + m.name + ': signal ' + s.name + ' overlaps ' + other);
                    break;
                }
            }
            for (const p of positions)
                bitOwner.set(p, s.name);
            for (const r of s.receivers) {
                if (ecus.length && !ecuSet.has(r))
                    diagnostics.push('Message ' + m.name + ' signal ' + s.name + ': unknown receiver "' + r + '"');
            }
        }
    }
    return { version, ecus, messages, diagnostics };
}
function diffDbc(current, baseline) {
    const cm = new Map(current.messages.map((m) => [m.name, m]));
    const bm = new Map(baseline.messages.map((m) => [m.name, m]));
    const ce = new Set(current.ecus);
    const be = new Set(baseline.ecus);
    const changedMessages = [];
    for (const [name, m] of cm) {
        const b = bm.get(name);
        if (!b)
            continue;
        const cs = new Set(m.signals.map((s) => s.name));
        const bs = new Set(b.signals.map((s) => s.name));
        const addedSignals = [...cs].filter((n) => !bs.has(n));
        const removedSignals = [...bs].filter((n) => !cs.has(n));
        if (addedSignals.length || removedSignals.length)
            changedMessages.push({ name, addedSignals, removedSignals });
    }
    return {
        addedMessages: [...cm.keys()].filter((n) => !bm.has(n)),
        removedMessages: [...bm.keys()].filter((n) => !cm.has(n)),
        changedMessages,
        addedEcus: [...ce].filter((n) => !be.has(n)),
        removedEcus: [...be].filter((n) => !ce.has(n)),
    };
}
//# sourceMappingURL=parser.js.map