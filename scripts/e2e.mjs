// `npm run test:e2e`: runs Playwright against emulators on their own ports (8180/9199),
// so it can run while `npm run dev` holds 8080/9099/5173.
import { spawn } from 'node:child_process';

const child = spawn(
  `npx firebase emulators:exec --config firebase.e2e.json --only firestore,auth --project demo-banpick-e2e "npx playwright test ${process.argv.slice(2).join(' ')}"`,
  { env: process.env, stdio: 'inherit', shell: true },
);
child.on('exit', (code) => process.exit(code ?? 0));
