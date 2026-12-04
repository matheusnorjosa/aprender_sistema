/**
 * Tarefas (`tarefas`, X-01 da especificação de fidelidade de 02/12/2026), com DADOS SIMULADOS. Sem desenho no PDF:
 * montada só com as peças dele. É a tabela da Tela 3 (T3-04 e T3-05) sem o recorte da carteira, com os filtros da L4a
 * (gestora de referência, coordenador, projeto, UF e cor), o tipo (D6: as pendências da Tela 3 abrem esta lista filtrada)
 * e o "Exportar" (L4). Os filtros ficam no endereço, e a ficha aberta daqui volta para a mesma lista. A pesquisa sem
 * resposta só aparece no tipo dela: a tabela da Tela 3 não a tem. A ação de cada linha segue o perfil (`TabelaDeTarefas`):
 * as gestoras registram, a SPE cancela com justificativa.
 *
 * A tabela é a do motor de tarefas (Desenho V3, p. 14), com a coluna "Evidência que conclui"; "Registrar" conclui a
 * tarefa de verdade, com a evidência (o plano na tela do plano de ação; a ata na Tela 9; o resto num diálogo). Embaixo,
 * a referência do d3 p14: "Resposta a cada cor", a situação da tarefa e as regras do motor (`RespostaACadaCor`).
 *
 * X-01 pede "todos os municípios do perfil": a gestora de referência vê só a carteira dela (V2 p4, "Sua carteira" e
 * "E (suas)"), sem o filtro de gestora e sem a observação de formação, como na Tela 3, e os filtros só oferecem o que há
 * na carteira; a gestora vem da sessão (`useGestoraDaDemo`), e não só do endereço.
 */
import { useEffect, useRef, useState, type JSX } from 'react';
import { Link, useSearchParams } from 'react-router';

import { baixarCsv } from '../ica/exportar';
import { formatarDia } from '../ica/componentes/estilos';
import { nomeDoMunicipio } from './componentes/corEAlerta';
import { CartaoZona, Exportar, LinhaDeFiltros, PRAZO, type Filtro } from './componentes/PecasDoDesenho';
import { RespostaACadaCor } from './componentes/RespostaACadaCor';
import { DialogoDaTarefa, TabelaDeTarefas, type ModoDoDialogo } from './componentes/TabelaDeTarefas';
import { carteiraDe, DE_OUTROS, horaDoPrazo, linhasDeTarefas, porUrgencia, situacaoDoPrazo, useGestoraDaDemo, type LinhaTarefa } from './listaDeTarefas';
import { RAIZ, usePerfil } from './navegacao';
import { somarDiasUteisComFeriados } from './feriados';
import { iniciosEmAndamento, passosDoInicio } from './registroDoCoordenador';
import { ROTULO_COR } from './regras';
import { useSemaforoDemo } from './SemaforoDemoContext';

const TIPOS = [
  ['', 'Tarefas de resposta e escuta'],
  ['resposta', 'Resposta à cor'],
  ['escuta', 'Reunião de escuta'],
  ['pesquisa', 'Pesquisa sem resposta'],
] as const;

type Opcao = readonly [valor: string, texto: string];
const ordenar = (opcoes: Opcao[]): Opcao[] => opcoes.sort((a, b) => a[1].localeCompare(b[1], 'pt-BR'));

export default function Tarefas(): JSX.Element {
  const { dados, situacoes, parametros, parametrosDaData } = useSemaforoDemo();
  const daGestora = usePerfil().perfil.chave === 'gestora_referencia';
  const daDemo = useGestoraDaDemo().gestora;
  const [busca, setBusca] = useSearchParams();
  const [dialogo, setDialogo] = useState<{ linha: LinhaTarefa; modo: ModoDoDialogo } | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const refAviso = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    if (aviso) refAviso.current?.focus();
  }, [aviso]);

  const valor = (chave: string): string => busca.get(chave) ?? '';
  const mudar = (chave: string) => (novo: string) =>
    setBusca(
      (antes) => {
        const depois = new URLSearchParams(antes);
        if (novo) depois.set(chave, novo);
        else depois.delete(chave);
        return depois;
      },
      { replace: true },
    );

  const cores = new Map(situacoes.map((s) => [s.municipio, s.cor_vigente]));
  const gestora = daGestora ? String(daDemo?.id ?? '') : valor('gestora');
  const coordenador = valor('coordenador');
  const projeto = valor('projeto');
  const uf = valor('uf');
  const cor = valor('cor');
  const tipo = valor('tipo');
  const municipios = dados.municipios.filter(
    (m) =>
      (!gestora || String(m.gestora_referencia) === gestora) &&
      (!coordenador || m.projetos.some((p) => String(p.coordenador) === coordenador)) &&
      (!projeto || m.projetos.some((p) => p.nome === projeto)) &&
      (!uf || m.uf === uf) &&
      (!cor || cores.get(m.id) === cor),
  );
  // D27: o caminho de início de cada município novo (Tela 7.0) é da gestora de referência, nos municípios da carteira dela
  // que os filtros mostram; a SPE e a gestora pedagógica não registram a articulação (F-2). Antes do 1º contato, ele é
  // uma tarefa da lista, com prazo e situação; depois, o bloco "Início em município novo" leva ao passo de agora.
  const inicios = daGestora ? iniciosEmAndamento(dados).filter((i) => municipios.some((m) => m.id === i.municipio)) : [];
  const doPrimeiroContato: LinhaTarefa[] = inicios
    .filter((i) => i.contatoFeito === null)
    .map((i) => {
      const m = municipios.find((x) => x.id === i.municipio)!;
      // O prazo do 1º contato é o da Tela 11 em vigor no dia em que o coordenador foi informado.
      const dias = parametrosDaData(i.informado.data).dias_uteis_primeiro_contato_sme;
      const prazo = somarDiasUteisComFeriados(i.informado.data, dias);
      return {
        chave: `i${i.informado.id}`,
        tipo: 'inicio',
        municipio: m,
        cor: cores.get(m.id) ?? 'verde',
        tarefa: `1º contato com a SME (${dias} dias úteis)`,
        prazo,
        situacao: situacaoDoPrazo(prazo, dados.data_referencia),
        evidencia: 'Registro do 1º contato (Tela 7.0)',
      };
    });
  const linhas = [...linhasDeTarefas(dados, situacoes, municipios, parametros), ...doPrimeiroContato]
    .filter((l) => (tipo ? l.tipo === tipo : l.tipo !== 'pesquisa') && !(daGestora && DE_OUTROS.has(l.resposta?.chave ?? '')))
    .sort(porUrgencia);

  // V2 p4, "Sua carteira": as opções da gestora de referência saem da carteira dela, e nenhuma dá lista vazia por ser de fora.
  const base = daGestora && daDemo ? carteiraDe(dados, daDemo.id) : dados.municipios;
  const comProjeto = new Set(base.flatMap((m) => m.projetos.map((p) => p.coordenador)));
  const filtroGestora: Filtro = {
    id: 'tarefas-gestora',
    rotulo: 'Gestora de referência',
    valor: gestora,
    opcoes: [
      ['', 'Todas'],
      ...ordenar(dados.pessoas.filter((p) => dados.municipios.some((m) => m.gestora_referencia === p.id)).map((p) => [String(p.id), p.nome] as const)),
    ],
    aoMudar: mudar('gestora'),
  };
  const filtros: Filtro[] = [
    ...(daGestora ? [] : [filtroGestora]),
    {
      id: 'tarefas-coordenador',
      rotulo: 'Coordenador',
      valor: coordenador,
      opcoes: [['', 'Todos'], ...ordenar(dados.coordenadores.filter((c) => comProjeto.has(c.id)).map((c) => [String(c.id), c.nome] as const))],
      aoMudar: mudar('coordenador'),
    },
    {
      id: 'tarefas-projeto',
      rotulo: 'Projeto',
      valor: projeto,
      opcoes: [['', 'Todos'], ...ordenar([...new Set(base.flatMap((m) => m.projetos.map((p) => p.nome)))].map((n) => [n, n] as const))],
      aoMudar: mudar('projeto'),
    },
    {
      id: 'tarefas-uf',
      rotulo: 'UF',
      valor: uf,
      opcoes: [['', 'Todas'], ...ordenar([...new Set(base.map((m) => m.uf))].map((u) => [u, u] as const))],
      aoMudar: mudar('uf'),
    },
    {
      id: 'tarefas-cor',
      rotulo: 'Cor',
      valor: cor,
      opcoes: [
        ['', 'Todas'],
        ['vermelho', 'Vermelho'],
        ['amarelo', 'Amarelo'],
        ['verde', 'Verde'],
      ],
      aoMudar: mudar('cor'),
    },
    { id: 'tarefas-tipo', rotulo: 'Tipo', valor: tipo, opcoes: TIPOS, aoMudar: mudar('tipo') },
  ];

  const baixarPlanilha = (): void =>
    baixarCsv(
      'semaforo_tarefas.csv',
      ['Município', 'Cor', 'Tarefa', 'Prazo', 'Situação', 'Evidência que conclui'],
      linhas.map((l) => [nomeDoMunicipio(l.municipio), ROTULO_COR[l.cor], l.tarefa, l.prazo ? formatarDia(l.prazo) + horaDoPrazo(l.prazo) : '', PRAZO[l.situacao].texto, l.evidencia]),
    );

  return (
    <div className="space-y-4">
      <LinhaDeFiltros filtros={filtros}>
        <Exportar aoBaixarPlanilha={baixarPlanilha} />
      </LinhaDeFiltros>
      <CartaoZona titulo="Tarefas em aberto">
        {/* WCAG 4.1.3: o total muda com os filtros e o leitor de tela ouve o novo número. */}
        <p role="status" className="m-0 mb-3 text-sm">
          {linhas.length} {linhas.length === 1 ? 'tarefa' : 'tarefas'}, ordenadas pela urgência.
        </p>
        {/* Sem `role="status"`: o aviso recebe o foco e é lido por ele; com os dois, o leitor de tela o lia duas vezes. */}
        <p ref={refAviso} tabIndex={-1} className={aviso ? 'm-0 mb-3 font-semibold' : 'sr-only'}>
          {aviso}
        </p>
        <TabelaDeTarefas
          titulo="Tarefas em aberto"
          linhas={linhas}
          vazio="Nenhuma tarefa com estes filtros."
          comEvidencia
          aoRegistrar={(linha) => setDialogo({ linha, modo: 'concluir' })}
          aoCancelar={(linha) => setDialogo({ linha, modo: 'cancelar' })}
        />
      </CartaoZona>
      {/* Fora da tabela e da planilha: some com o filtro de tipo, que é das tarefas. */}
      {!tipo && inicios.some((i) => i.contatoFeito !== null) && (
        <CartaoZona titulo="Início em município novo">
          <ul className="m-0 list-none space-y-2 p-0">
            {inicios.filter((i) => i.contatoFeito !== null).map((i) => {
              const m = dados.municipios.find((x) => x.id === i.municipio)!;
              const passo = passosDoInicio(i, dados.data_referencia)[1] === 'feito' ? 'reunião de articulação com a SME' : 'reunião de alinhamento';
              return (
                <li key={i.informado.id}>
                  <Link to={`${RAIZ}/coordenador/inicio/${m.id}`}>Início no município · {nomeDoMunicipio(m)}</Link>
                  {' · '}
                  {dados.coordenadores.find((c) => c.id === i.coordenador)?.nome} · agora: {passo}
                </li>
              );
            })}
          </ul>
        </CartaoZona>
      )}
      <RespostaACadaCor />
      <DialogoDaTarefa linha={dialogo?.linha ?? null} modo={dialogo?.modo ?? 'concluir'} aoFechar={() => setDialogo(null)} aoTerminar={setAviso} />
    </div>
  );
}
