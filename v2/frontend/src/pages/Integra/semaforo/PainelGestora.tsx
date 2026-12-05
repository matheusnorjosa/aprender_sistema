/**
 * Tela 3 · Painel da gestora de referência, no desenho V3 (v3_p04; especificação de fidelidade de 02/12/2026, T3-01 a
 * T3-09, N15 a N24, D6 e D8), com DADOS SIMULADOS.
 *
 * Z1, o resumo da semana; Z2, a carteira por cor; Z3, as tarefas da mais urgente para a menos (`TabelaDeTarefas`); Z4,
 * as pendências com relógio; Z5, as ações rápidas, com a devolutiva trimestral como 5ª (D8). O que o motor ainda não tem
 * (o relógio da ocorrência, o dia da pesquisa, a reunião de escuta a agendar) a tela calcula dos dados e de
 * `parametros.ts`; o PR F do motor completa.
 *
 * Na demonstração, a gestora é escolhida na faixa da demonstração acima do título (`DemonstracaoDaGestora`, G9) e fica
 * na sessão (`useGestoraDaDemo`); o `?gestora=<id>` do endereço é só a entrada. Sem nenhum dos dois, a primeira que tem
 * tarefa vencida ou vencendo hoje. Na versão real, cada gestora vê a própria carteira (V2 10.4).
 */
import { useEffect, useId, useRef, useState, type JSX, type ReactNode } from 'react';
import { Link } from 'react-router';
import { Modal } from 'antd';

import type { Pessoa } from '../dados/tipos';
import { CLASSE_CAMPO, CLASSE_ROTULO, formatarDia } from '../ica/componentes/estilos';
import MarcaMunicipioInativo from '../MarcaMunicipioInativo';
import { QUEM_VE } from '../quemVe';
import { VISUAL_SEMAFORO } from '../visual';
import { CORES, coordenadoresDoMunicipio } from './componentes/corEAlerta';
import { DialogoDosLinks } from './componentes/LinksDaPesquisa';
import {
  Bolinha,
  BotaoPrincipal,
  BotaoSecundario,
  CartaoZona,
  ComoLerEstaTela,
  LinkBotao,
  Selo,
  SeloNeutro,
} from './componentes/PecasDoDesenho';
import { DialogoDaTarefa, NomeSemQuebrarNoHifen, TabelaDeTarefas } from './componentes/TabelaDeTarefas';
import { envioDaPesquisa, nomeDoCiclo, type CicloAvaliado, type MunicipioSemaforo, type SituacaoMunicipio } from './dados';
import { carteiraDe, respondeuAPesquisa, tarefasDaGestora, useGestoraDaDemo, type LinhaTarefa } from './listaDeTarefas';
import { RAIZ } from './navegacao';
import { diasUteis, horasEntre, prazoDaPesquisa, ROTULO_COR, situacaoDaReuniao, somarDias } from './regras';
import { useSemaforoDemo } from './SemaforoDemoContext';
import type { AvaliacaoIndicador, Cor } from './tipos';
import { useEstadoDaFicha } from './voltarDaFicha';

const { tons } = VISUAL_SEMAFORO;

/** O "hoje" da demonstração não tem hora: o relógio da ocorrência conta até as 9h dele (a hora padrão dos registros). */
const HORA_DE_HOJE = '09:00';

/** Quantos cartões cada coluna da carteira mostra antes do "+ N municípios" (N23). */
const CARTOES_POR_COLUNA = 3;

/**
 * G9 e A11: o que só existe na demonstração, na faixa acima do título (`TelaDoDesenho`, `demonstracao`): quem vê a
 * tela na versão real e a escolha da gestora.
 */
export function DemonstracaoDaGestora(): JSX.Element {
  const { gestoras, gestora, escolher } = useGestoraDaDemo();
  return (
    <>
      <p className="m-0">{QUEM_VE.gestora.aviso}</p>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <label htmlFor="semaforo-gestora" className="font-semibold">
          Gestora de referência
        </label>
        <div className="w-full sm:w-72">
          <select id="semaforo-gestora" className={`${CLASSE_CAMPO} min-h-10`} value={gestora ? String(gestora.id) : ''} onChange={(e) => escolher(e.target.value)}>
            {gestoras.map((p) => (
              <option key={p.id} value={String(p.id)}>
                {p.nome}
              </option>
            ))}
          </select>
        </div>
      </div>
    </>
  );
}

/** A zona sem cartão em volta, como as 1, 2 e 3 do desenho: a bolinha, o título (h2) e o texto cinza ao lado. */
function Zona({
  numero,
  titulo,
  extra,
  grande = false,
  className,
  children,
}: {
  numero: number;
  titulo: string;
  extra?: string;
  /** A Z1, "Bom dia!", vem maior que os outros títulos no desenho (~1,5 vez o texto). */
  grande?: boolean;
  className?: string;
  children: ReactNode;
}): JSX.Element {
  const id = useId();
  return (
    <section aria-labelledby={id} className={className}>
      <div className="mb-3 flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h2 id={id} className={`m-0 flex items-center gap-2 font-bold ${grande ? 'text-2xl' : 'text-lg'}`}>
          <Bolinha numero={numero} />
          {titulo}
        </h2>
        {extra && (
          <span className="text-sm" style={{ color: VISUAL_SEMAFORO.apoio }}>
            {extra}
          </span>
        )}
      </div>
      {children}
    </section>
  );
}

/**
 * O indicador que explica a cor, em cinza no cartão da carteira: "NPS 5,00", "1 reclamação", "em recuperação". O número
 * vem com as 2 casas da tela (decisão 30: a cor sai do número exato, e 89,5% arredondado seria "90%" em amarelo).
 */
function indicadorDaCor({ ciclo, resultado: r }: CicloAvaliado): string | null {
  if (r.em_recuperacao) return 'em recuperação';
  if (r.decisivos.length > 1 && r.motivo !== 'indicador_vermelho') return `${r.decisivos.length} amarelos`;
  const a: AvaliacaoIndicador | undefined = r.avaliacoes.find((x) => x.indicador === r.decisivos[0]);
  if (!a) return null;
  switch (a.indicador) {
    case 'media_pesquisa':
      return `média ${a.texto}`;
    case 'nps':
      return `NPS ${a.texto}`;
    case 'cronograma':
      return `cronograma ${a.texto}`;
    // A cor em vigor pode ser a de um ciclo anterior, com a pesquisa do atual ainda no prazo: "neste ciclo" enganaria.
    case 'resposta_pesquisa':
      if (a.texto === 'Não respondeu neste ciclo') return `não respondeu no ${nomeDoCiclo(ciclo)}`;
      return a.texto.charAt(0).toLowerCase() + a.texto.slice(1);
    default:
      return a.texto.charAt(0).toLowerCase() + a.texto.slice(1);
  }
}

/** O ciclo que deu a cor em vigor (o da última decisão); sem decisão, o ciclo atual. */
function cicloDaCor(s: SituacaoMunicipio): CicloAvaliado {
  return s.ciclos.find((c) => c.decisao === s.decisao_vigente) ?? s.ciclos.at(-1)!;
}

/** T3-03 e N23: uma coluna da carteira, no fundo da cor, com os cartões brancos e o "+ N municípios". */
function ColunaDaCarteira({ cor, itens }: { cor: Cor; itens: readonly { m: MunicipioSemaforo; s: SituacaoMunicipio }[] }): JSX.Element {
  const [todos, setTodos] = useState(false);
  const estadoDaFicha = useEstadoDaFicha();
  const id = useId();
  const resto = itens.length - CARTOES_POR_COLUNA;
  const visiveis = todos ? itens : itens.slice(0, CARTOES_POR_COLUNA);
  return (
    <section aria-labelledby={`${id}-titulo`} className="rounded-[10px] p-3" style={{ background: tons[cor].fundo }}>
      <h3 id={`${id}-titulo`} className="m-0 mb-2 text-base font-bold" style={{ color: tons[cor].texto }}>
        {/* Como na PilulaCor: a bolinha com a altura das maiúsculas, sem aumentar a linha. */}
        <span aria-hidden="true" className="text-[1.6em] leading-[0]">
          ●
        </span>{' '}
        {ROTULO_COR[cor]} · {itens.length}
      </h3>
      {itens.length === 0 ? (
        <p className="m-0 text-sm" style={{ color: tons[cor].texto }}>
          Nenhum município nesta cor.
        </p>
      ) : (
        <ul id={`${id}-lista`} className="m-0 list-none space-y-2 p-0">
          {visiveis.map(({ m, s }) => {
            const indicador = cor === 'verde' ? null : indicadorDaCor(cicloDaCor(s));
            return (
              <li key={m.id} className="rounded-lg bg-white px-3 py-2">
                {/* Como no desenho, o nome em negrito na cor do texto; a decisão S6 pede cara de link: o sublinhado fica
                    sempre, sem depender do mouse (que não existe no toque). */}
                <Link to={`${RAIZ}/municipio/${m.id}`} state={estadoDaFicha} className="font-bold text-[#1f1f1f] underline">
                  <NomeSemQuebrarNoHifen m={m} />
                </Link>
                <MarcaMunicipioInativo nome={m.nome} uf={m.uf} />
                {indicador && (
                  <span className="block text-sm" style={{ color: VISUAL_SEMAFORO.apoio }}>
                    {indicador}
                  </span>
                )}
                {/* Plano, pergunta 17: a cor provisória diz o mesmo em todas as telas (a lista do sino, a Ficha). */}
                {s.aguardando_comite && s.decisao_vigente && (
                  <span className="block text-sm" style={{ color: tons.vermelho.texto }}>
                    Vermelho provisório desde {formatarDia(s.decisao_vigente.publicada_em).slice(0, 5)}: aguarda o Comitê
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {resto > 0 && (
        // No desenho, "+ N municípios" é texto cinza; o sublinhado aparece ao passar o mouse (é um botão, com aria-expanded).
        // O cinza é o das pílulas neutras: o de apoio dá 4,11:1 no fundo vermelho e 4,40 no verde (AA pede 4,5).
        <button
          type="button"
          aria-expanded={todos}
          aria-controls={`${id}-lista`}
          onClick={() => setTodos((t) => !t)}
          className="mt-2 min-h-10 cursor-pointer border-0 bg-transparent p-0 text-sm no-underline hover:underline"
          style={{ color: tons.neutro.texto }}
        >
          {todos ? 'mostrar menos' : `+ ${resto} ${resto === 1 ? 'município' : 'municípios'}`}
        </button>
      )}
    </section>
  );
}

/**
 * O rótulo de Pendências leva aonde se resolve (D6). No desenho é texto escuro: o link tem o sublinhado fixo e a cor dos
 * nomes da carteira (S6), e não o verde do link de texto.
 */
const LINK_ESCURO = 'text-[#1f1f1f] underline';

/** Uma linha de Pendências (T3-06): o rótulo, que leva aonde se resolve (D6), e o selo-relógio. */
function Pendencia({ rotulo, selo }: { rotulo: ReactNode; selo: ReactNode }): JSX.Element {
  return (
    <li className="flex items-start justify-between gap-3">
      <span>{rotulo}</span>
      <span className="shrink-0">{selo}</span>
    </li>
  );
}

const plural = (n: number, um: string, varios: string): string => (n === 1 ? um : varios);

/**
 * WCAG 1.4.12: com o espaçamento de texto aumentado, o rótulo do botão do antd (altura fixa, sem quebra) saía dele e
 * alargava a coluna a 360 px. O `className` do `BotaoPrincipal` é fixo: vai por `style`.
 */
const QUEBRA_LINHA = { height: 'auto', minHeight: 40, whiteSpace: 'normal' } as const;

/** D8: a devolutiva trimestral da gestora para um coordenador da carteira (plano aprovado, pergunta 15). */
function DialogoDaDevolutiva({
  aberto,
  coordenadores,
  aoFechar,
  aoRegistrar,
}: {
  aberto: boolean;
  coordenadores: readonly { id: number; nome: string }[];
  aoFechar: () => void;
  aoRegistrar: (mensagem: string) => void;
}): JSX.Element {
  const { registrarDevolutiva } = useSemaforoDemo();
  const [coordenador, setCoordenador] = useState('');
  const [texto, setTexto] = useState('');
  const [tentou, setTentou] = useState(false);
  const id = useId();
  const erroCoordenador = tentou && coordenador === '' ? 'Escolha o coordenador.' : null;
  const erroTexto = tentou && texto.trim() === '' ? 'Escreva a devolutiva.' : null;
  const fechar = (): void => {
    setCoordenador('');
    setTexto('');
    setTentou(false);
    aoFechar();
  };
  const registrar = (): void => {
    setTentou(true);
    if (!registrarDevolutiva(Number(coordenador), texto).ok) return;
    aoRegistrar(`Devolutiva trimestral registrada para ${coordenadores.find((c) => String(c.id) === coordenador)?.nome ?? ''}.`);
    fechar();
  };
  // O foco fica no botão: o erro é anunciado (role="alert"), como no Comitê.
  const erro = (texto: string | null, campo: string): ReactNode =>
    texto && (
      <p id={`${id}-${campo}-erro`} role="alert" className="m-0 mt-1 text-sm" style={{ color: tons.vermelho.texto }}>
        {texto}
      </p>
    );
  return (
    <Modal
      open={aberto}
      title="Registrar devolutiva trimestral"
      okText="Registrar devolutiva"
      cancelText="Cancelar"
      // Sem o nome, o "X" do antd se chama "Close", e o leitor de tela lê em inglês.
      closable={{ 'aria-label': 'Fechar' }}
      okButtonProps={{ size: 'large' }}
      cancelButtonProps={{ size: 'large' }}
      onOk={registrar}
      onCancel={fechar}
    >
      {/* WCAG 3.3.2: a obrigação dos dois campos vem antes do envio, ligada a eles (como no diálogo da tarefa). */}
      <p id={`${id}-ajuda`} className="m-0 mb-3 text-sm">
        Fica guardada para o painel do coordenador (Tela 7), que passa a mostrá-la quando chegar ao desenho. Escolha o coordenador e
        escreva a devolutiva: os dois são obrigatórios.
      </p>
      <label htmlFor={`${id}-coordenador`} className={CLASSE_ROTULO}>
        Coordenador
      </label>
      <select
        id={`${id}-coordenador`}
        className={`${CLASSE_CAMPO} min-h-10`}
        value={coordenador}
        onChange={(e) => setCoordenador(e.target.value)}
        aria-invalid={erroCoordenador ? true : undefined}
        aria-describedby={erroCoordenador ? `${id}-ajuda ${id}-coordenador-erro` : `${id}-ajuda`}
      >
        <option value="">Escolha o coordenador</option>
        {coordenadores.map((c) => (
          <option key={c.id} value={String(c.id)}>
            {c.nome}
          </option>
        ))}
      </select>
      {erro(erroCoordenador, 'coordenador')}
      <label htmlFor={`${id}-texto`} className={`${CLASSE_ROTULO} mt-3`}>
        Devolutiva
      </label>
      <textarea
        id={`${id}-texto`}
        rows={4}
        className={CLASSE_CAMPO}
        value={texto}
        onChange={(e) => setTexto(e.target.value)}
        aria-invalid={erroTexto ? true : undefined}
        aria-describedby={erroTexto ? `${id}-ajuda ${id}-texto-erro` : `${id}-ajuda`}
      />
      {erro(erroTexto, 'texto')}
    </Modal>
  );
}

/** "Como ler esta tela" e "Por que assim" da p4 (G8). O item 5 diz "cinco": a devolutiva trimestral é a 5ª ação (D8). */
export function ComoLerGestora(): JSX.Element {
  const { parametros: P } = useSemaforoDemo();
  return (
    <ComoLerEstaTela
      itens={[
        {
          titulo: 'Resumo da semana:',
          texto: 'quatro números que pedem ação: tarefas vencidas, que vencem hoje, pesquisas sem resposta e ocorrências a tratar.',
        },
        { titulo: 'Minha carteira:', texto: 'os municípios dela agrupados por cor, com o indicador que explica cada cor.' },
        {
          titulo: 'Minhas tarefas:',
          texto: 'tudo o que as cores geraram, da mais urgente para a menos urgente, com botão para registrar a conclusão.',
        },
        {
          titulo: 'Pendências:',
          texto: `itens com relógio correndo: as ${P.meta_resposta_horas} h da ocorrência, os ${P.dias_pesquisa} dias da pesquisa, as atas por registrar.`,
        },
        { titulo: 'Ações rápidas:', texto: 'os cinco registros mais comuns a um clique.' },
      ]}
      porQue="A gestora não começa pelo município, começa pelo prazo. Por isso a tela abre com o que vence e termina com os botões para resolver, sem que ela precise procurar onde registrar."
    />
  );
}

export default function PainelGestora(): JSX.Element {
  // A gestora fica na sessão: o painel não troca de gestora sozinho depois de um registro, e o menu a leva de qualquer
  // tela a "Meu painel" e "Tarefas".
  const { gestora } = useGestoraDaDemo();
  if (!gestora) return <p className="m-0">Nenhuma gestora de referência nos dados.</p>;
  // A troca de gestora monta o painel de novo: os avisos, os diálogos e as colunas abertas são da gestora anterior.
  return <Painel key={gestora.id} gestora={gestora} />;
}

function Painel({ gestora }: { gestora: Pessoa }): JSX.Element {
  const { dados, situacoes, parametros: P, parametrosDaData } = useSemaforoDemo();
  const estadoDaFicha = useEstadoDaFicha();
  const [registrando, setRegistrando] = useState<LinhaTarefa | null>(null);
  // A conclusão pedida em "Registrar contato" (Z5) é avisada na Z5, sem mover o foco, como a devolutiva: o antd devolve o
  // foco ao botão ao fechar o diálogo, e o aviso na Z3 ficava longe dele.
  const [daZ5, setDaZ5] = useState(false);
  const [devolutivaAberta, setDevolutivaAberta] = useState(false);
  const [linksAbertos, setLinksAbertos] = useState(false);
  const [avisoTarefas, setAvisoTarefas] = useState<string | null>(null);
  const [avisoAcoes, setAvisoAcoes] = useState<string | null>(null);
  const refAvisoTarefas = useRef<HTMLParagraphElement>(null);
  const hoje = dados.data_referencia;

  // A tarefa concluída sai da tabela, e o foco iria para o corpo da página: vai para o aviso do que foi feito.
  useEffect(() => {
    if (avisoTarefas) refAvisoTarefas.current?.focus();
  }, [avisoTarefas]);

  // A mesma frase duas vezes não muda o texto, e o leitor de tela fica calado: a repetida ganha um espaço no fim.
  const avisar = (frase: string): void => setAvisoAcoes((antes) => (antes === frase ? `${frase} ` : frase));

  const carteira = carteiraDe(dados, gestora.id);
  const ids = new Set(carteira.map((m) => m.id));
  const tarefas = tarefasDaGestora(dados, situacoes, gestora.id, P);
  const situacaoDe = (m: MunicipioSemaforo): SituacaoMunicipio => situacoes.find((s) => s.municipio === m.id)!;
  const porCor = (cor: Cor) =>
    carteira
      .map((m) => ({ m, s: situacaoDe(m) }))
      .filter(({ s }) => s.cor_vigente === cor)
      .sort((a, b) => a.m.nome.localeCompare(b.m.nome, 'pt-BR'));

  // Z4: as ocorrências sem resposta, com o relógio da meta (decisão 50).
  const agora = `${hoje}T${HORA_DE_HOJE}:00-03:00`;
  const ocorrencias = dados.ocorrencias
    .filter((o) => ids.has(o.municipio) && o.respondida_em === null)
    .sort((a, b) => a.registrada_em.localeCompare(b.registrada_em));
  // B1b: cada município tem o envio e o prazo dele (10 dias depois do envio). Sem resposta: os que receberam e não
  // responderam; o sem envio é a tarefa "Enviar a pesquisa do ciclo", na Z3.
  const envioDe = (m: MunicipioSemaforo): string | null => envioDaPesquisa(dados, m.id, dados.ciclo_atual, hoje);
  const enviados = carteira.filter((m) => envioDe(m) !== null);
  const semRespostaNaCarteira = enviados.filter((m) => !respondeuAPesquisa(dados, m, P));
  const semResposta = semRespostaNaCarteira.length;
  // O dia da pesquisa, em dias corridos, do envio mais antigo ainda no prazo: o envio é o dia 0; o prazo, o último (d3
  // p11). Sem nenhum no prazo, `null` (prazo encerrado).
  const envioAberto = semRespostaNaCarteira
    .map((m) => envioDe(m)!)
    .filter((e) => prazoDaPesquisa(e, P) >= hoje)
    .sort()[0];
  const diaDaPesquisa =
    envioAberto === undefined ? null : Array.from({ length: P.dias_pesquisa }, (_v, i) => i + 1).filter((n) => somarDias(envioAberto, n) <= hoje).length;
  const aAgendar = tarefas.filter((l) => l.tipo === 'escuta').length;
  // Decisão 48: a ata vai até 5 dias úteis depois da reunião; a atrasada vem primeiro.
  const atas = dados.reunioes
    .filter((r) => ids.has(r.municipio))
    .map((r) => ({ r, situacao: situacaoDaReuniao(r, hoje, parametrosDaData(r.data)) }))
    .filter(({ situacao }) => situacao === 'ata_atrasada' || situacao === 'ata_a_registrar')
    .sort((a, b) => (a.situacao === b.situacao ? a.r.data.localeCompare(b.r.data) : a.situacao === 'ata_atrasada' ? -1 : 1));
  const atrasadas = atas.filter((a) => a.situacao === 'ata_atrasada').length;
  const tarefasFiltradas = (tipo: string): string => `${RAIZ}/tarefas?gestora=${gestora.id}&tipo=${tipo}`;

  const contar = (situacao: LinhaTarefa['situacao']): number => tarefas.filter((l) => l.situacao === situacao).length;
  const resumo = [
    { n: contar('vencida'), um: 'tarefa vencida', varios: 'tarefas vencidas', tom: 'vermelho' },
    { n: contar('vence_hoje'), um: 'tarefa vence hoje', varios: 'tarefas vencem hoje', tom: 'amarelo' },
    { n: semResposta, um: 'pesquisa sem resposta', varios: 'pesquisas sem resposta', tom: 'amarelo' },
    { n: ocorrencias.length, um: 'ocorrência a tratar', varios: 'ocorrências a tratar', tom: 'vermelho' },
  ] as const;

  const coordenadores = [
    ...new Map(carteira.flatMap((m) => coordenadoresDoMunicipio(m, dados.coordenadores)).map((c) => [c.id, c])).values(),
  ].sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));

  // N19: gera os links e o QR Code simulados do ciclo, um por articulador (`DialogoDosLinks`). O ciclo, como no desenho
  // ("Ciclo 4 · 2026").
  const enviarPesquisa = (): void => {
    const [ano, numero] = dados.ciclo_atual.split('.');
    const semEnvio = carteira.length - enviados.length;
    const quantos = semResposta === 0 ? 'Todos os que receberam responderam.' : `Ainda sem resposta: ${semResposta} ${plural(semResposta, 'município', 'municípios')}.`;
    const aEnviar = semEnvio === 0 ? '' : ` Sem envio: ${semEnvio} ${plural(semEnvio, 'município', 'municípios')}; registre o envio na lista.`;
    avisar(
      `Pesquisa do Ciclo ${numero} · ${ano}: envio registrado em ${enviados.length} de ${carteira.length} municípios da carteira. ${quantos}${aEnviar} Os links e o QR Code de cada articulador estão na lista.`,
    );
    setLinksAbertos(true);
  };
  // N22: a conclusão da tarefa de contato aberta mais urgente.
  const registrarContato = (): void => {
    const contato = tarefas.find((l) => l.resposta?.chave === 'contato_48h' || l.resposta?.chave === 'contato_articulador');
    if (contato) {
      setDaZ5(true);
      setRegistrando(contato);
    } else avisar('Nenhuma tarefa de contato em aberto na carteira.');
  };

  return (
    <div className="space-y-6">
      <Zona numero={1} grande titulo="Bom dia! Esta é a sua semana." extra={`Carteira com ${carteira.length} ${plural(carteira.length, 'município', 'municípios')}`}>
        {/* 4.2: 4 em linha a partir de 1024, 3 por linha a 768 e 2 a 360 px. */}
        <ul aria-label="Resumo da semana" className="m-0 grid list-none grid-cols-2 gap-3 p-0 md:grid-cols-3 lg:grid-cols-4">
          {resumo.map(({ n, um, varios, tom }) => (
            <li key={varios} className="flex items-center gap-3 rounded-[10px] border border-solid bg-white p-3" style={{ borderColor: VISUAL_SEMAFORO.borda }}>
              <span
                className="inline-flex size-11 shrink-0 items-center justify-center rounded-full text-2xl font-semibold tabular-nums"
                style={{ background: tons[tom].fundo, color: tons[tom].texto }}
              >
                {n}
              </span>
              <span style={{ color: tons.neutro.texto }}>{plural(n, um, varios)}</span>
            </li>
          ))}
        </ul>
      </Zona>

      {/*
        Zonas em 2 colunas (4.2): a carteira à esquerda, as pendências e as ações rápidas à direita. As colunas da
        carteira descem até o fim da Z5, como o fundo vazio da coluna vermelha no desenho. Exceção ao desenho, pela
        rolagem horizontal: as tarefas ficam embaixo da carteira, em 2/3 do painel, só a partir de 1900 px; abaixo disso,
        com o menu lateral do sistema, os 2/3 dão ~610 px a 1280 e ~740 px a 1850, e as colunas fixas da tabela (596 px)
        deixariam a tarefa em 3 ou 4 linhas. Ali a tabela ocupa a largura toda, embaixo das duas colunas. A 768 px as
        pendências e as ações ficam lado a lado.
      */}
      <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="min-w-0 lg:col-start-1 lg:row-start-1 lg:flex lg:flex-col">
          <Zona numero={2} titulo="Minha carteira por cor" className="lg:flex lg:flex-1 lg:flex-col">
            <div className="grid gap-3 sm:grid-cols-3 lg:flex-1">
              {[...CORES].reverse().map((cor) => (
                <ColunaDaCarteira key={cor} cor={cor} itens={porCor(cor)} />
              ))}
            </div>
          </Zona>
        </div>

        <div className="min-w-0 lg:col-span-2 lg:row-start-2 min-[1900px]:col-span-1 min-[1900px]:col-start-1">
          <Zona numero={3} titulo="Minhas tarefas de resposta à cor" extra="ordenadas pela urgência">
            {/* Sem `role="status"`: o aviso recebe o foco e é lido por ele; com os dois, o leitor de tela o lia duas vezes. */}
            <p ref={refAvisoTarefas} tabIndex={-1} className={avisoTarefas ? 'm-0 mb-3 font-semibold' : 'sr-only'}>
              {avisoTarefas}
            </p>
            <TabelaDeTarefas
              titulo="Minhas tarefas de resposta à cor"
              linhas={tarefas}
              vazio="Nenhuma tarefa em aberto na carteira."
              aoRegistrar={(l) => {
                setDaZ5(false);
                setRegistrando(l);
              }}
            />
          </Zona>
        </div>

        <div className="grid min-w-0 grid-cols-1 gap-6 md:grid-cols-2 md:items-start lg:col-start-2 lg:row-start-1 lg:grid-cols-1 lg:self-start min-[1900px]:row-span-2">
          <CartaoZona numero={4} titulo="Pendências">
            {/* As 4 linhas do desenho ficam sempre; sem nada a tratar, o selo diz 0, como nas reuniões e nas atas. */}
            <ul className="m-0 list-none space-y-2 p-0">
              {ocorrencias.length === 0 && <Pendencia rotulo="Ocorrências a tratar" selo={<SeloNeutro>0</SeloNeutro>} />}
              {ocorrencias.map((o) => {
                const m = carteira.find((x) => x.id === o.municipio)!;
                const horas = Math.max(0, Math.floor(horasEntre(o.registrada_em, agora)));
                return (
                  <Pendencia
                    key={o.id}
                    rotulo={
                      <Link to={`${RAIZ}/municipio/${m.id}?aba=ocorrencias`} state={estadoDaFicha} className={LINK_ESCURO}>
                        Ocorrência de <NomeSemQuebrarNoHifen m={m} />
                      </Link>
                    }
                    selo={<Selo tom="vermelho">{`${horas} h de ${P.meta_resposta_horas} h`}</Selo>}
                  />
                );
              })}
              {semResposta === 0 ? (
                <Pendencia
                  rotulo={
                    <Link to={tarefasFiltradas('pesquisa')} className={LINK_ESCURO}>
                      Pesquisa sem resposta
                    </Link>
                  }
                  selo={<SeloNeutro>0</SeloNeutro>}
                />
              ) : (
                <Pendencia
                  // O "·" não começa linha: os espaços em volta dele não quebram.
                  rotulo={<Link to={tarefasFiltradas('pesquisa')} className={LINK_ESCURO}>{`Pesquisa sem resposta\u00a0·\u00a0${semResposta} ${plural(semResposta, 'município', 'municípios')}`}</Link>}
                  selo={
                    diaDaPesquisa === null ? (
                      <Selo tom="vermelho">prazo encerrado</Selo>
                    ) : (
                      <Selo tom="amarelo">{`dia ${Math.max(1, diaDaPesquisa)} de ${P.dias_pesquisa}`}</Selo>
                    )
                  }
                />
              )}
              <Pendencia
                rotulo={
                  <Link to={tarefasFiltradas('escuta')} className={LINK_ESCURO}>
                    Reuniões de escuta a agendar
                  </Link>
                }
                selo={<SeloNeutro>{aAgendar}</SeloNeutro>}
              />
              <Pendencia
                rotulo={
                  <Link to={`${RAIZ}/escuta/nova${atas[0] ? `?municipio=${atas[0].r.municipio}` : ''}`} className={LINK_ESCURO}>
                    Atas a registrar
                  </Link>
                }
                selo={
                  // WCAG 1.4.1: o atraso vem escrito, não só no vermelho do selo (decisão 48, "ata atrasada").
                  atas.length === 0 ? (
                    <SeloNeutro>0</SeloNeutro>
                  ) : atrasadas > 0 ? (
                    <Selo tom="vermelho">{`${atas.length} · ${atrasadas} ${plural(atrasadas, 'atrasada', 'atrasadas')}`}</Selo>
                  ) : (
                    <Selo tom="amarelo">{`${atas.length} · prazo ${diasUteis(P.dias_uteis_ata)}`}</Selo>
                  )
                }
              />
            </ul>
          </CartaoZona>

          <CartaoZona numero={5} titulo="Ações rápidas">
            <ul className="m-0 list-none space-y-2 p-0">
              <li>
                <BotaoPrincipal block style={QUEBRA_LINHA} onClick={enviarPesquisa}>
                  Enviar pesquisa do ciclo
                </BotaoPrincipal>
              </li>
              <li>
                {/* N20: com a carteira dela no endereço; sem ela, a Tela 9 abria na gestora da ata mais urgente da rede. */}
                <LinkBotao to={`${RAIZ}/escuta/nova?gestora=${gestora.id}`}>Registrar reunião de escuta</LinkBotao>
              </li>
              <li>
                <LinkBotao to={`${RAIZ}/ocorrencia/nova`}>Registrar ocorrência</LinkBotao>
              </li>
              <li>
                <BotaoSecundario block style={QUEBRA_LINHA} onClick={registrarContato}>
                  Registrar contato
                </BotaoSecundario>
              </li>
              <li>
                <BotaoSecundario block style={QUEBRA_LINHA} onClick={() => setDevolutivaAberta(true)}>
                  Registrar devolutiva trimestral
                </BotaoSecundario>
              </li>
            </ul>
            <p role="status" className={avisoAcoes ? 'm-0 mt-3' : 'sr-only'}>
              {avisoAcoes}
            </p>
          </CartaoZona>
        </div>
      </div>

      <DialogoDaTarefa linha={registrando} modo="concluir" aoFechar={() => setRegistrando(null)} aoTerminar={daZ5 ? avisar : setAvisoTarefas} />
      <DialogoDosLinks aberto={linksAbertos} municipios={carteira} aoFechar={() => setLinksAbertos(false)} />
      <DialogoDaDevolutiva
        aberto={devolutivaAberta}
        coordenadores={coordenadores}
        aoFechar={() => setDevolutivaAberta(false)}
        aoRegistrar={avisar}
      />
    </div>
  );
}
