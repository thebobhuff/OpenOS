import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';

const temp = await mkdtemp(join(tmpdir(), 'galaxy-muse-'));
const data = process.env.XDG_DATA_HOME || join(homedir(), '.local', 'share');
process.env.GALAXY_MUSE_VENV ||= join(data, 'galaxy-os', 'muse-sdk');
process.env.XDG_DATA_HOME = temp;
process.env.MUSEGADGET_SOCKET = join(temp, 'muse.sock');
const { askMuse, museStatus } = await import('../preview/muse-bridge.mjs');
const module = await readFile(new URL('../preview/voice-note.js', import.meta.url));
const { encodeWav } = await import(`data:text/javascript;base64,${module.toString('base64')}`);

const requests = [];
const fixture = createServer((socket) => {
  let request = '';
  socket.setEncoding('utf8');
  socket.on('data', (chunk) => {
    request += chunk;
    if (!request.includes('\n')) return;
    const command = JSON.parse(request);
    if (command.op === 'galaxy_voice_status') {
      socket.end('{"voice":"ready"}\n');
      return;
    }
    requests.push(command);
    const reply = command.op === 'galaxy_voice' ? { ok: true, reply: 'Voice note received' } : requests.length === 1
      ? { ok: true, reply: 'Hello from the test service.' }
      : { ok: true, reply: 'Partial reply', partial: true };
    socket.end(`${JSON.stringify(reply)}\n`);
  });
});

try {
  assert.deepEqual(await museStatus(), { status: 'service-offline', voice: false });
  fixture.listen(process.env.MUSEGADGET_SOCKET);
  await once(fixture, 'listening');
  assert.deepEqual(await museStatus(), { status: 'ready', voice: true });
  assert.deepEqual(await askMuse('Hello\nfrom the watch'), { status: 'reply', reply: 'Hello from the test service.' });
  assert.deepEqual(await askMuse('Second message'), { status: 'timeout', reply: 'Partial reply' });
  const wav = Buffer.from(encodeWav(Float32Array.of(-1, 0, 1)));
  assert.equal(wav.readUInt32LE(24), 24000);
  assert.equal(wav.readInt16LE(44), -32768);
  assert.equal(wav.readInt16LE(48), 32767);
  assert.deepEqual(await askMuse('', wav), { status: 'reply', reply: 'Voice note received' });
  assert.equal(requests[0].message, 'Hello\nfrom the watch');
  assert.equal(requests[0].wait, 40);
  assert.match(requests[0].session_id, /^[\da-f-]{36}$/i);
  assert.equal(requests[1].session_id, requests[0].session_id);
  assert.equal(requests[2].session_id, requests[0].session_id);
  assert.equal(requests[2].wav, wav.toString('base64'));
  console.log('PASS: installed Muse SDK CLI, reply, partial reply, PCM voice note and shared conversation');
} finally {
  if (fixture.listening) {
    fixture.close();
    await once(fixture, 'close');
  }
  await rm(temp, { recursive: true, force: true });
}
