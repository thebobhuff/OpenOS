import { timingSafeEqual } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { askMuse, museStatus } from '../preview/muse-bridge.mjs';

const file = process.env.BOBOS_WEAR_MUSE_TOKEN_FILE;
if (!file) throw new Error('Set BOBOS_WEAR_MUSE_TOKEN_FILE to the watch build token file.');
const token = (await readFile(file, 'utf8')).trim();
if (!/^[a-f0-9]{64}$/.test(token)) throw new Error('Use a random 32-byte hexadecimal token.');
const expected = Buffer.from('Bearer ' + token);

createServer(async (request, response) => {
  const reply = (status, data) => response.writeHead(status, {
    'Content-Type': 'application/json', 'Cache-Control': 'no-store',
  }).end(JSON.stringify(data));
  const authorization = Buffer.from(request.headers.authorization || '');
  if (authorization.length !== expected.length || !timingSafeEqual(authorization, expected)) {
    return reply(401, { status: 'unauthorized' });
  }
  if (request.method === 'GET' && request.url === '/status') return reply(200, await museStatus());
  const mode = request.url;
  if (request.method !== 'POST' || !['/voice', '/text'].includes(mode)) {
    return reply(404, { status: 'not-found' });
  }
  const limit = mode === '/voice' ? 960044 : 1120;
  const length = Number(request.headers['content-length']);
  if (!Number.isInteger(length) || length < 1 || length > limit) {
    return reply(400, { status: 'invalid-message' });
  }
  const chunks = [];
  let count = 0;
  try {
    for await (const chunk of request) {
      count += chunk.length;
      if (count > length) return reply(400, { status: 'invalid-message' });
      chunks.push(chunk);
    }
    const body = Buffer.concat(chunks);
    if (mode === '/voice') {
      if (count !== length || count <= 44 || count % 2 !== 0 ||
          body.toString('ascii', 0, 4) !== 'RIFF' || body.readUInt32LE(4) !== count - 8 ||
          body.toString('ascii', 8, 16) !== 'WAVEfmt ' || body.readUInt32LE(16) !== 16 ||
          body.readUInt16LE(20) !== 1 || body.readUInt16LE(22) !== 1 || body.readUInt32LE(24) !== 24000 ||
          body.readUInt16LE(34) !== 16 || body.toString('ascii', 36, 40) !== 'data' ||
          body.readUInt32LE(40) !== count - 44) return reply(400, { status: 'invalid-message' });
      return reply(200, await askMuse('', body));
    }
    const message = body.toString('utf8').trim();
    if (!message || message.length > 280) return reply(400, { status: 'invalid-message' });
    return reply(200, await askMuse(message));
  } catch {
    if (!response.destroyed) reply(500, { status: 'unavailable' });
  }
}).listen(4187, '127.0.0.1', () => console.log('Watch Muse relay is listening on loopback port 4187.'));
