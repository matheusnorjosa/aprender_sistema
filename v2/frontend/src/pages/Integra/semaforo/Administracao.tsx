/**
 * Tela 11 · Configurações (V3 p. 12, "Administração"; V2 p. 18, seção 10.8): o V2 a restringe à SPE e à gestora
 * operacional; por decisão do dono de 03/12/2026, ela se chama Configurações, como em cada ferramenta da Integra, e só a
 * SPE e os superusuários a abrem (`SemaforoRoutes`). As 5 abas da Z1 são rotas (`configuracoes/:aba`, N46); "Parâmetros" é a desenhada (`ParametrosDoSemaforo`). As outras 4 não têm
 * desenho no PDF (D17) e seguem o padrão de tabela das Z2 e Z3 (T11-08): o cadastro com a lista, os modelos de mensagem
 * com o texto, os feriados com a data e o nome, e a auditoria com data, quem, o quê, de e para (toda alteração: os
 * parâmetros, as cores publicadas e os registros da sessão). Na demonstração, as 4 são só consulta, e só os Parâmetros
 * têm a pergunta, a bolinha "1" e o "Como ler esta tela" do desenho. As 4 dizem no topo que não têm desenho e exportam
 * em PDF e planilha (V2 p. 19; L4); o cadastro filtra por gestora e UF, e a auditoria por tipo, com o filtro no endereço.
 */
import { useEffect, useState, type JSX, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { Link, Navigate, useParams, useSearchParams } from 'react-router';

import ResponsiveTable, { VISIVEL_A_PARTIR, type ColunaResponsiva } from '../../../components/ResponsiveTable';
import { formatarDia } from '../ica/componentes/estilos';
import { baixarCsv } from '../ica/exportar';
import { VISUAL_SEMAFORO } from '../visual';
import { Bolinha, CartaoZona, ComoLerEstaTela, Exportar, LinhaDeFiltros, PilulaCor, Selo, type Filtro } from './componentes/PecasDoDesenho';
import { nomeDoMunicipio } from './componentes/corEAlerta';
import { TelaDoDesenho } from './componentes/Moldura';
import { nomeDoCiclo, type MunicipioSemaforo } from './dados';
import { feriadosDoAno, type Feriado } from './feriados';
import { ABAS_ADMINISTRACAO, RAIZ, TELAS_DO_DESENHO, usePerfil, type AbaAdministracao } from './navegacao';
import ParametrosDoSemaforo from './ParametrosDoSemaforo';
import { ROTULO_COR } from './regras';
import { ALTERACOES_DE_EXEMPLO, useSemaforoDemo, type Alteracao } from './SemaforoDemoContext';
import type { Ciclo, Cor, OrigemDecisao } from './tipos';
import { useEstadoDaFicha } from './voltarDaFicha';

const { apoio, borda, link, destaque, tons } = VISUAL_SEMAFORO;

/**
 * Z1 (T11-02, L9): as 5 abas; a ativa em verde e negrito, com o sublinhado grosso, e o fio cinza sob todas. A bolinha
 * "1" só nos Parâmetros, onde há o "Como ler esta tela" que a explica (G8). O lugar dela fica em todas as abas (sem ele,
 * as abas pulavam 32 px ao trocar de aba), na altura da 1ª linha de abas quando elas quebram no celular.
 */
function AbasDaAdministracao({ ativa }: { ativa: AbaAdministracao }): JSX.Element {
  return (
    <div className="mb-4 flex items-start gap-2 border-0 border-b border-solid" style={{ borderColor: borda }}>
      <span aria-hidden="true" className="flex w-6 shrink-0 pt-2.5">
        {ativa === 'parametros' && <Bolinha numero={1} />}
      </span>
      <nav aria-label="Áreas das configurações" className="min-w-0 flex-1">
        {/* `role`: sem ele, o VoiceOver não anuncia como lista um `ul` com `list-style: none` (como no `ComoLerEstaTela`). */}
        <ul role="list" className="m-0 flex list-none flex-wrap p-0">
          {(Object.keys(ABAS_ADMINISTRACAO) as AbaAdministracao[]).map((chave) => {
            const atual = chave === ativa;
            return (
              <li key={chave}>
                <Link
                  to={`${RAIZ}/configuracoes/${chave}`}
                  aria-current={atual ? 'page' : undefined}
                  // No contraste alto do Windows, a sombra do sublinhado some: lá, a ativa ganha o sublinhado de texto.
                  className={`inline-block px-3 py-2.5 text-[15px] no-underline hover:underline ${atual ? 'font-bold forced-colors:underline forced-colors:decoration-[3px] forced-colors:underline-offset-8' : ''}`}
                  style={{ color: atual ? link : tons.neutro.texto, boxShadow: atual ? `inset 0 -3px 0 ${destaque}` : undefined }}
                >
                  {ABAS_ADMINISTRACAO[chave].aba}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
    </div>
  );
}

/** O aviso das abas sem desenho: o que é e o que a demonstração ainda não faz. */
function Nota({ children }: { children: ReactNode }): JSX.Element {
  return (
    <p className="m-0 mb-3 text-sm" style={{ color: apoio }}>
      {children}
    </p>
  );
}

/**
 * Verdadeiro enquanto a página é impressa (o PDF do "Exportar" ou o Ctrl+P): a tabela sai inteira, sem a paginação. O
 * `flushSync` põe as linhas na página antes de o navegador montar o papel.
 */
function useImprimindo(): boolean {
  const [imprimindo, setImprimindo] = useState(false);
  useEffect(() => {
    const antes = (): void => flushSync(() => setImprimindo(true));
    const depois = (): void => setImprimindo(false);
    window.addEventListener('beforeprint', antes);
    window.addEventListener('afterprint', depois);
    return () => {
      window.removeEventListener('beforeprint', antes);
      window.removeEventListener('afterprint', depois);
    };
  }, []);
  return imprimindo;
}

/** 20 linhas por página na tela; no papel, todas. */
const paginacao = (imprimindo: boolean) => (imprimindo ? false : { pageSize: 20, showSizeChanger: false });

/**
 * Um filtro guardado no endereço (`?tipo=cores`): a Ficha leva o endereço com a busca e, na volta, o filtro continua. Valor
 * fora das opções vale o 1º ("Todos").
 */
function useFiltroNoEndereco(chave: string, opcoes: Filtro['opcoes']): [string, (valor: string) => void] {
  const [busca, setBusca] = useSearchParams();
  const padrao = opcoes[0]?.[0] ?? '';
  const pedido = busca.get(chave);
  const valor = opcoes.find(([v]) => v === pedido)?.[0] ?? padrao;
  const mudar = (v: string): void =>
    setBusca(
      (b) => {
        if (v === padrao) b.delete(chave);
        else b.set(chave, v);
        return b;
      },
      { replace: true },
    );
  return [valor, mudar];
}

/** O "Exportar" sozinho, à direita, nas abas sem filtro. */
function SoExportar({ aoBaixarPlanilha }: { aoBaixarPlanilha: () => void }): JSX.Element {
  return (
    <div className="mb-3 flex sm:justify-end">
      <Exportar aoBaixarPlanilha={aoBaixarPlanilha} />
    </div>
  );
}

/** Cadastro único: os municípios com a gestora de referência e os projetos, os mesmos do ICA (V2 p. 19). */
function Cadastro(): JSX.Element {
  const { dados } = useSemaforoDemo();
  const { perfil } = usePerfil();
  const estadoDaFicha = useEstadoDaFicha();
  const imprimindo = useImprimindo();
  // L4a: a gestora de referência e a UF, com as opções que os municípios têm.
  const opcoesGestora = [
    ['todas', 'Todas'],
    ...dados.pessoas.filter((p) => dados.municipios.some((m) => m.gestora_referencia === p.id)).map((p) => [String(p.id), p.nome] as const),
  ] as const;
  const opcoesUf = [['todas', 'Todas'], ...[...new Set(dados.municipios.map((m) => m.uf))].sort().map((uf) => [uf, uf] as const)] as const;
  const [gestoraFiltro, setGestoraFiltro] = useFiltroNoEndereco('gestora', opcoesGestora);
  const [ufFiltro, setUfFiltro] = useFiltroNoEndereco('uf', opcoesUf);
  const lista = dados.municipios.filter(
    (m) => (gestoraFiltro === 'todas' || String(m.gestora_referencia) === gestoraFiltro) && (ufFiltro === 'todas' || m.uf === ufFiltro),
  );
  const gestora = (id: number): string => dados.pessoas.find((p) => p.id === id)?.nome ?? '—';
  const coordenador = (id: number | null): string => (id === null ? 'sem coordenador' : (dados.coordenadores.find((c) => c.id === id)?.nome ?? '—'));
  const projetos = (m: MunicipioSemaforo): string => m.projetos.map((p) => `${p.nome} · ${coordenador(p.coordenador)}`).join('; ');
  const colunas: ColunaResponsiva<MunicipioSemaforo>[] = [
    {
      title: 'Município',
      key: 'municipio',
      className: 'break-words',
      // L5: o nome abre a Ficha, para quem pode abri-la.
      render: (_v, m) =>
        perfil.abreFicha ? (
          <Link to={`${RAIZ}/municipio/${m.id}`} state={estadoDaFicha}>
            {nomeDoMunicipio(m)}
          </Link>
        ) : (
          nomeDoMunicipio(m)
        ),
    },
    { title: 'Gestora de referência', key: 'gestora', className: 'break-words', responsive: VISIVEL_A_PARTIR.sm, render: (_v, m) => gestora(m.gestora_referencia) },
    {
      title: 'Projetos e coordenadores',
      key: 'projetos',
      className: 'break-words',
      responsive: VISIVEL_A_PARTIR.md,
      render: (_v, m) => projetos(m),
    },
  ];
  const baixarPlanilha = (): void =>
    baixarCsv(
      'semaforo_cadastro.csv',
      ['Município', 'Gestora de referência', 'Projetos e coordenadores'],
      lista.map((m) => [nomeDoMunicipio(m), gestora(m.gestora_referencia), projetos(m)]),
    );
  return (
    <CartaoZona titulo="Cadastro único (com o ICA)">
      <Nota>
        Os mesmos municípios, gestoras e coordenadores do ICA: um cadastro só para os dois módulos. Na demonstração, a lista
        é só consulta.
      </Nota>
      <div className="mb-3">
        <LinhaDeFiltros
          filtros={[
            { id: 'adm-cad-gestora', rotulo: 'Gestora de referência', valor: gestoraFiltro, opcoes: opcoesGestora, aoMudar: setGestoraFiltro },
            { id: 'adm-cad-uf', rotulo: 'UF', valor: ufFiltro, opcoes: opcoesUf, aoMudar: setUfFiltro },
          ]}
        >
          <Exportar aoBaixarPlanilha={baixarPlanilha} />
        </LinhaDeFiltros>
      </div>
      <ResponsiveTable<MunicipioSemaforo>
        columns={colunas}
        dataSource={lista}
        rowKey="id"
        nomeDaLinha={nomeDoMunicipio}
        pagination={paginacao(imprimindo)}
      />
    </CartaoZona>
  );
}

interface Modelo {
  modelo: string;
  quem: string;
  quando: string;
  /** O "Gatilho técnico" do d3 p20. */
  gatilho: string;
  texto: string;
}

/**
 * Modelos de mensagem: as 10 situações de alerta do d3 p20 (tabela 11), as mesmas do sino da barra (`avisos.ts`), com um
 * texto de exemplo que lê os parâmetros.
 */
function Mensagens(): JSX.Element {
  const { parametros } = useSemaforoDemo();
  const modelos: Modelo[] = [
    {
      modelo: 'Município passa a vermelho',
      quem: 'Gestora de referência, gestora pedagógica, SPE e Líder do NFP',
      quando: 'Na hora',
      // O acúmulo de amarelos é parâmetro da Z4: o gatilho segue o valor salvo.
      gatilho: `Indicador vermelho ou acúmulo de ${parametros.amarelos_para_vermelho} amarelos`,
      texto: '{município} passou a vermelho em {data}: {motivo}. Abra a ficha: {link}',
    },
    {
      modelo: 'Ocorrência registrada',
      quem: 'Gestora de referência',
      // Espaço que não quebra: o "h" não desce sozinho para a linha de baixo.
      quando: `Na hora; lembrete se não tratada em ${parametros.meta_resposta_horas}\u00a0h`,
      gatilho: 'Evento ao salvar + job de hora em hora',
      texto: `Nova ocorrência de {município} ({tipo}). Encaminhe em até ${parametros.meta_resposta_horas}\u00a0h: {link}`,
    },
    {
      modelo: 'Prazo de resposta à cor vencendo ou vencido',
      quem: 'Responsável pela tarefa e SPE',
      quando: 'Um dia antes e no vencimento',
      gatilho: 'Job diário',
      texto: 'A tarefa "{tarefa}" de {município} vence em {data}: {link}',
    },
    {
      modelo: 'Pesquisa sem resposta',
      quem: 'Gestora de referência',
      quando: 'Na metade e no fim do prazo',
      gatilho: `Job diário (dias ${Math.round(parametros.dias_uteis_pesquisa / 2)} e ${parametros.dias_uteis_pesquisa})`,
      texto: '{município} ainda não respondeu a pesquisa do ciclo. O prazo vai até {data}: {link}',
    },
    {
      // Desenho V3 (d3 p20, tabela 11): o relatório passou a ser do ciclo.
      modelo: 'Relatório do ciclo não enviado',
      quem: 'Coordenador e gestora pedagógica',
      quando: 'No dia seguinte ao prazo',
      gatilho: `Job diário (${parametros.dia_util_do_relatorio + 1}º dia útil após o fim do ciclo)`,
      texto: `O relatório do {ciclo} de {coordenador} não chegou até o ${parametros.dia_util_do_relatorio}º dia útil após o fim do ciclo: {link}`,
    },
    {
      modelo: 'Ação do Plano de Ação vencendo ou atrasada',
      quem: 'Coordenador ou formador; gestora pedagógica se atrasada',
      quando: 'Na véspera e no dia seguinte ao prazo',
      gatilho: 'Job diário',
      texto: 'A ação "{ação}" do plano de {município} vence em {data}: {link}',
    },
    {
      modelo: `Prévia do Indicador 3 abaixo de ${parametros.faixas.cronograma.verde}%`,
      quem: 'Coordenador e gestora pedagógica',
      quando: 'Durante o ciclo',
      gatilho: 'Recálculo a cada registro',
      texto: `A prévia do Indicador 3 de {coordenador} está abaixo de ${parametros.faixas.cronograma.verde}% em {município}: {link}`,
    },
    {
      modelo: 'Fim do ciclo se aproximando',
      quem: 'Coordenador',
      quando: '5 dias antes do fim do ciclo',
      gatilho: 'Job diário',
      texto: 'Faltam 5 dias para o fim do {ciclo} ({data}): {link}',
    },
    {
      modelo: 'Município novo na carteira',
      quem: 'Coordenador',
      quando: 'Ao ser informado pelos gestores de relacionamento e comercial',
      gatilho: 'Evento; inicia o prazo do 1º contato',
      texto: '{município} entrou na sua carteira: faça o 1º contato com a SME até {data}: {link}',
    },
    {
      modelo: 'Reunião de escuta fora do período',
      quem: 'Gestora de referência e SPE',
      quando: '30 dias antes do fim do período',
      gatilho: 'Job diário',
      texto: 'A reunião de escuta de {município} precisa acontecer até {data}: {link}',
    },
  ];
  const colunas: ColunaResponsiva<Modelo>[] = [
    { title: 'Modelo', dataIndex: 'modelo', key: 'modelo', className: 'break-words' },
    { title: 'Quem recebe', dataIndex: 'quem', key: 'quem', className: 'break-words', responsive: VISIVEL_A_PARTIR.lg },
    { title: 'Quando', dataIndex: 'quando', key: 'quando', className: 'break-words', responsive: VISIVEL_A_PARTIR.xl },
    { title: 'Gatilho técnico', dataIndex: 'gatilho', key: 'gatilho', className: 'break-words', responsive: VISIVEL_A_PARTIR.xl },
    { title: 'Texto', dataIndex: 'texto', key: 'texto', className: 'break-words', responsive: VISIVEL_A_PARTIR.sm },
  ];
  const baixarPlanilha = (): void =>
    baixarCsv(
      'semaforo_modelos_de_mensagem.csv',
      ['Modelo', 'Quem recebe', 'Quando', 'Gatilho técnico', 'Texto'],
      modelos.map((m) => [m.modelo, m.quem, m.quando, m.gatilho, m.texto]),
    );
  return (
    <CartaoZona titulo="Modelos de mensagem">
      <Nota>
        Os alertas vão pelo sino e por e-mail <Selo tom="amarelo">sugestão</Selo>, sempre com o link para o município ou a
        tarefa. O que está entre chaves o sistema preenche. Na demonstração, os textos são só consulta.
      </Nota>
      <SoExportar aoBaixarPlanilha={baixarPlanilha} />
      <ResponsiveTable<Modelo> columns={colunas} dataSource={modelos} rowKey="modelo" nomeDaLinha={(m) => m.modelo} pagination={false} />
    </CartaoZona>
  );
}

/** "07/12/2026" com o recuo da célula; a tabela tem largura fixa: sem a largura, a data leva metade dela. */
const LARGURA_DA_DATA = 96;

/** Feriados nacionais e do Ceará do ano de hoje e do seguinte (plano de 02/12: os do `business_calendar_service.py`). */
function Feriados(): JSX.Element {
  const { dados } = useSemaforoDemo();
  const ano = Number(dados.data_referencia.slice(0, 4));
  const lista = [...feriadosDoAno(ano), ...feriadosDoAno(ano + 1)];
  const colunas: ColunaResponsiva<Feriado>[] = [
    // A data cabe em 96 px; a coluna fixa deixa o resto para o nome ("Confraternização" inteira a 360 px).
    { title: 'Data', key: 'data', width: LARGURA_DA_DATA, className: 'tabular-nums', render: (_v, f) => formatarDia(f.data) },
    { title: 'Nome', dataIndex: 'nome', key: 'nome', className: 'break-words' },
    { title: 'Abrangência', dataIndex: 'abrangencia', key: 'abrangencia', responsive: VISIVEL_A_PARTIR.sm, width: 130 },
  ];
  return (
    <CartaoZona titulo="Feriados">
      <Nota>
        Os feriados nacionais e do Ceará que os prazos em dias úteis vão descontar, os mesmos do calendário do Aprender
        Sistema (plano de 02/12), para todos os municípios. Hoje a conta ainda não os desconta: os dias úteis vão de segunda
        a sexta (decisão 33). Na demonstração, a lista é só consulta.
      </Nota>
      <SoExportar
        aoBaixarPlanilha={() =>
          baixarCsv(
            'semaforo_feriados.csv',
            ['Data', 'Nome', 'Abrangência'],
            lista.map((f) => [formatarDia(f.data), f.nome, f.abrangencia]),
          )
        }
      />
      <ResponsiveTable<Feriado> columns={colunas} dataSource={lista} rowKey="data" nomeDaLinha={(f) => `${f.nome} de ${f.data.slice(0, 4)}`} pagination={false} />
    </CartaoZona>
  );
}

/** Quem publicou a cor, na auditoria. */
const QUEM_PUBLICOU: Record<OrigemDecisao, string> = {
  comite_ordinario: 'Comitê',
  comite_extraordinario: 'Comitê extraordinário',
  vermelho_automatico: 'Sistema (vermelho na hora)',
};

/** Os tipos de linha da auditoria, no filtro "Tipo"; o primeiro é o "Todos". */
const TIPOS_DA_AUDITORIA = [
  ['todos', 'Todos'],
  ['parametros', 'Parâmetros'],
  ['cores', 'Cores publicadas'],
  ['registros', 'Registros'],
] as const;
type TipoDaAuditoria = (typeof TIPOS_DA_AUDITORIA)[number][0];

/** Uma linha da auditoria; a da cor publicada guarda o município (o nome abre a Ficha) e as cores (as pílulas). */
type LinhaDaAuditoria = Alteracao & { tipo: Exclude<TipoDaAuditoria, 'todos'>; cor?: { municipio: number; ciclo: Ciclo; de?: Cor; para: Cor } };

/** L1: a cor com a pílula e o ●; o resto (um número, um prazo), em texto. */
const valor = (cor: Cor | undefined, texto: string | undefined): ReactNode => (cor ? <PilulaCor cor={cor} /> : (texto ?? '—'));

/**
 * Auditoria (V2 p. 19: "trilha de toda alteração"): as alterações dos parâmetros, as cores publicadas (de a cor
 * anterior do município para a nova) e os registros desta sessão, com quem registrou, da mais nova à mais antiga. As 2
 * linhas de exemplo do desenho (Z5) ficam marcadas como exemplo: não são trilha real.
 */
function Auditoria(): JSX.Element {
  const { dados, alteracoes, anotacoes, reaberturas } = useSemaforoDemo();
  const { perfil } = usePerfil();
  const estadoDaFicha = useEstadoDaFicha();
  const imprimindo = useImprimindo();
  const [tipo, setTipo] = useFiltroNoEndereco('tipo', TIPOS_DA_AUDITORIA);
  const nome = (id: number): string => {
    const m = dados.municipios.find((x) => x.id === id);
    return m ? nomeDoMunicipio(m) : String(id);
  };
  // As decisões de cada município estão em ordem: a anterior é a última vista.
  const anterior = new Map<number, Cor>();
  const cores = dados.decisoes.map((d): LinhaDaAuditoria => {
    const de = anterior.get(d.municipio);
    anterior.set(d.municipio, d.cor_publicada);
    return {
      tipo: 'cores',
      data: d.publicada_em,
      quem: QUEM_PUBLICOU[d.origem],
      // "Publicada": a cor confirmada sem mudança ("Verde → Verde") não é uma alteração. O ciclo como na Z5 ("Ciclo 4 ·
      // 2026"): o código "2026.4" sozinho confunde.
      oque: `cor publicada de ${nome(d.municipio)} (${nomeDoCiclo(d.ciclo)})`,
      cor: { municipio: d.municipio, ciclo: d.ciclo, ...(de && { de }), para: d.cor_publicada },
    };
  });
  const parametros = alteracoes.map(
    (a): LinhaDaAuditoria => ({ ...a, tipo: 'parametros', ...(ALTERACOES_DE_EXEMPLO.includes(a) && { quem: `${a.quem} (exemplo do desenho)` }) }),
  );
  // Todo registro da sessão entra com o "hoje" da demonstração.
  const registros = anotacoes.map(({ texto, quem }): LinhaDaAuditoria => ({ tipo: 'registros', data: dados.data_referencia, quem, oque: `registro: ${texto}` }));
  // A reabertura de um relatório do ciclo (Tela 6): a nota de lá diz que ela fica na auditoria.
  const reabertos = reaberturas.map(
    (r): LinhaDaAuditoria => ({
      tipo: 'registros',
      data: r.em,
      quem: 'Gestora pedagógica',
      oque: `reabertura do relatório de ${dados.coordenadores.find((c) => c.id === r.coordenador)?.nome ?? r.coordenador} do ${nomeDoCiclo(r.ciclo)}: ${r.motivo}${r.reenviado_em ? ` · reenviado pelo coordenador em ${formatarDia(r.reenviado_em)}` : ''}`,
    }),
  );
  // `sort` é estável: no mesmo dia, as alterações, os registros e as cores, cada grupo do mais novo ao mais antigo.
  const linhas = [...parametros, ...reabertos.reverse(), ...registros, ...cores.reverse()]
    .filter((a) => tipo === 'todos' || a.tipo === tipo)
    .sort((a, b) => b.data.localeCompare(a.data))
    .map((a, i) => ({ ...a, chave: i }));
  // A planilha leva as linhas do filtro; a cor, pelo nome ("Verde").
  const baixarPlanilha = (): void =>
    baixarCsv(
      'semaforo_auditoria.csv',
      ['Data', 'Quem', 'O quê', 'De', 'Para'],
      linhas.map((a) => [
        formatarDia(a.data),
        a.quem,
        a.oque,
        a.cor ? (a.cor.de ? ROTULO_COR[a.cor.de] : '') : (a.de ?? ''),
        a.cor ? ROTULO_COR[a.cor.para] : (a.para ?? ''),
      ]),
    );
  const de = (a: LinhaDaAuditoria): ReactNode => valor(a.cor?.de, a.de);
  const para = (a: LinhaDaAuditoria): ReactNode => valor(a.cor?.para, a.para);
  // L5: o nome do município abre a Ficha, para quem pode abri-la.
  const oque = ({ cor, oque: texto }: LinhaDaAuditoria): ReactNode =>
    cor && perfil.abreFicha ? (
      <>
        cor publicada de{' '}
        <Link to={`${RAIZ}/municipio/${cor.municipio}`} state={estadoDaFicha}>
          {nome(cor.municipio)}
        </Link>{' '}
        ({nomeDoCiclo(cor.ciclo)})
      </>
    ) : (
      texto
    );
  const colunas: ColunaResponsiva<LinhaDaAuditoria & { chave: number }>[] = [
    { title: 'Data', key: 'data', width: LARGURA_DA_DATA, className: 'tabular-nums', render: (_v, a) => formatarDia(a.data) },
    // No celular, quem alterou fica no detalhe da linha: assim "O quê" não quebra letra por letra.
    { title: 'Quem', dataIndex: 'quem', key: 'quem', responsive: VISIVEL_A_PARTIR.sm },
    {
      title: 'O quê',
      key: 'oque',
      className: 'break-words',
      // Abaixo de 576 px (o `sm` da tabela), o De e o Para saem da linha: a mudança vem embaixo do "O quê", sem abrir a linha.
      render: (_v, a) => (
        <>
          <span>{oque(a)}</span>
          {(a.cor || a.para !== undefined) && (
            <span className="mt-1 block min-[576px]:hidden">
              {de(a)} → {para(a)}
            </span>
          )}
        </>
      ),
    },
    { title: 'De', key: 'de', responsive: VISIVEL_A_PARTIR.sm, className: 'break-words', render: (_v, a) => de(a) },
    { title: 'Para', key: 'para', responsive: VISIVEL_A_PARTIR.sm, className: 'break-words', render: (_v, a) => para(a) },
  ];
  return (
    <CartaoZona titulo="Auditoria">
      <Nota>
        Toda alteração fica aqui, com a data e quem alterou: os parâmetros, as cores publicadas e o que foi registrado
        nesta sessão. Ciclos já publicados não mudam.
      </Nota>
      <div className="mb-3">
        <LinhaDeFiltros
          filtros={[{ id: 'adm-aud-tipo', rotulo: 'Tipo', valor: tipo, opcoes: TIPOS_DA_AUDITORIA, aoMudar: setTipo }]}
        >
          <Exportar aoBaixarPlanilha={baixarPlanilha} />
        </LinhaDeFiltros>
      </div>
      <ResponsiveTable<LinhaDaAuditoria & { chave: number }>
        columns={colunas}
        dataSource={linhas}
        rowKey="chave"
        nomeDaLinha={(a) => `${a.oque} em ${formatarDia(a.data)}`}
        pagination={paginacao(imprimindo)}
      />
    </CartaoZona>
  );
}

const ABA: Record<Exclude<AbaAdministracao, 'parametros'>, () => JSX.Element> = { cadastro: Cadastro, mensagens: Mensagens, feriados: Feriados, auditoria: Auditoria };

/** G8: o "Como ler esta tela" e o "Por que assim" da p. 12, com o texto do desenho. */
const COMO_LER = [
  { titulo: 'Onde estou:', texto: 'as cinco áreas das configurações: cadastro único com o ICA, parâmetros, mensagens, feriados e auditoria.' },
  { titulo: 'Faixas de cor:', texto: 'os limites de verde e amarelo de cada indicador, editáveis.' },
  {
    titulo: 'Prazos:',
    texto: 'cada prazo com o valor e a forma de contagem. Itens marcados como sugestão esperam validação da gestão.',
  },
  {
    titulo: 'Regras do Semáforo:',
    texto: 'ciclos por ano, acúmulo de amarelos, ciclos para voltar ao verde e janela das ocorrências.',
  },
  { titulo: 'Vigência:', texto: 'quando os novos valores começam a valer, com o histórico de alterações.' },
] as const;

const POR_QUE =
  'Quase tudo que ainda está em validação vive aqui. Se a gestão decidir mudar um prazo ou um limite, a SPE ajusta nesta tela e o sistema passa a calcular com o novo valor no ciclo escolhido, sem afetar o histórico.';

/** Tela 11: uma das 5 abas, com o nome dela no título; sem aba, ou com uma que não existe, a de parâmetros. */
export default function Administracao(): JSX.Element {
  const { aba = '' } = useParams();
  if (!Object.hasOwn(ABAS_ADMINISTRACAO, aba)) return <Navigate to={`${RAIZ}/configuracoes/parametros`} replace />;
  const ativa = aba as AbaAdministracao;
  const { administracao } = TELAS_DO_DESENHO;
  if (ativa === 'parametros') {
    return (
      <TelaDoDesenho tela={administracao} comoLer={<ComoLerEstaTela itens={COMO_LER} porQue={POR_QUE} />}>
        <AbasDaAdministracao ativa={ativa} />
        <ParametrosDoSemaforo />
      </TelaDoDesenho>
    );
  }
  const Conteudo = ABA[ativa];
  // Só a aba de parâmetros tem desenho (p. 12); as outras 4 ficam sem página (D17) e sem a pergunta, que é a dela.
  const { pagina: _pagina, pergunta: _pergunta, ...semDesenho } = administracao;
  return (
    <TelaDoDesenho tela={{ ...semDesenho, titulo: `Configurações · ${ABAS_ADMINISTRACAO[ativa].titulo}` }}>
      <AbasDaAdministracao ativa={ativa} />
      <Nota>Sem desenho no PDF: montada com as peças do desenho.</Nota>
      {/* T11-08: o padrão de tabela das Z2 e Z3, com o texto no topo da célula (o antd centraliza na vertical). */}
      <div className="[&_.ant-table-tbody>tr>td]:align-top">
        <Conteudo />
      </div>
    </TelaDoDesenho>
  );
}
