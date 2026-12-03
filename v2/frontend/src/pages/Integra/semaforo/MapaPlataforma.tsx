/**
 * O índice do Semáforo: o Mapa da plataforma do desenho V3 (v3_p01; especificação de fidelidade, M-01 a M-08), com os
 * textos do PDF. Cada "Tela N · nome" é um link para a rota da tela; o da linha "Entra em" e os da segunda linha trocam o
 * "Ver como" para o perfil do cartão (N47). O ponto de encontro abre a Ficha sem trocar o perfil.
 */
import type { JSX, ReactNode } from 'react';
import { Link } from 'react-router';

import { VISUAL_SEMAFORO } from '../visual';
import { Bolinha, PilulaCor, SeloNeutro, SeloPrazo, Tendencia } from './componentes/PecasDoDesenho';
import { CabecalhoDaTela } from './componentes/Moldura';
import { HISTORIAS_SEMAFORO } from './dados';
import { RAIZ, usePerfil, type ChavePerfil } from './navegacao';
import { useSemaforoDemo } from './SemaforoDemoContext';
import { useEstadoDaFicha } from './voltarDaFicha';

/** M-03: o caminho do dado, da escuta à ação; o Comitê decide é o único em destaque. */
const CAMINHO: readonly { titulo: string; texto: string; destaque?: true }[] = [
  { titulo: 'Coletas', texto: 'Pesquisa, relatório, ocorrências, escuta, observação' },
  { titulo: '5 indicadores', texto: 'Cada um ganha uma cor por ciclo' },
  { titulo: 'Cor sugerida', texto: 'Regras: pior indicador, vermelho imediato, acúmulo, recuperação' },
  { titulo: 'Comitê decide', texto: 'Confirma, justifica e publica', destaque: true },
  { titulo: 'Tarefas e alertas', texto: 'Prazos por cor, acompanhados até concluir' },
  { titulo: 'Painéis', texto: 'Cada perfil vê o que lhe cabe' },
];

/** Um link de tela: [texto, rota relativa a `RAIZ`]. `FICHA` é a Ficha do município de exemplo. */
type LinkDeTela = readonly [texto: string, rota: string];
const FICHA = 'ficha';

/** M-04 a M-06: os textos de cada cartão, na ordem do desenho (4 × 2). Na segunda linha, texto e links alternam. */
const PORTAS: readonly { perfil: ChavePerfil; nome: string; pergunta: string; entra: LinkDeTela; segunda?: readonly (string | LinkDeTela)[]; sugestao?: true }[] = [
  {
    perfil: 'spe',
    nome: 'SPE e gestora operacional',
    pergunta: 'Qual a cor de cada município neste ciclo?',
    entra: ['Tela 1 · Painel do Comitê', 'comite'],
    segunda: ['Também usa: ', ['Tela 4 · Indicadores para a SPE', 'indicadores'], ' e ', ['Tela 11 · Administração', 'administracao/parametros']],
  },
  {
    perfil: 'gestora_referencia',
    nome: 'Gestora de referência',
    pergunta: 'O que preciso fazer esta semana na minha carteira?',
    entra: ['Tela 3 · Painel da gestora', 'gestora'],
    segunda: ['Registra na ', ['Tela 9 · Reunião de escuta', 'escuta/nova']],
  },
  {
    perfil: 'pedagogica',
    nome: 'Gestora pedagógica',
    pergunta: 'Quais formações observar e quais coordenadores precisam de apoio?',
    entra: ['Tela 6 · Painel da gestora pedagógica', 'pedagogica'],
    segunda: ['Participa da ', ['Tela 1 · Comitê', 'comite']],
  },
  {
    perfil: 'coordenador',
    nome: 'Coordenador pedagógico',
    pergunta: 'O que tenho a enviar e como estou sendo percebido?',
    entra: ['Tela 7 · Painel do coordenador', 'coordenador'],
    sugestao: true,
  },
  {
    perfil: 'relacionamento',
    nome: 'Relacionamento e distribuidores',
    pergunta: 'Recebi um contato do município. Onde registro?',
    entra: ['Tela 8 · Registro de ocorrência', 'ocorrencia/nova'],
  },
  {
    perfil: 'lider',
    nome: 'Líder do NFP',
    pergunta: 'Como está a rede como um todo?',
    entra: ['Tela 5 · Semáforo (consulta)', 'rede'],
    segunda: ['Abre a ', ['Tela 2 · Ficha do município', FICHA]],
  },
  {
    perfil: 'articulador',
    nome: 'Articuladores municipais',
    pergunta: 'Como avalio a parceria em poucos minutos?',
    entra: ['Tela 10 · Pesquisa no celular', 'pesquisa'],
    segunda: ['Sem login, por link ou QR Code'],
  },
];

const CARTAO = 'rounded-xl border border-solid bg-white p-4';
const APOIO = { color: VISUAL_SEMAFORO.textoCabecalho };

function TituloDeSecao({ id, numero, children }: { id: string; numero: number; children: ReactNode }): JSX.Element {
  return (
    <h2 id={id} className="m-0 mb-3 mt-8 flex items-center gap-2 text-[22px] font-bold">
      <Bolinha numero={numero} />
      {children}
    </h2>
  );
}

export default function MapaPlataforma(): JSX.Element {
  const { dados } = useSemaforoDemo();
  const { escolher } = usePerfil();
  const estadoDaFicha = useEstadoDaFicha();
  const { nome, uf } = HISTORIAS_SEMAFORO.vermelho_prazo_hoje;
  const exemplo = dados.municipios.find((m) => m.nome === nome && m.uf === uf) ?? dados.municipios[0];
  const destino = (rota: string): string => `${RAIZ}/${rota === FICHA ? `municipio/${exemplo?.id ?? ''}` : rota}`;
  /** O link de uma tela; com `perfil`, troca o "Ver como" (N47). Negrito e sublinhado, na cor do link (L6). */
  const linkDeTela = ([texto, rota]: LinkDeTela, perfil?: ChavePerfil): JSX.Element => (
    <Link to={destino(rota)} state={estadoDaFicha} onClick={perfil ? () => escolher(perfil) : undefined}>
      <strong>{texto}</strong>
    </Link>
  );
  const borda = { borderColor: VISUAL_SEMAFORO.borda };
  const destaque = { borderColor: VISUAL_SEMAFORO.destaque, borderWidth: 2, background: VISUAL_SEMAFORO.caixa };
  const rotuloDoCartao = 'm-0 text-sm font-bold uppercase tracking-wider';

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
        <ol className="m-0 grid list-none gap-2 p-0 sm:grid-cols-2 lg:grid-cols-3 2xl:flex 2xl:items-stretch">
          {CAMINHO.map((passo, i) => (
            <li key={passo.titulo} className="flex items-center gap-2 2xl:flex-1">
              <div
                className={`${CARTAO} h-full flex-1 border-solid`}
                style={passo.destaque ? destaque : borda}
                {...(passo.destaque && { 'data-destaque': true })}
              >
                <p className="m-0 font-bold">{passo.titulo}</p>
                <p className="m-0 mt-1 text-sm" style={APOIO}>
                  {passo.texto}
                </p>
              </div>
              {i < CAMINHO.length - 1 && (
                <span aria-hidden="true" className="hidden text-xl font-bold 2xl:inline" style={{ color: VISUAL_SEMAFORO.principal }}>
                  →
                </span>
              )}
            </li>
          ))}
        </ol>
      </section>

      <section aria-labelledby="mapa-perfis">
        <TituloDeSecao id="mapa-perfis" numero={2}>
          Sete perfis, sete portas de entrada
        </TituloDeSecao>
        <ul className="m-0 grid list-none gap-3 p-0 md:grid-cols-2 xl:grid-cols-4">
          {PORTAS.map((p) => (
            <li key={p.perfil} aria-labelledby={`mapa-perfil-${p.perfil}`} className={CARTAO} style={borda}>
              <h3 id={`mapa-perfil-${p.perfil}`} className={rotuloDoCartao} style={{ color: VISUAL_SEMAFORO.link }}>
                {p.nome}
              </h3>
              <p className="m-0 mt-2 text-lg font-semibold">“{p.pergunta}”</p>
              <p className="m-0 mt-2" style={APOIO}>
                Entra em: {linkDeTela(p.entra, p.perfil)}
              </p>
              {p.segunda && (
                <p className="m-0" style={APOIO}>
                  {p.segunda.map((parte) => (typeof parte === 'string' ? parte : <span key={parte[1]}>{linkDeTela(parte, p.perfil)}</span>))}
                </p>
              )}
              {p.sugestao && (
                <p className="m-0 mt-1">
                  <SeloNeutro>sugestão</SeloNeutro>
                </p>
              )}
            </li>
          ))}
          <li aria-labelledby="mapa-perfil-encontro" className={CARTAO} style={destaque} data-destaque>
            <h3 id="mapa-perfil-encontro" className={rotuloDoCartao} style={{ color: VISUAL_SEMAFORO.link }}>
              Ponto de encontro
            </h3>
            <p className="m-0 mt-2 text-lg">{linkDeTela(['Tela 2 · Ficha do município', FICHA])}</p>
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
        <div className={`${CARTAO} grid gap-4 md:grid-cols-2 xl:grid-cols-4`} style={borda}>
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
