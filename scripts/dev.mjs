// Starts the API and the web app together. `--prod` runs the built web app.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const prod = process.argv.includes('--prod');
const at = (p) => fileURLToPath(new URL(`../${p}`, import.meta.url));

if (prod && !existsSync(at('apps/web/.next/BUILD_ID'))) {
  console.error('Build the web app first: npm run build');
  process.exit(1);
}

// Node is started directly, not through npm or a shell, so stopping this script stops both for real.
const procs = [
  ['api', 'apps/api', [...(prod ? [] : ['--watch']), '--env-file-if-exists=.env', 'src/server.ts']],
  ['web', 'apps/web', [at('node_modules/next/dist/bin/next'), prod ? 'start' : 'dev', '-H', 'localhost', '-p', '3210']],
].map(([name, cwd, args]) => {
  const child = spawn(process.execPath, args, { cwd: at(cwd), stdio: ['ignore', 'pipe', 'pipe'] });
  const tag = `[${name}] `;
  const pipe = (stream, out) =>
    stream.on('data', (chunk) => {
      for (const line of chunk.toString().split(/\r?\n/)) if (line.trim()) out.write(tag + line + '\n');
    });
  pipe(child.stdout, process.stdout);
  pipe(child.stderr, process.stderr);
  child.on('exit', (code) => {
    process.stdout.write(`${tag}exited with code ${code}\n`);
    stop();
  });
  return child;
});

let stopping = false;
function stop() {
  if (stopping) return;
  stopping = true;
  for (const p of procs) if (p.exitCode === null) p.kill();
  setTimeout(() => process.exit(0), 300);
}
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
