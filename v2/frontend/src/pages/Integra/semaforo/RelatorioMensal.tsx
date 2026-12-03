/**
 * Semáforo — Relatório mensal e formulários (coletas 2 a 5 do PDF do Semáforo): o relatório mensal do
 * coordenador, a ocorrência (Relacionamento, Comercial ou distribuidor) e a reunião de escuta com o
 * momento reservado. As observações de formação só são lidas, como "Devolutivas recebidas" (V3 p. 8, Z4).
 *
 * O relatório, a ocorrência e a reunião entram no estado da sessão (`useSemaforoDemo`): a cor sugerida do
 * município é recalculada na hora e a ficha do município lê de lá. A lista "Registrado nesta sessão" fica no
 * estado da sessão (ir à ficha e voltar não a apaga). DADOS SIMULADOS; nada é gravado.
 *
 * Decisões do dono de 26/11:
 * - 77: o relatório vence no 5º dia útil do mês seguinte; sem o relatório depois disso, atrasado.
 * - 81 e 82: o relatório vem pré-preenchido com as formações do sistema; o coordenador confere e, se mudar um
 *   número, justifica. As visitas vêm da Logística e do pedido de viagem (FRV), só leitura. Desde o B1, a
 *   justificativa também vale quando as realizadas ficam abaixo do previsto (V3 p. 8; V2 p. 7).
 * - 78: o momento reservado é lido pela gestora de referência principal, pela Líder do NFP e pela SPE.
 * - 94 caiu (plano de 02/12, pergunta 3): a observação nasce no sistema (Tela 6, PR M); aqui ela aparece como devolutiva
 *   recebida.
 *
 * Decisões do dono de 25/11:
 * - 46: cada projeto tem o seu coordenador. Desde o PR B1, o relatório mensal é do coordenador no município (documento
 *   V3, Tela 7), somando os projetos dele ali; o cronograma do município soma os relatórios de todos os coordenadores,
 *   e não vale mais o pior projeto. O total do município aparece no indicador Cronograma da Ficha; a planilha dos
 *   relatórios volta na tela Relatórios mensais (PR L).
 * - 50: a ocorrência guarda a hora do registro e quando foi respondida; a resposta pode entrar depois, na
 *   lista das ocorrências sem resposta.
 * - 48: a reunião de escuta é marcada antes (a data pode ser depois de hoje) e a ata é registrada depois, até
 *   5 dias úteis; o momento reservado entra com a ata.
 * - 38: uma reclamação deixa o município vermelho na hora (a cor em vigor muda, e as tarefas começam).
 */
import { useEffect, useState, type FormEvent, type JSX, type MouseEvent, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router';
import { Button, Typography } from 'antd';

import { CLASSE_CAMPO, CLASSE_ROTULO, formatarDia } from '../ica/componentes/estilos';
import { VISUAL_SEMAFORO } from '../visual';
import { nomeDoMunicipio, sugeridaAgora, type Retorno } from './componentes/corEAlerta';
import { BotaoPrincipal } from './componentes/PecasDoDesenho';
import { AvisoQuemVe, CampoMunicipio, EtiquetaCor, RetornoDoRegistro } from './componentes/PecasDoRegistro';
import { doSistema, nomeDoMes, periodoDoCiclo, type DadosSemaforo, type ReuniaoEscuta } from './dados';
import type { Parametros } from './parametros';
import {
  diasUteis,
  horasEntre,
  periodicidadeDaCor,
  prazoDaAta,
  prazoDoRelatorio,
  ROTULO_COR,
  ROTULO_ORIGEM,
  situacaoDaReuniao,
  textoDataHora,
  textoHoras,
} from './regras';
import { caminhoDe, usePerfil } from './navegacao';
import { useSemaforoDemo, type Anotacao, type Resultado } from './SemaforoDemoContext';
import type { OrigemOcorrencia, TipoOcorrencia } from './tipos';
import { useEstadoDaFicha } from './voltarDaFicha';

const { Title } = Typography;

const TIPOS: Record<TipoOcorrencia, string> = {
  leve: 'Leve (dúvida, ajuste de agenda, pedido de material)',
  reclamacao: 'Reclamação (sobre o coordenador ou os projetos)',
};
/** O momento reservado entra pelo formulário da ata da reunião, não por aqui. */
const ORIGENS: readonly OrigemOcorrencia[] = ['fluxo_unico', 'reuniao_escuta'];
const HORA = /^([01]\d|2[0-3]):[0-5]\d$/;

type Formulario = Anotacao['formulario'];
type Parte = Formulario | 'observacao';

interface Porta {
  /** O título da zona no desenho (WCAG 2.4.6); `null` quando o formulário é a própria zona e o título repetiria o h1. */
  titulo: string | null;
  /** Quem usa esta porta na versão real (no lugar do aviso da matriz, que é da tela antiga com os 4 formulários). */
  aviso: string;
  partes: readonly Parte[];
}

/**
 * As 3 portas (fora delas, só nos testes, tudo). V3: o coordenador (p. 8) vê o relatório e as devolutivas, e nunca o
 * momento reservado (p. 10, Z6); a nova ocorrência (p. 9) é só a ocorrência, na seção "Nova ocorrência"; a reunião de
 * escuta (p. 10) é marcar a reunião e registrar a ata. As Telas 7, 8 e 9 próprias vêm nos PRs L, I e J.
 */
const PORTAS: Readonly<Record<string, Porta>> = {
  coordenador: {
    titulo: 'Meus relatórios mensais',
    aviso:
      'Na versão real, o coordenador vê só os próprios relatórios e, em Resultados dos meus municípios, o resultado juntado, sem saber quem respondeu e sem o momento reservado.',
    partes: ['relatorio', 'observacao'],
  },
  'ocorrencia/nova': {
    titulo: null,
    // Plano de 02/12, pergunta 3: caiu a decisão 22 (registro por link, sem conta).
    aviso: 'Na versão real, o Relacionamento entra com login e registra a ocorrência nesta tela.',
    partes: ['ocorrencia'],
  },
  'escuta/nova': {
    titulo: 'Reunião de escuta',
    aviso: 'Na versão real, a gestora de referência marca a reunião de escuta e registra a ata dos municípios da carteira dela.',
    partes: ['marcar', 'ata'],
  },
};

/**
 * V3 p. 8 (Z2) e V2 p. 4: na porta do coordenador, ele não escolhe quem é. Na demonstração, é o coordenador com mais
 * municípios (no empate, o de menor número).
 */
function coordenadorDaDemonstracao(dados: DadosSemaforo): number {
  const municipios = new Map<number, number>();
  for (const m of dados.municipios) {
    for (const c of new Set(m.projetos.map((p) => p.coordenador))) {
      if (c !== null) municipios.set(c, (municipios.get(c) ?? 0) + 1);
    }
  }
  return [...municipios].sort(([a, x], [b, y]) => y - x || a - b)[0]?.[0] ?? 0;
}

const CLASSE_MARCA =
  'h-4 w-4 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-dark';

/** Número inteiro do campo; vazio vira NaN para o contexto recusar com a mensagem dele. */
const numero = (texto: string): number => (texto.trim() === '' ? Number.NaN : Number(texto));

/** "2026-12" → "12/2026". */
const mesAno = (mes: string): string => mes.split('-').reverse().join('/');

/** A reunião na lista da ata: "27/11/2026 · ata atrasada (o prazo era 04/12/2026)" (decisão 48; prazo da Tela 11). */
function opcaoDaReuniao(x: ReuniaoEscuta, hoje: string, p: Parametros): string {
  const prazo = formatarDia(prazoDaAta(x.data, p));
  const situacao = situacaoDaReuniao(x, hoje, p);
  const texto =
    situacao === 'agendada' ? 'agendada' : situacao === 'ata_atrasada' ? `ata atrasada (o prazo era ${prazo})` : `ata a registrar até ${prazo}`;
  return `${formatarDia(x.data)} · ${texto}`;
}

interface CampoProps {
  id: string;
  rotulo: ReactNode;
  children: ReactNode;
}

function Campo({ id, rotulo, children }: CampoProps): JSX.Element {
  return (
    <div>
      <label htmlFor={id} className={CLASSE_ROTULO}>
        {rotulo}
      </label>
      {children}
    </div>
  );
}

interface SecaoProps {
  id: string;
  titulo: string;
  /** WCAG 1.3.1: um nível abaixo do título do topo; sem ele (a ocorrência), no nível dele. */
  nivel: 2 | 3;
  nota: string;
  aoEnviar: (e: FormEvent) => void;
  botao: string;
  retorno: Retorno | null;
  /** Nome do município escolhido no topo da página ('' sem escolha): o formulário diz para quem registra. */
  para: string;
  children: ReactNode;
  /** O que vem depois do formulário e do retorno (ex.: as ocorrências sem resposta). */
  depois?: ReactNode;
  /** V3 p. 8 (Z2): a faixa do rodapé, junto do botão principal (ex.: o cronograma do mês). */
  rodape?: ReactNode;
}

/** Leva o foco ao único campo de município da tela, no topo (o formulário não tem um próprio). */
function irAoMunicipio(e: MouseEvent<HTMLAnchorElement>): void {
  e.preventDefault();
  document.getElementById('relatorio-municipio')?.focus();
}

function Secao({ id, titulo, nivel, nota, aoEnviar, botao, retorno, para, children, depois, rodape }: SecaoProps): JSX.Element {
  return (
    <section aria-labelledby={id} className="rounded border border-[#8c8c8c] bg-white p-4">
      <Title level={nivel} id={id} style={{ fontSize: nivel === 3 ? 18 : 20 }}>
        {titulo}
      </Title>
      <p className="mb-3 text-sm">{nota}</p>
      <form onSubmit={aoEnviar} noValidate className="space-y-3">
        {children}
        <p className="m-0 text-sm">
          {para ? (
            `Para: ${para}`
          ) : (
            <a href="#relatorio-municipio" onClick={irAoMunicipio}>
              Escolha o município no topo da página
            </a>
          )}
        </p>
        {rodape ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded p-3" style={{ background: VISUAL_SEMAFORO.fundo }}>
            {rodape}
            <BotaoPrincipal htmlType="submit">{botao}</BotaoPrincipal>
          </div>
        ) : (
          <Button htmlType="submit">{botao}</Button>
        )}
      </form>
      <RetornoDoRegistro retorno={retorno} />
      {depois}
    </section>
  );
}

export default function RelatorioMensal(): JSX.Element {
  const {
    dados,
    situacoes,
    registrarRelatorio,
    registrarOcorrencia,
    responderOcorrencia,
    agendarReuniao,
    registrarAta,
    anotacoes,
    anotar: anotarNoContexto,
    parametros,
    parametrosDaData,
  } = useSemaforoDemo();
  const estadoDaFicha = useEstadoDaFicha();
  const { perfil } = usePerfil();
  const { abreFicha } = perfil;
  // A auditoria da Tela 11 mostra quem registrou.
  const anotar = (texto: string, formulario: Formulario): void => anotarNoContexto(texto, formulario, perfil.selo ?? perfil.nome);
  const caminho = caminhoDe(useLocation().pathname);
  const porta = PORTAS[caminho];
  const mostra = (parte: Parte): boolean => !porta || porta.partes.includes(parte);
  const nivel = porta?.titulo === null ? 2 : 3;
  const fixo = caminho === 'coordenador' ? coordenadorDaDemonstracao(dados) : null;
  // A lista da sessão é de todas as portas: cada uma mostra só o que veio dos formulários dela (a ata, com a queixa do
  // momento reservado, nunca chega ao coordenador nem ao Relacionamento: V3 p. 10, Z6, e V2 p. 4).
  const daPorta = anotacoes.filter((a) => mostra(a.formulario));
  const hoje = dados.data_referencia;
  const periodo = periodoDoCiclo(dados.ciclo_atual, parametros);
  const meses = [...periodo.meses].reverse();

  const [municipio, setMunicipio] = useState('');
  const [retornos, setRetornos] = useState<Partial<Record<Formulario, Retorno | null>>>({});

  const [coordenadorEscolhido, setCoordenadorEscolhido] = useState('');
  const [mes, setMes] = useState(meses[0]!);
  /** Decisão 81: o que o coordenador mudou no relatório do município e mês (`chave`); em outro, vale o do sistema. */
  const [edicao, setEdicao] = useState<{ chave: string; previstas: string; realizadas: string; justificativa: string } | null>(null);

  const [tipo, setTipo] = useState<TipoOcorrencia>('leve');
  const [origem, setOrigem] = useState<OrigemOcorrencia>('fluxo_unico');
  const [dataOcorrencia, setDataOcorrencia] = useState(hoje);
  // Rodada 3: a hora do registro começa vazia, como a da resposta; quem registra informa (decisão 50).
  const [horaOcorrencia, setHoraOcorrencia] = useState('');
  const [respondida, setRespondida] = useState(false);
  const [diaResposta, setDiaResposta] = useState(hoje);
  const [horaResposta, setHoraResposta] = useState('');
  /** A resposta que entra depois, por ocorrência sem resposta: o dia e a hora de cada uma. */
  const [respostas, setRespostas] = useState<Record<number, { dia: string; hora: string }>>({});
  const [avisoResposta, setAvisoResposta] = useState('');
  /** Os erros ficam na ocorrência que os gerou, perto do botão clicado. */
  const [errosResposta, setErrosResposta] = useState<{ ocorrencia: number; erros: string[] } | null>(null);
  // A ocorrência respondida sai da lista e leva junto o botão focado: o foco vai para o aviso, depois da pintura.
  const [focarAviso, setFocarAviso] = useState(false);
  useEffect(() => {
    if (!focarAviso) return;
    document.getElementById('ocorrencia-resposta-aviso')?.focus();
    setFocarAviso(false);
  }, [focarAviso]);

  const [dataReuniao, setDataReuniao] = useState(hoje);

  const [reuniaoDaAta, setReuniaoDaAta] = useState('');
  const [cronogramaConfirmado, setCronogramaConfirmado] = useState(true);
  const [encaminhamentos, setEncaminhamentos] = useState('');
  const [reservado, setReservado] = useState<TipoOcorrencia | ''>('');
  /** A hora em que a ata com a queixa é registrada: o tempo de resposta da queixa conta daqui (decisão 50). */
  const [horaReservado, setHoraReservado] = useState('');

  const id = Number(municipio);
  const escolhido = dados.municipios.find((m) => m.id === id);
  const nome = escolhido ? nomeDoMunicipio(escolhido) : '';
  const situacao = situacoes.find((s) => s.municipio === id);
  const periodicidade = situacao ? periodicidadeDaCor(situacao.cor_vigente) : null;
  const gestora = dados.pessoas.find((p) => p.id === escolhido?.gestora_referencia);
  const coordenadorDe = (coordenador: number | null): string | null =>
    dados.coordenadores.find((c) => c.id === coordenador)?.nome ?? null;

  const projetos = escolhido?.projetos ?? [];
  // B1: o relatório é de um coordenador do município; com um só, ele já vem escolhido.
  const coordenadores = [...new Set(projetos.flatMap((p) => (p.coordenador === null ? [] : [p.coordenador])))];
  const coordenadorId =
    fixo !== null
      ? escolhido
        ? fixo
        : 0
      : coordenadores.some((c) => String(c) === coordenadorEscolhido)
        ? Number(coordenadorEscolhido)
        : coordenadores.length === 1
          ? coordenadores[0]!
          : 0;
  const relatorioDoMes = dados.relatorios.find((r) => r.municipio === id && r.coordenador === coordenadorId && r.mes === mes);
  const prazoDoMes = prazoDoRelatorio(mes, parametros);
  // Decisões 81 e 82: as formações vêm do sistema e o coordenador confere; as visitas, da Logística e do FRV.
  const sistema = doSistema(dados, id, coordenadorId, mes);
  const chave = `${id}-${coordenadorId}-${mes}`;
  // Mês já entregue: o formulário parte do que foi entregue (e da justificativa), não volta aos números do sistema.
  const base = relatorioDoMes ?? sistema;
  const campos =
    edicao?.chave === chave
      ? edicao
      : {
          chave,
          previstas: base ? String(base.formacoes_previstas) : '',
          realizadas: base ? String(base.formacoes_realizadas) : '',
          justificativa: relatorioDoMes?.justificativa ?? '',
        };
  const editar = (parte: Partial<typeof campos>): void => setEdicao({ ...campos, ...parte });
  // V3 p. 8 (Z4): as observações de formação simuladas são as tarefas do amarelo já feitas. Na porta do coordenador, as
  // devolutivas são dele: as de todos os municípios dele, sem depender do município escolhido.
  const meusMunicipios =
    fixo === null ? null : new Set(dados.municipios.filter((m) => m.projetos.some((p) => p.coordenador === fixo)).map((m) => m.id));
  const observacoes = dados.tarefas
    .filter(
      (t) =>
        (meusMunicipios ? meusMunicipios.has(t.municipio) : t.municipio === id) &&
        t.chave === 'observacao_formacao' &&
        t.concluida_em !== null,
    )
    .sort((a, b) => (a.concluida_em ?? '').localeCompare(b.concluida_em ?? ''));
  const nomeDe = (municipioId: number): string => {
    const m = dados.municipios.find((x) => x.id === municipioId);
    return m ? nomeDoMunicipio(m) : '';
  };

  // V2 p. 4: o Relacionamento não vê o momento reservado ("—" na matriz); a queixa dele fica fora das portas.
  const semResposta = dados.ocorrencias
    .filter((o) => o.municipio === id && o.respondida_em === null && (!porta || o.origem !== 'momento_reservado'))
    .sort((a, b) => a.registrada_em.localeCompare(b.registrada_em));
  const reunioesSemAta = dados.reunioes
    .filter((x) => x.municipio === id && x.ata_em === null)
    .sort((a, b) => a.data.localeCompare(b.data));
  const reuniaoEscolhida = reunioesSemAta.find((x) => String(x.id) === reuniaoDaAta);

  // Rodada 5: fica só o retorno do último registro. O "antes → agora" é calculado na hora; um retorno antigo
  // passaria a mostrar a piora causada por outro registro, como se fosse dele.
  const mostrar = (form: Formulario, retorno: Retorno): void => setRetornos({ [form]: retorno });

  // WCAG 3.3.1: o campo do erro fica marcado e diz o que falta, como na pesquisa.
  const errosDe = (form: Formulario): string[] => {
    const r = retornos[form];
    return r && !r.ok ? r.erros : [];
  };
  const semMunicipio = Object.values(retornos).some((r) => r && !r.ok && r.erros.includes('Escolha um município da lista.'));
  const errosRel = errosDe('relatorio');
  const errosJustificativa = errosRel.filter((e) => e.includes('justificativa'));
  const errosDoNumero = (rotulo: string): string[] => errosRel.filter((e) => e.startsWith(rotulo));

  const escolherMunicipio = (valor: string): void => {
    setMunicipio(valor);
    // Rodada 5: o retorno era do município anterior (ou um erro que a escolha já resolveu).
    setRetornos({});
    setCoordenadorEscolhido('');
    setReuniaoDaAta('');
    setAvisoResposta('');
    setErrosResposta(null);
  };

  /** Registra no estado da sessão guardando a cor de antes, para a tela mostrar "antes → agora". */
  const registrar = (form: Formulario, acao: () => Resultado, titulo: string, reservadoNaReuniao = false): boolean => {
    const antes = sugeridaAgora(situacoes, id);
    const aguardandoAntes = situacao?.aguardando_comite ?? false;
    const r = acao();
    if (!r.ok) {
      mostrar(form, { ok: false, erros: r.erros });
      return false;
    }
    if (antes) mostrar(form, { ok: true, municipio: id, titulo, antes, reservado: reservadoNaReuniao, aguardandoAntes });
    return true;
  };

  const enviarRelatorio = (e: FormEvent): void => {
    e.preventDefault();
    const coordenador = coordenadorDe(coordenadorId) ?? '';
    const titulo = `Relatório de ${mesAno(mes)} registrado para ${nome}, coordenador ${coordenador}.`;
    const ok = registrar(
      'relatorio',
      () =>
        registrarRelatorio({
          municipio: id,
          coordenador: coordenadorId,
          mes,
          formacoes_previstas: numero(campos.previstas),
          formacoes_realizadas: numero(campos.realizadas),
          visitas_previstas: sistema?.visitas_previstas ?? 0,
          visitas_realizadas: sistema?.visitas_realizadas ?? 0,
          justificativa: campos.justificativa,
        }),
      titulo,
    );
    if (!ok) return;
    anotar(`${formatarDia(hoje)} · Relatório mensal de ${mesAno(mes)} · ${nome} · coordenador ${coordenador}`, 'relatorio');
    setEdicao(null);
  };

  const enviarOcorrencia = (e: FormEvent): void => {
    e.preventDefault();
    const ok = registrar(
      'ocorrencia',
      () =>
        registrarOcorrencia({
          municipio: id,
          origem,
          tipo,
          data: dataOcorrencia,
          hora: horaOcorrencia,
          respondida_em: respondida ? `${diaResposta}T${horaResposta}` : null,
        }),
      `Ocorrência registrada para ${nome}.`,
    );
    if (!ok) return;
    anotar(`${formatarDia(dataOcorrencia)} · Ocorrência ${tipo === 'leve' ? 'leve' : '(reclamação)'} · ${nome}`, 'ocorrencia');
    setRespondida(false);
    setHoraResposta('');
  };

  const enviarResposta = (ocorrencia: number, registradaEm: string, data: string): void => {
    const { dia, hora } = respostas[ocorrencia] ?? { dia: hoje, hora: '' };
    const r = responderOcorrencia(ocorrencia, `${dia}T${hora}`);
    if (!r.ok) {
      setErrosResposta({ ocorrencia, erros: r.erros });
      setAvisoResposta('');
      return;
    }
    const horas = horasEntre(registradaEm, `${dia}T${hora}:00-03:00`);
    // A meta do ciclo da ocorrência: a nova da Tela 11 não julga de novo a de um ciclo publicado.
    const metaHoras = parametrosDaData(data).meta_resposta_horas;
    const meta = horas <= metaHoras ? 'dentro' : 'fora';
    setErrosResposta(null);
    setAvisoResposta(`Resposta registrada: em ${textoHoras(horas)}, ${meta} da meta de ${metaHoras} h.`);
    setFocarAviso(true);
    anotar(`${formatarDia(dia)} · Resposta a uma ocorrência · ${nome}`, 'ocorrencia');
  };

  const enviarMarcacao = (e: FormEvent): void => {
    e.preventDefault();
    const r = agendarReuniao({ municipio: id, data: dataReuniao });
    if (!r.ok) {
      mostrar('marcar', { ok: false, erros: r.erros });
      return;
    }
    mostrar('marcar', {
      ok: true,
      municipio: id,
      titulo: `Reunião de escuta marcada para ${formatarDia(dataReuniao)} (${nome}). A ata vai até ${diasUteis(parametros.dias_uteis_ata)} depois.`,
    });
    anotar(`${formatarDia(hoje)} · Reunião de escuta ${periodicidade} marcada para ${formatarDia(dataReuniao)} · ${nome}`, 'marcar');
  };

  const enviarAta = (e: FormEvent): void => {
    e.preventDefault();
    const reuniao = reuniaoEscolhida;
    const ok = registrar(
      'ata',
      () => {
        // A hora vem antes da ata: sem ela, nada entra (nem a ata sem a queixa).
        if (reservado !== '' && !HORA.test(horaReservado)) {
          return { ok: false, erros: ['Informe a hora deste registro (horas e minutos).'] };
        }
        const r = registrarAta(reuniao?.id ?? 0, { cronograma_confirmado: cronogramaConfirmado, encaminhamentos });
        // A queixa do momento reservado é uma ocorrência própria (coleta 5): a data é a da reunião, quando foi
        // feita; o registro é hoje, na hora informada, quando chega a quem responde (Para validar).
        if (!r.ok || reservado === '' || !reuniao) return r;
        return registrarOcorrencia({
          municipio: id,
          origem: 'momento_reservado',
          tipo: reservado,
          data: reuniao.data,
          registrada_no_dia: hoje,
          hora: horaReservado,
        });
      },
      `Ata da reunião de ${reuniao ? formatarDia(reuniao.data) : ''} registrada para ${nome}.`,
      reservado !== '',
    );
    if (!ok || !reuniao) return;
    anotar(
      `${formatarDia(hoje)} · Ata da reunião de escuta de ${formatarDia(reuniao.data)} · ${nome}${reservado === '' ? '' : ' · com queixa no momento reservado'}`,
      'ata',
    );
    setReuniaoDaAta('');
    setEncaminhamentos('');
    setReservado('');
    setHoraReservado('');
  };

  // V3 p. 8 (T7-05): o cronograma do mês que ele preenche, calculado na hora, em número inteiro (a linha não dá cor: as 2
  // casas da decisão 30 são do indicador). A região viva fica sempre montada: a que nasce com o texto não é anunciada
  // (WCAG 4.1.3).
  const previstasDoMes = numero(campos.previstas) + (sistema?.visitas_previstas ?? 0);
  const realizadasDoMes = numero(campos.realizadas) + (sistema?.visitas_realizadas ?? 0);
  const cronogramaDoMes = (
    // aria-atomic: a frase inteira é lida a cada mudança, e não só o número que mudou.
    <div id="relatorio-cronograma" aria-live="polite" aria-atomic="true" className="text-sm">
      {previstasDoMes > 0 && Number.isFinite(realizadasDoMes) && (
        <p className="m-0">
          <span className="font-semibold" style={{ color: VISUAL_SEMAFORO.tons.verde.texto }}>
            Cronograma do mês: {realizadasDoMes} de {previstasDoMes} = {Math.round((realizadasDoMes / previstasDoMes) * 100)}%
          </span>{' '}
          calculado automaticamente
        </p>
      )}
    </div>
  );

  const respostasPendentes = escolhido && (
    <div className="mt-4 border-t border-[#d9d9d9] pt-3">
      <Title level={nivel === 2 ? 3 : 4} id="ocorrencias-sem-resposta" style={{ fontSize: 16 }}>
        Ocorrências sem resposta
      </Title>
      {semResposta.length === 0 ? (
        <p className="text-sm">Nenhuma ocorrência de {nome} está sem resposta.</p>
      ) : (
        <ul aria-label={`Ocorrências sem resposta de ${nome}`} className="m-0 grid list-none gap-3 p-0">
          {semResposta.map((o) => {
            const valor = respostas[o.id] ?? { dia: hoje, hora: '' };
            const mudar = (parte: Partial<typeof valor>) => setRespostas((atuais) => ({ ...atuais, [o.id]: { ...valor, ...parte } }));
            const quando = textoDataHora(o.registrada_em);
            const erros = errosResposta?.ocorrencia === o.id ? errosResposta.erros : [];
            const idErro = `resposta-${o.id}-erro`;
            const marcarErro = erros.length > 0 ? { 'aria-invalid': true, 'aria-describedby': idErro } : {};
            // O nome do campo diz de qual ocorrência é a resposta (os campos se repetem a cada ocorrência).
            const deQual = <span className="sr-only"> à ocorrência de {quando}</span>;
            return (
              <li key={o.id} className="rounded border border-[#d9d9d9] p-2 text-sm">
                <p className="m-0 mb-2 font-semibold">
                  {quando} · {o.tipo === 'reclamacao' ? 'Reclamação' : 'Leve'}
                </p>
                <div className="mb-2 grid gap-2 sm:grid-cols-2">
                  <Campo id={`resposta-${o.id}-dia`} rotulo={<>Dia da resposta{deQual}</>}>
                    <input
                      id={`resposta-${o.id}-dia`}
                      type="date"
                      max={hoje}
                      className={CLASSE_CAMPO}
                      value={valor.dia}
                      onChange={(e) => mudar({ dia: e.target.value })}
                      {...marcarErro}
                    />
                  </Campo>
                  <Campo id={`resposta-${o.id}-hora`} rotulo={<>Hora da resposta{deQual}</>}>
                    <input
                      id={`resposta-${o.id}-hora`}
                      type="time"
                      className={CLASSE_CAMPO}
                      value={valor.hora}
                      onChange={(e) => mudar({ hora: e.target.value })}
                      {...marcarErro}
                    />
                  </Campo>
                </div>
                {erros.length > 0 && (
                  <div id={idErro} role="alert" className="mb-2 rounded border border-[#D9473B] bg-[#FBE6E5] p-2 text-sm text-[#C0392B]">
                    {erros.map((e) => (
                      <p key={e} className="m-0">
                        {e}
                      </p>
                    ))}
                  </div>
                )}
                <Button onClick={() => enviarResposta(o.id, o.registrada_em, o.data)}>
                  Registrar a resposta{' '}
                  <span className="sr-only">da ocorrência de {quando}</span>
                </Button>
              </li>
            );
          })}
        </ul>
      )}
      <p id="ocorrencia-resposta-aviso" tabIndex={-1} aria-live="polite" className="m-0 mt-2 text-sm font-semibold">
        {avisoResposta}
      </p>
    </div>
  );

  return (
    <section aria-labelledby={porta?.titulo === null ? undefined : 'integra-titulo-tela'}>
      {/* V3 p. 8 (Z1): o título da zona (o tamanho do h2 do CartaoZona, abaixo do h1) e, ao lado, o prazo em cinza. */}
      {porta?.titulo !== null && (
        <div className="flex flex-wrap items-baseline gap-x-3">
          <Title level={2} id="integra-titulo-tela" style={{ fontSize: 18, marginBottom: 8 }}>
            {porta?.titulo ?? 'Relatório mensal e formulários'}
          </Title>
          {fixo !== null && (
            <span className="mb-2 text-sm" style={{ color: VISUAL_SEMAFORO.tons.neutro.texto }}>
              prazo: {parametros.dia_util_do_relatorio}º dia útil do mês seguinte
            </span>
          )}
        </div>
      )}
      <AvisoQuemVe tela="relatorio-mensal" texto={porta?.aviso} />
      {fixo !== null ? null : (
        // V2 p. 4 e D5: a cor e a Ficha, só para quem as vê.
        <p className="mb-4">
          {!porta && 'Os formulários que alimentam o Semáforo. '}O que você registrar entra na demonstração na hora
          {abreFicha ? ': a cor sugerida do município é recalculada, e o registro aparece na ficha do município.' : '.'} As datas ficam
          no ciclo atual, de {formatarDia(periodo.inicio)} até hoje
          {mostra('marcar') && '; só a reunião de escuta pode ser marcada para depois de hoje'}. Sair do Semáforo ou recarregar a
          página apaga tudo.
        </p>
      )}

      <div className="mb-6 max-w-xl">
        <CampoMunicipio
          id="relatorio-municipio"
          valor={municipio}
          aoMudar={escolherMunicipio}
          filtro={fixo === null ? undefined : (m) => m.projetos.some((p) => p.coordenador === fixo)}
          invalido={semMunicipio}
        />
        {escolhido && situacao && (
          <div className="mt-2 space-y-1 text-sm">
            {fixo !== null ? (
              // V3 p. 8: na porta, o coordenador é ele mesmo; o nome dele não se repete em cada projeto.
              <p className="m-0">Projetos: {projetos.map((p) => p.nome).join(', ')}</p>
            ) : (
              <ul aria-label={`Projetos de ${nome}`} className="m-0 pl-5">
                {projetos.map((p) => {
                  const coordenador = coordenadorDe(p.coordenador);
                  return (
                    <li key={p.id}>
                      {p.nome}: {coordenador ? `coordenador ${coordenador}` : 'sem coordenador (não há relatório mensal)'}
                    </li>
                  );
                })}
              </ul>
            )}
            <p className="m-0">Gestora de referência: {gestora?.nome ?? 'não informada'}</p>
            {/* V2 p. 4: o coordenador e o Relacionamento não veem a cor. */}
            {abreFicha && (
              <p className="m-0">
                Cor sugerida agora: <EtiquetaCor cor={situacao.ciclos.at(-1)?.resultado.cor ?? 'verde'} /> · Cor em vigor:{' '}
                <EtiquetaCor cor={situacao.cor_vigente} />
              </p>
            )}
            {/* D5: o coordenador e o Relacionamento não abrem a Ficha. */}
            {abreFicha && (
              <p className="m-0">
                <Link to={`/integra/semaforo/municipio/${id}`} state={estadoDaFicha}>Abrir a ficha de {nome}</Link>
              </p>
            )}
          </div>
        )}
      </div>

      {/* Com um formulário só (a ocorrência), o cartão fica numa coluna, sem a outra metade vazia. */}
      <div className={`grid gap-6 ${porta?.partes.length === 1 ? 'max-w-3xl' : 'lg:grid-cols-2'}`}>
        {mostra('relatorio') && (
          <Secao
            id="form-relatorio"
            // V3 p. 8 (T7-03): na porta, "Relatório de novembro", com o mês por extenso.
            titulo={fixo !== null ? `Relatório de ${nomeDoMes(mes)}` : 'Relatório mensal do coordenador'}
            nivel={nivel}
            nota="O relatório vem pré-preenchido com as formações do sistema: confira e, se mudar um número, escreva a justificativa. As visitas vêm da Logística e do pedido de viagem (FRV). O relatório é do coordenador no município e no mês, somando os projetos dele ali; mandar o mesmo mês de novo substitui o anterior."
            aoEnviar={enviarRelatorio}
            botao="Registrar relatório"
            retorno={retornos.relatorio ?? null}
            para={nome}
            rodape={cronogramaDoMes}
          >
            <div className="grid gap-3 sm:grid-cols-2">
              {fixo !== null ? (
                <p className="m-0 self-end text-sm">Coordenador: {coordenadorDe(fixo)}</p>
              ) : (
                <Campo id="relatorio-coordenador" rotulo="Coordenador">
                  <select
                    id="relatorio-coordenador"
                    className={CLASSE_CAMPO}
                    value={coordenadorId === 0 ? '' : String(coordenadorId)}
                    onChange={(e) => setCoordenadorEscolhido(e.target.value)}
                  >
                    <option value="">
                      {!escolhido ? 'Escolha antes o município' : coordenadores.length === 0 ? 'Município sem coordenador' : 'Escolha o coordenador'}
                    </option>
                    {coordenadores.map((c) => (
                      <option key={c} value={String(c)}>
                        {coordenadorDe(c)}
                      </option>
                    ))}
                  </select>
                </Campo>
              )}
              <Campo id="relatorio-mes" rotulo="Mês">
                <select id="relatorio-mes" className={CLASSE_CAMPO} value={mes} onChange={(e) => setMes(e.target.value)}>
                  {meses.map((m) => (
                    <option key={m} value={m}>
                      {nomeDoMes(m)} de {m.slice(0, 4)}
                    </option>
                  ))}
                </select>
              </Campo>
            </div>
            <p className="m-0 text-sm">
              Prazo do relatório de {mesAno(mes)}: vence em {formatarDia(prazoDoMes)} ({parametros.dia_util_do_relatorio}º dia útil do mês seguinte).
              {coordenadorId !== 0 && !relatorioDoMes && hoje > prazoDoMes && ' Atrasado: ainda não foi entregue.'}
            </p>
            {relatorioDoMes && (
              <p className="m-0 text-sm">
                Já entregue para {mesAno(mes)} por este coordenador: {relatorioDoMes.formacoes_realizadas} de{' '}
                {relatorioDoMes.formacoes_previstas} formações e {relatorioDoMes.visitas_realizadas} de{' '}
                {relatorioDoMes.visitas_previstas} visitas. Mandar de novo corrige o relatório: vale o novo, e o anterior fica
                guardado.
                {relatorioDoMes.justificativa && ` Justificativa: ${relatorioDoMes.justificativa}`}
              </p>
            )}
            <div className="grid gap-3 sm:grid-cols-2">
              {(
                [
                  ['relatorio-fp', 'Formações previstas', 'previstas'],
                  ['relatorio-fr', 'Formações realizadas', 'realizadas'],
                ] as const
              ).map(([campo, rotulo, parte]) => {
                const erros = errosDoNumero(rotulo);
                return (
                  <Campo key={campo} id={campo} rotulo={rotulo}>
                    <input
                      id={campo}
                      type="number"
                      min={0}
                      step={1}
                      inputMode="numeric"
                      className={`${CLASSE_CAMPO} ${erros.length > 0 ? 'border-2 border-[#D9473B]' : ''}`}
                      value={campos[parte]}
                      onChange={(e) => editar({ [parte]: e.target.value })}
                      {...(erros.length > 0 && { 'aria-invalid': true, 'aria-describedby': `${campo}-erro` })}
                    />
                    {erros.length > 0 && (
                      <p id={`${campo}-erro`} className="m-0 mt-1 text-sm font-semibold text-[#C0392B]">
                        {erros.join(' ')}
                      </p>
                    )}
                  </Campo>
                );
              })}
            </div>
            <p className="m-0 text-sm">
              Visitas, da Logística e do pedido de viagem (FRV), só leitura:{' '}
              {sistema
                ? `${sistema.visitas_realizadas} de ${sistema.visitas_previstas} realizadas.`
                : coordenadorId !== 0
                  ? 'sem dado para este coordenador e mês.'
                  : !escolhido
                    ? 'escolha o município.'
                    : coordenadores.length === 0
                      ? 'o município ainda não tem coordenador.'
                      : 'escolha o coordenador.'}
            </p>
            <Campo id="relatorio-justificativa" rotulo="Justificativa (realizadas abaixo do previsto)">
              <textarea
                id="relatorio-justificativa"
                rows={2}
                aria-describedby={`relatorio-justificativa-nota${errosJustificativa.length > 0 ? ' relatorio-justificativa-erro' : ''}`}
                aria-invalid={errosJustificativa.length > 0 || undefined}
                className={`${CLASSE_CAMPO} ${errosJustificativa.length > 0 ? 'border-2 border-[#D9473B]' : ''}`}
                value={campos.justificativa}
                onChange={(e) => editar({ justificativa: e.target.value })}
              />
              {errosJustificativa.length > 0 && (
                <p id="relatorio-justificativa-erro" className="m-0 mt-1 text-sm font-semibold text-[#C0392B]">
                  {errosJustificativa.join(' ')}
                </p>
              )}
              <span id="relatorio-justificativa-nota" className="mt-1 block text-sm">
                {sistema && `Veio do sistema: ${sistema.formacoes_previstas} formações previstas e ${sistema.formacoes_realizadas} realizadas. `}
                Obrigatória quando as realizadas ficam abaixo ou acima do previsto, ou quando você muda um número que veio do sistema.
              </span>
            </Campo>
          </Secao>
        )}

        {mostra('ocorrencia') && (
          <Secao
            id="form-ocorrencia"
            titulo="Nova ocorrência"
            nivel={nivel}
            nota={`Uma reclamação deixa o município vermelho na hora: a cor em vigor muda e as tarefas do vermelho começam, salvo se o Comitê já desfez o vermelho por esse mesmo motivo; o Comitê confirma ou desfaz depois. Registre também quando a ocorrência foi respondida ao município (meta de ${parametros.meta_resposta_horas} h corridas); a resposta pode entrar depois, na lista abaixo.`}
            aoEnviar={enviarOcorrencia}
            botao="Registrar ocorrência"
            retorno={retornos.ocorrencia ?? null}
            para={nome}
            depois={respostasPendentes}
          >
            <Campo id="ocorrencia-tipo" rotulo="Tipo">
              <select id="ocorrencia-tipo" className={CLASSE_CAMPO} value={tipo} onChange={(e) => setTipo(e.target.value as TipoOcorrencia)}>
                {(Object.keys(TIPOS) as TipoOcorrencia[]).map((t) => (
                  <option key={t} value={t}>
                    {TIPOS[t]}
                  </option>
                ))}
              </select>
            </Campo>
            <Campo id="ocorrencia-origem" rotulo="Por onde chegou">
              <select
                id="ocorrencia-origem"
                className={CLASSE_CAMPO}
                value={origem}
                onChange={(e) => setOrigem(e.target.value as OrigemOcorrencia)}
              >
                {ORIGENS.map((o) => (
                  <option key={o} value={o}>
                    {ROTULO_ORIGEM[o]}
                  </option>
                ))}
              </select>
            </Campo>
            <div className="grid gap-3 sm:grid-cols-2">
              <Campo id="ocorrencia-data" rotulo="Data">
                <input
                  id="ocorrencia-data"
                  type="date"
                  min={periodo.inicio}
                  max={hoje}
                  className={CLASSE_CAMPO}
                  value={dataOcorrencia}
                  onChange={(e) => setDataOcorrencia(e.target.value)}
                />
              </Campo>
              <Campo id="ocorrencia-hora" rotulo="Hora">
                <input
                  id="ocorrencia-hora"
                  type="time"
                  className={CLASSE_CAMPO}
                  value={horaOcorrencia}
                  onChange={(e) => setHoraOcorrencia(e.target.value)}
                />
              </Campo>
            </div>
            <label className="flex items-center gap-2">
              <input type="checkbox" className={CLASSE_MARCA} checked={respondida} onChange={(e) => setRespondida(e.target.checked)} />
              Já foi respondida
            </label>
            {respondida && (
              <div className="grid gap-3 sm:grid-cols-2">
                <Campo id="ocorrencia-resposta-dia" rotulo="Dia da resposta">
                  <input
                    id="ocorrencia-resposta-dia"
                    type="date"
                    min={periodo.inicio}
                    max={hoje}
                    className={CLASSE_CAMPO}
                    value={diaResposta}
                    onChange={(e) => setDiaResposta(e.target.value)}
                  />
                </Campo>
                <Campo id="ocorrencia-resposta-hora" rotulo="Hora da resposta">
                  <input
                    id="ocorrencia-resposta-hora"
                    type="time"
                    className={CLASSE_CAMPO}
                    value={horaResposta}
                    onChange={(e) => setHoraResposta(e.target.value)}
                  />
                </Campo>
              </div>
            )}
          </Secao>
        )}

        {mostra('marcar') && (
          <Secao
            id="form-reuniao-marcar"
            titulo="Marcar a reunião de escuta"
            nivel={nivel}
            nota={`A cada 6 meses no verde e a cada 3 meses no amarelo e no vermelho. A reunião é marcada antes (a data pode ser depois de hoje); a ata é registrada depois, até ${diasUteis(parametros.dias_uteis_ata)} após a reunião.`}
            aoEnviar={enviarMarcacao}
            botao="Marcar a reunião"
            retorno={retornos.marcar ?? null}
            para={nome}
          >
            <div className="grid gap-3 sm:grid-cols-2">
              <Campo id="reuniao-data" rotulo="Data da reunião">
                <input
                  id="reuniao-data"
                  type="date"
                  min={periodo.inicio}
                  className={CLASSE_CAMPO}
                  value={dataReuniao}
                  onChange={(e) => setDataReuniao(e.target.value)}
                />
              </Campo>
            </div>
            {/* Rodada 5: a periodicidade sai da cor em vigor, como nos dados simulados (seção 5 do PDF). */}
            <p className="m-0 mt-2 text-sm">
              {situacao
                ? `Periodicidade: ${periodicidade}, pela cor em vigor (${ROTULO_COR[situacao.cor_vigente]}).`
                : 'Periodicidade: sai da cor em vigor do município (semestral no verde; trimestral no amarelo e no vermelho).'}
            </p>
          </Secao>
        )}

        {mostra('ata') && (
          <Secao
            id="form-reuniao-ata"
            titulo="Ata da reunião de escuta"
            nivel={nivel}
            nota={`A ata entra no dia da reunião ou depois, até ${diasUteis(parametros.dias_uteis_ata)}; passado o prazo, a reunião aparece como ata atrasada no painel da gestora. O momento reservado entra junto com a ata.`}
            aoEnviar={enviarAta}
            botao="Registrar a ata"
            retorno={retornos.ata ?? null}
            para={nome}
          >
            <Campo id="ata-reuniao" rotulo="Reunião">
              <select id="ata-reuniao" className={CLASSE_CAMPO} value={reuniaoDaAta} onChange={(e) => setReuniaoDaAta(e.target.value)}>
                <option value="">
                  {!escolhido
                    ? 'Escolha antes o município'
                    : reunioesSemAta.length === 0
                      ? 'Nenhuma reunião sem ata: marque uma acima'
                      : 'Escolha a reunião'}
                </option>
                {reunioesSemAta.map((x) => (
                  <option key={x.id} value={String(x.id)}>
                    {opcaoDaReuniao(x, hoje, parametrosDaData(x.data))}
                  </option>
                ))}
              </select>
            </Campo>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                className={CLASSE_MARCA}
                checked={cronogramaConfirmado}
                onChange={(e) => setCronogramaConfirmado(e.target.checked)}
              />
              O município confirmou o cronograma
            </label>
            <Campo id="reuniao-combinado" rotulo="O que ficou combinado">
              <textarea
                id="reuniao-combinado"
                rows={2}
                className={CLASSE_CAMPO}
                value={encaminhamentos}
                onChange={(e) => setEncaminhamentos(e.target.value)}
              />
            </Campo>
            <fieldset className="m-0 rounded border border-[#d9d9d9] p-3">
              <legend className="px-1 font-semibold">Momento reservado</legend>
              <p className="mb-2 mt-0 text-sm">
                Na versão real, o momento reservado é confidencial: só a gestora de referência principal do município, a Líder
                do NFP e a SPE leem o que for registrado aqui; ninguém mais. No protótipo, quem entra na Integra vê tudo.
              </p>
              <Campo id="reuniao-reservado" rotulo="Queixa no momento reservado">
                <select
                  id="reuniao-reservado"
                  className={CLASSE_CAMPO}
                  value={reservado}
                  onChange={(e) => setReservado(e.target.value as TipoOcorrencia | '')}
                >
                  <option value="">Nenhuma</option>
                  {(Object.keys(TIPOS) as TipoOcorrencia[]).map((t) => (
                    <option key={t} value={t}>
                      {TIPOS[t]}
                    </option>
                  ))}
                </select>
              </Campo>
              {reservado !== '' && (
                <Campo id="reuniao-reservado-hora" rotulo="Hora deste registro">
                  <input
                    id="reuniao-reservado-hora"
                    type="time"
                    aria-describedby="reuniao-reservado-hora-nota"
                    className={CLASSE_CAMPO}
                    value={horaReservado}
                    onChange={(e) => setHoraReservado(e.target.value)}
                  />
                  <span id="reuniao-reservado-hora-nota" className="mt-1 block text-sm">
                    A queixa fica com a data da reunião. O tempo de resposta conta de hoje, nesta hora, quando ela chega a
                    quem responde.
                  </span>
                </Campo>
              )}
            </fieldset>
          </Secao>
        )}

        {mostra('observacao') && (
          <section aria-labelledby="observacao-titulo" className="rounded border border-[#8c8c8c] bg-white p-4">
            <Title level={nivel} id="observacao-titulo" style={{ fontSize: nivel === 3 ? 18 : 20 }}>
              Devolutivas recebidas
            </Title>
            {/* V3 p. 8 (Z4): na porta, as devolutivas aparecem sempre, as de todos os municípios do coordenador. */}
            {!meusMunicipios && !escolhido ? (
              <p className="m-0 text-sm">Escolha o município para ver as devolutivas dele.</p>
            ) : observacoes.length === 0 ? (
              <p className="m-0 text-sm">Nenhuma devolutiva recebida.</p>
            ) : (
              <ul className="m-0 grid list-none gap-2 p-0 text-sm">
                {observacoes.map((t) => (
                  <li key={t.id}>
                    <strong className="block">Observação de formação · {formatarDia(t.concluida_em ?? '').slice(0, 5)}</strong>
                    <span className="block" style={{ color: VISUAL_SEMAFORO.tons.neutro.texto }}>
                      {meusMunicipios && `${nomeDe(t.municipio)} · `}Gestora pedagógica · pontos fortes e aspectos a melhorar
                    </span>
                    {/* O "ler devolutiva" (N41) sai com a Tela 7 antiga (adendo de 03/12, i4); a devolutiva vai para o bloco
                        de "Resultados dos meus municípios" (D21, pendente com o dono). */}
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}
      </div>

      <section aria-labelledby="relatorio-sessao" className="mt-8">
        <Title level={nivel} id="relatorio-sessao" style={{ fontSize: nivel === 3 ? 18 : 20 }}>
          Registrado nesta sessão
        </Title>
        <div aria-live="polite">
          {daPorta.length === 0 ? (
            <p>Nada registrado ainda.</p>
          ) : (
            <ul aria-label="Registrado nesta sessão" className="m-0 pl-5">
              {daPorta.map(({ texto }, i) => (
                <li key={daPorta.length - i}>{texto}</li>
              ))}
            </ul>
          )}
        </div>
      </section>
    </section>
  );
}
