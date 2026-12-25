// Keys and the channel token stay on the streamer's PC, encrypted with Windows DPAPI for their own account:
// another Windows user, or the file copied to another PC, cannot read them. PowerShell does the DPAPI call, so
// the program needs no native modules; the secret travels through stdin, never the command line.
import { execFile } from 'node:child_process';

const run = (script: string, input: string): Promise<string> =>
  new Promise((resolve, reject) => {
    const child = execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', script],
      { windowsHide: true, timeout: 20_000 },
      (error, stdout) => (error ? reject(new Error('DPAPI failed')) : resolve(stdout.trim())),
    );
    child.stdin?.end(input);
  });

const PREFIX =
  'Add-Type -AssemblyName System.Security; $in = [Console]::In.ReadToEnd().Trim(); $scope = [Security.Cryptography.DataProtectionScope]::CurrentUser;';

export const protect = (secret: string): Promise<string> =>
  secret
    ? run(
        `${PREFIX} [Convert]::ToBase64String([Security.Cryptography.ProtectedData]::Protect([Text.Encoding]::UTF8.GetBytes($in), $null, $scope))`,
        secret,
      )
    : Promise.resolve('');

export const unprotect = (sealed: string): Promise<string> =>
  sealed
    ? run(
        `${PREFIX} [Text.Encoding]::UTF8.GetString([Security.Cryptography.ProtectedData]::Unprotect([Convert]::FromBase64String($in), $null, $scope))`,
        sealed,
      )
    : Promise.resolve('');
