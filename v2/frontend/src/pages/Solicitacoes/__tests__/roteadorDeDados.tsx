/**
 * Troca o `MemoryRouter` nos testes da Edição por um data router, como o do App: o `useBlocker` (pergunta antes de
 * sair) só funciona nele. Os `<Routes>` do teste seguem como filhos.
 */
import { useState, type JSX, type ReactNode } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router';

type Entradas = NonNullable<Parameters<typeof createMemoryRouter>[1]>['initialEntries'];

export function RoteadorDeDados({ initialEntries, children }: { initialEntries: NonNullable<Entradas>; children: ReactNode }): JSX.Element {
  const [router] = useState(() => createMemoryRouter([{ path: '*', element: children }], { initialEntries }));
  return <RouterProvider router={router} />;
}
