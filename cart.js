import { db, collection, addDoc, query, orderBy, onSnapshot } from "./firebase-config.js";
import { state, fmtPrice, showToast, requireVerifiedUser } from "./store.js";

function triggerCartPop() {
  const btn = document.getElementById("cartBtn");
  if (!btn) return;
  btn.classList.remove("cart-pop");
  void btn.offsetWidth;
  btn.classList.add("cart-pop");
}

function launchConfetti(x = window.innerWidth / 2, y = window.innerHeight / 3) {
  const colors = ["#f59e0b", "#10b981", "#38bdf8", "#fbbf24", "#ffffff"];
  for (let i = 0; i < 22; i++) {
    const p = document.createElement("div");
    p.className = "confetti-piece";
    p.style.left = `${x}px`;
    p.style.top = `${y}px`;
    p.style.background = colors[i % colors.length];
    const angle = (Math.PI * 2 * i) / 22 + (Math.random() - 0.5) * 0.4;
    const dist = 60 + Math.random() * 120;
    p.style.setProperty("--tx", `${Math.cos(angle) * dist}px`);
    p.style.setProperty("--ty", `${Math.sin(angle) * dist + 40}px`);
    document.body.appendChild(p);
    setTimeout(() => p.remove(), 1000);
  }
}

export function saveCart() {
  localStorage.setItem("amh_cart", JSON.stringify(state.cart));
  renderCart();
  if (state.currentUser && state.cart.length) {
    import("./firebase-config.js").then(({ db, doc, setDoc }) => {
      setDoc(doc(db, "abandoned_carts", state.currentUser.uid), {
        userEmail: state.currentUser.email,
        items: state.cart,
        total: state.cart.reduce((s, i) => s + i.price * i.qty, 0),
        updatedAt: Date.now()
      }, { merge: true }).catch(() => {});
    });
  }
}

export function addToCart(p) {
  const existing = state.cart.find(item => item.id === p.id);
  if (existing) existing.qty += 1;
  else state.cart.push({ id: p.id, title: p.title, price: p.price, paylink: p.paylink, qty: 1 });
  saveCart();
  triggerCartPop();
  document.getElementById("cartDrawer")?.classList.remove("hidden");
}

export function changeQty(id, delta) {
  state.cart = state.cart.map(item => item.id === id ? { ...item, qty: item.qty + delta } : item).filter(item => item.qty > 0);
  saveCart();
}

export function renderCart() {
  const totalQty = state.cart.reduce((acc, i) => acc + i.qty, 0);
  const subtotal = state.cart.reduce((acc, i) => acc + (i.price * i.qty), 0);
  const discountAmt = state.appliedPromo ? Math.round((subtotal * state.appliedPromo.discount) / 100) : 0;
  const totalPrice = Math.max(0, subtotal - discountAmt);

  document.getElementById("cartCount").textContent = totalQty;
  document.getElementById("cartTotalQty").textContent = totalQty;
  document.getElementById("cartDiscountAmount").textContent = fmtPrice(discountAmt);
  document.getElementById("cartTotalPrice").textContent = fmtPrice(totalPrice);

  const goal = 100;
  const pct = Math.min(100, Math.round((subtotal / goal) * 100));
  document.getElementById("cartGoalFill").style.width = `${pct}%`;
  document.getElementById("cartGoalText").textContent = subtotal >= goal
    ? "🎉 وصلت لحد 100 ريال — أولوية دعم فوري"
    : `تبقى ${goal - subtotal} ريال للوصول لشارة الأولوية`;

  const list = document.getElementById("cartItemsList");
  const payLinksBox = document.getElementById("cartPayLinks");
  payLinksBox.classList.add("hidden");
  payLinksBox.innerHTML = "";

  const upsellEl = document.getElementById("cartUpsellBox");
  if (!state.cart.length) {
    list.innerHTML = `<p style="color:var(--muted);text-align:center;padding:28px 0;">السلة فارغة حالياً — أضف منتجاتك لتجميعها.</p>`;
    if (upsellEl) upsellEl.innerHTML = "";
    return;
  }

  if (upsellEl) {
    const suggest = state.products.find(p => !p.hidden && !state.cart.some(c => c.id === p.id));
    if (suggest) {
      upsellEl.innerHTML = `<div class="upsell-box"><span>💡 أضف <strong>${suggest.title}</strong> (${fmtPrice(suggest.price)})</span><button class="btn btn-gold" id="upsellAddBtn" style="padding:5px 10px;font-size:0.78rem;">+ أضف</button></div>`;
      document.getElementById("upsellAddBtn").onclick = () => addToCart(suggest);
    } else upsellEl.innerHTML = "";
  }

  list.innerHTML = "";
  state.cart.forEach(item => {
    const row = document.createElement("div");
    row.className = "cart-item";
    row.innerHTML = `
      <div>
        <h4>${item.title}</h4>
        <p>${fmtPrice(item.price)} × ${item.qty}</p>
      </div>
      <div class="qty-controls">
        <button class="qty-btn minus">-</button>
        <span style="font-weight:800;min-width:18px;text-align:center;">${item.qty}</span>
        <button class="qty-btn plus">+</button>
      </div>
    `;
    row.querySelector(".minus").onclick = () => changeQty(item.id, -1);
    row.querySelector(".plus").onclick = () => changeQty(item.id, 1);
    list.appendChild(row);
  });
}

export function renderMyOrders() {
  const el = document.getElementById("myOrdersList");
  if (!el || !state.currentUser) return;
  const mine = state.orders.filter(o => o.userEmail === state.currentUser.email);
  el.innerHTML = mine.length ? mine.map(o => `
    <div class="order-row" style="flex-direction:column;align-items:stretch;gap:8px;">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
        <div>
          <strong>${o.productName}</strong>
          <div style="font-size:0.82rem;color:var(--muted);">إيصال: ${o.receipt}${o.giftTo ? ` • 🎁 هدية إلى: ${o.giftTo}` : ""}</div>
        </div>
        <span style="color:${o.status === "مكتمل" ? "var(--emerald)" : "var(--gold)"};font-weight:800;">${o.status}</span>
      </div>
      ${o.deliveryLink ? `<a href="${o.deliveryLink}" target="_blank" rel="noopener" class="btn btn-emerald" style="justify-content:center;padding:8px 12px;font-size:0.84rem;">📥 استلام / تحميل المنتج</a>` : ""}
    </div>
  `).join("") : `<p style="color:var(--muted);font-size:0.88rem;">لا توجد طلبات مسجلة لحسابك بعد.</p>`;
}

export function initCartListeners() {
  document.getElementById("cartBtn").onclick = () => { renderCart(); document.getElementById("cartDrawer").classList.remove("hidden"); };
  document.getElementById("closeCartBtn").onclick = () => document.getElementById("cartDrawer").classList.add("hidden");
  document.getElementById("clearCartBtn").onclick = () => { state.cart = []; saveCart(); };

  const giftToggle = document.getElementById("giftModeToggle");
  const giftInput = document.getElementById("giftRecipientInput");
  giftToggle.onchange = () => giftInput.classList.toggle("hidden", !giftToggle.checked);

  document.getElementById("applyPromoBtn").onclick = () => {
    const code = document.getElementById("cartPromoInput").value.trim().toUpperCase();
    if (code && code === state.storeSettings.promoCode.toUpperCase()) {
      state.appliedPromo = { code, discount: state.storeSettings.promoDiscount };
      showToast(`تم تطبيق خصم ${state.storeSettings.promoDiscount}%`);
      launchConfetti();
    } else {
      state.appliedPromo = null;
      alert("كود الخصم غير صحيح.");
    }
    renderCart();
  };

  document.getElementById("checkoutCartBtn").onclick = () => {
    if (!state.cart.length) return alert("السلة فارغة.");
    if (!requireVerifiedUser()) {
      document.getElementById("cartDrawer").classList.add("hidden");
      return;
    }
    const giftTo = giftToggle.checked ? giftInput.value.trim() : "";
    const box = document.getElementById("cartPayLinks");
    box.classList.remove("hidden");
    const summaryText = encodeURIComponent(
      `طلب جديد من متجر AMH (${state.currentUser.email})${giftTo ? ` [هدية إلى: ${giftTo}]` : ""}:\n` +
      state.cart.map(i => `- ${i.title} (x${i.qty}) = ${i.price * i.qty} ريال`).join("\n")
    );
    box.innerHTML = `
      <p style="font-size:0.82rem;color:var(--muted);">روابط الدفع المباشرة لمنتجات السلة:</p>
      ${state.cart.map(i => `<a href="${i.paylink}" target="_blank" class="btn btn-emerald" style="justify-content:center;">ادفع: ${i.title} (${i.price * i.qty} ريال)</a>`).join("")}
      <a href="https://t.me/A_mh2?text=${summaryText}" target="_blank" class="btn" style="justify-content:center;">إرسال ملخص السلة على تيليجرام</a>
    `;
  };

  document.getElementById("myOrdersBtn").onclick = () => {
    if (!state.currentUser) return document.getElementById("authModal").classList.remove("hidden");
    renderMyOrders();
    document.getElementById("ordersModal").classList.remove("hidden");
  };
  document.getElementById("closeOrdersBtn").onclick = () => document.getElementById("ordersModal").classList.add("hidden");
  let receiptImageData = "";
  const recFileEl = document.getElementById("ordReceiptFile");
  if (recFileEl) {
    recFileEl.onchange = (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = (ev) => {
        const img = new Image();
        img.onload = () => {
          const canvas = document.createElement("canvas");
          const scale = Math.min(1, 640 / img.width);
          canvas.width = Math.round(img.width * scale);
          canvas.height = Math.round(img.height * scale);
          canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
          receiptImageData = canvas.toDataURL("image/jpeg", 0.65);
          const lbl = document.getElementById("ordReceiptFileLabel");
          if (lbl) lbl.textContent = "✅ تم إرفاق صورة الإيصال";
        };
        img.src = ev.target.result;
      };
      reader.readAsDataURL(file);
    };
  }

  document.getElementById("submitOrderBtn").onclick = async () => {
    if (!requireVerifiedUser()) return;
    const prod = document.getElementById("ordProduct").value.trim();
    const rec = document.getElementById("ordReceipt").value.trim();
    if (!prod || !rec) return alert("أدخل اسم المنتج ورقم الإيصال.");
    await addDoc(collection(db, "orders"), {
      userEmail: state.currentUser.email,
      productName: prod,
      receipt: rec,
      receiptImage: receiptImageData || "",
      status: "قيد المراجعة",
      createdAt: Date.now()
    });
    document.getElementById("ordProduct").value = "";
    document.getElementById("ordReceipt").value = "";
    if (recFileEl) recFileEl.value = "";
    receiptImageData = "";
    const lbl = document.getElementById("ordReceiptFileLabel");
    if (lbl) lbl.textContent = "إرفاق صورة الإيصال (اختياري)";
    showToast("تم إرسال الإيصال للمراجعة");
  };

  renderCart();
}

window.AMH_CART = { addToCart, renderCart, renderMyOrders };
