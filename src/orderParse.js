// ============================================================
// อ่านข้อความแชต LINE → ข้อมูลออเดอร์ (ใช้ในหน้า admin)
// รองรับทั้งข้อความที่หน้าร้านสร้างให้ (submitOrder ใน src/main.js) และข้อความที่ลูกค้าพิมพ์เอง
// ไม่แตะ DOM ไม่ยิงเน็ต จึงทดสอบใน Node ได้ (scripts/test-order-parse.mjs)
// หลักการ: ไม่แน่ใจ = ปล่อยว่างแล้วบอกใน warnings ห้ามเดาเป็นค่าที่ดูเหมือนจริง
// ============================================================

const norm = (s) => (s == null ? '' : s.toString()).normalize('NFC').toLowerCase().replace(/[\s_\-–—·•]+/g, ' ').trim();
const toNum = (s) => Number((s || '').toString().replace(/,/g, '')) || 0;
const reEsc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** "4G", "4 กรัม", "4.0g" → 4 · ไม่ใช่น้ำหนัก → null */
export function gramsOf(size) {
    const m = norm(size).match(/^(\d+(?:\.\d+)?)\s*(?:g|gram|grams|กรัม|ก\.?)$/);
    return m ? parseFloat(m[1]) : null;
}

const PHONE = /(?:\+?66|0)[\s.-]?\d(?:[\s.-]?\d){7,8}(?!\d)/;
const MAP = /https?:\/\/(?:maps\.app\.goo\.gl|goo\.gl\/maps|(?:www\.)?google\.[a-z.]+\/maps|maps\.google\.[a-z.]+)[^\s]*/i;
const LABEL = {
    name: /^\W*(?:ชื่อ(?:ผู้รับ|ลูกค้า)?|ผู้รับ|name)\s*[:：]\s*(.+)$/i,
    nameLoose: /^\s*(?:ชื่อ(?:ผู้รับ|ลูกค้า)?|ผู้รับ)\s+((?!.*(?:อะไร|ไหน|ไหม|มั้ย|[?？])).+)$/, // ไม่มี ":" ใช้เมื่อบรรทัดนั้นไม่มีชื่อสินค้า
    address: /^\W*(?:ที่อยู่(?:จัดส่ง)?|ส่งที่|address)\s*[:：]?\s*(.+)$/i
};
const ADDRESS_HINT = /(คอนโด|ซอย|ซ\.|ถนน|ถ\.|หมู่บ้าน|อพาร์|หอพัก|โรงแรม|แขวง|เขต|สุขุมวิท|อ่อนนุช|ชั้น\s*\d|ห้อง\s*\d|condo|\bsoi\b|\broom\b|hotel|sukhumvit|on ?nut|floor)/i;

export function normalizePhone(p) {
    let d = (p || '').toString().replace(/\D/g, '');
    if (d.startsWith('66') && d.length >= 11) d = '0' + d.slice(2);
    if (d.length === 9 && !d.startsWith('0')) d = '0' + d;
    return d;
}

// ชื่อสินค้า → ขนาดทั้งหมด · alias = ชื่อเต็ม + ชื่อที่ตัดวงเล็บท้าย (เฉพาะเมื่อไม่ชนกับสินค้าอื่น)
function buildAliases(catalog) {
    const groups = new Map();
    catalog.forEach(p => {
        const k = norm(p.name);
        if (!k) return;
        if (!groups.has(k)) groups.set(k, []);
        groups.get(k).push(p);
    });
    const aliases = new Map([...groups].map(([k, v]) => [k, v]));
    const short = new Map();
    groups.forEach((v, k) => {
        const s = k.replace(/\s*\([^)]*\)\s*/g, ' ').trim();
        if (s !== k && s.length >= 4) short.set(s, short.has(s) || aliases.has(s) ? null : v);
    });
    short.forEach((v, s) => { if (v) aliases.set(s, v); });
    return [...aliases].filter(([k]) => k.length >= 3).sort((a, b) => b[0].length - a[0].length); // ชื่อยาวก่อน กัน "super boof" ไปแย่ง "ใบทริม super boof"
}

const QTY = /(?:[x×*]\s*(\d{1,2})(?!\d))|(?:(\d{1,2})\s*(?:ชิ้น|ถุง|แพ็[คก]|ซอง|อัน|ห่อ|ชุด|กระปุก|มวน|pcs?|packs?)(?![a-z]))/i;

function itemsFromLine(line, aliases, warnings) {
    let rest = norm(line);
    const found = [];
    for (const [alias, variants] of aliases) {
        const re = new RegExp(`(?<![a-z0-9])${reEsc(alias)}(?![a-z0-9])`);
        const m = rest.match(re);
        if (!m) continue;
        found.push({ at: m.index, end: m.index + alias.length, variants });
        rest = rest.slice(0, m.index) + '\u0000'.repeat(alias.length) + rest.slice(m.index + alias.length);
    }
    found.sort((a, b) => a.at - b.at);
    return found.map((f, i) => {
        // ขนาด/จำนวนของสินค้านี้ = ข้อความหลังชื่อจนถึงชื่อสินค้าถัดไป (ตัวแรกดูข้อความข้างหน้าด้วย เช่น "เอา 4g blue dream")
        let seg = rest.slice(f.end, found[i + 1]?.at);
        if (found.length === 1) seg += ' ' + rest.slice(0, f.at);
        seg = seg.replace(/\u0000/g, ' ');
        const name = f.variants[0].name.toString().trim();
        let pick = null;
        const bracket = seg.match(/\[([^\]]*)\]/);
        const gram = seg.match(/(\d+(?:\.\d+)?)\s*(?:g(?:rams?)?|กรัม|ก\.?)(?![a-zก-๙])/i);
        if (bracket) pick = f.variants.find(v => norm(v.size) === norm(bracket[1])) || null;
        if (!pick && gram) pick = f.variants.find(v => gramsOf(v.size) === parseFloat(gram[1])) || null;
        if (!pick) pick = f.variants.find(v => norm(v.size).length > 1 && gramsOf(v.size) === null && seg.includes(norm(v.size))) || null;
        const asked = bracket ? bracket[1].trim() : gram ? gram[0].trim() : '';
        if (!pick && !asked && f.variants.length === 1) pick = f.variants[0];
        if (!pick) warnings.push(asked ? `${name}: ไม่มีขนาด ${asked.toUpperCase()} ในร้าน` : `${name}: ลูกค้าไม่ได้บอกขนาด`);
        const clean = (t) => t.replace(/\u0000/g, ' ').replace(/\[[^\]]*\]/g, ' ').replace(gram ? gram[0] : '', ' ').replace(PHONE, ' ');
        const afterSize = clean(rest.slice(f.end, found[i + 1]?.at));
        const around = afterSize + (found.length === 1 ? ' | ' + clean(rest.slice(0, f.at)).replace(/^\s*\d+[.)]/, '') : ''); // ไม่นับเลขข้อ "1."
        // "1g 2 ครับ": ตัวเลขเปล่าหลังขนาดโดยไม่มีอะไรตามมา = จำนวน · ตัวเลขอื่นที่อ่านไม่ออกให้แอดมินเช็ก
        const q = around.match(QTY) || ((bracket || gram) && afterSize.match(/^\s*(\d{1,2})\s*(?:(?:นะ|ครับ|คับ|ค่ะ|คะ|จ้า|จ้ะ|ครับผม)\s*)*$/));
        if (!q && /(?<![\d.,])\d{1,2}(?![\d.,])/.test(around)) warnings.push(`${name}: มีตัวเลขที่อ่านไม่ออกว่าเป็นจำนวนหรือเปล่า เช็กจำนวนก่อนบันทึก`);
        return { name, size: pick ? (pick.size ?? '').toString().trim() : asked.toUpperCase(), price: pick ? Number(pick.price) || 0 : null, qty: q ? Math.max(1, parseInt(q[1] || q[2], 10)) : 1 };
    });
}

/**
 * @param {string} text ข้อความแชต (หลายข้อความต่อกันด้วยขึ้นบรรทัดใหม่ได้)
 * @param {{name:string,size:string,price:number}[]} catalog สินค้าในร้าน (แถวละขนาด)
 */
export function parseChatOrder(text, catalog = []) {
    const source = (text || '').toString().replace(/\r/g, '');
    const lines = source.split('\n').map(l => l.trim()).filter(Boolean);
    const out = { name: '', phone: '', address: '', mapUrl: '', items: [], shipping: null, total: null, payment: '', warnings: [] };
    const aliases = buildAliases(catalog);

    const map = source.match(MAP);
    if (map) out.mapUrl = map[0];
    // ตัดลิงก์ออกก่อนหาเบอร์: พิกัดในลิงก์แผนที่หน้าตาเหมือนเบอร์โทร
    const noLinks = (l) => l.replace(/https?:\/\/\S+/g, ' ');

    const free = [];
    const itemMap = new Map();
    lines.forEach(raw => {
        const line = noLinks(raw).trim();
        if (!line) return;
        const ph = line.match(PHONE);
        if (ph) { const n = normalizePhone(ph[0]); if (/^0\d{8,9}$/.test(n)) out.phone = n; }
        const nm = line.match(LABEL.name);
        if (nm) { out.name = nm[1].replace(PHONE, '').replace(/(?:โทร|เบอร์|tel)\W*$/i, '').trim().slice(0, 120); return; }
        const loose = line.match(LABEL.nameLoose);
        if (loose && !itemsFromLine(line, aliases, []).length) { out.name = loose[1].replace(PHONE, '').replace(/(?:โทร|เบอร์|tel)\W*$/i, '').trim().slice(0, 120); return; }
        const ad = line.match(LABEL.address);
        if (ad) { out.address = ad[1].replace(PHONE, '').replace(/(?:โทร|เบอร์|tel)\W*$/i, '').trim().slice(0, 500); return; }
        const ship = line.match(/ค่า(?:บริการจัด)?ส่ง\D{0,20}?([\d,]+)/);
        if (ship) out.shipping = toNum(ship[1]);
        const tot = line.match(/(?:ยอดรวม|รวม(?:ทั้งหมด|เป็นเงิน)?|ทั้งหมด|total)[^\d\n]{0,20}([\d,]+)/i);
        if (tot && !/^\s*(?:g\b|กรัม)/i.test(line.slice(tot.index + tot[0].length))) out.total = toNum(tot[1]) || out.total;
        if (ship || tot) return;

        // สั่งซ้ำในแชตเดียว (ข้อความเว็บ + ลูกค้าพิมพ์ทวน) นับเป็นรายการเดียว ใช้จำนวนล่าสุด
        const found = itemsFromLine(line, aliases, out.warnings);
        found.forEach(it => itemMap.set(norm(it.name) + '|' + norm(it.size), it));
        if (!found.length) free.push(line);
    });
    out.items = [...itemMap.values()];

    if (!out.address) {
        out.address = free.filter(l => ADDRESS_HINT.test(l) && !/[?？]|ไหม|มั้ย|หรือเปล่า/.test(l))
            .map(l => l.replace(PHONE, '').trim()).filter(Boolean).join(' ').slice(0, 500);
    }
    if (/(ปลายทาง|จ่ายตอนรับ|ตอนรับของ|\bcod\b)/i.test(source)) out.payment = 'เก็บเงินปลายทาง';
    else if (/(โอนแล้ว|โอนเงิน|สลิป|พร้อมเพย์|promptpay)/i.test(source)) out.payment = 'โอนเงิน';
    out.warnings = [...new Set(out.warnings)];
    return out;
}

/** แชตนี้น่าจะเป็นการสั่งซื้อไหม (ใช้เรียงกล่อง LINE ให้คนที่สั่งขึ้นก่อน) */
export function looksLikeOrder(parsed) {
    return parsed.items.length > 0 || (!!parsed.phone && !!parsed.address);
}
