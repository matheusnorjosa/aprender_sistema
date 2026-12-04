/**
 * Tela 7.2 · Registro rápido da atividade, no celular (Interfaces v4, p. 10; Desenho V3, p. 7, 8 e 19) →
 * `coordenador/registrar`, com `?acao=` (o "Registrar" da Tela 7.1, N49), e DADOS SIMULADOS.
 *
 * Sem barra e sem menu (G4): um celular por vez, com a faixa "Registrar · Ciclo N · dia D". Os 4 passos do desenho:
 * escolher o que registrar (o previsto para hoje ou uma família: A, C, D ou E; a B abre pela confirmação, F-8), a ficha
 * (A, com o que o plano e o evento do sistema já trazem, D22), a confirmação com o efeito na prévia do Indicador 3 e o
 * feedback em 3 frases (B). Uma evidência por atividade. "Houve ocorrência?" abre o tipo e a descrição ali mesmo (D26).
 *
 * Cada pessoa só vê a etapa que é sua (Z5): o formador registra a formação e a compilação do acompanhamento; o
 * coordenador, o resto, com a inserção do professor(a) da rede (D20). As fichas C, D e E não têm desenho próprio: seguem a
 * forma da ficha A, e a E é a mesma da Tela 7.0 (T7.2-07). Na demonstração, a pessoa é o coordenador com mais
 * municípios (`coordenadorDaDemonstracao`).
 */
import { useEffect, useId, useRef, useState, type FormEvent, type JSX, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router';

import { CLASSE_ROTULO, formatarDia } from '../ica/componentes/estilos';
import { VISUAL_SEMAFORO } from '../visual';
import { nomeDoMunicipio } from './componentes/corEAlerta';
import { LogoA } from './componentes/Moldura';
import {
  CAMPO_DA_FICHA,
  ErroDoCampo,
  faltasDaOcorrencia,
  FichaE,
  HouveOcorrencia,
  SEM_OCORRENCIA,
  useOcorrenciaDaFicha,
  type OcorrenciaDaFicha,
} from './componentes/PecasDoCoordenador';
import { Bolinha, BotaoPrincipal, BotaoSecundario, ComoLerEstaTela, FAMILIAS, PilulaCor, SeloFamilia, SeloNeutro, SeloSituacaoAcao } from './componentes/PecasDoDesenho';
import { coordenadorDaDemonstracao } from './cicloDoCoordenador';
import { FORMACOES_NO_I3, previaDoIndicador3, VISITAS_NO_I3 } from './coordenador';
import { RAIZ, usePerfil } from './navegacao';
import {
  acaoDaEtapa,
  atividadesARegistrar,
  cicloEDia,
  ehFormador,
  familiasDoPerfil,
  feedbackDa,
  feedbackDaFormacao,
  iniciosEmAndamento,
  nomeNoPlano,
  prazoDe,
  PRAZOS_DO_INICIO,
  previstoParaHoje,
  registrarAtividade,
  registrarEtapa,
  type AtividadeARegistrar,
  type ColetasDoRegistro,
} from './registroDoCoordenador';
import { periodoDoCiclo } from './calendario';
import { corCronograma, ROTULO_COR } from './regras';
import { useSemaforoDemo } from './SemaforoDemoContext';
import type { AcaoPlano, Conducao, Familia } from './tipos';

const curta = (data: string): string => formatarDia(data).slice(0, 5);
const MODALIDADE = { presencial: 'presencial', hibrida: 'híbrida', remota: 'remota' } as const;

/** O que cada família faz, no cartão "Ou escolha o tipo" (i4 p10, celular 1). */
const APOIO_DA_FAMILIA: Readonly<Record<Familia, string>> = {
  A: 'presencial, híbrida ou remota',
  B: 'três frases depois da formação',
  C: 'visita, compilação, relatório',
  D: 'aplicação, inserção, relatório',
  E: 'contato ou reunião',
};
/** O nome curto da família no cartão: o desenho escreve "Acompanhamento", e não "Acompanhamento de sala". */
const NOME_NO_CARTAO: Readonly<Record<Familia, string>> = { A: FAMILIAS.A.nome, B: 'Feedback', C: 'Acompanhamento', D: FAMILIAS.D.nome, E: FAMILIAS.E.nome };

/** A evidência de cada etapa dos cartões C e D (uma por atividade). */
const EVIDENCIA_DA_ETAPA: Readonly<Record<'C' | 'D', readonly [string, string, string]>> = {
  C: ['+ Foto da visita', '+ Arquivo da compilação', '+ Relatório ao município'],
  D: ['+ Foto da aplicação', '+ Planilha de notas', '+ Relatório ao município'],
};
const QUEM_FAZ = { coordenador: 'coordenador', formador: 'formador', professor_rede: 'professor(a) da rede', municipio: 'município' } as const;

type Tela =
  | { passo: 'escolher' }
  | { passo: 'ficha'; familia: Familia }
  | { passo: 'confirmacao'; atividade: AtividadeARegistrar; data: string; antes: number | null; depois: number | null; aviso: string | null }
  | { passo: 'feedback'; formacao: AcaoPlano; feedback: AcaoPlano; data: string }
  | { passo: 'feito'; texto: string; aviso?: string | null; familia: Familia };

/** O número do passo na legenda dos 4 celulares (1 a 4); o fim de uma ficha sem feedback (a E) acende a confirmação. */
const NUMERO: Readonly<Record<Tela['passo'], number>> = { escolher: 1, ficha: 2, confirmacao: 3, feedback: 4, feito: 4 };

/** O celular: a moldura do PDF a partir de 640 px; abaixo, a tela inteira, como a Tela 10 (4.2). */
function Celular({ faixa, children }: { faixa: string; children: ReactNode }): JSX.Element {
  return (
    <div data-celular className="mx-auto w-full overflow-hidden sm:max-w-[380px] sm:rounded-[40px] sm:border-[10px] sm:border-solid sm:border-[#1f1f1f]">
      <div className="flex items-center gap-2 px-4 py-3" style={{ background: VISUAL_SEMAFORO.barra }}>
        {/*
          Sem barra nem menu (G4), o logo volta ao "Meu ciclo", como no aplicativo: sem ele, o formador (porta na 7.2, D19)
          não saía do 1º celular. Fica igual ao desenho; o alvo de toque tem 44 px.
        */}
        <Link
          to={`${RAIZ}/coordenador`}
          aria-label="Meu ciclo"
          className="-m-2 inline-flex size-11 items-center justify-center rounded-lg focus-visible:outline focus-visible:outline-2 focus-visible:!outline-offset-[-2px] focus-visible:!outline-white"
        >
          <LogoA tamanho={28} />
        </Link>
        <span className="font-bold text-white">Registrar</span>
        <span className="ml-auto text-sm text-white">{faixa}</span>
      </div>
      <div className="flex min-h-[34rem] flex-col gap-3 bg-white p-4">{children}</div>
    </div>
  );
}

/** O botão largo do celular, 44 px de altura (alvo de toque). */
const LARGO = 'min-h-11 w-full';

function LinkVoltar(): JSX.Element {
  return (
    <Link
      to={`${RAIZ}/coordenador`}
      className="mt-auto inline-flex min-h-11 w-full items-center justify-center rounded-lg px-4 text-base font-semibold text-white"
      // O botão do desenho: o link do Semáforo é sublinhado (L6), este não.
      style={{ background: VISUAL_SEMAFORO.principal, color: '#fff', textDecoration: 'none' }}
    >
      Voltar ao meu ciclo
    </Link>
  );
}

/** Celular 1: "O que você fez hoje?". */
function Escolher({
  previsto,
  familias,
  aviso,
  aoEscolher,
}: {
  previsto: ReturnType<typeof previstoParaHoje>;
  familias: readonly Familia[];
  aviso: string | null;
  aoEscolher: (f: Familia, atividade?: AtividadeARegistrar) => void;
}): JSX.Element {
  const { dados } = useSemaforoDemo();
  const a = previsto?.atividade.acao;
  const m = a && dados.municipios.find((x) => x.id === a.municipio);
  // L12: "atrasada" é vermelho (d3 p15); o selo da 7.1, e não a palavra no verde da caixa.
  const titulo =
    previsto?.quando.tipo === 'hoje' ? (
      'Previsto para hoje'
    ) : previsto?.quando.tipo === 'atrasada' ? (
      <>
        Era para {curta(previsto.quando.desde)}{' '}
        <span className="normal-case tracking-normal">
          <SeloSituacaoAcao situacao="atrasada" />
        </span>
      </>
    ) : previsto ? (
      `Próxima · ${curta(previsto.quando.em)}`
    ) : (
      ''
    );
  return (
    <>
      <h3 className="m-0 text-xl font-bold">O que você fez hoje?</h3>
      {aviso && (
        <p className="m-0 rounded-[10px] p-3 text-sm" style={{ background: VISUAL_SEMAFORO.fundo }}>
          {aviso} Escolha abaixo o que você fez.
        </p>
      )}
      {previsto && a && m && (
        <section aria-labelledby="registrar-previsto" className="rounded-[10px] border-2 border-solid p-3" style={{ borderColor: VISUAL_SEMAFORO.destaque, background: VISUAL_SEMAFORO.caixa }}>
          <p id="registrar-previsto" className="m-0 text-sm font-bold uppercase tracking-wide" style={{ color: VISUAL_SEMAFORO.link }}>
            {titulo}
          </p>
          <p className="m-0 mt-1 font-bold">
            {nomeNoPlano(a)}
            {a.modalidade && ` ${MODALIDADE[a.modalidade]}`}
          </p>
          <p className="m-0 text-sm" style={{ color: VISUAL_SEMAFORO.apoio }}>
            {nomeDoMunicipio(m)}
            {a.carga_horaria !== undefined && ` · ${a.carga_horaria} h/aula`}
          </p>
          <BotaoPrincipal className={`${LARGO} mt-2`} onClick={() => aoEscolher(a.familia, previsto.atividade)}>
            Registrar esta
          </BotaoPrincipal>
        </section>
      )}
      <p className="m-0 text-sm font-semibold uppercase tracking-wide" style={{ color: VISUAL_SEMAFORO.textoCabecalho }}>
        Ou escolha o tipo
      </p>
      <ul className="m-0 list-none space-y-2 p-0">
        {familias.map((f) => (
          <li key={f}>
            <button
              type="button"
              onClick={() => aoEscolher(f)}
              className="flex min-h-11 w-full cursor-pointer items-center gap-3 rounded-[10px] border border-solid bg-white p-3 text-left font-[inherit] hover:bg-[#f7faf8] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-dark"
              style={{ borderColor: VISUAL_SEMAFORO.borda }}
            >
              <SeloFamilia familia={f} tamanho={36} enfeite />
              <span className="min-w-0">
                <span className="block font-bold">{NOME_NO_CARTAO[f]}</span>
                <span className="block text-sm" style={{ color: VISUAL_SEMAFORO.apoio }}>
                  {APOIO_DA_FAMILIA[f]}
                </span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}

/** A evidência da atividade (uma por atividade): a foto ou o arquivo, escolhido no aparelho. */
function Evidencia({ id, rotulo, arquivo, aoEscolher, erro }: { id: string; rotulo: string; arquivo: string; aoEscolher: (nome: string) => void; erro?: string | undefined }): JSX.Element {
  return (
    <div>
      <label
        htmlFor={id}
        className="flex min-h-11 cursor-pointer items-center justify-center rounded-lg border-2 border-dashed px-3 text-center font-semibold has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-primary-dark"
        style={{ borderColor: erro ? VISUAL_SEMAFORO.tons.vermelho.texto : VISUAL_SEMAFORO.destaque, color: VISUAL_SEMAFORO.link }}
      >
        {arquivo ? `Evidência: ${arquivo} · trocar` : rotulo}
        <input
          id={id}
          type="file"
          accept="image/*,application/pdf"
          className="sr-only"
          onChange={(e) => aoEscolher(e.target.files?.[0]?.name ?? '')}
          aria-required="true"
          aria-invalid={erro ? true : undefined}
          aria-describedby={erro ? `${id}-erro` : undefined}
        />
      </label>
      {erro && <ErroDoCampo id={`${id}-erro`}>{erro}</ErroDoCampo>}
    </div>
  );
}

/** Celular 2: a ficha A (formação) ou a ficha da etapa do cartão C ou D. */
function Ficha({
  familia,
  coordenador,
  atividadeInicial,
  aoRegistrar,
  aoVoltar,
}: {
  familia: 'A' | 'C' | 'D';
  coordenador: number;
  atividadeInicial?: AtividadeARegistrar | undefined;
  aoRegistrar: (t: Extract<Tela, { passo: 'confirmacao' }>) => void;
  aoVoltar: () => void;
}): JSX.Element {
  const { dados, registrarDoCoordenador } = useSemaforoDemo();
  const { perfil } = usePerfil();
  const ocorrenciaDaFicha = useOcorrenciaDaFicha();
  const id = useId();
  const hoje = dados.data_referencia;
  const lista = atividadesARegistrar(dados, coordenador, perfil.chave, familia);
  // Um registro de antes do ciclo atual mudaria um ciclo já publicado.
  const inicioDoCiclo = periodoDoCiclo(dados.ciclo_atual).inicio;
  // D22: a ficha A traz a data do evento do sistema, e a visita (C), a do pedido de viagem (a nova data, se a ação foi
  // reprogramada, D24); fora do ciclo atual ou depois de hoje, e nas outras etapas, a data começa em hoje.
  const doEvento = (a: AcaoPlano): string => a.reprogramada_para ?? a.data_planejada;
  const dataInicial = ({ acao: a, cartao: k, etapa: e }: AtividadeARegistrar): string => {
    const ev = doEvento(a);
    return (a.familia === 'A' || (e === 0 && k?.pre_preenchida_por === 'pedido_de_viagem')) && ev >= inicioDoCiclo && ev <= hoje ? ev : hoje;
  };
  const [escolhida, setEscolhida] = useState(atividadeInicial?.acao.id ?? lista[0]?.acao.id);
  const [data, setData] = useState(() => {
    const inicial = atividadeInicial ?? lista[0];
    return inicial ? dataInicial(inicial) : hoje;
  });
  // D22: o evento do sistema já diz quem conduziu (o formador, no desenho).
  const [conduziu, setConduziu] = useState<Conducao>('formador');
  const [inscritos, setInscritos] = useState('');
  const [presentes, setPresentes] = useState('');
  const [arquivo, setArquivo] = useState('');
  const [ocorrencia, setOcorrencia] = useState<OcorrenciaDaFicha>(SEM_OCORRENCIA);
  const [tentou, setTentou] = useState(false);
  const [erroGeral, setErroGeral] = useState<string[]>([]);
  const atividade = lista.find((x) => x.acao.id === escolhida) ?? atividadeInicial;

  if (!atividade) {
    return (
      <>
        <h3 className="m-0 flex items-center gap-2 text-lg font-bold">
          <SeloFamilia familia={familia} enfeite />
          Ficha {familia} · {NOME_NO_CARTAO[familia]}
        </h3>
        <p className="m-0">Nada a registrar nesta família agora.</p>
        <BotaoSecundario className={LARGO} onClick={aoVoltar}>
          Escolher outra atividade
        </BotaoSecundario>
      </>
    );
  }
  const { acao, cartao, etapa } = atividade;
  const m = dados.municipios.find((x) => x.id === acao.municipio)!;
  const formacao = familia === 'A';
  const nInscritos = Number(inscritos);
  const nPresentes = Number(presentes);
  const frequencia = formacao && inscritos !== '' && presentes !== '' && nInscritos > 0 && nPresentes <= nInscritos ? Math.round((nPresentes / nInscritos) * 100) : null;
  const faltas: Record<string, string | undefined> = {
    data: !/^\d{4}-\d{2}-\d{2}$/.test(data)
      ? 'Informe a data (dia, mês e ano).'
      : data > hoje
        ? `A data não pode ser depois de hoje (${formatarDia(hoje)}).`
        : data < inicioDoCiclo
          ? `A data precisa ser do ciclo atual: a partir de ${formatarDia(inicioDoCiclo)}.`
          : undefined,
    inscritos: formacao && !(Number.isInteger(nInscritos) && nInscritos > 0 && inscritos !== '') ? 'Informe quantos se inscreveram.' : undefined,
    presentes:
      formacao && !(Number.isInteger(nPresentes) && nPresentes >= 0 && presentes !== '')
        ? 'Informe quantos estavam presentes.'
        : formacao && nPresentes > nInscritos
          ? 'Os presentes não podem passar dos inscritos.'
          : undefined,
    arquivo: arquivo === '' ? 'Escolha a evidência: uma foto ou um arquivo.' : undefined,
    ...faltasDaOcorrencia(ocorrencia),
  };
  const erro = (campo: string): string | undefined => (tentou ? faltas[campo] : undefined);
  const titulo = formacao ? 'Ficha A · Formação' : `Ficha ${familia} · ${NOME_NO_CARTAO[familia]}`;
  // A frase do pedido de viagem só aparece quando o campo mostra a data dele (D22).
  const doPedido = cartao && etapa === 0 && cartao.pre_preenchida_por === 'pedido_de_viagem' && dataInicial(atividade) === doEvento(acao) && data === doEvento(acao);

  const salvar = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    setTentou(true);
    if (Object.values(faltas).some(Boolean)) {
      // O foco vai ao primeiro campo com erro (WCAG 3.3.1).
      window.setTimeout(() => document.querySelector<HTMLElement>(`#${CSS.escape(id)} [aria-invalid="true"]`)?.focus(), 0);
      return;
    }
    const oc = ocorrenciaDaFicha(acao.municipio, data, ocorrencia);
    if (!oc.ok) {
      setErroGeral(oc.erros);
      return;
    }
    const mudar = (c: ColetasDoRegistro): ColetasDoRegistro =>
      cartao && etapa !== null
        ? registrarEtapa(c, cartao, etapa, data, arquivo, hoje)
        : registrarAtividade(c, acao, {
            data,
            modalidade: acao.modalidade ?? null,
            conduzido_por: conduziu,
            inscritos: nInscritos,
            presentes: nPresentes,
            evidencia: arquivo,
            houve_ocorrencia: ocorrencia.houve,
            pre_preenchida_por: 'evento_do_sistema',
          }, hoje);
    const contaNoI3 = FORMACOES_NO_I3.has(acao.acao) || (VISITAS_NO_I3.has(acao.acao) && etapa === 0);
    const previa = (c: ColetasDoRegistro): number | null => previaDoIndicador3({ ...c }, dados.ciclo_atual, hoje, { municipio: acao.municipio }).percentual;
    const antes = contaNoI3 ? previa(dados) : null;
    const depois = contaNoI3 ? previa({ ...dados, ...mudar(dados) }) : null;
    registrarDoCoordenador(mudar);
    aoRegistrar({ passo: 'confirmacao', atividade, data, antes, depois, aviso: oc.aviso });
  };

  return (
    <form id={id} noValidate onSubmit={salvar} className="flex flex-1 flex-col gap-3">
      <h3 className="m-0 flex items-start gap-2 text-lg font-bold">
        <SeloFamilia familia={familia} enfeite />
        <span>
          <span className="sr-only">{titulo}:</span>{' '}
          {nomeNoPlano(acao)} · <span className="whitespace-nowrap">{nomeDoMunicipio(m)}</span>
        </span>
      </h3>
      {/* Só quem entra pela família escolhe a atividade: "Registrar esta" e o `?acao=` já trazem a dela (i4 p10, celular 2). */}
      {atividadeInicial === undefined && lista.length > 1 && (
        <div>
          <label htmlFor={`${id}-atividade`} className={CLASSE_ROTULO}>
            Atividade
          </label>
          <select
            id={`${id}-atividade`}
            className={CAMPO_DA_FICHA}
            value={atividade.acao.id}
            aria-describedby={`${id}-atividade-prazo`}
            onChange={(e) => {
              const nova = lista.find((x) => x.acao.id === Number(e.target.value));
              if (!nova) return;
              setEscolhida(nova.acao.id);
              setData(dataInicial(nova));
            }}
          >
            {lista.map((x) => (
              <option key={x.acao.id} value={x.acao.id}>
                {nomeNoPlano(x.acao)} · {nomeDoMunicipio(dados.municipios.find((y) => y.id === x.acao.municipio)!)}
              </option>
            ))}
          </select>
          {/* O prazo fica fora da opção: no celular, a lista fechada cortava o fim do texto. */}
          <p id={`${id}-atividade-prazo`} className="m-0 mt-1 text-sm" style={{ color: VISUAL_SEMAFORO.apoio }}>
            Prazo: até {curta(prazoDe(acao))}
          </p>
        </div>
      )}
      <p className="m-0 text-sm" style={{ color: VISUAL_SEMAFORO.apoio }}>
        {formacao
          ? `Já preenchido pelo plano: ${acao.modalidade ? MODALIDADE[acao.modalidade] : '—'}${acao.carga_horaria !== undefined ? ` · ${acao.carga_horaria} h/aula` : ''}`
          : doPedido
            ? `Já preenchido pelo pedido de viagem: visita de ${curta(doEvento(acao))}`
            : cartao && etapa !== null
              ? `Etapa ${etapa + 1} de 3 · ${QUEM_FAZ[cartao.etapas[etapa].responsavel]} · até ${curta(prazoDe(acao))}`
              : ''}
      </p>
      <div>
        <label htmlFor={`${id}-data`} className={CLASSE_ROTULO}>
          Data
          {/* O desenho escreve "Hoje, 15/09" no campo; o campo nativo mostra só a data. */}
          {data === hoje && (
            <span className="font-normal" style={{ color: VISUAL_SEMAFORO.apoio }}>
              {' '}
              · hoje, {curta(hoje)}
            </span>
          )}
        </label>
        <input
          id={`${id}-data`}
          type="date"
          className={CAMPO_DA_FICHA}
          value={data}
          max={hoje}
          onChange={(e) => setData(e.target.value)}
          aria-required="true"
          aria-invalid={erro('data') ? true : undefined}
          aria-describedby={erro('data') ? `${id}-data-erro` : undefined}
        />
        {erro('data') && <ErroDoCampo id={`${id}-data-erro`}>{erro('data')}</ErroDoCampo>}
      </div>
      {formacao && (
        <>
          <fieldset className="m-0 border-0 p-0">
            <legend className={CLASSE_ROTULO}>Quem conduziu</legend>
            <div className="grid grid-cols-2 gap-2">
              {(['formador', 'coordenador'] as const).map((q) => (
                <label
                  key={q}
                  className="flex min-h-11 cursor-pointer items-center justify-center rounded-lg border border-solid px-2 font-semibold has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-primary-dark"
                  style={conduziu === q ? { background: VISUAL_SEMAFORO.principal, borderColor: VISUAL_SEMAFORO.principal, color: '#fff' } : { borderColor: '#8c8c8c', color: '#1f1f1f' }}
                >
                  <input type="radio" name={`${id}-conduziu`} value={q} checked={conduziu === q} onChange={() => setConduziu(q)} className="sr-only" />
                  {q === 'formador' ? 'Formador' : 'Coordenador'}
                </label>
              ))}
            </div>
          </fieldset>
          <div className="grid grid-cols-2 gap-2">
            {(
              [
                ['inscritos', 'Inscritos', inscritos, setInscritos],
                ['presentes', 'Presentes', presentes, setPresentes],
              ] as const
            ).map(([campo, rotulo, valor, mudar]) => (
              <div key={campo} className="min-w-0">
                <label htmlFor={`${id}-${campo}`} className={CLASSE_ROTULO}>
                  {rotulo}
                </label>
                <input
                  id={`${id}-${campo}`}
                  type="number"
                  inputMode="numeric"
                  min={0}
                  className={CAMPO_DA_FICHA}
                  value={valor}
                  onChange={(e) => mudar(e.target.value)}
                  aria-required="true"
                  aria-invalid={erro(campo) ? true : undefined}
                  aria-describedby={erro(campo) ? `${id}-${campo}-erro` : undefined}
                />
                {erro(campo) && <ErroDoCampo id={`${id}-${campo}-erro`}>{erro(campo)}</ErroDoCampo>}
              </div>
            ))}
          </div>
          {/* A frequência se calcula sozinha; o leitor de tela ouve o número novo. */}
          <p role="status" className="m-0">
            {frequencia !== null && (
              <span className="sem-selo inline-block rounded-full px-3 py-1 font-semibold" style={{ background: VISUAL_SEMAFORO.tons.verde.fundo, color: VISUAL_SEMAFORO.tons.verde.texto }}>
                Frequência {frequencia}%
              </span>
            )}
          </p>
        </>
      )}
      <Evidencia
        id={`${id}-evidencia`}
        rotulo={formacao ? '+ Foto da lista ou print da sala' : EVIDENCIA_DA_ETAPA[familia][etapa ?? 0]}
        arquivo={arquivo}
        aoEscolher={setArquivo}
        erro={erro('arquivo')}
      />
      <HouveOcorrencia valor={ocorrencia} aoMudar={setOcorrencia} mostrarErros={tentou} />
      {erroGeral.length > 0 && (
        <div role="alert">
          {erroGeral.map((x, i) => (
            <ErroDoCampo key={x} id={`${id}-geral-${i}`}>
              {x}
            </ErroDoCampo>
          ))}
        </div>
      )}
      <BotaoPrincipal htmlType="submit" className={`${LARGO} mt-auto`}>
        Salvar · 2 min
      </BotaoPrincipal>
      <BotaoSecundario className={LARGO} onClick={aoVoltar}>
        Escolher outra atividade
      </BotaoSecundario>
    </form>
  );
}

/** Celular 3: "Formação registrada", a prévia do Indicador 3 antes e depois, e o feedback aberto (N52 a N54). */
function Confirmacao({ tela, aoFazerFeedback }: { tela: Extract<Tela, { passo: 'confirmacao' }>; aoFazerFeedback: (formacao: AcaoPlano, feedback: AcaoPlano) => void }): JSX.Element {
  const { dados } = useSemaforoDemo();
  const { perfil } = usePerfil();
  const { acao, cartao, etapa } = tela.atividade;
  const m = dados.municipios.find((x) => x.id === acao.municipio)!;
  const formacao = acao.familia === 'A';
  // Os prazos são os do plano, que o registro acabou de contar a partir do dia registrado.
  const feedback = formacao ? feedbackDaFormacao(dados, acao) : undefined;
  const titulo = formacao ? 'Formação registrada' : cartao && etapa === 0 && cartao.familia === 'C' ? 'Visita registrada' : 'Etapa registrada';
  const seguinte = cartao && etapa !== null && etapa < 2 ? acaoDaEtapa(dados, cartao, (etapa + 1) as 1 | 2) : undefined;
  const pct = (v: number | null): string => (v === null ? 'sem dado' : `${Math.round(v)}%`);
  return (
    <>
      <div className="flex flex-col items-center gap-2 pt-2 text-center">
        <span aria-hidden="true" className="inline-flex size-16 items-center justify-center rounded-full text-3xl font-bold text-white" style={{ background: VISUAL_SEMAFORO.principal }}>
          ✓
        </span>
        <h3 className="m-0 text-xl font-bold">{titulo}</h3>
      </div>
      {tela.antes !== null || tela.depois !== null ? (
        <section aria-labelledby="registrar-previa" className="rounded-[10px] border border-solid p-3" style={{ borderColor: VISUAL_SEMAFORO.borda }}>
          <p id="registrar-previa" className="m-0 text-sm font-bold uppercase tracking-wide" style={{ color: VISUAL_SEMAFORO.textoCabecalho }}>
            Prévia do Indicador 3 · {nomeDoMunicipio(m)}
          </p>
          <p className="m-0 mt-2 flex flex-wrap items-center gap-2">
            <span className="sr-only">De</span>
            <PilulaCor cor={corCronograma(tela.antes)}>
              {pct(tela.antes)}
              {/* WCAG 1.4.1: o número toma o lugar do nome da cor na pílula; o leitor de tela ouve os dois. */}
              <span className="sr-only"> ({ROTULO_COR[corCronograma(tela.antes)]})</span>
            </PilulaCor>
            <span aria-hidden="true">→</span>
            <span className="sr-only">para</span>
            <PilulaCor cor={corCronograma(tela.depois)}>
              {pct(tela.depois)}
              <span className="sr-only"> ({ROTULO_COR[corCronograma(tela.depois)]})</span>
            </PilulaCor>
          </p>
        </section>
      ) : (
        <p className="m-0 text-sm" style={{ color: VISUAL_SEMAFORO.apoio }}>
          Esta atividade não conta no Indicador 3 (formações e visitas).
        </p>
      )}
      {tela.aviso && <p className="m-0 text-sm">{tela.aviso}</p>}
      {seguinte && cartao && etapa !== null && (
        <p className="m-0 rounded-[10px] p-3 text-sm" style={{ background: VISUAL_SEMAFORO.fundo }}>
          O cartão abriu a etapa seguinte: <strong>{nomeNoPlano(seguinte)}</strong> · {QUEM_FAZ[cartao.etapas[etapa + 1]!.responsavel]} · até{' '}
          {curta(prazoDe(seguinte))}.
        </p>
      )}
      {feedback && (
        <section aria-labelledby="registrar-feedback" className="rounded-[10px] border-2 border-solid p-3" style={{ borderColor: FAMILIAS.B.fundo }}>
          <h4 id="registrar-feedback" className="m-0 flex items-center gap-2 text-base font-bold">
            <SeloFamilia familia="B" enfeite />
            Feedback aberto
          </h4>
          <p className="m-0 mt-1 text-sm">
            Prazo: {curta(prazoDe(feedback))} ({PRAZOS_DO_INICIO.feedback} dias úteis). Três frases curtas.
            {ehFormador(perfil.chave) && ' O feedback é do coordenador.'}
          </p>
          {!ehFormador(perfil.chave) && (
            <BotaoSecundario className={`${LARGO} mt-2`} onClick={() => aoFazerFeedback(acao, feedback)}>
              Fazer agora
            </BotaoSecundario>
          )}
        </section>
      )}
      <LinkVoltar />
    </>
  );
}

/** Celular 4: "Feedback em 3 frases" (N55). */
function Feedback({ tela, aoSalvar }: { tela: Extract<Tela, { passo: 'feedback' }>; aoSalvar: () => void }): JSX.Element {
  const { dados, registrarDoCoordenador } = useSemaforoDemo();
  const id = useId();
  const [funcionou, setFuncionou] = useState('');
  const [ajustar, setAjustar] = useState('');
  const [encaminhamento, setEncaminhamento] = useState('');
  const [tentou, setTentou] = useState(false);
  const m = dados.municipios.find((x) => x.id === tela.formacao.municipio)!;
  const faltas = { funcionou: funcionou.trim() === '' ? 'Escreva o que funcionou.' : undefined, ajustar: ajustar.trim() === '' ? 'Escreva o que ajustar.' : undefined };
  const salvar = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    setTentou(true);
    if (faltas.funcionou || faltas.ajustar) {
      window.setTimeout(() => document.querySelector<HTMLElement>(`#${CSS.escape(id)} [aria-invalid="true"]`)?.focus(), 0);
      return;
    }
    registrarDoCoordenador((c) =>
      registrarAtividade(
        c,
        tela.feedback,
        {
          data: dados.data_referencia,
          modalidade: null,
          conduzido_por: 'coordenador',
          evidencia: [funcionou, ajustar, encaminhamento].map((x) => x.trim()).filter(Boolean).join(' · '),
          houve_ocorrencia: false,
        },
        dados.data_referencia,
      ),
    );
    aoSalvar();
  };
  const campos = [
    ['funcionou', 'O que funcionou', funcionou, setFuncionou],
    ['ajustar', 'O que ajustar', ajustar, setAjustar],
    ['encaminhamento', 'Encaminhamento (opcional)', encaminhamento, setEncaminhamento],
  ] as const;
  return (
    <form id={id} noValidate onSubmit={salvar} className="flex flex-1 flex-col gap-3">
      <h3 className="m-0 flex items-start gap-2 text-lg font-bold">
        <SeloFamilia familia="B" enfeite />
        <span>
          <span className="sr-only">Ficha B ·</span> Feedback · {nomeNoPlano(tela.formacao)}
        </span>
      </h3>
      <p className="m-0 text-sm" style={{ color: VISUAL_SEMAFORO.apoio }}>
        {nomeDoMunicipio(m)} · formação de {curta(tela.data)}
      </p>
      {campos.map(([campo, rotulo, valor, mudar]) => {
        const e = tentou ? (faltas as Record<string, string | undefined>)[campo] : undefined;
        return (
          <div key={campo}>
            <label htmlFor={`${id}-${campo}`} className={CLASSE_ROTULO}>
              {rotulo}
            </label>
            <textarea
              id={`${id}-${campo}`}
              rows={3}
              maxLength={280}
              className={CAMPO_DA_FICHA}
              value={valor}
              onChange={(ev) => mudar(ev.target.value)}
              aria-required={campo === 'encaminhamento' ? undefined : true}
              aria-invalid={e ? true : undefined}
              aria-describedby={e ? `${id}-${campo}-erro` : undefined}
            />
            {e && <ErroDoCampo id={`${id}-${campo}-erro`}>{e}</ErroDoCampo>}
          </div>
        );
      })}
      <BotaoPrincipal htmlType="submit" className={`${LARGO} mt-auto`}>
        Salvar · 3 min
      </BotaoPrincipal>
    </form>
  );
}

/** "Como ler esta tela" e "Por que assim" (i4 p10, coluna da direita), com o texto do PDF. */
export function ComoLerRegistro(): JSX.Element {
  return (
    <ComoLerEstaTela
      itens={[
        { titulo: 'Escolher:', texto: 'o sistema sugere o que estava previsto para hoje. Se for outra atividade, o coordenador escolhe uma das cinco famílias.' },
        { titulo: 'Preencher o mínimo:', texto: 'o plano já traz modalidade e carga horária; falta data, quem conduziu, inscritos e presentes e uma foto.' },
        { titulo: 'Ver o efeito:', texto: 'a confirmação mostra como o registro mudou a prévia do Indicador 3 e abre o feedback com prazo.' },
        { titulo: 'Feedback curto:', texto: 'três frases: o que funcionou, o que ajustar e o encaminhamento.' },
        { titulo: 'Etapas:', texto: 'acompanhamento e avaliação passam de uma pessoa para outra sem novo formulário.' },
      ]}
      porQue="O registro do dia é a única coisa que o coordenador escreve. Por isso a tela começa pelo que já se sabe (o plano) e pede só o que falta. A confirmação mostra o efeito no Semáforo, o que dá sentido ao registro."
    />
  );
}

const LEGENDA = ['Escolher o que registrar', 'Ficha', 'Confirmação com efeito no ciclo', 'Ficha B · Feedback em 3 frases'] as const;

export default function RegistroRapido(): JSX.Element {
  const { dados } = useSemaforoDemo();
  const { perfil } = usePerfil();
  const [busca] = useSearchParams();
  const coordenador = coordenadorDaDemonstracao(dados);
  const familias = familiasDoPerfil(perfil.chave);
  const hoje = dados.data_referencia;

  // N49: `?acao=` abre direto a ficha da ação, se ela é da pessoa (Z5); senão, o passo 1.
  const [atividadeEscolhida, setAtividadeEscolhida] = useState<AtividadeARegistrar | undefined>(() => {
    const id = Number(busca.get('acao'));
    return atividadesARegistrar(dados, coordenador, perfil.chave).find((x) => x.acao.id === id);
  });
  const [tela, setTela] = useState<Tela>(() => {
    const pedida = dados.acoes_plano.find((a) => String(a.id) === busca.get('acao') && a.coordenador === coordenador);
    if (pedida?.familia === 'B') {
      // A formação deste feedback é a mais recente antes dele: a do ano anterior não abre o feedback deste (F-8).
      const formacao = dados.acoes_plano
        .filter((a) => a.municipio === pedida.municipio && a.coordenador === coordenador && feedbackDa(a.acao) === pedida.acao && a.data_planejada <= pedida.data_planejada)
        .sort((a, b) => b.data_planejada.localeCompare(a.data_planejada))[0];
      const feita = formacao && dados.registros.find((r) => r.acao_plano === formacao.id);
      // Um feedback já registrado cai no passo 1, como as outras famílias: não grava um 2º registro da mesma ação.
      if (formacao && feita && !ehFormador(perfil.chave) && !dados.registros.some((r) => r.acao_plano === pedida.id)) {
        return { passo: 'feedback', formacao, feedback: pedida, data: feita.data };
      }
    }
    if (atividadeEscolhida) return { passo: 'ficha', familia: atividadeEscolhida.acao.familia };
    return { passo: 'escolher' };
  });
  // O "Registrar" da 7.1 que não abriu a ficha diz por quê, em vez de levar ao passo 1 sem aviso.
  const [avisoDaPedida, setAvisoDaPedida] = useState<string | null>(() => {
    const pedida = busca.get('acao') === null ? undefined : dados.acoes_plano.find((a) => String(a.id) === busca.get('acao'));
    if (!pedida || tela.passo !== 'escolher') return null;
    const nome = `${nomeNoPlano(pedida)} · ${nomeDoMunicipio(dados.municipios.find((m) => m.id === pedida.municipio)!)}`;
    if (dados.registros.some((r) => r.acao_plano === pedida.id)) return `${nome}: esta atividade já foi registrada.`;
    if (pedida.familia === 'B' && !ehFormador(perfil.chave)) return `${nome}: o feedback abre depois que a formação for registrada.`;
    return `${nome}: esta atividade não é sua para registrar, ou ainda não abriu.`;
  });
  // A ficha E escolhida na lista "Atividade" (o município), quando há mais de um início em andamento.
  const [municipioE, setMunicipioE] = useState<number | undefined>(undefined);

  const previsto = previstoParaHoje(dados, coordenador, perfil.chave, hoje);
  const voltar = (): void => {
    setAtividadeEscolhida(undefined);
    setMunicipioE(undefined);
    setTela({ passo: 'escolher' });
  };
  const numero = tela.passo === 'feito' && tela.familia !== 'B' ? NUMERO.confirmacao : NUMERO[tela.passo];
  const familiaDaFicha =
    tela.passo === 'ficha' || (tela.passo === 'feito' && tela.familia !== 'B') ? tela.familia : tela.passo === 'confirmacao' ? tela.atividade.acao.familia : 'A';
  const legenda = LEGENDA.map((l, i) => (i === 1 ? `Ficha ${familiaDaFicha} · ${familiaDaFicha === 'A' ? 'Formação' : NOME_NO_CARTAO[familiaDaFicha]}` : l));
  // A ficha E abre o início da ação pedida ("Registrar esta" ou `?acao=`); pela família, o escolhido na lista ou o primeiro.
  const iniciosE = iniciosEmAndamento(dados, { coordenador });
  const acaoE = atividadeEscolhida?.acao;
  const acaoDoInicio = (i: (typeof iniciosE)[number]): AcaoPlano => (i.contatoFeito === null ? i.contato : i.articulacao);
  const inicioE =
    iniciosE.find((i) => i.municipio === municipioE) ?? iniciosE.find((i) => i.contato.id === acaoE?.id || i.articulacao.id === acaoE?.id) ?? iniciosE[0];
  const nomeDe = (municipio: number): string => nomeDoMunicipio(dados.municipios.find((m) => m.id === municipio)!);
  // A cada passo, o foco vai para o título do celular (WCAG 2.4.3): o leitor de tela lê onde a pessoa está.
  const celular = useRef<HTMLDivElement>(null);
  const telaAnterior = useRef(tela);
  useEffect(() => {
    if (telaAnterior.current === tela) return;
    telaAnterior.current = tela;
    const titulo = celular.current?.querySelector<HTMLElement>('h3');
    if (!titulo) return;
    // O título não é um controle: recebe o foco para ser lido, sem o contorno de foco.
    titulo.setAttribute('tabindex', '-1');
    titulo.style.outline = 'none';
    titulo.focus();
  }, [tela]);

  let conteudo: ReactNode;
  if (tela.passo === 'escolher') {
    conteudo = (
      <Escolher
        previsto={previsto}
        familias={familias}
        aviso={avisoDaPedida}
        aoEscolher={(familia, atividade) => {
          setAvisoDaPedida(null);
          setAtividadeEscolhida(atividade);
          setTela({ passo: 'ficha', familia });
        }}
      />
    );
  } else if (tela.passo === 'ficha' && tela.familia === 'E') {
    conteudo = (
      <>
        {inicioE ? (
          // T7.2-07: o título segue a forma da ficha A, "[ação] · [município]", com o nome da ficha para o leitor de tela.
          <h3 className="m-0 flex items-start gap-2 text-lg font-bold">
            <SeloFamilia familia="E" enfeite />
            <span>
              <span className="sr-only">Ficha E · Articulação com a SME:</span> {nomeNoPlano(acaoDoInicio(inicioE))} ·{' '}
              <span className="whitespace-nowrap">{nomeDe(inicioE.municipio)}</span>
            </span>
          </h3>
        ) : (
          <h3 className="m-0 flex items-center gap-2 text-lg font-bold">
            <SeloFamilia familia="E" enfeite />
            Ficha E · Articulação com a SME
          </h3>
        )}
        {inicioE ? (
          <>
            {/* Como nas fichas A, C e D: só quem entra pela família escolhe, e só com mais de um município novo. */}
            {acaoE === undefined && iniciosE.length > 1 && (
              <div>
                <label htmlFor="registrar-inicio-e" className={CLASSE_ROTULO}>
                  Atividade
                </label>
                <select
                  id="registrar-inicio-e"
                  className={CAMPO_DA_FICHA}
                  value={inicioE.municipio}
                  aria-describedby="registrar-inicio-e-prazo"
                  onChange={(e) => setMunicipioE(Number(e.target.value))}
                >
                  {iniciosE.map((i) => (
                    <option key={i.municipio} value={i.municipio}>
                      {nomeNoPlano(acaoDoInicio(i))} · {nomeDe(i.municipio)}
                    </option>
                  ))}
                </select>
                <p id="registrar-inicio-e-prazo" className="m-0 mt-1 text-sm" style={{ color: VISUAL_SEMAFORO.apoio }}>
                  Prazo: até {curta(prazoDe(acaoDoInicio(inicioE)))}
                </p>
              </div>
            )}
            <p className="m-0 text-sm">
              <Link to={`${RAIZ}/coordenador/inicio/${inicioE.municipio}`}>ver o caminho de início</Link>
            </p>
            <FichaE
              key={inicioE.municipio}
              inicio={inicioE}
              soContato={false}
              noCelular
              aoRegistrar={(r) =>
                setTela({
                  passo: 'feito',
                  familia: 'E',
                  texto: r.tipo === 'reuniao' ? 'Reunião de articulação registrada. O plano do município foi gerado.' : '1º contato com a SME registrado.',
                  // WCAG 2.4.6: o aviso da ocorrência vai num parágrafo, fora do título (como na confirmação).
                  aviso: r.aviso,
                })
              }
            />
          </>
        ) : (
          <p className="m-0">Nenhum contato ou reunião com a SME a registrar agora.</p>
        )}
        <BotaoSecundario className={LARGO} onClick={voltar}>
          Escolher outra atividade
        </BotaoSecundario>
      </>
    );
  } else if (tela.passo === 'ficha') {
    conteudo = (
      <Ficha
        key={`${tela.familia}-${atividadeEscolhida?.acao.id ?? ''}`}
        familia={tela.familia as 'A' | 'C' | 'D'}
        coordenador={coordenador}
        atividadeInicial={atividadeEscolhida}
        aoRegistrar={setTela}
        aoVoltar={voltar}
      />
    );
  } else if (tela.passo === 'confirmacao') {
    conteudo = <Confirmacao tela={tela} aoFazerFeedback={(formacao, feedback) => setTela({ passo: 'feedback', formacao, feedback, data: tela.data })} />;
  } else if (tela.passo === 'feedback') {
    conteudo = <Feedback tela={tela} aoSalvar={() => setTela({ passo: 'feito', texto: 'Feedback registrado.', familia: 'B' })} />;
  } else {
    conteudo = (
      <>
        <div className="flex flex-col items-center gap-2 pt-2 text-center">
          <span aria-hidden="true" className="inline-flex size-16 items-center justify-center rounded-full text-3xl font-bold text-white" style={{ background: VISUAL_SEMAFORO.principal }}>
            ✓
          </span>
          <h3 className="m-0 text-xl font-bold">{tela.texto}</h3>
        </div>
        {tela.aviso && <p className="m-0 text-sm">{tela.aviso}</p>}
        <BotaoSecundario className={LARGO} onClick={voltar}>
          Registrar outra atividade
        </BotaoSecundario>
        <LinkVoltar />
      </>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="m-0 mr-2 text-lg font-bold">Registrar no dia, pelo celular</h2>
        <SeloNeutro>até 2 minutos</SeloNeutro>
        <SeloNeutro>uma evidência por atividade</SeloNeutro>
        <SeloNeutro>sem textos longos</SeloNeutro>
      </div>
      {/* Um celular por vez; a cada passo, o `key` refaz o conteúdo e o foco vai para o título dele. */}
      <div ref={celular}>
        <Celular faixa={cicloEDia(dados.ciclo_atual, hoje)}>
          <div key={tela.passo} className="flex flex-1 flex-col gap-3">
            {conteudo}
          </div>
        </Celular>
      </div>
      <ol aria-label="Passos do registro" className="m-0 flex list-none flex-wrap justify-center gap-x-6 gap-y-2 p-0">
        {legenda.map((l, i) => (
          <li key={l} className={`flex items-center gap-2 ${i + 1 === numero ? 'font-bold' : ''}`} {...(i + 1 === numero && { 'aria-current': 'step' as const })}>
            <Bolinha numero={i + 1} />
            {l}
          </li>
        ))}
      </ol>
      <p className="m-0 flex gap-3 rounded-[10px] p-4" style={{ background: VISUAL_SEMAFORO.fundo }}>
        <span className="pt-0.5">
          <Bolinha numero={5} />
        </span>
        <span>
          <strong>Cartões C e D avançam por etapa:</strong> ao registrar a visita, o cartão abre a etapa de compilação para o formador; ao registrar a
          aplicação da avaliação, abre a inserção para o professor(a) da rede. Cada pessoa só vê a etapa que é sua.
        </span>
      </p>
    </div>
  );
}
