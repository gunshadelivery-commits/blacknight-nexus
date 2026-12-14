// Vite plugin: หลัง build เสร็จ ดึงสินค้าจาก Google Sheet แล้วสร้างไฟล์ static ให้ Google เก็บ index ได้โดยไม่ต้องรัน JS
//   dist/strain/<slug>/index.html  หน้าสายพันธุ์ทีละตัว (title/description/JSON-LD/เนื้อหาครบ)
//   dist/index.html                ใส่การ์ดสินค้า + ลิงก์ไปหน้าสายพันธุ์ไว้ใน #productList
//   dist/<หมวด>/index.html         หน้าหมวด /sativa/ /indica/ /hybrid/ /pre-roll/ /accessories/ (หน้าร้านเต็มที่เปิดมาในหมวดนั้น)
//   dist/sitemap.xml               สร้างจากสินค้าจริงในชีต
//   dist/404.html                  หน้าสายพันธุ์แบบ dynamic สำหรับสินค้าที่เพิ่มหลัง deploy ล่าสุด
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import Papa from 'papaparse';
import { loadEnv } from 'vite';
import {
    SITE_URL, IMAGE_SIZES, esc, groupProducts, sortForStorefront, strainUrl, isSoldOut, isPremiumProduct, getCardPerfectFor,
    firstAvailableIndex, isCatalogCsv, CATEGORY_PAGES, inCategory, isAccessory,
    imageKey, optimizedImage,
} from '../src/catalog.js';
import { buildProductImages } from './images.mjs';
import { injectI18nBoot } from './i18nBoot.mjs';
import { translations } from '../src/i18n.js';
import { makeT, strainMeta, buildSchema, renderStrainHtml, pickRelated } from '../src/strainView.js';

async function fetchCsv(url, attempts = 3) {
    let lastError;
    for (let i = 1; i <= attempts; i++) {
        try {
            const res = await fetch(`${url}&t=${Date.now()}`, { signal: AbortSignal.timeout(20000) });
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            const text = await res.text();
            if (!isCatalogCsv(text)) throw new Error('ไม่ใช่ CSV ของชีต Products');
            return text;
        } catch (err) {
            lastError = err;
            await new Promise(r => setTimeout(r, 1500 * i));
        }
    }
    throw new Error(`[prerender] ดึง Google Sheet CSV ไม่สำเร็จ: ${lastError?.message}`);
}

function replaceBetween(html, startMarker, endMarker, content) {
    const start = html.indexOf(`<!-- ${startMarker}`);
    const endToken = `<!-- ${endMarker} -->`;
    const end = html.indexOf(endToken);
    if (start < 0 || end < 0) throw new Error(`[prerender] ไม่พบ marker ${startMarker}/${endMarker}`);
    return html.slice(0, start) + content + html.slice(end + endToken.length);
}

const jsonForScript = (data) => JSON.stringify(data).replace(/</g, '\\u003c');

// บอกหน้าเว็บว่ารูปไหนย่อไว้แล้ว (src/catalog.js → parseImageKeys/optimizedImage)
function imageKeysScript(sources, built) {
    const keys = [...new Set(sources.filter(Boolean).map(imageKey).filter(k => built.has(k)))];
    return `<script>window.__imgKeys=${JSON.stringify(keys.join(','))}</script>`;
}

function strainHead(p, products, built) {
    const meta = strainMeta(p);
    const hero = optimizedImage(p.image, IMAGE_SIZES.full, built);
    // รูปของหน้านี้ + รูปของสินค้าแนะนำท้ายหน้า (ไม่งั้นพอ strain.js วาดหน้าใหม่จาก CSV รูปแนะนำจะกลับไปโหลดไฟล์ต้นฉบับ)
    const pageImages = [...(p.images || []), ...pickRelated(p, products).map(r => r.image)];
    return `${imageKeysScript(pageImages, built)}
    ${hero ? `<link rel="preload" as="image" href="${esc(hero)}" fetchpriority="high">` : ''}
    <title>${esc(meta.title)}</title>
    <meta name="description" content="${esc(meta.description)}">
    <meta name="robots" content="index, follow, max-image-preview:large">
    <link rel="canonical" href="${meta.canonical}">
    <meta property="og:type" content="product">
    <meta property="og:site_name" content="Siam Cannabis Bangkok">
    <meta property="og:title" content="${esc(meta.ogTitle)}">
    <meta property="og:description" content="${esc(meta.ogDescription)}">
    <meta property="og:url" content="${meta.canonical}">
    <meta property="og:image" content="${esc(meta.image)}">
    <meta property="og:locale" content="en_US">
    <script type="application/ld+json" id="strain-schema">${jsonForScript(buildSchema(p))}</script>
    <script type="application/json" id="strain-data">${jsonForScript({ name: p.name, aiType: p.aiType, status: p.status, variants: p.variants })}</script>`;
}

function strainBody(p, products, lineUrlFor, built) {
    const html = renderStrainHtml(p, products, {
        t: makeT('en'),
        lineUrlFor,
        img: (src, size) => optimizedImage(src, size, built),
    });
    return `<div class="loading-state" id="loading" style="display:none;"></div>
        <div id="strain-content" data-prerendered="1">${html}</div>`;
}

// การ์ดแบบเดียวกับที่ src/main.js วาด (ฉบับอ่านอย่างเดียว) — main.js จะแทนที่ด้วยการ์ดจริงเมื่อข้อมูลล่าสุดมาถึง
function staticCard(p, index, built) {
    const premium = isPremiumProduct(p);
    const soldOut = isSoldOut(p);
    const activeIdx = firstAvailableIndex(p);
    const name = esc(p.name);
    const href = p.slug && !p.isDrink ? `/strain/${encodeURIComponent(p.slug)}/` : '';
    const loading = `width="480" height="480" decoding="async" ${index < 4 ? 'fetchpriority="high"' : 'loading="lazy"'}`;
    const image = optimizedImage(p.image, IMAGE_SIZES.card, built);
    const first = p.variants[activeIdx] || { price: 0 };
    const popularPill = p.isPopular ? '<span class="product-pill popular" data-i18n="store.product.popular">ยอดนิยม</span>' : '';
    const badge = popularPill + (premium
        ? '<span class="premium-badge text-[8px] px-2 py-1 rounded-full">✦ SELECT</span>'
        : (!p.isPopular && p.tags.length ? `<span class="product-pill">${esc(p.tags[0])}</span>` : ''));
    return `<div class="product-card ${p.isDrink ? 'drink-card' : 'cursor-pointer'} ${premium ? 'premium-card' : ''}">
                <div class="product-visual">
                    ${image ? `<img src="${esc(image)}" alt="${name}" ${loading} class="${soldOut ? 'grayscale opacity-30' : ''}">` : ''}
                    <div class="product-badges">${badge}${p.totalSold > 0 ? `<span class="product-pill sold">${p.totalSold}+ sold</span>` : ''}</div>
                </div>
                <div class="product-content">
                    <div>
                        <p class="product-type">${esc(p.aiType || 'FLOWER')}</p>
                        <h3 class="product-name ${premium ? 'text-amber-100' : ''}">${href ? `<a href="${href}">${name}</a>` : name}</h3>
                        <p class="product-note">${esc(p.note)}</p>
                        ${p.isDrink || isAccessory(p.aiType || '') ? '' : `<p class="perfect-for-strip">Perfect For <span>${getCardPerfectFor(p.family || p.aiType, p.tags).join(' / ')}</span></p>`}
                    </div>
                    <div class="variant-row">
                        ${p.variants.map((v, i) => `<span class="variant-chip ${i === activeIdx ? 'is-active' : ''} ${v.stock <= 0 ? 'is-empty' : ''}">${esc(v.size)}</span>`).join('')}
                    </div>
                    <div class="product-bottom">
                        <div>
                            <p class="product-price-label">From</p>
                            <div class="product-price-row"><p class="product-price ${premium ? 'text-amber-200' : ''}">${first.price.toLocaleString('en-US')} ฿</p></div>
                        </div>
                    </div>
                </div>
            </div>`;
}

// ─── หน้าหมวดสินค้า ────────────────────────────────────────────────────────────
// ข้อความหัวหน้า (H1/คำอธิบาย) มาจากคีย์ store.cat.<slug>.* ใน src/i18n.js เพื่อให้แปล 4 ภาษาได้เหมือนหน้าแรก
const CATEGORY_SEO = {
    sativa: {
        title: 'ดอก Sativa ส่งด่วน อ่อนนุช สุขุมวิท · Sativa Weed Delivery Bangkok | Siam Cannabis',
        description: 'ดอก Sativa คัดเกรดพร้อมส่งจาก Siam Cannabis อ่อนนุช ส่งด่วนอ่อนนุช สุขุมวิท พระโขนง อุดมสุข ประมาณ 1 ชั่วโมง จ่ายเงินตอนรับของ · Sativa cannabis flower delivered in On Nut–Sukhumvit, Bangkok. Age 20+.',
    },
    indica: {
        title: 'ดอก Indica ส่งด่วน อ่อนนุช สุขุมวิท · Indica Weed Delivery Bangkok | Siam Cannabis',
        description: 'ดอก Indica คัดเกรดพร้อมส่งจาก Siam Cannabis อ่อนนุช ส่งด่วนอ่อนนุช สุขุมวิท พระโขนง อุดมสุข ประมาณ 1 ชั่วโมง จ่ายเงินตอนรับของ · Indica cannabis flower delivered in On Nut–Sukhumvit, Bangkok. Age 20+.',
    },
    hybrid: {
        title: 'ดอก Hybrid ส่งด่วน อ่อนนุช สุขุมวิท · Hybrid Weed Delivery Bangkok | Siam Cannabis',
        description: 'ดอก Hybrid คัดเกรดพร้อมส่งจาก Siam Cannabis อ่อนนุช ส่งด่วนอ่อนนุช สุขุมวิท พระโขนง อุดมสุข ประมาณ 1 ชั่วโมง จ่ายเงินตอนรับของ · Hybrid cannabis flower delivered in On Nut–Sukhumvit, Bangkok. Age 20+.',
    },
    trim: {
        title: 'ใบทริม ใต้เครื่อง คีฟ ส่งด่วน อ่อนนุช สุขุมวิท · Cannabis Trim & Kief Delivery Bangkok | Siam Cannabis',
        description: 'ใบทริม งานใต้เครื่อง และคีฟ Indoor พร้อมส่งจาก Siam Cannabis อ่อนนุช มีแพ็กใหญ่ที่ราคาต่อกรัมถูกลง ส่งด่วนอ่อนนุช สุขุมวิท พระโขนง อุดมสุข ประมาณ 1 ชั่วโมง จ่ายเงินตอนรับของ · Cannabis trim, shake and kief delivered in On Nut–Sukhumvit, Bangkok. Age 20+.',
    },
    'pre-roll': {
        title: 'พรีโรลมวนสำเร็จ ส่งด่วน อ่อนนุช · Pre-Roll Delivery Bangkok | Siam Cannabis',
        description: 'พรีโรลมวนสำเร็จพร้อมส่งจาก Siam Cannabis อ่อนนุช ส่งด่วนอ่อนนุช สุขุมวิท พระโขนง อุดมสุข ประมาณ 1 ชั่วโมง จ่ายเงินตอนรับของ · Pre-rolled joints delivered in On Nut–Sukhumvit, Bangkok. Age 20+.',
    },
    accessories: {
        title: 'อุปกรณ์กัญชา บ้อง กระดาษ เครื่องบด ส่งด่วน อ่อนนุช · Bongs, Papers & Grinders Bangkok | Siam Cannabis',
        description: 'อุปกรณ์กัญชา บ้องแก้ว กระดาษมวน เครื่องบด จาก Siam Cannabis อ่อนนุช สั่งพร้อมดอกได้ในออเดอร์เดียว ส่งด่วนอ่อนนุช สุขุมวิท ประมาณ 1 ชั่วโมง · Bongs, rolling papers and grinders delivered in On Nut–Sukhumvit, Bangkok.',
    },
};

// แทนที่ข้อความที่ต้องมีแน่ ๆ ในหน้าแรก ถ้าไม่เจอให้ build ล้ม ดีกว่าปล่อยหน้าหมวดที่ title ซ้ำหน้าแรกขึ้นเว็บ
function swap(html, pattern, replacement, what) {
    if (!pattern.test(html)) throw new Error(`[prerender] หน้าหมวด: ไม่พบ ${what} ใน index.html`);
    return html.replace(pattern, replacement);
}

function categorySchema(page, url, title, items) {
    return {
        '@context': 'https://schema.org',
        '@graph': [
            {
                '@type': 'CollectionPage',
                '@id': `${url}#page`,
                url,
                name: title,
                isPartOf: { '@id': `${SITE_URL}/#website` },
                about: { '@id': `${SITE_URL}/#organization` },
                mainEntity: { '@id': `${url}#list` },
            },
            {
                '@type': 'ItemList',
                '@id': `${url}#list`,
                numberOfItems: items.length,
                itemListElement: items.map((p, i) => ({ '@type': 'ListItem', position: i + 1, name: p.name.trim(), url: strainUrl(p.slug) })),
            },
            {
                '@type': 'BreadcrumbList',
                itemListElement: [
                    { '@type': 'ListItem', position: 1, name: 'Home', item: `${SITE_URL}/` },
                    { '@type': 'ListItem', position: 2, name: page.label, item: url },
                ],
            },
        ],
    };
}

// หน้าหมวด = หน้าแรกทั้งหน้า เปลี่ยน title/description/canonical/H1 และรายการสินค้าเป็นของหมวดนั้น
// window.__cat บอก src/main.js ให้เปิดมาที่แท็บหมวดนี้ · rawIndex คือ dist/index.html ก่อนใส่สคริปต์แปลภาษา
function categoryPageHtml(rawIndex, page, items, built, gridTag, footerLinks) {
    const seo = CATEGORY_SEO[page.slug];
    const th = translations.th;
    const url = `${SITE_URL}/${page.slug}/`;
    const attr = value => esc(value);
    let html = rawIndex;
    html = swap(html, /<title>[^<]*<\/title>/, () => `<title>${esc(seo.title)}</title>`, '<title>');
    html = swap(html, /(<meta name="description"\s+content=")[^"]*(")/, (m, a, b) => a + attr(seo.description) + b, 'meta description');
    html = swap(html, /(<link rel="canonical" href=")[^"]*(")/, (m, a, b) => a + url + b, 'canonical');
    html = swap(html, /(<meta property="og:url" content=")[^"]*(")/, (m, a, b) => a + url + b, 'og:url');
    html = swap(html, /(<meta property="og:title" content=")[^"]*(")/, (m, a, b) => a + attr(seo.title) + b, 'og:title');
    html = swap(html, /(<meta property="og:description"\s+content=")[^"]*(")/, (m, a, b) => a + attr(seo.description) + b, 'og:description');
    html = swap(html, /(<meta property="twitter:url" content=")[^"]*(")/, (m, a, b) => a + url + b, 'twitter:url');
    html = swap(html, /(<meta property="twitter:title" content=")[^"]*(")/, (m, a, b) => a + attr(seo.title) + b, 'twitter:title');
    html = swap(html, /(<meta property="twitter:description"\s+content=")[^"]*(")/, (m, a, b) => a + attr(seo.description) + b, 'twitter:description');
    html = swap(html, /(<h1 class="hero-heading">)[\s\S]*?(<\/h1>)/,
        (m, a, b) => `${a}${esc(th[`store.cat.${page.slug}.line1`])}<br><span>${esc(th[`store.cat.${page.slug}.line2`])}</span>${b}`, 'H1');
    html = swap(html, /<p class="hero-description"[^>]*>[\s\S]*?<\/p>/,
        () => `<p class="hero-description" data-i18n="store.cat.${page.slug}.description">${esc(th[`store.cat.${page.slug}.description`])}</p>`, 'hero description');
    const cards = items.map((p, i) => staticCard(p, i, built)).join('\n            ');
    html = html.replace(gridTag, () => `<div id="productList" class="product-grid" data-ssr="1">\n            ${cards}\n            </div>`);
    html = html.replace('<!-- ssr:category-links -->', () => footerLinks);
    const linked = items.filter(p => p.slug && !p.isDrink);
    const head = `<script>window.__cat=${JSON.stringify(page.slug)}</script>
    <script type="application/ld+json" id="category-schema">${jsonForScript(categorySchema(page, url, seo.title, linked))}</script>
    ${imageKeysScript(items.flatMap(p => p.images || []), built)}`;
    return injectI18nBoot(html).replace('</head>', () => `${head}\n</head>`);
}

function buildSitemap(pages, strains, today) {
    const entry = ({ loc, changefreq, priority }) => `  <url>
    <loc>${esc(loc)}</loc>
    <lastmod>${today}</lastmod>
    <changefreq>${changefreq}</changefreq>
    <priority>${priority}</priority>
  </url>`;
    return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${[...pages, ...strains.map(p => ({ loc: strainUrl(p.slug), changefreq: 'weekly', priority: isSoldOut(p) ? '0.5' : '0.8' }))].map(entry).join('\n')}
</urlset>
`;
}

// dev server ไม่มีไฟล์ /strain/<slug>/ (สร้างตอน build) จึงส่งหน้า strain.html แบบ dynamic ให้แทน
export function strainDevRoutes() {
    return {
        name: 'strain-dev-routes',
        apply: 'serve',
        configureServer(server) {
            server.middlewares.use((req, _res, next) => {
                if (/^\/strain\/[^/]+\/?(\?.*)?$/.test(req.url || '')) req.url = '/strain.html';
                next();
            });
        },
    };
}

// FAQPage JSON-LD ของหน้าแรก: สร้างจากคีย์ store.faq.* ที่หน้านั้นใช้จริง ข้อความจึงตรงกับที่ลูกค้าเห็นเสมอ
function faqJsonLd(html) {
    const th = translations.th;
    const numbers = [...html.matchAll(/data-i18n="store\.faq\.q(\d+)"/g)].map(m => m[1]);
    const mainEntity = numbers
        .filter(n => th[`store.faq.q${n}`] && th[`store.faq.a${n}`])
        .map(n => ({
            '@type': 'Question',
            name: th[`store.faq.q${n}`],
            acceptedAnswer: { '@type': 'Answer', text: th[`store.faq.a${n}`] },
        }));
    if (!mainEntity.length) return '';
    const data = { '@context': 'https://schema.org', '@type': 'FAQPage', '@id': `${SITE_URL}/#faq`, inLanguage: 'th', mainEntity };
    return `<script type="application/ld+json" id="faq-schema">${jsonForScript(data)}</script>`;
}

// แทรกก่อน </head> ของหน้าแรก (ใช้ทั้งกรณีมีและไม่มีข้อมูลชีต)
function withFaqSchema(indexHtml) {
    const tag = faqJsonLd(indexHtml);
    return tag ? indexHtml.replace('</head>', () => `${tag}\n</head>`) : indexHtml;
}

export function prerenderCatalog({ popular = null } = {}) {
    let mode = 'production';
    let root = process.cwd();
    return {
        name: 'prerender-catalog',
        apply: 'build',
        configResolved(config) {
            mode = config.mode;
            root = config.root;
        },
        async closeBundle() {
            const env = { ...loadEnv(mode, root, 'VITE_'), ...process.env };
            const csvUrl = env.VITE_SHEET_CSV_URL;
            const dist = resolve(root, 'dist');
            const today = new Date().toISOString().slice(0, 10);
            const basePages = [
                { loc: `${SITE_URL}/`, changefreq: 'daily', priority: '1.0' },
            ];

            // หน้าที่ข้อความใน HTML เป็นไทย: ฝังคำแปลที่หน้านั้นใช้ + สคริปต์แปลทันที (ไม่ต้องซ่อนหน้ารอ JS)
            for (const page of ['login.html', 'register.html']) {
                const pagePath = resolve(dist, page);
                await writeFile(pagePath, injectI18nBoot(await readFile(pagePath, 'utf8')));
            }

            const shell = await readFile(resolve(dist, 'strain.html'), 'utf8');
            // 404.html = โครงหน้าสายพันธุ์สำหรับ URL ที่ไม่มีไฟล์ (GitHub Pages ส่งด้วยสถานะ 404) ต้องมี noindex เสมอ
            const notFoundPage = shell.replace('content="index, follow"', 'content="noindex"');
            if (notFoundPage === shell) throw new Error('[prerender] ไม่พบ meta robots ใน strain.html — 404.html จะไม่มี noindex');
            await writeFile(resolve(dist, '404.html'), notFoundPage);

            if (!csvUrl) {
                console.warn('[prerender] ไม่มี VITE_SHEET_CSV_URL — ข้ามการสร้างหน้าสายพันธุ์ (sitemap มีแค่หน้าหลัก)');
                await writeFile(resolve(dist, 'sitemap.xml'), buildSitemap(basePages, [], today));
                const plainIndex = resolve(dist, 'index.html');
                await writeFile(plainIndex, withFaqSchema(injectI18nBoot(await readFile(plainIndex, 'utf8'))));
                return;
            }

            const csv = await fetchCsv(csvUrl);
            const products = groupProducts(Papa.parse(csv, { skipEmptyLines: true }).data || []);
            if (!products.length) throw new Error('[prerender] ชีต Products ไม่มีสินค้า — หยุด build เพื่อไม่ให้เว็บจริงว่าง');

            // รูปแบบลิงก์เดียวกับ buildLineUrl() ใน src/config.js (ไฟล์นั้นใช้ import.meta.env จึง import ใน Node ไม่ได้)
            const lineId = env.VITE_LINE_OA_ID;
            const lineUrlFor = message => (lineId
                ? `https://line.me/R/oaMessage/${encodeURIComponent(lineId)}/?${encodeURIComponent(message)}`
                : `https://line.me/R/msg/text/?${encodeURIComponent(message)}`);
            const strains = products.filter(p => p.slug && !p.isDrink);
            const allImages = products.flatMap(p => p.images || []);
            const built = await buildProductImages(allImages, dist);

            for (const p of strains) {
                let html = replaceBetween(shell, 'ssr:head-start', 'ssr:head-end', strainHead(p, products, built));
                html = replaceBetween(html, 'ssr:body-start', 'ssr:body-end', strainBody(p, products, lineUrlFor, built));
                const dir = resolve(dist, 'strain', p.slug);
                await mkdir(dir, { recursive: true });
                await writeFile(resolve(dir, 'index.html'), html);
            }

            const indexPath = resolve(dist, 'index.html');
            let indexHtml = await readFile(indexPath, 'utf8');
            const gridTag = '<div id="productList" class="product-grid"></div>';
            if (!indexHtml.includes(gridTag)) throw new Error('[prerender] ไม่พบ #productList ใน index.html');

            // หน้าหมวด: สร้างเฉพาะหมวดที่มีสินค้าจริง · ของที่มีขึ้นก่อน ของหมดอยู่ท้าย
            const storefront = sortForStorefront(products, popular);
            const categoryPages = CATEGORY_PAGES
                .map(page => {
                    const inCat = storefront.filter(p => inCategory(p, page.category));
                    return { page, items: [...inCat.filter(p => !isSoldOut(p)), ...inCat.filter(p => isSoldOut(p))] };
                })
                .filter(({ items }) => items.some(p => !isSoldOut(p)));
            const footerLinks = categoryPages
                .filter(({ page }) => page.slug !== 'accessories')
                .map(({ page }) => `<a href="/${page.slug}/">${esc(page.label)}</a>`).join('\n                    ');
            if (!indexHtml.includes('<!-- ssr:category-links -->')) throw new Error('[prerender] ไม่พบ ssr:category-links ใน index.html');
            // ลิงก์ "อุปกรณ์กัญชา" ท้ายหน้า: ให้ Google ตามไปหน้าหมวดจริง (ลูกค้ากดแล้วยังสลับแท็บในหน้าเดิมเหมือนเดิมเพราะ onclick)
            if (categoryPages.some(({ page }) => page.slug === 'accessories')) {
                indexHtml = indexHtml.replace('href="/?cat=accessories#products"', 'href="/accessories/"');
            }
            for (const { page, items } of categoryPages) {
                const dir = resolve(dist, page.slug);
                await mkdir(dir, { recursive: true });
                await writeFile(resolve(dir, 'index.html'), categoryPageHtml(indexHtml, page, items, built, gridTag, footerLinks));
                basePages.push({ loc: `${SITE_URL}/${page.slug}/`, changefreq: 'daily', priority: '0.9' });
            }
            indexHtml = indexHtml.replace('<!-- ssr:category-links -->', () => footerLinks);
            const cards = storefront.map((p, i) => staticCard(p, i, built)).join('\n            ');
            const headEnd = '</head>';
            if (!indexHtml.includes(headEnd)) throw new Error('[prerender] ไม่พบ </head> ใน index.html');
            await writeFile(indexPath, withFaqSchema(injectI18nBoot(indexHtml))
                .replace(headEnd, () => `${imageKeysScript(allImages, built)}\n${headEnd}`)
                .replace(gridTag, () => `<div id="productList" class="product-grid" data-ssr="1">\n            ${cards}\n            </div>`));

            await writeFile(resolve(dist, 'sitemap.xml'), buildSitemap(basePages, strains, today));
            console.log(`[prerender] ${categoryPages.length} หน้าหมวด (${categoryPages.map(c => c.page.slug).join(', ')})`);
            console.log(`[prerender] ${strains.length} หน้าสายพันธุ์ + การ์ด ${products.length} ใบในหน้าแรก + sitemap.xml`);
        },
    };
}
