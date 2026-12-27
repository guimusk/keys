{
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const P = {
	cart:'<circle cx="9" cy="20" r="1.3"/><circle cx="18" cy="20" r="1.3"/><path d="M2.5 3.5h2.6l2.4 11.5h11l2-8H6.3"/>',
	building:'<rect x="5" y="3" width="14" height="18" rx="1.5"/><path d="M9 7h1M14 7h1M9 11h1M14 11h1M9 15h1M14 15h1M10.5 21v-3h3v3"/>',
	server:'<rect x="3.5" y="4" width="17" height="7" rx="1.5"/><rect x="3.5" y="13" width="17" height="7" rx="1.5"/><path d="M7 7.5h.01M7 16.5h.01"/>',
	globe:'<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.7 3.8 5.7 3.8 9s-1.3 6.3-3.8 9c-2.5-2.7-3.8-5.7-3.8-9S9.5 5.7 12 3Z"/>',
	phone:'<rect x="6.5" y="2.5" width="11" height="19" rx="2.5"/><path d="M10.5 18.5h3"/>',
	brush:'<path d="M14.5 4.5 19.5 9.5 11 18l-5-5Z"/><path d="M6 13c-2 0-3 1.5-3 3.5 0 1.6-.5 2.8-1 3.5 3 0 7-.5 7-4"/>',
	db:'<ellipse cx="12" cy="5.5" rx="7.5" ry="2.8"/><path d="M4.5 5.5v13c0 1.5 3.4 2.8 7.5 2.8s7.5-1.3 7.5-2.8v-13M4.5 12c0 1.5 3.4 2.8 7.5 2.8s7.5-1.3 7.5-2.8"/>',
	mail:'<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3.5 6.5 8.5 6.5 8.5-6.5"/>',
	person:'<circle cx="12" cy="8" r="3.5"/><path d="M5 20c.8-3.6 3.6-5.5 7-5.5s6.2 1.9 7 5.5"/>',
	keyline:'<circle cx="12" cy="7" r="4"/><path d="M12 11v10M12 16h3M12 19h2"/>',
	copy:'<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>',
	eye:'<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z"/><circle cx="12" cy="12" r="3"/>',
	eyeoff:'<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z"/><circle cx="12" cy="12" r="3"/><path d="M4 4l16 16"/>',
	lock:'<rect x="5" y="10.5" width="14" height="10" rx="2"/><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3"/>',
	finger:'<path d="M12 10a2 2 0 0 0-2 2c0 1.02-.1 2.51-.26 4"/><path d="M14 13.12c0 2.38 0 6.38-1 8.88"/><path d="M17.29 21.02c.12-.6.43-2.3.5-3.02"/><path d="M2 12a10 10 0 0 1 18-6"/><path d="M2 16h.01"/><path d="M21.8 16c.2-2 .131-5.354 0-6"/><path d="M5 19.5C5.5 18 6 15 6 12a6 6 0 0 1 .34-2"/><path d="M8.65 22c.21-.66.45-1.32.57-2"/><path d="M9 6.8a6 6 0 0 1 9 5.2v2"/>',
	chip:'<rect x="6" y="6" width="12" height="12" rx="2"/><rect x="9.5" y="9.5" width="5" height="5" rx="1"/><path d="M9 2.5V6M15 2.5V6M9 18v3.5M15 18v3.5M2.5 9H6M2.5 15H6M18 9h3.5M18 15h3.5"/>',
	doc:'<path d="M6 3h8l4 4v14H6Z"/><path d="M14 3v4h4M9 12h6M9 16h6"/>',
	folder:'<path d="M3 6.5A1.5 1.5 0 0 1 4.5 5H9l2 2.5h8.5A1.5 1.5 0 0 1 21 9v9.5a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18.5Z"/>',
	terminal:'<rect x="3" y="4.5" width="18" height="15" rx="2"/><path d="m7 9.5 3 2.5-3 2.5M12.5 15h4.5"/>',
	link:'<path d="M10 14a4 4 0 0 0 5.7 0l3.3-3.3a4 4 0 0 0-5.7-5.7L12 6.3M14 10a4 4 0 0 0-5.7 0L5 13.3A4 4 0 0 0 10.7 19l1.3-1.3"/>',
	out:'<path d="M7 17 17 7M8 7h9v9"/>',
	search:'<circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/>',
	chev:'<path d="m9 6 6 6-6 6"/>',
	check:'<path d="m5 12.5 4.5 4.5L19 7.5"/>',
	archive:'<rect x="3" y="4" width="18" height="5" rx="1"/><path d="M5 9v10a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V9M10 13h4"/>',
	braces:'<path d="M8 4c-2 0-2.5 1-2.5 3v2c0 1.5-.8 2.5-2 3 1.2.5 2 1.5 2 3v2c0 2 .5 3 2.5 3M16 4c2 0 2.5 1 2.5 3v2c0 1.5.8 2.5 2 3-1.2.5-2 1.5-2 3v2c0 2-.5 3-2.5 3"/>',
	sidebar:'<path d="M4 8.5h16M4 15.5h10"/>',
	plus:'<path d="M12 5v14M5 12h14"/>',
	card:'<rect x="3" y="5.5" width="18" height="13" rx="2"/><path d="M3 10h18M7 14.5h4"/>',
	list:'<path d="M9 6.5h11M9 12h11M9 17.5h11M4.5 6.5h.01M4.5 12h.01M4.5 17.5h.01"/>',
	pencil:'<path d="m14.5 5.5 4 4L8 20H4v-4Z"/>',
	trash:'<path d="M4 6.5h16M9 6.5V4.5h6v2M6.5 6.5l1 13.5h9l1-13.5"/>',
	clip:'<rect x="6" y="4.5" width="12" height="16.5" rx="2"/><path d="M9.5 4.5V3h5v1.5M9.5 10h5M9.5 14h5"/>',
	chevl:'<path d="m15 6-6 6 6 6"/>',
	window:'<rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="M3 9h18"/>',
	pause:'<path d="M8 5v14M16 5v14"/>',
	play:'<path d="M7 4.5v15l12-7.5Z"/>',
	shield:'<path d="M12 3 5 6v5c0 4.5 3 8 7 10 4-2 7-5.5 7-10V6Z"/><path d="m9 12 2 2 4-4"/>',
	refresh:'<path d="M20 11a8 8 0 0 0-14.3-4.9M4 13a8 8 0 0 0 14.3 4.9"/><path d="M5.5 2.5v3.8h3.8M18.5 21.5v-3.8h-3.8"/>'
};
const ic = (n) => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${P[n]}</svg>`;
const F = {
	house:'<path d="M3.5 10.8 12 3.6l8.5 7.2V20a1 1 0 0 1-1 1h-4.8v-6.2H9.3V21H4.5a1 1 0 0 1-1-1Z"/>',
	dots:'<circle cx="6" cy="12" r="1.7"/><circle cx="12" cy="12" r="1.7"/><circle cx="18" cy="12" r="1.7"/>'
};
const icf = (n) => `<svg class="f" viewBox="0 0 24 24" aria-hidden="true">${F[n]}</svg>`;
const MASK = '••••••••';

/* ---------- O aviso do app, com a barra que se esvazia nos 30 segundos ---------- */
const toast = $('#toast');
let tHide = 0;
function say(text, secret, icon = 'check') {
	clearTimeout(tHide);
	toast.setAttribute('aria-live', copy.quiet ? 'off' : 'polite');
	toast.innerHTML = ic(icon) + `<span>${esc(text)}</span>` + (secret ? '<u class="run" style="animation-duration:30s"></u>' : '');
	toast.classList.add('on');
	// O da demonstração sai logo: quem segue lendo a página não copiou nada.
	tHide = setTimeout(() => toast.classList.remove('on'), secret && !copy.quiet ? 30000 : 2400);
}
// O app tira um segredo copiado da área de transferência em 30 segundos. Uma página não consegue
// (o navegador só deixa escrever com a aba em uso), então o aviso fala do app, não do que se copiou aqui.
async function copy(text, label, secret) {
	if (!copy.quiet) try { await navigator.clipboard.writeText(text); } catch (e) { return say('Não deu para copiar', false, 'clip'); }
	say(secret ? 'Copiado. No app, some em 30 s.' : 'Copiado', secret, 'clip');
}

/* ---------- O cofre de exemplo ---------- */
const projects = [
	{ id:'grupo', name:'Grupo Aurora', icon:'building', t:'#B8A4F8', summary:'A empresa e os produtos dela.', tags:['empresa'], folder:'', when:'ontem',
	  ctx:['## Contatos','- Financeiro: Bia','- Infra: Rafa','','## Decisões','- Cada produto tem o próprio banco; o login é compartilhado.'],
	  acc:[{ kind:'mail', title:'Google Workspace', user:'admin@example.com', addr:'admin.google.com', pass:'sample-password-4', url:true }],
	  envs:[], links:[{ title:'Drive da empresa', url:'https://drive.example.com' }] },
	{ id:'loja', parent:'grupo', name:'Loja Aurora', icon:'cart', t:'#F2C66D', summary:'E-commerce em Next.js com Supabase e pagamentos por Pix.', tags:['next.js','supabase','vercel'], folder:'~/Code/loja-aurora', when:'agora',
	  ctx:['## Como rodar','npm install','npm run dev  # http://localhost:3000','','## Deploy','Push na main publica na Vercel. As migrations rodam com `supabase db push`.','','## Onde está o quê','- Pagamentos: app/api/checkout','- E-mails transacionais: emails/','','## Decisões','- O carrinho fica no banco, não no navegador, para recuperar carrinhos abandonados.','','## Contatos','- Design: Ana (Figma da loja)'],
	  acc:[{ kind:'globe', title:'Vercel', user:'dev@example.com', addr:'vercel.com/login', pass:'sample-password-1', url:true }, { kind:'db', title:'Postgres de produção', user:'postgres', addr:'db.example.supabase.co:5432', pass:'sample-password-2' }],
	  envs:[{ name:'development', vars:[['NEXT_PUBLIC_SUPABASE_URL','http://127.0.0.1:54321',0],['SUPABASE_SERVICE_ROLE_KEY','sample-service-role-key',1],['PIX_WEBHOOK_SECRET','sample-webhook-secret',1]] },
	        { name:'production', vars:[['NEXT_PUBLIC_SUPABASE_URL','https://example.supabase.co',0],['SUPABASE_SERVICE_ROLE_KEY','sample-production-key',1],['PIX_WEBHOOK_SECRET','sample-production-secret',1]] }],
	  links:[{ title:'Repositório', url:'https://github.com/example/loja-aurora' },{ title:'Produção', url:'https://aurora.example.com' },{ title:'Supabase', url:'https://supabase.com/dashboard/project/example' }] },
	{ id:'cobrancas', parent:'grupo', name:'API de Cobranças', icon:'card', t:'#86DBBC', summary:'NestJS que emite boletos e assinaturas; só correções.', tags:['nestjs','postgres','docker'], folder:'~/Code/api-cobrancas', when:'há 3 dias',
	  ctx:['## Como rodar','docker compose up -d','npm run start:dev','','## Armadilhas','- O webhook do gateway reenvia eventos: toda escrita precisa ser idempotente.'],
	  acc:[{ kind:'server', title:'VPS de staging', user:'deploy', addr:'203.0.113.10', pass:'sample-password-3' }, { kind:'keyline', title:'Gateway (sandbox)', user:'', label:'Chave de API', addr:'sandbox.example.com', pass:'sample-api-key', url:true }],
	  envs:[{ name:'development', vars:[['DATABASE_URL','postgres://postgres:postgres@localhost:5432/cobrancas',1],['GATEWAY_API_KEY','sample-sandbox-key',1]] },{ name:'staging', vars:[['GATEWAY_API_KEY','sample-staging-key',1]] }],
	  links:[{ title:'Repositório', url:'https://github.com/example/api-cobrancas' }] },
	{ id:'site', name:'Site institucional', icon:'globe', t:'#8CC4F7', summary:'Astro, publicado no GitHub Pages.', tags:['astro'], folder:'', when:'mês passado', ctx:[], acc:[], envs:[], links:[] }
];
const byId = Object.fromEntries(projects.map((p) => [p.id, p]));
const S = { cur:'home', chip:'all', q:'', show:{} };
const kidsOf = (id) => projects.filter((x) => x.parent === id);
const nVars = (p) => p.envs.reduce((s, e) => s + e.vars.length, 0);
const tile = (p) => `<span class="tile" style="--t:${p.t}">${ic(p.icon)}</span>`;
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
for (const el of document.querySelectorAll('[data-ic]')) el.innerHTML = ic(el.dataset.ic);
function sideList() {
	const home = `<button class="proj" type="button" data-p="home" aria-current="${S.cur === 'home'}"><span class="tile home">${icf('house')}</span><span><b>Início</b></span></button>`;
	const row = (p) => `<button class="proj${p.parent ? ' d1' : ''}" type="button" data-p="${p.id}" aria-current="${p.id === S.cur}">${tile(p)}<span><b>${esc(p.name)}</b><small>${esc(p.summary)}</small></span>${kidsOf(p.id).length ? ic('chev').replace('class="i"', 'class="i chev"') : ''}</button>`;
	const html = home + projects.map(row).join('');
	$('#side-list').innerHTML = html; $('#mob-list').innerHTML = html;
}
function md(lines) {
	let out = '', list = false;
	for (const l of lines) {
		if (!l) continue;
		if (l.startsWith('- ')) { if (!list) { out += '<ul>'; list = true; } out += `<li>${code(l.slice(2))}</li>`; continue; }
		if (list) { out += '</ul>'; list = false; }
		out += l.startsWith('## ') ? `<h5>${esc(l.slice(3))}</h5>` : `<p class="mono" style="font-size:12.5px">${code(l)}</p>`;
	}
	return out + (list ? '</ul>' : '');
}
function code(s) { return esc(s).replace(/`([^`]+)`/g, '<code>$1</code>'); }
// O Início do app: o resumo do cofre e um cartão por projeto.
function home() {
	const nAcc = projects.reduce((s, p) => s + p.acc.length, 0), nVar = projects.reduce((s, p) => s + nVars(p), 0);
	const hour = new Date().getHours(), hi = hour >= 5 && hour < 12 ? 'Bom dia' : hour >= 12 && hour < 18 ? 'Boa tarde' : 'Boa noite';
	const noCtx = projects.filter((p) => !p.ctx.length).length;
	const meta = (p) => [p.acc.length && plural(p.acc.length, 'acesso', 'acessos'), nVars(p) && plural(nVars(p), 'variável', 'variáveis'), p.links.length && plural(p.links.length, 'link', 'links')].filter(Boolean).join(' · ') || 'Vazio por enquanto';
	const card = (p) => `<button class="hc" type="button" data-p="${p.id}">${tile(p)}${p.parent ? `<small>${esc(byId[p.parent].name)}</small>` : ''}<b>${esc(p.name)}</b><p>${esc(p.summary)}</p><span class="meta">${meta(p)} · ${esc(p.when)}</span></button>`;
	$('#app-body').innerHTML = `<div class="hgrid"><div class="hc wide"><small>${hi}</small><b>${projects.length} projetos, ${nAcc} acessos e ${nVar} variáveis</b></div><div class="hc"><small>Sem senha</small><span class="meta">Todos com senha</span></div><div class="hc warn"><small>Sem contexto</small><big>${noCtx}</big><small style="color:rgb(250 250 250/.6)">${noCtx === 1 ? 'projeto' : 'projetos'}</small></div><div class="hrev">${ic('shield')}Revisão de senhas<span>Tudo em ordem</span></div>${projects.map(card).join('')}</div>`;
	$('#bar-name').textContent = 'Início';
}
// Numa tela estreita a fileira de abas rola para o lado: traz a aba para dentro dela. Diz se precisou rolar.
function reveal(chip, behavior = 'auto') {
	const row = chip?.closest('.chips');
	if (!row) return false;
	const v = row.getBoundingClientRect(), r = chip.getBoundingClientRect();
	if (r.left >= v.left && r.right <= v.right) return false;
	row.scrollTo({ left: row.scrollLeft + r.left - v.left - (v.width - r.width) / 2, behavior });
	return true;
}
function body() {
	page();
	reveal($('#app-body .chip[aria-pressed="true"]'));
}
function page() {
	if (S.cur === 'home') return home();
	const p = byId[S.cur], words = S.q.trim().toLowerCase().split(/\s+/).filter(Boolean);
	const hit = (...f) => words.every((w) => f.join(' ').toLowerCase().includes(w));
	const acc = p.acc.filter((a) => hit(a.title, a.user, a.addr));
	const envs = p.envs.map((e) => ({ name:e.name, vars:e.vars.filter((v) => hit(v[0], e.name)) })).filter((e) => e.vars.length);
	const links = p.links.filter((l) => hit(l.title, l.url));
	const nVar = nVars(p), total = p.acc.length + nVar + p.links.length;
	const chips = [['all','Tudo',total],['acc','Acessos',p.acc.length],['var','Variáveis',nVar],['link','Links',p.links.length],['ctx','Contexto',p.ctx.length ? '•' : '']];
	let h = `<div class="ph">${tile(p)}<div class="names">${p.parent ? `<small>${esc(byId[p.parent].name)} ›</small>` : ''}<h3>${esc(p.name)}</h3><p>${esc(p.summary)}</p>${p.tags.length ? `<span class="tags">${p.tags.map(esc).join(', ')}</span>` : ''}</div><span class="more" aria-hidden="true">${icf('dots')}</span></div>`;
	const kids = kidsOf(p.id).sort((a, b) => a.name.localeCompare(b.name, 'pt'));
	if (kids.length) h += `<div class="subs">${kids.map((k) => `<button class="subp" type="button" data-p="${k.id}">${ic(k.icon)}${esc(k.name)}</button>`).join('')}</div>`;
	h += `<div class="tools"><div class="chips" role="group" aria-label="Mostrar">${chips.map(([k, l, n]) => `<button class="chip" type="button" data-chip="${k}" aria-pressed="${S.chip === k}">${l}<small>${n}</small></button>`).join('')}</div>`
		+ (S.chip === 'ctx' ? '' : `<label class="find">${ic('search')}<input id="app-q" type="search" placeholder="Buscar no projeto" value="${esc(S.q)}" aria-label="Buscar no projeto"></label>`)
		+ `<span class="add" aria-hidden="true">${ic('plus')}Adicionar</span></div>`;
	if (S.chip === 'ctx') {
		h += `<div class="folder">${ic('folder')}<span class="field mono${p.folder ? '' : ' none'}">${esc(p.folder || 'Pasta do projeto neste Mac')}</span><span class="soft">Escolher…</span><button class="ib" type="button" data-say="No app, abre ${esc(p.folder || 'a pasta')} no Finder" title="Abrir no Finder" aria-label="Abrir no Finder">${ic('folder')}</button><button class="ib" type="button" data-say="No app, abre ${esc(p.folder || 'a pasta')} no Terminal" title="Abrir no Terminal" aria-label="Abrir no Terminal">${ic('terminal')}</button></div>`;
		h += p.ctx.length ? `<pre class="ctxt mono">${esc(p.ctx.join('\n'))}</pre>`
			: `<div class="ctxt"><p>Tudo o que você vai querer saber quando voltar a este projeto: como rodar, como publicar, onde está cada coisa, por que foi feito assim e com quem falar.</p><span class="solid">Começar com um roteiro</span></div>`;
		$('#app-body').innerHTML = h; $('#bar-name').textContent = p.name;
		return;
	}
	const all = S.chip === 'all', show = (k) => all || S.chip === k;
	let any = false;
	if (show('acc') && acc.length) { any = true;
		h += (all ? `<p class="sec">Acessos<small>${acc.length}</small></p>` : '') + `<div class="list">${acc.map((a) => `<div class="it"><span class="tile">${ic(a.kind)}</span><div><b>${esc(a.title)}</b><small>${esc(a.user || a.label)}</small></div>`
			+ (a.user ? `<button class="ib" type="button" data-cu="${esc(a.user)}" title="Copiar usuário" aria-label="Copiar o usuário de ${esc(a.title)}">${ic('person')}</button>` : '')
			+ `<button class="ib" type="button" data-cp="${esc(a.pass)}" title="Copiar senha" aria-label="Copiar a senha de ${esc(a.title)}">${ic('keyline')}</button>`
			+ (a.url ? `<button class="ib" type="button" data-say="No app, abre ${esc(a.addr)} no navegador" title="Abrir" aria-label="Abrir ${esc(a.addr)}">${ic('out')}</button>` : '') + '</div>').join('')}</div>`; }
	if (show('var') && envs.length) { any = true;
		h += (all ? `<p class="sec">Variáveis<small>${nVar}</small></p>` : '') + envs.map((e) => { const k = p.id + e.name, on = S.show[k];
			return `<div class="env"><header><b>${esc(e.name)}</b><small>${e.vars.length}</small><span class="vseg" aria-hidden="true"><i>${ic('list')}</i><i class="on">${ic('doc')}</i></span><span class="ib" aria-hidden="true">${icf('dots')}</span></header>`
				+ `<div class="code mono"><span class="tools2"><button class="ib" type="button" data-eye="${k}" aria-label="${on ? 'Ocultar' : 'Mostrar'} os valores secretos" title="${on ? 'Ocultar' : 'Mostrar'} os valores secretos">${ic(on ? 'eyeoff' : 'eye')}</button><button class="ib" type="button" data-env="${p.id}|${esc(e.name)}" aria-label="Copiar ${esc(e.name)} como .env" title="Copiar">${ic('copy')}</button><span class="ib" aria-hidden="true">${ic('pencil')}</span></span>`
				+ `${e.vars.map((v, i) => `<div><i>${i + 1}</i><span class="k1">${esc(v[0])}</span><span class="eq">=</span>${v[2] && !on ? `<span class="dots">${MASK}</span>` : `<span class="v1">${esc(v[1])}</span>`}</div>`).join('')}</div></div>`; }).join(''); }
	if (show('link') && links.length) { any = true;
		h += (all ? `<p class="sec">Links<small>${links.length}</small></p>` : '') + `<div class="list">${links.map((l) => `<div class="lnk"><span class="field">${esc(l.title)}</span><span class="field mono">${esc(l.url)}</span><button class="ib" type="button" data-cl="${esc(l.url)}" title="Copiar" aria-label="Copiar o link ${esc(l.title)}">${ic('copy')}</button><button class="ib" type="button" data-say="No app, abre ${esc(l.url)} no navegador" title="Abrir" aria-label="Abrir ${esc(l.title)}">${ic('out')}</button><span class="ib" aria-hidden="true">${ic('trash')}</span></div>`).join('')}</div>`; }
	if (!any) h += `<p class="empty">${words.length ? 'Nada com esse nome neste projeto. A busca olha nomes, usuários e endereços, nunca os valores.' : total ? 'Nada deste tipo neste projeto ainda.' : 'Nada por aqui ainda. Os acessos, as variáveis de ambiente e os links do projeto aparecem aqui.'}</p>`;
	$('#app-body').innerHTML = h; $('#bar-name').textContent = p.name;
}
function render(enter) {
	sideList(); body();
	if (!enter || still) return;
	const rows = [...document.querySelectorAll('#side-list .proj, #mob-list .proj'), ...$('#app-body').children];
	rows.forEach((el, i) => { el.style.animationDelay = `${Math.min(i, 12) * 40}ms`; el.classList.add('enter'); el.addEventListener('animationend', () => el.classList.remove('enter'), { once:true }); });
}
const app = $('#app');
app.addEventListener('click', (e) => {
	const t = e.target.closest('button'); if (!t) return;
	if (t.dataset.p) { S.cur = t.dataset.p; S.chip = 'all'; S.q = ''; render(); $('#app-body').scrollTop = 0; return; }
	if (t.dataset.chip) { S.chip = t.dataset.chip; body(); return; }
	if (t.dataset.eye) { S.show[t.dataset.eye] = !S.show[t.dataset.eye]; body(); return; }
	if (t.dataset.cu) return copy(t.dataset.cu, '', false);
	if (t.dataset.cp) return copy(t.dataset.cp, '', true);
	if (t.dataset.cl) return copy(t.dataset.cl, '', false);
	if (t.dataset.say) return say(t.dataset.say, false);
	if (t.dataset.env) { const [pid, name] = t.dataset.env.split('|'); const env = byId[pid].envs.find((x) => x.name === name);
		return copy(env.vars.map((v) => `${v[0]}=${v[1]}`).join('\n') + '\n', '', true); }
});
app.addEventListener('input', (e) => { if (e.target.id !== 'app-q') return; S.q = e.target.value; const pos = e.target.selectionStart; body(); const f = $('#app-q'); f.focus(); f.setSelectionRange(pos, pos); });
const lock = $('#lock'), unlockBtn = $('#unlock');
unlockBtn.innerHTML = ic('finger') + 'Destrancar com Touch ID';
unlockBtn.classList.add('sm');
$('#lock-btn').innerHTML = ic('lock');
const tid = $('#tid'), still = matchMedia('(prefers-reduced-motion: reduce)').matches;
let seq = [], autoT = 0, inView = false, declined = false, byItself = false, mine = false;
const at = (ms, f) => seq.push(setTimeout(f, still ? Math.min(ms, 300) : ms));
const stop = () => { seq.forEach(clearTimeout); seq = []; };
function ask() {
	if (lock.hidden || lock.classList.contains('out') || tid.classList.contains('on')) return;
	stop(); clearTimeout(autoT);
	$('#tid-fp').hidden = false; $('#tid-pwd').hidden = true; $('#tid-p').textContent = 'Toque no Touch ID ou digite sua senha para permitir.';
	tid.className = 'tid on';
	at(1400, () => { tid.classList.add('read'); at(850, opened); });
}
function opened() {
	tid.classList.add('ok');
	at(260, () => {
		tid.className = 'tid';
		lock.classList.add('out');
		at(380, () => {
			lock.hidden = true; lock.classList.remove('out');
			const demo = byItself && !mine && !still; byItself = false;
			// Cada volta da demonstração recomeça do Início.
			if (demo) { S.cur = 'home'; S.chip = 'all'; S.q = ''; S.show = {}; }
			render(true);
			if (demo) tour.start();
		});
	});
}
function relock() {
	stop(); tid.className = 'tid'; lock.classList.remove('out'); lock.hidden = false; declined = false;
	const k = lock.querySelector('.kmark'); k.classList.remove('drop'); void k.offsetWidth; k.classList.add('drop');
	S.show = {}; body(); arm();
}
// O cofre sempre reabre sozinho; a demonstração só vem junto enquanto ninguém usou a janela.
function arm() { clearTimeout(autoT); if (inView && !lock.hidden && !declined && !tid.classList.contains('on')) autoT = setTimeout(() => { byItself = !mine; ask(); }, 3000); }
unlockBtn.addEventListener('click', () => { declined = false; byItself = false; ask(); });
$('#tid-cancel').addEventListener('click', () => { stop(); tid.className = 'tid'; declined = true; byItself = false; unlockBtn.focus({ preventScroll:true }); });
$('#tid-pass').addEventListener('click', () => {
	stop(); byItself = false; tid.classList.remove('read');
	$('#tid-fp').hidden = true; $('#tid-pwd').hidden = false; $('#tid-p').textContent = 'Digite sua senha para permitir.';
	const dots = $('#tid-dots'); dots.textContent = '';
	for (let i = 1; i <= 9; i++) at(160 + i * 95, () => { dots.textContent = '•'.repeat(i); });
	at(1400, opened);
});
$('#lock-btn').addEventListener('click', (e) => { relock(); if (e.isTrusted) unlockBtn.focus({ preventScroll:true }); });
// Na tela quer dizer 55% do que cabe: num celular deitado a janela inteira nunca cabe (72 é a barra do topo).
const seeApp = new IntersectionObserver(([e]) => {
	const seen = e.intersectionRect.height >= .55 * Math.min(e.boundingClientRect.height, innerHeight - 72);
	if (seen === inView) return;
	inView = seen;
	if (seen) arm(); else clearTimeout(autoT);
}, { threshold: Array.from({ length:21 }, (_, i) => i / 20) });
seeApp.observe(app);
render();

/* ---------- A demonstração que se apresenta sozinha ---------- */
// Depois que o cofre abre sozinho, um cursor percorre o app como alguém voltando a um projeto: abre a Loja Aurora,
// lê o contexto, mostra e copia o .env de produção, busca o banco e copia a senha, e tranca de novo. O Touch ID
// volta 3 s depois e tudo recomeça. Só anda com a janela na tela. Quem usa a janela fica com ela: a demonstração para
// e só volta pelo botão.
const tour = (() => {
	const pointer = document.createElement('span');
	pointer.className = 'pointer'; pointer.setAttribute('aria-hidden', 'true');
	pointer.innerHTML = '<svg class="arrow" viewBox="0 0 24 24"><path d="M5.5 3v16.2l4.3-4.1 2.8 6.4 2.7-1.2-2.8-6.3h5.9Z"/></svg><svg class="beam" viewBox="0 0 24 24"><path d="M9 4c1.6 0 3 .6 3 2v12c0 1.4-1.4 2-3 2M15 4c-1.6 0-3 .6-3 2v12c0 1.4 1.4 2 3 2M10 12h4"/></svg>';
	app.append(pointer);
	const btn = $('#tour-btn');
	// live: uma volta em andamento. looping: entre uma volta e outra, com o cofre trancado pela própria demonstração.
	let run = 0, live = false, paused = false, looping = false, typed = false;
	class Stop extends Error {}
	const nap = async (ms, id) => {
		for (let left = ms; left > 0;) {
			if (id !== run) throw new Stop();
			await new Promise((r) => setTimeout(r, 40));
			if (!paused && inView && !document.hidden) left -= 40;
		}
		if (id !== run) throw new Stop();
	};
	const point = (el) => {
		const a = app.getBoundingClientRect(), b = el.getBoundingClientRect();
		return [b.left - a.left + Math.min(b.width * .5, 60), b.top - a.top + b.height * .55];
	};
	async function go(sel, id) {
		const el = app.querySelector(sel);
		if (!el) throw new Stop();
		const box = $('#app-body');
		if (box.contains(el)) {
			const b = box.getBoundingClientRect(), r = el.getBoundingClientRect();
			if (r.top < b.top + 12 || r.bottom > b.bottom - 12) { box.scrollTo({ top: box.scrollTop + r.top - b.top - b.height * .35, behavior: 'smooth' }); await nap(650, id); }
		}
		if (reveal(el, 'smooth')) await nap(450, id);
		const [x, y] = point(el);
		pointer.style.translate = `${x}px ${y}px`;
		await nap(850, id);
		return el;
	}
	async function press(sel, id, after = 500) {
		const el = await go(sel, id);
		pointer.classList.add('down');
		await nap(130, id);
		pointer.classList.remove('down');
		// Só este clique não mexe na área de transferência: quem copia algo no resto da página copia de verdade.
		copy.quiet = true;
		try { el.click(); } finally { copy.quiet = false; }
		await nap(after, id);
	}
	async function write(text, id) {
		pointer.classList.add('text'); typed = true;
		for (let i = 1; i <= text.length; i++) { S.q = text.slice(0, i); body(); await nap(120, id); }
		pointer.classList.remove('text');
		await nap(500, id);
	}
	async function story(id) {
		$('#app-body').scrollTop = 0;
		pointer.style.transition = 'none';
		pointer.style.translate = `${app.clientWidth * .62}px ${app.clientHeight * .8}px`;
		void pointer.offsetWidth; pointer.style.transition = '';
		pointer.classList.add('on');
		await nap(700, id);
		await press('button.hc[data-p="loja"]', id, 900);       // abre a Loja Aurora pelo Início
		await press('[data-chip="ctx"]', id, 400);              // como rodar, deploy, onde está o quê
		await go('pre.ctxt', id); await nap(1800, id);
		await press('[data-chip="var"]', id, 700);              // as variáveis por ambiente
		await press('[data-eye="lojaproduction"]', id, 1500);   // mostra os segredos de produção
		await press('[data-eye="lojaproduction"]', id, 300);    // e esconde de novo
		await press('[data-env="loja|production"]', id, 1800);  // copia o production inteiro como .env
		await press('[data-chip="all"]', id, 400);
		await go('#app-q', id); await write('postgres', id);    // busca o banco
		await press('[data-cp]', id, 2000);                     // copia a senha, que some em 30 s
		S.q = '';
		await press('#lock-btn', id, 200);                      // tranca; o Touch ID volta em 3 s
		pointer.classList.remove('on');
	}
	function draw() {
		const running = (live || looping) && !paused;
		btn.hidden = still;
		btn.innerHTML = running ? ic('pause') + 'Pausar a demonstração' : ic('play') + (live ? 'Continuar a demonstração' : 'Ver a demonstração');
	}
	function start() {
		const id = ++run;
		live = looping = true; paused = false; draw();
		story(id).catch((e) => { if (id === run) looping = false; if (!(e instanceof Stop)) throw e; }).finally(() => { if (id === run) { live = false; typed = false; pointer.classList.remove('on', 'down', 'text'); draw(); } });
	}
	function end(type) {
		if (!live) return;
		run++; live = paused = looping = false;
		pointer.classList.remove('on', 'down', 'text');
		draw();
		if (typed) { typed = false; S.q = ''; tidy(type); }
	}
	// A busca que a demonstração digitava sai junto, mas só depois do gesto que a interrompeu: redesenhar a lista antes
	// trocaria o botão debaixo do dedo, e o clique cairia em outro.
	function tidy(type) {
		const once = new AbortController(), opt = { signal: once.signal };
		const clean = () => {
			if (once.signal.aborted) return;
			once.abort();
			if (!lock.hidden || S.q) return;
			const name = (el) => el.id || el.getAttribute('aria-label') || el.textContent;
			const had = document.activeElement, box = $('#app-body'), key = box.contains(had) ? name(had) : '';
			body();
			if (key) [...box.querySelectorAll('button, input')].find((el) => name(el) === key)?.focus({ preventScroll:true });
		};
		if (type === 'wheel') return clean();
		if (type === 'focusin') setTimeout(clean, 800);
		addEventListener('click', clean, opt);
		addEventListener('pointercancel', clean, opt);
		addEventListener('pointerup', () => setTimeout(clean, 400), opt);
		addEventListener('keyup', () => setTimeout(clean, 0), opt);
	}
	// Quem mexe na janela aberta assume o app ali mesmo.
	for (const type of ['pointerdown', 'wheel', 'keydown']) app.addEventListener(type, (e) => { if (e.isTrusted && lock.hidden) end(type); }, { capture:true, passive:true });
	// E quem clicou, teclou ou entrou nela pelo teclado fica com ela. Rolar a página por cima não conta.
	const take = () => { mine = true; if (live) return end('focusin'); looping = false; draw(); };
	for (const type of ['click', 'keydown']) app.addEventListener(type, (e) => { if (e.isTrusted) take(); }, { capture:true });
	app.addEventListener('focusin', (e) => { if (!app.contains(e.relatedTarget)) take(); });
	btn.addEventListener('click', () => {
		// Entre duas voltas, pausar é não começar a próxima.
		if (looping && !lock.hidden) {
			run++; live = paused = looping = byItself = false; declined = true;
			stop(); clearTimeout(autoT); tid.className = 'tid'; lock.classList.remove('out');
			pointer.classList.remove('on', 'down', 'text');
			draw(); return;
		}
		if (live) { paused = !paused; draw(); if (paused || inView) return; }
		// A demonstração só anda com a janela na tela: o botão fica embaixo dela, então traz a janela de volta.
		const r = app.getBoundingClientRect();
		if (r.top < 0 || r.bottom > innerHeight) app.scrollIntoView({ block: r.height < innerHeight ? 'center' : 'start', behavior: still ? 'auto' : 'smooth' });
		if (live) return;
		mine = false;
		if (!lock.hidden) { byItself = true; declined = false; ask(); return; }
		S.cur = 'home'; S.chip = 'all'; S.q = ''; S.show = {}; render(); start();
	});
	draw();
	return { start };
})();

/* ---------- Meses depois, chega um bug ---------- */
const L = byId.loja;
const questions = [
	{ q:'Onde está o código?', where:'Contexto e links', title:'A pasta no Mac e o repositório',
	  html:`<div class="lst list" style="margin:0"><div class="it"><span class="tile">${ic('folder')}</span><div><b>Pasta do projeto</b><small class="mono">~/Code/loja-aurora</small></div></div><div class="it"><span class="tile">${ic('link')}</span><div><b>Repositório</b><small>github.com/example/loja-aurora</small></div></div></div>`,
	  note:'A pasta fica na aba Contexto e abre no Finder ou no Terminal com um clique.' },
	{ q:'Como roda?', where:'Contexto', title:'Como rodar, no contexto do projeto',
	  html:`<div class="md" style="display:block;padding:0">${md(L.ctx.slice(0, 3))}</div>`, note:'O contexto é um texto em Markdown, na aba Contexto do projeto.' },
	{ q:'Qual .env a produção usou?', where:'Variáveis', title:'O conjunto de production',
	  html:`<div class="code mono">${L.envs[1].vars.map((v, i) => `<div><i>${i + 1}</i><span class="k1">${esc(v[0])}</span><span class="eq">=</span>${v[2] ? `<span class="dots">${MASK}</span>` : `<span class="v1">${esc(v[1])}</span>`}</div>`).join('')}</div>`,
	  note:'Um conjunto por ambiente, para copiar inteiro como .env.' },
	{ q:'Qual era a senha do banco?', where:'Acessos', title:'Postgres de produção',
	  html:`<div class="lst list" style="margin:0"><div class="it"><span class="tile">${ic('db')}</span><div><b>Postgres de produção</b><small>postgres</small></div><span class="dots mono">${MASK}</span></div></div>`,
	  note:'Usuário, senha, endereço e notas. A senha copiada some em 30 segundos.' },
	{ q:'Por que foi feito assim?', where:'Contexto', title:'As decisões tomadas',
	  html:`<div class="md" style="display:block;padding:0">${md(L.ctx.slice(11, 13))}</div>`, note:'Decisões, pegadinhas e com quem falar, escritas enquanto ainda se lembra.' }
];
let qi = 0;
function drawQ() {
	$('#qs').innerHTML = questions.map((x, i) => `<button class="qb" type="button" data-q="${i}" aria-pressed="${i === qi}">${esc(x.q)}${ic('chev')}</button>`).join('');
	const x = questions[qi];
	$('#ans').innerHTML = `<small>Loja Aurora › ${esc(x.where)}</small><h3>${esc(x.title)}</h3>${x.html}<p class="note">${esc(x.note)}</p>`;
}
$('#qs').addEventListener('click', (e) => { const b = e.target.closest('[data-q]'); if (!b) return; qi = +b.dataset.q; drawQ(); });
drawQ();

/* ---------- Projetos dentro de projetos ---------- */
const tree = [
	{ id:'g', name:'Grupo Aurora', icon:'building', t:'#a99bff', d:0, sum:'A empresa e os produtos dela.' },
	{ id:'l', name:'Loja Aurora', icon:'cart', t:'#f5b84a', d:1, parent:'g', sum:'E-commerce em Next.js com Supabase e pagamentos por Pix.' },
	{ id:'c', name:'API de Cobranças', icon:'server', t:'#6fd3a8', d:1, parent:'g', sum:'NestJS que emite boletos e assinaturas; só correções.' },
	{ id:'n', name:'Estúdio Norte', icon:'brush', t:'#ff8fa3', d:0, sum:'Cliente de design: site e app de agendamento.' },
	{ id:'a', name:'App de agendamento', icon:'phone', t:'#7cb7ff', d:1, parent:'n', sum:'App em React Native com API própria.' },
	{ id:'ap', name:'API do app', icon:'server', t:'#6fd3a8', d:2, parent:'a', sum:'Node com Postgres, na mesma VPS do site.' },
	{ id:'k', name:'App do Clube', icon:'phone', t:'#c8c8cc', d:0, sum:'App em React Native, desligado em 2025.', arch:true }
];
const T = Object.fromEntries(tree.map((n) => [n.id, n]));
let tsel = 'l';
const kids = (id) => tree.filter((n) => n.parent === id);
const all = (id) => [id, ...kids(id).flatMap((k) => all(k.id))];
const path = (n) => n.parent ? [...path(T[n.parent]), n.name] : [n.name];
const archived = (n) => n.arch || (n.parent && archived(T[n.parent]));
function drawTree() {
	const live = tree.filter((n) => !archived(n));
	$('#tree').innerHTML = live.map((n) => `<button class="node d${n.d}" type="button" role="listitem" data-n="${n.id}" aria-current="${n.id === tsel}"><span class="tile" style="--t:${n.t}">${ic(n.icon)}</span>${esc(n.name)}${kids(n.id).length ? `<small>${kids(n.id).length} dentro</small>` : ''}</button>`).join('') || '<p class="empty" style="color:inherit">Tudo arquivado.</p>';
	const n = T[tsel];
	const arch = tree.filter((x) => x.arch);
	let d = '';
	if (n && !archived(n)) {
		const inside = all(n.id).length - 1;
		d = `<span class="crumb">${path(n).map(esc).join(' › ')}</span><h3>${esc(n.name)}</h3><p>${esc(n.sum)}</p>
			<div class="row"><button class="btn q" type="button" data-arch="${n.id}">${ic('archive')}Arquivar${inside ? ` com ${inside} ${inside > 1 ? 'subprojetos' : 'subprojeto'}` : ''}</button></div>`;
	} else d = `<span class="crumb">Ajustes › Arquivados</span><h3>Fora do caminho</h3><p>Arquivados não aparecem na lateral, nas buscas nem na barra de menus.</p>`;
	d += `<div class="arch"><h4>Ajustes › Arquivados</h4><ul>${arch.map((x) => `<li><span class="tile" style="--t:${x.t}">${ic(x.icon)}</span>${esc(x.name)}${all(x.id).length > 1 ? ` <small style="color:var(--mute)">+${all(x.id).length - 1}</small>` : ''}<button class="btn q sm" type="button" data-back="${x.id}">Trazer de volta</button></li>`).join('')}</ul></div>`;
	$('#tree-detail').innerHTML = d;
}
$('#tree').addEventListener('click', (e) => { const b = e.target.closest('[data-n]'); if (!b) return; tsel = b.dataset.n; drawTree(); });
$('#tree-detail').addEventListener('click', (e) => {
	const a = e.target.closest('[data-arch]'), b = e.target.closest('[data-back]');
	if (a) { T[a.dataset.arch].arch = true; say(`${T[a.dataset.arch].name} foi para os arquivados`, false); tsel = ''; drawTree(); }
	if (b) { T[b.dataset.back].arch = false; tsel = b.dataset.back; say(`${T[b.dataset.back].name} voltou`, false); drawTree(); }
});
drawTree();

/* ---------- Importar um .env ---------- */
const envSets = {
	development: { NEXT_PUBLIC_SITE_URL:'http://localhost:3000', LOG_LEVEL:'debug' },
	staging: {},
	production: { NEXT_PUBLIC_SITE_URL:'https://aurora.example.com', LOG_LEVEL:'info', DATABASE_URL:'postgres://app:antiga@db.example.com:5432/loja' }
};
let envName = 'production', parsed = [];
const looksSecret = (k) => ['SECRET','TOKEN','PASSWORD','PASSWD','PASS','KEY','PRIVATE','CREDENTIAL','AUTH','DSN','DATABASE_URL'].some((w) => k.toUpperCase().includes(w));
function parseEnv(text) {
	const out = [];
	for (let line of text.split(/\r?\n/)) {
		line = line.trim(); if (!line || line.startsWith('#')) continue;
		line = line.replace(/^export\s+/, '');
		const i = line.indexOf('='); if (i < 1) continue;
		const k = line.slice(0, i).trim(); let v = line.slice(i + 1).trim();
		if (!/^[A-Za-z_][A-Za-z0-9_.-]*$/.test(k)) continue;
		if (/^(['"]).*\1$/.test(v)) v = v.slice(1, -1); else v = v.replace(/\s+#.*$/, '');
		out.push([k, v, looksSecret(k)]);
	}
	return out;
}
function drawSeg() { $('#env-seg').innerHTML = Object.keys(envSets).map((n) => `<button type="button" data-env="${n}" aria-pressed="${n === envName}">${n}</button>`).join(''); }
function drawEnv(done) {
	const set = envSets[envName];
	const rows = done ? parsed : Object.entries(set).map(([k, v]) => [k, v, looksSecret(k)]);
	const status = (k, v) => !done ? '' : !(k in set) ? '<span class="pill">nova</span>' : set[k] === v ? '<span class="pill">igual</span>' : '<span class="pill">atualizada</span>';
	const n = (s) => done ? parsed.filter(([k, v]) => s(k, v)).length : 0;
	const head = done ? `${envName}: ${n((k) => !(k in set))} novas, ${n((k, v) => k in set && set[k] !== v)} atualizadas` : `${envName} hoje, antes de importar`;
	$('#env-out').innerHTML = `<h4>${esc(head)}</h4>` + (rows.length ? rows.map(([k, v, s]) => `<div class="vr"><span class="mono key">${esc(k)}</span><span class="pills">${status(k, v)}${s ? `<span class="pill s">${ic('lock')}segredo</span>` : ''}</span><span class="mono val">${s ? MASK : esc(v)}</span></div>`).join('') : '<p class="cap">Nenhuma variável ainda. Importe o .env ao lado.</p>');
}
$('#env-seg').addEventListener('click', (e) => { const b = e.target.closest('[data-env]'); if (!b) return; envName = b.dataset.env; drawSeg(); drawEnv(false); });
$('#env-go').addEventListener('click', () => {
	parsed = parseEnv($('#env-in').value);
	drawEnv(true);
	const set = envSets[envName]; for (const [k, v] of parsed) set[k] = v;
	say(`${parsed.length} variáveis importadas em ${envName}`, false);
});
$('#env-copy').addEventListener('click', () => { const set = envSets[envName]; copy(Object.entries(set).map(([k, v]) => `${k}=${v}`).join('\n') + '\n', `${envName} copiado como .env`, true); });
drawSeg(); drawEnv(false);

/* ---------- A barra de menus, como o painel do app ---------- */
const items = [];
for (const p of projects) {
	for (const a of p.acc) items.push({ pid:p.id, kind:'acc', name:a.title, detail:a.user || a.label, user:a.user, hay:`${p.name} ${a.title} ${a.user} ${a.addr} ${a.kind === 'db' ? 'database banco' : ''}`, val:a.pass, prod:/produção/i.test(a.title) });
	for (const e of p.envs) for (const v of e.vars) items.push({ pid:p.id, kind:'var', name:v[0], detail:e.name, hay:`${p.name} ${v[0]} ${e.name}`, val:v[1], secret:!!v[2] });
}
const norm = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const subtree = (id) => [id, ...kidsOf(id).flatMap((k) => subtree(k.id))];
let mbIn = '';
const counts = (p) => [[kidsOf(p.id).length, 'folder'], [p.acc.length, 'keyline'], [nVars(p), 'braces']].map(([n, i]) => n ? `<span class="cnt">${ic(i)}${n}</span>` : '').join('');
function drawMb() {
	const input = $('#mb-q'), words = norm(input.value).split(/\s+/).filter(Boolean);
	const match = (h) => words.every((w) => norm(h).includes(w));
	const inside = byId[mbIn], head = $('#mb-head');
	head.hidden = !inside;
	if (inside) head.innerHTML = `<button class="ib" type="button" data-back aria-label="Voltar">${ic('chevl')}</button>${tile(inside)}<b>${esc(inside.name)}</b><span class="ib" aria-hidden="true">${ic('window')}</span>`;
	input.placeholder = inside ? `Buscar em ${inside.name}` : 'Buscar acesso ou variável';
	const byName = (a, b) => a.name.localeCompare(b.name, 'pt');
	const ps = inside ? kidsOf(inside.id).filter((p) => match(p.name)).sort(byName)
		: words.length ? projects.filter((p) => match(p.name + ' ' + p.tags.join(' '))) : projects.filter((p) => !p.parent);
	const scope = inside ? subtree(inside.id) : null;
	const its = items.filter((x) => (inside ? (words.length ? scope.includes(x.pid) : x.pid === inside.id) : words.length) && match(x.hay + (x.prod ? ' production prod' : ''))).slice(0, 6);
	let h = '';
	if (ps.length) h += `<p class="mh">${inside ? 'Subprojetos' : 'Projetos'}</p>` + ps.map((p) => `<button class="mr" type="button" data-mp="${p.id}">${tile(p)}<span class="t"><b>${esc(p.name)}</b>${p.parent && !inside ? `<small>${esc(byId[p.parent].name)}</small>` : ''}</span>${counts(p)}${ic('chev')}</button>`).join('');
	if (its.length) h += `<p class="mh">Acessos e variáveis</p>` + its.map((x) => { const i = items.indexOf(x);
		return `<div class="mr"><span class="t"><b class="${x.kind === 'var' ? 'mono' : ''}">${esc(x.name)}</b><small>${inside && x.pid === inside.id ? esc(x.detail) : `${esc(byId[x.pid].name)} · ${esc(x.detail)}`}</small></span>`
			+ (x.kind === 'acc' ? (x.user ? `<button class="ib" type="button" data-mu="${i}" aria-label="Copiar o usuário" title="Copiar o usuário">${ic('person')}</button>` : '') + `<button class="ib" type="button" data-mi="${i}" aria-label="Copiar a senha" title="Copiar a senha">${ic('keyline')}</button>`
				: `<button class="ib" type="button" data-mi="${i}" aria-label="Copiar o valor" title="Copiar o valor">${ic('copy')}</button>`) + '</div>'; }).join('');
	if (!h) h = '<p class="mh">Nada encontrado. A busca nunca olha o valor de um segredo.</p>';
	$('#mb-res').innerHTML = h;
}
$('#mb-q').addEventListener('input', drawMb);
$('#mb-q').addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.target.value = ''; mbIn = ''; drawMb(); } });
$('#mpanel').addEventListener('click', (e) => {
	const b = e.target.closest('button'); if (!b) return;
	if (b.dataset.mp) { mbIn = b.dataset.mp; $('#mb-q').value = ''; drawMb(); return; }
	if (b.hasAttribute('data-back')) { mbIn = byId[mbIn]?.parent || ''; $('#mb-q').value = ''; drawMb(); return; }
	if (b.dataset.mu) return copy(items[+b.dataset.mu].user, '', false);
	if (b.dataset.mi) { const x = items[+b.dataset.mi]; return copy(x.val, '', x.kind === 'acc' || x.secret); }
});
const typeIn = new IntersectionObserver(([e]) => {
	if (!e.isIntersecting) return; typeIn.disconnect();
	if (still) return;
	const q = $('#mb-q'), text = q.value; q.value = ''; drawMb(); $('#mpanel').classList.add('drop');
	[...text].forEach((c, i) => setTimeout(() => { q.value += c; drawMb(); }, 700 + i * 110));
}, { threshold:0.6 });
typeIn.observe($('.desk'));
$('#mb-btn').addEventListener('click', (e) => { const p = $('#mpanel'), open = p.hidden; p.hidden = !open; e.currentTarget.setAttribute('aria-expanded', open); });
drawMb();

/* ---------- Segurança: o que protege e o que não ---------- */
for (const el of document.querySelectorAll('.ico[data-i]')) el.innerHTML = ic(el.dataset.i);
const cases = [
	{ q:'Alguém copia o arquivo do cofre', ok:true, t:'Não abre.', p:'Seja de um disco de backup, de uma pasta na nuvem ou de outro usuário, o arquivo sem este Mac é inútil: a chave dele está no Secure Enclave.' },
	{ q:'Alguém usa o Mac com o cofre trancado', ok:true, t:'Pede Touch ID ou a senha do Mac.', p:'Quem exige é o Secure Enclave, não só o app. O cofre também tranca quando o Mac dorme ou a tela bloqueia.' },
	{ q:'Você troca de Mac', ok:true, t:'Leva por um backup com senha.', p:'Exporte um backup protegido por uma senha que só você sabe e abra no Mac novo. A partir daí ele abre com o Touch ID de lá.' },
	{ q:'Um programa malicioso com o cofre aberto', ok:false, t:'Isso o Keys não segura.', p:'Com o cofre aberto, o conteúdo está na memória do app. Um tempo de destrancado mais curto diminui essa janela.' },
	{ q:'O Mac some, sem backup exportado', ok:false, t:'O cofre não abre em outro lugar.', p:'É o preço de não ter senha mestra. Exporte um backup de vez em quando e guarde fora do Mac.' }
];
let ci = 0;
function drawCases() {
	$('#cases').innerHTML = cases.map((c, i) => `<button class="qb" type="button" data-c="${i}" aria-pressed="${i === ci}">${esc(c.q)}${ic('chev')}</button>`).join('');
	const c = cases[ci];
	$('#verdict').innerHTML = `<span class="pill${c.ok ? ' s' : ''}">${c.ok ? ic('lock') + 'Protegido' : 'Não protegido'}</span><h3>${esc(c.t)}</h3><p>${esc(c.p)}</p>`;
}
$('#cases').addEventListener('click', (e) => { const b = e.target.closest('[data-c]'); if (!b) return; ci = +b.dataset.c; drawCases(); });
drawCases();

/* ---------- Gerador e revisão de senhas ---------- */
const SETS = { up:'ABCDEFGHJKLMNPQRSTUVWXYZ', low:'abcdefghijkmnopqrstuvwxyz', dig:'23456789', sym:'!#%&()*+,-./:;<=>?@[]^_{|}~' };
const NAMES = { up:'Maiúsculas', low:'Minúsculas', dig:'Números', sym:'Símbolos' };
const on = { up:true, low:true, dig:true, sym:true };
const rnd = (n) => { const a = new Uint32Array(1); const lim = 2 ** 32 - (2 ** 32 % n); do crypto.getRandomValues(a); while (a[0] >= lim); return a[0] % n; };
const pick = (s) => s[rnd(s.length)];
function generate(len) {
	let sets = Object.keys(SETS).filter((k) => on[k]).map((k) => SETS[k]); if (!sets.length) sets = [SETS.low];
	const allc = sets.join(''), c = sets.map(pick);
	while (c.length < Math.max(len, sets.length)) c.push(pick(allc));
	for (let i = c.length - 1; i > 0; i--) { const j = rnd(i + 1); [c[i], c[j]] = [c[j], c[i]]; }
	return c.join('');
}
const pwEl = $('#pw'), lenEl = $('#pw-len');
const newPw = () => { pwEl.textContent = generate(+lenEl.value); };
$('#pw-opts').innerHTML = Object.keys(SETS).map((k) => `<label class="opt"><input type="checkbox" id="pw-${k}" data-k="${k}" checked>${NAMES[k]}</label>`).join('');
$('#pw-opts').addEventListener('change', (e) => { on[e.target.dataset.k] = e.target.checked; newPw(); });
lenEl.addEventListener('input', () => { $('#pw-len-out').textContent = lenEl.value; newPw(); });
$('#pw-new').addEventListener('click', newPw);
$('#pw-copy').innerHTML = ic('copy');
// Esta senha é de verdade e fica na área de transferência: nada de prometer os 30 segundos.
$('#pw-copy').addEventListener('click', () => copy(pwEl.textContent, 'Senha copiada', false));
newPw();
const review = [
	{ name:'Painel da hospedagem', why:'Fraca: 8 caracteres, só letras' },
	{ name:'E-mail do suporte', why:'Repetida em 3 acessos' },
	{ name:'VPS de staging', why:'Sem troca há mais de 2 anos' },
	{ name:'Postgres antigo', why:'Apareceu em vazamentos de senhas' }
];
function drawRev() {
	$('#rev').innerHTML = review.map((r, i) => `<div class="rr"><div><b>${esc(r.name)}</b><small>${esc(r.done ? 'Trocada agora por uma de ' + r.done + ' caracteres' : r.why)}</small></div>${r.done ? `<span class="done">${ic('check')}Feito</span>` : `<button class="btn q sm" type="button" data-r="${i}">Trocar</button>`}</div>`).join('');
}
$('#rev').addEventListener('click', (e) => { const b = e.target.closest('[data-r]'); if (!b) return; review[+b.dataset.r].done = +lenEl.value; newPw(); drawRev(); say('Senha nova gerada e guardada no acesso', false); });
drawRev();

/* ---------- Código aberto e dúvidas ---------- */
$('#cmd-copy').addEventListener('click', () => copy($('#cmd').textContent.split('\n').filter((l) => !l.startsWith('#')).join('\n'), 'Comandos copiados', false));
const faq = [
	['Quanto custa?', 'Nada. O Keys é código aberto, sob a licença MIT: dá para usar, ler o código, mudar e distribuir.'],
	['Preciso criar uma conta?', 'Não. Não existe conta nem servidor. O cofre fica no seu Mac e abre com Touch ID ou com a senha do Mac.'],
	['Funciona no Windows, no Linux ou no iPhone?', 'Hoje, só no Mac, com macOS 26 ou mais novo, num Mac com Secure Enclave: Apple silicon, ou Intel com chip T2.'],
	['Como instalo?', 'Ainda não há um instalador pronto. O app é montado a partir do código, com os comandos da faixa acima.'],
	['O Keys manda alguma coisa pela internet?', 'Duas coisas, e cada uma pode ser desligada nos Ajustes. A checagem de senhas vazadas envia os 5 primeiros caracteres do hash da senha, nunca a senha. E o ícone de cada site é pedido ao próprio site, nunca a um serviço de ícones, sem o resto do endereço, o usuário ou a senha.'],
	['E se eu perder o Mac?', 'Sem um backup exportado, o cofre não abre em outro lugar. Exporte um de vez em quando, com uma senha longa, e guarde fora do Mac.'],
	['E se eu esquecer a senha do backup?', 'Ela não fica guardada em lugar nenhum, então aquele backup não abre mais. O cofre no Mac continua abrindo com Touch ID: exporte um backup novo.']
];
$('#faq').innerHTML = faq.map(([q, a]) => `<details><summary>${esc(q)}${ic('chev')}</summary><p>${esc(a)}</p></details>`).join('');
}
