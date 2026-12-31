import { db, collection, addDoc, updateDoc, deleteDoc, doc, setDoc } from "./firebase-config.js";
import { state, showToast } from "./store.js";

let uploadedImageData = "";
let adminProdQuery = "";
let activeOrderFilter = "الكل";

function compressImageFile(file, maxWidth = 820, quality = 0.76) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("تعذر قراءة الصورة"));
    reader.onload = (ev) => {
      const img = new Image();
      img.onerror = () => reject(new Error("ملف الصورة غير صالح"));
      img.onload = () => {
        let w = img.width, h = img.height;
        if (w > maxWidth) { h = Math.round((h * maxWidth) / w); w = maxWidth; }
        const canvas = document.createElement("canvas");
        canvas.width = w; canvas.height = h;
        const ctx = canvas.getContext("2d");
        ctx.drawImage(img, 0, 0, w, h);
        let dataUrl = canvas.toDataURL("image/webp", quality);
        if (!dataUrl.startsWith("data:image/webp")) dataUrl = canvas.toDataURL("image/jpeg", quality);
        if (dataUrl.length > 480000) dataUrl = canvas.toDataURL("image/jpeg", 0.55);
        resolve(dataUrl);
      };
      img.src = ev.target.result;
    };
    reader.readAsDataURL(file);
  });
}

function setAdminImagePreview(src, sizeKb = null) {
  uploadedImageData = src || "";
  const box = document.getElementById("uploadPreviewBox");
  const img = document.getElementById("uploadPreviewImg");
  const lbl = document.getElementById("uploadSizeLabel");
  if (src) {
    img.src = src;
    lbl.textContent = sizeKb ? `تم ضغط الصورة بنجاح (${sizeKb} KB)` : "صورة المنتج الحالية";
    box.classList.remove("hidden");
  } else {
    img.src = "";
    box.classList.add("hidden");
  }
  updateLivePreview();
}

function updateLivePreview() {
  const title = document.getElementById("pTitle").value.trim() || "اسم المنتج سيظهر هنا";
  const cat = document.getElementById("pCategory").value.trim() || "التصنيف";
  const badge = document.getElementById("pBadge").value.trim();
  const price = Number(document.getElementById("pPrice").value) || 0;
  const oldPrice = Number(document.getElementById("pOldPrice").value) || 0;
  const desc = document.getElementById("pDesc").value.trim() || "وصف المنتج المختصر سيظهر هنا للعملاء...";
  const imgUrl = uploadedImageData || document.getElementById("pImage").value.trim();
  const disc = oldPrice > price && price > 0 ? Math.round(((oldPrice - price) / oldPrice) * 100) : 0;

  document.getElementById("lpCat").textContent = cat;
  document.getElementById("lpTitle").textContent = title;
  document.getElementById("lpDesc").textContent = desc;
  document.getElementById("lpPrice").innerHTML = `${price} ريال ${oldPrice > price ? `<span class="old-price" style="font-size:0.82rem;">${oldPrice} ريال</span>` : ""}`;
  document.getElementById("lpImgWrap").innerHTML = `
    ${imgUrl ? `<img src="${imgUrl}" alt="${title}">` : `<div class="img-fallback">AMH<small>${cat}</small></div>`}
    ${badge ? `<span class="card-badge">${badge}</span>` : ""}
    ${disc ? `<span class="discount-tag">خصم ${disc}%</span>` : ""}
  `;
}

// مولّد بوستر إعلاني سريع (1080x1350) بضغطة زر من لوحة المطور
function generatePromoPoster(p) {
  const canvas = document.createElement("canvas");
  canvas.width = 1080;
  canvas.height = 1350;
  const ctx = canvas.getContext("2d");

  const grad = ctx.createLinearGradient(0, 0, 1080, 1350);
  grad.addColorStop(0, "#070b14");
  grad.addColorStop(1, "#142036");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 1080, 1350);

  ctx.fillStyle = "#f59e0b";
  ctx.font = "bold 46px Tajawal, sans-serif";
  ctx.textAlign = "center";
  ctx.fillText("متجر AMH • عرض خاص", 540, 130);

  const drawTextAndSave = () => {
    ctx.fillStyle = "#f8fafc";
    ctx.font = "bold 62px Tajawal, sans-serif";
    ctx.fillText(p.title, 540, 960);

    ctx.fillStyle = "#94a3b8";
    ctx.font = "bold 36px Tajawal, sans-serif";
    ctx.fillText(p.category || "منتج رقمي", 540, 1030);

    ctx.fillStyle = "#f59e0b";
    ctx.font = "bold 76px Tajawal, sans-serif";
    ctx.fillText(`${p.price} ريال`, 540, 1150);

    ctx.fillStyle = "#10b981";
    ctx.font = "bold 32px Tajawal, sans-serif";
    ctx.fillText("دفع فوري عبر Apple Pay و مدى", 540, 1250);

    const a = document.createElement("a");
    a.href = canvas.toDataURL("image/png");
    a.download = `poster-${p.title.replace(/\s+/g, "-")}.png`;
    a.click();
    showToast("🎨 تم توليد وحفظ البوستر الإعلاني");
  };

  if (p.image) {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(90, 200, 900, 620, 36);
      ctx.clip();
      ctx.drawImage(img, 90, 200, 900, 620);
      ctx.restore();
      drawTextAndSave();
    };
    img.onerror = drawTextAndSave;
    img.src = p.image;
  } else {
    drawTextAndSave();
  }
}

export function updateAdminKPIs() {
  document.getElementById("kpiProducts").textContent = state.products.length;
  document.getElementById("kpiClicks").textContent = state.products.reduce((s, p) => s + (p.clicks || 0), 0);
  document.getElementById("kpiOrders").textContent = state.orders.length;
  document.getElementById("kpiReviews").textContent = state.reviews.length;

  const pendingCnt = state.orders.filter(o => o.status !== "مكتمل").length;
  const tp = document.getElementById("tabProductsCount");
  const to = document.getElementById("tabPendingOrders");
  const tr = document.getElementById("tabReviewsCount");
  if (tp) tp.textContent = state.products.length;
  if (to) to.textContent = pendingCnt;
  if (tr) tr.textContent = state.reviews.length;
}

export function renderAdminList() {
  document.getElementById("productsCount").textContent = state.products.length;
  const list = document.getElementById("adminProductsList");
  if (!list) return;
  list.innerHTML = "";
  const filtered = state.products.filter(p =>
    !adminProdQuery || p.title.includes(adminProdQuery) || p.category.includes(adminProdQuery)
  );
  if (!filtered.length) {
    list.innerHTML = `<p style="color:var(--muted);">لا توجد منتجات مطابقة — أضف أول منتج من النموذج.</p>`;
    return;
  }
  filtered.forEach(p => {
    const item = document.createElement("div");
    item.className = "admin-item";
    item.innerHTML = `
      <div style="display:flex;align-items:center;gap:10px;min-width:180px;flex:1;">
        ${p.image ? `<img src="${p.image}" class="admin-thumb" alt="${p.title}">` : `<div class="admin-thumb-fallback">AMH</div>`}
        <div class="admin-item-info">
          <h4>${p.title} <span class="status-chip ${p.hidden ? "status-hidden" : "status-live"}">${p.hidden ? "مخفي" : "معروض"}</span></h4>
          <p>${p.category} • ${p.price} ريال • 👆 ${p.clicks || 0} نقرة</p>
        </div>
      </div>
      <div class="admin-item-actions" style="flex-wrap:wrap;">
        <button type="button" class="btn poster-btn" style="padding:6px 10px;font-size:0.8rem;">🎨 بوستر</button>
        <button type="button" class="btn toggle-vis-btn" style="padding:6px 10px;font-size:0.8rem;">${p.hidden ? "👁️ إظهار" : "🙈 إخفاء"}</button>
        <button type="button" class="btn dup-btn" style="padding:6px 10px;font-size:0.8rem;">📋 تكرار</button>
        <button type="button" class="btn edit-btn" style="padding:6px 10px;font-size:0.8rem;">تعديل</button>
        <button type="button" class="btn btn-danger del-btn" style="padding:6px 10px;font-size:0.8rem;">حذف</button>
      </div>
    `;
    item.querySelector(".poster-btn").onclick = () => generatePromoPoster(p);
    item.querySelector(".toggle-vis-btn").onclick = async () => {
      await updateDoc(doc(db, "products", p.id), { hidden: !p.hidden });
      showToast(p.hidden ? "تم إظهار المنتج للعملاء" : "تم إخفاء المنتج مؤقتاً");
    };
    item.querySelector(".dup-btn").onclick = () => duplicateProduct(p);
    item.querySelector(".edit-btn").onclick = () => fillEditForm(p);
    item.querySelector(".del-btn").onclick = async () => {
      if (confirm("حذف هذا المنتج نهائياً؟")) { await deleteDoc(doc(db, "products", p.id)); showToast("تم حذف المنتج"); }
    };
    list.appendChild(item);
  });
}

function fillEditForm(p) {
  document.getElementById("editId").value = p.id;
  document.getElementById("pTitle").value = p.title;
  document.getElementById("pCategory").value = p.category;
  document.getElementById("pBadge").value = p.badge || "";
  document.getElementById("pPrice").value = p.price;
  document.getElementById("pOldPrice").value = p.oldPrice || "";
  document.getElementById("pPaylink").value = p.paylink;
  document.getElementById("pImage").value = (p.image && !p.image.startsWith("data:")) ? p.image : "";
  document.getElementById("pDesc").value = p.description;
  document.getElementById("pHidden").checked = !!p.hidden;
  setAdminImagePreview(p.image || "");
  document.getElementById("formTitle").textContent = "تعديل المنتج";
  document.getElementById("cancelEditBtn").classList.remove("hidden");
  document.getElementById("productForm").scrollIntoView({ behavior: "smooth", block: "start" });
}

function duplicateProduct(p) {
  fillEditForm(p);
  document.getElementById("editId").value = "";
  document.getElementById("pTitle").value = `${p.title} (نسخة)`;
  document.getElementById("formTitle").textContent = "إضافة منتج جديد (منسوخ)";
  updateLivePreview();
}

function resetForm() {
  document.getElementById("productForm").reset();
  document.getElementById("editId").value = "";
  document.getElementById("pImageFile").value = "";
  setAdminImagePreview("");
  document.getElementById("formTitle").textContent = "إضافة منتج جديد";
  document.getElementById("cancelEditBtn").classList.add("hidden");
}

export function renderAdminOrders() {
  const el = document.getElementById("adminOrdersList");
  if (!el) return;
  const filtered = state.orders.filter(o => activeOrderFilter === "الكل" || o.status === activeOrderFilter);
  if (!filtered.length) { el.innerHTML = `<p style="color:var(--muted);">لا توجد طلبات ضمن هذا الفلتر حالياً.</p>`; return; }
  el.innerHTML = "";
  filtered.forEach(o => {
    const row = document.createElement("div");
    row.className = "order-row";
    row.style.flexDirection = "column";
    row.style.alignItems = "stretch";
    row.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">
        <div>
          <strong>${o.productName}</strong>
          <span style="color:var(--muted);font-size:0.84rem;">(${o.userEmail})</span>
          <div style="font-size:0.82rem;color:${o.status === "مكتمل" ? "var(--emerald)" : "var(--gold)"};">إيصال: ${o.receipt} • ${o.status}</div>
        </div>
        <div style="display:flex;gap:6px;">
          ${o.deliveryLink ? `<a href="${o.deliveryLink}" target="_blank" rel="noopener" class="btn" style="padding:6px 10px;font-size:0.8rem;">فتح الرابط</a>` : ""}
          <button type="button" class="btn btn-danger del-order-btn" style="padding:6px 10px;font-size:0.8rem;">حذف</button>
        </div>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px;">
        <input type="url" class="input delivery-input" style="flex:1;min-width:200px;" placeholder="رابط التسليم / التحميل" value="${o.deliveryLink || ""}" />
        <button type="button" class="btn btn-emerald approve-btn">${o.status === "مكتمل" ? "تحديث الرابط" : "اعتماد التسليم"}</button>
      </div>
    `;
    row.querySelector(".approve-btn").onclick = async () => {
      const linkVal = row.querySelector(".delivery-input").value.trim();
      await updateDoc(doc(db, "orders", o.id), { status: "مكتمل", deliveryLink: linkVal });
      showToast("تم اعتماد الطلب وحفظ رابط التسليم");
    };
    row.querySelector(".del-order-btn").onclick = async () => {
      if (confirm("حذف سجل هذا الطلب نهائياً؟")) { await deleteDoc(doc(db, "orders", o.id)); showToast("تم حذف الطلب"); }
    };
    el.appendChild(row);
  });
}

export function renderAdminReviews() {
  const el = document.getElementById("adminReviewsList");
  if (!el) return;
  if (!state.reviews.length) { el.innerHTML = `<p style="color:var(--muted);">لا توجد تقييمات بعد.</p>`; return; }
  el.innerHTML = "";
  state.reviews.forEach(r => {
    const row = document.createElement("div");
    row.className = "order-row";
    row.innerHTML = `
      <div style="flex:1;min-width:200px;">
        <div style="color:var(--gold);font-weight:900;">${"★".repeat(r.rating)}${"☆".repeat(5 - r.rating)}</div>
        <strong>${r.productTitle}</strong> <span style="color:var(--muted);font-size:0.82rem;">(${r.userEmail})</span>
        <p style="font-size:0.86rem;color:var(--muted);margin-top:4px;">${r.comment}</p>
      </div>
      <button type="button" class="btn btn-danger del-rev-btn" style="align-self:center;padding:6px 12px;font-size:0.8rem;">حذف التقييم</button>
    `;
    row.querySelector(".del-rev-btn").onclick = async () => {
      if (confirm("حذف هذا التقييم نهائياً؟")) { await deleteDoc(doc(db, "reviews", r.id)); showToast("تم حذف التقييم"); }
    };
    el.appendChild(row);
  });
}

function downloadBlob(content, filename, type) {
  const blob = new Blob([content], { type });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
}

export function initAdminListeners() {
  document.querySelectorAll("[data-admin-tab]").forEach(btn => {
    btn.onclick = () => {
      const target = btn.getAttribute("data-admin-tab");
      document.querySelectorAll("[data-admin-tab]").forEach(b => b.classList.toggle("active", b === btn));
      document.getElementById("adminTabProducts").classList.toggle("hidden", target !== "products");
      document.getElementById("adminTabOrders").classList.toggle("hidden", target !== "orders");
      document.getElementById("adminTabReviews").classList.toggle("hidden", target !== "reviews");
      document.getElementById("adminTabSettings").classList.toggle("hidden", target !== "settings");
    };
  });

  document.querySelectorAll("[data-order-filter]").forEach(btn => {
    btn.onclick = () => {
      activeOrderFilter = btn.getAttribute("data-order-filter");
      document.querySelectorAll("[data-order-filter]").forEach(b => b.classList.toggle("active", b === btn));
      renderAdminOrders();
    };
  });

  document.getElementById("adminProdSearch").oninput = (e) => { adminProdQuery = e.target.value.trim(); renderAdminList(); };
  document.getElementById("cancelEditBtn").onclick = resetForm;

  const pImageFileEl = document.getElementById("pImageFile");
  pImageFileEl.onchange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith("image/")) return alert("يرجى اختيار ملف صورة فقط.");
    try {
      showToast("⏳ جاري تجهيز وضغط الصورة...");
      const compressed = await compressImageFile(file);
      const kb = Math.round((compressed.length * 3) / 4 / 1024);
      if (kb > 650) return alert("حجم الصورة كبير جداً حتى بعد الضغط، جرب صورة أصغر.");
      document.getElementById("pImage").value = "";
      setAdminImagePreview(compressed, kb);
      showToast(`✅ تم تجهيز الصورة (${kb} KB)`);
    } catch { alert("تعذر معالجة الصورة."); }
  };

  document.getElementById("removeImgBtn").onclick = () => {
    pImageFileEl.value = "";
    document.getElementById("pImage").value = "";
    setAdminImagePreview("");
  };

  const dropZone = document.getElementById("uploadDropZone");
  dropZone.addEventListener("dragover", (e) => { e.preventDefault(); dropZone.classList.add("dragover"); });
  dropZone.addEventListener("dragleave", () => dropZone.classList.remove("dragover"));
  dropZone.addEventListener("drop", (e) => {
    e.preventDefault(); dropZone.classList.remove("dragover");
    const file = e.dataTransfer?.files?.[0];
    if (file) {
      const dt = new DataTransfer(); dt.items.add(file); pImageFileEl.files = dt.files;
      pImageFileEl.dispatchEvent(new Event("change"));
    }
  });

  ["pTitle", "pCategory", "pBadge", "pPrice", "pOldPrice", "pDesc", "pImage"].forEach(id => {
    document.getElementById(id).addEventListener("input", updateLivePreview);
  });

  document.getElementById("productForm").onsubmit = async (e) => {
    e.preventDefault();
    const btn = document.getElementById("saveProdBtn");
    btn.textContent = "جاري الحفظ..."; btn.disabled = true;
    const editId = document.getElementById("editId").value;
    const finalImage = uploadedImageData || document.getElementById("pImage").value.trim();
    const data = {
      title: document.getElementById("pTitle").value.trim(),
      category: document.getElementById("pCategory").value.trim(),
      badge: document.getElementById("pBadge").value.trim(),
      price: Number(document.getElementById("pPrice").value),
      oldPrice: document.getElementById("pOldPrice").value ? Number(document.getElementById("pOldPrice").value) : null,
      paylink: document.getElementById("pPaylink").value.trim(),
      image: finalImage,
      description: document.getElementById("pDesc").value.trim(),
      hidden: document.getElementById("pHidden").checked
    };
    try {
      if (editId) { await updateDoc(doc(db, "products", editId), data); showToast("✅ تم تحديث المنتج"); }
      else { data.createdAt = Date.now(); data.clicks = 0; await addDoc(collection(db, "products"), data); showToast("✅ تم نشر المنتج"); }
      resetForm();
    } catch { alert("تعذر الحفظ! تأكد من تسجيل الدخول بإيميل المطور."); }
    finally { btn.textContent = "حفظ ونشر"; btn.disabled = false; }
  };

  document.getElementById("saveStoreSettingsBtn").onclick = async () => {
    const data = {
      bannerText: document.getElementById("bannerTextInput").value.trim() || "عروض إطلاق حصرية على المنتجات الرقمية",
      promoCode: (document.getElementById("promoCodeInput").value.trim() || "AMH15").toUpperCase(),
      promoDiscount: Math.min(80, Math.max(1, Number(document.getElementById("promoDiscountInput").value) || 15)),
      maintenance: document.getElementById("maintenanceToggle").checked
    };
    await setDoc(doc(db, "settings", "store"), data, { merge: true });
    showToast("تم حفظ إعدادات المتجر وكود الخصم");
  };

  document.getElementById("exportCsvBtn").onclick = () => {
    const header = ["العنوان", "التصنيف", "السعر", "الحالة", "النقرات", "رابط الدفع"];
    const rows = state.products.map(p => [`"${p.title}"`, `"${p.category}"`, p.price, p.hidden ? "مخفي" : "معروض", p.clicks || 0, `"${p.paylink}"`].join(","));
    downloadBlob("\uFEFF" + [header.join(","), ...rows].join("\n"), "amh-products.csv", "text/csv;charset=utf-8;");
    showToast("تم تصدير المنتجات (CSV)");
  };

  const exportOrdersCsv = () => {
    const header = ["العميل", "المنتج", "رقم الإيصال", "الحالة", "رابط التسليم"];
    const rows = state.orders.map(o => [`"${o.userEmail}"`, `"${o.productName}"`, `"${o.receipt}"`, `"${o.status}"`, `"${o.deliveryLink || ""}"`].join(","));
    downloadBlob("\uFEFF" + [header.join(","), ...rows].join("\n"), "amh-orders.csv", "text/csv;charset=utf-8;");
    showToast("تم تصدير الطلبات (CSV)");
  };
  document.getElementById("exportOrdersCsvBtn").onclick = exportOrdersCsv;
  document.getElementById("exportOrdersCsvBtn2").onclick = exportOrdersCsv;

  document.getElementById("exportJsonBackupBtn").onclick = () => {
    const payload = { exportedAt: new Date().toISOString(), settings: state.storeSettings, products: state.products, orders: state.orders, reviews: state.reviews };
    downloadBlob(JSON.stringify(payload, null, 2), "amh-store-backup.json", "application/json;charset=utf-8;");
    showToast("تم حفظ النسخة الاحتياطية (JSON)");
  };

  updateLivePreview();
}


import { onSnapshot } from "./firebase-config.js";

let abandonedCarts = [];
let auditLogs = [];

export function logAdminAudit(action) {
  const entry = { action, at: new Date().toLocaleString("ar-SA") };
  auditLogs = [entry, ...auditLogs].slice(0, 25);
  localStorage.setItem("amh_audit_log", JSON.stringify(auditLogs));
  renderAuditLog();
}

function renderAuditLog() {
  const el = document.getElementById("adminAuditLogList");
  if (!el) return;
  if (!auditLogs.length) {
    el.innerHTML = `<p style="color:var(--muted);font-size:0.86rem;">لا توجد سجلات نشاط بعد.</p>`;
    return;
  }
  el.innerHTML = auditLogs.map(a => `
    <div class="order-row"><span>${a.action}</span><small style="color:var(--muted);">${a.at}</small></div>
  `).join("");
}

function renderStoreHealthChecker() {
  const el = document.getElementById("storeHealthBox");
  if (!el) return;
  const noImg = state.products.filter(p => !p.image).length;
  const noLink = state.products.filter(p => !p.paylink).length;
  const hiddenCnt = state.products.filter(p => p.hidden).length;
  const pendingOrd = state.orders.filter(o => o.status !== "مكتمل").length;

  el.innerHTML = `
    <div class="health-grid">
      <div class="health-card ${noImg ? "warn" : "ok"}"><strong>${noImg}</strong><span>منتجات بدون صورة</span></div>
      <div class="health-card ${noLink ? "warn" : "ok"}"><strong>${noLink}</strong><span>منتجات بدون رابط دفع</span></div>
      <div class="health-card"><strong>${hiddenCnt}</strong><span>مسودات مخفية</span></div>
      <div class="health-card ${pendingOrd ? "warn" : "ok"}"><strong>${pendingOrd}</strong><span>طلبات بانتظار الاعتماد</span></div>
    </div>
  `;
}

function renderAbandonedCarts() {
  const el = document.getElementById("adminAbandonedList");
  if (!el) return;
  if (!abandonedCarts.length) {
    el.innerHTML = `<p style="color:var(--muted);font-size:0.86rem;">لا توجد سلات متروكة حالياً.</p>`;
    return;
  }
  el.innerHTML = abandonedCarts.map(c => `
    <div class="order-row">
      <div>
        <strong>${c.userEmail}</strong>
        <div style="font-size:0.82rem;color:var(--muted);">${(c.items || []).map(i => `${i.title} (x${i.qty})`).join("، ")}</div>
      </div>
      <span style="color:var(--gold);font-weight:800;">${c.total || 0} ريال</span>
    </div>
  `).join("");
}

function renderKeysVaultOptions() {
  const sel = document.getElementById("vaultProductSelect");
  if (!sel) return;
  sel.innerHTML = state.products.map(p => `<option value="${p.id}">${p.title}</option>`).join("");
  renderVaultKeysList();
}

function renderVaultKeysList() {
  const sel = document.getElementById("vaultProductSelect");
  const list = document.getElementById("vaultKeysList");
  if (!sel || !list) return;
  const prod = state.products.find(p => p.id === sel.value);
  const keys = prod?.licenseKeys || [];
  if (!keys.length) {
    list.innerHTML = `<p style="color:var(--muted);font-size:0.84rem;">لا توجد أكواد محفوظة لهذا المنتج.</p>`;
    return;
  }
  list.innerHTML = keys.map(k => `
    <span class="key-pill ${k.used ? "used" : ""}">${k.code} ${k.used ? "(مستخدم)" : "(متاح)"}</span>
  `).join("");
}

export function initPhase3Admin() {
  auditLogs = JSON.parse(localStorage.getItem("amh_audit_log") || "[]");
  renderAuditLog();
  renderStoreHealthChecker();
  renderKeysVaultOptions();

  // Attach receipt image inside ordersModal if not present
  const ordModal = document.querySelector("#ordersModal .modal");
  if (ordModal && !document.getElementById("ordReceiptFile")) {
    const wrap = document.createElement("div");
    wrap.className = "form-group";
    wrap.innerHTML = `
      <label class="upload-zone" for="ordReceiptFile" style="padding:10px;">
        <span id="ordReceiptFileLabel" style="font-size:0.84rem;font-weight:800;">إرفاق صورة الإيصال (اختياري)</span>
        <input type="file" id="ordReceiptFile" accept="image/*" class="hidden" />
      </label>
    `;
    const subBtn = document.getElementById("submitOrderBtn");
    if (subBtn) ordModal.insertBefore(wrap, subBtn);
    window.AMH_CART?.initCartListeners?.();
  }

  // Add Phase 3 card inside adminTabSettings
  const settingsTab = document.getElementById("adminTabSettings");
  if (settingsTab && !document.getElementById("phase3AdminBox")) {
    const box = document.createElement("div");
    box.id = "phase3AdminBox";
    box.className = "box";
    box.style.marginTop = "20px";
    box.innerHTML = `
      <h2>🩺 فاحص صحة المتجر والقوالب الموسمية</h2>
      <div id="storeHealthBox"></div>
      <div style="margin-bottom:14px;">
        <label style="display:block;font-size:0.84rem;font-weight:700;margin-bottom:6px;">قوالب موسمية سريعة</label>
        <div class="season-bar">
          <button type="button" class="btn" data-season="gold">✨ افتراضي ذهبي</button>
          <button type="button" class="btn" data-season="emerald">🌙 رمضان / زمردي</button>
          <button type="button" class="btn" data-season="blue">🎓 موسم الاختبارات</button>
        </div>
      </div>

      <div class="form-row" style="margin-bottom:14px;">
        <div class="form-group">
          <label>خصم جماعي على كل المنتجات %</label>
          <input type="number" id="bulkDiscountPct" class="input" min="1" max="70" placeholder="20" />
        </div>
        <div style="display:flex;align-items:flex-end;margin-bottom:12px;">
          <button type="button" id="applyBulkDiscountBtn" class="btn btn-gold" style="width:100%;justify-content:center;">تطبيق الخصم الجماعي</button>
        </div>
      </div>

      <h3 style="font-size:1rem;margin-bottom:8px;">🔑 موزّع أكواد التفعيل الفردية</h3>
      <div class="form-row">
        <select id="vaultProductSelect" class="input"></select>
        <input type="text" id="vaultNewKeysInput" class="input" placeholder="أدخل أكواد مفصولة بفاصلة" />
      </div>
      <button type="button" id="saveVaultKeysBtn" class="btn btn-emerald" style="margin-bottom:10px;">حفظ الأكواد</button>
      <div id="vaultKeysList" style="margin-bottom:16px;"></div>

      <h3 style="font-size:1rem;margin-bottom:8px;">🛒 السلات المتروكة</h3>
      <div id="adminAbandonedList" style="margin-bottom:16px;"></div>

      <h3 style="font-size:1rem;margin-bottom:8px;">📜 سجل نشاط المطور (Audit Log)</h3>
      <div id="adminAuditLogList"></div>
    `;
    settingsTab.appendChild(box);
  }

  document.querySelectorAll("[data-season]").forEach(btn => {
    btn.onclick = () => {
      const s = btn.getAttribute("data-season");
      document.documentElement.setAttribute("data-accent", s);
      localStorage.setItem("amh_accent", s);
      logAdminAudit(`تغيير القالب الموسمي إلى: ${s}`);
      showToast("تم تطبيق القالب الموسمي");
    };
  });

  document.getElementById("applyBulkDiscountBtn")?.addEventListener("click", async () => {
    const pct = Number(document.getElementById("bulkDiscountPct").value);
    if (!pct || pct < 1 || pct > 70) return alert("أدخل نسبة بين 1 و 70.");
    for (const p of state.products) {
      const oldP = p.oldPrice || p.price;
      const newP = Math.max(1, Math.round(oldP * (1 - pct / 100)));
      await updateDoc(doc(db, "products", p.id), { oldPrice: oldP, price: newP }).catch(() => {});
    }
    logAdminAudit(`تطبيق خصم جماعي ${pct}% على المنتجات`);
    showToast(`تم تطبيق خصم ${pct}%`);
  });

  document.getElementById("vaultProductSelect")?.addEventListener("change", renderVaultKeysList);
  document.getElementById("saveVaultKeysBtn")?.addEventListener("click", async () => {
    const pid = document.getElementById("vaultProductSelect").value;
    const raw = document.getElementById("vaultNewKeysInput").value.trim();
    if (!pid || !raw) return alert("اختر المنتج وأدخل الأكواد.");
    const prod = state.products.find(p => p.id === pid);
    const existing = prod?.licenseKeys || [];
    const added = raw.split(",").map(s => s.trim()).filter(Boolean).map(code => ({ code, used: false }));
    await updateDoc(doc(db, "products", pid), { licenseKeys: [...existing, ...added] });
    document.getElementById("vaultNewKeysInput").value = "";
    logAdminAudit(`إضافة ${added.length} كود تفعيل للمنتج: ${prod?.title || pid}`);
    showToast("تم حفظ أكواد التفعيل");
  });

  // Subscribe to abandoned carts
  onSnapshot(query(collection(db, "abandoned_carts"), orderBy("updatedAt", "desc")), (snap) => {
    abandonedCarts = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    renderAbandonedCarts();
  }, () => {});

  // Enhance admin orders rows with receipt thumbnail & auto license key assignment
  const origRenderOrders = renderAdminOrders;
  window.__origRenderOrders = origRenderOrders;
  const enhanceOrdersView = () => {
    const el = document.getElementById("adminOrdersList");
    if (!el) return;
    el.querySelectorAll(".order-row").forEach((row, idx) => {
      const o = state.orders.filter(x => activeOrderFilter === "الكل" || x.status === activeOrderFilter)[idx];
      if (!o || row.dataset.p3Enhanced) return;
      row.dataset.p3Enhanced = "1";
      if (o.receiptImage) {
        const img = document.createElement("img");
        img.src = o.receiptImage;
        img.className = "receipt-thumb";
        img.alt = "إيصال العميل";
        row.prepend(img);
      }
      const approveBtn = row.querySelector(".approve-btn");
      const inp = row.querySelector(".delivery-input");
      if (approveBtn && inp) {
        approveBtn.onclick = async () => {
          let linkVal = inp.value.trim();
          const matchedProd = state.products.find(p => p.title === o.productName);
          if (!linkVal && matchedProd?.licenseKeys?.length) {
            const freeIdx = matchedProd.licenseKeys.findIndex(k => !k.used);
            if (freeIdx !== -1) {
              const updatedKeys = [...matchedProd.licenseKeys];
              const code = updatedKeys[freeIdx].code;
              updatedKeys[freeIdx] = { ...updatedKeys[freeIdx], used: true };
              await updateDoc(doc(db, "products", matchedProd.id), { licenseKeys: updatedKeys });
              linkVal = `KEY:${code}`;
            }
          }
          await updateDoc(doc(db, "orders", o.id), { status: "مكتمل", deliveryLink: linkVal });
          logAdminAudit(`اعتماد طلب ${o.productName} للعميل ${o.userEmail}`);
          showToast("تم اعتماد الطلب وحفظ التسليم");
        };
      }
    });
  };
  const mo = new MutationObserver(enhanceOrdersView);
  const ordListEl = document.getElementById("adminOrdersList");
  if (ordListEl) mo.observe(ordListEl, { childList: true });
}
