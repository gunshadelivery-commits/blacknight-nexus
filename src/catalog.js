// ตรรกะสินค้าที่ใช้ร่วมกันระหว่างหน้าร้าน (main.js), หน้าสายพันธุ์ (strain.js) และตัว prerender ตอน build (scripts/prerender.mjs)
// ไฟล์นี้ต้องรันใน Node ได้ด้วย: ห้ามแตะ DOM และห้าม import config.js (ใช้ import.meta.env ซึ่งไม่มีใน Node)
// ส่วนที่ใช้เฉพาะหน้าสายพันธุ์ (ข้อความ SEO, HTML ของหน้า) อยู่ที่ src/strainView.js เพื่อไม่ให้หน้าแรกต้องโหลดไปด้วย

export const SITE_URL = 'https://blacknight69.com';

export function esc(value = '') {
    return String(value).replace(/[&<>"']/g, c => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;',
    }[c]));
}

// ข้อความที่จะฝังเป็น argument ใน onclick="fn(...)" — JSON ก่อนแล้วค่อย escape เป็น HTML
// (ชื่อสินค้าที่มี ' " < > จะไม่ทำให้ปุ่มพังหรือกลายเป็นโค้ด)
export function jsArg(value = '') {
    return esc(JSON.stringify(String(value)));
}

// ─── รูปสินค้าที่ย่อตอน build (scripts/images.mjs) ───────────────────────────────

export const IMAGE_SIZES = { card: 480, full: 960 };

// ชื่อไฟล์ของรูปที่ย่อแล้ว: hash (FNV-1a 32 บิต) ของ URL ต้นฉบับ — คำนวณได้ทั้งตอน build และในเบราว์เซอร์
export function imageKey(src = '') {
    let h = 0x811c9dc5;
    for (let i = 0; i < src.length; i++) {
        h ^= src.charCodeAt(i);
        h = Math.imul(h, 0x01000193);
    }
    return (h >>> 0).toString(16).padStart(8, '0');
}

// built = Set ของ key ที่ build ล่าสุดย่อไว้ · รูปที่ไม่อยู่ในนั้น (สินค้าใหม่หลัง build) ใช้ URL เดิม
export function optimizedImage(src, size, built) {
    if (!src || !built || !built.has(imageKey(src))) return src;
    return `/img/${imageKey(src)}-${size}.webp`;
}

// หน้าเว็บที่ prerender แล้วมี <script>window.__imgKeys="k1,k2"</script> บอกว่ารูปไหนย่อไว้
export function parseImageKeys(value) {
    return new Set(String(value || '').split(',').filter(Boolean));
}

// ─── slug ────────────────────────────────────────────────────────────────────

// เก็บตัวอักษรทุกภาษา (รวมไทย) เพื่อให้สินค้าชื่อไทยมี URL ของตัวเอง
export function toSlug(name = '') {
    return String(name).toLowerCase().trim()
        .replace(/\s+/g, '-')
        .replace(/[^\p{L}\p{M}\p{N}-]/gu, '')
        .replace(/-+/g, '-')
        .replace(/^-|-$/g, '');
}

// slug รุ่นเก่า (ASCII ล้วน) — ใช้จับคู่ลิงก์เดิมที่ Google/ลูกค้าเคยเก็บไว้
export function legacySlug(name = '') {
    return String(name).toLowerCase()
        .replace(/\s+/g, '-')
        .replace(/[^a-z0-9-]/g, '')
        .replace(/-+/g, '-')
        .replace(/^-|-$/g, '');
}

// ชื่อซ้ำ slug กัน (เช่น "KING JUICE" กับ "👑King Juice") ตัวหลังได้ -2, -3 ตามลำดับแถวในชีต
export function assignSlugs(products) {
    const used = new Map();
    products.forEach(p => {
        const base = toSlug(p.name);
        if (!base) { p.slug = ''; return; }
        const n = (used.get(base) || 0) + 1;
        used.set(base, n);
        p.slug = n === 1 ? base : `${base}-${n}`;
    });
    return products;
}

export function strainPath(slug) {
    if (!slug) return '/';
    return `/strain/${encodeURIComponent(slug)}/`;
}

export function strainUrl(slug) {
    return `${SITE_URL}/strain/${encodeURIComponent(slug)}/`;
}

export function findBySlug(products, rawSlug = '') {
    let slug = rawSlug;
    try { slug = decodeURIComponent(rawSlug); } catch { /* ใช้ค่าดิบ */ }
    slug = slug.trim().toLowerCase();
    if (!slug) return null;
    const asName = slug.replace(/-/g, ' ').trim();
    const trimmed = slug.replace(/-+/g, '-').replace(/^-|-$/g, '');
    return products.find(p => p.slug === slug)
        || products.find(p => p.slug === trimmed)
        || products.find(p => legacySlug(p.name) === trimmed)
        || products.find(p => p.name.trim().toLowerCase() === asName)
        || null;
}

// ─── จัดประเภท ────────────────────────────────────────────────────────────────

const has = (text, words) => words.some(w => text.includes(w));

export function classifyType(name = '', tags = []) {
    // รวมชื่อสินค้า + แท็ก (คอลัมน์ tags ในชีตมักระบุสายพันธุ์ เช่น "ไฮบริด (Hybrid) 50/50")
    const n = (name + ' ' + (Array.isArray(tags) ? tags.join(' ') : tags)).toLowerCase();
    if (has(n, ['น้ำท่อม', 'ท่อมมี่', 'โยเกิร์ต', 'น้ำผลไม้', 'เครื่องดื่ม', 'drink', 'juice'])) return 'เครื่องดื่ม';
    // อุปกรณ์ต้องเช็คก่อนสายพันธุ์
    if (has(n, ['บอง', 'บ้อง', 'bong', 'กระดาษ', 'paper', 'rolling', 'เครื่องบด', 'grinder', 'ที่บด', 'ไฟแช็ก', 'lighter', 'อุปกรณ์', 'pipe', 'ที่สูบ', 'ถาด', 'tray'])) return 'อุปกรณ์';
    if (has(n, ['pre-roll', 'preroll', 'pre roll', 'พรีโรล', 'มวนสำเร็จ', 'joint'])) return 'Pre-roll';
    const sativa = has(n, ['sativa', 'ซาติวา', 'ซาทิวา', 'ซาไทวา', 'เซทีวา']);
    const indica = has(n, ['indica', 'อินดิก้า', 'อินดิกา', 'อินดิ']);
    // Hybrid: ระบุตรงๆ หรือมีทั้ง sativa และ indica ในสายพันธุ์เดียว (เช่น "Indica 70% Sativa 30")
    if (has(n, ['hybrid', 'ไฮบริด', 'ไฮบริค', 'ผสม']) || (sativa && indica)) return 'Hybrid';
    if (sativa) return 'Sativa';
    if (indica) return 'Indica';
    // fallback จากเอฟเฟกต์ใน tags สำหรับแถวที่ยังไม่ได้ใส่ category ในชีต
    if (has(n, ['ตื่นตัว', 'สดชื่น', 'โฟกัส', 'focus', 'energetic', 'energy'])) return 'Sativa';
    if (has(n, ['ง่วง', 'ลงตา', 'หนักตา', 'พักผ่อน', 'ผ่อนคลาย', 'relax', 'sleep'])) return 'Indica';
    // สินค้าที่ไม่ใช่อุปกรณ์/พรีโรลในร้านนี้เป็นดอก จึงใช้ Hybrid เป็นค่ากลาง
    return 'Hybrid';
}

// ดอก/ใบทริมที่ชีตใส่หมวดเป็น flower / trim: หาสาย (Sativa/Indica/Hybrid) จากชื่อ+แท็ก ให้ขึ้นในแท็บสายพันธุ์ของหน้าร้านได้
// (เดิมสินค้ากลุ่มนี้เห็นได้เฉพาะแท็บ "ทั้งหมด")
export function strainFamily(aiType = '', name = '', tags = []) {
    const t = String(aiType).trim().toLowerCase();
    if (t === 'sativa') return 'Sativa';
    if (t === 'indica') return 'Indica';
    if (t === 'hybrid') return 'Hybrid';
    if (t === 'flower' || t === 'trim') {
        const guess = classifyType(name, tags);
        return ['Sativa', 'Indica', 'Hybrid'].includes(guess) ? guess : '';
    }
    return '';
}

export function isAccessory(type = '') {
    const t = type.toLowerCase();
    return t.includes('อุปกรณ์') || t.includes('accessor') || t === 'อื่นๆ';
}

export function isDrinkType(type = '') {
    return type === 'เครื่องดื่ม';
}

export function getPerfectFor(type = '') {
    const t = type.toLowerCase();
    if (t.includes('pre-roll') || t.includes('preroll')) return ['SMOOTH SMOKE', 'CONVENIENT', 'SOCIAL'];
    if (t === 'sativa') return ['ENERGY & FOCUS', 'CREATIVITY', 'DAYTIME USE'];
    if (t === 'indica') return ['DEEP RELAX', 'SLEEP SUPPORT', 'BODY RELIEF'];
    return ['BALANCE', 'EUPHORIA', 'SOCIAL EASE'];
}

// ป้าย "Perfect For" บนการ์ดสินค้าหน้าร้าน (ฉบับสั้น)
export function getCardPerfectFor(aiType, tags = []) {
    const type = (aiType || '').toLowerCase();
    const tagStr = tags.join(' ').toLowerCase();
    if (type.includes('pre-roll') || type.includes('preroll')) return ['SMOOTH', 'CONVENIENT', 'SOCIAL'];
    if (type === 'sativa') return ['ENERGY', 'CREATIVITY', 'FOCUS'];
    if (type === 'indica') return ['RELAX', 'SLEEP', 'BODY RELIEF'];
    if (type === 'hybrid') return ['BALANCE', 'EUPHORIA', 'SOCIAL'];
    if (tagStr.includes('ตื่นตัว') || tagStr.includes('focus') || tagStr.includes('energetic')) return ['ENERGY', 'CREATIVITY', 'FOCUS'];
    if (tagStr.includes('ผ่อนคลาย') || tagStr.includes('relax') || tagStr.includes('sleep')) return ['RELAX', 'CHILL', 'BODY RELIEF'];
    return ['BALANCE', 'EUPHORIA', 'SOCIAL'];
}

export function isPremiumProduct(product) {
    const hasPremiumTag = product.tags && product.tags.some(t =>
        ['premium', 'พรีเมียม', 'luxury', 'brand', 'branded'].includes(t.toLowerCase())
    );
    // ใบทริม/ใต้เครื่อง/คีฟ ราคาถึง 1,200 ได้เพราะเป็นแพ็ก 50–100G ไม่ใช่เพราะเป็นของคัดเกรด จึงไม่นับจากราคา
    const highPrice = !isTrimProduct(product) && product.variants && product.variants.some(v => v.price >= 1200);
    return hasPremiumTag || highPrice;
}

// ─── หน้าหมวดสินค้า ────────────────────────────────────────────────────────────
// หน้าที่สร้างตอน build (scripts/prerender.mjs): /sativa/ /indica/ /hybrid/ /trim/ /pre-roll/ /accessories/
// แต่ละหน้าคือหน้าร้านเต็ม (สั่งซื้อได้) ที่เปิดมาอยู่ในหมวดนั้น มี title/H1/รายการสินค้าของตัวเองให้ Google เก็บ
// หมวด "ใบทริม" ของหน้าร้าน: ใบทริม งานใต้เครื่อง และคีฟ (ของแพ็กใหญ่ราคาต่อกรัมต่ำ)
// ชีตใส่ของกลุ่มนี้ไว้หลายแบบ: category = trim · ชื่อขึ้นต้นว่า ใบทริม / ใต้เครื่อง / KIEF · หรือมีแท็ก ใบทริม / ใต้เครื่อง / คีฟ
export const TRIM_CATEGORY = 'ใบทริม';
const TRIM_WORDS = /ทริม|ใต้เครื่อง|คีฟ|\bkief\b|\btrim\b/i;

export function isTrimProduct(product = {}) {
    if (String(product.aiType || '').trim().toLowerCase() === 'trim') return true;
    return TRIM_WORDS.test(product.name || '') || (product.tags || []).some(tag => TRIM_WORDS.test(tag));
}

export const CATEGORY_PAGES = [
    { slug: 'sativa', category: 'Sativa', label: 'Sativa' },
    { slug: 'indica', category: 'Indica', label: 'Indica' },
    { slug: 'hybrid', category: 'Hybrid', label: 'Hybrid' },
    { slug: 'trim', category: TRIM_CATEGORY, label: 'ใบทริม' },
    { slug: 'pre-roll', category: 'Pre-roll', label: 'Pre-roll' },
    { slug: 'accessories', category: 'อุปกรณ์', label: 'Accessories' },
];

// กติกาเดียวกับแท็บหมวดในหน้าร้าน (src/main.js)
// ใบทริมอยู่ได้สองแท็บ: แท็บ "ใบทริม" และแท็บสายพันธุ์ของตัวเอง (Sativa/Indica/Hybrid)
export function inCategory(product, category) {
    if (category === TRIM_CATEGORY) return isTrimProduct(product);
    return product.aiType === category || product.family === category;
}

// หน้าหมวดของสินค้าชิ้นนี้ (ใบทริมก่อน แล้วดูประเภทสินค้า แล้วค่อยดูสายพันธุ์) · ไม่มี = null
export function categoryPageFor(product) {
    return (isTrimProduct(product) && CATEGORY_PAGES.find(c => c.category === TRIM_CATEGORY))
        || CATEGORY_PAGES.find(c => product.aiType === c.category)
        || CATEGORY_PAGES.find(c => product.family === c.category)
        || null;
}

// ─── ของที่เสนอให้หยิบเพิ่มในตะกร้า ─────────────────────────────────────────────
// อุปกรณ์ที่มีของและยังไม่อยู่ในตะกร้า เรียงราคาถูกก่อน (หยิบเพิ่มง่าย) · เสนอเฉพาะเมื่อในตะกร้ามีของที่ไม่ใช่อุปกรณ์
export function cartAddOns(products = [], cart = [], limit = 3) {
    if (!cart.length || cart.every(item => isAccessory(item.category || ''))) return [];
    const inCart = new Set(cart.map(item => item.name));
    return products
        .filter(p => isAccessory(p.aiType || '') && !p.isDrink && !inCart.has(p.name) && !isSoldOut(p))
        .map(p => ({ product: p, index: firstAvailableIndex(p) }))
        .filter(({ product, index }) => product.variants[index] && product.variants[index].stock > 0 && product.variants[index].price > 0)
        .sort((a, b) => a.product.variants[a.index].price - b.product.variants[b.index].price)
        .slice(0, limit);
}

// ─── ราคาปกติ (ขีดฆ่า) และส่วนลดแพ็กใหญ่ ──────────────────────────────────────────
// ราคาปกติใส่เป็นแท็กในคอลัมน์ tags ของแถวนั้น เช่น "ปกติ 1200" (หรือ "ราคาปกติ 1200" / "was 1200")
// ใช้แท็กแทนคอลัมน์ใหม่ เพราะหลังบ้านเขียนแถวสินค้าทับทีละ 10 คอลัมน์ คอลัมน์ที่ 11 จะหายตอนแก้สินค้า
// ต้องเป็นราคาที่ร้านขายจริง (ก่อนหรือหลังช่วงโปร) เท่านั้น ห้ามใส่ราคาที่ไม่เคยขาย: เป็นโฆษณาเกินจริง
const REGULAR_PRICE_TAG = /^(?:ราคาปกติ|ปกติ|was|regular)\s*:?\s*([\d,]+(?:\.\d+)?)\s*(?:฿|บาท|thb)?$/i;

export function isRegularPriceTag(tag = '') {
    return REGULAR_PRICE_TAG.test(String(tag).trim());
}

export function regularPriceFromTags(tags = [], price = 0) {
    for (const tag of tags) {
        const m = String(tag).trim().match(REGULAR_PRICE_TAG);
        if (!m) continue;
        const value = parseFloat(m[1].replace(/,/g, ''));
        // ราคาปกติต้องสูงกว่าราคาขายจริง ไม่งั้นไม่แสดง
        return value > price ? value : null;
    }
    return null;
}

export function discountPercent(variant) {
    if (!variant || !variant.originalPrice || !variant.price) return 0;
    return Math.round((1 - variant.price / variant.originalPrice) * 100);
}

// จำนวนหน่วยของขนาด: "10G" → 10, "3 ขวด" → 3 · อ่านไม่ออกคืน 0
function sizeQuantity(size = '') {
    const m = String(size).trim().match(/^([\d.]+)\s*(g|กรัม|ขวด|ชิ้น|เล่ม|มวน)?/i);
    return m ? parseFloat(m[1]) || 0 : 0;
}

// แพ็กใหญ่ถูกกว่าขนาดเล็กสุดกี่ % ต่อหน่วย (คิดจากราคาจริงในชีต) · น้อยกว่า 5% ไม่แสดง
export function bulkSavingPercent(product, variant) {
    const sized = (product.variants || []).map(v => ({ v, q: sizeQuantity(v.size) })).filter(x => x.q > 0 && x.v.price > 0);
    if (sized.length < 2) return 0;
    const base = sized.reduce((a, b) => (b.q < a.q ? b : a));
    const current = sized.find(x => x.v === variant);
    if (!current || current.q <= base.q) return 0;
    const saving = Math.round((1 - (current.v.price / current.q) / (base.v.price / base.q)) * 100);
    return saving >= 5 ? saving : 0;
}

// ─── แปลงแถว CSV เป็นสินค้า ─────────────────────────────────────────────────────
// คอลัมน์ชีต: name, size, price, note, image, tags, status, stock, sold_count, category

// ลิงก์ CSV ของชีตตอบเป็นอย่างอื่นได้ (หน้า error/หน้า login ของ Google เป็น HTML, ไฟล์ว่าง, โดนจำกัดความถี่)
// ต้องเช็คหัวคอลัมน์ก่อนใช้ทุกครั้ง: ถ้าเอาข้อความพวกนั้นมาอ่านเป็นสินค้า หน้าเว็บจะเข้าใจว่า "ไม่มีสินค้านี้แล้ว"
export function isCatalogCsv(text) {
    return typeof text === 'string' && /^\uFEFF?\s*"?name"?\s*,/i.test(text);
}

export function groupProducts(rows) {
    const grouped = {};
    rows.slice(1).forEach(row => {
        const name = row[0];
        if (!name || !String(name).trim()) return;
        const key = String(name).trim().toLowerCase();
        if (!grouped[key]) {
            const tags = (row[5] || '').toString().split(',').map(t => t.trim()).filter(Boolean).filter(t => !isRegularPriceTag(t));
            // รูปในชีตที่เป็นชื่อไฟล์เฉยๆ (เช่น sluricane.jpg) อยู่ที่ root ของเว็บ: ทำเป็น path เต็มให้ใช้ได้จาก /strain/<slug>/
            let images = (row[4] || '').toString().split(',').map(i => i.trim()).filter(Boolean)
                .map(i => (/^(https?:|data:|\/)/i.test(i) ? i : `/${i}`));
            if (!images.length) images = [''];
            images = images.slice(0, 6);
            const aiType = (row[9] && row[9].toString().trim()) || classifyType(name, tags);
            grouped[key] = {
                name: String(name),
                note: row[3] || '',
                image: images[0],
                images,
                tags,
                status: (row[6] || '').toString().trim().toLowerCase(),
                variants: [],
                totalSold: 0,
                aiType,
                family: strainFamily(aiType, name, tags),
                isDrink: isDrinkType(aiType),
            };
        }
        const size = row[1] || 'Standard';
        const sold = parseInt(row[8]) || 0;
        const price = parseFloat(row[2]) || 0;
        const rowTags = (row[5] || '').toString().split(',').map(t => t.trim()).filter(Boolean);
        const variant = { size, price, stock: parseInt(row[7]) || 0, sold_count: sold, originalPrice: regularPriceFromTags(rowTags, price) };
        // ชื่อ+ขนาดซ้ำในชีต: แถวล่างทับแถวบน
        const existingIdx = grouped[key].variants.findIndex(v => v.size === size);
        if (existingIdx >= 0) grouped[key].variants[existingIdx] = variant;
        else grouped[key].variants.push(variant);
        grouped[key].totalSold += sold;
    });
    return assignSlugs(Object.values(grouped));
}

// ขนาดที่เลือกไว้ให้ตอนเปิด: ขนาดแรกที่ยังมีของ (ถ้าหมดทุกขนาดใช้ขนาดแรก)
export function firstAvailableIndex(p) {
    const idx = (p.variants || []).findIndex(v => v.stock > 0);
    return idx >= 0 ? idx : 0;
}

export function isSoldOut(p) {
    return ['หมด', 'sold out', '0'].includes(p.status) || p.variants.every(v => v.stock <= 0);
}

// ─── ลำดับสินค้าบนหน้าร้าน ─────────────────────────────────────────────────────
// เจ้าของสั่ง 14 ธ.ค. 2026: "ใบ TRIM และ KIEF อยู่ล่างๆ · ด้านบนให้แสดงสินค้าที่ถูกดูมากที่สุด 7 วัน และตามด้วยสินค้าที่ถูกใส่ตะกร้ามากที่สุด"
//   1) สินค้าที่ถูกดูมากสุด 7 วัน ตามอันดับ   2) สินค้าที่ถูกใส่ตะกร้ามากสุด (ตัวที่ยังไม่อยู่ในข้อ 1)
//   3) ที่เหลือ ของที่เพิ่มล่าสุดขึ้นก่อน (กติกาเดิม 16 พ.ย. 2026)   4) ใบทริม / ใต้เครื่อง / คีฟ ที่ไม่ติดอันดับ อยู่ท้ายสุด
// อันดับมาจาก GA4 (ดู scripts/popular.mjs) เป็นชื่อสินค้าอย่างเดียว · ของหมดไม่ถูกดันขึ้นบน · ไม่มีอันดับ/อันดับเก่าเกิน 14 วัน = ข้ามข้อ 1-2
const POPULAR_MAX_AGE_DAYS = 14;
const nameKey = name => String(name || '').trim().replace(/\s+/g, ' ').toLowerCase();

export function popularOrder(popular, now = Date.now()) {
    if (!popular || !popular.updated) return [];
    const ageDays = (now - Date.parse(popular.updated)) / 86400000;
    if (!(ageDays <= POPULAR_MAX_AGE_DAYS)) return [];
    return [...new Set([...(popular.viewed || []), ...(popular.carted || [])].map(nameKey).filter(Boolean))];
}

// "ของที่เพิ่มล่าสุดขึ้นก่อน": สินค้าใหม่ต่อท้ายชีตเสมอ (หลังบ้าน/GAS แก้แถวในที่เดิม ไม่ย้ายแถว) จึงใช้ตำแหน่งแถวแรกของสินค้าในชีตเป็นลำดับการเพิ่ม
// groupProducts() คืนสินค้าตามลำดับแถวแรกที่เจอ → กลับลำดับ = ใหม่สุดก่อน · เพิ่มขนาดใหม่ให้สินค้าเดิมไม่ทำให้สินค้านั้นเด้งขึ้น
// สินค้าที่ติดอันดับจะถูกติดธง isPopular = true (การ์ดใช้แสดงป้าย "ยอดนิยม")
export function sortForStorefront(products, popular = null) {
    const newest = [...products].reverse();
    const byName = new Map(newest.map(p => [nameKey(p.name), p]));
    const top = popularOrder(popular).map(key => byName.get(key)).filter(p => p && !isSoldOut(p));
    const promoted = new Set(top);
    promoted.forEach(p => { p.isPopular = true; });
    const rest = newest.filter(p => !promoted.has(p));
    return [...promoted, ...rest.filter(p => !isTrimProduct(p)), ...rest.filter(p => isTrimProduct(p))];
}
