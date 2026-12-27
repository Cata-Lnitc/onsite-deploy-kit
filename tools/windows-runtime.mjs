import { execFileSync } from 'node:child_process';
import { copyFileSync, lstatSync, mkdirSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

export function copy(from, to) {
  const stat = lstatSync(from);
  if (stat.isDirectory()) {
    mkdirSync(to, { recursive: true });
    for (const name of readdirSync(from)) {
      if ((name.startsWith('.') && name !== '.signature.p7s') || /\.(?:key|pem|pfx|cnf|env|log|map|ini|bak|zip|sql|ts)$/i.test(name)) {
        throw new Error('Remove private files and source maps from distribution inputs: ' + name);
      }
      copy(join(from, name), join(to, name));
    }
  } else if (stat.isFile()) copyFileSync(from, to);
  else throw new Error('Links are not supported: ' + from);
}

export function compiler(jdk, build) {
  return (name, args) => {
    execFileSync(join(jdk, 'bin', name + '.exe'), [
      '-J-Xmx256m', '-J-XX:ActiveProcessorCount=1', '-J-XX:+UseSerialGC', ...args
    ], { cwd: build, windowsHide: true, stdio: 'inherit', env: {
      SystemRoot: process.env.SystemRoot, PATH: join(process.env.SystemRoot, 'System32'),
      TMP: build, TEMP: build, JAVA_HOME: jdk
    } });
  };
}

export function buildJavaDatabase(jdk,server,build,output) {
  const mysql = join(output,'mysql');
  for (const dir of ['bin','share','lib/plugin']) mkdirSync(join(mysql,dir),{recursive:true});
  const javaTool = compiler(jdk,build);
  javaTool('jlink', ['--add-modules', 'java.se,jdk.httpserver,jdk.crypto.ec,jdk.charsets,jdk.unsupported,jdk.management,jdk.zipfs',
    '--strip-debug', '--no-header-files', '--no-man-pages', '--output', join(output, 'java')]);

  for (const file of ['LICENSE', 'README', 'share/english', 'share/charsets', 'lib/private', 'lib/plugin/component_reference_cache.dll']) copy(join(server, file), join(mysql, file));
  for (const file of readdirSync(join(server, 'bin'))) {
    if (/^(mysql|mysqld|mysqldump)\.exe$/i.test(file) || (/\.dll$/i.test(file) && !file.includes('debug'))) {
      copy(join(server, 'bin', file), join(mysql, 'bin', file));
    }
  }
}
