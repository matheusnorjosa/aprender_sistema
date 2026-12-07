/**
 * Mobiliza (antigo Deslocamento; só o nome visível mudou): sub-rotas e a moldura das telas (caminho, aviso de quem vê na versão real, de onde vêm
 * os dados e o menu local).
 *
 * Os tempos NÃO são simulados: são as estimativas do relatório da Coordenação Pedagógica (nov/2026, em
 * `dados/deslocamento.ts`; o próprio relatório diz que não são horários reais); os
 * coordenadores e as carteiras são os FICTÍCIOS do gerador. Montado em `/integra/deslocamento/*` por
 * `IntegraRoutes`. O menu é uma lista de links que quebra linha (sem
 * rolagem horizontal); a tela atual leva `aria-current="page"`.
 *
 * Configurações (só de leitura) é o último item, como em cada ferramenta da Integra, e só para quem tem
 * `manage_ica_pesos` (SPE e superusuários; decisão do dono de 03/12/2026). Quem digita o endereço sem poder vê
 * `SemAcessoATela`. Quem decide é o servidor (`/api/me/policies/`).
 */
import type { JSX } from 'react';
import { Link, Navigate, NavLink, Outlet, Route, Routes } from 'react-router';

import { RequirePolicy } from '../../../components/access/RequirePolicy';
import { useAcesso } from '../../../contexts/AcessoContext';
import { QUEM_VE } from '../quemVe';
import SemAcessoATela from '../SemAcessoATela';
import ConfiguracoesDeslocamento from './ConfiguracoesDeslocamento';
import RegrasDoCalculo from './RegrasDoCalculo';
import SomaPorCoordenador from './SomaPorCoordenador';
import TemposPorMunicipio from './TemposPorMunicipio';

/** `daSpe`: só aparece para quem tem `manage_ica_pesos`. */
const TELAS_DO_DESLOCAMENTO: readonly { para: string; rotulo: string; fim?: boolean; daSpe?: boolean }[] = [
  { para: '/integra/deslocamento', rotulo: 'Tempos por município', fim: true },
  { para: '/integra/deslocamento/regras', rotulo: 'Como o tempo é calculado' },
  { para: '/integra/deslocamento/coordenadores', rotulo: 'Soma por coordenador' },
  { para: '/integra/deslocamento/configuracoes', rotulo: 'Configurações', daSpe: true },
];

function MolduraDeslocamento(): JSX.Element {
  const { caps } = useAcesso();
  const telas = TELAS_DO_DESLOCAMENTO.filter((t) => t.daSpe !== true || caps.canManageIcaPesos);
  return (
    <div>
      <p className="mb-2 text-sm">
        <Link to="/integra">Integra</Link>
        <span aria-hidden="true"> › </span>
        <span>Mobiliza</span>
      </p>
      <div role="note" className="mb-3 rounded border-l-4 border-primary-dark bg-[#EEF5F3] p-3 text-sm">
        <p className="m-0">{QUEM_VE.deslocamento.aviso}</p>
      </div>
      <p className="mb-3 text-sm">
        Os tempos não são simulados: são as estimativas do relatório da Coordenação Pedagógica (novembro de 2026),
        saindo de Fortaleza. Os coordenadores e as carteiras são fictícios.
      </p>
      <nav aria-label="Telas do Mobiliza" className="mb-6 print:hidden">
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

export default function DeslocamentoRoutes(): JSX.Element {
  const { policies } = useAcesso().caps;
  return (
    <Routes>
      <Route element={<MolduraDeslocamento />}>
        <Route index element={<TemposPorMunicipio />} />
        <Route path="regras" element={<RegrasDoCalculo />} />
        <Route path="coordenadores" element={<SomaPorCoordenador />} />
        <Route
          path="configuracoes"
          element={
            <RequirePolicy
              policy="manage_ica_pesos"
              policies={policies}
              fallback={<SemAcessoATela daFerramenta="do Mobiliza" voltar={{ para: '/integra/deslocamento', texto: 'Voltar aos tempos por município' }} />}
            >
              <ConfiguracoesDeslocamento />
            </RequirePolicy>
          }
        />
        <Route path="*" element={<Navigate to="/integra/deslocamento" replace />} />
      </Route>
    </Routes>
  );
}
