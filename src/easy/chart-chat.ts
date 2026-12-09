/* ----- Chat de gráficos, sem inteligência artificial -----
   A pessoa pede um gráfico em português ("pizza dos gastos por categoria", "evolução do valor por mês",
   "ranking dos 5 clientes que mais compraram") e ajusta conversando ("agora em barras", "só as saídas",
   "dividido por região", "sem filtro"). A pergunta é lida pelas mesmas regras das perguntas livres
   (free-ask.ts) e o tipo de gráfico vem das palavras do pedido. Quando não entende, diz isso e sugere
   exemplos com as colunas da planilha; nunca inventa. */
import { fold, parseQuestion, suggestions, type Agg, type Col, type Parsed } from './free-ask.ts';

type Row = unknown[];
export type ChartType = 'bar' | 'hbar' | 'line' | 'pie' | 'stacked' | 'pivot' | 'map' | 'funnel';
export interface ChatSpec {
  type: ChartType; x: string; y: string; agg: Agg; series?: string; abs?: boolean;
  filter?: { col: string; val: string }; title: string;
}
/** O pedido entendido: o gráfico e o que mais restringe as linhas (filtros extras, período, sinal, limite). */
export interface ChatState {
  spec: ChatSpec;
  filters: { col: string; val: string }[];
  range: Parsed['range'];
  sign: Parsed['sign'];
  limit: number | null;
  understood: string[];
  pinnable: boolean;      // o gráfico do painel consegue repetir exatamente este pedido
  pinNote?: string;
}
export type ChatResult = ({ ok: true } & ChatState) | { ok: false; hint: string; examples: string[] };

const TYPE_RX: [ChartType, RegExp][] = [
  ['pie', /\b(pizza|rosca|torta|fatias?|porcentage[mn]s?|percentua(l|is)|participacao|proporcao)\b/],
  ['pivot', /\btabela\b/],
  ['map', /\bmapa\b/],
  ['funnel', /\bfunil\b/],
  ['line', /\b(linhas?|evolucao|evoluiu|tendencia|ao longo)\b/],
  ['hbar', /\b(ranking|top \d+|barras? (deitad|horizonta)[a-z]*|deitad[ao]s?|horizonta(l|is))\b/],
  ['bar', /\b(barras?|colunas?|vertica(l|is)|em pe)\b/],
];
const TYPE_PT: Record<ChartType, string> = { bar: 'colunas', hbar: 'barras (ranking)', line: 'linha', pie: 'pizza', stacked: 'barras empilhadas', pivot: 'tabela', map: 'mapa', funnel: 'funil' };
const SPLIT_RX = /\b(?:dividid[oa]s?|separad[oa]s?|quebrad[oa]s?|empilhad[oa]s?|abert[oa]s?|comparando)\s+(?:por|entre|pel[oa]s?)\s+([a-z0-9 ]+?)(?=\s+(?:e|em|so|somente|apenas|no|na|de|do|da)\b|$)/;
const FOLLOW_RX = /^(agora|e se|e |muda|mude|troca|troque|em |no formato|so |somente|apenas|sem |tira|tire|remove|coloca|coloque|mostra so|top|deixa|deixe|faz em|faca em|mas |com )/;
const CLEAR_RX = /\b(sem filtros?|tira (o )?filtros?|tire (o )?filtros?|remove (o )?filtros?|todos os (dados|registros)|tudo)\b/;
// palavras do pedido que não dizem nada sobre os dados (as preposições ficam: "por", "de" e "em" ajudam a ler a pergunta)
const NOISE_RX = /\b(cria|crie|criar|faz|faca|fazer|monta|monte|montar|gera|gere|gerar|mostra|mostre|mostrar|quero|queria|ver|grafico|graficos|formato|pizza|rosca|torta|barras?|colunas?|linhas?|tabela|mapa|funil|ranking|deitad[ao]s?|horizonta(l|is)|vertica(l|is))\b/g;

function mentionCol(s: string, cols: Col[], pred: (c: Col) => boolean = () => true): Col | undefined {
  const q = ` ${s} `;
  return cols.filter(pred).map(c => ({ c, n: fold(c.name) })).filter(o => o.n && (q.includes(` ${o.n} `) || q.includes(` ${o.n}s `) || q.includes(` ${o.n}es `)))
    .sort((a, b) => b.n.length - a.n.length)[0]?.c;
}
function distinct(rows: Row[], j: number, cap = 200) { const s = new Set<string>(); for (const r of rows) { const v = r[j]; if (v != null && v !== '') s.add(String(v)); if (s.size > cap) break; } return s.size; }
// coluna boa para agrupar quando o pedido não diz: categoria, produto, tipo… com poucos valores diferentes
function defaultGroup(cols: Col[], rows: Row[], avoid: string[]): string | null {
  const cand = cols.map((c, j) => ({ c, j })).filter(o => o.c.type === 'text' && !avoid.includes(o.c.name) && !/^movimento$/i.test(o.c.name))
    .map(o => ({ ...o, n: distinct(rows, o.j) })).filter(o => o.n >= 2 && o.n <= 60);
  const pref = (n: string) => /categoria|produto|tipo|grupo|setor|classe/i.test(n) ? 0 : /vendedor|cliente|descri|nome|regiao|cidade|estado|uf/i.test(n) ? 1 : 2;
  return cand.sort((a, b) => pref(a.c.name) - pref(b.c.name) || a.n - b.n)[0]?.c.name ?? null;
}
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function chartFromChat(text: string, columns: Col[], rows: Row[], prev: ChatState | null = null, now = new Date()): ChatResult {
  const cols = columns.filter(c => !c.virtual);
  const examples = chatExamples(cols, rows);
  let t = fold(text);
  if (!t) return { ok: false, hint: 'Escreva o gráfico que você quer ver.', examples };

  // tipo pedido e "dividido por X" (vira série de barras empilhadas)
  let type: ChartType | null = null;
  for (const [ty, rx] of TYPE_RX) if (rx.test(t)) { type = ty; break; }
  let series: string | undefined;
  const sm = t.match(SPLIT_RX);
  if (sm) { const c = mentionCol(sm[1], cols, c => c.type !== 'number'); if (c) { series = c.name; if (type !== 'pivot') type = 'stacked'; t = t.replace(sm[0], ' ').replace(/\s+/g, ' ').trim(); } }
  const clear = CLEAR_RX.test(t);

  // o resto é lido como pergunta (o que medir, por qual coluna, filtros e período)
  const core = t.replace(NOISE_RX, ' ').replace(/\s+/g, ' ').trim();
  const p = parseQuestion(core || t, cols, rows, now);
  const follow = !!prev && (FOLLOW_RX.test(t) || !p.ok || (!p.groupBy && !/\bpor\b/.test(t)));

  let st: Omit<ChatState, 'understood' | 'pinnable' | 'pinNote'>;
  if (follow && prev) {
    const s: ChatSpec = { ...prev.spec };
    let filters = clear ? [] : [...(prev.spec.filter ? [prev.spec.filter] : []), ...prev.filters];
    let range = clear ? null : prev.range, sign = clear ? null : prev.sign, limit = prev.limit;
    if (p.ok) {
      for (const f of p.filters) { filters = filters.filter(x => x.col !== f.col); filters.push(f); }
      if (p.range) range = p.range;
      if (p.sign) sign = p.sign;
      if (p.limit) limit = p.limit;
      if (p.groupBy) { s.x = p.groupBy; if (p.time && !type) type = 'line'; }
      if (p.measure && p.measure !== s.y) s.y = p.measure;
      if (p.measure && p.agg !== 'sum') s.agg = p.agg;
      if (!p.measure && /\b(quantos|quantas|quantidade|contagem|contar|numero de)\b/.test(t)) { s.y = ''; s.agg = 'count'; }
    }
    if (/\b(media|medio)\b/.test(t) && s.y) s.agg = 'avg';
    if (/\b(soma|total)\b/.test(t) && s.y) s.agg = 'sum';
    if (type) s.type = type;
    if (series) s.series = series; else if (type && type !== 'stacked' && type !== 'pivot') delete s.series;
    const lm = t.match(/\b(?:top|primeiros|maiores|melhores)\s+(\d+)\b|\b(\d+)\s+(?:primeiros|maiores|melhores)\b/);
    if (lm) limit = +(lm[1] || lm[2]);
    if (/\b(todos os itens|sem limite)\b/.test(t)) limit = null;
    if (!type && !series && !p.ok && !clear && !lm) return { ok: false, hint: 'Não entendi o ajuste. Peça, por exemplo, “agora em pizza”, “só as saídas”, “top 5” ou “sem filtro”.', examples };
    const [first, ...rest] = filters;
    s.filter = first; st = { spec: s, filters: rest, range, sign, limit };
  } else {
    if (!p.ok) return { ok: false, hint: type ? `Entendi que você quer um gráfico de ${TYPE_PT[type]}, mas não de quê. Diga o que medir e por qual coluna, como “${examples[0] || 'valor por categoria'}”.` : p.hint, examples };
    let x = p.groupBy, time = p.time;
    const dateCol = cols.find(c => c.type === 'date');
    if (!x && type === 'line' && dateCol) { x = dateCol.name; time = true; }
    if (!x && type === 'map') x = cols.find(c => c.type === 'text' && /^(uf|estado)$/i.test(c.name))?.name ?? null;
    if (!x) x = defaultGroup(cols, rows, [...p.filters.map(f => f.col), ...(series ? [series] : [])]);
    if (!x) return { ok: false, hint: 'Diga por qual coluna quer ver o gráfico, por exemplo “por Categoria”.', examples };
    if (!type) type = time ? 'line' : series ? 'stacked' : 'hbar';
    const [first, ...rest] = p.filters;
    st = { spec: { type, x, y: p.measure || '', agg: p.agg, series, filter: first, title: '' }, filters: rest, range: p.range, sign: p.sign, limit: p.limit };
  }

  const s = st.spec;
  if (s.type === 'stacked' && !s.series) s.type = 'bar';
  if ((s.agg === 'max' || s.agg === 'min') && !s.y) s.agg = 'count';
  if (!s.y) s.agg = 'count';
  const out = (st.filters.concat(s.filter ? [s.filter] : [])).some(f => /^sa[ií]da/i.test(f.val)) || st.sign === 'neg';
  if (out) s.abs = true; else delete s.abs;
  s.title = prev && follow ? retitle(s, st) : cap(text.trim().replace(/[?.!]+$/, ''));

  const AGG_PT: Record<Agg, string> = { sum: 'Soma de', avg: 'Média de', max: 'Maior', min: 'Menor', count: 'Quantidade de registros' };
  const understood = [`Gráfico de ${TYPE_PT[s.type]}`, s.y && s.agg !== 'count' ? `${AGG_PT[s.agg]} ${s.y}` : 'Quantidade de registros', `por ${s.x}`];
  if (s.series) understood.push(`dividido por ${s.series}`);
  for (const f of [s.filter, ...st.filters]) if (f) understood.push(`só ${f.col}: ${f.val}`);
  if (st.sign) understood.push(st.sign === 'neg' ? 'só saídas (valores negativos)' : 'só entradas (valores positivos)');
  if (st.range) understood.push(st.range.label);
  if (st.limit) understood.push(`${st.limit} primeiros`);
  const why: string[] = [];
  if (st.filters.length) why.push('mais de um filtro');
  if (st.range) why.push('período escrito no pedido (no painel, use o filtro de período)');
  if (st.sign) why.push('filtro de sinal do valor');
  if (st.limit) why.push('limite de itens');
  return { ok: true, ...st, understood, pinnable: !why.length, pinNote: why.length ? `O painel não guarda ${why.join(', ')}. Ao adicionar, o gráfico vai mostrar todos os dados com o primeiro filtro.` : undefined };
}

function retitle(s: ChatSpec, st: Omit<ChatState, 'understood' | 'pinnable' | 'pinNote'>): string {
  const what = s.y && s.agg !== 'count' ? `${s.agg === 'avg' ? 'Média de ' : ''}${s.y}` : 'Registros';
  const f = [s.filter, ...st.filters].filter(Boolean).map(x => x!.val);
  return `${what} por ${s.x}${s.series ? ` e ${s.series}` : ''}${f.length ? ` (${f.join(', ')})` : ''}${st.range ? ` · ${st.range.label}` : ''}`;
}

/** Pedidos de exemplo com as colunas desta planilha. */
export function chatExamples(columns: Col[], rows: Row[]): string[] {
  const cols = columns.filter(c => !c.virtual), out: string[] = [];
  const num = cols.find(c => c.type === 'number' && /valor|total|receita|venda|preco|pago/i.test(fold(c.name))) || cols.find(c => c.type === 'number');
  const grp = defaultGroup(cols, rows, []), date = cols.find(c => c.type === 'date');
  const mov = cols.some(c => /^movimento$/i.test(c.name));
  if (mov && grp) out.push(`Pizza dos gastos por ${grp.toLowerCase()}`);
  else if (num && grp) out.push(`Pizza de ${num.name.toLowerCase()} por ${grp.toLowerCase()}`);
  if (num && date) out.push(`Linha de ${num.name.toLowerCase()} por mês`);
  if (grp) out.push(`Ranking dos 5 ${grp.toLowerCase()} com mais ${num ? num.name.toLowerCase() : 'registros'}`);
  const other = defaultGroup(cols, rows, grp ? [grp] : []);
  if (grp && other) out.push(`Barras de ${num ? num.name.toLowerCase() : 'registros'} por ${grp.toLowerCase()} divididas por ${other.toLowerCase()}`);
  return out.length ? out.slice(0, 4) : suggestions(cols, rows);
}
