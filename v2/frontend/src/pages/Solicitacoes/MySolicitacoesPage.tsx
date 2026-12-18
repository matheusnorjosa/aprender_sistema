/**
 * MySolicitacoesPage - A lista de "Meus Eventos" (14/12/2026), no lugar de Minhas Solicitações e da antiga
 * Meus Eventos. O título e o botão "Nova Solicitação" são de `MeusEventosPage`.
 *
 * - `GET /api/me/events/`: o que a pessoa criou, o em que é responsável ou participa e, para Gerente e
 *   Apoio, o do setor. A coluna "Meu papel" diz por quê. Busca e filtro de status sobre a lista toda.
 * - Editar e Excluir só onde o servidor manda `acoes` (criou ou é a responsável) e permite.
 * - Reprovada por decisão de pessoa (17/12/2026): "Ver motivo" lê o motivo de quem reprovou, e "Corrigir e reenviar"
 *   (só de quem criou ou é a responsável, `acoes.pode_reenviar`) leva à edição, que salva e reenvia para aprovação.
 * - Tabela sem rolagem horizontal (ResponsiveTable), paginada no servidor.
 */

import { useState, useEffect, useCallback, useMemo, useRef, ChangeEvent, JSX } from 'react';
import { Link, useNavigate } from 'react-router';
// antd - direct imports for tree-shaking (Issue #424)
import Select from 'antd/es/select';
import Input from 'antd/es/input';
import Space from 'antd/es/space';
import Button from 'antd/es/button';
import Tag from 'antd/es/tag';
import Typography from 'antd/es/typography';
import message from 'antd/es/message';
import Modal from 'antd/es/modal';
import Grid from 'antd/es/grid';
import theme from 'antd/es/theme';
import type { TablePaginationConfig } from 'antd/es/table';
// icons - direct imports for tree-shaking (Issue #425)
import SearchOutlined from '@ant-design/icons/SearchOutlined';
import EditOutlined from '@ant-design/icons/EditOutlined';
import DeleteOutlined from '@ant-design/icons/DeleteOutlined';
import InfoCircleOutlined from '@ant-design/icons/InfoCircleOutlined';
import RedoOutlined from '@ant-design/icons/RedoOutlined';

import { getMyEvents, type MeEvent, type MeuPapel } from '../../api/me';
import { deleteSolicitacao } from '../../api/solicitacoes';
import { MeetLink } from '../../components/MeetLink';
import ResponsiveTable, { VISIVEL_A_PARTIR, type ColunaResponsiva } from '../../components/ResponsiveTable';
import { AcoesLinha, larguraAcoesLinha, type AcaoDaLinha } from '../../components/AcoesLinha';
import { useAcesso } from '../../contexts/AcessoContext';
import type { ID, Solicitacao, SolicitacaoStatus, FluxoType, GCalStatus } from '../../types';
import { coordenadoresTexto, extrasNomes, formadoresNomes } from '../../utils/participants';
import { formatFortaleza } from '../../utils/datetime';
import { etiquetaSemProjeto, rotuloDoProjeto } from '../../utils/semProjeto';
import { TEXTO_DA_TAG } from '../../components/textoDaTag';
import {
  MOTIVO_NAO_PUBLICAVEL,
  MSG_CANCELADO_NA_AGENDA,
  QUEM_PUBLICA,
  confirmacaoDeExcluirNoGoogle,
  estaNoGoogle,
  excluirMarcaCancelado,
  gcalRowActions,
  motivoNaoPublicavel,
  resumoDoEvento,
} from '../../utils/gcalRowActions';

const { Text, Paragraph } = Typography;

// Cores de preset que passam no AA (components/textoDaTag.ts): blue e red; o resto fica neutro.
const COR_DO_CANCELADO = { processing: 'blue', error: 'red', default: undefined, success: undefined } as const;

/** O que Editar, Excluir e os motivos leem de uma linha. */
type LinhaDeAcoes = Pick<
  Solicitacao,
  | 'status'
  | 'fluxo'
  | 'fim'
  | 'gcal_status'
  | 'external_event_id'
  | 'publicado_fora_do_sistema'
  | 'cancelado_na_agenda'
  | 'exclui_marcando_cancelado'
  | 'pode_tirar_do_google'
  | 'pode_excluir'
  | 'motivo_de_nao_excluir'
  | 'pode_reenviar'
>;

/** "Cancelado na agenda", "Cancelando…" ou "Erro ao cancelar" (a mesma regra de gcalRowActions). */
function EtiquetaDoCancelado({ record }: { record: MeEvent }): JSX.Element {
  const { tag } = gcalRowActions(
    { gcal_status: record.gcal_status, external_event_id: null, cancelado_na_agenda: true },
    { ready: true },
  );
  const cor = COR_DO_CANCELADO[tag.color];
  return (
    // A coluna Status tem largura fixa: a etiqueta quebra linha em vez de passar por baixo de Ações (revisão da rodada 6).
    <Tag {...(cor ? { color: cor } : {})} style={{ whiteSpace: 'normal', marginInlineEnd: 0 }}>
      {tag.label}
    </Tag>
  );
}

/** Status colors */
const STATUS_COLORS: Record<SolicitacaoStatus, string> = {
  pendente: 'orange',
  aprovado: 'green',
  reprovado: 'red',
};

/** Status labels */
const STATUS_LABELS: Record<SolicitacaoStatus, string> = {
  pendente: 'Pendente',
  aprovado: 'Aprovado',
  reprovado: 'Reprovado',
};

/** Tamanho de página padrão; 100 é o limite que a tela oferece. */
const PAGE_SIZE = 20;
/** Espera depois da última letra antes de buscar (uma requisição por termo, não por letra). */
const ESPERA_BUSCA_MS = 350;

/** Por que o evento está na lista. */
const ROTULO_DO_PAPEL: Record<MeuPapel, string> = {
  criei: 'Criei',
  criei_participo: 'Criei e participo',
  responsavel: 'Sou o responsável',
  participo: 'Participo',
  setor: 'Do setor',
};

/** API error response type */
interface ApiErrorResponse {
  response?: {
    data?: {
      detail?: string;
    };
  };
  status?: number;
  message?: string;
}

/** Excluir dos dois lados: o Controle e o DAT (Pré-agenda) ou o Apoio que publica. */
const PECA_QUE_EXCLUAM =
  'peça ao Controle ou ao DAT (no Fluir e na Gestão Escolar, também ao Apoio de Coordenação) que exclua o evento';

/** Quem a linha representa: a data e o município ("Editar: 10/05/2026 · Crato"). */
function nomeDoEvento(record: MeEvent): string {
  return `${formatFortaleza(record.inicio, 'DD/MM/YYYY')} · ${record.municipio_nome || 'sem município'}`;
}

/**
 * O que a dona pode fazer na linha e, quando não pode, por quê (texto visível por um botão, e não
 * só no Tooltip de um botão desabilitado, que o teclado e o toque não alcançam). As regras são as
 * de sempre: editar se não estiver publicado no GCal e não estiver reprovado (a reprovada por decisão de pessoa
 * se corrige e se reenvia: `pode_reenviar`, do servidor); excluir, no fluxo
 * SUPER, só enquanto pendente. Evento no Google Agenda pela planilha (`publicado_fora_do_sistema`)
 * conta como publicado: mudar aqui deixaria a agenda com o dado antigo, e ele não se exclui.
 * Evento que o sistema pôs (ou pode ter posto) no Google (`estaNoGoogle`) se exclui só por quem
 * também pode tirá-lo de lá (`pode_tirar_do_google`): a exclusão tira dos dois lados. Em ERROR a
 * edição continua aberta; o motivo, então, fala só da exclusão. O resto quem sabe é o servidor
 * (`pode_excluir`): a solicitação que já teve decisão registrada não se exclui, em qualquer fluxo (o
 * NAO_SUPER sem compra também vai para aprovação, 03/11/2026).
 */
function permissoesDaLinha(record: LinhaDeAcoes): { podeEditar: boolean; podeExcluir: boolean; motivos: string[] } {
  const naPlanilha = record.publicado_fora_do_sistema === true;
  // CON-08: cancelado na agenda vem antes de tudo. Os ramos de baixo mandariam pedir que tire do Google,
  // o que o servidor recusa na linha cancelada.
  const cancelado = record.cancelado_na_agenda === true;
  const isPublished = naPlanilha || record.gcal_status === ('PUBLISHED' as GCalStatus);
  const noGoogle = estaNoGoogle(record);
  const podeTirarDoGoogle = record.pode_tirar_do_google === true;
  // CON-08 (decisão do dono de 23/11): o Excluir de formação não tira do Google, marca "(CANCELADO) ".
  const marcaCancelado = excluirMarcaCancelado(record);
  const isSuper = record.fluxo === ('SUPER' as FluxoType);
  const superForaDePendente = isSuper && record.status !== 'pendente';
  const podeEditar = !cancelado && !isPublished && (record.status !== 'reprovado' || record.pode_reenviar === true);
  const deduzido = !naPlanilha && (!noGoogle || podeTirarDoGoogle) && !superForaDePendente;
  const podeExcluir = deduzido && record.pode_excluir !== false;
  const motivos: string[] = [];
  if (cancelado) {
    motivos.push(MSG_CANCELADO_NA_AGENDA);
    // Revisão da rodada 2: sem poder tirar do Google, o botão também pergunta "nem excluir". Só se indica quem
    // exclui no aprovado de hoje em diante (Publicar na agenda não lista o resto); a decisão registrada e a SUPER
    // têm o motivo abaixo.
    if (noGoogle && !podeTirarDoGoogle && !superForaDePendente) {
      const passou = Boolean(record.fim) && Date.parse(record.fim) < Date.now();
      motivos.push(
        record.status === 'aprovado' && !passou
          ? `Para excluir, ${PECA_QUE_EXCLUAM} (${
              // Chave desligada e o Cancelar que falhou: o Excluir tira o evento do Google (revisão da rodada 1).
              marcaCancelado ? 'ele sai do sistema e fica no Google Agenda com (CANCELADO) no título' : 'ele sai do sistema e do Google Agenda'
            }). Se não der, fale com a administração do sistema.`
          : 'Para excluir, fale com a administração do sistema.'
      );
    }
  } else if (naPlanilha) {
    // Não foi o sistema que publicou: não há publicação para cancelar aqui.
    motivos.push(
      `Este evento ${MOTIVO_NAO_PUBLICAVEL.publicado_fora_do_sistema}; mudar aqui não muda a agenda. Para mudar, peça a ${QUEM_PUBLICA}.`
    );
  } else if (isPublished && !podeTirarDoGoogle) {
    // A Apoio, em Publicar na agenda, tira só do Google ("Tirar só do Google") ou exclui dos dois
    // lados ("Excluir"), e só no aprovado, com id e de hoje em diante; mas só na gerência em que é
    // Apoio vigente e publica (desde 14/12/2026, Fluir e Gestão Escolar). Controle e DAT tiram do
    // Google qualquer publicado com id ("Remover do Google", na Pré-agenda).
    // A SUPER fora de pendente não volta a se excluir: o motivo dela (abaixo) dá a saída.
    // Excluir não se promete: a tela não sabe se a solicitação já passou por uma aprovação
    // (AuditLog APPROVE ou `aprovada_como_super`, que a troca de fluxo do projeto deixa em
    // NAO_SUPER), e o servidor recusa excluir essa, aqui e na tela do Apoio (`motivo_que_impede_excluir`).
    // O texto não fala em "já passou por uma aprovação": ao lado da etiqueta "Aprovado", a pessoa
    // leria que excluir é impossível; diz só a saída se nem lá der.
    const apoioConsegueTirar =
      record.status === 'aprovado' &&
      Boolean(record.external_event_id) &&
      motivoNaoPublicavel(record) !== 'evento_passado';
    if (!apoioConsegueTirar) {
      motivos.push(
        'Este evento já está no Google Agenda e não dá para editá-lo nem excluí-lo aqui. Para mudar, fale com a administração do sistema.'
      );
    } else if (superForaDePendente) {
      motivos.push(
        `Este evento já está no Google Agenda. Para editar, peça a ${QUEM_PUBLICA} que tire o evento só do Google; depois disso, você consegue editar aqui.`
      );
    } else {
      motivos.push(
        `Este evento já está no Google Agenda. Para editar, peça a ${QUEM_PUBLICA} que tire o evento só do Google; depois disso, você consegue editar aqui. Para excluir, ${PECA_QUE_EXCLUAM} (${
          marcaCancelado
            ? 'ele sai do sistema e fica no Google Agenda com (CANCELADO) no título'
            : 'ele sai do Google e do sistema'
        }). Se não der, fale com a administração do sistema.`
      );
    }
  } else if (isPublished) {
    // Publicar na agenda só lista aprovado de hoje em diante e só tira do Google com o id; evento
    // passado não volta para o Google, então tirá-lo de lá para editar não tem volta.
    const consegueTirar =
      record.status === 'aprovado' &&
      Boolean(record.external_event_id) &&
      motivoNaoPublicavel(record) !== 'evento_passado';
    motivos.push(
      consegueTirar
        ? 'Este evento já está no Google Agenda: para editar, tire-o do Google antes, na tela Publicar na agenda ou na Pré-agenda; depois disso, você consegue editar aqui.'
        : 'Este evento já está no Google Agenda e não dá para editá-lo aqui. Para mudar, fale com a administração do sistema.'
    );
  } else if (noGoogle && !podeTirarDoGoogle && !superForaDePendente) {
    // ERROR: a publicação deu erro, mas o evento pode estar no Google; excluir aqui o tiraria de lá (o de
    // formação ficaria lá com "(CANCELADO) ").
    // Tiram do Google um ERROR com id e aprovado (as duas telas só listam 'aprovado'): a Apoio que publica, em
    // Publicar na agenda, de hoje em diante (gcalRowActions), e Controle e DAT, na Pré-agenda, também o que já
    // terminou ("Remover do Google Agenda", desde a revisão da rodada 5). Sem id, nenhuma tela tira. A SUPER fora de
    // pendente não chega aqui: tirar do Google não devolve a exclusão a ela, e o motivo dela (abaixo) já dá a saída.
    // Depois de tirado, o servidor ainda recusa excluir o que teve decisão: a exclusão não se promete.
    const controleConsegueTirar = record.status === 'aprovado' && Boolean(record.external_event_id);
    const apoioConsegueTirar = controleConsegueTirar && motivoNaoPublicavel(record) !== 'evento_passado';
    const saida = apoioConsegueTirar
      ? `Para excluir, peça a ${QUEM_PUBLICA} que tire o evento só do Google; depois disso, exclua aqui. Se não der, fale com a administração do sistema.`
      : controleConsegueTirar
        ? 'Para excluir, peça ao Controle ou ao DAT, na Pré-agenda, que remova o evento do Google Agenda; depois disso, exclua aqui. Se não der, fale com a administração do sistema.'
        : 'Para excluir, fale com a administração do sistema.';
    const efeito = marcaCancelado
      ? 'excluir aqui também o marcaria como cancelado lá, com (CANCELADO) no título'
      : 'excluir aqui também o tiraria de lá';
    motivos.push(`Este evento pode estar no Google Agenda, e ${efeito}. ${saida}`);
  } else if (record.status === 'reprovado') {
    motivos.push(
      'Solicitações reprovadas só se corrigem quando a reprovação foi decisão de uma pessoa; esta não foi. Crie uma nova solicitação se necessário.'
    );
  }
  // O servidor recusa o que a tela não deduz (decisão registrada, sincronização com o Google em
  // andamento): o motivo vem dele; sem motivo, o texto da decisão registrada.
  if (deduzido && !podeExcluir) {
    motivos.push(
      record.motivo_de_nao_excluir ??
        `Já houve decisão sobre esta solicitação e ela não pode ser excluída. Para tirá-la, ${
          record.status === 'pendente' ? 'peça a reprovação a quem aprova' : 'fale com a administração do sistema'
        }.`
    );
  }
  // Cancelar a publicação não devolve a exclusão a uma SUPER que já saiu de pendente.
  if (superForaDePendente) {
    motivos.push(
      'Solicitações do fluxo Superintendência só podem ser excluídas enquanto estão pendentes. Para tirar o evento, fale com a administração do sistema.'
    );
  }
  return { podeEditar, podeExcluir, motivos };
}

export default function MySolicitacoesPage(): JSX.Element {
  const navigate = useNavigate();
  // Editar leva a /solicitacoes/:id/editar: o botão segue a policy da rota.
  const { caps } = useAcesso();
  const podeAbrirEdicao = caps.canCreateSolicitation || caps.canCreateSolicitationWithoutProject || caps.canManageAdminRegistries;
  // Publicar leva à tela de publicação (é lá que se conecta a conta Google): o link segue a policy da rota.
  const abrePublicacao = caps.canPublishSetorSolicitacao || caps.canCreateSolicitationWithoutProject;
  const [loading, setLoading] = useState<boolean>(false);
  const [rows, setRows] = useState<MeEvent[]>([]);
  const [total, setTotal] = useState<number>(0);
  // Falha ao carregar: o motivo e "Tentar de novo" no lugar das linhas (não as da carga anterior).
  const [erro, setErro] = useState<string | null>(null);
  // Paginação no servidor: antes a tela recebia as 100 primeiras e paginava no cliente.
  const [page, setPage] = useState<number>(1);
  const [pageSize, setPageSize] = useState<number>(PAGE_SIZE);
  // Celular (< 576 px): as ações vão todas para o menu "Mais ações". A coluna Projeto sobe para a linha
  // expandida abaixo de `md` (768 px).
  const telas = Grid.useBreakpoint();
  const acoesCompactas = !telas.sm;
  const semColunaProjeto = !telas.md;
  const { token } = theme.useToken();
  const listaRef = useRef<HTMLElement>(null);

  const [statusFilter, setStatusFilter] = useState<SolicitacaoStatus | ''>(''); // '' = Todas
  const [searchTerm, setSearchTerm] = useState<string>('');
  // O termo que vai ao servidor: o digitado, depois de a pessoa parar de digitar.
  const [termoBuscado, setTermoBuscado] = useState<string>('');
  // A última carga vence: uma resposta antiga não substitui a lista do filtro atual.
  const seqRef = useRef(0);

  useEffect(() => {
    const espera = setTimeout(() => setTermoBuscado(searchTerm), ESPERA_BUSCA_MS);
    return () => clearTimeout(espera);
  }, [searchTerm]);

  const loadData = useCallback(async (): Promise<void> => {
    const seq = ++seqRef.current;
    try {
      setLoading(true);
      const data = await getMyEvents({
        page,
        page_size: pageSize,
        ...(statusFilter ? { status: statusFilter } : {}),
        ...(termoBuscado ? { q: termoBuscado } : {}),
      });
      if (seq !== seqRef.current) return;
      setRows(data.results);
      setTotal(data.count);
      setErro(null);
    } catch (error) {
      if (seq !== seqRef.current) return;
      // A página deixou de existir (ex.: o último item dela foi excluído): volta uma.
      if ((error as ApiErrorResponse).status === 404 && page > 1) {
        setPage((p) => Math.max(1, p - 1));
        return;
      }
      setErro((error as Error).message || 'Tente de novo em instantes.');
    } finally {
      if (seq === seqRef.current) setLoading(false);
    }
  }, [statusFilter, termoBuscado, page, pageSize]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleTableChange = (pagination: TablePaginationConfig): void => {
    const novoTamanho = pagination.pageSize ?? pageSize;
    setPage(novoTamanho !== pageSize ? 1 : (pagination.current ?? 1));
    setPageSize(novoTamanho);
  };

  const handleDelete = useCallback(async (id: ID): Promise<boolean> => {
    try {
      const aviso = await deleteSolicitacao(id);
      // P5: excluída, mas o servidor tem algo a dizer (o evento cancelado na agenda não foi achado no Google).
      if (aviso) message.warning(aviso);
      else message.success('Solicitação excluída com sucesso!');
      void loadData();
      return true;
    } catch (error) {
      const apiErr = error as ApiErrorResponse;
      if (apiErr.response?.data?.detail) {
        message.error(apiErr.response.data.detail);
      } else {
        message.error('Erro ao excluir solicitação: ' + (error as Error).message);
      }
      return false;
    }
  }, [loadData]);

  // Ação destrutiva: cita a solicitação e começa no Cancelar (ux-principios).
  const confirmarExclusao = useCallback((record: MeEvent & LinhaDeAcoes): void => {
    let excluiu = false;
    Modal.confirm({
      ...(estaNoGoogle(record)
        ? confirmacaoDeExcluirNoGoogle(record)
        : { title: 'Excluir solicitação?', content: `${resumoDoEvento(record)}. Esta ação não pode ser desfeita.` }),
      okText: 'Sim, excluir',
      okType: 'danger',
      cancelText: 'Cancelar',
      autoFocusButton: 'cancel',
      onOk: async () => {
        excluiu = await handleDelete(record.id);
      },
      // A linha (e o botão que tinha o foco) sai. O rc-dialog devolve o foco a esse botão ao fim da
      // animação de saída, antes do afterClose: só aqui o foco vai para a lista, e não para o body.
      afterClose: () => {
        if (excluiu) listaRef.current?.focus();
      },
    });
  }, [handleDelete]);

  // A coluna de ações só existe quando há linha que a pessoa criou ou responde.
  const temAcoes = rows.some((evento) => evento.acoes !== null);

  // O motivo de quem reprovou, em texto corrido (o servidor limita a 500 caracteres): um diálogo, não a célula.
  const verMotivo = useCallback((motivo: string): void => {
    Modal.info({
      title: 'Motivo da reprovação',
      content: <Paragraph className="whitespace-pre-wrap break-words mb-0">{motivo}</Paragraph>,
      okText: 'Entendi',
    });
  }, []);

  // Sem rolagem horizontal (padrão responsivo): sempre na linha a data, o status e as ações; o
  // município também (no celular, junto da data). O resto sobe por largura e, abaixo dela, vai
  // para a linha expandida.
  const columns: ColunaResponsiva<MeEvent>[] = useMemo(() => [
    {
      title: 'Data e horário',
      dataIndex: 'inicio',
      key: 'inicio',
      // No celular, a coluna leva também o município: fica com a largura que sobra.
      ...(acoesCompactas ? {} : { width: 116 }),
      render: (_, record) => (
        <>
          {formatFortaleza(record.inicio, 'DD/MM/YYYY')}
          <br />
          <Text type="secondary">
            {`${formatFortaleza(record.inicio, 'HH:mm')} – ${formatFortaleza(record.fim, 'HH:mm')}`}
          </Text>
          {acoesCompactas ? (
            <>
              <br />
              <Text className="min-w-0 max-w-full break-words">{record.municipio_nome || '-'}</Text>
            </>
          ) : null}
          {/* Evento sem projeto: o setor fica à vista sem abrir a linha, já que a coluna Projeto não cabe. */}
          {semColunaProjeto && etiquetaSemProjeto(record) ? (
            <>
              <br />
              <Text type="secondary" className="min-w-0 max-w-full break-words">{etiquetaSemProjeto(record)}</Text>
            </>
          ) : null}
        </>
      ),
    },
    {
      title: 'Município',
      dataIndex: 'municipio_nome',
      key: 'municipio',
      responsive: VISIVEL_A_PARTIR.sm,
      render: (_, record) => <Text className="min-w-0 max-w-full break-words">{record.municipio_nome || '-'}</Text>,
    },
    {
      title: 'Projeto',
      dataIndex: 'projeto_nome',
      key: 'projeto',
      responsive: VISIVEL_A_PARTIR.md,
      // Quebra linha: cortado, o setor de "Sem projeto (setor)" sumia entre 1280 e 1440 px.
      render: (_, record) => <Text className="min-w-0 max-w-full break-words">{rotuloDoProjeto(record)}</Text>,
    },
    {
      title: 'Tipo',
      dataIndex: 'tipo_evento_nome',
      key: 'tipo_evento',
      responsive: VISIVEL_A_PARTIR.xxl,
      ellipsis: true,
      render: (_, record) => record.tipo_evento_nome || '-',
    },
    {
      title: 'Local',
      dataIndex: 'local',
      key: 'local',
      responsive: VISIVEL_A_PARTIR.xl,
      ellipsis: true,
      render: (_, record) => (record.is_online ? <Tag color="blue">Online</Tag> : record.local || '-'),
    },
    {
      title: 'Formadores',
      dataIndex: 'participantes',
      key: 'formadores',
      responsive: VISIVEL_A_PARTIR.xl,
      // Nome do formador (inclui convidados "que saíram" via guest_nome — sem FK). Ver utils/participants.
      render: (_, record) => formadoresNomes(record.participantes) || '-',
      ellipsis: true,
    },
    {
      title: 'Coordenador(es)',
      dataIndex: 'coordenador_nome',
      key: 'coordenadores',
      responsive: VISIVEL_A_PARTIR.xl,
      // 03/11/2026: o responsável e os extras (COORD_ACOMPANHA). Ver utils/participants.
      render: (_, record) => coordenadoresTexto(record.coordenador_nome, extrasNomes(record.participantes)) || '-',
      ellipsis: true,
    },
    {
      title: 'Meu papel',
      dataIndex: 'meu_papel',
      key: 'meu_papel',
      responsive: VISIVEL_A_PARTIR.sm,
      width: 104,
      render: (_, record) => ROTULO_DO_PAPEL[record.meu_papel],
    },
    {
      title: 'Status',
      dataIndex: 'status',
      key: 'status',
      width: 104,
      render: (_, record) => (
        <Space direction="vertical" size={4}>
          <Tag
            color={STATUS_COLORS[record.status]}
            style={{ marginInlineEnd: 0, color: TEXTO_DA_TAG[STATUS_COLORS[record.status]] }}
          >
            {STATUS_LABELS[record.status] || record.status}
          </Tag>
          {record.cancelado_na_agenda ? (
            // Pelo estado, como em Publicar na agenda: "Cancelado" só depois que o Google confirmou.
            <EtiquetaDoCancelado record={record} />
          ) : record.publicado_fora_do_sistema || record.gcal_status === ('PUBLISHED' as GCalStatus) ? (
            <Tag color="blue" style={{ marginInlineEnd: 0 }}>Na agenda</Tag>
          ) : null}
          {record.status === 'reprovado' && record.motivo_reprovacao ? (
            // Alvo de 40px de altura, como o resto dos controles novos; o texto do motivo vai num diálogo.
            <Button
              type="link"
              className="h-10 px-0"
              aria-label={`Ver o motivo da reprovação: ${nomeDoEvento(record)}`}
              onClick={() => verMotivo(record.motivo_reprovacao ?? '')}
            >
              Ver motivo
            </Button>
          ) : null}
          {record.acoes?.pode_publicar && abrePublicacao ? (
            <Link
              to="/solicitacoes/publicacao"
              // Parece link e mostra o foco: o reset do AntD tira o contorno de `a:focus` (WCAG 2.4.7).
              className="inline-flex min-h-10 items-center underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-current"
              style={{ color: token.colorLink }}
              aria-label={`Publicar no Google: ${nomeDoEvento(record)}`}
            >
              Publicar no Google
            </Link>
          ) : null}
        </Space>
      ),
    },
    {
      title: 'Reunião',
      dataIndex: 'meet_link',
      key: 'meet_link',
      responsive: VISIVEL_A_PARTIR.xxl,
      width: 200,
      // Sem link, "—" como as outras colunas vazias (o rótulo ficava sozinho na linha expandida).
      render: (_, record) =>
        record.meet_link ? <MeetLink href={record.meet_link} /> : <Text type="secondary">—</Text>,
    },
    ...(temAcoes ? [{
      title: 'Ações',
      key: 'actions',
      width: larguraAcoesLinha(2, acoesCompactas),
      render: (_: unknown, record: MeEvent) => {
        // O servidor diz se a pessoa escreve nesta linha; o estado do evento, o que dá para fazer.
        const doServidor = record.acoes;
        if (!doServidor || !(doServidor.pode_editar || doServidor.pode_excluir)) {
          return <Text type="secondary">—</Text>;
        }
        const linha = { ...record, ...doServidor };
        const permissoes = permissoesDaLinha(linha);
        const podeEditar = permissoes.podeEditar && doServidor.pode_editar && podeAbrirEdicao;
        const { podeExcluir, motivos } = permissoes;
        const acoes: AcaoDaLinha[] = [];
        if (podeEditar) {
          // A reprovada por pessoa: a edição salva e reenvia para aprovação (EditSolicitacaoPage).
          const reenvia = record.status === 'reprovado';
          acoes.push({
            chave: 'editar',
            rotulo: reenvia ? 'Corrigir e reenviar' : 'Editar',
            icone: reenvia ? <RedoOutlined /> : <EditOutlined />,
            onClick: () => void navigate(`/solicitacoes/${record.id}/editar`),
          });
        }
        if (podeExcluir) {
          acoes.push({
            chave: 'excluir',
            rotulo: 'Excluir',
            icone: <DeleteOutlined />,
            onClick: () => confirmarExclusao(linha),
            perigo: true,
          });
        }
        if (motivos.length > 0) {
          const titulo = !podeEditar && !podeExcluir
            ? 'Por que não dá para editar nem excluir'
            : !podeEditar
              ? 'Por que não dá para editar'
              : 'Por que não dá para excluir';
          acoes.push({
            chave: 'motivo',
            rotulo: titulo,
            icone: <InfoCircleOutlined />,
            onClick: () => {
              Modal.info({ title: `${titulo}?`, content: motivos.join(' '), okText: 'Entendi' });
            },
          });
        }
        return <AcoesLinha compacto={acoesCompactas} alvo={nomeDoEvento(record)} acoes={acoes} />;
      },
    }] : []),
  ], [abrePublicacao, acoesCompactas, semColunaProjeto, confirmarExclusao, navigate, podeAbrirEdicao, temAcoes, token.colorLink, verMotivo]);

  const filtrando = statusFilter !== '' || termoBuscado !== '';

  return (
    <Space direction="vertical" style={{ width: '100%' }} size="large">
      <nav aria-label="Filtros de busca">
        <Space wrap>
          <Select
            value={statusFilter}
            onChange={(valor: SolicitacaoStatus | '') => {
              setStatusFilter(valor);
              setPage(1);
            }}
            style={{ width: 200, maxWidth: '100%' }}
            placeholder="Status"
            aria-label="Filtrar por status"
          >
            <Select.Option value="">Todas</Select.Option>
            <Select.Option value="pendente">Pendentes</Select.Option>
            <Select.Option value="aprovado">Aprovadas</Select.Option>
            <Select.Option value="reprovado">Reprovadas</Select.Option>
          </Select>

          <Input.Search
            placeholder="Buscar por município, projeto, setor..."
            value={searchTerm}
            onChange={(e: ChangeEvent<HTMLInputElement>) => {
              setSearchTerm(e.target.value);
              setPage(1);
            }}
            // Enter ou o botão buscam na hora, sem esperar.
            onSearch={(valor: string) => {
              setTermoBuscado(valor);
              setPage(1);
            }}
            enterButton={<SearchOutlined />}
            style={{ width: 300, maxWidth: '100%' }}
            allowClear
            aria-label="Buscar solicitações"
          />
        </Space>
      </nav>

      {/* Tabela. tabIndex -1: recebe o foco depois de excluir (fora do Tab). */}
      <section aria-label="Lista de eventos" ref={listaRef} tabIndex={-1}>
        <ResponsiveTable<MeEvent>
          columns={columns}
          dataSource={rows}
          loading={loading}
          rowKey="id"
          nomeDaLinha={nomeDoEvento}
          erro={erro}
          onTentarDeNovo={() => void loadData()}
          onChange={handleTableChange}
          locale={{
            emptyText: filtrando ? 'Nenhum evento com essa busca ou status.' : 'Você não tem eventos agendados.',
          }}
          pagination={{
            current: page,
            pageSize,
            total,
            showSizeChanger: true,
            pageSizeOptions: ['20', '50', '100'],
            showTotal: (totalCount) => `Total: ${totalCount} ${totalCount === 1 ? 'evento' : 'eventos'}`,
          }}
        />
      </section>
    </Space>
  );
}
