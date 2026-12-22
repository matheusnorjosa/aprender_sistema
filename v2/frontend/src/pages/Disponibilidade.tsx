/**
 * Página de Bloqueios (o nome do menu)
 *
 * Permite ao usuário:
 * - Criar bloqueios de disponibilidade (Total ou Parcial)
 * - Listar seus bloqueios existentes
 * - Excluir bloqueios
 * - Informar que importações foram centralizadas no DAT
 *
 * Quem delega (GERENTE, COORDENADORA e APOIO para os formadores e coordenadores da gerência; Controle, DAT e
 * superusuário para qualquer um dos dois; decisões de 17/12 e 21/12/2026) escolhe "Quem será bloqueado" num dos
 * campos "Formador" ou "Coordenador": o formulário e a lista passam a valer para essa pessoa. Em branco, a
 * própria agenda, como sempre.
 */

import { useState, useEffect, useRef, JSX } from 'react';
import { Card, Form, Row, Col, Select, message, Spin, Typography } from 'antd';
import { StopOutlined } from '@ant-design/icons';
import BlockForm from '../components/BlockForm';
import MyBlocksTable, { type BlockRecord } from '../components/MyBlocksTable';
import DatImportsCentralizedBanner from '../components/DatImportsCentralizedBanner';
import {
  getBlocks,
  createBlock as apiCreateBlock,
  deleteBlock as apiDeleteBlock,
  listAlvosBloqueio,
  type PapelAlvoBloqueio,
} from '../api/availability';
import type { ID, AvailabilityBlock, AvailabilityBlockPayload, UsuarioOption } from '../types';

const { Title, Text } = Typography;

const CAMPOS_DE_ALVO: { papel: PapelAlvoBloqueio; rotulo: string }[] = [
  { papel: 'FORMADOR', rotulo: 'Formador' },
  { papel: 'COORDENADOR', rotulo: 'Coordenador' },
];

function nomeDaPessoa(pessoa: UsuarioOption): string {
  return `${pessoa.first_name} ${pessoa.last_name}`.trim() || `Usuário ${pessoa.id}`;
}

export default function Disponibilidade(): JSX.Element {
  const [blocks, setBlocks] = useState<AvailabilityBlock[]>([]);
  const [loading, setLoading] = useState<boolean>(false);
  // Falha ao carregar a lista: o motivo e "Tentar de novo" no lugar dela (não "Nenhum bloqueio" nem a de outra pessoa).
  const [erro, setErro] = useState<string | null>(null);
  // Quem a pessoa pode bloquear além de si, por papel (vazio nos dois = os campos somem e vale a própria agenda).
  const [alvos, setAlvos] = useState<Record<PapelAlvoBloqueio, UsuarioOption[]>>({ FORMADOR: [], COORDENADOR: [] });
  // Uma pessoa por vez: escolher num campo limpa o outro (o valor de cada campo sai desta escolha).
  const [escolha, setEscolha] = useState<{ id: ID; papel: PapelAlvoBloqueio } | undefined>(undefined);
  const alvoId = escolha?.id;
  const alvo = escolha ? alvos[escolha.papel].find((pessoa) => pessoa.id === escolha.id) : undefined;
  const nomeDoAlvo = alvo ? nomeDaPessoa(alvo) : undefined;
  const podeBloquearOutros = alvos.FORMADOR.length + alvos.COORDENADOR.length > 0;
  // Os dois campos têm o mesmo texto de ajuda (`aria-describedby`), então ele descreve o estado, não um campo só.
  const rotuloDaEscolha = CAMPOS_DE_ALVO.find(({ papel }) => papel === escolha?.papel)?.rotulo ?? '';
  const textoDeAjuda = nomeDoAlvo
    ? `O bloqueio será em nome de ${nomeDoAlvo}. Para voltar à sua agenda, limpe o campo ${rotuloDaEscolha}.`
    : 'Escolha um formador ou um coordenador. Deixe em branco para bloquear a sua própria agenda.';
  // Guarda de sequência: trocar de pessoa com a lista ainda chegando não deixa a resposta velha tomar o lugar.
  const sequenciaRef = useRef(0);
  // Pede a recarga depois de criar ou apagar. Passa pelo efeito (e não por `fetchBlocks` direto) para recarregar a
  // lista da pessoa escolhida AGORA: a função da época do clique ainda enxergaria a pessoa de antes.
  const [recarga, setRecarga] = useState<number>(0);
  const recarregar = (): void => setRecarga((n) => n + 1);

  /**
   * Carrega lista de bloqueios: os do usuário atual ou, escolhida a pessoa, os dela.
   */
  const fetchBlocks = async (): Promise<void> => {
    const sequencia = ++sequenciaRef.current;
    setLoading(true);
    try {
      const data = await getBlocks(alvoId === undefined ? { owner: 'me' } : { usuario_id: String(alvoId) });
      if (sequencia !== sequenciaRef.current) return;
      setBlocks(data);
      setErro(null);
    } catch (error) {
      if (sequencia !== sequenciaRef.current) return;
      setBlocks([]);
      setErro((error as Error).message || 'Tente de novo em instantes.');
    } finally {
      if (sequencia === sequenciaRef.current) setLoading(false);
    }
  };

  /**
   * Handler para criação de novo bloqueio.
   */
  const handleCreate = async (data: AvailabilityBlockPayload): Promise<void> => {
    try {
      await apiCreateBlock(alvoId === undefined ? data : { ...data, usuario_id: alvoId });
      message.success(nomeDoAlvo ? `Bloqueio criado para ${nomeDoAlvo}.` : 'Bloqueio criado com sucesso!');
      recarregar();
    } catch (error) {
      // No 400 de validação o `detail` é genérico ("Erro de validação."); o motivo vem em
      // `errors.<campo>` (ex.: fim igual ao início).
      const errors = (error as { response?: { data?: { errors?: Record<string, unknown> } } }).response?.data
        ?.errors;
      const motivoDoCampo = Object.values(errors ?? {})
        .flat()
        .find((texto): texto is string => typeof texto === 'string');
      message.error(`Erro ao criar bloqueio: ${motivoDoCampo ?? (error as Error).message}`);
      throw error; // Propagar erro para o form
    }
  };

  /**
   * Handler para exclusão de bloqueio.
   */
  const handleDelete = async (id: ID): Promise<void> => {
    try {
      await apiDeleteBlock(id);
      message.success('Bloqueio removido com sucesso!');
      recarregar();
    } catch (error) {
      message.error(`Erro ao remover bloqueio: ${(error as Error).message}`);
    }
  };

  // Carregar bloqueios ao montar, a cada troca de pessoa e a cada criação ou exclusão (`recarga`)
  useEffect(() => {
    void fetchBlocks();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- fetchBlocks é recriada a cada render; só a pessoa escolhida e o pedido de recarga disparam
  }, [alvoId, recarga]);

  // Quem posso bloquear: se a lista de um papel falhar, o campo não aparece e a pessoa segue com a própria agenda.
  useEffect(() => {
    CAMPOS_DE_ALVO.forEach(({ papel }) => {
      listAlvosBloqueio(papel).then(
        (lista) => setAlvos((atual) => ({ ...atual, [papel]: lista })),
        () => undefined,
      );
    });
  }, []);

  return (
    <section style={{ padding: '24px' }} aria-labelledby="disponibilidade-title">
      {/* Header */}
      <header style={{ marginBottom: '24px' }}>
        <div>
          <Title level={2} style={{ marginBottom: 0 }}>
            <StopOutlined style={{ marginRight: 8 }} />
            Bloqueios
          </Title>
          <Text type="secondary">
            Crie e gerencie bloqueios de disponibilidade (Total ou Parcial)
          </Text>
        </div>
      </header>

      <DatImportsCentralizedBanner style={{ marginBottom: 16 }} />

      {podeBloquearOutros && (
        <div role="group" aria-labelledby="bloqueio-alvo-titulo" style={{ marginBottom: 16, maxWidth: 720 }}>
          <Text strong id="bloqueio-alvo-titulo">
            Quem será bloqueado
          </Text>
          <Text type="secondary" id="bloqueio-alvo-ajuda" style={{ display: 'block' }}>
            {textoDeAjuda}
          </Text>
          <Form layout="vertical" style={{ marginTop: 8 }}>
            <Row gutter={16}>
              {CAMPOS_DE_ALVO.filter(({ papel }) => alvos[papel].length > 0).map(({ papel, rotulo }) => (
                <Col xs={24} md={12} key={papel}>
                  <Form.Item label={rotulo} htmlFor={`bloqueio-alvo-${papel.toLowerCase()}`}>
                    <Select
                      id={`bloqueio-alvo-${papel.toLowerCase()}`}
                      aria-describedby="bloqueio-alvo-ajuda"
                      allowClear
                      showSearch
                      placeholder={`Buscar ${rotulo.toLowerCase()}`}
                      style={{ width: '100%' }}
                      optionFilterProp="label"
                      value={escolha?.papel === papel ? escolha.id : undefined}
                      onChange={(valor: ID | undefined) => setEscolha(valor === undefined ? undefined : { id: valor, papel })}
                      options={alvos[papel].map((pessoa) => ({ value: pessoa.id, label: nomeDaPessoa(pessoa) }))}
                    />
                  </Form.Item>
                </Col>
              ))}
            </Row>
          </Form>
        </div>
      )}

      <Row gutter={[16, 16]}>
          {/* Card de Criacao */}
          <Col xs={24} xxl={12}>
            <article aria-label="Criar novo bloqueio">
              <Card title={nomeDoAlvo ? `Criar Bloqueio para ${nomeDoAlvo}` : 'Criar Bloqueio'} bordered={false}>
                <BlockForm onSubmit={handleCreate} />
              </Card>
            </article>
          </Col>

          {/* Card de Listagem */}
          <Col xs={24} xxl={12}>
            <article aria-label={nomeDoAlvo ? `Lista de bloqueios de ${nomeDoAlvo}` : 'Lista de meus bloqueios'}>
              <Card title={nomeDoAlvo ? `Bloqueios de ${nomeDoAlvo}` : 'Meus Bloqueios'} bordered={false}>
                {loading && !erro ? (
                  <div style={{ textAlign: 'center', padding: '40px 0' }} role="status" aria-live="polite">
                    <Spin size="large" tip="Carregando bloqueios..." />
                  </div>
                ) : (
                  <MyBlocksTable blocks={blocks as unknown as BlockRecord[]} onDelete={handleDelete} loading={loading} erro={erro} onTentarDeNovo={recarregar} mostrarAutoria={podeBloquearOutros} />
                )}
              </Card>
            </article>
          </Col>
      </Row>
    </section>
  );
}
