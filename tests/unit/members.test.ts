import { describe, expect, it } from 'vitest';
import { coursesOf, howOf, isMembersTable, membersTables, niceName, nicePhone, serveStatus } from '../../src/features/members.js';
import { wideFormTable } from '../../src/import/wide-form.js';

// cadastro fictício no formato das respostas de um Google Forms
const columns = ['Data/Hora', 'Nome Completo:', 'Data de Nascimento:', 'Telefone:', 'E-mail:', 'Estado Civil:', 'Possui filhos?',
  'Deseja servir em algum ministério em nossa igreja? Se sim, qual?', 'Já participou de algum curso? Se sim qual?', 'Participa de algum Pequeno Grupo?', 'Como conheceu a igreja?']
  .map(name => ({ name, type: 'text' as const }));
const rows = [
  ['10/01/2025 10:00:00', 'MARIA DA SILVA EXEMPLO', '15/03/1980', '61900000001', 'Maria@Exemplo.com', 'Casado (a)', 'Sim', 'Sim, kids e louvor', 'Mulher Única, Experiência do Lar', 'Sim', 'Convite de uma amiga'],
  ['11/01/2025 09:00:00', 'joão pereira teste', '02/07/2008', '900000002', 'joao@exemplo.com', 'Solteiro (a)', 'Não', 'Ainda não sei', '', 'Não', 'Pelo Instagram'],
  ['12/01/2025 08:00:00', 'Ana Souza Ficticia', '20/05/2024', '61900000003', 'ana sem email', 'Casado (a)', 'Sim', 'Por enquanto não', 'Homem ao Máximo,', 'Não', 'Minha irmã'],
  ['13/02/2025 08:00:00', 'Maria da Silva Exemplo', '15/03/1980', '61900000001', 'maria@exemplo.com', 'Casado (a)', 'Sim', 'Já sirvo no Viva Kids', 'Mulher Única', 'Sim', 'Amigos'],
];
const now = new Date(2026, 5, 1);

describe('cadastro de membros', () => {
  it('reconhece pelas colunas', () => {
    expect(isMembersTable({ columns, rows })).toBe(true);
    expect(isMembersTable({ columns: [{ name: 'Produto' }, { name: 'Valor' }], rows: [] })).toBe(false);
  });
  const r = membersTables({ columns, rows }, now);
  const head = r.membros[0], col = (n: string) => head.indexOf(n);
  const byName = (n: string) => r.membros.slice(1).find(x => x[0] === n)!;

  it('junta cadastros repetidos e fica com o mais recente', () => {
    expect(r.count).toBe(3);
    expect(r.dup).toBe(1);
    expect(byName('Maria da Silva Exemplo')[col('Quer servir')]).toBe('Já serve');
  });
  it('arruma nomes, telefone, e-mail e estado civil sem inventar', () => {
    const j = byName('João Pereira Teste');
    expect(j[col('Telefone')]).toBe('90000-0002'); // sem DDD: não completa
    expect(byName('Maria da Silva Exemplo')[col('Telefone')]).toBe('(61) 90000-0001');
    expect(byName('Maria da Silva Exemplo')[col('E-mail')]).toBe('maria@exemplo.com');
    expect(byName('Ana Souza Ficticia')[col('E-mail')]).toBeNull();
    expect(byName('Maria da Silva Exemplo')[col('Estado civil')]).toBe('Casado(a)');
  });
  it('calcula idade, faixa etária e mês de aniversário', () => {
    const m = byName('Maria da Silva Exemplo');
    expect(m[col('Idade')]).toBe(46);
    expect(m[col('Faixa etária')]).toBe('45 a 59 anos');
    expect(m[col('Mês de aniversário')]).toBe('03 · Março');
    expect(byName('João Pereira Teste')[col('Faixa etária')]).toBe('13 a 17 anos (adolescentes)');
  });
  it('avisa nascimento impossível (bebê casado) e deixa a idade vazia', () => {
    expect(r.badBirth).toEqual(['Ana Souza Ficticia']);
    expect(byName('Ana Souza Ficticia')[col('Idade')]).toBeNull();
  });
  it('cursos e ministérios viram uma linha por pessoa', () => {
    expect(r.participacao).toContainEqual(['Maria da Silva Exemplo', 'Curso feito', 'Mulher Única']);
    expect(r.participacao).toContainEqual(['Ana Souza Ficticia', 'Curso feito', 'Homem ao Máximo']);
  });
  it('agrupa respostas livres', () => {
    expect(serveStatus('Sim, mas ainda não sei qual.')).toBe('Quer, mas ainda não sabe onde');
    expect(serveStatus('Por enquanto não')).toBe('Agora não');
    expect(serveStatus('Louvor')).toBe('Quer servir');
    expect(howOf('Através do Instagram')).toBe('Redes sociais e internet');
    expect(howOf('Convite de um amigo')).toBe('Amigos');
    expect(coursesOf('Homem ao Máximo,, Mulher Única')).toEqual(['Homem ao Máximo', 'Mulher Única']);
    expect(niceName('JOSÉ DOS SANTOS')).toBe('José dos Santos');
    expect(nicePhone('(61) 99999-0000')).toBe('(61) 99999-0000');
  });
});

describe('PDF de planilha larga (formulário impresso)', () => {
  // células que quebram linha transbordam sobre o registro de baixo; a primeira coluna é o carimbo de data/hora
  const it_ = (str: string, x0: number, y: number) => ({ str, x0, x1: x0 + 10, y, h: 1.6 });
  const header = ['Data/Hora', 'Nome:', 'Nascimento:', 'Telefone:', 'Filhos (nome e data)?', 'Quer servir?'].map((s, i) => it_(s, 50 + i * 40, 20));
  const page = [...header,
    it_('01/02/2025 10:00:00 Pessoa Um', 50, 30), it_('01/01/1980', 130, 30), it_('61900000001', 170, 30), it_('Filho A 01/01/2010', 210, 30), it_('Sim', 250, 30),
    it_('Filho B 02/02/2012', 210, 32), it_('Filho C 03/03/2014', 210, 34), // a célula continua por cima do registro de baixo
    it_('02/02/2025 11:00:00', 50, 32.8), it_('Pessoa Dois', 90, 32.8), it_('05/05/1990', 130, 32.8), it_('não', 210, 32.8), it_('Louvor', 250, 32.8),
    it_('03/02/2025 12:00:00', 50, 35.6), it_('Pessoa Três', 90, 35.6), it_('06/06/1991', 130, 35.6), it_('Agora não', 250, 35.6),
  ];
  const aoa = wideFormTable([page])!;
  it('separa as colunas pelo cabeçalho e cada registro pelo carimbo', () => {
    expect(aoa[0]).toEqual(['Data/Hora', 'Nome', 'Nascimento', 'Telefone', 'Filhos (nome e data)?', 'Quer servir?']);
    expect(aoa.length - 1).toBe(3);
    expect(aoa[1][1]).toBe('Pessoa Um');
  });
  it('linhas quebradas da célula ficam com o registro certo', () => {
    expect(aoa[1][4]).toBe('Filho A 01/01/2010 Filho B 02/02/2012 Filho C 03/03/2014');
    expect(aoa[2][4]).toBe('não');
  });
});

describe('gráfico por faixa etária', () => {
  it('fica na ordem das idades', async () => {
    await import('../../src/features/compare.js');
    const { aggregate } = await import('../../src/charts/draw-and-pdf.js');
    const meta = { columns: [{ name: 'Faixa etária', type: 'text' }] };
    const rows = [['45 a 59 anos'], ['13 a 17 anos (adolescentes)'], ['0 a 12 anos (crianças)'], ['60 anos ou mais'], [null]];
    expect(aggregate(meta, { type: 'bar', x: 'Faixa etária', y: '', agg: 'count' }, rows)!.labels)
      .toEqual(['0 a 12 anos (crianças)', '13 a 17 anos (adolescentes)', '45 a 59 anos', '60 anos ou mais', '(vazio)']);
  });
});
