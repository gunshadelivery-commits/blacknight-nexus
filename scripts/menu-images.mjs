// สร้างรูปเมนูของร้าน (PNG กว้าง 1080px หมวดละรูป) จากชีตสินค้าจริง ไว้ส่งใน LINE / โพสต์
//
//   node scripts/menu-images.mjs [โฟลเดอร์ปลายทาง]
//
// ได้รูป 2 ชุด: รูปยาวหมวดละรูป (menu-*.png) และรูป 1080x1920 แบ่งหน้าสำหรับสตอรี่ (story/story-*.png)
// หน้าสตอรี่เว้นขอบบน-ล่างไว้ให้แถบของแอป (ชื่อบัญชี / ช่องตอบกลับ) ไม่ทับรายการ
// - อ่านสินค้าจาก VITE_SHEET_CSV_URL (ตัวเดียวกับที่หน้าร้านใช้) หรือ --csv <ไฟล์.csv>
// - ใช้กติกาเดียวกับหน้าร้าน (src/catalog.js): จัดกลุ่มแถว เรียงของใหม่ขึ้นก่อน ตัดของหมดออก แยกใบทริม
// - วาดด้วย Chrome แบบ headless เพื่อให้สระและวรรณยุกต์ไทยไม่เพี้ยน (ตั้ง CHROME_PATH ได้ถ้า Chrome อยู่ที่อื่น)
// - ไม่ใส่เบอร์โทร และไม่พิมพ์ไอดี LINE: ท้ายรูปใช้ QR ของ LINE ร้าน (image/line-qr.png) · ไม่ใส่ตัวเลขที่ชีตไม่มี
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import Papa from 'papaparse';
import { esc, groupProducts, sortForStorefront, isSoldOut, isTrimProduct, isAccessory } from '../src/catalog.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const csvFlag = args.indexOf('--csv');
const csvFile = csvFlag >= 0 ? args.splice(csvFlag, 2)[1] : '';
const today = new Date();
const stamp = today.toLocaleDateString('sv-SE', { timeZone: 'Asia/Bangkok' });
const outDir = resolve(args[0] || resolve(root, '..', 'menu', stamp));

const SITE = 'blacknight69.com';
const TH_MONTHS = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
const [yy, mm, dd] = stamp.split('-').map(Number);
const dateLabel = `${dd} ${TH_MONTHS[mm - 1]} ${yy}`;

// ─── ข้อมูล ────────────────────────────────────────────────────────────────────

async function loadRows() {
    let text;
    if (csvFile) text = await readFile(csvFile, 'utf8');
    else {
        const url = process.env.VITE_SHEET_CSV_URL;
        if (!url) throw new Error('ไม่มี VITE_SHEET_CSV_URL และไม่ได้ระบุ --csv <ไฟล์>');
        const res = await fetch(`${url}${url.includes('?') ? '&' : '?'}t=${Date.now()}`);
        if (!res.ok) throw new Error(`โหลดชีตไม่ได้ (${res.status})`);
        text = await res.text();
    }
    return Papa.parse(text.replace(/^\uFEFF/, ''), { skipEmptyLines: true }).data;
}

const baht = n => `฿${Math.round(n).toLocaleString('en-US')}`;
// ชื่อในชีตบางตัวมีอีโมจิหรือขีดนำหน้า: ตัดออกเฉพาะในรูปเมนู (หน้าร้านใช้ชื่อเดิม)
const cleanName = name => String(name).replace(/\p{Extended_Pictographic}|\uFE0F/gu, '').replace(/^[\s\-–]+/, '').replace(/\s+/g, ' ').trim();
const isPreRoll = p => /pre-?roll|พรีโรล/i.test(p.aiType || '');
const sellable = p => p.variants.filter(v => v.price > 0);
// ขนาดแบบ "Standard" ไม่ได้บอกอะไรลูกค้า: แสดงแค่ราคา
const sizeLabel = size => (/^standards?$/i.test(String(size).trim()) ? '' : String(size).trim());

function flowerMeta(p) {
    const pick = re => p.tags.map(t => t.match(re)).find(Boolean)?.[0].replace(/\s+/g, ' ');
    return [pick(/CBD\s*[\d.\-–]+\s*%/i), pick(/THC\s*[\d.\-–]+\s*%/i)].filter(Boolean).join(' · ');
}

// ป้ายชนิดของใบทริม: ใส่เฉพาะตัวที่ชื่อยังไม่ได้บอกเอง (เช่น Blazing Banana) ตัวที่ชื่อขึ้นต้นว่า ใบทริม / ใต้เครื่อง / KIEF ไม่ต้องซ้ำ
function trimMeta(p) {
    if (/kief|คีฟ|ใต้เครื่อง|ทริม|\btrim\b/i.test(p.name)) return '';
    const tags = p.tags.join(' ');
    if (/คีฟ|kief/i.test(tags)) return 'คีฟ';
    if (/ใต้เครื่อง/.test(tags)) return 'ใต้เครื่อง';
    if (/ทริม|\btrim\b/i.test(tags)) return 'ใบทริม';
    return '';
}

function buildPages(products) {
    const live = sortForStorefront(products).filter(p => !isSoldOut(p) && sellable(p).length);
    const used = new Set();
    const take = test => live.filter(p => !used.has(p) && test(p)).map(p => (used.add(p), p));

    const drinks = take(p => p.isDrink);
    const accessories = take(p => isAccessory(p.aiType || '') && (p.aiType || '').trim() !== 'อื่นๆ');
    const preRolls = take(isPreRoll);
    const trim = take(isTrimProduct);
    const sativa = take(p => (p.family || p.aiType) === 'Sativa');
    const hybrid = take(p => (p.family || p.aiType) === 'Hybrid');
    const indica = take(p => (p.family || p.aiType) === 'Indica');
    const others = take(() => true);

    const flowerCols = ['1G', '3G', '5G'];
    const packCols = ['4G', '10G', '28G', '50G', '100G'];
    const fits = cols => p => sellable(p).every(v => cols.includes(String(v.size).trim().toUpperCase()));
    const section = (heading, columns, items, meta, metaInline = false) => ({ heading, columns, items, meta, metaInline });
    const page = (slug, title, kicker, sections) => ({ slug, title, kicker, sections: sections.filter(s => s.items.length) });

    return [
        page('sativa', 'Sativa', 'สดใส · โฟกัส', [section('', flowerCols, sativa, flowerMeta)]),
        page('hybrid', 'Hybrid', 'สมดุล · ลื่นไหล', [section('', flowerCols, hybrid, flowerMeta)]),
        page('indica', 'Indica', 'นิ่ง · ผ่อนคลาย', [section('', flowerCols, indica, flowerMeta)]),
        page('trim', 'ใบทริม · ใต้เครื่อง · คีฟ', 'แพ็กใหญ่ คุ้มต่อกรัม', [
            section('แพ็ก 4G – 100G', packCols, trim.filter(fits(packCols)), trimMeta, true),
            section('ขนาดอื่น', [], trim.filter(p => !fits(packCols)(p)), trimMeta, true),
        ]),
        page('pre-roll', 'Pre-roll', 'มวนสำเร็จ พร้อมใช้', [section('', [], preRolls, () => '')]),
        page('accessories', 'อุปกรณ์ · เครื่องดื่ม', 'สั่งพร้อมดอกได้ในออเดอร์เดียว', [
            section('อุปกรณ์', [], accessories, () => ''),
            section('เครื่องดื่ม', [], drinks, () => ''),
            section('อื่น ๆ', [], others, () => ''),
        ]),
    ].filter(p => p.sections.length);
}

// ─── หน้าตา ────────────────────────────────────────────────────────────────────

// ชื่อที่ลงท้ายว่า (Top grade): ย้ายคำนี้ไปเป็นป้ายเล็กท้ายชื่อ ชื่อจะได้ไม่ยาวจนขึ้นบรรทัดใหม่
function nameHtml(p) {
    const name = cleanName(p.name);
    const m = name.match(/^(.*?)\s*\((top grade)\)\s*$/i);
    return m ? `${esc(m[1])}<em>TOP GRADE</em>` : esc(name);
}

function rowHtml(p, sec) {
    const variants = sellable(p);
    const bySize = new Map(variants.map(v => [String(v.size).trim().toUpperCase(), v]));
    const asTable = sec.columns.length && variants.every(v => sec.columns.includes(String(v.size).trim().toUpperCase()));
    const meta = sec.meta(p);
    const prices = asTable
        ? sec.columns.map(c => `<span class="cell">${bySize.has(c) ? baht(bySize.get(c).price) : '<i>–</i>'}</span>`).join('')
        : `<span class="inline">${variants.map(v => {
            const label = sizeLabel(v.size);
            return `<span>${label ? `<small>${esc(label)}</small>` : ''}${baht(v.price)}</span>`;
        }).join('')}</span>`;
    const tag = sec.metaInline && meta ? `<u>${esc(meta)}</u>` : '';
    return `<div class="row${asTable ? '' : ' loose'}"><span class="name">${nameHtml(p)}${tag}</span><span class="meta">${sec.metaInline ? '' : esc(meta)}</span>${prices}</div>`;
}

function sectionHtml(sec) {
    // ความกว้างคอลัมน์ข้อมูลเสริม (THC %) คิดจากข้อความที่ยาวที่สุดของหมวดนั้น
    const longest = sec.metaInline ? 0 : Math.max(0, ...(sec.full || sec).items.map(p => sec.meta(p).length));
    const vars = `--cols: ${Math.max(sec.columns.length, 1)}; --col: ${sec.columns.length > 3 ? 108 : 128}px; --meta: ${longest ? Math.round(longest * 11.5 + 14) : 0}px;`;
    const head = sec.columns.length
        ? `<div class="row head"><span class="name">${esc(sec.heading)}</span><span class="meta"></span>${sec.columns.map(c => `<span class="cell">${esc(c)}</span>`).join('')}</div>`
        : (sec.heading ? `<div class="row head loose"><span class="name">${esc(sec.heading)}</span><span class="meta"></span><span class="inline"></span></div>` : '');
    return `<section style="${vars}">${head}${sec.items.map(p => rowHtml(p, sec)).join('')}</section>`;
}

const FONTS = '<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Noto+Sans+Thai:wght@400;500;600;700&family=Playfair+Display:wght@600;700&family=Noto+Serif+Thai:wght@600;700&display=swap" rel="stylesheet">';
const CSS = `
* { box-sizing: border-box; margin: 0; padding: 0; }
html { background: #030907; }
body { width: 1080px; font-family: Inter, "Noto Sans Thai", "Leelawadee UI", Tahoma, sans-serif; color: #eef7f1;
    background: radial-gradient(900px 520px at 50% -120px, rgba(34, 120, 76, .42), transparent 70%), linear-gradient(180deg, #06140d 0%, #030907 100%);
    padding: 56px 52px 44px; }
header { display: flex; align-items: center; gap: 22px; padding-bottom: 30px; border-bottom: 1px solid rgba(233, 201, 134, .38); }
header img { width: 92px; height: 92px; border-radius: 22px; }
.brand { flex: 1; }
.brand p { font-size: 20px; letter-spacing: .26em; color: #e9c986; font-weight: 600; }
.brand h1 { font-family: "Playfair Display", "Noto Serif Thai", Georgia, serif; font-size: 58px; line-height: 1.16; font-weight: 700; color: #f6e3b4; margin-top: 4px; }
.brand h2 { font-size: 25px; font-weight: 500; color: rgba(235, 247, 239, .72); margin-top: 6px; }
.stamp { text-align: right; font-size: 20px; color: rgba(235, 247, 239, .6); line-height: 1.6; white-space: nowrap; }
.stamp strong { display: block; font-size: 22px; color: #e9c986; font-weight: 600; letter-spacing: .12em; }
main { margin-top: 10px; }
section + section { margin-top: 30px; }
.row { display: grid; grid-template-columns: minmax(0, 1fr) var(--meta) repeat(var(--cols), var(--col)); align-items: center; min-height: 60px; padding: var(--pad, 11px) 0; border-bottom: 1px solid rgba(208, 255, 225, .1); }
.row.loose { grid-template-columns: minmax(0, 1fr) var(--meta) max-content; }
.name { font-size: 29px; font-weight: 600; line-height: 1.25; padding-right: 14px; overflow-wrap: break-word; }
.name em { font-style: normal; font-size: 15px; font-weight: 700; letter-spacing: .12em; color: #1c1405; background: linear-gradient(135deg, #f6e3b4, #cfa55b); border-radius: 999px; padding: 3px 10px 2px; margin-left: 12px; vertical-align: 5px; white-space: nowrap; }
.name u { text-decoration: none; font-size: 17px; font-weight: 500; color: rgba(235, 247, 239, .7); border: 1px solid rgba(208, 255, 225, .28); border-radius: 999px; padding: 2px 11px 1px; margin-left: 12px; vertical-align: 4px; white-space: nowrap; }
.meta { font-size: 21px; color: rgba(235, 247, 239, .58); white-space: nowrap; text-align: right; overflow: hidden; }
.cell { font-size: 28px; font-weight: 600; color: #f6e3b4; text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
.cell i { font-style: normal; color: rgba(235, 247, 239, .2); }
.inline { display: flex; justify-content: flex-end; gap: 30px; padding-left: 24px; font-size: 28px; font-weight: 600; color: #f6e3b4; white-space: nowrap; font-variant-numeric: tabular-nums; }
.inline small { font-size: 21px; font-weight: 500; color: rgba(235, 247, 239, .62); margin-right: 9px; }
.head { min-height: 0; padding: 16px 0 10px; border-bottom: 1px solid rgba(233, 201, 134, .38); }
.head .name { font-size: 22px; font-weight: 600; letter-spacing: .08em; color: #e9c986; }
.head .cell { font-size: 21px; letter-spacing: .08em; color: #e9c986; }
footer { margin-top: 34px; padding-top: 28px; border-top: 1px solid rgba(233, 201, 134, .38); display: flex; justify-content: space-between; align-items: center; gap: 24px; }
.order { display: flex; align-items: center; gap: 22px; font-size: 23px; line-height: 1.5; color: rgba(235, 247, 239, .78); white-space: nowrap; }
.order img { width: 196px; height: 196px; border-radius: 18px; background: #fff; padding: 6px; }
.order strong { display: block; color: #f6e3b4; font-weight: 700; font-size: 29px; }
.note { text-align: right; font-size: 19px; line-height: 1.6; color: rgba(235, 247, 239, .5); }
`;
// หน้าสตอรี่ 1080x1920: เว้นบน-ล่างไว้ให้แถบของแอป เนื้อหาอยู่ในช่วงกลาง 1,420px
const STORY = { width: 1080, height: 1920, top: 230, bottom: 270, rows: 1010, gap: 30 };
const STORY_CSS = `
html, body { height: ${STORY.height}px; overflow: hidden; }
body { padding: ${STORY.top}px 52px ${STORY.bottom}px; display: flex; flex-direction: column; }
header { padding-bottom: 24px; }
header img { width: 84px; height: 84px; }
.brand h1 { font-size: 50px; }
.brand h2 { font-size: 23px; }
main { flex: 1; min-height: 0; }
footer { margin-top: 0; padding-top: 22px; }
.order img { width: 170px; height: 170px; }
`;
const NOTE = 'ส่งด่วนอ่อนนุช–สุขุมวิท ประมาณ 1 ชั่วโมง · จ่ายเงินตอนรับของ<br>เปิดทุกวัน 09:00–24:00 น. · จำหน่ายเฉพาะผู้มีอายุ 20 ปีขึ้นไป<br>ราคาและของในสต็อกอาจเปลี่ยน เช็กล่าสุดได้ที่หน้าเว็บ';
const footerHtml = lineQr => `<footer>
    <div class="order"><img src="${lineQr}" alt=""><div><strong>สแกนสั่งทาง LINE</strong>หรือ ${SITE}</div></div>
    <div class="note">${NOTE}</div>
</footer>`;
const headerHtml = (logo, title, sub, label) => `<header>
    <img src="${logo}" alt="">
    <div class="brand"><p>SIAM CANNABIS · ON NUT</p><h1>${esc(title)}</h1><h2>${esc(sub)}</h2></div>
    <div class="stamp"><strong>${label}</strong>อัปเดต ${dateLabel}<br>ราคาเป็นบาท</div>
</header>`;

// รูปยาวหมวดละรูป · สคริปต์ท้ายหน้าวัดความสูงของหน้าและของแต่ละแถว (ใช้แบ่งหน้าสตอรี่)
function pageHtml(pg, index, total, logo, lineQr) {
    const count = pg.sections.reduce((n, s) => n + s.items.length, 0);
    return `<!doctype html><html lang="th"><head><meta charset="utf-8">${FONTS}<style>${CSS}</style></head><body>
${headerHtml(logo, pg.title, `${pg.kicker} · พร้อมส่ง ${count} รายการ`, `MENU ${index}/${total}`)}
<main>${pg.sections.map(sectionHtml).join('')}</main>
${footerHtml(lineQr)}
<script>document.fonts.ready.then(() => {
    const h = el => Math.ceil(el.getBoundingClientRect().height);
    document.documentElement.dataset.rows = JSON.stringify([...document.querySelectorAll('section')].map(sec => [...sec.children].map(h)));
    document.documentElement.dataset.height = h(document.body);
});</script>
</body></html>`;
}

// แบ่งรายการของหมวดหนึ่งเป็นหน้าสตอรี่ตามความสูงจริงของแต่ละแถว · หัวคอลัมน์ขึ้นซ้ำทุกหน้า
function paginate(pg, heights, limit) {
    const pages = [];
    let cur = null;
    const open = () => { cur = { parts: [], used: 0, count: 0 }; pages.push(cur); };
    open();
    pg.sections.forEach((sec, si) => {
        const hasHead = !!(sec.columns.length || sec.heading);
        const headH = hasHead ? heights[si][0] : 0;
        const rowHs = hasHead ? heights[si].slice(1) : heights[si];
        let part = null;
        sec.items.forEach((item, ri) => {
            const need = rowHs[ri] + (part ? 0 : headH + (cur.parts.length ? STORY.gap : 0));
            if (cur.used + need > limit && cur.count) { open(); part = null; }
            if (!part) {
                cur.used += headH + (cur.parts.length ? STORY.gap : 0);
                part = { ...sec, items: [], full: sec };
                cur.parts.push(part);
            }
            part.items.push(item);
            cur.used += rowHs[ri];
            cur.count += 1;
        });
    });
    return pages;
}

// แบ่งให้แต่ละหน้ายาวใกล้กัน (ไม่ให้หน้าสุดท้ายเหลือ 2-3 รายการ) ถ้าทำแล้วหน้าเพิ่มก็กลับไปใส่ให้เต็มทีละหน้า
function storyPages(pg, heights) {
    const total = paginate(pg, heights, Infinity)[0].used;
    const n = Math.ceil(total / STORY.rows);
    const even = paginate(pg, heights, Math.min(STORY.rows, Math.ceil(total / n) + 70));
    return even.length <= n ? even : paginate(pg, heights, STORY.rows);
}

function storyHtml(pg, part, partIndex, partTotal, index, total, logo, lineQr) {
    // หน้าที่รายการไม่เต็ม: ขยายระยะห่างแต่ละแถวเล็กน้อยให้เต็มหน้า
    const extra = Math.max(0, Math.min(18, Math.floor((STORY.rows - part.used) / part.count)));
    const sub = partTotal > 1 ? `${pg.kicker} · หน้า ${partIndex}/${partTotal}` : `${pg.kicker} · พร้อมส่ง ${part.count} รายการ`;
    return `<!doctype html><html lang="th"><head><meta charset="utf-8">${FONTS}<style>${CSS}${STORY_CSS}</style></head><body style="--pad: ${11 + extra / 2}px">
${headerHtml(logo, pg.title, sub, `MENU ${index}/${total}`)}
<main>${part.parts.map(sectionHtml).join('')}</main>
${footerHtml(lineQr)}
<script>document.fonts.ready.then(() => {
    const main = document.querySelector('main');
    const last = main.lastElementChild.getBoundingClientRect().bottom;
    document.documentElement.dataset.free = Math.floor(main.getBoundingClientRect().bottom - last);
});</script>
</body></html>`;
}

// ─── วาดเป็นรูป ─────────────────────────────────────────────────────────────────

function findChrome() {
    const candidates = [
        process.env.CHROME_PATH,
        'C:/Program Files/Google/Chrome/Application/chrome.exe',
        'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
        'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
        '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
        '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser',
    ].filter(Boolean);
    const found = candidates.find(existsSync);
    if (!found) throw new Error('ไม่พบ Chrome / Edge (ตั้ง CHROME_PATH ให้ชี้ไปที่ไฟล์โปรแกรม)');
    return found;
}

function chrome(bin, profile, extra, url) {
    const res = spawnSync(bin, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--no-default-browser-check',
        `--user-data-dir=${profile}`, '--force-device-scale-factor=1', '--virtual-time-budget=15000', ...extra, url],
    { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, timeout: 120000 });
    if (res.error) throw res.error;
    return res.stdout || '';
}

const rows = await loadRows();
const pages = buildPages(groupProducts(rows));
if (!pages.length) throw new Error('ไม่มีสินค้าที่พร้อมขายในชีต');
await mkdir(outDir, { recursive: true });
const work = resolve(outDir, '.work');
await mkdir(work, { recursive: true });
const logo = `data:image/png;base64,${(await readFile(resolve(root, 'image', 'brand-icon.png'))).toString('base64')}`;
// QR ของ LINE ร้าน (เจ้าของให้ใช้ QR แทนการพิมพ์ไอดี LINE บนรูปเมนู)
const lineQr = `data:image/png;base64,${(await readFile(resolve(root, 'image', 'line-qr.png'))).toString('base64')}`;
const bin = findChrome();

const profile = resolve(work, 'profile');
const shoot = (url, width, height, file) => {
    chrome(bin, profile, [`--window-size=${width},${height}`, `--screenshot=${file}`], url);
    if (!existsSync(file)) throw new Error(`Chrome ไม่ได้สร้างรูป ${file}`);
};

const stories = [];
for (const [i, pg] of pages.entries()) {
    const htmlPath = resolve(work, `${pg.slug}.html`);
    await writeFile(htmlPath, pageHtml(pg, i + 1, pages.length, logo, lineQr));
    const url = pathToFileURL(htmlPath).href;
    // รอบแรกวัดความสูงจริงหลังฟอนต์โหลด รอบสองถ่ายรูปเต็มหน้าตามความสูงนั้น
    const dom = chrome(bin, profile, ['--window-size=1080,2000', '--dump-dom'], url);
    const height = Number(dom.match(/data-height="(\d+)"/)?.[1]);
    const rowHeights = dom.match(/data-rows="([\d,[\]]+)"/)?.[1];
    if (!height || !rowHeights) throw new Error(`วัดความสูงหน้า ${pg.slug} ไม่ได้ (ฟอนต์อาจโหลดไม่ทัน ลองรันใหม่)`);
    const file = resolve(outDir, `menu-${i + 1}-${pg.slug}.png`);
    shoot(url, 1080, height, file);
    const count = pg.sections.reduce((n, s) => n + s.items.length, 0);
    console.log(`${file}  (${count} รายการ, 1080x${height})`);
    const parts = storyPages(pg, JSON.parse(rowHeights));
    parts.forEach((part, k) => stories.push({ pg, part, partIndex: k + 1, partTotal: parts.length }));
}

// ชุดสตอรี่: ลบของเก่าในโฟลเดอร์ story ก่อน (จำนวนหน้าเปลี่ยนตามจำนวนสินค้า จะได้ไม่มีหน้าเก่าค้าง)
const storyDir = resolve(outDir, 'story');
await rm(storyDir, { recursive: true, force: true });
await mkdir(storyDir, { recursive: true });
for (const [i, st] of stories.entries()) {
    const name = `story-${String(i + 1).padStart(2, '0')}-${st.pg.slug}${st.partTotal > 1 ? `-${st.partIndex}` : ''}`;
    const htmlPath = resolve(work, `${name}.html`);
    await writeFile(htmlPath, storyHtml(st.pg, st.part, st.partIndex, st.partTotal, i + 1, stories.length, logo, lineQr));
    const url = pathToFileURL(htmlPath).href;
    const free = Number(chrome(bin, profile, [`--window-size=${STORY.width},${STORY.height}`, '--dump-dom'], url).match(/data-free="(-?\d+)"/)?.[1]);
    if (!(free >= 0)) throw new Error(`หน้าสตอรี่ ${name} รายการล้นหน้า (เหลือ ${free}px) ลดค่า STORY.rows แล้วรันใหม่`);
    const file = resolve(storyDir, `${name}.png`);
    shoot(url, STORY.width, STORY.height, file);
    console.log(`${file}  (${st.part.count} รายการ, ${STORY.width}x${STORY.height})`);
}
await rm(work, { recursive: true, force: true });
