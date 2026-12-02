"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.parseElf = parseElf;
const crypto_1 = require("crypto");
const demangle_1 = require("./demangle");
const E_TYPE = {
    0: 'ET_NONE',
    1: 'ET_REL (Relocatable)',
    2: 'ET_EXEC (Executable)',
    3: 'ET_DYN (Shared/PIE)',
    4: 'ET_CORE',
};
const E_MACHINE = {
    0: 'None',
    3: 'x86',
    8: 'MIPS',
    20: 'PowerPC',
    36: 'Renesas V850 / RH850',
    40: 'ARM',
    42: 'SuperH',
    44: 'Infineon TriCore',
    50: 'IA-64',
    62: 'x86-64',
    83: 'AVR',
    94: 'Xtensa',
    105: 'TI MSP430',
    141: 'TI C2000',
    144: 'TI PRU',
    183: 'AArch64',
    243: 'RISC-V',
    247: 'eBPF',
};
const PT_TYPE = {
    0: 'NULL',
    1: 'LOAD',
    2: 'DYNAMIC',
    3: 'INTERP',
    4: 'NOTE',
    5: 'SHLIB',
    6: 'PHDR',
    7: 'TLS',
    0x6474e550: 'GNU_EH_FRAME',
    0x6474e551: 'GNU_STACK',
    0x6474e552: 'GNU_RELRO',
    0x70000001: 'ARM_EXIDX',
};
const SH_TYPE = {
    0: 'NULL',
    1: 'PROGBITS',
    2: 'SYMTAB',
    3: 'STRTAB',
    4: 'RELA',
    5: 'HASH',
    6: 'DYNAMIC',
    7: 'NOTE',
    8: 'NOBITS',
    9: 'REL',
    11: 'DYNSYM',
    14: 'INIT_ARRAY',
    15: 'FINI_ARRAY',
    16: 'PREINIT_ARRAY',
    17: 'GROUP',
    18: 'SYMTAB_SHNDX',
    0x70000001: 'ARM_EXIDX',
    0x70000002: 'ARM_PREEMPTMAP',
    0x70000003: 'ARM_ATTRIBUTES',
};
const STT_TYPE = {
    0: 'NOTYPE',
    1: 'OBJECT',
    2: 'FUNC',
    3: 'SECTION',
    4: 'FILE',
    5: 'COMMON',
    6: 'TLS',
};
const STB_BIND = {
    0: 'LOCAL',
    1: 'GLOBAL',
    2: 'WEAK',
};
const STV_VIS = {
    0: 'DEFAULT',
    1: 'INTERNAL',
    2: 'HIDDEN',
    3: 'PROTECTED',
};
function readCString(buf, offset) {
    if (offset < 0 || offset >= buf.length)
        return '';
    let end = offset;
    while (end < buf.length && buf[end] !== 0)
        end++;
    return buf.subarray(offset, end).toString('utf8');
}
function fmtShFlags(f) {
    let s = '';
    if (f & 0x1)
        s += 'W';
    if (f & 0x2)
        s += 'A';
    if (f & 0x4)
        s += 'X';
    if (f & 0x10)
        s += 'M';
    if (f & 0x20)
        s += 'S';
    if (f & 0x40)
        s += 'I';
    if (f & 0x400)
        s += 'T';
    return s || '-';
}
function fmtPhFlags(f) {
    return `${f & 0x4 ? 'R' : '-'}${f & 0x2 ? 'W' : '-'}${f & 0x1 ? 'X' : '-'}`;
}
function decodeArmAttributes(buf, le) {
    if (buf.length < 16 || buf[0] !== 0x41)
        return undefined; // 'A' format-version
    let off = 1;
    const parts = [];
    const readU32 = (p) => (le ? buf.readUInt32LE(p) : buf.readUInt32BE(p));
    const readUleb = (p) => {
        let val = 0, shift = 0;
        while (p < buf.length) {
            const b = buf[p++];
            val |= (b & 0x7f) << shift;
            if ((b & 0x80) === 0)
                break;
            shift += 7;
        }
        return [val, p];
    };
    while (off + 4 <= buf.length) {
        const secLen = readU32(off);
        if (secLen < 5 || off + secLen > buf.length)
            break;
        const secEnd = off + secLen;
        let p = off + 4;
        const vendorEnd = buf.indexOf(0, p);
        if (vendorEnd === -1 || vendorEnd >= secEnd)
            break;
        const vendor = buf.subarray(p, vendorEnd).toString('utf8');
        p = vendorEnd + 1;
        if (vendor === 'aeabi') {
            while (p + 5 <= secEnd) {
                const subTag = buf[p++];
                const subLen = readU32(p);
                p += 4;
                if (subLen < 5)
                    break;
                const subEnd = Math.min(secEnd, p - 5 + subLen);
                if (subTag === 1) { // Tag_File
                    while (p < subEnd) {
                        const [tag, np] = readUleb(p);
                        p = np;
                        // String tags in ARM EABI: 4=CPU_raw_name, 5=CPU_name, 67=conformance
                        if (tag === 4 || tag === 5 || tag === 67) {
                            const sEnd = buf.indexOf(0, p);
                            if (sEnd === -1 || sEnd >= subEnd)
                                break;
                            const sVal = buf.subarray(p, sEnd).toString('utf8');
                            p = sEnd + 1;
                            if (tag === 5 && sVal)
                                parts.push(sVal);
                        }
                        else {
                            const [val, np2] = readUleb(p);
                            p = np2;
                            if (tag === 28)
                                parts.push(val === 1 ? 'hard-float' : 'soft-float');
                        }
                    }
                }
                p = subEnd;
            }
        }
        off = secEnd;
    }
    return parts.length ? parts.join(' • ') : undefined;
}
function parseArArchive(buf) {
    let off = 8; // skip "!<arch>\n"
    let longNames = '';
    const sections = [];
    const symbols = [];
    const members = [];
    let text = 0, rodata = 0, data = 0, bss = 0;
    let machine = 'Archive';
    let elfClass = 'ELF32';
    let endian = 'little';
    let idx = 0;
    while (off + 60 <= buf.length) {
        const hdr = buf.subarray(off, off + 60);
        if (hdr[58] !== 0x60 || hdr[59] !== 0x0a)
            break;
        let name = hdr.subarray(0, 16).toString('ascii').trim();
        const size = Math.max(0, parseInt(hdr.subarray(48, 58).toString('ascii').trim(), 10) || 0);
        const dataOff = off + 60;
        const dataEnd = Math.min(buf.length, dataOff + size);
        const memberBuf = buf.subarray(dataOff, dataEnd);
        let elfMemberBuf = memberBuf;
        if (name === '//') {
            longNames = memberBuf.toString('utf8');
        }
        else if (name.startsWith('#1/')) {
            const nLen = parseInt(name.slice(3), 10) || 0;
            name = memberBuf.subarray(0, nLen).toString('utf8').replace(/\0+$/, '');
            elfMemberBuf = memberBuf.subarray(nLen);
        }
        else if (name !== '/' && name !== '/SYM64/' && !name.startsWith('__.SYMDEF')) {
            if (name.startsWith('/')) {
                const lOff = parseInt(name.slice(1), 10);
                if (!Number.isNaN(lOff) && lOff < longNames.length) {
                    const end = longNames.indexOf('/\n', lOff);
                    name = (end >= 0 ? longNames.slice(lOff, end) : longNames.slice(lOff)).replace(/\/$/, '');
                }
            }
            else {
                name = name.replace(/\/$/, '');
            }
            sections.push({
                index: idx++,
                name,
                type: 'ARCHIVE_MEMBER',
                flags: 'AR',
                rawFlags: 0,
                rawType: 0,
                addr: 0,
                offset: dataOff,
                size,
                link: 0,
                align: 2,
                entsize: 0,
            });
            if (elfMemberBuf.length >= 52 && elfMemberBuf[0] === 0x7f && elfMemberBuf[1] === 0x45 && elfMemberBuf[2] === 0x4c && elfMemberBuf[3] === 0x46) {
                try {
                    const sub = parseElf(elfMemberBuf);
                    members.push(name || '(unnamed)');
                    machine = sub.header.machine;
                    elfClass = sub.header.elfClass;
                    endian = sub.header.endian;
                    text += sub.totals.text;
                    rodata += sub.totals.rodata;
                    data += sub.totals.data;
                    bss += sub.totals.bss;
                    for (const sym of sub.symbols) {
                        if (sym.section !== 'UNDEF' && sym.bind !== 'LOCAL') {
                            symbols.push({ ...sym, section: name });
                        }
                    }
                }
                catch { /* ignore malformed member */ }
            }
        }
        off = dataOff + size + (size % 2);
    }
    return {
        fileSize: buf.length,
        sha256: (0, crypto_1.createHash)('sha256').update(buf).digest('hex'),
        header: {
            elfClass,
            endian,
            osAbi: 'Unix ar',
            type: 'Static Archive (.a)',
            machine,
            entry: 0,
            phoff: 0,
            shoff: 0,
            flags: 0,
            phnum: 0,
            shnum: sections.length,
        },
        programHeaders: [],
        sections,
        symbols,
        strings: [],
        archiveMembers: members.length ? members : undefined,
        totals: { text, rodata, data, bss, flash: text + rodata + data, ram: data + bss },
    };
}
function parseElf(buf) {
    if (buf.length >= 8 && buf.subarray(0, 8).toString('ascii') === '!<arch>\n') {
        return parseArArchive(buf);
    }
    if (buf.length < 52 || buf[0] !== 0x7f || buf[1] !== 0x45 || buf[2] !== 0x4c || buf[3] !== 0x46) {
        throw new Error('Not a valid ELF file (missing 0x7F ELF magic header).');
    }
    const eiClass = buf[4];
    if (eiClass !== 1 && eiClass !== 2) {
        throw new Error(`Unsupported ELF class: ${eiClass}`);
    }
    const is64 = eiClass === 2;
    const eiData = buf[5];
    if (eiData !== 1 && eiData !== 2) {
        throw new Error(`Unsupported ELF endianness: ${eiData}`);
    }
    const le = eiData === 1;
    const u16 = (o) => (le ? buf.readUInt16LE(o) : buf.readUInt16BE(o));
    const u32 = (o) => (le ? buf.readUInt32LE(o) : buf.readUInt32BE(o));
    const u64 = (o) => Number(le ? buf.readBigUInt64LE(o) : buf.readBigUInt64BE(o));
    const addr = (o) => (is64 ? u64(o) : u32(o));
    if (is64 && buf.length < 64) {
        throw new Error('Truncated ELF64 header.');
    }
    const eType = u16(16);
    const eMachine = u16(18);
    const eEntry = is64 ? u64(24) : u32(24);
    const ePhoff = is64 ? u64(32) : u32(28);
    const eShoff = is64 ? u64(40) : u32(32);
    const eFlags = is64 ? u32(48) : u32(36);
    const ePhentsize = is64 ? u16(54) : u16(42);
    const ePhnum = is64 ? u16(56) : u16(44);
    const eShentsize = is64 ? u16(58) : u16(46);
    const eShnum = is64 ? u16(60) : u16(48);
    const eShstrndx = is64 ? u16(62) : u16(50);
    // SHN_XINDEX: real section count / shstrndx live in section header 0
    let shnum = eShnum;
    let shstrndx = eShstrndx;
    const shEnt = eShentsize || (is64 ? 64 : 40);
    if (eShoff !== 0 && shEnt >= (is64 ? 64 : 40)) {
        const s0 = eShoff;
        if (eShnum === 0) {
            const real = is64 ? u64(s0 + 32) : u32(s0 + 20);
            if (real > 0 && real < 0x100000)
                shnum = Number(real);
        }
        if (eShstrndx === 0xffff) {
            const realIdx = is64 ? u32(s0 + 40) : u32(s0 + 24);
            if (realIdx < shnum)
                shstrndx = realIdx;
        }
    }
    const header = {
        elfClass: is64 ? 'ELF64' : 'ELF32',
        endian: le ? 'little' : 'big',
        osAbi: buf[7] === 0 ? 'System V' : `OSABI(${buf[7]})`,
        type: E_TYPE[eType] ?? `0x${eType.toString(16)}`,
        machine: E_MACHINE[eMachine] ?? `Machine(${eMachine})`,
        entry: eEntry,
        phoff: ePhoff,
        shoff: eShoff,
        flags: eFlags,
        phnum: ePhnum,
        shnum,
    };
    // Program headers
    const programHeaders = [];
    for (let i = 0; i < ePhnum; i++) {
        const off = ePhoff + i * ePhentsize;
        if (off + ePhentsize > buf.length)
            break;
        const pType = u32(off);
        if (is64) {
            const pFlags = u32(off + 4);
            programHeaders.push({
                index: i,
                type: PT_TYPE[pType] ?? `0x${pType.toString(16)}`,
                flags: fmtPhFlags(pFlags),
                offset: u64(off + 8),
                vaddr: u64(off + 16),
                paddr: u64(off + 24),
                filesz: u64(off + 32),
                memsz: u64(off + 40),
                align: u64(off + 48),
            });
        }
        else {
            const pFlags = u32(off + 24);
            programHeaders.push({
                index: i,
                type: PT_TYPE[pType] ?? `0x${pType.toString(16)}`,
                flags: fmtPhFlags(pFlags),
                offset: u32(off + 4),
                vaddr: u32(off + 8),
                paddr: u32(off + 12),
                filesz: u32(off + 16),
                memsz: u32(off + 20),
                align: u32(off + 28),
            });
        }
    }
    // Section headers
    const rawSections = [];
    for (let i = 0; i < shnum; i++) {
        const off = eShoff + i * shEnt;
        if (off + shEnt > buf.length)
            break;
        if (is64) {
            rawSections.push({
                nameOff: u32(off),
                rawType: u32(off + 4),
                rawFlags: u64(off + 8),
                addr: u64(off + 16),
                offset: u64(off + 24),
                size: u64(off + 32),
                link: u32(off + 40),
                align: u64(off + 48),
                entsize: u64(off + 56),
            });
        }
        else {
            rawSections.push({
                nameOff: u32(off),
                rawType: u32(off + 4),
                rawFlags: u32(off + 8),
                addr: u32(off + 12),
                offset: u32(off + 16),
                size: u32(off + 20),
                link: u32(off + 24),
                align: u32(off + 32),
                entsize: u32(off + 36),
            });
        }
    }
    const shstr = shstrndx < rawSections.length ? rawSections[shstrndx] : undefined;
    const sections = rawSections.map((s, index) => ({
        index,
        name: shstr ? readCString(buf, shstr.offset + s.nameOff) : '',
        type: SH_TYPE[s.rawType] ?? `0x${s.rawType.toString(16)}`,
        flags: fmtShFlags(s.rawFlags),
        rawFlags: s.rawFlags,
        rawType: s.rawType,
        addr: s.addr,
        offset: s.offset,
        size: s.size,
        link: s.link,
        align: s.align,
        entsize: s.entsize,
    }));
    // Compute Flash / RAM totals from SHF_ALLOC sections
    let text = 0, rodata = 0, data = 0, bss = 0;
    for (const s of sections) {
        const isAlloc = (s.rawFlags & 0x2) !== 0;
        if (!isAlloc || s.size === 0)
            continue;
        if (s.rawType === 8) { // SHT_NOBITS
            bss += s.size;
        }
        else if ((s.rawFlags & 0x4) !== 0) { // SHF_EXECINSTR
            text += s.size;
        }
        else if ((s.rawFlags & 0x1) !== 0) { // SHF_WRITE
            data += s.size;
        }
        else {
            rodata += s.size;
        }
    }
    // Parse symbols from SHT_SYMTAB (2) and SHT_DYNSYM (11)
    const symbols = [];
    for (const s of sections) {
        if (s.rawType !== 2 && s.rawType !== 11)
            continue;
        const strSec = s.link < sections.length ? sections[s.link] : undefined;
        if (!strSec)
            continue;
        const entSize = s.entsize || (is64 ? 24 : 16);
        const count = Math.floor(s.size / entSize);
        for (let i = 0; i < count; i++) {
            const off = s.offset + i * entSize;
            if (off + entSize > buf.length)
                break;
            const stName = u32(off);
            const name = readCString(buf, strSec.offset + stName);
            if (!name)
                continue;
            let stInfo, stOther, stShndx, stValue, stSize;
            if (is64) {
                stInfo = buf[off + 4];
                stOther = buf[off + 5];
                stShndx = u16(off + 6);
                stValue = u64(off + 8);
                stSize = u64(off + 16);
            }
            else {
                stValue = u32(off + 4);
                stSize = u32(off + 8);
                stInfo = buf[off + 12];
                stOther = buf[off + 13];
                stShndx = u16(off + 14);
            }
            const symType = stInfo & 0xf;
            const symBind = stInfo >> 4;
            const symVis = stOther & 0x3;
            const secName = stShndx === 0 ? 'UNDEF' :
                stShndx === 0xfff1 ? 'ABS' :
                    stShndx === 0xfff2 ? 'COMMON' :
                        stShndx < sections.length ? sections[stShndx].name : `0x${stShndx.toString(16)}`;
            const dem = (0, demangle_1.demangle)(name);
            symbols.push({
                name: dem,
                rawName: dem !== name ? name : undefined,
                value: stValue,
                size: stSize,
                type: STT_TYPE[symType] ?? `${symType}`,
                bind: STB_BIND[symBind] ?? `${symBind}`,
                visibility: STV_VIS[symVis] ?? `${symVis}`,
                section: secName,
            });
        }
    }
    // Extract printable ASCII strings (min length 4) from allocatable PROGBITS non-exec sections (or .rodata/.data)
    const strings = [];
    for (const s of sections) {
        if (strings.length >= 2000)
            break;
        const isAlloc = (s.rawFlags & 0x2) !== 0;
        const isExec = (s.rawFlags & 0x4) !== 0;
        if (!isAlloc || s.rawType === 8 || isExec || s.size === 0)
            continue;
        const end = Math.min(buf.length, s.offset + s.size);
        let runStart = -1;
        let cur = '';
        for (let p = s.offset; p < end; p++) {
            const b = buf[p];
            if (b >= 0x20 && b < 0x7f) {
                if (runStart < 0)
                    runStart = p;
                cur += String.fromCharCode(b);
            }
            else {
                if (runStart >= 0 && cur.length >= 4) {
                    strings.push({
                        addr: s.addr + (runStart - s.offset),
                        section: s.name,
                        value: cur,
                    });
                    if (strings.length >= 2000)
                        break;
                }
                runStart = -1;
                cur = '';
            }
        }
        if (runStart >= 0 && cur.length >= 4 && strings.length < 2000) {
            strings.push({
                addr: s.addr + (runStart - s.offset),
                section: s.name,
                value: cur,
            });
        }
    }
    // Extract .note.gnu.build-id if present
    let buildId;
    const bidSec = sections.find((s) => s.name === '.note.gnu.build-id' && s.size >= 16);
    if (bidSec && bidSec.offset + bidSec.size <= buf.length) {
        const namesz = u32(bidSec.offset);
        const descsz = u32(bidSec.offset + 4);
        const descOff = bidSec.offset + 12 + Math.ceil(namesz / 4) * 4;
        if (descsz > 0 && descOff + descsz <= bidSec.offset + bidSec.size) {
            buildId = buf.subarray(descOff, descOff + descsz).toString('hex');
        }
    }
    // Decode .ARM.attributes if present
    let armAttributes;
    const armSec = sections.find((s) => s.name === '.ARM.attributes' && s.size > 0);
    if (armSec && armSec.offset + armSec.size <= buf.length) {
        armAttributes = decodeArmAttributes(buf.subarray(armSec.offset, armSec.offset + armSec.size), le);
    }
    return {
        fileSize: buf.length,
        sha256: (0, crypto_1.createHash)('sha256').update(buf).digest('hex'),
        buildId,
        armAttributes,
        header,
        programHeaders,
        sections,
        symbols,
        strings,
        totals: {
            text,
            rodata,
            data,
            bss,
            flash: text + rodata + data,
            ram: data + bss,
        },
    };
}
//# sourceMappingURL=parser.js.map