// Runs after `vite build`. Writes dist/ats-score-checker/index.html: the built app shell with this page's own title,
// description, canonical link, structured data and readable text already in the HTML. Search engines and link previews
// then see the page without running any JavaScript. The React app still loads and takes over.
// Static hosts (Netlify, Cloudflare Pages) serve a real file before the `/* /index.html 200` rewrite in public/_redirects.

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { ATS_PAGE, ATS_HOW_TO, ATS_FAQ, ATS_USES, ATS_ALSO, SITE, atsJsonLd } from '../src/data/atsSeo.js';

const esc = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const url = SITE + ATS_PAGE.path;
let html = readFileSync('dist/index.html', 'utf8');

const swap = (re, value) => {
  if (!re.test(html)) throw new Error('prerender: pattern not found ' + re);
  html = html.replace(re, value);
};

swap(/<title>.*?<\/title>/s, `<title>${esc(ATS_PAGE.title)}</title>`);
swap(/<meta name="description"[^>]*>/, `<meta name="description" content="${esc(ATS_PAGE.description)}" />`);
swap(/<link rel="canonical"[^>]*>/, `<link rel="canonical" href="${url}" />`);
swap(/<meta property="og:url"[^>]*>/, `<meta property="og:url" content="${url}" />`);
swap(/<meta property="og:title"[^>]*>/, `<meta property="og:title" content="${esc(ATS_PAGE.title)}" />`);
swap(/<meta property="og:description"[^>]*>/, `<meta property="og:description" content="${esc(ATS_PAGE.description)}" />`);
swap(/<meta name="twitter:title"[^>]*>/, `<meta name="twitter:title" content="${esc(ATS_PAGE.title)}" />`);
swap(/<meta name="twitter:description"[^>]*>/, `<meta name="twitter:description" content="${esc(ATS_PAGE.description)}" />`);

// The page's own structured data goes in next to the site-wide block.
html = html.replace('</head>', `<script type="application/ld+json" data-seo-jsonld="1">${JSON.stringify(atsJsonLd())}</script>\n</head>`);

// Readable text for crawlers that do not run scripts (React replaces #root as soon as it loads).
const body = `
<main style="max-width:48rem;margin:0 auto;padding:2rem 1rem;font-family:system-ui,sans-serif">
  <h1>${esc(ATS_PAGE.h1)}</h1>
  <p>${esc(ATS_PAGE.intro)}</p>
  <h2>How to check your resume for ATS, free</h2>
  <ol>${ATS_HOW_TO.map((s) => `<li><strong>${esc(s.t)}.</strong> ${esc(s.d)}</li>`).join('')}</ol>
  <h2>One free tool, many ways to use it</h2>
  <ul>${ATS_USES.map((u) => `<li><strong>${esc(u.t)}.</strong> ${esc(u.d)}</li>`).join('')}</ul>
  <p>Also searched as: ${ATS_ALSO.map(esc).join(', ')}.</p>
  <h2>ATS resume checker questions</h2>
  ${ATS_FAQ.map((f) => `<h3>${esc(f.q)}</h3><p>${esc(f.a)}</p>`).join('')}
  <p><a href="/">RemoPDF home</a> · <a href="/ResumeBuilder">Resume builder</a> · <a href="/ats-cv-template">ATS-friendly CV templates</a> · <a href="/cv-maker-south-africa">CV maker for South Africa</a></p>
</main>`;
swap(/<div id="root"><\/div>/, `<div id="root">${body}</div>`);

mkdirSync('dist/ats-score-checker', { recursive: true });
writeFileSync('dist/ats-score-checker/index.html', html);
console.log('prerender-seo: wrote dist/ats-score-checker/index.html');
