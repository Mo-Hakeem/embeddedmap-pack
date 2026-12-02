# EmbeddedMap Pack — Firmware & Bus Suite

One-click Extension Pack bundling the complete **`*Map`** suite for embedded firmware, linker analysis, and automotive bus engineering.

---

## Included Extensions

| Extension | File Types | What It Does |
|---|---|---|
| **HexMap** (`MohamedHakeem.hexmap-viewer`) | `.hex`, `.ihex`, `.h68`, `.mot`, `.srec`, `.s19`, `.s28`, `.s37`, `.titxt`, `.bin` | Address-accurate hex viewer, gap detection, data inspector, and baseline binary diff |
| **LinkMap** (`MohamedHakeem.linkmap-ld`) | `.ld`, `.lds`, `.ldscript`, `.sct`, `.icf` | Linker script syntax, outline, size hover, overlap check, and read-only analyzer |
| **MemMap** (`MohamedHakeem.ldmap-syntax`) | `.map` | Linker map analyzer (GNU LD, TI ARM Clang, IAR, Keil, MSVC), Top 10 consumers, and baseline diff |
| **ElfMap** (`MohamedHakeem.elfmap-viewer`) | `.elf`, `.axf`, `.out`, `.o`, `.so`, `.a` | Zero-dependency ELF32/ELF64 & `.a` archive inspector, ARM attributes, Flash/RAM totals, and diff |
| **LinMap** (`MohamedHakeem.ldf-syntax-analyzer`) | `.ldf` | LIN Description File syntax, read-only analyzer, 8-byte bit-layout, and C header export |
| **CanMap** (`MohamedHakeem.canmap-dbc`) | `.dbc` | CAN DBC syntax, message bit-layout visualizer, value tables, and C header/CSV export |
| **StackMap** (`MohamedHakeem.stackmap-su`) | `.su` | GCC `-fstack-usage` analyzer with folder-wide scan and dynamic frame detection |
| **SvdMap** (`MohamedHakeem.svdmap-svd`) | `.svd` | CMSIS-SVD peripheral, register address, reset value, and bitfield browser |

---

## Compatibility Matrix

| Tool | Inputs | Live reload | Baseline diff | Diagnostics | Export |
|---|---|---|---|---|---|
| HexMap | `.hex` `.srec` `.mot` `.titxt` `.bin` | yes | yes (Compare tab) | parse warnings | CSV/JSON/.bin |
| LinkMap | `.ld` `.lds` `.ldscript` `.sct` `.icf` | yes | — | `DiagnosticCollection` | — |
| MemMap | `.map` (GNU/TI/IAR/Keil/MSVC) | yes | yes (added/removed) | unsupported-format banner | CSV/JSON |
| ElfMap | `.elf` `.axf` `.o` `.a` | yes | yes | parse-error page | tab-aware CSV |
| LinMap | `.ldf` | yes (debounced) | — | `DiagnosticCollection` | C header/CSV |
| CanMap | `.dbc` | yes | — | hover + outline | C header/CSV |
| StackMap | `.su` (file or folder scan) | yes | yes | budget warnings | CSV |
| SvdMap | `.svd` (clusters, `derivedFrom`, `<dim>`, enums) | yes | — | — | — |

## Recommended Settings

```json
{
  "workbench.editorAssociations": {
    "*.ld": "ldscript.ldView",
    "*.sct": "ldscript.ldView",
    "*.icf": "ldscript.ldView",
    "*.ldf": "ldf.ldfView",
    "*.dbc": "canmap.dbcView",
    "*.svd": "svd.svdView",
    "*.su": "stackmap.suView"
  },
  "files.watcherExclude": {
    "**/*.su": false
  }
}
```

---

## License

MIT — see [LICENSE](LICENSE).
