"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.demangle = demangle;
// Minimal Itanium C++ ABI demangler (subset) + Rust legacy names.
// Returns the input unchanged when it cannot demangle.
function demangle(name) {
    if (!name || name[0] !== '_')
        return name;
    if (name.startsWith('_Z')) {
        const r = demangleItanium(name.slice(2));
        return r ?? name;
    }
    if (name.startsWith('_R')) {
        const r = demangleRustV0(name.slice(2));
        return r ?? name;
    }
    return name;
}
const BUILTIN_SUBS = {
    St: 'std::', Sa: 'std::allocator', Sb: 'std::basic_string',
    Ss: 'std::string', Si: 'std::istream', So: 'std::ostream', Sd: 'std::iostream',
};
function demangleItanium(s) {
    let i = 0;
    const n = s.length;
    const isDigit = (c) => c >= '0' && c <= '9';
    function parseNumber() {
        let v = 0;
        while (i < n && isDigit(s[i])) {
            v = v * 10 + (s.charCodeAt(i) - 48);
            i++;
        }
        return v;
    }
    function parseSourceName() {
        if (i >= n)
            return null;
        if (!isDigit(s[i]))
            return null;
        const len = parseNumber();
        if (len <= 0 || i + len > n)
            return null;
        const id = s.substr(i, len);
        i += len;
        return id;
    }
    // Parse one name component inside N...E or at top level.
    function parseComponent(depth) {
        if (i >= n || depth > 32)
            return null;
        const c = s[i];
        if (isDigit(c))
            return parseSourceName();
        if (c === 'N') {
            i++;
            const parts = [];
            while (i < n && s[i] !== 'E') {
                const p = parseComponent(depth + 1);
                if (p === null)
                    return null;
                parts.push(p);
            }
            if (i >= n || s[i] !== 'E')
                return null;
            i++;
            return parts.join('::');
        }
        if (c === 'S') {
            // Builtin two-letter substitutions: St, Sa, Sb, Ss, Si, So, Sd
            const two = s.substr(i, 2);
            if (BUILTIN_SUBS[two] !== undefined) {
                i += 2;
                return BUILTIN_SUBS[two];
            }
            // Numbered/back-reference substitutions S_, S0_..S9_, SA_..SZ_, Ssa_..
            // We cannot resolve arbitrary back-references in this subset; bail out
            // so the caller keeps the original mangled name instead of «sub».
            return null;
        }
        if (c === 'Z')
            return null; // local names unsupported
        return null;
    }
    const first = parseComponent(0);
    if (first === null)
        return null;
    // Skip template args I...E (balanced) and trailing qualifiers/type.
    if (i < n && s[i] === 'I') {
        i++;
        let depth = 1;
        while (i < n && depth > 0) {
            if (s[i] === 'I')
                depth++;
            else if (s[i] === 'E')
                depth--;
            i++;
        }
        if (depth !== 0)
            return null;
    }
    return first;
}
function demangleRustV0(s) {
    // _R is the Rust v0 mangling; too complex for this subset — keep mangled.
    return null;
}
//# sourceMappingURL=demangle.js.map