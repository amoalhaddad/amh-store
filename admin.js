import {
  db,
  collection,
  addDoc,
  updateDoc,
  deleteDoc,
  doc,
  setDoc
} from "./firebase-config.js?v=43";
import {
  state,
  DEFAULT_SETTINGS,
  $,
  on,
  esc,
  safeUrl,
  fmtPrice,
  formatDate,
  copyText,
  showToast,
  confirmDialog,
  openLightbox,
  openReceiptModal,
  compressImage,
  tgLink,
  loadJson,
  saveJson,
  onAdminUpdate,
  isAdminUser,
  sendBrandedEmail,
  notifyTelegram,
  getProductSalesCount,
  openGiftCardModal,
  applyStoreAppearance,
  explainSaveError
} from "./store.js?v=43";

const MAX_DOC_BYTES = 750 * 1024;

const adm = {
  section: "overview",
  editorOpen: false,
  editingId: "",
  prodSearch: "",
  prodCatFilter: "الكل",
  prodStatusFilter: "all",
  selectedProdIds: new Set(),
  ordSearch: "",
  custSearch: "",
  custSubTab: "list",
  draftBundleIds: [],
  ordStatusFilter: "الكل",
  revStarFilter: "all",
  draftGallery: [],
  draftKeys: [],
  draftFaqs: [],
  draftCoupons: [],
  draftTrustItems: [],
  draftStoreLogo: "",
  draftReferrals: [],
  draftGiftPresets: [],
  auditLogs: loadJson("amh_admin_audit", []),
  soundEnabled: loadJson("amh_admin_sound", true),
  seenPendingIds: new Set(),
  firstOrdersLoaded: false,
  posterTarget: null,
  posterTheme: "light",
  initialized: false
};

const SECTION_TITLES = {
  overview: "نظرة عامة",
  products: "المنتجات",
  orders: "الطلبات",
  customers: "العملاء والتقييمات",
  carts: "السلات المتروكة",
  reviews: "التقييمات",
  settings: "الإعدادات والمطور"
};

/* =====================================================================
   أدوات مساعدة للوحة المطور
   ===================================================================== */
function logAudit(msg) {
  adm.auditLogs.unshift({ msg: String(msg), at: Date.now() });
  adm.auditLogs = adm.auditLogs.slice(0, 40);
  saveJson("amh_admin_audit", adm.auditLogs);
}

function playNewOrderChime() {
  if (!adm.soundEnabled) return;
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(587.33, ctx.currentTime);
    osc.frequency.setValueAtTime(880, ctx.currentTime + 0.12);
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.35);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.36);
  } catch {}
}

function estimateOrderAmount(o) {
  const explicit = Number(o.amount) || 0;
  if (explicit > 0) return explicit;
  const byId = state.products.find((p) => p.id === o.productId);
  if (byId) return Number(byId.price) || 0;
  const byTitle = state.products.find((p) => p.title === o.productName);
  if (byTitle) return Number(byTitle.price) || 0;
  return 0;
}

function findProductForOrder(o) {
  if (o.productId) {
    const byId = state.products.find((p) => p.id === o.productId);
    if (byId) return byId;
  }
  return state.products.find((p) => p.title === o.productName) || null;
}

function csvCell(v) {
  return `"${String(v ?? "").replace(/"/g, '""')}"`;
}

function downloadFile(content, filename, mime) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function computeProductIssues() {
  const issues = [];
  state.products.forEach((p) => {
    const list = [];
    const gal = getGallery(p);
    if (!gal.length) list.push("بدون صورة غلاف");
    const payUrl = safeUrl(p.paylink, false);
    if (!payUrl) list.push("رابط Paylink غير صالح أو مفقود");
    if (!String(p.description || "").trim()) list.push("بدون وصف");
    if (p.oldPrice && Number(p.oldPrice) <= Number(p.price)) list.push("السعر السابق أقل من أو يساوي الحالي");
    if (!String(p.defaultDeliveryLink || "").trim() && !(Array.isArray(p.licenseKeys) && p.licenseKeys.some((k) => !k.used))) {
      list.push("بدون رابط تسليم تلقائي");
    }
    if (list.length) issues.push({ product: p, reasons: list });
  });
  return issues;
}

function getGallery(p) {
  const out = [];
  if (Array.isArray(p?.gallery)) p.gallery.forEach((u) => { if (u && !out.includes(u)) out.push(u); });
  if (p?.image && !out.includes(p.image)) out.unshift(p.image);
  return out;
}

function bytesOfDraftImages() {
  return adm.draftGallery.reduce((s, u) => s + (u ? u.length : 0), 0);
}

function statusPill(status) {
  if (status === "مكتمل") return `<span class="badge badge-success"><span class="status-dot"></span>مكتمل</span>`;
  if (status === "ملغي") return `<span class="badge badge-danger"><span class="status-dot"></span>ملغي</span>`;
  return `<span class="badge badge-warning"><span class="status-dot"></span>قيد المراجعة</span>`;
}

/* =====================================================================
   تحديث العدادات الجانبية والتنقل
   ===================================================================== */
function updateNavCounters() {
  const pendingCnt = state.orders.filter((o) => o.status !== "مكتمل" && o.status !== "ملغي").length;
  if ($("admNavProducts")) $("admNavProducts").textContent = String(state.products.length);
  if ($("admNavPending")) {
    $("admNavPending").textContent = String(pendingCnt);
    $("admNavPending").classList.toggle("is-alert", pendingCnt > 0);
  }
  if ($("admNavCarts")) $("admNavCarts").textContent = String(state.abandonedCarts.length);
  if ($("admNavCustomers")) $("admNavCustomers").textContent = String(buildCustomersList().length);
  if ($("admNavReviews")) $("admNavReviews").textContent = String(state.reviews.length);

  document.querySelectorAll("[data-adm-nav]").forEach((btn) => {
    const isActive = btn.getAttribute("data-adm-nav") === adm.section;
    btn.classList.toggle("active", isActive);
  });

  if ($("admPageTitle")) {
    $("admPageTitle").textContent = adm.editorOpen && adm.section === "products"
      ? (adm.editingId ? "تعديل منتج" : "إضافة منتج جديد")
      : (SECTION_TITLES[adm.section] || "إدارة المتجر");
  }
}

export function navigateAdmin(section) {
  adm.section = section;
  if (section !== "products") adm.editorOpen = false;
  updateNavCounters();
  renderCurrentSection();
  window.scrollTo({ top: 0, behavior: "instant" });
}

export function onAdminOpened() {
  if (!isAdminUser()) return;
  updateNavCounters();
  renderCurrentSection();
}

function renderCurrentSection() {
  const mount = $("adminSectionMount");
  if (!mount) return;
  updateNavCounters();

  if (adm.section === "overview") return renderOverview(mount);
  if (adm.section === "products") {
    return adm.editorOpen ? renderProductEditor(mount) : renderProductsList(mount);
  }
  if (adm.section === "orders") return renderOrdersSection(mount);
  if (adm.section === "customers") return renderCustomersSection(mount);
  if (adm.section === "carts") return renderCartsSection(mount);
  if (adm.section === "reviews") { adm.section = "customers"; adm.custSubTab = "reviews"; return renderCustomersSection(mount); }
  if (adm.section === "settings") return renderSettingsSection(mount);
}

/* =====================================================================
   1. نظرة عامة (Executive Overview + SVG 7-day Chart)
   ===================================================================== */
function buildLast7DaysSvg() {
  const days = [];
  const now = new Date();
  for (let i = 6; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
    const key = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
    const label = new Intl.DateTimeFormat("ar-SA", { weekday: "short" }).format(d);
    days.push({ key, label, amount: 0, count: 0 });
  }

  state.orders.forEach((o) => {
    if (o.status !== "مكتمل" || !o.createdAt) return;
    const d = new Date(o.createdAt);
    const key = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
    const slot = days.find((x) => x.key === key);
    if (slot) {
      slot.amount += estimateOrderAmount(o);
      slot.count += 1;
    }
  });

  const maxVal = Math.max(1, ...days.map((d) => d.amount));
  const width = 490;
  const height = 165;
  const barW = 38;
  const gap = (width - barW * 7) / 8;

  const bars = days.map((d, idx) => {
    const x = gap + idx * (barW + gap);
    const h = d.amount > 0 ? Math.max(10, Math.round((d.amount / maxVal) * 110)) : 6;
    const y = 132 - h;
    return `
      <g>
        <rect x="${x}" y="${y}" width="${barW}" height="${h}" rx="7" class="${d.amount > 0 ? "chart-bar" : "chart-bar-empty"}">
          <title>${esc(d.label)}: ${fmtPrice(d.amount)} (${d.count} طلب)</title>
        </rect>
        ${d.amount > 0 ? `<text x="${x + barW / 2}" y="${y - 6}" text-anchor="middle" class="chart-val">${Math.round(d.amount)}</text>` : ""}
        <text x="${x + barW / 2}" y="152" text-anchor="middle" class="chart-label">${esc(d.label)}</text>
      </g>
    `;
  }).join("");

  return `<div class="chart-wrap"><svg viewBox="0 0 ${width} ${height}" role="img" aria-label="مبيعات آخر 7 أيام">${bars}</svg></div>`;
}

function renderOverview(mount) {
  const completed = state.orders.filter((o) => o.status === "مكتمل");
  const pending = state.orders.filter((o) => o.status !== "مكتمل" && o.status !== "ملغي");
  const revenue = completed.reduce((sum, o) => sum + estimateOrderAmount(o), 0);
  const aov = completed.length ? Math.round(revenue / completed.length) : 0;
  const totalClicks = state.products.reduce((s, p) => s + (Number(p.clicks) || 0), 0);
  const activeProds = state.products.filter((p) => !p.hidden).length;
  const drafts = state.products.length - activeProds;
  const issues = computeProductIssues();

  const topProducts = [...state.products]
    .map((p) => ({
      p,
      ordersCount: completed.filter((o) => o.productId === p.id || o.productName === p.title).length,
      clicks: Number(p.clicks) || 0
    }))
    .sort((a, b) => (b.ordersCount * 3 + b.clicks) - (a.ordersCount * 3 + a.clicks))
    .slice(0, 4);
  const maxScore = Math.max(1, ...topProducts.map((x) => x.ordersCount * 3 + x.clicks));

  mount.innerHTML = `
    ${issues.length ? `
      <div class="health-alert">
        <span>يوجد ${issues.length} منتج يحتاج استكمال بيانات (مثل صورة أو رابط دفع أو تسليم تلقائي).</span>
        <button type="button" class="btn btn-sm" id="ovGoHealthBtn">مراجعة وإصلاح</button>
      </div>
    ` : ""}

    <div class="kpi-grid">
      <div class="kpi-card">
        <div class="kpi-card-head"><span>المبيعات المكتملة</span><span class="badge badge-success">ريال</span></div>
        <div class="kpi-card-val">${fmtPrice(revenue)}</div>
        <div class="kpi-card-sub">${completed.length} طلب مكتمل • متوسط ${fmtPrice(aov)}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-card-head"><span>بانتظار المراجعة</span>${pending.length ? `<span class="badge badge-warning">إجراء</span>` : `<span class="badge badge-neutral">تمام</span>`}</div>
        <div class="kpi-card-val">${pending.length}</div>
        <div class="kpi-card-sub">${pending.length ? "طلبات تحتاج اعتماد وتسليم" : "لا توجد طلبات معلقة"}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-card-head"><span>المنتجات النشطة</span></div>
        <div class="kpi-card-val">${activeProds}</div>
        <div class="kpi-card-sub">${drafts} مسودة مخفية • إجمالي ${state.products.length}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-card-head"><span>نقرات الشراء</span></div>
        <div class="kpi-card-val">${totalClicks}</div>
        <div class="kpi-card-sub">${state.abandonedCarts.length} سلة متروكة حالياً</div>
      </div>
    </div>

    ${(() => {
      const nowMs = Date.now();
      const dayMs = 86400000;
      const revLast7 = completed.filter((o) => o.createdAt && (nowMs - Number(o.createdAt)) <= 7 * dayMs).reduce((s, o) => s + estimateOrderAmount(o), 0);
      const revPrev7 = completed.filter((o) => o.createdAt && (nowMs - Number(o.createdAt)) > 7 * dayMs && (nowMs - Number(o.createdAt)) <= 14 * dayMs).reduce((s, o) => s + estimateOrderAmount(o), 0);
      const growthTxt = revPrev7 > 0
        ? `${revLast7 >= revPrev7 ? "+" : ""}${Math.round(((revLast7 - revPrev7) / revPrev7) * 100)}%`
        : (revLast7 > 0 ? "+100% جديد" : "0%");
      const growthColor = revLast7 >= revPrev7 ? "var(--success)" : "var(--danger)";

      const revByProd = new Map();
      completed.forEach((o) => {
        const key = o.productName || "منتج رقمي";
        const cur = revByProd.get(key) || { title: key, rev: 0, count: 0 };
        cur.rev += estimateOrderAmount(o);
        cur.count += 1;
        revByProd.set(key, cur);
      });
      const topRev = Array.from(revByProd.values()).sort((a, b) => b.rev - a.rev)[0] || null;

      const revLast30 = completed.filter((o) => o.createdAt && (nowMs - Number(o.createdAt)) <= 30 * dayMs).reduce((s, o) => s + estimateOrderAmount(o), 0);
      const forecastNext30 = revLast30 > 0 ? Math.round(revLast30 * 1.1) : Math.round((revLast7 / 7) * 30);

      adm._latestInsights = {
        revenue,
        completedCount: completed.length,
        growthTxt,
        revLast7,
        topRevTitle: topRev ? topRev.title : "—",
        topRevAmount: topRev ? topRev.rev : 0,
        forecastNext30
      };

      return `
        <div class="panel">
          <div class="panel-head">
            <div>
              <h2>📊 التحليلات الذكية وتوقّع الأرباح</h2>
              <p>مؤشرات نمو الأداء والمنتج الأكثر ربحية وتوقّع الشهر القادم</p>
            </div>
            <button type="button" class="btn btn-primary btn-sm" id="ovExportPerfCardBtn">تصدير بطاقة الأداء (PNG)</button>
          </div>
          <div class="insights-grid">
            <div class="insight-card">
              <span class="insight-label">نمو المبيعات الأسبوعي</span>
              <span class="insight-val" style="color:${growthColor};">${esc(growthTxt)}</span>
              <span class="insight-sub">آخر 7 أيام: ${fmtPrice(revLast7)} • السابق: ${fmtPrice(revPrev7)}</span>
            </div>
            <div class="insight-card">
              <span class="insight-label">المنتج الأكثر ربحية</span>
              <span class="insight-val" style="font-size:1rem;">${topRev ? esc(topRev.title) : "لا توجد مبيعات بعد"}</span>
              <span class="insight-sub">${topRev ? `${fmtPrice(topRev.rev)} من ${topRev.count} طلب مكتمل` : "سيظهر تلقائياً مع أول طلب مكتمل"}</span>
            </div>
            <div class="insight-card">
              <span class="insight-label">توقّع أرباح الشهر القادم</span>
              <span class="insight-val" style="color:var(--accent);">${fmtPrice(forecastNext30)}</span>
              <span class="insight-sub">تقدير ذكي مبني على وتيرة مبيعات آخر 30 يوم</span>
            </div>
          </div>
        </div>
      `;
    })()}

    <!-- تقرير الساعات الذهبية للمبيعات (V41) -->
    ${(() => {
      const completed = state.orders.filter((o) => o.status === "مكتمل" && o.createdAt);
      const buckets = [
        { label: "الفجر (12ص-6ص)", count: 0 },
        { label: "الصباح (6ص-12م)", count: 0 },
        { label: "الظهر (12م-6م)", count: 0 },
        { label: "المساء (6م-12ص)", count: 0 }
      ];
      const hourCounts = new Array(24).fill(0);
      completed.forEach((o) => {
        const h = new Date(Number(o.createdAt)).getHours();
        hourCounts[h] += 1;
        buckets[Math.floor(h / 6)].count += 1;
      });
      const maxH = Math.max(...hourCounts);
      const peakHour = maxH > 0 ? hourCounts.indexOf(maxH) : -1;
      const fmtHour = (h) => h === 0 ? "12 منتصف الليل" : h < 12 ? `${h} صباحاً` : h === 12 ? "12 ظهراً" : `${h - 12} مساءً`;
      const maxB = Math.max(1, ...buckets.map((b) => b.count));
      return `
        <div class="panel">
          <div class="panel-head">
            <div>
              <h2>⏰ الساعات الذهبية للمبيعات</h2>
              <p>${peakHour >= 0 ? `أعلى ساعة مبيعات في متجرك: <strong>${fmtHour(peakHour)}</strong> (${maxH} طلب)` : "ستظهر ساعات الذروة تلقائياً مع تسجيل الطلبات المكتملة"}</p>
            </div>
          </div>
          <div class="golden-hours-grid">
            ${buckets.map((b) => `
              <div class="gh-card">
                <div class="gh-head"><span>${b.label}</span><strong>${b.count}</strong></div>
                <div class="rank-bar"><i style="width:${Math.round((b.count / maxB) * 100)}%;"></i></div>
              </div>
            `).join("")}
          </div>
        </div>
      `;
    })()}

    <!-- قائمة انتظار توفر الأكواد (V41 Restock Alerts) -->
    ${state.restockAlerts.length ? `
      <div class="panel">
        <div class="panel-head">
          <div>
            <h2>🔔 طلبات «أبلغني عند التوفر» (${state.restockAlerts.length})</h2>
            <p>عملاء ينتظرون تعبئة أكواد هذه المنتجات</p>
          </div>
        </div>
        ${state.restockAlerts.slice(0, 10).map((ra) => `
          <div class="diag-item">
            <div>
              <strong>${esc(ra.productTitle || "منتج")}</strong>
              <span style="direction:ltr;display:inline-block;">${esc(ra.contact)} • ${formatDate(ra.createdAt)}</span>
            </div>
            <button type="button" class="btn btn-sm btn-danger-soft" data-del-restock="${esc(ra.id)}">تم الإبلاغ / حذف</button>
          </div>
        `).join("")}
      </div>
    ` : ""}

    <div class="quick-actions">
      <button type="button" class="qa-btn" id="qaAddProd"><span class="qa-icon">+</span>إضافة منتج جديد</button>
      <button type="button" class="qa-btn" id="qaOrders"><span class="qa-icon">🧾</span>مراجعة الطلبات (${pending.length})</button>
      <button type="button" class="qa-btn" id="qaCms"><span class="qa-icon">🎨</span>تعديل واجهة المتجر</button>
      <button type="button" class="qa-btn" id="qaBackup"><span class="qa-icon">💾</span>تصدير نسخة احتياطية</button>
    </div>

    <div class="overview-grid">
      <div class="panel" style="margin-bottom:0;">
        <div class="panel-head">
          <div>
            <h2>مبيعات آخر 7 أيام</h2>
            <p>محسوبة تلقائياً من الطلبات المكتملة</p>
          </div>
        </div>
        ${buildLast7DaysSvg()}
      </div>

      <div class="panel" style="margin-bottom:0;">
        <div class="panel-head">
          <div>
            <h2>الأكثر تفاعلاً</h2>
            <p>بناءً على الطلبات والنقرات</p>
          </div>
        </div>
        ${topProducts.length ? topProducts.map(({ p, ordersCount, clicks }) => {
          const pct = Math.round(((ordersCount * 3 + clicks) / maxScore) * 100);
          return `
            <div class="rank-row">
              <div class="rank-row-head">
                <strong>${esc(p.title)}</strong>
                <span>${ordersCount} طلب • ${clicks} نقرة</span>
              </div>
              <div class="rank-bar"><i style="width:${Math.max(4, pct)}%;"></i></div>
            </div>
          `;
        }).join("") : `<p style="font-size:0.84rem;color:var(--ink-muted);">أضف منتجات لعرض الأداء.</p>`}
      </div>
    </div>

    <div class="panel">
      <div class="panel-head">
        <div>
          <h2>آخر الطلبات</h2>
          <p>أحدث 5 عمليات مسجلة</p>
        </div>
        <button type="button" class="btn btn-sm" id="ovViewAllOrders">عرض الكل</button>
      </div>
      ${state.orders.length ? state.orders.slice(0, 5).map((o) => `
        <div class="diag-item">
          <div>
            <strong>${esc(o.productName)}</strong>
            <span>${esc(o.userEmail)} • إيصال ${esc(o.receipt || "—")} • ${formatDate(o.createdAt)}</span>
          </div>
          <div style="display:flex;align-items:center;gap:8px;">
            ${statusPill(o.status)}
            <button type="button" class="btn btn-sm" data-ov-order="${esc(o.id)}">مراجعة</button>
          </div>
        </div>
      `).join("") : `<p style="font-size:0.86rem;color:var(--ink-muted);">لا توجد طلبات واردة بعد.</p>`}
    </div>
  `;

  on("ovGoHealthBtn", "click", () => navigateAdmin("settings"));
  on("ovExportPerfCardBtn", "click", exportPerformanceReportCard);
  mount.querySelectorAll("[data-del-restock]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      try {
        await deleteDoc(doc(db, "restock_alerts", btn.getAttribute("data-del-restock")));
        showToast("تم حذف التنبيه من القائمة");
      } catch {
        showToast("تعذر الحذف", "error");
      }
    });
  });
  on("qaAddProd", "click", () => openProductEditor(null));
  on("qaOrders", "click", () => { adm.ordStatusFilter = pending.length ? "قيد المراجعة" : "الكل"; navigateAdmin("orders"); });
  on("qaCms", "click", () => navigateAdmin("settings"));
  on("qaBackup", "click", exportJsonBackup);
  on("ovViewAllOrders", "click", () => navigateAdmin("orders"));
  mount.querySelectorAll("[data-ov-order]").forEach((btn) => {
    btn.addEventListener("click", () => {
      adm.ordStatusFilter = "الكل";
      navigateAdmin("orders");
    });
  });
}

/* =====================================================================
   2. إدارة المنتجات + العمليات الجماعية + المحرر المنقسم
   ===================================================================== */
function exportPerformanceReportCard() {
  const d = adm._latestInsights || { revenue: 0, completedCount: 0, growthTxt: "0%", topRevTitle: "—", topRevAmount: 0, forecastNext30: 0 };
  const c = document.createElement("canvas");
  c.width = 1080;
  c.height = 1080;
  const ctx = c.getContext("2d");

  const grad = ctx.createLinearGradient(0, 0, 1080, 1080);
  grad.addColorStop(0, "#0f172a");
  grad.addColorStop(1, "#2d1e5f");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 1080, 1080);

  ctx.fillStyle = "rgba(255,255,255,0.06)";
  roundRect(ctx, 56, 56, 968, 968, 40);
  ctx.fill();
  ctx.strokeStyle = "rgba(255, 209, 102, 0.45)";
  ctx.lineWidth = 3;
  ctx.stroke();

  ctx.textAlign = "center";
  ctx.fillStyle = "#ffd166";
  ctx.font = "700 34px 'IBM Plex Sans Arabic', sans-serif";
  ctx.fillText(state.settings.storeName || "متجر AMH", 540, 148);

  ctx.fillStyle = "#ffffff";
  ctx.font = "800 52px 'IBM Plex Sans Arabic', sans-serif";
  ctx.fillText("تقرير أداء المتجر", 540, 224);

  const cards = [
    { label: "إجمالي المبيعات المكتملة", val: fmtPrice(d.revenue), accent: "#34d399" },
    { label: "نمو المبيعات الأسبوعي", val: d.growthTxt, accent: "#ffd166" },
    { label: "المنتج الأكثر ربحية", val: `${String(d.topRevTitle).slice(0, 26)} (${fmtPrice(d.topRevAmount)})`, accent: "#93c5fd" },
    { label: "توقّع أرباح الشهر القادم", val: fmtPrice(d.forecastNext30), accent: "#ff6b4a" }
  ];

  cards.forEach((item, i) => {
    const y = 285 + i * 165;
    ctx.fillStyle = "rgba(15, 23, 42, 0.72)";
    roundRect(ctx, 110, y, 860, 138, 24);
    ctx.fill();
    ctx.strokeStyle = "rgba(148, 163, 184, 0.25)";
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.fillStyle = "#cbd5e1";
    ctx.font = "600 28px 'IBM Plex Sans Arabic', sans-serif";
    ctx.fillText(item.label, 540, y + 48);

    ctx.fillStyle = item.accent;
    ctx.font = "800 42px 'IBM Plex Sans Arabic', sans-serif";
    ctx.fillText(item.val, 540, y + 106);
  });

  ctx.fillStyle = "#94a3b8";
  ctx.font = "500 24px 'IBM Plex Sans Arabic', sans-serif";
  ctx.fillText(`تاريخ التقرير: ${new Intl.DateTimeFormat("ar-SA", { dateStyle: "medium" }).format(new Date())}`, 540, 986);

  const a = document.createElement("a");
  a.href = c.toDataURL("image/png");
  a.download = "AMH-Performance-Report.png";
  a.click();
  logAudit("تصدير بطاقة تقرير الأداء (PNG)");
  showToast("تم تحميل بطاقة تقرير الأداء (PNG)", "success");
}

function renderProductsList(mount) {
  const cats = ["الكل", ...new Set(state.products.map((p) => p.category).filter(Boolean))];
  const q = adm.prodSearch.toLowerCase();

  const filtered = state.products.filter((p) => {
    if (adm.prodCatFilter !== "الكل" && p.category !== adm.prodCatFilter) return false;
    if (adm.prodStatusFilter === "live" && p.hidden) return false;
    if (adm.prodStatusFilter === "draft" && !p.hidden) return false;
    if (q && !`${p.title || ""} ${p.category || ""}`.toLowerCase().includes(q)) return false;
    return true;
  });

  // تنظيف التحديدات لمنتجات غير موجودة
  for (const id of Array.from(adm.selectedProdIds)) {
    if (!state.products.some((p) => p.id === id)) adm.selectedProdIds.delete(id);
  }
  const selCount = adm.selectedProdIds.size;

  mount.innerHTML = `
    <div class="panel">
      <div class="table-toolbar">
        <div class="table-filters">
          <input type="search" id="admProdSearch" class="input" placeholder="ابحث عن منتج..." value="${esc(adm.prodSearch)}" />
          <select id="admProdCatFilter" class="select">
            ${cats.map((c) => `<option value="${esc(c)}" ${c === adm.prodCatFilter ? "selected" : ""}>${esc(c)}</option>`).join("")}
          </select>
          <select id="admProdStatusFilter" class="select">
            <option value="all" ${adm.prodStatusFilter === "all" ? "selected" : ""}>كل الحالات</option>
            <option value="live" ${adm.prodStatusFilter === "live" ? "selected" : ""}>معروض للعملاء</option>
            <option value="draft" ${adm.prodStatusFilter === "draft" ? "selected" : ""}>مسودة مخفية</option>
          </select>
        </div>
        <button type="button" class="btn btn-primary btn-sm" id="admAddProdBtn">+ إضافة منتج</button>
      </div>

      ${selCount > 0 ? `
        <div class="bulk-bar">
          <span>تم تحديد ${selCount} منتج</span>
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            <button type="button" class="btn btn-sm" id="bulkShowBtn">إظهار</button>
            <button type="button" class="btn btn-sm" id="bulkHideBtn">إخفاء</button>
            <button type="button" class="btn btn-sm btn-danger-soft" id="bulkDelBtn">حذف المحدد</button>
            <button type="button" class="btn btn-sm btn-ghost" id="bulkClearBtn">إلغاء</button>
          </div>
        </div>
      ` : ""}

      ${(() => {
        const lowStock = state.products.filter((p) => {
          const total = Array.isArray(p.licenseKeys) ? p.licenseKeys.length : 0;
          if (!total) return false;
          const free = p.licenseKeys.filter((k) => !k.used).length;
          return free < 3;
        });
        if (!lowStock.length) return "";
        return `
          <div class="low-stock-alert-bar">
            <span>⚠️ تنبيه مخزون الأكواد: يوجد ${lowStock.length} منتج(ات) أقل من 3 أكواد تفعيل متاحة (${lowStock.map((x) => esc(x.title)).slice(0, 3).join("، ")})</span>
          </div>
        `;
      })()}

      <div class="prod-list">
        ${filtered.length ? filtered.map((p) => {
          const gal = getGallery(p);
          const freeKeys = Array.isArray(p.licenseKeys) ? p.licenseKeys.filter((k) => !k.used).length : 0;
          const url = `${window.location.origin}${window.location.pathname}?product=${encodeURIComponent(p.id)}`;
          return `
            <div class="prod-row">
              <input type="checkbox" data-sel-prod="${esc(p.id)}" ${adm.selectedProdIds.has(p.id) ? "checked" : ""} aria-label="تحديد ${esc(p.title)}" />
              ${gal[0] ? `<img src="${esc(gal[0])}" class="prod-thumb" alt="" />` : `<div class="prod-thumb-ph">AMH</div>`}
              <div class="prod-main">
                <strong>
                  ${p.pinned ? `<span class="badge badge-accent">مثبت</span>` : ""}
                  <span>${esc(p.title)}</span>
                  <span class="badge ${p.hidden ? "badge-neutral" : "badge-success"}">${p.hidden ? "مسودة" : "معروض"}</span>
                </strong>
                <div class="prod-sub">
                  <span>${esc(p.category || "عام")}</span>
                  <span>${fmtPrice(p.price)}</span>
                  <span>${Number(p.clicks) || 0} نقرة</span>
                  ${gal.length > 1 ? `<span>${gal.length} صور</span>` : ""}
                  ${freeKeys ? `<span>${freeKeys} كود متاح</span>` : ""}
                </div>
              </div>
              <div class="prod-actions">
                <button type="button" class="btn btn-sm btn-ghost" data-pin-prod="${esc(p.id)}" title="${p.pinned ? "إلغاء التثبيت" : "تثبيت بالأعلى"}">${p.pinned ? "★" : "☆"}</button>
                <button type="button" class="btn btn-sm" data-vis-prod="${esc(p.id)}">${p.hidden ? "نشر" : "إخفاء"}</button>
                <button type="button" class="btn btn-sm" data-poster-prod="${esc(p.id)}">بوستر</button>
                <button type="button" class="btn btn-sm btn-ghost" data-link-prod="${esc(url)}" title="نسخ رابط المنتج">رابط</button>
                <button type="button" class="btn btn-sm btn-ghost" data-dup-prod="${esc(p.id)}" title="تكرار المنتج">تكرار</button>
                <button type="button" class="btn btn-sm btn-primary" data-edit-prod="${esc(p.id)}">تعديل</button>
                <button type="button" class="btn btn-sm btn-danger-soft" data-del-prod="${esc(p.id)}">حذف</button>
              </div>
            </div>
          `;
        }).join("") : `
          <div class="empty-state" style="padding:36px 16px;">
            <h3>لا توجد منتجات مطابقة</h3>
            <p>أضف أول منتج رقمي ليظهر مباشرة في المتجر.</p>
          </div>
        `}
      </div>
    </div>
  `;

  on("admProdSearch", "input", (e) => {
    adm.prodSearch = e.target.value;
    const pos = e.target.selectionStart;
    renderProductsList(mount);
    const inp = $("admProdSearch");
    if (inp) { inp.focus(); try { inp.setSelectionRange(pos, pos); } catch {} }
  });
  on("admProdCatFilter", "change", (e) => { adm.prodCatFilter = e.target.value; renderProductsList(mount); });
  on("admProdStatusFilter", "change", (e) => { adm.prodStatusFilter = e.target.value; renderProductsList(mount); });
  on("admAddProdBtn", "click", () => openProductEditor(null));

  mount.querySelectorAll("[data-sel-prod]").forEach((cb) => {
    cb.addEventListener("change", () => {
      const id = cb.getAttribute("data-sel-prod");
      if (cb.checked) adm.selectedProdIds.add(id);
      else adm.selectedProdIds.delete(id);
      renderProductsList(mount);
    });
  });

  on("bulkClearBtn", "click", () => { adm.selectedProdIds.clear(); renderProductsList(mount); });
  on("bulkShowBtn", "click", async () => {
    const ids = Array.from(adm.selectedProdIds);
    await Promise.all(ids.map((id) => updateDoc(doc(db, "products", id), { hidden: false }).catch(() => {})));
    adm.selectedProdIds.clear();
    logAudit(`إظهار ${ids.length} منتج بشكل جماعي`);
    showToast(`تم نشر ${ids.length} منتج`, "success");
    renderProductsList(mount);
  });
  on("bulkHideBtn", "click", async () => {
    const ids = Array.from(adm.selectedProdIds);
    await Promise.all(ids.map((id) => updateDoc(doc(db, "products", id), { hidden: true }).catch(() => {})));
    adm.selectedProdIds.clear();
    logAudit(`إخفاء ${ids.length} منتج بشكل جماعي`);
    showToast(`تم إخفاء ${ids.length} منتج`, "success");
    renderProductsList(mount);
  });
  on("bulkDelBtn", "click", async () => {
    const ids = Array.from(adm.selectedProdIds);
    const ok = await confirmDialog({
      title: "حذف المنتجات المحددة",
      message: `سيتم حذف ${ids.length} منتج نهائياً من قاعدة البيانات.`,
      okLabel: "حذف نهائي"
    });
    if (!ok) return;
    await Promise.all(ids.map((id) => deleteDoc(doc(db, "products", id)).catch(() => {})));
    adm.selectedProdIds.clear();
    logAudit(`حذف ${ids.length} منتج بشكل جماعي`);
    showToast("تم حذف المنتجات المحددة", "success");
  });

  mount.querySelectorAll("[data-pin-prod]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const p = state.products.find((x) => x.id === btn.getAttribute("data-pin-prod"));
      if (!p) return;
      await updateDoc(doc(db, "products", p.id), { pinned: !p.pinned });
      logAudit(`${p.pinned ? "إلغاء تثبيت" : "تثبيت"} المنتج: ${p.title}`);
      showToast(p.pinned ? "تم إلغاء التثبيت" : "تم تثبيت المنتج في الأعلى", "success");
    });
  });

  mount.querySelectorAll("[data-vis-prod]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const p = state.products.find((x) => x.id === btn.getAttribute("data-vis-prod"));
      if (!p) return;
      await updateDoc(doc(db, "products", p.id), { hidden: !p.hidden });
      logAudit(`${p.hidden ? "نشر" : "إخفاء"} المنتج: ${p.title}`);
      showToast(p.hidden ? "المنتج الآن معروض للعملاء" : "تم حفظ المنتج كمسودة مخفية", "success");
    });
  });

  mount.querySelectorAll("[data-poster-prod]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const p = state.products.find((x) => x.id === btn.getAttribute("data-poster-prod"));
      if (p) openPosterModal(p);
    });
  });

  mount.querySelectorAll("[data-link-prod]").forEach((btn) => {
    btn.addEventListener("click", () => copyText(btn.getAttribute("data-link-prod"), "تم نسخ الرابط المباشر"));
  });

  mount.querySelectorAll("[data-dup-prod]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const p = state.products.find((x) => x.id === btn.getAttribute("data-dup-prod"));
      if (p) openProductEditor(p, true);
    });
  });

  mount.querySelectorAll("[data-edit-prod]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const p = state.products.find((x) => x.id === btn.getAttribute("data-edit-prod"));
      if (p) openProductEditor(p, false);
    });
  });

  mount.querySelectorAll("[data-del-prod]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const p = state.products.find((x) => x.id === btn.getAttribute("data-del-prod"));
      if (!p) return;
      const ok = await confirmDialog({
        title: "حذف المنتج",
        message: `هل تريد حذف «${p.title}» نهائياً؟`,
        okLabel: "حذف نهائي"
      });
      if (!ok) return;
      await deleteDoc(doc(db, "products", p.id));
      logAudit(`حذف المنتج: ${p.title}`);
      showToast("تم حذف المنتج", "success");
    });
  });
}

function openProductEditor(p, asDuplicate = false) {
  adm.section = "products";
  adm.editorOpen = true;
  adm.editingId = p && !asDuplicate ? p.id : "";
  adm.draftGallery = p ? [...getGallery(p)] : [];
  adm.draftKeys = p && !asDuplicate && Array.isArray(p.licenseKeys) ? p.licenseKeys.map((k) => ({ ...k })) : [];
  adm.draftBundleIds = p && Array.isArray(p.bundleItemIds) ? [...p.bundleItemIds] : [];
  adm._editorInit = p ? {
    title: asDuplicate ? `${p.title} (نسخة)` : (p.title || ""),
    category: p.category || "",
    badge: p.badge || "",
    price: p.price ?? "",
    oldPrice: p.oldPrice ?? "",
    description: p.description || "",
    fullDescription: p.fullDescription || "",
    paylink: p.paylink || "",
    demoUrl: p.demoUrl || "",
    defaultDeliveryLink: p.defaultDeliveryLink || "",
    fileFormat: p.fileFormat || "",
    compatibility: p.compatibility || "",
    deliveryNote: p.deliveryNote || "",
    isBundle: Boolean(p.isBundle),
    pairedProductId: p.pairedProductId || "",
    pairedDiscountPct: Number(p.pairedDiscountPct) || 0,
    salesCountBoost: Number(p.salesCountBoost) || 0,
    hideSalesBadge: Boolean(p.hideSalesBadge),
    pinned: Boolean(p.pinned),
    hidden: Boolean(p.hidden)
  } : {
    title: "", category: "", badge: "", price: "", oldPrice: "",
    description: "", fullDescription: "", paylink: "", demoUrl: "",
    defaultDeliveryLink: "", fileFormat: "", compatibility: "الجوال والآيباد والكمبيوتر",
    deliveryNote: "تسليم رقمي فوري", isBundle: false, pairedProductId: "", pairedDiscountPct: 0, salesCountBoost: 0, hideSalesBadge: false, pinned: false, hidden: false
  };
  updateNavCounters();
  renderProductEditor($("adminSectionMount"));
  window.scrollTo({ top: 0, behavior: "instant" });
}

function renderProductEditor(mount) {
  const d = adm._editorInit || {};
  const existingCats = [...new Set(state.products.map((p) => p.category).filter(Boolean))];

  mount.innerHTML = `
    <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-bottom:16px;">
      <button type="button" class="btn btn-sm" id="edBackBtn">→ رجوع لقائمة المنتجات</button>
      <div style="display:flex;gap:8px;">
        <button type="button" class="btn btn-sm" id="edCancelBtn">إلغاء</button>
        <button type="button" class="btn btn-primary btn-sm" id="edSaveTopBtn">${adm.editingId ? "حفظ التعديلات" : "نشر المنتج"}</button>
      </div>
    </div>

    <div class="editor-grid">
      <div>
        <form id="proProductForm" novalidate>
          <!-- المعلومات الأساسية -->
          <div class="panel">
            <div class="panel-head"><h2>المعلومات الأساسية</h2></div>
            <div class="field">
              <label for="edTitle">اسم المنتج *</label>
              <input type="text" id="edTitle" class="input" required value="${esc(d.title)}" placeholder="مثال: باقة الألعاب الجماعية" />
            </div>
            <div class="form-grid-2">
              <div class="field">
                <label for="edCategory">التصنيف *</label>
                <input type="text" id="edCategory" class="input" list="catsDatalist" required value="${esc(d.category)}" placeholder="ملخصات / ألعاب" />
                <datalist id="catsDatalist">${existingCats.map((c) => `<option value="${esc(c)}"></option>`).join("")}</datalist>
              </div>
              <div class="field">
                <label for="edBadge">شارة اختيارية</label>
                <input type="text" id="edBadge" class="input" value="${esc(d.badge)}" placeholder="الأكثر مبيعاً" />
                <div class="preset-chips">
                  <button type="button" class="preset-chip" data-badge-set="">بدون</button>
                  <button type="button" class="preset-chip" data-badge-set="جديد">جديد</button>
                  <button type="button" class="preset-chip" data-badge-set="الأكثر مبيعاً">الأكثر مبيعاً</button>
                  <button type="button" class="preset-chip" data-badge-set="باقة">باقة</button>
                </div>
              </div>
            </div>
            <div class="field">
              <label for="edDesc">وصف مختصر (يظهر في بطاقة المتجر) *</label>
              <textarea id="edDesc" class="textarea" rows="2" required placeholder="ملخص سريع واضح يوضح قيمة المنتج...">${esc(d.description)}</textarea>
            </div>
            <div class="field">
              <label for="edFullDesc">تفاصيل ومحتويات المنتج (تظهر داخل نافذة المنتج)</label>
              <textarea id="edFullDesc" class="textarea" rows="4" placeholder="اذكر عدد الصفحات أو الجولات، مميزات المنتج، إلخ...">${esc(d.fullDescription)}</textarea>
            </div>
            <div class="form-grid-3">
              <div class="field">
                <label for="edFormat">صيغة الملف</label>
                <input type="text" id="edFormat" class="input" value="${esc(d.fileFormat)}" placeholder="PDF / HTML" />
              </div>
              <div class="field">
                <label for="edCompat">التوافق</label>
                <input type="text" id="edCompat" class="input" value="${esc(d.compatibility)}" placeholder="جوال وآيباد" />
              </div>
              <div class="field">
                <label for="edDelNote">ملاحظة التسليم</label>
                <input type="text" id="edDelNote" class="input" value="${esc(d.deliveryNote)}" placeholder="فوري" />
              </div>
            </div>
          </div>

          <!-- الصور والمعرض -->
          <div class="panel">
            <div class="panel-head">
              <div>
                <h2>صور المنتج والمعرض</h2>
                <p>اختر صورة أو عدة صور من الاستوديو — تُضغط تلقائياً بأعلى وضوح مناسب</p>
              </div>
            </div>
            <label class="dropzone" id="edDropzone" for="edImageFiles">
              <strong>اضغط لاختيار صور من جهازك (يمكن تحديد أكثر من صورة)</strong>
              <small>أول صورة تُستخدم كغلاف رئيسي للمنتج</small>
              <input type="file" id="edImageFiles" accept="image/*" multiple class="hidden" />
            </label>
            <div style="display:flex;gap:8px;margin-top:10px;">
              <input type="url" id="edExternalImg" class="input" placeholder="أو أضف رابط صورة خارجي https://..." style="min-height:38px;" />
              <button type="button" class="btn btn-sm" id="edAddExtImgBtn">إضافة</button>
            </div>
            <div id="edGalleryWrap" class="gallery-grid"></div>
            <div class="weight-meter">
              <div class="weight-meter-head"><span>حجم الصور داخل قاعدة البيانات</span><span id="edWeightText">0 KB / 750 KB</span></div>
              <div class="weight-track"><div class="weight-fill" id="edWeightFill" style="width:0%;"></div></div>
            </div>
          </div>

          <!-- السعر والروابط والتسليم التلقائي -->
          <div class="panel">
            <div class="panel-head"><h2>السعر وروابط الدفع والتسليم</h2></div>
            <div class="form-grid-2">
              <div class="field">
                <label for="edPrice">السعر (ريال) *</label>
                <input type="number" id="edPrice" class="input" min="0" required value="${esc(d.price ?? "")}" placeholder="39 (أو 0 للمجاني)" />
              </div>
              <div class="field">
                <label for="edOldPrice">
                  <span>السعر قبل الخصم (اختياري)</span>
                  <span class="field-hint" id="edDiscCalc"></span>
                </label>
                <input type="number" id="edOldPrice" class="input" min="1" value="${esc(d.oldPrice)}" placeholder="60" />
              </div>
            </div>
            <div class="field">
              <label for="edPaylink">رابط الدفع (Paylink) *</label>
              <input type="url" id="edPaylink" class="input" value="${esc(d.paylink)}" placeholder="https://paylink.sa/... (اتركه فارغاً للمنتج المجاني)" style="direction:ltr;text-align:left;" />
            </div>
            <!-- عداد العرض المؤقت (تفعيل وإلغاء وقت ما تبي - V41) -->
            <div style="margin-bottom:14px;padding:12px;border:1px solid var(--border);border-radius:var(--radius-sm);background:var(--surface-subtle);">
              <label class="switch-row" style="padding:0;border:none;background:transparent;">
                <span class="switch-text"><strong>⏱ تفعيل عداد العرض المؤقت (Flash Sale)</strong><small>يمكنك تشغيله أو إلغاؤه لهذا المنتج في أي وقت</small></span>
                <span class="switch"><input type="checkbox" id="edFlashSaleEnabled" ${d.flashSaleEnabled ? "checked" : ""} /><span class="switch-track"></span></span>
              </label>
              <div id="edFlashSaleWrap" class="${d.flashSaleEnabled ? "" : "hidden"}" style="margin-top:10px;">
                <label for="edFlashSaleEndsAt" style="font-size:0.78rem;font-weight:600;color:var(--ink-secondary);display:block;margin-bottom:5px;">وقت انتهاء العرض</label>
                <input type="datetime-local" id="edFlashSaleEndsAt" class="input" style="direction:ltr;text-align:left;min-height:38px;" value="${d.flashSaleEndsAt ? new Date(Number(d.flashSaleEndsAt) - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16) : ""}" />
              </div>
            </div>

            <div class="field">
              <label for="edDefaultDelivery">رابط التسليم الافتراضي (للتعبئة التلقائية عند اعتماد الطلبات)</label>
              <input type="url" id="edDefaultDelivery" class="input" value="${esc(d.defaultDeliveryLink)}" placeholder="https://drive.google.com/..." style="direction:ltr;text-align:left;" />
            </div>
            <div class="field">
              <label for="edDemoUrl">رابط نسخة تجريبية مجانية (اختياري)</label>
              <input type="url" id="edDemoUrl" class="input" value="${esc(d.demoUrl)}" placeholder="https://..." style="direction:ltr;text-align:left;" />
            </div>
          </div>

          <!-- باقة منتجات (Bundle) -->
          <div class="panel">
            <div class="panel-head">
              <div>
                <h2>باقة منتجات (Bundle)</h2>
                <p>اجمع عدة منتجات في عرض واحد ليظهر للعميل محتوى الباقة والتوفير</p>
              </div>
            </div>
            <label class="switch-row">
              <span class="switch-text"><strong>تفعيل كباقة تجمع عدة منتجات</strong><small>يُحسب السعر الأصلي المجمّع تلقائياً من المنتجات المختارة</small></span>
              <span class="switch"><input type="checkbox" id="edIsBundle" ${d.isBundle ? "checked" : ""} /><span class="switch-track"></span></span>
            </label>
            <div id="edBundleWrap" class="${d.isBundle ? "" : "hidden"}">
              <div id="edBundlePicker" class="bundle-picker"></div>
            </div>

            <div style="margin-top:14px;padding-top:14px;border-top:1px dashed var(--border);">
              <strong style="display:block;font-size:0.86rem;margin-bottom:4px;">حزمة «اشترِ معاً ووفّر» في صفحة المنتج (اختياري)</strong>
              <p style="font-size:0.77rem;color:var(--ink-muted);margin-bottom:10px;">اربط هذا المنتج بمنتج ثانٍ بخصم تلقائي عند إضافتهما معاً للسلة</p>
              <div class="form-grid-2">
                <div class="field" style="margin-bottom:0;">
                  <label for="edPairedProd">المنتج المكمّل</label>
                  <select id="edPairedProd" class="select">
                    <option value="">بدون ربط</option>
                    ${state.products.filter((x) => x.id !== adm.editingId).map((x) => `<option value="${esc(x.id)}" ${d.pairedProductId === x.id ? "selected" : ""}>${esc(x.title)} (${fmtPrice(x.price)})</option>`).join("")}
                  </select>
                </div>
                <div class="field" style="margin-bottom:0;">
                  <label for="edPairedPct">نسبة خصم الحزمة (%)</label>
                  <input type="number" id="edPairedPct" class="input" min="0" max="80" value="${esc(d.pairedDiscountPct ?? 0)}" placeholder="مثال: 20" />
                </div>
              </div>
            </div>
          </div>

          <!-- مخزن أكواد التفعيل الفردية -->
          <div class="panel">
            <div class="panel-head">
              <div>
                <h2>أكواد التفعيل الفردية (اختياري)</h2>
                <p>عند اعتماد طلب بدون رابط يدوي، يُسحب أول كود متاح تلقائياً للعميل</p>
              </div>
            </div>
            <div style="display:flex;gap:8px;align-items:flex-start;">
              <textarea id="edNewKeys" class="textarea" rows="2" placeholder="اكتب كل كود في سطر أو افصلها بفاصلة (,)" style="direction:ltr;text-align:left;"></textarea>
              <button type="button" class="btn btn-sm" id="edAddKeysBtn" style="min-height:42px;">إضافة</button>
            </div>
            <div id="edKeysList" class="keys-list"></div>
          </div>

          <!-- التوثيق الاجتماعي (عدد مرات الشراء) -->
          <div class="panel">
            <div class="panel-head">
              <div>
                <h2>شارة عدد مرات الشراء (التوثيق الاجتماعي)</h2>
                <p>تظهر للعملاء كـ «تم التسليم لـ X عميل» لزيادة الثقة في البداية</p>
              </div>
            </div>
            <div class="field">
              <label for="edSalesBoost">
                <span>عدد مرات الشراء الإضافي / المبدئي</span>
                <span class="field-hint">يُضاف تلقائياً فوق الطلبات الحقيقية (0 = الحقيقي فقط)</span>
              </label>
              <input type="number" id="edSalesBoost" class="input" min="0" value="${esc(d.salesCountBoost ?? 0)}" placeholder="مثال: 18" />
            </div>
            <label class="switch-row">
              <span class="switch-text"><strong>إخفاء شارة المبيعات لهذا المنتج فقط</strong><small>يمكنك إخفاؤها عن منتج محدد حتى لو كانت مفعّلة للمتجر</small></span>
              <span class="switch"><input type="checkbox" id="edHideSalesBadge" ${d.hideSalesBadge ? "checked" : ""} /><span class="switch-track"></span></span>
            </label>
          </div>

          <!-- خيارات الظهور -->
          <div class="panel">
            <div style="display:flex;flex-direction:column;gap:10px;">
              <label class="switch-row">
                <span class="switch-text"><strong>تثبيت في أعلى المتجر</strong><small>يظهر هذا المنتج قبل غيره في الصفحة الرئيسية</small></span>
                <span class="switch"><input type="checkbox" id="edPinned" ${d.pinned ? "checked" : ""} /><span class="switch-track"></span></span>
              </label>
              <label class="switch-row">
                <span class="switch-text"><strong>حفظ كمسودة (مخفي عن العملاء)</strong><small>يمكنك تجهيزه الآن ونشره لاحقاً بضغطة زر</small></span>
                <span class="switch"><input type="checkbox" id="edHidden" ${d.hidden ? "checked" : ""} /><span class="switch-track"></span></span>
              </label>
            </div>
          </div>

          <div style="display:flex;gap:8px;">
            <button type="submit" class="btn btn-primary btn-lg" id="edSubmitBtn" style="flex:1;">${adm.editingId ? "حفظ التعديلات" : "نشر المنتج الآن"}</button>
            <button type="button" class="btn btn-lg" id="edCancelBotBtn">إلغاء</button>
          </div>
        </form>
      </div>

      <!-- معاينة حية لبطاقة المنتج -->
      <div class="editor-preview-sticky">
        <div class="preview-caption">
          <span>معاينة بطاقة المتجر</span>
          <span class="badge badge-neutral">مباشر</span>
        </div>
        <div id="edLivePreviewCard"></div>
      </div>
    </div>
  `;

  const closeEd = () => { adm.editorOpen = false; adm.editingId = ""; renderCurrentSection(); };
  on("edBackBtn", "click", closeEd);
  on("edCancelBtn", "click", closeEd);
  on("edCancelBotBtn", "click", closeEd);
  on("edSaveTopBtn", "click", () => $("proProductForm")?.requestSubmit());

  mount.querySelectorAll("[data-badge-set]").forEach((btn) => {
    btn.addEventListener("click", () => {
      if ($("edBadge")) $("edBadge").value = btn.getAttribute("data-badge-set");
      updateEditorPreview();
    });
  });

  // رفع عدة صور مع الضغط
  const handleFiles = async (fileList) => {
    const files = Array.from(fileList || []).filter((f) => f.type.startsWith("image/"));
    if (!files.length) return;
    showToast("جاري ضغط وتجهيز الصور...", "info");
    for (const file of files) {
      if (adm.draftGallery.length >= 6) {
        showToast("الحد الأقصى 6 صور للمنتج الواحد", "error");
        break;
      }
      try {
        const compressed = await compressImage(file, { maxWidth: 880, quality: 0.76, maxChars: 220000 });
        if (bytesOfDraftImages() + compressed.length > MAX_DOC_BYTES) {
          showToast("تجاوزت الحد الآمن لحجم صور المنتج، احذف صورة أو اختر صورة أصغر", "error");
          break;
        }
        adm.draftGallery.push(compressed);
      } catch {
        showToast(`تعذر معالجة: ${file.name}`, "error");
      }
    }
    renderEditorGallery();
    updateEditorPreview();
  };

  on("edImageFiles", "change", (e) => { handleFiles(e.target.files); e.target.value = ""; });
  const dz = $("edDropzone");
  if (dz) {
    dz.addEventListener("dragover", (e) => { e.preventDefault(); dz.classList.add("dragover"); });
    dz.addEventListener("dragleave", () => dz.classList.remove("dragover"));
    dz.addEventListener("drop", (e) => {
      e.preventDefault();
      dz.classList.remove("dragover");
      handleFiles(e.dataTransfer?.files);
    });
  }

  on("edAddExtImgBtn", "click", () => {
    const url = safeUrl($("edExternalImg")?.value, false);
    if (!url) return showToast("أدخل رابط صورة صحيح يبدأ بـ https://", "error");
    adm.draftGallery.push(url);
    $("edExternalImg").value = "";
    renderEditorGallery();
    updateEditorPreview();
  });

  // أكواد التفعيل
  on("edAddKeysBtn", "click", () => {
    const raw = $("edNewKeys")?.value || "";
    const parts = raw.split(/[\n,]+/).map((x) => x.trim()).filter(Boolean);
    if (!parts.length) return;
    parts.forEach((code) => {
      if (!adm.draftKeys.some((k) => k.code === code)) adm.draftKeys.push({ code, used: false });
    });
    $("edNewKeys").value = "";
    renderEditorKeys();
    showToast(`تمت إضافة ${parts.length} كود`, "success");
  });

  // ربط التحديث الحي للمعاينة
  ["edTitle", "edCategory", "edBadge", "edDesc", "edPrice", "edOldPrice", "edPaylink", "edSalesBoost"].forEach((id) => {
    on(id, "input", updateEditorPreview);
  });

  on("edFlashSaleEnabled", "change", (e) => {
    $("edFlashSaleWrap")?.classList.toggle("hidden", !e.target.checked);
  });
  on("proProductForm", "submit", saveEditorProduct);

  on("edHideSalesBadge", "change", updateEditorPreview);

  on("edIsBundle", "change", (e) => {
    $("edBundleWrap")?.classList.toggle("hidden", !e.target.checked);
    renderEditorBundlePicker();
  });

  renderEditorGallery();
  renderEditorKeys();
  renderEditorBundlePicker();
  updateEditorPreview();
}

function renderEditorBundlePicker() {
  const wrap = $("edBundlePicker");
  if (!wrap) return;
  const candidates = state.products.filter((p) => p.id !== adm.editingId && !p.isBundle);
  if (!candidates.length) {
    wrap.innerHTML = `<span style="font-size:0.8rem;color:var(--ink-muted);padding:6px;">أضف منتجات فردية أولاً لتتمكن من تجميعها في باقة.</span>`;
    return;
  }
  wrap.innerHTML = candidates.map((p) => `
    <label class="bundle-pick-row">
      <span style="display:flex;align-items:center;gap:8px;">
        <input type="checkbox" data-bundle-pick="${esc(p.id)}" ${adm.draftBundleIds.includes(p.id) ? "checked" : ""} />
        <span>${esc(p.title)}</span>
      </span>
      <span style="color:var(--ink-muted);font-size:0.78rem;">${fmtPrice(p.price)}</span>
    </label>
  `).join("");
  wrap.querySelectorAll("[data-bundle-pick]").forEach((cb) => {
    cb.addEventListener("change", () => {
      const id = cb.getAttribute("data-bundle-pick");
      if (cb.checked) { if (!adm.draftBundleIds.includes(id)) adm.draftBundleIds.push(id); }
      else { adm.draftBundleIds = adm.draftBundleIds.filter((x) => x !== id); }
      const sumOld = adm.draftBundleIds.reduce((s, pid) => {
        const prod = state.products.find((x) => x.id === pid);
        return s + (Number(prod?.price) || 0);
      }, 0);
      if (sumOld > 0 && $("edOldPrice")) { $("edOldPrice").value = String(sumOld); updateEditorPreview(); }
    });
  });
}

function renderEditorGallery() {
  const wrap = $("edGalleryWrap");
  if (wrap) {
    wrap.innerHTML = adm.draftGallery.map((src, i) => `
      <div class="gal-tile">
        ${i === 0 ? `<span class="gal-cover-tag">غلاف</span>` : ""}
        <img src="${esc(src)}" alt="صورة ${i + 1}" />
        <div class="gal-tile-bar">
          ${i > 0 ? `<button type="button" data-gal-cover="${i}">غلاف</button>` : `<span style="font-size:0.68rem;color:var(--ink-muted);">رئيسية</span>`}
          <button type="button" data-gal-del="${i}" style="color:var(--danger);">حذف</button>
        </div>
      </div>
    `).join("");
    wrap.querySelectorAll("[data-gal-cover]").forEach((b) => {
      b.addEventListener("click", () => {
        const i = Number(b.getAttribute("data-gal-cover"));
        const [item] = adm.draftGallery.splice(i, 1);
        adm.draftGallery.unshift(item);
        renderEditorGallery();
        updateEditorPreview();
      });
    });
    wrap.querySelectorAll("[data-gal-del]").forEach((b) => {
      b.addEventListener("click", () => {
        const i = Number(b.getAttribute("data-gal-del"));
        adm.draftGallery.splice(i, 1);
        renderEditorGallery();
        updateEditorPreview();
      });
    });
  }

  const kb = Math.round((bytesOfDraftImages() * 3) / 4 / 1024);
  const maxKb = Math.round(MAX_DOC_BYTES / 1024);
  const pct = Math.min(100, Math.round((bytesOfDraftImages() / MAX_DOC_BYTES) * 100));
  if ($("edWeightText")) $("edWeightText").textContent = `${kb} KB / ${maxKb} KB`;
  const fill = $("edWeightFill");
  if (fill) {
    fill.style.width = `${pct}%`;
    fill.classList.toggle("is-warn", pct >= 70 && pct < 92);
    fill.classList.toggle("is-over", pct >= 92);
  }
}

function renderEditorKeys() {
  const el = $("edKeysList");
  if (!el) return;
  if (!adm.draftKeys.length) {
    el.innerHTML = `<span style="font-size:0.78rem;color:var(--ink-muted);">لا توجد أكواد محفوظة لهذا المنتج.</span>`;
    return;
  }
  el.innerHTML = adm.draftKeys.map((k, i) => `
    <span class="key-chip ${k.used ? "used" : ""}">
      ${esc(k.code)}
      ${!k.used ? `<button type="button" data-del-key="${i}" title="إزالة">×</button>` : ""}
    </span>
  `).join("");
  el.querySelectorAll("[data-del-key]").forEach((btn) => {
    btn.addEventListener("click", () => {
      adm.draftKeys.splice(Number(btn.getAttribute("data-del-key")), 1);
      renderEditorKeys();
    });
  });
}

function updateEditorPreview() {
  const title = $("edTitle")?.value.trim() || "اسم المنتج";
  const cat = $("edCategory")?.value.trim() || "التصنيف";
  const badge = $("edBadge")?.value.trim() || "";
  const desc = $("edDesc")?.value.trim() || "وصف المنتج المختصر سيظهر هنا للعملاء بشكل واضح ومرتب.";
  const price = Number($("edPrice")?.value) || 0;
  const oldPrice = Number($("edOldPrice")?.value) || 0;
  const disc = oldPrice > price && price > 0 ? Math.round(((oldPrice - price) / oldPrice) * 100) : 0;
  const img = adm.draftGallery[0] || "";

  if ($("edDiscCalc")) {
    $("edDiscCalc").textContent = disc ? `خصم ${disc}%` : "";
  }

  const card = $("edLivePreviewCard");
  if (!card) return;
  card.innerHTML = `
    <article class="product-card" style="transform:none;">
      <div class="product-media">
        ${img ? `<img src="${esc(img)}" alt="" />` : `<div class="media-placeholder"><strong>AMH</strong><span>${esc(cat)}</span></div>`}
        <div class="media-badges">
          <div>${badge ? `<span class="badge">${esc(badge)}</span>` : ""}</div>
          <div>${disc ? `<span class="badge is-discount">-${disc}%</span>` : ""}</div>
        </div>
      </div>
      <div class="product-body">
        <div class="product-meta-top"><span class="product-cat">${esc(cat)}</span></div>
        <h3 class="product-title">${esc(title)}</h3>
        ${(() => {
          const boostVal = Math.max(0, Number($("edSalesBoost")?.value) || 0);
          const hideIt = Boolean($("edHideSalesBadge")?.checked);
          const curProd = adm.editingId ? state.products.find((x) => x.id === adm.editingId) : null;
          const realSales = curProd ? state.orders.filter((o) => o.status === "مكتمل" && (o.productId === curProd.id || o.productName === curProd.title)).length : 0;
          const totalSales = realSales + boostVal;
          if (state.settings.showSalesProof === false || hideIt || totalSales <= 0) return "";
          return `<div class="sales-proof-badge">✓ تم التسليم لـ <strong>${totalSales.toLocaleString("en-US")}</strong> عميل</div>`;
        })()}
        <p class="product-desc">${esc(desc)}</p>
        <div class="product-footer">
          <div class="price-block">
            ${oldPrice > price ? `<span class="price-old">${fmtPrice(oldPrice)}</span>` : ""}
            <span class="price-now">${Math.round(price).toLocaleString("en-US")}<small> ريال</small></span>
          </div>
          <span class="btn btn-primary btn-sm" style="pointer-events:none;">شراء الآن</span>
        </div>
      </div>
    </article>
  `;
}

async function saveEditorProduct(e) {
  e.preventDefault();
  const title = $("edTitle")?.value.trim() || "";
  const category = $("edCategory")?.value.trim() || "";
  const description = $("edDesc")?.value.trim() || "";
  const price = Number($("edPrice")?.value);
  const oldPriceRaw = $("edOldPrice")?.value;
  const oldPrice = oldPriceRaw ? Number(oldPriceRaw) : null;
  const paylink = $("edPaylink")?.value.trim() || "";

  if (!title || !category || !description || Number.isNaN(price) || price < 0) {
    return showToast("أكمل الحقول المطلوبة (الاسم، التصنيف، الوصف، السعر)", "error");
  }
  if (price > 0 && !safeUrl(paylink, false)) {
    $("edPaylink")?.classList.add("is-invalid");
    return showToast("أدخل رابط دفع Paylink صحيح يبدأ بـ https:// (أو اجعل السعر 0 للمنتج المجاني)", "error");
  }
  $("edPaylink")?.classList.remove("is-invalid");

  if (bytesOfDraftImages() > 850 * 1024) {
    return showToast("حجم الصور أكبر من الحد المسموح، احذف إحدى الصور", "error");
  }

  const data = {
    title,
    category,
    badge: $("edBadge")?.value.trim() || "",
    description,
    fullDescription: $("edFullDesc")?.value.trim() || "",
    fileFormat: $("edFormat")?.value.trim() || "",
    compatibility: $("edCompat")?.value.trim() || "",
    deliveryNote: $("edDelNote")?.value.trim() || "",
    price,
    oldPrice,
    paylink,
    defaultDeliveryLink: $("edDefaultDelivery")?.value.trim() || "",
    demoUrl: $("edDemoUrl")?.value.trim() || "",
    flashSaleEnabled: Boolean($("edFlashSaleEnabled")?.checked),
    flashSaleEndsAt: Boolean($("edFlashSaleEnabled")?.checked) && $("edFlashSaleEndsAt")?.value
      ? new Date($("edFlashSaleEndsAt").value).getTime()
      : 0,
    image: adm.draftGallery[0] || "",
    gallery: [...adm.draftGallery],
    licenseKeys: [...adm.draftKeys],
    isBundle: Boolean($("edIsBundle")?.checked),
    bundleItemIds: Boolean($("edIsBundle")?.checked) ? [...adm.draftBundleIds] : [],
    pairedProductId: $("edPairedProd")?.value || "",
    pairedDiscountPct: Math.min(80, Math.max(0, Number($("edPairedPct")?.value) || 0)),
    salesCountBoost: Math.max(0, Number($("edSalesBoost")?.value) || 0),
    hideSalesBadge: Boolean($("edHideSalesBadge")?.checked),
    pinned: Boolean($("edPinned")?.checked),
    hidden: Boolean($("edHidden")?.checked)
  };

  const b1 = $("edSubmitBtn");
  const b2 = $("edSaveTopBtn");
  if (b1) { b1.disabled = true; b1.textContent = "جاري الحفظ..."; }
  if (b2) b2.disabled = true;

  try {
    if (adm.editingId) {
      await updateDoc(doc(db, "products", adm.editingId), data);
      logAudit(`تعديل المنتج: ${title}`);
      showToast("تم حفظ تعديلات المنتج", "success");
    } else {
      data.createdAt = Date.now();
      data.clicks = 0;
      await addDoc(collection(db, "products"), data);
      logAudit(`إضافة منتج جديد: ${title}`);
      showToast("تم نشر المنتج بنجاح", "success");
    }
    adm.editorOpen = false;
    adm.editingId = "";
    renderCurrentSection();
  } catch (err) {
    console.error("saveProduct error:", err);
    showToast(`تعذر حفظ المنتج — السبب: ${explainSaveError(err)}`, "error");
  } finally {
    if (b1) { b1.disabled = false; b1.textContent = adm.editingId ? "حفظ التعديلات" : "نشر المنتج الآن"; }
    if (b2) b2.disabled = false;
  }
}

/* =====================================================================
   مولّد البوسترات الإعلانية الأنيق (Studio Minimalist Poster)
   ===================================================================== */
function ensurePosterModal() {
  if ($("posterModal")) return;
  const div = document.createElement("div");
  div.id = "posterModal";
  div.className = "backdrop hidden";
  div.innerHTML = `
    <div class="modal">
      <div class="modal-head">
        <h3>تصميم بوستر إعلاني</h3>
        <button type="button" class="btn btn-icon btn-sm btn-ghost" data-close="posterModal">✕</button>
      </div>
      <div class="segmented">
        <button type="button" id="posterThemeLight" class="active">أبيض عصري</button>
        <button type="button" id="posterThemeDark">كحلي فخم</button>
      </div>
      <div style="border:1px solid var(--border);border-radius:12px;overflow:hidden;background:var(--surface-subtle);">
        <canvas id="posterCanvas" width="1080" height="1350" style="width:100%;height:auto;display:block;"></canvas>
      </div>
      <div class="modal-footer">
        <button type="button" id="downloadPosterBtn" class="btn btn-primary" style="flex:1;">تحميل PNG</button>
        <button type="button" class="btn" data-close="posterModal">إغلاق</button>
      </div>
    </div>
  `;
  document.body.appendChild(div);
  on("posterThemeLight", "click", () => { adm.posterTheme = "light"; drawPosterCanvas(); });
  on("posterThemeDark", "click", () => { adm.posterTheme = "dark"; drawPosterCanvas(); });
  on("downloadPosterBtn", "click", () => {
    const c = $("posterCanvas");
    if (!c || !adm.posterTarget) return;
    const a = document.createElement("a");
    a.href = c.toDataURL("image/png");
    a.download = `AMH-${String(adm.posterTarget.title).replace(/\s+/g, "-")}.png`;
    a.click();
    showToast("تم حفظ صورة الإعلان", "success");
  });
}

function openPosterModal(p) {
  ensurePosterModal();
  adm.posterTarget = p;
  $("posterModal").classList.remove("hidden");
  drawPosterCanvas();
}

function drawPosterCanvas() {
  const c = $("posterCanvas");
  const p = adm.posterTarget;
  if (!c || !p) return;
  const isDark = adm.posterTheme === "dark";
  $("posterThemeLight")?.classList.toggle("active", !isDark);
  $("posterThemeDark")?.classList.toggle("active", isDark);

  const ctx = c.getContext("2d");
  ctx.fillStyle = isDark ? "#0f172a" : "#f8fafc";
  ctx.fillRect(0, 0, 1080, 1350);

  // بطاقة داخلية ناعمة
  ctx.fillStyle = isDark ? "#172033" : "#ffffff";
  roundRect(ctx, 56, 56, 968, 1238, 40);
  ctx.fill();
  ctx.strokeStyle = isDark ? "rgba(148,163,184,0.2)" : "#e5e7eb";
  ctx.lineWidth = 3;
  ctx.stroke();

  const renderDetails = () => {
    ctx.textAlign = "center";
    ctx.fillStyle = isDark ? "#f8fafc" : "#0f172a";
    ctx.font = "700 40px 'IBM Plex Sans Arabic', sans-serif";
    ctx.fillText(state.settings.storeName || "متجر AMH", 540, 148);

    ctx.fillStyle = "#2563eb";
    ctx.font = "600 32px 'IBM Plex Sans Arabic', sans-serif";
    ctx.fillText(p.category || "منتج رقمي", 540, 880);

    ctx.fillStyle = isDark ? "#f8fafc" : "#0f172a";
    ctx.font = "700 58px 'IBM Plex Sans Arabic', sans-serif";
    ctx.fillText(String(p.title || "").slice(0, 32), 540, 965);

    ctx.fillStyle = isDark ? "#cbd5e1" : "#64748b";
    ctx.font = "400 32px 'IBM Plex Sans Arabic', sans-serif";
    ctx.fillText(String(p.description || "").slice(0, 48), 540, 1030);

    ctx.fillStyle = isDark ? "#ffffff" : "#0f172a";
    ctx.font = "700 78px 'IBM Plex Sans Arabic', sans-serif";
    ctx.fillText(fmtPrice(p.price), 540, 1145);

    if (p.oldPrice && Number(p.oldPrice) > Number(p.price)) {
      ctx.fillStyle = isDark ? "#64748b" : "#94a3b8";
      ctx.font = "500 34px 'IBM Plex Sans Arabic', sans-serif";
      ctx.fillText(`بدلاً من ${fmtPrice(p.oldPrice)}`, 540, 1196);
    }

    ctx.fillStyle = "#059669";
    ctx.font = "600 28px 'IBM Plex Sans Arabic', sans-serif";
    ctx.fillText("دفع آمن عبر Apple Pay ومدى • تسليم رقمي", 540, 1252);
  };

  const imgSrc = getGallery(p)[0] || "";
  if (imgSrc) {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      ctx.save();
      roundRect(ctx, 106, 200, 868, 600, 28);
      ctx.clip();
      const ratio = Math.max(868 / img.width, 600 / img.height);
      const nw = img.width * ratio;
      const nh = img.height * ratio;
      ctx.drawImage(img, 106 + (868 - nw) / 2, 200 + (600 - nh) / 2, nw, nh);
      ctx.restore();
      renderDetails();
    };
    img.onerror = renderDetails;
    img.src = imgSrc;
  } else {
    ctx.fillStyle = isDark ? "#1e293b" : "#f1f5f9";
    roundRect(ctx, 106, 200, 868, 600, 28);
    ctx.fill();
    ctx.fillStyle = isDark ? "#475569" : "#94a3b8";
    ctx.font = "700 84px 'IBM Plex Sans Arabic', sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("AMH", 540, 520);
    renderDetails();
  }
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/* =====================================================================
   3. إدارة الطلبات والتسليم التلقائي
   ===================================================================== */
function formatOrderAge(ts) {
  if (!ts) return { text: "غير محدد", cls: "" };
  const diffMs = Math.max(0, Date.now() - Number(ts));
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return { text: "الآن", cls: "is-fresh" };
  if (mins < 60) return { text: `قبل ${mins} د`, cls: mins < 30 ? "is-fresh" : "is-warn" };
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return { text: `قبل ${hrs} س`, cls: hrs < 2 ? "is-warn" : "is-urgent" };
  const days = Math.floor(hrs / 24);
  return { text: `قبل ${days} يوم`, cls: "is-urgent" };
}

function renderOrdersSection(mount) {
  const q = adm.ordSearch.toLowerCase();
  const incompleteCount = state.orders.filter((o) => o.status !== "مكتمل" && o.status !== "ملغي").length;
  const giftsCount = state.orders.filter((o) => Boolean(o.giftTo || o.giftEmail)).length;
  const filtered = state.orders.filter((o) => {
    if (adm.ordStatusFilter === "__incomplete__") {
      if (o.status === "مكتمل" || o.status === "ملغي") return false;
    } else if (adm.ordStatusFilter === "__gifts__") {
      if (!o.giftTo && !o.giftEmail) return false;
    } else if (adm.ordStatusFilter !== "الكل" && o.status !== adm.ordStatusFilter) {
      return false;
    }
    if (q) {
      const hay = `${o.productName || ""} ${o.userEmail || ""} ${o.receipt || ""} ${o.customerName || ""}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const statTabs = [
    { key: "__incomplete__", label: `غير مكتملة (${incompleteCount})` },
    { key: "__gifts__", label: `🎁 هدايا (${giftsCount})` },
    { key: "الكل", label: `الكل (${state.orders.length})` },
    { key: "قيد المراجعة", label: "قيد المراجعة" },
    { key: "مكتمل", label: "مكتمل" },
    { key: "ملغي", label: "ملغي" }
  ];

  mount.innerHTML = `
    <div class="panel">
      <div class="table-toolbar">
        <div class="cat-pills">
          ${statTabs.map((t) => `
            <button type="button" class="cat-pill ${adm.ordStatusFilter === t.key ? "active" : ""}" data-ord-stat="${t.key}">${t.label}</button>
          `).join("")}
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <input type="search" id="admOrdSearch" class="input" style="max-width:220px;min-height:36px;font-size:0.84rem;" placeholder="بحث بالإيميل أو الإيصال..." value="${esc(adm.ordSearch)}" />
          <button type="button" class="btn btn-sm" id="admExportOrdersBtn">تصدير CSV</button>
        </div>
      </div>

      ${filtered.length ? filtered.map((o) => {
        const matched = findProductForOrder(o);
        const freeKeyCount = Array.isArray(matched?.licenseKeys) ? matched.licenseKeys.filter((k) => !k.used).length : 0;
        const autoFillVal = o.deliveryLink || matched?.defaultDeliveryLink || "";
        const usingDefault = !o.deliveryLink && Boolean(matched?.defaultDeliveryLink);
        const recImg = safeUrl(o.receiptImage, true);
        const amt = estimateOrderAmount(o);

        return `
          <div class="order-card" data-ord-card="${esc(o.id)}">
            <div class="order-card-top">
              <div style="display:flex;gap:12px;align-items:flex-start;">
                ${recImg ? `<img src="${esc(recImg)}" class="receipt-thumb" data-zoom-ord="${esc(recImg)}" alt="إيصال" />` : ""}
                <div>
                  <div class="order-card-title">${esc(o.productName)} ${amt ? `<span style="color:var(--ink-muted);font-weight:500;">• ${fmtPrice(amt)}</span>` : ""}</div>
                  <div class="order-card-meta">
                    <span style="direction:ltr;">${esc(o.userEmail)}</span>
                    <button type="button" class="btn-link" data-copy-txt="${esc(o.userEmail)}">نسخ</button>
                    <span>• إيصال: <strong>${esc(o.receipt || "—")}</strong></span>
                    ${(() => {
                      const rec = String(o.receipt || "").trim().toLowerCase();
                      if (!rec || rec === "—") return "";
                      const dupCount = state.orders.filter((x) => String(x.receipt || "").trim().toLowerCase() === rec).length;
                      return dupCount > 1 ? `<span class="dup-receipt-badge">⚠️ مكرر (${dupCount}×)</span>` : "";
                    })()}
                    <button type="button" class="btn-link" data-copy-txt="${esc(o.receipt || "")}">نسخ</button>
                    <span>• ${formatDate(o.createdAt)}</span>
                    ${(() => {
                      const isPending = o.status !== "مكتمل" && o.status !== "ملغي";
                      const age = formatOrderAge(o.createdAt);
                      return `<span class="order-age-pill ${isPending ? age.cls : ""}">${isPending ? `<span class="pulse-dot"></span>` : ""}⏱ ${age.text}</span>`;
                    })()}
                  </div>
                  ${(o.giftTo || o.giftEmail) ? `<div style="margin-top:4px;display:flex;gap:6px;flex-wrap:wrap;align-items:center;"><span class="badge badge-accent">🎁 هدية إلى: ${esc(o.giftTo || "مستلم")}</span>${o.giftEmail ? `<span style="font-size:0.76rem;color:var(--ink-muted);direction:ltr;">${esc(o.giftEmail)}</span>` : ""}</div>` : ""}
                  ${o.giftMessage ? `<div style="margin-top:3px;font-size:0.79rem;color:var(--accent);">رسالة الإهداء: «${esc(o.giftMessage)}»</div>` : ""}
                  ${o.refSource ? `<div style="margin-top:4px;"><span class="badge badge-neutral">🔗 مصدر الإحالة: ?ref=${esc(o.refSource)}</span></div>` : ""}
                  ${o.note ? `<div style="margin-top:4px;font-size:0.8rem;color:var(--ink-secondary);">ملاحظة العميل: ${esc(o.note)}</div>` : ""}
                </div>
              </div>
              ${statusPill(o.status)}
            </div>

            <div class="field" style="margin-bottom:0;">
              <label>
                <span>رابط التسليم أو الكود</span>
                <span class="field-hint">${usingDefault ? "تمت التعبئة تلقائياً من المنتج" : freeKeyCount && !autoFillVal ? `متاح ${freeKeyCount} كود تفعيل يُسحب تلقائياً عند تركه فارغاً` : ""}</span>
              </label>
              <div style="display:flex;gap:8px;flex-wrap:wrap;">
                <input type="text" class="input" data-del-input style="flex:1;min-width:200px;min-height:38px;direction:ltr;text-align:left;" placeholder="https://... أو اتركه فارغاً لسحب كود تفعيل" value="${esc(autoFillVal)}" />
                <button type="button" class="btn btn-success btn-sm" data-approve-ord="${esc(o.id)}" style="min-height:38px;">${o.status === "مكتمل" ? "تحديث التسليم" : "اعتماد وتسليم"}</button>
              </div>
            </div>

            <div style="display:flex;gap:6px;flex-wrap:wrap;">
              ${o.status !== "مكتمل" && o.status !== "ملغي" ? `<button type="button" class="btn btn-sm btn-oneclick-fulfill" data-oneclick-ord="${esc(o.id)}">⚡ اعتماد وتسليم فوري (بريد + تيليجرام)</button>` : ""}
              <button type="button" class="btn btn-sm" data-tg-ord="${esc(o.id)}">رسالة تيليجرام</button>
              ${(o.giftTo || o.giftEmail || o.giftMessage) ? `<button type="button" class="btn btn-sm btn-primary" data-gift-card-ord="${esc(o.id)}">🎁 بطاقة هدية + QR</button>` : ""}
              <button type="button" class="btn btn-sm" data-rec-ord="${esc(o.id)}">إيصال للطباعة</button>
              ${o.status !== "ملغي" ? `<button type="button" class="btn btn-sm btn-ghost" data-cancel-ord="${esc(o.id)}">إلغاء الطلب</button>` : ""}
              <button type="button" class="btn btn-sm btn-danger-soft" data-del-ord="${esc(o.id)}">حذف</button>
            </div>
          </div>
        `;
      }).join("") : `
        <div class="empty-state" style="padding:36px 16px;">
          <h3>لا توجد طلبات ضمن هذا العرض</h3>
          <p>الطلبات الجديدة تظهر هنا تلقائياً فور إرسال الإيصال.</p>
        </div>
      `}
    </div>
  `;

  mount.querySelectorAll("[data-ord-stat]").forEach((btn) => {
    btn.addEventListener("click", () => { adm.ordStatusFilter = btn.getAttribute("data-ord-stat"); renderOrdersSection(mount); });
  });
  on("admOrdSearch", "input", (e) => {
    adm.ordSearch = e.target.value;
    const pos = e.target.selectionStart;
    renderOrdersSection(mount);
    const inp = $("admOrdSearch");
    if (inp) { inp.focus(); try { inp.setSelectionRange(pos, pos); } catch {} }
  });
  on("admExportOrdersBtn", "click", exportOrdersCsv);

  mount.querySelectorAll("[data-zoom-ord]").forEach((img) => {
    img.addEventListener("click", () => openLightbox(img.getAttribute("data-zoom-ord")));
  });
  mount.querySelectorAll("[data-copy-txt]").forEach((btn) => {
    btn.addEventListener("click", () => copyText(btn.getAttribute("data-copy-txt"), "تم النسخ"));
  });

  mount.querySelectorAll("[data-approve-ord]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const id = btn.getAttribute("data-approve-ord");
      const o = state.orders.find((x) => x.id === id);
      if (!o) return;
      const card = btn.closest("[data-ord-card]");
      let linkVal = card?.querySelector("[data-del-input]")?.value.trim() || "";
      const matched = findProductForOrder(o);

      // سحب كود تفعيل تلقائي إن وُجد وكان الحقل فارغاً
      if (!linkVal && matched && Array.isArray(matched.licenseKeys)) {
        const freeIdx = matched.licenseKeys.findIndex((k) => !k.used);
        if (freeIdx !== -1) {
          const nextKeys = matched.licenseKeys.map((k, i) => (i === freeIdx ? { ...k, used: true } : k));
          const code = matched.licenseKeys[freeIdx].code;
          await updateDoc(doc(db, "products", matched.id), { licenseKeys: nextKeys });
          linkVal = `KEY:${code}`;
        }
      }

      const patch = { status: "مكتمل", deliveryLink: linkVal, completedAt: Date.now() };
      if (!o.amount && matched?.price) patch.amount = Number(matched.price);
      await updateDoc(doc(db, "orders", id), patch);
      logAudit(`اعتماد طلب «${o.productName}» (${o.userEmail})`);
      const mailRes = await sendBrandedEmail({
        type: "delivery",
        to: o.userEmail,
        customerName: o.customerName || (o.userEmail || "").split("@")[0],
        productName: o.productName,
        receipt: o.receipt || "—",
        deliveryLink: linkVal
      });
      let giftMailOk = false;
      if (o.giftEmail) {
        const gm = await sendBrandedEmail({
          type: "gift",
          to: o.giftEmail,
          senderName: o.customerName || (o.userEmail || "").split("@")[0],
          recipientName: o.giftTo || "عزيزنا",
          productName: o.productName,
          giftMessage: o.giftMessage || "",
          deliveryLink: linkVal
        });
        giftMailOk = gm.ok;
      }
      showToast(
        giftMailOk
          ? "🎁 تم اعتماد الطلب وإرسال إيميل الهدية للمستلم والعميل"
          : (mailRes.ok ? "تم اعتماد الطلب وإرسال إيميل التسليم للعميل" : "تم اعتماد الطلب وإتاحته في مكتبة العميل"),
        "success"
      );
    });
  });

  mount.querySelectorAll("[data-oneclick-ord]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const id = btn.getAttribute("data-oneclick-ord");
      const o = state.orders.find((x) => x.id === id);
      if (!o) return;
      btn.disabled = true;
      const origTxt = btn.textContent;
      btn.textContent = "جاري التسليم...";
      try {
        const card = btn.closest("[data-ord-card]");
        let linkVal = card?.querySelector("[data-del-input]")?.value.trim() || "";
        const matched = findProductForOrder(o);
        if (!linkVal && matched?.defaultDeliveryLink) {
          linkVal = matched.defaultDeliveryLink.trim();
        }
        if (!linkVal && matched && Array.isArray(matched.licenseKeys)) {
          const freeIdx = matched.licenseKeys.findIndex((k) => !k.used);
          if (freeIdx !== -1) {
            const nextKeys = matched.licenseKeys.map((k, i) => (i === freeIdx ? { ...k, used: true } : k));
            const code = matched.licenseKeys[freeIdx].code;
            await updateDoc(doc(db, "products", matched.id), { licenseKeys: nextKeys });
            linkVal = `KEY:${code}`;
          }
        }

        const patch = { status: "مكتمل", deliveryLink: linkVal, completedAt: Date.now() };
        if (!o.amount && matched?.price) patch.amount = Number(matched.price);
        await updateDoc(doc(db, "orders", id), patch);
        logAudit(`تسليم فوري بنقرة واحدة لطلب «${o.productName}» (${o.userEmail})`);

        const delMsg = linkVal.startsWith("KEY:")
          ? `كود التفعيل: ${linkVal.slice(4)}`
          : (linkVal ? `رابط التسليم: ${linkVal}` : "متاح الآن في مكتبة «طلباتي» داخل المتجر.");

        const jobs = [
          sendBrandedEmail({
            type: "delivery",
            to: o.userEmail,
            customerName: o.customerName || (o.userEmail || "").split("@")[0],
            productName: o.productName,
            receipt: o.receipt || "—",
            deliveryLink: linkVal
          }),
          notifyTelegram(`✅ تم التسليم الفوري بنقرة واحدة
العميل: ${o.customerName || o.userEmail}
المنتج: ${o.productName}
الإيصال: ${o.receipt || "—"}
${delMsg}`)
        ];
        if (o.giftEmail) {
          jobs.push(sendBrandedEmail({
            type: "gift",
            to: o.giftEmail,
            senderName: o.customerName || (o.userEmail || "").split("@")[0],
            recipientName: o.giftTo || "عزيزنا",
            productName: o.productName,
            giftMessage: o.giftMessage || "",
            deliveryLink: linkVal
          }));
        }
        const [mailRes] = await Promise.all(jobs);

        const customerMsg = `أهلاً بك من ${state.settings.storeName}!\nتم اعتماد طلبك: ${o.productName}\nرقم الإيصال: ${o.receipt || "—"}\n${delMsg}`;
        try { await navigator.clipboard?.writeText(customerMsg); } catch {}
        showToast(
          mailRes.ok
            ? "⚡ تم الاعتماد + إرسال البريد + تنبيه تيليجرام ونسخ رسالة العميل"
            : "⚡ تم الاعتماد + تنبيه تيليجرام ونسخ رسالة العميل",
          "success"
        );
      } catch (err) {
        console.error("One-click fulfill error:", err);
        showToast("تعذر إتمام التسليم الفوري، حاول مرة أخرى", "error");
        btn.disabled = false;
        btn.textContent = origTxt;
      }
    });
  });

  mount.querySelectorAll("[data-tg-ord]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const o = state.orders.find((x) => x.id === btn.getAttribute("data-tg-ord"));
      if (!o) return;
      const del = o.deliveryLink?.startsWith("KEY:")
        ? `كود التفعيل الخاص بك: ${o.deliveryLink.slice(4)}`
        : (o.deliveryLink ? `رابط استلام المنتج: ${o.deliveryLink}` : "يمكنك الآن تحميله من صفحة «طلباتي» داخل المتجر.");
      const text = `أهلاً بك من ${state.settings.storeName}!\nتم اعتماد طلبك: ${o.productName}\nرقم الإيصال: ${o.receipt || "—"}\n${del}`;
      window.open(tgLink(text), "_blank", "noopener,noreferrer");
    });
  });

  mount.querySelectorAll("[data-rec-ord]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const o = state.orders.find((x) => x.id === btn.getAttribute("data-rec-ord"));
      if (o) openReceiptModal(o);
    });
  });
  mount.querySelectorAll("[data-gift-card-ord]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const o = state.orders.find((x) => x.id === btn.getAttribute("data-gift-card-ord"));
      if (o) openGiftCardModal(o);
    });
  });

  mount.querySelectorAll("[data-cancel-ord]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const id = btn.getAttribute("data-cancel-ord");
      const ok = await confirmDialog({ title: "إلغاء الطلب", message: "هل تريد تغيير حالة هذا الطلب إلى «ملغي»؟", okLabel: "تأكيد الإلغاء" });
      if (!ok) return;
      await updateDoc(doc(db, "orders", id), { status: "ملغي" });
      logAudit(`إلغاء الطلب رقم ${id}`);
      showToast("تم إلغاء الطلب");
    });
  });

  mount.querySelectorAll("[data-del-ord]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const id = btn.getAttribute("data-del-ord");
      const ok = await confirmDialog({ title: "حذف سجل الطلب", message: "سيُحذف هذا الطلب نهائياً ولا يمكن استرجاعه.", okLabel: "حذف نهائي" });
      if (!ok) return;
      await deleteDoc(doc(db, "orders", id));
      logAudit(`حذف سجل طلب (${id})`);
      showToast("تم حذف الطلب", "success");
    });
  });
}

/* =====================================================================
   3.5 إدارة العملاء (CRM)
   ===================================================================== */
function buildCustomersList() {
  const map = new Map();
  state.customers.forEach((u) => {
    const email = String(u.email || "").toLowerCase();
    if (!email) return;
    map.set(email, {
      uid: u.id || u.uid || "",
      email,
      firstName: u.firstName || "",
      lastName: u.lastName || "",
      whatsapp: u.whatsapp || "",
      verified: Boolean(u.otpVerified || u.provider === "google"),
      createdAt: u.createdAt || u.lastLoginAt || 0,
      ordersCount: 0,
      totalSpent: 0
    });
  });
  state.orders.forEach((o) => {
    const email = String(o.userEmail || "").toLowerCase();
    if (!email) return;
    if (!map.has(email)) {
      const parts = String(o.customerName || "").trim().split(/\s+/);
      map.set(email, {
        uid: o.userId || "",
        email,
        firstName: parts[0] || email.split("@")[0],
        lastName: parts.slice(1).join(" ") || "",
        whatsapp: o.customerWhatsapp || "",
        verified: true,
        createdAt: o.createdAt || 0,
        ordersCount: 0,
        totalSpent: 0
      });
    }
    const c = map.get(email);
    c.ordersCount += 1;
    if (o.status === "مكتمل") c.totalSpent += estimateOrderAmount(o);
    if (!c.whatsapp && o.customerWhatsapp) c.whatsapp = o.customerWhatsapp;
  });
  return Array.from(map.values()).sort((a, b) => (b.totalSpent - a.totalSpent) || (b.createdAt - a.createdAt));
}

function cleanWaNumber(raw) {
  let digits = String(raw || "").replace(/\D/g, "");
  if (digits.startsWith("05") && digits.length === 10) digits = "966" + digits.slice(1);
  return digits;
}

function renderCustomersSection(mount) {
  const all = buildCustomersList();
  const isRevTab = adm.custSubTab === "reviews";

  const tabsHtml = `
    <div class="segmented" style="max-width:420px;margin-bottom:16px;">
      <button type="button" id="admCustTabList" class="${!isRevTab ? "active" : ""}">قائمة العملاء (${all.length})</button>
      <button type="button" id="admCustTabReviews" class="${isRevTab ? "active" : ""}">التقييمات (${state.reviews.length})</button>
    </div>
  `;

  if (isRevTab) {
    mount.innerHTML = `${tabsHtml}<div id="admCustSubMount"></div>`;
    on("admCustTabList", "click", () => { adm.custSubTab = "list"; renderCustomersSection(mount); });
    on("admCustTabReviews", "click", () => { adm.custSubTab = "reviews"; renderCustomersSection(mount); });
    const subMount = $("admCustSubMount");
    if (subMount) renderReviewsSection(subMount);
    return;
  }

  const q = adm.custSearch.toLowerCase();
  const filtered = all.filter((c) => !q || `${c.firstName} ${c.lastName} ${c.email} ${c.whatsapp}`.toLowerCase().includes(q));

  mount.innerHTML = `
    ${tabsHtml}
    <div class="panel">
      <div class="table-toolbar">
        <div>
          <h2 style="font-size:1rem;font-weight:700;">قائمة العملاء (${all.length})</h2>
          <p style="font-size:0.8rem;color:var(--ink-muted);">العملاء المسجلون ومشترياتهم في المتجر</p>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <input type="search" id="admCustSearch" class="input" style="max-width:230px;min-height:36px;font-size:0.84rem;" placeholder="بحث بالاسم أو الإيميل أو الرقم..." value="${esc(adm.custSearch)}" />
          <button type="button" class="btn btn-sm" id="admExportCustBtn">تصدير CSV</button>
        </div>
      </div>

      ${filtered.length ? filtered.map((c) => {
        const fullName = `${c.firstName} ${c.lastName}`.trim() || c.email.split("@")[0];
        const waDigits = cleanWaNumber(c.whatsapp);
        return `
          <div class="order-card">
            <div class="order-card-top">
              <div>
                <div class="order-card-title">
                  ${esc(fullName)}
                  ${c.verified ? `<span class="badge badge-success" style="margin-right:6px;">موثّق</span>` : `<span class="badge badge-warning" style="margin-right:6px;">غير موثّق</span>`}
                </div>
                <div class="order-card-meta">
                  <span style="direction:ltr;">${esc(c.email)}</span>
                  ${c.whatsapp ? `<span>• واتساب: <strong style="direction:ltr;display:inline-block;">${esc(c.whatsapp)}</strong></span>` : ""}
                  ${c.createdAt ? `<span>• انضم ${formatDate(c.createdAt)}</span>` : ""}
                </div>
              </div>
              <div style="text-align:left;">
                <strong style="display:block;font-size:0.95rem;">${fmtPrice(c.totalSpent)}</strong>
                <span style="font-size:0.76rem;color:var(--ink-muted);">${c.ordersCount} طلبات</span>
              </div>
            </div>
            <div style="display:flex;gap:6px;flex-wrap:wrap;">
              <button type="button" class="btn btn-sm" data-copy-cmail="${esc(c.email)}">نسخ الإيميل</button>
              ${waDigits ? `<a href="https://wa.me/${esc(waDigits)}" target="_blank" rel="noopener noreferrer" class="btn btn-sm btn-success">محادثة واتساب</a>` : ""}
            </div>
          </div>
        `;
      }).join("") : `<div class="empty-state" style="padding:36px 16px;"><h3>لا يوجد عملاء مطابقون</h3><p>يظهر هنا كل عميل يسجّل حساباً أو يرسل طلباً.</p></div>`}
    </div>
  `;

  on("admCustTabList", "click", () => { adm.custSubTab = "list"; renderCustomersSection(mount); });
  on("admCustTabReviews", "click", () => { adm.custSubTab = "reviews"; renderCustomersSection(mount); });
  on("admCustSearch", "input", (e) => {
    adm.custSearch = e.target.value;
    const pos = e.target.selectionStart;
    renderCustomersSection(mount);
    const inp = $("admCustSearch");
    if (inp) { inp.focus(); try { inp.setSelectionRange(pos, pos); } catch {} }
  });
  on("admExportCustBtn", "click", exportCustomersCsv);
  mount.querySelectorAll("[data-copy-cmail]").forEach((btn) => {
    btn.addEventListener("click", () => copyText(btn.getAttribute("data-copy-cmail"), "تم نسخ البريد الإلكتروني"));
  });
}

function exportCustomersCsv() {
  const all = buildCustomersList();
  const header = ["الاسم", "البريد الإلكتروني", "الواتساب", "عدد الطلبات", "إجمالي المشتريات", "الحالة"];
  const rows = all.map((c) => [
    csvCell(`${c.firstName} ${c.lastName}`.trim()),
    csvCell(c.email),
    csvCell(c.whatsapp || ""),
    c.ordersCount,
    c.totalSpent,
    csvCell(c.verified ? "موثق" : "غير موثق")
  ].join(","));
  downloadFile("\uFEFF" + [header.map(csvCell).join(","), ...rows].join("\n"), "amh-customers.csv", "text/csv;charset=utf-8;");
  logAudit("تصدير قائمة العملاء (CSV)");
  showToast("تم تصدير قائمة العملاء (CSV)", "success");
}

/* =====================================================================
   4. السلات المتروكة
   ===================================================================== */
function renderCartsSection(mount) {
  mount.innerHTML = `
    <div class="panel">
      <div class="panel-head">
        <div>
          <h2>السلات المتروكة</h2>
          <p>العملاء المسجلون الذين أضافوا منتجات للسلة ولم يكملوا الدفع بعد</p>
        </div>
      </div>
      ${state.abandonedCarts.length ? state.abandonedCarts.map((c) => `
        <div class="order-card">
          <div class="order-card-top">
            <div>
              <div class="order-card-title" style="direction:ltr;text-align:right;">${esc(c.userEmail || "عميل")}</div>
              <div class="order-card-meta">
                <span>${(c.items || []).map((i) => `${esc(i.title)} × ${Number(i.qty) || 1}`).join("، ")}</span>
                <span>• ${formatDate(c.updatedAt)}</span>
              </div>
            </div>
            <strong style="font-size:1rem;">${fmtPrice(c.total || 0)}</strong>
          </div>
          <div>
            <button type="button" class="btn btn-sm" data-copy-cart-mail="${esc(c.userEmail || "")}">نسخ الإيميل</button>
          </div>
        </div>
      `).join("") : `
        <div class="empty-state" style="padding:36px 16px;">
          <h3>لا توجد سلات متروكة حالياً</h3>
          <p>تظهر هنا تلقائياً عند إضافة عميل مسجّل لمنتجات في سلته.</p>
        </div>
      `}
    </div>
  `;
  mount.querySelectorAll("[data-copy-cart-mail]").forEach((btn) => {
    btn.addEventListener("click", () => copyText(btn.getAttribute("data-copy-cart-mail"), "تم نسخ البريد الإلكتروني"));
  });
}

/* =====================================================================
   5. إدارة التقييمات
   ===================================================================== */
function renderReviewsSection(mount) {
  const avg = state.reviews.length
    ? (state.reviews.reduce((s, r) => s + (Number(r.rating) || 0), 0) / state.reviews.length).toFixed(1)
    : "—";

  const filtered = state.reviews.filter((r) => {
    if (adm.revStarFilter === "all") return true;
    if (adm.revStarFilter === "3") return (Number(r.rating) || 0) <= 3;
    return String(r.rating) === adm.revStarFilter;
  });

  const prodOpts = state.products.map((p) => `<option value="${esc(p.id)}">${esc(p.title)}</option>`).join("");

  mount.innerHTML = `
    <!-- إضافة تقييم مباشر من الإدارة (V38) -->
    <div class="panel">
      <div class="panel-head">
        <div>
          <h2>+ إضافة تقييم جديد من الإدارة</h2>
          <p>أضف تقييمات عملاء موثّقة (من واتساب أو تيليجرام) بأي عدد تريده</p>
        </div>
      </div>
      <form id="admAddReviewForm">
        <div class="form-grid-3" style="margin-bottom:10px;">
          <div class="field" style="margin-bottom:0;">
            <label for="admNewRevProd">المنتج</label>
            <select id="admNewRevProd" class="select" style="min-height:38px;">
              ${prodOpts}
              <option value="general">المتجر بشكل عام</option>
            </select>
          </div>
          <div class="field" style="margin-bottom:0;">
            <label for="admNewRevName">اسم العميل</label>
            <input type="text" id="admNewRevName" class="input" required placeholder="مثال: فهد العتيبي" style="min-height:38px;" />
          </div>
          <div class="field" style="margin-bottom:0;">
            <label for="admNewRevStars">التقييم</label>
            <select id="admNewRevStars" class="select" style="min-height:38px;">
              <option value="5" selected>★★★★★ (5 نجوم)</option>
              <option value="4">★★★★☆ (4 نجوم)</option>
              <option value="3">★★★☆☆ (3 نجوم)</option>
              <option value="2">★★☆☆☆ (نجمتان)</option>
              <option value="1">★☆☆☆☆ (نجمة)</option>
            </select>
          </div>
        </div>
        <div class="field" style="margin-bottom:10px;">
          <label for="admNewRevComment">نص التقييم</label>
          <textarea id="admNewRevComment" class="textarea" rows="2" required placeholder="اكتب تعليق العميل هنا..." style="min-height:64px;"></textarea>
        </div>
        <div class="field" style="margin-bottom:12px;">
          <label for="admNewRevReply">رد المتجر (اختياري)</label>
          <input type="text" id="admNewRevReply" class="input" placeholder="مثال: شكراً لك يا بطل، نتشرف بخدمتك دائماً!" style="min-height:38px;" />
        </div>
        <button type="submit" id="admAddReviewBtn" class="btn btn-primary btn-sm">+ نشر التقييم في المتجر</button>
      </form>
    </div>

    <!-- قائمة التقييمات والردود والحذف -->
    <div class="panel">
      <div class="table-toolbar">
        <div>
          <strong style="font-size:1rem;">متوسط التقييم: ${avg}</strong>
          <span style="font-size:0.82rem;color:var(--ink-muted);margin-right:8px;">(${state.reviews.length} تقييم)</span>
        </div>
        <select id="admRevFilter" class="select" style="width:auto;min-height:36px;">
          <option value="all" ${adm.revStarFilter === "all" ? "selected" : ""}>كل النجوم</option>
          <option value="5" ${adm.revStarFilter === "5" ? "selected" : ""}>5 نجوم</option>
          <option value="4" ${adm.revStarFilter === "4" ? "selected" : ""}>4 نجوم</option>
          <option value="3" ${adm.revStarFilter === "3" ? "selected" : ""}>3 نجوم فأقل</option>
        </select>
      </div>

      ${filtered.length ? filtered.map((r) => `
        <div class="diag-item" style="flex-direction:column;align-items:stretch;gap:10px;">
          <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px;flex-wrap:wrap;">
            <div style="flex:1;min-width:200px;">
              <div style="color:#f59e0b;font-size:0.86rem;">${"★".repeat(Math.min(5, Math.max(1, Number(r.rating) || 5)))}</div>
              <strong>${esc(r.productTitle || "المتجر")}</strong>
              <span style="font-size:0.78rem;color:var(--ink-muted);margin-right:6px;">${esc(r.userName || (r.userEmail || "عميل").split("@")[0])} • ${formatDate(r.createdAt)}</span>
              <p style="font-size:0.86rem;color:var(--ink-secondary);margin-top:4px;">${esc(r.comment)}</p>
            </div>
            <button type="button" class="btn btn-sm btn-danger-soft" data-del-rev="${esc(r.id)}">حذف</button>
          </div>
          <div class="adm-rev-reply-box">
            <input type="text" class="input" data-rev-reply-input="${esc(r.id)}" value="${esc(r.adminReply || "")}" placeholder="اكتب رد المتجر على هذا التقييم..." style="min-height:36px;font-size:0.83rem;flex:1;" />
            <button type="button" class="btn btn-sm btn-primary" data-save-rev-reply="${esc(r.id)}">${r.adminReply ? "تحديث الرد" : "إرسال الرد"}</button>
            ${r.adminReply ? `<button type="button" class="btn btn-sm btn-ghost" style="color:var(--danger);" data-clear-rev-reply="${esc(r.id)}">مسح الرد</button>` : ""}
          </div>
        </div>
      `).join("") : `
        <div class="empty-state" style="padding:36px 16px;"><h3>لا توجد تقييمات مطابقة</h3></div>
      `}
    </div>
  `;

  on("admAddReviewForm", "submit", async (e) => {
    e.preventDefault();
    const prodId = $("admNewRevProd")?.value || "general";
    const prod = state.products.find((p) => p.id === prodId);
    const userName = $("admNewRevName")?.value.trim() || "";
    const rating = Number($("admNewRevStars")?.value) || 5;
    const comment = $("admNewRevComment")?.value.trim() || "";
    const adminReply = $("admNewRevReply")?.value.trim() || "";
    if (!userName || !comment) return showToast("اكتب اسم العميل ونص التقييم", "error");
    const btn = $("admAddReviewBtn");
    btn.disabled = true;
    try {
      await addDoc(collection(db, "reviews"), {
        productId: prodId,
        productTitle: prod?.title || state.settings.storeName || DEFAULT_SETTINGS.storeName,
        userName,
        userEmail: "verified@amh.store",
        rating,
        comment,
        adminReply,
        adminReplyAt: adminReply ? Date.now() : 0,
        addedByAdmin: true,
        createdAt: Date.now()
      });
      logAudit(`إضافة تقييم من الإدارة لـ: ${prod?.title || "المتجر"}`);
      showToast("تم نشر التقييم بنجاح", "success");
      $("admAddReviewForm")?.reset();
    } catch {
      showToast("تعذر إضافة التقييم", "error");
    } finally {
      btn.disabled = false;
    }
  });

  on("admRevFilter", "change", (e) => { adm.revStarFilter = e.target.value; renderReviewsSection(mount); });

  mount.querySelectorAll("[data-save-rev-reply]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const id = btn.getAttribute("data-save-rev-reply");
      const inp = mount.querySelector(`[data-rev-reply-input="${CSS.escape(id)}"]`);
      const reply = inp?.value.trim() || "";
      if (!reply) return showToast("اكتب نص الرد أولاً", "error");
      btn.disabled = true;
      try {
        await updateDoc(doc(db, "reviews", id), { adminReply: reply, adminReplyAt: Date.now() });
        logAudit("الرد على تقييم عميل");
        showToast("تم حفظ رد المتجر بنجاح", "success");
      } catch (err) {
        showToast(`تعذر حفظ الرد — السبب: ${explainSaveError(err)}`, "error");
      } finally {
        btn.disabled = false;
      }
    });
  });

  mount.querySelectorAll("[data-clear-rev-reply]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const id = btn.getAttribute("data-clear-rev-reply");
      try {
        await updateDoc(doc(db, "reviews", id), { adminReply: "", adminReplyAt: 0 });
        logAudit("مسح رد المتجر على تقييم");
        showToast("تم مسح الرد");
      } catch {
        showToast("تعذر مسح الرد", "error");
      }
    });
  });

  mount.querySelectorAll("[data-del-rev]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const ok = await confirmDialog({ title: "حذف التقييم", message: "سيُحذف هذا التقييم نهائياً.", okLabel: "حذف" });
      if (!ok) return;
      await deleteDoc(doc(db, "reviews", btn.getAttribute("data-del-rev")));
      logAudit("حذف تقييم عميل");
      showToast("تم حذف التقييم", "success");
    });
  });
}

/* =====================================================================
   6. إعدادات المتجر (CMS + FAQ + تشخيص + نسخ واستعادة + سجل النشاط)
   ===================================================================== */
function renderSettingsSection(mount) {
  const s = state.settings;
  adm.draftFaqs = Array.isArray(s.faqs) && s.faqs.length
    ? s.faqs.map((f) => ({ q: f.q || "", a: f.a || "" }))
    : DEFAULT_SETTINGS.faqs.map((f) => ({ ...f }));
  adm.draftCoupons = Array.isArray(s.coupons)
    ? s.coupons.map((c) => ({ code: String(c.code || "").toUpperCase(), type: c.type === "fixed" ? "fixed" : "percent", value: Number(c.value) || 0, active: c.active !== false }))
    : [];
  adm.draftTrustItems = Array.isArray(s.trustItems)
    ? s.trustItems.map((t) => ({ icon: t.icon || "shield", title: t.title || "", subtitle: t.subtitle || "" }))
    : DEFAULT_SETTINGS.trustItems.map((t) => ({ ...t }));
  adm.draftStoreLogo = safeUrl(s.storeLogo, true) || "";
  adm.draftReferrals = Array.isArray(s.referralLinks)
    ? s.referralLinks.map((r) => ({ code: String(r.code || "").toLowerCase(), label: r.label || "", commissionPct: Number(r.commissionPct) || 0 }))
    : [];
  adm.draftGiftPresets = Array.isArray(s.giftPresets)
    ? s.giftPresets.map((txt) => String(txt || ""))
    : DEFAULT_SETTINGS.giftPresets.slice();

  const issues = computeProductIssues();
  const payloadKb = Math.round(JSON.stringify(state.products).length / 1024);

  mount.innerHTML = `
    <!-- هوية المتجر ومحتوى الواجهة (CMS) -->
    <div class="panel">
      <div class="panel-head">
        <div>
          <h2>هوية المتجر والواجهة الرئيسية</h2>
          <p>عدّل نصوص متجرك مباشرة دون الحاجة لتعديل الكود</p>
        </div>
      </div>
      <form id="cmsSettingsForm">
        <div class="logo-settings-box">
          <div class="logo-preview-thumb" id="setLogoPreview">
            ${adm.draftStoreLogo ? `<img src="${esc(adm.draftStoreLogo)}" alt="شعار المتجر" />` : "AMH"}
          </div>
          <div class="logo-settings-controls">
            <strong style="font-size:0.88rem;">شعار المتجر وأيقونة المشاركة (واتساب / التطبيق)</strong>
            <div style="display:flex;gap:6px;flex-wrap:wrap;">
              <label class="btn btn-sm btn-primary" style="cursor:pointer;">
                رفع شعار من جهازك
                <input type="file" id="setLogoFile" accept="image/*" class="hidden" />
              </label>
              <button type="button" id="setLogoClearBtn" class="btn btn-sm btn-danger-soft ${adm.draftStoreLogo ? "" : "hidden"}">حذف الشعار</button>
              <button type="button" id="dlLogoPngBtn" class="btn btn-sm">تحميل logo.png</button>
              <button type="button" id="dlOgCoverBtn" class="btn btn-sm">تحميل og-cover.png لواتساب</button>
            </div>
            <input type="url" id="setLogoUrl" class="input" style="min-height:36px;font-size:0.8rem;direction:ltr;text-align:left;" placeholder="أو الصق رابط صورة شعار مباشر https://..." value="${adm.draftStoreLogo && !adm.draftStoreLogo.startsWith("data:") ? esc(adm.draftStoreLogo) : ""}" />
            <div class="logo-export-note">رفع الشعار هنا يغيّر شعار الموقع والأيقونة فوراً. ولتحديث صورة معاينة الرابط في <strong>واتساب وتيليجرام</strong> بشعارك الجديد، اضغط «تحميل og-cover.png» و«تحميل logo.png» وارفعهما في GitHub مكان الملفين القديمين.</div>
          </div>
        </div>
        <div class="form-grid-3">
          <div class="field">
            <label for="setStoreName">اسم المتجر</label>
            <input type="text" id="setStoreName" class="input" value="${esc(s.storeName || DEFAULT_SETTINGS.storeName)}" />
          </div>
          <div class="field">
            <label for="setStoreSub">الوصف القصير أسفل الاسم</label>
            <input type="text" id="setStoreSub" class="input" value="${esc(s.storeSubtitle || DEFAULT_SETTINGS.storeSubtitle)}" />
          </div>
          <div class="field">
            <label for="setTgHandle">يوزر تيليجرام للدعم (بدون @)</label>
            <input type="text" id="setTgHandle" class="input" style="direction:ltr;text-align:left;" value="${esc(s.telegramHandle || "A_mh2")}" />
          </div>
        </div>

        <div class="field">
          <label for="setHeroEyebrow">العبارة التعريفية أعلى العنوان</label>
          <input type="text" id="setHeroEyebrow" class="input" value="${esc(s.heroEyebrow || DEFAULT_SETTINGS.heroEyebrow)}" />
        </div>
        <div class="form-grid-2">
          <div class="field">
            <label for="setHeroHeadline">العنوان الرئيسي</label>
            <input type="text" id="setHeroHeadline" class="input" value="${esc(s.heroHeadline || DEFAULT_SETTINGS.heroHeadline)}" />
          </div>
          <div class="field">
            <label for="setHeroHighlight">الكلمة المميّزة باللون الأزرق</label>
            <input type="text" id="setHeroHighlight" class="input" value="${esc(s.heroHighlight || DEFAULT_SETTINGS.heroHighlight)}" />
          </div>
        </div>
        <div class="field">
          <label for="setHeroSubtitle">الوصف الترحيبي</label>
          <textarea id="setHeroSubtitle" class="textarea" rows="2">${esc(s.heroSubtitle || DEFAULT_SETTINGS.heroSubtitle)}</textarea>
        </div>

        <div style="display:flex;flex-direction:column;gap:10px;margin-bottom:14px;">
          <label class="switch-row">
            <span class="switch-text"><strong>إظهار شريط إعلاني علوي</strong><small>شريط رفيع وهادئ أعلى المتجر عند الحاجة فقط</small></span>
            <span class="switch"><input type="checkbox" id="setAnnEnabled" ${s.announcementEnabled ? "checked" : ""} /><span class="switch-track"></span></span>
          </label>
          <input type="text" id="setAnnText" class="input ${s.announcementEnabled ? "" : "hidden"}" value="${esc(s.announcementText || "")}" placeholder="مثال: تمت إضافة ملخصات الفصل الجديد الآن" />

          <label class="switch-row">
            <span class="switch-text"><strong>إظهار شارة عدد مرات الشراء (التوثيق الاجتماعي)</strong><small>تشغيل أو إطفاء شارة «تم التسليم لـ X عميل» على جميع بطاقات المنتجات</small></span>
            <span class="switch"><input type="checkbox" id="setShowSalesProof" ${s.showSalesProof !== false ? "checked" : ""} /><span class="switch-track"></span></span>
          </label>

          <label class="switch-row">
            <span class="switch-text"><strong>شريط «الأكثر طلباً الآن» الحي أسفل الهيدر</strong><small>يعرض أحدث الطلبات المكتملة بهدوء لرفع الثقة والمبيعات</small></span>
            <span class="switch"><input type="checkbox" id="setLiveTickerEnabled" ${s.liveTickerEnabled !== false ? "checked" : ""} /><span class="switch-track"></span></span>
          </label>

          <label class="switch-row">
            <span class="switch-text"><strong>مؤشر التوفر الذكي للأكواد في صفحة المنتج</strong><small>يعرض عدد أكواد التفعيل الجاهزة للتسليم الفوري (مثال: متبقي 3 أكواد)</small></span>
            <span class="switch"><input type="checkbox" id="setShowKeyStockBadge" ${s.showKeyStockBadge !== false ? "checked" : ""} /><span class="switch-track"></span></span>
          </label>

          <label class="switch-row">
            <span class="switch-text"><strong>وضع الصيانة المؤقت</strong><small>يخفي المتجر عن الزوار مع بقاء لوحة المطور مفتوحة لك</small></span>
            <span class="switch"><input type="checkbox" id="setMaint" ${s.maintenance ? "checked" : ""} /><span class="switch-track"></span></span>
          </label>
        </div>

        <button type="submit" id="saveCmsBtn" class="btn btn-primary">حفظ إعدادات المتجر</button>
      </form>
    </div>

    <!-- إدارة شريط الثقة والمزايا (Trust Strip) -->
    <div class="panel">
      <div class="panel-head">
        <div>
          <h2>شريط الثقة والمزايا أعلى الصفحة</h2>
          <p>تحكم بإظهار أو إخفاء الشريط، وعدّل النصوص أو أضف واحذف أي ميزة</p>
        </div>
        <button type="button" class="btn btn-sm" id="addTrustRowBtn">+ إضافة ميزة</button>
      </div>
      <label class="switch-row" style="margin-bottom:12px;">
        <span class="switch-text"><strong>إظهار شريط الثقة في الصفحة الرئيسية</strong><small>عند الإطفاء يختفي الشريط بالكامل عن الزوار</small></span>
        <span class="switch"><input type="checkbox" id="setTrustStripEnabled" ${s.trustStripEnabled !== false ? "checked" : ""} /><span class="switch-track"></span></span>
      </label>
      <div id="trustEditorWrap"></div>
      <button type="button" class="btn btn-primary btn-sm" id="saveTrustStripBtn">حفظ شريط الثقة</button>
    </div>

    <!-- شريط افتح خصمك التدريجي داخل السلة (V33) -->
    <div class="panel">
      <div class="panel-head">
        <div>
          <h2>🎁 شريط «افتح خصمك» التدريجي في السلة</h2>
          <p>شجّع العملاء على إضافة منتج آخر للسلة بفتح خصم تلقائي عند الوصول لمبلغ محدد</p>
        </div>
      </div>
      <label class="switch-row" style="margin-bottom:12px;">
        <span class="switch-text"><strong>تفعيل شريط الخصم التدريجي في السلة</strong><small>يظهر أعلى سلة المشتريات ويحسب الخصم تلقائياً</small></span>
        <span class="switch"><input type="checkbox" id="setCartRewardEnabled" ${s.cartRewardEnabled !== false ? "checked" : ""} /><span class="switch-track"></span></span>
      </label>
      <div class="form-grid-2" style="margin-bottom:12px;">
        <div class="field" style="margin-bottom:0;">
          <label for="setCartRewardThreshold">الحد الأدنى لفتح الخصم (ريال)</label>
          <input type="number" id="setCartRewardThreshold" class="input" min="1" value="${esc(s.cartRewardThreshold ?? 50)}" placeholder="50" />
        </div>
        <div class="field" style="margin-bottom:0;">
          <label for="setCartRewardPct">نسبة الخصم التلقائي (%)</label>
          <input type="number" id="setCartRewardPct" class="input" min="1" max="80" value="${esc(s.cartRewardDiscountPct ?? 15)}" placeholder="15" />
        </div>
      </div>
      <button type="button" class="btn btn-primary btn-sm" id="saveCartRewardBtn">حفظ إعدادات شريط السلة</button>
    </div>

    <!-- روابط التتبع والتسويق بالعمولة (V33) -->
    <div class="panel">
      <div class="panel-head">
        <div>
          <h2>🔗 روابط التتبع والتسويق بالعمولة (Referral Links)</h2>
          <p>أنشئ روابط خاصة للمسوّقين أو منصاتك (تيك توك، سناب، تيليجرام) وتابع الطلبات والمبيعات والعمولات منها</p>
        </div>
      </div>
      <div class="form-grid-3" style="margin-bottom:12px;">
        <div class="field" style="margin-bottom:0;">
          <label for="newRefCode">كود الرابط (إنجليزي بدون مسافات)</label>
          <input type="text" id="newRefCode" class="input" placeholder="مثال: tiktok أو ahmed" style="direction:ltr;text-align:left;min-height:38px;" />
        </div>
        <div class="field" style="margin-bottom:0;">
          <label for="newRefLabel">اسم الحملة / المسوّق</label>
          <input type="text" id="newRefLabel" class="input" placeholder="مثال: إعلان تيك توك" style="min-height:38px;" />
        </div>
        <div class="field" style="margin-bottom:0;">
          <label for="newRefComm">نسبة العمولة % (اختياري)</label>
          <div style="display:flex;gap:6px;">
            <input type="number" id="newRefComm" class="input" min="0" max="80" value="0" placeholder="10" style="min-height:38px;" />
            <button type="button" id="addRefLinkBtn" class="btn btn-primary btn-sm" style="min-height:38px;">إنشاء</button>
          </div>
        </div>
      </div>
      <div id="referralsAdminList"></div>
    </div>

    <!-- إدارة كوبونات الخصم (Promo Codes) -->
    <div class="panel">
      <div class="panel-head">
        <div>
          <h2>كوبونات وأكواد الخصم (Promo Codes)</h2>
          <p>أنشئ أكواد خصم لمتابعينك وحدد النسبة أو المبلغ وأوقفها في أي وقت</p>
        </div>
      </div>
      <div class="form-grid-3" style="margin-bottom:10px;">
        <div class="field" style="margin-bottom:0;">
          <label for="newCouponCode">كود الخصم</label>
          <input type="text" id="newCouponCode" class="input" placeholder="مثال: AMH15" style="direction:ltr;text-align:left;text-transform:uppercase;min-height:38px;" />
        </div>
        <div class="field" style="margin-bottom:0;">
          <label for="newCouponType">نوع الخصم</label>
          <select id="newCouponType" class="select" style="min-height:38px;">
            <option value="percent">نسبة مئوية (%)</option>
            <option value="fixed">مبلغ ثابت (ريال)</option>
          </select>
        </div>
        <div class="field" style="margin-bottom:0;">
          <label for="newCouponVal">قيمة الخصم</label>
          <div style="display:flex;gap:6px;">
            <input type="number" id="newCouponVal" class="input" min="1" placeholder="15" style="min-height:38px;" />
            <button type="button" id="addCouponBtn" class="btn btn-primary btn-sm" style="min-height:38px;">إضافة</button>
          </div>
        </div>
      </div>
      <div id="couponsAdminList"></div>
    </div>

    <!-- محاكي تخصيص مظهر المتجر الحي (V41 Live Theme Customizer) -->
    <div class="panel">
      <div class="panel-head">
        <div>
          <h2>🎨 محاكي تخصيص مظهر المتجر (المناسبات والمواسم)</h2>
          <p>جرّب ألواناً موسمية (رمضان، العيد، اليوم الوطني) ومعاينة فورية قبل الحفظ</p>
        </div>
      </div>
      <div class="theme-presets-row" style="margin-bottom:12px;">
        <button type="button" class="btn btn-sm" data-theme-preset="#2563eb" data-rad-preset="rounded">الافتراضي (أزرق)</button>
        <button type="button" class="btn btn-sm" data-theme-preset="#ff6b4a" data-rad-preset="rounded">هوية AMH (مرجاني)</button>
        <button type="button" class="btn btn-sm" data-theme-preset="#7c3aed" data-rad-preset="soft">رمضان / ليالي الألعاب</button>
        <button type="button" class="btn btn-sm" data-theme-preset="#059669" data-rad-preset="rounded">اليوم الوطني (أخضر)</button>
        <button type="button" class="btn btn-sm" data-theme-preset="#d97706" data-rad-preset="soft">عروض العيد (ذهبي)</button>
      </div>
      <div class="form-grid-2" style="margin-bottom:12px;">
        <div class="field" style="margin-bottom:0;">
          <label for="setAccentColor">اللون الرئيسي للمتجر</label>
          <input type="color" id="setAccentColor" class="input" style="height:42px;padding:4px 8px;cursor:pointer;" value="${esc(s.accentColor || "#2563eb")}" />
        </div>
        <div class="field" style="margin-bottom:0;">
          <label for="setCardRadius">شكل زوايا البطاقات</label>
          <select id="setCardRadius" class="select">
            <option value="sharp" ${s.cardRadius === "sharp" ? "selected" : ""}>حادة (رياضي)</option>
            <option value="rounded" ${!s.cardRadius || s.cardRadius === "rounded" ? "selected" : ""}>متوازنة (افتراضي)</option>
            <option value="soft" ${s.cardRadius === "soft" ? "selected" : ""}>ناعمة ودائرية</option>
          </select>
        </div>
      </div>
      <button type="button" class="btn btn-primary btn-sm" id="saveThemeCustomBtn">حفظ المظهر للمتجر</button>
    </div>

    <!-- إدارة عبارات الإهداء الجاهزة (V37) -->
    <div class="panel">
      <div class="panel-head">
        <div>
          <h2>🎁 عبارات الإهداء الجاهزة</h2>
          <p>تحكم بالجمل الجاهزة التي تظهر للعملاء بضغطة زر داخل لوحة «أهدِ هذا المنتج»</p>
        </div>
        <button type="button" class="btn btn-sm" id="addGiftPresetRowBtn">+ إضافة عبارة</button>
      </div>
      <div id="giftPresetsEditorWrap"></div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:6px;">
        <button type="button" class="btn btn-primary btn-sm" id="saveGiftPresetsBtn">حفظ عبارات الإهداء</button>
        <button type="button" class="btn btn-sm btn-ghost" id="resetGiftPresetsBtn">استعادة الافتراضي</button>
      </div>
    </div>

    <!-- إدارة الأسئلة الشائعة -->
    <div class="panel">
      <div class="panel-head">
        <div>
          <h2>الأسئلة الشائعة (FAQ)</h2>
          <p>تحكم بالأسئلة التي تظهر للعملاء أسفل المتجر</p>
        </div>
        <button type="button" class="btn btn-sm" id="addFaqRowBtn">+ إضافة سؤال</button>
      </div>
      <div id="faqEditorWrap"></div>
      <button type="button" class="btn btn-primary btn-sm" id="saveFaqsBtn">حفظ الأسئلة الشائعة</button>
    </div>

    <!-- تشخيص صحة المتجر -->
    <div class="panel">
      ${(() => {
        const staleOrders = state.orders.filter((o) => o.status === "قيد المراجعة" && o.createdAt && (Date.now() - Number(o.createdAt)) > 24 * 60 * 60 * 1000);
        const totalIssues = issues.length + staleOrders.length;
        return `
      <div class="panel-head">
        <div>
          <h2>فاحص صحة المتجر</h2>
          <p>يكتشف تلقائياً نقص صور المنتجات، روابط الدفع والتسليم، والطلبات المعلقة لأكثر من 24 ساعة</p>
        </div>
        <span class="badge ${totalIssues ? "badge-warning" : "badge-success"}">${totalIssues ? `${totalIssues} ملاحظات` : "ممتاز"}</span>
      </div>
      ${staleOrders.length ? `
        <div class="diag-item" style="border-color:rgba(220,38,38,0.35);background:var(--danger-soft);">
          <div>
            <strong style="color:var(--danger);">⏰ يوجد ${staleOrders.length} طلب معلّق لأكثر من 24 ساعة</strong>
            <span>يُفضل مراجعتها وتسليمها فوراً للحفاظ على ثقة العملاء</span>
          </div>
          <button type="button" class="btn btn-sm btn-danger" id="admGoPendingOrdersBtn">مراجعة الطلبات</button>
        </div>
      ` : ""}`;
      })()}
      ${issues.length ? issues.map(({ product, reasons }) => `
        <div class="diag-item">
          <div>
            <strong>${esc(product.title)}</strong>
            <span>${esc(reasons.join(" • "))}</span>
          </div>
          <button type="button" class="btn btn-sm" data-fix-prod="${esc(product.id)}">إصلاح</button>
        </div>
      `).join("") : `<p style="font-size:0.86rem;color:var(--success);font-weight:600;">جميع المنتجات مكتملة وجاهزة للبيع.</p>`}
    </div>

    <!-- النسخ الاحتياطي والاستعادة -->
    <div class="panel">
      <div class="panel-head">
        <div>
          <h2>النسخ الاحتياطي واستعادة البيانات</h2>
          <p>صدّر بياناتك في أي وقت أو استعد نسخة JSON احتياطية</p>
        </div>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;">
        <button type="button" class="btn btn-sm" id="setExpProdCsv">تصدير المنتجات (CSV)</button>
        <button type="button" class="btn btn-sm" id="setExpOrdCsv">تصدير الطلبات (CSV)</button>
        <button type="button" class="btn btn-primary btn-sm" id="setExpJson">نسخة احتياطية كاملة (JSON)</button>
        <label class="btn btn-sm" style="cursor:pointer;">
          استعادة نسخة (JSON)
          <input type="file" id="setImpJson" accept="application/json,.json" class="hidden" />
        </label>
      </div>
    </div>

    <!-- حالة الاتصال وأدوات المطور -->
    <div class="panel">
      <div class="panel-head">
        <div>
          <h2>حالة الاتصال وأدوات المطور</h2>
          <p>معلومات فورية لمتابعة الربط مع Firebase</p>
        </div>
      </div>
      <div class="specs-row" style="margin-top:0;">
        <span class="spec-chip">المنتجات: <strong>${esc(state.firestoreStatus.products)}</strong></span>
        <span class="spec-chip">الطلبات: <strong>${esc(state.firestoreStatus.orders)}</strong></span>
        <span class="spec-chip">التقييمات: <strong>${esc(state.firestoreStatus.reviews)}</strong></span>
        <span class="spec-chip">الإعدادات: <strong>${esc(state.firestoreStatus.settings)}</strong></span>
        <span class="spec-chip">حجم بيانات المنتجات: <strong>~${payloadKb} KB</strong></span>
      </div>
      <label class="switch-row" style="margin-bottom:14px;">
        <span class="switch-text"><strong>تنبيه صوتي هادئ للطلبات الجديدة</strong><small>يصدر نغمة خفيفة عند وصول طلب جديد واللوحة مفتوحة</small></span>
        <span class="switch"><input type="checkbox" id="setSoundToggle" ${adm.soundEnabled ? "checked" : ""} /><span class="switch-track"></span></span>
      </label>

      <div class="panel-head" style="margin-bottom:8px;">
        <h2 style="font-size:0.9rem;">سجل نشاط الإدارة</h2>
        <button type="button" class="btn btn-sm btn-ghost" id="clearAuditBtn">مسح السجل</button>
      </div>
      ${adm.auditLogs.length ? adm.auditLogs.slice(0, 10).map((a) => `
        <div class="diag-item" style="padding:8px 12px;">
          <strong style="font-size:0.8rem;font-weight:500;">${esc(a.msg)}</strong>
          <span style="font-size:0.72rem;">${formatDate(a.at)}</span>
        </div>
      `).join("") : `<p style="font-size:0.82rem;color:var(--ink-muted);">لا توجد عمليات مسجلة بعد.</p>`}
    </div>
  `;

  const refreshLogoPreview = () => {
    const prev = $("setLogoPreview");
    if (prev) {
      prev.innerHTML = adm.draftStoreLogo ? `<img src="${esc(adm.draftStoreLogo)}" alt="شعار المتجر" />` : "AMH";
    }
    $("setLogoClearBtn")?.classList.toggle("hidden", !adm.draftStoreLogo);
  };

  on("setLogoFile", "change", async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      showToast("جاري تجهيز الشعار...", "info");
      adm.draftStoreLogo = await compressImage(file, { maxWidth: 420, quality: 0.84, maxChars: 150000 });
      if ($("setLogoUrl")) $("setLogoUrl").value = "";
      refreshLogoPreview();
      showToast("تم تجهيز الشعار — اضغط «حفظ إعدادات المتجر» لتطبيقه", "success");
    } catch (err) {
      showToast(err.message || "تعذر قراءة صورة الشعار", "error");
    }
  });

  on("setLogoUrl", "input", (e) => {
    const u = safeUrl(e.target.value, false);
    if (u) {
      adm.draftStoreLogo = u;
      refreshLogoPreview();
    } else if (!e.target.value.trim()) {
      adm.draftStoreLogo = "";
      refreshLogoPreview();
    }
  });

  on("setLogoClearBtn", "click", () => {
    adm.draftStoreLogo = "";
    if ($("setLogoUrl")) $("setLogoUrl").value = "";
    refreshLogoPreview();
    showToast("تمت إزالة الشعار — اضغط «حفظ إعدادات المتجر» للتأكيد");
  });

  on("dlLogoPngBtn", "click", () => exportStoreBrandImage("logo"));
  on("dlOgCoverBtn", "click", () => exportStoreBrandImage("og"));

  on("setAnnEnabled", "change", (e) => $("setAnnText")?.classList.toggle("hidden", !e.target.checked));
  on("setSoundToggle", "change", (e) => {
    adm.soundEnabled = e.target.checked;
    saveJson("amh_admin_sound", adm.soundEnabled);
    if (adm.soundEnabled) playNewOrderChime();
  });

  on("cmsSettingsForm", "submit", async (e) => {
    e.preventDefault();
    const btn = $("saveCmsBtn");
    btn.disabled = true;
    try {
      const payload = {
        storeName: $("setStoreName")?.value.trim() || DEFAULT_SETTINGS.storeName,
        storeLogo: adm.draftStoreLogo || "",
        storeSubtitle: $("setStoreSub")?.value.trim() || DEFAULT_SETTINGS.storeSubtitle,
        telegramHandle: ($("setTgHandle")?.value.trim() || "A_mh2").replace(/^@+/, ""),
        heroEyebrow: $("setHeroEyebrow")?.value.trim() || DEFAULT_SETTINGS.heroEyebrow,
        heroHeadline: $("setHeroHeadline")?.value.trim() || DEFAULT_SETTINGS.heroHeadline,
        heroHighlight: $("setHeroHighlight")?.value.trim() || DEFAULT_SETTINGS.heroHighlight,
        heroSubtitle: $("setHeroSubtitle")?.value.trim() || DEFAULT_SETTINGS.heroSubtitle,
        announcementEnabled: Boolean($("setAnnEnabled")?.checked),
        announcementText: $("setAnnText")?.value.trim() || "",
        showSalesProof: Boolean($("setShowSalesProof")?.checked),
        liveTickerEnabled: Boolean($("setLiveTickerEnabled")?.checked),
        showKeyStockBadge: Boolean($("setShowKeyStockBadge")?.checked),
        maintenance: Boolean($("setMaint")?.checked)
      };
      await setDoc(doc(db, "settings", "store"), payload, { merge: true });
      logAudit("تحديث إعدادات وهوية المتجر");
      showToast("تم حفظ إعدادات المتجر بنجاح", "success");
    } catch (err) {
      console.error("CMS save error:", err);
      showToast(`تعذر حفظ الإعدادات — السبب: ${explainSaveError(err)}`, "error");
    } finally {
      btn.disabled = false;
    }
  });

  renderTrustEditor();
  on("addTrustRowBtn", "click", () => {
    adm.draftTrustItems.push({ icon: "shield", title: "", subtitle: "" });
    renderTrustEditor();
  });
  on("saveTrustStripBtn", "click", async () => {
    const enabled = Boolean($("setTrustStripEnabled")?.checked);
    const clean = adm.draftTrustItems
      .map((t) => ({ icon: t.icon || "shield", title: t.title.trim(), subtitle: t.subtitle.trim() }))
      .filter((t) => t.title || t.subtitle);
    try {
      await setDoc(doc(db, "settings", "store"), { trustStripEnabled: enabled, trustItems: clean }, { merge: true });
      logAudit(`تحديث شريط الثقة (${enabled ? `${clean.length} عناصر` : "مخفي"})`);
      showToast("تم حفظ إعدادات شريط الثقة", "success");
    } catch (err) {
      showToast(`تعذر حفظ شريط الثقة — السبب: ${explainSaveError(err)}`, "error");
    }
  });

  on("saveCartRewardBtn", "click", async () => {
    const enabled = Boolean($("setCartRewardEnabled")?.checked);
    const threshold = Math.max(1, Number($("setCartRewardThreshold")?.value) || 50);
    const pct = Math.min(80, Math.max(1, Number($("setCartRewardPct")?.value) || 15));
    try {
      await setDoc(doc(db, "settings", "store"), {
        cartRewardEnabled: enabled,
        cartRewardThreshold: threshold,
        cartRewardDiscountPct: pct
      }, { merge: true });
      logAudit(`تحديث شريط خصم السلة (${enabled ? `${pct}% عند ${threshold} ريال` : "متوقف"})`);
      showToast("تم حفظ إعدادات شريط خصم السلة", "success");
    } catch (err) {
      showToast(`تعذر حفظ إعدادات شريط السلة — السبب: ${explainSaveError(err)}`, "error");
    }
  });

  renderReferralsEditor();
  on("addRefLinkBtn", "click", async () => {
    const code = ($("newRefCode")?.value || "").trim().toLowerCase().replace(/[^a-z0-9_-]/g, "").slice(0, 32);
    const label = ($("newRefLabel")?.value || "").trim() || code;
    const commissionPct = Math.min(80, Math.max(0, Number($("newRefComm")?.value) || 0));
    if (!code || code.length < 2) return showToast("اكتب كود رابط إنجليزي من حرفين فأكثر", "error");
    if (adm.draftReferrals.some((r) => r.code === code)) return showToast("هذا الكود موجود مسبقاً", "error");

    adm.draftReferrals.unshift({ code, label, commissionPct });
    try {
      await setDoc(doc(db, "settings", "store"), { referralLinks: adm.draftReferrals }, { merge: true });
      if ($("newRefCode")) $("newRefCode").value = "";
      if ($("newRefLabel")) $("newRefLabel").value = "";
      if ($("newRefComm")) $("newRefComm").value = "0";
      logAudit(`إنشاء رابط تتبع جديد: ?ref=${code}`);
      showToast(`تم إنشاء رابط التتبع ?ref=${code}`, "success");
      renderReferralsEditor();
    } catch (err) {
      showToast(`تعذر حفظ رابط التتبع — السبب: ${explainSaveError(err)}`, "error");
    }
  });

  renderCouponsEditor();
  on("addCouponBtn", "click", async () => {
    const code = ($("newCouponCode")?.value || "").trim().toUpperCase().replace(/\s+/g, "");
    const type = $("newCouponType")?.value === "fixed" ? "fixed" : "percent";
    const value = Number($("newCouponVal")?.value) || 0;
    if (!code || code.length < 2) return showToast("اكتب كود خصم واضح (حرفين فأكثر)", "error");
    if (value <= 0 || (type === "percent" && value > 100)) return showToast("أدخل قيمة خصم صحيحة", "error");
    if (adm.draftCoupons.some((c) => c.code === code)) return showToast("هذا الكود موجود مسبقاً", "error");

    adm.draftCoupons.unshift({ code, type, value, active: true });
    try {
      await setDoc(doc(db, "settings", "store"), { coupons: adm.draftCoupons }, { merge: true });
      if ($("newCouponCode")) $("newCouponCode").value = "";
      if ($("newCouponVal")) $("newCouponVal").value = "";
      logAudit(`إضافة كود خصم جديد: ${code}`);
      showToast(`تم إنشاء كود الخصم ${code}`, "success");
      renderCouponsEditor();
    } catch (err) {
      showToast(`تعذر حفظ كود الخصم — السبب: ${explainSaveError(err)}`, "error");
    }
  });

  const previewThemeCustom = () => {
    applyStoreAppearance($("setAccentColor")?.value, $("setCardRadius")?.value);
  };
  on("setAccentColor", "input", previewThemeCustom);
  on("setCardRadius", "change", previewThemeCustom);
  mount.querySelectorAll("[data-theme-preset]").forEach((btn) => {
    btn.addEventListener("click", () => {
      if ($("setAccentColor")) $("setAccentColor").value = btn.getAttribute("data-theme-preset");
      if ($("setCardRadius")) $("setCardRadius").value = btn.getAttribute("data-rad-preset");
      previewThemeCustom();
      showToast("تمت المعاينة المباشرة — اضغط «حفظ المظهر للمتجر» للاعتماد", "info");
    });
  });
  on("saveThemeCustomBtn", "click", async () => {
    const accentColor = $("setAccentColor")?.value || "#2563eb";
    const cardRadius = $("setCardRadius")?.value || "rounded";
    try {
      await setDoc(doc(db, "settings", "store"), { accentColor, cardRadius }, { merge: true });
      applyStoreAppearance(accentColor, cardRadius);
      logAudit(`تحديث مظهر المتجر (${accentColor})`);
      showToast("تم حفظ مظهر المتجر بنجاح", "success");
    } catch (err) {
      showToast(`تعذر حفظ المظهر — السبب: ${explainSaveError(err)}`, "error");
    }
  });

  renderGiftPresetsEditor();
  on("addGiftPresetRowBtn", "click", () => {
    adm.draftGiftPresets.push("");
    renderGiftPresetsEditor();
    const inputs = $("giftPresetsEditorWrap")?.querySelectorAll("[data-gp-val]");
    if (inputs && inputs.length) inputs[inputs.length - 1].focus();
  });
  on("resetGiftPresetsBtn", "click", () => {
    adm.draftGiftPresets = DEFAULT_SETTINGS.giftPresets.slice();
    renderGiftPresetsEditor();
    showToast("تمت استعادة العبارات الافتراضية — اضغط حفظ لاعتمادها", "info");
  });
  on("saveGiftPresetsBtn", "click", async () => {
    const clean = adm.draftGiftPresets.map((t) => String(t || "").trim()).filter(Boolean);
    try {
      await setDoc(doc(db, "settings", "store"), { giftPresets: clean }, { merge: true });
      adm.draftGiftPresets = clean.slice();
      renderGiftPresetsEditor();
      logAudit(`تحديث عبارات الإهداء الجاهزة (${clean.length} عبارة)`);
      showToast("تم حفظ عبارات الإهداء بنجاح", "success");
    } catch (err) {
      showToast(`تعذر حفظ عبارات الإهداء — السبب: ${explainSaveError(err)}`, "error");
    }
  });

  renderFaqEditor();
  on("addFaqRowBtn", "click", () => {
    adm.draftFaqs.push({ q: "", a: "" });
    renderFaqEditor();
  });
  on("saveFaqsBtn", "click", async () => {
    const clean = adm.draftFaqs.map((f) => ({ q: f.q.trim(), a: f.a.trim() })).filter((f) => f.q && f.a);
    try {
      await setDoc(doc(db, "settings", "store"), { faqs: clean }, { merge: true });
      logAudit(`تحديث الأسئلة الشائعة (${clean.length} أسئلة)`);
      showToast("تم حفظ الأسئلة الشائعة", "success");
    } catch (err) {
      showToast(`تعذر حفظ الأسئلة — السبب: ${explainSaveError(err)}`, "error");
    }
  });

  on("admGoPendingOrdersBtn", "click", () => {
    adm.ordStatusFilter = "قيد المراجعة";
    navigateAdmin("orders");
  });
  mount.querySelectorAll("[data-fix-prod]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const p = state.products.find((x) => x.id === btn.getAttribute("data-fix-prod"));
      if (p) openProductEditor(p, false);
    });
  });

  on("setExpProdCsv", "click", exportProductsCsv);
  on("setExpOrdCsv", "click", exportOrdersCsv);
  on("setExpJson", "click", exportJsonBackup);
  on("setImpJson", "change", handleImportJson);
  on("clearAuditBtn", "click", () => {
    adm.auditLogs = [];
    saveJson("amh_admin_audit", []);
    renderSettingsSection(mount);
  });
}

function exportStoreBrandImage(kind) {
  const isOg = kind === "og";
  const w = isOg ? 1200 : 512;
  const h = isOg ? 630 : 512;
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d");

  const grad = ctx.createLinearGradient(0, 0, w, h);
  grad.addColorStop(0, "#0f172a");
  grad.addColorStop(1, "#1e3a8a");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  const storeName = $("setStoreName")?.value.trim() || state.settings.storeName || "متجر AMH";
  const storeSub = $("setStoreSub")?.value.trim() || state.settings.storeSubtitle || "منتجات رقمية فورية";

  const finishDownload = () => {
    const a = document.createElement("a");
    a.href = c.toDataURL("image/png");
    a.download = isOg ? "og-cover.png" : "logo.png";
    a.click();
    showToast(isOg ? "تم تحميل og-cover.png — ارفعه في GitHub لتحديث صورة واتساب" : "تم تحميل logo.png — ارفعه في GitHub لتحديث أيقونة التطبيق", "success");
  };

  const drawTextOverlay = () => {
    if (!isOg) return finishDownload();
    ctx.textAlign = "center";
    ctx.fillStyle = "#ffffff";
    ctx.font = "700 60px 'IBM Plex Sans Arabic', sans-serif";
    ctx.fillText(storeName, w / 2, 375);

    ctx.fillStyle = "#cbd5e1";
    ctx.font = "500 32px 'IBM Plex Sans Arabic', sans-serif";
    ctx.fillText(storeSub, w / 2, 440);

    ctx.fillStyle = "#34d399";
    ctx.font = "600 26px 'IBM Plex Sans Arabic', sans-serif";
    ctx.fillText("Apple Pay  •  مدى  •  تسليم رقمي فوري", w / 2, 525);
    finishDownload();
  };

  if (isOg) {
    ctx.fillStyle = "rgba(15, 23, 42, 0.72)";
    roundRect(ctx, 44, 44, w - 88, h - 88, 36);
    ctx.fill();
    ctx.strokeStyle = "rgba(96, 165, 250, 0.45)";
    ctx.lineWidth = 3;
    ctx.stroke();
  }

  const logoSrc = adm.draftStoreLogo || "";
  if (logoSrc) {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      if (isOg) {
        const sz = 180;
        ctx.save();
        roundRect(ctx, (w - sz) / 2, 102, sz, sz, 36);
        ctx.clip();
        const r = Math.max(sz / img.width, sz / img.height);
        ctx.drawImage(img, (w - img.width * r) / 2, 102 + (sz - img.height * r) / 2, img.width * r, img.height * r);
        ctx.restore();
        drawTextOverlay();
      } else {
        const r = Math.max(w / img.width, h / img.height);
        ctx.drawImage(img, (w - img.width * r) / 2, (h - img.height * r) / 2, img.width * r, img.height * r);
        finishDownload();
      }
    };
    img.onerror = () => {
      ctx.fillStyle = "#ffffff";
      ctx.textAlign = "center";
      ctx.font = isOg ? "800 84px sans-serif" : "800 148px sans-serif";
      ctx.fillText("AMH", w / 2, isOg ? 225 : 300);
      drawTextOverlay();
    };
    img.src = logoSrc;
  } else {
    ctx.fillStyle = "#ffffff";
    ctx.textAlign = "center";
    ctx.font = isOg ? "800 84px sans-serif" : "800 148px sans-serif";
    ctx.fillText("AMH", w / 2, isOg ? 225 : 300);
    drawTextOverlay();
  }
}

function renderTrustEditor() {
  const wrap = $("trustEditorWrap");
  if (!wrap) return;
  if (!adm.draftTrustItems.length) {
    wrap.innerHTML = `<p style="font-size:0.82rem;color:var(--ink-muted);margin-bottom:10px;">لا توجد عناصر في شريط الثقة — اضغط «+ إضافة ميزة» لإضافة عنصر جديد.</p>`;
    return;
  }
  const iconOpts = [
    { v: "shield", l: "درع أمان" },
    { v: "bolt", l: "سرعة فورية" },
    { v: "chat", l: "دعم وتواصل" },
    { v: "star", l: "جودة وتقييم" },
    { v: "lock", l: "تشفير وقفل" },
    { v: "gift", l: "هدية وميزة" }
  ];
  wrap.innerHTML = adm.draftTrustItems.map((t, i) => `
    <div class="trust-edit-row">
      <div class="form-grid-3" style="margin-bottom:8px;">
        <select class="select" data-trust-icon="${i}" style="min-height:36px;font-size:0.82rem;">
          ${iconOpts.map((o) => `<option value="${o.v}" ${t.icon === o.v ? "selected" : ""}>${o.l}</option>`).join("")}
        </select>
        <input type="text" class="input" data-trust-title="${i}" placeholder="العنوان (مثال: دفع آمن ومعتمد)" value="${esc(t.title)}" style="min-height:36px;font-size:0.84rem;" />
        <div style="display:flex;gap:6px;">
          <input type="text" class="input" data-trust-sub="${i}" placeholder="الوصف القصير" value="${esc(t.subtitle)}" style="min-height:36px;font-size:0.84rem;" />
          <button type="button" class="btn btn-sm btn-danger-soft" data-trust-del="${i}">حذف</button>
        </div>
      </div>
    </div>
  `).join("");

  wrap.querySelectorAll("[data-trust-icon]").forEach((sel) => {
    sel.addEventListener("change", () => { adm.draftTrustItems[Number(sel.getAttribute("data-trust-icon"))].icon = sel.value; });
  });
  wrap.querySelectorAll("[data-trust-title]").forEach((inp) => {
    inp.addEventListener("input", () => { adm.draftTrustItems[Number(inp.getAttribute("data-trust-title"))].title = inp.value; });
  });
  wrap.querySelectorAll("[data-trust-sub]").forEach((inp) => {
    inp.addEventListener("input", () => { adm.draftTrustItems[Number(inp.getAttribute("data-trust-sub"))].subtitle = inp.value; });
  });
  wrap.querySelectorAll("[data-trust-del]").forEach((btn) => {
    btn.addEventListener("click", () => { adm.draftTrustItems.splice(Number(btn.getAttribute("data-trust-del")), 1); renderTrustEditor(); });
  });
}

function renderReferralsEditor() {
  const wrap = $("referralsAdminList");
  if (!wrap) return;

  // دمج الروابط المحفوظة مع أي مصدر إحالة مسجل في الطلبات
  const byCode = new Map();
  adm.draftReferrals.forEach((r, idx) => {
    byCode.set(r.code, { ...r, savedIndex: idx });
  });
  state.orders.forEach((o) => {
    const c = String(o.refSource || "").trim().toLowerCase();
    if (c && !byCode.has(c)) {
      byCode.set(c, { code: c, label: `مصدر تلقائي (${c})`, commissionPct: 0, savedIndex: -1 });
    }
  });

  const rows = Array.from(byCode.values());
  if (!rows.length) {
    wrap.innerHTML = `<p style="font-size:0.82rem;color:var(--ink-muted);margin-top:6px;">لم تُنشئ روابط تتبع بعد — أنشئ أول رابط مثل <strong>tiktok</strong> أو اسم مسوّق لمتابعة مبيعاته.</p>`;
    return;
  }

  const baseUrl = `${window.location.origin}${window.location.pathname}`;
  wrap.innerHTML = rows.map((r) => {
    const matchedOrders = state.orders.filter((o) => String(o.refSource || "").toLowerCase() === r.code);
    const completedOrders = matchedOrders.filter((o) => o.status === "مكتمل");
    const rev = completedOrders.reduce((s, o) => s + estimateOrderAmount(o), 0);
    const comm = r.commissionPct > 0 ? Math.round((rev * r.commissionPct) / 100) : 0;
    const fullLink = `${baseUrl}?ref=${encodeURIComponent(r.code)}`;
    return `
      <div class="ref-admin-card">
        <div class="ref-admin-top">
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
            <span class="coupon-code-pill">?ref=${esc(r.code)}</span>
            <strong style="font-size:0.86rem;">${esc(r.label)}</strong>
            ${r.commissionPct > 0 ? `<span class="badge badge-accent">عمولة ${r.commissionPct}%</span>` : ""}
          </div>
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            <button type="button" class="btn btn-sm" data-ref-copy="${esc(fullLink)}">نسخ الرابط</button>
            ${r.savedIndex >= 0 ? `<button type="button" class="btn btn-sm btn-danger-soft" data-ref-del="${r.savedIndex}">حذف</button>` : ""}
          </div>
        </div>
        <div class="ref-stats-row">
          <span class="ref-stat-chip">إجمالي الطلبات: <strong>${matchedOrders.length}</strong></span>
          <span class="ref-stat-chip">المكتملة: <strong>${completedOrders.length}</strong></span>
          <span class="ref-stat-chip">المبيعات: <strong>${fmtPrice(rev)}</strong></span>
          ${r.commissionPct > 0 ? `<span class="ref-stat-chip" style="color:var(--success);">العمولة المستحقة: <strong>${fmtPrice(comm)}</strong></span>` : ""}
        </div>
      </div>
    `;
  }).join("");

  wrap.querySelectorAll("[data-ref-copy]").forEach((btn) => {
    btn.addEventListener("click", () => copyText(btn.getAttribute("data-ref-copy"), "تم نسخ رابط التتبع"));
  });
  wrap.querySelectorAll("[data-ref-del]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const idx = Number(btn.getAttribute("data-ref-del"));
      const code = adm.draftReferrals[idx]?.code || "";
      adm.draftReferrals.splice(idx, 1);
      try {
        await setDoc(doc(db, "settings", "store"), { referralLinks: adm.draftReferrals }, { merge: true });
        logAudit(`حذف رابط التتبع: ?ref=${code}`);
        showToast(`تم حذف الرابط ?ref=${code}`);
        renderReferralsEditor();
      } catch {
        showToast("تعذر حذف الرابط", "error");
      }
    });
  });
}

function renderCouponsEditor() {
  const wrap = $("couponsAdminList");
  if (!wrap) return;
  if (!adm.draftCoupons.length) {
    wrap.innerHTML = `<p style="font-size:0.82rem;color:var(--ink-muted);margin-top:8px;">لا توجد أكواد خصم مضافة حالياً.</p>`;
    return;
  }
  wrap.innerHTML = adm.draftCoupons.map((c, i) => `
    <div class="coupon-admin-row">
      <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
        <span class="coupon-code-pill">${esc(c.code)}</span>
        <span class="badge badge-accent">خصم ${c.type === "fixed" ? fmtPrice(c.value) : `${c.value}%`}</span>
        <span class="badge ${c.active ? "badge-success" : "badge-neutral"}">${c.active ? "فعّال" : "متوقف"}</span>
      </div>
      <div style="display:flex;align-items:center;gap:6px;">
        <button type="button" class="btn btn-sm" data-coup-toggle="${i}">${c.active ? "إيقاف" : "تفعيل"}</button>
        <button type="button" class="btn btn-sm btn-danger-soft" data-coup-del="${i}">حذف</button>
      </div>
    </div>
  `).join("");

  wrap.querySelectorAll("[data-coup-toggle]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const i = Number(btn.getAttribute("data-coup-toggle"));
      adm.draftCoupons[i].active = !adm.draftCoupons[i].active;
      try {
        await setDoc(doc(db, "settings", "store"), { coupons: adm.draftCoupons }, { merge: true });
        logAudit(`${adm.draftCoupons[i].active ? "تفعيل" : "إيقاف"} كود الخصم: ${adm.draftCoupons[i].code}`);
        renderCouponsEditor();
      } catch {
        showToast("تعذر تحديث حالة الكود", "error");
      }
    });
  });

  wrap.querySelectorAll("[data-coup-del]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const i = Number(btn.getAttribute("data-coup-del"));
      const code = adm.draftCoupons[i]?.code || "";
      adm.draftCoupons.splice(i, 1);
      try {
        await setDoc(doc(db, "settings", "store"), { coupons: adm.draftCoupons }, { merge: true });
        logAudit(`حذف كود الخصم: ${code}`);
        showToast(`تم حذف الكود ${code}`);
        renderCouponsEditor();
      } catch {
        showToast("تعذر حذف الكود", "error");
      }
    });
  });
}

function renderGiftPresetsEditor() {
  const wrap = $("giftPresetsEditorWrap");
  if (!wrap) return;
  if (!adm.draftGiftPresets.length) {
    wrap.innerHTML = `<div style="padding:12px;border:1px dashed var(--border-strong);border-radius:10px;font-size:0.82rem;color:var(--ink-muted);margin-bottom:10px;text-align:center;">لا توجد عبارات إهداء مضافة حالياً — اضغط «+ إضافة عبارة» لإضافة جملة جديدة.</div>`;
    return;
  }
  wrap.innerHTML = adm.draftGiftPresets.map((txt, i) => `
    <div class="gift-preset-edit-row">
      <input type="text" class="input" data-gp-val="${i}" placeholder="اكتب عبارة إهداء (مثال: استمتع باللعب يا بطل! 🎮)" value="${esc(txt)}" style="min-height:36px;font-size:0.85rem;flex:1;" />
      <div class="gift-preset-edit-actions">
        <button type="button" class="btn btn-icon btn-sm" data-gp-up="${i}" title="تحريك لأعلى" ${i === 0 ? "disabled" : ""}>↑</button>
        <button type="button" class="btn btn-icon btn-sm" data-gp-down="${i}" title="تحريك لأسفل" ${i === adm.draftGiftPresets.length - 1 ? "disabled" : ""}>↓</button>
        <button type="button" class="btn btn-sm btn-danger-soft" data-gp-del="${i}">حذف</button>
      </div>
    </div>
  `).join("");

  wrap.querySelectorAll("[data-gp-val]").forEach((inp) => {
    inp.addEventListener("input", () => {
      adm.draftGiftPresets[Number(inp.getAttribute("data-gp-val"))] = inp.value;
    });
  });
  wrap.querySelectorAll("[data-gp-up]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const idx = Number(btn.getAttribute("data-gp-up"));
      if (idx <= 0) return;
      const tmp = adm.draftGiftPresets[idx - 1];
      adm.draftGiftPresets[idx - 1] = adm.draftGiftPresets[idx];
      adm.draftGiftPresets[idx] = tmp;
      renderGiftPresetsEditor();
    });
  });
  wrap.querySelectorAll("[data-gp-down]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const idx = Number(btn.getAttribute("data-gp-down"));
      if (idx >= adm.draftGiftPresets.length - 1) return;
      const tmp = adm.draftGiftPresets[idx + 1];
      adm.draftGiftPresets[idx + 1] = adm.draftGiftPresets[idx];
      adm.draftGiftPresets[idx] = tmp;
      renderGiftPresetsEditor();
    });
  });
  wrap.querySelectorAll("[data-gp-del]").forEach((btn) => {
    btn.addEventListener("click", () => {
      adm.draftGiftPresets.splice(Number(btn.getAttribute("data-gp-del")), 1);
      renderGiftPresetsEditor();
    });
  });
}

function renderFaqEditor() {
  const wrap = $("faqEditorWrap");
  if (!wrap) return;
  wrap.innerHTML = adm.draftFaqs.map((f, i) => `
    <div class="faq-edit-row">
      <div style="display:flex;gap:8px;margin-bottom:8px;">
        <input type="text" class="input" data-faq-q="${i}" placeholder="السؤال" value="${esc(f.q)}" style="min-height:36px;font-size:0.86rem;" />
        <button type="button" class="btn btn-sm btn-danger-soft" data-faq-del="${i}">حذف</button>
      </div>
      <textarea class="textarea" data-faq-a="${i}" rows="2" placeholder="الإجابة" style="min-height:60px;font-size:0.84rem;">${esc(f.a)}</textarea>
    </div>
  `).join("");

  wrap.querySelectorAll("[data-faq-q]").forEach((inp) => {
    inp.addEventListener("input", () => { adm.draftFaqs[Number(inp.getAttribute("data-faq-q"))].q = inp.value; });
  });
  wrap.querySelectorAll("[data-faq-a]").forEach((inp) => {
    inp.addEventListener("input", () => { adm.draftFaqs[Number(inp.getAttribute("data-faq-a"))].a = inp.value; });
  });
  wrap.querySelectorAll("[data-faq-del]").forEach((btn) => {
    btn.addEventListener("click", () => { adm.draftFaqs.splice(Number(btn.getAttribute("data-faq-del")), 1); renderFaqEditor(); });
  });
}

/* =====================================================================
   التصدير والاستيراد (CSV / JSON)
   ===================================================================== */
function exportProductsCsv() {
  const header = ["العنوان", "التصنيف", "السعر", "السعر السابق", "الحالة", "النقرات", "رابط الدفع", "رابط التسليم"];
  const rows = state.products.map((p) => [
    csvCell(p.title),
    csvCell(p.category),
    Number(p.price) || 0,
    p.oldPrice || "",
    csvCell(p.hidden ? "مسودة" : "معروض"),
    Number(p.clicks) || 0,
    csvCell(p.paylink),
    csvCell(p.defaultDeliveryLink || "")
  ].join(","));
  downloadFile("\uFEFF" + [header.map(csvCell).join(","), ...rows].join("\n"), "amh-products.csv", "text/csv;charset=utf-8;");
  logAudit("تصدير ملف المنتجات (CSV)");
  showToast("تم تصدير المنتجات (CSV)", "success");
}

function exportOrdersCsv() {
  const header = ["المنتج", "العميل", "المبلغ", "رقم الإيصال", "الحالة", "هدية إلى", "التسليم", "التاريخ"];
  const rows = state.orders.map((o) => [
    csvCell(o.productName),
    csvCell(o.userEmail),
    estimateOrderAmount(o),
    csvCell(o.receipt),
    csvCell(o.status),
    csvCell(o.giftTo || ""),
    csvCell(o.deliveryLink || ""),
    csvCell(formatDate(o.createdAt))
  ].join(","));
  downloadFile("\uFEFF" + [header.map(csvCell).join(","), ...rows].join("\n"), "amh-orders.csv", "text/csv;charset=utf-8;");
  logAudit("تصدير ملف الطلبات (CSV)");
  showToast("تم تصدير الطلبات (CSV)", "success");
}

function exportJsonBackup() {
  const payload = {
    version: 2,
    exportedAt: new Date().toISOString(),
    settings: state.settings,
    products: state.products,
    orders: state.orders,
    reviews: state.reviews
  };
  downloadFile(JSON.stringify(payload, null, 2), "amh-store-backup.json", "application/json;charset=utf-8;");
  logAudit("تصدير نسخة احتياطية كاملة (JSON)");
  showToast("تم حفظ النسخة الاحتياطية (JSON)", "success");
}

async function handleImportJson(e) {
  const file = e.target.files?.[0];
  e.target.value = "";
  if (!file) return;
  try {
    const text = await file.text();
    const data = JSON.parse(text);
    const prods = Array.isArray(data.products) ? data.products : [];
    const hasSettings = Boolean(data.settings && typeof data.settings === "object");
    if (!prods.length && !hasSettings) {
      return showToast("ملف النسخة الاحتياطية لا يحتوي على بيانات صالحة", "error");
    }
    const ok = await confirmDialog({
      title: "استعادة النسخة الاحتياطية",
      message: `سيتم استعادة ${prods.length} منتج${hasSettings ? " وإعدادات المتجر" : ""} إلى Firestore (تُدمج مع البيانات الحالية).`,
      okLabel: "بدء الاستعادة",
      danger: false
    });
    if (!ok) return;

    if (hasSettings) {
      await setDoc(doc(db, "settings", "store"), data.settings, { merge: true });
    }
    for (const p of prods) {
      const { id, ...rest } = p;
      if (id) {
        await setDoc(doc(db, "products", String(id)), rest, { merge: true });
      } else {
        await addDoc(collection(db, "products"), rest);
      }
    }
    logAudit(`استعادة نسخة احتياطية (${prods.length} منتج)`);
    showToast("تمت استعادة البيانات بنجاح", "success");
  } catch (err) {
    console.error("Import JSON error:", err);
    showToast("تعذر قراءة أو استعادة الملف", "error");
  }
}

/* =====================================================================
   التهيئة والاشتراك في تحديثات المتجر
   ===================================================================== */
export function initAdmin() {
  if (adm.initialized) return;
  adm.initialized = true;

  document.querySelectorAll("[data-adm-nav]").forEach((btn) => {
    btn.addEventListener("click", () => navigateAdmin(btn.getAttribute("data-adm-nav")));
  });

  on("admNewProductTopBtn", "click", () => openProductEditor(null));

  onAdminUpdate((event) => {
    if (!isAdminUser()) return;

    // تنبيه صوتي هادئ عند وصول طلب جديد معلق
    if (event === "orders") {
      const pending = state.orders.filter((o) => o.status !== "مكتمل" && o.status !== "ملغي");
      if (adm.firstOrdersLoaded) {
        const hasNew = pending.some((o) => !adm.seenPendingIds.has(o.id));
        if (hasNew) {
          playNewOrderChime();
          showToast("وصل طلب جديد بانتظار المراجعة", "success");
        }
      }
      adm.seenPendingIds = new Set(pending.map((o) => o.id));
      adm.firstOrdersLoaded = true;
    }

    updateNavCounters();
    // عدم إعادة رسم محرر المنتج أثناء الكتابة فيه!
    if ($("adminView")?.classList.contains("hidden")) return;
    if (adm.section === "products" && adm.editorOpen) return;
    if (adm.section === "settings" && (event === "settings")) return;
    renderCurrentSection();
  });

  updateNavCounters();
}
