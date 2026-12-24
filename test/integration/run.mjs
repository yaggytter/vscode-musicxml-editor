import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { runTests } from '@vscode/test-electron';

// Started from a VS Code terminal, this variable would make Electron run as plain Node.js.
delete process.env.ELECTRON_RUN_AS_NODE;

await runTests({
  extensionDevelopmentPath: resolve('.'),
  extensionTestsPath: resolve('test/integration/preview.cjs'),
  launchArgs: ['--disable-extensions', '--disable-workspace-trust', `--user-data-dir=${mkdtempSync(join(tmpdir(), 'mxl-'))}`],
});
