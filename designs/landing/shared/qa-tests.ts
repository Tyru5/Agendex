import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const dir = process.argv[2]!;
const out = process.argv[3]!;

const common = `
const $=(s,r=document)=>r.querySelector(s), $$=(s,r=document)=>[...r.querySelectorAll(s)];
const R=[]; const ok=(name,cond,extra='')=>R.push((cond?'PASS ':'FAIL ')+name+(extra!==''?' ['+extra+']':''));
const run=(name,fn)=>{try{fn()}catch(e){R.push('ERROR '+name+': '+e.message)}};
run('tabs',()=>$$('[role="tablist"]').forEach((tl,k)=>{const tabs=$$('[role="tab"]',tl);const panel=document.getElementById(tabs[0].getAttribute('aria-controls'));const before=panel.textContent;tabs[1].click();ok('tablist'+k+' click swaps',before!==panel.textContent&&tabs[1].getAttribute('aria-selected')==='true');tabs[1].dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true}));ok('tablist'+k+' arrow',(tabs[2]||tabs[0]).getAttribute('aria-selected')==='true');}));
run('billing',()=>{$('[data-billing="yearly"]').click();ok('yearly',$('[data-price]').textContent.includes('69')&&$('[data-period]').textContent.includes('year'),$('[data-price]').textContent+$('[data-period]').textContent);$('[data-billing="monthly"]').click();ok('monthly',$('[data-price]').textContent.includes('7'));});
run('structure',()=>{ok('one h1',$$('h1').length===1,$$('h1').length);ok('anchors',['features','pricing','faq'].every(id=>document.getElementById(id)));ok('faq details',$$('#faq details').length>=7,$$('#faq details').length);ok('landmarks',!!($('header')&&$('main')&&$('footer')&&$('nav')));ok('skip link',!!$('a[href="#main"]'));const ids=$$('[id]').map(e=>e.id);ok('unique ids',ids.length===new Set(ids).size);ok('img alts',$$('img:not([alt])').length===0);});
run('theme',()=>{const t0=document.documentElement.dataset.theme;$('[aria-label*="theme" i]').click();ok('theme toggle',!!document.documentElement.dataset.theme&&document.documentElement.dataset.theme!==t0);});
run('specific',()=>SPECIFIC());
console.log('TEST', R.join(' | '));
`;

const specific: Record<string, string> = {
  '01': `const rows=$$('[data-rows] .row'); rows[2].click(); ok('row preview',$('[data-preview] .t').textContent.includes('Pricing toggle')); $('.folder[data-agent="codex-cli"]').click(); ok('folder filter',$$('[data-rows] .row:not([hidden])').length===4&&$('[data-count]').textContent.startsWith('4'),$('[data-count]').textContent);`,
  '02': ``,
  '03': `$('#s3').click(); ok('checkbox meter',$('[data-progress]').textContent.startsWith('3'),$('[data-progress]').textContent);`,
  '04': `const p=$$('.peek'); p[2].click(); ok('card front',$('[data-f="title"]').textContent.includes('Pricing'),$('[data-f="title"]').textContent);`,
  '05': `const q=$('#q'); const fire=()=>q.dispatchEvent(new Event('input',{bubbles:true}));
    q.value='"token bucket"'; fire(); ok('phrase',/^[1-9]/.test($('[data-count]').textContent),$('[data-count]').textContent);
    q.value='zzzz'; fire(); ok('no results',$('[data-count]').textContent.includes('No'));
    q.value=''; fire(); const n0=$$('#results .result').length; const chip=$('[data-chips] .chip'); chip.click(); const n1=$$('#results .result').length; ok('chip filter',n1>0&&n1<n0,n0+'->'+n1); chip.click();
    q.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true})); ok('arrow nav',q.getAttribute('aria-activedescendant')==='r-1',q.getAttribute('aria-activedescendant'));
    q.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true})); ok('enter preview',!!$('#pv-title')&&$('#pv-title').textContent.length>0,$('#pv-title')&&$('#pv-title').textContent);`,
};

for (const f of readdirSync(dir).filter((n) => /^0\d-.*\.html$/.test(n))) {
  const n = f.slice(0, 2);
  const html = readFileSync(join(dir, f), 'utf8');
  const script = `<script>(()=>{function SPECIFIC(){${specific[n] ?? ''}}\n${common}})()</script>`;
  writeFileSync(join(out, `t${n}.html`), html.replace(/<\/body>(?![\s\S]*<\/body>)/, () => `${script}</body>`));
  console.log(`t${n}.html`);
}
