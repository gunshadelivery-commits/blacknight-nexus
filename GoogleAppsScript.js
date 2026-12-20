/**
 * BLACKNIGHT-NEXUS CENTRAL BACKEND V.23 (AUTH SUPPORT)
 * 🚀 ปรับปรุง: เพิ่มระบบ Register/Login ผ่าน Sheet "Users"
 */

const GAS_VERSION = "V36-STAFF";
// ID ของ Google Sheet สินค้าของร้าน — ไฟล์เดียวกับที่หน้าร้านอ่าน CSV (ไม่ใช่ความลับ: ลิงก์ CSV ของไฟล์นี้อยู่ในหน้าเว็บอยู่แล้ว)
// ⚠️ ห้ามเปลี่ยนเป็นค่าตัวอย่าง: ถ้า ID ผิด สคริปต์เปิดชีตไม่ได้ ออเดอร์ใหม่ ข้อมูลบัญชี และการแก้สินค้าจะล้มทั้งหมด
// (21 พ.ย. 2026: วางไฟล์นี้ทับตอนอัปเป็น V30 ขณะบรรทัดนี้ยังเป็นค่าตัวอย่าง ทำให้หลังบ้านเปิดชีตไม่ได้)
const SPREADSHEET_ID = "1zaN3MOjndWwdiEB-sg958vihAy4V797YlzhC5o_E7sE";
// ชื่อแท็บ (sheet tab) — ต้องตรงกับชื่อแท็บในไฟล์ Google Sheet ของคุณเป๊ะ
const SHEET_PRODUCTS = "Products";
const SHEET_ORDERS = "Orders";
const SHEET_BANK = "BankAccounts";
const SHEET_USERS = "Users";

// --- อีเมลแจ้งเตือนออเดอร์ใหม่ (ใส่หลายอีเมลได้ คั่นด้วย ,) ---
// ค่านี้ต้องตรงกับที่ใช้จริงใน Apps Script ของร้าน: วางไฟล์นี้ทับแล้วอีเมลแจ้งออเดอร์จะไปตามบรรทัดนี้ทันที
const NOTIFY_EMAIL = "gunshadelivery@gmail.com";
const SHOP_NAME = "Siam Cannabis อ่อนนุช";

function getSS() {
  try {
    var ss = SpreadsheetApp.openById(SPREADSHEET_ID);
    if (ss) return ss;
  } catch (e) {}
  return SpreadsheetApp.getActiveSpreadsheet();
}

// ===== ไฟล์ส่วนตัวสำหรับข้อมูลลูกค้า (Orders + Users) =====
// ตั้งรหัสไฟล์ที่ Project Settings → Script Properties → PRIVATE_SHEET_ID
// ยังไม่ตั้ง = ใช้ไฟล์หลักตามเดิม (deploy ก่อนย้ายแท็บได้ ไม่มีอะไรพัง)
function getPrivateSS() {
  try {
    var id = PropertiesService.getScriptProperties().getProperty("PRIVATE_SHEET_ID");
    if (id) return SpreadsheetApp.openById(id);
  } catch (e) {}
  return getSS();
}

function initSheets() {
  const ss = getSS();
  let pSheet = ss.getSheetByName(SHEET_PRODUCTS);
  if (!pSheet) {
    pSheet = ss.insertSheet(SHEET_PRODUCTS);
    pSheet.appendRow(["name", "size", "price", "note", "image", "tags", "status", "stock", "sold", "category"]);
  }
}

/** Hash password ด้วย SHA-256 */
function hashPassword(password) {
  var raw = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, password);
  var hex = "";
  for (var i = 0; i < raw.length; i++) {
    var val = (raw[i] + 256) % 256;
    hex += ("0" + val.toString(16)).slice(-2);
  }
  return hex;
}

/** สร้าง simple token */
function generateToken() {
  return Utilities.getUuid();
}

// ===== ตรวจสิทธิ์ก่อนเขียนข้อมูล (Authorization) =====
// รหัสแอดมินเก็บที่ Apps Script → Project Settings → Script Properties → ADMIN_KEY
// ไม่อยู่ในโค้ด ไม่อยู่ใน repo ไม่ถูก build ลงไฟล์ JS ที่ลูกค้าโหลด
// คำสั่งที่ไม่อยู่ในลิสต์นี้ = ต้องมีรหัสเสมอ (ของใหม่ที่เพิ่มทีหลังจึงถูกปิดไว้ก่อนโดยอัตโนมัติ)
const PUBLIC_ACTIONS = ["checkVersion", "getProducts", "getBank", "getPopular", "register", "login", "log"];

// ===== ผู้จำหน่ายของสินค้า (เห็นเฉพาะแอดมิน) =====
// เก็บใน Script Properties ทีละสินค้า (key = "supplier:<ชื่อสินค้าตัวพิมพ์เล็ก>") ไม่เก็บในชีต
// เพราะชีต Products เปิดสาธารณะ และไฟล์ส่วนตัวอาจยังไม่ได้ตั้ง PRIVATE_SHEET_ID — Script Properties ไม่มีทางหลุดไปกับการแชร์ไฟล์
const SUPPLIER_PREFIX = "supplier:";
function supplierKey_(name) {
  return SUPPLIER_PREFIX + String(name || "").trim().toLowerCase();
}

function isAuthorized_(action, key) {
  if (PUBLIC_ACTIONS.indexOf(action) !== -1) return true;
  const expected = PropertiesService.getScriptProperties().getProperty("ADMIN_KEY");
  // ยังไม่ได้ตั้ง ADMIN_KEY = ปฏิเสธไว้ก่อน ปลอดภัยกว่าเปิดทิ้งไว้
  return !!expected && key === expected;
}

// ===== V36: พนักงาน (Role EMP) =====
// เก็บใน Script Properties ทีละคน: "emp:<id>" = { name, hash, perms, active } · เก็บเฉพาะ hash ของรหัส ไม่เก็บรหัสจริง
// พนักงานใช้ได้เฉพาะคำสั่งใน EMP_ACTIONS เท่านั้น คำสั่งอื่นทั้งหมด (รวมที่เพิ่มทีหลัง) ถูกปฏิเสธที่นี่ ไม่ใช่แค่ซ่อนเมนู
const EMP_PREFIX = "emp:";
const EMP_ACTIONS = ["verifyAdmin", "addOrder", "getOrders"];
const EMP_LINE_ACTIONS = ["getLineInbox", "getLineImage", "clearLineChat"];  // ต้องเปิดสิทธิ์ line
const EMP_PERMS = ["allOrders", "contact", "amount", "line"];                // ไม่ระบุ = ปิด
const EMP_MAX = 30;

// คืน { role: "admin" } · { role: "emp", id, name, perms } · null = ไม่มีสิทธิ์
function getActor_(key) {
  const props = PropertiesService.getScriptProperties();
  const expected = props.getProperty("ADMIN_KEY");
  if (!expected || typeof key !== "string" || !key) return null;
  if (key === expected) return { role: "admin" };
  const hash = hashPassword("emp|" + key.trim().toUpperCase());
  const found = listStaff_(props).filter(function (s) { return s.active && s.hash === hash; })[0];
  return found ? { role: "emp", id: found.id, name: found.name, perms: found.perms } : null;
}

function canDo_(actor, action) {
  if (!actor) return false;
  if (actor.role === "admin") return true;
  return EMP_ACTIONS.indexOf(action) !== -1 || (actor.perms.line && EMP_LINE_ACTIONS.indexOf(action) !== -1);
}

function cleanPerms_(p) {
  const out = {};
  EMP_PERMS.forEach(function (k) { out[k] = !!p && p[k] === true; });
  return out;
}

function listStaff_(props) {
  const all = props.getProperties();
  return Object.keys(all).filter(function (k) { return k.indexOf(EMP_PREFIX) === 0; }).map(function (k) {
    try {
      const s = JSON.parse(all[k]);
      return { id: k.slice(EMP_PREFIX.length), name: s.name, hash: s.hash, perms: cleanPerms_(s.perms), active: s.active === true, created: s.created || 0 };
    } catch (e) { return null; }
  }).filter(Boolean).sort(function (a, b) { return a.created - b.created; });
}

// รหัสพนักงานสุ่มโดยระบบ 10 ตัว (ไม่ใช้ตัวที่สับสนง่าย 0/O 1/I) เดาไม่ได้ในทางปฏิบัติ
function newStaffCode_() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, Utilities.getUuid() + Utilities.getUuid());
  return bytes.slice(0, 10).map(function (b) { return chars[b & 31]; }).join("");
}

// เพิ่ม/แก้พนักงาน · ไม่มี id = คนใหม่ · newCode = ออกรหัสใหม่ (รหัสเดิมใช้ไม่ได้ทันที) · รหัสจริงส่งกลับครั้งเดียว
function saveStaff_(d) {
  lockOrders_();
  const props = PropertiesService.getScriptProperties();
  const staff = listStaff_(props);
  const old = d.id ? staff.filter(function (s) { return s.id === d.id; })[0] : null;
  if (d.id && !old) return { error: "STAFF_NOT_FOUND" };
  if (!old && staff.length >= EMP_MAX) return { error: "STAFF_LIMIT" };
  const name = String(d.name === undefined && old ? old.name : d.name || "").replace(/[#\s]+/g, " ").trim().slice(0, 40);
  if (!name) return { error: "NO_NAME" };
  const code = !old || d.newCode === true ? newStaffCode_() : "";
  const id = old ? old.id : Utilities.getUuid().replace(/-/g, "").slice(0, 8);
  props.setProperty(EMP_PREFIX + id, JSON.stringify({
    name: name,
    hash: code ? hashPassword("emp|" + code) : old.hash,
    perms: d.perms === undefined && old ? old.perms : cleanPerms_(d.perms),
    active: d.active === undefined ? (old ? old.active : true) : d.active === true,
    created: old ? old.created : Date.now()
  }));
  return Object.assign({ result: "success", id: id }, code ? { code: code } : {});
}

function staffResponse_() {
  const staff = listStaff_(PropertiesService.getScriptProperties());
  return { result: "success", staff: staff.map(function (s) { return { id: s.id, name: s.name, perms: s.perms, active: s.active }; }) };
}

// ออเดอร์เท่าที่พนักงานคนนี้เห็นได้ · ส่งเฉพาะคอลัมน์ที่ระบุไว้ ไม่ส่งโน้ตแอดมินหรือคอลัมน์อื่นในชีต
// ออเดอร์ที่ตัวเองบันทึกเห็นครบ · ของคนอื่นเห็นเมื่อเปิด allOrders และเบอร์/ที่อยู่/ยอด/สลิปถูกตัดออกตามสิทธิ์
function staffOrders_(actor, rows) {
  const p = actor.perms, extra = ["ช่องทาง", "ค่าส่ง", "ส่วนลด", "หลักฐาน"];
  const out = [ORDER_BASE_HEADERS.concat(extra)];
  if (!rows.length) return out;
  const heads = rows[0].map(function (h) { return String(h).trim(); });
  const by = heads.indexOf(ORDER_EXTRA_HEADERS.by);
  const at = extra.map(function (h) { return heads.indexOf(h); });
  rows.slice(1).forEach(function (r) {
    const own = by !== -1 && String(r[by]).slice(-(actor.id.length + 1)) === "#" + actor.id;
    if (!own && !p.allOrders) return;
    const row = ORDER_BASE_HEADERS.map(function (h, i) { return r[i]; }).concat(at.map(function (i) { return i === -1 ? "" : r[i]; }));
    if (!own && !p.contact) row[2] = row[3] = row[4] = "";
    if (!own && !p.amount) row[6] = row[11] = row[12] = "";
    if (!own && !(p.contact && p.amount)) row[7] = row[13] = "";   // สลิปมีทั้งชื่อบัญชีและยอดเงิน
    out.push(row);
  });
  return out;
}

function denyResponse_() {
  return sendResponse({ error: "UNAUTHORIZED" });
}

function doGet(e) {
  try {
    const action = e.parameter.action;
    if (!isAuthorized_(action, e.parameter.key)) return denyResponse_();
    if (action === "checkVersion") return sendResponse({ version: GAS_VERSION });
    // V34: ชื่อสินค้ายอดนิยม 7 วัน ให้หน้าร้านใช้จัดลำดับการ์ด (สาธารณะ: มีแต่ชื่อสินค้า ไม่มีตัวเลข)
    if (action === "getPopular") return sendResponse(getPopular_());

    const ss = getSS();
    if (action === "getProducts") {
      const sheet = ss.getSheetByName(SHEET_PRODUCTS);
      if (!sheet) return sendResponse({ error: "Product sheet missing" });
      const values = sheet.getDataRange().getValues();
      return sendResponse(values); // ส่งเป็น Array ดิบเลยเพื่อความชัวร์
    }

    if (action === "getBank") {
      const sheet = ss.getSheetByName(SHEET_BANK);
      return sendResponse(sheet ? sheet.getDataRange().getValues() : []);
    }
    return sendResponse({ error: "UNKNOWN_ACTION: " + action });
  } catch (err) {
    return sendResponse({ error: "GAS doGet Error: " + err.toString() });
  }
}

function doPost(e) {
  try {
    // V35: ข้อความจาก LINE OA (webhook) ไม่มี adminKey จึงตรวจด้วยรหัสลับใน URL แทน (?line=<LINE_HOOK_KEY>)
    if (e.parameter && e.parameter.line) return handleLineWebhook_(e);
    const ss = getSS();
    const data = JSON.parse(e.postData.contents);
    const action = data.action;
    const actor = PUBLIC_ACTIONS.indexOf(action) !== -1 ? null : getActor_(data.adminKey);
    if (PUBLIC_ACTIONS.indexOf(action) === -1 && !canDo_(actor, action)) return denyResponse_();

    // ใช้ตรวจรหัสตอนล็อกอิน (ผ่าน canDo_ มาแล้ว = รหัสถูก) · บอกบทบาทให้หน้า admin เลือกเมนูที่จะแสดง
    if (action === "verifyAdmin") return sendResponse({ result: "success", role: actor.role, name: actor.name, perms: actor.perms });

    // V36: จัดการพนักงาน (เฉพาะแอดมิน: ไม่อยู่ใน EMP_ACTIONS)
    if (action === "getStaff") return sendResponse(staffResponse_());
    if (action === "saveStaff") return sendResponse(saveStaff_(data));
    if (action === "deleteStaff") {
      PropertiesService.getScriptProperties().deleteProperty(EMP_PREFIX + String(data.id || ""));
      return sendResponse({ result: "success" });
    }

    // V32: สถิติผู้เข้าชมหน้าร้านจาก GA4 (แท็บ Insight) — ไม่อยู่ใน PUBLIC_ACTIONS จึงต้องมี ADMIN_KEY
    if (action === "getInsights") return sendResponse(getInsights_(data.range, data.fresh === true));

    // ===== REGISTER =====
    if (action === "register") {
      var pss = getPrivateSS();
      var uSheet = pss.getSheetByName(SHEET_USERS);
      if (!uSheet) {
        uSheet = pss.insertSheet(SHEET_USERS);
        uSheet.appendRow(["Timestamp", "Name", "Email", "PasswordHash", "Status"]);
      }
      var uRows = uSheet.getDataRange().getValues();
      var emailLower = (data.email || "").toLowerCase().trim();
      // ตรวจ email ซ้ำ
      for (var i = 1; i < uRows.length; i++) {
        if (String(uRows[i][2]).toLowerCase().trim() === emailLower) {
          return sendResponse({ error: "Email นี้ถูกใช้งานแล้ว" });
        }
      }
      var hashed = hashPassword(data.password);
      uSheet.appendRow([new Date(), cellSafe_(data.name), cellSafe_(emailLower), hashed, "active"]);
      SpreadsheetApp.flush();
      return sendResponse({ result: "success" });
    }

    // ===== LOGIN =====
    if (action === "login") {
      var uSheet2 = getPrivateSS().getSheetByName(SHEET_USERS);
      if (!uSheet2) return sendResponse({ error: "ยังไม่มีผู้ใช้ในระบบ" });
      var uRows2 = uSheet2.getDataRange().getValues();
      var emailLower2 = (data.email || "").toLowerCase().trim();
      var passHash = hashPassword(data.password);
      for (var j = 1; j < uRows2.length; j++) {
        if (String(uRows2[j][2]).toLowerCase().trim() === emailLower2 && uRows2[j][3] === passHash) {
          return sendResponse({
            result: "success",
            name: uRows2[j][1],
            email: uRows2[j][2],
            token: generateToken()
          });
        }
      }
      return sendResponse({ error: "Email หรือ Password ไม่ถูกต้อง" });
    }

    // ===== SAVE PROMPTPAY / บัญชีรับโอน (หน้า admin → แท็บ BankAccounts) =====
    // หน้าร้านอ่านแท็บนี้ผ่าน getBank เพื่อแสดงช่องทางโอนตอนชำระเงิน
    if (action === "saveSettings" || action === "saveBank") {
      const rows = data.settings;
      const valid = Array.isArray(rows) && rows.length >= 1 && rows.length <= 51 &&
        rows.every(r => Array.isArray(r) && r.length === 5);
      if (!valid) return sendResponse({ error: "INVALID_SETTINGS" });
      const clean = rows.map(r => r.map(c => String(c == null ? "" : c)));
      // รูป QR อาจเป็นลิงก์ ImgBB หรือรูปแบบ base64 (data:image/...) ถ้าอัปโหลดไม่สำเร็จ ซึ่งยาวหลายหมื่นตัวอักษร
      // เซลล์ Google Sheets รับได้ไม่เกิน 50,000 ตัวอักษร จึงเผื่อไว้ที่ 45,000 เกินกว่านี้ต้องย่อรูปก่อน
      if (clean.some(r => r.some(c => c.length > 45000))) return sendResponse({ error: "VALUE_TOO_LONG: รูป QR ใหญ่เกินไป กรุณาใช้ไฟล์ที่เล็กลง" });
      let bSheet = ss.getSheetByName(SHEET_BANK);
      if (!bSheet) bSheet = ss.insertSheet(SHEET_BANK);
      bSheet.clearContents();
      const range = bSheet.getRange(1, 1, clean.length, 5);
      // เก็บเป็นข้อความล้วน: เลขพร้อมเพย์/บัญชีที่ขึ้นต้นด้วย 0 จะไม่หาย และค่าที่ขึ้นต้นด้วย = จะไม่กลายเป็นสูตร
      range.setNumberFormat("@");
      range.setValues(clean);
      SpreadsheetApp.flush();
      return sendResponse({ result: "success" });
    }

    // ===== PRODUCTS & ORDERS =====
    let sheet = ss.getSheetByName(SHEET_PRODUCTS);
    if (!sheet) {
      sheet = ss.insertSheet(SHEET_PRODUCTS);
      sheet.appendRow(["name", "size", "price", "note", "image", "tags", "status", "stock", "sold", "category"]);
    }

    if (action === "updateProduct" || action === "addProduct") {
      if (!Array.isArray(data.variants) || data.variants.length === 0) {
        return sendResponse({ error: "NO_VARIANTS" }); // กันลบสินค้าทิ้งทั้งชื่อโดยไม่มีแถวใหม่มาแทน
      }
      const rows = sheet.getDataRange().getValues();
      const targetName = String(data.oldName || data.name).trim();

      // หาแถวเดิมของสินค้านี้ แล้วลบ (จากล่างขึ้นบน)
      let firstRow = -1;
      for (let i = rows.length - 1; i >= 1; i--) {
        if (String(rows[i][0]).trim() === targetName) {
          sheet.deleteRow(i + 1);
          firstRow = i + 1;
        }
      }

      const newRows = data.variants.map(v => [
        data.name,
        v.size || "Standard",
        v.price || 0,
        data.note || "",
        data.image || "",
        data.tags || "",
        (parseInt(v.stock) > 0 ? "มีของ" : "หมด"),
        v.stock || 0,
        v.sold || 0,
        data.category || "อื่นๆ"
      ]);
      if (firstRow > 0) {
        // ใส่กลับที่ตำแหน่งเดิม ลำดับสินค้าบนหน้าร้านจึงไม่สลับทุกครั้งที่แก้
        sheet.insertRowsBefore(firstRow, newRows.length);
        sheet.getRange(firstRow, 1, newRows.length, newRows[0].length).setValues(newRows);
      } else {
        sheet.getRange(sheet.getLastRow() + 1, 1, newRows.length, newRows[0].length).setValues(newRows);
      }
      // เปลี่ยนชื่อสินค้า → ย้ายผู้จำหน่ายตามไปชื่อใหม่
      const oldKey = supplierKey_(targetName);
      const newKey = supplierKey_(data.name);
      if (oldKey !== newKey) {
        const props = PropertiesService.getScriptProperties();
        const supplier = props.getProperty(oldKey);
        if (supplier) { props.setProperty(newKey, supplier); props.deleteProperty(oldKey); }
        // V35: ต้นทุนย้ายตามชื่อใหม่ด้วย
        const cost = props.getProperty(costKey_(targetName));
        if (cost) { props.setProperty(costKey_(data.name), cost); props.deleteProperty(costKey_(targetName)); }
      }
      SpreadsheetApp.flush();
      return sendResponse({ result: "success" });
    }

    // ===== ผู้จำหน่าย (ไม่อยู่ใน PUBLIC_ACTIONS จึงต้องมี ADMIN_KEY) =====
    if (action === "getSuppliers") {
      const all = PropertiesService.getScriptProperties().getProperties();
      const suppliers = {};
      Object.keys(all).forEach(k => {
        if (k.indexOf(SUPPLIER_PREFIX) === 0) suppliers[k.slice(SUPPLIER_PREFIX.length)] = all[k];
      });
      return sendResponse({ suppliers: suppliers });
    }

    if (action === "setSupplier") {
      const key = supplierKey_(data.name);
      if (key === SUPPLIER_PREFIX) return sendResponse({ error: "NO_NAME" });
      const value = String(data.supplier || "").trim().slice(0, 120);
      const props = PropertiesService.getScriptProperties();
      if (value) props.setProperty(key, value); else props.deleteProperty(key);
      return sendResponse({ result: "success" });
    }

    // V31: บันทึกผู้จำหน่ายหลายสินค้าในคำสั่งเดียว (ปุ่ม "นำเข้าผู้จำหน่าย" ในหน้า admin)
    // items: [{ name, supplier }] · supplier ว่าง = ลบของสินค้านั้น
    if (action === "setSuppliers") {
      const items = Array.isArray(data.items) ? data.items : [];
      if (!items.length) return sendResponse({ error: "NO_ITEMS" });
      const props = PropertiesService.getScriptProperties();
      let saved = 0, removed = 0;
      items.forEach(it => {
        const key = supplierKey_(it && it.name);
        if (key === SUPPLIER_PREFIX) return;
        const value = String((it && it.supplier) || "").trim().slice(0, 120);
        if (value) { props.setProperty(key, value); saved++; }
        else { props.deleteProperty(key); removed++; }
      });
      return sendResponse({ result: "success", saved: saved, removed: removed });
    }

    // ===== V35: ต้นทุน + ตัดสต๊อกอัตโนมัติ + กล่องแชต LINE (ทุกคำสั่งต้องมี ADMIN_KEY) =====
    if (action === "getAdminExtras") return sendResponse(getAdminExtras_());
    if (action === "setCosts") return sendResponse(setCosts_(data.items));
    if (action === "setAutoStock") {
      PropertiesService.getScriptProperties().setProperty("AUTO_STOCK", data.on ? "on" : "off");
      return sendResponse({ result: "success", autoStock: !!data.on });
    }
    if (action === "getLineInbox") return sendResponse(getLineInbox_());
    if (action === "getLineImage") return sendResponse(getLineImage_(data.messageId, data.preview === true));
    if (action === "clearLineChat") return sendResponse(clearLineChat_(data.userId, data.upTo));

    // ===== แก้ราคา/สต๊อกหลายแถวในคำสั่งเดียว (หน้า "ราคา / สต๊อก") =====
    // แก้ในแถวเดิม ไม่ลบ-เขียนใหม่ · items: [{ name, size, price, stock }]
    if (action === "bulkUpdate") {
      const items = Array.isArray(data.items) ? data.items : [];
      if (!items.length) return sendResponse({ error: "NO_ITEMS" });
      const lastRow = sheet.getLastRow();
      if (lastRow < 2) return sendResponse({ error: "NO_PRODUCTS" });
      const range = sheet.getRange(2, 1, lastRow - 1, 8); // A:H = name..stock
      const values = range.getValues();
      const key = (n, sz) => String(n).trim() + "|" + String(sz || "Standard").trim().toUpperCase();
      const index = {};
      values.forEach((r, i) => { index[key(r[0], r[1])] = i; });
      const notFound = [];
      let updated = 0;
      items.forEach(it => {
        const i = index[key(it.name, it.size)];
        // V35: ไม่ส่ง stock มา = คงสต๊อกในชีตไว้ (อาจเพิ่งถูกตัดอัตโนมัติระหว่างที่แอดมินเปิดหน้านี้ค้างอยู่)
        const keepStock = it.stock === undefined && i !== undefined;
        const price = Number(it.price), stock = keepStock ? 0 : parseInt(it.stock);
        if (i === undefined || !(price > 0) || isNaN(stock) || stock < 0) { notFound.push(it.name + " " + (it.size || "")); return; }
        values[i][2] = price;
        if (keepStock) { updated++; return; }
        values[i][7] = stock;
        values[i][6] = stock > 0 ? "มีของ" : "หมด";
        updated++;
      });
      // เขียนกลับเฉพาะคอลัมน์ C (ราคา) และ G:H (สถานะ, สต๊อก) ไม่แตะคอลัมน์อื่น
      sheet.getRange(2, 3, values.length, 1).setValues(values.map(r => [r[2]]));
      sheet.getRange(2, 7, values.length, 2).setValues(values.map(r => [r[6], r[7]]));
      SpreadsheetApp.flush();
      return sendResponse({ result: "success", updated: updated, notFound: notFound });
    }

    // ===== ลบสินค้าทั้งหมด (สำรองเป็นแท็บใหม่ก่อนเสมอ กู้คืนได้) =====
    if (action === "clearProducts") {
      const backupName = "Products_backup_" + Utilities.formatDate(new Date(), "Asia/Bangkok", "yyyyMMdd_HHmmss");
      sheet.copyTo(ss).setName(backupName);
      const last = sheet.getLastRow();
      // ล้างเฉพาะข้อมูล ไม่ลบแถว: หัวคอลัมน์และ gid ของแท็บ Products (ที่หน้าร้านอ่าน CSV) อยู่ครบ
      if (last > 1) sheet.getRange(2, 1, last - 1, sheet.getLastColumn()).clearContent();
      SpreadsheetApp.flush();
      return sendResponse({ result: "success", backup: backupName });
    }

    if (action === "deleteProduct") {
      const target = String(data.name || "").trim();
      if (!target) return sendResponse({ error: "NO_NAME" });
      const rows = sheet.getDataRange().getValues();
      let deleted = 0;
      for (let i = rows.length - 1; i >= 1; i--) {
        if (String(rows[i][0]).trim() === target) { sheet.deleteRow(i + 1); deleted++; }
      }
      return sendResponse(deleted ? { result: "success", deleted: deleted } : { error: "NOT_FOUND" });
    }

    if (action === "log") {
      const pssLog = getPrivateSS();
      let oSheet = pssLog.getSheetByName(SHEET_ORDERS);
      if (!oSheet) oSheet = pssLog.insertSheet(SHEET_ORDERS);
      // ใส่หัวคอลัมน์อัตโนมัติถ้าแท็บ Orders ยังว่าง (กันออเดอร์แรกกลายเป็น header)
      if (oSheet.getLastRow() === 0) {
        oSheet.appendRow(["วันที่", "ชื่อ", "เบอร์โทร", "ที่อยู่", "mapUrl", "รายการ", "ยอดรวม", "สลิป", "ชำระเงิน", "สถานะ"]);
      }
      oSheet.appendRow([new Date(), data.name, data.phone, data.address, data.mapUrl, data.items, data.total, data.slipUrl, data.paymentMethod, "รอดำเนินการ"].map(cellSafe_));
      // แจ้งเตือนอีเมลเมื่อมีออเดอร์ใหม่ (ไม่ให้ error เรื่องอีเมลทำให้บันทึกออเดอร์ล้มเหลว)
      try {
        notifyNewOrder(data);          // แจ้งเตือนร้าน
      } catch (mailErr) {
        Logger.log("Email notify (shop) failed: " + mailErr.toString());
      }
      try {
        sendCustomerConfirmation(data); // ใบยืนยันส่งให้ลูกค้า (ถ้ามีอีเมล)
      } catch (custErr) {
        Logger.log("Email confirm (customer) failed: " + custErr.toString());
      }
      return sendResponse({ result: "success" });
    }

    // ===== GET ORDERS (เฉพาะหน้า admin — ไม่อยู่ใน PUBLIC_ACTIONS จึงต้องมี ADMIN_KEY) =====
    if (action === "getOrders") {
      const oSheet = getPrivateSS().getSheetByName(SHEET_ORDERS);
      // getDisplayValues = ค่าตามที่ตาเห็นในชีต (รูปแบบวันที่/ตัวเลขเหมือน CSV เดิมทุกประการ)
      const orders = oSheet ? oSheet.getDataRange().getDisplayValues() : [];
      return sendResponse(actor.role === "emp" ? staffOrders_(actor, orders) : orders);
    }

    // ===== UPDATE ORDER STATUS (รับยอด / จัดส่ง) =====
    if (action === "updateStatus") {
      lockOrders_();
      const oSheet = getPrivateSS().getSheetByName(SHEET_ORDERS);
      if (!oSheet) return sendResponse({ error: "Orders sheet missing" });

      const rows = oSheet.getDataRange().getValues();
      const headers = rows[0];

      // หา index ของ column ที่ต้องการ (รองรับทั้ง header ภาษาไทยและอังกฤษ)
      const findCol = (targets) => {
        const idx = headers.findIndex(h =>
          targets.some(t => h.toString().toLowerCase().includes(t.toLowerCase()))
        );
        return idx;
      };

      const nameIdx  = findCol(["ชื่อลูกค้า", "ชื่อ", "name"]);
      const slipIdx  = findCol(["ลิงก์สลิป", "slipUrl", "slip"]);
      const statusIdx = findCol(["สถานะ", "status"]);

      // ถ้าไม่พบ column สถานะ ให้ใช้ column ที่ 10 (index 9) ตามที่ log ใส่ไว้
      const sCol = statusIdx !== -1 ? statusIdx : 9;
      const nCol = nameIdx  !== -1 ? nameIdx  : 1;
      const slCol = slipIdx !== -1 ? slipIdx  : 7;

      // หลายออเดอร์อาจมีชื่อ+สลิปเหมือนกัน (เช่น COD) ถ้าหน้า admin ส่งวันที่มา ใช้แยกให้ตรงแถว
      const display = data.date ? oSheet.getDataRange().getDisplayValues() : null;
      const dCol = Math.max(0, findCol(["วันที่", "date", "timestamp"]));
      const wantDate = (data.date || "").toString().trim();
      const sameOrder = (i) => (rows[i][nCol] || "").toString().trim() === (data.name || "").trim()
        && (rows[i][slCol] || "").toString().trim() === (data.slipUrl || "").trim();
      let target = -1;
      for (let i = 1; i < rows.length; i++) {
        if (!sameOrder(i)) continue;
        if (target === -1) target = i;                       // เดิม: แถวแรกที่ตรง
        if (display && display[i][dCol].toString().trim() === wantDate) { target = i; break; }
      }

      if (target === -1) return sendResponse({ error: "Order not found" });

      const prevStatus = String(rows[target][sCol] || "");
      oSheet.getRange(target + 1, sCol + 1).setValue(data.status);
      if (data.tracking) {
        // ยังไม่มีคอลัมน์เลขพัสดุ → สร้างต่อท้ายหัวตาราง (เดิมเลขที่กรอกหายไปเฉยๆ)
        let trackIdx = findCol(["tracking", "เลขพัสดุ", "หมายเหตุ"]);
        if (trackIdx === -1) {
          trackIdx = headers.length;
          oSheet.getRange(1, trackIdx + 1).setValue("เลขพัสดุ");
        }
        oSheet.getRange(target + 1, trackIdx + 1).setValue(cellSafe_(String(data.tracking)));
      }
      const stock = syncOrderStockSafe_(oSheet, target + 1, prevStatus, data.status);
      SpreadsheetApp.flush();
      return sendResponse({ result: "success", stock: stock });
    }

    // ===== V33: แอดมินบันทึกออเดอร์เอง (ออเดอร์ที่ปิดการขายใน LINE / โทร / หน้าร้าน) =====
    // ไม่อยู่ใน PUBLIC_ACTIONS จึงต้องมี ADMIN_KEY · ไม่ส่งอีเมลแจ้งร้าน/ลูกค้า (แอดมินเป็นคนบันทึกเอง)
    if (action === "addOrder") {
      lockOrders_();
      const oSheet = ordersSheet_();
      const o = data.order || {};
      const cols = orderExtraCols_(oSheet);
      let when = o.date ? new Date(o.date) : new Date();
      if (isNaN(when.getTime())) when = new Date();
      const row = new Array(cols.width).fill("");
      row[0] = when;
      writeOrderFields_(row, o, cols, true);
      if (!row[9]) row[9] = "รอดำเนินการ";
      // V36: ผู้บันทึกมาจากรหัสที่ล็อกอิน ไม่ใช่ค่าที่หน้าเว็บส่งมา
      if (actor.role === "emp") row[cols.by] = cellSafe_(actor.name + " #" + actor.id);
      oSheet.appendRow(row);
      SpreadsheetApp.flush();
      const last = oSheet.getLastRow();
      const stock = syncOrderStockSafe_(oSheet, last, "", row[9]);
      return sendResponse({ result: "success", date: oSheet.getRange(last, 1).getDisplayValue(), stock: stock });
    }

    // ===== V33: แก้ออเดอร์ที่มีอยู่ (เปลี่ยนสินค้า/ยอด/ข้อมูลลูกค้า/แนบหลักฐาน) =====
    // ค้นแถวด้วยชื่อ + สลิป + วันที่ เดิม (แบบเดียวกับ updateStatus) · วันที่ของออเดอร์ไม่ถูกแก้
    if (action === "updateOrder") {
      lockOrders_();
      const oSheet = getPrivateSS().getSheetByName(SHEET_ORDERS);
      if (!oSheet) return sendResponse({ error: "Orders sheet missing" });
      const cols = orderExtraCols_(oSheet);
      const target = findOrderRow_(oSheet, data.name, data.slipUrl, data.date);
      if (target === -1) return sendResponse({ error: "Order not found" });
      const range = oSheet.getRange(target + 1, 1, 1, cols.width);
      const row = range.getValues()[0];
      const prevStatus = String(row[9] || "");
      writeOrderFields_(row, data.order || {}, cols, false);
      // เขียนทั้งแถวกลับ: ข้อความเดิมที่ขึ้นต้นด้วย = + - @ ต้องใส่ ' กลับ ไม่งั้นชีตตีเป็นสูตร
      range.setValues([row.map(cellSafe_)]);
      const stock = syncOrderStockSafe_(oSheet, target + 1, prevStatus, row[9]);
      SpreadsheetApp.flush();
      return sendResponse({ result: "success", stock: stock });
    }

    return sendResponse({ error: "UNKNOWN_ACTION: " + action });
  } catch (err) {
    return sendResponse({ error: "GAS doPost Error: " + err.toString() });
  }
}

// ============================================================
// V33: ตัวช่วยของออเดอร์ที่แอดมินบันทึก/แก้เอง
// คอลัมน์ A–J ตามที่ action "log" เขียน: วันที่, ชื่อ, เบอร์โทร, ที่อยู่, mapUrl, รายการ, ยอดรวม, สลิป, ชำระเงิน, สถานะ
// คอลัมน์เพิ่ม (สร้างต่อท้ายหัวตารางเมื่อยังไม่มี): ช่องทาง, ค่าส่ง, ส่วนลด, หลักฐาน (ลิงก์รูป บรรทัดละรูป), โน้ตแอดมิน, แก้ไขล่าสุด
// ⚠️ ชื่อคอลัมน์ใหม่ห้ามมีคำว่า "หมายเหตุ"/"เลขพัสดุ"/"สลิป"/"ยอด"/"วันที่" เพราะ updateStatus และหน้า admin ค้นคอลัมน์ด้วยคำบางส่วน
// ============================================================
const ORDER_BASE_HEADERS = ["วันที่", "ชื่อ", "เบอร์โทร", "ที่อยู่", "mapUrl", "รายการ", "ยอดรวม", "สลิป", "ชำระเงิน", "สถานะ"];
const ORDER_EXTRA_HEADERS = { channel: "ช่องทาง", shipping: "ค่าส่ง", discount: "ส่วนลด", proofs: "หลักฐาน", note: "โน้ตแอดมิน", edited: "แก้ไขล่าสุด", stockCut: "ตัดคลังแล้ว", by: "ผู้บันทึก" };

function ordersSheet_() {
  const pss = getPrivateSS();
  let sheet = pss.getSheetByName(SHEET_ORDERS);
  if (!sheet) sheet = pss.insertSheet(SHEET_ORDERS);
  if (sheet.getLastRow() === 0) sheet.appendRow(ORDER_BASE_HEADERS);
  return sheet;
}

// หา (หรือสร้าง) คอลัมน์เพิ่มของ V33 · คืน { channel: idx, ..., width: จำนวนคอลัมน์ทั้งหมด }
function orderExtraCols_(sheet) {
  const lastCol = Math.max(sheet.getLastColumn(), ORDER_BASE_HEADERS.length);
  const headers = sheet.getRange(1, 1, 1, lastCol).getValues()[0].map(function (h) { return String(h).trim(); });
  const cols = {};
  Object.keys(ORDER_EXTRA_HEADERS).forEach(function (k) {
    let idx = headers.indexOf(ORDER_EXTRA_HEADERS[k]);
    if (idx === -1) {
      idx = headers.length;
      headers.push(ORDER_EXTRA_HEADERS[k]);
      sheet.getRange(1, idx + 1).setValue(ORDER_EXTRA_HEADERS[k]);
    }
    cols[k] = idx;
  });
  cols.width = headers.length;
  return cols;
}

// ใส่ค่าจาก o ลงแถว (array) · isNew=false = แก้เฉพาะช่องที่ส่งมา (undefined = ไม่แตะ)
function writeOrderFields_(row, o, cols, isNew) {
  const text = function (v, max) { return cellSafe_(String(v == null ? "" : v).trim().slice(0, max || 500)); };
  const num = function (v) { const n = Number(v); return isFinite(n) ? n : 0; };
  const set = function (idx, v) { if (v !== undefined || isNew) row[idx] = v === undefined ? "" : v; };
  const has = function (k) { return o[k] !== undefined && o[k] !== null; };
  set(1, has("name") ? text(o.name, 120) : undefined);
  // เบอร์โทรเก็บเป็นข้อความ (ใส่ ' นำหน้า) ไม่งั้นชีตตัดเลข 0 ข้างหน้าทิ้ง
  set(2, has("phone") ? (String(o.phone).trim() ? "'" + String(o.phone).trim().slice(0, 40) : "") : undefined);
  set(3, has("address") ? text(o.address, 500) : undefined);
  set(4, has("mapUrl") ? text(o.mapUrl, 500) : undefined);
  set(5, has("items") ? text(o.items, 2000) : undefined);
  set(6, has("total") ? num(o.total) : undefined);
  set(7, has("slipUrl") ? text(o.slipUrl, 500) : undefined);
  set(8, has("paymentMethod") ? text(o.paymentMethod, 60) : undefined);
  set(9, has("status") ? text(o.status, 60) : undefined);
  set(cols.channel, has("channel") ? text(o.channel, 60) : undefined);
  set(cols.shipping, has("shipping") ? num(o.shipping) : undefined);
  set(cols.discount, has("discount") ? num(o.discount) : undefined);
  if (has("proofs")) {
    const list = (Array.isArray(o.proofs) ? o.proofs : String(o.proofs).split(/\s+/))
      .map(function (u) { return String(u).trim(); })
      .filter(function (u) { return /^https:\/\/[^\s]+$/i.test(u); })
      .slice(0, 10);
    row[cols.proofs] = list.join("\n");
  } else if (isNew) row[cols.proofs] = "";
  set(cols.note, has("note") ? text(o.note, 1000) : undefined);
  row[cols.edited] = isNew ? "" : new Date();
}

// หาแถวออเดอร์ (index ใน getValues, 0 = หัวตาราง) ด้วยชื่อ + สลิป + วันที่ที่แสดง แบบเดียวกับ updateStatus · ไม่เจอ = -1
function findOrderRow_(sheet, name, slip, date) {
  const rows = sheet.getDataRange().getValues();
  const display = sheet.getDataRange().getDisplayValues();
  const wantName = String(name || "").trim(), wantSlip = String(slip || "").trim(), wantDate = String(date || "").trim();
  let target = -1;
  for (let i = 1; i < rows.length; i++) {
    if (String(rows[i][1] || "").trim() !== wantName || String(rows[i][7] || "").trim() !== wantSlip) continue;
    if (target === -1) target = i;
    if (wantDate && String(display[i][0]).trim() === wantDate) { target = i; break; }
  }
  return target;
}

// ============================================================
// V35: ต้นทุนสินค้า (เห็นเฉพาะแอดมิน)
// เก็บใน Script Properties แบบเดียวกับผู้จำหน่าย: key = "cost:<ชื่อตัวพิมพ์เล็ก>" ค่า = JSON { "<ขนาดตัวพิมพ์ใหญ่>": บาท }
// ⚠️ ห้ามย้ายไปชีต Products หรือส่งออกทาง getProducts: ชีตนั้นและคำสั่งนั้นเปิดสาธารณะ
// ============================================================
const COST_PREFIX = "cost:";
function costKey_(name) { return COST_PREFIX + String(name || "").trim().toLowerCase(); }
function sizeKey_(size) { return String(size || "").trim().toUpperCase() || "STANDARD"; }

function getAdminExtras_() {
  const all = PropertiesService.getScriptProperties().getProperties();
  const costs = {};
  Object.keys(all).forEach(function (k) {
    if (k.indexOf(COST_PREFIX) !== 0) return;
    try { costs[k.slice(COST_PREFIX.length)] = JSON.parse(all[k]); } catch (e) {}
  });
  return {
    result: "success",
    costs: costs,
    autoStock: all.AUTO_STOCK !== "off",
    line: !!(all.LINE_CHANNEL_ACCESS_TOKEN && all.LINE_HOOK_KEY && all.PRIVATE_SHEET_ID)
  };
}

// items: [{ name, costs: { ขนาด: บาท }, replace }] · ค่าว่าง/0 = ลบต้นทุนของขนาดนั้น · replace = แทนที่ทุกขนาดของสินค้านี้
function setCosts_(items) {
  if (!Array.isArray(items) || !items.length) return { error: "NO_ITEMS" };
  const props = PropertiesService.getScriptProperties();
  const all = props.getProperties();
  const write = {};
  items.forEach(function (it) {
    const key = costKey_(it && it.name);
    if (key === COST_PREFIX) return;
    let map = {};
    if (!it.replace) { try { map = JSON.parse(write[key] || all[key] || "{}"); } catch (e) {} }
    Object.keys(it.costs || {}).forEach(function (size) {
      const v = Number(it.costs[size]);
      if (isFinite(v) && v > 0) map[sizeKey_(size)] = Math.round(v * 100) / 100;
      else delete map[sizeKey_(size)];
    });
    write[key] = JSON.stringify(map);
  });
  Object.keys(write).forEach(function (k) { if (write[k] === "{}") { props.deleteProperty(k); delete write[k]; } });
  if (Object.keys(write).length) props.setProperties(write);
  return { result: "success" };
}

// ============================================================
// V35: ตัดสต๊อกอัตโนมัติเมื่อขายได้ (ชำระเงินแล้ว / อยู่ระหว่างจัดส่ง / จัดส่งสำเร็จ) และคืนเมื่อยกเลิกหรือแก้รายการ
// คอลัมน์ "ตัดคลังแล้ว" จำว่าออเดอร์นี้ตัดอะไรไปเท่าไร (JSON [[ชื่อ, ขนาด, จำนวนขาย, จำนวนที่ตัดสต๊อกจริง]]) จึงไม่ตัดซ้ำและคืนได้ตรง
// ออเดอร์ที่ขายไปแล้วก่อน V35 (ไม่มีข้อมูลในคอลัมน์นี้) ไม่ถูกตัดย้อนหลัง
// ============================================================
const SOLD_STATUSES = ["ชำระเงินแล้ว", "อยู่ระหว่างจัดส่ง", "จัดส่งสำเร็จ"];

// กันสองคำสั่งเขียนออเดอร์/สต๊อกพร้อมกัน · Apps Script ปล่อยล็อกเองเมื่อจบคำสั่ง
function lockOrders_() { LockService.getScriptLock().waitLock(20000); }

function parseItemsText_(text) {
  const out = [], re = /\s*(.+?)\s*\[([^\]]*)\]\s*x(\d+)\s*(?:,|$)/g;
  let m;
  while ((m = re.exec(String(text || ""))) !== null) out.push({ name: m[1].trim(), size: m[2].trim(), qty: parseInt(m[3], 10) });
  return out;
}

function syncOrderStockSafe_(oSheet, rowNumber, prevStatus, newStatus) {
  // สต๊อกพลาดต้องไม่ทำให้ออเดอร์ที่บันทึกไปแล้วตอบว่าล้มเหลว (แอดมินจะบันทึกซ้ำ)
  try { return syncOrderStock_(oSheet, rowNumber, prevStatus, newStatus); }
  catch (err) { return { error: String(err).slice(0, 200) }; }
}

function syncOrderStock_(oSheet, rowNumber, prevStatus, newStatus) {
  const sold = SOLD_STATUSES.indexOf(String(newStatus).trim()) !== -1;
  const wasSold = SOLD_STATUSES.indexOf(String(prevStatus).trim()) !== -1;
  const autoOn = PropertiesService.getScriptProperties().getProperty("AUTO_STOCK") !== "off";
  const cols = orderExtraCols_(oSheet);
  const order = oSheet.getRange(rowNumber, 1, 1, cols.width).getValues()[0];
  let before = [];
  try { before = JSON.parse(order[cols.stockCut] || "[]"); } catch (e) {}
  if (!before.length && (!sold || wasSold || !autoOn)) return { cut: [], missing: [] };

  const sheet = getSS().getSheetByName(SHEET_PRODUCTS);
  const last = sheet ? sheet.getLastRow() : 0;
  if (last < 2) return { cut: [], missing: [] };
  const rows = sheet.getRange(2, 1, last - 1, 9).getValues();
  // ชื่อในออเดอร์ถูกตัด , [ ] ออก (ใช้เป็นตัวคั่น) จึงต้องตัดชื่อในชีตแบบเดียวกันก่อนเทียบ
  const key = function (n, sz) { return String(n).replace(/[,\[\]]/g, " ").replace(/\s+/g, " ").trim().toLowerCase() + "|" + sizeKey_(sz); };
  const index = {};
  rows.forEach(function (r, i) { const k = key(r[0], r[1]); if (index[k] === undefined) index[k] = i; });
  const touched = {};
  const change = function (i, soldDelta, stockDelta) {
    const hadStock = String(rows[i][7]).trim() !== "";
    rows[i][8] = Math.max(0, (parseInt(rows[i][8], 10) || 0) + soldDelta);
    if (hadStock && stockDelta) {
      const was = parseInt(rows[i][7], 10) || 0, now = Math.max(0, was + stockDelta);
      rows[i][7] = now;
      if (now <= 0) rows[i][6] = "หมด"; else if (was <= 0) rows[i][6] = "มีของ";
    }
    touched[i] = true;
  };

  before.forEach(function (b) { const i = index[key(b[0], b[1])]; if (i !== undefined) change(i, -b[2], b[3]); });
  const after = [], cut = [], missing = [];
  if (sold) {
    parseItemsText_(order[5]).forEach(function (it) {
      const i = index[key(it.name, it.size)];
      if (i === undefined) { missing.push((it.name + " " + it.size).trim()); return; }
      const tracked = String(rows[i][7]).trim() !== "";
      const take = tracked ? Math.min(Math.max(0, parseInt(rows[i][7], 10) || 0), it.qty) : 0;
      change(i, it.qty, -take);
      after.push([it.name, it.size, it.qty, take]);
      cut.push({ name: it.name, size: it.size, qty: it.qty, left: tracked ? rows[i][7] : null });
    });
  }
  Object.keys(touched).forEach(function (i) {
    sheet.getRange(Number(i) + 2, 7, 1, 3).setValues([[rows[i][6], rows[i][7], rows[i][8]]]);
  });
  oSheet.getRange(rowNumber, cols.stockCut + 1).setValue(after.length ? JSON.stringify(after) : "");
  return { cut: cut, missing: missing };
}

// ============================================================
// V35: กล่องแชต LINE — ข้อความ รูปสลิป และโลเคชันที่ลูกค้าส่งเข้า LINE OA มารอในหลังบ้าน กดครั้งเดียวเป็นออเดอร์
// ตั้งค่า (ขั้นตอนใน SETUP_BACKEND.md หัวข้อ V35): Script Properties → LINE_CHANNEL_ACCESS_TOKEN แล้ว Run ฟังก์ชัน setupLine
// - แชตเป็นข้อมูลลูกค้า เก็บได้เฉพาะในไฟล์ส่วนตัว (ต้องตั้ง PRIVATE_SHEET_ID) ไม่ตั้ง = ไม่เก็บอะไรเลย
// - เก็บไม่เกิน LINE_KEEP_DAYS วัน และลบทันทีเมื่อแอดมินบันทึกเป็นออเดอร์หรือกดซ่อน
// - ไม่ตอบลูกค้าและไม่ส่งข้อความใดๆ ออกไป · รูปอยู่ที่ LINE จนกว่าแอดมินจะเปิดดู
// ============================================================
const SHEET_LINE = "LineInbox";
const LINE_KEEP_DAYS = 14;
const LINE_MAX_ROWS = 3000;
// URL เว็บแอปของร้าน (ไม่ใช่ความลับ: อยู่ในไฟล์ JS ของหน้าเว็บอยู่แล้ว) ใช้ตั้ง webhook ใน setupLine
const WEBAPP_URL = "https://script.google.com/macros/s/AKfycbzeIzx7TfWU3gE7gmDirv0J_EJWFLOz8oi7b_pywprfBDSrb0y2ptTzOfAsp0F2qswOdg/exec";

function lineSheet_(create) {
  const id = PropertiesService.getScriptProperties().getProperty("PRIVATE_SHEET_ID");
  if (!id) return null; // ห้ามใช้ getPrivateSS(): ถ้าไม่ได้ตั้งค่าไว้ มันจะคืนไฟล์สาธารณะ
  const pss = SpreadsheetApp.openById(id);
  let sheet = pss.getSheetByName(SHEET_LINE);
  if (!sheet && create) {
    sheet = pss.insertSheet(SHEET_LINE);
    sheet.appendRow(["ts", "userId", "type", "messageId", "text"]);
  }
  return sheet;
}

function handleLineWebhook_(e) {
  const key = PropertiesService.getScriptProperties().getProperty("LINE_HOOK_KEY");
  if (!key || e.parameter.line !== key) return denyResponse_();
  const body = JSON.parse((e.postData && e.postData.contents) || "{}");
  const rows = [];
  (body.events || []).forEach(function (ev) {
    const src = ev.source || {}, msg = ev.message || {};
    if (ev.type !== "message" || src.type !== "user" || !src.userId) return;
    let text = "";
    if (msg.type === "text") text = String(msg.text || "").slice(0, 3000);
    else if (msg.type === "location") {
      text = "ที่อยู่: " + [msg.title, msg.address].filter(String).join(" ").slice(0, 400) +
        "\nhttps://www.google.com/maps?q=" + Number(msg.latitude) + "," + Number(msg.longitude);
    } else if (msg.type !== "image") return;
    // ใส่ ' นำหน้า: เก็บเป็นข้อความเสมอ (เลข messageId ยาวเกินตัวเลขของชีต และข้อความลูกค้าต้องไม่กลายเป็นสูตร)
    rows.push([Number(ev.timestamp) || Date.now(), "'" + src.userId, msg.type, "'" + msg.id, "'" + text]);
  });
  if (rows.length) {
    lockOrders_();
    const sheet = lineSheet_(true);
    if (sheet) {
      const last = sheet.getLastRow();
      // LINE ส่งซ้ำได้ถ้าคิดว่าเราไม่ตอบ: ข้ามข้อความที่มีอยู่แล้ว
      const from = Math.max(2, last - 199);
      const seen = last < 2 ? [] : sheet.getRange(from, 4, last - from + 1, 1).getValues().map(function (r) { return String(r[0]); });
      const fresh = rows.filter(function (r) { return seen.indexOf(r[3].slice(1)) === -1; });
      fresh.forEach(function (r) { sheet.appendRow(r); });
    }
  }
  return sendResponse({ result: "success" });
}

function rewriteLineRows_(sheet, keep) {
  const last = sheet.getLastRow();
  if (last > 1) sheet.getRange(2, 1, last - 1, 5).clearContent();
  if (keep.length) sheet.getRange(2, 1, keep.length, 5).setValues(keep.map(function (r) {
    return [r[0], "'" + r[1], r[2], "'" + r[3], "'" + r[4]];
  }));
}

function getLineInbox_() {
  const props = PropertiesService.getScriptProperties();
  const token = props.getProperty("LINE_CHANNEL_ACCESS_TOKEN");
  if (!token || !props.getProperty("LINE_HOOK_KEY") || !props.getProperty("PRIVATE_SHEET_ID")) return { result: "success", ready: false, chats: [] };
  lockOrders_();
  const sheet = lineSheet_(false);
  if (!sheet || sheet.getLastRow() < 2) return { result: "success", ready: true, chats: [] };
  const all = sheet.getRange(2, 1, sheet.getLastRow() - 1, 5).getValues();
  const oldest = Date.now() - LINE_KEEP_DAYS * 86400000;
  const rows = all.filter(function (r) { return Number(r[0]) > oldest; }).slice(-LINE_MAX_ROWS);
  if (rows.length !== all.length) rewriteLineRows_(sheet, rows);
  SpreadsheetApp.flush();
  LockService.getScriptLock().releaseLock(); // ปล่อยก่อนไปถามชื่อจาก LINE ข้อความใหม่จะได้ไม่ต้องรอ

  const byUser = {};
  rows.forEach(function (r) {
    (byUser[r[1]] = byUser[r[1]] || []).push({ ts: Number(r[0]), type: String(r[2]), id: String(r[3]), text: String(r[4]) });
  });
  const chats = Object.keys(byUser).map(function (id) {
    const list = byUser[id].sort(function (a, b) { return a.ts - b.ts; }).slice(-60);
    return { userId: id, last: list[list.length - 1].ts, messages: list };
  }).sort(function (a, b) { return b.last - a.last; }).slice(0, 40);
  const cache = CacheService.getScriptCache();
  chats.forEach(function (c) {
    const k = "lineName:" + c.userId;
    let name = cache.get(k);
    if (name === null) {
      name = "";
      try {
        const res = UrlFetchApp.fetch("https://api.line.me/v2/bot/profile/" + encodeURIComponent(c.userId), { headers: { Authorization: "Bearer " + token }, muteHttpExceptions: true });
        if (res.getResponseCode() === 200) name = JSON.parse(res.getContentText()).displayName || "";
      } catch (err) {}
      cache.put(k, name, name ? 21600 : 600);
    }
    c.name = name;
  });
  return { result: "success", ready: true, chats: chats };
}

function getLineImage_(messageId, preview) {
  const id = String(messageId || "");
  if (!/^\d+$/.test(id)) return { error: "BAD_ID" };
  const token = PropertiesService.getScriptProperties().getProperty("LINE_CHANNEL_ACCESS_TOKEN");
  if (!token) return { error: "LINE_NOT_READY" };
  const res = UrlFetchApp.fetch("https://api-data.line.me/v2/bot/message/" + id + "/content" + (preview ? "/preview" : ""), { headers: { Authorization: "Bearer " + token }, muteHttpExceptions: true });
  if (res.getResponseCode() !== 200) return { error: "LINE_IMAGE_" + res.getResponseCode() };
  const blob = res.getBlob();
  const mime = String(blob.getContentType() || "");
  if (mime.indexOf("image/") !== 0) return { error: "NOT_IMAGE" };
  return { result: "success", mime: mime, data: Utilities.base64Encode(blob.getBytes()) };
}

// ลบแชตของลูกค้าคนนี้ถึงเวลา upTo (ข้อความที่เข้ามาหลังจากนั้นยังอยู่)
function clearLineChat_(userId, upTo) {
  lockOrders_();
  const sheet = lineSheet_(false);
  if (!sheet || sheet.getLastRow() < 2) return { result: "success" };
  const all = sheet.getRange(2, 1, sheet.getLastRow() - 1, 5).getValues();
  rewriteLineRows_(sheet, all.filter(function (r) { return String(r[1]) !== String(userId) || Number(r[0]) > Number(upTo); }));
  return { result: "success" };
}

/**
 * ▶️ ตั้งค่ากล่องแชต LINE (V35) — เลือกฟังก์ชันนี้ใน editor แล้วกด Run หนึ่งครั้งก่อน Deploy
 * - ครั้งแรกจะขออนุญาต "เชื่อมต่อบริการภายนอก" (ใช้คุยกับ LINE) ให้กดอนุญาตจนจบ · ยังไม่ใช้ LINE ก็ต้องอนุญาต
 * - มี LINE_CHANNEL_ACCESS_TOKEN แล้ว: สร้างรหัสลับและตั้ง Webhook URL ให้เอง · ถ้ามี webhook ของระบบอื่นอยู่จะไม่ทับ
 */
function setupLine() {
  const props = PropertiesService.getScriptProperties();
  UrlFetchApp.fetch("https://api.line.me/", { muteHttpExceptions: true }); // บังคับให้ขอสิทธิ์
  const token = props.getProperty("LINE_CHANNEL_ACCESS_TOKEN");
  if (!token) { Logger.log("อนุญาตสิทธิ์แล้ว · ยังไม่ได้ใส่ LINE_CHANNEL_ACCESS_TOKEN ใน Script Properties"); return; }
  if (!props.getProperty("PRIVATE_SHEET_ID")) { Logger.log("ต้องตั้ง PRIVATE_SHEET_ID ก่อน (แชตลูกค้าห้ามอยู่ในไฟล์สาธารณะ)"); return; }
  const url = "https://api.line.me/v2/bot/channel/webhook/endpoint";
  const headers = { Authorization: "Bearer " + token };
  const cur = UrlFetchApp.fetch(url, { headers: headers, muteHttpExceptions: true });
  if (cur.getResponseCode() === 401) { Logger.log("token ไม่ถูกต้อง ออกใหม่ใน LINE Developers"); return; }
  const now = cur.getResponseCode() === 200 ? String(JSON.parse(cur.getContentText()).endpoint || "") : "";
  if (now && now.indexOf(WEBAPP_URL) !== 0) { Logger.log("LINE OA นี้มี webhook ของระบบอื่นอยู่แล้ว จึงไม่ทับให้: " + now); return; }
  if (!props.getProperty("LINE_HOOK_KEY")) props.setProperty("LINE_HOOK_KEY", (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, ""));
  const res = UrlFetchApp.fetch(url, {
    method: "put", contentType: "application/json", headers: headers, muteHttpExceptions: true,
    payload: JSON.stringify({ endpoint: WEBAPP_URL + "?line=" + props.getProperty("LINE_HOOK_KEY") })
  });
  Logger.log(res.getResponseCode() === 200
    ? "ตั้ง webhook สำเร็จ · เหลือเปิดสวิตช์ Use webhook ใน LINE Developers"
    : "ตั้ง webhook ไม่สำเร็จ: " + res.getContentText());
}

// ============================================================
// V32: INSIGHT — สถิติผู้เข้าชมหน้าร้านจาก Google Analytics (GA4)
// ต้องทำ 2 อย่างก่อนใช้ได้ (ขั้นตอนใน SETUP_BACKEND.md หัวข้อ V32):
//   1) บัญชี Google ที่รัน Apps Script นี้ต้องเป็น "ผู้มีสิทธิ์อ่าน" (Viewer) ใน GA4 property ของเว็บ
//   2) เปิด advanced service "Google Analytics Data API" ใน Apps Script (เมนู Services → Add a service)
// ยังไม่ทำ = คำสั่ง getInsights ตอบ error ที่บอกสาเหตุ คำสั่งอื่นทั้งหมดทำงานตามเดิม
// ============================================================
// เลข property ของ GA4 (ไม่ใช่ความลับ ใช้ดึงข้อมูลไม่ได้ถ้าไม่มีสิทธิ์ในบัญชี) · เปลี่ยนได้ที่ Script Properties → GA4_PROPERTY_ID
const GA4_PROPERTY_ID = "542623522";
const INSIGHT_CACHE_SECONDS = 600;        // จำผลไว้ 10 นาที กันชนโควตาของ GA4
const INSIGHT_TIMEZONE = "Asia/Bangkok";  // ใช้เรียงวันในกราฟให้ตรงกับเวลาร้าน
// ช่วงเวลาที่หน้า admin เลือกได้ · cur = ช่วงที่ดู, prev = ช่วงก่อนหน้าที่ยาวเท่ากัน (ไว้เทียบ), chart = ช่วงของกราฟรายวัน
const INSIGHT_RANGES = {
  "today": { cur: ["today", "today"],    prev: ["yesterday", "yesterday"],  chart: ["6daysAgo", "today"],  chartDays: 7 },
  "7d":    { cur: ["6daysAgo", "today"],  prev: ["13daysAgo", "7daysAgo"],   chart: ["6daysAgo", "today"],  chartDays: 7 },
  "28d":   { cur: ["27daysAgo", "today"], prev: ["55daysAgo", "28daysAgo"],  chart: ["27daysAgo", "today"], chartDays: 28 }
};
// นับเฉพาะ event ของเส้นทางซื้อและปุ่มติดต่อ — event ทดสอบเก่า (probe_*) และ event อื่นจึงไม่ถูกนับ
const INSIGHT_EVENTS = ["view_item", "add_to_cart", "begin_checkout", "purchase", "contact_line", "contact_whatsapp"];

function insightNum_(v) {
  const n = Number(v);
  return isFinite(n) ? n : 0;
}

/** แปลง error ของ GA4/Apps Script เป็นรหัสที่หน้า admin ใช้เลือกข้อความแนะนำ */
function insightErrorCode_(msg) {
  if (/Required permissions|permission to call|Authorization is required|authentication scopes|SCOPE_INSUFFICIENT/i.test(msg)) return "INSIGHTS_NEEDS_AUTH";
  if (/has not been used in project|SERVICE_DISABLED|accessNotConfigured|it is disabled/i.test(msg)) return "INSIGHTS_SERVICE_OFF";
  if (/PERMISSION_DENIED|does not have access|sufficient permissions|\b403\b/i.test(msg)) return "INSIGHTS_NO_ACCESS";
  if (/RESOURCE_EXHAUSTED|quota|\b429\b/i.test(msg)) return "INSIGHTS_QUOTA";
  return "INSIGHTS_FAILED";
}

function getInsights_(range, fresh) {
  const key = INSIGHT_RANGES[range] ? range : "7d";
  const cfg = INSIGHT_RANGES[key];
  // ยังไม่เปิด advanced service = ไม่มีตัวแปร AnalyticsData เลย (typeof ไม่โยน error)
  if (typeof AnalyticsData === "undefined") return { error: "INSIGHTS_SERVICE_OFF" };

  let propertyId = GA4_PROPERTY_ID;
  try {
    propertyId = PropertiesService.getScriptProperties().getProperty("GA4_PROPERTY_ID") || GA4_PROPERTY_ID;
  } catch (e) {}
  propertyId = String(propertyId).replace(/\D/g, "");
  const property = "properties/" + propertyId;

  const cacheKey = "insights:v32:" + propertyId + ":" + key;
  let cache = null;
  try { cache = CacheService.getScriptCache(); } catch (e) {}
  if (cache && !fresh) {
    try {
      const hit = cache.get(cacheKey);
      if (hit) { const cached = JSON.parse(hit); cached.cached = true; return cached; }
    } catch (e) {}
  }

  try {
    const dr = p => [{ startDate: p[0], endDate: p[1] }];
    const totalMetrics = [{ name: "activeUsers" }, { name: "sessions" }, { name: "screenPageViews" }];
    // batchRunReports รับได้สูงสุด 5 รายงานต่อครั้ง · แต่ละรายงานใช้ช่วงวันเดียว
    const batch = AnalyticsData.Properties.batchRunReports({
      requests: [
        { dateRanges: dr(cfg.cur), metrics: totalMetrics },
        { dateRanges: dr(cfg.prev), metrics: totalMetrics },
        { dateRanges: dr(cfg.chart), dimensions: [{ name: "date" }], metrics: totalMetrics },
        {
          dateRanges: dr(cfg.cur),
          dimensions: [{ name: "eventName" }],
          metrics: [{ name: "eventCount" }, { name: "activeUsers" }],
          dimensionFilter: { filter: { fieldName: "eventName", inListFilter: { values: INSIGHT_EVENTS } } }
        },
        { dateRanges: dr(cfg.cur), dimensions: [{ name: "sessionDefaultChannelGroup" }], metrics: [{ name: "sessions" }, { name: "activeUsers" }] }
      ]
    }, property);
    const reports = (batch && batch.reports) || [];
    const rowsOf = i => (reports[i] && reports[i].rows) || [];
    const dim = (row, i) => String((row.dimensionValues && row.dimensionValues[i] && row.dimensionValues[i].value) || "");
    const met = (row, i) => insightNum_(row.metricValues && row.metricValues[i] && row.metricValues[i].value);
    const totalsOf = i => {
      const r = rowsOf(i)[0];
      return r ? { users: met(r, 0), sessions: met(r, 1), views: met(r, 2) } : { users: 0, sessions: 0, views: 0 };
    };

    // กราฟรายวัน: GA4 ไม่ส่งแถวของวันที่ไม่มีคนเข้า จึงเติม 0 ให้ครบทุกวัน
    const byDate = {};
    rowsOf(2).forEach(r => { byDate[dim(r, 0)] = { users: met(r, 0), sessions: met(r, 1), views: met(r, 2) }; });
    const daily = [];
    const now = new Date();
    for (let i = cfg.chartDays - 1; i >= 0; i--) {
      const d = Utilities.formatDate(new Date(now.getTime() - i * 86400000), INSIGHT_TIMEZONE, "yyyyMMdd");
      const v = byDate[d] || { users: 0, sessions: 0, views: 0 };
      daily.push({ date: d, users: v.users, sessions: v.sessions, views: v.views });
    }

    const events = {};
    INSIGHT_EVENTS.forEach(n => { events[n] = { count: 0, users: 0 }; });
    rowsOf(3).forEach(r => {
      const n = dim(r, 0);
      if (events[n]) events[n] = { count: met(r, 0), users: met(r, 1) };
    });

    const channels = rowsOf(4)
      .map(r => ({ channel: dim(r, 0), sessions: met(r, 0), users: met(r, 1) }))
      .filter(c => c.sessions > 0 || c.users > 0)
      .sort((a, b) => b.sessions - a.sessions)
      .slice(0, 10);

    const out = {
      result: "success",
      range: key,
      generatedAt: new Date().toISOString(),
      cached: false,
      totals: totalsOf(0),
      previous: totalsOf(1),
      daily: daily,
      events: events,
      channels: channels,
      items: null
    };

    // สินค้าที่ถูกดู/ใส่ตะกร้ามากสุด — แยกเรียกต่างหาก ถ้าส่วนนี้พลาด ตัวเลขส่วนอื่นยังแสดงได้
    try {
      const rep = AnalyticsData.Properties.runReport({
        dateRanges: dr(cfg.cur),
        dimensions: [{ name: "itemName" }],
        metrics: [{ name: "itemsViewed" }, { name: "itemsAddedToCart" }]
      }, property);
      const list = ((rep && rep.rows) || [])
        .map(r => ({ name: dim(r, 0), viewed: met(r, 0), carted: met(r, 1) }))
        .filter(x => x.name && x.name !== "(not set)");
      const top = field => list.filter(x => x[field] > 0)
        .sort((a, b) => b[field] - a[field])
        .slice(0, 10)
        .map(x => ({ name: x.name, count: x[field] }));
      out.items = { viewed: top("viewed"), carted: top("carted") };
    } catch (itemErr) {
      out.itemsError = String((itemErr && itemErr.message) || itemErr).slice(0, 300);
    }

    if (cache) {
      try { cache.put(cacheKey, JSON.stringify(out), INSIGHT_CACHE_SECONDS); } catch (e) {}
    }
    return out;
  } catch (err) {
    const msg = String((err && err.message) || err);
    return { error: insightErrorCode_(msg), detail: msg.slice(0, 300) };
  }
}

/**
 * ▶️ ทดสอบ/ขออนุญาตอ่านสถิติ GA4 (V32)
 * เลือกฟังก์ชันนี้ใน editor แล้วกด Run หนึ่งครั้งหลังเปิด service "Google Analytics Data API"
 * - ครั้งแรกจะมีหน้าต่างขออนุญาต ให้กดอนุญาตจนจบ
 * - สำเร็จ = ใน Execution log มีบรรทัด "ผู้เข้าชม 7 วัน: ..." · ไม่สำเร็จ = มีรหัส error บอกสาเหตุ
 */
function testInsights() {
  const r = getInsights_("7d", true);
  if (r.error) { Logger.log("ยังดึงสถิติไม่ได้: " + r.error + (r.detail ? " — " + r.detail : "")); return; }
  Logger.log("ผู้เข้าชม 7 วัน: " + r.totals.users + " คน · เข้าชม " + r.totals.sessions + " ครั้ง · ดูหน้า " + r.totals.views + " หน้า");
  if (r.itemsError) Logger.log("ส่วนสินค้ายังดึงไม่ได้: " + r.itemsError);
}

// ============================================================
// V34: POPULAR — ชื่อสินค้าที่ถูกดู / ใส่ตะกร้ามากสุดช่วง 7 วัน สำหรับจัดลำดับการ์ดบนหน้าร้าน
// เป็นคำสั่งสาธารณะ (หน้าร้าน build ตอนกลางคืนโดยไม่มี ADMIN_KEY) จึงส่งออกแค่ "ชื่อสินค้าเรียงตามอันดับ"
// ไม่ส่งตัวเลขยอดดู ยอดคนเข้า หรือสถิติอื่นของร้าน · ใช้สิทธิ์ GA4 ชุดเดียวกับ V32 ไม่ต้องขออนุญาตเพิ่ม
// ============================================================
const POPULAR_CACHE_SECONDS = 21600;  // จำผลไว้ 6 ชั่วโมง (สูงสุดของ CacheService) คนนอกเรียกถี่แค่ไหนก็ไม่กินโควตา GA4
const POPULAR_ERROR_SECONDS = 600;    // ดึงไม่ได้ก็จำไว้ 10 นาที ไม่ยิง GA4 ซ้ำทุกครั้งที่ถูกเรียก

function getPopular_() {
  const cacheKey = "popular:v34";
  let cache = null;
  try { cache = CacheService.getScriptCache(); } catch (e) {}
  if (cache) {
    try {
      const hit = cache.get(cacheKey);
      if (hit) return JSON.parse(hit);
    } catch (e) {}
  }
  const r = getInsights_("7d", false);
  let out;
  if (r.error || !r.items) {
    // ไม่ส่งรายละเอียด error ออกไป (คำสั่งนี้ใครก็เรียกได้) · ดูสาเหตุจริงได้ในแท็บ Insight ของหลังบ้าน
    out = { error: r.error || "INSIGHTS_FAILED" };
  } else {
    const names = list => (list || []).map(x => String(x.name || "").slice(0, 100)).filter(n => n);
    out = { result: "success", range: "7d", updated: r.generatedAt, viewed: names(r.items.viewed), carted: names(r.items.carted) };
  }
  if (cache) {
    try { cache.put(cacheKey, JSON.stringify(out), out.error ? POPULAR_ERROR_SECONDS : POPULAR_CACHE_SECONDS); } catch (e) {}
  }
  return out;
}

// ค่าที่มาจากหน้าร้านสาธารณะ (ชื่อ/ที่อยู่/อีเมล) ถ้าขึ้นต้นด้วย = + - @ ชีตจะตีเป็นสูตร
// ใส่ ' นำหน้าให้เป็นข้อความเสมอ (ชีตซ่อน ' ไว้ ค่าที่อ่านกลับยังเหมือนเดิม)
function cellSafe_(v) {
  return (typeof v === "string" && /^[=+\-@]/.test(v)) ? "'" + v : v;
}

// ข้อความที่ใส่ลงอีเมล HTML ต้อง escape ไม่งั้นใครก็ฝังลิงก์/HTML ส่งออกจากอีเมลร้านได้
function h_(v) {
  return String(v == null ? "" : v)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

function sendResponse(data) {
  return ContentService.createTextOutput(JSON.stringify(data)).setMimeType(ContentService.MimeType.JSON);
}

/**
 * ▶️ ฟังก์ชันทดสอบ/ขออนุญาตส่งอีเมล
 * เลือกฟังก์ชันนี้ใน editor แล้วกด Run หนึ่งครั้ง
 * - ครั้งแรกจะมีหน้าต่างขออนุญาต (Authorization required) ให้กดอนุญาตจนจบ
 * - ถ้าสำเร็จจะมีอีเมลทดสอบส่งไปที่ NOTIFY_EMAIL ทันที
 */
function testEmail() {
  notifyNewOrder({
    name: "ทดสอบส่งเมล (Run จาก Editor)",
    phone: "0800000000",
    address: "ที่อยู่ทดสอบ",
    items: "สินค้าทดสอบ x1",
    itemsArray: [{ name: "สินค้าทดสอบ", size: "-", qty: 1 }],
    total: 999,
    slipUrl: "-",
    paymentMethod: "ทดสอบ"
  });
  Logger.log("ส่งอีเมลทดสอบไปที่ " + NOTIFY_EMAIL + " เรียบร้อย");
}

/** ▶️ ทดสอบใบยืนยันออเดอร์ฝั่งลูกค้า (ส่งเข้า NOTIFY_EMAIL เพื่อดูหน้าตา) */
function testCustomerEmail() {
  sendCustomerConfirmation({
    name: "คุณลูกค้าทดสอบ",
    phone: "0899999999",
    email: NOTIFY_EMAIL,
    address: "123 ที่อยู่ทดสอบ",
    itemsArray: [{ name: "สินค้าทดสอบ A", size: "3.5g", qty: 2 }],
    total: 1590,
    paymentMethod: "โอนเงิน"
  });
  Logger.log("ส่งใบยืนยันทดสอบไปที่ " + NOTIFY_EMAIL + " เรียบร้อย");
}

/**
 * ▶️ ลบแถวออเดอร์ทดสอบในชีต Orders (กดรันครั้งเดียวใน editor)
 * ลบเฉพาะแถวที่ชื่อลูกค้ามีคำว่า "ทดสอบ", "Test Order" หรือ "E2E"
 * จะ log ทุกแถวที่ลบไว้ให้ตรวจสอบ
 */
function deleteTestOrders() {
  const oSheet = getPrivateSS().getSheetByName(SHEET_ORDERS);
  if (!oSheet) { Logger.log("ไม่พบชีต Orders"); return; }

  const rows = oSheet.getDataRange().getValues();
  // คอลัมน์ชื่อลูกค้าอยู่ index 1 (B) ตามที่ action "log" บันทึก
  var deleted = 0;
  // ลบจากล่างขึ้นบนเพื่อไม่ให้ index เลื่อน
  for (var i = rows.length - 1; i >= 1; i--) {
    var name = (rows[i][1] || "").toString();
    if (/ทดสอบ|Test Order|E2E/i.test(name)) {
      Logger.log("ลบแถว " + (i + 1) + ": " + name);
      oSheet.deleteRow(i + 1);
      deleted++;
    }
  }
  SpreadsheetApp.flush();
  Logger.log("ลบออเดอร์ทดสอบทั้งหมด " + deleted + " แถว");
}

/** ส่งอีเมลแจ้งเตือนเมื่อมีออเดอร์ใหม่ */
function notifyNewOrder(data) {
  if (!NOTIFY_EMAIL) return;

  const total = (typeof data.total === "number")
    ? data.total.toLocaleString()
    : data.total;

  // V31: ต่อท้ายชื่อผู้จำหน่ายของสินค้าแต่ละตัว จะได้รู้ทันทีว่าต้องไปรับของร้านไหน
  // ⚠️ ใส่เฉพาะอีเมลฉบับนี้ (ส่งเข้า NOTIFY_EMAIL ของร้าน) ห้ามใส่ในใบยืนยันของลูกค้า (sendCustomerConfirmation / buildItemsHtml)
  let supplierProps = {};
  try { supplierProps = PropertiesService.getScriptProperties().getProperties(); } catch (e) { supplierProps = {}; }
  const supplierHtml_ = name => {
    const s = supplierProps[supplierKey_(name)];
    return s
      ? ' <span style="color:#0a7a3f;font-weight:bold;">— 🏪 ' + h_(s) + '</span>'
      : ' <span style="color:#b45309;">— 🏪 ยังไม่ระบุผู้จำหน่าย</span>';
  };

  // รองรับทั้งรายการแบบ string และ itemsArray
  let itemsHtml = "";
  if (Array.isArray(data.itemsArray) && data.itemsArray.length) {
    itemsHtml = data.itemsArray
      .map(i => "<li>" + h_(i.name) + " [" + h_(i.size || "-") + "] x" + h_(i.qty) + supplierHtml_(i.name) + "</li>")
      .join("");
    itemsHtml = "<ul>" + itemsHtml + "</ul>";
  } else {
    itemsHtml = "<p>" + h_(data.items || "-") + "</p>";
  }

  const slipHtml = (data.slipUrl && /^https?:\/\//.test(data.slipUrl))
    ? '<a href="' + h_(data.slipUrl) + '">ดูสลิป/หลักฐาน</a>'
    : h_(data.slipUrl || "-");

  const subject = "🛒 ออเดอร์ใหม่ " + SHOP_NAME + " - " + h_(data.name || "ลูกค้า") + " (" + total + " บาท)";

  const htmlBody =
    '<div style="font-family:Arial,sans-serif;font-size:14px;color:#222;">' +
      '<h2 style="margin:0 0 12px;">✨ มีออเดอร์ใหม่เข้ามา!</h2>' +
      '<table cellpadding="6" style="border-collapse:collapse;">' +
        '<tr><td><b>👤 ผู้รับ</b></td><td>' + h_(data.name || "-") + '</td></tr>' +
        '<tr><td><b>📞 เบอร์</b></td><td>' + h_(data.phone || "-") + '</td></tr>' +
        '<tr><td><b>🏠 ที่อยู่</b></td><td>' + h_(data.address || "-") + '</td></tr>' +
        '<tr><td><b>💳 วิธีชำระ</b></td><td>' + h_(data.paymentMethod || "-") + '</td></tr>' +
        '<tr><td><b>🌐 ภาษาลูกค้า</b></td><td>' + MAIL_I18N[mailLang_(data.lang)].label + '</td></tr>' +
        '<tr><td><b>💰 ยอดรวม</b></td><td>' + h_(total) + ' บาท</td></tr>' +
        '<tr><td><b>🖼️ หลักฐาน</b></td><td>' + slipHtml + '</td></tr>' +
      '</table>' +
      '<h3 style="margin:16px 0 4px;">🛒 รายการสินค้า</h3>' +
      itemsHtml +
      '<p style="color:#888;font-size:12px;margin-top:16px;">บันทึกเมื่อ ' + new Date().toLocaleString("th-TH") + '</p>' +
    '</div>';

  MailApp.sendEmail({
    to: NOTIFY_EMAIL,
    subject: subject,
    htmlBody: htmlBody
  });
}

/** สร้าง HTML รายการสินค้า (ใช้ร่วมกัน) */
function buildItemsHtml(data) {
  if (Array.isArray(data.itemsArray) && data.itemsArray.length) {
    return "<ul>" + data.itemsArray
      .map(i => "<li>" + h_(i.name) + " [" + h_(i.size || "-") + "] x" + h_(i.qty) + "</li>")
      .join("") + "</ul>";
  }
  return "<p>" + h_(data.items || "-") + "</p>";
}

// ===== อีเมลยืนยันถึงลูกค้า: ภาษาเดียวกับที่ลูกค้าใช้ตอนสั่ง (หน้าเว็บส่ง data.lang มา) =====
const MAIL_I18N = {
  th: {
    shop: "Siam Cannabis อ่อนนุช", locale: "th-TH", currency: "บาท",
    subject: "✅ ขอบคุณที่สั่งซื้อกับ {shop} — ยอดรวม {total} บาท",
    heading: "ขอบคุณสำหรับการสั่งซื้อ 🙏",
    greeting: "สวัสดีคุณ {name}",
    received: "เราได้รับออเดอร์ของคุณเรียบร้อยแล้ว และกำลังตรวจสอบให้อยู่ค่ะ",
    name: "ชื่อผู้รับ", phone: "เบอร์โทร", address: "ที่อยู่จัดส่ง", payment: "วิธีชำระ", total: "ยอดรวม",
    items: "รายการสินค้า",
    next: "ทางร้านจะติดต่อกลับเพื่อยืนยันการจัดส่งอีกครั้ง หากมีข้อสงสัยตอบกลับอีเมลนี้ได้เลย",
    thanks: "ขอบคุณที่ไว้วางใจ {shop} 💚 หวังว่าจะได้ดูแลคุณอีกนะคะ",
    transfer: "โอนเงิน", cod: "เก็บเงินปลายทาง", label: "ไทย"
  },
  en: {
    shop: "Siam Cannabis On Nut", locale: "en-US", currency: "THB",
    subject: "✅ Thank you for your order at {shop} — total {total} THB",
    heading: "Thank you for your order 🙏",
    greeting: "Hi {name},",
    received: "We've received your order and are reviewing it now.",
    name: "Recipient", phone: "Phone", address: "Delivery address", payment: "Payment", total: "Total",
    items: "Your items",
    next: "We'll contact you shortly to confirm delivery. If you have any questions, just reply to this email.",
    thanks: "Thank you for choosing {shop} 💚 We look forward to serving you again!",
    transfer: "Bank transfer", cod: "Cash on delivery", label: "English"
  },
  zh: {
    shop: "Siam Cannabis 安努店", locale: "zh-CN", currency: "泰铢",
    subject: "✅ 感谢您在 {shop} 下单 — 合计 {total} 泰铢",
    heading: "感谢您的订购 🙏",
    greeting: "{name}，您好！",
    received: "我们已收到您的订单，正在为您确认。",
    name: "收件人", phone: "电话", address: "收货地址", payment: "付款方式", total: "合计",
    items: "商品清单",
    next: "我们会尽快联系您确认配送。如有任何疑问，直接回复此邮件即可。",
    thanks: "感谢您选择 {shop} 💚 期待再次为您服务！",
    transfer: "银行转账", cod: "货到付款", label: "中文"
  },
  ko: {
    shop: "Siam Cannabis 온눗점", locale: "ko-KR", currency: "바트",
    subject: "✅ {shop}에서 주문해 주셔서 감사합니다 — 합계 {total} 바트",
    heading: "주문해 주셔서 감사합니다 🙏",
    greeting: "{name}님, 안녕하세요!",
    received: "주문이 정상적으로 접수되었으며 지금 확인하고 있습니다.",
    name: "받는 분", phone: "전화번호", address: "배송 주소", payment: "결제 방법", total: "합계",
    items: "주문 상품",
    next: "배송 확인을 위해 곧 연락드리겠습니다. 궁금한 점은 이 메일에 회신해 주세요.",
    thanks: "{shop}을 이용해 주셔서 감사합니다 💚 다시 만나기를 기대합니다!",
    transfer: "계좌 이체", cod: "착불 결제", label: "한국어"
  }
};

function mailLang_(lang) {
  return MAIL_I18N[String(lang || "").toLowerCase()] ? String(lang).toLowerCase() : "th";
}

function fill_(tpl, vars) {
  return String(tpl).replace(/\{(\w+)\}/g, function (_, k) { return vars[k] == null ? "" : vars[k]; });
}

// หน้าเว็บส่งวิธีชำระเป็นภาษาไทยเสมอ → แปลงเป็นภาษาของอีเมล
function paymentLabel_(method, L) {
  const m = String(method || "");
  if (m.indexOf("ปลายทาง") !== -1 || /cod/i.test(m)) return L.cod;
  if (m.indexOf("โอน") !== -1 || /transfer/i.test(m)) return L.transfer;
  return m || "-";
}

/** ส่งอีเมลใบยืนยันออเดอร์ให้ลูกค้า (เฉพาะเมื่อลูกค้ากรอกอีเมล) เป็นภาษาที่ลูกค้าใช้ */
function sendCustomerConfirmation(data) {
  var email = (data.email || "").trim();
  // ส่งเฉพาะเมื่อมีอีเมลที่อยู่ในรูปแบบถูกต้อง
  if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return;

  const lang = mailLang_(data.lang);
  const L = MAIL_I18N[lang];
  const totalNum = Number(data.total);
  const total = isNaN(totalNum) ? String(data.total || "-") : totalNum.toLocaleString(L.locale);
  const row = (label, value, bold) =>
    '<tr><td style="color:#555;padding:6px 12px 6px 0;">' + label + '</td><td style="padding:6px 0;">' +
    (bold ? '<b>' + value + '</b>' : value) + '</td></tr>';

  const htmlBody =
    '<div lang="' + lang + '" style="font-family:-apple-system,BlinkMacSystemFont,\'Segoe UI\',Arial,sans-serif;font-size:14px;color:#222;max-width:560px;">' +
      '<h2 style="margin:0 0 6px;">' + L.heading + '</h2>' +
      '<p style="margin:0 0 4px;">' + fill_(L.greeting, { name: h_(data.name || "-") }) + '</p>' +
      '<p style="margin:0 0 16px;color:#555;">' + L.received + '</p>' +
      '<table cellpadding="0" style="border-collapse:collapse;">' +
        row("👤 " + L.name, h_(data.name || "-")) +
        row("📞 " + L.phone, h_(data.phone || "-")) +
        row("🏠 " + L.address, h_(data.address || "-")) +
        row("💳 " + L.payment, h_(paymentLabel_(data.paymentMethod, L))) +
        row("💰 " + L.total, h_(total) + " " + L.currency, true) +
      '</table>' +
      '<h3 style="margin:18px 0 4px;">🛒 ' + L.items + '</h3>' +
      buildItemsHtml(data) +
      '<p style="margin-top:16px;color:#555;">' + L.next + '</p>' +
      '<p style="margin-top:12px;font-weight:600;color:#1a7f43;">' + fill_(L.thanks, { shop: L.shop }) + '</p>' +
      '<p style="color:#888;font-size:12px;margin-top:16px;">' + L.shop + ' • ' + new Date().toLocaleString(L.locale) + '</p>' +
    '</div>';

  MailApp.sendEmail({
    to: email,
    subject: fill_(L.subject, { shop: L.shop, total: total }),
    htmlBody: htmlBody,
    name: L.shop
  });
}
