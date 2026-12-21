import DOMPurify from 'dompurify';
import katex from 'katex';

const properties = new Set('color background-color font-size font-family font-weight font-style text-decoration text-decoration-line text-align width height object-fit max-width margin margin-top margin-bottom padding border border-top border-right border-bottom border-left border-width border-color border-style border-collapse vertical-align line-height list-style-type list-style-position padding-left margin-left margin-right float border-radius box-shadow'.split(' '));
const MATH_RE = /\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\]|\\\(([\s\S]+?)\\\)|(?<!\\)\$(?!\s)([^$\n]+?)(?<!\s)\$(?!\d)/g;

function renderKatexInElement(root) {
  const walker = root.ownerDocument.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const textNodes = [];
  let node;
  while ((node = walker.nextNode())) {
    if (!node.nodeValue || !/[$\\]/.test(node.nodeValue)) continue;
    if (node.parentElement?.closest('code, pre, svg, textarea, script, style, .katex')) continue;
    textNodes.push(node);
  }
  for (const textNode of textNodes) {
    const text = textNode.nodeValue;
    MATH_RE.lastIndex = 0;
    let last = 0;
    let match;
    const frag = root.ownerDocument.createDocumentFragment();
    let changed = false;
    while ((match = MATH_RE.exec(text))) {
      const displayTex = match[1] ?? match[2];
      const inlineTex = match[3] ?? match[4];
      const tex = (displayTex ?? inlineTex ?? '').trim();
      if (!tex || (match[4] && /^\d[\d,.\s-]*$/.test(tex))) continue;
      if (match.index > last) frag.appendChild(root.ownerDocument.createTextNode(text.slice(last, match.index)));
      const span = root.ownerDocument.createElement('span');
      span.innerHTML = katex.renderToString(tex, {
        displayMode: displayTex !== undefined,
        throwOnError: false,
        trust: false,
        maxExpand: 100,
        maxSize: 20,
      });
      frag.appendChild(span);
      last = match.index + match[0].length;
      changed = true;
    }
    if (!changed) continue;
    if (last < text.length) frag.appendChild(root.ownerDocument.createTextNode(text.slice(last)));
    textNode.parentNode.replaceChild(frag, textNode);
  }
}

export function sanitizeHtml(html='') {
 const clean=DOMPurify.sanitize(String(html),{USE_PROFILES:{html:true,svg:true,svgFilters:true},FORBID_TAGS:['form','input','button','iframe','style','object','embed','foreignObject'],ADD_ATTR:['target','colwidth','viewBox','preserveAspectRatio']});
 const doc=new DOMParser().parseFromString(clean,'text/html');
 for(const el of doc.body.querySelectorAll('[style]')){const safe=[];for(const key of properties){const v=el.style.getPropertyValue(key);if(v&&!/url\s*\(|expression\s*\(|var\s*\(|\\/i.test(v))safe.push(`${key}:${v}`);}if(safe.length)el.setAttribute('style',safe.join(';'));else el.removeAttribute('style');}
 for(const a of doc.body.querySelectorAll('a[target]')){a.setAttribute('rel','noopener noreferrer');}
 renderKatexInElement(doc.body);
 return doc.body.innerHTML;
}
