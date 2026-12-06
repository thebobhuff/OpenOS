import { createHash, createPublicKey, generateKeyPairSync, sign } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { limit, manifestBytes, target } from '../preview/update-format.mjs';

const version = Number(process.argv[2]);
if (!Number.isSafeInteger(version) || version < 1) {
  throw new Error('Usage: node tools/publish-update.mjs POSITIVE_RELEASE_NUMBER');
}
const output = new URL('../build/releases/', import.meta.url);
const data = join(process.env.XDG_DATA_HOME || join(homedir(), '.local', 'share'), 'galaxy-os');
const keyFile = join(data, 'update-signing.pem');
const firmware = await readFile(new URL('../build/initramfs.cpio.gz', import.meta.url));
if (firmware.length > limit || firmware[0] !== 0x1f || firmware[1] !== 0x8b)
  throw new Error('Build the Galaxy OS guest initramfs first.');

await mkdir(output, { recursive: true });
await mkdir(data, { recursive: true, mode: 0o700 });
let key;
try {
  key = await readFile(keyFile, 'utf8');
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
  key = generateKeyPairSync('ed25519').privateKey.export({ format: 'pem', type: 'pkcs8' });
  await writeFile(keyFile, key, { mode: 0o600, flag: 'wx' });
}
await writeFile(join(data, 'update-public.pem'), createPublicKey(key).export({ type: 'spki', format: 'pem' }));

const manifestFile = new URL('manifest.json', output);
try {
  const published = JSON.parse(await readFile(manifestFile, 'utf8'));
  if (published.version >= version) throw new Error(`Choose a release number above ${published.version}.`);
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
}
const sha256 = createHash('sha256').update(firmware).digest('hex');
const manifest = { schema: 1, target, version, bytes: firmware.length, sha256 };
manifest.signature = sign(null, Buffer.from(manifestBytes(manifest)), key).toString('base64');
await writeFile(new URL(`${sha256}.cpio.gz`, output), firmware);
const temporary = new URL('manifest.json.tmp', output);
await writeFile(temporary, JSON.stringify(manifest, null, 2));
await rename(temporary, manifestFile);
console.log(`Published signed Galaxy OS update ${version}.`);
