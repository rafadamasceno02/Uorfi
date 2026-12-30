'use strict';
/* ===== Utilidades ===== */
const $ = s => document.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const brl = c => (c / 100).toLocaleString('pt-BR', {style:'currency', currency:'BRL'});
const dec = (n, d = 2) => n.toLocaleString('pt-BR', {maximumFractionDigits:d});
const num = s => { s = String(s ?? '').replace(/[R$\s]/g, ''); if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.'); return s === '' ? NaN : Number(s); };
const cents = s => Math.round(num(s) * 100);
const iso = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
const br = s => s.split('-').reverse().join('/');
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 9);
const toast = m => { if ($('#modal').open) return alert(m); const t = $('#toast'); t.textContent = m; t.className = 'show'; clearTimeout(toast.t); toast.t = setTimeout(() => t.className = '', 2800); };
const opts = (o, sel) => Object.entries(o).map(([v,l]) => `<option value="${v}" ${v === sel ? 'selected' : ''}>${l}</option>`).join('');
const field = (name, label, value = '', type = 'text') => `<label>${label}<input name="${name}" type="${type}" value="${esc(value)}" ${type === 'text' ? 'inputmode="decimal"' : ''}></label>`;

/* ===== Persistência (trocar aqui para migrar a um banco) ===== */
const Store = {
  KEY:'uorfi', VERSION:1,
  empty: () => ({version:1, user_id:null, vehicle_id:null, settings:null, trips:[], financial_records:[]}),
  valid(d) {
    const n = v => Number.isFinite(v) && v >= 0, date = v => /^\d{4}-\d{2}-\d{2}$/.test(v);
    const base = r => r && /^[a-z0-9]+$/i.test(r.id) && date(r.date) && n(r.km) && n(r.value) && r.cons > 0 && n(r.price);
    const s = d?.settings;
    return d?.version === this.VERSION && Array.isArray(d.trips) && Array.isArray(d.financial_records)
      && (s === null || (s && s.cons > 0 && s.price > 0 && s.goal > 0 && s.hours > 0 && [s.exKm, s.exMin, s.badKm].every(n)))
      && d.trips.every(t => base(t) && t.status in STATUS && (t.status !== 'concluida' || (date(t.doneDate) && n(t.realKm) && n(t.realValue))))
      && d.financial_records.every(base)
      && new Set([...d.trips, ...d.financial_records].map(r => r.id)).size === d.trips.length + d.financial_records.length;
  },
  load() {
    let raw = null;
    try {
      raw = localStorage.getItem(this.KEY);
      if (!raw) return this.empty();
      const d = JSON.parse(raw);
      if (this.valid(d)) return d;
      throw new Error('formato inválido');
    } catch (e) {
      try { if (raw) localStorage.setItem(this.KEY + '_corrompido', raw); } catch { this.locked = true; }
      alert('Não foi possível ler os dados salvos. ' + (this.locked ? 'Nada será sobrescrito.' : 'Uma cópia foi guardada.'));
      return this.empty();
    }
  },
  save(d) {
    if (this.locked) return false;
    try { localStorage.setItem(this.KEY, JSON.stringify(d)); return true; } catch { return false; }
  }
};

/* ===== Cálculos (valores em centavos) ===== */
const STATUS = {simulada:'Simulada', aceita:'Aceita', recusada:'Recusada', concluida:'Concluída', cancelada:'Cancelada'};
const CLASS = {excelente:'Excelente', media:'Média', pessima:'Péssima'};
const Calc = {
  run(value, km, cons, price) {
    const liters = km / cons, fuel = Math.round(liters * price * 100), result = value - fuel;
    return {value, km, liters, fuel, result, perKm: km ? value/km : 0, resKm: km ? result/km : 0, pct: value ? result/value*100 : 0};
  },
  classify(r, s) {
    if (r.result <= 0 || r.resKm < s.badKm * 100) return 'pessima';
    return r.resKm >= s.exKm * 100 && r.result >= s.exMin * 100 ? 'excelente' : 'media';
  },
  of(t) { const real = t.status === 'concluida'; return this.run(real ? t.realValue : t.value, real ? t.realKm : t.km, t.cons, t.price); }
};

/* ===== Domínio: corridas e financeiro ===== */
let db = Store.load(), tab = 'trips', filter = 'todas', period = 'mes', from = iso(), to = iso(), draft = {};
function commit(change) {
  const next = structuredClone(db);
  change(next);
  if (!Store.save(next)) { toast('Erro ao salvar. Verifique o armazenamento do navegador.'); return false; }
  db = next; return true;
}
// O financeiro é derivado: corridas concluídas + manuais. Não há cópia, logo não há duplicidade.
const entries = () => [
  ...db.trips.filter(t => t.status === 'concluida').map(t => ({id:t.id, date:t.doneDate, type:t.kind === 'entrega' ? 'Entrega concluída' : 'Corrida concluída', trip:true, ...Calc.of(t)})),
  ...db.financial_records.map(m => ({id:m.id, date:m.date, type:'Registro manual', ...Calc.run(m.value, m.km, m.cons, m.price)}))
];
const sum = (list, k) => list.reduce((a, e) => a + e[k], 0);
function range() {
  const n = new Date(), y = n.getFullYear(), m = n.getMonth(), d = n.getDate(), day = (dd, mm = m) => iso(new Date(y, mm, dd));
  return {hoje:[iso(), iso()], ontem:[day(d-1), day(d-1)], '7d':[day(d-6), iso()], semana:[day(d - (n.getDay()+6)%7), iso()],
    mes:[day(1), iso()], anterior:[day(1, m-1), day(0)], custom:[from, to]}[period];
}

/* ===== Interface ===== */
const modal = $('#modal');
function open(html) { modal.innerHTML = html + '<div class="row"><button class="ghost" data-act="close">Fechar</button></div>'; if (!modal.open) modal.showModal(); }
function render() {
  const s = db.settings;
  $('#nav').hidden = $('#cfg').hidden = !s;
  document.querySelectorAll('[data-tab]').forEach(b => b.classList.toggle('on', b.dataset.tab === tab));
  if (!s) { $('#app').innerHTML = `<h1>Vamos configurar seu trabalho</h1><div class="card">${settingsForm()}</div>`; fillRefs($('#settings')); return; }
  if (tab === 'trips') renderTrips(); else renderFinance();
}

/* --- Configurações e onboarding --- */
// [marca, modelo, km/l de referência com gasolina na cidade]
const VEHICLES = {
  carro:[['Chevrolet','Onix 1.0',12.5],['Fiat','Mobi',13.5],['Fiat','Argo 1.0',13],['Hyundai','HB20 1.0',12.8],['Renault','Kwid',14.5],['Volkswagen','Gol 1.0',12],['Volkswagen','Polo 1.0',13],['Toyota','Corolla 2.0',10.5]],
  moto:[['Honda','CG 160',40],['Honda','Biz 125',45],['Honda','Pop 110i',50],['Yamaha','Factor 150',40],['Yamaha','Fazer 250',28]]
};
function settingsForm() {
  const s = db.settings || {profile:'motorista', goal:200, hours:8, vtype:'carro', brand:'', model:'', year:'', fuel:'gasolina', cons:'', price:5.89, exKm:1.5, exMin:8, badKm:0.9};
  const t = v => String(v).replace('.', ',');
  return `<form id="settings">
  <label>Atividade<select name="profile">${opts({motorista:'Motorista de aplicativo', entregador:'Entregador', ambos:'Ambos'}, s.profile)}</select></label>
  <div class="grid">${field('goal','Meta diária após combustível (R$)',t(s.goal))}${field('hours','Horas por dia',t(s.hours))}
  <label>Veículo<select name="vtype">${opts({carro:'Carro', moto:'Moto'}, s.vtype)}</select></label>
  <label>Combustível<select name="fuel">${opts({gasolina:'Gasolina', etanol:'Etanol', diesel:'Diesel', gnv:'GNV'}, s.fuel)}</select></label></div>
  <label>Sugestão de veículo (opcional)<select name="ref"></select></label>
  <div class="grid">${field('brand','Marca',s.brand,'search')}${field('model','Modelo',s.model,'search')}${field('year','Ano',s.year)}
  ${field('cons','Consumo (km/l; GNV: km/m³)',t(s.cons))}</div>
  ${field('price','Preço por litro (GNV: por m³), em R$',t(s.price))}
  <p class="mute">Consumo sugerido e preço inicial são estimativas, sem atualização automática. Ajuste para a sua realidade.</p>
  <h2>Classificação</h2><p class="mute">Referências pessoais, sem garantia de rentabilidade. Valores sobre o que sobra após o combustível.</p>
  <div class="grid">${field('exKm','Excelente: mínimo por km (R$)',t(s.exKm))}${field('exMin','Excelente: mínimo total (R$)',t(s.exMin))}${field('badKm','Péssima: abaixo de, por km (R$)',t(s.badKm))}</div>
  <div class="row"><button>Salvar</button></div></form>`;
}
function fillRefs(f) { f.ref.innerHTML = '<option value="">Escolher...</option>' + VEHICLES[f.vtype.value].map((v,i) => `<option value="${i}">${v[0]} ${v[1]}</option>`).join(''); }
function suggest(f) {
  const v = VEHICLES[f.vtype.value][f.ref.value];
  if (!v || f.ref.value === '') return;
  f.brand.value = v[0]; f.model.value = v[1];
  const k = {gasolina:1, etanol:.7, gnv:1.2}[f.fuel.value];
  f.cons.value = k ? dec(v[2]*k, 1) : '';
  if (!k) toast('Sem referência para diesel: informe o consumo.');
}
function saveSettings(f) {
  const d = Object.fromEntries(new FormData(f)); delete d.ref;
  for (const k of ['goal','hours','cons','price','exKm','exMin','badKm']) d[k] = num(d[k]);
  if (!(d.goal > 0 && d.hours > 0 && d.hours <= 24 && d.cons > 0 && d.price > 0)) return toast('Confira meta, horas (até 24), consumo e preço.');
  if (!(d.badKm >= 0 && d.exKm >= d.badKm && d.exMin >= 0)) return toast('O limite Péssima não pode superar o Excelente.');
  if (commit(x => x.settings = d)) { modal.close(); render(); toast('Configurações salvas.'); }
}

/* --- Corridas --- */
function renderTrips() {
  const s = db.settings, v = k => draft[k] || '';
  const list = db.trips.filter(t => filter === 'todas' || t.status === filter).sort((a,b) => b.createdAt.localeCompare(a.createdAt));
  $('#app').innerHTML = `<h1>Vale a pena?</h1><div class="cols"><form id="calc" class="card" onsubmit="return false">
  ${field('value','Valor que vai receber (R$)',v('value'))}
  <label>A distância informada é<select name="mode">${opts({total:'O total, já com a coleta', viagem:'Só a viagem (somar coleta)'}, draft.mode)}</select></label>
  ${field('km','Distância (km)',v('km'))}
  <div id="pickupBox">${field('pickup','Distância até a coleta (km, opcional)',v('pickup'))}</div>
  ${field('min','Duração estimada (minutos, opcional)',v('min'))}
  ${s.profile === 'ambos' ? `<label>Tipo<select name="kind">${opts({corrida:'Corrida', entrega:'Entrega'}, draft.kind)}</select></label>` : ''}
  </form><section id="result"></section></div>
  <h2>Histórico</h2><div class="chips">${Object.entries({todas:'Todas', ...STATUS}).map(([k,l]) => `<button data-filter="${k}" class="${filter === k ? 'on' : ''}">${l}</button>`).join('')}</div>
  ${list.map(t => { const r = Calc.of(t); return `<button class="item" data-trip="${t.id}"><span>${br(t.date)}, ${STATUS[t.status]}<small>${brl(r.value)} por ${dec(r.km)} km</small></span><span class="${t.cls}"><b>${brl(r.result)}</b><small class="tag">${CLASS[t.cls]}</small></span></button>`; }).join('') || '<p class="mute">Nenhum registro aqui ainda. Analise uma corrida acima.</p>'}`;
  analyze();
}
function analysis() {
  const s = db.settings, value = cents(draft.value), base = num(draft.km);
  const pickup = draft.mode === 'viagem' && draft.pickup ? num(draft.pickup) : 0;
  if (!(value > 0 && base > 0 && pickup >= 0)) return null;
  const r = Calc.run(value, base + pickup, s.cons, s.price);
  return {...r, cls: Calc.classify(r, s), min: num(draft.min)};
}
function analyze() {
  $('#pickupBox').hidden = draft.mode !== 'viagem';
  const r = analysis(), s = db.settings, out = $('#result');
  if (!r) { out.innerHTML = '<p class="card mute">Informe valor e distância maiores que zero para ver o resultado.</p>'; return; }
  const goal = Math.round(s.goal*100), done = sum(entries().filter(e => e.date === iso()), 'result');
  const left = Math.max(0, goal - done - r.result);
  const cells = [['Valor',brl(r.value)],['Distância',dec(r.km)+' km'],['Combustível',dec(r.liters)+(s.fuel === 'gnv' ? ' m³' : ' L')],['Custo do combustível',brl(r.fuel)],['Receita por km',brl(r.perKm)],['Após combustível por km',brl(r.resKm)],['Receita restante',dec(r.pct,1)+'%']];
  if (r.min > 0) { const h = r.result/(r.min/60), target = goal/s.hours; cells.push(['Resultado por hora',brl(h)],['Meta por hora',`${brl(target)} (${h >= target ? 'atinge' : 'abaixo'})`]); }
  out.innerHTML = `<div class="card result ${r.cls}"><span class="tag">${CLASS[r.cls]}</span><div class="big">${brl(r.result)}</div><p class="mute">Resultado após combustível</p>
  <div class="grid">${cells.map(c => `<div><small>${c[0]}</small><b>${c[1]}</b></div>`).join('')}</div>
  <p class="mute">Representa ${dec(r.result/goal*100,1)}% da meta diária. Se concluída hoje, faltariam ${brl(left)}.<br>
  Corridas iguais para a meta: ${Math.ceil(goal/r.value)} pelo valor bruto${r.result > 0 ? `, ${Math.ceil(goal/r.result)} após combustível` : ''}.</p>
  <div class="row"><button class="yes" data-decide="aceita">ACEITEI</button><button class="no" data-decide="recusada">RECUSEI</button></div>
  <div class="row"><button class="ghost" data-decide="simulada">Salvar sem decidir</button></div></div>`;
}
function decide(status) {
  const r = analysis(), s = db.settings; if (!r) return;
  const t = {id:uid(), createdAt:new Date().toISOString(), date:iso(), status, kind: draft.kind || (s.profile === 'entregador' ? 'entrega' : 'corrida'),
    value:r.value, km:r.km, cons:s.cons, price:s.price, fuelType:s.fuel, fuel:r.fuel, result:r.result, cls:r.cls, min:r.min > 0 ? r.min : null};
  if (commit(x => x.trips.push(t))) { draft = {}; render(); toast(`Registrada como ${STATUS[status].toLowerCase()}.`); }
}
function tripDetail(id) {
  const t = db.trips.find(t => t.id === id); if (!t) return;
  const est = Calc.run(t.value, t.km, t.cons, t.price), real = t.status === 'concluida' ? Calc.of(t) : null;
  const line = (n, r) => `<p><b>${n}</b>: ${brl(r.value)}, ${dec(r.km)} km, combustível ${brl(r.fuel)}, resultado ${brl(r.result)}</p>`;
  const b = (a, l, c = 'ghost') => `<button class="${c}" data-act="${a}" data-id="${id}">${l}</button>`;
  open(`<h2>${STATUS[t.status]}, ${br(t.date)} às ${new Date(t.createdAt).toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'})}</h2>
  ${line('Estimado', est)}${real ? line(`Real (${br(t.doneDate)})`, real) : ''}
  <p class="mute">Consumo ${dec(t.cons)}, preço R$ ${dec(t.price,3)}. Classificação: ${CLASS[t.cls]}.</p>
  <div class="row">${t.status === 'aceita' ? b('conclude','Marcar como concluída','yes') + b('cancel','Cancelar corrida') : ''}
  ${t.status === 'simulada' ? b('accept','Aceitei','yes') + b('refuse','Recusei','no') : ''}
  ${b('edit','Editar')}${b('delTrip','Excluir')}</div>`);
}
function editForm(kind, id) {
const r = (kind === 'trip' || kind === 'conclude' ? db.trips : db.financial_records).find(x => x.id === id);
  const done = r?.status === 'concluida' || (kind === 'conclude');
  const value = done ? r.realValue ?? r.value : r?.value, km = done ? r.realKm ?? r.km : r?.km;
  const manual = kind === 'manual';
  open(`<h2>${manual ? (r ? 'Editar registro manual' : 'Registrar ganhos do dia') : done ? 'Dados reais' : 'Editar estimativa'}</h2>
  ${manual ? '<p class="mute">Use o total do dia OU registre corrida por corrida. Os dois métodos somam como registros separados.</p>' : ''}
  <form id="edit" data-kind="${kind}" data-id="${id || ''}">
  ${manual || done ? field('date','Data',manual ? r?.date || iso() : r.doneDate || iso(),'date') : ''}
  ${field('value', manual ? 'Faturamento bruto (R$)' : 'Valor (R$)', r ? dec(value/100).replace(/\./g,'') : '')}
  ${field('km','Quilômetros',r ? String(km).replace('.',',') : '')}
  ${manual ? field('note','Observação (opcional)',r?.note || '','search') : ''}
  <div class="row"><button>Confirmar</button></div></form>`);
}
function saveEdit(f) {
  const {kind, id} = f.dataset, d = Object.fromEntries(new FormData(f));
  const value = cents(d.value), km = num(d.km);
  if (!(value > 0 && km > 0) || ('date' in d && !d.date)) return toast('Informe data, valor e km maiores que zero.');
  if (d.date > iso()) return toast('A data não pode estar no futuro.');
  const others = entries().filter(e => e.id !== id && e.date === d.date);
  // avisa quando os dois métodos de registro se cruzam no mesmo dia
  const clash = kind === 'manual' ? others.length : d.date && others.some(e => !e.trip);
  if (clash && !confirm(`Já há registros em ${br(d.date)} que podem incluir estes valores. Somar mesmo assim?`)) return;
  const ok = commit(x => {
    if (kind === 'manual') {
      const s = x.settings, old = x.financial_records.find(m => m.id === id);
      const rec = {cons:s.cons, price:s.price, ...old, id:old?.id || uid(), date:d.date, value, km, note:d.note};
      if (old) Object.assign(old, rec); else x.financial_records.push(rec);
      return;
    }
    const t = x.trips.find(t => t.id === id);
    if (kind === 'conclude' && t.status !== 'aceita') return;
    if (kind === 'conclude' || t.status === 'concluida') Object.assign(t, {status:'concluida', realValue:value, realKm:km, doneDate:d.date});
    else { Object.assign(t, {value, km}); const r = Calc.run(value, km, t.cons, t.price); Object.assign(t, {fuel:r.fuel, result:r.result}); }
    t.cls = Calc.classify(Calc.of(t), x.settings);
  });
  if (ok) { modal.close(); render(); toast('Salvo.'); }
}

/* --- Financeiro --- */
function bars(rows) {
  const max = Math.max(1, ...rows.map(r => Math.abs(r[1])));
  return rows.map(([l,v]) => `<div class="bar"><span>${l}</span><div><i class="${v < 0 ? 'neg' : ''}" style="width:${Math.abs(v)/max*100}%"></i></div><b>${brl(v)}</b></div>`).join('') || '<p class="mute">Sem dados no período.</p>';
}
function renderFinance() {
  const [a, z] = range(), list = entries().filter(e => e.date >= a && e.date <= z).sort((x,y) => y.date.localeCompare(x.date));
  const gross = sum(list,'value'), km = sum(list,'km'), result = sum(list,'result');
  const today = sum(entries().filter(e => e.date === iso()), 'result'), goal = Math.round(db.settings.goal * 100);
  const days = {}; list.forEach(e => (days[e.date] ||= []).push(e));
  const series = k => Object.keys(days).sort().map(d => [br(d).slice(0,5), sum(days[d], k)]);
  const week = ['Dom','Seg','Ter','Qua','Qui','Sex','Sáb'].map((n,i) => { const ds = Object.keys(days).filter(d => new Date(d+'T12:00').getDay() === i); return [n, ds.length ? Math.round(ds.reduce((t,d) => t + sum(days[d],'result'), 0)/ds.length) : 0]; });
  const cards = [['Faturamento bruto',brl(gross)],['Combustível',`${brl(sum(list,'fuel'))}`],['Litros ou m³',dec(sum(list,'liters'))],['Distância',dec(km)+' km'],['Operações concluídas',list.filter(e => e.trip).length],['Receita por km',brl(km ? gross/km : 0)]];
  $('#app').innerHTML = `<h1>Financeiro</h1>
  <div class="chips">${Object.entries({hoje:'Hoje',ontem:'Ontem','7d':'7 dias',semana:'Esta semana',mes:'Este mês',anterior:'Mês anterior',custom:'Personalizado'}).map(([k,l]) => `<button data-period="${k}" class="${period === k ? 'on' : ''}">${l}</button>`).join('')}</div>
  ${period === 'custom' ? `<div class="grid">${field('from','De',from,'date')}${field('to','Até',to,'date')}</div>` : ''}
  <div class="card hero"><p class="mute">Resultado após combustível</p><div class="big ${result < 0 ? 'neg' : ''}">${brl(result)}</div>
  <div class="duo">${cards.slice(0,2).map(c => `<div><small class="mute">${c[0]}</small><b>${c[1]}</b></div>`).join('')}</div>
  <div class="today"><p class="mute">Hoje: ${brl(today)} da meta de ${brl(goal)}</p><div class="track"><i style="width:${Math.min(100, Math.max(0, today/goal*100))}%"></i></div></div>
  <div class="grid">${cards.slice(2).map(c => `<div><small>${c[0]}</small><b>${c[1]}</b></div>`).join('')}</div></div>
  <div class="row"><button data-act="manual">Registrar ganhos do dia</button></div>
  <div class="cols">${[['Faturamento por dia',series('value')],['Resultado após combustível',series('result')],['Custo de combustível',series('fuel')],['Média por dia da semana trabalhado',list.length ? week : []]].map(([t,r]) => `<section><h2>${t}</h2><div class="card">${bars(r)}</div></section>`).join('')}</div>
  <h2>Registros</h2>${list.map(e => `<button class="item" data-${e.trip ? 'trip' : 'manual'}="${e.id}"><span>${e.type}<small>${br(e.date)}, ${dec(e.km)} km</small></span><span><b>${brl(e.value)}</b><small>sobra ${brl(e.result)}</small></span></button>`).join('') || '<p class="mute">Conclua uma corrida ou registre o total de um dia.</p>'}`;
}
function manualDetail(id) {
  const m = db.financial_records.find(m => m.id === id), r = Calc.run(m.value, m.km, m.cons, m.price);
  open(`<h2>Registro manual, ${br(m.date)}</h2><p>Faturamento ${brl(r.value)}, ${dec(r.km)} km</p><p>${dec(r.liters)} L ou m³, combustível ${brl(r.fuel)}</p><p><b>Após combustível: ${brl(r.result)}</b></p><p class="mute">${esc(m.note)}</p>
  <div class="row"><button class="ghost" data-act="editManual" data-id="${id}">Editar</button><button class="ghost" data-act="delManual" data-id="${id}">Excluir</button></div>`);
}

/* --- Dados e ações --- */
function exportData() {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(db, null, 2)], {type:'application/json'}));
  a.download = `uorfi-backup-${iso()}.json`; a.click(); URL.revokeObjectURL(a.href);
}
async function importData(file) {
  try {
    const d = JSON.parse(await file.text());
    const safe = t => t.cls in CLASS && typeof t.createdAt === 'string';
    if (!Store.valid(d) || !d.trips.every(safe)) throw 0;
    if (confirm('Substituir todos os dados atuais por este backup?') && commit(x => Object.assign(x, d))) { modal.close(); render(); toast('Backup importado.'); }
  } catch { toast('Arquivo de backup inválido.'); }
}
function setStatus(id, status) {
  if (commit(x => { const t = x.trips.find(t => t.id === id); if (t && ['simulada','aceita'].includes(t.status)) t.status = status; })) { modal.close(); render(); toast(`Status: ${STATUS[status]}.`); }
}
function remove(key, id) {
  if (confirm('Excluir este registro? Os indicadores serão atualizados.') && commit(x => x[key] = x[key].filter(r => r.id !== id))) { modal.close(); render(); }
}
const ACTIONS = {
  close: () => modal.close(),
  conclude: id => editForm('conclude', id),
  cancel: id => confirm('Marcar como cancelada?') && setStatus(id, 'cancelada'),
  accept: id => setStatus(id, 'aceita'),
  refuse: id => setStatus(id, 'recusada'),
  edit: id => editForm('trip', id),
  delTrip: id => remove('trips', id),
  manual: () => editForm('manual'),
  editManual: id => editForm('manual', id),
  delManual: id => remove('financial_records', id),
  export: exportData,
  wipe: () => { if (confirm('Apagar TODOS os dados? Não dá para desfazer.') && commit(x => Object.assign(x, Store.empty()))) { draft = {}; modal.close(); render(); } }
};

/* ===== Eventos ===== */
document.addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  const d = b.dataset;
  if (b.id === 'cfg') {
    open(`<h2>Ajustes</h2>${settingsForm()}<h2>Dados</h2><div class="row"><button class="ghost" data-act="export">Exportar JSON</button><button class="no" data-act="wipe">Apagar tudo</button></div><label>Importar backup<input id="import" type="file" accept=".json"></label>`);
    fillRefs($('#settings'));
  } else if (d.tab) { tab = d.tab; render(); }
  else if (d.filter) { filter = d.filter; render(); }
  else if (d.period) { period = d.period; render(); }
  else if (d.decide) decide(d.decide);
  else if (d.trip) tripDetail(d.trip);
  else if (d.manual) manualDetail(d.manual);
  else if (d.act) ACTIONS[d.act](d.id);
});
document.addEventListener('submit', e => {
  e.preventDefault();
  if (e.target.id === 'settings') saveSettings(e.target);
  if (e.target.id === 'edit') saveEdit(e.target);
});
document.addEventListener('input', e => {
  if (e.target.form?.id === 'calc') { draft = Object.fromEntries(new FormData(e.target.form)); analyze(); }
});
document.addEventListener('change', e => {
  const el = e.target, f = el.form;
  if (el.name === 'vtype') fillRefs(f);
  if (el.name === 'ref' || (el.name === 'fuel' && f.ref.value !== '')) suggest(f);
  if (el.name === 'from' || el.name === 'to') { if (el.name === 'from') from = el.value; else to = el.value; render(); }
  if (el.id === 'import' && el.files[0]) importData(el.files[0]);
});
render();
window.addEventListener('storage', () => { db = Store.load(); render(); });
