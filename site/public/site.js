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
	refresh:'<path d="M20 11a8 8 0 0 0-14.3-4.9M4 13a8 8 0 0 0 14.3 4.9"/><path d="M5.5 2.5v3.8h3.8M18.5 21.5v-3.8h-3.8"/>',
	circle:'<circle cx="12" cy="12" r="8.5"/>',
	used:'<circle cx="12" cy="12" r="8.5"/><path d="m8.3 12.3 2.6 2.6 4.9-5.4"/>',
	ring:'<circle cx="12" cy="12" r="8.2" stroke-width="4.6"/>',
	alert:'<path d="M12 4 21 20H3Z"/><path d="M12 10v4.5M12 17.3h.01"/>',
	cross:'<path d="m6.5 6.5 11 11M17.5 6.5l-11 11"/>',
	sign:'<path d="M3 17c3-1 5.5-9 7.5-9s-1.5 8 .5 8 2.5-4 4-4 .5 3 2 3 2-1 3.5-1M3 20.5h18"/>'
};
const ic = (n) => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${P[n]}</svg>`;
const F = {
	house:'<path d="M3.5 10.8 12 3.6l8.5 7.2V20a1 1 0 0 1-1 1h-4.8v-6.2H9.3V21H4.5a1 1 0 0 1-1-1Z"/>',
	dots:'<circle cx="6" cy="12" r="1.7"/><circle cx="12" cy="12" r="1.7"/><circle cx="18" cy="12" r="1.7"/>'
};
const icf = (n) => `<svg class="f" viewBox="0 0 24 24" aria-hidden="true">${F[n]}</svg>`;
const MASK = '••••••••';
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;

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

// Most demos redraw themselves on a click, which takes the clicked button away and the keyboard's place with it.
// This gives the place back: to the button's new copy or, if it is gone, to the first control near where it was.
addEventListener('click', (e) => {
	const b = e.target.closest?.('button'); if (!b || !e.isTrusted) return;
	const key = [...b.attributes].filter((a) => a.name.startsWith('data-')).map((a) => `[${a.name}="${CSS.escape(a.value)}"]`).join('');
	const near = []; for (let el = b.parentElement; el; el = el.parentElement) if (el.id) near.push(el);
	addEventListener('click', () => {
		if (b.isConnected || document.activeElement !== document.body) return;
		const seen = (el) => el.checkVisibility();
		for (const sel of [key && 'button' + key, 'button, input']) for (const box of sel ? near : []) {
			const el = [...box.querySelectorAll(sel)].find(seen);
			if (el) return el.focus({ preventScroll:true });
		}
	}, { once:true });
}, true);

/* ---------- Um .env, lido e escrito como no app (DotEnv.swift) ---------- */
// A set: its variables, each with the comments and blank lines above it, and the lines below the last one.
// Every value is hidden, whatever its name. Only a name that a comment gives a value to is judged by how it looks.
function looksSecret(k) { return ['SECRET','TOKEN','PASSWORD','PASSWD','PASS','KEY','PRIVATE','CREDENTIAL','AUTH','DSN','DATABASE_URL'].some((w) => k.toUpperCase().includes(w)); }
function readEnv(text) {
	const vars = []; let above = [];
	for (const raw of text.split(/\r?\n/)) {
		const line = raw.trim();
		if (!line || line.startsWith('#')) { above.push(line); continue; }
		const m = line.match(/^(?:export\s+)?([A-Za-z_][A-Za-z0-9_.-]*)\s*=(.*)$/); if (!m) continue;
		const quoted = m[2].trim().match(/^(['"`])(.*?)\1\s*;?\s*(#.*)?$/), at = m[2].search(/\s#/);
		const v = quoted ? quoted[2] : (at < 0 ? m[2] : m[2].slice(0, at)).trim(), c = quoted ? quoted[3] || '' : at < 0 ? '' : m[2].slice(at + 1);
		vars.push({ k:m[1], v, c:c.replace(/^#+/, '').trim(), above }); above = [];
	}
	while (above.length && !above[above.length - 1]) above.pop();
	return { vars, below:above };
}
const quote = (v) => /^[\w\-./:@,+=%]*$/.test(v) ? v : v.includes("'") ? `"${v.replace(/[\\"]/g, '\\$&')}"` : `'${v}'`;
const varLine = (x) => `${x.k}=${quote(x.v)}`;
function envText(set, bare) {
	const lines = bare ? set.vars.map(varLine) : [...set.vars.flatMap((x) => [...x.above, varLine(x) + (x.c ? ` # ${x.c}` : '')]), ...set.below];
	return lines.length ? lines.join('\n') + '\n' : '';
}
// The comments right above a variable are its own; a blank line keeps the title of a part apart.
const ownNotes = (x) => x.above.slice(x.above.lastIndexOf('') + 1);
// The value of a secret in a comment, as in "# OLD_TOKEN=…" or of a variable of the set: what comes before it, and it.
function splitNote(text, set) {
	for (const m of text.matchAll(/([A-Za-z_][A-Za-z0-9_.-]*)\s*=\s*/g)) { const end = m.index + m[0].length; if (end < text.length && (looksSecret(m[1]) || (set.whole || set).vars.some((x) => x.k === m[1]))) return [text.slice(0, end), text.slice(end)]; }
	return [text, ''];
}
// A set as the app shows it. Each line copies its value or all of it; a mask knows what it hides, for a selection to take.
function envHTML(set, on, mark = {}) {
	let n = 0;
	const hide = (v, cls) => on ? `<span class="${cls}">${esc(v)}</span>` : `<span class="dots" data-v="${esc(v)}">${MASK}</span>`;
	const note = (text) => { const [a, b] = splitNote(text, set); return `<span class="nt">${esc(a)}</span>${b ? hide(b, 'nt') : ''}`; };
	const but = (label, name, text, secret) => `<button type="button" ${secret ? 'data-cp' : 'data-cl'}="${esc(text)}" aria-label="${esc(name)}" title="${esc(name)}">${ic('copy')}${label}</button>`;
	const row = (html, buts, cls = '') => `<div class="cl${cls}"><i>${++n}</i>${html}${buts ? `<span class="lc">${buts}</span>` : ''}</div>`;
	const noteRow = (text) => row(text ? note(text) : '', text ? but('Linha', 'Copiar a linha do comentário', text, !!splitNote(text, set)[1]) : '');
	return set.vars.map((x) => x.above.map(noteRow).join('')
		+ row(`<span class="k1">${esc(x.k)}</span><span class="eq">=</span>${x.v ? hide(quote(x.v), 'v1') : ''}${x.c ? note(` # ${x.c}`) : ''}${mark[x.k] ? `<em>${mark[x.k]}</em>` : ''}`,
			(x.v ? but('Valor', `Copiar o valor de ${x.k}`, x.v, true) : '') + but('Linha', `Copiar a linha de ${x.k}`, varLine(x), x.v))).join('') + set.below.map(noteRow).join('');
}
// A part of it selected and copied: whole values instead of the masks, and no line numbers. A double click takes a whole name or value.
const inCode = (node) => (node.nodeType === 1 ? node : node.parentElement)?.closest('.code');
addEventListener('copy', (e) => {
	const sel = getSelection(); if (!sel.rangeCount || sel.isCollapsed) return;
	const range = sel.getRangeAt(0), top = range.commonAncestorContainer;
	if (!inCode(top)) return;
	const one = (top.nodeType === 1 ? top : top.parentElement).closest('.dots[data-v]'), part = range.cloneContents();
	for (const el of part.querySelectorAll('i, em, .lc, .tools2')) el.remove();
	const masks = part.querySelectorAll('.dots[data-v]'); for (const el of masks) el.textContent = el.dataset.v;
	const rows = [...part.querySelectorAll('.cl')], text = one ? one.dataset.v : rows.length ? rows.map((r) => r.textContent.trim()).join('\n') : part.textContent;
	if (!text) return;
	e.preventDefault(); e.clipboardData.setData('text/plain', text);
	const secret = !!one || masks.length > 0; say(secret ? 'Copiado. No app, some em 30 s.' : 'Copiado', secret, 'clip');
});
addEventListener('dblclick', (e) => { const word = e.target.closest?.('.code .k1, .code .v1, .code .dots'); if (word) getSelection().selectAllChildren(word); });

/* ---------- O cofre de exemplo ---------- */
const env = (name, text) => ({ name, ...readEnv(text) });
const projects = [
	{ id:'grupo', name:'Grupo Aurora', icon:'building', t:'#B8A4F8', summary:'A empresa e os produtos dela.', tags:['empresa'], folder:'', when:'ontem',
	  ctx:['## Contatos','- Financeiro: Bia','- Infra: Rafa','','## Decisões','- Cada produto tem o próprio banco; o login é compartilhado.'],
	  acc:[{ kind:'mail', title:'Google Workspace', user:'admin@example.com', addr:'admin.google.com', pass:'sample-password-4', url:true, when:'ontem' }],
	  envs:[], links:[{ title:'Drive da empresa', url:'https://drive.example.com' }] },
	{ id:'loja', parent:'grupo', name:'Loja Aurora', icon:'cart', t:'#F2C66D', summary:'E-commerce em Next.js com Supabase e pagamentos por Pix.', tags:['next.js','supabase','vercel'], folder:'~/Code/loja-aurora', when:'agora',
	  ctx:['## Como rodar','npm install','npm run dev  # http://localhost:3000','','## Deploy','Push na main publica na Vercel. As migrations rodam com `supabase db push`.','','## Onde está o quê','- Pagamentos: app/api/checkout','- E-mails transacionais: emails/','','## Decisões','- O carrinho fica no banco, não no navegador, para recuperar carrinhos abandonados.','','## Contatos','- Design: Ana (Figma da loja)'],
	  acc:[{ kind:'globe', img:'/gmail.png', title:'Gmail', user:'loja@example.com', addr:'mail.google.com', pass:'sample-password-1', url:true, when:'agora', codes:['exemplo-4k7p-a','exemplo-9m2x-b','exemplo-3t8w-c','exemplo-6h5r-d'].map((c, i) => ({ c, used:!i })) }, { kind:'db', title:'Postgres de produção', user:'postgres', addr:'db.example.supabase.co', pass:'sample-password-2', folder:'Infraestrutura', when:'agora' }],
	  folders:['Infraestrutura','Marketing'],
	  keys:[{ kind:'SSH', icon:'terminal', name:'Deploy na Vercel', alg:'Ed25519', at:'pub', fp:'exmpK3vT', pub:'ssh-ed25519 AAAA-chave-publica-de-exemplo deploy@loja-aurora' }, { kind:'SSH', icon:'terminal', name:'Servidor de produção', alg:'ECDSA P-256', at:'chip', fp:'exmpR8wE', pub:'ecdsa-sha2-nistp256 AAAA-chave-publica-de-exemplo ana@macbook' }, { kind:'age', icon:'lock', name:'Backups do banco', alg:'X25519', at:'pub', fp:'exmp5qzn', pub:'age1-chave-publica-de-exemplo' }],
	  envs:[env('development', `# Supabase local: npx supabase start
NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321
SUPABASE_SERVICE_ROLE_KEY=sample-service-role-key

# Pagamentos
# PIX_WEBHOOK_SECRET=sample-old-secret
PIX_WEBHOOK_SECRET=sample-webhook-secret # sandbox`), env('production', `NEXT_PUBLIC_SUPABASE_URL=https://example.supabase.co
SUPABASE_SERVICE_ROLE_KEY=sample-production-key
PIX_WEBHOOK_SECRET=sample-production-secret`), env('E-mails', `# Trocar junto com o domínio
MAIL_FROM=loja@example.com
MAIL_API_TOKEN=sample-mail-token`)],
	  links:[{ title:'Repositório', url:'https://github.com/example/loja-aurora' },{ title:'Produção', url:'https://aurora.example.com' },{ title:'Supabase', url:'https://supabase.com/dashboard/project/example' }] },
	{ id:'cobrancas', parent:'grupo', name:'API de Cobranças', icon:'card', t:'#86DBBC', summary:'NestJS que emite boletos e assinaturas; só correções.', tags:['nestjs','postgres','docker'], folder:'~/Code/api-cobrancas', when:'há 3 dias',
	  ctx:['## Como rodar','docker compose up -d','npm run start:dev','','## Armadilhas','- O webhook do gateway reenvia eventos: toda escrita precisa ser idempotente.'],
	  acc:[{ kind:'server', title:'VPS de staging', user:'deploy', addr:'203.0.113.10', pass:'sample-password-3', when:'há 3 dias' }, { kind:'keyline', title:'Gateway (sandbox)', user:'', label:'Chave de API', addr:'sandbox.example.com', pass:'sample-api-key', url:true, when:'há 3 dias' }],
	  envs:[env('development', `DATABASE_URL=postgres://postgres:postgres@localhost:5432/cobrancas
GATEWAY_API_KEY=sample-sandbox-key`), env('staging', 'GATEWAY_API_KEY=sample-staging-key')],
	  links:[{ title:'Repositório', url:'https://github.com/example/api-cobrancas' }] },
	{ id:'site', name:'Site institucional', icon:'globe', t:'#8CC4F7', pic:'#30B0C7', summary:'Astro, publicado no GitHub Pages.', tags:['astro'], folder:'', when:'mês passado', ctx:[], acc:[], envs:[], links:[] }
];
const byId = Object.fromEntries(projects.map((p) => [p.id, p]));
const AT = { pub:['eye','Só pública'], chip:['chip','Secure Enclave'] };
const allKeys = projects.flatMap((p) => (p.keys || []).map((k) => ({ ...k, project:p.name })));
const accOf = (ref) => { const [pid, i] = ref.split('|'); return byId[pid]?.acc[+i]; };
const S = { cur:'home', chip:'all', q:'', show:{}, fold:{ Marketing:true }, open:'' };
const kidsOf = (id) => projects.filter((x) => x.parent === id);
const nVars = (p) => p.envs.reduce((s, e) => s + e.vars.length, 0);
// A site's own icon, see-through, sits on white with a margin, as the app draws it (IconTile).
const tile = (p) => p.img ? `<span class="tile img"><img src="${p.img}" alt="" width="128" height="128"></span>` : p.pic ? `<span class="tile pic" style="--t:${p.pic}">${ic('ring')}</span>` : `<span class="tile"${p.t ? ` style="--t:${p.t}"` : ''}>${ic(p.icon || p.kind)}</span>`;
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
for (const el of document.querySelectorAll('[data-ic]')) el.innerHTML = ic(el.dataset.ic);
function sideList() {
	const home = `<button class="proj" type="button" data-p="home" aria-current="${S.cur === 'home'}"><span class="tile home">${icf('house')}</span><span><b>Início</b></span></button>`
		+ `<button class="proj" type="button" data-p="keys" aria-current="${S.cur === 'keys'}"><span class="tile home">${ic('keyline')}</span><span><b>Chaves</b></span><span class="n">${allKeys.length}</span></button>`;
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
	// The two changed most recently come large; the others small, and the card for a new one closes the row.
	const big = (p) => `<button class="hc big" type="button" data-p="${p.id}">${tile(p)}${p.parent ? `<small>${esc(byId[p.parent].name)}</small>` : ''}<b>${esc(p.name)}</b><p>${esc(p.summary)}</p><span class="meta">${meta(p)}<br>${esc(p.when)}</span></button>`;
	const small = (p) => `<button class="hc sm" type="button" data-p="${p.id}"><span class="nm">${tile(p)}<b>${esc(p.name)}</b></span><span class="meta">${meta(p).split(' · ')[0]} · ${esc(p.when)}</span></button>`;
	const [a, b, ...rest] = ['loja', 'grupo', 'cobrancas', 'site'].map((id) => byId[id]);
	$('#app-body').innerHTML = `<div class="hgrid"><div class="hc wide"><small>${hi}</small><b>${projects.length} projetos, ${nAcc} acessos e ${nVar} variáveis</b><span class="bkp">${ic('alert')}Nenhum backup exportado ainda. <button type="button" data-say="No app, salva uma cópia do cofre protegida por senha">Exportar backup…</button></span></div><div class="hc"><small>Sem senha</small><span class="meta">Todos com senha</span></div><div class="hc warn"><small>Sem contexto</small><big>${noCtx}</big><small style="color:rgb(250 250 250/.6)">${noCtx === 1 ? 'projeto' : 'projetos'}</small></div><div class="hrev">${ic('shield')}Revisão de senhas<span>Tudo em ordem</span></div>${big(a)}${big(b)}${rest.map(small).join('')}<div class="hc sm new" aria-hidden="true">${ic('plus')}Novo projeto</div></div>`;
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
const keyRow = (k, from) => `<div class="it"><span class="tile">${ic(k.icon)}</span><div><b>${esc(k.name)}</b><small>${from ? esc(k.project) + ' · ' : ''}${k.kind} · ${k.alg}</small></div><span class="stt">${ic(AT[k.at][0])}${AT[k.at][1]}</span><span class="fpr mono">${k.fp}</span><button class="ib" type="button" data-cl="${esc(k.pub)}" title="Copiar a chave pública" aria-label="Copiar a chave pública de ${esc(k.name)}">${ic('copy')}</button></div>`;
function keysPage() {
	$('#app-body').innerHTML = `<div class="ph"><div class="names"><h3>Chaves</h3><p>Chaves SSH, de age e PGP e certificados de todos os projetos.</p></div></div><div class="list" style="margin-top:18px">${allKeys.map((k) => keyRow(k, true)).join('')}</div>`;
	$('#bar-name').textContent = 'Chaves';
}
/* An access opened to read, as in the app: each line copies, the icon can be asked for again, and the
   recovery codes are kept hidden, copied one at a time and marked as used. */
function panelHTML(a, ref, closes) {
	const line = (label, attr, value) => `<button class="ln" type="button" ${attr} title="Clique para copiar"><span>${label}</span><b>${value}</b></button>`;
	const left = a.codes?.filter((c) => !c.used).length;
	return (closes ? `<button class="ib x" type="button" data-close aria-label="Fechar o acesso" title="Fechar">${ic('cross')}</button>` : '')
		+ `<div class="pic1">${tile(a)}${a.img ? `<button class="rf" type="button" data-rf aria-label="Atualizar o ícone do site" title="Atualizar o ícone do site"><span>${ic('refresh')}</span></button>` : ''}</div><h3>${esc(a.title)}</h3><p class="ed">Editado ${esc(a.when)}</p><div class="lines">`
		+ (a.user ? line('Usuário', `data-cu="${esc(a.user)}"`, esc(a.user)) : '')
		+ line('Senha', `data-cp="${esc(a.pass)}" aria-label="Copiar a senha"`, `<span class="dots">${MASK}</span><span class="sh mono">${esc(a.pass)}</span>`)
		+ line('Site', `data-cl="${esc(a.addr)}"`, esc(a.addr)) + '</div>'
		+ (a.codes ? `<h4>Códigos de recuperação<small>${left} de ${a.codes.length} disponíveis</small><button class="ib" type="button" data-codes="${ref}" aria-label="${a.shown ? 'Ocultar' : 'Mostrar'} os códigos" title="${a.shown ? 'Ocultar' : 'Mostrar'} os códigos">${ic(a.shown ? 'eyeoff' : 'eye')}</button></h4><div class="cods">${a.codes.map((c, i) => `<div class="cod${c.used ? ' used' : ''}"><span class="mono">${a.shown ? esc(c.c) : `<span class="dots">${MASK}</span>`}</span>${c.used ? '' : `<button class="ib" type="button" data-cp="${esc(c.c)}" aria-label="Copiar o código ${i + 1}" title="Copiar o código">${ic('copy')}</button>`}<button class="ib" type="button" data-used="${ref}|${i}" aria-pressed="${c.used}" aria-label="Código ${i + 1} já usado" title="${c.used ? 'Marcar como não usado' : 'Marcar como usado'}">${ic(c.used ? 'used' : 'circle')}</button></div>`).join('')}</div>` : '')
		+ `<div class="pfoot" aria-hidden="true"><span class="soft">Mais</span><span class="soft">Editar</span></div>`;
}
// What a click inside an open access does, for the window and for the section about accesses.
function panelClick(t, redraw) {
	const d = t.dataset;
	const again = () => { const label = t.getAttribute('aria-label'), kind = d.codes ? '[data-codes]' : `[data-used="${d.used}"]`, box = t.closest('.pan'); redraw(); box.querySelector(kind)?.focus({ preventScroll:true }); return label; };
	if (d.cu) copy(d.cu, '', false);
	else if (d.cp) copy(d.cp, '', true);
	else if (d.cl) copy(d.cl, '', false);
	else if (d.codes) { const a = accOf(d.codes); a.shown = !a.shown; again(); }
	else if (d.used) { const [p, i, n] = d.used.split('|'), c = accOf(`${p}|${i}`).codes[+n]; c.used = !c.used; again(); }
	else if ('rf' in d) { if (t.classList.contains('spin')) return true; t.classList.add('spin'); setTimeout(() => { t.classList.remove('spin'); say('O ícone já é o mais recente', false); }, still ? 0 : 900); }
	else return false;
	return true;
}
const pan = $('#app-panel');
function drawPanel(enter) {
	const a = S.open && accOf(S.open);
	pan.hidden = !a;
	pan.classList.toggle('in', !!enter);
	pan.innerHTML = a ? panelHTML(a, S.open, true) : '';
	for (const b of document.querySelectorAll('#app-body .itb')) b.setAttribute('aria-expanded', b.dataset.acc === S.open);
}
function closePanel() { const was = S.open; S.open = ''; drawPanel(); return was; }
function page() {
	if (S.cur === 'home') return home();
	if (S.cur === 'keys') return keysPage();
	const p = byId[S.cur], words = S.q.trim().toLowerCase().split(/\s+/).filter(Boolean);
	const hit = (...f) => words.every((w) => f.join(' ').toLowerCase().includes(w));
	const acc = p.acc.filter((a) => hit(a.title, a.user, a.addr));
	// A search shows only the variables it finds, by name or comment, with the comments that are theirs.
	const envs = !words.length ? p.envs : p.envs.map((e) => ({ name:e.name, whole:e, below:[], vars:e.vars.filter((x) => hit(x.k, e.name, ...[...ownNotes(x), x.c].map((c) => splitNote(c, e)[0]))).map((x) => ({ ...x, above:ownNotes(x) })) })).filter((e) => e.vars.length);
	const links = p.links.filter((l) => hit(l.title, l.url));
	const own = p.keys || [], keys = own.filter((k) => hit(k.name, k.kind, k.alg));
	const nVar = nVars(p), total = p.acc.length + nVar + own.length + p.links.length;
	const chips = [['all','Tudo',total],['acc','Acessos',p.acc.length],['var','Variáveis',nVar],['key','Chaves',own.length],['link','Links',p.links.length],['ctx','Contexto',p.ctx.length ? '•' : '']];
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
	const row = (a) => `<div class="it"><button class="itb" type="button" data-acc="${p.id}|${p.acc.indexOf(a)}" aria-expanded="${S.open === `${p.id}|${p.acc.indexOf(a)}`}">${tile(a)}<span><b>${esc(a.title)}</b><small>${esc(a.user || a.label)}</small></span></button>`
		+ (a.user ? `<button class="ib" type="button" data-cu="${esc(a.user)}" title="Copiar usuário" aria-label="Copiar o usuário de ${esc(a.title)}">${ic('person')}</button>` : '')
		+ `<button class="ib" type="button" data-cp="${esc(a.pass)}" title="Copiar senha" aria-label="Copiar a senha de ${esc(a.title)}">${ic('keyline')}</button>`
		+ (a.url ? `<button class="ib" type="button" data-say="No app, abre ${esc(a.addr)} no navegador" title="Abrir" aria-label="Abrir ${esc(a.addr)}">${ic('out')}</button>` : '') + '</div>';
	// Loose accesses first, then the folders; a search opens them and leaves out the ones without a match.
	const folders = (p.folders || []).map((name) => ({ name, acc:acc.filter((a) => a.folder === name) })).filter((f) => f.acc.length || !words.length);
	if (show('acc') && (acc.length || (folders.length && !words.length))) { any = true;
		const loose = acc.filter((a) => !a.folder);
		h += (all ? `<p class="sec">Acessos<small>${acc.length}</small></p>` : '') + (loose.length ? `<div class="list">${loose.map(row).join('')}</div>` : '')
			+ folders.map((f) => { const open = words.length > 0 || !S.fold[f.name];
				return `<div class="fold"><button type="button" data-fold="${esc(f.name)}" aria-expanded="${open}" aria-label="Pasta ${esc(f.name)}, ${plural(f.acc.length, 'acesso', 'acessos')}">${ic('chev').replace('class="i"', 'class="i cv"')}${ic('folder')}${esc(f.name)}<small>${f.acc.length}</small></button><span class="ib" aria-hidden="true">${ic('plus')}</span><span class="ib" aria-hidden="true">${icf('dots')}</span></div>`
					+ (!open ? '' : f.acc.length ? `<div class="list">${f.acc.map(row).join('')}</div>` : '<p class="fnone">Pasta vazia. Arraste um acesso para cá ou crie um aqui.</p>'); }).join(''); }
	if (show('var') && envs.length) { any = true;
		h += (all ? `<p class="sec">Variáveis<small>${nVar}</small></p>` : '') + envs.map((e) => { const k = p.id + e.name, on = S.show[k];
			return `<div class="env"><header><b>${esc(e.name)}</b><small>${e.vars.length}</small><span class="vseg" aria-hidden="true"><i>${ic('list')}</i><i class="on">${ic('doc')}</i></span><span class="ib" aria-hidden="true">${icf('dots')}</span></header>`
				+ `<div class="code mono"><span class="tools2"><button class="ib" type="button" data-eye="${k}" aria-label="${on ? 'Ocultar' : 'Mostrar'} os valores secretos" title="${on ? 'Ocultar' : 'Mostrar'} os valores secretos">${ic(on ? 'eyeoff' : 'eye')}</button><button class="ib" type="button" data-env="${p.id}|${esc(e.name)}" aria-label="Copiar ${esc(e.name)} como .env" title="Copiar">${ic('copy')}</button><span class="ib" aria-hidden="true">${ic('pencil')}</span></span>`
				+ `${envHTML(e, on)}</div></div>`; }).join(''); }
	if (show('key') && keys.length) { any = true;
		h += (all ? `<p class="sec">Chaves<small>${keys.length}</small></p>` : '') + `<div class="list">${keys.map((k) => keyRow(k)).join('')}</div>`; }
	if (show('link') && links.length) { any = true;
		h += (all ? `<p class="sec">Links<small>${links.length}</small></p>` : '') + `<div class="list">${links.map((l) => `<div class="lnk"><span class="field">${esc(l.title)}</span><span class="field mono">${esc(l.url)}</span><button class="ib" type="button" data-cl="${esc(l.url)}" title="Copiar" aria-label="Copiar o link ${esc(l.title)}">${ic('copy')}</button><button class="ib" type="button" data-say="No app, abre ${esc(l.url)} no navegador" title="Abrir" aria-label="Abrir ${esc(l.title)}">${ic('out')}</button><span class="ib" aria-hidden="true">${ic('trash')}</span></div>`).join('')}</div>`; }
	if (!any) h += `<p class="empty">${words.length ? 'Nada encontrado. A busca olha nomes, usuários, endereços e comentários, nunca os valores secretos.' : total ? 'Nada deste tipo neste projeto ainda.' : 'Nada por aqui ainda. Os acessos, as variáveis de ambiente, as chaves e os links do projeto aparecem aqui.'}</p>`;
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
	if (t.dataset.p) { S.cur = t.dataset.p; S.chip = 'all'; S.q = ''; S.open = ''; drawPanel(); render(); $('#app-body').scrollTop = 0; return; }
	if (t.dataset.acc) { S.open = S.open === t.dataset.acc ? '' : t.dataset.acc; drawPanel(true); if (S.open && e.isTrusted && !e.detail) pan.querySelector('[data-close]').focus({ preventScroll:true }); return; }
	if ('close' in t.dataset) { const was = closePanel(); $(`#app-body [data-acc="${was}"]`)?.focus({ preventScroll:true }); return; }
	if (t.dataset.fold) { S.fold[t.dataset.fold] = !S.fold[t.dataset.fold]; body(); $(`#app-body [data-fold="${t.dataset.fold}"]`)?.focus({ preventScroll:true }); return; }
	if (pan.contains(t)) { panelClick(t, () => { drawPanel(); drawAccs(); }); return; }
	if (t.dataset.chip) { S.chip = t.dataset.chip; if (S.open) closePanel(); body(); return; }
	if (t.dataset.eye) { S.show[t.dataset.eye] = !S.show[t.dataset.eye]; body(); return; }
	if (t.dataset.cu) return copy(t.dataset.cu, '', false);
	if (t.dataset.cp) return copy(t.dataset.cp, '', true);
	if (t.dataset.cl) return copy(t.dataset.cl, '', false);
	if (t.dataset.say) return say(t.dataset.say, false);
	if (t.dataset.env) { const [pid, name] = t.dataset.env.split('|'); const env = byId[pid].envs.find((x) => x.name === name);
		return copy(envText(env), '', true); }
});
app.addEventListener('input', (e) => { if (e.target.id !== 'app-q') return; S.q = e.target.value; const pos = e.target.selectionStart; body(); const f = $('#app-q'); f.focus(); f.setSelectionRange(pos, pos); });
app.addEventListener('keydown', (e) => { if (e.key !== 'Escape' || !S.open) return; const was = closePanel(); $(`#app-body [data-acc="${was}"]`)?.focus({ preventScroll:true }); });
const lock = $('#lock'), unlockBtn = $('#unlock');
$('#lock-btn').innerHTML = ic('lock');
const tid = $('#tid');
let seq = [], autoT = 0, inView = false, declined = false, byItself = false, mine = false;
const at = (ms, f) => seq.push(setTimeout(f, still ? Math.min(ms, 300) : ms));
const stop = () => { seq.forEach(clearTimeout); seq = []; };
const quiet = () => { tid.className = 'tid'; lock.classList.remove('read', 'out'); };
// As in the app, the sensor is already waiting: a finger is enough, with no button and no window from the system.
function ask() {
	if (lock.hidden || lock.classList.contains('out') || lock.classList.contains('read') || tid.classList.contains('on')) return;
	stop(); clearTimeout(autoT);
	lock.classList.add('read');
	at(900, opened);
}
function opened() {
	tid.classList.add('ok');
	at(tid.classList.contains('on') ? 260 : 0, () => {
		tid.className = 'tid';
		lock.classList.add('out');
		at(380, () => {
			// Whoever opened it from the keyboard goes on inside the window.
			if (lock.contains(document.activeElement) || tid.contains(document.activeElement)) $('#lock-btn').focus({ preventScroll:true });
			lock.hidden = true; quiet();
			const demo = byItself && !mine && !still; byItself = false;
			// Cada volta da demonstração recomeça do Início.
			if (demo) { S.cur = 'home'; S.chip = 'all'; S.q = ''; S.show = {}; S.open = ''; drawPanel(); }
			render(true);
			if (demo) tour.start();
		});
	});
}
function relock() {
	stop(); quiet(); lock.hidden = false; declined = false;
	const k = lock.querySelector('.lk'); k.classList.remove('drop'); void k.offsetWidth; k.classList.add('drop');
	S.show = {}; S.open = ''; drawPanel(); body(); arm();
}
// O cofre sempre reabre sozinho; a demonstração só vem junto enquanto ninguém usou a janela.
function arm() { clearTimeout(autoT); if (inView && !lock.hidden && !declined && !tid.classList.contains('on')) autoT = setTimeout(() => { byItself = !mine; ask(); }, 3000); }
unlockBtn.addEventListener('click', () => { declined = false; byItself = false; ask(); });
$('#tid-cancel').addEventListener('click', () => { stop(); quiet(); declined = true; byItself = false; $('#tid-pass').focus({ preventScroll:true }); });
$('#tid-pass').addEventListener('click', () => {
	stop(); clearTimeout(autoT); quiet(); byItself = false; tid.className = 'tid on';
	$('#tid-cancel').focus({ preventScroll:true });
	const dots = $('#tid-dots'); dots.textContent = '';
	for (let i = 1; i <= 9; i++) at(500 + i * 95, () => { dots.textContent = '•'.repeat(i); });
	at(1800, opened);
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
// lê o contexto, mostra o .env de produção e copia só um valor, busca o banco e copia a senha, e tranca de novo. O dedo no
// Touch ID vem 3 s depois e tudo recomeça. Só anda com a janela na tela. Quem usa a janela fica com ela: a demonstração para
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
	// The buttons of a line show with the pointer on it, and this pointer is only drawn.
	async function pressInLine(sel, id, after) {
		app.querySelector(sel)?.closest('.cl').classList.add('at');
		await press(sel, id, after);
		app.querySelector('.cl.at')?.classList.remove('at');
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
		await press('[data-chip="var"]', id, 700);              // os conjuntos de variáveis
		await press('[data-eye="lojaproduction"]', id, 1500);   // mostra os segredos de produção
		await press('[data-eye="lojaproduction"]', id, 300);    // e esconde de novo
		await pressInLine('[aria-label="Copiar o valor de SUPABASE_SERVICE_ROLE_KEY"][data-cp="sample-production-key"]', id, 1800); // copia só um valor
		await press('[data-chip="all"]', id, 400);
		await go('#app-q', id); await write('postgres', id);    // busca o banco
		await press('#app-body [data-cp]', id, 2000);                     // copia a senha, que some em 30 s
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
			stop(); clearTimeout(autoT); quiet();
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
		S.cur = 'home'; S.chip = 'all'; S.q = ''; S.show = {}; S.open = ''; drawPanel(); render(); start();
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
	  html:`<div class="code mono">${envHTML(L.envs[1], false)}</div>`,
	  note:'Um conjunto por ambiente ou serviço, com título e comentários. Copie tudo, uma linha ou só um trecho.' },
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
	{ id:'g', name:'Grupo Aurora', icon:'building', t:'#B8A4F8', d:0, sum:'A empresa e os produtos dela.' },
	{ id:'l', name:'Loja Aurora', icon:'cart', t:'#F2C66D', d:1, parent:'g', sum:'E-commerce em Next.js com Supabase e pagamentos por Pix.' },
	{ id:'c', name:'API de Cobranças', icon:'card', t:'#86DBBC', d:1, parent:'g', sum:'NestJS que emite boletos e assinaturas; só correções.' },
	{ id:'n', name:'Estúdio Norte', icon:'brush', t:'#F49A86', d:0, sum:'Cliente de design: site e app de agendamento.' },
	{ id:'a', name:'App de agendamento', icon:'phone', t:'#8CC4F7', d:1, parent:'n', sum:'App em React Native com API própria.' },
	{ id:'ap', name:'API do app', icon:'server', t:'#C2DE80', d:2, parent:'a', sum:'Node com Postgres, na mesma VPS do site.' },
	{ id:'k', name:'App do Clube', icon:'phone', t:'#F0A2C8', d:0, sum:'App em React Native, desligado em 2025.', arch:true }
];
const T = Object.fromEntries(tree.map((n) => [n.id, n]));
let tsel = 'l';
const kids = (id) => tree.filter((n) => n.parent === id);
const all = (id) => [id, ...kids(id).flatMap((k) => all(k.id))];
const path = (n) => n.parent ? [...path(T[n.parent]), n.name] : [n.name];
const archived = (n) => n.arch || (n.parent && archived(T[n.parent]));
function drawTree() {
	const live = tree.filter((n) => !archived(n));
	$('#tree').innerHTML = live.map((n) => `<button class="node d${n.d}" type="button" data-n="${n.id}" aria-current="${n.id === tsel}"><span class="tile" style="--t:${n.t}">${ic(n.icon)}</span>${esc(n.name)}${kids(n.id).length ? `<small>${kids(n.id).length} dentro</small>` : ''}</button>`).join('') || '<p class="empty" style="color:inherit">Tudo arquivado.</p>';
	const n = T[tsel];
	const arch = tree.filter((x) => x.arch);
	let d = '';
	if (n && !archived(n)) {
		const inside = all(n.id).length - 1;
		d = `<span class="crumb">${path(n).map(esc).join(' › ')}</span><h3>${esc(n.name)}</h3><p>${esc(n.sum)}</p>
			<div class="row"><button class="btn q" type="button" data-arch="${n.id}">${ic('archive')}Arquivar${inside ? ` com ${inside} ${inside > 1 ? 'subprojetos' : 'subprojeto'}` : ''}</button></div>`;
	} else d = `<span class="crumb">Ajustes › Arquivados</span><h3>Fora do caminho</h3><p>Arquivados não aparecem na lateral, nas buscas nem na barra de menus.</p>`;
	d += `<div class="arch"><h4>Ajustes › Arquivados</h4><ul>${arch.map((x) => `<li><span class="tile" style="--t:${x.t}">${ic(x.icon)}</span>${esc(x.name)}${all(x.id).length > 1 ? ` <small style="color:var(--mute)">+${all(x.id).length - 1}</small>` : ''}<button class="btn q sm" type="button" data-back="${x.id}" aria-label="Desarquivar ${esc(x.name)}">Desarquivar</button></li>`).join('')}</ul></div>`;
	$('#tree-detail').innerHTML = d;
}
$('#tree').addEventListener('click', (e) => { const b = e.target.closest('[data-n]'); if (!b) return; tsel = b.dataset.n; drawTree(); });
$('#tree-detail').addEventListener('click', (e) => {
	const a = e.target.closest('[data-arch]'), b = e.target.closest('[data-back]');
	if (a) { T[a.dataset.arch].arch = true; say(`${T[a.dataset.arch].name} foi para os arquivados`, false); tsel = ''; drawTree(); }
	if (b) { T[b.dataset.back].arch = false; tsel = b.dataset.back; say(`${T[b.dataset.back].name} voltou`, false); drawTree(); }
});
drawTree();

/* ---------- Um acesso aberto ---------- */
const accRefs = ['loja|0', 'grupo|0', 'loja|1', 'cobrancas|1'];
let accCur = accRefs[0];
function drawAccs() {
	$('#accs').innerHTML = accRefs.map((ref) => { const a = accOf(ref), p = byId[ref.split('|')[0]];
		return `<button class="node" type="button" data-ref="${ref}" aria-current="${ref === accCur}">${tile(a)}<span><b>${esc(a.title)}</b><small>${esc([p.name, a.folder].filter(Boolean).join(' · '))}</small></span></button>`; }).join('');
	$('#acc-panel').innerHTML = panelHTML(accOf(accCur), accCur);
}
$('#accs').addEventListener('click', (e) => { const b = e.target.closest('[data-ref]'); if (!b) return; accCur = b.dataset.ref; drawAccs(); $(`#accs [data-ref="${accCur}"]`).focus({ preventScroll:true }); });
$('#acc-panel').addEventListener('click', (e) => { const t = e.target.closest('button'); if (t) panelClick(t, () => { drawAccs(); drawPanel(); }); });
drawAccs();

/* ---------- O agente SSH ---------- */
// The question is worded as the agent words it: what for, which key, and which program asked.
const fpHTML = lock.querySelector('.fp').innerHTML;
const ssh = [
	{ q:'Entrar num servidor', cmd:'ssh deploy@loja.example.com', ask:'entrar em loja.example.com como deploy com a chave Servidor de produção, a pedido de ssh (Terminal)',
	  yes:'deploy@loja:~$ ', no:'deploy@loja.example.com: Permission denied (publickey).', t:'Entrou, e a chave não saiu do chip.', p:'Quem assinou foi o Secure Enclave. O ssh recebeu só a assinatura.' },
	{ q:'Enviar código para o GitHub', cmd:'git push', ask:'entrar em github.com como git com a chave GitHub pessoal, a pedido de ssh (Terminal)',
	  yes:'To github.com:example/loja-aurora.git\n   4f1c2aa..9be07d1  main -> main', no:'git@github.com: Permission denied (publickey).', t:'Enviado.', p:'Se fizer isso o dia todo, a chave pode lembrar a aprovação por 1, 5 ou 15 minutos, só para o mesmo programa e o mesmo host.' },
	{ q:'Assinar um commit', cmd:'git commit -S -m "fix: frete"', ask:'assinar para git com a chave GitHub pessoal, a pedido de ssh-keygen (Terminal)',
	  yes:'[main 9be07d1] fix: frete', no:'fatal: failed to write commit object', t:'Commit assinado.', p:'Isso pede três passos antes: liberar a chave para commits, ligar o SSH_AUTH_SOCK nos Ajustes e rodar no Git os comandos que o Keys mostra.' },
	{ q:'Um programa que você não chamou', cmd:'', ask:'entrar em loja.example.com como deploy com a chave Servidor de produção, a pedido de ssh (Atualizador)',
	  yes:'', no:'', t:'Assinado, porque você deixou.', p:'O Keys mostra quem pediu e para onde, e a decisão é sua. Se você não chamou nada, recuse.', odd:true }
];
let ki = 0, kst = 'ask', kT = 0;
function drawKeys() {
	const x = ssh[ki], out = kst === 'yes' ? x.yes : kst === 'no' ? x.no : '';
	$('#ks').innerHTML = ssh.map((k, i) => `<button class="qb" type="button" data-k="${i}" aria-pressed="${i === ki}">${esc(k.q)}${ic('chev')}</button>`).join('');
	$('#kterm').innerHTML = (x.odd ? '<span class="c"># você não digitou nada, mas chegou um pedido</span>' : `<span class="c">~/Code/loja-aurora $</span> ${esc(x.cmd)}`) + (out ? `\n<span class="${kst === 'no' ? 'no' : 'yes'}">${esc(out)}</span>` : '');
	$('#kask').innerHTML = kst === 'ask'
		? `<div class="sysq"><span class="app-ic" aria-hidden="true"><svg class="k"><use href="#key"/></svg></span><b>“Keys” está tentando ${esc(x.ask)}.</b><p>Toque no Touch ID ou digite sua senha para permitir.</p><button class="fp" type="button" data-kv="yes" aria-label="Encostar o dedo no Touch ID" title="Encostar o dedo">${fpHTML}</button><span class="tbtns"><button type="button" data-kv="no">Recusar</button></span></div>`
		: `<div class="kout"><span class="pill${kst === 'yes' ? ' s' : ''}">${kst === 'yes' ? ic('check') + 'Assinado' : ic('cross') + 'Recusado'}</span><h3>${esc(kst === 'yes' ? x.t : 'Você recusou, e nada foi assinado.')}</h3><p>${esc(kst === 'yes' ? x.p : x.odd ? 'O pedido fica no registro do agente, com o programa, a chave e a decisão.' : 'O programa recebe uma recusa, e o pedido fica no registro do agente.')}</p><button class="btn q sm" type="button" data-kv="ask">${ic('refresh')}De novo</button></div>`;
}
$('#ks').addEventListener('click', (e) => { const b = e.target.closest('[data-k]'); if (!b) return; clearTimeout(kT); ki = +b.dataset.k; kst = 'ask'; drawKeys(); $(`#ks [data-k="${ki}"]`).focus({ preventScroll:true }); });
$('#kask').addEventListener('click', (e) => {
	const b = e.target.closest('[data-kv]'); if (!b) return;
	clearTimeout(kT);
	const next = () => { kst = b.dataset.kv; drawKeys(); $('#kask [data-kv]').focus({ preventScroll:true }); };
	if (b.dataset.kv !== 'yes' || still) return next();
	b.closest('.sysq').classList.add('read');
	kT = setTimeout(next, 900);
});
drawKeys();

/* ---------- Importar um .env ---------- */
const envSets = [
	env('production', `NEXT_PUBLIC_SITE_URL=https://aurora.example.com
LOG_LEVEL=info
# Leitura e escrita, só para o app
DATABASE_URL=postgres://app:antiga@db.example.com:5432/loja`),
	env('E-mails', `# Trocar junto com o domínio
MAIL_FROM=loja@example.com`)
];
let envAt = 0, envOn = false, envNew = false, envMark = {}, envHead = '';
// As the app imports (EnvironmentSet.merge): the file's values and comments win; where it has no comment, the one there stays.
function mergeEnv(set, file) {
	const mark = {}; let added = 0, updated = 0;
	for (const x of file.vars) {
		const old = set.vars.findLast((o) => o.k === x.k);
		if (!old) { set.vars.push(x); mark[x.k] = 'nova'; added++; continue; }
		if (old.v !== x.v) { old.v = x.v; mark[x.k] ||= 'atualizada'; updated++; }
		if (x.above.some(Boolean)) {
			// The title of a part and the variable's own comments, each by itself.
			const own = ownNotes(x), partOf = (v) => v.above.slice(0, v.above.length - ownNotes(v).length);
			const mine = partOf(old).filter((l) => !l || !own.includes(l)), keeps = !partOf(x).some(Boolean) && mine.some(Boolean);
			old.above = [...(keeps ? mine : partOf(x)), ...(own.length ? own : ownNotes(old).filter((l) => !x.above.includes(l)))];
		}
		if (x.c) old.c = x.c;
	}
	set.below.push(...file.below.filter((l) => l && !set.below.includes(l)));
	return { mark, added, updated };
}
function drawSeg() {
	$('#env-seg').innerHTML = envSets.map((e, i) => `<button type="button" data-set="${i}" aria-pressed="${i === envAt}">${esc(e.name)}</button>`).join('')
		+ (envNew ? '<input id="env-name" type="text" maxlength="40" placeholder="Título do conjunto" aria-label="Título do conjunto" autocomplete="off">' : `<button type="button" data-newset aria-label="Novo conjunto" title="Novo conjunto">${ic('plus')}</button>`);
}
function drawEnv() {
	const set = envSets[envAt], n = set.vars.length;
	$('#env-out').innerHTML = `<header><h4>${esc(set.name)}<small>${n}</small></h4><p aria-live="polite">${esc(envHead)}</p>`
		+ `<button class="ib" type="button" data-eye aria-label="${envOn ? 'Ocultar' : 'Mostrar'} os valores secretos" title="${envOn ? 'Ocultar' : 'Mostrar'} os valores secretos">${ic(envOn ? 'eyeoff' : 'eye')}</button></header>`
		+ (n || set.below.length ? `<div class="code mono">${envHTML(set, envOn, envMark)}</div><div class="row"><button class="btn sm" type="button" data-all>Copiar como .env</button><button class="btn q sm" type="button" data-bare>Sem comentários</button></div>`
			: '<p class="none">Conjunto vazio. Importe o .env ao lado.</p>');
}
const pickSet = (i) => { envAt = i; envNew = false; envMark = {}; envHead = ''; drawSeg(); drawEnv(); };
function nameSet(name) {
	if (!envNew) return;
	name = name.trim(); if (!name) return pickSet(envAt);
	const same = envSets.findIndex((e) => e.name === name);
	pickSet(same >= 0 ? same : envSets.push(env(name, '')) - 1);
}
$('#env-seg').addEventListener('click', (e) => {
	const b = e.target.closest('button'); if (!b) return;
	if ('newset' in b.dataset) { envNew = true; drawSeg(); $('#env-name').focus({ preventScroll:true }); } else pickSet(+b.dataset.set);
});
$('#env-seg').addEventListener('keydown', (e) => {
	if (e.target.id !== 'env-name' || (e.key !== 'Enter' && e.key !== 'Escape')) return;
	nameSet(e.key === 'Enter' ? e.target.value : ''); $(`#env-seg [data-set="${envAt}"]`).focus({ preventScroll:true });
});
$('#env-seg').addEventListener('focusout', (e) => { if (e.target.id === 'env-name' && e.relatedTarget?.dataset.set === undefined) nameSet(e.target.value); });
$('#env-go').addEventListener('click', () => {
	const file = readEnv($('#env-in').value), { mark, added, updated } = mergeEnv(envSets[envAt], file);
	envMark = mark; envHead = file.vars.length ? `${plural(added, 'nova', 'novas')}, ${plural(updated, 'atualizada', 'atualizadas')}` : 'Nenhuma variável encontrada';
	drawEnv();
});
$('#env-out').addEventListener('click', (e) => {
	const b = e.target.closest('button'); if (!b) return;
	const d = b.dataset, set = envSets[envAt];
	if ('eye' in d) { envOn = !envOn; drawEnv(); }
	else if (d.cp) copy(d.cp, '', true);
	else if (d.cl) copy(d.cl, '', false);
	else if ('all' in d || 'bare' in d) copy(envText(set, 'bare' in d), '', true);
});
drawSeg(); drawEnv();

/* ---------- A barra de menus, como o painel do app ---------- */
const items = [];
for (const p of projects) {
	for (const a of p.acc) items.push({ pid:p.id, kind:'acc', name:a.title, detail:[a.folder, a.user || a.label].filter(Boolean).join(' · '), user:a.user, hay:`${p.name} ${a.folder || ''} ${a.title} ${a.user} ${a.addr} ${a.kind === 'db' ? 'database banco' : ''}`, val:a.pass, prod:/produção/i.test(a.title) });
	for (const e of p.envs) for (const x of e.vars) items.push({ pid:p.id, kind:'var', name:x.k, detail:e.name, hay:`${p.name} ${x.k} ${e.name}`, val:x.v });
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
		: words.length ? projects.filter((p) => match(p.name + ' ' + p.tags.join(' '))).slice(0, 4) : projects.filter((p) => !p.parent);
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
	if (b.dataset.mi) return copy(items[+b.dataset.mi].val, '', true);
});
const typeIn = new IntersectionObserver(([e]) => {
	if (!e.isIntersecting) return; typeIn.disconnect();
	if (still) return;
	const q = $('#mb-q'), text = q.value; q.value = ''; drawMb(); $('#mpanel').classList.add('drop');
	const typing = [...text].map((c, i) => setTimeout(() => { q.value += c; drawMb(); }, 700 + i * 110));
	// Whoever uses the panel meanwhile has it: the typing stops there.
	for (const type of ['pointerdown', 'keydown']) $('#mpanel').addEventListener(type, () => typing.forEach(clearTimeout), { once:true, capture:true });
}, { threshold:0.6 });
typeIn.observe($('.desk'));
$('#mb-btn').addEventListener('click', (e) => { const p = $('#mpanel'), open = p.hidden; p.hidden = !open; e.currentTarget.setAttribute('aria-expanded', open); });
$('#mb-lock').innerHTML = ic('lock');
$('#mb-lock').addEventListener('click', () => say('No app, tranca o cofre', false, 'lock'));
drawMb();

/* ---------- Segurança: o que protege e o que não ---------- */
for (const el of document.querySelectorAll('.ico[data-i]')) el.innerHTML = ic(el.dataset.i);
const cases = [
	{ q:'Alguém copia o arquivo do cofre', ok:true, t:'Não abre.', p:'Seja de um disco de backup, de uma pasta na nuvem ou de outro usuário, o arquivo sem este Mac é inútil: a chave dele está no Secure Enclave.' },
	{ q:'Alguém usa o Mac com o cofre trancado', ok:true, t:'Pede Touch ID ou a senha do Mac.', p:'Quem exige é o Secure Enclave, não só o app. Quem tem o seu Mac e sabe a senha dele também abre. Por padrão, o cofre também tranca quando o Mac dorme ou a tela bloqueia.' },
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
// The app's order: breached, reused, weak, old. Its button opens the access on its fields, where the
// generator offers a password and nothing changes until it is chosen; here the row opens in place.
const review = [
	{ kind:'vazada', name:'Painel da hospedagem', why:'Site institucional · Apareceu em 3.861 vazamentos', hot:true },
	{ kind:'repetida', name:'E-mail do suporte', why:'Grupo Aurora · Igual a Painel do frete' },
	{ kind:'repetida', name:'Painel do frete', why:'Loja Aurora · Igual a E-mail do suporte' },
	{ kind:'fraca', name:'Painel do estoque', why:'Loja Aurora · Senha fraca' },
	{ kind:'antiga', name:'VPS de staging', why:'API de Cobranças · Sem troca há mais de 2 anos' }
];
let rOpen = -1, rNew = '';
function drawRev() {
	// Changing one of two equal passwords settles the other as well.
	const settled = (r) => r.kind === 'repetida' && review.some((x) => x.kind === 'repetida' && x.done);
	const left = review.filter((r) => !r.done && !settled(r)), kinds = [...new Set(left.map((r) => r.kind))];
	const count = (k) => left.filter((r) => r.kind === k).length;
	$('#rchips').innerHTML = left.length ? kinds.map((k) => `<span class="pill${k === 'vazada' ? ' hot' : ''}">${plural(count(k), k, k + 's')}</span>`).join('') : `<span class="pill">${ic('check')}Tudo em ordem</span>`;
	$('#rev').innerHTML = review.map((r, i) => settled(r) && !r.done ? '' : `<div class="rr${i === rOpen ? ' open' : ''}"><div><b>${esc(r.name)}</b><small${r.hot && !r.done ? ' class="hot"' : ''}>${esc(r.done ? r.why.split(' · ')[0] + ' · Senha nova, de ' + r.done + ' caracteres' : r.why)}</small></div>`
		+ (r.done ? `<span class="done">${ic('check')}Trocada</span>` : i === rOpen ? '' : `<button class="btn q sm" type="button" data-r="${i}" aria-label="Trocar a senha de ${esc(r.name)}">Trocar senha</button>`)
		+ (i === rOpen ? `<span class="nw"><span class="mono">${esc(rNew)}</span><button class="btn q sm" type="button" data-other>Outra</button><button class="btn sm" type="button" data-use>Usar esta senha</button></span>` : '') + '</div>').join('');
}
$('#rev').addEventListener('click', (e) => {
	const b = e.target.closest('button'); if (!b) return;
	let next = '[data-use]';
	if (b.dataset.r) { rOpen = +b.dataset.r; rNew = generate(+lenEl.value); }
	else if ('other' in b.dataset) { rNew = generate(+lenEl.value); next = '[data-other]'; }
	else { review[rOpen].done = rNew.length; rOpen = -1; next = '[data-r]'; say('Trocada neste exemplo', false); }
	drawRev();
	$('#rev').querySelector(next)?.focus({ preventScroll:true });
});
drawRev();

/* ---------- Código aberto e dúvidas ---------- */
$('#cmd-copy').addEventListener('click', () => copy($('#cmd').textContent.split('\n').filter((l) => !l.startsWith('#')).join('\n'), 'Comandos copiados', false));
const faq = [
	['Quanto custa?', 'Nada. O Keys é código aberto, sob a licença MIT: dá para usar, ler o código, mudar e distribuir.'],
	['Preciso criar uma conta?', 'Não. Hoje não existe conta nem servidor. O cofre fica no seu Mac e abre com Touch ID ou com a senha do Mac.'],
	['Funciona no Windows, no Linux ou no iPhone?', 'Hoje, só no Mac, com macOS 26 ou mais novo, num Mac com Secure Enclave: Apple silicon, ou Intel com chip T2.'],
	['Vai ter sincronização, versão web ou app para iPhone?', 'A conta para sincronizar os aparelhos e o app para iPhone estão em construção. O cofre na web está planejado para depois. Nada disso pode ser usado ainda.'],
	['Como instalo?', 'Ainda não há um instalador pronto. O app é montado a partir do código, com os comandos da seção acima. Precisa do Xcode 26 ou mais novo.'],
	['O Keys manda alguma coisa pela internet?', 'Duas coisas, e cada uma pode ser desligada nos Ajustes. A checagem de senhas vazadas envia os 5 primeiros caracteres do hash da senha, nunca a senha. E o ícone de cada site é perguntado ao próprio site, nunca a um serviço de ícones, sem o resto do endereço, o usuário ou a senha. Se o site guarda o ícone em outro servidor, o arquivo vem de lá.'],
	['E se eu perder o Mac?', 'Sem um backup exportado, o cofre não abre em outro lugar. Exporte um de vez em quando, com uma senha longa, e guarde fora do Mac.'],
	['E se eu esquecer a senha do backup?', 'Ela não fica guardada em lugar nenhum, então aquele backup não abre mais. O cofre no Mac continua abrindo com Touch ID: exporte um backup novo.'],
	['As chaves SSH vão no backup?', 'Vão, protegidas pela senha do backup. A exceção são as criadas no Secure Enclave, que só funcionam no Mac em que nasceram. Por isso vale cadastrar uma chave de reserva nos mesmos servidores.']
];
$('#faq').innerHTML = faq.map(([q, a]) => `<details><summary>${esc(q)}${ic('chev')}</summary><p>${esc(a)}</p></details>`).join('');
}
