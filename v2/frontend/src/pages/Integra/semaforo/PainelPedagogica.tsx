/**
 * Tela 6 · Painel da gestora pedagógica (desenho V3, p7) e Relatórios mensais (X-04, sem desenho no PDF), com as peças
 * do desenho (especificação de fidelidade de 02/12/2026, T6-01 a T6-07, N35 a N37 e D11). DADOS SIMULADOS.
 *
 * As observações registradas, as reaberturas de relatório e o rascunho do registro ficam no estado da demonstração do
 * Semáforo (`SemaforoDemoContext`): valem nas duas telas e na Ficha enquanto a pessoa anda pelo Semáforo e voltam ao
 * original ao sair dele. As contas estão em `pedagogica.ts`.
 */
import { useEffect, useId, useRef, useState, type FormEvent, type JSX, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { Grid } from 'antd';
import { Link } from 'react-router';

import ResponsiveTable, { type ColunaResponsiva } from '../../../components/ResponsiveTable';
import type { Coordenador } from '../dados/tipos';
import { CLASSE_CAMPO, CLASSE_ROTULO, formatarDia } from '../ica/componentes/estilos';
import { VISUAL_SEMAFORO, type TomSemaforo } from '../visual';
import { nomeDoMunicipio } from './componentes/corEAlerta';
import { BotaoPrincipal, BotaoSecundario, CartaoZona, ComoLerEstaTela, PilulaCor, Selo, SeloNeutro, SeloPrazo } from './componentes/PecasDoDesenho';
import { AvisoQuemVe } from './componentes/PecasDoRegistro';
import { periodoDoCiclo, type MunicipioSemaforo } from './dados';
import { RAIZ, usePerfil } from './navegacao';
import {
  mesDoResumo,
  mesesDosRelatorios,
  municipiosDoCoordenador,
  nomeDoMes,
  observacoesAFazer,
  municipiosEnviados,
  relatoriosAtrasados,
  respostaAosVermelhos,
  ROTEIRO,
  semestreDe,
  situacaoDoRelatorio,
  TAREFAS_DA_PEDAGOGICA,
  type CampoObrigatorio,
  type NovaObservacao,
  type ObservacaoAFazer,
  type QuemConduziu,
  type SituacaoRelatorio,
} from './pedagogica';
import { prazoDoRelatorio, estadoDaTarefa, ROTULO_COR } from './regras';
import { useSemaforoDemo } from './SemaforoDemoContext';
import { useEstadoDaFicha } from './voltarDaFicha';

const { tons, apoio } = VISUAL_SEMAFORO;

// ---------------------------------------------------------------- peças da tela

const diaMes = (data: string): string => formatarDia(data).slice(0, 5);

/**
 * O município como selo da cor, com link para a Ficha (N36). L1: a cor também vai no nome do link ("Horizonte-CE,
 * vermelho") e na dica, para quem não distingue as cores.
 */
function SeloDoMunicipio({ municipio, cor }: { municipio: MunicipioSemaforo; cor: ObservacaoAFazer['cor'] }): JSX.Element {
  const estadoDaFicha = useEstadoDaFicha();
  return (
    <Link to={`${RAIZ}/municipio/${municipio.id}`} state={estadoDaFicha} className="rounded-full no-underline hover:underline">
      <span title={ROTULO_COR[cor]}>
        <PilulaCor cor={cor}>
          {nomeDoMunicipio(municipio)}
          <span className="sr-only">, {ROTULO_COR[cor].toLowerCase()}</span>
        </PilulaCor>
      </span>
    </Link>
  );
}

/** T6-02: o número numa pílula colorida e o rótulo cinza. */
function Numero({ numero, tom, rotulo }: { numero: string; tom: TomSemaforo; rotulo: string }): JSX.Element {
  return (
    // O rótulo desce para baixo do número quando a palavra mais longa não cabe ao lado dele (de 992 a 1004 px, com o
    // menu lateral, "observações" partia), em vez de partir a palavra.
    <li className="flex flex-col gap-2 rounded-[10px] border border-solid bg-white p-3 sm:flex-row sm:flex-wrap sm:items-center" style={{ borderColor: VISUAL_SEMAFORO.borda }}>
      <span className="self-start whitespace-nowrap rounded-full px-3 py-1 text-xl font-bold tabular-nums sm:self-auto" style={{ background: tons[tom].fundo, color: tons[tom].texto }}>
        {numero}
      </span>
      {/* WCAG 1.4.12: com o espaçamento de texto aumentado, o rótulo quebra dentro do cartão. */}
      <span className="min-w-min flex-1 break-words text-sm" style={{ color: apoio }}>
        {rotulo}
      </span>
    </li>
  );
}

const SELO_DO_RELATORIO: Record<Exclude<SituacaoRelatorio, 'no_prazo'>, { texto: string; tom: TomSemaforo }> = {
  enviado: { texto: 'enviado', tom: 'verde' },
  reaberto: { texto: 'reaberto', tom: 'amarelo' },
  atrasado: { texto: 'atrasado', tom: 'vermelho' },
  vence_hoje: { texto: 'vence hoje', tom: 'amarelo' },
};

/**
 * Uma linha da lista de relatórios: o coordenador, o selo e, para a gestora pedagógica, o "Reabrir" com o motivo. Só no
 * ciclo em andamento: o ciclo publicado fica como o Comitê o viu (V2 p15; `SemaforoDemoContext`). Com `comMes`, o mês
 * vai embaixo do nome ("relatório de outubro"), para o atrasado de outro mês na lista de novembro.
 */
function LinhaDoRelatorio({ coordenador, mes, comMes = false }: { coordenador: Coordenador; mes: string; comMes?: boolean }): JSX.Element {
  const { dados, reaberturas, reabrirRelatorio } = useSemaforoDemo();
  const { perfil } = usePerfil();
  const situacao = situacaoDoRelatorio(dados, coordenador.id, mes, reaberturas);
  // PR B1 (relatório por município): o que falta chegar, para quem cobra o coordenador saber quantos já vieram.
  const municipios = municipiosEnviados(dados, coordenador.id, mes);
  const comMunicipios = (situacao === 'no_prazo' || situacao === 'vence_hoje' || situacao === 'atrasado') && municipios.esperados > 1;
  const doCicloEmAndamento = mes >= periodoDoCiclo(dados.ciclo_atual).inicio.slice(0, 7);
  const reabertura = reaberturas.filter((r) => r.coordenador === coordenador.id && r.mes === mes).at(-1);
  const [aberto, setAberto] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const id = useId();
  // O foco vai para o motivo ao abrir, de volta ao "Reabrir" ao cancelar e para o registro da auditoria ao reabrir.
  const [focar, setFocar] = useState<'motivo' | 'botao' | 'auditoria' | null>(null);

  useEffect(() => {
    if (focar) document.getElementById(`${id}-${focar}`)?.focus();
  }, [focar, id]);

  const confirmar = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    const deu = reabrirRelatorio(coordenador.id, mes, String(new FormData(e.currentTarget).get('motivo') ?? ''));
    // WCAG 3.3.1 e 4.1.2: o campo já é inválido quando recebe o foco (o leitor de tela lê nessa hora).
    flushSync(() => setErro(deu));
    if (deu) {
      document.getElementById(`${id}-motivo`)?.focus();
      return;
    }
    setAberto(false);
    setFocar('auditoria');
  };

  const selo =
    situacao === 'no_prazo' ? (
      <SeloNeutro>vence {diaMes(prazoDoRelatorio(mes))}</SeloNeutro>
    ) : (
      <Selo tom={SELO_DO_RELATORIO[situacao].tom}>{SELO_DO_RELATORIO[situacao].texto}</Selo>
    );

  return (
    // Lista compacta, sem fio entre as linhas, como na p7 Z4: nome e selo na mesma linha, o selo encostado à direita, e
    // a linha do nome com a mesma altura em todas. O que é da linha (o mês, o "Reabrir", a auditoria) vai embaixo do
    // nome, mais perto dele que da linha seguinte.
    <li className="py-1">
      <div className="flex min-h-8 flex-wrap items-center gap-x-3">
        <span className="min-w-0 flex-1">{coordenador.nome}</span>
        <span className="ml-auto whitespace-nowrap">{selo}</span>
      </div>
      {comMes && (
        <p className="m-0 text-sm" style={{ color: apoio }}>
          relatório de {nomeDoMes(mes)}
        </p>
      )}
      {comMunicipios && (
        <p className="m-0 text-sm" style={{ color: apoio }}>
          {municipios.enviados} de {municipios.esperados} municípios enviados
        </p>
      )}
      {/* Só ela reabre (V2 p4: relatório mensal, "E (reabre)"). Embaixo do nome, para não apertar o nome e o selo. */}
      {perfil.chave === 'pedagogica' && situacao === 'enviado' && doCicloEmAndamento && (
        // Ação de texto, como os links do desenho; 24 px de altura, o alvo mínimo do WCAG 2.5.8 (AA): com 40 px, o
        // "Reabrir" ficava no meio de dois nomes, sem dizer de qual é.
        <button
          type="button"
          id={`${id}-botao`}
          // Com o mês: na lista de todos os meses, cada "Reabrir" tem um nome (WCAG 2.4.6).
          aria-label={`Reabrir o relatório de ${coordenador.nome} de ${nomeDoMes(mes, true)}`}
          aria-expanded={aberto}
          // Só aponta para o formulário quando ele existe.
          aria-controls={aberto ? `${id}-form` : undefined}
          // O contorno de foco dos outros controles da tela (o do CLASSE_CAMPO), e não o anel padrão do navegador.
          className="sem-link inline-flex min-h-6 cursor-pointer items-center border-0 bg-transparent p-0 font-[inherit] text-sm underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-dark"
          onClick={() => {
            setAberto(!aberto);
            setErro(null);
            setFocar(aberto ? null : 'motivo');
          }}
        >
          Reabrir
        </button>
      )}
      {reabertura && (
        <p id={`${id}-auditoria`} tabIndex={-1} className="m-0 text-sm" style={{ color: apoio }}>
          Reaberto em {formatarDia(reabertura.em)} pela gestora pedagógica: {reabertura.motivo}
          {reabertura.reenviado_em && `. Reenviado em ${formatarDia(reabertura.reenviado_em)}.`}
        </p>
      )}
      {aberto && (
        <form id={`${id}-form`} noValidate onSubmit={confirmar} className="mt-2">
          <label htmlFor={`${id}-motivo`} className={CLASSE_ROTULO}>
            Motivo da reabertura (obrigatório)
          </label>
          <textarea
            id={`${id}-motivo`}
            name="motivo"
            rows={2}
            className={CLASSE_CAMPO}
            aria-required="true"
            aria-invalid={erro ? true : undefined}
            aria-describedby={erro ? `${id}-erro` : undefined}
          />
          {erro && (
            <p id={`${id}-erro`} className="m-0 mt-1 text-sm" style={{ color: tons.vermelho.texto }}>
              {erro}
            </p>
          )}
          <div className="mt-2 flex flex-wrap gap-2">
            <BotaoPrincipal htmlType="submit">Reabrir relatório</BotaoPrincipal>
            <BotaoSecundario
              onClick={() => {
                setAberto(false);
                setErro(null);
                setFocar('botao');
              }}
            >
              Cancelar
            </BotaoSecundario>
          </div>
        </form>
      )}
    </li>
  );
}

interface RelatoriosDoMesProps {
  mes: string;
  titulo: string;
  /** Z4 da Tela 6: o número, o prazo, a nota, os atrasados dos outros meses e o link para todos os meses. */
  daTela6?: boolean;
}

/** T6-06: os relatórios do mês, um por coordenador. */
function RelatoriosDoMes({ mes, titulo, daTela6 = false }: RelatoriosDoMesProps): JSX.Element {
  const { dados, coordenadoresDaPedagogica: coordenadores, reaberturas } = useSemaforoDemo();
  // T6-06: o atrasado de outro mês do semestre também aparece, para a lista fechar com o número da Z1.
  const outrosAtrasados = daTela6 ? relatoriosAtrasados(dados, coordenadores, reaberturas).filter((a) => a.mes !== mes) : [];
  return (
    <CartaoZona titulo={titulo} {...(daTela6 && { numero: 4 })}>
      {daTela6 && (
        <p className="m-0 mb-1 text-sm" style={{ color: apoio }}>
          Prazo: 5º dia útil do mês seguinte
        </p>
      )}
      <ul className="m-0 list-none p-0">
        {coordenadores.map((c) => (
          <LinhaDoRelatorio key={c.id} coordenador={c} mes={mes} />
        ))}
        {outrosAtrasados.map((a) => (
          <LinhaDoRelatorio key={`${a.coordenador.id}-${a.mes}`} coordenador={a.coordenador} mes={a.mes} comMes />
        ))}
      </ul>
      {daTela6 && (
        <>
          <p className="m-0 mt-2 text-sm" style={{ color: apoio }}>
            Só a gestora pedagógica pode reabrir um relatório enviado (fica na auditoria).
          </p>
          <p className="m-0 mt-2 text-sm">
            <Link to={`${RAIZ}/pedagogica/relatorios`}>Ver todos os meses</Link>
          </p>
        </>
      )}
    </CartaoZona>
  );
}

// ---------------------------------------------------------------- Z3: registro da observação

interface RegistroProps {
  linha: ObservacaoAFazer;
  aoConcluir: (texto: string) => void;
}

function RegistroDaObservacao({ linha, aoConcluir }: RegistroProps): JSX.Element {
  const { dados, registrarObservacao, rascunhos } = useSemaforoDemo();
  const [erros, setErros] = useState<Partial<Record<CampoObrigatorio, string>>>({});
  const id = useId();
  // V2 10.7, rascunho automático: o que ela já escreveu para este coordenador (ao trocar de linha ou ir à Ficha).
  const [rascunho] = useState(() => rascunhos.get(linha.coordenador.id) ?? {});
  // N35: o par coordenador · município. Com mais de um município em alerta, ela escolhe; abre no pior (ou no do
  // rascunho). Se o escolhido sair do alerta, volta ao pior.
  const [municipioId, setMunicipioId] = useState(rascunho.municipio ?? linha.municipios[0]!.municipio.id);
  const municipio = (linha.municipios.find((x) => x.municipio.id === municipioId) ?? linha.municipios[0]!).municipio;
  const variosMunicipios = linha.municipios.length > 1;
  const nome = `${linha.coordenador.nome} · ${nomeDoMunicipio(municipio)}`;

  const lerCampos = (form: HTMLFormElement): NovaObservacao => {
    const campos = new FormData(form);
    const texto = (k: string): string => String(campos.get(k) ?? '');
    return {
      coordenador: linha.coordenador.id,
      municipio: Number(campos.get('municipio') ?? municipio.id),
      data: texto('data'),
      formacao: texto('formacao'),
      quem_conduziu: texto('quem_conduziu') as QuemConduziu,
      roteiro: campos.getAll('roteiro').map(String),
      pontos_fortes: texto('pontos_fortes'),
      aspectos_a_melhorar: texto('aspectos_a_melhorar'),
      devolutiva: texto('devolutiva'),
      enviar_pdi: campos.get('enviar_pdi') !== null,
    };
  };

  const concluir = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    const form = e.currentTarget;
    const nova = lerCampos(form);
    const novos = registrarObservacao(nova, linha.desde);
    // WCAG 3.3.1 e 4.1.2: o campo já é inválido e descrito quando recebe o foco (o leitor de tela lê nessa hora).
    flushSync(() => setErros(novos));
    const primeiro = (['data', 'formacao', 'devolutiva'] as const).find((k) => novos[k]);
    if (primeiro) {
      (form.elements.namedItem(primeiro) as HTMLElement | null)?.focus();
      return;
    }
    aoConcluir(
      `Observação concluída: ${nome}.${
        nova.enviar_pdi ? ' Ela seria enviada como insumo para o PDI na Plataforma DFF; nada é enviado na demonstração.' : ''
      }`,
    );
  };

  /** Liga o campo ao erro dele (WCAG 3.3.1). */
  const marcar = (campo: CampoObrigatorio) =>
    erros[campo] ? { 'aria-invalid': true as const, 'aria-describedby': `${id}-${campo}-erro` } : {};
  const erro = (campo: CampoObrigatorio): JSX.Element | null =>
    erros[campo] ? (
      <p id={`${id}-${campo}-erro`} className="m-0 mt-1 text-sm" style={{ color: tons.vermelho.texto }}>
        {erros[campo]}
      </p>
    ) : null;

  return (
    <CartaoZona
      numero={3}
      destaque="verde"
      titulo={
        <span>
          {/* O município não quebra no hífen ("Horizonte-" / "CE") a 360 e a 600 px. */}
          Registro da observação · {linha.coordenador.nome} ·{' '}
          <span className="whitespace-nowrap">{nomeDoMunicipio(municipio)}</span>
        </span>
      }
    >
      <form noValidate onSubmit={concluir} onChange={(e) => rascunhos.set(linha.coordenador.id, lerCampos(e.currentTarget))}>
        {/* WCAG 3.3.2: o obrigatório dito antes de enviar (o desenho não marca). */}
        <p className="m-0 mb-3 text-sm" style={{ color: apoio }}>
          Data, formação observada e devolutiva são obrigatórias.
        </p>
        {variosMunicipios && (
          // Largura do nome com a cor ("Horizonte-CE · vermelho"), sem cortar entre 576 e 670 px.
          <div className="mb-3 sm:max-w-sm">
            <label htmlFor={`${id}-municipio`} className={CLASSE_ROTULO}>
              Município
            </label>
            <select
              id={`${id}-municipio`}
              name="municipio"
              className={`${CLASSE_CAMPO} min-h-10`}
              value={municipio.id}
              onChange={(e) => setMunicipioId(Number(e.target.value))}
            >
              {linha.municipios.map(({ municipio: m, cor }) => (
                <option key={m.id} value={m.id}>
                  {`${nomeDoMunicipio(m)} · ${ROTULO_COR[cor].toLowerCase()}`}
                </option>
              ))}
            </select>
          </div>
        )}
        <div className="grid gap-3 sm:grid-cols-3">
          <div>
            <label htmlFor={`${id}-data`} className={CLASSE_ROTULO}>
              Data
            </label>
            <input
              id={`${id}-data`}
              name="data"
              type="date"
              className={`${CLASSE_CAMPO} min-h-10`}
              defaultValue={rascunho.data ?? dados.data_referencia}
              max={dados.data_referencia}
              // No alerta, só a observação do ciclo tira a linha da lista; na amostra, a do semestre.
              min={linha.desde}
              aria-required="true"
              {...marcar('data')}
            />
            {erro('data')}
          </div>
          <div>
            <label htmlFor={`${id}-formacao`} className={CLASSE_ROTULO}>
              Formação observada
            </label>
            <input
              id={`${id}-formacao`}
              name="formacao"
              className={`${CLASSE_CAMPO} min-h-10`}
              placeholder="[tema da formação]"
              defaultValue={rascunho.formacao}
              aria-required="true"
              {...marcar('formacao')}
            />
            {erro('formacao')}
          </div>
          <div>
            <label htmlFor={`${id}-quem`} className={CLASSE_ROTULO}>
              Quem conduziu
            </label>
            <select id={`${id}-quem`} name="quem_conduziu" className={`${CLASSE_CAMPO} min-h-10`} defaultValue={rascunho.quem_conduziu ?? 'coordenador'}>
              <option value="coordenador">Coordenador</option>
              <option value="formador">Formador</option>
            </select>
          </div>
        </div>
        {/* D11: o roteiro como lista de verificação, antes dos pontos fortes. */}
        <fieldset className="m-0 mt-3 border-0 p-0">
          <legend className={`${CLASSE_ROTULO} flex items-center gap-2 p-0`}>
            {/* Item que espera validação da gestão: o selo âmbar da p12 ("Como ler" 3). */}
            {/* O leitor de tela ouve "Roteiro (sugestão, à espera de validação)", e não "Roteiro sugestão". */}
            Roteiro <span className="sr-only">(</span>
            <Selo tom="amarelo">sugestão</Selo>
            <span className="sr-only">, à espera de validação)</span>
          </legend>
          <div className="grid sm:grid-cols-2">
            {ROTEIRO.map((item) => (
              <label key={item} className="flex min-h-10 cursor-pointer items-center gap-2 text-sm">
                <input type="checkbox" name="roteiro" value={item} defaultChecked={rascunho.roteiro?.includes(item)} className="size-4 shrink-0" />
                {item}
              </label>
            ))}
          </div>
        </fieldset>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor={`${id}-fortes`} className={CLASSE_ROTULO}>
              Pontos fortes
            </label>
            <textarea id={`${id}-fortes`} name="pontos_fortes" rows={3} className={CLASSE_CAMPO} defaultValue={rascunho.pontos_fortes} />
          </div>
          <div>
            <label htmlFor={`${id}-melhorar`} className={CLASSE_ROTULO}>
              Aspectos a melhorar
            </label>
            <textarea id={`${id}-melhorar`} name="aspectos_a_melhorar" rows={3} className={CLASSE_CAMPO} defaultValue={rascunho.aspectos_a_melhorar} />
          </div>
        </div>
        <div className="mt-3">
          <label htmlFor={`${id}-devolutiva`} className={CLASSE_ROTULO}>
            Devolutiva ao coordenador
          </label>
          <textarea
            id={`${id}-devolutiva`}
            name="devolutiva"
            rows={3}
            className={CLASSE_CAMPO}
            defaultValue={rascunho.devolutiva}
            aria-required="true"
            {...marcar('devolutiva')}
          />
          {erro('devolutiva')}
        </div>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
          <label className="flex min-h-10 cursor-pointer items-center gap-2 text-sm">
            <input type="checkbox" name="enviar_pdi" defaultChecked={rascunho.enviar_pdi ?? true} className="size-4 shrink-0" />
            Enviar como insumo para o PDI na Plataforma DFF
          </label>
          <BotaoPrincipal htmlType="submit">Concluir observação</BotaoPrincipal>
        </div>
      </form>
    </CartaoZona>
  );
}

// ---------------------------------------------------------------- as telas

/** G8: o "Como ler esta tela" e o "Por que assim" da p7, com o texto do desenho. */
export function ComoLerDaPedagogica(): JSX.Element {
  return (
    <ComoLerEstaTela
      itens={[
        {
          titulo: 'Meu semestre em números:',
          texto: 'observações feitas, relatórios atrasados e municípios em amarelo ou vermelho nos seus projetos.',
        },
        {
          titulo: 'Quem observar:',
          texto: 'a lista de coordenadores, com o motivo da observação. Municípios em amarelo ou vermelho vêm primeiro.',
        },
        {
          titulo: 'Registrar a observação:',
          texto: 'roteiro, pontos fortes, aspectos a melhorar e devolutiva. Ao concluir, vai para o PDI na Plataforma DFF.',
        },
        { titulo: 'Relatórios mensais:', texto: 'quem enviou e quem está atrasado. Só ela reabre um relatório enviado.' },
        {
          titulo: 'Resposta aos vermelhos:',
          texto: 'as tarefas em que ela atua com a gestora de referência: reunião, plano de ação e visita técnica.',
        },
      ]}
      porQue="Esta gestora une duas funções: acompanhar a qualidade das formações e apoiar os municípios em risco. A tela começa pelo que só ela faz (observar e devolver ao coordenador) e deixa à direita o que ela divide com outras pessoas."
    />
  );
}

/**
 * Tela 6 (p7): Z1 em cima; Z2 e Z3 à esquerda; Z4 e Z5 à direita. Abaixo de 1200 px, a esquerda e depois a direita,
 * com a Z4 e a Z5 lado a lado a partir de 992 px: com o menu lateral do sistema, a coluna da esquerda a 1024 px deixava
 * o "Por que observar" com 61 px e partia as palavras (a mesma exceção mínima da A6 do Comitê).
 */
export default function PainelPedagogica(): JSX.Element {
  const { dados, situacoes, coordenadoresDaPedagogica: coordenadores, observacoes, reaberturas } = useSemaforoDemo();
  const estadoDaFicha = useEstadoDaFicha();
  // Abaixo de 768 px, a Z2 vira um cartão por linha (especificação 4.2: 768 px tabela, 360 px cartões); de 576 a 767 px,
  // a tabela partia "Coordenad|or" e "Montenegr|o". Antes de medir, a tabela. Com a fonte do navegador maior que a
  // padrão ("Grande" ou "Muito grande"), as colunas crescem em rem e não cabem: também cartões (WCAG 1.4.4).
  const [fonteGrande] = useState(() => parseFloat(getComputedStyle(document.documentElement).fontSize) > 16);
  const emCartoes = Grid.useBreakpoint().md === false || fonteGrande;
  const hoje = dados.data_referencia;
  const semestre = semestreDe(hoje);
  const aFazer = observacoesAFazer(dados, situacoes, coordenadores, observacoes);
  const [escolhido, setEscolhido] = useState<number | null>(null);
  const atual = aFazer.find((l) => l.coordenador.id === escolhido) ?? aFazer[0];
  const [aviso, setAviso] = useState('');
  const refAviso = useRef<HTMLParagraphElement>(null);
  const [pedidoDeFoco, setPedidoDeFoco] = useState<{ alvo: 'registro' | 'aviso'; vez: number } | null>(null);

  useEffect(() => {
    // O primeiro campo da Z3: o município, quando a linha tem mais de um; senão, a data.
    if (pedidoDeFoco?.alvo === 'registro') document.querySelector<HTMLElement>('#pedagogica-registro :is(select, input)')?.focus();
    if (pedidoDeFoco?.alvo === 'aviso') refAviso.current?.focus();
  }, [pedidoDeFoco]);

  const municipios = [...new Map(coordenadores.flatMap((c) => municipiosDoCoordenador(dados, c.id)).map((m) => [m.id, m])).values()];
  const corDe = (m: MunicipioSemaforo) => situacoes.find((s) => s.municipio === m.id)?.cor_vigente;
  const vermelhos = municipios.filter((m) => corDe(m) === 'vermelho').length;
  // Os amarelos que ainda pedem observação: os das linhas a fazer da Z2 (cai com o "Concluir").
  const amarelos = new Set(aFazer.flatMap((l) => l.municipios).filter((x) => x.cor === 'amarelo').map((x) => x.municipio.id)).size;
  // N37: a mesma regra da lista da Z2 (feitas + a fazer = todos), e cada "Concluir" sobe o número. Quem não tem
  // município não tem formação a observar: fica fora da conta.
  const observaveis = coordenadores.filter((c) => municipiosDoCoordenador(dados, c.id).length > 0).length;
  const feitas = observaveis - aFazer.length;
  const atrasados = relatoriosAtrasados(dados, coordenadores, reaberturas).length;
  const tarefas = respostaAosVermelhos(dados, municipios);
  const plural = (n: number, um: string, varios: string): string => (n === 1 ? um : varios);

  // As células da Z2, as mesmas na tabela e nos cartões do celular.
  const municipioDaLinha = (l: ObservacaoAFazer): JSX.Element => (
    // Uma pílula por linha, como no desenho: o pior município; os outros, na lista "Município" da Z3.
    <SeloDoMunicipio municipio={l.municipios[0]!.municipio} cor={l.municipios[0]!.cor} />
  );
  // "amarelo/vermelho" quebra depois da barra, e não no meio da palavra.
  const motivoDaLinha = (l: ObservacaoAFazer): ReactNode => {
    const [antes, depois] = l.motivo.split('/');
    return depois === undefined ? antes : (
      <>
        {antes}/<wbr />
        {depois}
      </>
    );
  };
  // A linha prioritária (vermelho) leva o prazo em âmbar; as outras, em verde (p7 Z2). O prazo que passou (a tarefa
  // antiga) diz "vencida", e o do dia, "vence hoje".
  const prazoDaLinha = (l: ObservacaoAFazer): JSX.Element => (
    <span className="whitespace-nowrap">
      {l.prazo < hoje ? (
        <SeloPrazo situacao="vencida" />
      ) : l.prazo === hoje ? (
        <SeloPrazo situacao="vence_hoje" />
      ) : (
        <Selo tom={l.cor === 'vermelho' ? 'amarelo' : 'verde'}>até {diaMes(l.prazo)}</Selo>
      )}
    </span>
  );
  const observar = (l: ObservacaoAFazer): JSX.Element => {
    const aberta = l.coordenador.id === atual?.coordenador.id;
    const Botao = aberta ? BotaoPrincipal : BotaoSecundario;
    return (
      <Botao
        aria-label={`Observar ${l.coordenador.nome}`}
        aria-controls="pedagogica-registro"
        // WCAG 1.3.1: a linha aberta na Z3 também para o leitor de tela, não só pelo botão cheio.
        aria-current={aberta ? 'true' : undefined}
        onClick={() => {
          // O aviso da observação anterior não fica velho.
          setAviso('');
          setEscolhido(l.coordenador.id);
          setPedidoDeFoco((p) => ({ alvo: 'registro', vez: (p?.vez ?? 0) + 1 }));
        }}
      >
        Observar
      </Botao>
    );
  };

  const colunas: ColunaResponsiva<ObservacaoAFazer>[] = [
    // Largura só nas colunas estreitas; o nome e o motivo dividem o resto, sem partir palavra.
    {
      title: 'Coordenador',
      key: 'coordenador',
      // Sem largura, o nome e o motivo dividem o que sobra, e o nome fica numa linha. Só de 1280 a 1314 px, com o menu
      // lateral e a Z4 à direita, não há espaço para os dois: o nome fica com 104 px e quebra, e o motivo, com 140 ou mais.
      className: 'break-words min-[1280px]:max-[1314px]:w-[104px]',
      render: (_v, l) => <strong>{l.coordenador.nome}</strong>,
    },
    // A tabela só aparece de 768 px para cima, com todas as colunas: sem "Expandir linha".
    // Em rem, para a coluna crescer com a fonte do navegador (com "Muito grande", o selo do prazo passava da coluna).
    // 9.25rem: a pílula "● Horizonte-CE" tem 126 px com a fonte do Linux da CI; com 8.75rem (124 px por dentro), ela
    // quebrava no hífen ("Horizonte-" / "CE").
    { title: 'Municípios', key: 'municipios', width: '9.25rem', render: (_v, l) => municipioDaLinha(l) },
    { title: 'Por que observar', key: 'motivo', render: (_v, l) => motivoDaLinha(l) },
    { title: 'Prazo', key: 'prazo', width: '5.75rem', render: (_v, l) => prazoDaLinha(l) },
    { title: <span className="sr-only">Ação</span>, key: 'acao', width: '7rem', render: (_v, l) => observar(l) },
  ];

  return (
    <div className="space-y-4">
      <AvisoQuemVe tela="pedagogica" />
      <CartaoZona numero={1} titulo={`Meus projetos e coordenadores · ${semestre.texto}`}>
        {/* Os 4 cartões com a mesma largura, como no desenho: 2 × 2 até 991 px, 4 em linha a partir de 992. */}
        <ul className="m-0 grid list-none grid-cols-2 gap-3 p-0 lg:grid-cols-4">
          <Numero
            numero={`${feitas} de ${observaveis}`}
            tom={feitas >= observaveis ? 'verde' : 'amarelo'}
            rotulo="observações feitas no semestre"
          />
          <Numero
            numero={String(atrasados)}
            tom={atrasados > 0 ? 'vermelho' : 'verde'}
            rotulo={plural(atrasados, 'relatório mensal atrasado', 'relatórios mensais atrasados')}
          />
          <Numero
            numero={String(vermelhos)}
            tom={vermelhos > 0 ? 'vermelho' : 'verde'}
            rotulo={plural(vermelhos, 'município em vermelho nos meus projetos', 'municípios em vermelho nos meus projetos')}
          />
          <Numero
            numero={String(amarelos)}
            tom={amarelos > 0 ? 'amarelo' : 'verde'}
            rotulo={plural(amarelos, 'município em amarelo pede observação', 'municípios em amarelo pedem observação')}
          />
        </ul>
      </CartaoZona>

      {/* 7:3, a proporção do desenho (p7). */}
      <div className="grid gap-4 xl:grid-cols-[minmax(0,7fr)_minmax(0,3fr)] xl:items-start">
        <div className="min-w-0 space-y-4">
          <CartaoZona
            numero={2}
            titulo="Observações de formação a fazer"
            ajuda="1 por coordenador por semestre; prioridade para amarelo e vermelho"
          >
            {emCartoes ? (
              aFazer.length === 0 ? (
                <p className="m-0">Nenhuma observação a fazer: todos os coordenadores foram observados no semestre.</p>
              ) : (
                <ul className="m-0 list-none space-y-3 p-0">
                  {aFazer.map((l) => (
                    <li key={l.coordenador.id} className="rounded-[10px] border border-solid p-3" style={{ borderColor: VISUAL_SEMAFORO.borda }}>
                      <strong>{l.coordenador.nome}</strong>
                      <dl className="m-0 mt-2 space-y-1 text-sm">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          <dt className="font-semibold">Municípios:</dt>{' '}
                          <dd className="m-0">{municipioDaLinha(l)}</dd>
                        </div>
                        <div>
                          <dt className="inline font-semibold">Por que observar:</dt>{' '}
                          <dd className="m-0 inline">{motivoDaLinha(l)}</dd>
                        </div>
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          <dt className="font-semibold">Prazo:</dt>{' '}
                          <dd className="m-0">{prazoDaLinha(l)}</dd>
                        </div>
                      </dl>
                      <div className="mt-3">{observar(l)}</div>
                    </li>
                  ))}
                </ul>
              )
            ) : (
              <ResponsiveTable<ObservacaoAFazer>
                caption={<span className="sr-only">Observações de formação a fazer no {semestre.texto}</span>}
                rowKey={(l) => l.coordenador.id}
                columns={colunas}
                dataSource={aFazer}
                pagination={false}
                locale={{ emptyText: 'Nenhuma observação a fazer: todos os coordenadores foram observados no semestre.' }}
                nomeDaLinha={(l) => l.coordenador.nome}
              />
            )}
          </CartaoZona>
          {/* O foco vai para o aviso, que é lido nessa hora; sem região viva, ele não é lido duas vezes. */}
          {aviso && (
            <p ref={refAviso} tabIndex={-1} className="m-0 rounded-[10px] border border-solid p-3" style={{ background: VISUAL_SEMAFORO.caixa, borderColor: VISUAL_SEMAFORO.caixaBorda }}>
              {aviso}
            </p>
          )}
          <div id="pedagogica-registro">
            {atual ? (
              <RegistroDaObservacao
                key={atual.coordenador.id}
                linha={atual}
                aoConcluir={(texto) => {
                  setAviso(texto);
                  setEscolhido(null);
                  setPedidoDeFoco((p) => ({ alvo: 'aviso', vez: (p?.vez ?? 0) + 1 }));
                }}
              />
            ) : (
              <CartaoZona numero={3} titulo="Registro da observação">
                <p className="m-0">Nenhuma observação a fazer neste semestre.</p>
              </CartaoZona>
            )}
          </div>
        </div>

        <div className="grid min-w-0 gap-4 lg:grid-cols-2 lg:items-start xl:grid-cols-1">
          <RelatoriosDoMes mes={mesDoResumo(hoje)} titulo={`Relatórios mensais · ${nomeDoMes(mesDoResumo(hoje))}`} daTela6 />
          <CartaoZona numero={5} destaque="rosa" titulo="Resposta aos vermelhos">
            {tarefas.length === 0 ? (
              <p className="m-0">Nenhuma tarefa do vermelho em aberto nos seus municípios.</p>
            ) : (
              <ul className="m-0 list-none space-y-2 p-0">
                {tarefas.map((t) => {
                  const m = municipios.find((x) => x.id === t.municipio)!;
                  const estado = estadoDaTarefa(t, hoje);
                  return (
                    <li key={t.id} className="flex items-center justify-between gap-3">
                      <span className="min-w-0">
                        <Link to={`${RAIZ}/municipio/${m.id}`} state={estadoDaFicha}>
                          {nomeDoMunicipio(m)}
                        </Link>{' '}
                        · {TAREFAS_DA_PEDAGOGICA[t.chave]}
                      </span>
                      <span className="shrink-0 whitespace-nowrap">
                        {estado === 'vence_hoje' || estado === 'vencida' ? (
                          <SeloPrazo situacao={estado} />
                        ) : t.chave === 'visita_tecnica' ? (
                          <Selo tom="amarelo">no semestre</Selo>
                        ) : (
                          <SeloPrazo situacao="no_prazo">
                            <span className="sr-only">prazo </span>
                            {diaMes(t.prazo_em)}
                          </SeloPrazo>
                        )}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
            {/* Crítica T6-07: o "Registrar" de cada linha fica na tela Tarefas (PR H); o link leva a ela (WCAG 2.4.4). */}
            <p className="m-0 mt-3 text-sm">
              <Link to={`${RAIZ}/tarefas`}>Tarefas</Link>
            </p>
          </CartaoZona>
        </div>
      </div>
    </div>
  );
}

/**
 * X-04 (`pedagogica/relatorios`, sem desenho; o aviso fica em Para validar, como nas outras telas sem desenho): a Z4 da
 * Tela 6 com todos os meses, do mais novo ao mais antigo.
 */
export function RelatoriosMensaisDaPedagogica(): JSX.Element {
  const { dados, coordenadoresDaPedagogica } = useSemaforoDemo();
  const comMaiuscula = (texto: string): string => texto.charAt(0).toUpperCase() + texto.slice(1);
  return (
    <>
      <p className="m-0 mb-4">
        Prazo: 5º dia útil do mês seguinte. Só a gestora pedagógica pode reabrir um relatório enviado, e só do ciclo em
        andamento (fica na auditoria). Janeiro não aparece: nas férias não há formação nem relatório.
      </p>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {mesesDosRelatorios(dados, coordenadoresDaPedagogica).map((mes) => (
          // "Relatórios mensais" já está no h1: o cartão leva só o mês.
          <RelatoriosDoMes key={mes} mes={mes} titulo={comMaiuscula(nomeDoMes(mes, true))} />
        ))}
      </div>
    </>
  );
}
