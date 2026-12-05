// Runs the API (tsx watch) and the web app (vite) together for local development.
import { spawn } from 'node:child_process';

const run = (name, cmd, args) => {
  const p = spawn(cmd, args, { stdio: 'inherit', shell: process.platform === 'win32' });
  p.on('exit', (code) => {
    console.log(`[${name}] exited with ${code}`);
    process.exit(code ?? 0);
  });
  return p;
};

const procs = [run('api', 'npx', ['tsx', 'watch', 'server/index.ts']), run('web', 'npx', ['vite'])];
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => procs.forEach((p) => p.kill(sig)));
