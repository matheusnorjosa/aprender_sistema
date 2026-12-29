/**
 * A tabela de tarefas do desenho V3 (p4 Z3; especificação de fidelidade de 02/12/2026, T3-04, T3-05, N15 e N18): a da
 * Tela 3, recortada na carteira da gestora, e a da tela Tarefas (X-01). Abaixo de 768 px vira um cartão por tarefa, com
 * os mesmos rótulos (4.2): de 576 a 767 px a tabela não cabia sem rolar para o lado. As linhas vêm de `../listaDeTarefas`.
 *
 * A coluna de ação segue a matriz do d3 (p5, "Tarefas de resposta"): a gestora de referência registra as da própria
 * carteira ("E (suas)"); a gestora pedagógica registra as do vermelho em que o d3 p14 diz "Gestora de ref. e gestora
 * pedagógica" (reunião com a Secretaria, plano de ação e visita técnica; B7) e a observação de formação, que nasce
 * no sistema (d3 p14: quem age é a gestora pedagógica e os coordenadores; plano aprovado, pergunta 3); a SPE só vê e
 * cancela com justificativa (d3 p14, regra 3). O "Registrar" leva à tela da evidência (d3 p14: a ata na Tela 9, o plano
 * na tela do plano de ação) ou abre o diálogo (`DialogoDaTarefa`). A pesquisa se conclui com a resposta do articulador:
 * não tem botão. "Enviar a pesquisa do ciclo" se conclui com o envio registrado (d3 p14, B1b): o "Registrar envio" é só
 * da gestora de referência do município (decisão de 04/12).
 */
import { useId, useState, type JSX, type ReactNode } from 'react';
import { Link } from 'react-router';
import { Grid, Modal } from 'antd';

import ResponsiveTable, { VISIVEL_A_PARTIR, type ColunaResponsiva } from '../../../../components/ResponsiveTable';
import { CLASSE_CAMPO, CLASSE_ROTULO, formatarPrazo } from '../../ica/componentes/estilos';
import { VISUAL_SEMAFORO } from '../../visual';
import type { MunicipioSemaforo } from '../dados';
import { horaDoPrazo, type LinhaTarefa } from '../listaDeTarefas';
import { RAIZ, usePerfil, type ChavePerfil } from '../navegacao';
import { daReferencia } from '../rede';
import { respostaPorCor } from '../regras';
import { useSemaforoDemo, type Resultado } from '../SemaforoDemoContext';
import { useEstadoDaFicha } from '../voltarDaFicha';
import { useAosPoucos } from './aosPoucos';
import { nomeDoMunicipio } from './corEAlerta';
import { BotaoMostrarMais, BotaoSecundario, LinkBotao, PilulaCor, SeloPrazo } from './PecasDoDesenho';

/**
 * O nome sem partir no hífen ("Candeias-" e "BA" em duas linhas; T3-09): o "-UF" não quebra, e a quebra fica entre as
 * palavras ("Barra de São / Miguel-AL"). O nome lido continua "Candeias-BA".
 */
export function NomeSemQuebrarNoHifen({ m }: { m: Pick<MunicipioSemaforo, 'nome' | 'uf'> }): JSX.Element {
  return (
    <>
      {m.nome}
      <span className="whitespace-nowrap">-{m.uf}</span>
    </>
  );
}

/** Quem tem a coluna de ação: as duas gestoras registram (d3 p5, "E (suas)"); a SPE cancela (d3 p14, regra 3). */
const COM_ACAO: readonly ChavePerfil[] = ['gestora_referencia', 'pedagogica', 'spe'];

interface TabelaDeTarefasProps {
  /** O nome da tabela (e da lista de cartões, abaixo de 768 px). */
  titulo: string;
  linhas: readonly LinhaTarefa[];
  vazio: string;
  aoRegistrar: (linha: LinhaTarefa) => void;
  /** Só na tela Tarefas: a SPE cancela com justificativa. */
  aoCancelar?: (linha: LinhaTarefa) => void;
  /** Só na tela Tarefas: a coluna "Evidência que conclui" do motor (d3 p14). A Tela 3 fica com as colunas do desenho. */
  comEvidencia?: boolean;
}

/** T3-04: "Município | Cor | Tarefa | Prazo | Situação" e a ação; abaixo de 768 px, um cartão por tarefa. */
export function TabelaDeTarefas({ titulo, linhas, vazio, aoRegistrar, aoCancelar, comEvidencia = false }: TabelaDeTarefasProps): JSX.Element {
  const { perfil, gestoraDaDemo } = usePerfil();
  const estadoDaFicha = useEstadoDaFicha();
  const { dados, parametros, registrarEnvio } = useSemaforoDemo();
  const hoje = dados.data_referencia;
  const telas = Grid.useBreakpoint();
  const { visiveis, lista, mostrarMais } = useAosPoucos<LinhaTarefa, HTMLUListElement>(linhas);
  // L5 e D5: o nome leva à Ficha para quem pode abri-la. No desenho, o link (L6) vem em semi-negrito; com classe, o
  // link perde o verde e o sublinhado de `.integra a:not([class])`, e os dois vêm de `sem-link` e `underline`.
  const nome = (m: MunicipioSemaforo): ReactNode =>
    perfil.abreFicha ? (
      <Link to={`${RAIZ}/municipio/${m.id}`} state={estadoDaFicha} className="sem-link font-semibold underline">
        <NomeSemQuebrarNoHifen m={m} />
      </Link>
    ) : (
      <NomeSemQuebrarNoHifen m={m} />
    );
  // T3-05: o prazo com hora (o de 48 h, no motor do PR F) vem com ela, como no desenho ("hoje 17h").
  const prazo = (l: LinhaTarefa): string => {
    if (l.prazo === null) return '—';
    const dia = l.prazo.slice(0, 10) === hoje ? 'hoje' : formatarPrazo(l.prazo, hoje);
    return `${dia}${horaDoPrazo(l.prazo)}`;
  };
  const prazoNaColuna = (l: LinhaTarefa): ReactNode => {
    const [diaMes, ano] = prazo(l).split(/(?<=\/\d\d\/)/);
    return ano === undefined ? (
      diaMes
    ) : (
      <>
        {diaMes}
        <wbr />
        {ano}
      </>
    );
  };
  const temAcao = COM_ACAO.includes(perfil.chave);

  const acao = (l: LinhaTarefa): ReactNode => {
    const daLinha = `${l.tarefa}, ${nomeDoMunicipio(l.municipio)}`;
    // Texto cinza, e não selo: na coluna de 112 px a pílula quebrava em 2 linhas.
    const cinza = (texto: string): ReactNode => (
      <span className="text-sm" style={{ color: VISUAL_SEMAFORO.tons.neutro.texto }}>
        {texto}
      </span>
    );
    if (l.tipo === 'pesquisa') return cinza('aguarda o articulador');
    // D27: o 1º contato de um município novo se registra na Tela 7.0 (só a gestora de referência tem a linha).
    if (l.tipo === 'inicio') {
      return (
        <LinkBotao to={`${RAIZ}/coordenador/inicio/${l.municipio.id}`} rotulo={`Registrar: ${daLinha}`}>
          Registrar
        </LinkBotao>
      );
    }
    if (l.tipo === 'envio') {
      return perfil.chave === 'gestora_referencia' && daReferencia(dados, perfil.chave, gestoraDaDemo, l.municipio) ? (
        <BotaoSecundario block aria-label={`Registrar envio: ${daLinha}`} onClick={() => registrarEnvio(l.municipio.id)}>
          Registrar envio
        </BotaoSecundario>
      ) : (
        cinza('a gestora de referência registra o envio')
      );
    }
    // d3 p14: quem age é o Comitê; a decisão registrada conclui (a SPE ainda pode cancelar, abaixo).
    if (l.resposta?.chave === 'acompanhar_comite' && perfil.chave !== 'spe') return cinza('conclui com a decisão do Comitê');
    // A reunião de escuta a agendar é calculada, sem tarefa guardada para cancelar: sai da lista quando for marcada, e a
    // ata registrada (a evidência do d3 p14) a conclui, cobrada pelo prazo da ata (Para validar).
    if (perfil.chave === 'spe' && l.tipo === 'escuta' && aoCancelar) return cinza('sai quando a reunião for marcada; a ata a conclui');
    if (perfil.chave === 'spe') {
      return l.resposta && aoCancelar ? (
        <BotaoSecundario block aria-label={`Cancelar: ${daLinha}`} onClick={() => aoCancelar(l)}>
          Cancelar
        </BotaoSecundario>
      ) : null;
    }
    const rotulo = `Registrar: ${daLinha}`;
    // d3 p14: a observação de formação é da gestora pedagógica (e dos coordenadores). A Tela 6 registra a observação
    // inteira; aqui ela ainda conclui no diálogo, com a evidência. Trocar o diálogo pelo link para o "Observar" da Tela 6
    // ficou pendente na junção com o PR M.
    if (l.resposta?.chave === 'observacao_formacao') {
      return perfil.chave === 'pedagogica' ? (
        <BotaoSecundario block aria-label={rotulo} onClick={() => aoRegistrar(l)}>
          Registrar
        </BotaoSecundario>
      ) : null;
    }
    // B7 (d3 p14, "Quem age"): a gestora pedagógica age só onde o desenho põe as duas gestoras (reunião com a Secretaria,
    // plano de ação e visita técnica); o contato, a devolutiva e o acompanhamento são da gestora de referência.
    const quemAge = l.resposta ? (respostaPorCor(parametros)[l.resposta.cor].tarefas.find((t) => t.chave === l.resposta?.chave)?.quem_age ?? '') : '';
    if (perfil.chave === 'pedagogica' && !/pedagógica/.test(quemAge)) return null;
    if (l.tipo === 'escuta' || l.resposta?.chave === 'reuniao_secretaria') {
      // d3 p5: só a gestora de referência registra a Tela 9; a gestora pedagógica a lê.
      const soLe = perfil.chave === 'pedagogica';
      return (
        <LinkBotao to={`${RAIZ}/escuta/nova?municipio=${l.municipio.id}`} rotulo={soLe ? `Ver: ${daLinha}` : rotulo}>
          {soLe ? 'Ver' : 'Registrar'}
        </LinkBotao>
      );
    }
    if (l.resposta?.chave === 'plano_acao') {
      return (
        <LinkBotao to={`${RAIZ}/municipio/${l.municipio.id}/plano-acao`} rotulo={rotulo}>
          Registrar
        </LinkBotao>
      );
    }
    return (
      <BotaoSecundario block aria-label={rotulo} onClick={() => aoRegistrar(l)}>
        Registrar
      </BotaoSecundario>
    );
  };

  // 4.2 e WCAG 1.4.10: a tabela só a partir de 768 px. De 576 a 767 (o zoom de 200% a 1280 dá 640) as colunas fixas
  // deixavam a tarefa com uma letra por linha, e a tabela rolava para o lado.
  if (!telas.md) {
    if (linhas.length === 0) return <p className="m-0">{vazio}</p>;
    const rotulo = 'font-semibold';
    return (
      <>
        <ul ref={lista} aria-label={titulo} className="m-0 list-none space-y-2 p-0">
          {visiveis.map((l) => {
            const daLinha = temAcao ? acao(l) : null;
            return (
              <li key={l.chave} className="rounded-[10px] border border-solid bg-white p-3" style={{ borderColor: VISUAL_SEMAFORO.borda }}>
                <p className="m-0 font-semibold">{nome(l.municipio)}</p>
                <dl className="m-0 mt-2 grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 gap-y-1">
                  <dt className={rotulo}>Cor</dt>
                  <dd className="m-0">
                    <PilulaCor cor={l.cor} />
                  </dd>
                  <dt className={rotulo}>Tarefa</dt>
                  <dd className="m-0">{l.tarefa}</dd>
                  <dt className={rotulo}>Prazo</dt>
                  <dd className="m-0 tabular-nums">{prazo(l)}</dd>
                  <dt className={rotulo}>Situação</dt>
                  <dd className="m-0">
                    <SeloPrazo situacao={l.situacao} />
                  </dd>
                  {comEvidencia && (
                    <>
                      <dt className={rotulo}>Evidência que conclui</dt>
                      <dd className="m-0">{l.evidencia}</dd>
                    </>
                  )}
                </dl>
                {daLinha && <div className="mt-2">{daLinha}</div>}
              </li>
            );
          })}
        </ul>
        <BotaoMostrarMais visiveis={visiveis.length} total={linhas.length} aoClicar={mostrarMais} />
      </>
    );
  }

  const colunas: ColunaResponsiva<LinhaTarefa>[] = [
    // A Tarefa é a coluna mais larga do desenho: as outras ficam no mínimo que cabe o conteúdo (a pílula "● Vermelho" pede
    // 128), para ela não quebrar em 3 linhas a partir de 1900 px (a tabela em 2/3 do painel). T3-09: o Município cabe o
    // nome numa linha ("Balneário Camboriú-SC", 169 px, mais os 16 de recuo); só os mais longos, que aparecem no filtro
    // da pesquisa, quebram entre as palavras.
    // O Prazo cabe a data com o ano ("31/05/2027", 72 px, mais os 16 de recuo) na tela Tarefas a partir de 1200 px;
    // abaixo, e na Tela 3, o ano desce para a 2ª linha: a Tarefa não perde largura, e "Acompanhamento" não parte no meio.
    { title: 'Município', key: 'municipio', width: 184, className: 'break-words', render: (_v, l) => nome(l.municipio) },
    { title: 'Cor', key: 'cor', width: 128, responsive: VISIVEL_A_PARTIR.lg, render: (_v, l) => <PilulaCor cor={l.cor} /> },
    { title: 'Tarefa', key: 'tarefa', className: 'break-words', render: (_v, l) => l.tarefa },
    { title: 'Prazo', key: 'prazo', width: comEvidencia && telas.xl ? 92 : 64, className: 'tabular-nums', render: (_v, l) => prazoNaColuna(l) },
    { title: 'Situação', key: 'situacao', width: 108, render: (_v, l) => <SeloPrazo situacao={l.situacao} /> },
  ];
  // d3 p14: a evidência que conclui, a partir de 1200 px (abaixo, a tarefa ficaria estreita demais); o cartão do celular
  // a mostra, e o diálogo de "Registrar" também.
  if (comEvidencia) colunas.push({ title: 'Evidência que conclui', key: 'evidencia', width: 136, className: 'break-words', responsive: VISIVEL_A_PARTIR.xl, render: (_v, l) => l.evidencia });
  // O desenho deixa a coluna do botão sem título; o leitor de tela ouve "Ação".
  if (temAcao) colunas.push({ title: <span className="sr-only">Ação</span>, key: 'acao', width: 112, render: (_v, l) => acao(l) });
  return (
    <ResponsiveTable<LinhaTarefa>
      className="integra-cabecalho-preso"
      caption={<span className="sr-only">{titulo}</span>}
      rowKey={(l) => l.chave}
      columns={colunas}
      dataSource={[...linhas]}
      pagination={false}
      locale={{ emptyText: vazio }}
      nomeDaLinha={(l) => `${l.tarefa}, ${nomeDoMunicipio(l.municipio)}`}
    />
  );
}

/** O que o diálogo faz com a tarefa: conclui com a evidência (N18 e N22) ou, a SPE, cancela com a justificativa. */
export type ModoDoDialogo = 'concluir' | 'cancelar';

const MODOS = {
  concluir: { titulo: 'Registrar a conclusão da tarefa', ok: 'Registrar conclusão', campo: 'Evidência', feito: 'concluída' },
  cancelar: { titulo: 'Cancelar a tarefa', ok: 'Cancelar a tarefa', campo: 'Justificativa', feito: 'cancelada' },
} as const;

interface DialogoDaTarefaProps {
  /** A linha da tarefa; `null` = fechado. */
  linha: LinhaTarefa | null;
  modo: ModoDoDialogo;
  aoFechar: () => void;
  /** Depois de registrar, com a frase do que foi feito e do texto escrito ("Tarefa concluída: … Evidência: …"). */
  aoTerminar: (mensagem: string) => void;
}

/** N18, N22 e d3 p14: concluir a tarefa com a evidência, ou cancelá-la com a justificativa, num diálogo na mesma tela. */
export function DialogoDaTarefa({ linha, modo, aoFechar, aoTerminar }: DialogoDaTarefaProps): JSX.Element {
  const { concluirTarefa, cancelarTarefa } = useSemaforoDemo();
  const [texto, setTexto] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const id = useId();
  const tarefa = linha?.resposta;
  const m = MODOS[modo];
  const fechar = (): void => {
    setTexto('');
    setErro(null);
    aoFechar();
  };
  const registrar = (): void => {
    if (!linha || !tarefa) return;
    const r: Resultado = modo === 'concluir' ? concluirTarefa(tarefa.id, texto) : cancelarTarefa(tarefa.id, texto);
    if (!r.ok) {
      setErro(r.erros.join(' '));
      return;
    }
    // O nome da tabela, sem o prazo entre parênteses ("Contato com o articulador", "Observação de formação").
    const nomeDaTarefa = linha.tarefa.replace(/ \([^)]*\)$/, '');
    aoTerminar(`Tarefa ${m.feito}: ${nomeDaTarefa} · ${nomeDoMunicipio(linha.municipio)}. ${m.campo}: ${texto.trim()}`);
    fechar();
  };
  return (
    <Modal
      open={tarefa !== undefined}
      title={m.titulo}
      okText={m.ok}
      cancelText={modo === 'cancelar' ? 'Voltar' : 'Cancelar'}
      // Sem o nome, o "X" do antd se chama "Close", e o leitor de tela lê em inglês.
      closable={{ 'aria-label': 'Fechar' }}
      okButtonProps={{ size: 'large' }}
      cancelButtonProps={{ size: 'large' }}
      onOk={registrar}
      onCancel={fechar}
    >
      {linha && tarefa && (
        <>
          <p className="m-0 mb-3 font-semibold">
            {linha.tarefa} · {nomeDoMunicipio(linha.municipio)}
          </p>
          <label htmlFor={id} className={CLASSE_ROTULO}>
            {m.campo}
          </label>
          <p id={`${id}-ajuda`} className="m-0 mb-1 text-sm">
            {modo === 'concluir'
              ? `Esta tarefa se conclui com: ${linha.evidencia.toLowerCase()}.`
              : 'A tarefa sai da lista e fica guardada com o motivo.'}
          </p>
          <textarea
            id={id}
            rows={4}
            className={CLASSE_CAMPO}
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            aria-invalid={erro ? true : undefined}
            aria-describedby={erro ? `${id}-ajuda ${id}-erro` : `${id}-ajuda`}
          />
          {erro && (
            <p id={`${id}-erro`} role="alert" className="m-0 mt-1 text-sm" style={{ color: VISUAL_SEMAFORO.tons.vermelho.texto }}>
              {erro}
            </p>
          )}
        </>
      )}
    </Modal>
  );
}
