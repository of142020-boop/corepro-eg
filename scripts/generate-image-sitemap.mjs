import fs from 'node:fs';
import path from 'node:path';
import { parse } from 'parse5';
import { XMLParser } from 'fast-xml-parser';

const ORIGIN = 'https://corepro-eg.com';
const DIST_DIR = path.resolve('dist');
const SITEMAP_IN = path.join(DIST_DIR, 'sitemap-0.xml');
const OUT_PUBLIC = path.resolve('public', 'sitemap-images.xml');
const OUT_DIST = path.join(DIST_DIR, 'sitemap-images.xml');

const attr = (node, name) => node.attrs?.find((a) => a.name === name)?.value || '';
const walkNodes = (node) => [node, ...(node.childNodes || []).flatMap(walkNodes)];
const escapeXml = (s) =>
  String(s)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');

function routeToHtmlPath(urlStr) {
  const { pathname } = new URL(urlStr);
  if (pathname === '/' || pathname === '') return path.join(DIST_DIR, 'index.html');
  const clean = pathname.replace(/^\/|\/$/g, '');
  const idx = path.join(DIST_DIR, clean, 'index.html');
  if (fs.existsSync(idx)) return idx;
  const flat = path.join(DIST_DIR, `${clean}.html`);
  if (fs.existsSync(flat)) return flat;
  return null;
}

function main() {
  if (!fs.existsSync(SITEMAP_IN)) {
    throw new Error('dist/sitemap-0.xml not found. Run npm run build first.');
  }
  const parsed = new XMLParser().parse(fs.readFileSync(SITEMAP_IN, 'utf8'));
  const raw = parsed?.urlset?.url || [];
  const entries = Array.isArray(raw) ? raw : [raw];
  const urls = [...new Set(entries.map((e) => e.loc).filter(Boolean))];

  const xmlLines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"',
    '        xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">',
  ];

  let pagesWithImages = 0;
  let totalImages = 0;

  for (const pageUrl of urls) {
    const htmlPath = routeToHtmlPath(pageUrl);
    if (!htmlPath || !fs.existsSync(htmlPath)) continue;

    const html = fs.readFileSync(htmlPath, 'utf8');
    const nodes = walkNodes(parse(html));
    const seen = new Map();

    // Collect local content <img> tags (skip logos/icons/data URIs)
    for (const n of nodes) {
      if (n.tagName !== 'img') continue;
      const src = attr(n, 'src').trim();
      if (!src || src.startsWith('data:') || src.includes('logo-header') || src.includes('favicon')) continue;
      const fullUrl = src.startsWith('http') ? src : new URL(src, ORIGIN).href;
      if (!fullUrl.startsWith(ORIGIN)) continue;
      const localPath = path.join(DIST_DIR, decodeURIComponent(new URL(fullUrl).pathname));
      if (!fs.existsSync(localPath)) continue;
      const alt = attr(n, 'alt').replace(/\s+/g, ' ').trim();
      if (!seen.has(fullUrl)) seen.set(fullUrl, alt);
    }

    // Fallback to og:image if page has no <img> content tags
    if (seen.size === 0) {
      for (const n of nodes) {
        if (n.tagName === 'meta' && attr(n, 'property') === 'og:image') {
          const og = attr(n, 'content').trim();
          if (og.startsWith(ORIGIN)) {
            const localPath = path.join(DIST_DIR, decodeURIComponent(new URL(og).pathname));
            if (fs.existsSync(localPath)) seen.set(og, '');
          }
        }
      }
    }

    if (seen.size === 0) continue;
    pagesWithImages++;
    xmlLines.push('  <url>');
    xmlLines.push(`    <loc>${escapeXml(pageUrl)}</loc>`);
    for (const [imgUrl, alt] of seen.entries()) {
      totalImages++;
      xmlLines.push('    <image:image>');
      xmlLines.push(`      <image:loc>${escapeXml(imgUrl)}</image:loc>`);
      if (alt) {
        xmlLines.push(`      <image:title>${escapeXml(alt)}</image:title>`);
      }
      xmlLines.push('    </image:image>');
    }
    xmlLines.push('  </url>');
  }

  xmlLines.push('</urlset>', '');
  const xml = xmlLines.join('\n');
  fs.writeFileSync(OUT_PUBLIC, xml, 'utf8');
  fs.writeFileSync(OUT_DIST, xml, 'utf8');
  console.log(`Generated sitemap-images.xml: ${pagesWithImages} pages, ${totalImages} images.`);
}

main();
