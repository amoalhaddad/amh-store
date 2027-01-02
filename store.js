import {
  db,
  auth,
  googleProvider,
  GoogleAuthProvider,
  collection,
  addDoc,
  updateDoc,
  deleteDoc,
  doc,
  setDoc,
  getDoc,
  onSnapshot,
  query,
  orderBy,
  increment,
  signInWithPopup,
  linkWithPopup,
  linkWithCredential,
  unlink,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  updateProfile,
  signOut,
  onAuthStateChanged,
  sendEmailVerification,
  sendPasswordResetEmail,
  reload,
  ADMIN_EMAIL
} from "./firebase-config.js?v=43";

/* =====================================================================
   الإعدادات الافتراضية والحالة المركزية
   ===================================================================== */
export const DEFAULT_SETTINGS = {
  storeName: "متجر AMH",
  storeLogo: "",
  storeSubtitle: "منتجات رقمية فورية",
  telegramHandle: "A_mh2",
  announcementEnabled: false,
  announcementText: "",
  heroEyebrow: "موثّق بوثيقة العمل الحر • تسليم رقمي فوري",
  heroHeadline: "ملخصات وألعاب رقمية جاهزة،",
  heroHighlight: "بضغطة زر",
  heroSubtitle: "منتجات رقمية مصممة بعناية لتعمل مباشرة على الجوال والآيباد — بدون تعقيد أو خطوات زائدة.",
  maintenance: false,
  showSalesProof: true,
  liveTickerEnabled: true,
  showKeyStockBadge: true,
  accentColor: "#2563eb",
  cardRadius: "rounded",
  coupons: [],
  cartRewardEnabled: true,
  cartRewardThreshold: 50,
  cartRewardDiscountPct: 15,
  referralLinks: [],
  giftPresets: [
    "استمتع باللعب يا بطل! 🎮",
    "هدية لخويّي في السكواد 🔥",
    "تستاهل كل خير 🎁"
  ],
  trustStripEnabled: true,
  trustItems: [
    { icon: "shield", title: "دفع آمن ومعتمد", subtitle: "عبر بوابة Paylink بإيصال رسمي" },
    { icon: "bolt", title: "وصول رقمي سريع", subtitle: "روابطك محفوظة في مكتبة طلباتك" },
    { icon: "chat", title: "دعم مباشر وسريع", subtitle: "عبر تيليجرام @A_mh2" }
  ],
  faqs: [
    {
      q: "هل الدفع آمن؟",
      a: "نعم، تتم عمليات الدفع عبر روابط Paylink المعتمدة التي تدعم Apple Pay ومدى والبطاقات البنكية مع إصدار إيصال رسمي."
    },
    {
      q: "كيف أستلم المنتج بعد الدفع؟",
      a: "بعد إتمام الدفع افتح قسم «طلباتي» وأرسل رقم الإيصال (أو لقطة شاشة له). فور المراجعة يظهر لك زر التحميل أو كود التفعيل مباشرة في مكتبتك."
    },
    {
      q: "هل تعمل المنتجات على الجوال والآيباد؟",
      a: "نعم، جميع المنتجات الرقمية مصممة ومجرّبة لتعمل بسلاسة على الجوال والآيباد والكمبيوتر دون برامج معقدة."
    }
  ]
};

export const state = {
  products: [],
  productsLoaded: false,
  reviews: [],
  orders: [],
  customers: [],
  abandonedCarts: [],
  restockAlerts: [],
  settings: { ...DEFAULT_SETTINGS },
  wishlist: loadJson("amh_wishlist_v1", []),
  cart: loadJson("amh_cart", []),
  activeCoupon: null,
  currentUser: null,
  userProfile: null,
  activeCategory: "الكل",
  sortMode: "featured",
  searchQuery: "",
  authMode: "login",
  verifyMode: "link",
  reviewRating: 5,
  activeProductId: "",
  deepLinkProductId: new URLSearchParams(window.location.search).get("product") || "",
  firestoreStatus: {
    products: "connecting",
    orders: "connecting",
    reviews: "connecting",
    settings: "connecting"
  }
};

let receiptImgDraft = "";
let adminModule = null;
let adminInitPromise = null;
let adminSubscribers = [];
let abandonedUnsub = null;
let customersUnsub = null;
let restockUnsub = null;
let flashSaleTimer = null;
let activeFreebieProduct = null;
let activeRestockProduct = null;
let profileUnsub = null;
let resendCooldown = 0;
let resendTimer = null;
let deferredPwaPrompt = null;
let prefillOrderData = null;
let confirmResolver = null;
let pendingGoogleLinkCred = null;
let pendingGoogleLinkEmail = "";

/* =====================================================================
   أدوات مساعدة آمنة (DOM / Security / Format)
   ===================================================================== */
export function $(id) {
  return document.getElementById(id);
}

export function on(target, event, handler, opts) {
  const el = typeof target === "string" ? $(target) : target;
  if (el) el.addEventListener(event, handler, opts);
}

export function loadJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

export function saveJson(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {}
}

export function esc(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function safeUrl(url, allowDataImage = true) {
  const s = String(url ?? "").trim();
  if (!s) return "";
  if (/^https?:\/\//i.test(s)) return s;
  if (allowDataImage && /^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(s)) return s;
  return "";
}

export function fmtPrice(sar) {
  const num = Number(sar) || 0;
  return `${Math.round(num).toLocaleString("en-US")} ريال`;
}

export function formatDate(ts) {
  if (!ts) return "—";
  try {
    return new Intl.DateTimeFormat("ar-SA", {
      year: "numeric",
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit"
    }).format(new Date(ts));
  } catch {
    return new Date(ts).toLocaleDateString();
  }
}

export function tgHandle() {
  return String(state.settings.telegramHandle || "A_mh2").replace(/^@+/, "").trim() || "A_mh2";
}

export function getGiftPresets() {
  if (Array.isArray(state.settings.giftPresets)) {
    return state.settings.giftPresets.map((x) => String(x || "").trim()).filter(Boolean);
  }
  return DEFAULT_SETTINGS.giftPresets.slice();
}

export function tgLink(text = "") {
  const base = `https://t.me/${encodeURIComponent(tgHandle())}`;
  return text ? `${base}?text=${encodeURIComponent(text)}` : base;
}

export function isAdminUser(user = state.currentUser) {
  return Boolean(user && user.email && user.email.toLowerCase() === ADMIN_EMAIL.toLowerCase());
}
export function isUserVerified() {
  if (!state.currentUser) return false;
  if (isAdminUser()) return true;
  if (state.currentUser.emailVerified) return true;
  if (state.userProfile && state.userProfile.otpVerified === true) return true;
  return false;
}

export function getCustomerDisplayName() {
  if (state.userProfile) {
    const full = `${state.userProfile.firstName || ""} ${state.userProfile.lastName || ""}`.trim();
    if (full) return full;
  }
  if (state.currentUser?.displayName) return state.currentUser.displayName;
  if (state.currentUser?.email) return state.currentUser.email.split("@")[0];
  return "عميل";
}

export function getCustomerFirstName() {
  if (state.userProfile?.firstName) return state.userProfile.firstName;
  const full = getCustomerDisplayName();
  return full.split(/\s+/)[0] || "حسابي";
}

export async function sendBrandedEmail(payload) {
  try {
    const resp = await fetch("/api/send-email", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        storeName: state.settings.storeName || DEFAULT_SETTINGS.storeName,
        ...payload
      })
    });
    const data = await resp.json().catch(() => ({}));
    return { ok: resp.ok, status: resp.status, data };
  } catch {
    return { ok: false, status: 0, data: {} };
  }
}

export async function notifyTelegram(text) {
  try {
    await fetch("/api/notify-telegram", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text })
    });
  } catch {}
}


export function getProductGallery(p) {
  const out = [];
  if (Array.isArray(p?.gallery)) {
    p.gallery.forEach((u) => {
      const clean = safeUrl(u, true);
      if (clean && !out.includes(clean)) out.push(clean);
    });
  }
  const cover = safeUrl(p?.image, true);
  if (cover && !out.includes(cover)) out.unshift(cover);
  return out;
}

export function copyText(text, okMsg = "تم النسخ") {
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(String(text))
      .then(() => showToast(okMsg, "success"))
      .catch(() => fallbackCopy(text, okMsg));
  } else {
    fallbackCopy(text, okMsg);
  }
}

function fallbackCopy(text, okMsg) {
  try {
    const ta = document.createElement("textarea");
    ta.value = String(text);
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    document.execCommand("copy");
    ta.remove();
    showToast(okMsg, "success");
  } catch {
    showToast("تعذر النسخ تلقائياً", "error");
  }
}

export function showToast(msg, type = "info") {
  const stack = $("toastStack");
  if (!stack) return;
  const el = document.createElement("div");
  el.className = `toast ${type === "success" ? "is-success" : type === "error" ? "is-error" : ""}`;
  el.textContent = String(msg);
  stack.appendChild(el);
  while (stack.children.length > 3) stack.firstElementChild.remove();
  setTimeout(() => {
    el.style.opacity = "0";
    el.style.transition = "opacity 0.2s ease";
    setTimeout(() => el.remove(), 220);
  }, type === "error" ? 5500 : 3200);
}

export function explainSaveError(err) {
  const code = String(err?.code || "").toLowerCase();
  const rawMsg = String(err?.message || "").trim();
  if (typeof navigator !== "undefined" && !navigator.onLine) {
    return "لا يوجد اتصال بالإنترنت حالياً.";
  }
  if (code.includes("permission-denied")) {
    return "تم رفض الصلاحية من قواعد Firebase (permission-denied) — تأكد من Firestore Rules لحسابك.";
  }
  if (code.includes("unauthenticated") || code.includes("requires-recent-login")) {
    return "انتهت جلسة الدخول — سجّل خروج ثم أعد الدخول وحاول مرة أخرى.";
  }
  if (code.includes("network") || code.includes("unavailable")) {
    return "تعذر الاتصال بخادم Firebase — تحقق من الإنترنت وحاول مجدداً.";
  }
  if (code.includes("invalid-argument")) {
    return "قيمة أو صيغة البيانات غير مدعومة في قاعدة البيانات (invalid-argument).";
  }
  if (code.includes("resource-exhausted")) {
    return "تم تجاوز الحد المؤقت لقاعدة البيانات (resource-exhausted).";
  }
  if (code.includes("deadline-exceeded") || code.includes("aborted")) {
    return "انتهت مهلة الاتصال أثناء الحفظ — أعد المحاولة.";
  }
  if (code) return `خطأ Firebase (${code})${rawMsg ? `: ${rawMsg.slice(0, 100)}` : ""}`;
  if (rawMsg) return rawMsg.slice(0, 120);
  return "خطأ غير متوقع أثناء الاتصال بقاعدة البيانات.";
}

export function confirmDialog({ title = "تأكيد الإجراء", message = "هل أنت متأكد؟", okLabel = "تأكيد", danger = true } = {}) {
  const modal = $("confirmModal");
  if (!modal) return Promise.resolve(false);
  $("confirmTitle").textContent = title;
  $("confirmMessage").textContent = message;
  const okBtn = $("confirmOkBtn");
  okBtn.textContent = okLabel;
  okBtn.className = `btn ${danger ? "btn-danger" : "btn-primary"}`;
  okBtn.style.flex = "1";
  modal.classList.remove("hidden");

  return new Promise((resolve) => {
    confirmResolver = resolve;
  });
}

function settleConfirm(val) {
  $("confirmModal")?.classList.add("hidden");
  if (confirmResolver) {
    const fn = confirmResolver;
    confirmResolver = null;
    fn(val);
  }
}

export function openLightbox(src) {
  const clean = safeUrl(src, true);
  if (!clean) return;
  $("lightboxImg").src = clean;
  $("lightboxModal").classList.remove("hidden");
}

export function openModal(id) {
  $(id)?.classList.remove("hidden");
}

export function closeModal(id) {
  $(id)?.classList.add("hidden");
}

export function compressImage(file, { maxWidth = 900, quality = 0.78, maxChars = 240000 } = {}) {
  return new Promise((resolve, reject) => {
    if (!file || !file.type.startsWith("image/")) {
      return reject(new Error("الملف المختار ليس صورة"));
    }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("تعذر قراءة الملف"));
    reader.onload = (ev) => {
      const img = new Image();
      img.onerror = () => reject(new Error("ملف الصورة غير صالح"));
      img.onload = () => {
        let w = img.width;
        let h = img.height;
        if (w > maxWidth) {
          h = Math.round((h * maxWidth) / w);
          w = maxWidth;
        }
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d");
        ctx.drawImage(img, 0, 0, w, h);

        let dataUrl = canvas.toDataURL("image/webp", quality);
        if (!dataUrl.startsWith("data:image/webp")) {
          dataUrl = canvas.toDataURL("image/jpeg", quality);
        }
        let q = quality;
        while (dataUrl.length > maxChars && q > 0.35) {
          q -= 0.12;
          dataUrl = canvas.toDataURL("image/jpeg", q);
        }
        if (dataUrl.length > maxChars && w > 520) {
          const scale = 520 / w;
          canvas.width = 520;
          canvas.height = Math.round(h * scale);
          canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
          dataUrl = canvas.toDataURL("image/jpeg", 0.55);
        }
        resolve(dataUrl);
      };
      img.src = ev.target.result;
    };
    reader.readAsDataURL(file);
  });
}

export function switchView(view) {
  const showAdmin = view === "admin" && isAdminUser();
  $("storeView")?.classList.toggle("hidden", showAdmin);
  $("adminView")?.classList.toggle("hidden", !showAdmin);
  window.scrollTo({ top: 0, behavior: "instant" });
  if (showAdmin) {
    ensureAdminLoaded().then(() => {
      adminModule?.onAdminOpened?.();
    });
  }
}

export function onAdminUpdate(fn) {
  adminSubscribers.push(fn);
}

export function emitAdminUpdate(event = "all") {
  adminSubscribers.forEach((fn) => {
    try { fn(event); } catch (err) { console.error("admin subscriber error:", err); }
  });
}

async function ensureAdminLoaded() {
  if (adminModule) return adminModule;
  if (!adminInitPromise) {
    adminInitPromise = import("./admin.js?v=43")
      .then((mod) => {
        adminModule = mod;
        mod.initAdmin();
        return mod;
      })
      .catch((err) => {
        adminInitPromise = null;
        console.error("Failed to load admin.js:", err);
        showToast("تعذر تحميل لوحة الإدارة، تأكد من وجود admin.js", "error");
        return null;
      });
  }
  return adminInitPromise;
}

/* =====================================================================
   المظهر (فاتح افتراضي / داكن اختياري)
   ===================================================================== */
function getThemeIcon(theme) {
  if (theme === "dark") {
    return `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/></svg>`;
  }
  return `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>`;
}

export function applyTheme(theme) {
  const t = theme === "dark" ? "dark" : "light";
  document.documentElement.setAttribute("data-theme", t);
  saveJson("amh_theme_str", t);
  try { localStorage.setItem("amh_theme", t); } catch {}
  const icon = getThemeIcon(t);
  const b1 = $("themeToggle");
  const b2 = $("admQuickThemeBtn");
  if (b1) b1.innerHTML = icon;
  if (b2) b2.innerHTML = icon;
  if ($("mobDrawerThemeIcon")) $("mobDrawerThemeIcon").innerHTML = icon;
  if ($("mobDrawerThemeLabel")) $("mobDrawerThemeLabel").textContent = t === "dark" ? "التبديل للوضع النهاري" : "التبديل للوضع الليلي";
}

/* =====================================================================
   تطبيق محتوى المتجر الحي (Live CMS)
   ===================================================================== */
export function applyStoreAppearance(accentColor, cardRadius) {
  const root = document.documentElement;
  const col = /^#[0-9a-f]{6}$/i.test(String(accentColor || "").trim()) ? String(accentColor).trim() : "";
  if (col) {
    root.style.setProperty("--accent", col);
    const r = parseInt(col.slice(1, 3), 16);
    const g = parseInt(col.slice(3, 5), 16);
    const b = parseInt(col.slice(5, 7), 16);
    root.style.setProperty("--accent-soft", `rgba(${r}, ${g}, ${b}, 0.12)`);
  } else {
    root.style.removeProperty("--accent");
    root.style.removeProperty("--accent-soft");
  }
  const radMap = {
    sharp: { sm: "6px", md: "8px", lg: "10px" },
    rounded: { sm: "10px", md: "14px", lg: "20px" },
    soft: { sm: "14px", md: "20px", lg: "28px" }
  };
  const chosen = radMap[cardRadius] || radMap.rounded;
  root.style.setProperty("--radius-sm", chosen.sm);
  root.style.setProperty("--radius", chosen.md);
  root.style.setProperty("--radius-lg", chosen.lg);
}

export function renderSettingsToStore() {
  applyStoreAppearance(state.settings.accentColor, state.settings.cardRadius);
  const s = state.settings;
  const name = s.storeName || DEFAULT_SETTINGS.storeName;
  const sub = s.storeSubtitle || DEFAULT_SETTINGS.storeSubtitle;
  const handle = tgHandle();

  document.title = `${name} | ${sub}`;

  // تطبيق شعار المتجر على كل الأماكن والأيقونة (يعتمد logo.png كشعار افتراضي معتمد)
  const logoSrc = safeUrl(s.storeLogo, true) || "logo.png?v=31";
  document.querySelectorAll(".brand-mark").forEach((el) => {
    el.classList.add("has-logo");
    el.innerHTML = `<img src="${esc(logoSrc)}" alt="${esc(name)}" />`;
  });
  const fav = $("siteFavicon");
  if (fav) fav.href = logoSrc || "logo.png";
  const appleIcon = $("siteAppleIcon");
  if (appleIcon) appleIcon.href = logoSrc || "logo.png";
  if ($("headerStoreName")) $("headerStoreName").textContent = name;
  if ($("mobDrawerStoreName")) $("mobDrawerStoreName").textContent = name;
  if ($("headerStoreSub")) $("headerStoreSub").textContent = sub;
  if ($("footerStoreName")) $("footerStoreName").textContent = name;

  if ($("heroEyebrow")) $("heroEyebrow").textContent = s.heroEyebrow || DEFAULT_SETTINGS.heroEyebrow;
  const hl = $("heroHeadline");
  if (hl) {
    const line = esc(s.heroHeadline || DEFAULT_SETTINGS.heroHeadline);
    const word = esc(s.heroHighlight || DEFAULT_SETTINGS.heroHighlight);
    hl.innerHTML = `${line} <span>${word}</span>`;
  }
  if ($("heroSubtitle")) $("heroSubtitle").textContent = s.heroSubtitle || DEFAULT_SETTINGS.heroSubtitle;

  const ann = $("announcementBar");
  if (ann) {
    const show = Boolean(s.announcementEnabled && String(s.announcementText || "").trim());
    ann.classList.toggle("hidden", !show);
    if (show) ann.textContent = s.announcementText;
  }

  const tgUrl = tgLink();
  if ($("heroTelegramLink")) $("heroTelegramLink").href = tgUrl;
  if ($("mobDrawerTgLink")) $("mobDrawerTgLink").href = tgUrl;
  if ($("footerTelegramLink")) {
    $("footerTelegramLink").href = tgUrl;
    $("footerTelegramLink").textContent = `تيليجرام @${handle}`;
  }
  if ($("maintTelegramLink")) $("maintTelegramLink").href = tgUrl;
  if ($("trustSupportHandle")) $("trustSupportHandle").textContent = `عبر تيليجرام @${handle}`;

  // الصيانة (تتجاوزها حسابات الإدارة)
  $("maintOverlay")?.classList.toggle("hidden", !s.maintenance || isAdminUser());

  // شريط الثقة والأسئلة الشائعة الديناميكية
  renderTrustStrip();
  renderFaqs();
  if (state.productsLoaded) renderStore();
  renderCart();
  renderLiveTicker();
  if (state.activeProductId) {
    const chipsBox = document.querySelector("#ppGiftPanel .pp-gift-chips");
    const presets = getGiftPresets();
    if (chipsBox) {
      chipsBox.innerHTML = presets.map((txt) => `<button type="button" class="pp-gift-chip" data-gift-preset="${esc(txt)}">${esc(txt)}</button>`).join("");
      chipsBox.classList.toggle("hidden", !presets.length);
      chipsBox.querySelectorAll("[data-gift-preset]").forEach((chip) => {
        chip.addEventListener("click", () => {
          const msgInp = $("ppGiftMsg");
          if (msgInp) {
            msgInp.value = chip.getAttribute("data-gift-preset") || "";
            msgInp.focus();
          }
        });
      });
    }
  }
}

const TRUST_ICONS = {
  shield: `<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="m9 12 2 2 4-4"/></svg>`,
  bolt: `<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>`,
  chat: `<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>`,
  star: `<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>`,
  lock: `<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>`,
  gift: `<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 12 20 22 4 22 4 12"/><rect x="2" y="7" width="20" height="5"/><line x1="12" y1="22" x2="12" y2="7"/><path d="M12 7H7.5a2.5 2.5 0 0 1 0-5C11 2 12 7 12 7z"/><path d="M12 7h4.5a2.5 2.5 0 0 0 0-5C13 2 12 7 12 7z"/></svg>`
};

function renderTrustStrip() {
  const el = $("trustStrip");
  if (!el) return;
  const enabled = state.settings.trustStripEnabled !== false;
  const items = Array.isArray(state.settings.trustItems)
    ? state.settings.trustItems
    : DEFAULT_SETTINGS.trustItems;

  if (!enabled || !items.length) {
    el.classList.add("hidden");
    return;
  }
  el.classList.remove("hidden");
  el.innerHTML = items.map((item) => `
    <div class="trust-item">
      <div class="trust-icon">${TRUST_ICONS[item.icon] || TRUST_ICONS.shield}</div>
      <div>
        <strong>${esc(item.title || "")}</strong>
        <span>${esc(item.subtitle || "")}</span>
      </div>
    </div>
  `).join("");
}

function renderFaqs() {
  const listEl = $("faqList");
  if (!listEl) return;
  const items = Array.isArray(state.settings.faqs) && state.settings.faqs.length
    ? state.settings.faqs
    : DEFAULT_SETTINGS.faqs;

  listEl.innerHTML = items.map((item, idx) => `
    <details class="faq-item" ${idx === 0 ? "open" : ""}>
      <summary>${esc(item.q)}</summary>
      <div class="faq-answer">${esc(item.a)}</div>
    </details>
  `).join("");
}

/* =====================================================================
   كتالوج المنتجات ونافذة التفاصيل
   ===================================================================== */
function getProductRating(productId) {
  const revs = state.reviews.filter((r) => r.productId === productId);
  if (!revs.length) return null;
  const avg = revs.reduce((sum, r) => sum + (Number(r.rating) || 0), 0) / revs.length;
  return { avg: avg.toFixed(1), count: revs.length };
}

export function getProductSalesCount(p) {
  if (!p) return 0;
  const realCount = state.orders.filter(
    (o) => o.status === "مكتمل" && (o.productId === p.id || o.productName === p.title)
  ).length;
  const boost = Math.max(0, Number(p.salesCountBoost) || 0);
  return realCount + boost;
}

export function isFreebieProduct(p) {
  return Boolean(p && Number(p.price) === 0);
}

export function isProductOutOfStock(p) {
  if (!p || isFreebieProduct(p)) return false;
  const hasDeliveryLink = Boolean(safeUrl(p.defaultDeliveryLink, false));
  if (hasDeliveryLink) return false;
  if (Array.isArray(p.licenseKeys) && p.licenseKeys.length > 0) {
    return !p.licenseKeys.some((k) => k && !k.used && String(k.code || "").trim());
  }
  return false;
}

export function getActiveFlashSaleEnd(p) {
  if (!p || !p.flashSaleEnabled || !p.flashSaleEndsAt) return 0;
  const end = Number(p.flashSaleEndsAt) || 0;
  return end > Date.now() ? end : 0;
}

function formatCountdownText(endTs) {
  const diff = Math.max(0, Math.floor((endTs - Date.now()) / 1000));
  if (diff <= 0) return "";
  const d = Math.floor(diff / 86400);
  const h = Math.floor((diff % 86400) / 3600);
  const m = Math.floor((diff % 3600) / 60);
  const s = diff % 60;
  const pad = (n) => String(n).padStart(2, "0");
  return d > 0 ? `${d}ي ${pad(h)}:${pad(m)}:${pad(s)}` : `${pad(h)}:${pad(m)}:${pad(s)}`;
}

export function refreshFlashSaleCountdowns() {
  const nodes = document.querySelectorAll("[data-flash-end]");
  if (!nodes.length) return;
  nodes.forEach((el) => {
    const endTs = Number(el.getAttribute("data-flash-end")) || 0;
    const txt = formatCountdownText(endTs);
    if (!txt) {
      el.classList.add("hidden");
    } else {
      const span = el.querySelector("[data-flash-val]");
      if (span) span.textContent = txt;
    }
  });
}

function ensureFlashSaleTicker() {
  if (flashSaleTimer) return;
  flashSaleTimer = setInterval(refreshFlashSaleCountdowns, 1000);
}

export function openFreebieModal(p) {
  if (!p) return;
  activeFreebieProduct = p;
  if ($("freebieProductLabel")) $("freebieProductLabel").textContent = p.title || "منتج مجاني";
  if ($("freebieEmail")) $("freebieEmail").value = state.currentUser?.email || "";
  if ($("freebieName")) $("freebieName").value = state.currentUser ? getCustomerDisplayName() : "";
  $("freebieForm")?.classList.remove("hidden");
  $("freebieResultBox")?.classList.add("hidden");
  openModal("freebieModal");
}

export function openRestockModal(p) {
  if (!p) return;
  activeRestockProduct = p;
  if ($("restockProductLabel")) {
    $("restockProductLabel").textContent = `أكواد «${p.title}» نفذت حالياً. اترك رقم واتسابك أو بريدك وسنبلغك فور توفر دفعة جديدة.`;
  }
  if ($("restockContact")) {
    $("restockContact").value = state.userProfile?.whatsapp || state.currentUser?.email || "";
  }
  openModal("restockModal");
}

export function getAvailableKeysCount(p) {
  if (!p || !Array.isArray(p.licenseKeys)) return 0;
  return p.licenseKeys.filter((k) => k && !k.used && String(k.code || "").trim()).length;
}

function formatRelativeTimeAr(ts) {
  const diffSec = Math.max(1, Math.floor((Date.now() - (Number(ts) || Date.now())) / 1000));
  if (diffSec < 60) return "الآن";
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return mins === 1 ? "منذ دقيقة" : mins === 2 ? "منذ دقيقتين" : `منذ ${mins} دقيقة`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return hrs === 1 ? "منذ ساعة" : hrs === 2 ? "منذ ساعتين" : `منذ ${hrs} ساعات`;
  const days = Math.floor(hrs / 24);
  return days === 1 ? "منذ يوم" : days === 2 ? "منذ يومين" : `منذ ${days} أيام`;
}

let liveTickerTimer = null;
let liveTickerIdx = 0;

export function renderLiveTicker() {
  const bar = $("liveTickerBar");
  const textEl = $("liveTickerText");
  if (!bar || !textEl) return;

  if (liveTickerTimer) {
    clearInterval(liveTickerTimer);
    liveTickerTimer = null;
  }

  const enabled = state.settings.liveTickerEnabled !== false;
  const recentCompleted = state.orders
    .filter((o) => o.status === "مكتمل" && o.productName)
    .slice(0, 8);

  if (!enabled || !recentCompleted.length) {
    bar.classList.add("hidden");
    return;
  }

  const showItem = () => {
    const ord = recentCompleted[liveTickerIdx % recentCompleted.length];
    const buyerRaw = String(ord.customerName || (ord.userEmail || "").split("@")[0] || "عميل").trim();
    const buyerFirst = buyerRaw.split(/\s+/)[0] || "عميل";
    const timeLabel = formatRelativeTimeAr(ord.completedAt || ord.createdAt);
    textEl.classList.add("is-fading");
    setTimeout(() => {
      textEl.innerHTML = `🔥 <strong>${esc(buyerFirst)}</strong> استلم <strong>${esc(ord.productName)}</strong> • <span>${esc(timeLabel)}</span>`;
      textEl.classList.remove("is-fading");
    }, 180);
    liveTickerIdx = (liveTickerIdx + 1) % recentCompleted.length;
  };

  bar.classList.remove("hidden");
  showItem();
  if (recentCompleted.length > 1) {
    liveTickerTimer = setInterval(showItem, 5200);
  }
}

function getVisibleSortedProducts() {
  const visible = state.products.filter((p) => !p.hidden);
  const q = state.searchQuery.toLowerCase();

  let list = visible.filter((p) => {
    const catOk = state.activeCategory === "الكل" || p.category === state.activeCategory;
    if (!catOk) return false;
    if (!q) return true;
    const hay = `${p.title || ""} ${p.category || ""} ${p.description || ""}`.toLowerCase();
    return hay.includes(q);
  });

  if (state.sortMode === "price-asc") {
    list.sort((a, b) => (Number(a.price) || 0) - (Number(b.price) || 0));
  } else if (state.sortMode === "price-desc") {
    list.sort((a, b) => (Number(b.price) || 0) - (Number(a.price) || 0));
  } else {
    // المثبت بالأعلى ثم الأحدث
    list.sort((a, b) => {
      if (Boolean(b.pinned) !== Boolean(a.pinned)) return b.pinned ? 1 : -1;
      return (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0);
    });
  }
  return list;
}

function renderBundlesShowcase() {
  const sec = $("bundlesShowcaseSection");
  const grid = $("bundlesShowcaseGrid");
  if (!sec || !grid) return;
  const bundles = state.products.filter((p) => !p.hidden && p.isBundle);
  if (!bundles.length) {
    sec.classList.add("hidden");
    return;
  }
  sec.classList.remove("hidden");
  grid.innerHTML = bundles.map((b) => {
    const price = Number(b.price) || 0;
    const oldPrice = Number(b.oldPrice) || 0;
    const save = oldPrice > price ? oldPrice - price : 0;
    const items = Array.isArray(b.bundleItemIds)
      ? b.bundleItemIds.map((id) => state.products.find((x) => x.id === id)).filter(Boolean)
      : [];
    return `
      <article class="bundle-showcase-card">
        <div class="bundle-showcase-head">
          <div>
            <span class="badge badge-accent" style="margin-bottom:6px;">باقة توفير${items.length ? ` (${items.length} منتجات)` : ""}</span>
            <h3 class="bundle-showcase-title" data-bundle-open="${esc(b.id)}">${esc(b.title)}</h3>
          </div>
          ${save > 0 ? `<span class="badge badge-success">وفّر ${fmtPrice(save)}</span>` : ""}
        </div>
        ${items.length ? `
          <div class="bundle-showcase-items">
            ${items.map((it) => `<div>✓ ${esc(it.title)}</div>`).join("")}
          </div>
        ` : `<p style="font-size:0.83rem;color:var(--ink-muted);">${esc(b.description || "")}</p>`}
        <div class="bundle-showcase-foot">
          <div class="price-block">
            ${oldPrice > price ? `<span class="price-old">${fmtPrice(oldPrice)}</span>` : ""}
            <span class="price-now">${Math.round(price).toLocaleString("en-US")}<small> ريال</small></span>
          </div>
          <button type="button" class="btn btn-primary btn-sm" data-bundle-cart="${esc(b.id)}">أضف الباقة كاملة للسلة</button>
        </div>
      </article>
    `;
  }).join("");

  grid.querySelectorAll("[data-bundle-open]").forEach((el) => {
    el.addEventListener("click", () => {
      const p = state.products.find((x) => x.id === el.getAttribute("data-bundle-open"));
      if (p) openProductPage(p, { pushHistory: true });
    });
  });
  grid.querySelectorAll("[data-bundle-cart]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const p = state.products.find((x) => x.id === btn.getAttribute("data-bundle-cart"));
      if (p) addToCart(p);
    });
  });
}

export function renderStore() {
  renderBundlesShowcase();
  const visible = state.products.filter((p) => !p.hidden);
  const cats = ["الكل", ...new Set(visible.map((p) => p.category).filter(Boolean))];
  if (!cats.includes(state.activeCategory)) state.activeCategory = "الكل";

  const catEl = $("categoryButtons");
  if (catEl) {
    catEl.innerHTML = cats.map((c) => `
      <button type="button" class="cat-pill ${c === state.activeCategory ? "active" : ""}" data-cat="${esc(c)}">${esc(c)}</button>
    `).join("");
    catEl.querySelectorAll("[data-cat]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.activeCategory = btn.getAttribute("data-cat");
        renderStore();
      });
    });
  }

  const list = getVisibleSortedProducts();
  const countText = $("catalogCountText");
  if (countText) {
    if (!state.productsLoaded) {
      countText.textContent = "جاري تحديث قائمة المنتجات...";
    } else {
      countText.textContent = list.length ? `${list.length} منتج متاح للتسليم الرقمي` : "لا توجد منتجات مطابقة";
    }
  }

  const grid = $("productsGrid");
  if (!grid) return;

  if (!state.productsLoaded) return;

  if (!list.length) {
    grid.innerHTML = `
      <div class="empty-state">
        <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" style="margin:0 auto;opacity:0.5;"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg>
        <h3>${state.searchQuery ? "لا توجد نتائج لبحثك" : "لا توجد منتجات معروضة حالياً"}</h3>
        <p>${state.searchQuery ? "جرّب كلمة أخرى أو اعرض كل التصنيفات." : "سنضيف منتجات جديدة قريباً."}</p>
        ${state.searchQuery || state.activeCategory !== "الكل" ? `<button type="button" class="btn btn-sm" id="resetFiltersBtn" style="margin-top:12px;">إظهار جميع المنتجات</button>` : ""}
      </div>
    `;
    on("resetFiltersBtn", "click", () => {
      state.searchQuery = "";
      state.activeCategory = "الكل";
      if ($("searchInput")) $("searchInput").value = "";
      renderStore();
    });
    return;
  }

  grid.innerHTML = list.map((p) => {
    const gallery = getProductGallery(p);
    const img = gallery[0] || "";
    const price = Number(p.price) || 0;
    const oldPrice = Number(p.oldPrice) || 0;
    const disc = oldPrice > price && price > 0 ? Math.round(((oldPrice - price) / oldPrice) * 100) : 0;
    const rating = getProductRating(p.id);
    const salesCount = getProductSalesCount(p);
    const showSales = state.settings.showSalesProof !== false && !p.hideSalesBadge && salesCount > 0;

    return `
      <article class="product-card" data-pid="${esc(p.id)}">
        <div class="product-media" data-open-pd="${esc(p.id)}">
          ${img
            ? `<img src="${esc(img)}" alt="${esc(p.title)}" loading="lazy" />`
            : `<div class="media-placeholder"><strong>AMH</strong><span>${esc(p.category || "منتج رقمي")}</span></div>`}
          <div class="media-badges">
            <div>${(p.badge || (p.isBundle && Array.isArray(p.bundleItemIds) && p.bundleItemIds.length ? `باقة (${p.bundleItemIds.length} منتجات)` : "")) ? `<span class="badge">${esc(p.badge || `باقة (${p.bundleItemIds.length} منتجات)`)}</span>` : ""}</div>
            <div>${disc ? `<span class="badge is-discount">-${disc}%</span>` : ""}</div>
          </div>
          <button type="button" class="wish-float-btn ${isInWishlist(p.id) ? "is-active" : ""}" data-toggle-wish="${esc(p.id)}" title="${isInWishlist(p.id) ? "إزالة من المفضلة" : "حفظ في المفضلة"}" aria-label="المفضلة">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg>
          </button>
        </div>
        <div class="product-body">
          <div class="product-meta-top">
            <span class="product-cat">${esc(p.category || "رقمي")}</span>
            ${rating
              ? `<span class="product-rating"><svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>${rating.avg} (${rating.count})</span>`
              : ""}
          </div>
          <h3 class="product-title" data-open-pd="${esc(p.id)}">${esc(p.title)}</h3>
          ${showSales ? `
            <div class="sales-proof-badge">
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>
              <span>تم التسليم لـ <strong>${salesCount.toLocaleString("en-US")}</strong> عميل</span>
            </div>
          ` : ""}
          ${safeUrl(p.demoUrl, false) ? `
            <div class="card-demo-pill">
              <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><polygon points="6 4 20 12 6 20 6 4"/></svg>
              <span>تجربة مجانية متاحة</span>
            </div>
          ` : ""}
          ${getActiveFlashSaleEnd(p) ? `
            <div class="flash-sale-pill" data-flash-end="${getActiveFlashSaleEnd(p)}">
              <span>⏱ ينتهي العرض خلال</span>
              <strong data-flash-val>${formatCountdownText(getActiveFlashSaleEnd(p))}</strong>
            </div>
          ` : ""}
          <p class="product-desc">${esc(p.description || "")}</p>
          <div class="product-footer">
            <div class="price-block">
              ${oldPrice > price ? `<span class="price-old">${fmtPrice(oldPrice)}</span>` : ""}
              <span class="price-now">${Math.round(price).toLocaleString("en-US")}<small> ريال</small></span>
            </div>
            <div class="product-cta-group">
              <button type="button" class="btn btn-icon btn-sm" data-add-cart="${esc(p.id)}" title="إضافة إلى السلة" aria-label="إضافة إلى السلة">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="21" r="1"/><circle cx="20" cy="21" r="1"/><path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6"/></svg>
              </button>
              <button type="button" class="btn btn-sm" data-open-pd="${esc(p.id)}">التفاصيل</button>
            </div>
          </div>
          ${isFreebieProduct(p) ? `
            <button type="button" class="btn btn-primary" style="width:100%;margin-top:10px;" data-claim-free="${esc(p.id)}">🎁 احصل عليه مجاناً</button>
          ` : isProductOutOfStock(p) ? `
            <button type="button" class="btn btn-restock-alert" style="width:100%;margin-top:10px;" data-restock-alert="${esc(p.id)}">🔔 نفذت الأكواد — أبلغني عند التوفر</button>
          ` : `
            <button type="button" class="btn-apple-pay" data-buy-now="${esc(p.id)}">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M18.71 19.5c-.83 1.24-1.71 2.45-3.05 2.47-1.34.03-1.77-.79-3.29-.79-1.53 0-2 .77-3.27.82-1.31.05-2.3-1.32-3.14-2.53C4.25 17 2.94 12.45 4.7 9.39c.87-1.52 2.43-2.48 4.12-2.51 1.28-.02 2.5.87 3.29.87.78 0 2.26-1.07 3.81-.91.65.03 2.47.26 3.64 1.98-.09.06-2.17 1.28-2.15 3.81.03 3.02 2.65 4.03 2.68 4.04-.03.07-.42 1.44-1.38 2.83M15.97 6.33c.64-.78 1.08-1.86.96-2.94-.93.04-2.06.62-2.72 1.4-.58.68-1.1 1.78-.96 2.84 1.04.08 2.09-.52 2.72-1.3"/></svg>
              <span>شراء سريع بـ Apple Pay / مدى</span>
            </button>
          `}
          <div class="trust-pay-badge" title="دفع إلكتروني مشفّر وآمن">
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>
            <span>رابط دفع موثّق • SSL / Paylink</span>
          </div>
        </div>
      </article>
    `;
  }).join("");

  grid.querySelectorAll("[data-open-pd]").forEach((el) => {
    el.addEventListener("click", () => {
      const p = state.products.find((x) => x.id === el.getAttribute("data-open-pd"));
      if (p) openProductModal(p);
    });
  });

  grid.querySelectorAll("[data-add-cart]").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      const p = state.products.find((x) => x.id === btn.getAttribute("data-add-cart"));
      if (p) addToCart(p);
    });
  });

  grid.querySelectorAll("[data-toggle-wish]").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      toggleWishlist(btn.getAttribute("data-toggle-wish"));
    });
  });

  grid.querySelectorAll("[data-buy-now]").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      const p = state.products.find((x) => x.id === btn.getAttribute("data-buy-now"));
      if (p) buyProductNow(p);
    });
  });

  grid.querySelectorAll("[data-claim-free]").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      const p = state.products.find((x) => x.id === btn.getAttribute("data-claim-free"));
      if (p) openFreebieModal(p);
    });
  });

  grid.querySelectorAll("[data-restock-alert]").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      const p = state.products.find((x) => x.id === btn.getAttribute("data-restock-alert"));
      if (p) openRestockModal(p);
    });
  });

  ensureFlashSaleTicker();

  if (state.deepLinkProductId) {
    const target = state.products.find((p) => p.id === state.deepLinkProductId && !p.hidden);
    if (target) {
      openProductModal(target);
      state.deepLinkProductId = "";
    }
  }
}

export function buyProductNow(p) {
  const url = safeUrl(p.paylink, false);
  if (!url) {
    showToast("رابط الدفع لهذا المنتج غير متاح حالياً، تواصل معنا", "error");
    return;
  }
  if (!requireVerifiedUser()) return;
  try {
    updateDoc(doc(db, "products", p.id), { clicks: increment(1) }).catch(() => {});
  } catch {}
  window.open(url, "_blank", "noopener,noreferrer");
  showToast("تم فتح صفحة الدفع — بعد الإتمام أرسل رقم الإيصال من «طلباتي»", "info");
}

const RECENTLY_VIEWED_KEY = "amh_recently_viewed_v1";
let ppCarouselTimers = [];
let ppGalleryIdx = 0;

function clearProductPageTimers() {
  ppCarouselTimers.forEach((t) => clearInterval(t));
  ppCarouselTimers = [];
}

function getRecentlyViewedIds() {
  const arr = loadJson(RECENTLY_VIEWED_KEY, []);
  return Array.isArray(arr) ? arr.filter((x) => typeof x === "string") : [];
}

function recordRecentlyViewed(productId) {
  if (!productId) return;
  const list = getRecentlyViewedIds().filter((id) => id !== productId);
  list.unshift(productId);
  saveJson(RECENTLY_VIEWED_KEY, list.slice(0, 8));
}

function getSimilarProducts(p) {
  const visible = state.products.filter((x) => !x.hidden && x.id !== p.id);
  const sameCat = visible.filter((x) => x.category && x.category === p.category);
  const others = visible.filter((x) => !x.category || x.category !== p.category);
  return [...sameCat, ...others].slice(0, 8);
}

function getRecentlyViewedProducts(excludeId) {
  const ids = getRecentlyViewedIds().filter((id) => id !== excludeId);
  return ids
    .map((id) => state.products.find((p) => p.id === id && !p.hidden))
    .filter(Boolean)
    .slice(0, 8);
}

function renderMiniCarouselCard(p) {
  const img = getProductGallery(p)[0] || "";
  const price = Number(p.price) || 0;
  const oldPrice = Number(p.oldPrice) || 0;
  const disc = oldPrice > price && price > 0 ? Math.round(((oldPrice - price) / oldPrice) * 100) : 0;
  const rating = getProductRating(p.id);
  return `
    <article class="pp-mini-card" data-pp-goto="${esc(p.id)}">
      <div class="pp-mini-media">
        ${img
          ? `<img src="${esc(img)}" alt="${esc(p.title)}" loading="lazy" />`
          : `<div class="media-placeholder"><strong>AMH</strong><span>${esc(p.category || "منتج رقمي")}</span></div>`}
        ${disc ? `<div class="media-badges"><div></div><div><span class="badge is-discount">-${disc}%</span></div></div>` : ""}
      </div>
      <div class="pp-mini-body">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;">
          <span class="pp-mini-cat">${esc(p.category || "رقمي")}</span>
          ${rating ? `<span class="product-rating" style="font-size:0.72rem;">★ ${rating.avg}</span>` : ""}
        </div>
        <h4 class="pp-mini-title">${esc(p.title)}</h4>
        <div class="pp-mini-foot">
          <div>
            <span class="pp-mini-price">${Math.round(price).toLocaleString("en-US")} ريال</span>
            ${oldPrice > price ? `<span class="pp-mini-old">${Math.round(oldPrice).toLocaleString("en-US")}</span>` : ""}
          </div>
          <span class="btn btn-sm" style="pointer-events:none;min-height:28px;padding:3px 9px;font-size:0.74rem;">عرض</span>
        </div>
      </div>
    </article>
  `;
}

function wireCarouselControls(container, trackId, prevId, nextId, autoScroll = false) {
  const track = container.querySelector(`#${trackId}`);
  const prevBtn = container.querySelector(`#${prevId}`);
  const nextBtn = container.querySelector(`#${nextId}`);
  if (!track) return;

  const step = () => Math.max(220, Math.round(track.clientWidth * 0.72));
  if (prevBtn) prevBtn.addEventListener("click", () => track.scrollBy({ left: step(), behavior: "smooth" }));
  if (nextBtn) nextBtn.addEventListener("click", () => track.scrollBy({ left: -step(), behavior: "smooth" }));

  if (autoScroll && track.children.length > 1) {
    let paused = false;
    const pause = () => { paused = true; };
    const resume = () => { paused = false; };
    track.addEventListener("mouseenter", pause);
    track.addEventListener("mouseleave", resume);
    track.addEventListener("touchstart", pause, { passive: true });
    track.addEventListener("touchend", () => setTimeout(resume, 2500), { passive: true });

    const timer = setInterval(() => {
      if (paused || document.hidden || !document.body.contains(track)) return;
      const maxScroll = track.scrollWidth - track.clientWidth;
      if (maxScroll <= 10) return;
      // في RTL تكون قيمة scrollLeft سالبة أو متناقصة حسب المتصفح، نتحرك بـ -255 ثم نعود للبداية عند الوصول للنهاية
      const atEnd = Math.abs(track.scrollLeft) >= maxScroll - 16;
      if (atEnd) {
        track.scrollTo({ left: 0, behavior: "smooth" });
      } else {
        track.scrollBy({ left: -255, behavior: "smooth" });
      }
    }, 3800);
    ppCarouselTimers.push(timer);
  }
}

export function openReviewModalForProduct(productId = "") {
  if (!state.currentUser) {
    openAuthModal("login");
    showToast("سجّل دخولك أولاً لإضافة تقييمك");
    return;
  }
  const sel = $("revProductSelect");
  if (sel) {
    const visible = state.products.filter((p) => !p.hidden);
    sel.innerHTML = visible.length
      ? visible.map((p) => `<option value="${esc(p.id)}">${esc(p.title)}</option>`).join("")
      : `<option value="general">المتجر بشكل عام</option>`;
    if (productId && visible.some((p) => p.id === productId)) {
      sel.value = productId;
    }
  }
  state.reviewRating = 5;
  updateStarPickerUI();
  openModal("reviewModal");
}

export function closeProductPage({ pushHistory = true } = {}) {
  clearProductPageTimers();
  state.activeProductId = "";
  $("productPageView")?.classList.add("hidden");
  $("storeHomeMain")?.classList.remove("hidden");
  if (pushHistory && window.location.search.includes("product=")) {
    try {
      window.history.pushState({}, "", window.location.pathname);
    } catch {}
  }
}

export function openProductPage(p, { pushHistory = true, keepGalleryIdx = false } = {}) {
  if (!p) return;
  const pageEl = $("productPageView");
  if (!pageEl) return;

  clearProductPageTimers();
  recordRecentlyViewed(p.id);
  state.activeProductId = p.id;
  if (!keepGalleryIdx) ppGalleryIdx = 0;

  // التأكد من إظهار واجهة المتجر وإخفاء الرئيسية لإظهار صفحة المنتج
  $("adminView")?.classList.add("hidden");
  $("storeView")?.classList.remove("hidden");
  $("storeHomeMain")?.classList.add("hidden");
  pageEl.classList.remove("hidden");

  if (pushHistory) {
    const newUrl = `${window.location.pathname}?product=${encodeURIComponent(p.id)}`;
    try {
      if (window.location.search !== `?product=${encodeURIComponent(p.id)}`) {
        window.history.pushState({ productId: p.id }, "", newUrl);
      }
    } catch {}
  }

  const gallery = getProductGallery(p);
  if (ppGalleryIdx >= gallery.length) ppGalleryIdx = 0;
  const shareUrl = `${window.location.origin}${window.location.pathname}?product=${encodeURIComponent(p.id)}`;
  const price = Number(p.price) || 0;
  const oldPrice = Number(p.oldPrice) || 0;
  const demoUrl = safeUrl(p.demoUrl, false);
  const pRevs = state.reviews.filter((r) => r.productId === p.id);
  const rating = getProductRating(p.id);
  const salesCount = getProductSalesCount(p);
  const showSales = state.settings.showSalesProof !== false && !p.hideSalesBadge && salesCount > 0;
  const bundleProducts = p.isBundle && Array.isArray(p.bundleItemIds)
    ? p.bundleItemIds.map((id) => state.products.find((x) => x.id === id)).filter(Boolean)
    : [];

  const specs = [];
  if (p.fileFormat) specs.push({ label: "الصيغة", value: p.fileFormat });
  if (p.compatibility) specs.push({ label: "التوافق", value: p.compatibility });
  specs.push({ label: "التسليم", value: p.deliveryNote || "رقمي بعد تأكيد الإيصال" });

  const similar = getSimilarProducts(p);
  const recent = getRecentlyViewedProducts(p.id);

  const curImg = gallery[ppGalleryIdx] || "";

  pageEl.innerHTML = `
    <div class="pp-topbar">
      <div class="pp-breadcrumb">
        <button type="button" id="ppBackBtn" class="btn btn-sm">→ العودة للمتجر</button>
        <span>/</span>
        <span>${esc(p.category || "المنتجات")}</span>
        <span>/</span>
        <span class="pp-bc-current">${esc(p.title)}</span>
      </div>
      <div style="display:flex;gap:8px;align-items:center;">
        <button type="button" id="ppWishBtn" class="btn btn-sm pp-wish-btn ${isInWishlist(p.id) ? "is-active" : ""}">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg>
          <span>${isInWishlist(p.id) ? "في المفضلة" : "حفظ"}</span>
        </button>
        <button type="button" id="ppShareBtn" class="btn btn-sm">نسخ رابط المنتج</button>
      </div>
    </div>

    <div class="pp-main-grid">
      <div class="pp-card">
        ${gallery.length ? `
          <div class="pp-gallery-main">
            <img src="${esc(curImg)}" alt="${esc(p.title)}" id="ppMainImg" />
            ${gallery.length > 1 ? `
              <button type="button" class="pd-nav-btn pd-nav-prev" id="ppPrevImg" aria-label="السابق">›</button>
              <button type="button" class="pd-nav-btn pd-nav-next" id="ppNextImg" aria-label="التالي">‹</button>
            ` : ""}
          </div>
          ${gallery.length > 1 ? `
            <div class="pd-thumbs" style="margin-bottom:0;">
              ${gallery.map((g, i) => `<img src="${esc(g)}" data-pp-thumb="${i}" class="${i === ppGalleryIdx ? "active" : ""}" alt="صورة ${i + 1}" />`).join("")}
            </div>
          ` : ""}
        ` : `
          <div class="pp-gallery-main" style="margin-bottom:0;">
            <div class="media-placeholder"><strong>AMH</strong><span>${esc(p.category || "منتج رقمي")}</span></div>
          </div>
        `}
      </div>

      <div class="pp-card">
        <div class="pp-meta-row">
          <span class="badge badge-accent">${esc(p.category || "رقمي")}</span>
          ${p.badge ? `<span class="badge badge-neutral">${esc(p.badge)}</span>` : ""}
          ${rating ? `<button type="button" id="ppJumpRevBtn" class="pp-rating-pill">★ ${rating.avg} (${rating.count} تقييم)</button>` : ""}
        </div>

        <h1 class="pp-title">${esc(p.title)}</h1>

        ${showSales ? `
          <div class="sales-proof-badge" style="margin-bottom:12px;">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>
            <span>تم التسليم لـ <strong>${salesCount.toLocaleString("en-US")}</strong> عميل</span>
          </div>
        ` : ""}

        ${(() => {
          if (state.settings.showKeyStockBadge === false) return "";
          const availKeys = getAvailableKeysCount(p);
          if (availKeys <= 0) return "";
          const isLow = availKeys <= 5;
          return `
            <div class="key-stock-badge ${isLow ? "is-low" : ""}">
              <span class="pulse-dot"></span>
              <span>${isLow ? `⚡ تسليم فوري — متبقي <strong>${availKeys}</strong> ${availKeys === 1 ? "كود فقط" : availKeys === 2 ? "كودين فقط" : "أكواد فقط"}` : `⚡ تسليم فوري متاح — <strong>${availKeys}</strong> كود جاهز`}</span>
            </div>
          `;
        })()}

        <p class="pp-desc">${esc(p.fullDescription || p.description || "")}</p>

        ${bundleProducts.length ? `
          <div class="bundle-box">
            <h4>محتويات الباقة (${bundleProducts.length} منتجات)</h4>
            ${bundleProducts.map((bp) => `<div class="bundle-item-row"><span>✓ ${esc(bp.title)}</span><span style="color:var(--ink-muted);font-size:0.78rem;">قيمته ${fmtPrice(bp.price)}</span></div>`).join("")}
          </div>
        ` : ""}

        <div class="specs-row">
          ${specs.map((sp) => `<span class="spec-chip">${esc(sp.label)}: <strong>${esc(sp.value)}</strong></span>`).join("")}
        </div>

        ${getActiveFlashSaleEnd(p) ? `
          <div class="flash-sale-banner" data-flash-end="${getActiveFlashSaleEnd(p)}">
            <span>🔥 عرض مؤقت — ينتهي خلال:</span>
            <strong data-flash-val>${formatCountdownText(getActiveFlashSaleEnd(p))}</strong>
          </div>
        ` : ""}

        <div class="pd-price-box">
          <span class="price-now">${isFreebieProduct(p) ? "مجاني 🎁" : `${Math.round(price).toLocaleString("en-US")}<small> ريال</small>`}</span>
          ${oldPrice > price ? `<span class="price-old">${fmtPrice(oldPrice)}</span>` : ""}
          ${oldPrice > price && !isFreebieProduct(p) ? `<span class="badge badge-success">توفير ${fmtPrice(oldPrice - price)}</span>` : ""}
        </div>

        <div class="pp-actions-stack">
          ${isFreebieProduct(p) ? `
            <button type="button" id="ppClaimFreeBtn" class="btn btn-primary btn-lg" style="width:100%;">🎁 احصل على المنتج مجاناً</button>
          ` : isProductOutOfStock(p) ? `
            <button type="button" id="ppRestockAlertBtn" class="btn btn-lg btn-restock-alert" style="width:100%;">🔔 نفذت الأكواد — أبلغني عند التوفر</button>
          ` : `
            <button type="button" id="ppBuyNowBtn" class="btn-apple-pay">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M18.71 19.5c-.83 1.24-1.71 2.45-3.05 2.47-1.34.03-1.77-.79-3.29-.79-1.53 0-2 .77-3.27.82-1.31.05-2.3-1.32-3.14-2.53C4.25 17 2.94 12.45 4.7 9.39c.87-1.52 2.43-2.48 4.12-2.51 1.28-.02 2.5.87 3.29.87.78 0 2.26-1.07 3.81-.91.65.03 2.47.26 3.64 1.98-.09.06-2.17 1.28-2.15 3.81.03 3.02 2.65 4.03 2.68 4.04-.03.07-.42 1.44-1.38 2.83M15.97 6.33c.64-.78 1.08-1.86.96-2.94-.93.04-2.06.62-2.72 1.4-.58.68-1.1 1.78-.96 2.84 1.04.08 2.09-.52 2.72-1.3"/></svg>
              <span>شراء سريع بـ Apple Pay / مدى</span>
            </button>
          `}
          <div class="pp-actions-row">
            <button type="button" id="ppAddCartBtn" class="btn btn-lg">إضافة للسلة</button>
            <button type="button" id="ppGiftToggleBtn" class="btn btn-lg btn-gift-product" aria-expanded="false" aria-controls="ppGiftPanel">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 12 20 22 4 22 4 12"/><rect x="2" y="7" width="20" height="5"/><line x1="12" y1="22" x2="12" y2="7"/><path d="M12 7H7.5a2.5 2.5 0 0 1 0-5C11 2 12 7 12 7z"/><path d="M12 7h4.5a2.5 2.5 0 0 0 0-5C13 2 12 7 12 7z"/></svg>
              <span>أهدِ هذا المنتج</span>
            </button>
          </div>
          <div id="ppGiftPanel" class="pp-gift-panel hidden" aria-label="تفاصيل إهداء المنتج">
            <div class="pp-gift-panel-head">
              <div>
                <strong>🎁 إهداء لصديقك مع بطاقة هدية ورمز QR</strong>
                <small>أدخل بيانات المستلم وستُجهّز له بطاقة إهداء جاهزة للمشاركة بعد الدفع</small>
              </div>
              <button type="button" id="ppGiftCloseBtn" class="btn btn-icon btn-sm btn-ghost" aria-label="إغلاق لوحة الإهداء">✕</button>
            </div>
            <div class="pp-gift-fields">
              <input type="text" id="ppGiftTo" class="input" placeholder="اسم المستلم أو حسابه (مثال: فهد أو @fahad) *" />
              <input type="email" id="ppGiftEmail" class="input" style="direction:ltr;text-align:right;" placeholder="بريد المستلم الإلكتروني (اختياري لإرسال الهدية تلقائياً)" />
              <input type="text" id="ppGiftMsg" class="input" placeholder="رسالة إهداء قصيرة (مثال: استمتع باللعب يا بطل! 🎮)" />
            </div>
            ${(() => {
              const presets = getGiftPresets();
              if (!presets.length) return "";
              return `<div class="pp-gift-chips" aria-label="رسائل إهداء جاهزة">${presets.map((txt) => `<button type="button" class="pp-gift-chip" data-gift-preset="${esc(txt)}">${esc(txt)}</button>`).join("")}</div>`;
            })()}
            <div class="pp-gift-actions">
              <button type="button" id="ppGiftAddCartBtn" class="btn btn-primary">إضافة كهدية للسلة 🎁</button>
              <button type="button" id="ppGiftBuyNowBtn" class="btn btn-success">دفع فوري كهدية</button>
            </div>
          </div>
          ${demoUrl ? `
            <a href="${esc(demoUrl)}" target="_blank" rel="noopener noreferrer" class="btn-demo-highlight">
              <svg width="17" height="17" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><polygon points="6 4 20 12 6 20 6 4"/></svg>
              <span>جرّب النسخة المجانية الآن</span>
              <span class="demo-free-pill">مجاني</span>
            </a>
          ` : ""}
          <a href="${esc(tgLink(`السلام عليكم، عندي استفسار عن المنتج: ${p.title} (${fmtPrice(price)})`))}" target="_blank" rel="noopener noreferrer" class="btn btn-ask-product">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>
            <span>عندك سؤال عن هذا المنتج؟ تواصل معنا مباشرة</span>
          </a>
          <div class="trust-pay-badge is-block">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>
            <span>رابط دفع موثّق ومشفّر SSL / Paylink</span>
          </div>
        </div>

        <div class="delivery-steps-box" aria-label="خطوات استلام المنتج">
          <div class="delivery-steps-title">⚡ كيف تستلم منتجك بعد الدفع؟</div>
          <div class="delivery-steps-grid">
            <div class="delivery-step-item">
              <span class="delivery-step-num">1</span>
              <div><strong>ادفع بأمان</strong><span>عبر Apple Pay أو مدى</span></div>
            </div>
            <div class="delivery-step-item">
              <span class="delivery-step-num">2</span>
              <div><strong>أرسل الإيصال</strong><span>من قسم «طلباتي» بثوانٍ</span></div>
            </div>
            <div class="delivery-step-item">
              <span class="delivery-step-num">3</span>
              <div><strong>استلم فوراً</strong><span>الرابط أو الكود في مكتبتك</span></div>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- شريط حزم التوفير الذكية في صفحة المنتج (V32) -->
    ${(() => {
      const pairedProd = p.pairedProductId
        ? state.products.find((x) => x.id === p.pairedProductId && !x.hidden && x.id !== p.id)
        : null;
      const pairPct = Math.min(80, Math.max(0, Number(p.pairedDiscountPct) || 0));
      const containingBundle = !p.isBundle
        ? state.products.find((b) => !b.hidden && b.isBundle && Array.isArray(b.bundleItemIds) && b.bundleItemIds.includes(p.id))
        : null;

      if (pairedProd && pairPct > 0) {
        const p1Img = getProductGallery(p)[0] || "";
        const p2Img = getProductGallery(pairedProd)[0] || "";
        const rawSum = (Number(p.price) || 0) + (Number(pairedProd.price) || 0);
        const saveAmt = Math.round((rawSum * pairPct) / 100);
        const finalSum = Math.max(0, rawSum - saveAmt);
        return `
          <section class="pp-smart-bundle-box" aria-label="حزمة التوفير الذكية">
            <div class="pp-smart-bundle-head">
              <h3>🎁 اشترِ معاً ووفّر ${pairPct}% تلقائياً</h3>
              <span class="badge badge-success">توفير ${fmtPrice(saveAmt)}</span>
            </div>
            <div class="pp-pair-row">
              <div class="pp-pair-item">
                ${p1Img ? `<img src="${esc(p1Img)}" alt="" />` : `<div class="pp-pair-ph">AMH</div>`}
                <div class="pp-pair-info"><strong>${esc(p.title)}</strong><span>${fmtPrice(p.price)}</span></div>
              </div>
              <div class="pp-pair-plus">+</div>
              <div class="pp-pair-item" style="cursor:pointer;" data-pp-goto="${esc(pairedProd.id)}">
                ${p2Img ? `<img src="${esc(p2Img)}" alt="" />` : `<div class="pp-pair-ph">AMH</div>`}
                <div class="pp-pair-info"><strong>${esc(pairedProd.title)}</strong><span>${fmtPrice(pairedProd.price)}</span></div>
              </div>
            </div>
            <div class="pp-pair-foot">
              <div class="price-block">
                <span class="price-old">${fmtPrice(rawSum)}</span>
                <span class="price-now">${Math.round(finalSum).toLocaleString("en-US")}<small> ريال للحزمة</small></span>
              </div>
              <button type="button" id="ppAddPairBundleBtn" class="btn btn-primary">أضف الحزمة كاملة للسلة</button>
            </div>
          </section>
        `;
      }

      if (containingBundle) {
        const bPrice = Number(containingBundle.price) || 0;
        const bOld = Number(containingBundle.oldPrice) || 0;
        const bSave = bOld > bPrice ? bOld - bPrice : 0;
        return `
          <section class="pp-smart-bundle-box" aria-label="متوفر ضمن باقة توفير">
            <div class="pp-smart-bundle-head">
              <h3>🎁 هذا المنتج متوفر ضمن «${esc(containingBundle.title)}»</h3>
              ${bSave > 0 ? `<span class="badge badge-success">وفّر ${fmtPrice(bSave)}</span>` : ""}
            </div>
            <p style="font-size:0.85rem;color:var(--ink-secondary);margin-bottom:12px;">${esc(containingBundle.description || "احصل على عدة منتجات معاً بسعر أوفر بضغطة زر.")}</p>
            <div class="pp-pair-foot">
              <div class="price-block">
                ${bOld > bPrice ? `<span class="price-old">${fmtPrice(bOld)}</span>` : ""}
                <span class="price-now">${Math.round(bPrice).toLocaleString("en-US")}<small> ريال للباقة</small></span>
              </div>
              <div style="display:flex;gap:8px;flex-wrap:wrap;">
                <button type="button" class="btn btn-sm" data-pp-goto="${esc(containingBundle.id)}">عرض الباقة</button>
                <button type="button" id="ppAddContainingBundleBtn" data-bundle-id="${esc(containingBundle.id)}" class="btn btn-primary btn-sm">أضف الباقة كاملة للسلة</button>
              </div>
            </div>
          </section>
        `;
      }
      return "";
    })()}

    <!-- التقييمات والتعليقات الخاصة بالمنتج -->
    <section id="ppReviewsSection" class="pp-reviews-panel">
      <div class="pp-reviews-head">
        <div class="pp-rating-big">
          <div class="pp-rating-score">${rating ? rating.avg : "—"}</div>
          <div>
            <div class="pp-rating-stars">${rating ? "★".repeat(Math.round(Number(rating.avg))) + "☆".repeat(5 - Math.round(Number(rating.avg))) : "☆☆☆☆☆"}</div>
            <div class="pp-rating-sub">${pRevs.length ? `بناءً على ${pRevs.length} تقييم لهذا المنتج` : "لا توجد تعليقات لهذا المنتج بعد"}</div>
          </div>
        </div>
        <button type="button" id="ppAddReviewBtn" class="btn btn-primary btn-sm">أضف تقييمك لهذا المنتج</button>
      </div>

      ${pRevs.length ? `
        <div class="reviews-grid">
          ${pRevs.map((r) => {
            const stars = Math.min(5, Math.max(1, Number(r.rating) || 5));
            const author = r.userName || (r.userEmail || "عميل").split("@")[0];
            return `
              <article class="review-card">
                <div class="review-stars" aria-label="${stars} من 5">${"★".repeat(stars)}${"☆".repeat(5 - stars)}</div>
                <p class="review-text">${esc(r.comment)}</p>
                ${r.adminReply ? `
                  <div class="review-admin-reply">
                    <div class="review-admin-reply-head">✓ رد ${esc(state.settings.storeName || "متجر AMH")}</div>
                    <p>${esc(r.adminReply)}</p>
                  </div>
                ` : ""}
                <div class="review-meta">
                  <strong>${esc(author)}</strong>
                  <span>${formatDate(r.createdAt)}</span>
                </div>
                ${renderAdminReviewControlsHtml(r)}
              </article>
            `;
          }).join("")}
        </div>
      ` : `
        <div class="empty-state" style="padding:28px 16px;">
          <h3>كن أول من يقيّم هذا المنتج</h3>
          <p>رأيك يساعد العملاء الآخرين في اتخاذ القرار بثقة.</p>
        </div>
      `}
    </section>

    <!-- شريط متحرك: منتجات مشابهة -->
    ${similar.length ? `
      <section class="pp-shelf" aria-label="منتجات مشابهة">
        <div class="pp-shelf-head">
          <div>
            <h3>منتجات مشابهة قد تعجبك</h3>
            <p>تصفّح اختيارات قريبة من هذا المنتج</p>
          </div>
          <div class="pp-shelf-controls">
            <button type="button" id="ppSimPrev" class="btn btn-icon btn-sm" aria-label="السابق">›</button>
            <button type="button" id="ppSimNext" class="btn btn-icon btn-sm" aria-label="التالي">‹</button>
          </div>
        </div>
        <div id="ppSimilarTrack" class="pp-carousel">
          ${similar.map(renderMiniCarouselCard).join("")}
        </div>
      </section>
    ` : ""}

    <!-- شريط: شاهدتها مؤخراً -->
    ${recent.length ? `
      <section class="pp-shelf" aria-label="شاهدتها مؤخراً">
        <div class="pp-shelf-head">
          <div>
            <h3>شاهدتها مؤخراً</h3>
            <p>آخر المنتجات التي تصفحتها في المتجر</p>
          </div>
          <div class="pp-shelf-controls">
            <button type="button" id="ppClearRecentBtn" class="btn btn-sm btn-ghost" style="font-size:0.75rem;">مسح</button>
            <button type="button" id="ppRecPrev" class="btn btn-icon btn-sm" aria-label="السابق">›</button>
            <button type="button" id="ppRecNext" class="btn btn-icon btn-sm" aria-label="التالي">‹</button>
          </div>
        </div>
        <div id="ppRecentTrack" class="pp-carousel">
          ${recent.map(renderMiniCarouselCard).join("")}
        </div>
      </section>
    ` : ""}
  `;

  // ربط أحداث صفحة المنتج
  on("ppBackBtn", "click", () => closeProductPage({ pushHistory: true }));
  on("ppShareBtn", "click", () => copyText(shareUrl, "تم نسخ رابط المنتج"));
  on("ppWishBtn", "click", () => {
    toggleWishlist(p.id);
    openProductPage(p, { pushHistory: false, keepGalleryIdx: true });
  });
  on("ppJumpRevBtn", "click", () => $("ppReviewsSection")?.scrollIntoView({ behavior: "smooth" }));
  on("ppMainImg", "click", () => openLightbox(curImg));
  on("ppPrevImg", "click", () => {
    ppGalleryIdx = (ppGalleryIdx - 1 + gallery.length) % gallery.length;
    openProductPage(p, { pushHistory: false, keepGalleryIdx: true });
  });
  on("ppNextImg", "click", () => {
    ppGalleryIdx = (ppGalleryIdx + 1) % gallery.length;
    openProductPage(p, { pushHistory: false, keepGalleryIdx: true });
  });
  pageEl.querySelectorAll("[data-pp-thumb]").forEach((t) => {
    t.addEventListener("click", () => {
      ppGalleryIdx = Number(t.getAttribute("data-pp-thumb"));
      openProductPage(p, { pushHistory: false, keepGalleryIdx: true });
    });
  });

  on("ppBuyNowBtn", "click", () => buyProductNow(p));
  on("ppClaimFreeBtn", "click", () => openFreebieModal(p));
  on("ppRestockAlertBtn", "click", () => openRestockModal(p));
  ensureFlashSaleTicker();
  on("ppAddCartBtn", "click", () => addToCart(p));

  const syncGiftFieldsToCart = ({ giftTo, giftEmail, giftMessage }) => {
    const toggle = $("giftModeToggle");
    if (toggle) toggle.checked = true;
    $("cartGiftFields")?.classList.remove("hidden");
    if ($("giftRecipientInput")) $("giftRecipientInput").value = giftTo;
    if ($("giftRecipientEmailInput")) $("giftRecipientEmailInput").value = giftEmail;
    if ($("giftMessageInput")) $("giftMessageInput").value = giftMessage;
  };

  const setGiftPanelOpen = (open) => {
    const panel = $("ppGiftPanel");
    const btn = $("ppGiftToggleBtn");
    if (!panel || !btn) return;
    panel.classList.toggle("hidden", !open);
    btn.classList.toggle("is-active", open);
    btn.setAttribute("aria-expanded", open ? "true" : "false");
    if (open) {
      if ($("ppGiftTo") && !$("ppGiftTo").value.trim() && $("giftRecipientInput")?.value.trim()) {
        $("ppGiftTo").value = $("giftRecipientInput").value.trim();
      }
      if ($("ppGiftEmail") && !$("ppGiftEmail").value.trim() && $("giftRecipientEmailInput")?.value.trim()) {
        $("ppGiftEmail").value = $("giftRecipientEmailInput").value.trim();
      }
      if ($("ppGiftMsg") && !$("ppGiftMsg").value.trim() && $("giftMessageInput")?.value.trim()) {
        $("ppGiftMsg").value = $("giftMessageInput").value.trim();
      }
      setTimeout(() => $("ppGiftTo")?.focus(), 40);
    }
  };

  on("ppGiftToggleBtn", "click", () => {
    const isHidden = $("ppGiftPanel")?.classList.contains("hidden");
    setGiftPanelOpen(Boolean(isHidden));
  });
  on("ppGiftCloseBtn", "click", () => setGiftPanelOpen(false));

  pageEl.querySelectorAll("[data-gift-preset]").forEach((chip) => {
    chip.addEventListener("click", () => {
      const msgInp = $("ppGiftMsg");
      if (msgInp) {
        msgInp.value = chip.getAttribute("data-gift-preset") || "";
        msgInp.focus();
      }
    });
  });

  on("ppGiftAddCartBtn", "click", () => {
    const giftTo = $("ppGiftTo")?.value.trim() || "";
    const giftEmail = $("ppGiftEmail")?.value.trim() || "";
    const giftMessage = $("ppGiftMsg")?.value.trim() || "";
    if (!giftTo) {
      $("ppGiftTo")?.focus();
      showToast("اكتب اسم المستلم أو حسابه أولاً 🎁", "error");
      return;
    }
    syncGiftFieldsToCart({ giftTo, giftEmail, giftMessage });
    addToCart(p);
    showToast(`تمت إضافة «${p.title}» كهدية إلى السلة 🎁`, "success");
  });

  on("ppGiftBuyNowBtn", "click", () => {
    const giftTo = $("ppGiftTo")?.value.trim() || "";
    const giftEmail = $("ppGiftEmail")?.value.trim() || "";
    const giftMessage = $("ppGiftMsg")?.value.trim() || "";
    if (!giftTo) {
      $("ppGiftTo")?.focus();
      showToast("اكتب اسم المستلم أو حسابه أولاً 🎁", "error");
      return;
    }
    const url = safeUrl(p.paylink, false);
    if (!url) {
      showToast("رابط الدفع لهذا المنتج غير متاح حالياً، تواصل معنا", "error");
      return;
    }
    if (!requireVerifiedUser()) return;
    syncGiftFieldsToCart({ giftTo, giftEmail, giftMessage });
    prefillOrderData = {
      productId: p.id,
      productName: p.title,
      amount: price,
      giftTo,
      giftEmail,
      giftMessage,
      couponCode: ""
    };
    try {
      updateDoc(doc(db, "products", p.id), { clicks: increment(1) }).catch(() => {});
    } catch {}
    window.open(url, "_blank", "noopener,noreferrer");
    showToast("تم فتح صفحة الدفع للهدية 🎁 — بعد الإتمام افتح «طلباتي» وستجد بيانات الإهداء جاهزة تلقائياً", "info");
  });
  on("ppAddPairBundleBtn", "click", () => {
    const pairedProd = p.pairedProductId ? state.products.find((x) => x.id === p.pairedProductId && !x.hidden) : null;
    if (!pairedProd) return;
    addToCart(p);
    addToCart(pairedProd);
    showToast(`تمت إضافة حزمة التوفير مع خصم ${Number(p.pairedDiscountPct) || 0}% تلقائي`, "success");
  });
  on("ppAddContainingBundleBtn", "click", (e) => {
    const bid = e.currentTarget?.getAttribute("data-bundle-id");
    const b = state.products.find((x) => x.id === bid);
    if (b) addToCart(b);
  });
  on("ppAddReviewBtn", "click", () => openReviewModalForProduct(p.id));
  bindAdminReviewControls(pageEl);
  on("ppClearRecentBtn", "click", () => {
    saveJson(RECENTLY_VIEWED_KEY, [p.id]);
    openProductPage(p, { pushHistory: false, keepGalleryIdx: true });
    showToast("تم مسح سجل المشاهدات السابقة");
  });

  pageEl.querySelectorAll("[data-pp-goto]").forEach((card) => {
    card.addEventListener("click", () => {
      const target = state.products.find((x) => x.id === card.getAttribute("data-pp-goto"));
      if (target) openProductPage(target, { pushHistory: true, keepGalleryIdx: false });
    });
  });

  wireCarouselControls(pageEl, "ppSimilarTrack", "ppSimPrev", "ppSimNext", true);
  wireCarouselControls(pageEl, "ppRecentTrack", "ppRecPrev", "ppRecNext", false);

  if (!keepGalleryIdx) {
    window.scrollTo({ top: 0, behavior: "instant" });
  }
}

export function openProductModal(p) {
  openProductPage(p, { pushHistory: true });
}

/* =====================================================================
   التقييمات الحقيقية
   ===================================================================== */
function renderAdminReviewControlsHtml(r) {
  if (!isAdminUser()) return "";
  return `
    <div class="rev-admin-bar">
      <button type="button" class="btn btn-sm" data-st-rev-reply-toggle="${esc(r.id)}">${r.adminReply ? "تعديل الرد" : "رد كإدارة"}</button>
      <button type="button" class="btn btn-sm btn-danger-soft" data-st-rev-del="${esc(r.id)}">حذف</button>
    </div>
    <div class="rev-inline-reply hidden" data-st-rev-reply-box="${esc(r.id)}">
      <input type="text" class="input" data-st-rev-reply-input="${esc(r.id)}" value="${esc(r.adminReply || "")}" placeholder="اكتب رد المتجر هنا..." style="min-height:36px;font-size:0.82rem;" />
      <div class="rev-inline-reply-actions">
        <button type="button" class="btn btn-sm btn-primary" data-st-rev-reply-save="${esc(r.id)}">حفظ الرد</button>
        ${r.adminReply ? `<button type="button" class="btn btn-sm btn-danger-soft" data-st-rev-reply-clear="${esc(r.id)}">مسح الرد</button>` : ""}
        <button type="button" class="btn btn-sm btn-ghost" data-st-rev-reply-cancel="${esc(r.id)}">إلغاء</button>
      </div>
    </div>
  `;
}

function bindAdminReviewControls(container) {
  if (!container || !isAdminUser()) return;
  container.querySelectorAll("[data-st-rev-reply-toggle]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const id = btn.getAttribute("data-st-rev-reply-toggle");
      const box = container.querySelector(`[data-st-rev-reply-box="${CSS.escape(id)}"]`);
      if (!box) return;
      const willOpen = box.classList.contains("hidden");
      box.classList.toggle("hidden", !willOpen);
      if (willOpen) {
        box.querySelector(`[data-st-rev-reply-input="${CSS.escape(id)}"]`)?.focus();
      }
    });
  });
  container.querySelectorAll("[data-st-rev-reply-cancel]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const id = btn.getAttribute("data-st-rev-reply-cancel");
      container.querySelector(`[data-st-rev-reply-box="${CSS.escape(id)}"]`)?.classList.add("hidden");
    });
  });
  container.querySelectorAll("[data-st-rev-reply-save]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const id = btn.getAttribute("data-st-rev-reply-save");
      const inp = container.querySelector(`[data-st-rev-reply-input="${CSS.escape(id)}"]`);
      const reply = inp?.value.trim() || "";
      if (!reply) return showToast("اكتب نص الرد أولاً", "error");
      btn.disabled = true;
      try {
        await updateDoc(doc(db, "reviews", id), { adminReply: reply, adminReplyAt: Date.now() });
        showToast("تم حفظ رد المتجر بنجاح", "success");
      } catch (err) {
        showToast(`تعذر حفظ الرد — السبب: ${explainSaveError(err)}`, "error");
      } finally {
        btn.disabled = false;
      }
    });
  });
  container.querySelectorAll("[data-st-rev-reply-clear]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const id = btn.getAttribute("data-st-rev-reply-clear");
      btn.disabled = true;
      try {
        await updateDoc(doc(db, "reviews", id), { adminReply: "", adminReplyAt: 0 });
        showToast("تم مسح الرد");
      } catch {
        showToast("تعذر مسح الرد", "error");
      } finally {
        btn.disabled = false;
      }
    });
  });
  container.querySelectorAll("[data-st-rev-del]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const id = btn.getAttribute("data-st-rev-del");
      const ok = await confirmDialog({ title: "حذف التقييم", message: "سيُحذف هذا التقييم نهائياً من المتجر.", okLabel: "حذف" });
      if (!ok) return;
      try {
        await deleteDoc(doc(db, "reviews", id));
        showToast("تم حذف التقييم بنجاح", "success");
      } catch {
        showToast("تعذر حذف التقييم", "error");
      }
    });
  });
}

export function renderReviews() {
  const grid = $("reviewsGrid");
  const summary = $("reviewsSummaryText");
  if (!grid) return;

  if (!state.reviews.length) {
    if (summary) summary.textContent = "كن أول من يشارك تجربته بعد الشراء";
    grid.innerHTML = `<div class="empty-state" style="padding:32px 16px;"><h3>لا توجد تقييمات بعد</h3><p>آراء العملاء تظهر هنا مباشرة بعد نشرها.</p></div>`;
    return;
  }

  const avg = (state.reviews.reduce((s, r) => s + (Number(r.rating) || 0), 0) / state.reviews.length).toFixed(1);
  if (summary) summary.textContent = `متوسط التقييم ${avg} من 5 • بناءً على ${state.reviews.length} تقييم`;

  grid.innerHTML = state.reviews.slice(0, 6).map((r) => {
    const stars = Math.min(5, Math.max(1, Number(r.rating) || 5));
    return `
      <article class="review-card">
        <div class="review-stars" aria-label="${stars} من 5">${"★".repeat(stars)}${"☆".repeat(5 - stars)}</div>
        <p class="review-text">${esc(r.comment)}</p>
        ${r.adminReply ? `
          <div class="review-admin-reply">
            <div class="review-admin-reply-head">✓ رد ${esc(state.settings.storeName || "متجر AMH")}</div>
            <p>${esc(r.adminReply)}</p>
          </div>
        ` : ""}
        <div class="review-meta">
          <strong>${esc(r.productTitle || "منتج رقمي")}</strong>
          <span>${esc(r.userName || (r.userEmail || "عميل").split("@")[0])}</span>
        </div>
        ${renderAdminReviewControlsHtml(r)}
      </article>
    `;
  }).join("");

  bindAdminReviewControls(grid);
}

/* =====================================================================
   المفضلة (Wishlist) المحفوظة محلياً
   ===================================================================== */
export function isInWishlist(productId) {
  return Array.isArray(state.wishlist) && state.wishlist.includes(productId);
}

export function updateWishlistUI() {
  const validIds = (state.wishlist || []).filter((id) => state.products.some((p) => p.id === id && !p.hidden));
  const count = state.productsLoaded ? validIds.length : (state.wishlist || []).length;
  const badge = $("wishlistCount");
  if (badge) {
    badge.textContent = String(count);
    badge.classList.toggle("hidden", count === 0);
  }
  const mobBadge = $("mobDrawerWishlistCount");
  if (mobBadge) {
    mobBadge.textContent = String(count);
    mobBadge.classList.toggle("hidden", count === 0);
  }
}

export function toggleWishlist(productId) {
  if (!productId) return;
  if (!Array.isArray(state.wishlist)) state.wishlist = [];
  const exists = state.wishlist.includes(productId);
  if (exists) {
    state.wishlist = state.wishlist.filter((id) => id !== productId);
    showToast("تمت الإزالة من المفضلة");
  } else {
    state.wishlist.unshift(productId);
    showToast("تم الحفظ في المفضلة ❤️", "success");
  }
  saveJson("amh_wishlist_v1", state.wishlist);
  updateWishlistUI();
  if (state.productsLoaded) renderStore();
  if (!$("wishlistModal")?.classList.contains("hidden")) renderWishlistModal();
}

export function renderWishlistModal() {
  const wrap = $("wishlistList");
  if (!wrap) return;
  const items = (state.wishlist || [])
    .map((id) => state.products.find((p) => p.id === id && !p.hidden))
    .filter(Boolean);

  if (!items.length) {
    wrap.innerHTML = `
      <div class="empty-state" style="padding:32px 16px;">
        <h3>قائمة المفضلة فارغة</h3>
        <p>اضغط على أيقونة القلب على أي منتج لحفظه والرجوع له لاحقاً.</p>
      </div>
    `;
    return;
  }

  wrap.innerHTML = items.map((p) => {
    const thumb = getProductGallery(p)[0] || "";
    return `
      <div class="cart-row">
        ${thumb ? `<img class="cart-row-thumb" src="${esc(thumb)}" alt="" style="cursor:pointer;" data-wish-open="${esc(p.id)}" />` : `<div class="cart-row-thumb" style="display:grid;place-items:center;font-size:0.65rem;color:var(--ink-muted);font-weight:700;cursor:pointer;" data-wish-open="${esc(p.id)}">AMH</div>`}
        <div class="cart-row-info" style="cursor:pointer;" data-wish-open="${esc(p.id)}">
          <strong>${esc(p.title)}</strong>
          <span>${fmtPrice(p.price)}</span>
        </div>
        <div style="display:flex;gap:5px;flex-shrink:0;">
          <button type="button" class="btn btn-primary btn-sm" data-wish-cart="${esc(p.id)}">للسلة</button>
          <button type="button" class="btn btn-icon btn-sm btn-ghost" data-wish-rm="${esc(p.id)}" title="إزالة" style="color:var(--danger);">✕</button>
        </div>
      </div>
    `;
  }).join("");

  wrap.querySelectorAll("[data-wish-open]").forEach((el) => {
    el.addEventListener("click", () => {
      const p = state.products.find((x) => x.id === el.getAttribute("data-wish-open"));
      if (p) { closeModal("wishlistModal"); openProductPage(p, { pushHistory: true }); }
    });
  });
  wrap.querySelectorAll("[data-wish-cart]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const p = state.products.find((x) => x.id === btn.getAttribute("data-wish-cart"));
      if (p) { closeModal("wishlistModal"); addToCart(p); }
    });
  });
  wrap.querySelectorAll("[data-wish-rm]").forEach((btn) => {
    btn.addEventListener("click", () => toggleWishlist(btn.getAttribute("data-wish-rm")));
  });
}

/* =====================================================================
   السلة والمشتريات وكوبونات الخصم
   ===================================================================== */
function getCartTotals() {
  const qty = state.cart.reduce((s, i) => s + (Number(i.qty) || 0), 0);
  const subtotal = state.cart.reduce((s, i) => s + (Number(i.price) || 0) * (Number(i.qty) || 0), 0);

  // خصم حزم التوفير الذكية التلقائي عند وجود منتجين مرتبطين معاً في السلة
  let bundleDiscount = 0;
  const usedPairs = new Set();
  const cartMap = new Map(state.cart.map((i) => [i.id, i]));
  state.cart.forEach((item) => {
    const prod = state.products.find((p) => p.id === item.id);
    if (!prod?.pairedProductId || !(Number(prod.pairedDiscountPct) > 0)) return;
    const partnerItem = cartMap.get(prod.pairedProductId);
    if (!partnerItem) return;
    const pairKey = [item.id, partnerItem.id].sort().join("::");
    if (usedPairs.has(pairKey)) return;
    usedPairs.add(pairKey);
    const pct = Math.min(80, Math.max(0, Number(prod.pairedDiscountPct) || 0));
    const pairCount = Math.min(Number(item.qty) || 1, Number(partnerItem.qty) || 1);
    const pairBase = ((Number(item.price) || 0) + (Number(partnerItem.price) || 0)) * pairCount;
    bundleDiscount += Math.round((pairBase * pct) / 100);
  });

  const afterBundle = Math.max(0, subtotal - bundleDiscount);

  // خصم شريط التوفير التدريجي التلقائي في السلة (Cart Reward Progress Bar)
  const rewardEnabled = state.settings.cartRewardEnabled !== false;
  const rewardThreshold = Math.max(0, Number(state.settings.cartRewardThreshold) || 0);
  const rewardPct = Math.min(80, Math.max(0, Number(state.settings.cartRewardDiscountPct) || 0));
  const rewardUnlocked = rewardEnabled && rewardThreshold > 0 && rewardPct > 0 && subtotal >= rewardThreshold;
  const rewardDiscount = rewardUnlocked ? Math.round((afterBundle * rewardPct) / 100) : 0;

  let couponDiscount = 0;
  let coupon = state.activeCoupon;
  const afterReward = Math.max(0, afterBundle - rewardDiscount);

  if (coupon) {
    const liveList = Array.isArray(state.settings.coupons) ? state.settings.coupons : [];
    const found = liveList.find((c) => c.active !== false && String(c.code || "").toUpperCase() === String(coupon.code || "").toUpperCase());
    if (!found) {
      state.activeCoupon = null;
      coupon = null;
    } else {
      coupon = found;
      state.activeCoupon = found;
      const val = Number(found.value) || 0;
      if (found.type === "fixed") {
        couponDiscount = Math.min(afterReward, Math.max(0, val));
      } else {
        couponDiscount = Math.min(afterReward, Math.round((afterReward * Math.min(100, Math.max(0, val))) / 100));
      }
    }
  }
  const discount = Math.min(subtotal, bundleDiscount + rewardDiscount + couponDiscount);
  const total = Math.max(0, subtotal - discount);
  return {
    qty, subtotal, bundleDiscount, rewardDiscount, couponDiscount, discount, total, coupon,
    rewardEnabled, rewardThreshold, rewardPct, rewardUnlocked
  };
}

function applyCouponCode(rawCode) {
  const code = String(rawCode || "").trim().toUpperCase();
  if (!code) return showToast("اكتب كود الخصم أولاً", "error");
  const list = Array.isArray(state.settings.coupons) ? state.settings.coupons : [];
  const found = list.find((c) => c.active !== false && String(c.code || "").trim().toUpperCase() === code);
  if (!found) {
    return showToast("كود الخصم غير صحيح أو منتهي الصلاحية", "error");
  }
  state.activeCoupon = found;
  if ($("cartCouponInput")) $("cartCouponInput").value = "";
  renderCart();
  const label = found.type === "fixed" ? fmtPrice(found.value) : `${found.value}%`;
  showToast(`تم تطبيق كود الخصم ${found.code} (${label})`, "success");
}
function syncAbandonedCart() {
  if (!state.currentUser) return;
  try {
    const items = state.cart.map((i) => ({ id: i.id, title: i.title, price: i.price, qty: i.qty }));
    const total = items.reduce((s, i) => s + (Number(i.price) || 0) * (Number(i.qty) || 1), 0);
    setDoc(doc(db, "abandoned_carts", state.currentUser.uid), {
      userEmail: state.currentUser.email,
      items,
      total,
      updatedAt: Date.now()
    }, { merge: true }).catch(() => {});
  } catch {}
}

export function saveCart() {
  saveJson("amh_cart", state.cart);
  renderCart();
  syncAbandonedCart();
}

export function addToCart(p) {
  const gallery = getProductGallery(p);
  const existing = state.cart.find((i) => i.id === p.id);
  if (existing) {
    existing.qty += 1;
  } else {
    state.cart.push({
      id: p.id,
      title: p.title,
      price: Number(p.price) || 0,
      paylink: safeUrl(p.paylink, false),
      image: gallery[0] && !gallery[0].startsWith("data:") ? gallery[0] : "",
      qty: 1
    });
  }
  saveCart();
  showToast(`تمت إضافة «${p.title}» إلى السلة`, "success");
  openModal("cartDrawer");
}

function changeCartQty(id, delta) {
  state.cart = state.cart
    .map((i) => (i.id === id ? { ...i, qty: i.qty + delta } : i))
    .filter((i) => i.qty > 0);
  saveCart();
}

export function renderCart() {
  const {
    qty, subtotal, rewardDiscount, discount, total, coupon,
    rewardEnabled, rewardThreshold, rewardPct, rewardUnlocked
  } = getCartTotals();

  const rewardBar = $("cartRewardBar");
  if (rewardBar) {
    if (rewardEnabled && rewardThreshold > 0 && rewardPct > 0) {
      rewardBar.classList.remove("hidden");
      rewardBar.classList.toggle("is-unlocked", rewardUnlocked);
      const pctBar = Math.min(100, Math.round((subtotal / rewardThreshold) * 100));
      const remaining = Math.max(0, rewardThreshold - subtotal);
      rewardBar.innerHTML = rewardUnlocked
        ? `<div class="cart-reward-text"><span>🎉 مبروك! فتحت خصم ${rewardPct}% التلقائي على سلتك (-${fmtPrice(rewardDiscount)})</span><span>100%</span></div>
           <div class="cart-reward-track"><div class="cart-reward-fill" style="width:100%;"></div></div>`
        : `<div class="cart-reward-text"><span>🎁 باقي لك <strong>${fmtPrice(remaining)}</strong> وتفتح خصم ${rewardPct}% تلقائي!</span><span>${pctBar}%</span></div>
           <div class="cart-reward-track"><div class="cart-reward-fill" style="width:${pctBar}%;"></div></div>`;
    } else {
      rewardBar.classList.add("hidden");
      rewardBar.innerHTML = "";
    }
  }

  if ($("cartCount")) $("cartCount").textContent = String(qty);
  if ($("cartTotalQty")) $("cartTotalQty").textContent = String(qty);
  if ($("cartTotalPrice")) $("cartTotalPrice").textContent = fmtPrice(total);

  const discRow = $("cartDiscountRow");
  if (discRow) {
    discRow.classList.toggle("hidden", !(discount > 0));
    if ($("cartDiscountVal")) $("cartDiscountVal").textContent = `-${fmtPrice(discount)}`;
  }
  const appBox = $("cartCouponApplied");
  if (appBox) {
    appBox.classList.toggle("hidden", !coupon);
    if (coupon && $("cartCouponLabel")) {
      const desc = coupon.type === "fixed" ? fmtPrice(coupon.value) : `${coupon.value}%`;
      $("cartCouponLabel").textContent = `✓ كود ${coupon.code} (خصم ${desc})`;
    }
  }

  const list = $("cartItemsList");
  const payLinks = $("cartPayLinks");
  if (payLinks) {
    payLinks.classList.add("hidden");
    payLinks.innerHTML = "";
  }
  if (!list) return;

  if (!state.cart.length) {
    list.innerHTML = `
      <div class="empty-state" style="padding:36px 16px;border:none;background:transparent;">
        <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" style="margin:0 auto;opacity:0.45;"><circle cx="9" cy="21" r="1"/><circle cx="20" cy="21" r="1"/><path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6"/></svg>
        <h3>السلة فارغة</h3>
        <p>أضف المنتجات التي ترغب بها للمتابعة.</p>
      </div>
    `;
    return;
  }

  list.innerHTML = state.cart.map((item) => {
    const prod = state.products.find((p) => p.id === item.id);
    const thumb = getProductGallery(prod || item)[0] || "";
    return `
      <div class="cart-row">
        ${thumb ? `<img class="cart-row-thumb" src="${esc(thumb)}" alt="" />` : `<div class="cart-row-thumb" style="display:grid;place-items:center;font-size:0.65rem;color:var(--ink-muted);font-weight:700;">AMH</div>`}
        <div class="cart-row-info">
          <strong>${esc(item.title)}</strong>
          <span>${fmtPrice(item.price)}</span>
        </div>
        <div class="qty-stepper">
          <button type="button" data-qty-minus="${esc(item.id)}" aria-label="إنقاص">−</button>
          <span>${Number(item.qty) || 1}</span>
          <button type="button" data-qty-plus="${esc(item.id)}" aria-label="زيادة">+</button>
        </div>
      </div>
    `;
  }).join("");

  list.querySelectorAll("[data-qty-minus]").forEach((b) => {
    b.addEventListener("click", () => changeCartQty(b.getAttribute("data-qty-minus"), -1));
  });
  list.querySelectorAll("[data-qty-plus]").forEach((b) => {
    b.addEventListener("click", () => changeCartQty(b.getAttribute("data-qty-plus"), 1));
  });

  // محرك التوصيات الذكي للسلة (Cart Cross-Sell)
  const inCartIds = new Set(state.cart.map((i) => i.id));
  const cartCats = new Set(
    state.cart
      .map((i) => state.products.find((p) => p.id === i.id)?.category)
      .filter(Boolean)
  );
  const candidates = state.products
    .filter((p) => !p.hidden && !inCartIds.has(p.id))
    .sort((a, b) => {
      const aMatch = (a.isBundle ? 2 : 0) + (cartCats.has(a.category) ? 1 : 0);
      const bMatch = (b.isBundle ? 2 : 0) + (cartCats.has(b.category) ? 1 : 0);
      return bMatch - aMatch;
    })
    .slice(0, 2);

  if (candidates.length) {
    const csWrap = document.createElement("div");
    csWrap.className = "cart-cross-sell";
    csWrap.innerHTML = `
      <div class="cart-cross-sell-head">✨ عملاء آخرون أضافوا أيضاً:</div>
      <div class="cart-cross-sell-list">
        ${candidates.map((p) => {
          const thumb = getProductGallery(p)[0] || "";
          return `
            <div class="cross-sell-row">
              ${thumb ? `<img src="${esc(thumb)}" alt="" />` : `<div class="cross-sell-ph">AMH</div>`}
              <div class="cross-sell-info">
                <strong>${esc(p.title)}</strong>
                <span>${fmtPrice(p.price)}</span>
              </div>
              <button type="button" class="btn btn-sm btn-primary" data-cs-add="${esc(p.id)}">+ أضف</button>
            </div>
          `;
        }).join("")}
      </div>
    `;
    csWrap.querySelectorAll("[data-cs-add]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const p = state.products.find((x) => x.id === btn.getAttribute("data-cs-add"));
        if (p) addToCart(p);
      });
    });
    list.appendChild(csWrap);
  }
}

function handleCheckoutCart() {
  if (!state.cart.length) {
    showToast("السلة فارغة حالياً", "error");
    return;
  }
  if (!requireVerifiedUser()) {
    closeModal("cartDrawer");
    return;
  }

  const giftOn = Boolean($("giftModeToggle")?.checked);
  const giftTo = giftOn ? ($("giftRecipientInput")?.value.trim() || "") : "";
  const giftEmail = giftOn ? ($("giftRecipientEmailInput")?.value.trim() || "") : "";
  const giftMessage = giftOn ? ($("giftMessageInput")?.value.trim() || "") : "";
  const { subtotal, discount, total, coupon } = getCartTotals();

  const box = $("cartPayLinks");
  if (!box) return;
  box.classList.remove("hidden");

  const payButtons = state.cart.map((i) => {
    const prod = state.products.find((p) => p.id === i.id);
    const link = safeUrl(prod?.paylink || i.paylink, false);
    if (!link) return `<span class="badge badge-warning">رابط دفع غير متوفر لـ: ${esc(i.title)}</span>`;
    return `<a href="${esc(link)}" target="_blank" rel="noopener noreferrer" class="btn btn-success" style="width:100%;">دفع ${esc(i.title)} — ${fmtPrice(i.price * i.qty)}</a>`;
  }).join("");

  const tgText = `طلب من ${state.settings.storeName} (${state.currentUser.email})${giftTo ? ` • هدية إلى: ${giftTo}` : ""}:\n` +
    state.cart.map((i) => `- ${i.title} × ${i.qty} = ${fmtPrice(i.price * i.qty)}`).join("\n") +
    (coupon && discount > 0 ? `\nالمجموع الفرعي: ${fmtPrice(subtotal)}\nكود الخصم: ${coupon.code} (-${fmtPrice(discount)})` : "") +
    `\nالإجمالي النهائي: ${fmtPrice(total)}`;

  box.innerHTML = `
    <div style="font-size:0.78rem;color:var(--ink-muted);line-height:1.5;">أتمم الدفع عبر الرابط الموثّق التالي، ثم اضغط «تأكيد الدفع وإرسال الإيصال»:</div>
    <div class="trust-pay-badge is-block"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg><span>اتصال مشفّر SSL • بوابة Paylink المعتمدة</span></div>
    ${payButtons}
    <button type="button" id="goSubmitReceiptBtn" class="btn" style="width:100%;">تأكيد الدفع وإرسال الإيصال</button>
    <a href="${esc(tgLink(tgText))}" target="_blank" rel="noopener noreferrer" class="btn btn-ghost btn-sm" style="width:100%;">أو إرسال ملخص الطلب عبر تيليجرام</a>
  `;

  on("goSubmitReceiptBtn", "click", () => {
    prefillOrderData = {
      productName: state.cart.map((i) => (i.qty > 1 ? `${i.title} (×${i.qty})` : i.title)).join("، "),
      amount: total,
      giftTo,
      giftEmail,
      giftMessage,
      couponCode: coupon ? `${coupon.code} (-${fmtPrice(discount)})` : ""
    };
    closeModal("cartDrawer");
    openOrdersModal("submit");
  });
}

/* =====================================================================
   المكتبة الرقمية وطلبات العميل والإيصالات
   ===================================================================== */
const FAST_CHECKOUT_KEY = "amh_fast_checkout_v1";

function loadFastCheckoutData() {
  try {
    const raw = localStorage.getItem(FAST_CHECKOUT_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch { return null; }
}

function saveFastCheckoutData(data) {
  try {
    localStorage.setItem(FAST_CHECKOUT_KEY, JSON.stringify({
      name: data.name || "",
      phone: data.phone || "",
      email: data.email || "",
      updatedAt: Date.now()
    }));
  } catch {}
}

function applyFastCheckoutPrefill() {
  const saved = loadFastCheckoutData();
  const nameEl = $("ordCustomerName");
  const phoneEl = $("ordCustomerPhone");
  const banner = $("fastCheckoutBanner");
  let usedCache = false;

  if (nameEl) {
    const val = saved?.name || getCustomerDisplayName() || "";
    if (!nameEl.value.trim() && val) {
      nameEl.value = val;
      if (saved?.name) usedCache = true;
    }
  }
  if (phoneEl) {
    const val = saved?.phone || state.userProfile?.whatsapp || "";
    if (!phoneEl.value.trim() && val) {
      phoneEl.value = val;
      if (saved?.phone) usedCache = true;
    }
  }
  if (banner) banner.classList.toggle("hidden", !usedCache);
}

function switchOrdersTab(tab) {
  const isSubmit = tab === "submit";
  $("ordTabList")?.classList.toggle("active", !isSubmit);
  $("ordTabSubmit")?.classList.toggle("active", isSubmit);
  $("ordersListPane")?.classList.toggle("hidden", isSubmit);
  $("ordersSubmitPane")?.classList.toggle("hidden", !isSubmit);

  if (isSubmit) {
    populateOrderProductSelect();
    applyFastCheckoutPrefill();
  }
}

function populateOrderProductSelect() {
  const sel = $("ordProductSelect");
  if (!sel) return;
  const opts = state.products.map((p) => `<option value="${esc(p.id)}">${esc(p.title)} (${fmtPrice(p.price)})</option>`).join("");
  sel.innerHTML = `${opts}<option value="__custom__">أكثر من منتج / طلب مخصص</option>`;

  if (prefillOrderData) {
    const hasSingleProd = Boolean(
      prefillOrderData.productId && state.products.some((p) => p.id === prefillOrderData.productId)
    );
    if (hasSingleProd) {
      sel.value = prefillOrderData.productId;
      $("ordCustomProdWrap")?.classList.add("hidden");
    } else {
      sel.value = "__custom__";
      $("ordCustomProdWrap")?.classList.remove("hidden");
      if ($("ordCustomProduct")) $("ordCustomProduct").value = prefillOrderData.productName;
    }
    if ($("ordGiftTo") && prefillOrderData.giftTo) $("ordGiftTo").value = prefillOrderData.giftTo;
    if ($("ordGiftEmail") && prefillOrderData.giftEmail) $("ordGiftEmail").value = prefillOrderData.giftEmail;
    if ($("ordGiftMsg") && prefillOrderData.giftMessage) $("ordGiftMsg").value = prefillOrderData.giftMessage;
    if ($("ordNote") && prefillOrderData.couponCode && !$("ordNote").value.trim()) {
      $("ordNote").value = `كود الخصم: ${prefillOrderData.couponCode}`;
    }
  } else {
    $("ordCustomProdWrap")?.classList.toggle("hidden", sel.value !== "__custom__");
  }
}

export function openOrdersModal(tab = "list") {
  if (!state.currentUser) {
    openModal("authModal");
    showToast("سجّل دخولك أولاً لعرض طلباتك");
    return;
  }
  renderMyOrders();
  switchOrdersTab(tab);
  openModal("ordersModal");
}

function statusBadgeHtml(status) {
  if (status === "مكتمل") return `<span class="badge badge-success"><span class="status-dot"></span>مكتمل</span>`;
  if (status === "ملغي") return `<span class="badge badge-danger"><span class="status-dot"></span>ملغي</span>`;
  return `<span class="badge badge-warning"><span class="status-dot"></span>قيد المراجعة</span>`;
}

export function openReceiptModal(order) {
  const area = $("receiptPrintArea");
  if (!area) return;
  area.innerHTML = `
    <div class="receipt-sheet-head">
      <div>
        <strong style="font-size:1.05rem;">${esc(state.settings.storeName)}</strong>
        <div style="font-size:0.76rem;color:var(--ink-muted);">إيصال طلب إلكتروني</div>
      </div>
      ${statusBadgeHtml(order.status)}
    </div>
    <div class="receipt-row"><span>المنتج</span><strong>${esc(order.productName)}</strong></div>
    <div class="receipt-row"><span>رقم الإيصال</span><strong style="direction:ltr;">${esc(order.receipt || "—")}</strong></div>
    <div class="receipt-row"><span>البريد الإلكتروني</span><strong style="direction:ltr;font-size:0.8rem;">${esc(order.userEmail || "—")}</strong></div>
    ${order.amount ? `<div class="receipt-row"><span>المبلغ</span><strong>${fmtPrice(order.amount)}</strong></div>` : ""}
    ${order.giftTo ? `<div class="receipt-row"><span>هدية إلى</span><strong>${esc(order.giftTo)}</strong></div>` : ""}
    <div class="receipt-row"><span>التاريخ</span><span>${formatDate(order.createdAt)}</span></div>
    ${order.status === "مكتمل" && order.deliveryLink && order.deliveryLink.startsWith("KEY:")
      ? `<div class="receipt-row"><span>كود التفعيل</span><strong style="direction:ltr;">${esc(order.deliveryLink.slice(4))}</strong></div>`
      : ""}
  `;
  openModal("receiptModal");
}

function encodeGiftPayload(obj) {
  try {
    const json = JSON.stringify(obj);
    const bytes = new TextEncoder().encode(json);
    let bin = "";
    bytes.forEach((b) => { bin += String.fromCharCode(b); });
    return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  } catch {
    return "";
  }
}

function decodeGiftPayload(str) {
  try {
    let b64 = String(str || "").replace(/-/g, "+").replace(/_/g, "/");
    while (b64.length % 4) b64 += "=";
    const bin = atob(b64);
    const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return null;
  }
}

function buildGiftShareUrl(order) {
  const payload = {
    to: order.giftTo || "صديقي العزيز",
    from: order.customerName || (order.userEmail || "").split("@")[0] || "صديقك",
    prod: order.productName || "هدية رقمية",
    msg: order.giftMessage || "",
    st: order.status || "قيد المراجعة",
    del: order.status === "مكتمل" ? (order.deliveryLink || "") : ""
  };
  const token = encodeGiftPayload(payload);
  return `${window.location.origin}${window.location.pathname}?gift=${encodeURIComponent(token)}`;
}

function drawRoundedRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export function openGiftCardModal(order) {
  if (!order) return;
  const giftUrl = buildGiftShareUrl(order);
  const recipient = order.giftTo || "صديقي العزيز";
  const sender = order.customerName || (order.userEmail || "").split("@")[0] || "صديقك";
  const storeName = state.settings.storeName || DEFAULT_SETTINGS.storeName;

  const waMsg = `🎁 أهديتك «${order.productName || "منتج رقمي"}» من ${storeName}!\n${order.giftMessage ? `«${order.giftMessage}»\n` : ""}افتح هديتك من هنا:\n${giftUrl}`;
  const waBtn = $("shareGiftWaBtn");
  if (waBtn) waBtn.href = `https://wa.me/?text=${encodeURIComponent(waMsg)}`;

  const copyBtn = $("copyGiftLinkBtn");
  if (copyBtn) copyBtn.onclick = () => copyText(giftUrl, "تم نسخ رابط الهدية");

  const dlBtn = $("downloadGiftCardBtn");
  if (dlBtn) {
    dlBtn.onclick = () => {
      const c = $("giftCardCanvas");
      if (!c) return;
      try {
        const a = document.createElement("a");
        a.href = c.toDataURL("image/png");
        a.download = `AMH-Gift-${String(recipient).replace(/\s+/g, "-")}.png`;
        a.click();
        showToast("تم تحميل بطاقة الهدية بنجاح", "success");
      } catch {
        showToast("تم تجهيز الرابط — يمكنك نسخه أو مشاركته مباشرة عبر واتساب", "info");
      }
    };
  }

  openModal("giftCardModal");

  const canvas = $("giftCardCanvas");
  if (!canvas) return;
  const ctx = canvas.getContext("2d");

  const drawBaseCard = (qrImg = null) => {
    const grad = ctx.createLinearGradient(0, 0, 1080, 1350);
    grad.addColorStop(0, "#ffd166");
    grad.addColorStop(1, "#ff6b4a");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 1080, 1350);

    // البطاقة البيضاء الداخلية
    ctx.fillStyle = "#fffdf9";
    drawRoundedRect(ctx, 64, 72, 952, 1206, 44);
    ctx.fill();
    ctx.strokeStyle = "#2d1e5f";
    ctx.lineWidth = 6;
    ctx.stroke();

    // ترويسة علوية
    ctx.fillStyle = "#2d1e5f";
    drawRoundedRect(ctx, 64, 72, 952, 230, 44);
    ctx.fill();
    ctx.fillRect(64, 240, 952, 62);

    ctx.textAlign = "center";
    ctx.fillStyle = "#ffd166";
    ctx.font = "700 34px 'IBM Plex Sans Arabic', sans-serif";
    ctx.fillText(storeName, 540, 152);

    ctx.fillStyle = "#ffffff";
    ctx.font = "800 54px 'IBM Plex Sans Arabic', sans-serif";
    ctx.fillText("🎁 بطاقة إهداء رقمية", 540, 240);

    // بيانات الهدية
    ctx.fillStyle = "#64748b";
    ctx.font = "600 30px 'IBM Plex Sans Arabic', sans-serif";
    ctx.fillText(`إهداء خاص إلى: ${String(recipient).slice(0, 28)}`, 540, 380);

    ctx.fillStyle = "#0f172a";
    ctx.font = "800 46px 'IBM Plex Sans Arabic', sans-serif";
    ctx.fillText(String(order.productName || "منتج رقمي").slice(0, 30), 540, 462);

    if (order.giftMessage) {
      ctx.fillStyle = "#fff7ed";
      drawRoundedRect(ctx, 130, 505, 820, 118, 22);
      ctx.fill();
      ctx.strokeStyle = "#fdba74";
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fillStyle = "#334155";
      ctx.font = "500 28px 'IBM Plex Sans Arabic', sans-serif";
      ctx.fillText(`«${String(order.giftMessage).slice(0, 52)}»`, 540, 575);
    }

    // صندوق رمز QR
    const qrY = order.giftMessage ? 665 : 570;
    ctx.fillStyle = "#ffffff";
    drawRoundedRect(ctx, 350, qrY, 380, 380, 28);
    ctx.fill();
    ctx.strokeStyle = "#e2e8f0";
    ctx.lineWidth = 4;
    ctx.stroke();

    if (qrImg) {
      ctx.drawImage(qrImg, 375, qrY + 25, 330, 330);
    } else {
      ctx.fillStyle = "#2d1e5f";
      ctx.font = "700 28px 'IBM Plex Sans Arabic', sans-serif";
      ctx.fillText("امسح الرمز أو افتح الرابط", 540, qrY + 195);
    }

    ctx.fillStyle = "#2d1e5f";
    ctx.font = "700 30px 'IBM Plex Sans Arabic', sans-serif";
    ctx.fillText("امسح رمز QR لاستلام هديتك فوراً", 540, qrY + 440);

    ctx.fillStyle = "#64748b";
    ctx.font = "500 26px 'IBM Plex Sans Arabic', sans-serif";
    ctx.fillText(`من: ${String(sender).slice(0, 30)}`, 540, 1225);
  };

  drawBaseCard(null);
  const qrImg = new Image();
  qrImg.crossOrigin = "anonymous";
  qrImg.onload = () => drawBaseCard(qrImg);
  qrImg.src = `https://api.qrserver.com/v1/create-qr-code/?size=340x340&margin=8&color=2d1e5f&data=${encodeURIComponent(giftUrl)}`;
}

function checkIncomingGiftLink() {
  const token = new URLSearchParams(window.location.search).get("gift");
  if (!token) return;
  const data = decodeGiftPayload(token);
  if (!data || !data.prod) return;

  const body = $("giftRevealBody");
  if (!body) return;
  const rawDel = String(data.del || "").trim();
  const isKey = rawDel.startsWith("KEY:");
  const keyVal = isKey ? rawDel.slice(4).trim() : "";
  const delUrl = !isKey ? safeUrl(rawDel, false) : "";

  body.innerHTML = `
    <div class="gift-reveal-hero">
      <div style="font-size:2.2rem;">🎁</div>
      <h4>أهلاً ${esc(data.to || "بك")}!</h4>
      <p>أرسل لك ${esc(data.from || "صديقك")} هدية مميّزة من ${esc(state.settings.storeName || "متجر AMH")}</p>
    </div>
    <div style="margin-bottom:12px;">
      <div style="font-size:0.78rem;color:var(--ink-muted);">المنتج المُهدى</div>
      <strong style="font-size:1.05rem;color:var(--ink);">${esc(data.prod)}</strong>
    </div>
    ${data.msg ? `<div class="gift-reveal-msg">«${esc(data.msg)}»</div>` : ""}
    ${isKey && keyVal ? `
      <div class="license-box" style="margin-bottom:14px;">
        <span>${esc(keyVal)}</span>
        <button type="button" id="giftRevealCopyKeyBtn" class="btn btn-sm">نسخ الكود</button>
      </div>
    ` : delUrl ? `
      <a href="${esc(delUrl)}" target="_blank" rel="noopener noreferrer" class="btn btn-success btn-lg" style="width:100%;margin-bottom:10px;">افتح واستلم هديتك الآن</a>
    ` : `
      <div style="padding:12px;border-radius:10px;background:var(--warning-soft);color:var(--warning);font-size:0.84rem;font-weight:600;margin-bottom:12px;">
        هذه الهدية قيد التجهيز والاعتماد حالياً — فور اعتمادها ستتمكن من استلامها مباشرة.
      </div>
    `}
    <button type="button" class="btn" style="width:100%;" data-close="giftRevealModal">تصفح متجر AMH</button>
  `;

  on("giftRevealCopyKeyBtn", "click", () => copyText(keyVal, "تم نسخ كود التفعيل"));
  openModal("giftRevealModal");
}

export function renderMyOrders() {
  const el = $("myOrdersList");
  if (!el || !state.currentUser) return;
  const email = state.currentUser.email.toLowerCase();
  const mine = state.orders.filter((o) => (o.userEmail || "").toLowerCase() === email);

  if (!mine.length) {
    el.innerHTML = `
      <div class="empty-state" style="padding:36px 16px;">
        <h3>لا توجد طلبات مسجلة بعد</h3>
        <p>إذا أتممت دفعة، اختر تبويب «تأكيد دفعة / إرسال إيصال» لتسليم منتجك.</p>
      </div>
    `;
    return;
  }

  el.innerHTML = mine.map((o) => {
    const rawDel = String(o.deliveryLink || "").trim();
    const isKey = rawDel.startsWith("KEY:");
    const keyVal = isKey ? rawDel.slice(4).trim() : "";
    const delUrl = !isKey ? safeUrl(rawDel, false) : "";
    const recImg = safeUrl(o.receiptImage, true);

    return `
      <div class="order-card">
        <div class="order-card-top">
          <div style="display:flex;gap:10px;align-items:center;">
            ${recImg ? `<img src="${esc(recImg)}" class="receipt-thumb" data-zoom-src="${esc(recImg)}" alt="إيصال" />` : ""}
            <div>
              <div class="order-card-title">${esc(o.productName)}</div>
              <div class="order-card-meta">
                <span>إيصال: ${esc(o.receipt || "—")}</span>
                <span>•</span>
                <span>${formatDate(o.createdAt)}</span>
                ${o.giftTo ? `<span>• هدية إلى: ${esc(o.giftTo)}</span>` : ""}
              </div>
            </div>
          </div>
          ${statusBadgeHtml(o.status)}
        </div>

        ${o.status === "ملغي" ? `
          <div class="order-tracker is-cancelled">
            <span>✕ تم إلغاء هذا الطلب — تواصل معنا عبر تيليجرام إذا كان لديك أي استفسار</span>
          </div>
        ` : `
          <div class="order-tracker" aria-label="مراحل الطلب">
            <div class="ot-step is-done">
              <span class="ot-dot">✓</span>
              <small>استلام الإيصال</small>
            </div>
            <div class="ot-line ${o.status === "مكتمل" ? "is-done" : "is-active"}"></div>
            <div class="ot-step ${o.status === "مكتمل" ? "is-done" : "is-active"}">
              <span class="ot-dot">${o.status === "مكتمل" ? "✓" : "2"}</span>
              <small>جاري التجهيز</small>
            </div>
            <div class="ot-line ${o.status === "مكتمل" ? "is-done" : ""}"></div>
            <div class="ot-step ${o.status === "مكتمل" ? "is-done" : ""}">
              <span class="ot-dot">${o.status === "مكتمل" ? "✓" : "3"}</span>
              <small>تم التسليم</small>
            </div>
          </div>
        `}

        ${o.status === "مكتمل" && isKey && keyVal ? `
          <div class="license-box">
            <span>${esc(keyVal)}</span>
            <button type="button" class="btn btn-sm" data-copy-key="${esc(keyVal)}">نسخ الكود</button>
          </div>
        ` : ""}

        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          ${o.status === "مكتمل" && delUrl ? `<a href="${esc(delUrl)}" target="_blank" rel="noopener noreferrer" class="btn btn-success btn-sm">تحميل / فتح المنتج</a>` : ""}
          ${(o.giftTo || o.giftEmail || o.giftMessage) ? `<button type="button" class="btn btn-sm btn-primary" data-gift-card="${esc(o.id)}">🎁 بطاقة الهدية + QR</button>` : ""}
          <button type="button" class="btn btn-sm" data-view-receipt="${esc(o.id)}">عرض الإيصال</button>
        </div>
      </div>
    `;
  }).join("");

  el.querySelectorAll("[data-zoom-src]").forEach((img) => {
    img.addEventListener("click", () => openLightbox(img.getAttribute("data-zoom-src")));
  });
  el.querySelectorAll("[data-copy-key]").forEach((btn) => {
    btn.addEventListener("click", () => copyText(btn.getAttribute("data-copy-key"), "تم نسخ كود التفعيل"));
  });
  el.querySelectorAll("[data-view-receipt]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const ord = mine.find((x) => x.id === btn.getAttribute("data-view-receipt"));
      if (ord) openReceiptModal(ord);
    });
  });
  el.querySelectorAll("[data-gift-card]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const ord = mine.find((x) => x.id === btn.getAttribute("data-gift-card"));
      if (ord) openGiftCardModal(ord);
    });
  });
}

/* =====================================================================
   المصادقة (تسجيل الدخول / حساب جديد)
   ===================================================================== */
export function requireVerifiedUser() {
  if (!state.currentUser) {
    openAuthModal("login");
    showToast("سجّل دخولك أولاً للمتابعة", "info");
    return false;
  }
  if (!isUserVerified()) {
    openVerifyStep();
    return false;
  }
  return true;
}

function openAuthModal(mode = "login") {
  pendingGoogleLinkCred = null;
  pendingGoogleLinkEmail = "";
  $("authLinkInfo")?.classList.add("hidden");
  $("authStep1")?.classList.remove("hidden");
  $("authStep2")?.classList.add("hidden");
  setAuthMode(mode);
  openModal("authModal");
}

function setAuthMode(mode) {
  state.authMode = mode;
  const isReg = mode === "register";
  $("tabLogin")?.classList.toggle("active", !isReg);
  $("tabRegister")?.classList.toggle("active", isReg);
  $("registerExtraFields")?.classList.toggle("hidden", !isReg);
  $("pwMeterWrap")?.classList.toggle("hidden", !isReg);
  $("forgotPassRow")?.classList.toggle("hidden", isReg);
  if ($("authSubmitBtn")) $("authSubmitBtn").textContent = isReg ? "إنشاء الحساب والمتابعة" : "دخول";
  if ($("authPassword")) $("authPassword").autocomplete = isReg ? "new-password" : "current-password";
  $("authError")?.classList.add("hidden");
}

function updatePasswordStrength(pw) {
  const fill = $("pwMeterFill");
  const text = $("pwMeterText");
  if (!fill || !text) return;
  if (!pw) { fill.style.width = "0%"; text.textContent = "استخدم 6 أحرف على الأقل"; return; }
  let score = 0;
  if (pw.length >= 6) score += 1;
  if (pw.length >= 9) score += 1;
  if (/[A-Z]/.test(pw) || /[0-9]/.test(pw)) score += 1;
  if (/[^a-zA-Z0-9]/.test(pw)) score += 1;
  if (score <= 1) { fill.style.width = "28%"; fill.style.background = "var(--danger)"; text.textContent = "ضعيفة — أضف أرقاماً أو أحرفاً إضافية"; }
  else if (score === 2) { fill.style.width = "60%"; fill.style.background = "var(--warning)"; text.textContent = "متوسطة — جيدة للاستخدام"; }
  else { fill.style.width = "100%"; fill.style.background = "var(--success)"; text.textContent = "قوية وممتازة"; }
}

function startResendCooldown(seconds = 60) {
  resendCooldown = seconds;
  const btn = $("verifyStepResendBtn");
  if (resendTimer) clearInterval(resendTimer);
  const tick = () => {
    if (!btn) return;
    if (resendCooldown <= 0) {
      btn.disabled = false;
      btn.textContent = "إعادة الإرسال";
      clearInterval(resendTimer);
      resendTimer = null;
    } else {
      btn.disabled = true;
      btn.textContent = `إعادة الإرسال (${resendCooldown}ث)`;
      resendCooldown -= 1;
    }
  };
  tick();
  resendTimer = setInterval(tick, 1000);
}

async function startEmailVerificationFlow(user, fullName = "") {
  if (!user) return;
  const code = String(Math.floor(100000 + Math.random() * 900000));
  const res = await sendBrandedEmail({ type: "otp", to: user.email, name: fullName || getCustomerDisplayName(), code });
  if (res.ok) {
    try {
      await setDoc(doc(db, "users", user.uid), { otpCode: code, otpExpiresAt: Date.now() + 15 * 60 * 1000, updatedAt: Date.now() }, { merge: true });
    } catch {}
    state.verifyMode = "otp";
    openVerifyStep("otp");
    startResendCooldown(60);
    return;
  }
  state.verifyMode = "link";
  try { await sendEmailVerification(user); } catch {}
  openVerifyStep("link");
  startResendCooldown(60);
}

function openVerifyStep(forcedMode = null) {
  const mode = forcedMode || state.verifyMode || "link";
  state.verifyMode = mode;
  $("authStep1")?.classList.add("hidden");
  $("authStep2")?.classList.remove("hidden");
  const email = state.currentUser?.email || "";
  if (mode === "otp") {
    if ($("verifyStepTitle")) $("verifyStepTitle").textContent = "أدخل رمز التوثيق";
    if ($("verifyStepDesc")) $("verifyStepDesc").innerHTML = `أرسلنا رمز تحقق من 6 أرقام إلى <strong style="direction:ltr;display:inline-block;">${esc(email)}</strong>`;
    $("otpModeWrap")?.classList.remove("hidden");
    $("linkModeWrap")?.classList.add("hidden");
    $("otpInputsWrap")?.querySelectorAll(".otp-digit").forEach((inp) => { inp.value = ""; });
    $("otpError")?.classList.add("hidden");
    openModal("authModal");
    setTimeout(() => $("otpInputsWrap")?.querySelector(".otp-digit")?.focus(), 80);
  } else {
    if ($("verifyStepTitle")) $("verifyStepTitle").textContent = "وثّق بريدك الإلكتروني";
    if ($("verifyStepDesc")) $("verifyStepDesc").innerHTML = `أرسلنا رسالة تفعيل إلى <strong style="direction:ltr;display:inline-block;">${esc(email)}</strong>. افتح الرسالة واضغط على رابط التفعيل.`;
    $("otpModeWrap")?.classList.add("hidden");
    $("linkModeWrap")?.classList.remove("hidden");
    openModal("authModal");
  }
}

async function handleVerifyOtpSubmit() {
  if (!state.currentUser) return;
  const digits = Array.from($("otpInputsWrap")?.querySelectorAll(".otp-digit") || []).map((i) => i.value.trim()).join("");
  const errEl = $("otpError");
  errEl?.classList.add("hidden");
  if (digits.length < 6) {
    if (errEl) { errEl.textContent = "أدخل الرمز المكوّن من 6 أرقام بالكامل."; errEl.classList.remove("hidden"); }
    return;
  }
  const btn = $("verifyOtpBtn");
  btn.disabled = true;
  btn.textContent = "جاري التحقق...";
  try {
    const snap = await getDoc(doc(db, "users", state.currentUser.uid));
    const data = snap.exists() ? snap.data() : {};
    if (!data.otpCode || String(data.otpCode) !== digits) {
      if (errEl) { errEl.textContent = "رمز التحقق غير صحيح."; errEl.classList.remove("hidden"); }
      return;
    }
    if (data.otpExpiresAt && Date.now() > Number(data.otpExpiresAt)) {
      if (errEl) { errEl.textContent = "انتهت صلاحية الرمز، اضغط إعادة الإرسال."; errEl.classList.remove("hidden"); }
      return;
    }
    await setDoc(doc(db, "users", state.currentUser.uid), { otpVerified: true, otpCode: "", otpExpiresAt: 0, verifiedAt: Date.now() }, { merge: true });
    state.userProfile = { ...(state.userProfile || {}), otpVerified: true };
    updateAuthHeaderUI();
    closeModal("authModal");
    showToast("تم توثيق حسابك بنجاح! أهلاً بك", "success");
  } catch {
    if (errEl) { errEl.textContent = "حدث خطأ أثناء التحقق."; errEl.classList.remove("hidden"); }
  } finally {
    btn.disabled = false;
    btn.textContent = "تأكيد الرمز وتفعيل الحساب";
  }
}

function isGoogleLinked(user = state.currentUser) {
  if (!user || !Array.isArray(user.providerData)) return false;
  return user.providerData.some((p) => p && p.providerId === "google.com");
}

async function handleGoogleSignIn() {
  const btn = $("googleSignInBtn");
  const errBox = $("authError");
  const infoBox = $("authLinkInfo");
  errBox?.classList.add("hidden");
  infoBox?.classList.add("hidden");
  if (btn) btn.disabled = true;
  try {
    const cred = await signInWithPopup(auth, googleProvider);
    const user = cred.user;
    const parts = String(user.displayName || "").trim().split(/\s+/);
    const firstName = parts[0] || (user.email || "").split("@")[0];
    const lastName = parts.slice(1).join(" ") || "";
    const userRef = doc(db, "users", user.uid);
    const existing = await getDoc(userRef).catch(() => null);
    const baseData = {
      uid: user.uid,
      email: user.email,
      otpVerified: true,
      googleLinked: true,
      lastLoginAt: Date.now()
    };
    if (!existing || !existing.exists()) {
      baseData.firstName = firstName;
      baseData.lastName = lastName;
      baseData.whatsapp = "";
      baseData.provider = "google";
      baseData.createdAt = Date.now();
    }
    await setDoc(userRef, baseData, { merge: true });
    pendingGoogleLinkCred = null;
    pendingGoogleLinkEmail = "";
    closeModal("authModal");
    showToast(`أهلاً بك يا ${existing?.exists() && existing.data()?.firstName ? existing.data().firstName : firstName}!`, "success");
  } catch (err) {
    const code = err?.code || "";
    if (code === "auth/popup-closed-by-user") return;

    // إذا كان البريد مسجلاً مسبقاً بكلمة مرور: نطلب كلمة المرور مرة واحدة ونربط Google تلقائياً بنفس الحساب
    if (code === "auth/account-exists-with-different-credential") {
      const pendingCred = GoogleAuthProvider.credentialFromError(err);
      const email = err?.customData?.email || "";
      if (pendingCred && email) {
        pendingGoogleLinkCred = pendingCred;
        pendingGoogleLinkEmail = email.toLowerCase();
        setAuthMode("login");
        if ($("authEmail")) $("authEmail").value = email;
        if (infoBox) {
          infoBox.textContent = `البريد (${email}) مسجّل مسبقاً بكلمة مرور. أدخل كلمة المرور مرة واحدة الآن وسيتم ربطه بحساب Google تلقائياً!`;
          infoBox.classList.remove("hidden");
        }
        $("authPassword")?.focus();
        return;
      }
    }

    if (errBox) {
      errBox.textContent = code === "auth/operation-not-allowed"
        ? "تسجيل الدخول بحساب Google غير مفعّل في Firebase Authentication بعد."
        : mapAuthError(err);
      errBox.classList.remove("hidden");
    }
  } finally {
    if (btn) btn.disabled = false;
  }
}

async function handleLinkGoogleAccount() {
  const user = state.currentUser;
  if (!user) return;
  if (isGoogleLinked(user)) {
    return showToast("حسابك مربوط بالفعل بحساب Google", "info");
  }
  const btn = $("accLinkGoogleBtn");
  const expectedEmail = String(user.email || "").trim().toLowerCase();
  if (btn) { btn.disabled = true; }
  try {
    const hintProvider = new GoogleAuthProvider();
    hintProvider.setCustomParameters({
      prompt: "select_account",
      login_hint: expectedEmail
    });
    const res = await linkWithPopup(user, hintProvider);
    const linkedGoogle = (res.user.providerData || []).find((p) => p && p.providerId === "google.com");
    const googleEmail = String(linkedGoogle?.email || "").trim().toLowerCase();

    // التحقق الصارم من أن بريد Google مطابق تماماً للبريد المسجّل في المتجر
    if (expectedEmail && googleEmail && googleEmail !== expectedEmail) {
      try { await unlink(res.user, "google.com"); } catch {}
      showToast(`يجب اختيار نفس البريد المسجّل في حسابك (${expectedEmail}) ليتم الربط`, "error");
      return;
    }

    await setDoc(doc(db, "users", user.uid), {
      googleLinked: true,
      otpVerified: true,
      updatedAt: Date.now()
    }, { merge: true });
    state.userProfile = { ...(state.userProfile || {}), googleLinked: true, otpVerified: true };
    updateAuthHeaderUI();
    openAccountModal();
    showToast("تم ربط حسابك بحساب Google بنجاح! يمكنك الآن الدخول السريع به دائماً", "success");
  } catch (err) {
    const code = err?.code || "";
    if (code === "auth/popup-closed-by-user") return;
    if (code === "auth/provider-already-linked") {
      openAccountModal();
      showToast("حسابك مربوط بالفعل بحساب Google", "info");
      return;
    }
    if (code === "auth/credential-already-in-use" || code === "auth/email-already-in-use") {
      showToast("حساب Google هذا مرتبط بحساب آخر في المتجر بالفعل.", "error");
      return;
    }
    showToast(mapAuthError(err), "error");
  } finally {
    if (btn) btn.disabled = false;
  }
}

export function openAccountModal() {
  if (!state.currentUser) return openAuthModal("login");
  const fullName = getCustomerDisplayName();
  const initials = fullName.split(/\s+/).map((w) => w[0] || "").join("").slice(0, 2).toUpperCase() || "AM";
  const verified = isUserVerified();
  const googleLinked = isGoogleLinked(state.currentUser);
  if ($("accAvatarInitials")) $("accAvatarInitials").textContent = initials;
  if ($("accFullName")) $("accFullName").textContent = fullName;
  if ($("accEmail")) $("accEmail").textContent = state.currentUser.email;
  if ($("accStatusBadge")) {
    $("accStatusBadge").innerHTML = verified
      ? `<span class="badge badge-success"><span class="status-dot"></span>حساب موثّق</span>`
      : `<span class="badge badge-warning"><span class="status-dot"></span>بانتظار توثيق البريد</span>`;
  }
  const admin = isAdminUser();
  const parts = fullName.split(/\s+/);
  const savedFirst = state.userProfile && state.userProfile.firstName !== undefined ? state.userProfile.firstName : (parts[0] || "");
  const savedLast = state.userProfile && state.userProfile.lastName !== undefined ? state.userProfile.lastName : parts.slice(1).join(" ");
  if ($("accFirstName")) $("accFirstName").value = savedFirst;
  if ($("accLastName")) $("accLastName").value = savedLast;
  if ($("accWhatsapp")) $("accWhatsapp").value = state.userProfile?.whatsapp || "";
  $("accAdminNameHint")?.classList.toggle("hidden", !admin);
  $("accSaveError")?.classList.add("hidden");
  $("accVerifyNowBtn")?.classList.toggle("hidden", verified);

  // تحديث حالة ربط حساب Google داخل نافذة حسابي
  $("accGoogleLinkedBadge")?.classList.toggle("hidden", !googleLinked);
  $("accLinkGoogleBtn")?.classList.toggle("hidden", googleLinked);
  if ($("accGoogleLinkHint")) {
    $("accGoogleLinkHint").textContent = googleLinked
      ? `مربوط بنفس بريدك (${state.currentUser.email}) — يمكنك تسجيل الدخول السريع بـ Google في أي وقت.`
      : `اربط حسابك بنفس بريدك (${state.currentUser.email}) لتتمكن من الدخول السريع بحساب Google.`;
  }

  openModal("accountModal");
}

function updateAuthHeaderUI() {
  const user = state.currentUser;
  const authBtn = $("authBtn");
  const adminBtn = $("adminBtn");
  const verifyBanner = $("verifyBanner");
  const admin = isAdminUser(user);
  if (user) {
    const verified = isUserVerified();
    if (authBtn) {
      authBtn.textContent = getCustomerFirstName();
      authBtn.title = `${getCustomerDisplayName()} (${user.email})`;
      authBtn.className = "btn";
      authBtn.onclick = openAccountModal;
    }
    adminBtn?.classList.toggle("hidden", !admin);
    verifyBanner?.classList.toggle("hidden", verified);
  } else {
    if (authBtn) {
      authBtn.textContent = "دخول";
      authBtn.title = "";
      authBtn.className = "btn btn-primary";
      authBtn.onclick = () => openAuthModal("login");
    }
    adminBtn?.classList.add("hidden");
    verifyBanner?.classList.add("hidden");
  }

  // تحديث القائمة الجانبية للجوال
  const mobAdminBtn = $("mobDrawerAdminBtn");
  mobAdminBtn?.classList.toggle("hidden", !admin);
  const mobName = $("mobDrawerUserName");
  const mobSub = $("mobDrawerUserSub");
  const mobAv = $("mobDrawerAvatar");
  if (user) {
    const fullName = getCustomerDisplayName();
    const initials = fullName.split(/\s+/).map((w) => w[0] || "").join("").slice(0, 2).toUpperCase() || "AM";
    if (mobName) mobName.textContent = fullName;
    if (mobSub) mobSub.textContent = user.email || "إدارة الحساب";
    if (mobAv) mobAv.textContent = initials;
  } else {
    if (mobName) mobName.textContent = "تسجيل الدخول / حساب جديد";
    if (mobSub) mobSub.textContent = "سجّل دخولك لمتابعة طلباتك ومكتبتك";
    if (mobAv) mobAv.innerHTML = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>`;
  }
}

function initPwa() {
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("./sw.js").catch(() => {});
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferredPwaPrompt = e;
    $("installPwaBtn")?.classList.add("is-ready");
    $("mobDrawerInstallBtn")?.classList.add("is-ready");
  });
  const triggerInstall = async () => {
    if (!deferredPwaPrompt) return;
    closeModal("mobileMenuDrawer");
    deferredPwaPrompt.prompt();
    try { await deferredPwaPrompt.userChoice; } catch {}
    deferredPwaPrompt = null;
    $("installPwaBtn")?.classList.remove("is-ready");
    $("mobDrawerInstallBtn")?.classList.remove("is-ready");
  };
  on("installPwaBtn", "click", triggerInstall);
  on("mobDrawerInstallBtn", "click", triggerInstall);
}

function mapAuthError(err) {
  const code = err?.code || "";
  if (code === "auth/invalid-credential" || code === "auth/wrong-password" || code === "auth/user-not-found") {
    return "البريد الإلكتروني أو كلمة المرور غير صحيحة.";
  }
  if (code === "auth/invalid-email") return "صيغة البريد الإلكتروني غير صحيحة.";
  if (code === "auth/email-already-in-use") return "هذا البريد مسجل مسبقاً — اختر تبويب تسجيل الدخول.";
  if (code === "auth/weak-password") return "كلمة المرور يجب أن تكون 6 أحرف على الأقل.";
  if (code === "auth/operation-not-allowed") return "تسجيل الدخول بالبريد غير مفعّل في إعدادات Firebase.";
  if (code === "auth/unauthorized-domain") return "رابط الموقع غير مضاف في Authorized domains داخل Firebase.";
  if (code === "auth/network-request-failed") return "تعذر الاتصال بالشبكة، تحقق من الإنترنت.";
  if (code === "auth/too-many-requests") return "محاولات كثيرة متتالية، انتظر قليلاً ثم أعد المحاولة.";
  return `تعذر إتمام العملية (${code || "error"}).`;
}

/* =====================================================================
   ربط جميع الأحداث واشتراكات Firestore بأمان
   ===================================================================== */
function bindGlobalEvents() {
  // إغلاق النوافذ عبر data-close أو الضغط على الخلفية أو زر Escape
  document.addEventListener("click", (e) => {
    const closeBtn = e.target.closest("[data-close]");
    if (closeBtn) {
      closeModal(closeBtn.getAttribute("data-close"));
      return;
    }
    if (e.target.classList.contains("backdrop") || e.target.classList.contains("drawer-backdrop")) {
      if (e.target.id === "confirmModal") {
        settleConfirm(false);
      } else {
        e.target.classList.add("hidden");
      }
    }
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      if (!$("confirmModal")?.classList.contains("hidden")) {
        settleConfirm(false);
        return;
      }
      ["lightboxModal", "receiptModal", "giftCardModal", "freebieModal", "restockModal", "giftRevealModal", "productModal", "wishlistModal", "mobileMenuDrawer", "cartDrawer", "ordersModal", "reviewModal", "customReqModal", "authModal"].forEach(closeModal);
    }
  });

  on("confirmOkBtn", "click", () => settleConfirm(true));
  on("confirmCancelBtn", "click", () => settleConfirm(false));
  on("confirmCancelX", "click", () => settleConfirm(false));

  // المظهر
  applyTheme(localStorage.getItem("amh_theme") || "light");
  const toggleTheme = () => {
    const next = document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark";
    applyTheme(next);
  };
  on("themeToggle", "click", toggleTheme);
  on("admQuickThemeBtn", "click", toggleTheme);
  on("mobDrawerThemeBtn", "click", toggleTheme);

  // القائمة الجانبية للجوال
  on("mobileMenuBtn", "click", () => openModal("mobileMenuDrawer"));
  on("mobDrawerAccountBtn", "click", () => {
    closeModal("mobileMenuDrawer");
    if (state.currentUser) openAccountModal();
    else openAuthModal("login");
  });
  on("mobDrawerAdminBtn", "click", () => {
    closeModal("mobileMenuDrawer");
    switchView("admin");
  });
  on("mobDrawerOrdersBtn", "click", () => {
    closeModal("mobileMenuDrawer");
    openOrdersModal("list");
  });
  on("mobDrawerWishlistBtn", "click", () => {
    closeModal("mobileMenuDrawer");
    renderWishlistModal();
    openModal("wishlistModal");
  });
  document.querySelectorAll("[data-mob-nav-link]").forEach((a) => {
    a.addEventListener("click", () => {
      closeModal("mobileMenuDrawer");
      if (state.activeProductId) closeProductPage({ pushHistory: true });
    });
  });

  // التنقل بين المتجر ولوحة المطور وصفحة المنتج
  on("brandBtn", "click", () => { closeProductPage({ pushHistory: true }); switchView("store"); });
  on("backToStoreBtn", "click", () => switchView("store"));
  on("mobBackToStoreBtn", "click", () => switchView("store"));
  on("adminBtn", "click", () => switchView("admin"));

  document.querySelectorAll(".header-nav a, .footer-links a[href^='#']").forEach((a) => {
    a.addEventListener("click", () => {
      if (state.activeProductId) closeProductPage({ pushHistory: true });
    });
  });

  window.addEventListener("popstate", () => {
    const pid = new URLSearchParams(window.location.search).get("product");
    if (pid) {
      const target = state.products.find((p) => p.id === pid && !p.hidden);
      if (target) { openProductPage(target, { pushHistory: false }); return; }
    }
    if (state.activeProductId) closeProductPage({ pushHistory: false });
  });

  // البحث والترتيب
  on("searchInput", "input", (e) => {
    state.searchQuery = e.target.value.trim();
    renderStore();
  });
  on("sortSelect", "change", (e) => {
    state.sortMode = e.target.value;
    renderStore();
  });

  // السلة
  on("wishlistBtn", "click", () => { renderWishlistModal(); openModal("wishlistModal"); });
  on("cartBtn", "click", () => { renderCart(); openModal("cartDrawer"); });
  on("applyCouponBtn", "click", () => applyCouponCode($("cartCouponInput")?.value));
  on("cartCouponInput", "keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); applyCouponCode(e.target.value); } });
  on("removeCouponBtn", "click", () => { state.activeCoupon = null; renderCart(); showToast("تمت إزالة كود الخصم"); });
  on("checkoutCartBtn", "click", handleCheckoutCart);
  on("clearCartBtn", "click", async () => {
    if (!state.cart.length) return;
    const ok = await confirmDialog({ title: "إفراغ السلة", message: "هل تريد إزالة جميع المنتجات من السلة؟", okLabel: "إفراغ" });
    if (ok) {
      state.cart = [];
      saveCart();
      showToast("تم إفراغ السلة");
    }
  });
  on("giftModeToggle", "change", (e) => {
    $("cartGiftFields")?.classList.toggle("hidden", !e.target.checked);
  });

  // الطلبات
  on("myOrdersBtn", "click", () => openOrdersModal("list"));
  on("ordTabList", "click", () => switchOrdersTab("list"));
  on("ordTabSubmit", "click", () => switchOrdersTab("submit"));
  on("ordProductSelect", "change", (e) => {
    $("ordCustomProdWrap")?.classList.toggle("hidden", e.target.value !== "__custom__");
  });
  on("printReceiptBtn", "click", () => window.print());

  on("ordReceiptFile", "change", async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const lbl = $("ordReceiptFileLabel");
      if (lbl) lbl.textContent = "جاري تجهيز الصورة...";
      receiptImgDraft = await compressImage(file, { maxWidth: 720, quality: 0.72, maxChars: 180000 });
      if (lbl) lbl.textContent = "تم إرفاق صورة الإيصال بنجاح";
    } catch (err) {
      receiptImgDraft = "";
      showToast(err.message || "تعذر قراءة الصورة", "error");
    }
  });

  on("clearFastCheckoutBtn", "click", () => {
    try { localStorage.removeItem(FAST_CHECKOUT_KEY); } catch {}
    if ($("ordCustomerName")) $("ordCustomerName").value = "";
    if ($("ordCustomerPhone")) $("ordCustomerPhone").value = "";
    $("fastCheckoutBanner")?.classList.add("hidden");
    showToast("تم مسح بيانات التعبئة التلقائية", "info");
  });

  on("submitOrderForm", "submit", async (e) => {
    e.preventDefault();
    if (!requireVerifiedUser()) return;
    const selVal = $("ordProductSelect")?.value || "";
    const prodObj = state.products.find((p) => p.id === selVal);
    const productName = selVal === "__custom__"
      ? ($("ordCustomProduct")?.value.trim() || "")
      : (prodObj?.title || "");
    const receipt = $("ordReceipt")?.value.trim() || "";
    if (!productName) return showToast("اختر أو اكتب اسم المنتج", "error");
    if (!receipt) return showToast("أدخل رقم الإيصال أو العملية", "error");

    const btn = $("submitOrderBtn");
    btn.disabled = true;
    btn.textContent = "جاري الإرسال...";
    try {
      const amount = prefillOrderData && selVal === "__custom__"
        ? Number(prefillOrderData.amount) || 0
        : (Number(prodObj?.price) || 0);

      const customerName = ($("ordCustomerName")?.value.trim()) || getCustomerDisplayName();
      const customerWhatsapp = ($("ordCustomerPhone")?.value.trim()) || state.userProfile?.whatsapp || "";
      saveFastCheckoutData({ name: customerName, phone: customerWhatsapp, email: state.currentUser.email });
      await addDoc(collection(db, "orders"), {
        userId: state.currentUser.uid,
        userEmail: state.currentUser.email,
        customerName,
        customerWhatsapp,
        productId: prodObj?.id || "",
        productName,
        amount,
        receipt,
        receiptImage: receiptImgDraft || "",
        giftTo: $("ordGiftTo")?.value.trim() || "",
        giftEmail: $("ordGiftEmail")?.value.trim() || "",
        giftMessage: $("ordGiftMsg")?.value.trim() || "",
        note: $("ordNote")?.value.trim() || "",
        refSource: getActiveRefSource(),
        status: "قيد المراجعة",
        createdAt: Date.now()
      });

      const activeRef = getActiveRefSource();
      notifyTelegram(`🧾 طلب جديد في ${state.settings.storeName}\nالعميل: ${customerName} (${state.currentUser.email})\nالمنتج: ${productName}\nالمبلغ: ${fmtPrice(amount)}\nالإيصال: ${receipt}${activeRef ? `\n🔗 مصدر الإحالة: ?ref=${activeRef}` : ""}`);

      // تنظيف السلة المتروكة إذا تم الطلب من السلة
      if (prefillOrderData) {
        state.cart = [];
        saveCart();
        prefillOrderData = null;
      }

      $("submitOrderForm")?.reset();
      receiptImgDraft = "";
      if ($("ordReceiptFileLabel")) $("ordReceiptFileLabel").textContent = "اضغط لاختيار لقطة الإيصال";
      showToast("تم إرسال الإيصال للمراجعة بنجاح", "success");
      switchOrdersTab("list");
    } catch (err) {
      console.error("Order submit error:", err);
      showToast("تعذر إرسال الإيصال، تحقق من الاتصال وصلاحيات الحساب", "error");
    } finally {
      btn.disabled = false;
      btn.textContent = "إرسال الإيصال للمراجعة";
    }
  });

  // التقييمات
  on("openReviewModalBtn", "click", () => openReviewModalForProduct(state.activeProductId || ""));

  $("revStarPicker")?.querySelectorAll("[data-star]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.reviewRating = Number(btn.getAttribute("data-star")) || 5;
      updateStarPickerUI();
    });
  });

  on("reviewForm", "submit", async (e) => {
    e.preventDefault();
    if (!requireVerifiedUser()) return;
    const comment = $("revComment")?.value.trim() || "";
    if (!comment) return showToast("اكتب تعليقك أولاً", "error");
    const productId = $("revProductSelect")?.value || "general";
    const prod = state.products.find((p) => p.id === productId);
    const btn = $("submitReviewBtn");
    btn.disabled = true;
    try {
      const userName = getCustomerDisplayName();
      await addDoc(collection(db, "reviews"), {
        productId,
        userName,
        productTitle: prod?.title || state.settings.storeName,
        rating: state.reviewRating,
        comment,
        userEmail: state.currentUser.email,
        createdAt: Date.now()
      });
      notifyTelegram(`⭐ تقييم جديد (${state.reviewRating}/5) على ${prod?.title || "المتجر"}\nمن: ${userName}\nالتعليق: ${comment}`);
      $("reviewForm")?.reset();
      closeModal("reviewModal");
      showToast("شكراً لك! تم نشر تقييمك", "success");
    } catch (err) {
      console.error("Review error:", err);
      showToast("تعذر نشر التقييم", "error");
    } finally {
      btn.disabled = false;
    }
  });

  // طلب منتج خاص
  // نموذج استلام المنتج المجاني (Lead Magnet)
  on("freebieForm", "submit", async (e) => {
    e.preventDefault();
    if (!activeFreebieProduct) return;
    const email = $("freebieEmail")?.value.trim() || "";
    const name = $("freebieName")?.value.trim() || "";
    if (!email || !email.includes("@")) return showToast("أدخل بريداً إلكترونياً صحيحاً", "error");
    const btn = $("freebieSubmitBtn");
    btn.disabled = true;
    btn.textContent = "جاري التجهيز...";
    try {
      await addDoc(collection(db, "leads"), {
        email,
        name,
        productId: activeFreebieProduct.id,
        productTitle: activeFreebieProduct.title || "",
        createdAt: Date.now()
      }).catch(() => {});
      notifyTelegram(`🎁 تحميل منتج مجاني جديد\nالمنتج: ${activeFreebieProduct.title}\nالبريد: ${email}${name ? ` (${name})` : ""}`);
      const link = safeUrl(activeFreebieProduct.defaultDeliveryLink || activeFreebieProduct.demoUrl, false);
      const resBox = $("freebieResultBox");
      if (resBox) {
        resBox.innerHTML = link
          ? `<div style="padding:12px;border-radius:10px;background:var(--success-soft);color:var(--success);font-size:0.84rem;font-weight:700;margin-bottom:10px;">✓ تم فتح الرابط بنجاح!</div>
             <a href="${esc(link)}" target="_blank" rel="noopener noreferrer" class="btn btn-success btn-lg" style="width:100%;">افتح / حمّل المنتج الآن</a>`
          : `<div style="padding:12px;border-radius:10px;background:var(--warning-soft);color:var(--warning);font-size:0.84rem;font-weight:600;">تم تسجيل بريدك بنجاح! تواصل معنا على تيليجرام لاستلام رابطك.</div>`;
        resBox.classList.remove("hidden");
      }
      $("freebieForm")?.classList.add("hidden");
      showToast("تم تجهيز رابط المنتج المجاني!", "success");
    } finally {
      btn.disabled = false;
      btn.textContent = "فتح رابط التحميل المجاني";
    }
  });

  // نموذج قائمة الانتظار (Restock Alert)
  on("restockForm", "submit", async (e) => {
    e.preventDefault();
    if (!activeRestockProduct) return;
    const contact = $("restockContact")?.value.trim() || "";
    if (!contact) return showToast("أدخل رقم الواتساب أو البريد الإلكتروني", "error");
    const btn = $("restockSubmitBtn");
    btn.disabled = true;
    btn.textContent = "جاري التسجيل...";
    try {
      await addDoc(collection(db, "restock_alerts"), {
        productId: activeRestockProduct.id,
        productTitle: activeRestockProduct.title || "",
        contact,
        userEmail: state.currentUser?.email || "",
        createdAt: Date.now()
      });
      notifyTelegram(`🔔 طلب تنبيه توفر أكواد\nالمنتج: ${activeRestockProduct.title}\nالتواصل: ${contact}`);
      $("restockForm")?.reset();
      closeModal("restockModal");
      showToast("تم تسجيلك في قائمة الانتظار — سنبلغك فور التوفر 🔔", "success");
    } catch {
      showToast("تعذر التسجيل حالياً، حاول مرة أخرى", "error");
    } finally {
      btn.disabled = false;
      btn.textContent = "سجّلني في قائمة الانتظار";
    }
  });

  on("openCustomReqBtn", "click", () => openModal("customReqModal"));
  on("customReqForm", "submit", (e) => {
    e.preventDefault();
    const t = $("reqTitle")?.value.trim() || "";
    const d = $("reqDetails")?.value.trim() || "";
    if (!t) return showToast("اكتب اسم المنتج المطلوب", "error");
    const msg = `طلب منتج خاص من ${state.settings.storeName}:\nالمطلوب: ${t}\nالتفاصيل: ${d || "—"}`;
    window.open(tgLink(msg), "_blank", "noopener,noreferrer");
    $("customReqForm")?.reset();
    closeModal("customReqModal");
  });

  // المصادقة المتقدمة
  on("tabLogin", "click", () => setAuthMode("login"));
  on("tabRegister", "click", () => setAuthMode("register"));
  on("googleSignInBtn", "click", handleGoogleSignIn);
  on("authPassword", "input", (e) => { if (state.authMode === "register") updatePasswordStrength(e.target.value); });
  on("togglePassVisBtn", "click", () => {
    const inp = $("authPassword");
    if (!inp) return;
    const show = inp.type === "password";
    inp.type = show ? "text" : "password";
    $("togglePassVisBtn").textContent = show ? "إخفاء" : "إظهار";
  });

  const otpInputs = Array.from($("otpInputsWrap")?.querySelectorAll(".otp-digit") || []);
  otpInputs.forEach((inp, idx) => {
    inp.addEventListener("input", () => {
      inp.value = inp.value.replace(/\D/g, "").slice(-1);
      if (inp.value && idx < otpInputs.length - 1) otpInputs[idx + 1].focus();
    });
    inp.addEventListener("keydown", (e) => {
      if (e.key === "Backspace" && !inp.value && idx > 0) otpInputs[idx - 1].focus();
      if (e.key === "Enter") handleVerifyOtpSubmit();
    });
    inp.addEventListener("paste", (e) => {
      e.preventDefault();
      const pasted = (e.clipboardData?.getData("text") || "").replace(/\D/g, "").slice(0, 6);
      pasted.split("").forEach((ch, i) => { if (otpInputs[i]) otpInputs[i].value = ch; });
      otpInputs[Math.min(pasted.length, otpInputs.length - 1)]?.focus();
    });
  });
  on("verifyOtpBtn", "click", handleVerifyOtpSubmit);
  on("verifyStepResendBtn", "click", () => {
    if (!state.currentUser || resendCooldown > 0) return;
    startEmailVerificationFlow(state.currentUser, getCustomerDisplayName());
    showToast("تم إعادة إرسال رسالة التوثيق", "success");
  });
  on("verifyStepCheckBtn", "click", async () => {
    if (!state.currentUser) return;
    try {
      await reload(state.currentUser);
      updateAuthHeaderUI();
      if (isUserVerified()) { closeModal("authModal"); showToast("تم تفعيل حسابك بنجاح!", "success"); }
      else showToast("لم يتم التفعيل بعد — افتح الرابط في بريدك", "info");
    } catch { showToast("تعذر تحديث الحالة", "error"); }
  });

  on("authForm", "submit", async (e) => {
    e.preventDefault();
    const email = $("authEmail")?.value.trim() || "";
    const pass = $("authPassword")?.value || "";
    const errBox = $("authError");
    errBox?.classList.add("hidden");
    const showErr = (m) => { if (errBox) { errBox.textContent = m; errBox.classList.remove("hidden"); } };
    if (!email || !pass) return showErr("أدخل البريد الإلكتروني وكلمة المرور.");

    if (state.authMode === "register") {
      const firstName = $("authFirstName")?.value.trim() || "";
      const lastName = $("authLastName")?.value.trim() || "";
      const whatsapp = $("authWhatsapp")?.value.trim() || "";
      if (!firstName) return showErr("يرجى كتابة الاسم الأول.");
      if (firstName.length < 2) return showErr("الاسم الأول يجب أن يكون حرفين على الأقل.");
      if (firstName.length > 40 || lastName.length > 40) return showErr("الاسم طويل جداً (الحد الأقصى 40 حرفاً).");
      if (pass.length < 6) return showErr("كلمة المرور يجب أن تكون 6 أحرف على الأقل.");
      const btn = $("authSubmitBtn");
      btn.disabled = true; btn.textContent = "جاري إنشاء الحساب...";
      try {
        const cred = await createUserWithEmailAndPassword(auth, email, pass);
        const fullName = `${firstName} ${lastName}`.trim();
        try { await updateProfile(cred.user, { displayName: fullName }); } catch {}
        await setDoc(doc(db, "users", cred.user.uid), {
          uid: cred.user.uid, firstName, lastName, whatsapp, email, provider: "password", otpVerified: false, createdAt: Date.now(), lastLoginAt: Date.now()
        }, { merge: true });
        $("authForm")?.reset();
        updatePasswordStrength("");
        await startEmailVerificationFlow(cred.user, fullName);
      } catch (err) { showErr(mapAuthError(err)); }
      finally { btn.disabled = false; btn.textContent = "إنشاء الحساب والمتابعة"; }
      return;
    }

    const btn = $("authSubmitBtn");
    btn.disabled = true; btn.textContent = "جاري التحقق...";
    try {
      const cred = await signInWithEmailAndPassword(auth, email, pass);
      let linkedNow = false;
      if (pendingGoogleLinkCred && (!pendingGoogleLinkEmail || pendingGoogleLinkEmail === email.toLowerCase())) {
        try {
          await linkWithCredential(cred.user, pendingGoogleLinkCred);
          linkedNow = true;
        } catch {}
        pendingGoogleLinkCred = null;
        pendingGoogleLinkEmail = "";
        $("authLinkInfo")?.classList.add("hidden");
      }
      setDoc(doc(db, "users", cred.user.uid), {
        uid: cred.user.uid,
        email: cred.user.email,
        ...(linkedNow ? { googleLinked: true, otpVerified: true } : {}),
        lastLoginAt: Date.now()
      }, { merge: true }).catch(() => {});
      $("authForm")?.reset();
      closeModal("authModal");
      showToast(linkedNow ? "تم تسجيل الدخول وربط حسابك بـ Google بنجاح!" : "أهلاً بعودتك!", "success");
    } catch (err) { showErr(mapAuthError(err)); }
    finally { btn.disabled = false; btn.textContent = "دخول"; }
  });

  // نافذة حسابي (V42: صلاحية حرة للأدمن بدون قيود حروف + توضيح سبب أي خطأ حفظ)
  on("accountProfileForm", "submit", async (e) => {
    e.preventDefault();
    if (!state.currentUser) return;
    const admin = isAdminUser();
    const errEl = $("accSaveError");
    errEl?.classList.add("hidden");
    const showAccErr = (msg) => {
      if (errEl) {
        errEl.textContent = msg;
        errEl.classList.remove("hidden");
      }
      showToast(msg, "error");
    };

    const firstName = $("accFirstName")?.value.trim() || "";
    const lastName = $("accLastName")?.value.trim() || "";
    const whatsapp = $("accWhatsapp")?.value.trim() || "";

    if (!admin) {
      if (!firstName) return showAccErr("أدخل الاسم الأول.");
      if (firstName.length < 2) return showAccErr("الاسم الأول يجب أن يكون حرفين على الأقل.");
      if (firstName.length > 40 || lastName.length > 40) return showAccErr("الاسم طويل جداً (الحد الأقصى 40 حرفاً).");
    } else if (!firstName && !lastName) {
      return showAccErr("اكتب اسماً في حقل الاسم الأول أو الأخير.");
    }

    const btn = $("saveAccountBtn");
    btn.disabled = true;
    try {
      const fullName = `${firstName} ${lastName}`.trim();
      const patch = {
        uid: state.currentUser.uid,
        email: state.currentUser.email,
        firstName,
        lastName,
        whatsapp,
        updatedAt: Date.now()
      };
      await setDoc(doc(db, "users", state.currentUser.uid), patch, { merge: true });
      state.userProfile = { ...(state.userProfile || {}), ...patch };
      try { await updateProfile(state.currentUser, { displayName: fullName }); } catch {}
      updateAuthHeaderUI();
      showToast("تم حفظ بيانات حسابك", "success");
      closeModal("accountModal");
    } catch (err) {
      console.error("Account profile save error:", err);
      const reason = explainSaveError(err);
      showAccErr(`تعذر حفظ البيانات — السبب: ${reason}`);
    } finally {
      btn.disabled = false;
    }
  });
  on("accOpenOrdersBtn", "click", () => { closeModal("accountModal"); openOrdersModal("list"); });
  on("accLinkGoogleBtn", "click", handleLinkGoogleAccount);
  on("accVerifyNowBtn", "click", () => { closeModal("accountModal"); if (state.currentUser) startEmailVerificationFlow(state.currentUser, getCustomerDisplayName()); });
  on("accSignOutBtn", "click", async () => {
    closeModal("accountModal");
    const ok = await confirmDialog({ title: "تسجيل الخروج", message: `هل تريد تسجيل الخروج من الحساب (${state.currentUser?.email || ""})؟`, okLabel: "خروج", danger: false });
    if (ok) { await signOut(auth); showToast("تم تسجيل الخروج"); }
  });

  on("forgotPassBtn", "click", async () => {
    const email = $("authEmail")?.value.trim() || "";
    const errBox = $("authError");
    if (!email) {
      if (errBox) { errBox.textContent = "اكتب بريدك الإلكتروني أولاً لإرسال رابط الاسترجاع."; errBox.classList.remove("hidden"); }
      return;
    }
    try {
      await sendPasswordResetEmail(auth, email);
      errBox?.classList.add("hidden");
      showToast("تم إرسال رابط إعادة تعيين كلمة المرور", "success");
    } catch (err) {
      if (errBox) { errBox.textContent = mapAuthError(err); errBox.classList.remove("hidden"); }
    }
  });

  on("resendVerifyBtn", "click", async () => {
    if (!state.currentUser) return;
    try {
      await sendEmailVerification(state.currentUser);
      showToast("تم إعادة إرسال رابط التفعيل", "success");
    } catch {
      showToast("انتظر قليلاً ثم أعد المحاولة", "error");
    }
  });

  on("checkVerifyBtn", "click", async () => {
    if (!state.currentUser) return;
    try {
      await reload(state.currentUser);
      if (state.currentUser.emailVerified) {
        $("verifyBanner")?.classList.add("hidden");
        showToast("تم تفعيل بريدك الإلكتروني بنجاح", "success");
      } else {
        showToast("لم يتم التفعيل بعد — افتح الرابط في بريدك", "info");
      }
    } catch {
      showToast("تعذر تحديث الحالة", "error");
    }
  });
}

function updateStarPickerUI() {
  $("revStarPicker")?.querySelectorAll("[data-star]").forEach((btn) => {
    const n = Number(btn.getAttribute("data-star"));
    btn.classList.toggle("active", n <= state.reviewRating);
  });
}

function bindAuthAndFirestore() {
  onAuthStateChanged(auth, (user) => {
    state.currentUser = user;
    if (profileUnsub) { profileUnsub(); profileUnsub = null; }
    state.userProfile = null;
    const admin = isAdminUser(user);

    if (user) {
      profileUnsub = onSnapshot(doc(db, "users", user.uid), (snap) => {
        state.userProfile = snap.exists() ? snap.data() : null;
        updateAuthHeaderUI();
      }, () => {});

      if (!admin) {
        switchView("store");
        if (abandonedUnsub) { abandonedUnsub(); abandonedUnsub = null; }
        if (customersUnsub) { customersUnsub(); customersUnsub = null; }
        state.abandonedCarts = [];
        state.customers = [];
      } else {
        if (!abandonedUnsub) {
          abandonedUnsub = onSnapshot(query(collection(db, "abandoned_carts"), orderBy("updatedAt", "desc")), (snap) => {
            state.abandonedCarts = snap.docs
              .map((d) => ({ id: d.id, ...d.data() }))
              .filter((c) => Array.isArray(c.items) && c.items.length > 0);
            emitAdminUpdate("carts");
          }, () => {});
        }
        if (!customersUnsub) {
          customersUnsub = onSnapshot(collection(db, "users"), (snap) => {
            state.customers = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
            emitAdminUpdate("customers");
          }, () => {});
        }
        if (!restockUnsub) {
          restockUnsub = onSnapshot(query(collection(db, "restock_alerts"), orderBy("createdAt", "desc")), (snap) => {
            state.restockAlerts = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
            emitAdminUpdate("restock");
          }, () => {});
        }
        ensureAdminLoaded();
      }
    } else {
      if (abandonedUnsub) { abandonedUnsub(); abandonedUnsub = null; }
      if (customersUnsub) { customersUnsub(); customersUnsub = null; }
      state.abandonedCarts = [];
      state.customers = [];
      switchView("store");
    }

    updateAuthHeaderUI();
    renderSettingsToStore();
    renderReviews();
    if (state.activeProductId) {
      const curP = state.products.find((x) => x.id === state.activeProductId && !x.hidden);
      if (curP) openProductPage(curP, { pushHistory: false, keepGalleryIdx: true });
    }
    renderMyOrders();
    emitAdminUpdate("auth");
  });

  // الإعدادات (CMS)
  onSnapshot(doc(db, "settings", "store"), (snap) => {
    state.firestoreStatus.settings = "ok";
    if (snap.exists()) {
      const data = snap.data();
      state.settings = { ...DEFAULT_SETTINGS, ...data };
      if (!Array.isArray(data.faqs) || !data.faqs.length) {
        state.settings.faqs = DEFAULT_SETTINGS.faqs;
      }
    }
    renderSettingsToStore();
    emitAdminUpdate("settings");
  }, (err) => {
    state.firestoreStatus.settings = err?.code || "error";
    console.warn("settings listener:", err);
  });

  // المنتجات
  onSnapshot(query(collection(db, "products"), orderBy("createdAt", "desc")), (snap) => {
    state.productsLoaded = true;
    state.firestoreStatus.products = "ok";
    state.products = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    renderStore();
    renderCart();
    updateWishlistUI();
    if (state.activeProductId) {
      const curP = state.products.find((x) => x.id === state.activeProductId && !x.hidden);
      if (curP) openProductPage(curP, { pushHistory: false, keepGalleryIdx: true });
      else closeProductPage({ pushHistory: false });
    }
    emitAdminUpdate("products");
  }, (err) => {
    state.productsLoaded = true;
    state.firestoreStatus.products = err?.code || "error";
    console.error("products listener:", err);
    const grid = $("productsGrid");
    if (grid) {
      grid.innerHTML = `<div class="empty-state"><h3>تعذر تحميل المنتجات</h3><p>تحقق من اتصال الإنترنت أو إعدادات Firestore.</p></div>`;
    }
  });

  // التقييمات
  onSnapshot(query(collection(db, "reviews"), orderBy("createdAt", "desc")), (snap) => {
    state.firestoreStatus.reviews = "ok";
    state.reviews = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    renderReviews();
    renderStore();
    if (state.activeProductId) {
      const curP = state.products.find((x) => x.id === state.activeProductId);
      if (curP) openProductPage(curP, { pushHistory: false, keepGalleryIdx: true });
    }
    emitAdminUpdate("reviews");
  }, (err) => {
    state.firestoreStatus.reviews = err?.code || "error";
    console.warn("reviews listener:", err);
  });

  // الطلبات
  onSnapshot(query(collection(db, "orders"), orderBy("createdAt", "desc")), (snap) => {
    state.firestoreStatus.orders = "ok";
    state.orders = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    renderMyOrders();
    renderLiveTicker();
    if (state.productsLoaded) renderStore();
    emitAdminUpdate("orders");
  }, (err) => {
    state.firestoreStatus.orders = err?.code || "error";
    console.warn("orders listener:", err);
  });
}

const REF_STORAGE_KEY = "amh_ref_source_v1";
const REF_TTL_MS = 30 * 24 * 60 * 60 * 1000;

function captureReferralSource() {
  try {
    const params = new URLSearchParams(window.location.search);
    const raw = params.get("ref") || params.get("utm_source") || "";
    const clean = String(raw).trim().toLowerCase().replace(/[^a-z0-9_-]/g, "").slice(0, 32);
    if (!clean) return;
    const prev = loadJson(REF_STORAGE_KEY, null);
    saveJson(REF_STORAGE_KEY, { code: clean, at: Date.now() });
    if (!prev || prev.code !== clean || (Date.now() - (Number(prev.at) || 0)) > 3600000) {
      setDoc(doc(db, "referral_visits", clean), {
        code: clean,
        visits: increment(1),
        lastVisitAt: Date.now()
      }, { merge: true }).catch(() => {});
    }
  } catch {}
}

export function getActiveRefSource() {
  const saved = loadJson(REF_STORAGE_KEY, null);
  if (!saved || !saved.code) return "";
  if (saved.at && (Date.now() - Number(saved.at)) > REF_TTL_MS) return "";
  return String(saved.code);
}

function init() {
  renderSettingsToStore();
  renderCart();
  updateWishlistUI();
  initPwa();
  try { bindGlobalEvents(); } catch (err) { console.error("bindGlobalEvents error:", err); }
  try { bindSmartQuiz(); } catch {}
  try { bindAuthAndFirestore(); } catch (err) { console.error("bindAuthAndFirestore error:", err); }
  try { captureReferralSource(); } catch {}
  try { checkIncomingGiftLink(); } catch (err) { console.error("checkIncomingGiftLink error:", err); }
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", init);
} else {
  init();
}

/* =====================================================================
   V43: مساعد الاختيار السريع للمنتجات
   ===================================================================== */
let activeQuizGoal = "";
function applyQuizGoal(goal) {
  activeQuizGoal = activeQuizGoal === goal ? "" : goal;
  document.querySelectorAll(".quiz-pill").forEach((b) => {
    b.classList.toggle("active", b.getAttribute("data-quiz-goal") === activeQuizGoal);
  });
  const resetBtn = $("smartQuizResetBtn");
  if (resetBtn) resetBtn.classList.toggle("hidden", !activeQuizGoal);

  if (!activeQuizGoal) {
    state.searchQuery = "";
    if ($("searchInput")) $("searchInput").value = "";
    renderStore();
    return;
  }
  if (activeQuizGoal === "study") {
    state.searchQuery = "ملخص";
  } else if (activeQuizGoal === "games") {
    state.searchQuery = "لعب";
  } else if (activeQuizGoal === "bundle") {
    state.searchQuery = "باقة";
  }
  if ($("searchInput")) $("searchInput").value = state.searchQuery;
  renderStore();
}
function bindSmartQuiz() {
  document.querySelectorAll(".quiz-pill").forEach((btn) => {
    btn.addEventListener("click", () => applyQuizGoal(btn.getAttribute("data-quiz-goal")));
  });
  on("smartQuizResetBtn", "click", () => applyQuizGoal(""));
}
