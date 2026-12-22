/**
 * Dados de um evento da Nova Solicitação (um cartão da página) e as regras puras sobre eles.
 *
 * Fica fora do componente para a página e o cartão lerem a mesma coisa: o que é um evento em
 * branco, quando a pergunta de avaliar o formador vale e quem entra na checagem de agenda.
 */

import type { LookupItem } from '../../components/ComboBox';
import type { CoordenadorItem } from '../../components/CoordenadoresPicker';
import type { FormadorItem } from '../../components/FormadoresPicker';
import type { PreviewParticipant } from '../../hooks/useAvailabilityPreview';
import type { FluxoType, ID } from '../../types';
import { tipoExigeProjeto, type Setor } from '../../utils/semProjeto';

/** Item escolhido num ComboBox; o projeto traz também o que o lookup de projetos devolve. */
export type ComboBoxValue = LookupItem & {
  fluxo?: FluxoType;
  /** Projeto: a gerência usa a pergunta "pretende avaliar o formador?" (lookup de projetos). */
  pergunta_avaliar_formador?: boolean;
  /** Projeto: com o responsável vazio, quem cria é a responsável (lookup de projetos; regra do backend, PR 9). */
  responsavel_padrao?: boolean;
  /** Projeto: a opção "A + B" de um combo (lookup com `para_criacao`) traz os dois projetos. */
  projetos?: ComboBoxValue[];
  /** Município: sem compra para o projeto (lookup com `marcar_sem_compra`); o evento vai para aprovação. */
  sem_compra?: boolean;
  /** Município (lookup com `marcar_sem_compra`): o projeto não tem compra em município nenhum e não recebe evento. */
  projeto_em_espera?: boolean;
  /** Tipo de evento (lookup de tipos, CON-09): é de formação e pede o "Nº da formação". */
  de_formacao?: boolean;
  /** Tipo de evento (lookup de tipos): `false` = o evento não leva projeto (visita comercial e outros, 17/12/2026). */
  exige_projeto?: boolean;
};

/** CON-09: o mesmo texto do servidor (`evento_de_formacao.MSG_NUMERO_DA_FORMACAO`). */
export const MSG_NUMERO_DA_FORMACAO =
  'Este tipo de evento pede o Nº da formação, que vai para o título do evento no Google: só o número, de 1 a 999 (ex.: 4).';

/**
 * CON-09: o "Nº da formação" é obrigatório quando o tipo escolhido é de formação. A marca vem do servidor (a
 * tela não compara nome de tipo); o formato do número (1 a 999) quem confere é o servidor.
 */
export function numeroDaFormacaoObrigatorio(tipoEvento: Pick<ComboBoxValue, 'de_formacao'> | null): boolean {
  return tipoEvento?.de_formacao === true;
}

/**
 * Pedido de produto (14/12/2026): o tipo "Online" marca "Evento online (Google Meet)". O lookup não marca
 * esse tipo, então vale o nome, comparado como o servidor compara os de formação (`eh_tipo_de_formacao`:
 * sem acento, sem maiúscula e sem espaço nas pontas). Quem renomear o tipo perde a marcação automática.
 */
export function tipoEhOnline(tipoEvento: Pick<ComboBoxValue, 'label'> | null): boolean {
  return tipoEvento?.label.normalize('NFD').replace(/\p{M}/gu, '').trim().toLowerCase() === 'online';
}

/** Pedido do dono (03/11/2026): município sem compra pode, e o evento vai para aprovação. */
export const AVISO_SEM_COMPRA = 'Sem compra neste município para este projeto. O evento vai para aprovação.';

/** O mesmo texto do servidor (`compra_elegibilidade.MSG_PROJETO_EM_ESPERA`): esse par ele recusa. */
export const MSG_PROJETO_EM_ESPERA = 'Este projeto não tem compra em município nenhum: fica em espera até a compra entrar.';

/** A opção do município sem compra leva a marca na lista; o campo, depois de escolher, mostra só o nome. */
export function opcaoDoMunicipio(item: LookupItem): string {
  return item['sem_compra'] === true ? `${item.label} · sem compra` : item.label;
}

/** Formador escolhido (o `avaliavel` vem do lookup: função Formador sem a função Coordenador). */
export type ParticipantType = FormadorItem;

/** Quem cria (do /me): é o responsável quando nenhum outro é escolhido e o projeto aceita o vazio. */
export interface QuemCria {
  id: ID;
  nome: string;
}

/** Limite de eventos por envio (o mesmo `MAX_EVENTOS_LOTE` do servidor). Cada horário é um evento. */
export const MAX_EVENTOS = 10;
/** O texto dos botões de adicionar (evento e horário) quando o envio chega ao limite. */
export const TEXTO_DO_LIMITE = `Limite de ${MAX_EVENTOS} eventos por vez`;

/**
 * Um horário do evento (decisão do dono, 03/11/2026): cada um tem o seu dia, início, fim e pessoas, e
 * vira um evento separado no Google, como a planilha faz com manhã e tarde.
 */
export interface Horario {
  /** Identidade estável do horário na página (ids, React key e o item do lote); não se repete. */
  chave: number;
  inicio: string | null;
  fim: string | null;
  formadores: ParticipantType[];
  // A caixa "Coordenador(es)" (decisão do dono, 03/11/2026), na ordem de escolha: o 1º é o RESPONSÁVEL
  // (FK, #1666), os demais vão em `coord_acompanha_ids`. Vazia: o backend usa quem cria, se for coordenador.
  coordenadores: CoordenadorItem[];
  // Decisão do dono (05/10/2026): respostas Sim/Não; null = ainda não respondida.
  coordenadorAcompanha: boolean | null;
  pretendeAvaliar: boolean | null;
  formadorAvaliado: ID | null;
}

/** O que a pessoa preenche num evento: o que vale para todos os horários e os horários (pelo menos 1). */
export interface FormDataType {
  projeto: ComboBoxValue | null;
  /** O outro projeto do combo (#2036): sem principal; mesma gerência e mesmo fluxo do 1º. */
  projeto_2: ComboBoxValue | null;
  tipoEvento: ComboBoxValue | null;
  municipio: ComboBoxValue | null;
  /** Evento de tipo sem projeto: o setor escolhido (só quando a pessoa tem mais de um; com um, vai sem pergunta). */
  gerencia: ID | null;
  horarios: Horario[];
  // Opcionais (uma vez por cartão)
  encontro: string;
  segmento: string;
  observacoes: string;
  // PR19: Modalidade online/presencial
  is_online: boolean;
}

/**
 * Ordem dos campos do cartão (os que valem para todos os horários) na tela: a do resumo e a do foco.
 * `horarios` é o lugar dos horários (cada um com a sua ordem, `ORDEM_DO_HORARIO`).
 */
export const ORDEM_DO_CARTAO = [
  // O tipo vem antes do projeto (17/12/2026): ele diz se o evento leva projeto.
  'tipoEvento',
  'projeto',
  // Evento sem projeto: o setor ocupa o lugar do projeto.
  'gerencia',
  // "Nº da formação" fica na 1ª linha do cartão, antes do Município (03/11/2026).
  'encontro',
  'municipio',
  'horarios',
  'segmento',
  'is_online',
  'observacoes',
];

/** Ordem dos campos de um horário na tela (a do resumo e a do foco). `horario` é o DateTimeRange (fora do Form). */
export const ORDEM_DO_HORARIO = [
  'horario',
  'formadores',
  'coordenadores',
  'coordenadorAcompanha',
  'pretendeAvaliar',
  'formadorAvaliado',
];

/** Um horário com o que é do evento: o que vai num item do lote (um evento no Google). */
export type EventoDeUmHorario = Omit<FormDataType, 'horarios'> & Omit<Horario, 'chave'>;

/** Horário em branco: o do evento novo e o do "+ horário". */
export function horarioEmBranco(chave: number): Horario {
  return {
    chave,
    inicio: null,
    fim: null,
    formadores: [],
    coordenadores: [],
    coordenadorAcompanha: null,
    pretendeAvaliar: null,
    formadorAvaliado: null,
  };
}

/** Evento em branco (com o horário de chave 1): o estado inicial da página e a régua do `estaEmBranco`. */
export const FORM_INICIAL: FormDataType = {
  projeto: null,
  projeto_2: null,
  tipoEvento: null,
  municipio: null,
  gerencia: null,
  horarios: [horarioEmBranco(1)],
  encontro: '',
  segmento: '',
  observacoes: '',
  is_online: false,
};

/** O evento visto de um horário: o que é do evento mais o que é daquele horário. */
export function eventoDoHorario(dados: FormDataType, horario: Horario): EventoDeUmHorario {
  const { horarios: _horarios, ...doEvento } = dados;
  const { chave: _chave, ...doHorario } = horario;
  return { ...doEvento, ...doHorario };
}

/**
 * O evento é de um tipo que não leva projeto (visita comercial e outros): quem cria é o único participante. Quem só
 * tem a capacidade de criar evento sem projeto (`soSemProjeto`) já abre assim, antes de escolher o tipo: os tipos
 * que ela vê são todos sem projeto.
 */
export function ehSemProjetoDoCartao(dados: Pick<FormDataType, 'tipoEvento'>, soSemProjeto = false): boolean {
  return soSemProjeto || !tipoExigeProjeto(dados.tipoEvento);
}

/**
 * O setor de um evento sem projeto: o único que a pessoa tem (sem pergunta) ou o que ela escolheu entre vários.
 * null = falta escolher, ou ela não tem setor.
 */
export function setorDoEvento(dados: Pick<FormDataType, 'gerencia'>, setores: readonly Setor[]): ID | null {
  const [unico] = setores;
  if (setores.length === 1 && unico) return unico.id;
  return setores.some((s) => s.id === dados.gerencia) ? dados.gerencia : null;
}

/** A ajuda do Segmento no evento sem projeto: o servidor não o manda para o título nem para a descrição. */
export const AJUDA_DO_SEGMENTO_SEM_PROJETO = 'Fica só no sistema; não vai para o Google.';

/** O que a tela diz quando o evento sem projeto não tem setor para ir. */
export const MSG_ESCOLHA_O_SETOR = 'Escolha o setor do evento.';
export const MSG_SEM_SETOR =
  'Você não está em nenhum setor que possa criar este evento. Peça à administração do sistema para lotar você num setor.';
/** O superusuário escolhe entre as gerências ativas: lista vazia é falta de cadastro, não de lotação dele. */
export const MSG_SEM_GERENCIA_ATIVA = 'Não há nenhuma gerência ativa para receber o evento.';
export const MSG_SETOR_CARREGANDO = 'Espere o setor do evento carregar.';
export const MSG_SETOR_NAO_CARREGOU = 'Não foi possível carregar os setores. Use "Tentar de novo".';

/**
 * Os setores onde a pessoa pode criar o evento sem projeto, e em que pé está a carga deles (o `/me` para quem tem
 * vínculos, as gerências ativas para o superusuário). Só depois de `pronto` a lista vazia quer dizer "sem setor".
 */
export interface SetoresDoEvento {
  estado: 'carregando' | 'erro' | 'pronto';
  lista: readonly Setor[];
  /** O motivo da falha (estado `erro`). */
  erro: string;
  /** O que dizer quando a lista pronta veio vazia (a de quem tem vínculos e a do superusuário são diferentes). */
  semSetor: string;
  /** Tenta carregar de novo; devolve se carregou. */
  recarregar: () => Promise<boolean>;
}

/**
 * Por que o evento sem projeto ainda não tem setor para ir (o texto da tela), ou null se tem. Carregando e falha
 * não são "sem setor": a pessoa espera ou tenta de novo, e não é mandada pedir lotação.
 */
export function motivoDoSetor(setores: SetoresDoEvento, dados: Pick<FormDataType, 'gerencia'>): string | null {
  if (setores.estado === 'carregando') return MSG_SETOR_CARREGANDO;
  if (setores.estado === 'erro') return MSG_SETOR_NAO_CARREGOU;
  if (setorDoEvento(dados, setores.lista) !== null) return null;
  return setores.lista.length === 0 ? setores.semSetor : MSG_ESCOLHA_O_SETOR;
}

/**
 * O que o leitor de tela ouve quando o tipo passa de uma classe à outra: a tela troca campos que a pessoa não vê
 * mudar. Sem projeto, diz também de qual setor é o evento (ou que ela escolhe, havendo vários).
 */
export function avisoDaTrocaDeTipo(paraSemProjeto: boolean, setores: SetoresDoEvento): string {
  if (!paraSemProjeto) return 'Projeto, Nº da formação, Formadores e Coordenador voltaram ao formulário.';
  const doSetor = avisoDoSetor(setores);
  return `Este tipo de evento não tem projeto, por isso não pede Nº da formação, Formadores nem Coordenador.${doSetor ? ` ${doSetor}` : ''}`;
}

/** De qual setor é o evento sem projeto (ou que a pessoa escolhe); vazio enquanto não há setor a dizer. */
export function avisoDoSetor(setores: SetoresDoEvento): string {
  const [unico] = setores.lista;
  if (setores.lista.length === 1 && unico) return `Este evento será do setor ${unico.rotulo}.`;
  return setores.lista.length > 1 ? 'Escolha o setor.' : '';
}

/**
 * Decisão de 21/12/2026: o evento só pode ir sem formador neste par de projeto e tipo. Os nomes se comparam por
 * igualdade exata, sem acento, sem maiúscula e sem espaço sobrando (como o servidor compara o nome do tipo):
 * as séries "Gestão Escolar 1" a "Gestão Escolar 9" NÃO entram. Para ampliar a regra, acrescente o nome aqui.
 */
export const PROJETOS_SEM_FORMADOR = ['Gestão Escolar'];
export const TIPOS_SEM_FORMADOR = ['Acompanhamento'];

const nomeNormalizado = (nome: string): string =>
  nome.normalize('NFKD').replace(/\p{M}/gu, '').replace(/\s+/gu, ' ').trim().toLowerCase();
const PROJETOS_SEM_FORMADOR_NORMALIZADOS = new Set(PROJETOS_SEM_FORMADOR.map(nomeNormalizado));
const TIPOS_SEM_FORMADOR_NORMALIZADOS = new Set(TIPOS_SEM_FORMADOR.map(nomeNormalizado));

type ComNome = { label: string } | null | undefined;

/** O que a regra do "formador opcional" lê do evento (as duas telas têm estes campos). */
interface ParaFormadorOpcional {
  projeto: ComNome;
  projeto_2: ComNome;
  tipoEvento: ComNome;
  formadores: readonly unknown[];
  coordenadorAcompanha: boolean | null;
}

/**
 * Projeto e tipo deste evento dispensam o formador? Num combo "A + B" os dois projetos têm de ser da lista;
 * a tela não compara id, que muda entre ambientes.
 */
export function formadorOpcionalDo(dados: Pick<ParaFormadorOpcional, 'projeto' | 'projeto_2' | 'tipoEvento'>): boolean {
  const { projeto, projeto_2, tipoEvento } = dados;
  if (!projeto || !tipoEvento) return false;
  return (
    [projeto, projeto_2].every((p) => !p || PROJETOS_SEM_FORMADOR_NORMALIZADOS.has(nomeNormalizado(p.label))) &&
    TIPOS_SEM_FORMADOR_NORMALIZADOS.has(nomeNormalizado(tipoEvento.label))
  );
}

/**
 * "O coordenador responsável vai acompanhar?" como vale: a resposta da pessoa ou, onde o formador é opcional e não
 * há nenhum, Sim (para a agenda do coordenador ser conferida, RD-01). Não é guardado: com a regra fora ou com
 * formador, volta a ser "sem resposta" sozinho. null = a pessoa ainda precisa responder.
 */
export function acompanhaDoEvento(dados: ParaFormadorOpcional): boolean | null {
  if (dados.coordenadorAcompanha !== null) return dados.coordenadorAcompanha;
  return formadorOpcionalDo(dados) && dados.formadores.length === 0 ? true : null;
}

/**
 * A lista de formadores esvaziou onde ele é opcional: o "Não" dado quando havia formador não vale sem ele, e a
 * resposta volta a ser a automática (a pessoa muda se quiser). Nos demais casos a resposta fica como estava.
 */
export function acompanhaAoMudarFormadores(dados: ParaFormadorOpcional, novos: readonly unknown[]): boolean | null {
  const esvaziou = novos.length === 0 && dados.formadores.length > 0;
  return esvaziou && dados.coordenadorAcompanha === false && formadorOpcionalDo(dados) ? null : dados.coordenadorAcompanha;
}

/** A ajuda do campo Formadores onde ele é opcional e está vazio (descrição acessível do campo); null nos demais casos. */
export const AJUDA_SEM_FORMADOR = 'Opcional neste evento. Sem formador, o coordenador acompanha e a agenda dele é conferida.';
export const AJUDA_SEM_FORMADOR_NEM_COORDENADOR = 'Opcional neste evento. Sem formador e sem o coordenador responsável acompanhando, a agenda dele não é conferida.';
/** O texto da ajuda dos Formadores; null com formador ou onde ele é obrigatório. */
export function ajudaDosFormadoresDo(dados: ParaFormadorOpcional): string | null {
  if (!formadorOpcionalDo(dados) || dados.formadores.length > 0) return null;
  return acompanhaDoEvento(dados) === false ? AJUDA_SEM_FORMADOR_NEM_COORDENADOR : AJUDA_SEM_FORMADOR;
}

/** Formadores que podem ser avaliados (função Formador sem a função Coordenador). */
export function formadoresAvaliaveisDo(dados: EventoDeUmHorario): ParticipantType[] {
  return dados.formadores.filter((f) => f.avaliavel);
}

/**
 * "Você pretende avaliar o formador?" só quando a gerência do projeto pergunta e há formador
 * avaliável. Mesma regra do backend.
 */
export function perguntaAvaliarDo(dados: EventoDeUmHorario): boolean {
  return dados.projeto?.pergunta_avaliar_formador !== false && formadoresAvaliaveisDo(dados).length > 0;
}

/** Coordenador responsável: o 1º escolhido; sem escolha, quem cria (se o backend aceita o vazio no projeto). */
export function responsavelDo(dados: EventoDeUmHorario, me: QuemCria | null): QuemCria | null {
  const [primeiro] = dados.coordenadores;
  if (primeiro) {
    return { id: primeiro.id, nome: primeiro.label };
  }
  return dados.projeto?.responsavel_padrao === true && me ? me : null;
}

/** Os coordenadores além do responsável (do 2º em diante), na ordem de escolha. */
export function coordenadoresExtrasDo(dados: EventoDeUmHorario): CoordenadorItem[] {
  return dados.coordenadores.slice(1);
}

/**
 * Quem entra na checagem de disponibilidade. Espelha o backend: todos os formadores e os
 * coordenadores além do responsável (decisão do dono, 03/11/2026); o responsável só se vai
 * acompanhar (05/10/2026). Deduplicado por id (o responsável pode estar também na lista de
 * formadores; sem dedup a mesma pessoa seria checada 2x). A Nova Solicitação e a Edição usam esta regra.
 */
export function participantesDaAgenda(
  responsavel: QuemCria | null,
  acompanha: boolean,
  formadores: ParticipantType[],
  coordenadoresExtras: ParticipantType[],
): PreviewParticipant[] {
  const nome = (p: ParticipantType): string => p.label || p.name || `#${p.id}`;
  const lista: PreviewParticipant[] = [
    ...(acompanha && responsavel ? [{ id: responsavel.id, nome: responsavel.nome, criador: false }] : []),
    ...formadores.map((f) => ({ id: f.id, nome: nome(f), criador: false })),
    ...coordenadoresExtras.map((c) => ({ id: c.id, nome: nome(c), criador: false })),
  ];
  const vistos = new Set<ID>();
  return lista.filter((p) => (vistos.has(p.id) ? false : (vistos.add(p.id), true)));
}

/** `participantesDaAgenda` do evento de um horário da Nova Solicitação. */
export function participantesDo(dados: EventoDeUmHorario, me: QuemCria | null, soSemProjeto = false): PreviewParticipant[] {
  // Evento sem projeto (1ª versão): só quem cria participa, e ele ocupa a agenda.
  if (ehSemProjetoDoCartao(dados, soSemProjeto)) return me ? [{ id: me.id, nome: me.nome, criador: false }] : [];
  return participantesDaAgenda(
    responsavelDo(dados, me),
    acompanhaDoEvento(dados) === true,
    dados.formadores,
    coordenadoresExtrasDo(dados),
  );
}

/** O horário continua como nasceu (nada preenchido): "Remover horário" não pergunta. */
export function horarioEstaEmBranco(horario: Horario): boolean {
  return JSON.stringify(horario) === JSON.stringify(horarioEmBranco(horario.chave));
}

/**
 * O evento continua como nasceu (nada preenchido, em nenhum horário): "Remover" não pergunta e sair
 * não conta ele.
 */
export function estaEmBranco(dados: FormDataType): boolean {
  const { horarios, ...doEvento } = dados;
  const { horarios: _horarios, ...doEventoEmBranco } = FORM_INICIAL;
  return JSON.stringify(doEvento) === JSON.stringify(doEventoEmBranco) && horarios.every(horarioEstaEmBranco);
}

/** Chave do erro no servidor → campo do Form do cartão, quando o nome não é o mesmo. */
const CAMPO_DO_SERVIDOR: Record<string, string> = {
  // O combo é um campo só na tela.
  projeto_2: 'projeto',
  tipo_evento: 'tipoEvento',
  coordenador: 'coordenadores',
  coord_acompanha_ids: 'coordenadores',
  coord_acompanha_emails: 'coordenadores',
  extra_participants: 'formadores',
  formador_ids: 'formadores',
  coordenador_acompanha: 'coordenadorAcompanha',
  pretende_avaliar_formador: 'pretendeAvaliar',
  formador_avaliado: 'formadorAvaliado',
};

/** Erro do horário: vai ao DateTimeRange (fora do Form). */
const CHAVES_DO_HORARIO = new Set(['inicio', 'fim']);

/** As mensagens de um valor de `errors` (texto, lista ou dicionário aninhado), na ordem. */
export function mensagensDe(valor: unknown): string[] {
  if (typeof valor === 'string') return [valor];
  if (Array.isArray(valor)) return valor.flatMap(mensagensDe);
  if (valor && typeof valor === 'object') return Object.values(valor).flatMap(mensagensDe);
  return [];
}

/** O erro de um evento recusado pelo servidor, já repartido por onde a tela o mostra. */
export interface ErrosDoServidor {
  /** Campo do Form → mensagens. */
  campos: Record<string, string[]>;
  /** Mensagens do horário (`inicio`/`fim`). */
  horario: string[];
  /** O que não é de um campo à vista (`non_field_errors` e o que não casa): vai ao topo do cartão. */
  topo: string[];
}

/**
 * Reparte o `errors` de um evento do 400 do lote. `campoNaTela` diz se o campo do Form está à vista
 * agora (a pergunta de avaliar só aparece quando se aplica); campo escondido vai para o topo.
 */
export function separarErrosDoServidor(
  errors: Record<string, unknown>,
  campoNaTela: (campo: string) => boolean,
): ErrosDoServidor {
  const separados: ErrosDoServidor = { campos: {}, horario: [], topo: [] };
  for (const [chave, valor] of Object.entries(errors)) {
    const mensagens = mensagensDe(valor);
    if (mensagens.length === 0) continue;
    if (CHAVES_DO_HORARIO.has(chave)) {
      separados.horario.push(...mensagens);
      continue;
    }
    const campo = CAMPO_DO_SERVIDOR[chave] ?? chave;
    if (chave !== 'non_field_errors' && campoNaTela(campo)) {
      separados.campos[campo] = [...(separados.campos[campo] ?? []), ...mensagens];
    } else {
      separados.topo.push(...mensagens);
    }
  }
  return separados;
}
