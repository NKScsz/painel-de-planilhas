/* ============ PDF de planilha larga (respostas de formulário impressas) ============
   Ex.: "Cadastro de Membros (respostas)" do Google Forms salvo em PDF: muitas colunas, letra miúda,
   textos que quebram linha dentro da célula e que "vazam" por cima da coluna vizinha.
   A leitura genérica (que junta palavras próximas em frases) mistura essas células. Aqui cada trecho do PDF
   já é uma célula: a coluna é a do cabeçalho em que o trecho COMEÇA (texto alinhado à esquerda), e cada
   linha de dados começa no carimbo de data/hora da primeira coluna; as linhas quebradas logo abaixo
   pertencem ao registro de cima. Função pura: recebe os trechos de cada página ({str,x0,x1,y,h}). */

const TS_RX = /^(\d{1,2}\/\d{1,2}\/\d{4})(?:\s+(\d{1,2}:\d{2}(?::\d{2})?))?\s*(.*)$/;
const isHeaderLine = items => {
  if (items.length < 6) return false;
  const q = items.filter(i => /[:?]\s*$/.test(i.str.trim())).length;
  const first = items[0].str.trim();
  return !items.some(i => TS_RX.test(i.str.trim())) && (q >= 4 || (/^(data\s*\/\s*hora|carimbo de data)/i.test(first) && items.length >= 6));
};
function byLines(items) {
  const s = [...items].sort((a, b) => a.y - b.y || a.x0 - b.x0), out = [];
  for (const it of s) { const l = out[out.length - 1]; if (l && Math.abs(it.y - l.y) <= 1.2) l.items.push(it); else out.push({ y: it.y, items: [it] }); }
  out.forEach(l => l.items.sort((a, b) => a.x0 - b.x0));
  return out;
}

function wideFormTable(pages) {
  let cols = null; const body = [];
  pages.forEach((items, p) => {
    const lines = byLines(items.filter(i => i.str && i.str.trim()));
    let start = 0;
    const hi = lines.findIndex(l => isHeaderLine(l.items));
    if (hi >= 0) { if (!cols) cols = lines[hi].items.map(i => ({ name: i.str.trim().replace(/\s*:\s*$/, ''), x0: i.x0 })); start = hi + 1; }
    if (!cols) return;
    for (const l of lines.slice(start)) for (const it of l.items) body.push({ ...it, p });
  });
  if (!cols || cols.length < 6) return null;
  cols.sort((a, b) => a.x0 - b.x0);
  const colOf = x => { let k = 0; cols.forEach((c, i) => { if (c.x0 <= x + 1.5) k = i; }); return k; };

  // registros: começam no carimbo de data/hora da primeira coluna
  const key = it => it.p * 1e5 + it.y;
  const anchors = body.filter(it => colOf(it.x0) === 0 && TS_RX.test(it.str.trim())).sort((a, b) => key(a) - key(b));
  if (anchors.length < 3) return null;
  const rows = anchors.map(() => cols.map(() => []));
  anchors.forEach((a, ri) => {
    const m = TS_RX.exec(a.str.trim());
    rows[ri][0].push({ y: a.y, p: a.p, x: a.x0, s: m[2] ? `${m[1]} ${m[2]}` : m[1] });
    if (m[3]) rows[ri][1].push({ y: a.y, p: a.p, x: a.x0, s: m[3] }); // o nome "vazou" para dentro do carimbo
  });
  /* Texto que quebra dentro da célula transborda por cima das linhas vizinhas, então a altura sozinha não diz
     de quem é. Mas as linhas de uma mesma célula ficam a uma distância fixa (a altura da linha de texto), menor
     que a distância entre registros: em cada coluna, trechos encadeados nessa distância formam uma célula,
     e a célula é do registro cuja linha está mais perto da primeira linha dela. */
  const aGaps = anchors.slice(1).map((a, i) => a.p === anchors[i].p ? a.y - anchors[i].y : null).filter(g => g > 0).sort((a, b) => a - b);
  const rowGap = aGaps.length ? aGaps[aGaps.length >> 1] : 10;
  const rest = body.filter(it => !anchors.includes(it)).map(it => ({ ...it, c: colOf(it.x0) }))
    .sort((a, b) => a.c - b.c || a.p - b.p || a.y - b.y || a.x0 - b.x0);
  const bins = {};
  for (let i = 1; i < rest.length; i++) { const a = rest[i - 1], b = rest[i]; if (a.c !== b.c || a.p !== b.p) continue; const g = b.y - a.y; if (g > 0.3 && g < rowGap * 0.9) { const k = Math.round(g * 20) / 20; bins[k] = (bins[k] || 0) + 1; } }
  const L = +(Object.entries(bins).sort((x, y) => y[1] - x[1])[0]?.[0] ?? 0);
  // as células vizinhas se intercalam (uma linha de outra célula pode cair no meio): procura a corrente certa
  const chains = [], tol = Math.max(0.12, L * 0.06);
  const onAnchor = it => anchors.some(a => a.p === it.p && Math.abs(a.y - it.y) <= 0.06);
  for (const it of rest) {
    let best = null, bd = Infinity;
    const fresh = onAnchor(it); // na mesma altura do carimbo: é a primeira linha da célula desse registro
    for (let i = chains.length - 1; i >= 0 && i >= chains.length - 12; i--) {
      const ch = chains[i], last = ch.items[ch.items.length - 1];
      if (last.c !== it.c || last.p !== it.p) continue;
      const g = it.y - last.y, d = g <= 0.3 ? 0 : fresh ? Infinity : L ? Math.abs(g - L) : Infinity;
      if (d <= tol && d < bd) { bd = d; best = ch; }
    }
    if (best) best.items.push(it); else chains.push({ items: [it] });
  }
  for (const ch of chains) {
    const top = ch.items[0]; let ri = -1, bd = Infinity;
    anchors.forEach((a, i) => { const d = a.p === top.p ? Math.abs(a.y - top.y) : a.p < top.p && top.y < rowGap * 3 ? 1e4 - a.y : Infinity; if (d < bd) { bd = d; ri = i; } });
    if (ri < 0 || bd === Infinity) continue; // antes do primeiro registro: título, rodapé etc.
    for (const it of ch.items) rows[ri][it.c].push({ y: it.y, p: it.p, x: it.x0, s: it.str.trim() });
  }
  const text = cell => cell.sort((a, b) => a.p - b.p || a.y - b.y || a.x - b.x).map(o => o.s).join(' ').replace(/\s+/g, ' ').trim() || null;
  const aoa = [cols.map(c => c.name), ...rows.map(r => r.map(text))];
  return aoa;
}

export { wideFormTable };
