// Prints the flaky tests from Playwright's JSON report as Markdown, for the CI job summary.
import { readFileSync } from 'node:fs';

const report = JSON.parse(readFileSync(process.argv[2] ?? 'test-results/results.json', 'utf8'));
const flaky = [];
const walk = (suite, path) => {
  for (const spec of suite.specs ?? []) {
    if (spec.tests.some((t) => t.status === 'flaky')) flaky.push([...path, spec.title].join(' › '));
  }
  for (const child of suite.suites ?? []) walk(child, [...path, child.title]);
};
for (const suite of report.suites) walk(suite, [suite.title]);
console.log(flaky.length ? `### Flaky e2e tests\n\n${flaky.map((t) => `- ${t}`).join('\n')}` : 'No flaky e2e tests.');
