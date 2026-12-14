// หน้าปัด "FIND YOUR FLOW" บนการ์ดหัวเว็บ: ลากเข็มทองไปรอบวง / แตะตัวอักษร S H I / แตะโลโก้เพื่อสุ่ม
// แล้วโชว์สินค้าจริงที่มีของ 1 ตัวของสายนั้น + จำนวนที่พร้อมส่งของแต่ละสายบนแถว mood-selector
//
// ส่วนบน (ฟังก์ชันล้วน) ไม่แตะ DOM: ทดสอบใน Node ได้ · ส่วนล่าง initFlowDial() ต่อกับหน้าเว็บ
// ใช้กติกาเดียวกับแท็บหมวดของหน้าร้าน (renderProducts ใน main.js: p.aiType === หมวด || p.family === หมวด)
// ตัวเลขบนแถวจึงตรงกับสิ่งที่ลูกค้าเห็นหลังกดแถวนั้น (นับเฉพาะตัวที่ยังมีของ)
import { esc, isSoldOut, isAccessory, isTrimProduct } from './catalog.js';

// ─── ฟังก์ชันล้วน ───────────────────────────────────────────────────────────────

// จุดหยุด 3 จุดห่างกัน 120° นับตามเข็มนาฬิกาจากด้านบน: S บน, H ล่างขวา, I ล่างซ้าย
export const FLOW_STOPS = [
    { mood: 'Sativa', letter: 'S', angle: 0 },
    { mood: 'Hybrid', letter: 'H', angle: 120 },
    { mood: 'Indica', letter: 'I', angle: 240 },
];
export const DEFAULT_MOOD = 'Hybrid';

export const normalizeAngle = deg => ((deg % 360) + 360) % 360;

// มุมของจุด (dx, dy) เทียบกับกลางวง: 0° = ด้านบน, เพิ่มตามเข็มนาฬิกา (แกน y ของจอชี้ลง)
export function angleFromPoint(dx, dy) {
    return normalizeAngle(Math.atan2(dx, -dy) * 180 / Math.PI);
}

// จุดหยุดที่ใกล้มุมนี้ที่สุด (ตรงกึ่งกลางพอดีปัดไปทางตามเข็ม: 60° → H, 180° → I, 300° → S)
export function nearestStopIndex(deg) {
    return Math.round(normalizeAngle(deg) / 120) % FLOW_STOPS.length;
}

export function stopIndexOf(mood) {
    const idx = FLOW_STOPS.findIndex(s => s.mood === mood);
    return idx >= 0 ? idx : FLOW_STOPS.findIndex(s => s.mood === DEFAULT_MOOD);
}

// ระยะหมุนสั้นสุดจาก from ไป to (ผลอยู่ในช่วง -180..180)
export function shortestDelta(from, to) {
    return normalizeAngle(to - from + 180) - 180;
}

// มุมปลายทางของการสุ่ม: หมุนตามเข็มอย่างน้อย turns รอบเต็ม แล้วหยุดตรงจุดหยุดที่สุ่มได้
export function spinTarget(current, stopIndex, turns = 2) {
    const forward = normalizeAngle(FLOW_STOPS[stopIndex].angle - current);
    return current + turns * 360 + forward;
}

// สินค้านี้อยู่ในแท็บหมวด family ไหม — ต้องตรงกับ renderProducts() ใน main.js
export function inFamily(p, family) {
    return !!p && (p.aiType === family || p.family === family);
}

function isPreRoll(type = '') {
    const t = String(type).toLowerCase();
    return t.includes('pre-roll') || t.includes('preroll');
}

// ราคาต่ำสุดของขนาดที่ยังมีของ (0 = ไม่มีขนาดที่ขายได้)
export function fromPrice(p) {
    const prices = (p.variants || []).filter(v => v.stock > 0 && Number(v.price) > 0).map(v => Number(v.price));
    return prices.length ? Math.min(...prices) : 0;
}

// จำนวนตัวที่พร้อมส่งของแต่ละสาย (ตัวที่แท็บหมวดนั้นแสดง และยังไม่หมด)
export function familyCounts(products = []) {
    const counts = {};
    FLOW_STOPS.forEach(({ mood }) => {
        counts[mood] = products.filter(p => inFamily(p, mood) && !isSoldOut(p)).length;
    });
    return counts;
}

// ใบทริม/ใต้เครื่อง/คีฟยังขายในแท็บตามปกติ แต่ไม่เอามาเป็น "ตัวแนะนำ" บนหน้าปัด (ร้านวางตัวเป็นพรีเมียม ตัวแนะนำควรเป็นดอก)
// ใช้กติกาเดียวกับแท็บ "ใบทริม" (isTrimProduct) · เดิมดูแค่ชื่อ จึงหลุดตัวที่ชื่อไม่มีคำว่าทริม และตัดดอกที่ชื่อมีคำว่า shake ออกผิด

// ตัวที่หยิบมาโชว์บนหน้าปัดได้: อยู่ในแท็บสายนั้น มีของ มีราคา และไม่ใช่เครื่องดื่ม/อุปกรณ์/พรีโรล
export function eligiblePicks(products = [], family) {
    return products.filter(p => inFamily(p, family)
        && !isSoldOut(p)
        && !p.isDrink
        && !isAccessory(p.aiType || '')
        && !isPreRoll(p.aiType)
        && !isTrimProduct(p)
        && fromPrice(p) > 0);
}

// ตัวที่หยิบขึ้นหน้าปัด: เฉพาะครึ่งบนตามราคาเริ่มต้นของสายนั้น (ร้านวางตัวเป็นพรีเมียม)
// มีน้อยกว่า 4 ตัวโชว์ทั้งหมด · ไม่กระทบจำนวน "พร้อมส่ง" ในแถวฟีล
export function showcasePicks(list = []) {
    if (list.length < 4) return list;
    const prices = list.map(fromPrice).sort((a, b) => a - b);
    const median = prices[Math.floor(prices.length / 2)];
    return list.filter(p => fromPrice(p) >= median);
}

// สุ่มตัวถัดไป: ถ้ามีมากกว่า 1 ตัว จะไม่ได้ตัวเดิม (currentName) ซ้ำทันที · ว่าง = null
export function pickNext(list = [], currentName = null, rand = Math.random) {
    if (!list.length) return null;
    const pool = list.length > 1 ? list.filter(p => p.name !== currentName) : list;
    const from = pool.length ? pool : list;
    return from[Math.min(from.length - 1, Math.floor(rand() * from.length))];
}

// ─── ต่อกับหน้าเว็บ ─────────────────────────────────────────────────────────────

const easeOutCubic = x => 1 - Math.pow(1 - x, 3);
const easeOutQuart = x => 1 - Math.pow(1 - x, 4);
const DRAG_THRESHOLD = 4; // px ก่อนนับว่าเป็นการลาก (น้อยกว่านี้ = แตะ)

/**
 * @param {object} opts
 * @param {() => object[]} opts.getProducts  รายการสินค้าปัจจุบันของหน้าร้าน
 * @param {(key: string, vars?: object) => string} opts.t
 * @param {(name: string, params: object) => void} opts.trackEvent
 * @param {(src: string) => string} opts.cardImage
 * @param {(name: string) => void} opts.openProduct
 * @returns {{ refresh: () => void, relabel: () => void } | null}
 */
export function initFlowDial({ getProducts, t, trackEvent, cardImage, openProduct }) {
    const card = document.querySelector('.experience-card');
    const orbit = card?.querySelector('[data-flow-dial]');
    const marker = orbit?.querySelector('.flow-marker');
    const core = orbit?.querySelector('[data-flow-core]');
    const radios = orbit ? [...orbit.querySelectorAll('[data-flow-stop]')] : [];
    const pickEl = card?.querySelector('[data-flow-pick]');
    if (!card || !orbit || !marker || !core || radios.length !== FLOW_STOPS.length || !pickEl) return null;
    const rows = [...card.querySelectorAll('[data-flow-row]')];

    const reducedMotion = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };
    let angle = FLOW_STOPS[stopIndexOf(card.dataset.mood)].angle; // มุมต่อเนื่อง (ไม่ตัดรอบ) ของเข็ม
    let mood = FLOW_STOPS[nearestStopIndex(angle)].mood;
    let spinning = false;
    let animFrame = 0;
    const picks = {}; // สายพันธุ์ → ชื่อสินค้าที่โชว์อยู่ (กลับมาสายเดิมเห็นตัวเดิม)
    let shownName = null;

    const track = action => trackEvent('flow_dial', { action, mood });

    function drawMarker() {
        marker.style.transform = `rotate(${angle}deg)`;
    }

    // สี/ป้ายตามสายที่เลือก (ไม่เปลี่ยนตัวสินค้า)
    function setMoodVisual(next) {
        mood = next;
        card.dataset.mood = next;
        radios.forEach(radio => {
            const on = radio.dataset.flowStop === next;
            radio.setAttribute('aria-checked', String(on));
            radio.tabIndex = on ? 0 : -1;
        });
    }

    function stopAnimation() {
        if (animFrame) cancelAnimationFrame(animFrame);
        animFrame = 0;
    }

    // หมุนเข็มไป target ด้วย rAF เฉพาะช่วงที่เคลื่อน (ไม่มีลูปค้างตอนนิ่ง) · ลดการเคลื่อนไหว = กระโดดไปเลย
    function animateTo(target, duration, ease, done) {
        stopAnimation();
        if (reducedMotion.matches || duration <= 0) {
            angle = target;
            drawMarker();
            done?.();
            return;
        }
        const start = angle;
        const t0 = performance.now();
        const step = now => {
            const k = Math.min(1, (now - t0) / duration);
            angle = start + (target - start) * ease(k);
            drawMarker();
            const live = FLOW_STOPS[nearestStopIndex(angle)].mood;
            if (live !== mood) setMoodVisual(live);
            if (k < 1) animFrame = requestAnimationFrame(step);
            else { animFrame = 0; done?.(); }
        };
        animFrame = requestAnimationFrame(step);
    }

    // ─── การ์ดสินค้าแนะนำ ───
    function currentPickProduct(list) {
        return list.find(p => p.name === picks[mood]) || null;
    }

    function renderPick({ fresh = false } = {}) {
        const products = getProducts() || [];
        if (!products.length) return; // ยังไม่โหลดแคตตาล็อก: คงตัวยึดที่ไว้
        const list = showcasePicks(eligiblePicks(products, mood));
        let product = fresh ? null : currentPickProduct(list);
        if (!product) product = pickNext(list, fresh ? picks[mood] : null);
        picks[mood] = product ? product.name : null;

        pickEl.dataset.state = product ? 'ready' : 'empty';
        const main = pickEl.querySelector('[data-flow-open]');
        const shuffle = pickEl.querySelector('[data-flow-shuffle]');
        if (!product) {
            shownName = null;
            main.disabled = true;
            main.removeAttribute('aria-label');
            main.innerHTML = `<span class="flow-pick-thumb is-empty" aria-hidden="true">${esc(FLOW_STOPS[stopIndexOf(mood)].letter)}</span>
                <span class="flow-pick-text"><strong class="flow-pick-soon">${esc(t('store.flow.pickEmpty', { family: mood }))}</strong></span>`;
            shuffle.hidden = true;
            return;
        }
        if (product.name !== shownName) {
            pickEl.classList.remove('is-swapping');
            void pickEl.offsetWidth; // เล่นแอนิเมชันเข้าใหม่
            pickEl.classList.add('is-swapping');
        }
        shownName = product.name;
        main.disabled = false;
        main.setAttribute('aria-label', t('store.flow.pickOpen', { name: product.name }));
        const thumb = product.image
            ? `<img src="${esc(cardImage(product.image))}" alt="" width="48" height="48" decoding="async" fetchpriority="low">`
            : esc(FLOW_STOPS[stopIndexOf(mood)].letter);
        main.innerHTML = `<span class="flow-pick-thumb" aria-hidden="true">${thumb}</span>
            <span class="flow-pick-text">
                <small>${esc(t('store.flow.pickKicker', { family: mood }))}</small>
                <strong>${esc(product.name)}</strong>
                <span class="flow-pick-price">${esc(t('store.flow.pickFrom', { price: fromPrice(product).toLocaleString() }))}</span>
            </span>`;
        const img = main.querySelector('img');
        if (img) img.addEventListener('error', () => { img.replaceWith(document.createTextNode(FLOW_STOPS[stopIndexOf(mood)].letter)); }, { once: true });
        shuffle.hidden = list.length < 2;
        shuffle.setAttribute('aria-label', t('store.flow.shuffle', { family: mood }));
    }

    function renderCounts() {
        const products = getProducts() || [];
        if (!products.length) return; // ยังไม่มีข้อมูลจริง: คงชื่อสายไว้เฉยๆ
        const counts = familyCounts(products);
        rows.forEach(row => {
            const family = row.dataset.flowRow;
            const small = row.querySelector('small');
            if (!small) return;
            const count = counts[family] || 0;
            small.textContent = count > 0
                ? t('store.flow.rowCount', { family, count })
                : t('store.flow.rowNone', { family });
        });
    }

    // หยุดที่จุดหนึ่งแล้ว: อัปเดตสี + สินค้า
    function settle(index, { fresh = false } = {}) {
        setMoodVisual(FLOW_STOPS[index].mood);
        renderPick({ fresh });
    }

    function goToStop(index, { action = null, focus = false } = {}) {
        if (spinning) return;
        const target = angle + shortestDelta(angle, FLOW_STOPS[index].angle);
        const duration = Math.min(460, 200 + Math.abs(target - angle) * 1.6);
        setMoodVisual(FLOW_STOPS[index].mood);
        if (focus) radios[index].focus();
        animateTo(target, duration, easeOutCubic, () => settle(index));
        if (action) track(action);
    }

    // ─── ลาก (Pointer Events: เมาส์ + นิ้ว) ───
    let drag = null;
    let suppressClick = false;

    function pointerAngle(event) {
        const rect = orbit.getBoundingClientRect();
        return angleFromPoint(event.clientX - (rect.left + rect.width / 2), event.clientY - (rect.top + rect.height / 2));
    }

    orbit.addEventListener('pointerdown', event => {
        if (spinning || event.button > 0) return;
        if (event.target.closest('[data-flow-core]')) return; // โลโก้กลางวง = ปุ่มสุ่ม ไม่ใช่ที่จับลาก
        drag = { id: event.pointerId, x: event.clientX, y: event.clientY, active: false, last: pointerAngle(event) };
    });

    orbit.addEventListener('pointermove', event => {
        if (!drag || event.pointerId !== drag.id) return;
        if (!drag.active) {
            if (Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < DRAG_THRESHOLD) return;
            drag.active = true;
            stopAnimation();
            orbit.classList.add('is-dragging');
            try { orbit.setPointerCapture(event.pointerId); } catch { /* pointer หายไปแล้ว */ }
            // เข็มกระโดดมาที่นิ้วก่อน แล้วค่อยตามแบบต่อเนื่อง
            angle += shortestDelta(angle, drag.last);
        }
        const now = pointerAngle(event);
        angle += shortestDelta(normalizeAngle(angle), now);
        drag.last = now;
        drawMarker();
        const live = FLOW_STOPS[nearestStopIndex(angle)].mood;
        if (live !== mood) {
            setMoodVisual(live);
            if (event.pointerType === 'touch') navigator.vibrate?.(5);
        }
    });

    function endDrag(event, cancelled) {
        if (!drag || event.pointerId !== drag.id) return;
        const wasActive = drag.active;
        drag = null;
        orbit.classList.remove('is-dragging');
        if (!wasActive) return;
        suppressClick = true;
        setTimeout(() => { suppressClick = false; }, 0);
        const index = nearestStopIndex(angle);
        goToStop(index);
        if (!cancelled) track('drag');
    }
    orbit.addEventListener('pointerup', event => endDrag(event, false));
    orbit.addEventListener('pointercancel', event => endDrag(event, true));
    orbit.addEventListener('lostpointercapture', event => endDrag(event, true));

    // ─── แตะตัวอักษร / คีย์บอร์ด (radiogroup) ───
    radios.forEach((radio, index) => {
        radio.addEventListener('click', () => {
            if (suppressClick || spinning) return;
            goToStop(index, { action: 'tap' });
        });
        radio.addEventListener('keydown', event => {
            const keys = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };
            let next = null;
            if (event.key in keys) next = (index + keys[event.key] + FLOW_STOPS.length) % FLOW_STOPS.length;
            else if (event.key === 'Home') next = 0;
            else if (event.key === 'End') next = FLOW_STOPS.length - 1;
            else if (event.key === ' ' || event.key === 'Enter') {
                event.preventDefault();
                if (mood !== FLOW_STOPS[index].mood) goToStop(index, { action: 'tap' });
                return;
            }
            if (next === null) return;
            event.preventDefault();
            if (spinning) return;
            goToStop(next, { action: 'tap', focus: true });
        });
    });

    // ─── สุ่ม (แตะโลโก้กลางวง) ───
    core.addEventListener('click', () => {
        if (spinning) return;
        spinning = true;
        orbit.classList.add('is-spinning');
        const index = Math.floor(Math.random() * FLOW_STOPS.length);
        const target = spinTarget(angle, index, 2);
        animateTo(target, 2100, easeOutQuart, () => {
            spinning = false;
            orbit.classList.remove('is-spinning');
            settle(index, { fresh: true });
            track('surprise');
        });
    });

    pickEl.querySelector('[data-flow-open]')?.addEventListener('click', () => {
        const name = picks[mood];
        if (!name) return;
        track('open_pick');
        openProduct(name);
    });

    pickEl.querySelector('[data-flow-shuffle]')?.addEventListener('click', () => {
        if (spinning) return;
        renderPick({ fresh: true });
        track('shuffle');
    });

    // แถวเลือกฟีลด้านล่าง (ปุ่มเดิมยังเรียก switchCategory + เลื่อนลงเหมือนเดิม): ให้หน้าปัดตามไปที่สายนั้นด้วย
    rows.forEach(row => row.addEventListener('click', () => {
        const index = stopIndexOf(row.dataset.flowRow);
        if (!spinning && FLOW_STOPS[index].mood !== mood) goToStop(index);
    }));

    function relabel() {
        radios.forEach(radio => {
            const stop = FLOW_STOPS[stopIndexOf(radio.dataset.flowStop)];
            const feel = { Sativa: 'store.flow.focus', Hybrid: 'store.flow.balance', Indica: 'store.flow.relax' }[stop.mood];
            radio.setAttribute('aria-label', `${stop.mood} · ${t(feel)}`);
        });
        renderCounts();
        renderPick();
    }

    setMoodVisual(mood);
    drawMarker();
    relabel();

    return {
        // แคตตาล็อกโหลด/รีเฟรช: นับใหม่ และคงตัวที่โชว์อยู่ถ้ายังมีของ
        refresh() {
            renderCounts();
            renderPick();
        },
        relabel,
    };
}
