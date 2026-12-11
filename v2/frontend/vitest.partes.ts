import { readFileSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import { BaseSequencer, type TestSpecification } from 'vitest/node';

/**
 * Divide os arquivos entre as partes do `--shard` pelo TEMPO, não pela quantidade (Plano 25, F4).
 *
 * O `shard` padrão ordena por hash do caminho e corta em pedaços de mesmo tamanho: na CI noturna de
 * 10/12, os três arquivos mais pesados caíram juntos na parte 1 (até 28 min, contra 8 min da parte 3),
 * e a parte mais carregada era onde os testes estouravam a espera e repetiam.
 *
 * Aqui: do arquivo mais lento ao mais rápido, cada um vai para a parte menos carregada. Todas as
 * partes calculam a mesma divisão (mesma lista, mesma ordem, desempate pelo caminho), então cada
 * arquivo roda em exatamente uma parte e a junção da cobertura recebe todos.
 *
 * Os tempos vêm de `vitest.duracoes.json` (gerado por `scripts/vitest-duracoes.mjs` a partir dos logs
 * da noturna). Arquivo sem tempo registrado entra com a mediana. Só o `shard` muda; a ordem de execução
 * (`sort`) continua a do Vitest.
 */
export default class PartesPorTempo extends BaseSequencer {
  public override async shard(files: TestSpecification[]): Promise<TestSpecification[]> {
    const { config } = this.ctx;
    const { index, count } = config.shard!;
    const duracoes = JSON.parse(readFileSync(resolve(config.root, 'vitest.duracoes.json'), 'utf8')) as Record<string, number>;
    const conhecidas = Object.values(duracoes).sort((a, b) => a - b);
    const mediana = conhecidas.length ? conhecidas[Math.floor(conhecidas.length / 2)]! : 1;

    const caminho = (spec: TestSpecification): string => relative(config.root, spec.moduleId).replaceAll('\\', '/');
    const itens = files
      .map((spec) => ({ spec, chave: caminho(spec) }))
      .map((item) => ({ ...item, tempo: duracoes[item.chave] ?? mediana }))
      .sort((a, b) => b.tempo - a.tempo || a.chave.localeCompare(b.chave));

    const cargas = Array.from({ length: count }, () => 0);
    const minhas: TestSpecification[] = [];
    for (const item of itens) {
      const parte = cargas.indexOf(Math.min(...cargas));
      cargas[parte] += item.tempo;
      if (parte === index - 1) minhas.push(item.spec);
    }
    return minhas;
  }
}
