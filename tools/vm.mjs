// The real-Obsidian tests in a Linux VM on this Mac (Lima): Obsidian runs on the VM's own
// virtual screen (Xvfb), as on GitHub's machines, never on the author's.
//
//   node tools/vm.mjs e2e [wdio args]   what tools/ci.mjs e2e runs here: the VM made and set up
//                                       the first time (Ubuntu 24.04, Node 22, Obsidian's
//                                       libraries), the repo copied in (not node_modules, which
//                                       are the VM's own), the tests run there, ci-output copied
//                                       back. The VM stops itself 15 minutes after its last run.
//   node tools/vm.mjs stop | delete     stops it now, or removes it and all it holds.
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const NAME = 'dr-obsidian';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const lima = (args, opts = {}) => spawnSync('limactl', args, { encoding: 'utf8', maxBuffer: 1 << 28, ...opts });
// To stderr: the MCP server (tools/obsidian-mcp.mjs) speaks on stdout.
const say = (line) => process.stderr.write(`vm: ${line}\n`);
const quote = (s) => `'${String(s).replace(/'/g, `'\\''`)}'`;

/** Runs a bash script in the VM as its user; with `show`, its output goes straight through. */
export const inVm = (script, show = false) => lima(['shell', '--workdir', '/', NAME, 'bash', '-lc', script], show ? { stdio: 'inherit' } : {});

const status = () => {
  const r = lima(['list', '--format', '{{.Status}}', NAME]);
  return r.status === 0 ? r.stdout.trim() : '';
};

// What Obsidian (Electron) needs on a bare Ubuntu, what GitHub's image already has; and the fonts it draws with.
const PACKAGES = 'xvfb xauth rsync curl xz-utils ca-certificates libgtk-3-0t64 libnss3 libasound2t64 libgbm1 libxss1 libxshmfence1 libdrm2 '
  + 'libatk-bridge2.0-0t64 libcups2t64 libxkbcommon0 libxcomposite1 libxdamage1 libxrandr2 libpango-1.0-0 libcairo2 libatspi2.0-0t64 '
  + 'libsecret-1-0 libnotify4 xdg-utils libfuse2t64 fonts-dejavu-core fonts-liberation fonts-noto-color-emoji';

const SETUP = `set -e
sudo apt-get update -q
sudo DEBIAN_FRONTEND=noninteractive apt-get install -q -y ${PACKAGES}
# Electron's sandbox needs the namespaces Ubuntu 24.04 holds back from unprivileged programs.
echo 'kernel.apparmor_restrict_unprivileged_userns=0' | sudo tee /etc/sysctl.d/60-electron.conf >/dev/null
sudo sysctl -q --system
# Node 22, as in CI, checked against nodejs.org's sums.
arch=$(dpkg --print-architecture); case "$arch" in amd64) arch=x64;; esac
cd /tmp && curl -fsSLO https://nodejs.org/dist/latest-v22.x/SHASUMS256.txt
file=$(grep -o "node-v22[^ ]*-linux-$arch\\.tar\\.xz" SHASUMS256.txt | head -1)
curl -fsSLO "https://nodejs.org/dist/latest-v22.x/$file"
grep " $file\\$" SHASUMS256.txt | sha256sum -c - >/dev/null
sudo tar -xJf "$file" -C /usr/local --strip-components=1
sudo touch /var/lib/dr-set-up`;

/** The VM made, running and set up. Returns false (having said why) when it can't be. */
export function ready() {
  if (lima(['--version']).status !== 0) return say('limactl not found: brew install lima'), false;
  let now = status();
  if (!now) {
    say('making the test VM (the first time only: Ubuntu is downloaded, a few minutes)…');
    const made = lima(['create', `--name=${NAME}`, '--tty=false', '--vm-type=vz', '--cpus=4', '--memory=4', '--disk=20', '--containerd=none', `--mount-only=${root}`, 'template:ubuntu-24.04']);
    if (made.status !== 0) return say(`could not make it: ${(made.stderr || made.stdout).trim().split('\n').pop()}`), false;
    now = 'Stopped';
  }
  if (now !== 'Running') {
    const started = lima(['start', '--tty=false', NAME]);
    if (started.status !== 0) return say(`could not start it: ${(started.stderr || started.stdout).trim().split('\n').pop()}`), false;
  }
  if (inVm('test -f /var/lib/dr-set-up').status !== 0) {
    say('setting it up (the first time only: Node and Obsidian\'s libraries)…');
    const set = inVm(SETUP);
    if (set.status !== 0) return say(`could not set it up: ${(set.stderr || set.stdout).trim().split('\n').slice(-3).join(' / ')}`), false;
  }
  return true;
}

/** The repo copied into the VM's own disk, its packages installed there when the lock file changed. */
export function sync() {
  const copy = inVm(`mkdir -p ~/repo && rsync -a --delete --exclude=/node_modules --exclude=/.obsidian-cache --exclude=/ci-output --exclude=/.git --exclude=/.claude-cache --exclude=/graphify-out ${quote(`${root}/`)} ~/repo/`);
  if (copy.status !== 0) return say(`could not copy the repo in: ${copy.stderr.trim()}`), false;
  const deps = inVm('cd ~/repo && if ! cmp -s package-lock.json ~/.lock-installed; then npm ci --no-audit --no-fund --loglevel=error && cp package-lock.json ~/.lock-installed; fi');
  if (deps.status !== 0) return say(`npm ci failed: ${(deps.stderr || deps.stdout).trim().split('\n').slice(-3).join(' / ')}`), false;
  return true;
}

function e2e(args) {
  if (!ready() || !sync()) return 1;
  // Its own virtual screen, as CI's; a shutdown planned by the last run called off, and one planned after this.
  const run = inVm(`sudo shutdown -c >/dev/null 2>&1; cd ~/repo && rm -rf ci-output && DR_IN_VM=1 xvfb-run -a -s '-screen 0 1280x1024x24 +extension GLX -noreset' node tools/ci.mjs e2e ${args.map(quote).join(' ')}; code=$?; sudo shutdown -h +15 >/dev/null 2>&1; exit $code`, true);
  const back = lima(['copy', '-r', `${NAME}:repo/ci-output`, `${root}/`]);
  if (back.status !== 0) say(`the output stayed in the VM: ${back.stderr.trim()}`);
  return run.status ?? 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const [cmd, ...rest] = process.argv.slice(2);
  if (cmd === 'e2e') process.exitCode = e2e(rest);
  else if (cmd === 'stop') process.exitCode = lima(['stop', NAME], { stdio: 'inherit' }).status;
  else if (cmd === 'delete') process.exitCode = lima(['delete', '--force', NAME], { stdio: 'inherit' }).status;
  else console.log('node tools/vm.mjs e2e [wdio args] | stop | delete');
}
