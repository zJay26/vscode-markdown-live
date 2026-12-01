import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { copyFile, mkdir, readFile, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { build } from 'esbuild';
import { downloadAndUnzipVSCode } from '@vscode/test-electron';

export function vscodeExecutable() {
  return process.env.VSCODE_EXECUTABLE || downloadAndUnzipVSCode('1.96.3');
}

export async function wslTarget() {
  const distro = process.env.WSL_DISTRO_NAME || 'Ubuntu';
  const { stdout } = await promisify(execFile)('wsl.exe', ['-d', distro, '--', 'wslpath', '-a', resolve('.')]);
  const path = stdout.trim();
  if (!path.startsWith('/')) throw new Error('wslpath did not return an absolute repository path');
  const root = path.split('/').map(encodeURIComponent).join('/');
  return { remote: `wsl+${distro}`, root: `vscode-remote://wsl+${encodeURIComponent(distro)}${root}` };
}

export async function runHostSuite(workspace, reportName, expectedRemote, launch) {
  const report = join(workspace, 'host-report.json');
  const artifact = join('artifacts', reportName);
  await mkdir(workspace, { recursive: true });
  await mkdir('artifacts', { recursive: true });
  await rm(report, { force: true });
  await rm(artifact, { force: true });
  const suite = resolve('dist/host-tests.cjs');
  await build({ entryPoints: ['tests/host/suite.ts'], bundle: true, platform: 'node', format: 'cjs', target: 'node20', external: ['vscode'], outfile: suite });
  try {
    await launch(suite);
  } finally {
    if (existsSync(report)) await copyFile(report, artifact);
  }
  const result = JSON.parse(await readFile(report, 'utf8'));
  if (result.remoteName !== expectedRemote || !result.report?.length || result.report.some(check => !check.passed)) {
    throw new Error(`Unexpected host test result in ${report}`);
  }
}
