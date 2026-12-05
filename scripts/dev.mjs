// Runs the API (tsx watch) and the web app (vite) together for local development.
import { spawn } from 'node:child_process';

const run = (name, cmd, args) => {
  // .npmrc omits build-time packages, which makes npm run scripts with NODE_ENV=production; dev needs development.
  const env = { ...process.env, NODE_ENV: 'development' };
  const p = spawn(cmd, args, { stdio: 'inherit', shell: process.platform === 'win32', env });
  p.on('exit', (code) => {
    console.log(`[${name}] exited with ${code}`);
    process.exit(code ?? 0);
  });
  return p;
};

// Local binaries rather than npx, since npx would also switch NODE_ENV to production.
const bin = (name) => `node_modules/.bin/${name}`;
const procs = [run('api', bin('tsx'), ['watch', 'server/index.ts']), run('web', bin('vite'), [])];
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => procs.forEach((p) => p.kill(sig)));
