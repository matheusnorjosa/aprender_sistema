/**
 * Página de Gerenciamento de Disponibilidade
 *
 * Permite ao usuário:
 * - Criar bloqueios de disponibilidade (Total ou Parcial)
 * - Listar seus bloqueios existentes
 * - Excluir bloqueios
 * - Informar que importações foram centralizadas no DAT
 *
 * Quem delega (GERENTE/COORDENADORA para os formadores da gerência; Controle, DAT e superusuário para
 * qualquer formador; decisão de 17/12/2026) escolhe "Quem será bloqueado": o formulário e a lista passam a
 * valer para essa pessoa. Em branco, a própria agenda, como sempre.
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
} from '../api/availability';
import type { ID, AvailabilityBlock, AvailabilityBlockPayload, UsuarioOption } from '../types';

const { Title, Text } = Typography;

function nomeDaPessoa(pessoa: UsuarioOption): string {
  return `${pessoa.first_name} ${pessoa.last_name}`.trim() || `Usuário ${pessoa.id}`;
}

export default function Disponibilidade(): JSX.Element {
  const [blocks, setBlocks] = useState<AvailabilityBlock[]>([]);
  const [loading, setLoading] = useState<boolean>(false);
  // Quem a pessoa pode bloquear além de si (vazio = o seletor some e vale a própria agenda).
  const [alvos, setAlvos] = useState<UsuarioOption[]>([]);
  const [alvoId, setAlvoId] = useState<ID | undefined>(undefined);
  const alvo = alvos.find((pessoa) => pessoa.id === alvoId);
  const nomeDoAlvo = alvo ? nomeDaPessoa(alvo) : undefined;
  // Guarda de sequência: trocar de formador com a lista ainda chegando não deixa a resposta velha tomar o lugar.
  const sequenciaRef = useRef(0);

  /**
   * Carrega lista de bloqueios: os do usuário atual ou, escolhido o formador, os dele.
   */
  const fetchBlocks = async (): Promise<void> => {
    const sequencia = ++sequenciaRef.current;
    setLoading(true);
    try {
      const data = await getBlocks(alvoId === undefined ? { owner: 'me' } : { usuario_id: String(alvoId) });
      if (sequencia === sequenciaRef.current) setBlocks(data);
    } catch (error) {
      if (sequencia === sequenciaRef.current) message.error(`Erro ao carregar bloqueios: ${(error as Error).message}`);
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
      await fetchBlocks(); // Recarregar lista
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
      await fetchBlocks(); // Recarregar lista
    } catch (error) {
      message.error(`Erro ao remover bloqueio: ${(error as Error).message}`);
    }
  };

  // Carregar bloqueios ao montar e a cada troca de pessoa
  useEffect(() => {
    void fetchBlocks();
  }, [alvoId]);

  // Quem posso bloquear: se a lista falhar, o seletor não aparece e a pessoa segue com a própria agenda.
  useEffect(() => {
    listAlvosBloqueio().then(setAlvos, () => setAlvos([]));
  }, []);

  return (
    <section style={{ padding: '24px' }} aria-labelledby="disponibilidade-title">
      {/* Header */}
      <header style={{ marginBottom: '24px' }}>
        <div>
          <Title level={2} style={{ marginBottom: 0 }}>
            <StopOutlined style={{ marginRight: 8 }} />
            Gerenciar Disponibilidade
          </Title>
          <Text type="secondary">
            Crie e gerencie bloqueios de disponibilidade (Total ou Parcial)
          </Text>
        </div>
      </header>

      <DatImportsCentralizedBanner style={{ marginBottom: 16 }} />

      {alvos.length > 0 && (
        <Form layout="vertical" style={{ marginBottom: 16, maxWidth: 480 }}>
          <Form.Item
            label="Quem será bloqueado"
            htmlFor="bloqueio-alvo"
            extra="Escolha o formador. Em branco, o bloqueio é da sua própria agenda."
          >
            <Select
              id="bloqueio-alvo"
              allowClear
              showSearch
              placeholder="Minha própria agenda"
              style={{ width: '100%' }}
              optionFilterProp="label"
              value={alvoId}
              onChange={(valor: ID | undefined) => setAlvoId(valor)}
              options={alvos.map((pessoa) => ({ value: pessoa.id, label: nomeDaPessoa(pessoa) }))}
            />
          </Form.Item>
        </Form>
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
                {loading ? (
                  <div style={{ textAlign: 'center', padding: '40px 0' }} role="status" aria-live="polite">
                    <Spin size="large" tip="Carregando bloqueios..." />
                  </div>
                ) : (
                  <MyBlocksTable blocks={blocks as unknown as BlockRecord[]} onDelete={handleDelete} loading={loading} mostrarAutoria={alvos.length > 0} />
                )}
              </Card>
            </article>
          </Col>
      </Row>
    </section>
  );
}
