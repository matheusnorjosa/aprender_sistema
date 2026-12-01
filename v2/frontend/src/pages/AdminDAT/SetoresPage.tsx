/**
 * Admin DAT - Setores (LIB-64 PR 2): setor = gerência.
 *
 * Lista as gerências, inclusive as inativas, com a situação. O olho de cada linha abre as funções daquela
 * gerência, só para ver: o nome, o tipo (papel do vínculo) e as permissões de cada uma. É delas que vem o
 * acesso de quem está lotado na gerência. A edição chega no PR 3; criar ou excluir setor é na tela Gerências.
 */

import { useEffect, useState, type JSX } from 'react';
import { Alert, Button, Card, Grid, Modal, Spin, Tag, Tooltip, Typography } from 'antd';
import { EyeOutlined } from '@ant-design/icons';
import { Link } from 'react-router';
import { getFuncoesDoSetor, listGerencias } from '../../api/adminDAT';
import type { FuncoesDoSetorResposta, GerenciaRecord } from '../../api/adminDAT';
import ResponsiveTable, { type ColunaResponsiva } from '../../components/ResponsiveTable';
import { larguraAcoesLinha } from '../../components/AcoesLinha';
import { TEXTO_DA_TAG } from '../../components/textoDaTag';
import { mensagemDoErro } from './usuario_form_helpers';

const { Title, Text, Paragraph } = Typography;

const TIPO: Record<string, string> = {
  GERENTE: 'Gerente',
  COORDENADOR: 'Coordenador',
  APOIO: 'Apoio de Coordenação',
  FORMADOR: 'Formador',
  EQUIPE: 'Equipe administrativa',
};

function Situacao({ ativo }: { ativo: boolean }): JSX.Element {
  const cor = ativo ? 'green' : 'red';
  return (
    <Tag color={cor} style={{ marginInlineEnd: 0, color: TEXTO_DA_TAG[cor] }}>
      {ativo ? 'Ativo' : 'Inativo'}
    </Tag>
  );
}

interface PainelProps {
  gerencia: GerenciaRecord;
  open: boolean;
  onFechar: () => void;
  /** Depois da animação de saída: o Modal já devolveu o foco ao botão que o abriu (WCAG 2.4.3). */
  afterClose: () => void;
}

/** As funções da gerência, só leitura. */
function PainelDeFuncoes({ gerencia, open, onFechar, afterClose }: PainelProps): JSX.Element {
  const [dados, setDados] = useState<FuncoesDoSetorResposta | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    getFuncoesDoSetor(gerencia.id)
      .then(setDados)
      .catch((e: unknown) => setErro(mensagemDoErro(e)));
  }, [gerencia.id]);

  return (
    <Modal
      open={open}
      title={`Funções de ${gerencia.rotulo}`}
      onCancel={onFechar}
      afterClose={afterClose}
      footer={<Button onClick={onFechar}>Fechar</Button>}
      width={640}
    >
      <Paragraph type="secondary">
        Por enquanto é só para ver. Cada pessoa lotada nesta gerência recebe as permissões da função do papel
        dela.
      </Paragraph>
      {erro && <Alert type="error" showIcon message={`Não foi possível carregar as funções. ${erro}`} />}
      {!erro && !dados && (
        <div role="status" className="flex items-center gap-2">
          <Spin size="small" />
          <Text type="secondary">Carregando as funções</Text>
        </div>
      )}
      {dados && (
        <>
          {!dados.gerencia.ativo && (
            <Alert
              className="mb-3"
              type="warning"
              showIcon
              message="Gerência inativa: ninguém lotado nela recebe estas permissões."
            />
          )}
          {dados.itens.length === 0 && (
            <Alert
              className="mb-3"
              type="warning"
              showIcon
              message="Esta gerência não tem funções: ninguém lotado nela recebe permissões. Avise o superusuário."
            />
          )}
          <ul className="m-0 list-none p-0">
            {dados.itens.map((funcao) => (
              <li key={funcao.id} className="mb-3">
                <Text strong>{funcao.nome}</Text>{' '}
                <Text type="secondary">(tipo: {TIPO[funcao.papel_base] ?? funcao.papel_base})</Text>
                {!funcao.ativa && <Tag className="ml-2">Desativada</Tag>}
                <div className="mt-1 flex flex-wrap gap-1">
                  {funcao.capacidades.length === 0 ? (
                    <Text type="secondary">Nenhuma permissão</Text>
                  ) : (
                    funcao.capacidades.map((c) => (
                      <Tag key={c.codename} className="whitespace-normal" style={{ marginInlineEnd: 0 }}>
                        {c.label}
                      </Tag>
                    ))
                  )}
                </div>
              </li>
            ))}
          </ul>
          <Paragraph type="secondary" className="mb-0">
            Regras fixas, que não vêm destas funções: o tipo decide em que listas e telas de escopo a pessoa
            aparece (Grade, Disponibilidade, Bloqueios).
            {gerencia.nome === 'SUPERINTENDENCIA' &&
              ' A gerente da Superintendência aprova os eventos SUPER e abre a Integra pelo vínculo.'}
          </Paragraph>
        </>
      )}
    </Modal>
  );
}

export default function SetoresPage(): JSX.Element {
  const [gerencias, setGerencias] = useState<GerenciaRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  // O painel fica montado até a animação de saída acabar (`afterClose`), para o foco voltar ao botão (olho).
  const [aberta, setAberta] = useState<GerenciaRecord | null>(null);
  const [visivel, setVisivel] = useState(false);
  const compacto = !Grid.useBreakpoint().sm;

  const carregar = async (): Promise<void> => {
    setLoading(true);
    try {
      // Sem filtro de ativo: as inativas também aparecem, com a situação.
      const data = await listGerencias({ ordering: 'rotulo_ordem', page_size: 100 });
      setGerencias(data.results);
      setErro(null);
    } catch (e) {
      setErro(mensagemDoErro(e));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void carregar();
  }, []);

  const columns: ColunaResponsiva<GerenciaRecord>[] = [
    {
      title: 'Setor',
      dataIndex: 'rotulo',
      key: 'rotulo',
      render: (_, g) => <Text className="min-w-0 max-w-full break-words">{g.rotulo}</Text>,
    },
    { title: 'Situação', dataIndex: 'ativo', key: 'ativo', width: 88, render: (_, g) => <Situacao ativo={g.ativo} /> },
    {
      title: 'Funções',
      key: 'acoes',
      width: larguraAcoesLinha(1, compacto),
      render: (_, g) => (
        <Tooltip title="Ver as funções" trigger={['hover', 'focus']}>
          <Button
            type="link"
            size="small"
            icon={<EyeOutlined />}
            aria-label={`Ver as funções de ${g.rotulo}`}
            onClick={() => {
              setAberta(g);
              setVisivel(true);
            }}
          />
        </Tooltip>
      ),
    },
  ];

  return (
    <section className="p-6 bg-gray-100" style={{ minHeight: 'calc(100vh - 64px)' }} aria-labelledby="setores-title">
      <nav className="mb-4" aria-label="Navegação">
        <Link to="/dat/admin">&larr; Voltar para Admin DAT</Link>
      </nav>
      <Card>
        <header className="mb-4">
          <Title level={3} className="m-0" id="setores-title">
            Setores
          </Title>
          <Text type="secondary">
            Cada setor é uma gerência. As funções dela dizem o que cada pessoa lotada ali pode fazer.
          </Text>
        </header>
        <ResponsiveTable<GerenciaRecord>
          columns={columns}
          dataSource={gerencias}
          rowKey="id"
          nomeDaLinha={(g) => g.rotulo}
          loading={loading}
          erro={erro}
          onTentarDeNovo={() => void carregar()}
          pagination={false}
        />
      </Card>
      {aberta && (
        <PainelDeFuncoes
          key={aberta.id}
          gerencia={aberta}
          open={visivel}
          onFechar={() => setVisivel(false)}
          afterClose={() => setAberta(null)}
        />
      )}
    </section>
  );
}
