/** Emulator endpoints; the ports are overridable so e2e runs beside `npm run dev`. */
export function emulatorHosts(env: Record<string, string | undefined>) {
  return {
    firestore: { host: '127.0.0.1', port: Number(env.VITE_FIRESTORE_EMULATOR_PORT ?? 8080) },
    auth: `http://127.0.0.1:${env.VITE_AUTH_EMULATOR_PORT ?? 9099}`,
  };
}
