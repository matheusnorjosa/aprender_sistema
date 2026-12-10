# Reference — Tables

Every table is `ResponsiveTable` (`v2/frontend/src/components/ResponsiveTable.tsx`), the only file allowed to import
antd's `Table` (lint in `v2/frontend/eslint.config.js`). No page scrolls horizontally at 360/768/1024/1280 px: each
column has a priority, and what doesn't fit goes to the expanded row.

Use `useTableFilters` (`v2/frontend/src/hooks/useTableFilters.ts`) for consistent filter/pagination behavior.

```tsx
import ResponsiveTable, { VISIVEL_A_PARTIR, type ColunaResponsiva } from '../../components/ResponsiveTable';
import { useTableFilters } from '../../hooks/useTableFilters';

const columns: ColunaResponsiva<MyRow>[] = [
  { title: 'Nome', dataIndex: 'nome', ellipsis: true }, // always visible
  { title: 'Cidade', dataIndex: 'cidade', responsive: VISIVEL_A_PARTIR.md }, // from 768 px
];

// 3 type params <Filters, Row, Stats>; defaultFilters + listFn are required.
const { data, loading, pagination, handleTableChange } = useTableFilters<MyFilters, MyRow, MyStats>({
  defaultFilters: { status: 'pendente' },
  listFn: listSolicitacoes,
  buildParams: (f) => ({ ...(f.status && { status: f.status }) }),
});

<ResponsiveTable<MyRow>
  columns={columns}
  dataSource={data}
  rowKey="id"
  nomeDaLinha={(row) => row.nome} // required: names the expand button
  loading={loading}
  pagination={{ ...pagination, onChange: handleTableChange }}
/>
```

`ResponsiveTable` takes no `scroll` and no `fixed` column. Give `width` only to narrow columns and `ellipsis` to text
columns.

Filter param names must match the backend FilterSet field exactly — a name the FilterSet
doesn't declare is silently ignored (no error, empty filter). Check the relevant FilterSet
(e.g. `v2/backend/apps/core/views/dat_module.py`) for whether an FK filter is `municipio`
or `municipio_id` before wiring the query param.

## Empty / loading / error states

Always handle all three — never a blank screen. Keep the table mounted: `loading` overlays the current rows, a list
failure goes in `erro` (with `onTentarDeNovo` for the retry button) and the empty state in `locale.emptyText`. An early
return would replace the table and shift the layout.

```tsx
<ResponsiveTable<MyRow>
  columns={columns}
  dataSource={data}
  rowKey="id"
  nomeDaLinha={(row) => row.nome}
  loading={loading}
  erro={erroDaLista}
  onTentarDeNovo={() => void refresh()}
  locale={{ emptyText: <Empty description="Nenhuma solicitação encontrada" /> }}
/>
```
