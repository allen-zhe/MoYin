'use strict';

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const root = path.join(__dirname, '..');
const buildDir = path.join(root, 'build');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const version = String(pkg.version || '0.0.0');
const cscCandidates = [
  path.join(process.env.WINDIR || 'C:\\Windows', 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe'),
  path.join(process.env.WINDIR || 'C:\\Windows', 'Microsoft.NET', 'Framework', 'v4.0.30319', 'csc.exe'),
];
const csc = cscCandidates.find((p) => fs.existsSync(p));
if (!csc) {
  console.error('[installer-ui] csc.exe not found');
  process.exit(1);
}

function dirBytes(dir) {
  let total = 0;
  if (!fs.existsSync(dir)) return 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    try {
      if (entry.isDirectory()) total += dirBytes(full);
      else if (entry.isFile()) total += fs.statSync(full).size;
    } catch { /* ignore transient files */ }
  }
  return total;
}

const unpacked = path.join(root, 'release', 'win-unpacked');
const installedBytes = dirBytes(unpacked);
const versionParts = version.replace(/^v/i, '').split('.').map((n) => Number(n) || 0);
while (versionParts.length < 4) versionParts.push(0);
const fileVersion = versionParts.slice(0, 4).join('.');

const info = `using System.Reflection;

[assembly: AssemblyTitle("墨印 MoPrint 安装器")]
[assembly: AssemblyDescription("墨印 MoPrint 安装界面")]
[assembly: AssemblyCompany("allen-zhe")]
[assembly: AssemblyProduct("墨印 MoPrint")]
[assembly: AssemblyCopyright("Copyright © 2026 allen-zhe. AGPL-3.0-or-later.")]
[assembly: AssemblyVersion("${fileVersion}")]
[assembly: AssemblyFileVersion("${fileVersion}")]
[assembly: AssemblyInformationalVersion("${version}")]

namespace MoPrintInstaller
{
    internal static class BuildInfo
    {
        public const string Version = "${version}";
        public const long InstalledBytes = ${installedBytes}L;
    }
}
`;
const infoPath = path.join(buildDir, 'InstallerUiBuildInfo.cs');
fs.writeFileSync(infoPath, info, 'utf8');

const source = path.join(buildDir, 'InstallerUI.cs');
if (!fs.existsSync(source)) {
  console.error('[installer-ui] source missing:', source);
  process.exit(1);
}

const out = path.join(buildDir, 'MoPrint.InstallerUI.exe');
const args = [
  '/nologo',
  '/target:winexe',
  '/platform:x64',
  '/optimize+',
  '/codepage:65001',
  '/reference:System.dll',
  '/reference:System.Core.dll',
  '/reference:System.Drawing.dll',
  '/reference:System.Windows.Forms.dll',
  `/win32icon:${path.join(buildDir, 'icon.ico')}`,
  `/win32manifest:${path.join(buildDir, 'InstallerUI.manifest')}`,
  `/resource:${path.join(buildDir, 'icon.png')},MoPrint.InstallerUI.icon.png`,
  `/resource:${path.join(buildDir, 'license-ui.txt')},MoPrint.InstallerUI.license.txt`,
  `/out:${out}`,
  infoPath,
  source,
];
const result = spawnSync(csc, args, { stdio: 'inherit', windowsHide: true });
if (result.error) {
  console.error('[installer-ui]', result.error.message);
  process.exit(1);
}
if (result.status !== 0) {
  console.error('[installer-ui] compiler exited with', result.status);
  process.exit(result.status || 1);
}
console.log(`[installer-ui] built ${path.basename(out)} (${version}, installed bytes ${installedBytes})`);
