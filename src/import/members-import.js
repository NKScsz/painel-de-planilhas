import { uid8 } from '../core/utils.ts';
import { isMembersTable, membersTables } from '../features/members.js';
import { tableFromAoa } from './spreadsheet.js';

/* Cadastro de membros reconhecido: vira uma planilha com abas ("Membros" e "Cursos e ministérios").
   Recebe uma tabela já lida (de planilha ou PDF); devolve as tabelas novas, ou null se não for um cadastro. */
function expandMembers(t, baseName, group = null) {
  if (!t || t.members || !isMembersTable(t)) return null;
  const r = membersTables(t);
  if (!r.count) return null;
  const g = group || { id: uid8(), name: baseName };
  const out = [];
  const main = tableFromAoa(r.membros);
  if (main) { const label = group ? `${t.sheetLabel || t.name} · Membros` : 'Membros'; Object.assign(main, { name: label, sheetLabel: label, group: g, fileName: t.fileName, preLog: r.log, members: true }); out.push(main); }
  if (r.participacao) { const p = tableFromAoa(r.participacao); if (p) { const label = group ? `${t.sheetLabel || t.name} · Cursos e ministérios` : 'Cursos e ministérios'; Object.assign(p, { name: label, sheetLabel: label, group: g, fileName: t.fileName, preLog: [], members: true }); out.push(p); } }
  return out.length ? { tables: out, info: r } : null;
}

export { expandMembers };
