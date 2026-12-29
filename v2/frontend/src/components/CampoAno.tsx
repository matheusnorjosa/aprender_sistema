/**
 * Campo de ano que sugere e aceita digitar (pedido de 21/12/2026). Era um campo de número de 2020 a 2100; agora o
 * menu oferece 2026 a 2036 (`opcoesDeAno`) e a pessoa ainda digita qualquer ano de 2020 a 2100. O valor do
 * formulário continua sendo número (ou `null`, enquanto não há 4 dígitos), então o que vai ao servidor não muda.
 * A faixa de 2020 a 2100 é conferida por `REGRA_DO_ANO` (utils/anos), que vai junto da regra de obrigatório de cada campo.
 */
import { useMemo, useState, type CSSProperties, type FocusEventHandler, type JSX } from 'react';
import { AutoComplete } from 'antd';

import { anoDigitado, opcoesDeAno } from '../utils/anos';

export interface CampoAnoProps {
  /** O `Form.Item` entrega o id: é ele que liga o rótulo ao campo. */
  id?: string;
  value?: number | null;
  onChange?: (ano: number | null) => void;
  onBlur?: FocusEventHandler<HTMLElement>;
  placeholder?: string;
  /** Para o campo sem rótulo ligado (os filtros): o nome que o leitor de tela lê. */
  'aria-label'?: string;
  allowClear?: boolean;
  disabled?: boolean;
  style?: CSSProperties;
}

export default function CampoAno({ value, onChange, onBlur, ...resto }: CampoAnoProps): JSX.Element {
  // O texto enquanto a pessoa digita ("20" ainda não é ano e não vai para o formulário); ao sair do campo, vale o valor.
  const [digitando, setDigitando] = useState<string | null>(null);
  // O valor que já está no registro (ex.: 2025) entra na lista, mas o que se digita não vira sugestão.
  const opcoes = useMemo(
    () => opcoesDeAno(digitando === null ? value : null).map(({ label }) => ({ value: label, label })),
    [digitando, value],
  );

  const mudar = (texto: string | undefined): void => {
    const digitos = (texto ?? '').replace(/\D/g, '').slice(0, 4);
    setDigitando(digitos);
    onChange?.(anoDigitado(digitos));
  };

  return (
    <AutoComplete
      {...resto}
      value={digitando ?? (value == null ? '' : String(value))}
      options={opcoes}
      // São poucas opções: mostra todas, sem filtrar pelo que foi digitado.
      filterOption={false}
      // As 11 ou 12 opções cabem no menu: sem a lista virtual, todas existem na página.
      virtual={false}
      onChange={mudar}
      onBlur={(evento) => {
        setDigitando(null);
        onBlur?.(evento);
      }}
    />
  );
}
