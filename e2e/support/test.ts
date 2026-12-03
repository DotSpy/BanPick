import { test as base, expect, type BrowserContext, type Page } from '@playwright/test';

const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost']);

async function isolate(context: BrowserContext) {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await context.route(
    (url) => /^https?:$/.test(url.protocol) && !LOCAL_HOSTS.has(url.hostname),
    (route) => route.abort(),
  );
}

interface Fixtures {
  /** A new page in its own context, so it signs in as a new anonymous user. */
  player: () => Promise<Page>;
  /** Closes the page and opens its URL in a new page of the same context (same user). */
  reopen: (page: Page) => Promise<Page>;
}

export const test = base.extend<Fixtures>({
  context: async ({ context }, use) => {
    await isolate(context);
    await use(context);
  },
  player: async ({ browser, baseURL }, use) => {
    const contexts: BrowserContext[] = [];
    await use(async () => {
      const context = await browser.newContext({ baseURL });
      contexts.push(context);
      await isolate(context);
      return context.newPage();
    });
    await Promise.all(contexts.map((c) => c.close()));
  },
  // oxlint-disable-next-line no-empty-pattern -- Playwright requires a destructuring pattern for fixture arguments
  reopen: async ({}, use) => {
    await use(async (page) => {
      const context = page.context();
      const url = page.url();
      await page.close();
      const next = await context.newPage();
      await next.goto(url);
      return next;
    });
  },
});

export { expect };
