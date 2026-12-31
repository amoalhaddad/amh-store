import { db, collection, addDoc, doc, setDoc, onSnapshot, query, orderBy, increment } from "./firebase-config.js";
import { state, showToast, requireVerifiedUser } from "./store.js";

const WHEEL_PRIZES = [
  { label: "خصم 5%", code: "AMH5", discount: 5, points: 10, color: "#1e293b" },
  { label: "25 نقطة", code: null, discount: 0, points: 25, color: "#0f766e" },
  { label: "خصم 10%", code: "AMH10", discount: 10, points: 15, color: "#b45309" },
  { label: "50 نقطة", code: null, discount: 0, points: 50, color: "#1d4ed8" },
  { label: "خصم 15%", code: "AMH15", discount: 15, points: 20, color: "#047857" },
  { label: "حظ أوفر", code: null, discount: 0, points: 5, color: "#334155" }
];

const DEFAULT_POLL_OPTIONS = [
  { id: "opt_law_pack", title: "حزمة ملخصات الأنظمة والاختبارات التفاعلية" },
  { id: "opt_party_v2", title: "إصدار جديد من ألعاب الجمعات الجماعية" },
  { id: "opt_ai_study", title: "بوابة مراجعة ذكية بالبطاقات التفاعلية" }
];

const growthState = {
  points: 0,
  referralCode: "",
  referredBy: new URLSearchParams(window.location.search).get("ref") || "",
  votes: {},
  userVotedOption: localStorage.getItem("amh_poll_vote") || "",
  wheelSpun: localStorage.getItem("amh_wheel_spun") === "1",
  wheelPrize: JSON.parse(localStorage.getItem("amh_wheel_prize") || "null"),
  spinning: false
};

function getRefCodeFromEmail(email) {
  const clean = (email || "AMH").split("@")[0].replace(/[^a-zA-Z0-9]/g, "").toUpperCase().slice(0, 6) || "AMH";
  return `AMH-${clean}`;
}

function drawWheelCanvas() {
  const canvas = document.getElementById("wheelCanvas");
  if (!canvas) return;
  const ctx = canvas.getContext("2d");
  const cx = canvas.width / 2;
  const cy = canvas.height / 2;
  const r = cx - 4;
  const step = (Math.PI * 2) / WHEEL_PRIZES.length;

  ctx.clearRect(0, 0, canvas.width, canvas.height);
  WHEEL_PRIZES.forEach((prize, i) => {
    const start = i * step;
    const end = start + step;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, r, start, end);
    ctx.closePath();
    ctx.fillStyle = prize.color;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = "rgba(248, 250, 252, 0.28)";
    ctx.stroke();

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(start + step / 2);
    ctx.textAlign = "right";
    ctx.fillStyle = "#f8fafc";
    ctx.font = "bold 17px Tajawal, sans-serif";
    ctx.fillText(prize.label, r - 16, 6);
    ctx.restore();
  });

  ctx.beginPath();
  ctx.arc(cx, cy, 22, 0, Math.PI * 2);
  ctx.fillStyle = "#f59e0b";
  ctx.fill();
  ctx.fillStyle = "#070b14";
  ctx.font = "bold 13px Tajawal, sans-serif";
  ctx.textAlign = "center";
  ctx.fillText("AMH", cx, cy + 5);
}

function getTierLabel(pts) {
  if (pts >= 200) return "👑 VIP ذهبي";
  if (pts >= 80) return "🥈 عضو مميز";
  return "🌱 عضو جديد";
}

function renderLoyaltyAndReferralUI() {
  const ptsEl = document.getElementById("loyaltyPointsBadge");
  const tierEl = document.getElementById("loyaltyTierLabel");
  const redeemBtn = document.getElementById("redeemPointsBtn");
  const refBox = document.getElementById("referralLinkBox");
  const copyRefBtn = document.getElementById("copyReferralBtn");
  const refCountEl = document.getElementById("referralCountLabel");

  if (!state.currentUser) {
    if (ptsEl) ptsEl.textContent = "0 نقطة";
    if (tierEl) tierEl.textContent = "سجّل دخولك لحفظ نقاطك ورابط إحالتك";
    if (refBox) refBox.textContent = "سجّل دخولك للحصول على رابط الإحالة الخاص بك.";
    if (redeemBtn) redeemBtn.disabled = true;
    return;
  }

  const myCode = getRefCodeFromEmail(state.currentUser.email);
  growthState.referralCode = myCode;
  const refUrl = `${window.location.origin}${window.location.pathname}?ref=${encodeURIComponent(myCode)}`;

  const myOrdersCount = state.orders.filter(o => o.userEmail === state.currentUser.email && o.status === "مكتمل").length;
  const computedPts = Math.max(growthState.points, myOrdersCount * 25);

  if (ptsEl) ptsEl.textContent = `${computedPts} نقطة`;
  if (tierEl) tierEl.innerHTML = `<span class="vip-tag">${getTierLabel(computedPts)}</span> مشتريات مكتملة: ${myOrdersCount}`;
  if (refBox) refBox.textContent = refUrl;
  if (redeemBtn) redeemBtn.disabled = computedPts < 50;

  const refMatches = state.orders.filter(o => o.referredBy && o.referredBy === myCode).length;
  if (refCountEl) refCountEl.textContent = `إحالات مسجلة: ${refMatches}`;

  if (copyRefBtn) {
    copyRefBtn.onclick = () => {
      navigator.clipboard?.writeText(refUrl);
      showToast("تم نسخ رابط الإحالة الخاص بك");
    };
  }

  if (redeemBtn) {
    redeemBtn.onclick = async () => {
      if (!requireVerifiedUser()) return;
      if (computedPts < 50) return alert("تحتاج 50 نقطة على الأقل لاستبدالها بخصم.");
      state.appliedPromo = { code: "LOYALTY10", discount: 10 };
      const uRef = doc(db, "users", state.currentUser.uid);
      await setDoc(uRef, {
        email: state.currentUser.email,
        referralCode: myCode,
        points: Math.max(0, computedPts - 50),
        updatedAt: Date.now()
      }, { merge: true });
      growthState.points = Math.max(0, computedPts - 50);
      window.AMH_CART?.renderCart();
      renderLoyaltyAndReferralUI();
      showToast("🎉 تم استبدال 50 نقطة بخصم 10% داخل السلة");
    };
  }
}

function renderCommunityPoll() {
  const container = document.getElementById("pollOptionsList");
  if (!container) return;
  const totalVotes = DEFAULT_POLL_OPTIONS.reduce((acc, o) => acc + (growthState.votes[o.id] || 0), 0);
  const totalEl = document.getElementById("pollTotalVotes");
  if (totalEl) totalEl.textContent = `إجمالي الأصوات: ${totalVotes}`;

  container.innerHTML = "";
  DEFAULT_POLL_OPTIONS.forEach(opt => {
    const count = growthState.votes[opt.id] || 0;
    const pct = totalVotes ? Math.round((count / totalVotes) * 100) : 0;
    const isMine = growthState.userVotedOption === opt.id;

    const row = document.createElement("div");
    row.className = "poll-option";
    row.innerHTML = `
      <div style="flex:1;">
        <div style="font-weight:800;font-size:0.9rem;">${opt.title} ${isMine ? '<span style="color:var(--emerald);font-size:0.78rem;">(صوتك)</span>' : ""}</div>
        <div style="font-size:0.78rem;color:var(--muted);">${count} صوت (${pct}%)</div>
        <div class="poll-bar-bg"><div class="poll-bar-fill" style="width:${pct}%;"></div></div>
      </div>
      <button type="button" class="btn ${isMine ? "btn-emerald" : "btn-gold"} vote-btn" style="padding:7px 12px;font-size:0.8rem;">${isMine ? "✓ تم" : "صوّت"}</button>
    `;
    row.querySelector(".vote-btn").onclick = async () => {
      if (growthState.userVotedOption) {
        return showToast("لقد سجلت صوتك مسبقاً في هذا الاستطلاع");
      }
      try {
        await setDoc(doc(db, "polls", "next_product"), { [opt.id]: increment(1), updatedAt: Date.now() }, { merge: true });
        growthState.userVotedOption = opt.id;
        localStorage.setItem("amh_poll_vote", opt.id);
        renderCommunityPoll();
        showToast("✅ تم تسجيل صوتك بنجاح");
      } catch {
        alert("تعذر تسجيل الصوت، تحقق من قواعد Firestore لمجموعة polls.");
      }
    };
    container.appendChild(row);
  });
}

function initSpinWheel() {
  drawWheelCanvas();
  const spinBtn = document.getElementById("spinWheelBtn");
  const resultEl = document.getElementById("wheelResultText");
  const wheelEl = document.getElementById("wheelCanvas");
  if (!spinBtn || !resultEl || !wheelEl) return;

  if (growthState.wheelPrize) {
    resultEl.innerHTML = growthState.wheelPrize.code
      ? `🎁 جائزتك المحفوظة: <strong>${growthState.wheelPrize.label}</strong> — استخدم الكود <span style="color:var(--gold);">${growthState.wheelPrize.code}</span>`
      : `✨ جائزتك المحفوظة: <strong>${growthState.wheelPrize.label}</strong>`;
  }

  if (growthState.wheelSpun) {
    spinBtn.disabled = true;
    spinBtn.textContent = "تم استخدام المحاولة";
  }

  spinBtn.onclick = async () => {
    if (growthState.spinning || growthState.wheelSpun) return;
    growthState.spinning = true;
    spinBtn.disabled = true;
    spinBtn.textContent = "جاري الدوران...";

    const idx = Math.floor(Math.random() * WHEEL_PRIZES.length);
    const prize = WHEEL_PRIZES[idx];
    const sliceDeg = 360 / WHEEL_PRIZES.length;
    const targetDeg = 1440 + (360 - (idx * sliceDeg + sliceDeg / 2));
    wheelEl.style.transform = `rotate(${targetDeg}deg)`;

    setTimeout(async () => {
      growthState.spinning = false;
      growthState.wheelSpun = true;
      growthState.wheelPrize = prize;
      localStorage.setItem("amh_wheel_spun", "1");
      localStorage.setItem("amh_wheel_prize", JSON.stringify(prize));

      if (prize.code) {
        state.appliedPromo = { code: prize.code, discount: prize.discount };
        window.AMH_CART?.renderCart();
      }

      if (state.currentUser && prize.points > 0) {
        growthState.points += prize.points;
        try {
          await setDoc(doc(db, "users", state.currentUser.uid), {
            email: state.currentUser.email,
            points: increment(prize.points),
            updatedAt: Date.now()
          }, { merge: true });
        } catch {}
      }

      resultEl.innerHTML = prize.code
        ? `🎉 مبروك! ربحت <strong>${prize.label}</strong> وتم تطبيقه تلقائياً في السلة`
        : `🎉 مبروك! أضفنا لك <strong>${prize.points} نقطة</strong>`;
      spinBtn.textContent = "تم استخدام المحاولة";
      renderLoyaltyAndReferralUI();
      showToast(`🎡 ${prize.label}`);
    }, 3500);
  };
}

function attachReferralToOrderSubmit() {
  if (!growthState.referredBy) return;
  const subBtn = document.getElementById("submitOrderBtn");
  if (!subBtn || subBtn.dataset.refWrapped) return;
  subBtn.dataset.refWrapped = "1";
  const prevClick = subBtn.onclick;
  subBtn.onclick = async (e) => {
    if (prevClick) await prevClick(e);
    try {
      await addDoc(collection(db, "referrals_log"), {
        referrerCode: growthState.referredBy,
        buyerEmail: state.currentUser?.email || "guest",
        createdAt: Date.now()
      });
    } catch {}
  };
}

export function initGrowthModule() {
  if (growthState.referredBy) {
    localStorage.setItem("amh_ref_code", growthState.referredBy);
    showToast(`🔗 تم تفعيل كود الإحالة: ${growthState.referredBy}`);
  } else {
    growthState.referredBy = localStorage.getItem("amh_ref_code") || "";
  }

  initSpinWheel();
  renderLoyaltyAndReferralUI();
  renderCommunityPoll();
  attachReferralToOrderSubmit();

  // Subscribe to poll votes
  onSnapshot(doc(db, "polls", "next_product"), (snap) => {
    if (snap.exists()) {
      growthState.votes = snap.data();
      renderCommunityPoll();
    }
  });

  // Subscribe to user loyalty doc when signed in
  let unsubUser = null;
  const bindUserDoc = () => {
    if (unsubUser) { unsubUser(); unsubUser = null; }
    if (!state.currentUser) { renderLoyaltyAndReferralUI(); return; }
    unsubUser = onSnapshot(doc(db, "users", state.currentUser.uid), (snap) => {
      if (snap.exists()) growthState.points = Number(snap.data().points || 0);
      renderLoyaltyAndReferralUI();
    });
  };
  bindUserDoc();
  window.addEventListener("amh:auth-changed", bindUserDoc);
}
