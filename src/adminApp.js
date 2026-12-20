import './style.css';
import Chart from 'chart.js/auto';
import { SHEET_CSV_URL as PRODUCTS_CSV_URL, GAS_URL, SHOP_NAME, SHOP_VERSION, getImgbbUploadUrl } from './config.js';

// แนบรหัสแอดมินไปกับทุกคำสั่งที่ต้องใช้สิทธิ์ (GAS จะตอบ UNAUTHORIZED ถ้าไม่มี)
// เก็บใน sessionStorage: ปิดแท็บแล้วหลุดเอง และไม่ถูกฝังในไฟล์ JS ที่ลูกค้าโหลด
const withAdminKey = (payload) =>
    JSON.stringify({ ...payload, adminKey: sessionStorage.getItem('adminKey') || '' });
import { getLanguage, initI18n, registerTranslations, t } from './i18n.js';
import { INSIGHT_TEXT } from './insightText.js';
import { parseChatOrder, looksLikeOrder, gramsOf, normalizePhone } from './orderParse.js';

// ข้อความจากชีต/ลูกค้าต้องผ่าน esc() ก่อนใส่ลง innerHTML เสมอ
// ออเดอร์มาจากหน้าร้านสาธารณะ ใครก็พิมพ์ HTML/สคริปต์มาในช่องชื่อหรือที่อยู่ได้ และหน้านี้ถือรหัสแอดมินอยู่
const esc = (s) => (s == null ? "" : s.toString())
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
// ลิงก์ที่กดได้ต้องเป็น http(s) เท่านั้น (กัน javascript: ในช่องสลิป)
const safeHref = (u) => { const v = (u || "").toString().trim(); return /^https?:\/\//i.test(v) ? esc(v) : ""; };

let rawOrders = [];
let rawProducts = [];
let salesChart = null;
let isEditMode = false;
let currentPage = 1; // หน้าปัจจุบันของออเดอร์
const ITEMS_PER_PAGE = 10;
let originalVariants = [];
let oldProductName = "";

// --- CUSTOM UI: TOAST ---
function showToast(message, type = 'success') {
    const container = document.getElementById('toast-container');
    const toast = document.createElement('div');
    toast.className = `toast ${type}`;
    const span = document.createElement('span');
    span.textContent = message; // ข้อความ error อาจมีข้อมูลจากภายนอก ห้ามตีความเป็น HTML
    toast.appendChild(span);
    container.appendChild(toast);
    setTimeout(() => {
        toast.classList.add('hide');
        setTimeout(() => toast.remove(), 300);
    }, 3000);
}

// --- CUSTOM UI: CONFIRM MODAL ---
function customConfirm(title, message, icon = '') {
    return new Promise((resolve) => {
        const modal = document.getElementById('confirmModal');
        document.getElementById('confirmTitle').innerText = title;
        document.getElementById('confirmMsg').innerText = message;
        document.getElementById('confirmIcon').innerText = icon;
        modal.classList.remove('hidden');

        const cleanup = (val) => {
            modal.classList.add('hidden');
            document.getElementById('confirmOk').removeEventListener('click', okHandler);
            document.getElementById('confirmCancel').removeEventListener('click', cancelHandler);
            resolve(val);
        };

        const okHandler = () => cleanup(true);
        const cancelHandler = () => cleanup(false);

        document.getElementById('confirmOk').addEventListener('click', okHandler);
        document.getElementById('confirmCancel').addEventListener('click', cancelHandler);
    });
}

// --- VARIANT MANAGEMENT ---
function addVariant(size="", price="", stock=0, sold=0, cost="") {
    const row = document.createElement('div');
    row.className = 'variant-row flex items-center gap-2 animate-in fade-in slide-in-from-top-1 bg-slate-50 p-3 rounded-2xl border border-slate-100';
    row.innerHTML = `
        <div class="w-20">
            <label class="text-[10px] text-slate-400 font-bold uppercase">รุ่น/ขนาด</label>
            <div class="relative mt-1">
                <input type="text" placeholder="เช่น XL" value="${esc(size)}" class="v-size w-full border rounded-lg px-2 py-1.5 text-xs focus:ring-1 focus:ring-indigo-500 outline-none">
            </div>
        </div>
        <div class="w-16">
            <label class="text-[10px] text-slate-400 font-bold uppercase">ราคา</label>
            <input type="number" placeholder="฿" value="${esc(price)}" class="v-price w-full border rounded-lg px-2 py-1.5 mt-1 text-xs focus:ring-1 focus:ring-indigo-500 outline-none">
        </div>
        <div class="w-20">
            <label class="text-[10px] text-slate-400 font-bold uppercase">ต้นทุน</label>
            <input type="number" min="0" step="any" placeholder="฿" value="${esc(cost)}" ${extras ? '' : 'disabled title="ต้องอัปเดต Apps Script เป็น V35"'} class="v-cost w-full border rounded-lg px-2 py-1.5 mt-1 text-xs focus:ring-1 focus:ring-indigo-500 outline-none disabled:opacity-50">
        </div>
        <div class="w-16">
            <label class="text-[10px] text-slate-400 font-bold uppercase">คลัง</label>
            <input type="number" placeholder="ชิ้น" value="${esc(stock)}" class="v-stock w-full border rounded-lg px-2 py-1.5 mt-1 text-xs focus:ring-1 focus:ring-indigo-500 outline-none">
        </div>
        <div class="w-16">
            <label class="text-[10px] text-slate-400 font-bold uppercase">ขายแล้ว</label>
            <input type="number" placeholder="ชิ้น" value="${esc(sold)}" class="v-sold w-full border rounded-lg px-2 py-1.5 mt-1 text-xs focus:ring-1 focus:ring-indigo-500 outline-none">
        </div>
        <button type="button" onclick="removeVariant(this)" class="mt-4 p-1 text-red-300 hover:text-red-500">
            <svg class="w-4 h-4" fill="currentColor" viewBox="0 0 20 20"><path fill-rule="evenodd" d="M9 2a1 1 0 00-.894.553L7.382 4H4a1 1 0 000 2v10a2 2 0 002 2h8a2 2 0 002-2V6a1 1 0 100-2h-3.382l-.724-1.447A1 1 0 0011 2H9zM7 8a1 1 0 012 0v6a1 1 0 11-2 0V8zm5-1a1 1 0 00-1 1v6a1 1 0 102 0V8a1 1 0 00-1-1z" clip-rule="evenodd"></path></svg>
        </button>
        <p class="v-margin"></p>`;
    const showMargin = () => {
        const price = Number(row.querySelector('.v-price').value), c = Number(row.querySelector('.v-cost').value);
        row.querySelector('.v-margin').textContent = price > 0 && c > 0 ? `กำไร ${(price - c).toLocaleString()} ฿ (${Math.round((price - c) / price * 100)}%)` : '';
    };
    row.addEventListener('input', showMargin);
    showMargin();
    document.getElementById('variantContainer').appendChild(row);
}
function removeVariant(btn) {
    const rows = document.querySelectorAll('.variant-row');
    if (rows.length > 1) btn.closest('.variant-row').remove();
    else alert("ต้องมีอย่างน้อยหนึ่งตัวเลือกราคา");
}

// --- IMAGE COMPRESSION ---
function compressImage(file, maxWidth = 1000, quality = 0.8) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader(); reader.readAsDataURL(file);
        reader.onload = e => {
            const img = new Image(); img.src = e.target.result;
            img.onload = () => {
                const canvas = document.createElement('canvas');
                let width = img.width, height = img.height;
                if (width > maxWidth) { height = Math.round((height * maxWidth) / width); width = maxWidth; }
                canvas.width = width; canvas.height = height;
                canvas.getContext('2d').drawImage(img, 0, 0, width, height);
                canvas.toBlob(blob => { resolve(new File([blob], file.name.replace(/\.[^/.]+$/, "") + ".webp", { type: 'image/webp' })); }, 'image/webp', quality);
            };
        };
        reader.onerror = reject;
    });
}

// --- TAB SYSTEM ---
function switchTab(tabId) {
    if (staff) tabId = 'orders';
    document.querySelectorAll('main').forEach(m => m.classList.add('hidden'));
    const viewEl = document.getElementById('view-' + tabId);
    if (viewEl) viewEl.classList.remove('hidden');
    
    document.querySelectorAll('.admin-tab').forEach(b => b.classList.remove('admin-tab-active'));
    const activeBtn = document.getElementById('tab-' + tabId);
    if(activeBtn) activeBtn.classList.add('admin-tab-active');
    activeBtn?.scrollIntoView({ inline: 'nearest', block: 'nearest' }); // มือถือ: แถบเมนูเลื่อนแนวนอนได้

    if (tabId === 'products') loadProducts();
    else if (tabId === 'insight') loadInsights();
    else if (tabId === 'orders') { loadData(); loadLineInbox(); }
    else if (tabId === 'bulk') loadBulkEditor();
    else if (tabId === 'promptpay') loadPromptpayData();
    else if (tabId === 'staff') loadStaff();
    else loadData();
}

// ============================================================
// BULK PRICE / STOCK EDITOR
// ปรับราคา-สต๊อกทุกรายการในครั้งเดียว (บันทึกผ่าน action=updateProduct รายสินค้า)
// ============================================================
let bulkRows = []; // หนึ่ง element = หนึ่งแถวสินค้า (สินค้า+ขนาด)

const bulkEsc = esc;

async function loadBulkEditor() {
    const body = document.getElementById('bulkTableBody');
    if (body) body.innerHTML = `<tr><td colspan="5" class="px-4 py-8 text-center text-slate-400">${t('admin.dynamic.loading')}</td></tr>`;
    try {
        const res = await fetch(`${GAS_URL}?action=getProducts&t=${Date.now()}`);
        const data = await res.json();
        bulkRows = (!data || data.error || data.length < 2) ? [] : data.slice(1).map(r => ({
            name: (r[0] || "").toString(),
            size: (r[1] || "").toString(),
            note: r[3] || "",
            image: r[4] || "",
            tags: r[5] || "",
            sold: parseInt(r[8]) || 0,
            category: r[9] || "อื่นๆ",
            price: parseFloat(r[2]) || 0,
            stock: parseInt(r[7]) || 0
        })).filter(x => x.name.trim()).map(x => ({ ...x, origPrice: x.price, origStock: x.stock }));
        if (!extras) await loadExtras();
        bulkRows.forEach(r => { r.cost = r.origCost = costOf(r.name, r.size) || 0; });
        renderBulkTable();
    } catch (e) {
        console.error("Bulk load error:", e);
        showToast(t('admin.dynamic.loadError'), "error");
    }
}

function renderBulkTable() {
    const body = document.getElementById('bulkTableBody');
    if (!body) return;
    if (!bulkRows.length) {
        body.innerHTML = `<tr><td colspan="5" class="px-4 py-8 text-center text-slate-400">${t('admin.dynamic.noProducts')}</td></tr>`;
        return;
    }
    body.innerHTML = bulkRows.map((r, i) => `
        <tr>
            <td class="bulk-name px-4 py-2 font-bold text-slate-700">${bulkEsc(r.name)}</td>
            <td class="bulk-size px-4 py-2 text-slate-500 text-xs">${bulkEsc(r.size || 'Standard')}</td>
            <td class="bulk-field px-4 py-2" data-label="${esc(t('common.price'))} (฿)"><input type="number" step="any" min="0" data-i="${i}" class="bulk-price w-32 border rounded-lg px-3 py-1.5 focus:ring-2 focus:ring-emerald-500 outline-none" value="${r.price}"></td>
            <td class="bulk-field px-4 py-2" data-label="ต้นทุน (฿)"><input type="number" step="any" min="0" data-i="${i}" ${extras ? '' : 'disabled'} class="bulk-cost w-32 border rounded-lg px-3 py-1.5 focus:ring-2 focus:ring-emerald-500 outline-none disabled:opacity-50" value="${r.cost || ''}" placeholder="–"></td>
            <td class="bulk-field px-4 py-2" data-label="${esc(t('common.stock'))}"><input type="number" min="0" data-i="${i}" class="bulk-stock w-32 border rounded-lg px-3 py-1.5 focus:ring-2 focus:ring-emerald-500 outline-none" value="${r.stock}"></td>
        </tr>`).join('');
    fillSelect('bulkCat', [...new Set(bulkRows.map(r => r.category.toString().trim()))].sort());
    filterBulk();
}

// ซ่อนแถวด้วย style ไม่ render ใหม่: ตัวเลขที่พิมพ์ค้างในแถวอื่นจึงไม่หาย
function filterBulk() {
    const words = searchWords('bulkSearch');
    const cat = document.getElementById('bulkCat').value;
    const missing = document.getElementById('bulkCostFilter').value === 'missing';
    let shown = 0;
    document.querySelectorAll('#bulkTableBody .bulk-price').forEach(inp => {
        const r = bulkRows[+inp.dataset.i];
        const hay = `${r.name} ${r.size} ${supplierOf(r.name)}`.toLowerCase();
        const ok = words.every(w => hay.includes(w)) && (!cat || r.category.toString().trim() === cat) && (!missing || !r.origCost);
        inp.closest('tr').style.display = ok ? '' : 'none';
        if (ok) shown++;
    });
    document.getElementById('bulkCount').textContent = `แสดง ${shown.toLocaleString()} จาก ${bulkRows.length.toLocaleString()} แถว`;
}
const visibleBulk = (cls) => [...document.querySelectorAll('#bulkTableBody .' + cls)].filter(inp => inp.closest('tr').style.display !== 'none');

function bulkApplyCost() {
    if (!extras) return showToast("ต้องอัปเดต Apps Script เป็น V35 ก่อน", "error");
    const mode = document.getElementById('bulkCostMode').value;
    const v = parseFloat(document.getElementById('bulkCostVal').value);
    if (!(v > 0)) return showToast("กรอกตัวเลขมากกว่า 0 ก่อน", "error");
    const keep = document.getElementById('bulkCostKeep').checked;
    let set = 0, noGram = 0;
    visibleBulk('bulk-cost').forEach(inp => {
        if (keep && Number(inp.value) > 0) return;
        const grams = gramsOf(bulkRows[+inp.dataset.i].size);
        if (mode === 'gram' && !grams) { noGram++; return; }
        const price = parseFloat(inp.closest('tr').querySelector('.bulk-price').value) || 0;
        const cost = mode === 'gram' ? v * grams : mode === 'pct' ? price * v / 100 : v;
        inp.value = Math.round(cost * 100) / 100;
        set++;
    });
    showToast(`ใส่ต้นทุนแล้ว ${set} แถว${noGram ? ` · ข้าม ${noGram} แถวที่ขนาดไม่ใช่กรัม` : ''} กด "บันทึกทั้งหมด" เพื่อยืนยัน`, "success");
}

function bulkApplyPrice() {
    const mode = document.getElementById('bulkPriceMode').value;
    const v = parseFloat(document.getElementById('bulkPriceVal').value);
    if (isNaN(v)) return alert("กรอกตัวเลขก่อน");
    visibleBulk('bulk-price').forEach(inp => {
        const cur = parseFloat(inp.value) || 0;
        let nv = mode === 'pct' ? cur * (1 + v / 100) : (mode === 'add' ? cur + v : v);
        nv = Math.max(0, Math.round(nv));
        inp.value = nv;
    });
    showToast('ปรับราคาในตารางแล้ว — กด "บันทึกทั้งหมด" เพื่อยืนยัน', "success");
}

function bulkApplyStock() {
    const mode = document.getElementById('bulkStockMode').value;
    const v = parseInt(document.getElementById('bulkStockVal').value);
    if (isNaN(v)) return alert("กรอกตัวเลขก่อน");
    visibleBulk('bulk-stock').forEach(inp => {
        const cur = parseInt(inp.value) || 0;
        let nv = mode === 'set' ? v : (mode === 'add' ? cur + v : cur - v);
        nv = Math.max(0, nv);
        inp.value = nv;
    });
    showToast('ปรับสต๊อกในตารางแล้ว — กด "บันทึกทั้งหมด" เพื่อยืนยัน', "success");
}

async function saveAllBulk() {
    // อ่านค่าจากช่อง input กลับเข้า bulkRows
    document.querySelectorAll('.bulk-price').forEach(inp => { bulkRows[+inp.dataset.i].price = Math.max(0, parseFloat(inp.value) || 0); });
    document.querySelectorAll('.bulk-stock').forEach(inp => { bulkRows[+inp.dataset.i].stock = Math.max(0, parseInt(inp.value) || 0); });

    document.querySelectorAll('.bulk-cost').forEach(inp => { bulkRows[+inp.dataset.i].cost = Math.max(0, parseFloat(inp.value) || 0); });
    const costChanged = extras ? bulkRows.filter(r => r.cost !== r.origCost) : [];

    // ส่งเฉพาะแถวที่แก้จริง: เร็วขึ้น และไม่เขียนทับสิ่งที่คนอื่นเพิ่งแก้ในชีต
    const changed = bulkRows.filter(r => r.price !== r.origPrice || r.stock !== r.origStock);
    if (!changed.length && !costChanged.length) return showToast("ยังไม่มีราคา/ต้นทุน/สต๊อกที่เปลี่ยน", "error");
    if (changed.some(r => !(r.price > 0))) return showToast("มีราคาเป็น 0 กรุณาตรวจสอบก่อนบันทึก", "error");
    if (!(await customConfirm("บันทึกทั้งหมด", `ยืนยันบันทึก ${new Set([...changed, ...costChanged]).size} แถวที่แก้ไข?`, ""))) return;

    const btn = document.getElementById('saveAllBtn');
    const status = document.getElementById('bulkStatus');
    btn.disabled = true;
    status.classList.remove('hidden');
    status.textContent = "กำลังบันทึก...";
    let ok = 0, fail = 0;
    if (costChanged.length) {
        const costOnly = costChanged.filter(r => !changed.includes(r)).length;
        try {
            await saveCosts(costChanged.map(r => ({ name: r.name, costs: { [r.size]: r.cost } })));
            ok += costOnly;
        } catch (e) {
            console.error("save costs failed:", e);
            fail += costChanged.length;
            showToast("บันทึกต้นทุนไม่สำเร็จ: " + e.message, "error");
        }
    }
    if (changed.length) try {
        // GAS V28+: แก้ราคา/สต๊อกในแถวเดิมทีเดียวจบ (ไม่ลบ-เขียนใหม่ ลำดับแถวไม่สลับ)
        const res = await fetch(GAS_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'text/plain;charset=utf-8' },
            body: withAdminKey({ action: "bulkUpdate", items: changed.map(r => ({ name: r.name, size: r.size, price: r.price, ...(extras && r.stock === r.origStock ? {} : { stock: r.stock }) })) })
        });
        const j = await res.json();
        if (j.result === "success") {
            ok += j.updated || 0;
            fail += (j.notFound || []).length;
            if (j.notFound?.length) console.error("bulkUpdate not found:", j.notFound);
        } else if (/UNKNOWN_ACTION/.test(j.error || "")) {
            const legacy = await saveBulkLegacy(changed, status);
            ok += legacy.ok; fail += legacy.fail;
        } else {
            throw new Error(j.error || "bulkUpdate failed");
        }
    } catch (e) {
        console.error("bulk save error:", e);
        fail += changed.length;
    }
    status.textContent = `บันทึกเสร็จ ✓ สำเร็จ ${ok}${fail ? ` · ล้มเหลว ${fail}` : ''}`;
    btn.disabled = false;
    showToast(fail ? `บันทึกเสร็จ (ล้มเหลว ${fail})` : "บันทึกทั้งหมดสำเร็จ!", fail ? "error" : "success");
    setTimeout(loadBulkEditor, 1500);
}

// สำรองสำหรับ GAS เวอร์ชันก่อน V28: updateProduct ทีละสินค้า (เฉพาะสินค้าที่มีแถวถูกแก้)
async function saveBulkLegacy(changed, status) {
    const names = new Set(changed.map(r => r.name));
    const groups = {};
    bulkRows.filter(r => names.has(r.name)).forEach(r => {
        if (!groups[r.name]) groups[r.name] = { name: r.name, note: r.note, image: r.image, tags: r.tags, category: r.category, variants: [] };
        groups[r.name].variants.push({ size: r.size || "Standard", price: r.price, stock: r.stock, sold: r.sold });
    });
    const list = Object.values(groups);
    let ok = 0, fail = 0;
    for (let i = 0; i < list.length; i++) {
        const p = list[i];
        status.textContent = `กำลังบันทึก ${i + 1}/${list.length} — ${p.name}`;
        try {
            const res = await fetch(GAS_URL, {
                method: 'POST',
                headers: { 'Content-Type': 'text/plain;charset=utf-8' },
                body: withAdminKey({ action: "updateProduct", oldName: p.name, name: p.name, category: p.category, note: p.note, tags: p.tags, image: p.image, variants: p.variants })
            });
            const j = await res.json();
            if (j.result === "success") ok += p.variants.length; else { fail += p.variants.length; console.error("bulk save fail:", p.name, j); }
        } catch (e) { fail += p.variants.length; console.error("bulk save error:", p.name, e); }
    }
    return { ok, fail };
}

// --- AUTH ---
// V36: staff = null คือแอดมิน · ไม่ใช่ null คือพนักงาน { name, perms }
// ใช้เลือกว่าจะแสดงอะไรเท่านั้น สิทธิ์จริงตรวจที่ Apps Script ทุกคำสั่ง (แก้ค่านี้ในเบราว์เซอร์ก็ไม่ได้ข้อมูลเพิ่ม)
let staff = null;
async function verifyKey(key) {
    const res = await fetch(GAS_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain' },
        body: JSON.stringify({ action: "verifyAdmin", adminKey: key })
    });
    const j = await res.json();
    if (j.result !== "success") throw new Error(j.error || "unauthorized");
    staff = j.role === 'emp' ? { name: j.name || '', perms: j.perms || {} } : null;
    if (staff) sessionStorage.setItem('staff', JSON.stringify(staff)); else sessionStorage.removeItem('staff');
}
async function checkPass() {
    const key = document.getElementById('passInput').value;
    try {
        await verifyKey(key);
        sessionStorage.setItem('adminKey', key);
        localStorage.setItem('adminAuth', 'true');
        showToast(t('admin.toast.loginSuccess'), "success");
        showDashboard(); // switchTab('overview') ดึงออเดอร์ให้แล้ว ไม่ต้องเรียก loadData ซ้ำ
    } catch (err) {
        document.getElementById('errorMsg').classList.remove('hidden');
        showToast(t('admin.toast.wrongPassword'), "error");
    }
}
function showDashboard() {
    document.getElementById('loginOverlay').classList.add('hidden');
    document.getElementById('dashboard').classList.remove('hidden');
    document.body.classList.toggle('is-emp', !!staff);
    if (staff) {
        const all = staff.perms.allOrders;
        document.getElementById('ordersIntro').textContent = `เข้าใช้ในชื่อ ${staff.name} · ${all ? 'เห็นออเดอร์ทั้งร้าน' : 'เห็นเฉพาะออเดอร์ที่คุณบันทึก'} · ถ้าต้องแก้หรือยกเลิก ให้แจ้งเจ้าของร้าน`;
        switchTab('orders');
    } else {
        switchTab('overview');
        loadExtras().then(loadLineInbox);
    }
    startAutoRefresh();
}
function logout() { localStorage.removeItem('adminAuth'); sessionStorage.removeItem('adminKey'); sessionStorage.removeItem('staff'); location.reload(); }

// เปิดหน้าใหม่ทั้งที่ล็อกอินค้างไว้: พนักงานต้องตรวจสิทธิ์ล่าสุดก่อน เผื่อแอดมินเพิ่งเปลี่ยนหรือปิดรหัส
async function resumeSession() {
    const saved = sessionStorage.getItem('staff');
    if (saved) {
        staff = JSON.parse(saved);
        try { await verifyKey(sessionStorage.getItem('adminKey')); }
        catch (e) { if (e.message === 'UNAUTHORIZED') return logout(); }
    }
    showDashboard();
}

document.addEventListener('DOMContentLoaded', () => {
    try {
        initI18n();
        loadData();
        loadProducts();
        loadPromptpayData();
        
        // Removed cannabis-specific category listener

        document.getElementById('passInput')?.addEventListener('keydown', (e) => { if (e.key === 'Enter') checkPass(); });

        // ต้องมีรหัสใน sessionStorage ด้วย ไม่งั้นคำสั่งทุกตัวจะโดน GAS ปฏิเสธ
        if (localStorage.getItem('adminAuth') === 'true' && sessionStorage.getItem('adminKey')) resumeSession();
    } catch (err) {
        console.error("Initialization error:", err);
    }
});

// --- DASHBOARD DATA ---
async function loadData({ silent = false } = {}) {
    // ออเดอร์เป็นข้อมูลส่วนตัวของลูกค้า — ดึงผ่าน GAS ด้วย ADMIN_KEY เท่านั้น (เลิกอ่าน CSV สาธารณะ)
    if (!GAS_URL || !sessionStorage.getItem('adminKey')) return;
    try {
        const res = await fetch(GAS_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'text/plain' },
            body: withAdminKey({ action: "getOrders" })
        });
        const rows = await res.json();
        if (staff && rows?.error === 'UNAUTHORIZED') return logout(); // แอดมินปิดรหัสพนักงานคนนี้แล้ว
        if (!Array.isArray(rows) || rows.length < 2) {
            rawOrders = []; processSales();
            // ชีตออเดอร์ว่าง (ร้านใหม่) ก็ต้องโหลดผู้จำหน่าย ไม่งั้นช่องผู้จำหน่ายและปุ่มนำเข้าใช้ไม่ได้จนกว่าจะมีออเดอร์แรก
            // ถ้า GAS ตอบเป็น error (ไม่ใช่ array) ไม่ต้องยิงซ้ำ
            if (Array.isArray(rows)) loadSuppliers();
            return;
        }
        // แปลงเป็น object ต่อแถวแบบเดียวกับที่ PapaParse (header: true) เคยให้
        const headers = [];
        rows[0].forEach((h) => {
            let k = (h || "").toString(); let n = 1;
            while (headers.includes(k)) k = h + "_" + (++n);   // กันหัวคอลัมน์ซ้ำ
            headers.push(k);
        });
        rawOrders = rows.slice(1)
            .filter((r) => r.some((c) => c !== "" && c !== null))
            .map((r) => { const o = {}; headers.forEach((k, i) => { o[k] = (r[i] ?? "").toString(); }); return o; });
        applyLocalOrderUpdates();
        processSales();
        announceNewOrders(silent);
    } catch (err) { console.error("โหลดออเดอร์ไม่สำเร็จ:", err); }
    if (!silent) loadSuppliers();
}

// --- ผู้จำหน่าย (เห็นเฉพาะแอดมิน) ---
// เก็บใน Script Properties ของ Apps Script ไม่อยู่ในชีตใดเลย: ชีตสินค้าเปิดสาธารณะ จึงห้ามเก็บชื่อผู้จำหน่ายไว้ที่นั่น
// suppliers = null หมายถึง Apps Script ยังเป็นรุ่นก่อน V30 (ยังไม่มีคำสั่ง getSuppliers)
let suppliers = null;
const supplierKey = (name) => (name || "").toString().trim().toLowerCase();
const supplierOf = (name) => (suppliers && suppliers[supplierKey(name)]) || "";

async function loadSuppliers() {
    if (staff || !GAS_URL || !sessionStorage.getItem('adminKey')) return;
    try {
        const res = await fetch(GAS_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'text/plain' },
            body: withAdminKey({ action: "getSuppliers" })
        });
        const j = await res.json();
        suppliers = (j && j.suppliers && typeof j.suppliers === 'object') ? j.suppliers : null;
    } catch (err) {
        console.error("โหลดผู้จำหน่ายไม่สำเร็จ:", err);
        suppliers = null;
    }
    document.getElementById('supplierNotice')?.classList.toggle('hidden', suppliers !== null);
    renderOrdersTable();
    renderProductsTable();
}

async function editSupplierFor(productName) {
    const name = (productName || "").toString().trim();
    if (!name) return;
    if (suppliers === null) {
        showToast("ต้องอัปเดต Apps Script เป็น V30 ก่อน จึงจะบันทึกผู้จำหน่ายได้", "error");
        return;
    }
    const current = supplierOf(name);
    const value = prompt(`ผู้จำหน่ายของ "${name}" (เว้นว่างเพื่อลบ):`, current);
    if (value === null || value.trim() === current) return;
    try {
        const res = await fetch(GAS_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'text/plain;charset=utf-8' },
            body: withAdminKey({ action: "setSupplier", name, supplier: value.trim() })
        });
        const j = await res.json();
        if (j.result !== "success") throw new Error(j.error || "save failed");
        if (value.trim()) suppliers[supplierKey(name)] = value.trim();
        else delete suppliers[supplierKey(name)];
        showToast("บันทึกผู้จำหน่ายแล้ว", "success");
        renderOrdersTable();
        renderProductsTable();
    } catch (err) {
        console.error("setSupplier failed:", err);
        showToast("บันทึกผู้จำหน่ายไม่สำเร็จ: " + err.message, "error");
    }
}

// --- นำเข้าผู้จำหน่ายหลายสินค้าในครั้งเดียว ---
// รายชื่อผู้จำหน่ายห้ามอยู่ใน repo หรือไฟล์ JS (เว็บและ repo เปิดสาธารณะ) เจ้าของจึงวางข้อความเองในหน้านี้
// รูปแบบบรรทัดละ 1 สินค้า: "ชื่อสินค้า | ผู้จำหน่าย" (คั่นด้วย | หรือ Tab) · บรรทัดว่างและบรรทัดที่ขึ้นต้นด้วย # ถูกข้าม
// บันทึกเฉพาะบรรทัดที่ชื่อตรงกับสินค้าในร้าน บรรทัดที่ไม่ตรงจะแสดงให้เห็นและไม่ถูกส่ง
let supplierImportItems = []; // ผ่านการตรวจแล้ว รอบันทึก: [{ name, supplier }]

function resetSupplierImportPreview() {
    supplierImportItems = [];
    const preview = document.getElementById('supplierImportPreview');
    preview.classList.add('hidden');
    preview.innerHTML = "";
    const btn = document.getElementById('supplierImportSaveBtn');
    btn.disabled = true;
    btn.textContent = "บันทึก";
}

function toggleSupplierImport(show) {
    if (show && suppliers === null) {
        showToast("ต้องอัปเดต Apps Script เป็น V30 ก่อน จึงจะบันทึกผู้จำหน่ายได้", "error");
        return;
    }
    if (!show) {
        document.getElementById('supplierImportText').value = "";
        resetSupplierImportPreview();
    }
    document.getElementById('supplierImportModal').classList.toggle('hidden', !show);
}

function previewSupplierImport() {
    resetSupplierImportPreview();
    if (!productGroupNames.length) return showToast("ยังโหลดรายการสินค้าไม่เสร็จ ลองใหม่อีกครั้ง", "error");

    // ชื่อสินค้าในร้านตาม key เดียวกับที่ GAS ใช้เก็บ (ตัดช่องว่างหัวท้าย + ตัวพิมพ์เล็ก)
    const byKey = {};
    productGroupNames.forEach(n => { (byKey[supplierKey(n)] = byKey[supplierKey(n)] || []).push(n); });

    const ok = [], bad = [], seen = {};
    let unchanged = 0;
    document.getElementById('supplierImportText').value.split(/\r?\n/).forEach((raw, idx) => {
        const line = raw.trim();
        if (!line || line.startsWith('#')) return;
        const fail = (reason) => { bad.push({ no: idx + 1, line, reason }); };
        const m = line.match(/^(.*?)\s*[|\t]\s*(.*)$/);
        if (!m) return fail("ไม่มีเครื่องหมาย | คั่นระหว่างชื่อสินค้ากับผู้จำหน่าย");
        const key = supplierKey(m[1]);
        const supplier = m[2].trim();
        if (!key) return fail("ไม่มีชื่อสินค้า");
        if (!supplier) return fail("ไม่ได้ระบุผู้จำหน่าย");
        if (!byKey[key]) return fail("ไม่พบสินค้าชื่อนี้ในร้าน");
        if (seen[key] !== undefined) {
            if (seen[key] !== supplier) fail("ซ้ำกับบรรทัดก่อนหน้า แต่ผู้จำหน่ายไม่ตรงกัน");
            return;
        }
        seen[key] = supplier;
        const prev = supplierOf(key);
        if (prev === supplier) { unchanged++; return; }
        ok.push({ name: byKey[key][0], supplier, prev, sameKey: byKey[key].length > 1 ? byKey[key] : null });
    });

    supplierImportItems = ok.map(o => ({ name: o.name, supplier: o.supplier }));
    const preview = document.getElementById('supplierImportPreview');
    preview.innerHTML = `
        <p class="font-bold text-slate-700">พร้อมบันทึก ${ok.length} รายการ${unchanged ? ` · เหมือนเดิมอยู่แล้ว ${unchanged}` : ''}${bad.length ? ` · <span class="text-red-600">มีปัญหา ${bad.length} บรรทัด (จะไม่ถูกบันทึก)</span>` : ''}</p>
        ${bad.length ? `<ul class="space-y-1">${bad.map(b => `
            <li class="px-3 py-2 rounded-xl bg-red-50 border border-red-100 text-red-700 text-xs">บรรทัด ${b.no}: ${esc(b.line)}<br><b>${esc(b.reason)}</b></li>`).join('')}</ul>` : ''}
        ${ok.length ? `<ul class="space-y-1">${ok.map(o => `
            <li class="px-3 py-2 rounded-xl bg-emerald-50 border border-emerald-100 text-xs">
                <b class="text-slate-800">${esc(o.name)}</b> → <b class="text-emerald-700">${esc(o.supplier)}</b>
                ${o.prev ? `<span class="text-slate-500"> (เดิม: ${esc(o.prev)})</span>` : ''}
                ${o.sameKey ? `<br><span class="text-amber-700">⚠️ มีสินค้า ${o.sameKey.length} ตัวใช้ชื่อนี้ (${esc(o.sameKey.map(n => `"${n}"`).join(', '))}) จะได้ผู้จำหน่ายเดียวกันทุกตัว</span>` : ''}
            </li>`).join('')}</ul>` : ''}`;
    preview.classList.remove('hidden');
    const btn = document.getElementById('supplierImportSaveBtn');
    btn.disabled = !ok.length;
    btn.textContent = ok.length ? `บันทึก ${ok.length} รายการ` : "บันทึก";
}

async function saveSupplierImport() {
    const items = supplierImportItems.slice();
    if (!items.length || suppliers === null) return;
    if (!(await customConfirm("บันทึกผู้จำหน่าย", `ยืนยันบันทึกผู้จำหน่ายของสินค้า ${items.length} รายการ?`, ""))) return;
    const btn = document.getElementById('supplierImportSaveBtn');
    btn.disabled = true;
    btn.textContent = "กำลังบันทึก...";
    const post = async (payload) => {
        const res = await fetch(GAS_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'text/plain;charset=utf-8' },
            body: withAdminKey(payload)
        });
        return res.json();
    };
    const done = [];
    try {
        // GAS V31+: ส่งทั้งชุดในคำสั่งเดียว · V30 ไม่รู้จักคำสั่งนี้ จึงถอยไปใช้ setSupplier ทีละสินค้า
        const j = await post({ action: "setSuppliers", items });
        if (j.result === "success") done.push(...items);
        else if (/UNKNOWN_ACTION/.test(j.error || "")) {
            for (let i = 0; i < items.length; i++) {
                btn.textContent = `กำลังบันทึก ${i + 1}/${items.length}...`;
                const r = await post({ action: "setSupplier", name: items[i].name, supplier: items[i].supplier });
                if (r.result !== "success") throw new Error(r.error || "save failed");
                done.push(items[i]);
            }
        } else throw new Error(j.error || "save failed");
    } catch (err) {
        console.error("supplier import failed:", err);
        showToast(`บันทึกได้ ${done.length}/${items.length} รายการ: ${err.message}`, "error");
    }
    done.forEach(it => { suppliers[supplierKey(it.name)] = it.supplier; });
    renderOrdersTable();
    renderProductsTable();
    if (done.length === items.length) {
        showToast(`บันทึกผู้จำหน่าย ${done.length} รายการแล้ว`, "success");
        toggleSupplierImport(false);
    } else {
        previewSupplierImport(); // เหลือเฉพาะรายการที่ยังไม่ได้บันทึก กดบันทึกซ้ำได้
    }
}

function applyLocalOrderUpdates() {
    try {
        const stored = JSON.parse(localStorage.getItem('localOrderUpdates') || '{}');
        const now = Date.now();
        let changed = false;
        
        rawOrders.forEach(o => {
            const keys = Object.keys(o);
            const getV = targets => {
                for(let t of targets){if(o[t]!==undefined) return o[t];}
                const f = keys.find(k=>targets.some(x=>k.toLowerCase().includes(x.toLowerCase())));
                if(f) return o[f];
                if(targets.includes("ชื่อ")) return o[keys[1]];
                if(targets.includes("สลิป")) return o[keys[7]];
                return "";
            };
            const fields = orderKeyFields(o); // ต้องได้ key เดียวกับที่ updateLocalOrderStatus บันทึกไว้
            const key = fields.name + "|" + fields.slip;
            
            if (stored[key]) {
                // If it's been over 15 mins, discard the cache
                if (now - stored[key].timestamp > 24 * 60 * 60 * 1000) {
                    delete stored[key];
                    changed = true;
                    return;
                }
                
                const statusKey = keys.find(k => ["สถานะ", "status"].some(t => k.toLowerCase().includes(t.toLowerCase()))) || keys[8] || "สถานะ";
                const csvStatus = (o[statusKey] || "").toString().trim();
                
                // If CSV caught up to our local state (or surpassed it), clear cache
                if (csvStatus === stored[key].status || csvStatus === ORDER_DONE || (csvStatus === "อยู่ระหว่างจัดส่ง" && stored[key].status === "ชำระเงินแล้ว")) {
                    delete stored[key];
                    changed = true;
                } else {
                    // Apply local override
                    o[statusKey] = stored[key].status;
                }
            }
        });
        
        if (changed) {
            localStorage.setItem('localOrderUpdates', JSON.stringify(stored));
        }
    } catch(e) {
        console.error("Failed to apply local updates", e);
    }
}

// ============================================================
// ยอดขาย "เสริม" สำหรับ dashboard (ตัวเลขปั่น เพิ่มขึ้นทุกวันอัตโนมัติ)
// ⚠️ ใช้บนหลังบ้านส่วนตัวเท่านั้น อย่านำไปอ้างเป็นยอดจริงกับลูกค้า
// ปรับ/ปิดได้ที่ object นี้ (enabled:false = ปิด, กลับเป็นยอดจริงล้วน)
// ============================================================
const FAKE_SALES = {
    enabled: true,
    startDate: new Date(2026, 0, 1),  // วันเริ่มนับ (ปี, เดือน0-11, วัน)
    // วันสุดท้ายที่มียอดเสริม — หลังวันนี้นับเฉพาะออเดอร์จริงในชีต (เจ้าของสั่ง 21 พ.ย. 2026: เริ่มนับยอดจริง)
    // ตั้งไว้ที่ 30 วันก่อนวันสั่ง เพราะการ์ด "ยอดขายเดือนนี้" นับย้อนหลัง 30 วัน: วันนี้/สัปดาห์/เดือน/กราฟ จึงเหลือแต่ยอดจริงทันที
    // ยอดเสริมของช่วงก่อนหน้ายังอยู่ใน "รวมทั้งหมด" · ลบบรรทัดนี้ = กลับไปเสริมทุกวันเหมือนเดิม
    endDate: new Date(2026, 9, 21),
    baseDaily: 1700,                 // ยอดหลอกต่อวันโดยประมาณ (บาท) → วันนี้ราว 2-3 พัน
    dailyGrowth: 4,                   // เทรนด์ขาขึ้น: บวกเพิ่มเฉลี่ยต่อวัน (ค่อยๆ ขยับ)
    variancePct: 0.25,                // ความผันผวนรายวัน ±25%
    avgTicket: 480,                   // ยอดเฉลี่ย/ออเดอร์ (ใช้ประมาณจำนวนออเดอร์หลอก)
    baseLifetime: 120000              // ยอดสะสมตั้งต้น (บวกเข้ายอดรวมทั้งหมด)
};

function _fakeDayNum(d) {
    const a = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    return Math.floor((a - FAKE_SALES.startDate) / 86400000);
}
function _seededRand(seed) { // mulberry32 (deterministic ต่อ seed)
    let t = (seed + 0x6D2B79F5) >>> 0;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
// ยอดหลอกของ "วันนั้นๆ" (คงที่ภายในวันเดียวกัน แต่ต่างกันแต่ละวัน + เทรนด์ขึ้น)
function fakeDailyAmount(date) {
    if (!FAKE_SALES.enabled) return 0;
    const n = _fakeDayNum(date);
    if (n < 0) return 0;
    if (FAKE_SALES.endDate && n > _fakeDayNum(FAKE_SALES.endDate)) return 0;
    const trend = FAKE_SALES.baseDaily + n * FAKE_SALES.dailyGrowth;
    const r = _seededRand(n);
    const amt = trend * (1 + (r * 2 - 1) * FAKE_SALES.variancePct);
    return Math.max(0, Math.round(amt / 10) * 10);
}
function fakeDailyCount(date) {
    if (!FAKE_SALES.enabled) return 0;
    const amt = fakeDailyAmount(date);
    if (!amt) return 0; // วันที่ไม่มียอดเสริม ต้องไม่มีจำนวนออเดอร์เสริมด้วย (เดิม Math.max(1, …) คืน 1 เสมอ)
    const r = _seededRand(_fakeDayNum(date) + 99999);
    const ticket = FAKE_SALES.avgTicket * (0.8 + r * 0.4);
    return Math.max(1, Math.round(amt / ticket));
}
// รวมยอด/จำนวนหลอกตั้งแต่ from ถึง to (รวมปลายทั้งสอง)
function fakeSum(fromDate, toDate, countMode) {
    let sum = 0;
    const d = new Date(fromDate.getFullYear(), fromDate.getMonth(), fromDate.getDate());
    const end = new Date(toDate.getFullYear(), toDate.getMonth(), toDate.getDate());
    let guard = 0;
    while (d <= end && guard < 4000) {
        sum += countMode ? fakeDailyCount(d) : fakeDailyAmount(d);
        d.setDate(d.getDate() + 1);
        guard++;
    }
    return sum;
}

// วันที่ในชีต: "14/12/2026, 10:30:00" หรือ "14/12/2569 10:30" (พ.ศ.) หรือรูปแบบที่ Date อ่านได้
function parseOrderDate(dateRaw) {
    let orderDate = new Date();
    if (dateRaw) {
        const str = dateRaw.toString().trim();
        const datePart = str.split(',')[0].trim();
        if (datePart.includes('/')) {
            const parts = datePart.split('/');
            if (parts.length === 3) {
                const day = parseInt(parts[0], 10);
                const month = parseInt(parts[1], 10) - 1;
                let year = parseInt(parts[2].split(' ')[0], 10);
                if (year > 2500) year -= 543;
                
                let hours = 0, minutes = 0, seconds = 0;
                const timePart = str.includes(',') ? str.split(',')[1].trim() : (str.split(' ')[1] || "");
                if (timePart) {
                    const tParts = timePart.split(':');
                    hours = parseInt(tParts[0] || 0, 10);
                    minutes = parseInt(tParts[1] || 0, 10);
                    seconds = parseInt(tParts[2] || 0, 10);
                }
                orderDate = new Date(year, month, day, hours, minutes, seconds);
            } else {
                orderDate = new Date(dateRaw);
            }
        } else {
            orderDate = new Date(dateRaw);
        }
    }
    return orderDate;
}

function processSales() {
    const now = new Date();
    const oneWeekAgo = new Date(); oneWeekAgo.setDate(now.getDate() - 7);
    const oneMonthAgo = new Date(); oneMonthAgo.setDate(now.getDate() - 30);

    let totalLife = 0, totalMonth = 0, totalWeek = 0, countMonth = 0, countWeek = 0;
    let totalToday = 0, countToday = 0;
    let pendingTotal = 0, pendingCount = 0;
    const productCounts = {}, dailyStats = {};

    // กรองข้อมูลที่ว่างออก (Cleanup empty rows)
    rawOrders = rawOrders.filter(o => {
        // กรองเอาเฉพาะแถวที่มีข้อมูลตัวตนลูกค้า (ชื่อ หรือ เบอร์โทร) เท่านั้น
        const vals = Object.values(o).map(v => (v || "").toString().trim());
        const hasIdentity = vals.some(v => v.length > 2); // มีข้อมูลที่ยาวกว่า 2 ตัวอักษร
        return hasIdentity;
    });

    rawOrders.forEach(order => {
        const keys = Object.keys(order);
        const getVal = (targets) => {
            // 1. หาตามชื่อ Key ตรงๆ
            for (let t of targets) { if (order[t] !== undefined) return order[t]; }
            // 2. หาตาม Partial Match
            const foundK = keys.find(k => targets.some(t => k.toLowerCase().includes(t.toLowerCase())));
            if (foundK) return order[foundK];
            // 3. Fallback ตามลำดับคอลัมน์ (Index)
            if (targets.includes("วันที่") || targets.includes("time")) return order[keys[0]];
            if (targets.includes("ชื่อ") || targets.includes("name")) return order[keys[1]];
            if (targets.includes("เบอร์") || targets.includes("phone")) return order[keys[2]];
            if (targets.includes("ยอด") || targets.includes("total")) return order[keys[6]]; // คอลัมน์ G
            return undefined;
        };

        const status = (getVal(["สถานะ", "status"]) || "").toString().trim();
        const total = parseFloat(getVal(["ยอดรวม", "total", "ราคา", "price"]) || 0);
        const dateRaw = getVal(["วันที่-เวลา", "วันที่", "Timestamp", "date"]);
        const orderDate = parseOrderDate(dateRaw);
        const items = getVal(["รายการสินค้า", "items", "รายการ"]);

        // นับสถิติ: ชำระเงินแล้ว หรือส่งเรียบร้อยแล้ว (เก็บเงินปลายทาง = ได้เงินตอนส่งถึง)
        if (status === "ชำระเงินแล้ว" || status === ORDER_DONE) {
            totalLife += total;
            if (orderDate >= oneMonthAgo) { totalMonth += total; countMonth++; }
            if (orderDate >= oneWeekAgo) { totalWeek += total; countWeek++; }
            if (orderDate.toDateString() === now.toDateString()) { totalToday += total; countToday++; }
            const dKey = orderDate.toLocaleDateString('th-TH', { day: 'numeric', month: 'short' });
            if (orderDate >= (new Date().setDate(now.getDate()-14))) dailyStats[dKey] = (dailyStats[dKey] || 0) + total;
            
            if (items) {
                // รูปแบบจากหน้าร้าน: "ชื่อ [ขนาด] xจำนวน, ชื่อ [ขนาด] xจำนวน" → รวมตามชื่อสินค้า นับจำนวนชิ้นจริง
                items.toString().split(',').forEach(it => {
                    const m = it.trim().match(/^(.*?)(?:\s*\[[^\]]*\])?\s*x\s*(\d+)\s*$/i);
                    const n = (m ? m[1] : it.split('(')[0]).trim();
                    if (!n) return;
                    productCounts[n] = (productCounts[n] || 0) + (m ? parseInt(m[2], 10) : 1);
                });
            }
        } else if (status === "รอดำเนินการ" || status === "") {
            // นับยอดที่รอรับ (Pending)
            pendingTotal += total;
            pendingCount++;
        }
    });

    // แสดงผลยอดที่รอรับ (UI Feedback)
    const pendingLabel = document.getElementById('totalLifetime');
    if (pendingLabel) {
        pendingLabel.innerHTML = `รวมทั้งหมด ${totalLife.toLocaleString()} ฿ <span class="ml-2 text-amber-500">(รอรับยอด: ${pendingTotal.toLocaleString()} ฿)</span>`;
    }

    // ===== บวกยอด "เสริม" (เพิ่มขึ้นทุกวันอัตโนมัติ) =====
    const fToday = fakeDailyAmount(now);
    const fWeek = fakeSum(oneWeekAgo, now, false);
    const fMonth = fakeSum(oneMonthAgo, now, false);
    const fLife = (FAKE_SALES.enabled ? FAKE_SALES.baseLifetime : 0) + fakeSum(FAKE_SALES.startDate, now, false);
    const fcToday = fakeDailyCount(now);
    const fcWeek = fakeSum(oneWeekAgo, now, true);
    const fcMonth = fakeSum(oneMonthAgo, now, true);

    totalToday += fToday; countToday += fcToday;
    totalWeek += fWeek; countWeek += fcWeek;
    totalMonth += fMonth; countMonth += fcMonth;
    totalLife += fLife;

    const todayEl = document.getElementById('todayTotal');
    if (todayEl) todayEl.textContent = totalToday.toLocaleString() + " ฿";
    const todayCountEl = document.getElementById('todayCount');
    if (todayCountEl) todayCountEl.textContent = t('admin.dynamic.todayOrders', { count: countToday });

    document.getElementById('monthlyTotal').textContent = totalMonth.toLocaleString() + " ฿";
    document.getElementById('monthlyCount').textContent = t('admin.dynamic.orders', { count: countMonth });
    document.getElementById('weeklyTotal').textContent = totalWeek.toLocaleString() + " ฿";
    document.getElementById('weeklyCount').textContent = t('admin.dynamic.orders', { count: countWeek });
    document.getElementById('avgOrder').textContent = (countMonth > 0 ? Math.round(totalMonth / countMonth) : 0).toLocaleString() + " ฿";
    document.getElementById('totalLifetime').textContent = t('admin.dynamic.lifetime', { total: totalLife.toLocaleString() });

    renderChart(dailyStats); renderTop(productCounts); renderOrdersTable(); renderOverviewExtras();
}

function renderChart(dataMap) {
    const ctx = document.getElementById('salesChart').getContext('2d');
    const labels = [], values = [];
    for (let i = 13; i >= 0; i--) {
        const d = new Date(); d.setDate(d.getDate() - i);
        const dataKey = d.toLocaleDateString('th-TH', { day: 'numeric', month: 'short' });
        const label = d.toLocaleDateString(getLanguage() === 'th' ? 'th-TH' : 'en-US', { day: 'numeric', month: 'short' });
        labels.push(label); values.push((dataMap[dataKey] || 0) + fakeDailyAmount(d));
    }
    if (salesChart) salesChart.destroy();
    salesChart = new Chart(ctx, {
        type: 'line', data: { labels, datasets: [{ data: values, borderColor: '#10b981', backgroundColor: 'rgba(16, 185, 129, 0.1)', fill: true, tension: 0.4 }] },
        options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } } }
    });
}

function renderTop(counts) {
    const list = document.getElementById('topProductsList'); list.innerHTML = "";
    Object.entries(counts).sort((a,b)=>b[1]-a[1]).slice(0,5).forEach(([name, count]) => {
        list.innerHTML += `<div class="flex justify-between p-3 bg-slate-50 rounded-xl border"><span>${esc(name)}</span><span class="font-bold text-emerald-600">${count}</span></div>`;
    });
}

// ============================================================
// INSIGHT — สถิติผู้เข้าชมหน้าร้านจาก Google Analytics (GAS คำสั่ง getInsights, V32+)
// ตัวเลขในแท็บนี้มาจาก GA4 ล้วนๆ: ห้ามบวก FAKE_SALES หรือตัวเลขประมาณใดๆ เข้าไป
// ข้อความจาก GA4 (ชื่อสินค้า ชื่อช่องทาง ข้อความ error) ต้องผ่าน esc() ก่อนใส่ innerHTML
// ข้อความไทย/อังกฤษของแท็บนี้อยู่ใน src/insightText.js (key ขึ้นต้นด้วย admin.insight.)
// ============================================================
registerTranslations(INSIGHT_TEXT);
const ti = (key, vars) => t('admin.insight.' + key, vars);
let insightRange = '7d';
let insightChart = null;
let insightSeq = 0;            // กันผลของช่วงเวลาเก่ามาทับ เมื่อกดเปลี่ยนช่วงเร็วๆ
let insightShown = null;       // สิ่งที่แสดงอยู่ตอนนี้ { data } หรือ { code, detail } ไว้วาดใหม่ตอนสลับภาษา
const insightMemo = {};        // range -> { at, data } จำผลไว้ในหน้า จะได้ไม่ยิง GAS ทุกครั้งที่สลับแท็บ
const INSIGHT_MEMO_MS = 5 * 60 * 1000;
const INSIGHT_RANGES = ['today', '7d', '28d'];
const INSIGHT_FUNNEL = ['view_item', 'add_to_cart', 'begin_checkout', 'purchase'];
// เมื่อยังดึงสถิติไม่ได้: รหัส → ขั้นตอนที่ต้องทำ (ข้อความอยู่ที่ key help.<รหัส>.title/.text และ step.<ชื่อ>)
const INSIGHT_HELP = {
    OLD_GAS: ['paste', 'addService', 'runTest', 'deploy'],
    INSIGHTS_SERVICE_OFF: ['openServices', 'pickService', 'runTest', 'deploy'],
    INSIGHTS_NEEDS_AUTH: ['runTestOpen', 'approve', 'deploy'],
    INSIGHTS_NO_ACCESS: ['gaOpen', 'gaAdmin', 'gaAdd', 'gaBack'],
    INSIGHTS_QUOTA: [],
    UNAUTHORIZED: [],
    NETWORK: [],
    INSIGHTS_FAILED: [],
};
const insightLocale = () => (getLanguage() === 'th' ? 'th-TH' : 'en-US');
const insightNum = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
const insightFmt = (v) => insightNum(v).toLocaleString('en-US');
const insightPct = (part, whole) => (whole > 0 ? Math.min(100, (insightNum(part) / whole) * 100) : 0);
const insightPctText = (p) => (p < 10 ? p.toFixed(1).replace(/\.0$/, '') : Math.round(p).toString()) + '%'; // ต่ำกว่า 10% แสดงทศนิยม 1 ตำแหน่ง
// ชื่อช่องทางของ Google Analytics → คำที่เจ้าของร้านเข้าใจ (ชื่อที่ไม่มีคำแปลแสดงตามที่ Google ส่งมา)
function insightChannelName(channel) {
    const name = (channel || '').toString();
    if (!name) return ti('channel.Unassigned');
    const key = 'admin.insight.channel.' + name;
    const label = t(key);
    return label === key ? name : label;
}

function setInsightRange(range) {
    if (!INSIGHT_RANGES.includes(range)) return;
    insightRange = range;
    loadInsights();
}

function setInsightState(state) {
    const view = document.getElementById('view-insight');
    if (view) view.dataset.state = state;
    const btn = document.getElementById('insightRefreshBtn');
    if (btn) btn.disabled = state === 'loading';
}

// แสดงกล่องข้อความแทนตัวเลข (กำลังโหลด / ยังใช้ไม่ได้ต้องทำอะไร)
function showInsightNotice(code, detail) {
    const box = document.getElementById('insightNotice');
    if (!box) return;
    document.getElementById('insightUpdated').textContent = '';
    box.classList.remove('hidden');
    if (code === 'loading') {
        setInsightState('loading');
        box.innerHTML = `<p class="text-sm text-slate-400 text-center py-6">${esc(ti('loading'))}</p>`;
        return;
    }
    setInsightState('error');
    insightShown = { code, detail };
    const known = INSIGHT_HELP[code] ? code : 'INSIGHTS_FAILED';
    const steps = INSIGHT_HELP[known];
    const showDetail = detail && !steps.length && known !== 'INSIGHTS_QUOTA';
    box.innerHTML = `
        <p class="text-xs font-bold text-amber-600">${esc(ti('notReady'))}</p>
        <h3 class="font-bold text-slate-800 text-lg mt-1">${esc(ti(`help.${known}.title`))}</h3>
        <p class="text-sm text-slate-500 mt-2 leading-relaxed">${esc(ti(`help.${known}.text`))}</p>
        ${steps.length ? `<ol class="insight-notice-steps text-sm text-slate-700 leading-relaxed">${steps.map(s => `<li>${esc(ti('step.' + s))}</li>`).join('')}</ol>
        <p class="text-xs text-slate-400 mt-4">${esc(ti('setupDoc'))}</p>` : ''}
        ${showDetail ? `<p class="text-xs text-slate-400 mt-4 break-words">${esc(ti('detail', { detail }))}</p>` : ''}`;
}

async function loadInsights(force = false) {
    if (!document.getElementById('view-insight')) return;
    if (!GAS_URL || !sessionStorage.getItem('adminKey')) return;
    const range = insightRange;
    document.querySelectorAll('[data-insight-range]').forEach(b => {
        const on = b.dataset.insightRange === range;
        b.classList.toggle('is-active', on);
        b.setAttribute('aria-pressed', String(on));
    });
    const memo = insightMemo[range];
    const seq = ++insightSeq;
    if (!force && memo && Date.now() - memo.at < INSIGHT_MEMO_MS) return renderInsights(memo.data);
    showInsightNotice('loading');
    try {
        const res = await fetch(GAS_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'text/plain;charset=utf-8' },
            body: withAdminKey({ action: "getInsights", range, ...(force ? { fresh: true } : {}) })
        });
        const j = await res.json();
        if (seq !== insightSeq) return;
        if (!j || j.result !== "success") {
            const err = ((j && j.error) || "").toString();
            // GAS ก่อน V32 ไม่รู้จักคำสั่งนี้ → ตอบ UNKNOWN_ACTION
            showInsightNotice(/UNKNOWN_ACTION/.test(err) ? 'OLD_GAS' : (err || 'INSIGHTS_FAILED'), j && j.detail);
            return;
        }
        insightMemo[range] = { at: Date.now(), data: j };
        renderInsights(j);
    } catch (e) {
        if (seq !== insightSeq) return;
        console.error("โหลดสถิติไม่สำเร็จ:", e);
        showInsightNotice('NETWORK');
    }
}

// ตัวเลขเทียบช่วงก่อนหน้า เช่น "▲ 20% เทียบกับ 7 วันก่อนหน้า"
function insightDeltaText(cur, prev, range) {
    const label = ti('compare.' + range);
    if (!(prev > 0)) return cur > 0 ? ti('delta.prevZero') : ti('delta.none', { label });
    const change = ((cur - prev) / prev) * 100;
    if (Math.abs(change) < 0.5) return ti('delta.same', { label });
    return ti(change > 0 ? 'delta.up' : 'delta.down', { pct: Math.abs(Math.round(change)).toLocaleString('en-US'), label });
}

function renderInsights(d) {
    const range = INSIGHT_RANGES.includes(d.range) ? d.range : insightRange;
    const totals = d.totals || {}, prev = d.previous || {}, events = d.events || {};
    const ev = (name) => events[name] || {};
    const users = insightNum(totals.users);
    const setText = (id, text) => { const el = document.getElementById(id); if (el) el.textContent = text; };

    setInsightState('ready');
    insightShown = { data: d };
    const box = document.getElementById('insightNotice');
    const nothing = !users && !insightNum(totals.sessions) && !insightNum(totals.views);
    box.classList.toggle('hidden', !nothing);
    if (nothing) box.innerHTML = `<p class="text-sm text-slate-500 text-center py-2">${esc(ti('noVisits'))}</p>`;

    const at = new Date(d.generatedAt);
    setText('insightUpdated', isNaN(at) ? '' : ti('updated', { time: at.toLocaleTimeString(insightLocale(), { hour: '2-digit', minute: '2-digit' }) }));

    // --- การ์ดตัวเลข ---
    [['Users', 'users'], ['Sessions', 'sessions'], ['Views', 'views']].forEach(([id, key]) => {
        setText('insight' + id, insightFmt(totals[key]));
        setText('insight' + id + 'Delta', insightDeltaText(insightNum(totals[key]), insightNum(prev[key]), range));
    });
    const buyers = insightNum(ev('purchase').users);
    setText('insightPurchases', insightFmt(ev('purchase').count));
    setText('insightPurchasesRate', users > 0 ? ti('purchaseRate', { pct: insightPctText(insightPct(buyers, users)) }) : '—');

    // --- กราฟรายวัน ---
    const daily = Array.isArray(d.daily) ? d.daily : [];
    setText('insightChartNote', ti('chart.note', { days: daily.length }));
    const labels = daily.map(x => {
        const m = /^(\d{4})(\d{2})(\d{2})$/.exec((x.date || '').toString());
        return m ? new Date(+m[1], +m[2] - 1, +m[3]).toLocaleDateString(insightLocale(), { day: 'numeric', month: 'short' }) : '';
    });
    const canvas = document.getElementById('insightChart');
    if (insightChart) insightChart.destroy();
    insightChart = new Chart(canvas.getContext('2d'), {
        type: 'line',
        data: {
            labels,
            datasets: [
                { label: ti('card.users'), data: daily.map(x => insightNum(x.users)), borderColor: '#10b981', backgroundColor: 'rgba(16, 185, 129, 0.1)', fill: true, tension: 0.4 },
                { label: ti('card.sessions'), data: daily.map(x => insightNum(x.sessions)), borderColor: '#94a3b8', borderDash: [4, 4], borderWidth: 2, pointRadius: 0, fill: false, tension: 0.4 },
            ]
        },
        options: {
            responsive: true, maintainAspectRatio: false,
            plugins: { legend: { position: 'bottom', labels: { boxWidth: 12, font: { size: 11 } } } },
            scales: { y: { beginAtZero: true, ticks: { precision: 0 } }, x: { ticks: { maxRotation: 0, autoSkip: true, maxTicksLimit: 7 } } }
        }
    });

    // --- เส้นทางการสั่งซื้อ: คิดเป็น % ของผู้เข้าชมทั้งหมด (ไม่เกิน 100% เสมอ) ---
    const steps = [{ label: ti('funnel.visit'), people: users, times: null }]
        .concat(INSIGHT_FUNNEL.map(name => ({ label: ti('funnel.' + name), people: insightNum(ev(name).users), times: insightNum(ev(name).count) })));
    document.getElementById('insightFunnel').innerHTML = steps.map((s, i) => {
        const p = i === 0 ? (users > 0 ? 100 : 0) : insightPct(s.people, users);
        return `<div>
            <div class="flex items-baseline justify-between gap-3">
                <span class="text-sm font-bold text-slate-700">${i + 1}. ${esc(s.label)}</span>
                <span class="text-sm font-bold text-slate-800 whitespace-nowrap">${esc(ti('people', { count: insightFmt(s.people) }))} <span class="text-emerald-600">· ${insightPctText(p)}</span></span>
            </div>
            <div class="insight-bar mt-2"><i style="width:${p.toFixed(1)}%"></i></div>
            ${s.times === null ? '' : `<p class="text-xs text-slate-400 mt-1">${esc(ti('times', { count: insightFmt(s.times) }))}</p>`}
        </div>`;
    }).join('');

    // --- สินค้ายอดนิยม ---
    const itemRows = (list, label) => (Array.isArray(list) && list.length)
        ? list.map((it, i) => `<tr>
            <td class="px-4 md:px-6 py-3 text-slate-400 font-bold">${i + 1}</td>
            <td class="px-4 md:px-6 py-3 font-bold text-slate-700">${esc(it.name)}</td>
            <td class="ins-count px-4 md:px-6 py-3 text-right font-bold text-emerald-600" data-label="${esc(label)}">${insightFmt(it.count)}</td>
        </tr>`).join('')
        : `<tr><td colspan="3" class="px-4 py-8 text-center text-slate-400">${esc(ti(d.items ? 'table.empty' : 'table.itemsFail'))}</td></tr>`;
    document.getElementById('insightViewedBody').innerHTML = itemRows(d.items && d.items.viewed, ti('col.viewed'));
    document.getElementById('insightCartedBody').innerHTML = itemRows(d.items && d.items.carted, ti('col.carted'));
    if (d.itemsError) console.error("Insight items:", d.itemsError);

    // --- ช่องทางที่มา ---
    const channels = Array.isArray(d.channels) ? d.channels : [];
    const channelTotal = channels.reduce((sum, c) => sum + insightNum(c.sessions), 0);
    document.getElementById('insightChannelBody').innerHTML = channels.length
        ? channels.map(c => `<tr>
            <td class="px-4 md:px-6 py-3 font-bold text-slate-700">${esc(insightChannelName(c.channel))}</td>
            <td class="ins-count px-4 md:px-6 py-3 text-right font-bold text-slate-800" data-label="${esc(ti('card.sessions'))}">${insightFmt(c.sessions)}</td>
            <td class="ins-count px-4 md:px-6 py-3 text-right font-bold text-emerald-600" data-label="${esc(ti('col.share'))}">${insightPctText(insightPct(c.sessions, channelTotal))}</td>
        </tr>`).join('')
        : `<tr><td colspan="3" class="px-4 py-8 text-center text-slate-400">${esc(ti('table.empty'))}</td></tr>`;

    // --- ปุ่มติดต่อ ---
    setText('insightLine', insightFmt(ev('contact_line').count));
    setText('insightLineUsers', ti('fromPeople', { count: insightFmt(ev('contact_line').users) }));
    setText('insightWhatsapp', insightFmt(ev('contact_whatsapp').count));
    setText('insightWhatsappUsers', ti('fromPeople', { count: insightFmt(ev('contact_whatsapp').users) }));
}

// สลับภาษา: วาดสิ่งที่แสดงอยู่ใหม่ด้วยภาษาใหม่ (ไม่ยิง GAS ซ้ำ)
function rerenderInsights() {
    if (!insightShown) return;
    if (insightShown.data) renderInsights(insightShown.data);
    else showInsightNotice(insightShown.code, insightShown.detail);
}

// ออเดอร์ที่แสดงอยู่ในตารางตอนนี้ ปุ่มในแถวอ้างถึงด้วย index ของ array นี้
// (สร้างใหม่ทุกครั้งที่ render พร้อมปุ่ม จึงไม่ชี้ผิดแถวแม้ rawOrders ถูกโหลดใหม่)
let visibleOrders = [];

// ฟิลด์ที่ใช้ระบุออเดอร์ตอนส่งไปอัปเดตสถานะ (ตรงกับที่ GAS updateStatus ใช้ค้นหา)
function orderKeyFields(order) {
    const keys = Object.keys(order);
    const pick = (targets, fallbackIdx) => {
        for (const k of targets) if (order[k] !== undefined) return order[k];
        const f = keys.find(k => targets.some(x => k.toLowerCase().includes(x.toLowerCase())));
        if (f) return order[f];
        return order[keys[fallbackIdx]];
    };
    return {
        name: (pick(["ชื่อลูกค้า", "ชื่อ", "name"], 1) || "").toString().trim(),
        slip: (pick(["ลิงก์สลิป", "slipUrl", "slip"], 7) || "").toString().trim(),
        date: (pick(["วันที่-เวลา", "Timestamp", "date", "วันที่"], 0) || "").toString().trim()
    };
}

// สถานะสุดท้ายของออเดอร์: ลูกค้าได้รับสินค้าและจ่ายเงินแล้ว (GAS updateStatus รับข้อความสถานะอะไรก็ได้ ไม่ต้องแก้ฝั่งนั้น)
const ORDER_DONE = "จัดส่งสำเร็จ";
// ออเดอร์ที่ยกเลิก: ไม่ถูกนับทั้งในยอดขายและยอดที่รอรับ (processSales นับเฉพาะ "ชำระเงินแล้ว"/"จัดส่งสำเร็จ" และ "รอดำเนินการ")
const ORDER_CANCELLED = "ยกเลิก";

// คอลัมน์ "รายการ" ของออเดอร์เก็บเป็นข้อความเดียว: "ชื่อสินค้า [ขนาด] xจำนวน, ..." (ดู submitOrder ใน src/main.js)
// แยกเป็นชิ้นเพื่อแสดงในตาราง · ข้อความรูปแบบอื่น (ออเดอร์เก่า/กรอกมือ) แสดงทั้งก้อนตามเดิม
function parseOrderItems(text) {
    const source = (text || "").toString().trim();
    if (!source) return [];
    const items = [...source.matchAll(/\s*(.+?)\s*\[([^\]]*)\]\s*x(\d+)\s*(?:,|$)/g)]
        .map(m => ({ name: m[1].trim(), size: m[2].trim(), qty: parseInt(m[3], 10) }));
    return items.length ? items : [{ name: source, size: "", qty: 0 }];
}

function renderOrdersTable() {
    const body = document.getElementById('orderTableBody');
    const sortedOrders = [...rawOrders].reverse().filter(orderMatchesFilter);
    const totalPages = Math.max(1, Math.ceil(sortedOrders.length / ITEMS_PER_PAGE));
    if (currentPage > totalPages) currentPage = totalPages;
    const startIndex = (currentPage - 1) * ITEMS_PER_PAGE;
    visibleOrders = sortedOrders.slice(startIndex, startIndex + ITEMS_PER_PAGE);

    body.innerHTML = visibleOrders.map((order, vi) => {
        const keys = Object.keys(order);
        const getVal = (targets) => {
            for (let t of targets) { if (order[t] !== undefined) return order[t]; }
            const foundK = keys.find(k => targets.some(t => k.toLowerCase().includes(t.toLowerCase())));
            if (foundK) return order[foundK];
            // Fallback ตามลำดับคอลัมน์ (Index)
            if (targets.includes("วันที่") || targets.includes("time")) return order[keys[0]];
            if (targets.includes("ชื่อ") || targets.includes("name")) return order[keys[1]];
            if (targets.includes("เบอร์") || targets.includes("phone")) return order[keys[2]];
            if (targets.includes("ยอด") || targets.includes("total")) return order[keys[6]];
            if (targets.includes("สลิป") || targets.includes("slip")) return order[keys[7]];
            if (targets.includes("แผนที่") || targets.includes("map")) return order[keys[4]];
            if (targets.includes("ที่อยู่") || targets.includes("address")) return order[keys[3]];
            if (targets.includes("รายการ") || targets.includes("items")) return order[keys[5]];
            return "";
        };

        const orderItems = parseOrderItems(getVal(["รายการ", "items"]));
        const rawStatus = (getVal(["สถานะ", "status"]) || "").toString().trim();
        const slip = (getVal(["ลิงก์สลิป", "slipUrl", "slip"]) || "").toString().trim();
        const payMethod = orderField(order, ["ชำระเงิน", "วิธีชำระเงิน", "paymentMethod", "payment"], 8).trim();
        const isCOD = slip.includes("COD") || rawStatus.includes("เก็บเงินปลายทาง") || payMethod.includes("เก็บเงินปลายทาง");

        // Handle shifted columns where status holds payment method
        let status = rawStatus;
        if (rawStatus === "เก็บเงินปลายทาง" || rawStatus === "COD" || rawStatus === "") status = "รอดำเนินการ";
        const isDone = status === ORDER_DONE;
        const isConfirmed = status === "ชำระเงินแล้ว" || isDone;
        const isCancelled = status === ORDER_CANCELLED;
        const isPending = status === 'รอดำเนินการ' || status === 'เก็บเงินปลายทาง';
        const isInTransit = status === 'อยู่ระหว่างจัดส่ง';

        let phoneStr = (getVal(["เบอร์โทร", "phone"]) || "").toString().trim();
        if (phoneStr.length === 9 && !phoneStr.startsWith("0")) phoneStr = "0" + phoneStr;
        const custName = getVal(["ชื่อลูกค้า", "name"]);
        const displayIdentity = (custName && custName !== "N/A") ? custName : (phoneStr || "N/A");
        const addressText = getVal(["ที่อยู่", "address"]) || "";
        const shippingFee = getVal(["ค่าส่ง", "shipping"]) || "";
        const dateRaw = getVal(["วันที่-เวลา", "วันที่", "Timestamp", "date"]);
        const dateStr = dateRaw ? dateRaw.toString().split('GMT')[0].trim() : "N/A";
        const totalRaw = getVal(["ยอดรวม", "ราคา", "total", "price"]);
        const total = parseFloat(totalRaw || 0);
        const recordedBy = orderField(order, ["ผู้บันทึก"]).replace(/\s*#\w+$/, '').trim();
        const displayStatus = {
            'รอดำเนินการ': t('admin.orders.pending'),
            'ชำระเงินแล้ว': t('admin.orders.paid'),
            'อยู่ระหว่างจัดส่ง': t('admin.orders.inTransit'),
            [ORDER_DONE]: t('admin.orders.delivered'),
            [ORDER_CANCELLED]: t('admin.orders.cancelled')
        }[status] || status;
        const displayPayment = isCOD ? t('admin.orders.cod') : payMethod.includes('เงินสด') ? 'เงินสด' : t('admin.orders.transfer');
        const channel = orderChannel(order);
        const note = orderNote(order);
        const proofs = orderProofList(order);
        const slipHref = safeHref(slip);
        const eco = isCancelled ? null : orderEconomics(order);

        return `
            <tr class="hover:bg-slate-50/50 transition-colors border-b border-slate-50">
                <td class="order-date px-6 py-4 w-[180px] text-[11px] font-mono text-slate-400 whitespace-nowrap">${esc(dateStr)}</td>
                <td class="order-customer px-6 py-4">
                    <div class="flex flex-col">
                        <span class="font-bold text-slate-700 text-sm">${esc(displayIdentity)}</span>
                        ${phoneStr && phoneStr !== displayIdentity ? `<span class="text-[11px] font-mono text-slate-500">${esc(phoneStr)}</span>` : ''}
                        <div class="flex items-center gap-1">
                            <span class="order-address text-[10px] text-slate-400 truncate max-w-[200px]" title="${esc(addressText)}">${esc(addressText)}</span>
                        </div>
                        ${orderItems.length ? `
                        <ul class="order-items mt-2 flex flex-wrap gap-1.5">
                            ${orderItems.map((item, ii) => `
                            <li class="px-2 py-1 rounded-lg bg-emerald-50 border border-emerald-100 text-[11px] font-bold text-emerald-800">
                                <span class="order-item-text">${esc(item.name)}${item.size ? ` <span class="font-medium text-emerald-600">${esc(item.size)}</span>` : ''}${item.qty ? ` <span class="font-mono">×${item.qty}</span>` : ''}</span>
                                ${item.qty && suppliers !== null ? `
                                <button type="button" onclick="window.editOrderItemSupplier(${vi}, ${ii})"
                                        class="block mt-0.5 text-[10px] font-medium ${supplierOf(item.name) ? 'text-slate-600' : 'text-slate-400'} hover:text-emerald-700 hover:underline text-left">
                                    ${supplierOf(item.name) ? `${t('admin.supplier.label')}: ${esc(supplierOf(item.name))}` : t('admin.supplier.add')}
                                </button>` : ''}
                            </li>`).join('')}
                        </ul>` : ''}
                        ${channel || note || recordedBy ? `
                        <div class="mt-2 flex flex-wrap items-start gap-1.5 text-[11px]">
                            ${channel ? `<span class="px-2 py-0.5 rounded-md bg-slate-100 text-slate-600 font-bold">${esc(channel)}</span>` : ''}
                            ${recordedBy ? `<span class="px-2 py-0.5 rounded-md bg-sky-50 text-sky-700 font-bold">บันทึกโดย ${esc(recordedBy)}</span>` : ''}
                            ${note ? `<span class="text-slate-500 whitespace-pre-line">📝 ${esc(note)}</span>` : ''}
                        </div>` : ''}
                        ${proofs.length ? `
                        <div class="order-proofs mt-2 flex flex-wrap gap-1.5">
                            ${proofs.map((u, pi) => safeHref(u) ? `<a href="${safeHref(u)}" target="_blank" rel="noopener noreferrer" title="หลักฐาน ${pi + 1}"><img src="${safeHref(u)}" alt="หลักฐาน ${pi + 1}" loading="lazy"></a>` : '').join('')}
                        </div>` : ''}
                    </div>
                </td>
                <td class="order-total px-6 py-4 w-[120px] font-bold text-slate-700 font-mono text-sm text-right" data-label="${esc(t('admin.orders.total'))}">
                    ${staff && totalRaw === '' ? '–' : `${total.toLocaleString()} ฿`}
                    ${shippingFee && shippingFee !== "0" ? `<div class="text-[9px] text-slate-400 font-normal">${t('admin.orders.shipping')} ${esc(shippingFee)}</div>` : ''}
                    ${eco && eco.profit !== null ? `<div class="text-[11px] font-medium ${eco.profit < 0 ? 'text-red-600' : 'text-emerald-700'} whitespace-nowrap">กำไร ${Math.round(eco.profit).toLocaleString()} ฿</div>` : ''}
                </td>
                <td class="order-status px-6 py-4 w-[120px] text-center">
                    <div class="flex flex-col items-center gap-1">
                        <span class="px-2.5 py-1 rounded-lg text-[10px] font-bold tracking-tight whitespace-nowrap ${isCancelled ? 'bg-red-50 text-red-600 border border-red-100' : isConfirmed ? 'bg-emerald-50 text-emerald-600 border border-emerald-100' : 'bg-amber-50 text-amber-600 border border-amber-100'}">
                            ${esc(displayStatus)}
                        </span>
                        <span class="text-[9px] font-bold ${isCOD ? 'text-blue-500' : 'text-slate-400'} uppercase tracking-tighter">
                            ${displayPayment}
                        </span>
                    </div>
                </td>
                ${staff ? '' : `<td class="order-actions px-6 py-4 w-[250px] text-right">
                    <div class="flex justify-end gap-2 flex-wrap">
                        <button onclick="window.editOrderAt(${vi})"
                                class="flex items-center gap-1.5 px-3 py-2 bg-white text-slate-700 text-xs font-bold rounded-xl border border-slate-200 hover:bg-slate-50 transition active:scale-95 shadow-sm">
                            ✏️ แก้ไข
                        </button>
                        <button onclick="window.printLabel(${vi})"
                                class="flex items-center gap-1.5 px-3 py-2 bg-slate-800 text-white text-xs font-bold rounded-xl hover:bg-slate-900 transition active:scale-95 shadow-md">
                            ${t('admin.orders.print')}
                        </button>
                        ${slipHref ? `
                        <a href="${slipHref}" target="_blank" rel="noopener noreferrer"
                           class="flex items-center gap-1.5 px-3 py-2 bg-white text-slate-700 text-xs font-bold rounded-xl border border-slate-200 hover:bg-slate-50 transition active:scale-95 shadow-sm">
                            ${t('admin.orders.slip')}
                        </a>` : '' /* ไม่มีลิงก์สลิป = ไม่แสดงปุ่ม (หน้าร้านไม่มีช่องแนบสลิปแล้ว สลิปมาทาง LINE) */}
                        ${isPending || isInTransit ? `
                        <button onclick="window.updateConfirm(this, ${vi})"
                                class="flex items-center gap-1.5 px-3 py-2 bg-emerald-600 text-white text-xs font-bold rounded-xl hover:bg-emerald-700 transition active:scale-95 shadow-md shadow-emerald-100">
                            ${t('admin.orders.receive')}
                        </button>` : ''}
                        ${!isInTransit && !isDone && !isCancelled ? `
                        <button onclick="window.updateStatusToTransit(this, ${vi})"
                                class="flex items-center gap-1.5 px-3 py-2 bg-blue-600 text-white text-xs font-bold rounded-xl hover:bg-blue-700 transition active:scale-95 shadow-md shadow-blue-100">
                            ${t('admin.orders.ship')}
                        </button>` : ''}
                        ${!isDone && !isPending && !isCancelled ? `
                        <button onclick="window.updateDelivered(this, ${vi})"
                                class="flex items-center gap-1.5 px-3 py-2 bg-emerald-700 text-white text-xs font-bold rounded-xl hover:bg-emerald-800 transition active:scale-95 shadow-md shadow-emerald-100">
                            ${t('admin.orders.complete')}
                        </button>` : ''}
                        ${!isCancelled ? `
                        <button onclick="window.updateCancelled(this, ${vi})"
                                class="flex items-center gap-1.5 px-3 py-2 bg-white text-red-600 text-xs font-bold rounded-xl border border-red-200 hover:bg-red-50 transition active:scale-95">
                            ${t('admin.orders.cancel')}
                        </button>` : ''}
                    </div>
                </td>`}
            </tr>`;
    }).join('');

    if (!visibleOrders.length) {
        const filtered = rawOrders.length > 0;
        body.innerHTML = `<tr><td colspan="5" class="px-6 py-10 text-center text-sm text-slate-400">${filtered ? 'ไม่พบออเดอร์ที่ตรงกับการค้นหา' : 'ยังไม่มีออเดอร์'}</td></tr>`;
    }
    renderPagination(sortedOrders.length);
}

function renderPagination(totalItems) {
    const container = document.getElementById('orderPagination');
    container.innerHTML = "";
    const totalPages = Math.ceil(totalItems / ITEMS_PER_PAGE);
    if (totalPages <= 1) return;

    const go = (page) => {
        currentPage = Math.min(totalPages, Math.max(1, page));
        renderOrdersTable();
        document.getElementById('orderTableBody')?.closest('section, div')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    };
    const mkBtn = (label, page, { active = false, disabled = false } = {}) => {
        const btn = document.createElement('button');
        btn.textContent = label;
        btn.disabled = disabled;
        btn.className = `min-w-8 h-8 px-2 rounded-lg text-xs font-bold transition-all ${active ? 'bg-emerald-600 text-white shadow-md shadow-emerald-100' : 'bg-white text-slate-500 border border-slate-200 hover:border-emerald-300'} ${disabled ? 'opacity-40 cursor-not-allowed' : ''}`;
        if (!disabled && !active) btn.onclick = () => go(page);
        container.appendChild(btn);
    };
    const gap = () => { const s = document.createElement('span'); s.textContent = '…'; s.className = 'px-1 text-slate-400 text-xs self-center'; container.appendChild(s); };

    mkBtn('‹', currentPage - 1, { disabled: currentPage === 1 });
    // แสดงหน้าแรก หน้าสุดท้าย และหน้ารอบๆ หน้าปัจจุบัน ที่เหลือย่อเป็น …
    const pages = new Set([1, totalPages, currentPage - 1, currentPage, currentPage + 1].filter(n => n >= 1 && n <= totalPages));
    let prev = 0;
    [...pages].sort((a, b) => a - b).forEach(n => {
        if (n - prev > 1) gap();
        mkBtn(String(n), n, { active: n === currentPage });
        prev = n;
    });
    mkBtn('›', currentPage + 1, { disabled: currentPage === totalPages });
}

// ส่งสถานะใหม่ไป GAS แล้วตรวจผลจริง (ตอบเป็น JSON อ่านได้เพราะใช้ text/plain ไม่ติด CORS)
async function postOrderStatus(order, status, tracking) {
    const { name, slip, date } = orderKeyFields(order);
    const res = await fetch(GAS_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: withAdminKey({ action: "updateStatus", name, slipUrl: slip, date, status, ...(tracking ? { tracking } : {}) })
    });
    const j = await res.json();
    if (j.result !== "success") throw new Error(j.error || "update failed");
    if (j.stock?.error) showToast("ตัดสต๊อกไม่สำเร็จ ตรวจสต๊อกในหน้าสินค้า", "error");
    if (j.stock?.cut?.length || status === ORDER_CANCELLED) loadProducts();
    return { name, slip, stock: j.stock };
}

async function changeOrderStatus(btn, vi, newStatus, confirmTitle, confirmMsg, tracking) {
    const order = visibleOrders[vi];
    if (!order) return;
    if (!(await customConfirm(confirmTitle, confirmMsg(orderKeyFields(order).name), ""))) return;
    const label = btn.textContent;
    btn.disabled = true;
    btn.textContent = "กำลังอัปเดต...";
    try {
        const { name, slip, stock } = await postOrderStatus(order, newStatus, tracking);
        showToast("อัปเดตสถานะเรียบร้อย" + stockNote(stock), "success");
        updateLocalOrderStatus(name, slip, newStatus); // render ตารางใหม่ทันที
        setTimeout(loadData, 5000);
    } catch (e) {
        console.error("updateStatus failed:", e);
        showToast("อัปเดตสถานะไม่สำเร็จ: " + e.message, "error");
        btn.disabled = false;
        btn.textContent = label;
    }
}

function updateConfirm(btn, vi) {
    return changeOrderStatus(btn, vi, "ชำระเงินแล้ว", "ยืนยันออเดอร์",
        (name) => `ต้องการยืนยันการรับเงินของคุณ ${name} ใช่หรือไม่?`);
}

window.updateDelivered = function(btn, vi) {
    return changeOrderStatus(btn, vi, ORDER_DONE, "ยืนยันส่งเรียบร้อย",
        (name) => `คุณ ${name} ได้รับสินค้าและชำระเงินเรียบร้อยแล้ว ใช่หรือไม่?`);
};

window.updateCancelled = function(btn, vi) {
    return changeOrderStatus(btn, vi, ORDER_CANCELLED, "ยกเลิกออเดอร์",
        (name) => `ต้องการยกเลิกออเดอร์ของคุณ ${name} ใช่หรือไม่? ออเดอร์ที่ยกเลิกจะไม่ถูกนับในยอดขาย`);
};

window.editOrderItemSupplier = function(vi, itemIndex) {
    const order = visibleOrders[vi];
    if (!order) return;
    const keys = Object.keys(order);
    const itemsKey = keys.find(k => ["รายการ", "items"].some(x => k.toLowerCase().includes(x))) || keys[5];
    const item = parseOrderItems(order[itemsKey])[itemIndex];
    if (item) editSupplierFor(item.name);
};

window.editSupplierAt = (i) => productGroupNames[i] !== undefined && editSupplierFor(productGroupNames[i]);

window.updateStatusToTransit = function(btn, vi) {
    const tracking = prompt("กรุณากรอกเลขพัสดุ / หมายเหตุการจัดส่ง (ถ้ามี):", "");
    if (tracking === null) return; // Cancelled
    return changeOrderStatus(btn, vi, "อยู่ระหว่างจัดส่ง", "ยืนยันจัดส่ง",
        (name) => `ต้องการอัปเดตสถานะของคุณ ${name} เป็น 'อยู่ระหว่างจัดส่ง' ใช่หรือไม่?`, tracking.trim());
};

function updateLocalOrderStatus(name, slip, newStatus) {
    if (!rawOrders) return;
    // ใช้ orderKeyFields ตัวเดียวกับตอนส่งไป GAS: หัวคอลัมน์สลิปในชีตคือ "สลิป" ซึ่งการค้นด้วยคำว่า "ลิงก์สลิป"/"slip" หาไม่เจอ
    // แถวจึงไม่อัปเดตทันที ปุ่มค้าง "กำลังอัปเดต..." จนตารางโหลดใหม่ใน 5 วินาที
    const orderIndex = rawOrders.findIndex(o => {
        const fields = orderKeyFields(o);
        return fields.name === name && fields.slip === slip;
    });
    
    if (orderIndex > -1) {
        const keys = Object.keys(rawOrders[orderIndex]);
        const statusKey = keys.find(k => ["สถานะ", "status"].some(t => k.toLowerCase().includes(t.toLowerCase()))) || keys[8] || "สถานะ";
        rawOrders[orderIndex][statusKey] = newStatus;
        
        // Save to localStorage to persist across reloads while Sheets cache updates
        try {
            const stored = JSON.parse(localStorage.getItem('localOrderUpdates') || '{}');
            stored[name + "|" + slip] = { status: newStatus, timestamp: Date.now() };
            localStorage.setItem('localOrderUpdates', JSON.stringify(stored));
        } catch(e) {}

        processSales(); // Refresh total sales count
    }
}

function printLabel(vi) {
    const order = visibleOrders[vi];
    if (!order) return;
    const idx = rawOrders.indexOf(order);
    const keys = Object.keys(order);
    const getVal = (targets) => {
        for (let t of targets) { if (order[t] !== undefined) return order[t]; }
        const foundK = keys.find(k => targets.some(t => k.toLowerCase().includes(t.toLowerCase())));
        if (foundK) return order[foundK];
        // Fallbacks based on typical column positions
        if (targets.includes("ชื่อ")) return order[keys[1]];
        if (targets.includes("เบอร์")) return order[keys[2]];
        if (targets.includes("ที่อยู่")) return order[keys[3]];
        if (targets.includes("รายการ")) return order[keys[5]];
        if (targets.includes("ยอด")) return order[keys[6]];
        if (targets.includes("วิธีชำระ")) return order[keys[8]];
        return "";
    };

    const nameRaw = (getVal(["ชื่อลูกค้า", "ชื่อ", "name"]) || "").toString().trim();
    let name = nameRaw;
    if (name && !name.startsWith("คุณ")) {
        name = "คุณ " + name;
    }
    
    let phoneStr = (getVal(["เบอร์โทรศัพท์", "เบอร์โทร", "phone"]) || "").toString().trim();
    if (phoneStr.length === 9 && !phoneStr.startsWith("0")) phoneStr = "0" + phoneStr;
    const address = getVal(["ที่อยู่จัดส่ง", "ที่อยู่", "address"]);
    const items = getVal(["รายการสินค้า", "items", "รายการ"]);
    const total = getVal(["ยอดรวม", "total", "ราคา"]);
    
    let rawStatus = (getVal(["สถานะ", "status"]) || "").toString().trim();
    let slip = (getVal(["ลิงก์สลิป", "slipUrl", "slip"]) || "").toString().trim();
    let payMethod = (getVal(["วิธีชำระเงิน", "paymentMethod", "payment"]) || "").toString().trim();
    let isCOD = slip.includes("COD") || rawStatus.includes("เก็บเงินปลายทาง") || payMethod.includes("เก็บเงินปลายทาง");

    const printWindow = window.open('', '_blank');
    if (!printWindow) { showToast("เบราว์เซอร์บล็อกหน้าต่างพิมพ์ กรุณาอนุญาต pop-up ของเว็บนี้", "error"); return; }
    printWindow.document.write(`
        <html>
        <head>
            <title>Shipping Label - ${esc(name)}</title>
            <style>
                @import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;700&family=Noto+Sans+Thai:wght@400;700&display=swap');
                body { font-family: -apple-system, BlinkMacSystemFont, 'SF Pro Text', 'SF Pro Display', 'Sukhumvit Set', 'Helvetica Neue', 'Inter', 'Noto Sans Thai', 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', 'Apple SD Gothic Neo', 'Malgun Gothic', 'Segoe UI', Roboto, sans-serif; padding: 20px; color: #333; }
                .label-container { border: 2px solid #000; padding: 20px; width: 400px; margin: 0 auto; position: relative; }
                .shop-name { font-size: 24px; font-weight: bold; border-bottom: 2px solid #000; padding-bottom: 10px; margin-bottom: 15px; display: flex; justify-content: space-between; align-items: center; }
                .recipient-section { margin-bottom: 20px; }
                .recipient-title { font-size: 14px; text-decoration: underline; margin-bottom: 5px; }
                .recipient-name { font-size: 20px; font-weight: bold; margin-bottom: 5px; }
                .recipient-address { font-size: 16px; line-height: 1.4; }
                .cod-badge { border: 4px solid #000; padding: 10px; text-align: center; margin-top: 15px; font-size: 20px; font-weight: bold; }
                .footer { margin-top: 20px; font-size: 10px; text-align: center; opacity: 0.5; }
                @media print { .no-print { display: none; } }
            </style>
        </head>
        <body onload="window.print()">
            <div class="label-container">
                <div class="shop-name">
                    <span>${esc(SHOP_NAME)}</span>
                    <span style="font-size: 12px;">Order #${idx + 1}</span>
                </div>
                
                <div class="recipient-section">
                    <div class="recipient-title">ผู้รับ (To):</div>
                    <div class="recipient-name">${esc(name)}</div>
                    <div class="recipient-name">${esc(phoneStr)}</div>
                    <div class="recipient-address">${esc(address)}</div>
                </div>

                ${isCOD ? `
                <div class="cod-badge">
                    เก็บเงินปลายทาง (COD)<br>
                    ยอดเงิน: ${(parseFloat(total) || 0).toLocaleString()} ฿
                </div>
                ` : ''}

                <div class="footer">
                    ขอบคุณที่ใช้บริการ ${esc(SHOP_NAME)}
                </div>
            </div>
            <div style="text-align: center; margin-top: 20px;" class="no-print">
                <button onclick="window.print()" style="padding: 10px 20px; font-weight: bold;">สั่งพิมพ์อีกครั้ง</button>
            </div>
        </body>
        </html>
    `);
    printWindow.document.close();
}




// --- PRODUCT MANAGEMENT ---
async function loadProducts() {
    try {
        const res = await fetch(`${GAS_URL}?action=getProducts&t=${Date.now()}`);
        const data = await res.json();
        if (!data || data.error || data.length < 1) {
            rawProducts = [];
        } else {
            // แปลง Array เป็น Object เพื่อความสะดวกในการ Render
            const headers = data[0];
            rawProducts = data.slice(1).map(row => {
                return {
                    name: row[0],
                    size: row[1],
                    price: row[2],
                    note: row[3],
                    image: row[4],
                    tags: row[5],
                    status: row[6],
                    stock: row[7],
                    sold_count: row[8],
                    category: row[9] || "อื่นๆ"
                };
            });
        }
        buildCatalogIndex();
        renderProductsTable();
        if (rawOrders.length) renderOrdersTable();
        renderOverviewExtras();
    } catch (err) {
        console.error("Load Products Error:", err);
        showToast("โหลดข้อมูลสินค้าล้มเหลว", "error");
    }
}

// ชื่อสินค้าตามลำดับแถวในตาราง ปุ่มแก้ไข/ลบอ้างด้วย index (ชื่อที่มี ' หรือ " จะไม่ทำ onclick พัง)
let productGroupNames = [];

// รวมแถวในชีต (แถวละขนาด) เป็นสินค้า พร้อมสต๊อก/ต้นทุน/กำไร
function groupProducts() {
    const grouped = new Map();
    rawProducts.forEach(p => {
        if (!p.name) return;
        if (!grouped.has(p.name)) grouped.set(p.name, { ...p, variants: [] });
        grouped.get(p.name).variants.push({
            size: p.size, price: parseFloat(p.price) || 0, cost: costOf(p.name, p.size),
            stock: parseInt(p.stock) || 0, sold: parseInt(p.sold_count) || 0
        });
    });
    return [...grouped.values()].map(g => {
        const costed = g.variants.filter(v => v.cost !== null && v.price > 0);
        const margins = costed.map(v => (v.price - v.cost) / v.price * 100);
        const totalStock = g.variants.reduce((n, v) => n + v.stock, 0);
        return {
            ...g,
            category: (g.category || 'N/A').toString().trim(),
            minPrice: Math.min(...g.variants.map(v => v.price)),
            totalStock,
            totalSold: g.variants.reduce((n, v) => n + v.sold, 0),
            out: totalStock <= 0 || ['หมด', '0', 'sold out'].includes((g.status ?? '').toString().toLowerCase()),
            low: g.variants.some(v => v.stock > 0 && v.stock < 5),
            costs: costed.map(v => v.cost),
            costMissing: g.variants.filter(v => v.cost === null).length,
            profits: costed.map(v => v.price - v.cost),
            minMargin: margins.length ? Math.min(...margins) : null,
            maxMargin: margins.length ? Math.max(...margins) : null
        };
    });
}

const searchWords = (id) => (document.getElementById(id)?.value || '').trim().toLowerCase().split(/\s+/).filter(Boolean);
const rangeText = (list) => {
    const fmt = (n) => Math.round(n).toLocaleString();
    const lo = fmt(Math.min(...list)), hi = fmt(Math.max(...list));
    return lo === hi ? lo : `${lo}–${hi}`;
};

// เติมตัวเลือกใน select จากข้อมูลจริง โดยคงตัวเลือกแรก ("ทุก...") และค่าที่เลือกอยู่
function fillSelect(id, values) {
    const el = document.getElementById(id);
    if (!el) return;
    const keep = el.value;
    while (el.options.length > 1) el.remove(1);
    values.filter(Boolean).forEach(v => el.add(new Option(v, v)));
    el.value = keep;
    if (el.selectedIndex === -1) el.value = '';
}

function filterProducts() { renderProductsTable(); }
function resetProductFilters() {
    ['prodSearch', 'prodCat', 'prodStock', 'prodSupplier', 'prodCostFilter', 'prodSort'].forEach(id => { document.getElementById(id).value = ''; });
    renderProductsTable();
}

function renderProductsTable() {
    const body = document.getElementById('productTableBody');
    if (!body) return;
    const all = groupProducts();
    fillSelect('prodCat', [...new Set(all.map(p => p.category))].sort());
    fillSelect('prodSupplier', [...new Set(all.map(p => supplierOf(p.name)))].sort());
    const val = (id) => document.getElementById(id).value;
    const words = searchWords('prodSearch'), cat = val('prodCat'), stock = val('prodStock'), sup = val('prodSupplier'), costF = val('prodCostFilter');

    const list = all.filter(p => {
        const hay = [p.name, p.category, p.tags, supplierOf(p.name), ...p.variants.map(v => v.size)].join(' ').toLowerCase();
        return words.every(w => hay.includes(w))
            && (!cat || p.category === cat)
            && (!sup || supplierOf(p.name) === sup)
            && (!stock || (stock === 'out' ? p.out : stock === 'low' ? p.low && !p.out : !p.out))
            && (!costF || (costF === 'missing' ? p.costMissing > 0 : costF === 'done' ? p.costMissing === 0 : p.minMargin !== null && p.minMargin < 30));
    });
    const by = {
        name: (a, b) => a.name.toString().localeCompare(b.name.toString(), 'th'),
        priceAsc: (a, b) => a.minPrice - b.minPrice,
        priceDesc: (a, b) => b.minPrice - a.minPrice,
        stock: (a, b) => a.totalStock - b.totalStock,
        sold: (a, b) => b.totalSold - a.totalSold,
        margin: (a, b) => (a.minMargin ?? 1e9) - (b.minMargin ?? 1e9)
    }[val('prodSort')];
    if (by) list.sort(by);

    document.getElementById('productCount').textContent = `แสดง ${list.length.toLocaleString()} จาก ${all.length.toLocaleString()} สินค้า`;
    productGroupNames = list.map(p => p.name);
    if (!list.length) {
        body.innerHTML = `<tr><td colspan="12" class="px-6 py-10 text-center text-sm text-slate-500">${all.length ? 'ไม่พบสินค้าที่ตรงกับตัวกรอง' : t('admin.dynamic.noProducts')}</td></tr>`;
        return;
    }
    const costCell = (p, gi) => {
        if (!extras) return '—';
        return `<button type="button" onclick="editCostAt(${gi})" title="แก้ต้นทุน" class="${p.costs.length ? 'font-semibold text-slate-700 hover:underline' : 'cost-missing'}">${p.costs.length ? `${rangeText(p.costs)} ฿` : 'ใส่ต้นทุน'}</button>
                ${p.costs.length && p.costMissing ? `<div class="text-[11px] text-amber-700">ขาด ${p.costMissing} ขนาด</div>` : ''}`;
    };
    body.innerHTML = list.map((p, gi) => `<tr>
            <td class="prod-img px-6 py-3"><img src="${esc((p.image || '').toString().split(',')[0].trim())}" alt="" loading="lazy" class="w-10 h-10 object-cover rounded-lg bg-slate-100" onerror="this.style.visibility='hidden'"></td>
            <td class="prod-name px-6 py-3 font-bold">${esc(p.name)}</td>
            <td class="prod-supplier px-6 py-3">
                <button type="button" onclick="editSupplierAt(${gi})" ${suppliers === null ? 'disabled' : ''}
                        class="text-xs text-left ${supplierOf(p.name) ? 'font-bold text-slate-700' : 'text-slate-400'} hover:text-emerald-700 hover:underline disabled:no-underline disabled:cursor-not-allowed">
                    ${supplierOf(p.name) ? esc(supplierOf(p.name)) : (suppliers === null ? '—' : t('admin.supplier.add'))}
                </button>
            </td>
            <td class="prod-cat px-6 py-3"><span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-500">${esc(p.category)}</span></td>
            <td class="prod-sizes px-6 py-3 text-slate-500 text-xs">${esc(p.variants.map(v => v.size).join(', '))}</td>
            <td class="prod-stat prod-price px-6 py-3 font-bold text-emerald-600 whitespace-nowrap" data-label="${esc(t('admin.products.startPrice'))}">${p.minPrice.toLocaleString()} ฿ +</td>
            <td class="prod-stat prod-cost px-6 py-3 whitespace-nowrap" data-label="ต้นทุน">${costCell(p, gi)}</td>
            <td class="prod-stat prod-profit px-6 py-3 whitespace-nowrap" data-label="กำไร">
                ${p.profits.length ? `<span class="font-semibold ${p.minMargin < 0 ? 'text-red-600' : 'text-slate-700'}">${rangeText(p.profits)} ฿</span><div class="text-[11px] ${p.minMargin < 30 ? 'text-amber-700' : 'text-slate-500'}">${rangeText([p.minMargin, p.maxMargin])}%</div>` : '—'}
            </td>
            <td class="prod-stat prod-stock px-6 py-3 font-bold ${p.totalStock < 5 ? 'text-red-500' : 'text-slate-600'}" data-label="${esc(t('admin.products.totalStock'))}">${p.totalStock}</td>
            <td class="prod-stat prod-sold px-6 py-3 text-slate-400 font-bold" data-label="${esc(t('common.sold'))}">${p.totalSold}</td>
            <td class="prod-status px-6 py-3"><span class="px-2 py-0.5 rounded-full text-[10px] font-bold whitespace-nowrap ${p.out ? 'bg-red-100 text-red-600' : 'bg-emerald-100 text-emerald-600'}">${p.out ? t('admin.products.out') : t('admin.products.available')}</span></td>
            <td class="prod-actions px-6 py-3 text-right whitespace-nowrap">
                <button onclick="editProductAt(${gi})" aria-label="แก้ไขสินค้า" class="p-2 text-slate-400 hover:text-emerald-600 transition">
                    <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z"></path></svg>
                </button>
                <button onclick="deleteProductAt(${gi})" aria-label="ลบสินค้า" class="p-2 text-slate-400 hover:text-red-500 transition">
                    <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"></path></svg>
                </button>
            </td>
        </tr>`).join('');
}

function toggleProductModal(show, mode = 'add', type = 'herb') { 
    const modal = document.getElementById('productModal');
    const title = document.getElementById('modalTitle');
    const btn = document.getElementById('saveProductBtn');
    const categorySelect = document.getElementById('pCategory');
    
    isEditMode = mode === 'edit';
    title.innerText = isEditMode ? "แก้ไขสินค้า" : (type === 'herb' ? "เพิ่มสมุนไพรใหม่" : "เพิ่มอุปกรณ์ใหม่");
    btn.innerText = isEditMode ? "บันทึกการแก้ไข" : "บันทึกและขึ้นขายทันที";
    
    if(!show) {
        document.getElementById('productForm').reset();
        document.getElementById('variantContainer').innerHTML = "";
        addVariant();
        modal.classList.add('hidden');
        return;
    }

    if (!isEditMode) {
        document.getElementById('productForm').reset();
        document.getElementById('variantContainer').innerHTML = "";
        // เซ็ตหมวดหมู่เริ่มต้นตามประเภทที่กด
        categorySelect.value = "Sativa";
        
        addVariant(); // เรียก addVariant หลังจากเซ็ตหมวดหมู่แล้วเพื่อให้หน่วยเปลี่ยนตาม
    }
    
    modal.classList.remove('hidden'); 
}

// ค่าทุกช่องในฟอร์มยกเว้นต้นทุน: ใช้ดูว่าแก้แค่ต้นทุนหรือเปล่า (ต้นทุนไม่ได้อยู่ในชีต จึงไม่ต้องเขียนแถวสินค้าใหม่)
let productFormSnapshot = '';
function productFormState() {
    return JSON.stringify([
        ...['pName', 'pCategory', 'pNote', 'pTags', 'pImage'].map(id => document.getElementById(id).value),
        ...[...document.querySelectorAll('#variantContainer input:not(.v-cost)')].map(i => i.value)
    ]);
}

function editProduct(name) {
    const variants = rawProducts.filter(p => p.name === name);
    if(variants.length === 0) return;
    const base = variants[0];
    oldProductName = name;
    originalVariants = variants.map(v => ({ size: v.size, price: v.price }));
    document.getElementById('pName').value = base.name;
    // หมวดในชีตที่ไม่มีในตัวเลือก (trim, flower ฯลฯ) ต้องเพิ่มเข้าไปก่อน ไม่งั้นช่องว่าง แล้วบันทึกกลายเป็น "อื่นๆ"
    const catEl = document.getElementById('pCategory');
    const baseCat = (base.category || "Hybrid").toString();
    if (![...catEl.options].some(o => o.value === baseCat)) catEl.add(new Option(baseCat, baseCat));
    catEl.value = baseCat;
    document.getElementById('pNote').value = base.note || "";
    document.getElementById('pTags').value = base.tags || "";
    document.getElementById('productForm').dataset.existingImage = base.image || "";
    const container = document.getElementById('variantContainer'); container.innerHTML = "";
    variants.forEach(v => addVariant(v.size, v.price, v.stock, v.sold_count, costOf(v.name, v.size) ?? ""));
    document.getElementById('pImage').value = '';
    productFormSnapshot = productFormState();
    toggleProductModal(true, 'edit');
}

async function deleteFullProduct(name) {
    if(!(await customConfirm("ลบสินค้า", `คุณแน่ใจใช่ไหมที่จะลบ "${name}" ออกจากระบบถาวร?`, ""))) return;
    showToast("กำลังลบข้อมูล...", "success");
    try {
        // GAS ลบทุกขนาดของชื่อนี้ในคำสั่งเดียว · ส่งชื่อตามที่อยู่ในชีตเป๊ะ (ห้าม trim ไม่งั้นชื่อที่มีช่องว่างท้ายจะหาไม่เจอ)
        const res = await fetch(GAS_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'text/plain;charset=utf-8' },
            body: withAdminKey({ action: "deleteProduct", name })
        });
        const j = await res.json();
        if (j.result !== "success") throw new Error(j.error || "delete failed");
        showToast("ลบสินค้าเรียบร้อยแล้ว", "success");
    } catch (e) {
        console.error("Delete product failed:", e);
        showToast("ลบสินค้าไม่สำเร็จ: " + e.message, "error");
    }
    loadProducts();
}

async function deleteAllProducts() {
    if(!(await customConfirm("ลบสินค้าทั้งหมด", "คุณแน่ใจใช่ไหมที่จะลบสินค้า 'ทุกรายการ' ออกจากระบบถาวร? การกระทำนี้ไม่สามารถย้อนกลับได้!", "⚠️"))) return;
    
    showToast("กำลังเริ่มการลบสินค้าทั้งหมด...", "success");
    try {
        const res = await fetch(GAS_URL, { 
            method: 'POST', 
            // สำหรับลบทั้งหมด เราต้องรอผล (success/error) จึงใช้ mode: 'cors' แต่ต้องเป็น text/plain
            headers: { 'Content-Type': 'text/plain' },
            body: withAdminKey({ action: "clearProducts" }) 
        });
        const result = await res.json();
        if (result.result === "success") {
            showToast("ลบสินค้าทั้งหมดเรียบร้อยแล้ว", "success");
            loadProducts();
        } else {
            throw new Error(result.error || "Unknown error");
        }
    } catch (err) {
        console.error("Delete all failed:", err);
        showToast("ล้มเหลว: " + err.message, "error");
    }
}

async function saveProduct() {
    const btn = document.getElementById('saveProductBtn');
    const fileInput = document.getElementById('pImage');
    const name = document.getElementById('pName').value.trim();
    const category = document.getElementById('pCategory').value;
    const note = document.getElementById('pNote').value.trim();
    const tags = document.getElementById('pTags').value.trim();
    const variantRows = document.querySelectorAll('.variant-row');
    
    const variants = Array.from(variantRows).map(row => ({
        size: row.querySelector('.v-size').value.trim() || "Standard",
        price: parseFloat(row.querySelector('.v-price').value),
        stock: Math.max(0, parseInt(row.querySelector('.v-stock').value) || 0),
        sold: Math.max(0, parseInt(row.querySelector('.v-sold').value) || 0)
    }));
    const costs = Object.fromEntries(Array.from(variantRows).map((row, i) => [variants[i].size, Number(row.querySelector('.v-cost').value) || 0]));

    if (isEditMode && extras && productFormState() === productFormSnapshot) {
        btn.disabled = true;
        try {
            await saveCosts([{ name: oldProductName, costs, replace: true }]);
            showToast("บันทึกต้นทุนแล้ว", "success");
            toggleProductModal(false);
        } catch (e) {
            showToast("บันทึกต้นทุนไม่สำเร็จ: " + e.message, "error");
        }
        btn.disabled = false;
        return;
    }

    if (!name || variants.length === 0) return showToast("กรุณากรอกชื่อสินค้าและตัวเลือกราคาอย่างน้อย 1 แบบ", "error");
    // ราคาว่าง/0 เคยถูกบันทึกเป็น 0 บาทเงียบๆ
    if (variants.some(v => !(v.price > 0))) return showToast("กรุณากรอกราคาให้ครบทุกขนาด (มากกว่า 0)", "error");
    const sizeKeys = variants.map(v => v.size.toUpperCase());
    if (new Set(sizeKeys).size !== sizeKeys.length) return showToast("มีขนาดซ้ำกัน กรุณาตรวจสอบช่อง รุ่น/ขนาด", "error");

    // updateProduct แทนที่ทุกแถวของชื่อปลายทาง: ชื่อซ้ำสินค้าอื่น = ทับสินค้าเดิมทั้งหมด
    const clash = rawProducts.some(p => (p.name || "").toString().trim().toLowerCase() === name.toLowerCase()
        && (!isEditMode || (p.name || "").toString().trim().toLowerCase() !== oldProductName.toString().trim().toLowerCase()));
    if (clash && !(await customConfirm("ชื่อสินค้าซ้ำ", `มีสินค้าชื่อ "${name}" อยู่แล้ว ถ้าบันทึกต่อ ข้อมูลเดิมของสินค้านั้นจะถูกแทนที่ทั้งหมด ต้องการบันทึกต่อหรือไม่?`, "⚠️"))) return;

    btn.disabled = true;
    btn.innerHTML = isEditMode ? "กำลังบันทึก..." : "กำลังอัปโหลดรูป...";

    let imageUrl = document.getElementById('productForm').dataset.existingImage || "";
    const imgbbUrl = getImgbbUploadUrl();
    
    if (fileInput.files.length > 0 && imgbbUrl) {
        try {
            btn.innerHTML = "กำลังบีบอัดรูปภาพ...";
            const optimizedImg = await compressImage(fileInput.files[0]);
            btn.innerHTML = "กำลังอัปโหลดรูปภาพ...";
            const formData = new FormData(); 
            formData.append('image', optimizedImg);
            const imgRes = await fetch(imgbbUrl, { method: 'POST', body: formData });
            const imgData = await imgRes.json();
            if (imgData.success) imageUrl = imgData.data.url;
        } catch(e) { 
            console.error("Img Upload Fail", e); 
            showToast("อัปโหลดรูปภาพล้มเหลว", "error"); 
        }
    }

    try {
        showToast(isEditMode ? "กำลังอัปเดตข้อมูล..." : "กำลังบันทึกสินค้า...", "success");

        // ส่งข้อมูลเข้า GAS แบบ Bundle ทีเดียวจบ (Atomic Update)
        const response = await fetch(GAS_URL, { 
            method: 'POST', 
            headers: { 'Content-Type': 'text/plain' },
            body: withAdminKey({ 
                action: "updateProduct", 
                oldName: isEditMode ? oldProductName : name,
                name: name, 
                category: category, 
                note: note, 
                tags: tags, 
                image: imageUrl, 
                variants: variants 
            }) 
        });

        const result = await response.json();
        if (result.result === "success") {
            if (extras) {
                try { await saveCosts([{ name, costs, replace: true }]); }
                catch (e) { showToast("บันทึกสินค้าแล้ว แต่ต้นทุนไม่สำเร็จ: " + e.message, "error"); }
            }
            showToast(isEditMode ? "แก้ไขข้อมูลสำเร็จ!" : "เพิ่มสินค้าสำเร็จ!", "success");
            toggleProductModal(false); 
            setTimeout(loadProducts, 1500); 
        } else {
            throw new Error(result.error || "GAS Error");
        }
    } catch (err) { 
        console.error("Save error:", err);
        showToast("เกิดข้อผิดพลาดในการบันทึก: " + err.message, "error");
    } finally { 
        btn.disabled = false; 
        btn.innerHTML = isEditMode ? "บันทึกการแก้ไข" : "บันทึกและขึ้นขายทันที"; 
    }
}

// --- PROMPTPAY MANAGEMENT ---
let promptpayList = [];
let editingPromptpayId = null;

async function loadPromptpayData() {
    try {
        const res = await fetch(`${GAS_URL}?action=getBank`);
        const data = await res.json();
        
        // If GAS has data (more than just headers)
        if (data && data.length > 1) {
            promptpayList = data.slice(1).map(row => ({
                name: row[0],
                bank: row[1],
                number: row[2],
                qrImage: row[3],
                status: row[4] || 'active'
            }));
            savePromptpayToStorage(); // Update local backup
        } else {
            // If GAS is empty, try loading from local storage
            const stored = localStorage.getItem('promptpayData');
            if (stored) {
                promptpayList = JSON.parse(stored);
                console.log("GAS empty, loaded from LocalStorage");
            }
        }
        renderPromptpayTable();
    } catch (err) {
        console.error("Load Settings Error:", err);
        const stored = localStorage.getItem('promptpayData');
        promptpayList = stored ? JSON.parse(stored) : [];
        renderPromptpayTable();
    }
}

function savePromptpayToStorage() {
    localStorage.setItem('promptpayData', JSON.stringify(promptpayList));
}

function renderPromptpayTable() {
    const tbody = document.getElementById('promptpayTableBody');
    tbody.innerHTML = "";
    
    if (promptpayList.length === 0) {
        tbody.innerHTML = `<tr><td colspan="6" class="px-6 py-8 text-center text-slate-400">${t('admin.promptpay.none')}</td></tr>`;
        return;
    }

    promptpayList.forEach((pp, idx) => {
        tbody.innerHTML += `<tr class="hover:bg-slate-50 transition">
            <td class="pp-qr px-6 py-4">
                ${pp.qrImage ? `<img src="${esc(pp.qrImage)}" alt="" class="w-12 h-12 object-cover rounded-lg shadow-sm border border-slate-100">` : '<div class="w-12 h-12 bg-slate-100 rounded-lg flex items-center justify-center"><span class="text-xs text-slate-400">ไม่มี</span></div>'}
            </td>
            <td class="pp-name px-6 py-4 font-bold text-slate-800">${esc(pp.name)}</td>
            <td class="pp-bank px-6 py-4 text-slate-600">${esc(pp.bank)}</td>
            <td class="pp-number px-6 py-4 font-mono text-sm text-slate-600">${esc(pp.number)}</td>
            <td class="pp-status px-6 py-4">
                <span class="px-3 py-1 rounded-full text-[10px] font-bold ${pp.status === 'active' ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-600'}">
                    ${pp.status === 'active' ? t('admin.promptpay.active') : t('admin.promptpay.inactive')}
                </span>
            </td>
            <td class="pp-actions px-6 py-4 text-right flex gap-2 justify-end">
                <button onclick="editPromptpay(${idx})" class="p-2 text-slate-400 hover:text-blue-600 transition">
                    <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z"></path></svg>
                </button>
                <button onclick="deletePromptpay(${idx})" class="p-2 text-slate-400 hover:text-red-500 transition">
                    <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"></path></svg>
                </button>
            </td>
        </tr>`;
    });
}

// รูป QR ที่อัปโหลด ImgBB ไม่สำเร็จจะเป็น data URL (base64) ยาวมาก แต่เซลล์ชีตรับได้ไม่เกิน 50,000 ตัวอักษร
// จึงย่อเป็น PNG ไม่เกิน 400px ก่อนส่ง (QR ขาวดำบีบอัดได้ดี และยังสแกนได้)
const QR_MAX_CHARS = 40000;
function shrinkQrDataUrl(dataUrl) {
    return new Promise(resolve => {
        const img = new Image();
        img.onload = () => {
            for (const size of [400, 300, 220]) {
                const scale = Math.min(1, size / Math.max(img.width, img.height));
                const canvas = document.createElement('canvas');
                canvas.width = Math.round(img.width * scale);
                canvas.height = Math.round(img.height * scale);
                const ctx = canvas.getContext('2d');
                ctx.fillStyle = '#fff';
                ctx.fillRect(0, 0, canvas.width, canvas.height);
                ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
                const out = canvas.toDataURL('image/png');
                if (out.length <= QR_MAX_CHARS) return resolve(out);
            }
            resolve(dataUrl);
        };
        img.onerror = () => resolve(dataUrl);
        img.src = dataUrl;
    });
}

async function buildPromptpayPayload() {
    let changed = false;
    for (const pp of promptpayList) {
        if (typeof pp.qrImage === 'string' && pp.qrImage.startsWith('data:') && pp.qrImage.length > QR_MAX_CHARS) {
            pp.qrImage = await shrinkQrDataUrl(pp.qrImage);
            changed = true;
        }
    }
    if (changed) savePromptpayToStorage();
    return [
        ["Name", "Bank", "Number", "QR", "Status"],
        ...promptpayList.map(pp => [pp.name, pp.bank, pp.number, pp.qrImage, pp.status])
    ];
}

function togglePromptpayModal(show, idx = null) {
    const modal = document.getElementById('promptpayModal');
    const form = document.getElementById('promptpayForm');
    const titleEl = document.getElementById('promptpayModalTitle');
    
    if (!show) {
        form.reset();
        document.getElementById('qrPreview').innerHTML = '<svg class="w-8 h-8 text-slate-300" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z"/></svg>';
        editingPromptpayId = null;
        modal.classList.add('hidden');
        return;
    }

    editingPromptpayId = idx;
    if (idx !== null) {
        const pp = promptpayList[idx];
        titleEl.innerText = "แก้ไข Promptpay";
        document.getElementById('ppName').value = pp.name;
        document.getElementById('ppBank').value = pp.bank;
        document.getElementById('ppNumber').value = pp.number;
        document.getElementById('ppStatus').value = pp.status || 'active';
        if (pp.qrImage) {
            document.getElementById('qrPreview').innerHTML = `<img src="${esc(pp.qrImage)}" class="w-full h-full object-cover">`;
        }
    } else {
        titleEl.innerText = "เพิ่ม Promptpay ใหม่";
        form.reset();
    }
    
    modal.classList.remove('hidden');
}

function previewQRCode(input) {
    if (input.files[0]) {
        const reader = new FileReader();
        reader.onload = e => {
            document.getElementById('qrPreview').innerHTML = `<img src="${e.target.result}" class="w-full h-full object-cover">`;
            input.dataset.preview = e.target.result;
        };
        reader.readAsDataURL(input.files[0]);
    }
}

async function savePromptpay() {
    const name = document.getElementById('ppName').value.trim();
    const bank = document.getElementById('ppBank').value;
    const number = document.getElementById('ppNumber').value.trim();
    const status = document.getElementById('ppStatus').value;
    const imgFile = document.getElementById('ppImage').files[0];
    const imgPreview = document.getElementById('ppImage').dataset.preview;
    
    if (!name || !bank || !number) {
        showToast("กรุณากรอกข้อมูลให้ครบถ้วน", "error");
        return;
    }

    const btn = document.getElementById('savePromptpayBtn');
    btn.disabled = true;
    btn.innerText = "กำลังบันทึก...";

    try {
        let qrImage = imgPreview || (editingPromptpayId !== null ? promptpayList[editingPromptpayId].qrImage : '');

        // Upload QR image to ImgBB if new file selected
        if (imgFile) {
            const formData = new FormData();
            formData.append('image', imgFile);
            const res = await fetch(getImgbbUploadUrl(), { method: 'POST', body: formData });
            const data = await res.json();
            if (data.success) qrImage = data.data.url;
        }

        const promptpayData = { name, bank, number, status, qrImage };

        if (editingPromptpayId !== null) {
            promptpayList[editingPromptpayId] = promptpayData;
            showToast("แก้ไข Promptpay สำเร็จ!", "success");
        } else {
            promptpayList.push(promptpayData);
            showToast("เพิ่ม Promptpay สำเร็จ!", "success");
        }

        savePromptpayToStorage();
        
        // 🚀 SYNC TO GAS
        const settingsPayload = await buildPromptpayPayload();

        const res = await fetch(GAS_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'text/plain;charset=utf-8' },
            body: withAdminKey({ action: "saveSettings", settings: settingsPayload })
        });
        const result = await res.json();
        if (result.result !== "success") throw new Error(result.error || "sync failed");

        renderPromptpayTable();
        togglePromptpayModal(false);
        showToast("ซิงค์ข้อมูลสำเร็จ!", "success");
    } catch (err) {
        console.error("Save error:", err);
        showToast("เกิดข้อผิดพลาดในการบันทึก: " + err.message, "error");
    } finally {
        btn.disabled = false;
        btn.innerText = "บันทึก";
    }
}

async function editPromptpay(idx) {
    togglePromptpayModal(true, idx);
}

async function deletePromptpay(idx) {
    const pp = promptpayList[idx];
    const confirmed = await customConfirm("ยืนยันการลบ", `ลบบัญชี Promptpay "${pp.name}" ใช่หรือไม่?`, "🗑️");
    
    if (confirmed) {
        promptpayList.splice(idx, 1);
        savePromptpayToStorage();
        
        // 🚀 SYNC TO GAS
        const settingsPayload = await buildPromptpayPayload();

        try {
            const res = await fetch(GAS_URL, {
                method: 'POST',
                headers: { 'Content-Type': 'text/plain;charset=utf-8' },
                body: withAdminKey({ action: "saveSettings", settings: settingsPayload })
            });
            const result = await res.json();
            if (result.result !== "success") throw new Error(result.error || "sync failed");
            showToast("ลบและซิงค์ข้อมูลสำเร็จ!", "success");
        } catch (err) {
            console.error("Sync error:", err);
            showToast("ลบสำเร็จแต่ซิงค์ข้อมูลล้มเหลว: " + err.message, "warning");
        }

        renderPromptpayTable();
    }
}

async function syncPromptpayToGAS() {
    const btn = event?.target?.closest('button') || { disabled: false, innerHTML: '' };
    const originalText = btn.innerHTML;
    
    try {
        btn.disabled = true;
        btn.innerHTML = "🔄 กำลังซิงค์...";
        
        const settingsPayload = await buildPromptpayPayload();

        // ใช้ fetch แบบปกติ
        const res = await fetch(GAS_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'text/plain' },
            body: withAdminKey({ action: "saveBank", settings: settingsPayload })
        });
        
        const result = await res.json();
        if (result.result === "success") {
            showToast("ซิงค์ข้อมูลลง Google Sheets สำเร็จ!", "success");
        } else {
            // ถ้ามี Error กลับมาจาก GAS ให้แสดงตรงๆ
            const errMsg = result.error || "เกิดข้อผิดพลาดไม่ทราบสาเหตุ";
            showToast("ซิงค์ล้มเหลว: " + errMsg, "error");
            console.error("GAS Sync Error:", errMsg);
        }
    } catch (err) {
        console.error("Network/Fetch Error:", err);
        showToast("เกิดข้อผิดพลาดในการเชื่อมต่อ: " + err.message, "error");
    } finally {
        btn.disabled = false;
        btn.innerHTML = originalText;
    }
}

document.addEventListener('cf:languagechange', () => {
    if (rawOrders.length) processSales();
    if (rawProducts.length) renderProductsTable();
    if (bulkRows.length) renderBulkTable();
    renderPromptpayTable();
    rerenderInsights();
});

// === EXPOSE GLOBALS ===
window.checkPass = checkPass;
window.toggleSupplierImport = toggleSupplierImport;
window.previewSupplierImport = previewSupplierImport;
window.resetSupplierImportPreview = resetSupplierImportPreview;
window.saveSupplierImport = saveSupplierImport;
window.logout = logout;
window.switchTab = switchTab;
window.setInsightRange = setInsightRange;
window.loadInsights = loadInsights;
window.loadData = loadData;
window.updateConfirm = updateConfirm;
window.toggleProductModal = toggleProductModal;
window.editProduct = editProduct;
window.deleteFullProduct = deleteFullProduct;
window.editProductAt = (i) => productGroupNames[i] !== undefined && editProduct(productGroupNames[i]);
window.deleteProductAt = (i) => productGroupNames[i] !== undefined && deleteFullProduct(productGroupNames[i]);
window.saveProduct = saveProduct;
window.addVariant = addVariant;
window.removeVariant = removeVariant;
window.togglePromptpayModal = togglePromptpayModal;
window.editPromptpay = editPromptpay;
window.deletePromptpay = deletePromptpay;
window.savePromptpay = savePromptpay;
window.syncPromptpayToGAS = syncPromptpayToGAS;
window.previewQRCode = previewQRCode;
window.deleteAllProducts = deleteAllProducts;
window.printLabel = printLabel;
window.loadBulkEditor = loadBulkEditor;
window.bulkApplyPrice = bulkApplyPrice;
window.bulkApplyStock = bulkApplyStock;
window.saveAllBulk = saveAllBulk;

// ============================================================
// V33: แอดมินบันทึกออเดอร์เอง / แก้ไขออเดอร์ / แนบหลักฐาน
// ใช้คำสั่ง addOrder / updateOrder ของ Apps Script V33 (ต้องมี ADMIN_KEY · ไม่ส่งอีเมลหาลูกค้า)
// ============================================================
const ORDER_GAS_MIN = 33;          // Apps Script รุ่นต่ำสุดที่มี addOrder / updateOrder
const ORDER_MAX_PROOFS = 10;
let orderModalMode = 'add';        // 'add' | 'edit'
let orderEditKey = null;           // { name, slipUrl, date } ของออเดอร์ที่กำลังแก้ (ใช้ค้นแถวใน GAS)
let orderProofs = [];              // [{ url, preview, state: 'done' | 'uploading' | 'error' }]
let gasVersionNum = null;          // เลขรุ่น Apps Script (null = ยังไม่รู้)
let orderProductIndex = new Map(); // "ชื่อ [ขนาด]" → { name, size, price, stock }

// ค่าของคอลัมน์ในแถวออเดอร์: ชื่อหัวคอลัมน์ตรงตัว → มีคำนั้นอยู่ → ลำดับคอลัมน์
function orderField(order, names, fallbackIdx) {
    for (const n of names) if (order[n] !== undefined) return (order[n] ?? "").toString();
    const keys = Object.keys(order);
    const k = keys.find(key => names.some(n => key.toLowerCase().includes(n.toLowerCase())));
    if (k) return (order[k] ?? "").toString();
    return fallbackIdx === undefined ? "" : (order[keys[fallbackIdx]] ?? "").toString();
}
const orderProofList = (order) => orderField(order, ["หลักฐาน"]).split(/\s+/).map(u => u.trim()).filter(u => /^https:\/\//i.test(u));
const orderNote = (order) => orderField(order, ["โน้ตแอดมิน"]).trim();
const orderChannel = (order) => orderField(order, ["ช่องทาง"]).trim();
function orderStatusOf(order) {
    const raw = orderField(order, ["สถานะ", "status"], 9).trim();
    return (raw === "" || raw === "เก็บเงินปลายทาง" || raw === "COD") ? "รอดำเนินการ" : raw;
}
function orderPhoneOf(order) {
    let p = orderField(order, ["เบอร์โทร", "phone"], 2).trim();
    if (p.length === 9 && /^\d+$/.test(p) && !p.startsWith("0")) p = "0" + p;
    return p;
}

async function getGasVersionNum() {
    if (gasVersionNum !== null) return gasVersionNum;
    try {
        const res = await fetch(`${GAS_URL}?action=checkVersion&t=${Date.now()}`);
        const j = await res.json();
        const m = String(j.version || "").match(/V(\d+)/i);
        gasVersionNum = m ? parseInt(m[1], 10) : 0;
    } catch (e) {
        return 0; // เน็ตหลุด: ไม่จำค่า ให้ลองใหม่ครั้งหน้า
    }
    return gasVersionNum;
}

function buildOrderProductList() {
    orderProductIndex = new Map();
    rawProducts.forEach(p => {
        const name = (p.name || "").toString().trim();
        if (!name) return;
        const size = (p.size || "").toString().trim();
        const label = size ? `${name} [${size}]` : name;
        if (orderProductIndex.has(label)) return;
        orderProductIndex.set(label, { name, size, price: Number(p.price) || 0, stock: p.stock });
    });
}

// รายการเลือกสินค้าใต้ช่องชื่อ (แทน <datalist> ที่เบราว์เซอร์เปิดยาวบังทั้งฟอร์มและกำหนดขนาดไม่ได้)
// สินค้าละแถว ขนาดเป็นปุ่ม · อยู่ในเนื้อฟอร์มจริง ไม่ลอย จึงไม่บังช่องอื่นและไม่ถูกขอบหน้าต่างตัด
function attachProductPicker(row, nameEl) {
    const box = row.querySelector('.mo-picker');
    let labels = [], active = -1;
    const close = () => { box.classList.add('hidden'); nameEl.setAttribute('aria-expanded', 'false'); active = -1; };
    const setActive = (i) => {
        const btns = box.querySelectorAll('button');
        if (!btns.length) return;
        btns[active]?.classList.remove('is-active');
        active = (i + btns.length) % btns.length;
        btns[active].classList.add('is-active');
        btns[active].scrollIntoView({ block: 'nearest' });
    };
    const open = (query) => {
        const words = query.toLowerCase().replace(/[\[\]]/g, ' ').split(/\s+/).filter(Boolean);
        const groups = new Map();
        for (const [label, p] of orderProductIndex) {
            if (!words.every(w => label.toLowerCase().includes(w))) continue;
            if (!groups.has(p.name)) groups.set(p.name, []);
            groups.get(p.name).push([label, p]);
        }
        labels = [];
        box.innerHTML = [...groups].map(([name, sizes]) => `<div class="mo-pick"><span>${esc(name)}</span><div>${sizes.map(([label, p]) => {
            labels.push(label);
            const out = String(p.stock ?? '').trim() !== '' && !(Number(p.stock) > 0);
            return `<button type="button" tabindex="-1" data-k="${labels.length - 1}" class="${out ? 'is-out' : ''}"><b>${esc(p.size || 'เลือก')}</b> ${p.price.toLocaleString()} ฿${out ? ' · หมด' : ''}</button>`;
        }).join('')}</div></div>`).join('') || '<p>ไม่พบสินค้านี้ในร้าน ใช้ชื่อที่พิมพ์ได้เลย</p>';
        box.scrollTop = 0;
        active = -1;
        box.classList.remove('hidden');
        nameEl.setAttribute('aria-expanded', 'true');
    };
    const pick = (label) => {
        nameEl.value = label;
        nameEl.dispatchEvent(new Event('input', { bubbles: true }));
        close();
        const qty = row.querySelector('.mo-qty');
        // มือถือ: ไม่เด้งแป้นพิมพ์ขึ้นมาอีกรอบ
        if (matchMedia('(pointer: coarse)').matches) nameEl.blur(); else { qty.focus(); qty.select(); }
    };
    // เปิดจากช่องที่เลือกไว้แล้ว = แสดงทั้งหมดให้เปลี่ยนได้ · พิมพ์เมื่อไหร่ค่อยกรอง
    const openFresh = () => { if (box.classList.contains('hidden')) open(orderProductIndex.has(nameEl.value.trim()) ? '' : nameEl.value); };
    nameEl.addEventListener('focus', openFresh);
    nameEl.addEventListener('click', openFresh);
    nameEl.addEventListener('input', () => open(nameEl.value));
    nameEl.addEventListener('blur', close);
    nameEl.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            if (box.classList.contains('hidden')) openFresh();
            setActive(e.key === 'ArrowDown' ? active + 1 : active < 0 ? -1 : active - 1);
        } else if (e.key === 'Enter' && !box.classList.contains('hidden')) {
            e.preventDefault();
            if (active >= 0) pick(labels[active]);
            else if (labels.length === 1) pick(labels[0]);
        } else if (e.key === 'Escape') close();
    });
    box.addEventListener('mousedown', (e) => e.preventDefault()); // ช่องชื่อไม่เสีย focus ระหว่างกดหรือเลื่อนรายการ
    box.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) pick(labels[+b.dataset.k]); });
}

// อ่านช่องชื่อสินค้า → { name, size, product } (product = สินค้าในร้านที่ตรง ถ้ามี)
function parseOrderItemInput(text) {
    const v = (text || "").toString().trim();
    if (orderProductIndex.has(v)) { const p = orderProductIndex.get(v); return { name: p.name, size: p.size, product: p }; }
    const lower = v.toLowerCase();
    for (const [label, p] of orderProductIndex) if (label.toLowerCase() === lower) return { name: p.name, size: p.size, product: p };
    const m = v.match(/^(.*?)\s*\[([^\]]*)\]\s*$/);
    return m ? { name: m[1].trim(), size: m[2].trim(), product: null } : { name: v, size: "", product: null };
}
function findCatalogItem(name, size) {
    const n = (name || "").trim().toLowerCase(), s = (size || "").trim().toLowerCase();
    for (const p of orderProductIndex.values()) if (p.name.toLowerCase() === n && p.size.toLowerCase() === s) return p;
    for (const p of orderProductIndex.values()) if (p.name.toLowerCase() === n && !s) return p;
    return null;
}

function addOrderItemRow(item = {}) {
    const wrap = document.getElementById('moItems');
    const row = document.createElement('div');
    row.className = 'mo-item';
    row.innerHTML = `
        <input class="mo-input mo-name" role="combobox" aria-expanded="false" autocomplete="off" placeholder="พิมพ์ค้นชื่อสินค้า" aria-label="ชื่อสินค้า" maxlength="120">
        <input class="mo-input mo-qty" type="number" min="1" step="1" inputmode="numeric" aria-label="จำนวน" placeholder="จำนวน">
        <input class="mo-input mo-price" type="number" min="0" step="1" inputmode="numeric" aria-label="ราคาต่อชิ้น" placeholder="ราคา/ชิ้น">
        <button type="button" class="mo-remove h-10 rounded-xl text-red-400 hover:text-red-600 hover:bg-red-50 font-bold" aria-label="ลบสินค้า">✕</button>
        <div class="mo-picker hidden"></div>
        <div class="mo-line"></div>`;
    const nameEl = row.querySelector('.mo-name'), qtyEl = row.querySelector('.mo-qty'), priceEl = row.querySelector('.mo-price');
    nameEl.value = item.label || "";
    qtyEl.value = item.qty || 1;
    priceEl.value = item.price !== undefined && item.price !== null && item.price !== "" ? item.price : "";
    // ราคาที่ดึงจากร้าน (ไม่ได้พิมพ์เอง) ให้เปลี่ยนตามเมื่อเลือกสินค้า/ขนาดใหม่
    if (item.autoPrice) priceEl.dataset.auto = '1';
    nameEl.addEventListener('input', () => {
        const parsed = parseOrderItemInput(nameEl.value);
        if (parsed.product && (!priceEl.value || priceEl.dataset.auto === '1')) {
            priceEl.value = parsed.product.price;
            priceEl.dataset.auto = '1';
        }
        updateOrderItemLine(row);
        recalcOrderTotal();
    });
    priceEl.addEventListener('input', () => { priceEl.dataset.auto = ''; updateOrderItemLine(row); recalcOrderTotal(); });
    qtyEl.addEventListener('input', () => { updateOrderItemLine(row); recalcOrderTotal(); });
    attachProductPicker(row, nameEl);
    row.querySelector('.mo-remove').addEventListener('click', () => { row.remove(); recalcOrderTotal(); });
    // แถวว่างหรือแถวที่อ่านจากแชต ถูกแทนที่ได้เมื่อวางข้อความใหม่ · แอดมินแก้แถวไหนแล้ว แถวนั้นไม่ถูกทับ
    row.dataset.auto = item.fromChat || !item.label ? '1' : '';
    row.addEventListener('input', () => { row.dataset.auto = ''; });
    wrap.appendChild(row);
    updateOrderItemLine(row);
    if (!item.label) nameEl.focus();
}

function updateOrderItemLine(row) {
    const parsed = parseOrderItemInput(row.querySelector('.mo-name').value);
    const qty = parseInt(row.querySelector('.mo-qty').value, 10) || 0;
    const price = Number(row.querySelector('.mo-price').value) || 0;
    const parts = [];
    if (qty && price) parts.push(`= ${(qty * price).toLocaleString()} ฿`);
    if (parsed.product) parts.push(`สินค้าในร้าน · คงเหลือ ${parsed.product.stock ?? "-"}`);
    else if (parsed.name) parts.push('ชื่อพิมพ์เอง (ไม่อยู่ในรายการสินค้า)');
    row.querySelector('.mo-line').textContent = parts.join(' · ');
}

function readOrderItems() {
    return [...document.querySelectorAll('#moItems .mo-item')].map(row => {
        const parsed = parseOrderItemInput(row.querySelector('.mo-name').value);
        return {
            name: parsed.name,
            size: parsed.size,
            qty: parseInt(row.querySelector('.mo-qty').value, 10) || 0,
            price: Number(row.querySelector('.mo-price').value) || 0
        };
    }).filter(it => it.name);
}

function recalcOrderTotal(force = false) {
    const items = readOrderItems();
    const subtotal = items.reduce((s, it) => s + it.qty * it.price, 0);
    const shipping = Number(document.getElementById('moShipping').value) || 0;
    const discount = Number(document.getElementById('moDiscount').value) || 0;
    const calc = Math.max(0, subtotal + shipping - discount);
    const totalEl = document.getElementById('moTotal');
    if (force === true || !totalEl.dataset.manual) {
        totalEl.value = calc;
        if (force === true) totalEl.dataset.manual = '';
    }
    const diff = totalEl.value !== "" && Number(totalEl.value) !== calc;
    renderOrderModalProfit(items, Number(totalEl.value) || 0, shipping);
    document.getElementById('moCalc').textContent = items.length
        ? `ค่าสินค้า ${subtotal.toLocaleString()} ฿ · คำนวณได้ ${calc.toLocaleString()} ฿${diff ? ' (ยอดรวมที่กรอกต่างจากนี้ กด "คำนวณ" เพื่อใช้ค่านี้)' : ''}`
        : '';
}

function renderOrderProofs() {
    const box = document.getElementById('moProofs');
    box.innerHTML = orderProofs.map((p, i) => `
        <div class="mo-proof">
            <a href="${safeHref(p.url) || '#'}" target="_blank" rel="noopener noreferrer"><img src="${esc(p.preview || p.url)}" alt="หลักฐาน ${i + 1}"></a>
            <button type="button" onclick="removeOrderProof(${i})" aria-label="ลบรูป">✕</button>
            ${p.state !== 'done' ? `<span class="mo-proof-state">${p.state === 'uploading' ? 'กำลังอัปโหลด…' : 'อัปโหลดไม่สำเร็จ'}</span>` : ''}
        </div>`).join('');
    const busy = orderProofs.some(p => p.state === 'uploading');
    const btn = document.getElementById('saveOrderBtn');
    if (btn && !btn.dataset.blocked) btn.disabled = busy;
    if (btn && !btn.dataset.saving) btn.textContent = busy ? 'รออัปโหลดรูปให้เสร็จ…' : 'บันทึกออเดอร์';
}

function removeOrderProof(i) {
    orderProofs.splice(i, 1);
    renderOrderProofs();
}

async function uploadProof(entry, file) {
    try {
        const optimized = await compressImage(file, 1600, 0.85);
        const formData = new FormData();
        formData.append('image', optimized);
        const res = await fetch(getImgbbUploadUrl(), { method: 'POST', body: formData });
        const j = await res.json();
        if (!j.success || !j.data?.url) throw new Error("upload failed");
        entry.url = j.data.url;
        entry.state = 'done';
    } catch (e) {
        console.error("อัปโหลดหลักฐานไม่สำเร็จ:", e);
        entry.state = 'error';
        showToast("อัปโหลดรูปไม่สำเร็จ ลองแนบใหม่อีกครั้ง", "error");
    }
    renderOrderProofs();
}

async function addOrderProofFiles(fileList) {
    const files = [...(fileList || [])].filter(f => f.type.startsWith('image/'));
    if (!files.length) return;
    const room = ORDER_MAX_PROOFS - orderProofs.length;
    if (room <= 0) return showToast(`แนบได้สูงสุด ${ORDER_MAX_PROOFS} รูป`, "error");
    if (files.length > room) showToast(`แนบได้อีก ${room} รูป รูปที่เกินไม่ถูกแนบ`, "error");
    await Promise.all(files.slice(0, room).map(async (file) => {
        const entry = { url: "", preview: URL.createObjectURL(file), state: 'uploading' };
        orderProofs.push(entry);
        renderOrderProofs();
        await uploadProof(entry, file);
    }));
}

// วางรูปจากคลิปบอร์ด (ก็อปรูปจาก LINE บนคอม แล้ว Ctrl+V) ขณะหน้าต่างออเดอร์เปิดอยู่
document.addEventListener('paste', (e) => {
    const modal = document.getElementById('orderModal');
    const files = [...(e.clipboardData?.files || [])].filter(f => f.type.startsWith('image/'));
    if (!modal || !files.length) return;
    if (modal.classList.contains('hidden')) {
        // V35: อยู่แท็บออเดอร์แล้วกด Ctrl+V รูปสลิป = เปิดหน้าบันทึกออเดอร์พร้อมแนบรูปให้เลย
        const onOrders = !document.getElementById('dashboard').classList.contains('hidden') && !document.getElementById('view-orders').classList.contains('hidden');
        if (!onOrders || document.querySelector('[id$="Modal"]:not(.hidden)') || /^(INPUT|TEXTAREA)$/.test(e.target?.tagName || '')) return;
        openOrderModal();
    }
    e.preventDefault();
    addOrderProofFiles(files);
});

const pad2 = (n) => String(n).padStart(2, '0');
const toLocalInput = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`;

async function openOrderModal(order = null) {
    orderModalMode = order ? 'edit' : 'add';
    currentLineChat = null;
    buildCustomerList();
    document.getElementById('moPaste').value = '';
    document.getElementById('moPasteWrap').classList.toggle('hidden', !!order);
    document.getElementById('moPasteResult').classList.add('hidden');
    document.getElementById('moMatch').classList.add('hidden');
    ['moName', 'moPhone', 'moAddress', 'moMap'].forEach(id => { document.getElementById(id).dataset.auto = ''; });
    orderEditKey = order ? (({ name, slip, date }) => ({ name, slipUrl: slip, date }))(orderKeyFields(order)) : null;
    buildOrderProductList();

    const $ = (id) => document.getElementById(id);
    $('orderModalTitle').textContent = order ? 'แก้ไขออเดอร์' : 'บันทึกออเดอร์';
    $('orderModalSub').textContent = order
        ? `ออเดอร์วันที่ ${orderKeyFields(order).date || '-'} · วันที่ขายแก้ไม่ได้`
        : 'ออเดอร์ที่ปิดการขายใน LINE / โทร / หน้าร้าน';
    $('moDateWrap').classList.toggle('hidden', !!order);
    $('moItems').innerHTML = '';
    $('moTotal').dataset.manual = '';
    $('moPriceHint').classList.add('hidden');

    if (order) {
        const mapUrl = orderField(order, ["mapUrl", "แผนที่"], 4).trim();
        const pay = orderField(order, ["ชำระเงิน", "วิธีชำระเงิน", "paymentMethod", "payment"], 8);
        const slip = orderKeyFields(order).slip;
        $('moName').value = orderKeyFields(order).name;
        $('moPhone').value = orderPhoneOf(order);
        $('moAddress').value = orderField(order, ["ที่อยู่", "address"], 3);
        $('moMap').value = mapUrl === '-' ? '' : mapUrl;
        $('moChannel').value = orderChannel(order) || 'เว็บไซต์';
        if (!$('moChannel').value) $('moChannel').value = 'อื่นๆ';
        $('moPayment').value = pay.includes('เงินสด') ? 'เงินสด'
            : (pay.includes('ปลายทาง') || slip.includes('COD')) ? 'เก็บเงินปลายทาง' : 'โอนเงิน';
        $('moStatus').value = orderStatusOf(order);
        if (!$('moStatus').value) $('moStatus').value = 'รอดำเนินการ';
        $('moShipping').value = orderField(order, ["ค่าส่ง"]).trim();
        $('moDiscount').value = orderField(order, ["ส่วนลด"]).trim();
        $('moNote').value = orderNote(order);
        const items = parseOrderItems(orderField(order, ["รายการ", "items"], 5));
        let subtotal = 0, allPriced = items.length > 0;
        items.forEach(it => {
            const p = findCatalogItem(it.name, it.size);
            if (p && it.qty) subtotal += p.price * it.qty; else allPriced = false;
            addOrderItemRow({ label: it.size ? `${it.name} [${it.size}]` : it.name, qty: it.qty || 1, price: p ? p.price : "", autoPrice: !!p });
        });
        if (!items.length) addOrderItemRow();
        // ยอดรวมเดิมในชีตคือยอดจริงตอนขาย: ไม่คำนวณทับจนกว่าแอดมินจะกด "คำนวณ"
        const storedTotal = parseFloat(orderField(order, ["ยอดรวม", "total"], 6)) || 0;
        $('moTotal').value = storedTotal;
        // ออเดอร์จากหน้าเว็บไม่มีช่องค่าส่ง (ยอดรวม = ค่าสินค้า + ค่าบริการจัดส่ง) → เติมส่วนต่างเป็นค่าส่งให้ยอดคำนวณตรงกับยอดเดิม
        if ($('moShipping').value === '' && allPriced && storedTotal > subtotal) $('moShipping').value = storedTotal - subtotal;
        // ยอดเดิมตรงกับที่คำนวณได้ = ให้ยอดเปลี่ยนตามเมื่อแก้สินค้า · ไม่ตรง (ราคาเปลี่ยน/ลดให้) = คงยอดเดิมไว้จนกว่าจะกด "คำนวณ"
        const calcNow = subtotal + (Number($('moShipping').value) || 0) - (Number($('moDiscount').value) || 0);
        $('moTotal').dataset.manual = allPriced && calcNow === storedTotal ? '' : '1';
        $('moPriceHint').classList.toggle('hidden', !items.length);
        orderProofs = orderProofList(order).map(url => ({ url, preview: url, state: 'done' }));
    } else {
        ['moName', 'moPhone', 'moAddress', 'moMap', 'moShipping', 'moDiscount', 'moNote'].forEach(id => { $(id).value = ''; });
        $('moChannel').value = 'LINE';
        $('moPayment').value = 'โอนเงิน';
        $('moStatus').value = 'ชำระเงินแล้ว';
        $('moDate').value = toLocalInput(new Date());
        $('moTotal').value = '';
        addOrderItemRow();
        orderProofs = [];
    }
    recalcOrderTotal();

    const btn = $('saveOrderBtn');
    btn.dataset.blocked = '';
    btn.dataset.saving = '';
    renderOrderProofs();
    $('orderGasNotice').classList.add('hidden');
    $('orderModal').classList.remove('hidden');
    document.body.style.overflow = 'hidden';
    if (!order) $('moPaste').focus();

    // Apps Script รุ่นก่อน V33 ยังไม่มี addOrder / updateOrder → แจ้งและปิดปุ่มบันทึก
    const v = await getGasVersionNum();
    if (v && v < ORDER_GAS_MIN) {
        $('orderGasNotice').textContent = `หลังบ้าน (Apps Script) ยังเป็นรุ่น V${v} ต้องอัปเดตเป็น V${ORDER_GAS_MIN} ก่อนจึงจะบันทึกได้ (ขั้นตอนใน SETUP_BACKEND.md หัวข้อ V33)`;
        $('orderGasNotice').classList.remove('hidden');
        btn.dataset.blocked = '1';
        btn.disabled = true;
    }
}

function closeOrderModal() {
    document.getElementById('orderModal').classList.add('hidden');
    document.body.style.overflow = '';
}

async function saveOrderModal() {
    const $ = (id) => document.getElementById(id);
    const btn = $('saveOrderBtn');
    const name = $('moName').value.trim();
    const items = readOrderItems();
    const totalRaw = $('moTotal').value.trim();
    const total = Number(totalRaw);
    if (!name) { $('moName').focus(); return showToast("กรอกชื่อลูกค้าก่อน", "error"); }
    if (!items.length) return showToast("เพิ่มสินค้าอย่างน้อย 1 รายการ", "error");
    if (items.some(it => it.qty < 1)) return showToast("จำนวนสินค้าต้องอย่างน้อย 1", "error");
    if (totalRaw === '' || !isFinite(total) || total < 0) { $('moTotal').focus(); return showToast("กรอกยอดรวมให้ถูกต้อง", "error"); }
    if (orderProofs.some(p => p.state === 'uploading')) return showToast("รออัปโหลดรูปให้เสร็จก่อน", "error");
    const failed = orderProofs.filter(p => p.state === 'error').length;
    if (failed && !(await customConfirm("มีรูปที่อัปโหลดไม่สำเร็จ", `${failed} รูปจะไม่ถูกบันทึก ต้องการบันทึกออเดอร์ต่อหรือไม่?`, "⚠️"))) return;

    // ชื่อ/ขนาดห้ามมี , [ ] เพราะคอลัมน์ "รายการ" แยกสินค้าด้วยเครื่องหมายเหล่านี้ (รูปแบบเดียวกับออเดอร์จากหน้าร้าน)
    const clean = (s) => s.replace(/[,\[\]]/g, ' ').replace(/\s+/g, ' ').trim();
    const itemsText = items.map(it => `${clean(it.name)} [${clean(it.size)}] x${it.qty}`).join(', ');
    const order = {
        name,
        phone: $('moPhone').value.trim(),
        address: $('moAddress').value.trim(),
        mapUrl: $('moMap').value.trim(),
        items: itemsText,
        total,
        paymentMethod: $('moPayment').value,
        status: $('moStatus').value,
        channel: $('moChannel').value,
        shipping: Number($('moShipping').value) || 0,
        discount: Number($('moDiscount').value) || 0,
        proofs: orderProofs.filter(p => p.state === 'done' && p.url).map(p => p.url),
        note: $('moNote').value.trim()
    };
    if (orderModalMode === 'add' && $('moDate').value) {
        const d = new Date($('moDate').value);
        if (!isNaN(d.getTime())) order.date = d.toISOString();
    }

    btn.disabled = true;
    btn.dataset.saving = '1';
    btn.textContent = 'กำลังบันทึก…';
    try {
        const payload = orderModalMode === 'edit'
            ? { action: "updateOrder", ...orderEditKey, order }
            : { action: "addOrder", order };
        const res = await fetch(GAS_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'text/plain;charset=utf-8' },
            body: withAdminKey(payload)
        });
        const j = await res.json();
        if (j.result !== "success") {
            const err = String(j.error || "");
            if (err.startsWith("UNKNOWN_ACTION")) throw new Error(`หลังบ้านยังไม่ได้อัปเดตเป็น V${ORDER_GAS_MIN}`);
            if (err === "Order not found") throw new Error("หาออเดอร์นี้ในชีตไม่เจอ (อาจถูกแก้ในชีตไปแล้ว) กดรีเฟรชแล้วลองใหม่");
            if (err === "UNAUTHORIZED") throw new Error("รหัสใช้ไม่ได้แล้ว ออกจากระบบแล้วเข้าใหม่");
            throw new Error(err || "บันทึกไม่สำเร็จ");
        }
        showToast((orderModalMode === 'edit' ? "แก้ไขออเดอร์เรียบร้อย" : "บันทึกออเดอร์เรียบร้อย") + stockNote(j.stock), "success");
        if (j.stock?.error) showToast("ตัดสต๊อกไม่สำเร็จ ตรวจสต๊อกในหน้าสินค้า", "error");
        if (currentLineChat) clearLineChat(currentLineChat);
        closeOrderModal();
        loadProducts();
        loadData();
    } catch (e) {
        console.error("save order failed:", e);
        showToast("บันทึกไม่สำเร็จ: " + e.message, "error");
    } finally {
        btn.dataset.saving = '';
        renderOrderProofs();
        if (btn.dataset.blocked) btn.disabled = true;
    }
}

function filterOrders() {
    currentPage = 1;
    renderOrdersTable();
}

// ออเดอร์ที่ผ่านช่องค้นหา + ตัวกรองสถานะ
function orderMatchesFilter(order) {
    const status = document.getElementById('orderStatusFilter')?.value || "";
    if (status && orderStatusOf(order) !== status) return false;
    const q = (document.getElementById('orderSearch')?.value || "").trim().toLowerCase();
    if (!q) return true;
    const hay = [
        orderKeyFields(order).name, orderPhoneOf(order),
        orderField(order, ["ที่อยู่", "address"], 3), orderField(order, ["รายการ", "items"], 5),
        orderNote(order), orderChannel(order)
    ].join(' ').toLowerCase();
    return q.split(/\s+/).every(w => hay.includes(w));
}

window.openOrderModal = () => openOrderModal();
window.editOrderAt = (vi) => visibleOrders[vi] && openOrderModal(visibleOrders[vi]);
window.closeOrderModal = closeOrderModal;
window.saveOrderModal = saveOrderModal;
window.addOrderItemRow = () => addOrderItemRow();
window.recalcOrderTotal = recalcOrderTotal;
window.addOrderProofFiles = addOrderProofFiles;
window.removeOrderProof = removeOrderProof;
window.filterOrders = filterOrders;

// ============================================================
// V35: ต้นทุน · กำไร · ตัดสต๊อกอัตโนมัติ · กล่องแชต LINE · อัปเดตเอง
// ต้นทุนอยู่ใน Script Properties (คำสั่ง getAdminExtras ต้องมี ADMIN_KEY) ห้ามย้ายไปชีต Products เพราะชีตเปิดสาธารณะ
// ============================================================
let extras = null;                 // { costs, autoStock, line } · null = Apps Script ยังไม่ใช่ V35 หรือยังโหลดไม่เสร็จ
let catalogIndex = new Map();      // catalogKey → แถวสินค้าในชีต
let currentLineChat = null;        // { userId, upTo } แชตที่กำลังแปลงเป็นออเดอร์
let lineChats = [];
let lineReady = false;
const lineThumbs = new Map();      // messageId → data URL | 'error'
let knownOrderKeys = null;
let refreshTimer = null;
const REFRESH_MS = 90 * 1000;

async function gasPost(payload) {
    const res = await fetch(GAS_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: withAdminKey(payload) });
    const j = await res.json();
    if (j.result !== "success") throw new Error(j.error || "failed");
    return j;
}

const sizeKey = (size) => (size ?? "").toString().trim().toUpperCase() || "STANDARD";
function costOf(name, size) {
    const v = extras?.costs?.[supplierKey(name)]?.[sizeKey(size)];
    return v > 0 ? v : null;
}

async function loadExtras() {
    if (!GAS_URL || !sessionStorage.getItem('adminKey')) return;
    try { extras = await gasPost({ action: "getAdminExtras" }); }
    catch (e) { extras = null; if (!/UNKNOWN_ACTION/.test(e.message)) console.error("โหลดต้นทุนไม่สำเร็จ:", e); }
    document.getElementById('costNotice').classList.toggle('hidden', extras !== null);
    const toggle = document.getElementById('autoStockToggle');
    toggle.disabled = !extras;
    toggle.checked = !!extras?.autoStock;
    renderProductsTable();
    renderOrdersTable();
    renderOverviewExtras();
}

async function saveCosts(items) {
    await gasPost({ action: "setCosts", items });
    items.forEach(it => {
        const k = supplierKey(it.name);
        const map = it.replace ? {} : { ...(extras.costs[k] || {}) };
        Object.entries(it.costs).forEach(([size, v]) => { if (v > 0) map[sizeKey(size)] = v; else delete map[sizeKey(size)]; });
        extras.costs[k] = map;
    });
    renderProductsTable();
    renderOrdersTable();
    renderOverviewExtras();
}

async function setAutoStock(on) {
    const toggle = document.getElementById('autoStockToggle');
    toggle.disabled = true;
    try {
        await gasPost({ action: "setAutoStock", on });
        extras.autoStock = on;
        showToast(on ? "เปิดตัดสต๊อกอัตโนมัติแล้ว" : "ปิดตัดสต๊อกอัตโนมัติแล้ว", "success");
    } catch (e) {
        toggle.checked = !on;
        showToast("บันทึกไม่สำเร็จ: " + e.message, "error");
    }
    toggle.disabled = false;
}

function stockNote(stock) {
    const cut = (stock?.cut || []).filter(c => c.left !== null);
    const parts = cut.slice(0, 2).map(c => `${c.name} ${c.size} เหลือ ${c.left}`);
    if (cut.length > 2) parts.push(`และอีก ${cut.length - 2} รายการ`);
    if (stock?.missing?.length) parts.push(`ไม่ได้ตัดสต๊อก ${stock.missing.length} รายการที่ไม่ตรงกับสินค้าในร้าน`);
    return parts.length ? ' · ' + parts.join(', ') : '';
}

// --- กำไรต่อออเดอร์ ---
// ชื่อในออเดอร์ที่แอดมินบันทึกถูกตัด , [ ] ออก จึงเทียบด้วยกติกาเดียวกับ key() ใน syncOrderStock_ ของ Apps Script
const catalogKey = (name, size) => (name ?? "").toString().replace(/[,\[\]]/g, " ").replace(/\s+/g, " ").trim().toLowerCase() + "|" + sizeKey(size);
function buildCatalogIndex() {
    catalogIndex = new Map();
    rawProducts.forEach(p => { const k = catalogKey(p.name, p.size); if (p.name && !catalogIndex.has(k)) catalogIndex.set(k, p); });
}
const itemCost = (it) => { const p = catalogIndex.get(catalogKey(it.name, it.size)); return p ? costOf(p.name, p.size) : null; };

// กำไร = ยอดรวม − ค่าส่ง − ต้นทุนปัจจุบัน · สินค้าตัวใดไม่มีต้นทุน = ไม่คำนวณ (null) ดีกว่าโชว์กำไรเกินจริง
function orderEconomics(order) {
    const items = parseOrderItems(orderField(order, ["รายการ", "items"], 5)).filter(it => it.qty);
    const total = parseFloat(orderField(order, ["ยอดรวม", "total"], 6).replace(/,/g, '')) || 0;
    const costs = items.map(itemCost);
    if (!items.length || costs.includes(null)) return { total, profit: null };
    let shipping = orderField(order, ["ค่าส่ง"]).trim();
    if (shipping === '') {
        // ออเดอร์จากหน้าเว็บไม่มีช่องค่าส่ง: ส่วนต่างจากราคาสินค้าที่ไม่เกิน 100 บาท (เพดานค่าส่งของร้าน) คือค่าส่ง
        const diff = total - items.reduce((n, it) => n + it.qty * (Number(catalogIndex.get(catalogKey(it.name, it.size)).price) || 0), 0);
        shipping = diff > 0 && diff <= 100 ? diff : 0;
    }
    return { total, profit: total - (Number(shipping) || 0) - items.reduce((n, it, i) => n + it.qty * costs[i], 0) };
}

function renderOrderModalProfit(items, total, shipping) {
    const el = document.getElementById('moProfit');
    if (!extras || !items.length) { el.textContent = ''; return; }
    const lacking = items.filter(it => itemCost(it) === null);
    if (lacking.length) { el.textContent = `ยังคำนวณกำไรไม่ได้ ไม่มีต้นทุนของ ${lacking.map(it => `${it.name} ${it.size}`.trim()).join(', ')}`; return; }
    const cost = items.reduce((n, it) => n + it.qty * itemCost(it), 0);
    el.textContent = `ต้นทุน ${cost.toLocaleString()} ฿ · กำไร ${(total - shipping - cost).toLocaleString()} ฿`;
}

// --- ภาพรวม: งานที่ต้องทำ + กำไร 30 วัน ---
function renderOverviewExtras() {
    const grid = document.getElementById('todoGrid');
    if (!grid) return;
    const status = (s) => rawOrders.filter(o => orderStatusOf(o) === s).length;
    const products = groupProducts();
    const pending = status('รอดำเนินการ');
    const cards = [
        ['ออเดอร์รอยืนยัน', pending, "goOrders('รอดำเนินการ')", true],
        ['จ่ายแล้ว ยังไม่ปิดงาน', status('ชำระเงินแล้ว'), "goOrders('ชำระเงินแล้ว')", false],
        ...(lineReady ? [['แชต LINE รอบันทึก', lineChats.length, "goOrders('')", true]] : []),
        ['สินค้าใกล้หมด', products.filter(p => p.low && !p.out).length, "goProducts('prodStock','low')", true],
        ['สินค้าหมด', products.filter(p => p.out).length, "goProducts('prodStock','out')", false],
        ...(extras ? [['ยังใส่ต้นทุนไม่ครบ', products.filter(p => p.costMissing).length, "goProducts('prodCostFilter','missing')", false]] : [])
    ];
    grid.innerHTML = cards.map(([label, n, go, hot]) => `<button type="button" class="todo-card ${hot && n ? 'is-hot' : ''}" onclick="${go}"><span>${label}</span><b>${n.toLocaleString()}</b></button>`).join('');

    const badge = document.getElementById('ordersBadge');
    const waiting = pending + lineChats.length;
    badge.textContent = waiting > 99 ? '99+' : waiting;
    badge.classList.toggle('hidden', !waiting);

    const value = document.getElementById('profitValue'), detail = document.getElementById('profitDetail');
    const since = Date.now() - 30 * 86400000;
    const soldOrders = rawOrders.filter(o => ["ชำระเงินแล้ว", ORDER_DONE].includes(orderStatusOf(o)) && parseOrderDate(orderKeyFields(o).date).getTime() >= since);
    const known = extras ? soldOrders.map(orderEconomics).filter(e => e.profit !== null) : [];
    if (!known.length) {
        value.textContent = '–';
        detail.textContent = !extras ? 'ใช้ได้หลังอัปเดต Apps Script เป็น V35'
            : soldOrders.length ? `มีออเดอร์ที่ขายแล้ว ${soldOrders.length} รายการ แต่สินค้ายังไม่มีต้นทุน ใส่ต้นทุนในแท็บ ราคา / สต๊อก` : 'ยังไม่มีออเดอร์ที่ขายแล้วใน 30 วันนี้';
        return;
    }
    const profit = known.reduce((n, e) => n + e.profit, 0);
    value.textContent = Math.round(profit).toLocaleString() + ' ฿';
    detail.textContent = `คิดจากออเดอร์จริง ${known.length} จาก ${soldOrders.length} รายการ${known.length < soldOrders.length ? ' (ที่เหลือสินค้ายังไม่มีต้นทุน)' : ''} · ยอดรวม − ค่าส่ง − ต้นทุนปัจจุบัน`;
}

window.goOrders = (status) => {
    document.getElementById('orderStatusFilter').value = status;
    document.getElementById('orderSearch').value = '';
    currentPage = 1;
    switchTab('orders');
    renderOrdersTable();
    scrollTo(0, 0);
};
window.goProducts = (id, value) => {
    resetProductFilters();
    document.getElementById(id).value = value;
    switchTab('products');
    renderProductsTable();
    scrollTo(0, 0);
};
window.editCostAt = (i) => {
    if (productGroupNames[i] === undefined) return;
    editProduct(productGroupNames[i]);
    document.querySelector('#variantContainer .v-cost')?.focus();
};

// --- ดึงออเดอร์และแชตใหม่เองทุก 90 วินาที (เฉพาะตอนเปิดหน้านี้อยู่) ---
function startAutoRefresh() {
    if (refreshTimer) return;
    const tick = () => {
        if (document.hidden) return;
        // มีปุ่มกำลังทำงานค้างในตาราง: รอรอบหน้า ไม่งั้นตารางใหม่จะทำให้กดซ้ำได้
        if (document.querySelector('#orderTableBody button:disabled')) return;
        loadData({ silent: true });
        if (lineReady) loadLineInbox();
    };
    refreshTimer = setInterval(tick, REFRESH_MS);
    let hiddenAt = 0;
    document.addEventListener('visibilitychange', () => {
        if (document.hidden) hiddenAt = Date.now();
        else if (Date.now() - hiddenAt > REFRESH_MS) tick();
    });
}

function announceNewOrders(silent) {
    const keys = new Set(rawOrders.map(o => { const f = orderKeyFields(o); return f.date + '|' + f.name; }));
    if (silent && knownOrderKeys) {
        const fresh = [...keys].filter(k => !knownOrderKeys.has(k)).length;
        if (fresh) showToast(`มีออเดอร์ใหม่ ${fresh} รายการ`, "success");
    }
    knownOrderKeys = keys;
    const at = new Date().toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' });
    document.getElementById('ordersSynced').innerHTML = `<span></span> อัปเดตล่าสุด ${at} · ดึงใหม่เองทุก 90 วินาที`;
}

// --- วางข้อความจาก LINE → กรอกฟอร์ม ---
let pasteTimer = null;
function applyPastedChat(now = false) {
    clearTimeout(pasteTimer);
    if (now !== true) { pasteTimer = setTimeout(() => applyPastedChat(true), 250); return; }
    const $ = (id) => document.getElementById(id);
    const box = $('moPasteResult');
    const text = $('moPaste').value.trim();
    if (!text) { box.classList.add('hidden'); return; }
    const r = parseChatOrder(text, rawProducts);

    // ทับเฉพาะช่องที่ว่างหรือที่ระบบกรอกไว้เอง ช่องที่แอดมินพิมพ์เองไม่ถูกแตะ
    [['moName', r.name], ['moPhone', r.phone], ['moAddress', r.address], ['moMap', r.mapUrl]].forEach(([id, v]) => autoFill($(id), v));
    const rows = [...document.querySelectorAll('#moItems .mo-item')];
    if (r.items.length && rows.every(x => x.dataset.auto === '1')) {
        $('moItems').innerHTML = '';
        r.items.forEach(it => addOrderItemRow({ label: it.size ? `${it.name} [${it.size}]` : it.name, qty: it.qty, price: it.price ?? '', autoPrice: true, fromChat: true }));
    }
    if (r.shipping !== null && $('moShipping').value === '') $('moShipping').value = r.shipping;
    if (r.payment === 'เก็บเงินปลายทาง' && !orderProofs.length) { $('moPayment').value = r.payment; $('moStatus').value = 'รอดำเนินการ'; }
    recalcOrderTotal();
    fillKnownCustomer();

    const got = [r.name && 'ชื่อ', r.phone && 'เบอร์', r.address && 'ที่อยู่', r.mapUrl && 'แผนที่', r.items.length && `สินค้า ${r.items.length} รายการ`].filter(Boolean);
    const notes = [...r.warnings];
    if (!r.items.length) notes.push('ไม่พบชื่อสินค้าที่ตรงกับในร้าน เลือกสินค้าเองด้านล่าง');
    const total = Number($('moTotal').value);
    if (r.total && r.items.length && r.total !== total) notes.push(`ในแชตบอกยอด ${r.total.toLocaleString()} ฿ แต่คำนวณได้ ${total.toLocaleString()} ฿`);
    box.textContent = [got.length ? `กรอกให้แล้ว: ${got.join(', ')}` : 'อ่านข้อมูลจากข้อความนี้ไม่ได้', ...notes.map(n => '⚠ ' + n)].join('\n');
    box.classList.remove('hidden');
}

function autoFill(el, value) {
    if (!value || (el.value && el.dataset.auto !== el.value)) return;
    el.value = value;
    el.dataset.auto = el.value; // แอดมินแก้เมื่อไหร่ ค่าจะไม่ตรงกับ auto = ถือว่าพิมพ์เอง
}

// --- ลูกค้าเก่า: เลือกชื่อแล้วเติมเบอร์/ที่อยู่จากออเดอร์ล่าสุด ---
let customers = new Map();
function buildCustomerList() {
    customers = new Map();
    rawOrders.forEach(o => {
        const name = orderKeyFields(o).name;
        if (!name || name === 'N/A') return;
        const prev = customers.get(name.toLowerCase()) || {};
        const map = orderField(o, ["mapUrl", "แผนที่"], 4).trim();
        customers.set(name.toLowerCase(), {
            name,
            phone: orderPhoneOf(o) || prev.phone || '',
            address: orderField(o, ["ที่อยู่", "address"], 3).trim() || prev.address || '',
            map: /^https?:/i.test(map) ? map : prev.map || ''
        });
    });
    document.getElementById('moCustomerList').innerHTML = [...customers.values()].reverse().slice(0, 500)
        .map(c => `<option value="${esc(c.name)}">${esc(c.phone)}</option>`).join('');
}
function fillKnownCustomer() {
    if (orderModalMode !== 'add') return;
    const $ = (id) => document.getElementById(id);
    const c = customers.get($('moName').value.trim().toLowerCase());
    // เติมเฉพาะช่องว่าง: ข้อมูลที่อ่านได้จากแชตล่าสุดใหม่กว่าออเดอร์เก่าเสมอ
    if (c) [['moPhone', c.phone], ['moAddress', c.address], ['moMap', c.map]].forEach(([id, v]) => { if (!$(id).value) autoFill($(id), v); });
    findPendingMatch();
}

// ลูกค้าที่กดสั่งในเว็บแล้วมาจบใน LINE มีออเดอร์รออยู่ในชีตแล้ว → ชวนให้ใช้ออเดอร์เดิม จะได้ไม่ซ้ำ
let pendingMatch = null;
function findPendingMatch() {
    const box = document.getElementById('moMatch');
    pendingMatch = null;
    if (orderModalMode === 'add') {
        const phone = normalizePhone(document.getElementById('moPhone').value);
        const name = document.getElementById('moName').value.trim().toLowerCase();
        const since = Date.now() - 7 * 86400000;
        pendingMatch = [...rawOrders].reverse().find(o => orderStatusOf(o) === 'รอดำเนินการ'
            && parseOrderDate(orderKeyFields(o).date).getTime() >= since
            && ((phone.length >= 9 && normalizePhone(orderPhoneOf(o)) === phone) || (name.length > 2 && orderKeyFields(o).name.toLowerCase() === name))) || null;
    }
    box.classList.toggle('hidden', !pendingMatch);
    if (!pendingMatch) return;
    const f = orderKeyFields(pendingMatch);
    box.innerHTML = `ลูกค้าคนนี้มีออเดอร์รอยืนยันอยู่แล้ว: <b>${esc(f.name)}</b> ${esc(f.date)}<br>${esc(orderField(pendingMatch, ["รายการ", "items"], 5))} · ${esc(orderField(pendingMatch, ["ยอดรวม", "total"], 6))} ฿<br>
        <button type="button" onclick="useMatchedOrder()" class="mt-2 px-3 py-2 rounded-lg bg-sky-700 text-white text-xs font-bold">ใช้ออเดอร์เดิม ไม่สร้างซ้ำ</button>`;
}
function useMatchedOrder() {
    if (!pendingMatch) return;
    const proofs = orderProofs, chat = currentLineChat;
    openOrderModal(pendingMatch);
    orderProofs = [...orderProofs, ...proofs].slice(0, ORDER_MAX_PROOFS);
    currentLineChat = chat;
    if (proofs.length) {
        document.getElementById('moPayment').value = 'โอนเงิน';
        document.getElementById('moStatus').value = 'ชำระเงินแล้ว';
    }
    renderOrderProofs();
}

// ลากไฟล์รูปมาวางในหน้าต่างออเดอร์
{
    const modal = document.getElementById('orderModal');
    modal.addEventListener('dragover', (e) => { e.preventDefault(); modal.classList.add('is-dropping'); });
    modal.addEventListener('dragleave', (e) => { if (!modal.contains(e.relatedTarget)) modal.classList.remove('is-dropping'); });
    modal.addEventListener('drop', (e) => { e.preventDefault(); modal.classList.remove('is-dropping'); addOrderProofFiles(e.dataTransfer?.files); });
}

// --- กล่องแชต LINE ---
async function loadLineInbox() {
    if (staff ? !staff.perms.line : !extras) return;
    try {
        const j = staff || extras.line ? await gasPost({ action: "getLineInbox" }) : { ready: false, chats: [] };
        lineReady = !!j.ready;
        const before = new Map(lineChats.map(c => [c.userId, c]));
        lineChats = (j.chats || []).map(c => {
            const text = c.messages.filter(m => m.text).map(m => m.text).join('\n');
            const images = c.messages.filter(m => m.type === 'image').map(m => m.id);
            const old = before.get(c.userId);
            // รูปล่าสุดมักเป็นสลิป จึงเลือกไว้ให้ · แอดมินแตะรูปอื่นเพื่อเลือกเพิ่มได้
            const selected = old && old.images.join() === images.join() ? old.selected : new Set(images.slice(-1));
            return { ...c, text, images, selected, isOrder: looksLikeOrder(parseChatOrder(text, rawProducts)) };
        }).sort((a, b) => (b.isOrder - a.isOrder) || (b.last - a.last));
    } catch (e) { console.error("โหลดกล่อง LINE ไม่สำเร็จ:", e); }
    renderLineInbox();
    renderOverviewExtras();
    loadLineThumbs();
}

const LINE_THUMBS_PER_CHAT = 4;
function renderLineInbox() {
    document.getElementById('lineInbox').classList.toggle('hidden', !lineReady);
    document.getElementById('lineSetupHint').classList.toggle('hidden', !extras || lineReady);
    document.getElementById('lineInboxCount').textContent = lineChats.length ? `(${lineChats.length})` : '';
    document.getElementById('lineChats').innerHTML = lineChats.map((c, i) => `
        <div class="line-chat ${c.isOrder ? 'is-order' : ''}">
            <div class="flex justify-between gap-2 text-sm"><b class="truncate text-slate-800">${esc(c.name || 'ลูกค้า LINE')}</b><span class="shrink-0 text-xs text-slate-500">${esc(new Date(c.last).toLocaleString('th-TH', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }))}</span></div>
            <div class="line-chat-text">${esc(c.text) || 'ส่งรูปอย่างเดียว'}</div>
            ${c.images.length ? `<div class="line-chat-imgs">${c.images.map((id, k) => {
                if (k < c.images.length - LINE_THUMBS_PER_CHAT) return '';
                const src = lineThumbs.get(id), on = c.selected.has(id);
                return `<button type="button" onclick="toggleLineImage(${i}, ${k})" aria-pressed="${on}" aria-label="เลือกรูปนี้แนบออเดอร์" class="rounded-xl border-2 ${on ? 'border-emerald-500' : 'border-transparent opacity-60'}"><span>${src && src !== 'error' ? `<img src="${esc(src)}" alt="">` : src === 'error' ? 'เปิดไม่ได้' : '…'}</span></button>`;
            }).join('')}</div>` : ''}
            <div class="flex gap-2 mt-auto">
                <button type="button" onclick="orderFromChat(${i})" class="flex-1 px-3 py-2 bg-emerald-600 text-white text-xs font-bold rounded-xl hover:bg-emerald-700">สร้างออเดอร์${c.selected.size ? ` + แนบ ${c.selected.size} รูป` : ''}</button>
                <button type="button" onclick="dismissChat(${i})" class="px-3 py-2 text-slate-600 text-xs font-bold rounded-xl border border-slate-200 hover:bg-slate-50">ไม่ใช่ออเดอร์</button>
            </div>
        </div>`).join('') || '<p class="text-sm text-slate-500 p-2">ไม่มีแชตที่รอบันทึก</p>';
}

async function fetchLineImage(id, preview) {
    const j = await gasPost({ action: "getLineImage", messageId: id, preview });
    if (!/^image\/(jpeg|png|webp|gif)$/.test(j.mime)) throw new Error("NOT_IMAGE");
    return `data:${j.mime};base64,${j.data}`;
}
let thumbsBusy = false;
async function loadLineThumbs() {
    if (thumbsBusy) return;
    thumbsBusy = true;
    for (const id of lineChats.slice(0, 12).flatMap(c => c.images.slice(-LINE_THUMBS_PER_CHAT))) {
        if (lineThumbs.has(id)) continue;
        try { lineThumbs.set(id, await fetchLineImage(id, true)); }
        catch (e) { lineThumbs.set(id, 'error'); }
        renderLineInbox();
    }
    thumbsBusy = false;
}
function toggleLineImage(i, k) {
    const c = lineChats[i];
    if (!c) return;
    if (!c.selected.delete(c.images[k])) c.selected.add(c.images[k]);
    renderLineInbox();
}

function orderFromChat(i) {
    const c = lineChats[i];
    if (!c) return;
    openOrderModal();
    currentLineChat = { userId: c.userId, upTo: c.last };
    const $ = (id) => document.getElementById(id);
    $('moPaste').value = c.text.slice(-8000);
    [...c.selected].slice(0, ORDER_MAX_PROOFS).forEach(attachLineImage);
    applyPastedChat(true);
    if (!$('moName').value) autoFill($('moName'), c.name);
    fillKnownCustomer();
}
async function attachLineImage(id) {
    const thumb = lineThumbs.get(id);
    const entry = { url: "", preview: thumb && thumb !== 'error' ? thumb : "", state: 'uploading' };
    orderProofs.push(entry);
    renderOrderProofs();
    try {
        const src = await fetchLineImage(id, false);
        if (!orderProofs.includes(entry)) return; // ลบรูปหรือเปิดออเดอร์อื่นไปแล้ว
        entry.preview = src;
        const blob = await (await fetch(src)).blob();
        await uploadProof(entry, new File([blob], `line-${id}.jpg`, { type: blob.type }));
    } catch (e) {
        console.error("ดึงรูปจาก LINE ไม่สำเร็จ:", e);
        entry.state = 'error';
        if (orderProofs.includes(entry)) { renderOrderProofs(); showToast("ดึงรูปจาก LINE ไม่สำเร็จ แนบรูปเองแทน", "error"); }
    }
}
async function clearLineChat(chat) {
    try {
        await gasPost({ action: "clearLineChat", ...chat });
        lineChats = lineChats.filter(c => c.userId !== chat.userId || c.last > chat.upTo);
    } catch (e) { showToast("ลบแชตออกจากกล่องไม่สำเร็จ: " + e.message, "error"); }
    renderLineInbox();
    renderOverviewExtras();
}
async function dismissChat(i) {
    const c = lineChats[i];
    if (!c || !(await customConfirm("เอาแชตนี้ออก", `เอาแชตของ ${c.name || 'ลูกค้า'} ออกจากกล่องนี้? แชตใน LINE ยังอยู่เหมือนเดิม`, ""))) return;
    clearLineChat({ userId: c.userId, upTo: c.last });
}

Object.assign(window, { filterProducts, resetProductFilters, filterBulk, bulkApplyCost, setAutoStock, applyPastedChat: () => applyPastedChat(), fillKnownCustomer, findPendingMatch, useMatchedOrder, loadLineInbox, toggleLineImage, orderFromChat, dismissChat });

// ===== V36: พนักงานและสิทธิ์ (แท็บ "พนักงาน" เฉพาะแอดมิน) =====
const STAFF_PERMS = [
    ['allOrders', 'ดูออเดอร์ทั้งร้าน', 'ปิดไว้ = เห็นเฉพาะออเดอร์ที่ตัวเองบันทึก'],
    ['contact', 'ดูเบอร์และที่อยู่ลูกค้า', 'ใช้กับออเดอร์ของคนอื่น เมื่อเปิดดูทั้งร้าน'],
    ['amount', 'ดูยอดเงิน', 'ใช้กับออเดอร์ของคนอื่น เมื่อเปิดดูทั้งร้าน'],
    ['line', 'ใช้กล่องแชต LINE', 'เห็นข้อความและรูปที่ลูกค้าส่งมา รวมเบอร์และที่อยู่']
];
let staffList = [];
async function loadStaff() {
    const notice = document.getElementById('staffNotice');
    const button = document.querySelector('#staffForm button');
    try {
        staffList = (await gasPost({ action: "getStaff" })).staff;
        notice.classList.add('hidden');
        button.disabled = false;
    } catch (e) {
        staffList = [];
        notice.textContent = /UNKNOWN_ACTION/.test(e.message) ? 'ใช้ได้หลังอัปเดต Apps Script เป็น V36 (ขั้นตอนใน SETUP_BACKEND.md)' : 'โหลดรายชื่อพนักงานไม่สำเร็จ: ' + e.message;
        notice.classList.remove('hidden');
        button.disabled = true;
    }
    renderStaff();
}
function renderStaff() {
    document.getElementById('staffList').innerHTML = staffList.map((s, i) => `
        <section class="bg-white rounded-3xl border border-slate-100 p-5 space-y-4">
            <div class="flex flex-wrap items-center gap-2 justify-between">
                <h3 class="font-bold text-slate-800">${esc(s.name)} <span class="ml-1 px-2 py-0.5 rounded-md text-xs ${s.active ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'}">${s.active ? 'ใช้งานได้' : 'ปิดอยู่'}</span></h3>
                <div class="flex flex-wrap gap-2 text-xs font-bold">
                    <button type="button" onclick="toggleStaff(${i})" class="px-3 py-2 rounded-xl border border-slate-200 text-slate-700 hover:bg-slate-50">${s.active ? 'ปิดรหัสชั่วคราว' : 'เปิดใช้งาน'}</button>
                    <button type="button" onclick="renewStaffCode(${i})" class="px-3 py-2 rounded-xl border border-slate-200 text-slate-700 hover:bg-slate-50">ออกรหัสใหม่</button>
                    <button type="button" onclick="removeStaff(${i})" class="px-3 py-2 rounded-xl border border-red-200 text-red-600 hover:bg-red-50">ลบ</button>
                </div>
            </div>
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">${STAFF_PERMS.map(([k, label, hint]) => `
                <label class="staff-perm"><input type="checkbox" ${s.perms[k] ? 'checked' : ''} onchange="setStaffPerm(${i}, '${k}', this)"><span><b>${label}</b><small>${hint}</small></span></label>`).join('')}
            </div>
        </section>`).join('') || (document.getElementById('staffNotice').classList.contains('hidden') ? '<p class="text-sm text-slate-500 px-2">ยังไม่มีพนักงาน เพิ่มชื่อด้านบนเพื่อออกรหัส</p>' : '');
}
function showStaffCode(name, code) {
    const box = document.getElementById('staffCode');
    box.innerHTML = `<p class="text-sm text-slate-700">รหัสของ <b>${esc(name)}</b> แสดงครั้งเดียว คัดลอกส่งให้พนักงานตอนนี้เลย</p>
        <div class="flex flex-wrap items-center gap-3 mt-2"><code class="text-2xl font-bold tracking-widest text-emerald-800">${esc(code)}</code>
        <button type="button" class="px-4 py-2 bg-emerald-600 text-white text-xs font-bold rounded-xl hover:bg-emerald-700">คัดลอกลิงก์และรหัส</button></div>`;
    box.querySelector('button').onclick = async () => {
        try { await navigator.clipboard.writeText(`เข้าหน้าบันทึกออเดอร์: ${location.origin}/admin.html\nรหัส: ${code}`); showToast("คัดลอกแล้ว", "success"); }
        catch { showToast("คัดลอกไม่สำเร็จ เลือกรหัสแล้วกด Ctrl+C", "error"); }
    };
    box.classList.remove('hidden');
    box.scrollIntoView({ block: 'nearest' });
}
async function saveStaff(payload, done) {
    try {
        const j = await gasPost({ action: "saveStaff", ...payload });
        if (j.code) showStaffCode(payload.name, j.code);
        showToast(done, "success");
        return true;
    } catch (e) { showToast("บันทึกไม่สำเร็จ: " + e.message, "error"); return false; }
    finally { await loadStaff(); }
}
async function addStaff() {
    const input = document.getElementById('staffName'), button = document.querySelector('#staffForm button');
    const name = input.value.replace(/[#\s]+/g, ' ').trim();
    if (!name) return input.focus();
    button.disabled = true;
    if (await saveStaff({ name }, "เพิ่มพนักงานแล้ว")) input.value = '';
}
function setStaffPerm(i, key, el) {
    const s = staffList[i];
    el.disabled = true;
    s.perms = { ...s.perms, [key]: el.checked };
    return saveStaff({ id: s.id, perms: s.perms }, "บันทึกสิทธิ์แล้ว");
}
const toggleStaff = (i) => saveStaff({ id: staffList[i].id, active: !staffList[i].active }, staffList[i].active ? "ปิดรหัสแล้ว" : "เปิดใช้งานแล้ว");
async function renewStaffCode(i) {
    const s = staffList[i];
    if (await customConfirm("ออกรหัสใหม่", `รหัสเดิมของ ${s.name} จะใช้ไม่ได้ทันที`, "🔑")) await saveStaff({ id: s.id, name: s.name, newCode: true }, "ออกรหัสใหม่แล้ว");
}
async function removeStaff(i) {
    const s = staffList[i];
    if (!(await customConfirm("ลบพนักงาน", `${s.name} จะเข้าระบบไม่ได้ ออเดอร์ที่บันทึกไว้ยังอยู่ครบ`, "⚠️"))) return;
    try { await gasPost({ action: "deleteStaff", id: s.id }); showToast("ลบแล้ว", "success"); }
    catch (e) { showToast("ลบไม่สำเร็จ: " + e.message, "error"); }
    loadStaff();
}
Object.assign(window, { addStaff, setStaffPerm, toggleStaff, renewStaffCode, removeStaff });
