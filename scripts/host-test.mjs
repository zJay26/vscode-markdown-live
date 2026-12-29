import { resolve } from 'node:path';
import { runTests } from '@vscode/test-electron';
import { runHostSuite, vscodeExecutable } from './host-test-utils.mjs';

const workspace = resolve('.local-test/workspace');
await runHostSuite(workspace, 'host-report.json', null, async suite => {
  await runTests({
    vscodeExecutablePath: await vscodeExecutable(),
    extensionDevelopmentPath: resolve('.'),
    extensionTestsPath: suite,
    launchArgs: [workspace, '--disable-workspace-trust', '--skip-welcome', '--skip-release-notes', '--user-data-dir', resolve('.local-test/profile'), '--extensions-dir', resolve('.local-test/extensions'), '--disable-telemetry'],
  });
});
