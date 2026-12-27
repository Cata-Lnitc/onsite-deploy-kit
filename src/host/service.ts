import { join, posix } from 'node:path';

function xml(s: string) {
  return s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
}

export function servicePlan(platform: NodeJS.Platform, site: string, profile: 'node' | 'java' | 'suite', root: string, executable: string) {
  if (!/^[a-z][a-z0-9-]{0,39}$/.test(site) || /[\x00-\x1f]/.test(root + executable)) throw new Error('Invalid service identity');
  const name = 'ODK-' + profile + '-' + site;
  if (platform === 'win32') {
    const path = join(root, 'runtime', 'ServiceHost.exe');
    if (!/^[a-z]:\\/i.test(path) || path.includes('"')) throw new Error('Local executable required');
    return [
      '# Review only. Run separately as an administrator after stopping the portable instance.',
      '# Use the same dedicated non-system identity that provisioned the private data.',
      '$credential = Get-Credential',
      `$binary = '"${path.replaceAll("'", "''")}" ${name} ${profile}'`,
      `New-Service -Name '${name}' -BinaryPathName $binary -Credential $credential -StartupType Automatic`,
      ...(profile === 'suite' ? [
        '# Recovery tab in services.msc: restart after 1 and 2 minutes, then Take No Action.',
        '# Reset the failure count after one day. Review the service account logon right before starting.'
      ] : []),
      `Start-Service -Name '${name}'`
    ].join('\n');
  }
  if (profile !== 'node' || !posix.isAbsolute(root) || !posix.isAbsolute(executable)) throw new Error('Unix Node profile required');
  const args = [executable, '--no-addons', posix.join(root, 'src', 'cli.ts'), 'node-app', 'serve'];
  if (platform === 'linux') {
    if (/["\\%$\x00-\x1f]/.test(root + executable)) throw new Error('Use a simple local path for the systemd template');
    return [
      '# User service. Review before installing.', '[Unit]', 'Description=' + name, '',
      '[Service]', 'Type=exec', 'WorkingDirectory=' + root,
      'ExecStart=' + args.map(arg => '"' + arg + '"').join(' '), 'Restart=on-failure',
      'RestartSec=10s', 'TimeoutStopSec=45s', 'UMask=0077', 'NoNewPrivileges=true', '',
      '[Install]', 'WantedBy=default.target'
    ].join('\n');
  }
  if (platform === 'darwin') {
    return [
      '<?xml version="1.0" encoding="UTF-8"?>', '<plist version="1.0"><dict>',
      '  <key>Label</key><string>dev.onsite.' + xml(name.toLowerCase()) + '</string>',
      '  <key>WorkingDirectory</key><string>' + xml(root) + '</string>',
      '  <key>ProgramArguments</key><array>', ...args.map(a => '    <string>' + xml(a) + '</string>'),
      '  </array>', '  <key>RunAtLoad</key><true/>',
      '  <key>KeepAlive</key><dict><key>SuccessfulExit</key><false/></dict>',
      '  <key>ThrottleInterval</key><integer>10</integer>', '</dict></plist>'
    ].join('\n');
  }
  throw new Error('No service profile available');
}
