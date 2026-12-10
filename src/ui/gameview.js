import { renderGameText } from '../util/text.js';
// local: the player holds the game files but the server cannot serve them (browser mode with a picked folder)
const shell = (base, local) => `<!doctype html><html><head><meta charset="utf-8"><base href="${base}">
<style>html,body{margin:0}body{padding:6px 8px;overflow-wrap:anywhere;box-sizing:border-box;min-height:100vh}img,video{max-width:100%}img{cursor:zoom-in}a img,a{cursor:pointer}</style>
<style id="qs-theme"></style><style id="qs-user"></style></head><body><div id="qs-root"></div><script>(()=>{
const LOCAL=${local ? 'true' : 'false'},P=(m)=>parent.postMessage(m,'*'),root=document.getElementById('qs-root');let headNodes=[],videoFix=false;
const fix=(el)=>{if(!videoFix)return;el.querySelectorAll('video').forEach(v=>{if(!v.hasAttribute('autoplay'))v.setAttribute('autoplay','');if(!v.hasAttribute('loop'))v.setAttribute('loop','');v.muted=v.muted;v.play&&v.play().catch(()=>{})})};
const ins=(html,replace)=>{const t=document.createElement('template');t.innerHTML=html;pre(t.content);for(const o of [...t.content.querySelectorAll('script')]){const n=document.createElement('script');for(const a of o.attributes)n.setAttribute(a.name,a.value);n.textContent=o.textContent;o.replaceWith(n)}if(replace)root.replaceChildren(t.content);else root.append(t.content);fix(root)};
const setHead=(h)=>{headNodes.forEach(n=>n.remove());headNodes=[];if(!h)return;const t=document.createElement('template');t.innerHTML=h;pre(t.content);for(const n of [...t.content.childNodes]){let c=n;if(n.nodeName==='SCRIPT'){c=document.createElement('script');for(const a of n.attributes)c.setAttribute(a.name,a.value);c.textContent=n.textContent}document.head.appendChild(c);headNodes.push(c)}};
window.qsp={ExecString:(s)=>P({t:'exec',code:String(s)}),execString:(s)=>P({t:'exec',code:String(s)})};
addEventListener('message',(e)=>{const m=e.data;if(!m||e.source!==parent)return;
 if(m.t==='probe'){const v=document.querySelector('video'),i=document.querySelector('img'),c=document.querySelector('canvas');let px=null;try{px=Array.from(c.getContext('2d').getImageData(10,10,1,1).data)}catch(_){}P({t:'probe',data:{img:i?{w:i.naturalWidth,ok:i.complete}:null,video:v?{rs:v.readyState,t:v.currentTime,paused:v.paused,w:v.videoWidth}:null,canvas:px,logoRadius:i?getComputedStyle(i).borderRadius:null,details:!!document.querySelector('details'),h1:getComputedStyle(document.querySelector('h1')||document.body).fontFamily}})}
 else if(m.t==='set'){ins(m.html,true);if(m.scroll==='bottom')scrollTo(0,document.documentElement.scrollHeight);else if(m.scroll==='top')scrollTo(0,0)}
 else if(m.t==='append'){ins(m.html,false);if(m.scroll)scrollTo(0,document.documentElement.scrollHeight)}
 else if(m.t==='theme'){document.getElementById('qs-theme').textContent=m.css;videoFix=!!m.videoFix}
 else if(m.t==='user'){document.getElementById('qs-user').textContent=m.css}
 else if(m.t==='head')setHead(m.html)});
// QSP pseudo-links (exec:) must never become a real navigation: the browser or OS would offer to find an app for them.
// Every way a link can be followed is caught here, in the capture phase so a game's own handlers cannot skip it.
const EXEC=/^\\s*exec:/i,SAFE=/^\\s*(https?|mailto):/i,WEB=/^\\s*(https?|about|blob|data):/i,SCHEME=/^\\s*[a-z][a-z0-9+.-]*:/i;
const runExec=(h)=>{let c=String(h).replace(EXEC,'');try{c=decodeURIComponent(c)}catch(_){}P({t:'exec',code:c})};
const linkOf=(e)=>{const t=e.target;return t&&t.closest?t.closest('a,area'):null};
const hrefOf=(a)=>a.getAttribute('href')||a.getAttribute('xlink:href')||'';
addEventListener('click',(e)=>{P({t:'click'});const a=linkOf(e);
 if(a){e.preventDefault();if(e.button)return;const h=hrefOf(a).trim();
  if(EXEC.test(h))runExec(h);
  else if(h[0]==='#'){const t=document.getElementById(h.slice(1))||document.getElementsByName(h.slice(1))[0];t&&t.scrollIntoView()}
  else if(SAFE.test(h))P({t:'open',url:h});return}
 if(e.target.tagName==='IMG')P({t:'zoom',src:e.target.currentSrc||e.target.src})},true);
addEventListener('auxclick',(e)=>{if(linkOf(e))e.preventDefault()},true);
addEventListener('dragstart',(e)=>{const a=linkOf(e);if(a&&!SAFE.test(hrefOf(a)))e.preventDefault()},true);
addEventListener('submit',(e)=>{const f=e.target,act=(e.submitter&&e.submitter.getAttribute('formaction'))||f.getAttribute('action')||'';
 if(EXEC.test(act)){e.preventDefault();runExec(act)}else if(SCHEME.test(act)&&!WEB.test(act))e.preventDefault()},true);
const wopen=window.open;window.open=function(u,...r){const s=u==null?'':String(u);if(EXEC.test(s)){runExec(s);return null}if(SCHEME.test(s)&&!WEB.test(s))return null;return wopen.call(window,u,...r)};
const waiters=new Map(),got=new Map(),ATTR={IMG:'src',VIDEO:'src',AUDIO:'src',SOURCE:'src',LINK:'href',INPUT:'src'};
const fixEl=(el,a,u)=>{el.setAttribute(a,u);if(el.tagName==='SOURCE'&&el.parentElement&&el.parentElement.load)el.parentElement.load()};
const pathOf=(u)=>{const b=document.baseURI;return u.startsWith(b)?u.slice(b.length).split('#')[0].split('?')[0]:null};
const relPath=(u,from)=>{if(/^(data|blob|about|javascript):/i.test(u))return null;try{return pathOf(new URL(u,document.baseURI+(from||'')).href)}catch(_){return null}};
const CSSREF=/url\\(\\s*(['"]?)([^'")]*)\\1\\s*\\)|@import\\s+(['"])([^'"]+)\\3/gi;
async function fixCss(text,from){const subs=new Map();for(const m of text.matchAll(CSSREF)){const u=(m[2]||m[4]||'').trim(),p=u&&relPath(u,from);if(p!=null&&!subs.has(u))subs.set(u,get(p))}
 if(!subs.size)return text;const done=new Map();for(const [u,pr] of subs)done.set(u,await pr);
 return text.replace(CSSREF,(all,q,u1,q2,u2)=>{const u=(u1||u2||'').trim(),b=done.get(u);if(!b)return all;return u1!=null?'url("'+b+'")':'@import "'+b+'"'})}
function get(p){let r=got.get(p);if(r)return r;r=new Promise((res)=>{waiters.set(p,res);P({t:'need',path:p})}).then(async(b)=>{if(!b)return null;
 if(/\\.css$/i.test(p)){const dir=p.includes('/')?p.slice(0,p.lastIndexOf('/')+1):'';b=new Blob([await fixCss(await b.text(),dir)],{type:'text/css'})}return URL.createObjectURL(b)});got.set(p,r);return r}
const need=(el,a,p)=>{el.dataset.qsLocal='1';get(p).then((u)=>{if(u)fixEl(el,a,u)})};
function pre(root){if(!LOCAL)return;for(const el of root.querySelectorAll('img[src],video[src],audio[src],source[src],link[href],input[src]')){const a=ATTR[el.tagName];let u;try{u=new URL(el.getAttribute(a),document.baseURI).href}catch(_){continue}const p=pathOf(u);if(p==null)continue;el.removeAttribute(a);need(el,a,p)}
 for(const el of root.querySelectorAll('style')){const t=el.textContent;if(/url\\(|@import/i.test(t))fixCss(t,'').then((x)=>{if(x!==t)el.textContent=x})}
 for(const el of root.querySelectorAll('[style*="url("]')){const t=el.getAttribute('style');fixCss(t,'').then((x)=>{if(x!==t)el.setAttribute('style',x)})}}
addEventListener('error',(e)=>{const el=e.target,a=el&&ATTR[el.tagName];if(!a||el.dataset.qsLocal)return;const p=pathOf(el[a]||'');if(p!=null)need(el,a,p)},true);
addEventListener('message',(e)=>{const m=e.data;if(!m||e.source!==parent||m.t!=='file')return;const w=waiters.get(m.path);waiters.delete(m.path);if(w)w(m.blob||null)});
addEventListener('keydown',(e)=>P({t:'key',key:e.key,code:e.code,ctrl:e.ctrlKey,alt:e.altKey,shift:e.shiftKey,meta:e.metaKey}));
addEventListener('contextmenu',(e)=>e.preventDefault());
P({t:'ready'})})()<\/script></body></html>`;

export class GameView {
  constructor(cb) {
    this.cb = cb; this.el = document.createElement('div'); this.el.className = 'gameview';
    this.frame = document.createElement('iframe');
    this.frame.setAttribute('sandbox', 'allow-scripts allow-popups allow-forms allow-modals');
    this.frame.setAttribute('allow', 'autoplay; fullscreen; clipboard-write');
    this.el.append(this.frame);
    this.ready = false; this.base = null; this.last = { text: null, html: '', theme: null, user: null, head: '' };
    addEventListener('message', (e) => this.#onMsg(e));
    this.reload();
  }
  reload(base = this.base, local = this.local) { this.ready = false; this.base = base; this.local = local; this.frame.srcdoc = shell(base || location.origin + '/__game__/none/', local); }
  setBase(base, local = false) { if (base !== this.base || local !== this.local) { this.last = { text: null, html: '', theme: null, user: this.last.user, head: '' }; this.reload(base, local); } }
  #onMsg(e) {
    if (e.source !== this.frame.contentWindow || !e.data) return; const m = e.data;
    if (m.t === 'ready') { this.ready = true; this.#resend(); }
    else if (m.t === 'exec') this.cb.onExec?.(m.code);
    else if (m.t === 'zoom') this.cb.onZoom?.(m.src);
    else if (m.t === 'key') this.cb.onKey?.(m);
    else if (m.t === 'open') this.cb.onOpen?.(m.url);
    else if (m.t === 'click') this.cb.onClick?.();
    else if (m.t === 'probe') this.probe = m.data;
    else if (m.t === 'need') Promise.resolve(this.cb.onNeed?.(m.path)).catch(() => null).then((blob) => this.#post({ t: 'file', path: m.path, blob: blob || null }));
  }
  async probeNow() { this.probe = null; this.#post({ t: 'probe' }); for (let i = 0; i < 20 && !this.probe; i++) await new Promise((r) => setTimeout(r, 50)); return this.probe; }
  #post(m) { this.frame.contentWindow?.postMessage(m, '*'); }
  #resend() {
    const l = this.last;
    if (l.theme) this.#post({ t: 'theme', ...l.theme });
    if (l.user != null) this.#post({ t: 'user', css: l.user });
    this.#post({ t: 'head', html: l.head });
    if (l.text != null) this.#post({ t: 'set', html: l.html, scroll: 'top' });
  }
  setTheme(css, videoFix) { const th = { css, videoFix }; if (JSON.stringify(th) === JSON.stringify(this.last.theme)) return; this.last.theme = th; if (this.ready) this.#post({ t: 'theme', ...th }); }
  setUserCss(css) { if (css === this.last.user) return; this.last.user = css; if (this.ready) this.#post({ t: 'user', css }); }
  setHead(html) { html = html || ''; if (html === this.last.head) return; this.last.head = html; if (this.ready) this.#post({ t: 'head', html }); }
  setText(text, { useHtml, noScroll }) {
    const l = this.last;
    if (l.text === text && l.useHtml === useHtml) return;
    const html = renderGameText(text, useHtml);
    const canAppend = l.text && this.ready && l.useHtml === useHtml && html.startsWith(l.html) && !/<[^>]*$/.test(l.html);
    if (canAppend) { if (html.length > l.html.length) this.#post({ t: 'append', html: html.slice(l.html.length), scroll: !noScroll }); }
    else if (this.ready) this.#post({ t: 'set', html, scroll: noScroll ? null : (l.text && text.startsWith(l.text) ? 'bottom' : 'top') });
    l.text = text; l.html = html; l.useHtml = useHtml;
  }
}
export const themeCss = ({ back, fore, link, fontFamily, fontSize, backImage, dark }) =>
  `html{color-scheme:${dark ? 'dark' : 'light'}}body{background:${back};color:${fore};font-family:${fontFamily || 'system-ui,-apple-system,"Segoe UI",Roboto,sans-serif'};font-size:${fontSize || 12}pt;${backImage ? `background-image:url("${backImage}");background-size:cover;background-position:center;background-attachment:fixed;background-repeat:no-repeat;` : ''}}a{color:${link}}::selection{background:${link}55}`;
