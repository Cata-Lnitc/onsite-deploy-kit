// Preview only. No listening socket, DNS lookup, firewall rule or certificate installation.
import { isIPv4 } from 'node:net';
import { parseArgs } from 'node:util';
import { boundedInt, check, hostName, portsOf } from './config.ts';
import type { Suite } from './config.ts';

export function localAddress(value: string) {
  check(isIPv4(value) && (value === '127.0.0.1' || /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(value)),
    'Use a dedicated private IPv4 address or 127.0.0.1');
  return value;
}
export function gateway(suite: Suite, ip: string, port: number, previous?: string) {
  localAddress(ip);
  boundedInt(port,1,65535,'TLS listener');
  check(port === 443 || port >= 1024,'Choose HTTPS or a non-privileged listener');
  check(!portsOf(suite.site).includes(port),'Gateway conflicts with a component');
  if (previous) check(localAddress(previous) !== ip,'Previous DNS address equals the new one');
  const config = ['{','  admin off','  auto_https off','  servers {','    protocols h1 h2','  }','}'];
  const hosts: string[] = [];
  for (const app of ['java','python'] as const) {
    const hostname = suite.site[app + 'Name' as 'javaName'|'pythonName'];
    if (!hostname) continue;
    hosts.push(hostName(hostname));
    const backend = app === 'java' ? suite.site.javaPort : suite.site.pythonPort;
    const tls = app === 'java' && suite.policy.tlsCa;
    const prefix = app === 'java' ? suite.policy.prefix : 'ODK';
    check(/^[A-Z][A-Z0-9]{1,15}$/.test(prefix) && backend,'Invalid upstream');
    config.push('',`https://${hostname}:${port} {`,`  bind ${ip}`,
      '  tls gateway.pem gateway.key','  route {',
      '    @internal path_regexp internal (?i)^/+(api/+v1/+ops|health|actuator)([/;]|$)',
      '    respond @internal 404','    request_header -Forwarded','    request_header -X-Forwarded-For',
      `    request_header -X-${prefix}-Ops-Token`,
      `    reverse_proxy ${tls?'https://':''}127.0.0.1:${backend} {`,
      ...(tls?['      transport http {','        tls_trust_pool file upstream-ca.pem','      }']:[]),
      '    }','  }','}');
  }
  check(hosts.length,'Configure an approved gateway name first');
  return { caddy:config.join('\n') + '\n',
    dns:hosts.map(name=>name + '. 300 IN A ' + ip).join('\n') + '\n',
    hosts:hosts.map(name=>ip + ' ' + name).join('\n') + '\n',
    rollback:previous ? hosts.map(name=>name + '. 300 IN A ' + previous).join('\n') + '\n' : null };
}
export function networkPlan(suite: Suite,args: string[]) {
  const {values} = parseArgs({args,strict:true,options:{
    bind:{type:'string',default:'127.0.0.1'},port:{type:'string',default:'9443'},
    previous:{type:'string'},format:{type:'string',default:'caddy'}
  }});
  const result = gateway(suite,values.bind!,Number(values.port),values.previous);
  const format = values.format as keyof typeof result;
  check(Object.hasOwn(result,format) && result[format],'Choose caddy, dns, hosts or rollback with --previous');
  process.stdout.write(result[format]);
  return 0;
}
