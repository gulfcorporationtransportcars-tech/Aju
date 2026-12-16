#!/usr/bin/env node
'use strict';
/**
 * Build the release folder and its zip from the committed tree:
 *
 *   npm run package                 (builds the app first)
 *   node scripts/package-release.cjs --skip-build
 *
 * release/modern-mastiff-erp/
 *   app/                  the production build (dist/)
 *   server.cjs, lib/      the office server (server/)
 *   restore-backup.cjs
 *   Start-Windows.bat, Start-Demo.bat, Restore-Backup.bat, start-mac-linux.sh, INSTALL.txt   (server/release/)
 * release/modern-mastiff-erp.zip
 *
 * A data folder in the release folder (someone ran the server from it) is never removed and never zipped.
 * Node built-ins only: the zip is written here (deflate + CRC-32).
 */
const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const ROOT = path.resolve(__dirname, '..');
const RELEASE = path.join(ROOT, 'release');
const NAME = 'modern-mastiff-erp';
const OUT = path.join(RELEASE, NAME);
const ZIP = path.join(RELEASE, `${NAME}.zip`);
/** What this script puts in the release folder (everything else there is left alone). */
const GENERATED = ['app', 'lib', 'server.cjs', 'restore-backup.cjs', 'Start-Windows.bat', 'Start-Demo.bat', 'Restore-Backup.bat', 'start-mac-linux.sh', 'INSTALL.txt'];
const KEEP_OUT_OF_ZIP = new Set(['data', 'data-demo']);

function copyDir(from, to) {
  fs.mkdirSync(to, { recursive: true });
  for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
    const source = path.join(from, entry.name);
    const target = path.join(to, entry.name);
    if (entry.isDirectory()) copyDir(source, target);
    else fs.copyFileSync(source, target);
  }
}

/* ----------------------------------- zip ----------------------------------- */

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buffer) {
  let crc = 0xffffffff;
  for (let i = 0; i < buffer.length; i++) crc = CRC_TABLE[(crc ^ buffer[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function dosTime(date) {
  const time = (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2);
  const day = ((date.getFullYear() - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate();
  return { time, day };
}

/** Files under `dir` as `[zip path, absolute path]`, prefixed with `prefix/`. */
function listFiles(dir, prefix) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    if (prefix === NAME && KEEP_OUT_OF_ZIP.has(entry.name)) continue;
    const absolute = path.join(dir, entry.name);
    const name = `${prefix}/${entry.name}`;
    if (entry.isDirectory()) out.push(...listFiles(absolute, name));
    else out.push([name, absolute]);
  }
  return out;
}

function writeZip(files, target) {
  const locals = [];
  const central = [];
  let offset = 0;
  const { time, day } = dosTime(new Date());
  for (const [name, absolute] of files) {
    const data = fs.readFileSync(absolute);
    const deflated = zlib.deflateRawSync(data, { level: 9 });
    const stored = deflated.length < data.length;
    const body = stored ? deflated : data;
    const nameBytes = Buffer.from(name, 'utf8');
    const crc = crc32(data);
    // Unix mode for the shell script (executable), regular files otherwise.
    const mode = name.endsWith('.sh') ? 0o100755 : 0o100644;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6); // UTF-8 names
    local.writeUInt16LE(stored ? 8 : 0, 8);
    local.writeUInt16LE(time, 10);
    local.writeUInt16LE(day, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBytes.length, 26);
    local.writeUInt16LE(0, 28);
    locals.push(local, nameBytes, body);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE((3 << 8) | 20, 4); // made by Unix, so the mode below is read
    entry.writeUInt16LE(20, 6);
    entry.writeUInt16LE(0x0800, 8);
    entry.writeUInt16LE(stored ? 8 : 0, 10);
    entry.writeUInt16LE(time, 12);
    entry.writeUInt16LE(day, 14);
    entry.writeUInt32LE(crc, 16);
    entry.writeUInt32LE(body.length, 20);
    entry.writeUInt32LE(data.length, 24);
    entry.writeUInt16LE(nameBytes.length, 28);
    entry.writeUInt16LE(0, 30);
    entry.writeUInt16LE(0, 32);
    entry.writeUInt16LE(0, 34);
    entry.writeUInt16LE(0, 36);
    entry.writeUInt32LE((mode << 16) >>> 0, 38);
    entry.writeUInt32LE(offset, 42);
    central.push(entry, nameBytes);
    offset += 30 + nameBytes.length + body.length;
  }
  const centralSize = central.reduce((sum, part) => sum + part.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(centralSize, 12);
  end.writeUInt32LE(offset, 16);
  fs.writeFileSync(target, Buffer.concat([...locals, ...central, end]));
}

/* ---------------------------------- main ----------------------------------- */

function main() {
  const skipBuild = process.argv.includes('--skip-build');
  if (!skipBuild) execSync('npm run build', { cwd: ROOT, stdio: 'inherit' });
  const dist = path.join(ROOT, 'dist');
  if (!fs.existsSync(path.join(dist, 'index.html'))) throw new Error('dist/ has no build: run npm run build first');

  fs.mkdirSync(OUT, { recursive: true });
  for (const name of GENERATED) fs.rmSync(path.join(OUT, name), { recursive: true, force: true });
  copyDir(dist, path.join(OUT, 'app'));
  fs.copyFileSync(path.join(ROOT, 'server', 'server.cjs'), path.join(OUT, 'server.cjs'));
  fs.copyFileSync(path.join(ROOT, 'server', 'restore-backup.cjs'), path.join(OUT, 'restore-backup.cjs'));
  fs.mkdirSync(path.join(OUT, 'lib'));
  for (const file of fs.readdirSync(path.join(ROOT, 'server', 'lib'))) {
    if (file.endsWith('.cjs')) fs.copyFileSync(path.join(ROOT, 'server', 'lib', file), path.join(OUT, 'lib', file));
  }
  for (const file of ['Start-Windows.bat', 'Start-Demo.bat', 'Restore-Backup.bat', 'start-mac-linux.sh', 'INSTALL.txt']) {
    fs.copyFileSync(path.join(ROOT, 'server', 'release', file), path.join(OUT, file));
  }
  fs.chmodSync(path.join(OUT, 'start-mac-linux.sh'), 0o755);

  const files = listFiles(OUT, NAME);
  fs.rmSync(ZIP, { force: true });
  writeZip(files, ZIP);
  console.log(`Release folder: ${path.relative(ROOT, OUT)} (${files.length} files)`);
  console.log(`Zip:            ${path.relative(ROOT, ZIP)} (${(fs.statSync(ZIP).size / 1024 / 1024).toFixed(1)} MB)`);
}

main();
