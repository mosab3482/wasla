import type { Email } from "../lib/mail.ts";
import type { Language } from "../redirect/pages.ts";

const TEXT = {
  en: {
    subject: "Set a new Wasla password",
    lead: "Someone, hopefully you, asked to reset the password of your Wasla account. Use this link to choose a new one:",
    button: "Choose a new password",
    terms: "The link works once, for one hour. Setting a new password signs out every device and ends the API keys of the account.",
    ignore: "If it was not you, ignore this message. Your password stays as it is.",
    copy: "If the button does not work, copy this address into your browser:",
  },
  ar: {
    subject: "تعيين كلمة مرور جديدة في وصلة",
    lead: "طلب أحدهم، ونرجو أن يكون أنت، إعادة تعيين كلمة المرور لحسابك في وصلة. اختر كلمة جديدة من هذا الرابط:",
    button: "اختيار كلمة مرور جديدة",
    terms: "يعمل الرابط مرة واحدة خلال ساعة. وعند تعيين كلمة جديدة يُسجَّل الخروج من كل الأجهزة وتتوقف مفاتيح API الخاصة بالحساب.",
    ignore: "إن لم تطلب ذلك فتجاهل هذه الرسالة، وستبقى كلمة مرورك كما هي.",
    copy: "إن لم يعمل الزر فانسخ هذا العنوان إلى المتصفح:",
  },
} as const;

/** `link` is made by this server and holds nothing that needs escaping. Mail apps ignore style sheets, so styles are inline. */
export function resetEmail(to: string, link: string, language: Language): Email {
  const t = TEXT[language];
  const dir = language === "ar" ? "rtl" : "ltr";
  return {
    to,
    subject: t.subject,
    text: `${t.lead}\n\n${link}\n\n${t.terms}\n\n${t.ignore}\n`,
    html: `<!doctype html>
<html lang="${language}" dir="${dir}">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="only light"><title>${t.subject}</title></head>
<body style="margin:0;padding:24px 12px;background:#eef1f0">
<div dir="${dir}" style="max-width:520px;margin:0 auto;padding:32px;border-radius:18px;background:#ffffff;color:#15201c;font:16px/1.7 system-ui,'Segoe UI',Tahoma,Arial,sans-serif">
<p style="margin:0 0 20px;font-size:20px;font-weight:700;color:#00674b">Wasla وصلة</p>
<p style="margin:0 0 24px">${t.lead}</p>
<p style="margin:0 0 24px"><a href="${link}" style="display:inline-block;padding:13px 24px;border-radius:12px;background:#00674b;color:#ffffff;font-weight:700;text-decoration:none">${t.button}</a></p>
<p style="margin:0 0 12px">${t.terms}</p>
<p style="margin:0 0 24px">${t.ignore}</p>
<p style="margin:0;padding-top:16px;border-top:1px solid #d5dcd9;font-size:13px;color:#51605a">${t.copy}<br><span dir="ltr" style="word-break:break-all">${link}</span></p>
</div>
</body>
</html>`,
  };
}
