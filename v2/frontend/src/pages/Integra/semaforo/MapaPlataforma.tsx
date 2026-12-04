/**
 * O índice do Semáforo: o Mapa da plataforma do desenho (i4 p01, Interfaces v4; especificação de fidelidade, M-01 a
 * M-08 e o adendo de 03/12, V-01 e V-02), com os textos do PDF.
 *
 * Links: a p1 do PDF não tem nenhum (`links.md`: p1 = 0). A linha "Entra em" de cada perfil vira link, pela proposta
 * N47 (M-08): ele troca o "Ver como" para o perfil do cartão e abre a porta dele. No cartão do coordenador e do
 * formador, também as telas 7.0, 7.2 e 7.3 das outras linhas viram link, com o perfil do coordenador. A segunda linha dos
 * outros cartões ("Também usa", "Registra na"…) e o ponto de encontro ficam em texto, como no desenho: o ponto de
 * encontro abriria a Ficha sem trocar o perfil, e o coordenador, o Relacionamento e o articulador não abrem a Ficha (D5).
 */
import type { JSX, ReactNode } from 'react';
import { Link } from 'react-router';

import { VISUAL_SEMAFORO } from '../visual';
import { coordenadorDaDemonstracao, municipioNovoDaDemonstracao } from './cicloDoCoordenador';
import { CabecalhoDaTela } from './componentes/Moldura';
import { Bolinha, PilulaCor, SeloPrazo, Tendencia } from './componentes/PecasDoDesenho';
import { ITENS, perfilPorChave, RAIZ, usePerfil, type ChavePerfil } from './navegacao';
import { useSemaforoDemo } from './SemaforoDemoContext';

/** M-03: o caminho do dado, da escuta à ação; o Comitê decide é o único em destaque. */
const CAMINHO: readonly { titulo: string; texto: string; destaque?: true }[] = [
  { titulo: 'Coletas', texto: 'Pesquisa, relatório, ocorrências, escuta, observação' },
  { titulo: '5 indicadores', texto: 'Cada um ganha uma cor por ciclo' },
  { titulo: 'Cor sugerida', texto: 'Regras: pior indicador, vermelho imediato, acúmulo, recuperação' },
  { titulo: 'Comitê decide', texto: 'Confirma, justifica e publica', destaque: true },
  { titulo: 'Tarefas e alertas', texto: 'Prazos por cor, acompanhados até concluir' },
  { titulo: 'Painéis', texto: 'Cada perfil vê o que lhe cabe' },
];

/**
 * M-04 a M-06: os textos de cada cartão, na ordem do desenho (4 × 2). `titulo` quando o cartão junta perfis (o
 * coordenador e o formador, i4 p01); `comeca` é a linha antes do "Entra em" (a Tela 7.0).
 */
const PORTAS: readonly { perfil: ChavePerfil; titulo?: string; pergunta: string; comeca?: string; entra: string; segunda?: string }[] = [
  {
    perfil: 'spe',
    pergunta: 'Qual a cor de cada município neste ciclo?',
    entra: 'Tela 1 · Painel do Comitê',
    segunda: 'Também usa: Tela 4 · Indicadores para a SPE e Tela 11 · Configurações',
  },
  {
    perfil: 'gestora_referencia',
    pergunta: 'O que preciso fazer esta semana na minha carteira?',
    entra: 'Tela 3 · Painel da gestora',
    segunda: 'Registra na Tela 9 · Reunião de escuta',
  },
  {
    perfil: 'pedagogica',
    pergunta: 'Quais formações observar e quais coordenadores precisam de apoio?',
    entra: 'Tela 6 · Painel da gestora pedagógica',
    segunda: 'Participa da Tela 1 · Comitê',
  },
  // V-02: sem o selo "sugestão"; o formador (D19) entra pelo mesmo cartão.
  {
    perfil: 'coordenador',
    titulo: 'Coordenador pedagógico e formador',
    pergunta: 'O que preciso fazer para meus municípios fecharem o ciclo no verde?',
    comeca: 'Tela 7.0 · Início no município',
    entra: 'Tela 7.1 · Painel do ciclo',
  },
  { perfil: 'relacionamento', pergunta: 'Recebi um contato do município. Onde registro?', entra: 'Tela 8 · Registro de ocorrência' },
  {
    perfil: 'lider',
    pergunta: 'Como está a rede como um todo?',
    entra: 'Tela 5 · Semáforo (consulta)',
    segunda: 'Abre a Tela 2 · Ficha do município',
  },
  {
    perfil: 'articulador',
    pergunta: 'Como avalio a parceria em poucos minutos?',
    entra: 'Tela 10 · Pesquisa no celular',
    segunda: 'Sem login, por link ou QR Code',
  },
];

const CARTAO = 'rounded-xl border border-solid bg-white p-4';
const APOIO = { color: VISUAL_SEMAFORO.textoCabecalho };
const BORDA = { borderColor: VISUAL_SEMAFORO.borda };
/** O destaque do desenho (borda de 2 px e fundo verde-claro). A borda fica no fundo da página: o verde principal dá 3:1. */
const DESTAQUE = { borderColor: VISUAL_SEMAFORO.principal, borderWidth: 2, background: VISUAL_SEMAFORO.caixa };
const ROTULO_DO_CARTAO = 'm-0 text-sm font-bold uppercase tracking-wider';

function TituloDeSecao({ id, numero, children }: { id: string; numero: number; children: ReactNode }): JSX.Element {
  return (
    <h2 id={id} className="m-0 mb-3 mt-8 flex items-center gap-2 text-[22px] font-bold">
      <Bolinha numero={numero} />
      {children}
    </h2>
  );
}

export default function MapaPlataforma(): JSX.Element {
  const { escolher } = usePerfil();
  const { dados } = useSemaforoDemo();
  // A Tela 7.0 é de um município novo do coordenador (D27: na demonstração, o do "coordenador informado" mais recente).
  const novo = municipioNovoDaDemonstracao(dados, coordenadorDaDemonstracao(dados));
  const doCoordenador = (rota: string, texto: string): JSX.Element => (
    <Link to={`${RAIZ}/${rota}`} onClick={() => escolher('coordenador')}>
      <strong>{texto}</strong>
    </Link>
  );

  return (
    <div className="max-w-[1500px]">
      <CabecalhoDaTela tela={{ linhaDeCima: 'Semáforo de risco municipal · Módulo 2', titulo: 'Mapa da plataforma: quem entra, por qual porta e para quê' }} />
      <p className="m-0 max-w-4xl text-base" style={APOIO}>
        Antes de desenhar qualquer tela, partimos de uma pergunta: <strong>o que cada pessoa precisa resolver quando abre o sistema?</strong> Cada
        perfil entra direto na tela que responde à sua pergunta. As demais telas deste quadro seguem a mesma lógica: primeiro a pergunta, depois as
        zonas da tela numeradas, e por fim o porquê de cada escolha.
      </p>

      <section aria-labelledby="mapa-caminho">
        <TituloDeSecao id="mapa-caminho" numero={1}>
          O caminho do dado: da escuta à ação
        </TituloDeSecao>
        {/* Em linha, ligados por "→", a partir de 1200 px; abaixo, onde os 6 não cabem, um embaixo do outro, com a seta
            virada para baixo. */}
        <ol className="m-0 flex list-none flex-col gap-2 p-0 xl:flex-row xl:items-stretch">
          {CAMINHO.map((passo, i) => (
            <li key={passo.titulo} className="flex flex-col items-center gap-2 xl:min-w-0 xl:flex-1 xl:flex-row">
              <div
                className={`${CARTAO} w-full flex-1 self-stretch xl:p-3`}
                style={passo.destaque ? DESTAQUE : BORDA}
                {...(passo.destaque && { 'data-destaque': true })}
              >
                <p className="m-0 text-base font-bold">
                  {passo.titulo}
                  {passo.destaque && <span className="sr-only"> (em destaque)</span>}
                </p>
                <p className="m-0 mt-1 text-sm" style={APOIO}>
                  {passo.texto}
                </p>
              </div>
              {i < CAMINHO.length - 1 && (
                <span aria-hidden="true" className="rotate-90 text-xl font-bold xl:rotate-0" style={{ color: VISUAL_SEMAFORO.principal }}>
                  →
                </span>
              )}
            </li>
          ))}
        </ol>
      </section>

      <section aria-labelledby="mapa-perfis">
        <TituloDeSecao id="mapa-perfis" numero={2}>
          Os perfis e suas portas de entrada
        </TituloDeSecao>
        <ul className="m-0 grid list-none gap-3 p-0 md:grid-cols-2 xl:grid-cols-4">
          {PORTAS.map((p) => {
            const { nome, porta } = perfilPorChave(p.perfil);
            return (
              <li key={p.perfil} aria-labelledby={`mapa-perfil-${p.perfil}`} className={CARTAO} style={BORDA}>
                <h3 id={`mapa-perfil-${p.perfil}`} className={ROTULO_DO_CARTAO} style={{ color: VISUAL_SEMAFORO.link }}>
                  {p.titulo ?? nome}
                </h3>
                <p className="m-0 mt-2 text-lg font-semibold">“{p.pergunta}”</p>
                {p.comeca && novo !== null && (
                  <p className="m-0 mt-2" style={APOIO}>
                    Começa na {doCoordenador(`coordenador/inicio/${novo}`, p.comeca)}
                  </p>
                )}
                <p className={`m-0 ${p.comeca ? '' : 'mt-2'}`} style={APOIO}>
                  Entra em:{' '}
                  <Link to={`${RAIZ}/${porta}`} onClick={() => escolher(p.perfil)}>
                    <strong>{p.entra}</strong>
                  </Link>
                </p>
                {p.segunda && (
                  <p className="m-0" style={APOIO}>
                    {p.segunda}
                  </p>
                )}
                {p.perfil === 'coordenador' && (
                  <p className="m-0" style={APOIO}>
                    Registra na {doCoordenador(ITENS.registrarCiclo.rota, '7.2')} e envia o relatório na {doCoordenador(ITENS.relatorioCiclo.rota, '7.3')}
                  </p>
                )}
              </li>
            );
          })}
          <li aria-labelledby="mapa-perfil-encontro" className={CARTAO} style={DESTAQUE} data-destaque>
            <h3 id="mapa-perfil-encontro" className={ROTULO_DO_CARTAO} style={{ color: VISUAL_SEMAFORO.link }}>
              Ponto de encontro
            </h3>
            <span className="sr-only">Em destaque.</span>
            <p className="m-0 mt-2 text-lg font-bold">Tela 2 · Ficha do município</p>
            <p className="m-0 mt-2" style={APOIO}>
              Um clique no nome de qualquer município, em qualquer tela, abre a ficha completa.
            </p>
          </li>
        </ul>
      </section>

      <section aria-labelledby="mapa-linguagem">
        <TituloDeSecao id="mapa-linguagem" numero={3}>
          Uma só linguagem visual em todas as telas
        </TituloDeSecao>
        <div className={`${CARTAO} grid gap-4 md:grid-cols-2 xl:grid-cols-4`} style={BORDA}>
          <div>
            <h3 className="m-0 mb-2 text-base font-bold">Cor sempre com nome e ícone</h3>
            <p className="m-0 flex flex-wrap gap-2">
              <PilulaCor cor="verde" />
              <PilulaCor cor="amarelo" />
              <PilulaCor cor="vermelho" />
              <PilulaCor cor="sem_dado" />
            </p>
          </div>
          <div>
            <h3 className="m-0 mb-2 text-base font-bold">Tendência desde o ciclo anterior</h3>
            <p className="m-0 flex flex-wrap gap-2">
              <Tendencia tipo="piorou" />
              <Tendencia tipo="melhorou" />
              <Tendencia tipo="recuperacao" />
            </p>
          </div>
          <div>
            <h3 className="m-0 mb-2 text-base font-bold">Situação de prazos</h3>
            <p className="m-0 flex flex-wrap gap-2">
              <SeloPrazo situacao="no_prazo" />
              <SeloPrazo situacao="vence_hoje" />
              <SeloPrazo situacao="vencida" />
              <SeloPrazo situacao="concluida" />
            </p>
          </div>
          <div>
            <h3 className="m-0 mb-2 text-base font-bold">Sempre presentes</h3>
            <p className="m-0 text-sm" style={APOIO}>
              Filtros no topo · tabela ao lado de cada gráfico · exportar PDF e planilha · confidencial com cadeado
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
