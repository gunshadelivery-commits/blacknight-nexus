// ทดสอบตัวอ่านแชต: node scripts/test-order-parse.mjs
import assert from 'node:assert/strict';
import { parseChatOrder, gramsOf, normalizePhone } from '../src/orderParse.js';

const catalog = [
    ['Super Boof', '1G', 100], ['Super Boof', '5G', 450], ['ใบทริม SUPER BOOF', '4G', 250], ['ใบทริม SUPER BOOF', '12G', 360],
    ['Blue Dream (Hybrid)', '1G', 120], ['Blue Dream (Hybrid)', '3G', 330], ['Moon Rock ', '1G', 400], ['Beaker Bong', 'L', 900], ['Beaker Bong', 'XL', 1200]
].map(([name, size, price]) => ({ name, size, price }));
const brief = (r) => r.items.map(i => `${i.name} [${i.size}] x${i.qty}`);
const p = (t) => parseChatOrder(t, catalog);

// ข้อความที่หน้าร้านสร้าง
let r = p(`✨ ออเดอร์ใหม่! [Siam Cannabis อ่อนนุช v1.0.0]
💰 วิธีชำระ: เก็บเงินปลายทาง (จ่ายตอนรับของ)
👤 ผู้รับ: คุณเอ ทดสอบ
📞 เบอร์: 081-234-5678
🏠 ที่อยู่: คอนโด A ห้อง 101 ซอยอ่อนนุช 10

🛒 รายการ:
- SUPER BOOF [5G] x2
- ใบทริม SUPER BOOF [4G] x1
ค่าสินค้า: 1,150 บาท
ค่าบริการจัดส่ง (เริ่มต้น): 50 บาท
💰 ยอดรวมประมาณ: 1,200 บาท
(รอร้านยืนยันยอดสุดท้ายและเวลาจัดส่ง)`);
assert.deepEqual(brief(r), ['Super Boof [5G] x2', 'ใบทริม SUPER BOOF [4G] x1']);
assert.equal(r.name, 'คุณเอ ทดสอบ'); assert.equal(r.phone, '0812345678');
assert.equal(r.address, 'คอนโด A ห้อง 101 ซอยอ่อนนุช 10');
assert.equal(r.shipping, 50); assert.equal(r.total, 1200); assert.equal(r.payment, 'เก็บเงินปลายทาง');

// พิมพ์เอง
r = p('เอา blue dream 3 กรัม 2 ถุง กับ moon rock ครับ\nส่งคอนโด Life สุขุมวิท 48 ห้อง 1205\n+66 89 111 2233\nhttps://maps.app.goo.gl/AbC123\nโอนแล้วครับ');
assert.deepEqual(brief(r), ['Blue Dream (Hybrid) [3G] x2', 'Moon Rock [1G] x1']);
assert.equal(r.phone, '0891112233'); assert.equal(r.mapUrl, 'https://maps.app.goo.gl/AbC123');
assert.match(r.address, /Life สุขุมวิท 48 ห้อง 1205/); assert.equal(r.payment, 'โอนเงิน');

// ขนาดอยู่หน้าชื่อ / ขนาดตัวอักษร / ไม่บอกขนาด / ขนาดที่ไม่มี
assert.deepEqual(brief(p('ขอ 5g super boof x3')), ['Super Boof [5G] x3']);
assert.deepEqual(brief(p('beaker bong xl')), ['Beaker Bong [XL] x1']);
r = p('super boof มีไหม'); assert.equal(r.items[0].size, ''); assert.equal(r.items[0].price, null); assert.match(r.warnings[0], /ไม่ได้บอกขนาด/);
r = p('super boof 7g'); assert.equal(r.items[0].price, null); assert.match(r.warnings[0], /ไม่มีขนาด 7G/);

// พิกัดในลิงก์ไม่ใช่เบอร์ · แชตทั่วไปไม่กลายเป็นออเดอร์
r = p('ที่อยู่: ร้าน A\nhttps://www.google.com/maps?q=13.7051234567,100.6012345678');
assert.equal(r.phone, ''); assert.equal(r.address, 'ร้าน A'); assert.match(r.mapUrl, /^https:\/\/www\.google/);
r = p('สวัสดีครับ ร้านเปิดกี่โมง'); assert.deepEqual(r.items, []); assert.equal(r.address, '');
assert.deepEqual(brief(p('super boof 5g\nsuper boof 5g x2')), ['Super Boof [5G] x2']);
assert.equal(gramsOf('4 กรัม'), 4); assert.equal(gramsOf('XL'), null); assert.equal(normalizePhone('812345678'), '0812345678');
// จำนวนเป็นตัวเลขเปล่า · ชื่อไม่มี ":"
r = p('เอา super boof 1g 2 ครับ\nชื่อ บีม สุขใจ\nโทร 091-234-5678');
assert.deepEqual(brief(r), ['Super Boof [1G] x2']); assert.equal(r.name, 'บีม สุขใจ'); assert.deepEqual(r.warnings, []);
r = p('super boof 1g ส่ง 2 ทุ่ม'); assert.equal(r.items[0].qty, 1); assert.match(r.warnings[0], /เช็กจำนวน/);
r = p('1. super boof 1g'); assert.deepEqual(brief(r), ['Super Boof [1G] x1']); assert.deepEqual(r.warnings, []);
assert.match(p('เอา 2 super boof 1g').warnings[0], /เช็กจำนวน/);
assert.equal(p('ชื่อ อะไรครับ').name, ''); assert.deepEqual(p('moon rock').warnings, []);
console.log('order-parse: ผ่านทุกข้อ');
