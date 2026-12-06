import { createHash, createPublicKey, verify } from 'node:crypto';
import { createReadStream, existsSync, readFileSync } from 'node:fs';
import { mkdir, readFile, rename, stat, unlink, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { digestPattern, limit, manifestBytes, validManifest } from './update-format.mjs';

const root = new URL('../build/releases/', import.meta.url);
const data = join(process.env.XDG_DATA_HOME || join(homedir(), '.local', 'share'), 'galaxy-os');
const publisherKey = join(data, 'update-public.pem');
const receivingKey = join(data, 'receiver-public.pem');
const publicKey = () => process.env.GALAXY_UPDATE_PUBLIC_KEY || (existsSync(receivingKey) ? receivingKey : publisherKey);
const storage = process.env.GALAXY_UPDATE_DEVICE_DIR || fileURLToPath(new URL('../build/update-device/', import.meta.url));
const stateFile = join(storage, 'installed.json');
const fileFor = (sha256) => join(storage, `${sha256}.cpio.gz`);
const hash = (body) => createHash('sha256').update(body).digest('hex');

function validSlot(slot) {
  if (!validManifest(slot)) return false;
  try {
    const bytes = readFileSync(fileFor(slot.sha256));
    return bytes.length === slot.bytes && hash(bytes) === slot.sha256 &&
      verify(null, Buffer.from(manifestBytes(slot)), readFileSync(publicKey()), Buffer.from(slot.signature, 'base64'));
  } catch {
    return false;
  }
}

let installed = { current: null, previous: null, highest: 0 };
try {
  const stored = JSON.parse(readFileSync(stateFile, 'utf8'));
  const current = validSlot(stored.current) ? stored.current : null;
  const previous = validSlot(stored.previous) ? stored.previous : null;
  const highest = Number.isSafeInteger(stored.highest) ? stored.highest : 0;
  installed = { current: current || previous, previous: current ? previous : null,
    highest: Math.max(highest, current?.version || 0, previous?.version || 0) };
} catch {
  // No installed slot. Boot the workspace image.
}

let candidate;
let trial;
let busy = false;
let status = 'idle';
const channelFile = join(storage, 'channel.json');
let channel;
try {
  channel = JSON.parse(readFileSync(channelFile, 'utf8')).url;
} catch {
  // Keep the environment or local channel default.
}

export function updateStatus() {
  return {
    status,
    version: installed.current?.version || 0,
    versionAvailable: candidate?.version || null,
    canRollback: Boolean(installed.current),
    trusted: existsSync(publicKey()),
  };
}

async function download(path, maximum) {
  const response = await fetch(path, { redirect: 'error', signal: AbortSignal.timeout(20_000) });
  if (!response.ok || !response.body) throw new Error(response.status === 404 ? 'no-release' : 'offline');
  const reader = response.body.getReader();
  let total = 0;
  const chunks = [];
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return Buffer.concat(chunks, total);
      total += value.length;
      if (total > maximum) throw new Error('invalid-release');
      chunks.push(value);
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
}

function source(port) {
  const raw = (channel === undefined ? process.env.GALAXY_UPDATE_URL : channel) || `http://127.0.0.1:${port}/release/`;
  return new URL(raw.endsWith('/') ? raw : raw + '/');
}

function fingerprint(path) {
  try {
    return hash(createPublicKey(readFileSync(path)).export({ type: 'spki', format: 'der' })).match(/.{1,4}/g).join(' ');
  } catch {
    return null;
  }
}

export function releaseInfo(port) {
  let published = 0;
  try {
    const manifest = JSON.parse(readFileSync(new URL('manifest.json', root), 'utf8'));
    if (validManifest(manifest)) published = manifest.version;
  } catch {
    // The first release has not been published yet.
  }
  const local = `http://127.0.0.1:${port}/release/`;
  return { published, nextVersion: Math.max(published, installed.highest) + 1, local,
    channel: source(port).href, publisherKey: fingerprint(publisherKey), receiverKey: fingerprint(publicKey()),
    canChangeTrust: !process.env.GALAXY_UPDATE_PUBLIC_KEY && !installed.current && !trial && !busy };
}

export function readPublisherKey() {
  return readFile(publisherKey);
}

export async function selectUpdateChannel(value) {
  if (busy || trial) throw new Error('Wait for the current update to finish.');
  let url = null;
  if (value) {
    try {
      if (typeof value !== 'string' || value.length > 250) throw new TypeError();
      const parsed = new URL(value);
      if (!['https:', 'http:'].includes(parsed.protocol) || parsed.username || parsed.password ||
          parsed.search || parsed.hash) throw new TypeError();
      if (!parsed.pathname.endsWith('/')) parsed.pathname += '/';
      url = parsed.href;
    } catch {
      throw new Error('Enter an HTTP or HTTPS release address.');
    }
  }
  busy = true;
  try {
    await mkdir(storage, { recursive: true });
    await writeFile(channelFile + '.tmp', JSON.stringify({ url }), { mode: 0o600 });
    await rename(channelFile + '.tmp', channelFile);
    channel = url;
    candidate = undefined;
    status = 'idle';
  } finally {
    busy = false;
  }
}

export async function trustUpdateKey(value) {
  if (process.env.GALAXY_UPDATE_PUBLIC_KEY) throw new Error('This receiver uses the key set on the host.');
  if (busy || trial || installed.current) throw new Error('Return to the workspace build before changing the trusted key.');
  busy = true;
  try {
    if (value === null) {
      await unlink(receivingKey).catch((error) => { if (error.code !== 'ENOENT') throw error; });
    } else {
      let key;
      try {
        if (typeof value !== 'string' || !value.startsWith('-----BEGIN PUBLIC KEY-----')) throw new TypeError();
        key = createPublicKey(value);
        if (key.asymmetricKeyType !== 'ed25519') throw new TypeError();
      } catch {
        throw new Error('Choose a PEM file containing an Ed25519 public key.');
      }
      await mkdir(data, { recursive: true, mode: 0o700 });
      await writeFile(receivingKey + '.tmp', key.export({ type: 'spki', format: 'pem' }), { mode: 0o600 });
      await rename(receivingKey + '.tmp', receivingKey);
    }
    candidate = undefined;
    status = 'idle';
  } finally {
    busy = false;
  }
}

export async function checkUpdate(port) {
  if (busy || trial) return updateStatus();
  busy = true;
  candidate = undefined;
  status = 'checking';
  try {
    const key = await readFile(publicKey()).catch(() => { throw new Error('no-key'); });
    const manifest = JSON.parse((await download(new URL('manifest.json', source(port)), 8192)).toString('utf8'));
    if (!validManifest(manifest) ||
        !verify(null, Buffer.from(manifestBytes(manifest)), key, Buffer.from(manifest.signature, 'base64'))) {
      throw new Error('invalid-release');
    }
    if (manifest.version > installed.highest) candidate = manifest;
    status = candidate ? 'available' : 'current';
  } catch (error) {
    status = ['no-key', 'no-release', 'invalid-release'].includes(error.message) ? error.message :
      error instanceof SyntaxError ? 'invalid-release' : 'offline';
  } finally {
    busy = false;
  }
  return updateStatus();
}

export async function stageUpdate(port) {
  if (busy || trial || !candidate || candidate.version <= installed.highest) return false;
  const release = candidate;
  busy = true;
  status = 'downloading';
  try {
    const payload = await download(new URL(`${release.sha256}.cpio.gz`, source(port)), limit);
    if (payload.length !== release.bytes || hash(payload) !== release.sha256 ||
        payload[0] !== 0x1f || payload[1] !== 0x8b) throw new Error('invalid-release');
    await mkdir(storage, { recursive: true });
    const path = fileFor(release.sha256);
    await writeFile(path + '.tmp', payload);
    await rename(path + '.tmp', path);
    trial = release;
    status = 'booting-update';
    return true;
  } catch (error) {
    status = error.message === 'invalid-release' ? 'invalid-release' : 'offline';
    candidate = undefined;
    return false;
  } finally {
    busy = false;
  }
}

export function bootUpdate() {
  const slot = trial || installed.current;
  return { path: slot ? fileFor(slot.sha256) : undefined, trial };
}

async function persist(next) {
  await mkdir(storage, { recursive: true });
  await writeFile(stateFile + '.tmp', JSON.stringify(next), { mode: 0o600 });
  await rename(stateFile + '.tmp', stateFile);
  installed = next;
}

export async function confirmUpdate(slot) {
  if (trial !== slot) return;
  await persist({ current: slot, previous: installed.current, highest: slot.version });
  trial = candidate = undefined;
  status = 'installed';
}

export function failUpdate(slot) {
  if (trial !== slot) return;
  trial = candidate = undefined;
  status = 'boot-failed';
}

export async function rollbackUpdate() {
  if (busy || trial || !installed.current) return false;
  busy = true;
  try {
    await persist({ ...installed, current: installed.previous, previous: null });
    candidate = undefined;
    status = 'rolled-back';
    return true;
  } finally {
    busy = false;
  }
}

export async function serveRelease(request, response) {
  const name = request.url.slice('/release/'.length);
  const artifact = name.endsWith('.cpio.gz') && digestPattern.test(name.slice(0, -8));
  if (request.method !== 'GET' || (name !== 'manifest.json' && !artifact)) {
    response.writeHead(404).end();
    return;
  }
  const path = new URL(name, root);
  const item = await stat(path).catch(() => null);
  if (!item?.isFile()) return response.writeHead(404).end();
  response.writeHead(200, {
    'Content-Type': artifact ? 'application/gzip' : 'application/json',
    'Cache-Control': 'no-store', 'Content-Length': item.size,
  });
  const stream = createReadStream(path);
  stream.on('error', () => response.destroy());
  response.on('close', () => stream.destroy());
  stream.pipe(response);
}
