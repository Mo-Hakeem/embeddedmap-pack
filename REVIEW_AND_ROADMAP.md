# EmbeddedMap Pack (`embeddedmap-pack`) — Code & Feature Review (`v0.2.0`)

A technical review of **EmbeddedMap Pack** (`embeddedmap_pack` v0.2.0) covering **packaging/UX findings** and **recommended new features**.

---

## 1. Findings (Packaging, CI & UX)

### 1.1 Missing `.vscodeignore` & Marketplace metadata in `package.json`
- **Where:** `package.json` (lines 1–23); directory root
- **What happens:** There is no `.vscodeignore` file. While `make_vsix.ps1` manually copies specific files, running `vsce package` would bundle `make_vsix.ps1`, `make_icon.ps1`, `.github/`, `extension.vsixmanifest`, and `embeddedmap-pack-0.2.0.vsix`. `package.json` also lacks `homepage`, `bugs`, `galleryBanner`, and `scripts`, and `keywords` omits `can`, `lin`, `automotive`, `cortex-m`, `cmsis`.
- **Fix:** Add `.vscodeignore` and complete `package.json` Marketplace metadata.

### 1.2 Duplicated version & extension list across `package.json`, `extension.vsixmanifest`, and `make_vsix.ps1`
- **Where:** `package.json` (lines 5, 13–22); `extension.vsixmanifest` (lines 4, 12); `make_vsix.ps1` (line 22)
- **What happens:** Version `0.2.0` and the 8-extension list are duplicated manually in multiple places (`make_vsix.ps1` hardcodes `'embeddedmap-pack-0.2.0.vsix'`), creating drift risk on releases.
- **Fix:** Read version and extension list dynamically from `package.json` in `make_vsix.ps1` (and validate sync in CI).

### 1.3 No validation checks in `.github/workflows/ci.yml`
- **Where:** `.github/workflows/ci.yml` (lines 1–10)
- **What happens:** CI only runs `./make_vsix.ps1` on `windows-latest` without validating JSON/XML syntax, parity between `package.json` `extensionPack` and `extension.vsixmanifest`, or `README.md` accuracy.
- **Fix:** Add a CI validation step checking `package.json` ↔ `extension.vsixmanifest` ↔ `README.md` parity.

### 1.4 No onboarding walkthrough & ambiguous changelog wording
- **Where:** `package.json`; `CHANGELOG.md` (line 5); `README.md` (lines 9–19)
- **What happens:**
  - Installing the pack gives users 8 extensions with no `contributes.walkthroughs` guide connecting them.
  - `CHANGELOG.md:5` mentions `"Bumped bundled extension versions for the 0.2.0 suite release"`, whereas VS Code extension packs always resolve latest Marketplace versions (and sibling extensions currently span `0.2.0`–`0.5.0`).

---

## 2. Recommended New Features

1. **Interactive "Getting Started" Walkthrough (`contributes.walkthroughs`)**: Guided tracks for **Firmware Bring-Up** (`.svd` + `.ld` + `.elf` + `.map` + `.su` + `.hex`) and **Automotive Bus** (`.dbc` + `.ldf`), with direct command buttons (`canmap.openAnalyzer`, `ldf.openAnalyzer`, `ldscript.openAnalyzer`, `ldmap.openAnalyzer`, `svdmap.openViewer`, `hexviewer.compareSelected`).
2. **CI Manifest Parity & Compatibility Matrix**: Automated CI check validating `package.json` ↔ `extension.vsixmanifest` parity, plus a compatibility table in `README.md` showing each bundled extension's tested version and file extensions.
3. **Recommended Firmware Workspace Settings Preset**: Document (or provide a quick setup snippet for) `files.associations` and `workbench.editorAssociations` for `.ld.in`, `.axf`, `.out`, `.map`, `.dbc`, and `.hex`.
4. **Suite-Wide Build Artifact Dashboard (Companion Coordinator)**: A lightweight overview command/panel scanning a build output folder for `.elf`, `.map`, `.ld`, `.su`, `.hex`, `.svd`, `.dbc`, and `.ldf` files to summarize Flash/RAM usage, max stack frame, and bus message counts with deep links between tools.

---

## 3. Suggested Priority Order

| Priority | Item | Effort | Impact |
| :--- | :--- | :--- | :--- |
| **P0** | Add `.vscodeignore` + complete `package.json` metadata & dynamic `make_vsix.ps1` | Small | Clean Marketplace packaging |
| **P0** | Add CI parity validation (`package.json` ↔ `extension.vsixmanifest`) | Small | Prevents release drift |
| **P1** | Add `contributes.walkthroughs` ("Getting Started with EmbeddedMap") | Small–Medium | Much better first-run onboarding |
| **P2** | Compatibility matrix + recommended `.vscode/settings.json` presets | Small | Easier team adoption |
| **P3** | Suite-wide Build Artifact Dashboard linking all 8 tools | Medium–Large | Unified embedded IDE experience |
