import { expect, test } from '@playwright/test';

// TEMPORARIO (prova de gate do #2307): falha só na 1ª tentativa do run.
test('prova do gate: falha na tentativa 1', () => {
  expect(process.env.GITHUB_RUN_ATTEMPT).not.toBe('1');
});
