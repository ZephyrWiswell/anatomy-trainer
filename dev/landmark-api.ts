import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Plugin } from 'vite';
import type { Item, Unit } from '../src/content/types.ts';

export function upsertItem(unit: Unit, item: Item): Unit {
  const exists = unit.items.some((i) => i.id === item.id);
  return { ...unit, items: exists ? unit.items.map((i) => (i.id === item.id ? item : i)) : [...unit.items, item] };
}

/** Requiring JSON forces a CORS preflight, which other sites cannot pass. */
export function checkRequest(contentType: string | undefined): string | null {
  return contentType?.startsWith('application/json') ? null : 'expected application/json';
}

/** Dev-server only: lets the landmark editor save landmarks into content/units/*.json. */
export function landmarkApi(): Plugin {
  return {
    name: 'landmark-api',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/__api/landmark', (req, res) => {
        if (req.method !== 'POST') {
          res.statusCode = 405;
          res.end();
          return;
        }
        const bad = checkRequest(req.headers['content-type']);
        if (bad) {
          res.statusCode = 415;
          res.setHeader('content-type', 'application/json');
          res.end(JSON.stringify({ error: bad }));
          return;
        }
        let body = '';
        req.on('data', (chunk) => (body += chunk));
        req.on('end', () => {
          try {
            const { unitId, item } = JSON.parse(body) as { unitId: string; item: Item };
            if (!/^[a-z0-9-]+$/.test(unitId)) throw new Error('invalid unit id');
            if (item?.target?.kind !== 'landmark' || !item.id || !item.answer) throw new Error('invalid landmark');
            const file = resolve(server.config.root, 'content/units', `${unitId}.json`);
            if (!existsSync(file)) {
              res.statusCode = 404;
              res.setHeader('content-type', 'application/json');
              res.end('{"error":"unknown unit"}');
              return;
            }
            const unit = JSON.parse(readFileSync(file, 'utf8')) as Unit;
            writeFileSync(file, `${JSON.stringify(upsertItem(unit, item), null, 2)}\n`);
            res.setHeader('content-type', 'application/json');
            res.end('{"ok":true}');
          } catch (e) {
            res.statusCode = 400;
            res.setHeader('content-type', 'application/json');
            res.end(JSON.stringify({ error: (e as Error).message }));
          }
        });
      });
    },
  };
}
