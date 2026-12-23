import { nextOpening } from "../../../shared/routing.ts";
import type { TimeWindow } from "../../../shared/types.ts";
import type { LinkRecord } from "../cache/linkCache.ts";

/**
 * Pages a visitor can land on instead of a destination. Rendered on the server
 * without JavaScript, because they are opened from any app on any device.
 */
export type Language = "ar" | "en";
export type Notice = "not_found" | "paused" | "expired" | "used_up" | "unavailable" | "limited" | "too_many";

const NOTICES: Record<Notice, { status: number; en: [string, string]; ar: [string, string] }> = {
  not_found: {
    status: 404,
    en: ["No road here", "This link does not exist, or its owner deleted it. Check the address for a typing mistake."],
    ar: ["لا طريق هنا", "هذا الرابط غير موجود أو حذفه صاحبه. تأكد من كتابة العنوان."],
  },
  paused: {
    status: 403,
    en: ["Closed for now", "The owner has paused this link. It may open again later."],
    ar: ["مغلق مؤقتاً", "أوقف صاحب الرابط هذا الرابط، وقد يفتحه لاحقاً."],
  },
  expired: {
    status: 410,
    en: ["This link has expired", "Its end date has passed. Ask whoever sent it for a new one."],
    ar: ["انتهت صلاحية الرابط", "مضى تاريخ انتهائه. اطلب رابطاً جديداً ممن أرسله إليك."],
  },
  used_up: {
    status: 410,
    en: ["This link has been used", "It reached the number of visits its owner allowed."],
    ar: ["استُخدم هذا الرابط", "وصل إلى عدد الزيارات الذي حدده صاحبه."],
  },
  unavailable: {
    status: 503,
    en: ["We cannot open this link right now", "The problem is on our side. Try again in a minute."],
    ar: ["لا يمكن فتح الرابط الآن", "المشكلة من جهتنا. حاول مرة أخرى بعد دقيقة."],
  },
  limited: {
    status: 200,
    en: ["A link with limited visits", "Open it in a browser to continue."],
    ar: ["رابط بعدد زيارات محدود", "افتحه في المتصفح للمتابعة."],
  },
  too_many: {
    status: 429,
    en: ["Too many attempts", "Wait ten minutes, then try the password again."],
    ar: ["محاولات كثيرة", "انتظر عشر دقائق ثم أعد إدخال كلمة المرور."],
  },
};

const TEXT = {
  en: {
    home: "Make a short link with Wasla",
    locked: "This link needs a password",
    lockedHint: "Enter the password you received with the link.",
    wrong: "That password is not right. Check it and try again.",
    password: "Password",
    open: "Open link",
    preview: "This link leads to",
    previewPrivate: "A private destination",
    previewOther: "Depending on your device, language or the time, it may lead to one of these instead:",
    previewLocked: "You will see where this link leads after you enter its password.",
    previewLimited: "This link allows a limited number of visits. You will see where it leads when you open it.",
    proceed: "Continue",
  },
  ar: {
    home: "اختصر رابطاً مع وصلة",
    locked: "هذا الرابط محمي بكلمة مرور",
    lockedHint: "أدخل كلمة المرور التي وصلتك مع الرابط.",
    wrong: "كلمة المرور غير صحيحة. تأكد منها وحاول مرة أخرى.",
    password: "كلمة المرور",
    open: "فتح الرابط",
    preview: "يقود هذا الرابط إلى",
    previewPrivate: "وجهة غير معلنة",
    previewOther: "وقد يقودك إلى إحدى هذه الوجهات حسب جهازك أو لغتك أو الوقت:",
    previewLocked: "ستعرف وجهة هذا الرابط بعد إدخال كلمة المرور.",
    previewLimited: "لهذا الرابط عدد زيارات محدود، وستعرف وجهته عندما تفتحه.",
    proceed: "متابعة",
  },
} as const;

const escape = (value: string) =>
  value.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]!);

function layout(language: Language, title: string, body: string, tone: "route" | "closed" = "route"): string {
  return `<!doctype html>
<html lang="${language}" dir="${language === "ar" ? "rtl" : "ltr"}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="only light">
<meta name="robots" content="noindex">
<title>${escape(title)} | Wasla</title>
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="stylesheet" href="/fonts/fonts.css">
<link rel="stylesheet" href="/pages.css">
</head>
<body>
<main class="sign ${tone}">
${body}
</main>
<a class="home" href="/">${TEXT[language].home}</a>
</body>
</html>`;
}

export function noticePage(notice: Notice, language: Language): { status: number; html: string } {
  const { status, [language]: [title, text] } = NOTICES[notice];
  return { status, html: layout(language, title, `<h1>${title}</h1>\n<p>${text}</p>`, "closed") };
}

/** Names the weekday and the time zone, because the visitor may be in another one where it is already tomorrow. */
export function closedPage(hours: TimeWindow, now: Date, language: Language): { status: number; html: string } {
  const { inDays, day, clock } = nextOpening(hours, now);
  const locale = language === "ar" ? "ar-u-nu-latn" : "en-GB";
  // 4 January 1970 was a Sunday.
  const weekday = new Intl.DateTimeFormat(locale, { weekday: "long", timeZone: "UTC" }).format(Date.UTC(1970, 0, 4 + day));
  const zone = new Intl.DateTimeFormat(locale, { timeZone: hours.timeZone, timeZoneName: "long" })
    .formatToParts(now).find((part) => part.type === "timeZoneName")!.value;
  const [title, text] = language === "ar"
    ? ["مغلق الآن", `يفتح هذا الرابط يوم ${weekday}${inDays === 7 ? " القادم" : ""} الساعة ${clock} (${zone}).`]
    : ["Closed right now", `This link opens ${inDays === 7 ? "next" : "on"} ${weekday} at ${clock} (${zone}).`];
  return { status: 403, html: layout(language, title!, `<h1>${title}</h1>\n<p>${escape(text!)}</p>`, "closed") };
}

export function passwordPage(slug: string, language: Language, wrong: boolean): string {
  const t = TEXT[language];
  return layout(
    language,
    t.locked,
    `<h1>${t.locked}</h1>
<form method="post" action="/${encodeURIComponent(slug)}/unlock">
<label for="password">${t.password}</label>
<input id="password" name="password" type="password" required autofocus autocomplete="off" maxlength="200" aria-describedby="hint"${wrong ? ' aria-invalid="true"' : ""}>
<p id="hint"${wrong ? ' class="wrong" role="alert"' : ""}>${wrong ? t.wrong : t.lockedHint}</p>
<button>${t.open}</button>
</form>`,
  );
}

export function previewPage(slug: string, record: LinkRecord, language: Language): string {
  const t = TEXT[language];
  const others = [...new Set(record.rules.map((rule) => rule.to))].filter((to) => to !== record.destination);
  const destination = (url: string) => `<bdi class="destination" dir="ltr">${escape(url)}</bdi>`;
  // Showing where a limited link goes would be a visit that is never counted.
  const hidden = record.hasPassword ? t.previewLocked : record.maxClicks !== null ? t.previewLimited : null;
  const body = hidden
    ? `<p>${hidden}</p>`
    : `${destination(record.destination)}${
        others.length ? `\n<p>${t.previewOther}</p>\n<ul>${others.map((to) => `<li>${destination(to)}</li>`).join("")}</ul>` : ""
      }`;
  const title = hidden ? t.previewPrivate : t.preview;
  return layout(
    language,
    title,
    `<h1>${title}</h1>\n${body}\n<a class="button" rel="nofollow" href="/${encodeURIComponent(slug)}">${t.proceed}</a>`,
  );
}
