import { currentMeta } from '../app/init.js';
import { icon } from '../app/render.js';
import { aggregate, chartLabels, describeChart, makeChart, persistCharts } from '../charts/draw-and-pdf.js';
import { HTML_TYPES, htmlChart } from '../charts/extra-types.js';
import { S } from '../core/state.js';
import { el, toast, uid8 } from '../core/utils.ts';
import { vizData } from '../views/data-model.js';
import { specFields } from '../views/new-chart.js';
import { chatExamples, chartFromChat } from './chart-chat.ts';
import { filterRows } from './free-ask.ts';

/* ----- Chat de gráficos (aba Gráficos) -----
   A conversa fica guardada enquanto a página está aberta (uma por planilha). Cada resposta mostra o
   "Entendi assim", o gráfico e a explicação; "Adicionar ao painel" grava o gráfico junto dos outros. */
const log=id=>((S.chartChat||(S.chartChat={}))[id]||(S.chartChat[id]=[]));

function botView(meta,msg){
  if (msg.err) return el('div',{class:'cc-msg bot'},
    el('p',{text:msg.err}),
    msg.examples&&msg.examples.length?el('div',{class:'ask-chips'},msg.examples.map(x=>el('button',{class:'ask-chip',type:'button',onclick:()=>send(meta,x)},x))):null);
  const st=msg.st, spec={...st.spec,id:'chat'};
  const vd=vizData(meta,S.rows), cols=vd.vmeta.columns;
  const rows=filterRows({filters:st.filters,range:st.range,sign:st.sign,measure:spec.y||null},cols,vd.rows);
  let res=aggregate(vd.vmeta,spec,rows);
  if (res&&st.limit&&spec.type!=='line'&&res.labels.length>st.limit) res={...res,labels:res.labels.slice(0,st.limit),values:res.values.slice(0,st.limit)};
  const box=el('div',{class:'cc-msg bot'},el('div',{class:'fa-understood'},el('b',{text:'Entendi assim: '}),st.understood.join(' · ')));
  if (!res||!res.labels.length){ box.append(el('p',{text:'Não há dados para este gráfico com esses critérios. Tente tirar um filtro ou mudar o período.'})); return box; }
  box.append(el('div',{class:'cc-title',text:spec.title}));
  if (HTML_TYPES.has(spec.type)) box.append(htmlChart(spec,res,vd.vmeta));
  else { const wrap=el('div',{class:'chart-box'}), cv=el('canvas',{role:'img','aria-label':spec.title}); wrap.append(cv); box.append(wrap); const {yLabel}=chartLabels(spec,res); requestAnimationFrame(()=>{ if(cv.isConnected) makeChart(cv,spec,res,yLabel); }); }
  box.append(el('div',{class:'ask-ans'},describeChart(vd.vmeta,spec,res)));
  if (!S.readOnly){
    const add=el('button',{class:'btn sm'+(msg.added?'':' primary'),type:'button',disabled:!!msg.added,onclick:()=>{
      const m=structuredClone(currentMeta()), c={...specFields(spec),id:uid8()};
      (m.charts=m.charts||[]).unshift(c); msg.added=true; persistCharts(m); toast('Gráfico adicionado no topo do painel.'); }},
      icon(msg.added?'check':'plus',14),msg.added?'Adicionado ao painel':'Adicionar ao painel');
    box.append(el('div',{class:'cc-actions'},add,st.pinNote?el('span',{class:'muted',text:st.pinNote}):null));
  }
  return box;
}
function msgView(meta,msg){ return msg.role==='user'?el('div',{class:'cc-msg user',text:msg.text}):botView(meta,msg); }

let current=null; // {meta, list, input}
function send(meta,text){
  const msgs=log(meta.id); text=String(text||'').trim(); if(!text) return;
  const prev=[...msgs].reverse().find(m=>m.st)?.st||null;
  const vd=vizData(meta,S.rows), r=chartFromChat(text,vd.vmeta.columns,vd.rows,prev);
  const bot=r.ok?{role:'bot',st:r}:{role:'bot',err:r.hint,examples:r.examples};
  msgs.push({role:'user',text},bot);
  if (current&&current.meta.id===meta.id&&current.list.isConnected){
    current.list.querySelector('.cc-empty')?.remove();
    current.list.append(msgView(meta,msgs[msgs.length-2]),msgView(meta,bot));
    current.input.value=''; current.list.lastElementChild.scrollIntoView({block:'nearest',behavior:'smooth'});
  }
}

function chartChatSection(meta){
  if (!S.rows||!S.rows.length) return null;
  const msgs=log(meta.id), vd=vizData(meta,S.rows), ex=chatExamples(vd.vmeta.columns,vd.rows);
  const list=el('div',{class:'cc-log','aria-live':'polite'});
  if (!msgs.length) list.append(el('div',{class:'cc-empty'},
    el('p',{text:'Peça um gráfico com suas palavras. Depois ajuste conversando: “agora em pizza”, “só as saídas”, “top 5”, “dividido por …” ou “sem filtro”.'}),
    ex.length?el('div',{class:'ask-chips'},ex.map(x=>el('button',{class:'ask-chip',type:'button',onclick:()=>send(meta,x)},icon('chart',14),x))):null));
  else for (const m of msgs) list.append(msgView(meta,m));
  const input=el('input',{type:'text',class:'cc-input',maxlength:'200',placeholder:ex[0]?`Ex.: ${ex[0]}`:'Descreva o gráfico que você quer','aria-label':'Pedido de gráfico',enterkeyhint:'send'});
  const form=el('form',{class:'cc-form',onsubmit:e=>{ e.preventDefault(); if(input.value.trim()) send(meta,input.value); else input.focus(); }},
    icon('chart'),input,el('button',{class:'btn primary',type:'submit'},'Enviar'));
  current={meta,list,input};
  const clear=msgs.length?el('button',{class:'btn sm',type:'button',onclick:()=>{ S.chartChat[meta.id]=[]; current=null; const sec=document.querySelector('.cc'); if(sec) sec.replaceWith(chartChatSection(meta)); }},'Limpar conversa'):null;
  return el('section',{class:'cc','data-tour':'chart-chat'},
    el('div',{class:'cc-head'},el('div',{},el('div',{class:'cc-h',text:'Criar gráfico pelo chat'}),el('div',{class:'muted cc-sub',text:'Funciona com os nomes das colunas e dos valores desta planilha.'})),clear),
    list,form);
}

export { chartChatSection };
