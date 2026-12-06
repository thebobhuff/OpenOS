import { createServer } from 'node:http';
import { isIP } from 'node:net';
import { serveRelease } from '../preview/updates.mjs';

const host = process.argv[2] || '127.0.0.1';
const port = Number(process.argv[3] || 4175);
if (!isIP(host) || !Number.isInteger(port) || port < 1024 || port > 65535) {
  throw new Error('Usage: node tools/serve-updates.mjs [LOCAL_IP] [PORT]');
}

const server = createServer((request, response) => {
  if (request.url.startsWith('/release/')) void serveRelease(request, response);
  else response.writeHead(404).end();
}).listen(port, host, () => {
  console.log(`Signed updates available at http://${isIP(host) === 6 ? `[${host}]` : host}:${port}/release/`);
});

if (process.argv[4] === '--managed') {
  process.stdin.resume();
  process.stdin.once('end', () => {
    server.close();
    server.closeAllConnections();
  });
}
