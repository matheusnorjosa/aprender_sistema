import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, test, vi } from 'vitest';

import AvailabilityConflictAlert, {
  AvisosDeAgenda,
  ChoqueAConfirmar,
  ListaDeBloqueados,
  PendentesDeAprovacao,
} from '../AvailabilityConflictAlert';
import type { BlockedParticipant } from '../../types';
import type { AlertaDeChoque, AvisoDeAgenda, AvisoDePendente } from '../../types/availability';

describe('AvailabilityConflictAlert', () => {
  test('não renderiza nada quando não há bloqueados', () => {
    const { container } = render(<AvailabilityConflictAlert bloqueados={[]} />);
    expect(container).toBeEmptyDOMElement();
  });

  test('nomeia o participante e mostra o texto do conflito verbatim do backend', () => {
    const bloqueados: BlockedParticipant[] = [
      {
        usuario_id: 99,
        usuario_nome: 'Bruno Formador',
        conflicts: [{ code: 'X', title: 'Sobreposição', detail: 'Conflita com evento aprovado #5', ref_id: 5 }],
      },
    ];
    render(<AvailabilityConflictAlert bloqueados={bloqueados} id="x" />);

    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(screen.getByText('Não é possível criar o evento')).toBeInTheDocument();
    expect(screen.getByText('Bruno Formador')).toBeInTheDocument();
    expect(screen.getByText('Conflita com evento aprovado #5')).toBeInTheDocument();
    // A tag diz o motivo por extenso (não a letra do código), e a frase fixa de
    // sobreposição saiu: o motivo pode ser bloqueio ou deslocamento.
    expect(screen.getByText('Sobreposição')).toBeInTheDocument();
    expect(screen.queryByText('X')).not.toBeInTheDocument();
    expect(screen.queryByText(/já está alocado neste horário/)).not.toBeInTheDocument();
    expect(screen.getByText(/Remova o participante em conflito/)).toBeInTheDocument();
    // A Nova Solicitação é uma página só (28/10/2026): não há passo anterior para onde voltar.
    expect(screen.queryByText(/passo anterior/)).not.toBeInTheDocument();
  });

  test('conflito sem detalhe mostra o motivo uma vez só', () => {
    const bloqueados: BlockedParticipant[] = [
      { usuario_id: 7, usuario_nome: 'Dora Formadora', conflicts: [{ code: 'T', title: 'Bloqueio total', detail: '' }] },
    ];
    render(<AvailabilityConflictAlert bloqueados={bloqueados} />);

    expect(screen.getAllByText('Bloqueio total')).toHaveLength(1);
  });

  test('ListaDeBloqueados aceita a orientação de quem usa (aprovação)', () => {
    const bloqueados: BlockedParticipant[] = [
      { usuario_id: 7, usuario_nome: 'Dora Formadora', conflicts: [{ code: 'D', title: 'Buffer deslocamento insuficiente', detail: 'Apenas 60 min' }] },
    ];
    render(<ListaDeBloqueados bloqueados={bloqueados} orientacao="Reprove ou peça o ajuste a quem criou." />);

    expect(screen.getByText('Dora Formadora')).toBeInTheDocument();
    expect(screen.getByText('Reprove ou peça o ajuste a quem criou.')).toBeInTheDocument();
    expect(screen.queryByText(/Remova o participante em conflito/)).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  test('lista múltiplos participantes bloqueados', () => {
    const bloqueados: BlockedParticipant[] = [
      { usuario_id: 1, usuario_nome: 'Ana', conflicts: [{ code: 'T', title: 'Bloqueio', detail: 'total' }] },
      { usuario_id: 2, usuario_nome: 'Bruno', conflicts: [{ code: 'P', title: 'Bloqueio', detail: 'parcial' }] },
    ];
    render(<AvailabilityConflictAlert bloqueados={bloqueados} />);
    expect(screen.getByText('Ana')).toBeInTheDocument();
    expect(screen.getByText('Bruno')).toBeInTheDocument();
  });
});

describe('AvisosDeAgenda — aviso não barra (inclusive um M antigo, de antes de 05/10/2026)', () => {
  const avisos: AvisoDeAgenda[] = [
    {
      usuario_id: 99,
      usuario_nome: 'Bruno Formador',
      warnings: [
        {
          code: 'M',
          title: 'Dia com mais de 8 horas de eventos',
          detail: 'No dia 10/03 a soma dos eventos chega a 10h. Isso não impede o evento.',
        },
      ],
    },
  ];

  test('sem avisos, a região viva já existe e está vazia', () => {
    render(<AvisosDeAgenda avisos={[]} />);

    // Leitor de tela só anuncia o que entra numa região que já estava na página.
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
  });

  test('o aviso entra na região que já estava montada', () => {
    const { rerender } = render(<AvisosDeAgenda avisos={[]} />);
    const regiao = screen.getByRole('status');

    rerender(<AvisosDeAgenda avisos={avisos} />);

    expect(screen.getByRole('status')).toBe(regiao);
    expect(regiao).toHaveTextContent('Dia com mais de 8 horas de eventos');
  });

  test('é informação (role status), nunca alerta de erro', () => {
    render(<AvisosDeAgenda avisos={avisos} />);

    const bloco = screen.getByRole('status');
    expect(bloco).toHaveTextContent('Aviso de agenda: isso não impede o evento');
    expect(bloco).toHaveTextContent('Bruno Formador');
    expect(bloco).toHaveTextContent('Dia com mais de 8 horas de eventos');
    expect(bloco).toHaveTextContent('No dia 10/03 a soma dos eventos chega a 10h.');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.queryByText('Não é possível criar o evento')).not.toBeInTheDocument();
    // Não manda remover ninguém nem trocar a data: nada está bloqueado.
    expect(screen.queryByText(/Remova o participante/)).not.toBeInTheDocument();
  });

  test('não promete contagem de horas com teto (ainda não existe)', () => {
    render(<AvisosDeAgenda avisos={avisos} />);
    expect(screen.getByRole('status').textContent ?? '').not.toMatch(/contagem|contadas|teto/i);
  });
});

describe('ChoqueAConfirmar — o choque que só avisa (RD-01, 07/12/2026)', () => {
  const alerta = (chave: string, detail: string): AlertaDeChoque => ({
    chave,
    code: 'C',
    caso: 'mesma_cidade',
    title: 'Choque de horário',
    detail,
    usuario_id: 99,
    usuario_nome: 'Bruno Formador',
  });
  const alertas = [alerta('k1', 'Conflita com evento aprovado #5 (09:00).')];

  test('sem aviso, a região viva já existe e está vazia', () => {
    const { container } = render(<ChoqueAConfirmar alertas={[]} confirmadas={new Set()} onConfirmar={vi.fn()} />);
    expect(container.querySelector('[aria-live="polite"]')).toBeEmptyDOMElement();
  });

  test('diz quem, com o texto do servidor, e não promete que não impede', () => {
    const { container } = render(<ChoqueAConfirmar alertas={alertas} confirmadas={new Set()} onConfirmar={vi.fn()} />);

    const bloco = container.querySelector('[aria-live="polite"]');
    expect(bloco).toHaveTextContent('Bruno Formador');
    expect(bloco).toHaveTextContent('Conflita com evento aprovado #5');
    expect(bloco).not.toHaveTextContent('não impede');
    expect(screen.getByRole('checkbox', { name: 'Confirmo que é assim' })).not.toBeChecked();
  });

  test('marcar devolve as chaves da lista; desmarcar também', () => {
    const onConfirmar = vi.fn();
    const duas = [...alertas, alerta('k2', 'Conflita com evento aprovado #6.')];
    const { rerender } = render(<ChoqueAConfirmar alertas={duas} confirmadas={new Set()} onConfirmar={onConfirmar} />);

    fireEvent.click(screen.getByRole('checkbox', { name: 'Confirmo que é assim' }));
    expect(onConfirmar).toHaveBeenLastCalledWith(['k1', 'k2'], true);

    rerender(<ChoqueAConfirmar alertas={duas} confirmadas={new Set(['k1', 'k2'])} onConfirmar={onConfirmar} />);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Confirmo que é assim' }));
    expect(onConfirmar).toHaveBeenLastCalledWith(['k1', 'k2'], false);
  });

  test('um aviso novo desmarca a caixa: nada é aceito às cegas', () => {
    const duas = [...alertas, alerta('k2', 'Conflita com evento aprovado #6.')];
    render(<ChoqueAConfirmar alertas={duas} confirmadas={new Set(['k1'])} onConfirmar={vi.fn()} />);

    expect(screen.getByRole('checkbox', { name: 'Confirmo que é assim' })).not.toBeChecked();
  });
});

describe('PendentesDeAprovacao — evento pendente no mesmo horário só informa', () => {
  const pendentes: AvisoDePendente[] = [
    {
      usuario_id: 99,
      usuario_nome: 'Bruno Formador',
      ref_id: 12,
      detail: '#12, Projeto Alfa, Sobral-CE, 09:00 10/03–11:00 10/03',
    },
  ];

  test('sem pendente, a região viva já existe e está vazia', () => {
    const { container } = render(<PendentesDeAprovacao pendentes={[]} />);
    expect(container.querySelector('[aria-live="polite"]')).toBeEmptyDOMElement();
  });

  test('diz quem, o evento pendente e que, se os dois forem aprovados, haverá choque', () => {
    const { container } = render(<PendentesDeAprovacao pendentes={pendentes} />);

    expect(container.querySelector('[aria-live="polite"]')).toHaveTextContent(
      'Atenção: Bruno Formador já está em um evento pendente de aprovação no mesmo horário ' +
        '(#12, Projeto Alfa, Sobral-CE, 09:00 10/03–11:00 10/03). Se os dois forem aprovados, haverá choque.',
    );
  });

  test('é aviso (amarelo), não erro: sem caixa de confirmação e sem alerta vermelho', () => {
    const { container } = render(<PendentesDeAprovacao pendentes={pendentes} />);

    expect(container.querySelector('.ant-alert-warning')).toBeInTheDocument();
    expect(container.querySelector('.ant-alert-error')).not.toBeInTheDocument();
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    // A tela tem uma região de status só (a dos avisos de agenda).
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  test('uma linha por pessoa e evento', () => {
    render(
      <PendentesDeAprovacao
        pendentes={[
          ...pendentes,
          { usuario_id: 99, usuario_nome: 'Bruno Formador', ref_id: 13, detail: '#13, Projeto Beta, Crato-CE, 09:30 10/03–10:30 10/03' },
          { usuario_id: 77, usuario_nome: 'Gil Formador', ref_id: 12, detail: '#12, Projeto Alfa, Sobral-CE, 09:00 10/03–11:00 10/03' },
        ]}
      />,
    );

    expect(screen.getAllByRole('listitem')).toHaveLength(3);
  });

  test('pendente oculto (o escopo de quem consulta o esconde): só o horário, sem número, projeto nem cidade', () => {
    const { container } = render(
      <PendentesDeAprovacao
        pendentes={[
          { usuario_id: 99, usuario_nome: 'Bruno Formador', oculto: true, detail: '09:00 10/03–11:00 10/03' },
        ]}
      />,
    );

    const regiao = container.querySelector('[aria-live="polite"]');
    expect(regiao).toHaveTextContent(
      'Atenção: Bruno Formador já está em um evento pendente que você não acompanha, no mesmo horário ' +
        '(09:00 10/03–11:00 10/03). Se os dois forem aprovados, haverá choque.',
    );
    expect(regiao).not.toHaveTextContent('#');
    expect(regiao).not.toHaveTextContent('de aprovação');
    expect(regiao).not.toHaveTextContent('outro setor');
  });

  test('dois pendentes ocultos da mesma pessoa viram duas linhas', () => {
    render(
      <PendentesDeAprovacao
        pendentes={[
          { usuario_id: 99, usuario_nome: 'Bruno Formador', oculto: true, detail: '09:00 10/03–11:00 10/03' },
          { usuario_id: 99, usuario_nome: 'Bruno Formador', oculto: true, detail: '09:00 10/03–11:00 10/03' },
        ]}
      />,
    );

    expect(screen.getAllByRole('listitem')).toHaveLength(2);
  });
});
