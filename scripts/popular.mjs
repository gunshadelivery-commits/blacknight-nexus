// รายการสินค้ายอดนิยม (ดูมากสุด / ใส่ตะกร้ามากสุด ช่วง 7 วัน) ที่หน้าร้านใช้จัดลำดับการ์ด
//
// ตอน build: ถาม Apps Script (คำสั่งสาธารณะ getPopular, V34+) ซึ่งอ่านจาก GA4 ชุดเดียวกับแท็บ Insight
// ดึงไม่ได้ (Apps Script ยังไม่ใช่ V34 / GA4 ตอบช้า / ไม่มี VITE_GAS_URL) = ใช้ชุดที่เก็บไว้ใน src/popular.json
// ชุดที่เก่ากว่า 14 วัน หน้าร้านจะไม่ใช้เอง (ดู popularOrder ใน src/catalog.js) จึงไม่มีอันดับเก่าค้างบนหน้าร้าน
//
// ได้มาแค่ "ชื่อสินค้า" เรียงตามอันดับ ไม่มีตัวเลขยอดดู · ชื่อใช้เทียบกับสินค้าในชีตเท่านั้น ไม่ถูกวาดลงหน้าเว็บ
import { readFile } from 'node:fs/promises';

const SEED = new URL('../src/popular.json', import.meta.url);
const names = list => (Array.isArray(list) ? list : []).map(n => String(n).trim().slice(0, 100)).filter(Boolean).slice(0, 10);

export async function loadPopular(gasUrl) {
    const seed = JSON.parse(await readFile(SEED, 'utf8'));
    const fallback = why => {
        console.warn(`[popular] ${why} — ใช้รายการที่เก็บไว้ใน src/popular.json (${seed.updated})`);
        return seed;
    };
    if (!gasUrl) return fallback('ไม่มี VITE_GAS_URL');
    try {
        const res = await fetch(`${gasUrl}${gasUrl.includes('?') ? '&' : '?'}action=getPopular&t=${Date.now()}`, { signal: AbortSignal.timeout(25000) });
        const data = await res.json();
        const viewed = names(data && data.viewed);
        const carted = names(data && data.carted);
        if (!data || data.result !== 'success' || !(viewed.length || carted.length)) {
            return fallback(`Apps Script ยังไม่ส่งรายการยอดนิยม (${(data && data.error) || 'ไม่มีข้อมูล'})`);
        }
        const updated = /^\d{4}-\d{2}-\d{2}/.test(data.updated || '') ? data.updated.slice(0, 10) : new Date().toISOString().slice(0, 10);
        console.log(`[popular] ใช้ยอด 7 วันล่าสุดจาก GA4 (${updated}): ดูมากสุด ${viewed.length} ตัว · ใส่ตะกร้ามากสุด ${carted.length} ตัว`);
        return { range: '7d', updated, viewed, carted };
    } catch (err) {
        return fallback(`ดึงจาก Apps Script ไม่สำเร็จ (${err.message})`);
    }
}
