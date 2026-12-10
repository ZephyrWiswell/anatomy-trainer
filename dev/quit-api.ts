import type { Plugin } from 'vite';
import { checkRequest } from './landmark-api.ts';

const EXIT_DELAY_MS = 150; // lets the response reach the page before the server goes away

/** Dev-server only: lets the app's Quit button shut down the local server. */
export function quitApi(): Plugin {
  return {
    name: 'quit-api',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/__api/quit', (req, res) => {
        const bad = req.method !== 'POST' ? 'expected POST' : checkRequest(req.headers['content-type']);
        if (bad) {
          res.statusCode = req.method !== 'POST' ? 405 : 415;
          res.setHeader('content-type', 'application/json');
          res.end(JSON.stringify({ error: bad }));
          return;
        }
        res.setHeader('content-type', 'application/json');
        res.end('{"ok":true}');
        setTimeout(() => {
          void server.close().finally(() => process.exit(0));
        }, EXIT_DELAY_MS);
      });
    },
  };
}
