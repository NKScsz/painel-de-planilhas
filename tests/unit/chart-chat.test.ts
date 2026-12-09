import { describe, expect, it } from 'vitest';
import { chartFromChat, type ChatState } from '../../src/easy/chart-chat.ts';

// planilha pequena e fictícia: vendas
const columns = [
  { name: 'Data', type: 'date' as const }, { name: 'Vendedor', type: 'text' as const }, { name: 'Categoria', type: 'text' as const },
  { name: 'UF', type: 'text' as const }, { name: 'Valor total', type: 'number' as const },
];
const rows = [
  ['2026-01-05', 'Ana', 'Bebidas', 'SP', 100], ['2026-01-20', 'Bruno', 'Doces', 'RJ', 50], ['2026-02-03', 'Ana', 'Doces', 'SP', 70],
  ['2026-02-15', 'Carla', 'Bebidas', 'MG', 30], ['2026-03-01', 'Bruno', 'Salgados', 'SP', 90], ['2026-03-09', 'Carla', 'Salgados', 'RJ', 40],
];
// extrato fictício: saídas negativas e coluna Movimento
const ecols = [{ name: 'Data', type: 'date' as const }, { name: 'Movimento', type: 'text' as const }, { name: 'Categoria', type: 'text' as const }, { name: 'Valor', type: 'number' as const }];
const erows = [['2026-01-02', 'Entrada', 'Ofertas', 500], ['2026-01-03', 'Saída', 'Aluguel', -300], ['2026-01-04', 'Saída', 'Energia', -80], ['2026-01-05', 'Saída', 'Aluguel', -20]];
const now = new Date(2026, 3, 10);
const ok = (r: ReturnType<typeof chartFromChat>) => { if (!r.ok) throw new Error(r.hint); return r as { ok: true } & ChatState; };

describe('chat de gráficos', () => {
  it('pizza com medida e agrupamento', () => {
    const r = ok(chartFromChat('faz uma pizza do valor total por categoria', columns, rows, null, now));
    expect(r.spec).toMatchObject({ type: 'pie', x: 'Categoria', y: 'Valor total', agg: 'sum' });
    expect(r.pinnable).toBe(true);
  });
  it('linha ao longo do tempo usa a coluna de data', () => {
    expect(ok(chartFromChat('gráfico de linha do valor total', columns, rows, null, now)).spec).toMatchObject({ type: 'line', x: 'Data' });
  });
  it('dividido por outra coluna vira barras empilhadas', () => {
    expect(ok(chartFromChat('valor total por vendedor dividido por categoria', columns, rows, null, now)).spec).toMatchObject({ type: 'stacked', x: 'Vendedor', series: 'Categoria' });
  });
  it('valor citado vira filtro', () => {
    const r = ok(chartFromChat('valor total da Ana por categoria', columns, rows, null, now));
    expect(r.spec.filter).toEqual({ col: 'Vendedor', val: 'Ana' });
  });
  it('ajustes na conversa mudam o gráfico anterior', () => {
    const a = ok(chartFromChat('valor total por categoria', columns, rows, null, now));
    expect(a.spec.type).toBe('hbar');
    const b = ok(chartFromChat('agora em pizza', columns, rows, a, now));
    expect(b.spec).toMatchObject({ type: 'pie', x: 'Categoria', y: 'Valor total' });
    const c = ok(chartFromChat('só SP', columns, rows, b, now));
    expect(c.spec).toMatchObject({ type: 'pie', filter: { col: 'UF', val: 'SP' } });
    const d = ok(chartFromChat('sem filtro', columns, rows, c, now));
    expect(d.spec.filter).toBeUndefined();
    const e = ok(chartFromChat('top 2', columns, rows, d, now));
    expect(e.limit).toBe(2);
    expect(e.pinnable).toBe(false);
  });
  it('gastos de extrato: só saídas, em valor positivo', () => {
    const r = ok(chartFromChat('pizza dos gastos por categoria', ecols, erows, null, now));
    expect(r.spec).toMatchObject({ type: 'pie', x: 'Categoria', y: 'Valor', filter: { col: 'Movimento', val: 'Saída' }, abs: true });
  });
  it('quando não entende, diz e dá exemplos', () => {
    const r = chartFromChat('qual a cor do céu?', columns, rows, null, now);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.examples.length).toBeGreaterThan(0);
  });
});
