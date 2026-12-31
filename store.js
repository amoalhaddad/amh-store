import {
  db, auth, collection, addDoc, updateDoc, doc, onSnapshot, query, orderBy, increment,
  onAuthStateChanged, signOut, sendEmailVerification, sendPasswordResetEmail, reload,
  signInWithEmailAndPassword, createUserWithEmailAndPassword, ADMIN_EMAIL
} from "./firebase-config.js";

export const state = {
  products: [],
  reviews: [],
  orders: [],
  storeSettings: { bannerText: "عروض إطلاق حصرية على المنتجات الرقمية", promoCode: "AMH15", promoDiscount: 15, maintenance: false },
  wishlist: JSON.parse(localStorage.getItem("amh_wishlist") || "[]"),
  cart: JSON.parse(localStorage.getItem("amh_cart") || "[]"),
  appliedPromo: null,
  currentUser: null,
  activeCategory: "الكل",
  onlyWishlist: false,
  sortMode: "newest",
  listMode: false,
  searchQuery: "",
  maxPriceFilter: 200,
  compareList: [],
  recentlyViewed: JSON.parse(localStorage.getItem("amh_recent") || "[]"),
  authMode: "login",
  deepLinkProductId: new URLSearchParams(window.location.search).get("product") || ""
};

const listeners = [];
export function onStateChange(fn) { listeners.push(fn); }
export function emitStateChange() { listeners.forEach(fn => fn(state)); }

export function fmtPrice(sar) {
  return `${Math.round(Number(sar) || 0)} ريال`;
}

export function showToast(msg) {
  const t = document.getElementById("toastBox");
  if (!t) return;
  t.textContent = msg;
  t.classList.remove("hidden");
  clearTimeout(window.__toastTimer);
  window.__toastTimer = setTimeout(() => t.classList.add("hidden"), 3500);
}

export function switchView(view) {
  document.getElementById("storeView")?.classList.toggle("hidden", view !== "store");
  document.getElementById("adminView")?.classList.toggle("hidden", view !== "admin");
}

export function requireVerifiedUser() {
  if (!state.currentUser) {
    alert("سجّل دخولك أولاً عشان نتابع طلبك بعد الدفع.");
    document.getElementById("authModal")?.classList.remove("hidden");
    return false;
  }
  const isAdmin = state.currentUser.email.toLowerCase() === ADMIN_EMAIL.toLowerCase();
  if (!state.currentUser.emailVerified && !isAdmin) {
    alert("يرجى تأكيد بريدك الإلكتروني أولاً عبر رابط التفعيل المرسل إليك.");
    return false;
  }
  return true;
}

export function getProductGallery(p) {
  const imgs = [];
  if (Array.isArray(p.gallery)) {
    p.gallery.forEach(u => { if (u && !imgs.includes(u)) imgs.push(u); });
  }
  if (p.image && !imgs.includes(p.image)) imgs.unshift(p.image);
  return imgs;
}

export function addRecent(p) {
  state.recentlyViewed = [{ id: p.id, title: p.title }, ...state.recentlyViewed.filter(x => x.id !== p.id)].slice(0, 5);
  localStorage.setItem("amh_recent", JSON.stringify(state.recentlyViewed));
  renderRecent();
}

export function renderRecent() {
  const sec = document.getElementById("recentSection");
  const list = document.getElementById("recentList");
  if (!sec || !list) return;
  if (!state.recentlyViewed.length) { sec.classList.add("hidden"); return; }
  sec.classList.remove("hidden");
  list.innerHTML = "";
  state.recentlyViewed.forEach(item => {
    const p = state.products.find(x => x.id === item.id);
    if (!p) return;
    const c = document.createElement("button");
    c.className = "recent-chip";
    c.textContent = p.title;
    c.onclick = () => openQuickView(p);
    list.appendChild(c);
  });
}

export function toggleCompare(id) {
  if (state.compareList.includes(id)) {
    state.compareList = state.compareList.filter(x => x !== id);
  } else {
    if (state.compareList.length >= 3) return alert("يمكن مقارنة حتى 3 منتجات كحد أقصى.");
    state.compareList.push(id);
  }
  const cmpCount = document.getElementById("cmpCount");
  if (cmpCount) cmpCount.textContent = state.compareList.length;
  renderStore();
}

export function openQuickView(p) {
  addRecent(p);
  const gallery = getProductGallery(p);
  let activeIdx = 0;
  const shareUrl = `${window.location.origin}${window.location.pathname}?product=${encodeURIComponent(p.id)}`;

  const renderQvBody = () => {
    const curImg = gallery[activeIdx] || "";
    const thumbsHtml = gallery.length > 1 ? `
      <div style="display:flex;gap:8px;margin-bottom:12px;overflow-x:auto;padding-bottom:4px;">
        ${gallery.map((g, i) => `<img src="${g}" data-gidx="${i}" style="width:68px;height:48px;object-fit:cover;border-radius:8px;cursor:pointer;border:2px solid ${i === activeIdx ? 'var(--gold)' : 'var(--border)'};">`).join("")}
      </div>
    ` : "";

    document.getElementById("qvContent").innerHTML = `
      ${curImg ? `<img src="${curImg}" alt="${p.title}" style="width:100%;aspect-ratio:16/10;object-fit:cover;border-radius:14px;margin-bottom:10px;">` : ""}
      ${thumbsHtml}
      <span class="cat-label">${p.category}</span>
      <h3 style="font-size:1.3rem;margin-bottom:8px;">${p.title}</h3>
      <p style="color:var(--muted);margin-bottom:14px;">${p.description}</p>
      <div style="font-size:1.35rem;font-weight:900;color:var(--gold);margin-bottom:12px;">${fmtPrice(p.price)}</div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;">
        <button id="qvAddCart" class="btn btn-gold" style="flex:1;justify-content:center;padding:12px;">+ أضف إلى السلة</button>
        ${p.demoUrl ? `<a href="${p.demoUrl}" target="_blank" rel="noopener" class="btn btn-emerald" style="justify-content:center;padding:12px;">🎮 جرّب مجاناً</a>` : ""}
      </div>
    `;
    document.querySelectorAll("[data-gidx]").forEach(el => {
      el.onclick = () => { activeIdx = Number(el.getAttribute("data-gidx")); renderQvBody(); };
    });
    document.getElementById("qvAddCart").onclick = () => {
      window.AMH_CART?.addToCart(p);
      document.getElementById("quickViewModal").classList.add("hidden");
    };
  };

  renderQvBody();
  document.getElementById("qvShareBtn").onclick = () => {
    navigator.clipboard?.writeText(`${p.title} - ${fmtPrice(p.price)} | ${shareUrl}`);
    showToast("تم نسخ الرابط المباشر للمنتج");
  };
  document.getElementById("quickViewModal").classList.remove("hidden");
}

function observeCards() {
  const cards = document.querySelectorAll("#productsGrid .card");
  if (!("IntersectionObserver" in window)) {
    cards.forEach(c => c.classList.add("revealed"));
    return;
  }
  const io = new IntersectionObserver((entries, obs) => {
    entries.forEach((entry, idx) => {
      if (entry.isIntersecting) {
        setTimeout(() => entry.target.classList.add("revealed"), idx * 55);
        obs.unobserve(entry.target);
      }
    });
  }, { threshold: 0.08 });
  cards.forEach(c => io.observe(c));
}

export function renderStore() {
  const visibleProducts = state.products.filter(p => !p.hidden);
  const cats = ["الكل", ...new Set(visibleProducts.map(p => p.category))];
  const catEl = document.getElementById("categoryButtons");
  if (catEl) {
    catEl.innerHTML = "";
    cats.forEach(c => {
      const b = document.createElement("button");
      b.className = `cat-btn ${c === state.activeCategory ? "active" : ""}`;
      b.textContent = c;
      b.onclick = () => { state.activeCategory = c; renderStore(); };
      catEl.appendChild(b);
    });
  }

  const wishCount = document.getElementById("wishCount");
  if (wishCount) wishCount.textContent = state.wishlist.length;

  let filtered = visibleProducts.filter(p =>
    (state.activeCategory === "الكل" || p.category === state.activeCategory) &&
    (!state.onlyWishlist || state.wishlist.includes(p.id)) &&
    (Number(p.price) <= state.maxPriceFilter) &&
    (p.title.includes(state.searchQuery) || p.description.includes(state.searchQuery))
  );
  const discOf = (p) => (p.oldPrice && p.oldPrice > p.price ? ((p.oldPrice - p.price) / p.oldPrice) : 0);
  if (state.sortMode === "price-asc") filtered.sort((a, b) => a.price - b.price);
  else if (state.sortMode === "price-desc") filtered.sort((a, b) => b.price - a.price);
  else if (state.sortMode === "discount") filtered.sort((a, b) => discOf(b) - discOf(a));

  const grid = document.getElementById("productsGrid");
  if (!grid) return;
  grid.classList.toggle("list-view", state.listMode);

  if (!filtered.length) {
    grid.innerHTML = `<p style="grid-column:1/-1;text-align:center;color:var(--muted);padding:44px;">لا توجد منتجات مطابقة حالياً.</p>`;
  } else {
    grid.innerHTML = "";
    filtered.forEach(p => {
      const gallery = getProductGallery(p);
      const mainImg = gallery[0] || "";
      const disc = p.oldPrice && p.oldPrice > p.price ? Math.round(((p.oldPrice - p.price) / p.oldPrice) * 100) : 0;
      const isWished = state.wishlist.includes(p.id);
      const pRevs = state.reviews.filter(r => r.productId === p.id);
      const avg = pRevs.length ? (pRevs.reduce((s, r) => s + r.rating, 0) / pRevs.length).toFixed(1) : "5.0";

      const card = document.createElement("article");
      card.className = "card";
      card.innerHTML = `
        <div class="card-img-wrap">
          ${mainImg ? `<img src="${mainImg}" alt="${p.title}">` : `<div class="img-fallback">AMH<small>${p.category}</small></div>`}
          ${p.badge ? `<span class="card-badge">${p.badge}</span>` : ""}
          ${disc ? `<span class="discount-tag">خصم ${disc}%</span>` : ""}
          <div class="card-top-actions">
            <button class="icon-pill wish-btn ${isWished ? "active" : ""}">${isWished ? "❤️ محفوظ" : "🤍 مفضلة"}</button>
            <button class="icon-pill qv-btn">👁️ معاينة${gallery.length > 1 ? ` (${gallery.length})` : ""}</button>
          </div>
        </div>
        <div class="card-body">
          <span class="cat-label">${p.category}</span>
          <h3>${p.title}</h3>
          <div class="rating-inline">★ ${avg} (${pRevs.length} تقييم)</div>
          <p class="card-desc">${p.description}</p>
          <div class="price-row">
            <div>
              <span class="price">${fmtPrice(p.price)}</span>
              ${p.oldPrice ? `<span class="old-price">${fmtPrice(p.oldPrice)}</span>` : ""}
            </div>
            <span class="instant-tag"><span class="live-dot"></span>تسليم فوري</span>
          </div>
          <div class="card-actions">
            <button class="btn btn-gold buy-now-btn" style="flex:1.4;justify-content:center;padding:12px;">شراء الآن</button>
            <button class="btn add-cart-btn" style="flex:1;justify-content:center;padding:12px;">+ أضف للسلة</button>
          </div>
        </div>
      `;
      card.querySelector(".wish-btn").onclick = () => {
        state.wishlist = isWished ? state.wishlist.filter(id => id !== p.id) : [...state.wishlist, p.id];
        localStorage.setItem("amh_wishlist", JSON.stringify(state.wishlist));
        renderStore();
      };
      card.querySelector(".qv-btn").onclick = () => openQuickView(p);
      card.querySelector(".buy-now-btn").onclick = async () => {
        if (!requireVerifiedUser()) return;
        try { await updateDoc(doc(db, "products", p.id), { clicks: increment(1) }); } catch {}
        window.open(p.paylink, "_blank");
      };
      card.querySelector(".add-cart-btn").onclick = () => window.AMH_CART?.addToCart(p);

      const cmpBtn = document.createElement("button");
      cmpBtn.className = "btn";
      cmpBtn.style.cssText = "margin-top:8px;width:100%;justify-content:center;font-size:0.82rem;padding:7px;";
      cmpBtn.textContent = state.compareList.includes(p.id) ? "✓ ضمن المقارنة" : "⚖️ أضف للمقارنة";
      cmpBtn.onclick = () => toggleCompare(p.id);
      card.querySelector(".card-body").appendChild(cmpBtn);
      grid.appendChild(card);
    });
  }

  const spot = document.getElementById("spotlightCard");
  if (spot) {
    if (visibleProducts.length) {
      const p = visibleProducts[0];
      spot.classList.remove("hidden");
      document.getElementById("spotTitle").textContent = `${p.title} — ${fmtPrice(p.price)}`;
      document.getElementById("spotDesc").textContent = p.description;
      document.getElementById("spotAddBtn").onclick = () => window.AMH_CART?.addToCart(p);
      document.getElementById("spotViewBtn").onclick = () => openQuickView(p);
    } else spot.classList.add("hidden");
  }

  if (state.deepLinkProductId) {
    const target = state.products.find(p => p.id === state.deepLinkProductId);
    if (target) {
      openQuickView(target);
      state.deepLinkProductId = "";
    }
  }

  observeCards();
}

export function renderReviews() {
  const g = document.getElementById("reviewsGrid");
  if (!g) return;
  if (!state.reviews.length) {
    g.innerHTML = `<p style="color:var(--muted);">لا توجد تقييمات بعد — كن أول من يقيّم.</p>`;
    return;
  }
  g.innerHTML = state.reviews.slice(0, 6).map(r => `
    <div class="review-item">
      <div style="color:var(--gold);font-weight:900;">${"★".repeat(r.rating)}${"☆".repeat(5 - r.rating)}</div>
      <strong>${r.productTitle}</strong>
      <small>بواسطة ${r.userEmail.split("@")[0]}</small>
      <p>${r.comment}</p>
    </div>
  `).join("");
}

export function initStoreListeners() {
  // Countdown
  const OFFER_KEY = "amh_offer_deadline_v1";
  let deadline = Number(localStorage.getItem(OFFER_KEY) || 0);
  if (!deadline || deadline < Date.now()) {
    deadline = Date.now() + (6 * 60 + 45) * 60 * 1000;
    localStorage.setItem(OFFER_KEY, String(deadline));
  }
  const updateCountdown = () => {
    let diff = Math.max(0, deadline - Date.now());
    if (diff === 0) {
      deadline = Date.now() + (6 * 60 + 45) * 60 * 1000;
      localStorage.setItem(OFFER_KEY, String(deadline));
      diff = deadline - Date.now();
    }
    const h = Math.floor(diff / 3600000);
    const m = Math.floor((diff % 3600000) / 60000);
    const s = Math.floor((diff % 60000) / 1000);
    const elH = document.getElementById("cdHours");
    const elM = document.getElementById("cdMins");
    const elS = document.getElementById("cdSecs");
    if (elH) elH.textContent = String(h).padStart(2, "0");
    if (elM) elM.textContent = String(m).padStart(2, "0");
    if (elS) elS.textContent = String(s).padStart(2, "0");
  };
  updateCountdown();
  setInterval(updateCountdown, 1000);

  // Theme & Accent
  const themeToggle = document.getElementById("themeToggle");
  const applyTheme = (t) => {
    document.documentElement.setAttribute("data-theme", t);
    if (themeToggle) themeToggle.textContent = t === "dark" ? "☀️" : "🌙";
    localStorage.setItem("amh_theme", t);
  };
  applyTheme(localStorage.getItem("amh_theme") || "dark");
  if (themeToggle) themeToggle.onclick = () => applyTheme(document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark");

  const savedAccent = localStorage.getItem("amh_accent") || "gold";
  document.documentElement.setAttribute("data-accent", savedAccent);
  document.querySelectorAll("[data-set-accent]").forEach(btn => {
    btn.onclick = () => {
      const a = btn.getAttribute("data-set-accent");
      document.documentElement.setAttribute("data-accent", a);
      localStorage.setItem("amh_accent", a);
    };
  });

  // Navigation & Filters
  document.getElementById("brandBtn").onclick = () => switchView("store");
  document.getElementById("backToStoreBtn").onclick = () => switchView("store");
  document.getElementById("adminBtn").onclick = () => switchView("admin");
  document.getElementById("backTopBtn").onclick = () => window.scrollTo({ top: 0, behavior: "smooth" });
  document.getElementById("searchInput").oninput = (e) => { state.searchQuery = e.target.value.trim(); renderStore(); };
  document.getElementById("wishlistFilterBtn").onclick = (e) => {
    state.onlyWishlist = !state.onlyWishlist;
    e.currentTarget.classList.toggle("btn-gold", state.onlyWishlist);
    renderStore();
  };
  document.getElementById("sortSelect").onchange = (e) => { state.sortMode = e.target.value; renderStore(); };
  document.getElementById("viewModeBtn").onclick = (e) => {
    state.listMode = !state.listMode;
    e.currentTarget.textContent = state.listMode ? "⊞ شبكة" : "☰ قائمة";
    renderStore();
  };
  document.getElementById("maxPriceRange").oninput = (e) => {
    state.maxPriceFilter = Number(e.target.value);
    document.getElementById("maxPriceLabel").textContent = `${state.maxPriceFilter} ريال`;
    renderStore();
  };

  // Modals
  document.getElementById("closeQvBtn").onclick = () => document.getElementById("quickViewModal").classList.add("hidden");
  document.getElementById("compareOpenBtn").onclick = () => {
    const items = state.products.filter(p => state.compareList.includes(p.id));
    const body = document.getElementById("compareBody");
    if (items.length < 2) {
      body.innerHTML = `<p style="color:var(--muted);">اختر منتجين على الأقل من زر «أضف للمقارنة» لعرض الجدول.</p>`;
    } else {
      body.innerHTML = `<table class="compare-table"><thead><tr><th>الميزة</th>${items.map(i => `<th>${i.title}</th>`).join("")}</tr></thead><tbody>
        <tr><td>التصنيف</td>${items.map(i => `<td>${i.category}</td>`).join("")}</tr>
        <tr><td>السعر</td>${items.map(i => `<td>${fmtPrice(i.price)}</td>`).join("")}</tr>
        <tr><td>الوصف</td>${items.map(i => `<td>${i.description}</td>`).join("")}</tr>
      </tbody></table>`;
    }
    document.getElementById("compareModal").classList.remove("hidden");
  };
  document.getElementById("closeCompareBtn").onclick = () => document.getElementById("compareModal").classList.add("hidden");
  document.getElementById("clearCompareBtn").onclick = () => {
    state.compareList = [];
    document.getElementById("cmpCount").textContent = 0;
    document.getElementById("compareModal").classList.add("hidden");
    renderStore();
  };

  document.getElementById("openDocsModalBtn").onclick = () => document.getElementById("docsModal").classList.remove("hidden");
  document.getElementById("closeDocsBtn").onclick = () => document.getElementById("docsModal").classList.add("hidden");
  document.getElementById("openNotifyModalBtn").onclick = () => document.getElementById("notifyModal").classList.remove("hidden");
  document.getElementById("closeNotifyBtn").onclick = () => document.getElementById("notifyModal").classList.add("hidden");
  document.getElementById("saveNotifyBtn").onclick = () => {
    const v = document.getElementById("notifyContactInput").value.trim();
    if (!v) return alert("أدخل بيانات التواصل.");
    localStorage.setItem("amh_notify_contact", v);
    document.getElementById("notifyModal").classList.add("hidden");
    showToast("تم حفظ طلب التنبيه بالعروض");
  };

  document.getElementById("openCustomReqBtn").onclick = () => document.getElementById("customReqModal").classList.remove("hidden");
  document.getElementById("closeCustomReqBtn").onclick = () => document.getElementById("customReqModal").classList.add("hidden");
  document.getElementById("sendCustomReqBtn").onclick = () => {
    const t = document.getElementById("reqTitle").value.trim();
    const d = document.getElementById("reqDetails").value.trim();
    if (!t) return alert("اكتب اسم المنتج المطلوب.");
    const msg = encodeURIComponent(`طلب منتج خاص من متجر AMH:\nالمنتج: ${t}\nالتفاصيل: ${d || "بدون تفاصيل إضافية"}`);
    window.open(`https://t.me/A_mh2?text=${msg}`, "_blank");
    document.getElementById("customReqModal").classList.add("hidden");
  };

  // Reviews modal
  document.getElementById("openReviewModalBtn").onclick = () => {
    if (!state.currentUser) return document.getElementById("authModal").classList.remove("hidden");
    const sel = document.getElementById("revProductSelect");
    sel.innerHTML = state.products.filter(p => !p.hidden).map(p => `<option value="${p.id}">${p.title}</option>`).join("");
    document.getElementById("reviewModal").classList.remove("hidden");
  };
  document.getElementById("closeReviewBtn").onclick = () => document.getElementById("reviewModal").classList.add("hidden");
  document.getElementById("submitReviewBtn").onclick = async () => {
    if (!requireVerifiedUser()) return;
    const comment = document.getElementById("revComment").value.trim();
    if (!comment) return alert("اكتب تعليقك.");
    const productId = document.getElementById("revProductSelect").value;
    const prod = state.products.find(p => p.id === productId);
    await addDoc(collection(db, "reviews"), {
      productId,
      productTitle: prod ? prod.title : "منتج",
      rating: Number(document.getElementById("revRating").value),
      comment,
      userEmail: state.currentUser.email,
      createdAt: Date.now()
    });
    document.getElementById("revComment").value = "";
    document.getElementById("reviewModal").classList.add("hidden");
    showToast("تم نشر تقييمك بنجاح");
  };

  // Auth listeners
  const tabLogin = document.getElementById("tabLogin");
  const tabRegister = document.getElementById("tabRegister");
  const authSubmitBtn = document.getElementById("authSubmitBtn");
  const authError = document.getElementById("authError");
  tabLogin.onclick = () => { state.authMode = "login"; tabLogin.classList.add("active"); tabRegister.classList.remove("active"); authSubmitBtn.textContent = "دخول"; authError.classList.add("hidden"); };
  tabRegister.onclick = () => { state.authMode = "register"; tabRegister.classList.add("active"); tabLogin.classList.remove("active"); authSubmitBtn.textContent = "إنشاء حساب"; authError.classList.add("hidden"); };
  document.getElementById("closeAuthBtn").onclick = () => document.getElementById("authModal").classList.add("hidden");

  authSubmitBtn.onclick = async () => {
    const email = document.getElementById("authEmail").value.trim();
    const pass = document.getElementById("authPassword").value;
    authError.classList.add("hidden");
    if (!email || !pass) {
      authError.textContent = "أدخل البريد الإلكتروني وكلمة المرور أولاً.";
      authError.classList.remove("hidden");
      return;
    }
    authSubmitBtn.disabled = true;
    const prevText = authSubmitBtn.textContent;
    authSubmitBtn.textContent = "جاري التحقق...";
    try {
      if (state.authMode === "login") {
        await signInWithEmailAndPassword(auth, email, pass);
      } else {
        const cred = await createUserWithEmailAndPassword(auth, email, pass);
        try { await sendEmailVerification(cred.user); showToast("تم إنشاء الحساب! أرسلنا رابط تفعيل لبريدك."); } catch {}
      }
      document.getElementById("authModal").classList.add("hidden");
    } catch (err) {
      const code = err?.code || "";
      if (code === "auth/invalid-credential" || code === "auth/wrong-password" || code === "auth/user-not-found") authError.textContent = "البريد الإلكتروني أو كلمة المرور غير صحيحة.";
      else if (code === "auth/email-already-in-use") authError.textContent = "هذا البريد مسجل مسبقاً — اضغط تسجيل دخول.";
      else if (code === "auth/weak-password") authError.textContent = "كلمة المرور ضعيفة، يجب أن تكون 6 أحرف فأكثر.";
      else if (code === "auth/unauthorized-domain") authError.textContent = "دومين موقعك غير مضاف في Authorized domains داخل Firebase.";
      else authError.textContent = `تعذر الدخول [${code || "error"}]: ${err?.message || ""}`;
      authError.classList.remove("hidden");
    } finally {
      authSubmitBtn.disabled = false;
      authSubmitBtn.textContent = prevText;
    }
  };

  document.getElementById("forgotPassBtn").onclick = async () => {
    const email = document.getElementById("authEmail").value.trim();
    if (!email) { authError.textContent = "اكتب بريدك الإلكتروني أولاً."; authError.classList.remove("hidden"); return; }
    try {
      await sendPasswordResetEmail(auth, email);
      showToast("تم إرسال رابط إعادة تعيين كلمة المرور إلى بريدك.");
    } catch {
      authError.textContent = "تعذر إرسال رابط الاسترجاع.";
      authError.classList.remove("hidden");
    }
  };

  document.getElementById("resendVerifyBtn").onclick = async () => {
    if (!state.currentUser) return;
    try { await sendEmailVerification(state.currentUser); showToast("تم إعادة إرسال رابط التفعيل"); }
    catch { alert("تعذر إرسال الرابط حالياً."); }
  };
  document.getElementById("checkVerifyBtn").onclick = async () => {
    if (!state.currentUser) return;
    try {
      await reload(state.currentUser);
      if (state.currentUser.emailVerified) {
        document.getElementById("verifyBanner").classList.add("hidden");
        showToast("✅ تم تأكيد بريدك الإلكتروني!");
      } else alert("لم يتم تأكيد البريد بعد.");
    } catch { alert("حدث خطأ أثناء التحديث."); }
  };

  onAuthStateChanged(auth, (user) => {
    state.currentUser = user;
    const authBtn = document.getElementById("authBtn");
    const adminBtn = document.getElementById("adminBtn");
    const verifyBanner = document.getElementById("verifyBanner");
    if (user) {
      authBtn.textContent = `خروج (${user.email.split("@")[0]})`;
      authBtn.onclick = () => { if (confirm("تسجيل خروج؟")) signOut(auth); };
      const isAdmin = user.email.toLowerCase() === ADMIN_EMAIL.toLowerCase();
      adminBtn.classList.toggle("hidden", !isAdmin);
      verifyBanner.classList.toggle("hidden", user.emailVerified || isAdmin);
      if (!isAdmin) switchView("store");
    } else {
      authBtn.textContent = "تسجيل دخول";
      authBtn.onclick = () => { authError.classList.add("hidden"); document.getElementById("authModal").classList.remove("hidden"); };
      adminBtn.classList.add("hidden");
      verifyBanner.classList.add("hidden");
      switchView("store");
    }
    emitStateChange();
    window.dispatchEvent(new Event("amh:auth-changed"));
  });

  // Firestore Subscriptions
  onSnapshot(doc(db, "settings", "store"), (snap) => {
    if (snap.exists()) {
      state.storeSettings = { ...state.storeSettings, ...snap.data() };
      const tb = document.getElementById("topbarText");
      if (tb) tb.innerHTML = `✨ ${state.storeSettings.bannerText} — <span>دفع فوري عبر Apple Pay و مدى</span>`;
      const bEl = document.getElementById("bannerTextInput");
      const pEl = document.getElementById("promoCodeInput");
      const dEl = document.getElementById("promoDiscountInput");
      const mEl = document.getElementById("maintenanceToggle");
      if (bEl) bEl.value = state.storeSettings.bannerText;
      if (pEl) pEl.value = state.storeSettings.promoCode;
      if (dEl) dEl.value = state.storeSettings.promoDiscount;
      if (mEl) mEl.checked = !!state.storeSettings.maintenance;
      const isAdmin = state.currentUser && state.currentUser.email.toLowerCase() === ADMIN_EMAIL.toLowerCase();
      document.getElementById("maintOverlay")?.classList.toggle("hidden", !state.storeSettings.maintenance || isAdmin);
    }
  });

  onSnapshot(query(collection(db, "products"), orderBy("createdAt", "desc")), (snapshot) => {
    state.products = snapshot.docs.map(d => ({ id: d.id, ...d.data() }));
    renderStore();
    renderRecent();
    emitStateChange();
  }, () => {
    document.getElementById("productsGrid").innerHTML = `<p style="grid-column:1/-1;text-align:center;color:var(--danger);padding:40px;">تعذر الاتصال بقاعدة البيانات.</p>`;
  });

  onSnapshot(query(collection(db, "reviews"), orderBy("createdAt", "desc")), (snap) => {
    state.reviews = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    renderReviews();
    emitStateChange();
    window.dispatchEvent(new Event("amh:auth-changed"));
  });

  onSnapshot(query(collection(db, "orders"), orderBy("createdAt", "desc")), (snap) => {
    state.orders = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    window.AMH_CART?.renderMyOrders();
    emitStateChange();
    window.dispatchEvent(new Event("amh:auth-changed"));
  });
}
