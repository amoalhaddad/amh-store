function escHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function buildOtpHtml({ storeName, name, code }) {
  const safeStore = escHtml(storeName || "متجر AMH");
  const safeName = escHtml(name || "عميلنا العزيز");
  const safeCode = escHtml(code);
  return `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head><meta charset="UTF-8" /></head>
<body style="margin:0;padding:24px;background:#f6f7f9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Tahoma,sans-serif;color:#0f172a;">
  <table width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;margin:0 auto;background:#ffffff;border:1px solid #e5e7eb;border-radius:16px;overflow:hidden;">
    <tr>
      <td style="background:#0f172a;padding:22px 24px;text-align:center;">
        <div style="display:inline-block;background:#ffffff;color:#0f172a;font-weight:800;font-size:15px;padding:6px 14px;border-radius:8px;letter-spacing:1px;">AMH</div>
        <div style="color:#ffffff;font-size:17px;font-weight:700;margin-top:10px;">${safeStore}</div>
      </td>
    </tr>
    <tr>
      <td style="padding:28px 26px;text-align:right;line-height:1.7;">
        <p style="margin:0 0 12px;font-size:15px;font-weight:700;">أهلاً ${safeName}،</p>
        <p style="margin:0 0 20px;font-size:14px;color:#475569;">شكراً لتسجيلك في <strong>${safeStore}</strong>. لإتمام توثيق حسابك، أدخل رمز التحقق التالي داخل المتجر:</p>
        <div style="background:#f1f5f9;border:1px dashed #cbd5e1;border-radius:12px;padding:18px;text-align:center;margin:0 0 20px;">
          <span style="font-size:32px;font-weight:800;letter-spacing:10px;color:#0f172a;font-family:monospace;direction:ltr;display:inline-block;">${safeCode}</span>
        </div>
        <p style="margin:0;font-size:12px;color:#64748b;">ينتهي هذا الرمز خلال 15 دقيقة. إذا لم تقم بإنشاء هذا الحساب، يمكنك تجاهل الرسالة بأمان.</p>
      </td>
    </tr>
    <tr>
      <td style="background:#f8fafc;border-top:1px solid #e5e7eb;padding:14px 24px;text-align:center;font-size:12px;color:#64748b;">
        ${safeStore} • منتجات رقمية فورية
      </td>
    </tr>
  </table>
</body>
</html>`;
}

function buildDeliveryHtml({ storeName, customerName, productName, receipt, deliveryLink }) {
  const safeStore = escHtml(storeName || "متجر AMH");
  const safeName = escHtml(customerName || "عميلنا العزيز");
  const safeProd = escHtml(productName || "المنتج الرقمي");
  const safeRec = escHtml(receipt || "—");
  const rawDel = String(deliveryLink || "").trim();
  const isKey = rawDel.startsWith("KEY:");
  const keyVal = isKey ? escHtml(rawDel.slice(4).trim()) : "";
  const urlVal = !isKey && /^https?:\/\//i.test(rawDel) ? rawDel : "";

  const deliveryBlock = isKey
    ? `<div style="background:#ecfdf5;border:1px dashed #059669;border-radius:12px;padding:16px;text-align:center;margin:18px 0;">
         <div style="font-size:12px;color:#065f46;margin-bottom:6px;">كود التفعيل الخاص بك</div>
         <div style="font-size:22px;font-weight:800;color:#059669;font-family:monospace;direction:ltr;">${keyVal}</div>
       </div>`
    : urlVal
      ? `<div style="text-align:center;margin:22px 0;">
           <a href="${escHtml(urlVal)}" style="display:inline-block;background:#059669;color:#ffffff;text-decoration:none;font-weight:700;font-size:15px;padding:12px 26px;border-radius:10px;">تحميل / فتح المنتج الآن</a>
         </div>`
      : `<p style="font-size:14px;color:#059669;font-weight:700;">تم اعتماد طلبك، ويمكنك الوصول إليه من قسم «طلباتي» داخل المتجر.</p>`;

  return `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head><meta charset="UTF-8" /></head>
<body style="margin:0;padding:24px;background:#f6f7f9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Tahoma,sans-serif;color:#0f172a;">
  <table width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;margin:0 auto;background:#ffffff;border:1px solid #e5e7eb;border-radius:16px;overflow:hidden;">
    <tr>
      <td style="background:#0f172a;padding:22px 24px;text-align:center;">
        <div style="display:inline-block;background:#ffffff;color:#0f172a;font-weight:800;font-size:15px;padding:6px 14px;border-radius:8px;">AMH</div>
        <div style="color:#ffffff;font-size:17px;font-weight:700;margin-top:10px;">تم تسليم طلبك بنجاح</div>
      </td>
    </tr>
    <tr>
      <td style="padding:28px 26px;text-align:right;line-height:1.7;">
        <p style="margin:0 0 10px;font-size:15px;font-weight:700;">أهلاً ${safeName}،</p>
        <p style="margin:0 0 16px;font-size:14px;color:#475569;">يسعدنا إبلاغك بأن طلبك من <strong>${safeStore}</strong> قد تم اعتماده وجاهز للاستخدام الآن.</p>
        <div style="background:#f8fafc;border:1px solid #e5e7eb;border-radius:12px;padding:14px;font-size:13px;">
          <div style="margin-bottom:6px;"><strong>المنتج:</strong> ${safeProd}</div>
          <div><strong>رقم الإيصال:</strong> <span style="direction:ltr;display:inline-block;">${safeRec}</span></div>
        </div>
        ${deliveryBlock}
        <p style="margin:14px 0 0;font-size:12px;color:#64748b;">يمكنك دائماً الرجوع لطلباتك وتحميلها في أي وقت من قسم «طلباتي» داخل المتجر.</p>
      </td>
    </tr>
    <tr>
      <td style="background:#f8fafc;border-top:1px solid #e5e7eb;padding:14px 24px;text-align:center;font-size:12px;color:#64748b;">
        ${safeStore} • شكراً لثقتك بنا
      </td>
    </tr>
  </table>
</body>
</html>`;
}

function buildGiftHtml({ storeName, senderName, recipientName, productName, giftMessage, deliveryLink }) {
  const safeStore = escHtml(storeName || "متجر AMH");
  const safeSender = escHtml(senderName || "صديقك");
  const safeRecip = escHtml(recipientName || "عزيزنا");
  const safeProd = escHtml(productName || "هدية رقمية");
  const safeMsg = escHtml(giftMessage || "");
  const rawDel = String(deliveryLink || "").trim();
  const isKey = rawDel.startsWith("KEY:");
  const keyVal = isKey ? escHtml(rawDel.slice(4).trim()) : "";
  const urlVal = !isKey && /^https?:\/\//i.test(rawDel) ? rawDel : "";

  const deliveryBlock = isKey
    ? `<div style="background:#ecfdf5;border:1px dashed #059669;border-radius:12px;padding:16px;text-align:center;margin:18px 0;">
         <div style="font-size:12px;color:#065f46;margin-bottom:6px;">كود التفعيل الخاص بهديتك</div>
         <div style="font-size:22px;font-weight:800;color:#059669;font-family:monospace;direction:ltr;">${keyVal}</div>
       </div>`
    : urlVal
      ? `<div style="text-align:center;margin:22px 0;">
           <a href="${escHtml(urlVal)}" style="display:inline-block;background:#ff6b4a;color:#ffffff;text-decoration:none;font-weight:700;font-size:15px;padding:13px 28px;border-radius:12px;">🎁 افتح واستلم هديتك الآن</a>
         </div>`
      : `<p style="font-size:14px;color:#059669;font-weight:700;">هديتك جاهزة للاستخدام الآن!</p>`;

  return `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head><meta charset="UTF-8" /></head>
<body style="margin:0;padding:24px;background:#fff7ed;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Tahoma,sans-serif;color:#0f172a;">
  <table width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;margin:0 auto;background:#ffffff;border:1px solid #fed7aa;border-radius:18px;overflow:hidden;">
    <tr>
      <td style="background:linear-gradient(135deg,#ffd166,#ff6b4a);padding:26px 24px;text-align:center;">
        <div style="font-size:34px;margin-bottom:6px;">🎁</div>
        <div style="color:#2d1e5f;font-size:20px;font-weight:800;">لديك هدية رقمية من ${safeSender}!</div>
      </td>
    </tr>
    <tr>
      <td style="padding:28px 26px;text-align:right;line-height:1.75;">
        <p style="margin:0 0 10px;font-size:15px;font-weight:700;">أهلاً ${safeRecip}،</p>
        <p style="margin:0 0 16px;font-size:14px;color:#475569;">أرسل لك <strong>${safeSender}</strong> هدية مميّزة من <strong>${safeStore}</strong>:</p>
        <div style="background:#f8fafc;border:1px solid #e5e7eb;border-radius:12px;padding:14px;font-size:14px;margin-bottom:14px;">
          <div><strong>المنتج المُهدى:</strong> ${safeProd}</div>
          ${safeMsg ? `<div style="margin-top:8px;padding-top:8px;border-top:1px dashed #cbd5e1;color:#334155;"><strong>رسالة الإهداء:</strong> «${safeMsg}»</div>` : ""}
        </div>
        ${deliveryBlock}
      </td>
    </tr>
    <tr>
      <td style="background:#f8fafc;border-top:1px solid #e5e7eb;padding:14px 24px;text-align:center;font-size:12px;color:#64748b;">
        ${safeStore} • منتجات رقمية فورية
      </td>
    </tr>
  </table>
</body>
</html>`;
}

module.exports = async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    return res.status(501).json({ configured: false, error: "RESEND_API_KEY not configured" });
  }

  const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : (req.body || {});
  const { type, to, name, customerName, senderName, recipientName, giftMessage, code, storeName, productName, receipt, deliveryLink } = body;

  if (!to || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) {
    return res.status(400).json({ error: "Invalid recipient email" });
  }

  const fromEmail = process.env.FROM_EMAIL || `${storeName || "متجر AMH"} <onboarding@resend.dev>`;
  let subject = "";
  let html = "";

  if (type === "otp") {
    if (!code) return res.status(400).json({ error: "Missing OTP code" });
    subject = `رمز توثيق حسابك في ${storeName || "متجر AMH"}: ${code}`;
    html = buildOtpHtml({ storeName, name, code });
  } else if (type === "delivery") {
    subject = `تم تسليم طلبك: ${productName || "منتج رقمي"} — ${storeName || "متجر AMH"}`;
    html = buildDeliveryHtml({ storeName, customerName, productName, receipt, deliveryLink });
  } else if (type === "gift") {
    subject = `🎁 لديك هدية رقمية من ${senderName || "صديقك"} — ${storeName || "متجر AMH"}`;
    html = buildGiftHtml({ storeName, senderName, recipientName, productName, giftMessage, deliveryLink });
  } else {
    return res.status(400).json({ error: "Unknown email type" });
  }

  try {
    const resp = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${apiKey}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ from: fromEmail, to: [to], subject, html })
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      return res.status(resp.status).json({ error: data.message || "Email send failed" });
    }
    return res.status(200).json({ ok: true, id: data.id || null });
  } catch (err) {
    return res.status(500).json({ error: err.message || "Internal error" });
  }
};
