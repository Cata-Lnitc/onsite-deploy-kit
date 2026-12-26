// Fictional records, no network dependencies. Bind the toolkit only to a trusted workstation.
import { readFileSync } from 'node:fs';

const assets = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/app.js', ['app.js', 'text/javascript; charset=utf-8']],
  ['/style.css', ['style.css', 'text/css; charset=utf-8']],
  ['/box.svg', ['box.svg', 'image/svg+xml']]
].map(([path, [name, type]]) => [path, { type, data: readFileSync(new URL('web/' + name, import.meta.url)) }]));

export function install(db) {
  db.exec(`CREATE TABLE parcels(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 60),
    state INTEGER NOT NULL DEFAULT 0 CHECK(state BETWEEN 0 AND 2),
    created TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  ) STRICT`);
  const insert = db.prepare('INSERT INTO parcels(id, name, state) VALUES (?, ?, ?)');
  for (const item of [[201, '蜂巢纸包装试样', 2], [202, '深海蓝色卡', 2], [203, '原木展架模型', 1],
                      [204, '棉麻收纳袋', 0], [205, '珊瑚橙色卡', 1], [206, '磨砂玻璃小样', 0]]) {
    insert.run(...item);
  }
}

export function check(db) {
  db.prepare('SELECT id, name, state, created FROM parcels LIMIT 1').get();
}

async function payload(req) {
  if (!/^application\/json(?:;|$)/i.test(req.headers['content-type'] ?? '')) return;
  const parts = [];
  let length = 0;
  for await (const chunk of req) {
    if ((length += chunk.length) > 512) return;
    parts.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(parts).toString('utf8')); } catch { return; }
}

export async function handle(req, res, db) {
  const reply = (status, item) => res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' }).end(JSON.stringify(item));
  if (req.method === 'GET' && assets.has(req.url)) {
    const { type, data } = assets.get(req.url);
    res.writeHead(200, { 'Content-Type': type }).end(data);
  } else if (req.method === 'GET' && req.url === '/api/parcels') {
    reply(200, db.prepare('SELECT id, name, state, created FROM parcels ORDER BY id DESC LIMIT 200').all());
  } else if (req.method === 'POST' && req.url === '/api/parcels') {
    const data = await payload(req);
    const name = typeof data?.name === 'string' ? data.name.trim() : '';
    if (!name || name.length > 60 || /[\x00-\x1f]/.test(name)) return reply(400, { error: 'name' });
    const result = db.prepare('INSERT INTO parcels(name) VALUES (?)').run(name);
    reply(201, { id: result.lastInsertRowid });
  } else if (req.method === 'POST' && /^\/api\/parcels\/[1-9]\d{0,9}\/advance$/.test(req.url)) {
    const data = await payload(req);
    if (![0, 1].includes(data?.state)) return reply(400, { error: 'state' });
    const result = db.prepare('UPDATE parcels SET state=state+1 WHERE id=? AND state=?').run(Number(req.url.split('/')[3]), data.state);
    reply(result.changes ? 200 : 409, { changed: result.changes });
  } else reply(404, { error: 'unknown route' });
}
