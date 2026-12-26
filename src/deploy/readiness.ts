import { get } from 'node:http';
import type { Plan } from './project.ts';
import { owns } from './session.ts';

function request(port: number, path: string, expected?: string): Promise<boolean> {
  return new Promise(resolve => {
    const req = get({ host: '127.0.0.1', port, path, agent: false, signal: AbortSignal.timeout(5000) }, res => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', chunk => {
        if (body.length < 65536) body += chunk;
      });
      res.on('error', () => resolve(false));
      res.on('end', () => {
        if (res.statusCode !== 200) return resolve(false);
        if (path === '/') return resolve(/<html[\s>]/i.test(body));
        try {
          const info = JSON.parse(body);
          resolve(info.status === 'UP' && (!expected || info.version === undefined || info.version === expected));
        }
        catch { resolve(false); }
      });
    });
    req.on('error', () => resolve(false));
  });
}

// Only probe an HTTP listener after both loopback ports have the expected owners.
export async function isReady(plan: Plan, appPid?: number, mysqlPid?: number) {
  const { httpPort, mysqlPort } = plan.site;
  if (!appPid || !mysqlPid || !owns(mysqlPid, mysqlPort) || !owns(appPid, httpPort)) return false;
  return await request(httpPort, plan.project.healthPath, plan.project.version) && await request(httpPort, '/');
}
