'use strict';
// FileZilla from Tree Host: the SFTP card's "Download FileZilla" button, so customers don't have to find the right
// installer (or the one with bundled offers) on another site. FileZilla is free software (GPL), so we may hand out
// the official, unchanged installers as long as we also point to its source code (the card and the guide do).
//
// The installers aren't in git (tens of MB each, and new versions often). Put the plain ones from
// https://filezilla-project.org/download.php?show_all=1 in <TREEHOST_DATA>/downloads/filezilla/ (any you have):
//   FileZilla_<version>_win64-setup.exe               Windows
//   FileZilla_<version>_macos-arm64.app.tar.bz2       Mac with Apple silicon (M1 and newer)
//   FileZilla_<version>_macos-x86.app.tar.bz2         Mac with Intel
//   FileZilla_<version>_x86_64-linux-gnu.tar.xz       Linux
// The newest version of each is offered; deploy/doctor.sh says which are missing.

const fsp = require('fs').promises;
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PLATFORMS = [
  { id: 'windows', label: 'Windows', re: /^FileZilla_([\d.]+)_win64-setup\.exe$/i },
  { id: 'mac-arm', label: 'Mac (Apple silicon)', re: /^FileZilla_([\d.]+)_macos-arm64\.app\.tar\.bz2$/i },
  { id: 'mac-intel', label: 'Mac (Intel)', re: /^FileZilla_([\d.]+)_macos-x86\.app\.tar\.bz2$/i },
  { id: 'linux', label: 'Linux', re: /^FileZilla_([\d.]+)_x86_64-linux-gnu\.tar\.xz$/i },
];

/** -1, 0 or 1 for dotted version numbers ('3.69.1' < '3.70.0'). */
function compareVersions(a, b) {
  const x = String(a).split('.').map(Number);
  const y = String(b).split('.').map(Number);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] || 0) - (y[i] || 0);
    if (d) return d < 0 ? -1 : 1;
  }
  return 0;
}

/** From a folder's file names: the newest installer for each platform, { platformId: { file, version } }. */
function pickInstallers(names) {
  const out = {};
  for (const name of names) {
    for (const p of PLATFORMS) {
      const m = p.re.exec(name);
      if (m && (!out[p.id] || compareVersions(m[1], out[p.id].version) > 0)) out[p.id] = { file: name, version: m[1] };
    }
  }
  return out;
}

const hashes = new Map(); // full path -> { mtimeMs, size, sha256 }
function sha256File(full) {
  return new Promise((resolve, reject) => {
    const h = crypto.createHash('sha256');
    fs.createReadStream(full).on('error', reject).on('data', (d) => h.update(d)).on('end', () => resolve(h.digest('hex')));
  });
}

/** What's on offer: [{ id, label, file, version, size, sha256 }] in PLATFORMS order (only what's in the folder). */
async function listInstallers(dir) {
  const names = await fsp.readdir(dir).catch(() => []);
  const picked = pickInstallers(names);
  const out = [];
  for (const p of PLATFORMS) {
    const it = picked[p.id];
    if (!it) continue;
    const full = path.join(dir, it.file);
    const st = await fsp.stat(full).catch(() => null);
    if (!st || !st.isFile()) continue;
    let h = hashes.get(full);
    if (!h || h.mtimeMs !== st.mtimeMs || h.size !== st.size) {
      h = { mtimeMs: st.mtimeMs, size: st.size, sha256: await sha256File(full) };
      hashes.set(full, h);
    }
    out.push({ id: p.id, label: p.label, file: it.file, version: it.version, size: st.size, sha256: h.sha256 });
  }
  return out;
}

module.exports = { PLATFORMS, pickInstallers, listInstallers, compareVersions };
