const nodemailer = require("nodemailer");

function escHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function getOriginFromReq(req) {
  const host = req?.headers?.["x-forwarded-host"] || req?.headers?.host || "";
  if (!host) return "";
  const proto = req?.headers?.["x-forwarded-proto"] || "https";
  return `${proto}://${host}`;
}

function buildHeaderBlock({ safeStore, title, logoUrl }) {
  const logoHtml = logoUrl
    ? `<img src="${escHtml(logoUrl)}" alt="${safeStore}" width="64" height="64" style="display:block;margin:0 auto 10px;border-radius:16px;border:3px solid #ffffff;box-shadow:0 6px 16px rgba(45,30,95,0.22);" />`
    : `<div style="display:inline-block;background:#2d1e5f;color:#ffd166;font-weight:800;font-size:18px;padding:8px 18px;border-radius:12px;letter-spacing:1px;margin-bottom:8px;">AMH</div>`;
  return `
    <tr>
      <td style="background:linear-gradient(135deg,#ffd166 0%,#ff6b4a 100%);padding:26px 24px;text-align:center;">
        ${logoHtml}
        <div style="color:#2d1e5f;font-size:20px;font-weight:800;margin:0;">${title}</div>
        <div style="color:#2d1e5f;opacity:0.85;font-size:13px;font-weight:600;margin-top:4px;">${safeStore} • منتجات رقمية فورية</div>
      </td>
    </tr>`;
}

function buildOtpHtml({ storeName, name, code, logoUrl }) {
  const safeStore = escHtml(storeName || "متجر AMH");
  const safeName = escHtml(name || "عميلنا العزيز");
  const safeCode = escHtml(code);
  return `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head><meta charset="UTF-8" /></head>
<body style="margin:0;padding:24px;background:#fff7ed;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Tahoma,sans-serif;color:#0f172a;">
  <table width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;margin:0 auto;background:#ffffff;border:1px solid #fed7aa;border-radius:18px;overflow:hidden;box-shadow:0 8px 24px rgba(15,23,42,0.06);">
    ${buildHeaderBlock({ safeStore, title: "رمز توثيق حسابك", logoUrl })}
    <tr>
      <td style="padding:28px 26px;text-align:right;line-height:1.75;">
        <p style="margin:0 0 10px;font-size:16px;font-weight:700;color:#2d1e5f;">أهلاً بك يا ${safeName}،</p>
        <p style="margin:0 0 20px;font-size:14px;color:#475569;">شكراً لتسجيلك في <strong>${safeStore}</strong>. لإكمال تفعيل حسابك بأمان، أدخل رمز التحقق المكوّن من 6 أرقام داخل المتجر:</p>
        <div style="background:#fffbeb;border:2px dashed #ff6b4a;border-radius:14px;padding:20px;text-align:center;margin:0 0 20px;">
          <div style="font-size:12px;color:#9a3412;font-weight:700;margin-bottom:8px;">رمز التحقق الخاص بك</div>
          <span style="font-size:34px;font-weight:800;letter-spacing:10px;color:#2d1e5f;font-family:monospace;direction:ltr;display:inline-block;">${safeCode}</span>
        </div>
        <p style="margin:0;font-size:12px;color:#64748b;">صلاحية هذا الرمز 15 دقيقة فقط. إذا لم تقم بإنشاء حساب في ${safeStore}، يمكنك تجاهل هذه الرسالة بأمان.</p>
      </td>
    </tr>
    <tr>
      <td style="background:#f8fafc;border-top:1px solid #e5e7eb;padding:14px 24px;text-align:center;font-size:12px;color:#64748b;">
        ${safeStore} • دفع آمن وتسليم رقمي فوري
      </td>
    </tr>
  </table>
</body>
</html>`;
}

function buildDeliveryHtml({ storeName, customerName, productName, receipt, deliveryLink, logoUrl }) {
  const safeStore = escHtml(storeName || "متجر AMH");
  const safeName = escHtml(customerName || "عميلنا العزيز");
  const safeProd = escHtml(productName || "المنتج الرقمي");
  const safeRec = escHtml(receipt || "—");
  const rawDel = String(deliveryLink || "").trim();
  const isKey = rawDel.startsWith("KEY:");
  const keyVal = isKey ? escHtml(rawDel.slice(4).trim()) : "";
  const urlVal = !isKey && /^https?:\/\//i.test(rawDel) ? rawDel : "";

  const deliveryBlock = isKey
    ? `<div style="background:#ecfdf5;border:2px dashed #059669;border-radius:14px;padding:18px;text-align:center;margin:18px 0;">
         <div style="font-size:12px;color:#065f46;font-weight:700;margin-bottom:6px;">كود التفعيل الخاص بك</div>
         <div style="font-size:24px;font-weight:800;color:#059669;font-family:monospace;direction:ltr;">${keyVal}</div>
       </div>`
    : urlVal
      ? `<div style="text-align:center;margin:22px 0;">
           <a href="${escHtml(urlVal)}" style="display:inline-block;background:#2d1e5f;color:#ffd166;text-decoration:none;font-weight:800;font-size:15px;padding:13px 28px;border-radius:12px;">تحميل / فتح المنتج الآن</a>
         </div>`
      : `<p style="font-size:14px;color:#059669;font-weight:700;">تم اعتماد طلبك، ويمكنك الوصول إليه في أي وقت من قسم «طلباتي» داخل المتجر.</p>`;

  return `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head><meta charset="UTF-8" /></head>
<body style="margin:0;padding:24px;background:#fff7ed;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Tahoma,sans-serif;color:#0f172a;">
  <table width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;margin:0 auto;background:#ffffff;border:1px solid #fed7aa;border-radius:18px;overflow:hidden;box-shadow:0 8px 24px rgba(15,23,42,0.06);">
    ${buildHeaderBlock({ safeStore, title: "تم تسليم طلبك بنجاح", logoUrl })}
    <tr>
      <td style="padding:28px 26px;text-align:right;line-height:1.75;">
        <p style="margin:0 0 10px;font-size:16px;font-weight:700;color:#2d1e5f;">أهلاً ${safeName}،</p>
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

function buildGiftHtml({ storeName, senderName, recipientName, productName, giftMessage, deliveryLink, logoUrl }) {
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
    ? `<div style="background:#ecfdf5;border:2px dashed #059669;border-radius:14px;padding:18px;text-align:center;margin:18px 0;">
         <div style="font-size:12px;color:#065f46;font-weight:700;margin-bottom:6px;">كود التفعيل الخاص بهديتك</div>
         <div style="font-size:24px;font-weight:800;color:#059669;font-family:monospace;direction:ltr;">${keyVal}</div>
       </div>`
    : urlVal
      ? `<div style="text-align:center;margin:22px 0;">
           <a href="${escHtml(urlVal)}" style="display:inline-block;background:#ff6b4a;color:#ffffff;text-decoration:none;font-weight:800;font-size:15px;padding:13px 28px;border-radius:12px;">افتح واستلم هديتك الآن</a>
         </div>`
      : `<p style="font-size:14px;color:#059669;font-weight:700;">هديتك جاهزة للاستخدام الآن!</p>`;

  return `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head><meta charset="UTF-8" /></head>
<body style="margin:0;padding:24px;background:#fff7ed;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Tahoma,sans-serif;color:#0f172a;">
  <table width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;margin:0 auto;background:#ffffff;border:1px solid #fed7aa;border-radius:18px;overflow:hidden;box-shadow:0 8px 24px rgba(15,23,42,0.06);">
    ${buildHeaderBlock({ safeStore, title: `لديك هدية رقمية من ${safeSender}`, logoUrl })}
    <tr>
      <td style="padding:28px 26px;text-align:right;line-height:1.75;">
        <p style="margin:0 0 10px;font-size:16px;font-weight:700;color:#2d1e5f;">أهلاً ${safeRecip}،</p>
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

  const gmailUser = String(process.env.GMAIL_USER || "").trim();
  const gmailPass = String(process.env.GMAIL_APP_PASSWORD || "").replace(/\s+/g, "");
  const resendKey = String(process.env.RESEND_API_KEY || "").trim();

  if (!(gmailUser && gmailPass) && !resendKey) {
    return res.status(501).json({
      configured: false,
      error: "Email provider not configured (set GMAIL_USER + GMAIL_APP_PASSWORD or RESEND_API_KEY)"
    });
  }

  const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : (req.body || {});
  const {
    type, to, name, customerName, senderName, recipientName,
    giftMessage, code, storeName, productName, receipt, deliveryLink
  } = body;

  if (!to || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) {
    return res.status(400).json({ error: "Invalid recipient email" });
  }

  const origin = getOriginFromReq(req);
  const logoUrl = origin ? `${origin}/logo.png` : "";
  const brandName = storeName || "متجر AMH";

  let subject = "";
  let html = "";
  let text = "";

  if (type === "otp") {
    if (!code) return res.status(400).json({ error: "Missing OTP code" });
    subject = `رمز توثيق حسابك في ${brandName}: ${code}`;
    html = buildOtpHtml({ storeName: brandName, name, code, logoUrl });
    text = `أهلاً ${name || "عميلنا العزيز"}،\n\nرمز توثيق حسابك في ${brandName} هو: ${code}\nصلاحية الرمز 15 دقيقة.\nإذا لم تقم بإنشاء هذا الحساب يمكنك تجاهل الرسالة.`;
  } else if (type === "delivery") {
    subject = `تم تسليم طلبك: ${productName || "منتج رقمي"} — ${brandName}`;
    html = buildDeliveryHtml({ storeName: brandName, customerName, productName, receipt, deliveryLink, logoUrl });
    text = `أهلاً ${customerName || "عميلنا العزيز"}،\n\nتم اعتماد وتسليم طلبك من ${brandName}.\nالمنتج: ${productName || "منتج رقمي"}\nرقم الإيصال: ${receipt || "—"}\n${deliveryLink ? `التسليم: ${deliveryLink}\n` : ""}`;
  } else if (type === "gift") {
    subject = `لديك هدية رقمية من ${senderName || "صديقك"} — ${brandName}`;
    html = buildGiftHtml({ storeName: brandName, senderName, recipientName, productName, giftMessage, deliveryLink, logoUrl });
    text = `أهلاً ${recipientName || "عزيزنا"}،\n\nأرسل لك ${senderName || "صديقك"} هدية رقمية من ${brandName}: ${productName || "منتج رقمي"}.\n${giftMessage ? `رسالة الإهداء: ${giftMessage}\n` : ""}${deliveryLink ? `رابط/كود الاستلام: ${deliveryLink}\n` : ""}`;
  } else {
    return res.status(400).json({ error: "Unknown email type" });
  }

  // 1) الإرسال عبر Gmail App Password (الأولوية إذا تم ضبطه في Vercel)
  if (gmailUser && gmailPass) {
    try {
      const transporter = nodemailer.createTransport({
        service: "gmail",
        auth: { user: gmailUser, pass: gmailPass }
      });
      const info = await transporter.sendMail({
        from: `"${brandName}" <${gmailUser}>`,
        replyTo: process.env.REPLY_TO_EMAIL || gmailUser,
        to,
        subject,
        text,
        html
      });
      return res.status(200).json({ ok: true, provider: "gmail", id: info.messageId || null });
    } catch (err) {
      return res.status(502).json({ ok: false, provider: "gmail", error: err.message || "Gmail send failed" });
    }
  }

  // 2) الإرسال عبر Resend (كخيار بديل إذا كان مفعلاً)
  const fromEmail = process.env.FROM_EMAIL || `${brandName} <onboarding@resend.dev>`;
  try {
    const resp = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${resendKey}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ from: fromEmail, to: [to], subject, text, html })
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      return res.status(502).json({ ok: false, provider: "resend", error: data.message || "Resend API error", details: data });
    }
    return res.status(200).json({ ok: true, provider: "resend", id: data.id || null });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message || "Email send failed" });
  }
};
