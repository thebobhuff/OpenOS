import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { access, mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { createConnection } from 'node:net';
import { join } from 'node:path';

const data = join(process.env.XDG_DATA_HOME || join(homedir(), '.local', 'share'), 'galaxy-os');
const executable = join(process.env.GALAXY_MUSE_VENV || join(data, 'muse-sdk'), 'bin', 'musegadget');
const sockets = process.env.MUSEGADGET_SOCKET ? [process.env.MUSEGADGET_SOCKET] :
  [join(data, 'muse.sock'), '/run/musegadget/musegadget.sock'];
const conversationFile = join(data, 'muse-conversation');
const uuid = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;
let sending = false;

async function findSocket() {
  for (const path of sockets) {
    try {
      if (!(await stat(path)).isSocket()) continue;
      await access(path, constants.W_OK);
      return path;
    } catch {
      continue;
    }
  }
}

function rpc(path, request, timeout) {
  return new Promise((resolve, reject) => {
    const client = createConnection(path, () => { client.write(`${JSON.stringify(request)}\n`); });
    let output = '';
    const timer = setTimeout(() => client.destroy(new Error('Muse request timed out')), timeout);
    client.setEncoding('utf8');
    client.on('data', (chunk) => {
      output += chunk;
      if (output.length > 32768) {
        client.destroy(new Error('Unexpected Muse response length'));
        return;
      }
      const end = output.indexOf('\n');
      if (end < 0) return;
      try {
        resolve(JSON.parse(output.slice(0, end)));
        client.destroy();
      } catch (error) {
        client.destroy(error);
      }
    });
    client.once('error', reject);
    client.once('close', () => {
      clearTimeout(timer);
      reject(new Error('Muse connection closed'));
    });
  });
}

export async function museStatus() {
  try {
    await access(executable, constants.X_OK);
  } catch {
    return { status: 'sdk-missing', voice: false };
  }
  const path = await findSocket();
  if (!path) return { status: 'service-offline', voice: false };
  try {
    const result = await rpc(path, { op: 'galaxy_voice_status' }, 1500);
    if (result.voice === 'offline') return { status: 'service-offline', voice: false };
    return { status: 'ready', voice: result.voice === 'ready' };
  } catch {
    return { status: 'service-offline', voice: false };
  }
}

async function conversation() {
  let saved;
  try {
    saved = (await readFile(conversationFile, 'utf8')).trim();
    if (uuid.test(saved)) return saved;
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  const id = randomUUID();
  await mkdir(data, { recursive: true, mode: 0o700 });
  await writeFile(conversationFile, `${id}\n`, { mode: 0o600 });
  return id;
}

function callSdk(message, session, socket) {
  return new Promise((resolve) => {
    const child = spawn(executable, ['send-user-msg', '--session-id', session, '--wait', '40', '-'], {
      stdio: ['pipe', 'pipe', 'ignore'],
      env: { ...process.env, MUSEGADGET_SOCKET: socket },
    });
    let output = '';
    const timeout = setTimeout(() => child.kill('SIGKILL'), 55_000);
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      if (output.length < 8192) output = (output + chunk).slice(0, 8192);
    });
    child.stdin.on('error', () => {});
    child.once('error', () => {
      clearTimeout(timeout);
      resolve({ status: 'service-offline' });
    });
    child.once('close', (code) => {
      clearTimeout(timeout);
      const reply = output.trim().slice(0, 4000);
      if (code === 0 && reply) resolve({ status: 'reply', reply });
      else if (code === 0) resolve({ status: 'no-text' });
      else if (code === 3 || code === null) resolve({ status: 'timeout', reply });
      else resolve({ status: 'unavailable' });
    });
    child.stdin.end(message, 'utf8');
  });
}

export async function askMuse(message, wav) {
  if (sending) return { status: 'busy' };
  sending = true;
  try {
    const { status, voice } = await museStatus();
    if (status !== 'ready') return { status };
    if (wav && !voice) return { status: 'voice-offline' };
    const socket = await findSocket();
    if (!socket) return { status: 'service-offline' };
    const session = await conversation();
    if (!wav) return await callSdk(message, session, socket);
    const answer = await rpc(socket, { op: 'galaxy_voice', session_id: session, wav: wav.toString('base64') }, 55_000);
    if (!answer.ok) return { status: answer.sent === 'unknown' ? 'timeout' : 'unavailable' };
    const reply = typeof answer.reply === 'string' ? answer.reply.trim().slice(0, 4000) : '';
    if (answer.partial || answer.reply == null) return { status: 'timeout', reply };
    return reply ? { status: 'reply', reply } : { status: 'no-text' };
  } catch {
    return { status: 'unavailable' };
  } finally {
    sending = false;
  }
}
