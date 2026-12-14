#!/usr/bin/env node
// Gera `vitest.duracoes.json` (segundos por arquivo de teste) a partir dos logs das partes do
// Vitest da CI noturna. Usado pelo `vitest.partes.ts` para dividir as partes por tempo (Plano 25,
// F4). Refazer quando a suíte mudar muito (arquivo novo sem tempo entra com a mediana) e depois de
// acelerar ou desacelerar um arquivo pesado: o Comite.test.tsx caiu de 936 para ~620 s no #2355, e o
// peso velho deixou a parte dele 30% mais cheia que as outras.
//
//   for j in <ids dos jobs "[nightly] vitest (parte i/3)" de 1 a 3 noturnas>; do
//     gh run view <run> --log --job "$j"; done > /tmp/vitest.log
//   node scripts/vitest-duracoes.mjs /tmp/vitest.log > vitest.duracoes.json
//
// Com vários runs no log, vale a média de cada arquivo.
import { readFileSync } from 'node:fs';

const texto = process.argv.slice(2).map((f) => readFileSync(f, 'utf8')).join('\n');
// Linha de arquivo do reporter padrão: " ✓ src/x.test.tsx (12 tests) 3456ms" (também ❯ e ×).
const linha = /[✓❯×]\s+(src\/\S+\.(?:test|spec)\.[cm]?[jt]sx?)\s+\(\d+ tests?[^)]*\)\s+(\d+)ms/;
const somas = new Map();
for (const bruta of texto.split(/\r?\n/)) {
  // Cores do terminal: o caractere de escape, ou o texto "^[[" que o `gh run view --log` grava no lugar.
  // eslint-disable-next-line no-control-regex
  const m = linha.exec(bruta.replace(/(?:\x1b|\^\[)\[[0-9;]*m/g, ''));
  if (!m) continue;
  const [, arquivo, ms] = m;
  const atual = somas.get(arquivo) ?? { total: 0, n: 0 };
  somas.set(arquivo, { total: atual.total + Number(ms), n: atual.n + 1 });
}
const saida = Object.fromEntries(
  [...somas.entries()]
    .map(([arquivo, { total, n }]) => [arquivo, Math.round(total / n / 100) / 10])
    .sort(([a], [b]) => a.localeCompare(b)),
);
process.stdout.write(`${JSON.stringify(saida, null, 2)}\n`);
