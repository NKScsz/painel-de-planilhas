import { describe, expect, it } from 'vitest';
// ordem igual à dos outros testes: os módulos do app têm importações circulares
import '../../src/features/compare.js';
import { autoCharts } from '../../src/charts/auto-charts.js';
import { nice, niceMeio, parseFinanceReport } from '../../src/import/finance-report.js';
import { tableFromAoa } from '../../src/import/spreadsheet.js';

// relatório fictício no mesmo formato dos relatórios mensais exportados de planilha para PDF
// (cada célula separada por "|", como as frases que a leitura do PDF monta em cada linha)
const L = (s: string, items?: string) => ({ ph: s.split('|').map(str => ({ str: str.trim(), x0: 0, x1: 0 })), ...(items ? { items: items.split('|').map(str => ({ str })) } : {}) });
const lines = [
  L('RELATÓRIO FINANCEIRO MARÇO/2026'),
  L('TOTAL ENTRADA|R$ 5.300,00'),
  L('TOTAL SAÍDA|R$ 2.100,00'),
  L('SALDO DO MÊS ATUAL|R$ 3.200,00'),
  L('SALDO|C/C|POUPANÇA 1 CAIXA', 'SALDO|C/C|POUPANÇA 1|CAIXA'),
  L('ANTERIOR|R$ 1.000,00|R$ 500,00|R$ 0,00'),
  L('ATUAL|R$ 3.000,00|R$ 1.700,00|R$ 0,00'),
  L('ENTRADAS|TOTAL|R$ 5.300,00'),
  L('DESCRIÇÃO|DATA|MEIO DE PGTO|VALOR RECEB'),
  L('OFERTAS GERAIS|conta corrente|R$ 5.000,00'),
  L('Bazar|poupança|R$ 280,00'),
  L('RENDIMENTOS|poupança|R$ 20,00'),
  L('observações:'),
  L('SAÍDAS|TOTAL|R$ 2.100,00'),
  L('DESCRIÇÃO|DATA|MEIO DE PGTO|VALOR PAGO'),
  L('PESSOAL|R$ 1.500,00'),
  L('Fulano de Tal - auxiliar|5 pix|R$ 1.200,00'),
  L('imposto|20 GDF|R$ 300,00'),
  L('OUTRAS DESPESAS|R$ 500,00'),
  L('Contador|12 Boleto|R$ 450,00'),
  L('Jardineiro|30 Pix|R$ 100,00'),
  L('TARIFA|R$ 50,00'),
];

describe('relatório financeiro mensal em PDF', () => {
  const r = parseFinanceReport(lines)!;
  const [lanc, resumo, saldos] = r.tables.map(t => t.aoa);

  it('reconhece o relatório e monta três abas', () => {
    expect(r.tables.map(t => t.label)).toEqual(['Lançamentos', 'Resumo e conferência', 'Saldos das contas']);
  });
  it('cada lançamento numa linha, sem as linhas de subtotal, com data do mês do relatório', () => {
    expect(lanc[0]).toEqual(['Data', 'Movimento', 'Categoria', 'Descrição', 'Meio de pagamento', 'Valor']);
    expect(lanc.length - 1).toBe(8); // 3 entradas + 4 saídas detalhadas + tarifa
    expect(lanc).toContainEqual(['2026-03-05', 'Saída', 'Pessoal', 'Fulano de Tal - auxiliar', 'Pix', -1200]);
    expect(lanc).toContainEqual([null, 'Entrada', 'Ofertas Gerais', 'Ofertas Gerais', 'Conta corrente', 5000]);
    expect(lanc.some(row => row[3] === 'Pessoal' || row[3] === 'Outras Despesas')).toBe(false);
  });
  it('categoria sem lançamentos detalhados vira um lançamento só', () => {
    expect(lanc).toContainEqual([null, 'Saída', 'Tarifa', 'Tarifa', null, -50]);
  });
  it('confere os totais do relatório com a soma dos lançamentos', () => {
    const row = (lb: string) => resumo.find(x => x[0] === lb)!;
    expect(row('Total Entrada')).toEqual(['Total Entrada', 5300, 5300, 0, 'Confere']);
    expect(row('Total Saída')).toEqual(['Total Saída', 2100, 2100, 0, 'Confere']);
    expect(row('Subtotal: Pessoal')[4]).toBe('Confere');
    // 450 + 100 = 550, mas o relatório diz 500
    expect(row('Subtotal: Outras Despesas')).toEqual(['Subtotal: Outras Despesas', 500, 550, -50, 'Não confere']);
    // e a soma dos subtotais (1.500 + 500 + 50) também não bate com o total de saídas
    expect(r.mismatches.length).toBe(2);
  });
  it('separa os saldos por conta, mesmo com nomes de colunas grudados no PDF', () => {
    expect(saldos).toEqual([['Conta', 'Saldo anterior', 'Saldo atual', 'Variação'], ['C/C', 1000, 3000, 2000], ['Poupança 1', 500, 1700, 1200], ['Caixa', 0, 0, 0]]);
  });
  it('gráficos pensados para o relatório', () => {
    const t = tableFromAoa(lanc)!;
    const titles = autoCharts(t.columns, t.rows).map((s: any) => s.title);
    expect(titles.slice(0, 4)).toEqual(['Entradas x saídas do mês', 'Para onde foi o dinheiro', 'De onde veio o dinheiro', 'Maiores despesas']);
    const rs = tableFromAoa(resumo)!;
    expect(autoCharts(rs.columns, rs.rows).map((s: any) => s.title)).toEqual(['Diferenças encontradas na conferência']);
    const sd = tableFromAoa(saldos)!;
    expect(autoCharts(sd.columns, sd.rows)[0].title).toBe('Onde está o dinheiro');
  });
  it('não confunde outros PDFs com relatório financeiro', () => {
    expect(parseFinanceReport([L('Data|Descrição|Valor'), L('01/03|Mercado|R$ 10,00'), L('02/03|Padaria|R$ 5,00')])).toBeNull();
  });
  it('arruma maiúsculas e formas de pagamento', () => {
    expect(nice('DÍZIMOS E OFERTAS')).toBe('Dízimos e Ofertas');
    expect(nice('CEB')).toBe('CEB');
    expect(niceMeio('bb automático mais')).toBe('BB automático mais');
    expect(niceMeio('titulo')).toBe('Título');
  });
});
