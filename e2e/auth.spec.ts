import { expect, test } from './support/test';

// The auth emulator of `npm run test:e2e` (firebase.e2e.json).
const AUTH = 'http://127.0.0.1:9199/emulator/v1/projects/demo-banpick-e2e/accounts';

test('a browser whose stored anonymous user was deleted still starts drafts', async ({ page, request }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Start draft' }).click();
  await expect(page.getByRole('button', { name: 'Join as captain' }).first()).toBeVisible();

  // Delete every user on the server and expire the browser's stored token, as after a cleanup of inactive accounts
  expect((await request.delete(AUTH)).ok()).toBe(true);
  await page.evaluate(() => new Promise<void>((resolve, reject) => {
    const open = indexedDB.open('firebaseLocalStorageDb');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const store = open.result.transaction('firebaseLocalStorage', 'readwrite').objectStore('firebaseLocalStorage');
      const all = store.getAll();
      all.onsuccess = () => {
        for (const row of all.result as { value: { stsTokenManager?: { expirationTime: number } } }[]) {
          if (row.value.stsTokenManager) row.value.stsTokenManager.expirationTime = 0;
          store.put(row);
        }
        store.transaction.oncomplete = () => resolve();
      };
    };
  }));

  await page.goto('/');
  await page.reload();
  await page.getByRole('button', { name: 'Start draft' }).click();
  await expect(page.getByRole('button', { name: 'Join as captain' }).first()).toBeVisible();
  await page.getByRole('textbox', { name: 'Your name' }).fill('Alice');
  await page.getByRole('button', { name: 'Join as captain' }).first().click();
  await expect(page.getByRole('button', { name: 'Leave' })).toBeVisible();
});
