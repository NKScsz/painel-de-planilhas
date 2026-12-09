/* ============ Cadastro de membros (igreja) ============
   Reconhece planilhas de cadastro de membros — como as respostas de um Google Forms ("Nome completo",
   "Data de nascimento", "Estado civil", "Deseja servir em algum ministério?", "Já participou de algum
   curso?", "Participa de algum Pequeno Grupo?", "Como conheceu a igreja?"…) — e arruma os dados:
     - nomes curtos para as colunas, nomes de pessoas com maiúsculas certas, telefone e e-mail padronizados;
     - idade, faixa etária e mês de aniversário calculados a partir do nascimento;
     - respostas livres agrupadas (quer servir? em quê? como conheceu a igreja?), sem perder a resposta original;
     - cadastros repetidos (a mesma pessoa enviou o formulário mais de uma vez): fica só o mais recente;
     - avisos de datas de nascimento que parecem erradas e e-mails inválidos (só avisa; não inventa nada).
   Cursos e ministérios de interesse podem ter vários por pessoa: vão para a aba "Cursos e ministérios",
   uma linha por pessoa e item, para contar quantos fizeram cada curso ou querem servir em cada área.
   Função pura: recebe {columns, rows} (já lidos da planilha ou do PDF) e devolve as abas novas. */
import { parseDate } from '../core/values.ts';

const fold = s => String(s ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9@]+/g, ' ').trim();
const MESES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];

// cada campo do cadastro: como reconhecer a coluna pelo nome (já sem acentos e pontuação)
const FIELDS = [
  ['ts', n => /^(data hora|carimbo de data|data e hora|timestamp|data do cadastro|cadastrado em)/.test(n)],
  ['nasc', n => /nascimento|data de nasc|aniversario/.test(n) && !/filho|conjuge|casad/.test(n)],
  ['filhosNomes', n => /filho/.test(n) && /nome|quais|qual/.test(n)],
  ['possuiFilhos', n => /^(possui|tem) filhos/.test(n)],
  ['conjuge', n => /conjuge|esposo|esposa|marido/.test(n) && !/participam/.test(n)],
  ['familia', n => /participam|frequentam/.test(n)],
  ['nome', n => /^(nome|seu nome|nome completo)\b/.test(n)],
  ['tel', n => /telefone|celular|whats/.test(n)],
  ['email', n => /e ?mail/.test(n)],
  ['civil', n => /estado civil/.test(n)],
  ['end', n => /endereco/.test(n)],
  ['servir', n => /servir|ministerio/.test(n)],
  ['curso', n => /curso/.test(n)],
  ['pg', n => /pequeno grupo|celula|\bpg\b|grupo familiar/.test(n)],
  ['compromisso', n => /concorda|compromet|declara/.test(n)],
  ['conheceu', n => /como conheceu|como chegou|quem convidou/.test(n)],
  ['prof', n => /profiss|ocupacao/.test(n)],
];
function mapColumns(columns) {
  const map = {}, used = new Set();
  for (const [k, test] of FIELDS) {
    const j = columns.findIndex((c, i) => !used.has(i) && test(fold(c.name)));
    if (j >= 0) { map[k] = j; used.add(j); }
  }
  return { map, used };
}
function isMembersTable(t) {
  if (!t || !t.columns) return false;
  const { map } = mapColumns(t.columns);
  const extra = ['civil', 'servir', 'pg', 'curso', 'conheceu', 'conjuge', 'filhosNomes', 'possuiFilhos', 'compromisso'].filter(k => map[k] != null).length;
  return map.nome != null && map.nasc != null && extra >= 2;
}

/* ---- arrumação de cada campo ---- */
const SMALL = new Set(['de', 'da', 'do', 'das', 'dos', 'e', 'di', 'du', 'del']);
function niceName(s) {
  s = String(s ?? '').replace(/\s+/g, ' ').trim(); if (!s) return null;
  const letters = s.replace(/[^A-Za-zÀ-ÿ]/g, '');
  if (letters && letters !== letters.toUpperCase() && letters !== letters.toLowerCase()) return s; // já tem maiúsculas e minúsculas
  return s.toLowerCase().split(' ').map((w, i) => i > 0 && SMALL.has(w) ? w : w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
}
function nicePhone(v) {
  if (v == null || v === '') return null;
  const d = String(typeof v === 'number' ? Math.round(v) : v).replace(/\D/g, '');
  if (d.length === 11) return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
  if (d.length === 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  if (d.length === 9) return `${d.slice(0, 5)}-${d.slice(5)}`; // sem DDD: não completamos
  if (d.length === 8) return `${d.slice(0, 4)}-${d.slice(4)}`;
  return String(v).trim() || null;
}
const niceEmail = v => { const s = String(v ?? '').trim().toLowerCase().replace(/\s+/g, ''); return s || null; };
const validEmail = s => /^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(s);
const niceCivil = v => { const s = String(v ?? '').replace(/\s*\(\s*a\s*\)\s*/i, '(a)').trim(); return s || null; };
function yesNo(v) {
  const f = fold(v); if (!f) return null;
  if (/^(sim|s|yes)\b/.test(f)) return 'Sim';
  if (/^(nao|n|no)\b/.test(f)) return 'Não';
  return null;
}
function ageAt(iso, now) {
  const [y, m, d] = iso.split('-').map(Number);
  let a = now.getFullYear() - y; if (now.getMonth() + 1 < m || (now.getMonth() + 1 === m && now.getDate() < d)) a--; return a;
}
const faixa = a => a == null ? null : a <= 12 ? '0 a 12 anos (crianças)' : a <= 17 ? '13 a 17 anos (adolescentes)' : a <= 29 ? '18 a 29 anos (jovens)' : a <= 44 ? '30 a 44 anos' : a <= 59 ? '45 a 59 anos' : '60 anos ou mais';

// quer servir? (resposta livre → situação)
function serveStatus(v) {
  const f = fold(v); if (!f || /^[. ]*$/.test(f)) return null;
  if (/\b(ja sirvo|ja servimos|ja estou|ja estamos|estou auxiliando|sirvo (no|na|ao|como))\b/.test(f)) return 'Já serve';
  if (/\b(nao sei|nao conheco|ainda nao sei|conhecer|conhecendo|indefinido|talvez|vendo disponibilidade|um dia|quando for o momento|futuramente|deixa o tempo)\b/.test(f)) return 'Quer, mas ainda não sabe onde';
  if (/^(nao|agora nao|por enquanto|no momento|por hora|por ora|ainda nao|a principio nao|nao neste)\b/.test(f)) return 'Agora não';
  return 'Quer servir';
}
const MINISTRIES = [
  ['Kids / infantil', /kids|infantil|crianca|professoras|vivakids/],
  ['Adolescentes e jovens', /adolesc|jovens|resenha|adola/],
  ['Louvor e música', /louvor|musica|baterista|percuss|coral|\bsom\b|audio/],
  ['Mídia e comunicação', /midia|fotograf|video|filmmaker|comunicacao|cinegraf/],
  ['Ensino e discipulado', /ensino|palavra|discipulado|educacao|pequenos grupos/],
  ['Recepção e boas-vindas', /recepcao|acolhida|boas vindas|servico do domingo|estacionamento|sal grosso/],
  ['Homens', /\bhomens\b/],
  ['Mulheres', /mulheres/],
  ['Missões e evangelismo', /missoes|missionari|evangelismo/],
  ['Intercessão', /intercessao|oram|oracao|cura interior/],
  ['Ação social', /social|assistencia/],
  ['Cozinha, café e eventos', /cozinha|cafe|salgando|ceia|bazar/],
  ['Manutenção e jardim', /manutencao|predial|jardin|horta/],
  ['Pastoral e liderança', /pastoral|lider|organizacao/],
];
const ministriesOf = v => { const f = fold(v); return f ? MINISTRIES.filter(([, rx]) => rx.test(f)).map(([n]) => n) : []; };
const COURSES = [['Homem ao Máximo', /homem ao maximo/], ['Mulher Única', /mulher unica/], ['Experiência do Lar', /experiencia do ?lar/], ['Mulher que Prospera', /mulher que prospera/]];
function coursesOf(v) {
  const f = fold(v); if (!f) return [];
  const out = COURSES.filter(([, rx]) => rx.test(f)).map(([n]) => n);
  // cursos que não estão na lista conhecida: cada item separado por vírgula ou "e" (sem respostas sim/não)
  let rest = f; for (const [, rx] of COURSES) rest = rest.replace(new RegExp(rx.source, 'g'), ' ');
  for (const p of rest.split(/,|;|\be\b/).map(s => s.trim()).filter(Boolean)) if (!/^(sim|nao|ja|nenhum|ainda nao|s|n)$/.test(p) && p.length > 3) out.push(p.charAt(0).toUpperCase() + p.slice(1));
  return [...new Set(out)];
}
const HOW = [
  ['Outra igreja Sal da Terra', /sal da terra|\bsal\b (de|da|do|taguatinga|zona)|goiania|uberlandia|sao paulo|minha pastora/],
  ['Pastor ou liderança', /\b(pastor|pastora|pr)\b|lideranca|sou pastor/],
  ['Evento ou curso da igreja', /entre amigas|resenha|curso|evento|legendarios|experiencia do lar|cafe com deus/],
  ['Família', /famili|parente|irma|irmao|filha|filho|mae|pai|esposa|esposo|marido|cunhad|sobrinh|prima|primo|tia|tio|sogr|nora|namorad|madrinha|minha mae/],
  ['Amigos', /amig|vizinh|colega|convite|convidou|convidad|indicacao|indicou|indicad|membro/],
  ['Redes sociais e internet', /instagram|rede social|redes sociais|youtube|google|internet|video/],
  ['Passou em frente', /passando|passei|frente|perto de casa|caminhada|porta/],
];
const howOf = v => { const f = fold(v); if (!f || /^[. ]*$/.test(f)) return null; const h = HOW.find(([, rx]) => rx.test(f)); return h ? h[0] : 'Outro'; };

/** Monta as abas do cadastro. `now` define a idade de referência. */
function membersTables(t, now = new Date()) {
  const { map, used } = mapColumns(t.columns);
  const get = (r, k) => map[k] != null ? r[map[k]] : null;
  const txt = v => { if (v == null) return null; const s = String(v).replace(/\s+/g, ' ').trim(); return s && !/^[.\-–— ]+$/.test(s) ? s : null; };
  const others = t.columns.map((c, j) => ({ c, j })).filter(o => !used.has(o.j));
  const log = [], badBirth = [], badMail = [];

  let recs = t.rows.map((r, i) => {
    const nome = niceName(get(r, 'nome'));
    const tsRaw = get(r, 'ts'), cad = parseDate(tsRaw instanceof Date ? tsRaw : tsRaw != null ? String(tsRaw) : null);
    const filhos = txt(get(r, 'filhosNomes'));
    let tem = yesNo(get(r, 'possuiFilhos'));
    if (!tem && filhos) tem = /^(nao|n|nenhum|nao tenho|nao possuo|nao temos|ainda nao)/.test(fold(filhos)) ? 'Não' : null;
    const nasc = parseDate(get(r, 'nasc')); let idade = nasc ? ageAt(nasc, now) : null;
    // nascimento impossível: no futuro, mais de 110 anos, ou criança pequena que é casada ou tem filhos
    const adultish = /casad|divorc|viuv/i.test(String(get(r, 'civil') || '')) || tem === 'Sim';
    const badB = !!(nasc && (idade < 0 || idade > 110 || (idade < 14 && adultish))); if (badB) idade = null;
    const email = niceEmail(get(r, 'email')), badM = !!(email && !validEmail(email));
    const servRaw = txt(get(r, 'servir')), mins = ministriesOf(servRaw), cursos = coursesOf(get(r, 'curso'));
    let serve = serveStatus(servRaw); if (serve === 'Agora não' && mins.length && !/^nao\b/.test(fold(servRaw))) serve = 'Quer servir';
    const how = txt(get(r, 'conheceu'));
    return {
      i, nome, cad, nasc, idade, email, filhos, tem, serve, mins, cursos, how, badB, badM,
      row: [
        nome, cad, nasc, idade, faixa(idade), nasc && idade != null ? `${nasc.slice(5, 7)} · ${MESES[+nasc.slice(5, 7) - 1]}` : null,
        nicePhone(get(r, 'tel')), email && validEmail(email) ? email : null, niceCivil(get(r, 'civil')), tem, filhos, txt(get(r, 'conjuge')),
        txt(get(r, 'end')), yesNo(get(r, 'pg')), serve, mins.join(', ') || null, servRaw, cursos.join(', ') || null, cursos.length,
        howOf(how), how, txt(get(r, 'prof')), txt(get(r, 'familia')), yesNo(get(r, 'compromisso')),
        ...others.map(o => r[o.j] ?? null),
      ],
    };
  }).filter(x => x.nome);

  // a mesma pessoa (mesmo nome e nascimento) enviou mais de uma vez: fica o cadastro mais recente
  const byKey = new Map(); let dup = 0; const dupNames = [];
  for (const x of recs) {
    const k = fold(x.nome) + '|' + (x.nasc || '');
    const o = byKey.get(k);
    if (!o) { byKey.set(k, x); continue; }
    dup++; if (dupNames.length < 4) dupNames.push(x.nome);
    if ((x.cad || '') >= (o.cad || '')) byKey.set(k, x);
  }
  recs = [...byKey.values()].sort((a, b) => a.i - b.i);
  for (const x of recs) { if (x.badB) badBirth.push(x.nome); if (x.badM) badMail.push(x.nome); }

  const head = ['Nome', 'Cadastro em', 'Nascimento', 'Idade', 'Faixa etária', 'Mês de aniversário', 'Telefone', 'E-mail', 'Estado civil', 'Tem filhos',
    'Filhos (resposta)', 'Cônjuge', 'Endereço', 'Pequeno grupo', 'Quer servir', 'Ministérios de interesse', 'Sobre servir (resposta)', 'Cursos feitos',
    'Qtd. de cursos', 'Como conheceu', 'Como conheceu (resposta)', 'Profissão', 'Família participa', 'Compromisso de membro', ...others.map(o => o.c.name)];
  // colunas que ficaram totalmente vazias saem (ex.: a planilha não tinha "Profissão")
  const keep = head.map((_, j) => recs.some(x => x.row[j] != null && x.row[j] !== '' && !(head[j] === 'Qtd. de cursos' && map.curso == null)));
  const membros = [head.filter((_, j) => keep[j]), ...recs.map(x => x.row.filter((_, j) => keep[j]))];

  const part = [['Nome', 'Tipo', 'Item']];
  for (const x of recs) { for (const c of x.cursos) part.push([x.nome, 'Curso feito', c]); for (const m of x.mins) part.push([x.nome, 'Ministério de interesse', m]); }

  log.push(`Cadastro de membros organizado: ${recs.length} ${recs.length === 1 ? 'pessoa' : 'pessoas'}, com idade, faixa etária e mês de aniversário calculados pela data de nascimento, nomes e telefones padronizados e as respostas livres agrupadas (quer servir, ministérios de interesse, como conheceu a igreja). A resposta original de cada pergunta continua numa coluna ao lado.`);
  if (dup) log.push(`${dup} ${dup === 1 ? 'cadastro repetido' : 'cadastros repetidos'} (a mesma pessoa enviou o formulário mais de uma vez, com o mesmo nome e nascimento): ficou só o mais recente. Ex.: ${dupNames.join(', ')}.`);
  if (badBirth.length) log.push(`${badBirth.length} ${badBirth.length === 1 ? 'data de nascimento parece errada' : 'datas de nascimento parecem erradas'} (no futuro, idade acima de 110 anos, ou menos de 14 anos para quem é casado ou tem filhos), então a idade ficou vazia: ${badBirth.slice(0, 6).join(', ')}${badBirth.length > 6 ? '…' : ''}. Vale conferir com a pessoa.`);
  if (badMail.length) log.push(`${badMail.length} ${badMail.length === 1 ? 'e-mail inválido ficou' : 'e-mails inválidos ficaram'} vazio${badMail.length === 1 ? '' : 's'}: ${badMail.slice(0, 4).join(', ')}${badMail.length > 4 ? '…' : ''}.`);
  if (part.length > 1) log.push('Cursos e ministérios de interesse (várias respostas por pessoa) também foram para a aba “Cursos e ministérios”, uma linha por pessoa e item.');

  return { membros, participacao: part.length > 1 ? part : null, log, count: recs.length, dup, badBirth };
}

export { isMembersTable, membersTables, niceName, nicePhone, serveStatus, ministriesOf, coursesOf, howOf };
