import { execFile, spawn } from 'node:child_process';
import { networkInterfaces } from 'node:os';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { releaseInfo } from './updates.mjs';

const exec = promisify(execFile);
const root = new URL('../', import.meta.url);
let publisher;
let sharing;
let launchPending = false;
let building = false;

function interfaces(adapters) {
  const priority = ({ name }) => /wi-?fi|wireless|wlan/i.test(name) ? 0 :
    /virtual|vethernet|vmnet|docker/i.test(name) ? 2 : 1;
  return Object.entries(adapters).flatMap(([name, addresses]) => addresses
    .filter(({ family, internal, address }) => family === 'IPv4' && !internal && !address.startsWith('169.254.'))
    .map(({ address }) => ({ name, address })))
    .sort((a, b) => priority(a) - priority(b));
}

let hostConfiguration;
async function publishingHost() {
  if (!hostConfiguration) {
    hostConfiguration = (async () => {
      if (process.env.WSL_DISTRO_NAME) {
        try {
          const { stdout } = await exec('which', ['node.exe'], { timeout: 3000 });
          const executable = stdout.trim();
          const server = fileURLToPath(new URL('../tools/serve-updates.mjs', import.meta.url));
          const path = await exec('wslpath', ['-w', server], { timeout: 3000 });
          return { executable, script: path.stdout.trim(), windows: true };
        } catch {
          // The Linux interfaces remain available when Windows node is absent.
        }
      }
      return { executable: process.execPath, script: fileURLToPath(new URL('../tools/serve-updates.mjs', import.meta.url)), windows: false };
    })();
  }
  return hostConfiguration;
}

async function networkChoices(host) {
  if (!host.windows) return interfaces(networkInterfaces());
  try {
    const call = 'process.stdout.write(JSON.stringify(require("node:os").networkInterfaces()))';
    const { stdout } = await exec(host.executable, ['-e', call], { timeout: 5000, windowsHide: true });
    return interfaces(JSON.parse(stdout));
  } catch {
    return [];
  }
}

export async function operatorStatus(port) {
  const host = await publishingHost();
  return { ...releaseInfo(port), building, sharing, networks: await networkChoices(host) };
}

export async function publishFromPreview(version, port) {
  const info = releaseInfo(port);
  if (!Number.isSafeInteger(version) || version < info.nextVersion)
    throw new Error(`Choose release ${info.nextVersion} or higher.`);
  if (building) throw new Error('A release is already building.');
  building = true;
  try {
    await exec('make', ['--no-print-directory', 'all'], { cwd: root, timeout: 120_000 });
    await exec(process.execPath, ['tools/publish-update.mjs', String(version)],
      { cwd: root, timeout: 15_000 });
  } catch (error) {
    const detail = String(error.stderr || error.stdout || error.message).trim().slice(-1200);
    throw new Error(detail || 'Build failed.');
  } finally {
    building = false;
  }
}

export async function startSharing(address, port) {
  if (publisher || launchPending) throw new Error('Stop the active share first.');
  if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('Enter a port from 1024 to 65535.');
  launchPending = true;
  try {
    const host = await publishingHost();
    const interfaces = await networkChoices(host);
    if (!interfaces.some((item) => item.address === address)) throw new Error('Choose a local network adapter.');
    const child = spawn(host.executable, [host.script, address, String(port), '--managed'], {
      cwd: root, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true,
    });
    publisher = child;
    child.stdin.on('error', () => {});
    let stderr = '';
    child.stderr.on('data', (chunk) => { stderr = (stderr + chunk).slice(-1000); });
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        child.stdin.end();
        reject(new Error('The sharing service did not start.'));
      }, 9000);
      child.on('close', () => {
        clearTimeout(timer);
        if (publisher === child) {
          publisher = undefined;
          sharing = undefined;
        }
        reject(new Error(stderr.includes('EADDRINUSE') ? 'That port is in use.' : 'The sharing service stopped.'));
      });
      child.on('error', () => reject(new Error('Could not start Wi-Fi sharing.')));
      let stdout = '';
      child.stdout.on('data', (chunk) => {
        stdout += chunk;
        if (!stdout.includes('Signed updates available at ')) return;
        clearTimeout(timer);
        sharing = { address, port, url: `http://${address}:${port}/release/` };
        resolve();
      });
    });
  } finally {
    launchPending = false;
  }
}

export async function stopSharing() {
  const child = publisher;
  if (!child) return;
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Sharing is still stopping.')), 6000);
    child.once('close', () => { clearTimeout(timer); resolve(); });
    child.stdin.end();
  });
}

export function closeSharing() {
  publisher?.stdin.end();
}
