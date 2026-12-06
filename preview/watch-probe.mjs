import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { normalizeWatchModel, watch7 } from './watch7.mjs';

const exec = promisify(execFile);
const adb = process.env.BOBOS_ADB || 'adb';
const options = { timeout: 5000, maxBuffer: 32 * 1024, windowsHide: true };
const properties = [
  'ro.build.PDA', 'ro.build.version.incremental', 'ro.product.device',
  'ro.board.platform', 'ro.product.cpu.abilist', 'ro.build.version.sdk',
  'ro.boot.flash.locked', 'ro.boot.vbmeta.device_state',
];

function propertyValue(value) {
  return /^[A-Za-z0-9._,+-]{1,96}$/.test(value) ? value : null;
}

export async function probeWatch() {
  try {
    const { stdout } = await exec(adb, ['devices'], options);
    const connected = stdout.split(/\r?\n/).flatMap((line) => {
      const match = /^([\w.:%\[\]-]+)\s+device\s*$/.exec(line);
      return match ? [match[1]] : [];
    });
    if (!connected.length) return { status: 'connect-watch' };
    if (connected.length !== 1) return { status: 'multiple-devices' };

    const shell = ['-s', connected[0], 'shell'];
    const result = await exec(adb, [...shell, 'getprop', 'ro.product.model'], options);
    if (normalizeWatchModel(result.stdout) !== watch7.model) return { status: 'model-mismatch' };

    const { stdout: report } = await exec(adb, [...shell, properties.map((key) => `getprop ${key}`).join('; ')], options);
    const [build, incremental, device, platform, abi, api, locked, verifiedBoot] =
      report.split(/\r?\n/).map(propertyValue);
    return {
      status: 'detected', model: watch7.model, build: build || incremental || null, device: device || null,
      platform: platform || null, abi: abi || null, api: api || null,
      bootloader: locked === '1' ? 'Locked' : locked === '0' ? 'Unlocked' : 'Unknown',
      verifiedBoot: verifiedBoot || null,
    };
  } catch (error) {
    return { status: error.code === 'ENOENT' ? 'adb-unavailable' : 'probe-failed' };
  }
}
