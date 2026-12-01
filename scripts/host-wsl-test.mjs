import { spawn } from 'node:child_process';
import { cp, mkdir } from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';
import { homedir } from 'node:os';
import { runHostSuite, vscodeExecutable, wslTarget } from './host-test-utils.mjs';

const workspace = '.local-test/wsl-workspace';
const target = await wslTarget();
const extensions = resolve('.local-test/wsl-extensions');
const remoteExtension = process.env.WSL_EXTENSION_PATH || join(homedir(), '.vscode/extensions/ms-vscode-remote.remote-wsl-0.88.5');
await mkdir(extensions, { recursive: true });
await cp(remoteExtension, join(extensions, basename(remoteExtension)), { recursive: true });
await runHostSuite(workspace, 'host-wsl-report.json', 'wsl', async () => {
  const args = [
    `--folder-uri=${target.root}/${workspace}`, `--remote=${target.remote}`,
    `--user-data-dir=${resolve('.local-test/wsl-profile')}`, `--extensions-dir=${extensions}`,
    `--extensionDevelopmentPath=${target.root}`, `--extensionTestsPath=${target.root}/dist/host-tests.cjs`,
    '--disable-workspace-trust', '--skip-welcome', '--skip-release-notes', '--disable-updates', '--disable-telemetry',
  ];
  const executable = await vscodeExecutable();
  await new Promise((resolve, reject) => {
    const child = spawn(executable, args, { windowsHide: true, stdio: 'inherit' });
    child.once('error', reject);
    child.once('exit', code => code === 0 ? resolve() : reject(new Error(`WSL host exited ${code}`)));
  });
});
