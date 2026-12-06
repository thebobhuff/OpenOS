export const target = 'galaxy-qemu-arm64';
export const limit = 16 * 1024 * 1024;
export const digestPattern = /^[a-f0-9]{64}$/;

export function manifestBytes({ version, bytes, sha256 }) {
  return JSON.stringify([1, target, version, bytes, sha256]);
}

export function validManifest(manifest) {
  return manifest && manifest.schema === 1 && manifest.target === target &&
    Number.isSafeInteger(manifest.version) && manifest.version > 0 &&
    Number.isSafeInteger(manifest.bytes) && manifest.bytes > 0 && manifest.bytes <= limit &&
    typeof manifest.sha256 === 'string' && digestPattern.test(manifest.sha256) &&
    typeof manifest.signature === 'string' && /^[A-Za-z0-9+/]{86}==$/.test(manifest.signature);
}
