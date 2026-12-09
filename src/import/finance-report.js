/* ============ Relatório financeiro mensal (PDF gerado de planilha) ============
   Formato comum em igrejas, associações e pequenas empresas:
     - topo com indicadores ("TOTAL ENTRADA  R$ …", "SALDO DO MÊS ATUAL  R$ …");
     - quadro de saldos por conta (linha de nomes das contas + linhas "ANTERIOR" / "ATUAL");
     - seção ENTRADAS e seção SAÍDAS ("descrição  dia  meio de pagamento  valor"),
       com linhas de categoria que trazem só o subtotal ("PESSOAL  R$ 9.312,02").
   Lido como tabela genérica, isso vira duas tabelas soltas com subtotais misturados aos lançamentos
   (somando em dobro) e o resumo se perde. Aqui ele é remontado em três abas de uma mesma planilha:
     Lançamentos (um por linha, com movimento, categoria, data, meio e valor),
     Resumo e conferência (o que o relatório informa × o que os lançamentos somam) e
     Saldos das contas (anterior, atual e variação).
   Função pura: recebe as linhas já montadas a partir do PDF ({ph:[{str,x0,x1}], items?}). */

const MONEY_RX = /^-?\s?(?:R\$\s?)?-?\s?\d{1,3}(?:\.\d{3})*,\d{2}$|^-?\s?(?:R\$\s?)?-?\d+,\d{2}$/;
const isMoney = s => MONEY_RX.test(String(s).trim());
const money = s => { const t = String(s).replace(/R\$|\s/g, ''); const neg = t.includes('-'); const v = parseFloat(t.replace(/-/g, '').replace(/\./g, '').replace(',', '.')); return neg ? -v : v; };
const r2 = v => Math.round(v * 100) / 100;
const BRL = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const brl = v => BRL.format(v);

const ENTRADA_RX = /^(entradas|receitas|cr[ée]ditos|recebimentos)$/i;
const SAIDA_RX = /^(sa[íi]das|despesas|d[ée]bitos|pagamentos)$/i;
const MESES = ['janeiro', 'fevereiro', 'mar[çc]o', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const MES_RX = new RegExp(`\\b(${MESES.join('|')})\\s*(?:\\/|-|de)?\\s*(\\d{4})\\b`, 'i');

// TEXTO EM MAIÚSCULAS vira "Texto em Maiúsculas"; texto já com minúsculas fica como veio
const SMALL = new Set(['de', 'da', 'do', 'das', 'dos', 'e', 'em', 'a', 'o', 'p', 'para', 'com', 'que']);
const KEEP = /^(LTDA|ME|EPP|EIRELI|S\/?A|CNPJ|CPF|GDF|CEB|BB|INSS|FGTS|IPTU|IPVA|ISS|TED|DOC|C\/C|VR|VT|VR\/VT)$/;
function nice(s) {
  s = String(s ?? '').replace(/\s+/g, ' ').trim();
  if (!s) return s;
  if (/[a-zà-ÿ]/.test(s)) return s.charAt(0).toUpperCase() + s.slice(1); // "imposto" -> "Imposto"
  const w = s.split(' ');
  if (w.length === 1 && s.length <= 4) return s; // sigla: CEB, AGE, GDF
  return w.map((x, i) => KEEP.test(x) ? x : (i > 0 && SMALL.has(x.toLowerCase())) ? x.toLowerCase() : x.charAt(0) + x.slice(1).toLowerCase()).join(' ');
}
// meio de pagamento: "pix", "Pix" e "PIX" viram "Pix"; "bb automático mais" vira "BB automático mais"
const MEIO_FIX = { titulo: 'Título', 'título': 'Título', ted: 'TED', doc: 'DOC' };
function niceMeio(s) {
  s = String(s ?? '').replace(/\s+/g, ' ').trim(); if (!s) return null;
  const low = s.toLowerCase(); if (MEIO_FIX[low]) return MEIO_FIX[low];
  if (!/[a-zà-ÿ]/.test(s) && s.length <= 4) return s; // sigla (GDF)
  return low.split(' ').map((x, i) => /^(bb|gdf|ted|doc|cc|c\/c)$/.test(x) ? x.toUpperCase() : i === 0 ? x.charAt(0).toUpperCase() + x.slice(1) : x).join(' ');
}
const isoDay = (y, m, d) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

function parseFinanceReport(lines) {
  const allText = lines.map(l => l.ph.map(p => p.str).join(' ')).join('\n');
  const mm = MES_RX.exec(allText);
  const month = mm ? MESES.findIndex(m => new RegExp(`^${m}$`, 'i').test(mm[1])) + 1 : 0, year = mm ? +mm[2] : 0;
  const lastDay = month ? new Date(year, month, 0).getDate() : 31;

  const summary = [], accounts = { names: null, rows: [] }, items = [], cats = [], notes = [], secTotals = {};
  let section = null, cat = null, inNotes = false, acctHead = null, title = null;
  const closeCat = () => {
    // categoria sem lançamentos detalhados (ex.: "TARIFA  R$ 174,29"): vira um lançamento só
    if (cat && !cat.n && cat.total != null) { items.push({ mov: section, cat: cat.name, desc: cat.name, day: null, meio: null, v: cat.total, fromCat: true }); cat.alone = true; }
    cat = null;
  };

  for (const ln of lines) {
    const ph = ln.ph.map(p => p.str.trim()).filter(Boolean); if (!ph.length) continue;
    const first = ph[0];
    // início de seção ("ENTRADAS  TOTAL  R$ 67.506,80")
    if (ENTRADA_RX.test(first) || SAIDA_RX.test(first)) {
      closeCat(); section = ENTRADA_RX.test(first) ? 'Entrada' : 'Saída'; inNotes = false;
      const m = ph.slice(1).find(isMoney); if (m) secTotals[section] = money(m);
      continue;
    }
    if (ph.some(s => /^descri[çc][ãa]o$/i.test(s)) && !ph.some(isMoney)) continue; // cabeçalho das colunas
    if (/:$/.test(ph[ph.length - 1]) && !ph.some(isMoney)) { inNotes = true; continue; } // "observações:"
    const mi = ph.map(isMoney);
    if (!section) { // topo do relatório
      const nm = mi.filter(Boolean).length;
      if (!nm) { if (ph.length >= 3) acctHead = ln; else if (!title && ph.length === 1) title = first; continue; }
      if (ph.length === 2 && mi[1] && !mi[0]) { summary.push({ label: nice(first), v: money(ph[1]) }); continue; }
      if (!mi[0] && nm >= 2 && nm === ph.length - 1 && acctHead) {
        const vals = ph.slice(1).map(money);
        if (!accounts.names) {
          const raw = (acctHead.items && acctHead.items.length ? acctHead.items : acctHead.ph).map(i => String(i.str).trim()).filter(Boolean);
          let names = raw.length - 1 === vals.length ? raw.slice(1) : acctHead.ph.length - 1 === vals.length ? acctHead.ph.slice(1).map(p => p.str) : null;
          accounts.names = (names || vals.map((_, i) => `Conta ${i + 1}`)).map(nice);
        }
        if (accounts.names.length === vals.length) accounts.rows.push({ label: nice(first), vals });
      }
      continue;
    }
    // dentro de uma seção
    const last = ph.length - 1;
    if (!mi[last]) { // linha sem valor: observação ou nome de categoria sem subtotal
      if (inNotes || ph.length > 1) notes.push(ph.join(' '));
      else { closeCat(); cat = { name: nice(first), total: null, n: 0, sum: 0, mov: section }; cats.push(cat); }
      continue;
    }
    const v = money(ph[last]), rest = ph.slice(0, last).filter(s => !isMoney(s));
    if (!rest.length) continue;
    if (rest.length === 1) { closeCat(); cat = { name: nice(rest[0]), total: v, n: 0, sum: 0, mov: section }; cats.push(cat); continue; }
    let mid = rest.slice(1).join(' ').trim(), day = null;
    const dm = /^(\d{1,2})(?:\s+|$)(.*)$/.exec(mid);
    if (dm && +dm[1] >= 1 && +dm[1] <= lastDay) { day = +dm[1]; mid = dm[2]; }
    items.push({ mov: section, cat: cat ? cat.name : null, desc: nice(rest[0]), day, meio: niceMeio(mid), v });
    if (cat) { cat.n++; cat.sum += v; }
  }
  closeCat();

  const nE = items.filter(i => i.mov === 'Entrada').length, nS = items.filter(i => i.mov === 'Saída').length;
  if (!nE || !nS || items.length < 4) return null; // não é esse tipo de relatório

  const sum = mov => r2(items.filter(i => i.mov === mov).reduce((s, i) => s + i.v, 0));
  const sumE = sum('Entrada'), sumS = sum('Saída');
  const hasDay = items.some(i => i.day);

  /* ---- Lançamentos ---- */
  const head = [...(hasDay ? [month ? 'Data' : 'Dia'] : []), 'Movimento', 'Categoria', 'Descrição', 'Meio de pagamento', 'Valor'];
  const lanc = [head, ...items.map(i => [
    ...(hasDay ? [i.day ? (month ? isoDay(year, month, i.day) : i.day) : null] : []),
    i.mov, i.cat || (i.mov === 'Entrada' ? i.desc : 'Sem categoria'), i.desc, i.meio, i.mov === 'Saída' ? -Math.abs(i.v) : Math.abs(i.v)])];

  /* ---- Resumo e conferência ---- */
  const res = [], mismatches = [];
  const check = (label, informed, calc, how = 'os lançamentos somam') => {
    const has = informed != null && calc != null, diff = has ? r2(informed - calc) : null;
    const st = has ? (Math.abs(diff) < 0.005 ? 'Confere' : 'Não confere') : null;
    if (st === 'Não confere') mismatches.push(`“${label}”: o relatório informa ${brl(informed)}, mas ${how} ${brl(calc)} (diferença de ${brl(Math.abs(diff))}).`);
    res.push([label, informed, calc, diff, st]);
  };
  let gotE = false, gotS = false;
  for (const s of summary) {
    let calc = null;
    if (/total.*(entrada|receb)/i.test(s.label)) { calc = sumE; gotE = true; }
    else if (/total.*(sa[íi]da|pago|despesa)/i.test(s.label)) { calc = sumS; gotS = true; }
    else if (/saldo do m[êe]s/i.test(s.label)) { check(s.label, s.v, r2(sumE - sumS), 'as entradas menos as saídas dão'); continue; }
    check(s.label, s.v, calc);
  }
  if (!gotE) check('Total de entradas', secTotals['Entrada'] ?? null, sumE);
  else if (secTotals['Entrada'] != null && summary.every(s => !/total.*(entrada|receb)/i.test(s.label) || Math.abs(s.v - secTotals['Entrada']) > 0.005)) check('Total da seção Entradas', secTotals['Entrada'], sumE);
  if (!gotS) check('Total de saídas', secTotals['Saída'] ?? null, sumS);
  else if (secTotals['Saída'] != null && summary.every(s => !/total.*(sa[íi]da|pago|despesa)/i.test(s.label) || Math.abs(s.v - secTotals['Saída']) > 0.005)) check('Total da seção Saídas', secTotals['Saída'], sumS);
  for (const c of cats) if (c.total != null && !c.alone) check(`Subtotal: ${c.name}`, c.total, r2(c.sum));
  const catTotals = cats.filter(c => c.total != null && c.mov === 'Saída');
  if (catTotals.length >= 2 && secTotals['Saída'] != null) {
    const st = r2(catTotals.reduce((s, c) => s + c.total, 0));
    if (Math.abs(st - secTotals['Saída']) > 0.005) mismatches.push(`A soma dos subtotais das categorias de saída dá ${brl(st)}, mas o total de saídas informado é ${brl(secTotals['Saída'])}.`);
  }
  let saldos = null;
  if (accounts.names && accounts.rows.length) {
    const ant = accounts.rows.find(r => /anterior|inicial/i.test(r.label)), atu = accounts.rows.find(r => /atual|final/i.test(r.label));
    if (ant && atu) {
      saldos = [['Conta', 'Saldo anterior', 'Saldo atual', 'Variação'], ...accounts.names.map((n, i) => [n, ant.vals[i], atu.vals[i], r2(atu.vals[i] - ant.vals[i])])];
      const tA = r2(ant.vals.reduce((s, v) => s + v, 0)), tB = r2(atu.vals.reduce((s, v) => s + v, 0));
      res.push(['Saldo somado das contas (mês anterior)', null, tA, null, null]);
      res.push(['Saldo somado das contas (mês atual)', null, tB, null, null]);
      res.push(['Variação do saldo das contas no mês', null, r2(tB - tA), null, null]);
    } else saldos = [['Conta', ...accounts.rows.map(r => r.label)], ...accounts.names.map((n, i) => [n, ...accounts.rows.map(r => r.vals[i])])];
  }
  const resumo = [['Indicador', 'Valor informado', 'Valor calculado', 'Diferença', 'Conferência'], ...res];

  /* ---- avisos (aparecem na conferência antes de importar e no resumo da aba Dados) ---- */
  const log = [`Relatório financeiro reorganizado: ${items.length} lançamentos (${nE} ${nE === 1 ? 'entrada' : 'entradas'} e ${nS} ${nS === 1 ? 'saída' : 'saídas'}), com categoria, ${hasDay ? 'data, ' : ''}meio de pagamento e valor em colunas próprias. As saídas ficam com valor negativo.`];
  if (cats.some(c => c.total != null && !c.alone)) log.push('As linhas de subtotal das categorias saíram da lista de lançamentos (somariam em dobro) e foram para a aba “Resumo e conferência”.');
  const alone = cats.filter(c => c.alone).map(c => `“${c.name}”`);
  if (alone.length) log.push(`${alone.join(', ')} ${alone.length === 1 ? 'não tinha' : 'não tinham'} lançamentos detalhados: ${alone.length === 1 ? 'entrou' : 'entraram'} como um lançamento só, com o valor do subtotal.`);
  const noDay = items.filter(i => !i.day).length;
  if (hasDay && noDay) log.push(`${noDay} ${noDay === 1 ? 'lançamento não tem' : 'lançamentos não têm'} dia no relatório e ${noDay === 1 ? 'ficou' : 'ficaram'} com a data vazia.`);
  for (const m of mismatches) log.push('Conferência: ' + m);
  if (notes.length) log.push('Observações do relatório: ' + notes.join(' · '));

  const name = nice(title || '') || null;
  return {
    title: name, month, year, mismatches, notes,
    tables: [
      { label: 'Lançamentos', aoa: lanc, log },
      { label: 'Resumo e conferência', aoa: resumo, log: [] },
      ...(saldos ? [{ label: 'Saldos das contas', aoa: saldos, log: [] }] : []),
    ],
  };
}

export { isMoney, money, nice, niceMeio, parseFinanceReport };
