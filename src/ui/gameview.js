import { renderGameText } from '../util/text.js';
const shell = (base) => `<!doctype html><html><head><meta charset="utf-8"><base href="${base}">
<style>html,body{margin:0}body{padding:6px 8px;overflow-wrap:anywhere;box-sizing:border-box;min-height:100vh}img,video{max-width:100%}img{cursor:zoom-in}a img,a{cursor:pointer}</style>
<style id="qs-theme"></style><style id="qs-user"></style></head><body><div id="qs-root"></div><script>(()=>{
const P=(m)=>parent.postMessage(m,'*'),root=document.getElementById('qs-root');let headNodes=[],videoFix=false;
const fix=(el)=>{if(!videoFix)return;el.querySelectorAll('video').forEach(v=>{if(!v.hasAttribute('autoplay'))v.setAttribute('autoplay','');if(!v.hasAttribute('loop'))v.setAttribute('loop','');v.muted=v.muted;v.play&&v.play().catch(()=>{})})};
const ins=(html,replace)=>{const t=document.createElement('template');t.innerHTML=html;for(const o of [...t.content.querySelectorAll('script')]){const n=document.createElement('script');for(const a of o.attributes)n.setAttribute(a.name,a.value);n.textContent=o.textContent;o.replaceWith(n)}if(replace)root.replaceChildren(t.content);else root.append(t.content);fix(root)};
const setHead=(h)=>{headNodes.forEach(n=>n.remove());headNodes=[];if(!h)return;const t=document.createElement('template');t.innerHTML=h;for(const n of [...t.content.childNodes]){let c=n;if(n.nodeName==='SCRIPT'){c=document.createElement('script');for(const a of n.attributes)c.setAttribute(a.name,a.value);c.textContent=n.textContent}document.head.appendChild(c);headNodes.push(c)}};
window.qsp={ExecString:(s)=>P({t:'exec',code:String(s)}),execString:(s)=>P({t:'exec',code:String(s)})};
addEventListener('message',(e)=>{const m=e.data;if(!m||e.source!==parent)return;
 if(m.t==='probe'){const v=document.querySelector('video'),i=document.querySelector('img'),c=document.querySelector('canvas');let px=null;try{px=Array.from(c.getContext('2d').getImageData(10,10,1,1).data)}catch(_){}P({t:'probe',data:{img:i?{w:i.naturalWidth,ok:i.complete}:null,video:v?{rs:v.readyState,t:v.currentTime,paused:v.paused,w:v.videoWidth}:null,canvas:px,logoRadius:i?getComputedStyle(i).borderRadius:null,details:!!document.querySelector('details'),h1:getComputedStyle(document.querySelector('h1')||document.body).fontFamily}})}
 else if(m.t==='set'){ins(m.html,true);if(m.scroll==='bottom')scrollTo(0,document.documentElement.scrollHeight);else if(m.scroll==='top')scrollTo(0,0)}
 else if(m.t==='append'){ins(m.html,false);if(m.scroll)scrollTo(0,document.documentElement.scrollHeight)}
 else if(m.t==='theme'){document.getElementById('qs-theme').textContent=m.css;videoFix=!!m.videoFix}
 else if(m.t==='user'){document.getElementById('qs-user').textContent=m.css}
 else if(m.t==='head')setHead(m.html)});
addEventListener('click',(e)=>{P({t:'click'});const a=e.target.closest&&e.target.closest('a');
 if(a){e.preventDefault();const h=a.getAttribute('href')||'';
  if(/^exec:/i.test(h)){let c=h.slice(5);try{c=decodeURIComponent(c)}catch(_){}P({t:'exec',code:c})}
  else if(h[0]==='#'){const t=document.getElementById(h.slice(1))||document.getElementsByName(h.slice(1))[0];t&&t.scrollIntoView()}
  else if(/^(https?|mailto):/i.test(h))P({t:'open',url:h});return}
 if(e.target.tagName==='IMG')P({t:'zoom',src:e.target.currentSrc||e.target.src})});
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
  reload(base = this.base) { this.ready = false; this.base = base; this.frame.srcdoc = shell(base || location.origin + '/__game__/none/'); }
  setBase(base) { if (base !== this.base) { this.last = { text: null, html: '', theme: null, user: this.last.user, head: '' }; this.reload(base); } }
  #onMsg(e) {
    if (e.source !== this.frame.contentWindow || !e.data) return; const m = e.data;
    if (m.t === 'ready') { this.ready = true; this.#resend(); }
    else if (m.t === 'exec') this.cb.onExec?.(m.code);
    else if (m.t === 'zoom') this.cb.onZoom?.(m.src);
    else if (m.t === 'key') this.cb.onKey?.(m);
    else if (m.t === 'open') this.cb.onOpen?.(m.url);
    else if (m.t === 'click') this.cb.onClick?.();
    else if (m.t === 'probe') this.probe = m.data;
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
