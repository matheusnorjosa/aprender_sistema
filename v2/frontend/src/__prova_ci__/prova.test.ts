import { expect, test } from 'vitest';

// TEMPORARIO (prova do #2311): falha só na 1ª tentativa do run.
test('prova do gate: falha na tentativa 1', () => {
  expect(process.env.GITHUB_RUN_ATTEMPT).not.toBe('1');
});
