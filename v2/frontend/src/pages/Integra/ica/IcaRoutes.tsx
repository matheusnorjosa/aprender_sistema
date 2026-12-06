/**
 * ICA (Índice de Carga de Acompanhamento): sub-rotas, o aviso de quem vê cada tela na versão real
 * (`quemVe.ts`) e o menu local das telas.
 *
 * Montado em `/integra/ica/*` por `IntegraRoutes`. O menu é uma lista de links que quebra linha
 * (sem rolagem horizontal em nenhuma largura); a tela atual leva `aria-current="page"`.
 * A ficha do coordenador abre pelo painel (`coordenador/:id`), sem item no menu. Configurações (os pesos e as faixas) é o
 * último item, como em cada ferramenta da Integra (decisão do dono de 03/12/2026); o endereço antigo `pesos` leva a ela.
 *
 * Trava de verdade (decisão do dono de 03/12/2026, saída A): o ICA inteiro exige a policy `access_ica` (SPE, as 5
 * gerentes da Superintendência, os superusuários e, desde 04/12/2026, a Diretoria, como a Líder do NFP) e
 * Configurações e Comparativo exigem `manage_ica_pesos` (SPE e superusuários). Quem não tem vê `SemAcessoIca`, e o
 * menu esconde o que a conta não abre. Quem decide é o servidor (`/api/me/policies/`).
 */
import type { JSX } from 'react';
import { Link, Navigate, NavLink, Outlet, Route, Routes, useMatch } from 'react-router';

import { RequirePolicy } from '../../../components/access/RequirePolicy';
import { useAcesso } from '../../../contexts/AcessoContext';
import { QUEM_VE, type TelaQuemVe } from '../quemVe';
import AlertasIca from './AlertasIca';
import Comparativo from './Comparativo';
import FichaCoordenador from './FichaCoordenador';
import Historico from './Historico';
import PainelIca from './PainelIca';
import PesosFaixas from './PesosFaixas';
import SemAcessoIca from './SemAcessoIca';
import Simulador from './Simulador';
import VisaoGerencia from './VisaoGerencia';

/**
 * Itens do menu local, na ordem de uso. `fim`: só marca quando o endereço é exatamente esse. `daSpe`: só aparece para
 * quem tem `manage_ica_pesos`; a rota da tela precisa de `soDaSpe(...)` em `IcaRoutes`, senão abre pelo endereço.
 */
const TELAS_DO_ICA: readonly { para: string; rotulo: string; fim?: boolean; daSpe?: boolean }[] = [
  { para: '/integra/ica', rotulo: 'Painel', fim: true },
  { para: '/integra/ica/simulador', rotulo: 'Simulador' },
  { para: '/integra/ica/gerencias', rotulo: 'Por gerência' },
  { para: '/integra/ica/comparativo', rotulo: 'Comparativo', daSpe: true },
  { para: '/integra/ica/historico', rotulo: 'Histórico' },
  { para: '/integra/ica/alertas', rotulo: 'Alertas' },
  { para: '/integra/ica/configuracoes', rotulo: 'Configurações', daSpe: true },
];

/**
 * Quem abre a tela no protótipo, desde a trava de 03/12/2026: vai embaixo do aviso da versão real. Nas telas só da
 * SPE, o aviso da versão real já diz "SPE e superusuários", e a segunda frase não repete a primeira.
 */
const NO_PROTOTIPO = {
  ica: 'No protótipo, abrem o ICA a SPE, as 5 gerentes da Superintendência, a Diretoria (como a Líder do NFP) e os superusuários.',
  daSpe: 'No protótipo também.',
} as const;
const TELAS_DA_SPE: ReadonlySet<string> = new Set(
  TELAS_DO_ICA.filter((t) => t.daSpe === true).map((t) => t.para.slice('/integra/ica/'.length)),
);

/**
 * O aviso "Na versão real, quem vê esta tela: …" da tela aberta e quem a abre no protótipo. A chave de `quemVe.ts` é
 * o primeiro trecho do caminho (o índice é `painel`; `configuracoes` usa a linha `pesos`); endereço desconhecido, que
 * ainda vai voltar para o painel, fica sem aviso.
 */
function useAvisoQuemVe(): { aviso: string; noPrototipo: string } | null {
  const chave = useMatch('/integra/ica/:tela/*')?.params.tela ?? 'painel';
  const tela = (QUEM_VE as Partial<Record<string, TelaQuemVe>>)[chave === 'configuracoes' ? 'pesos' : chave];
  if (tela?.modulo !== 'ICA') return null;
  return { aviso: tela.aviso, noPrototipo: TELAS_DA_SPE.has(chave) ? NO_PROTOTIPO.daSpe : NO_PROTOTIPO.ica };
}

function MolduraIca(): JSX.Element {
  const aviso = useAvisoQuemVe();
  const { caps } = useAcesso();
  const telas = TELAS_DO_ICA.filter((t) => t.daSpe !== true || caps.canManageIcaPesos);
  return (
    <div>
      <p className="mb-2 text-sm">
        <Link to="/integra">Integra</Link>
        <span aria-hidden="true"> › </span>
        <span>ICA</span>
      </p>
      {aviso !== null && (
        <div role="note" className="mb-3 rounded border-l-4 border-primary-dark bg-[#EEF5F3] p-3 text-sm">
          <p className="m-0">{aviso.aviso}</p>
          <p className="m-0 mt-1">{aviso.noPrototipo}</p>
        </div>
      )}
      <nav aria-label="Telas do ICA" className="mb-6 print:hidden">
        <ul className="m-0 flex list-none flex-wrap gap-2 p-0">
          {telas.map(({ para, rotulo, fim }) => (
            <li key={para}>
              <NavLink
                to={para}
                end={fim === true}
                className={({ isActive }) =>
                  [
                    'inline-block rounded border px-3 py-1 text-sm no-underline',
                    'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-dark',
                    isActive
                      ? 'border-primary-dark bg-primary-dark font-semibold text-white'
                      : 'border-[#8c8c8c] bg-white text-[#1f1f1f] hover:border-primary-dark',
                  ].join(' ')
                }
              >
                {rotulo}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>
      <Outlet />
    </div>
  );
}

export default function IcaRoutes(): JSX.Element {
  const { policies } = useAcesso().caps;
  const soDaSpe = (tela: JSX.Element): JSX.Element => (
    <RequirePolicy policy="manage_ica_pesos" policies={policies} fallback={<SemAcessoIca alcance="tela" />}>
      {tela}
    </RequirePolicy>
  );
  return (
    <Routes>
      <Route
        element={
          <RequirePolicy policy="access_ica" policies={policies} fallback={<SemAcessoIca alcance="ica" />}>
            <MolduraIca />
          </RequirePolicy>
        }
      >
        <Route index element={<PainelIca />} />
        <Route path="coordenador/:id" element={<FichaCoordenador />} />
        <Route path="simulador" element={<Simulador />} />
        <Route path="configuracoes" element={soDaSpe(<PesosFaixas />)} />
        <Route path="pesos" element={<Navigate to="/integra/ica/configuracoes" replace />} />
        <Route path="gerencias" element={<VisaoGerencia />} />
        <Route path="comparativo" element={soDaSpe(<Comparativo />)} />
        <Route path="historico" element={<Historico />} />
        <Route path="alertas" element={<AlertasIca />} />
        <Route path="*" element={<Navigate to="/integra/ica" replace />} />
      </Route>
    </Routes>
  );
}
