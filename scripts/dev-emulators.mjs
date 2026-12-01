// `npm run dev:emulators`: starts the Firestore and Auth emulators and runs Vite against them.
// The demo-* project id keeps Firebase fully offline; no real project or .env.local is needed.
import { spawn } from 'node:child_process';

const env = {
  ...process.env,
  VITE_FIREBASE_EMULATORS: 'true',
  VITE_FIREBASE_PROJECT_ID: 'demo-banpick',
  VITE_FIREBASE_API_KEY: 'demo',
  VITE_FIREBASE_AUTH_DOMAIN: 'localhost',
  VITE_FIREBASE_APP_ID: 'demo',
};

const child = spawn('npx firebase emulators:exec --only firestore,auth --project demo-banpick "vite"', {
  env,
  stdio: 'inherit',
  shell: true,
});
child.on('exit', (code) => process.exit(code ?? 0));
