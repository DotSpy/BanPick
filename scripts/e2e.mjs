// `npm run test:e2e`: runs Playwright against emulators on their own ports (8180/9199),
// so it can run while `npm run dev` holds 8080/9099/5173.
import { spawn } from 'node:child_process';

const run = (command, args, env) => {
  const child = spawn(command, args, { env, stdio: 'inherit', shell: true });
  child.on('exit', (code) => process.exit(code ?? 1));
};

if (process.env.E2E_PLAYWRIGHT_ARGS) {
  // Inner step, run by emulators:exec. The args arrive as JSON so no shell re-parses them.
  const args = JSON.parse(process.env.E2E_PLAYWRIGHT_ARGS).map((a) => JSON.stringify(a));
  run('npx', ['playwright', 'test', ...args], process.env);
} else {
  run(
    'npx',
    ['firebase', 'emulators:exec', '--config', 'firebase.e2e.json', '--only', 'firestore,auth', '--project', 'demo-banpick-e2e', '"node scripts/e2e.mjs"'],
    { ...process.env, E2E_PLAYWRIGHT_ARGS: JSON.stringify(process.argv.slice(2)) },
  );
}
