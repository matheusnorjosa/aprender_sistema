/**
 * Tela 7.3 · Relatório do ciclo: conferir e enviar (Interfaces v4, i4 p11; adendo de 03/12 da especificação de
 * fidelidade, T7.3-01 a T7.3-08). O sistema monta o relatório com os registros do ciclo (motor1,
 * `montarRelatorioCiclo`); o coordenador confere os números, escreve uma frase por atividade não realizada, dá a nova
 * data (a reprogramação entra no ciclo seguinte e conta como não realizada neste, D24) e envia. Depois do envio, só a
 * gestora pedagógica reabre.
 *
 * O envio abre no fim do ciclo. Na demonstração, que está no meio do Ciclo 4, a faixa da demonstração tem "Simular o
 * fim do ciclo" (`?simular=fim`), para percorrer a conferência e o envio antes.
 */
import { useId, useState, type FormEvent, type JSX } from 'react';
import { Link, useSearchParams } from 'react-router';

import ResponsiveTable, { VISIVEL_A_PARTIR, type ColunaResponsiva } from '../../../components/ResponsiveTable';
import { CLASSE_CAMPO, formatarDia } from '../ica/componentes/estilos';
import { VISUAL_SEMAFORO } from '../visual';
import { cicloDaData, nomeDoCiclo, periodoDoCiclo } from './calendario';
import {
  coordenadorDaDemonstracao,
  diasUteisAte,
  municipiosDoCoordenador,
  nomeBase,
  registrosDoCiclo,
  relatorioGravado,
  textoPercentual,
} from './cicloDoCoordenador';
import { contarCronograma, montarRelatorioCiclo, percentualDe } from './coordenador';
import { nomeDoMunicipio } from './componentes/corEAlerta';
import { BotaoPrincipal, Bolinha, CartaoZona, ComoLerEstaTela, Selo, SeloNeutro } from './componentes/PecasDoDesenho';
import { RAIZ } from './navegacao';
import { corCronograma, ROTULO_COR } from './regras';
import { useSemaforoDemo } from './SemaforoDemoContext';
import type { AcaoPlano, Ciclo, RelatorioCiclo } from './tipos';

const { tons } = VISUAL_SEMAFORO;
const diaMes = (data: string): string => formatarDia(data).slice(0, 5);
const TOM_DA_COR = { verde: 'verde', amarelo: 'amarelo', vermelho: 'vermelho', sem_dado: 'neutro' } as const;

/** Uma linha da Z2: um município ou o Total. */
interface Linha {
  chave: string;
  nome: string;
  municipio: number | null;
  formacoes: [number, number];
  visitas: [number, number];
  frequencia: number | null;
  avaliacoes: number;
  ocorrencias: { leves: number; reclamacoes: number };
  percentual: number | null;
}

/** "0", "1 leve", "2 leves e 1 reclamação". */
function textoOcorrencias({ leves, reclamacoes }: Linha['ocorrencias']): string {
  const partes = [leves > 0 && `${leves} ${leves === 1 ? 'leve' : 'leves'}`, reclamacoes > 0 && `${reclamacoes} ${reclamacoes === 1 ? 'reclamação' : 'reclamações'}`].filter(Boolean);
  return partes.length === 0 ? '0' : partes.join(' e ');
}

/** O dia em que a ação era prevista no ciclo: a nova data, se foi reprogramada para ele (D24); senão, a do plano. */
function previstaEm(a: AcaoPlano, ciclo: Ciclo): string {
  return a.reprogramada_para !== undefined && cicloDaData(a.reprogramada_para) === ciclo ? a.reprogramada_para : a.data_planejada;
}

/** "03/11/2026 · entra no Ciclo 1 · 2027". */
function entraNo(data: string): string {
  return /^\d{4}-\d{2}-\d{2}$/.test(data) ? `entra no ${nomeDoCiclo(cicloDaData(data))}` : '';
}

export default function RelatorioDoCiclo(): JSX.Element {
  const { dados, parametros, enviarRelatorioCiclo } = useSemaforoDemo();
  const [busca] = useSearchParams();
  const hoje = dados.data_referencia;
  const ciclo = dados.ciclo_atual;
  const { inicio, fim, prazo_relatorio } = periodoDoCiclo(ciclo, parametros);
  const simulado = busca.get('simular') === 'fim';
  const abriu = hoje >= fim || simulado;
  const coordenador = coordenadorDaDemonstracao(dados);
  const municipios = municipiosDoCoordenador(dados, coordenador);
  const nomeDe = (id: number): string => {
    const m = dados.municipios.find((x) => x.id === id);
    return m ? nomeDoMunicipio(m) : '';
  };

  // O que já foi gravado (enviado ou reaberto) vale; senão, o rascunho que o sistema monta agora.
  const gravados = municipios.map((m) => relatorioGravado(dados, coordenador, m.id, ciclo));
  const relatorios: RelatorioCiclo[] = municipios.map((m, i) => gravados[i] ?? montarRelatorioCiclo(dados, coordenador, m.id, ciclo, 0));
  const enviado = gravados.length > 0 && gravados.every((r) => r?.situacao === 'enviado');
  const reaberto = gravados.some((r) => r?.situacao === 'reaberto');
  const enviadoEm = enviado ? gravados.map((r) => r?.enviado_em ?? '').sort().at(-1) : null;

  const registros = registrosDoCiclo(dados, coordenador, ciclo);
  const formacoesDoCiclo = dados.registros.filter((r) => r.coordenador === coordenador && r.familia === 'A' && r.inscritos !== null && cicloDaData(r.data) === ciclo);
  const inscritos = formacoesDoCiclo.reduce((s, r) => s + (r.inscritos ?? 0), 0);
  const presentes = formacoesDoCiclo.reduce((s, r) => s + (r.presentes ?? 0), 0);

  const linhas: Linha[] = relatorios.map((r) => ({
    chave: String(r.municipio),
    nome: nomeDe(r.municipio),
    municipio: r.municipio,
    formacoes: [r.formacoes_previstas, r.formacoes_realizadas],
    visitas: [r.visitas_previstas, r.visitas_realizadas],
    frequencia: r.frequencia,
    avaliacoes: r.avaliacoes,
    ocorrencias: r.ocorrencias,
    percentual: percentualDe(r),
  }));
  const soma = (f: (l: Linha) => number): number => linhas.reduce((s, l) => s + f(l), 0);
  const total: Linha = {
    chave: 'total',
    nome: 'Total',
    municipio: null,
    formacoes: [soma((l) => l.formacoes[0]), soma((l) => l.formacoes[1])],
    visitas: [soma((l) => l.visitas[0]), soma((l) => l.visitas[1])],
    frequencia: inscritos === 0 ? null : (presentes / inscritos) * 100,
    avaliacoes: soma((l) => l.avaliacoes),
    ocorrencias: { leves: soma((l) => l.ocorrencias.leves), reclamacoes: soma((l) => l.ocorrencias.reclamacoes) },
    percentual: null,
  };

  // Z3: as formações e visitas previstas no ciclo que não foram feitas e cujo dia já passou.
  const naoRealizadas = municipios.flatMap((m) =>
    contarCronograma(dados, m.id, ciclo, hoje, coordenador).faltam.filter((a) => previstaEm(a, ciclo) < hoje),
  );
  const justificadas = new Map(relatorios.flatMap((r) => r.justificativas.map((j) => [j.acao_plano, j] as const)));

  const [textos, setTextos] = useState<Record<number, string>>({});
  const [novasDatas, setNovasDatas] = useState<Record<number, string>>({});
  const [conferi, setConferi] = useState(false);
  const [justifiquei, setJustifiquei] = useState(false);
  const [erros, setErros] = useState<string[]>([]);
  const [aviso, setAviso] = useState<string | null>(null);
  const idMotivo = useId();

  const faltaJustificar = naoRealizadas.some((a) => (textos[a.id] ?? '').trim() === '');
  const motivo = enviado
    ? null
    : !abriu
      ? `O envio abre no fim do ciclo, em ${formatarDia(fim)}.`
      : !conferi || !justifiquei || faltaJustificar
        ? 'Para enviar, marque as duas confirmações e escreva a justificativa de cada atividade não realizada.'
        : null;

  const enviar = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    if (motivo !== null) return;
    const resultado = enviarRelatorioCiclo(
      coordenador,
      ciclo,
      naoRealizadas.map((a) => ({ acao_plano: a.id, texto: textos[a.id] ?? '', nova_data: novasDatas[a.id] || null })),
    );
    if (resultado.ok) {
      setErros([]);
      setAviso(`Relatório do ${nomeDoCiclo(ciclo)} enviado em ${formatarDia(hoje)}.`);
    } else {
      setErros(resultado.erros);
    }
  };

  const numeroComLink = (l: Linha, par: [number, number], familia: 'A' | 'C', rotulo: string): JSX.Element => {
    const texto = `${par[0]} / ${par[1]}`;
    if (l.municipio === null) return <strong className="tabular-nums">{texto}</strong>;
    return (
      <Link
        to={`${RAIZ}/coordenador/registros?municipio=${l.municipio}&familia=${familia}`}
        aria-label={`${rotulo} em ${l.nome}: ${par[0]} previstas, ${par[1]} realizadas. Ver os registros`}
        className="tabular-nums underline"
        style={{ color: VISUAL_SEMAFORO.link }}
      >
        {texto}
      </Link>
    );
  };

  const negrito = (l: Linha, conteudo: string | number): JSX.Element => (l.municipio === null ? <strong>{conteudo}</strong> : <>{conteudo}</>);
  const colunas: ColunaResponsiva<Linha>[] = [
    { title: 'Município', key: 'municipio', className: 'break-words', render: (_v, l) => <strong>{l.nome}</strong> },
    { title: 'Formações', key: 'formacoes', width: 96, render: (_v, l) => numeroComLink(l, l.formacoes, 'A', 'Formações') },
    { title: 'Visitas', key: 'visitas', width: 80, render: (_v, l) => numeroComLink(l, l.visitas, 'C', 'Visitas') },
    {
      title: 'Frequência',
      key: 'frequencia',
      width: 104,
      responsive: VISIVEL_A_PARTIR.md,
      render: (_v, l) => negrito(l, l.frequencia === null ? '—' : `${Math.round(l.frequencia)}%`),
    },
    { title: 'Avaliações aplicadas', key: 'avaliacoes', width: 120, responsive: VISIVEL_A_PARTIR.lg, render: (_v, l) => negrito(l, l.avaliacoes) },
    { title: 'Ocorrências', key: 'ocorrencias', width: 112, responsive: VISIVEL_A_PARTIR.lg, render: (_v, l) => negrito(l, textoOcorrencias(l.ocorrencias)) },
    {
      title: 'Indicador 3',
      key: 'i3',
      width: 140,
      responsive: VISIVEL_A_PARTIR.sm,
      render: (_v, l) => {
        if (l.municipio === null) {
          return <strong>{`${total.formacoes[1] + total.visitas[1]} de ${total.formacoes[0] + total.visitas[0]}`}</strong>;
        }
        if (l.percentual === null) return <SeloNeutro>— Sem dado</SeloNeutro>;
        const cor = corCronograma(l.percentual, parametros);
        return (
          <Selo tom={TOM_DA_COR[cor]}>
            {textoPercentual(l.percentual, parametros)} · {ROTULO_COR[cor]}
          </Selo>
        );
      },
    },
  ];

  const daOrigem = registros.filter((r) => r.noIndicador3).slice(0, 3);
  const situacao = enviado ? <Selo tom="verde">enviado</Selo> : reaberto ? <Selo tom="amarelo">reaberto</Selo> : <SeloNeutro>Rascunho do sistema</SeloNeutro>;
  const faltamUteis = diasUteisAte(hoje, prazo_relatorio);

  return (
    <form className="grid gap-6" onSubmit={enviar} noValidate>
      {/* Z1 (T7.3-02) */}
      <section aria-labelledby="relatorio-ciclo-titulo" className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex gap-2">
          <Bolinha numero={1} />
          <div>
            <h2 id="relatorio-ciclo-titulo" className="m-0 text-[22px] font-bold leading-tight">
              Relatório do {nomeDoCiclo(ciclo)}
            </h2>
            <p className="m-0 text-sm" style={{ color: VISUAL_SEMAFORO.apoio }}>
              {diaMes(inicio)} a {diaMes(fim)} · montado automaticamente a partir de {registros.length} {registros.length === 1 ? 'registro' : 'registros'}
            </p>
          </div>
        </div>
        <p className="m-0 flex flex-wrap gap-2">
          {!enviado && (
            <Selo tom={hoje > prazo_relatorio ? 'vermelho' : 'amarelo'}>
              {hoje > prazo_relatorio
                ? `Prazo vencido em ${diaMes(prazo_relatorio)}`
                : `Enviar até ${diaMes(prazo_relatorio)} · ${faltamUteis === 1 ? 'falta 1 dia útil' : `faltam ${faltamUteis} dias úteis`}`}
            </Selo>
          )}
          {situacao}
        </p>
      </section>

      {/* Z2 (T7.3-03) */}
      <section aria-labelledby="resumo-municipio">
        <h2 id="resumo-municipio" className="m-0 mb-3 flex flex-wrap items-baseline gap-x-2 text-lg font-bold">
          <Bolinha numero={2} />
          <span>Resumo por município</span>
          <span className="text-sm font-normal" style={{ color: VISUAL_SEMAFORO.apoio }}>
            previstas / realizadas · clique em um número para ver os registros
          </span>
        </h2>
        <ResponsiveTable<Linha>
          caption={<span className="sr-only">Resumo por município: previstas / realizadas</span>}
          rowKey={(l) => l.chave}
          columns={colunas}
          dataSource={[...linhas, total]}
          pagination={false}
          nomeDaLinha={(l) => l.nome}
          locale={{ emptyText: 'Nenhum município neste ciclo.' }}
        />
      </section>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)] lg:items-start">
        <div className="grid gap-4">
          {/* Z3 (T7.3-04) */}
          <CartaoZona numero={3} titulo="Não realizado: uma frase por atividade" destaque="ambar" fundo="#fffaf0">
            {naoRealizadas.length === 0 ? (
              <p className="m-0">Nada a justificar: o que estava previsto até hoje foi realizado.</p>
            ) : (
              <ul role="list" className="m-0 grid list-none gap-4 p-0">
                {naoRealizadas.map((a) => {
                  const gravada = justificadas.get(a.id);
                  const nova = novasDatas[a.id] ?? '';
                  return (
                    <li key={a.id}>
                      <p className="m-0 mb-2 flex flex-wrap items-center gap-2">
                        <Selo tom="vermelho">{nomeDe(a.municipio)}</Selo>
                        <strong>{nomeBase(a.acao)}{a.familia === 'C' ? ' · visita' : ''}</strong>
                        <span style={{ color: VISUAL_SEMAFORO.apoio }}>prazo {diaMes(previstaEm(a, ciclo))}</span>
                      </p>
                      {enviado || gravada ? (
                        <p className="m-0">
                          {gravada?.texto}
                          {gravada?.nova_data && ` Nova data: ${formatarDia(gravada.nova_data)} · ${entraNo(gravada.nova_data)}.`}
                        </p>
                      ) : (
                        <div className="grid gap-2">
                          <label className="grid gap-1">
                            <span className="font-semibold">
                              Justificativa <span aria-hidden="true">*</span>
                              <span className="sr-only"> (obrigatória)</span>
                            </span>
                            <input
                              className={CLASSE_CAMPO}
                              required
                              aria-required="true"
                              value={textos[a.id] ?? ''}
                              onChange={(e) => setTextos({ ...textos, [a.id]: e.target.value })}
                            />
                          </label>
                          <div className="grid gap-1">
                            <label htmlFor={`nova-${a.id}`} className="font-semibold">
                              Nova data (reprogramação)
                            </label>
                            <span className="flex flex-wrap items-center gap-2">
                              <input
                                id={`nova-${a.id}`}
                                type="date"
                                className={`${CLASSE_CAMPO} sm:w-auto`}
                                min={hoje}
                                value={nova}
                                aria-describedby={`entra-${a.id}`}
                                onChange={(e) => setNovasDatas({ ...novasDatas, [a.id]: e.target.value })}
                              />
                              <span id={`entra-${a.id}`} className="text-sm" style={{ color: VISUAL_SEMAFORO.apoio }}>
                                {nova ? entraNo(nova) : 'opcional; a nova data entra no ciclo dela'}
                              </span>
                            </span>
                          </div>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </CartaoZona>

          {/* Z4 (T7.3-05) */}
          <CartaoZona numero={4} titulo="De onde vêm os números">
            {daOrigem.length === 0 ? (
              <p className="m-0">Nenhuma formação ou visita registrada neste ciclo ainda.</p>
            ) : (
              <ul role="list" className="m-0 list-none p-0">
                {daOrigem.map((r) => (
                  <li key={r.chave} className="flex flex-wrap items-center justify-between gap-2 border-0 border-b border-solid py-2" style={{ borderColor: VISUAL_SEMAFORO.borda }}>
                    <span>
                      {nomeBase(r.numero)} · {nomeDe(r.municipio)} · {diaMes(r.data)}
                    </span>
                    <span className="flex flex-wrap items-center gap-2">
                      {r.evidencia ? <Selo tom="verde">{r.evidencia}</Selo> : <Selo tom="amarelo">evidência faltando</Selo>}
                      <span>{r.presentes ?? (r.compilacaoFeita ? 'compilação concluída' : 'compilação pendente')}</span>
                    </span>
                  </li>
                ))}
              </ul>
            )}
            <p className="m-0 mt-3">
              <Link to={`${RAIZ}/coordenador/registros`}>ver os {registros.length} registros do ciclo</Link>
            </p>
          </CartaoZona>
        </div>

        <div className="grid gap-4">
          {/* Z5 (T7.3-06) */}
          <CartaoZona numero={5} titulo="Conferir e enviar" destaque="verde">
            {enviado ? (
              <p className="m-0">Enviado em {formatarDia(enviadoEm ?? hoje)}.</p>
            ) : (
              <div className="grid gap-3">
                <label className="flex items-center gap-2">
                  <input type="checkbox" className="size-5" checked={conferi} onChange={(e) => setConferi(e.target.checked)} />
                  Conferi os números com os meus registros
                </label>
                <label className="flex items-center gap-2">
                  <input type="checkbox" className="size-5" checked={justifiquei} onChange={(e) => setJustifiquei(e.target.checked)} />
                  Justifiquei tudo o que não foi realizado
                </label>
                <BotaoPrincipal htmlType="submit" block disabled={motivo !== null} aria-describedby={motivo ? idMotivo : undefined}>
                  Enviar relatório do ciclo
                </BotaoPrincipal>
                {motivo && (
                  <p id={idMotivo} className="m-0 text-sm" style={{ color: tons.amarelo.texto }}>
                    {motivo}
                  </p>
                )}
              </div>
            )}
            <div aria-live="polite">
              {aviso && (
                <p className="m-0 mt-2 font-semibold" style={{ color: tons.verde.texto }}>
                  {aviso}
                </p>
              )}
              {erros.length > 0 && (
                <ul className="m-0 mt-2 pl-5" style={{ color: tons.vermelho.texto }}>
                  {erros.map((e) => (
                    <li key={e}>{e}</li>
                  ))}
                </ul>
              )}
            </div>
            <p className="m-0 mt-3 text-sm" style={{ color: VISUAL_SEMAFORO.apoio }}>
              Depois do envio, só a gestora pedagógica reabre (fica registrado na auditoria).
            </p>
          </CartaoZona>

          {/* Z6 (T7.3-07) */}
          <CartaoZona numero={6} titulo="O que acontece depois" fundo={VISUAL_SEMAFORO.fundo}>
            <ul className="m-0 grid gap-2 pl-5" style={{ listStyleType: 'disc' }}>
              <li>O relatório entra na consolidação do ciclo.</li>
              <li>A gestora de referência pode confirmar ou corrigir o cronograma na escuta; vale o confirmado.</li>
              <li>O Indicador 3 vai para o Comitê, junto com os outros quatro indicadores.</li>
            </ul>
          </CartaoZona>
        </div>
      </div>
    </form>
  );
}

/** A faixa da demonstração da 7.3 (G9): "Simular o fim do ciclo", que abre o envio antes do fim. */
export function DemonstracaoDoRelatorio(): JSX.Element {
  const { dados } = useSemaforoDemo();
  const [busca, setBusca] = useSearchParams();
  const { fim } = periodoDoCiclo(dados.ciclo_atual);
  const id = useId();
  return (
    <p className="m-0">
      <label htmlFor={id} className="inline-flex items-center gap-2 font-semibold">
        <input
          id={id}
          type="checkbox"
          className="size-5"
          checked={busca.get('simular') === 'fim'}
          onChange={(e) => {
            const nova = new URLSearchParams(busca);
            if (e.target.checked) nova.set('simular', 'fim');
            else nova.delete('simular');
            setBusca(nova, { replace: true });
          }}
        />
        Simular o fim do ciclo
      </label>{' '}
      A demonstração está no {nomeDoCiclo(dados.ciclo_atual)}, que termina em {formatarDia(fim)}. Marque para conferir e enviar o relatório antes disso.
    </p>
  );
}

/** G8: "Como ler esta tela" e "Por que assim" (i4 p11), com o texto do PDF. */
export function ComoLerRelatorioDoCiclo(): JSX.Element {
  return (
    <ComoLerEstaTela
      itens={[
        {
          titulo: 'Qual relatório:',
          texto: 'o ciclo, o período, quantos registros o compõem e o prazo de envio (5º dia útil após o fim do ciclo).',
        },
        {
          titulo: 'Resumo por município:',
          texto: 'formações e visitas previstas e realizadas, frequência, avaliações, ocorrências e o Indicador 3 já calculado.',
        },
        {
          titulo: 'Não realizado:',
          texto: 'a única escrita do fim do ciclo: uma frase de justificativa e a nova data, que já entra no ciclo seguinte.',
        },
        { titulo: 'Origem dos números:', texto: 'cada número abre os registros e as evidências que o sustentam.' },
        {
          titulo: 'Conferir e enviar:',
          texto: 'duas confirmações e um botão. Depois do envio, só a gestora pedagógica reabre.',
        },
        {
          titulo: 'O que acontece depois:',
          texto: 'o caminho do relatório até o Comitê, para o coordenador saber para que serve.',
        },
      ]}
      porQue="O relatório deixa de ser um documento a escrever e vira uma conferência de 10 minutos, quatro vezes por ano. O coordenador só escreve sobre o que não aconteceu."
    />
  );
}
