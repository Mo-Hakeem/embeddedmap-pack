const fs = require('fs');
const path = require('path');
const root = path.resolve(__dirname, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const xml = fs.readFileSync(path.join(root, 'extension.vsixmanifest'), 'utf8');
const id = (xml.match(/Identity[^>]*Id="([^"]+)"/) || [])[1];
const ver = (xml.match(/Identity[^>]*Version="([^"]+)"/) || [])[1];
const packProp = (xml.match(/Microsoft\.VisualStudio\.Code\.ExtensionPack" Value="([^"]+)"/) || [])[1];
const xmlIds = packProp ? packProp.split(',').map(s => s.trim()) : [];
const pkgIds = pkg.extensionPack || [];
const bad = [];
if (id !== pkg.name) bad.push(`manifest id ${id} != package name ${pkg.name}`);
if (ver !== pkg.version) bad.push(`manifest version ${ver} != package version ${pkg.version}`);
if (xmlIds.join(',') !== pkgIds.join(',')) bad.push('extensionPack list mismatch');
if (bad.length) { console.error(bad.join('\n')); process.exit(1); }
console.log('manifest parity OK');
