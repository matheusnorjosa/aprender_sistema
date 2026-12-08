/**
 * O índice do Semáforo: o Mapa da plataforma do Desenho v6 (p. 1, 07/12/2026), com os textos dele: a faixa verde com a
 * ilustração, os cartões com a pergunta de cada perfil, a linguagem visual e o índice das telas.
 *
 * Fora do desenho, por decisão do dono: as setas seguem o componente `Tendencia` (▲ melhorou, ▼ piorou) e a Tela 11 se
 * chama "Configurações".
 *
 * Links (o PDF não desenha nenhum): o cartão inteiro troca o "Ver como" e abre a porta do perfil (N47, M-08); cada item do
 * índice abre a tela com o perfil de quem entra por aquele endereço. O ponto de encontro fica em texto: abriria a Ficha
 * sem trocar o perfil, e o coordenador, o Relacionamento e o articulador não abrem a Ficha (D5).
 *
 * Contraste: o verde-claro do desenho (#4caf7a) reprova no AA. Com texto branco e nas aspas fica o #39845c (4,5:1; o
 * original dá 2,7), e na linha de cima da faixa escura, o #73c298 (4,5:1; o original dá 3,5).
 */
import type { JSX, ReactNode } from 'react';
import { Link } from 'react-router';
import {
  BgColorsOutlined,
  CarryOutOutlined,
  EnvironmentFilled,
  EyeFilled,
  FileDoneOutlined,
  LineChartOutlined,
  MobileOutlined,
  ReadOutlined,
  TeamOutlined,
  UnorderedListOutlined,
  UserOutlined,
} from '@ant-design/icons';

import ilustracao from '../../../assets/integra-semaforo-abertura.png';
import { VISUAL_SEMAFORO } from '../visual';
import { LogoA } from './componentes/Moldura';
import { PilulaCor, Selo, SeloPrazo, Tendencia } from './componentes/PecasDoDesenho';
import { DEMONSTRACAO_DO_COORDENADOR, HISTORIAS_SEMAFORO } from './dados';
import { perfilDaRota, perfilPorChave, RAIZ, usePerfil, type ChavePerfil } from './navegacao';
import { useSemaforoDemo } from './SemaforoDemoContext';

const ESCURO = '#0b4f3c';
const CLARO = '#39845c';
const CLARO_NA_FAIXA = '#73c298';
const TEXTO_NA_FAIXA = '#e3f2e8';
const MEDIO = '#1e7a55';
const FUNDO_CLARO = '#eaf6ee';
const BORDA = '#cdebd3';
const TEXTO = '#1f1f1f';
const APOIO = VISUAL_SEMAFORO.apoio;

/**
 * Os cartões dos perfis, na ordem do desenho (4 × 2, com o ponto de encontro no fim). `rotulo` troca o nome do perfil no
 * cartão; `completa` é a "Visão completa", sem pergunta, a porta da Líder do NFP e da Diretoria.
 */
const PORTAS: readonly { perfil: ChavePerfil; rotulo?: string; icone: ReactNode; texto: string; completa?: true; sugestao?: true; nota?: string }[] = [
  { perfil: 'spe', icone: <FileDoneOutlined aria-hidden="true" />, texto: 'Qual a cor de cada município neste ciclo?' },
  { perfil: 'gestora_referencia', icone: <UnorderedListOutlined aria-hidden="true" />, texto: 'O que preciso fazer esta semana na minha carteira?' },
  { perfil: 'pedagogica', icone: <ReadOutlined aria-hidden="true" />, texto: 'Quais formações observar e quais coordenadores precisam de apoio?' },
  { perfil: 'coordenador', icone: <UserOutlined aria-hidden="true" />, texto: 'O que tenho a enviar e como estou sendo percebido?', sugestao: true },
  {
    perfil: 'relacionamento',
    rotulo: 'Relacionamento e Comercial',
    icone: <TeamOutlined aria-hidden="true" />,
    texto: 'Recebi um contato ou um município novo. Onde registro?',
  },
  { perfil: 'articulador', icone: <MobileOutlined aria-hidden="true" />, texto: 'Como avalio a parceria em poucos minutos?', nota: 'Envia link ou QR Code' },
  { perfil: 'lider', rotulo: 'Visão completa', icone: <EyeFilled aria-hidden="true" />, texto: 'Direção, SPE e Líder do NFP', completa: true },
];

/** "As telas deste caderno": [número, nome, quem usa, rota]. */
const TELAS: readonly (readonly [string, string, string, string])[] = [
  ['1', 'Painel do Comitê', 'SPE e gestora operacional', 'comite'],
  ['2', 'Ficha do município', 'todos', 'municipio'],
  ['3', 'Painel da gestora', 'gestora de referência', 'gestora'],
  ['4', 'Indicadores para a SPE', 'SPE', 'indicadores'],
  ['5', 'Semáforo · visão geral', 'Líder do NFP e gestoras', 'rede'],
  ['6', 'Painel da gestora pedagógica', 'gestora pedagógica', 'pedagogica'],
  ['7.0', 'Início no município', 'coordenador e gestora de referência', 'coordenador/inicio'],
  ['7.1', 'Painel do ciclo', 'coordenador', 'coordenador'],
  ['7.2', 'Registro rápido no celular', 'coordenador e formador', 'coordenador/registrar'],
  ['7.3', 'Relatório do ciclo', 'coordenador', 'coordenador/relatorio'],
  ['8', 'Registro de ocorrência e início dos 32 passos', 'Relacionamento e Comercial', 'ocorrencia/nova'],
  ['9', 'Reunião de escuta', 'gestora de referência', 'escuta/nova'],
  ['10', 'Pesquisa no celular', 'articuladores', 'pesquisa'],
  ['11', 'Configurações', 'SPE e gestora operacional', 'configuracoes/parametros'],
];

/** A Ficha e a 7.0 são de um município: o índice abre o do exemplo da demonstração. */
const EXEMPLO: Readonly<Record<string, { nome: string; uf: string }>> = {
  municipio: HISTORIAS_SEMAFORO.vermelho_prazo_hoje,
  'coordenador/inicio': DEMONSTRACAO_DO_COORDENADOR.municipio_novo,
};

const CAIXA = 'rounded-md border-2 border-solid bg-white';

function TituloDeSecao({ id, numero, titulo, apoio }: { id: string; numero: number; titulo: string; apoio: string }): JSX.Element {
  return (
    <div className="mb-3 mt-6 flex flex-wrap items-center gap-x-4 gap-y-1">
      <h2 id={id} className="m-0 flex items-center gap-3 text-xl font-bold" style={{ color: ESCURO }}>
        <span aria-hidden="true" className="inline-flex h-8 w-10 shrink-0 items-center justify-center text-base" style={{ backgroundColor: CLARO, color: '#fff' }}>
          {numero}
        </span>
        {titulo}
      </h2>
      <p className="m-0 text-sm italic" style={{ color: APOIO }}>
        {apoio}
      </p>
    </div>
  );
}

function FaixaDoCartao({ id, icone, fundo, children }: { id: string; icone: ReactNode; fundo: string; children: ReactNode }): JSX.Element {
  return (
    <h3 id={id} className="m-0 flex items-center gap-3 px-4 py-3 text-sm font-bold uppercase tracking-wider" style={{ backgroundColor: fundo, color: '#fff' }}>
      <span className="text-lg leading-none">{icone}</span>
      {children}
    </h3>
  );
}

function TituloDaLinguagem({ icone, children }: { icone: ReactNode; children: ReactNode }): JSX.Element {
  return (
    <h3 className="m-0 mb-2 flex items-center gap-2 text-base font-bold" style={{ color: ESCURO }}>
      {icone}
      {children}
    </h3>
  );
}

export default function MapaPlataforma(): JSX.Element {
  const { escolher } = usePerfil();
  const { dados } = useSemaforoDemo();
  const caminhoDaTela = (rota: string): string => {
    const exemplo = EXEMPLO[rota];
    return exemplo ? `${rota}/${dados.municipios.find((m) => m.nome === exemplo.nome && m.uf === exemplo.uf)?.id}` : rota;
  };

  return (
    // Sem o ajuste, a impressão tira os fundos e o texto branco some no papel.
    <div className="max-w-[1500px] [-webkit-print-color-adjust:exact] [print-color-adjust:exact]">
      <div className="flex flex-wrap items-center gap-6 rounded-md p-5 sm:p-8" style={{ backgroundColor: ESCURO, color: TEXTO_NA_FAIXA }}>
        <LogoA tamanho={92} />
        <div className="min-w-[min(20rem,100%)] flex-1">
          <p className="m-0 text-sm font-bold uppercase tracking-[0.2em]" style={{ color: CLARO_NA_FAIXA }}>
            Semáforo de risco municipal · Módulo 2
          </p>
          <h1 className="mx-0 my-2 font-bold leading-tight" style={{ color: '#fff', fontSize: 'clamp(1.625rem, 3vw, 2rem)' }}>
            Mapa da plataforma: quem entra, por qual porta e para quê
          </h1>
          <p className="m-0">
            Antes de desenhar qualquer tela, partimos de uma pergunta:{' '}
            <strong style={{ color: '#fff' }}>o que cada pessoa precisa resolver quando abre o sistema?</strong> Cada perfil entra direto na tela
            que responde à sua pergunta. As demais telas seguem a mesma lógica: primeiro a pergunta, depois as zonas da tela numeradas e, por fim,
            o porquê de cada escolha.
          </p>
        </div>
        <img
          src={ilustracao}
          alt="Onde acender o alerta primeiro? Um semáforo ao lado de um mapa de municípios em três situações: tranquilo (verde), atenção (amarelo) e prioridade (vermelho)."
          width={1260}
          height={900}
          className="h-auto w-52 max-w-full rounded-xl"
        />
      </div>

      <section aria-labelledby="mapa-perfis">
        <TituloDeSecao id="mapa-perfis" numero={1} titulo="Seis perfis, seis portas de entrada" apoio="cada pessoa entra pela tela que responde à sua pergunta" />
        <ul className="m-0 grid list-none gap-4 p-0 md:grid-cols-2 xl:grid-cols-4">
          {PORTAS.map((p) => {
            const { nome, porta } = perfilPorChave(p.perfil);
            const id = `mapa-perfil-${p.perfil}`;
            return (
              <li key={p.perfil} aria-labelledby={id}>
                {/* O cartão inteiro é o link: o contorno de foco fica fora dele, no fundo claro da página. */}
                <Link
                  to={`${RAIZ}/${porta}`}
                  onClick={() => escolher(p.perfil)}
                  className={`${CAIXA} flex h-full flex-col overflow-hidden no-underline hover:shadow-md`}
                  style={{ borderColor: p.completa ? ESCURO : BORDA, backgroundColor: p.completa ? ESCURO : '#fff' }}
                >
                  <FaixaDoCartao id={id} icone={p.icone} fundo={p.completa ? CLARO : ESCURO}>
                    {p.rotulo ?? nome}
                  </FaixaDoCartao>
                  <div className="flex min-h-28 flex-1 flex-col items-start justify-center gap-2 p-4">
                    <p className="m-0 text-lg font-bold" style={{ color: p.completa ? '#fff' : TEXTO }}>
                      {p.completa ? (
                        p.texto
                      ) : (
                        <>
                          <span style={{ color: CLARO }}>“</span>
                          {p.texto}
                          <span style={{ color: CLARO }}>”</span>
                        </>
                      )}
                    </p>
                    {p.sugestao && (
                      <span className="uppercase">
                        <Selo tom="verde">sugestão</Selo>
                      </span>
                    )}
                    {p.nota && (
                      <p className="m-0 text-sm" style={{ color: APOIO }}>
                        <span aria-hidden="true">› </span>
                        {p.nota}
                      </p>
                    )}
                  </div>
                </Link>
              </li>
            );
          })}
          <li aria-labelledby="mapa-perfil-encontro" className={`${CAIXA} flex flex-col overflow-hidden`} style={{ borderColor: ESCURO, backgroundColor: FUNDO_CLARO }}>
            <FaixaDoCartao id="mapa-perfil-encontro" icone={<EnvironmentFilled aria-hidden="true" />} fundo={MEDIO}>
              Ponto de encontro
            </FaixaDoCartao>
            <div className="flex-1 p-4">
              <p className="m-0 text-lg font-bold" style={{ color: ESCURO }}>
                Tela 2 · Ficha do município
              </p>
              <p className="m-0 mt-2" style={{ color: TEXTO }}>
                Um clique no nome de qualquer município, em qualquer tela, abre a ficha completa.
              </p>
            </div>
          </li>
        </ul>
      </section>

      <section aria-labelledby="mapa-linguagem">
        <TituloDeSecao id="mapa-linguagem" numero={2} titulo="Uma só linguagem visual em todas as telas" apoio="a mesma leitura de cor, tendência e prazo em qualquer lugar" />
        <div className="grid gap-4 lg:grid-cols-3">
          <div className={`${CAIXA} p-4`} style={{ borderColor: BORDA }}>
            <TituloDaLinguagem icone={<BgColorsOutlined aria-hidden="true" />}>Cor sempre com nome e ícone</TituloDaLinguagem>
            <p className="m-0 flex flex-wrap gap-2">
              <PilulaCor cor="verde" />
              <PilulaCor cor="amarelo" />
              <PilulaCor cor="vermelho" />
              <PilulaCor cor="sem_dado" />
            </p>
          </div>
          <div className={`${CAIXA} p-4`} style={{ borderColor: BORDA }}>
            <TituloDaLinguagem icone={<LineChartOutlined aria-hidden="true" />}>Tendência desde o ciclo anterior</TituloDaLinguagem>
            <p className="m-0 flex flex-wrap gap-2">
              <Tendencia tipo="piorou" />
              <Tendencia tipo="melhorou" />
              <Tendencia tipo="recuperacao" />
            </p>
          </div>
          <div className={`${CAIXA} p-4`} style={{ borderColor: BORDA }}>
            <TituloDaLinguagem icone={<CarryOutOutlined aria-hidden="true" />}>Situação de prazos</TituloDaLinguagem>
            <p className="m-0 flex flex-wrap gap-2">
              <SeloPrazo situacao="no_prazo" />
              <SeloPrazo situacao="vence_hoje" />
              <SeloPrazo situacao="vencida" />
              <SeloPrazo situacao="concluida" />
            </p>
          </div>
        </div>
      </section>

      <section aria-labelledby="mapa-telas">
        <TituloDeSecao id="mapa-telas" numero={3} titulo="As telas deste caderno" apoio="uma página por tela, na ordem em que aparecem" />
        <ul className="m-0 grid list-none gap-2 p-0 sm:grid-cols-2 lg:grid-cols-4 min-[1440px]:grid-cols-7">
          {TELAS.map(([numero, nome, quem, rota]) => {
            const caminho = caminhoDaTela(rota);
            return (
              <li key={numero}>
                <Link
                  to={`${RAIZ}/${caminho}`}
                  onClick={() => escolher(perfilDaRota(caminho))}
                  className={`${CAIXA} block h-full p-2.5 text-sm no-underline hover:underline`}
                  style={{ borderColor: BORDA, color: TEXTO }}
                >
                  <strong style={{ color: ESCURO }}>Tela {numero}</strong> · {nome}
                  <span className="block text-xs" style={{ color: APOIO }}>
                    {quem}
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      </section>

      <p className="m-0 mt-4 text-sm" style={{ color: APOIO }}>
        <strong>Dados simulados:</strong> pessoas fictícias, municípios reais, tempos estimados pelo relatório. Nada é gravado.{' '}
        <strong style={{ color: MEDIO }}>Aprender Editora · Integra</strong>
      </p>
    </div>
  );
}
