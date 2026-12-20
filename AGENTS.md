# AGENTS.md — กฏการทำงานสำหรับ AI ทุกตัว

> ไฟล์นี้คือ **กติกากลาง** ของโปรเจกต์ **Siam Cannabis อ่อนนุช**
> AI ทุกตัว (Claude, Codex, Cursor, Gemini ฯลฯ) **ต้องอ่านไฟล์นี้ + `CHANGELOG.md` ก่อนเริ่มงานทุกครั้ง** และทำตามเท่านั้น
> มาตรฐานที่ใช้: [AGENTS.md](https://agents.md) · [Keep a Changelog](https://keepachangelog.com) · [SemVer](https://semver.org) · [Conventional Commits](https://www.conventionalcommits.org)

---

## 1. โปรเจกต์นี้คืออะไร (30 วินาที)
ร้านกัญชา **delivery** ย่านอ่อนนุช/สุขุมวิท — เว็บ sale page + หลังบ้าน admin
- **Frontend:** static SPA, Vite + Tailwind, ฟอนต์แบบ Apple (SF Pro/Sukhumvit Set ของเครื่อง Apple · เครื่องอื่นใช้ Inter + Noto Sans Thai), ธีมเขียวมรกต (emerald), 4 ภาษา TH/EN/中文/한국 (หน้าร้านเริ่มที่ EN ถ้ายังไม่เคยเลือก ยกเว้นเบราว์เซอร์จีน/เกาหลีได้ภาษานั้น · ข้อความที่ไม่มีใน zh/ko ใช้ EN แทน · admin เริ่มที่ TH ผ่าน `<html data-default-lang="th">`), age gate 20+
- **หน้าร้าน** `index.html` + `src/main.js` → อ่านสินค้าจาก Google Sheet **CSV** (`VITE_SHEET_CSV_URL`) ด้วย PapaParse
- **หลังบ้าน** `admin.html` + `src/adminApp.js` → อ่าน/เขียนสินค้า + ออเดอร์ผ่าน **Apps Script** (`VITE_GAS_URL`)
- **Backend:** `GoogleAppsScript.js` (เอาไปวางใน Google Apps Script ของร้าน) + Google Sheet 4 แท็บ: Products, Orders, BankAccounts, Users
- **สั่งซื้อ:** ผ่าน LINE OA (`VITE_LINE_OA_ID`)

## 2. กฏเหล็ก (ห้ามฝ่าฝืน)
1. **อ่าน `AGENTS.md` + `CHANGELOG.md` ก่อนเสมอ** แล้วจึงลงมือ
2. **ทุกการแก้ต้องบันทึกใน `CHANGELOG.md`** พร้อมป้ายผู้ทำ (ดูข้อ 3) — ไม่บันทึก = งานยังไม่เสร็จ
3. **แก้เท่าที่ขอ** โฟกัสงานเดียว diff เล็ก อย่ารื้อของที่ทำงานอยู่แล้วโดยไม่จำเป็น
4. **ห้ามเปลี่ยน `VITE_*` URL ใน`.env`** โดยไม่ได้รับอนุญาตจากเจ้าของ (ผูกกับชีต/หลังบ้านจริง)
5. **`npm run build` ต้องผ่าน** ก่อนบอกว่าเสร็จ และควรเปิด preview ยืนยันด้วยตา
6. **ตัวเลขปลอมใน dashboard (`FAKE_SALES` ใน `src/adminApp.js`) เป็นของหลังบ้านส่วนตัว** ห้ามนำไปอ้างเป็นยอดจริงกับลูกค้า
7. **ตอบ/คอมเมนต์เป็นภาษาไทย** (เจ้าของเป็นคนไทย) โค้ด/ตัวแปรเป็นอังกฤษได้
8. **รักษาแบรนด์:** ชื่อ "Siam Cannabis อ่อนนุช", ธีมเขียว, หมวดหมู่ Sativa/Indica/Hybrid/Pre-roll/อุปกรณ์

## 3. ป้ายกำกับผู้ทำ (Author Tags) — สำคัญ
ทุกบรรทัดใน `CHANGELOG.md` ต้องมีป้ายว่า **ใครทำ**:
- `[Claude]` — งานที่ Claude ทำ
- `[Codex]` — งานที่ Codex ทำ
- `[Human:Ped]` — เจ้าของแก้เอง
- เวลาแก้บั๊กของคนอื่น ให้ระบุ: `[Codex] fix: ... (บั๊กจาก [Claude])`

## 4. ขั้นตอนทุกครั้งที่แก้ (Definition of Done)
1. อ่านกฏ → เข้าใจงาน
2. แก้โค้ด (โฟกัส diff เล็ก)
3. `npm run build` ผ่าน + เปิด preview เช็คด้วยตา
4. เพิ่มบรรทัดใน `CHANGELOG.md` (หมวด Added/Changed/Fixed + ป้ายผู้ทำ + ไฟล์ที่แตะ)
5. commit ด้วย Conventional Commits: `feat: ...`, `fix: ...`, `chore: ...`, `docs: ...`
   - รูปแบบ: `<type>(scope): สรุปสั้น` เช่น `feat(admin): เพิ่มปรับราคาทุกตัว`

## 5. อย่าแตะ / ระวังพิเศษ (Guardrails)
- **`.env` เปลี่ยนแล้ว build ไม่อัปเดต** → ต้อง `rm -rf node_modules/.vite dist` แล้ว `npm run build` (Vite ฝัง env ตอน build)
- **`updateProduct` ใน GAS ลบ+เขียนแถวใหม่** → ตั้งแต่ V28 ใส่แถวใหม่กลับที่ตำแหน่งเดิม (ก่อนหน้านั้นแถวจะย้ายไปท้ายชีต) · แก้ราคา/สต๊อกหลายแถวให้ใช้ `bulkUpdate` (แก้ในแถวเดิม ไม่ลบ)
- **ข้อความจากชีต/ออเดอร์ต้องผ่าน `esc()` ก่อนใส่ `innerHTML` ในหน้า admin เสมอ** · ลิงก์ที่กดได้ใช้ `safeHref()` · ปุ่มในตารางอ้างแถวด้วย index ห้ามฝังชื่อ/สลิปลงใน `onclick`
- **หน้าร้านอ่าน CSV / admin อ่าน-เขียน GAS** → ทั้งคู่ต้องชี้ชีตเดียวกันเสมอ
- **Orders + Users อยู่คนละไฟล์กับ Products** → ไฟล์ส่วนตัว (Script Properties → `PRIVATE_SHEET_ID`) ไม่แชร์สาธารณะ เพราะเป็นข้อมูลลูกค้า · admin อ่านออเดอร์ผ่าน GAS `getOrders` (ต้องมี ADMIN_KEY) ห้ามกลับไปอ่านผ่าน CSV
- **ต้นทุนสินค้าอยู่ใน Script Properties (`cost:<ชื่อสินค้า>`)** ห้ามย้ายไปชีต Products หรือส่งออกทาง `getProducts` (เปิดสาธารณะ) · แชตลูกค้า (แท็บ `LineInbox`) เก็บได้เฉพาะในไฟล์ส่วนตัว
- **ลำดับการ์ดบนหน้าร้าน** (เจ้าของสั่ง 14 ธ.ค. 2026) อยู่ที่ `sortForStorefront()` ใน `src/catalog.js` ที่เดียว: ถูกดูมากสุด 7 วัน → ถูกใส่ตะกร้ามากสุด → ที่เหลือของใหม่ขึ้นก่อน → ใบทริม/ใต้เครื่อง/คีฟ อยู่ล่าง · หน้าร้าน (`src/main.js`) กับการ์ดที่ prerender ต้องส่ง `popular` ชุดเดียวกันเสมอ ไม่งั้นการ์ดจะสลับที่ตอนหน้าโหลด
- **คอลัมน์ชีต Products (เรียงตามนี้):** `name, size, price, note, image, tags, status, stock, sold_count, category`
- อย่า commit คีย์/ความลับใหม่ลง repo สาธารณะ

## 6. แผนผังไฟล์
| ไฟล์ | หน้าที่ |
|------|--------|
| `index.html` / `src/main.js` | หน้าร้านลูกค้า (storefront) |
| `admin.html` / `src/adminApp.js` | หลังบ้าน (ยอดขาย, จัดการสินค้า, ปรับราคา/สต๊อก, promptpay) |
| `src/insightText.js` | ข้อความไทย/อังกฤษของแท็บ Insight ในหลังบ้าน (key `admin.insight.*`) — ลงทะเบียนผ่าน `registerTranslations()` ใน `src/i18n.js` ตอนหน้า admin โหลด จึงไม่ถูกรวมในไฟล์ที่หน้าร้านโหลด |
| `src/orderParse.js` | อ่านข้อความแชต LINE → ข้อมูลออเดอร์ (ไม่แตะ DOM) · แก้แล้วรัน `node scripts/test-order-parse.mjs` |
| `strain.html` / `src/strain.js` | หน้าสายพันธุ์ (โครงเดียวใช้ทั้งหน้า static `/strain/<slug>/` และลิงก์เดิม `strain.html?s=`) |
| `src/catalog.js` | ตรรกะสินค้าที่ใช้ร่วมกันทั้งหน้าร้าน หน้าสายพันธุ์ และตอน build: จัดกลุ่มแถว CSV เป็นสินค้า, slug, จัดประเภท, `esc()`/`jsArg()` (ต้องรันใน Node ได้ ห้ามแตะ DOM/`import.meta.env`) |
| `src/strainView.js` | ของเฉพาะหน้าสายพันธุ์: ข้อความ 4 ภาษา, SEO meta/JSON-LD, HTML ของหน้า (ใช้ทั้งเบราว์เซอร์และตอน build · ข้อจำกัดเดียวกับ catalog.js) |
| `scripts/prerender.mjs` | Vite plugin: หลัง build ดึงชีตมาสร้าง `dist/strain/<slug>/index.html`, การ์ดสินค้าใน `dist/index.html`, `dist/sitemap.xml`, `dist/404.html` (**sitemap สร้างอัตโนมัติ ไม่ต้องแก้มือ** · สินค้าใหม่ในชีตจะได้หน้า static + เข้า sitemap เมื่อ deploy ครั้งถัดไป) |
| `scripts/popular.mjs` + `src/popular.json` | รายชื่อสินค้ายอดนิยม 7 วัน (ดูมากสุด / ใส่ตะกร้ามากสุด) ที่ใช้จัดลำดับการ์ด: `vite.config.js` เรียก `loadPopular()` ตอนเริ่ม build ถาม Apps Script (`getPopular`, V34+) ดึงไม่ได้ = ใช้ชุดใน `src/popular.json` · ฝังเข้าโค้ดหน้าร้านเป็น `__POPULAR__` และส่งให้ prerender · ชุดเก่ากว่า 14 วันไม่ถูกใช้ |
| `scripts/menu-images.mjs` | สร้างรูปเมนูร้านจากชีต (รูปยาวหมวดละรูป + ชุด 1080x1920 สำหรับสตอรี่) ลงโฟลเดอร์นอก repo · รันเองด้วย `node scripts/menu-images.mjs` ไม่เกี่ยวกับ build |
| `scripts/images.mjs` | ย่อรูปสินค้าจากชีตเป็น WebP ตอน build → `dist/img/<key>-480.webp` / `-960.webp` (key = hash ของ URL รูป ดู `imageKey()` ใน catalog.js) · เปลี่ยนรูปในชีตแล้วรูปย่อจะตามเมื่อ deploy ครั้งถัดไป ระหว่างนั้นเว็บใช้ URL เดิม |
| `src/config.js` | ชื่อร้าน + อ่านค่า `VITE_*` + helper LINE/ImgBB |
| `src/agegate.js` | หน้ายืนยันอายุ 20+ |
| `GoogleAppsScript.js` | โค้ดหลังบ้าน (วางใน Google Apps Script) |
| `.env` | ค่าเชื่อมต่อ (Sheet CSV, GAS, LINE, ImgBB, รหัส admin) |
| `SETUP_BACKEND.md` | คู่มือตั้งชีต + deploy Apps Script |
| `CHANGELOG.md` | ประวัติเวอร์ชัน + ใครทำอะไร |

## 7. คำสั่งที่ใช้บ่อย
```bash
npm run dev        # dev server
npm run build      # build ไป dist/  (ต้องผ่านก่อนบอกว่าเสร็จ)
npm run preview    # ดู build จริง
rm -rf node_modules/.vite dist && npm run build   # เมื่อแก้ .env แล้วไม่อัปเดต
```
รหัสผ่าน admin อยู่ที่ Apps Script → Project Settings → Script Properties → `ADMIN_KEY` (ไม่อยู่ใน `.env` แล้ว เพราะ `VITE_*` ถูกฝังลงไฟล์ JS ที่ลูกค้าโหลดได้)

---
_เวอร์ชันกฏนี้: 1.0 · ปรับปรุงกฏได้ แต่ต้องบันทึกใน CHANGELOG พร้อมป้ายผู้ทำ_
