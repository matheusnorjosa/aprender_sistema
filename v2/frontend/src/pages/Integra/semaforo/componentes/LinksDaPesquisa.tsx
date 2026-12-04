/**
 * N19 (PR K): "Enviar pesquisa do ciclo" da gestora de referência (Tela 3, Z5) gera os links e o QR Code do ciclo, um por
 * articulador dos municípios da carteira (decisões 73 e S10; V2 p. 7). DADOS SIMULADOS: na demonstração, nada é enviado
 * e o link abre a Tela 10 nesta aba; na versão real, a gestora manda cada link ao articulador, sem o coordenador.
 */
import { useState, type JSX } from 'react';
import { Link } from 'react-router';
import { Modal, QRCode } from 'antd';

import { formatarDia } from '../../ica/componentes/estilos';
import { VISUAL_SEMAFORO } from '../../visual';
import { nomeDoCiclo, periodoDoCiclo, type MunicipioSemaforo } from '../dados';
import { caminhoDoLink, estadoDoLink, linksDoMunicipio, NOME_DO_ESTADO, tokenDoLink } from '../linkDaPesquisa';
import { usePerfil } from '../navegacao';
import { diasUteis } from '../regras';
import { useSemaforoDemo } from '../SemaforoDemoContext';
import { nomeDoMunicipio } from './corEAlerta';
import { BotaoSecundario, CLASSE_LINK } from './PecasDoDesenho';

/**
 * O antd desenha o diálogo fora da moldura (portal no `body`), onde as regras do `integra.css` não chegam: a cor (L6), o
 * sublinhado (WCAG 1.4.1) e o contorno de foco (2.4.7) vão no próprio elemento. O sublinhado é `!important`: o reset do
 * antd (`:where(.css-…) a:focus, a:hover { text-decoration: none }`) o tirava no foco.
 */
const CLASSE_LINK_DIALOGO = '!underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1e7a3d]';
const COR_DO_LINK = { color: VISUAL_SEMAFORO.link };

export function LinksDaPesquisa({ aberto, carteira, aoFechar }: { aberto: boolean; carteira: readonly MunicipioSemaforo[]; aoFechar: () => void }): JSX.Element {
  const { dados, parametros } = useSemaforoDemo();
  const { escolher } = usePerfil();
  /** O token do link com o QR Code aberto: um de cada vez. */
  const [qr, setQr] = useState<string | null>(null);
  const ciclo = dados.ciclo_atual;
  const { envio_pesquisa, prazo_pesquisa } = periodoDoCiclo(ciclo, parametros);
  return (
    <Modal
      open={aberto}
      title={`Links da pesquisa · ${nomeDoCiclo(ciclo)}`}
      closable={{ 'aria-label': 'Fechar' }}
      onCancel={aoFechar}
      footer={<BotaoSecundario onClick={aoFechar}>Fechar</BotaoSecundario>}
    >
      <p className="m-0">
        Envio em {formatarDia(envio_pesquisa)}, resposta até {formatarDia(prazo_pesquisa)} ({diasUteis(parametros.dias_uteis_pesquisa)}). Um
        link por articulador, sem passar pelo coordenador; cada link aceita uma resposta só e expira no fim do prazo.
      </p>
      <p className="m-0 mt-1 text-sm">Na demonstração, nada é enviado: o link abre a pesquisa nesta aba, como o articulador veria.</p>
      <ul className="m-0 mt-3 list-none space-y-3 p-0">
        {carteira.map((m) => (
          <li key={m.id}>
            <p className="m-0 font-semibold">{nomeDoMunicipio(m)}</p>
            <ul className="m-0 list-none space-y-1 p-0">
              {linksDoMunicipio(dados, m).map((link) => {
                const token = tokenDoLink(link);
                const caminho = caminhoDoLink(link);
                const mostrando = qr === token;
                return (
                  <li key={token}>
                    <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      {/* A Tela 10 é só de quem responde: o link troca o "Ver como" para o articulador antes de navegar, como o
                          "Abrir" da faixa. No "voltar", a rota devolve a gestora (o articulador não tem o painel dela). */}
                      <Link
                        to={caminho}
                        onClick={() => escolher('articulador')}
                        className={`${CLASSE_LINK_DIALOGO} font-semibold`}
                        style={COR_DO_LINK}
                      >
                        {link.articulador}
                        {/* Vários "Articulador(a) A" na carteira: o nome do link diz o município, como o do QR Code. */}
                        <span className="sr-only">, {nomeDoMunicipio(m)}</span>
                      </Link>
                      <span>{NOME_DO_ESTADO[estadoDoLink(dados, link, parametros)]}</span>
                      <button
                        type="button"
                        className={`${CLASSE_LINK} ${CLASSE_LINK_DIALOGO} min-h-6`}
                        style={COR_DO_LINK}
                        // O nome começa pelo texto visível (WCAG 2.5.3) e diz de qual link é.
                        aria-label={`QR Code do link de ${link.articulador}, ${nomeDoMunicipio(m)}`}
                        aria-expanded={mostrando}
                        onClick={() => setQr(mostrando ? null : token)}
                      >
                        QR Code
                      </button>
                    </span>
                    {mostrando && (
                      <div className="mt-2">
                        {/* O QR Code é o mesmo endereço do link ao lado, para a câmera do celular: o leitor de tela fica com o link. */}
                        <div data-qr aria-hidden="true" className="w-fit">
                          <QRCode value={`${window.location.origin}${caminho}`} type="svg" size={128} bordered={false} />
                        </div>
                        {/* A rota pede login e a demonstração vive nesta aba: o QR Code não abre no celular de quem assiste. */}
                        <p className="m-0 mt-1 text-sm">
                          Na versão real, o articulador aponta a câmera do celular para este código. Na demonstração, use o link ao lado.
                        </p>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </li>
        ))}
      </ul>
    </Modal>
  );
}
