"use client";

import { useEffect, useState, type ReactNode } from "react";
import { useT } from "../i18n";
import { GuideVideoPlayer } from "../guideVideo";

type Dialect = "ar" | "da";

/** A button exactly as the agent sees it in the platform (translated to the language they chose). */
function useB() {
  const t = useT();
  return {
    B: (label: string, primary = false) => <span className={`gbtn${primary ? " primary" : ""}`}>{t(label)}</span>,
    T: (label: string) => <b className="gtab">{t(label)}</b>,
  };
}

interface Step { icon: string; title: Record<Dialect, string>; body: Record<Dialect, ReactNode>; tip?: Record<Dialect, ReactNode>; warn?: Record<Dialect, ReactNode> }

export default function GuidePage() {
  const t = useT();
  const { B, T } = useB();
  const [d, setD] = useState<Dialect>("da");
  useEffect(() => { try { const v = localStorage.getItem("guide-dialect"); if (v === "ar" || v === "da") setD(v); } catch {} }, []);
  const pick = (v: Dialect) => { setD(v); try { localStorage.setItem("guide-dialect", v); } catch {} };

  const steps: Step[] = [
    {
      icon: "🔑",
      title: { ar: "الدخول إلى المنصة", da: "الدخول للمنصة" },
      body: {
        ar: <>افتح رابط المنصة واكتب <b>اسم المستخدم</b> و<b>كلمة المرور</b> اللذين أعطاك إياهما المدير، ثم اضغط {B("Log in", true)}. يمكنك تغيير لغة المنصة من القائمة في الأعلى (العربية، Français، English).</>,
        da: <>حل الرابط ديال المنصة، كتب <b>اسم المستخدم</b> و<b>كلمة السر</b> اللي عطاك الأدمين، وضغط {B("Log in", true)}. تقدر تبدل اللغة من الفوق (العربية، Français، English).</>,
      },
    },
    {
      icon: "🎬",
      title: { ar: "رفع فيديو جديد", da: "رفع فيديو جديد" },
      body: {
        ar: <>
          <ol>
            <li>اضغط على تبويب {T("Muse remakes")}.</li>
            <li>اضغط على {B("Choose the video")} واختر فيديو الوصفة الأصلي (فيديو ناجح).</li>
            <li>اختر <b>{t("Country")}</b>: بلد الصفحة التي ستنشر فيها (بولندا، أمريكا…).</li>
            <li>في <b>{t("Recipe description (paste the original caption)")}</b> الصق نص الوصفة الأصلي (المكونات والكميات).</li>
            <li>إذا كان للوصفة موقع، الصق الرابط في <b>{t("Recipe website link (optional)")}</b>.</li>
            <li>اضغط {B("Upload and plan", true)}.</li>
          </ol>
        </>,
        da: <>
          <ol>
            <li>ضغط على {T("Muse remakes")}.</li>
            <li>ضغط {B("Choose the video")} وختار الفيديو الأصلي ديال الوصفة (فيديو ناجح).</li>
            <li>ختار <b>{t("Country")}</b>: البلاد ديال الصفحة اللي غادي تنشر فيها (بولونيا، ميريكان…).</li>
            <li>فـ <b>{t("Recipe description (paste the original caption)")}</b> لصق النص ديال الوصفة (المكونات والكميات).</li>
            <li>إلا كان عندها موقع، لصق الرابط فـ <b>{t("Recipe website link (optional)")}</b>.</li>
            <li>ضغط {B("Upload and plan", true)}.</li>
          </ol>
        </>,
      },
      tip: {
        ar: <>كلما كانت الوصفة الأصلية كاملة (مكونات + كميات)، كانت النتيجة أفضل.</>,
        da: <>كلما كانت الوصفة كاملة (المكونات والكميات)، كلما خرجات النتيجة أحسن.</>,
      },
    },
    {
      icon: "🟠",
      title: { ar: "الزر البرتقالي في الأسفل", da: "البوطونة الليمونية لتحت" },
      body: {
        ar: <>في صفحة الفيديو يوجد دائمًا <b>زر برتقالي كبير في الأسفل</b> يخبرك بالخطوة التالية. اضغط عليه في كل مرة وانتظر حتى تنتهي الخطوة. في الأعلى ترى 5 خطوات: الخطة ← الصورة ← الفيديو ← الصوت ← النشر. الخطوة الخضراء ✅ انتهت، والبرتقالية هي الحالية.</>,
        da: <>فصفحة الفيديو ديما كاينة <b>بوطونة ليمونية كبيرة لتحت</b> كتقول ليك شنو الخطوة الجاية. ضغط عليها كل مرة وتسنى حتى تكمل. لفوق كاينين 5 ديال المراحل: الخطة ← الصورة ← الفيديو ← الصوت ← النشر. الخضرا ✅ كملات، والليمونية هي اللي دابا.</>,
      },
      tip: {
        ar: <>الصفحة تتحدّث وحدها. يمكنك إغلاقها والرجوع لاحقًا، العمل يستمر.</>,
        da: <>الصفحة كتبدل بوحدها. تقدر تسدها وترجع من بعد، الخدمة كتكمل.</>,
      },
    },
    {
      icon: "🧠",
      title: { ar: "1. الخطة (Claude)", da: "1. الخطة (Claude)" },
      body: {
        ar: <>بعد الرفع، يشاهد Claude الفيديو ويكتب الخطة (30 إلى 90 ثانية). لا تحتاج لفعل شيء، فقط انتظر.</>,
        da: <>من بعد الرفع، Claude كيشوف الفيديو وكيكتب الخطة (30 حتى 90 ثانية). ما دير والو، غير تسنى.</>,
      },
    },
    {
      icon: "🖼️",
      title: { ar: "2. الصورة المرجعية", da: "2. الصورة المرجعية" },
      body: {
        ar: <>اضغط {B("Generate the image", true)} (حوالي دقيقة). انظر إلى الصورة: يجب أن تشبه بداية الفيديو الأصلي (نفس الطبق ونفس المكان). إذا لم تعجبك اضغط {B("Generate again")}، أو ارفع صورتك بـ {B("Upload my own image")}.</>,
        da: <>ضغط {B("Generate the image", true)} (تقريبًا دقيقة). شوف الصورة: خاصها تشبه البداية ديال الفيديو الأصلي (نفس الطبق ونفس البلاصة). إلا ما عجباتكش ضغط {B("Generate again")}، ولا رفع صورتك بـ {B("Upload my own image")}.</>,
      },
    },
    {
      icon: "🎥",
      title: { ar: "3. الفيديو", da: "3. الفيديو" },
      body: {
        ar: <>اضغط {B("Generate the video", true)}. يأخذ من 3 إلى 10 دقائق. شاهد الفيديو كاملًا: هل الطبق هو نفسه؟ هل توجد يد غريبة أو قفزة في الخلفية؟ إذا كان فيه خطأ اضغط {B("Generate again")}.</>,
        da: <>ضغط {B("Generate the video", true)}. كياخد من 3 حتى 10 دقايق. شوف الفيديو كامل: واش الطبق هو هو؟ واش كاينة شي يد غريبة ولا الخلفية كتنقز؟ إلا كان فيه غلط ضغط {B("Generate again")}.</>,
      },
    },
    {
      icon: "🎙️",
      title: { ar: "4. الصوت والترجمة على الفيديو", da: "4. الصوت والكتابة على الفيديو" },
      body: {
        ar: <>اختر الصوت من القائمة 🎙، واختر مكان الكتابة: {B("No captions")} {B("Top")} {B("Middle")} {B("Bottom")} (الأفضل: أعلى، حتى لا تغطي الطعام). ثم اضغط {B("Add the voice", true)}. يظهر «الفيديو النهائي». يمكنك تحميله بـ {B("Download MP4")}.</>,
        da: <>ختار الصوت من القائمة 🎙، وختار فين تبان الكتابة: {B("No captions")} {B("Top")} {B("Middle")} {B("Bottom")} (الأحسن: لفوق، باش ما تغطيش الماكلة). من بعد ضغط {B("Add the voice", true)}. كيبان «الفيديو النهائي»، وتقدر تحملو بـ {B("Download MP4")}.</>,
      },
      tip: {
        ar: <>تغيير مكان الكتابة لا يعيد الصوت، يعيد فقط تركيب الفيديو.</>,
        da: <>إلا بدلتي بلاصة الكتابة، الصوت ما كيتعاودش، غير الفيديو كيتركب من جديد.</>,
      },
    },
    {
      icon: "🌐",
      title: { ar: "5. نشر الوصفة في الموقع", da: "5. نشر الوصفة فالموقع" },
      body: {
        ar: <>في قسم {T("Post on Facebook")}، الخطوة 1: اضغط {B("Publish to the website", true)}. تُنشر الوصفة في موقعك مع الصورة المرجعية كصورة رئيسية، ويُحفظ رابطها تلقائيًا.</>,
        da: <>فـ {T("Post on Facebook")}، الخطوة 1: ضغط {B("Publish to the website", true)}. الوصفة كتنشر فالموقع ديالك مع الصورة المرجعية كصورة رئيسية، والرابط ديالها كيتحفظ بوحدو.</>,
      },
    },
    {
      icon: "📤",
      title: { ar: "6. النشر في صفحة فيسبوك", da: "6. النشر فصفحة فيسبوك" },
      body: {
        ar: <>
          <ol>
            <li>في {T("Mark on which Facebook page you posted it")} اختر الصفحة من {B("Choose the page")}. الصفحات التي فيها ⓕ مربوطة بفيسبوك.</li>
            <li>اختر {B("Post automatically")}.</li>
            <li>اترك الوقت فارغًا للنشر في أقرب وقت، أو اختر يومًا وساعة.</li>
            <li>اضغط {B("Schedule the post", true)}.</li>
          </ol>
          تنشر المنصة الفيديو النهائي مع الوصف، وتضيف تعليق المكونات تحته، وتراقب المشاهدات كل ساعة. عندما ينجح الريل، يُضاف رابط الوصفة إلى التعليق.
        </>,
        da: <>
          <ol>
            <li>فـ {T("Mark on which Facebook page you posted it")} ختار الصفحة من {B("Choose the page")}. الصفحات اللي فيهم ⓕ مربوطين بفيسبوك.</li>
            <li>ختار {B("Post automatically")}.</li>
            <li>خلي الوقت خاوي باش ينشر دغيا، ولا ختار نهار وساعة.</li>
            <li>ضغط {B("Schedule the post", true)}.</li>
          </ol>
          المنصة كتنشر الفيديو النهائي مع الوصف، كتزيد الكومنتير ديال المكونات تحتو، وكتشوف المشاهدات كل ساعة. ملي الريل كينجح، رابط الوصفة كيتزاد فالكومنتير.
        </>,
      },
      tip: {
        ar: <>إذا نشرت الفيديو بنفسك من هاتفك، اختر {B("I posted it myself")}، الصق رابط الريل، ثم اضغط {B("Mark as posted", true)}. انسخ الوصف بـ {B("Copy description")} والتعليق بـ {B("Copy comment")}.</>,
        da: <>إلا نشرتي الفيديو بيدك من التيليفون، ختار {B("I posted it myself")}، لصق الرابط ديال الريل، وضغط {B("Mark as posted", true)}. نسخ الوصف بـ {B("Copy description")} والكومنتير بـ {B("Copy comment")}.</>,
      },
    },
    {
      icon: "⚠️",
      title: { ar: "تنبيه «تكرار محتمل»", da: "إلا بان «تكرار محتمل»" },
      body: {
        ar: <>إذا ظهرت رسالة {T("Possible duplicate")}، فهذا يعني أن هذا الريل (أو نفس الفيديو الأصلي) منشور من قبل في صفحة أخرى، أو أن الصفحة لبلد آخر. اضغط {B("Cancel")} وأخبر المدير. لا تضغط «حفظ على أي حال» إلا إذا طلب منك المدير ذلك.</>,
        da: <>إلا بان ليك {T("Possible duplicate")}، معناه هاد الريل (ولا نفس الفيديو الأصلي) تنشر من قبل فشي صفحة أخرى، ولا الصفحة ديال بلاد أخرى. ضغط {B("Cancel")} وعلم الأدمين. ما تضغطش «احفظ على أي حال» حتى يقول ليك الأدمين.</>,
      },
      warn: {
        ar: <>نفس الريل في صفحتين = خطر على الصفحات.</>,
        da: <>نفس الريل فجوج صفحات = خطر على الصفحات.</>,
      },
    },
    {
      icon: "📊",
      title: { ar: "لوحة التحكم", da: "لوحة التحكم" },
      body: {
        ar: <>في {T("Dashboard")} ترى كل الريلز الخاصة بك: بلدها، حالتها (⏳ قيد الإنجاز، ✅ جاهز، 🕒 مجدول، 📤 منشور، 🔥 ناجح) والصفحات المنشورة فيها مع عدد المشاهدات. ابحث عن طبق قبل أن تبدأ، حتى لا تصنع نفس الوصفة مرتين.</>,
        da: <>فـ {T("Dashboard")} كتشوف كل الريلز ديالك: البلاد ديالهم، الحالة (⏳ كيتصاوب، ✅ واجد، 🕒 مجدول، 📤 منشور، 🔥 ناجح)، والصفحات اللي تنشرو فيهم مع عدد المشاهدات. قلب على الطبق قبل ما تبدا، باش ما تعاودش نفس الوصفة جوج مرات.</>,
      },
    },
    {
      icon: "🛠️",
      title: { ar: "إذا ظهر خطأ", da: "إلا بان شي خطأ" },
      body: {
        ar: <>
          <ul>
            <li><b>مربع أحمر</b> فوق الصفحة: اضغط على نفس الزر مرة أخرى (مثلًا {B("Generate again")} أو {B("Make the voice again")}).</li>
            <li><b>❌ فشل النشر</b> في فيسبوك: اضغط {B("Try again")}.</li>
            <li>إذا كانت الخطة خاطئة: افتح {T("Details: plan, prompts, recipe")}، صحح الوصفة واضغط {B("Re-plan with Claude")}.</li>
            <li>إذا تكرر الخطأ: التقط صورة للشاشة وأرسلها للمدير.</li>
          </ul>
        </>,
        da: <>
          <ul>
            <li><b>مربع حمر</b> لفوق: عاود ضغط نفس البوطونة (مثلًا {B("Generate again")} ولا {B("Make the voice again")}).</li>
            <li><b>❌ النشر فشل</b> فـ فيسبوك: ضغط {B("Try again")}.</li>
            <li>إلا كانت الخطة غالطة: حل {T("Details: plan, prompts, recipe")}، صلح الوصفة وضغط {B("Re-plan with Claude")}.</li>
            <li>إلا عاود الخطأ: دير سكرين شوت وصيفطو للأدمين.</li>
          </ul>
        </>,
      },
    },
  ];

  const rules: Record<Dialect, string[]> = {
    ar: [
      "ريل واحد = صفحة واحدة. لا تنشر نفس الفيديو في صفحتين.",
      "اختر دائمًا الصفحة التي بلدها مثل بلد الوصفة.",
      "شاهد الفيديو كاملًا قبل النشر. إذا كان فيه خطأ، أعد توليده.",
      "لا تغيّر الأوصاف (prompts) في «التفاصيل» إلا إذا طلب منك المدير.",
      "إذا لم تكن تريد نشر فيديو، اضغط «تجاوز» حتى لا يبقى في العمل.",
    ],
    da: [
      "ريل واحد = صفحة وحدة. ما تنشرش نفس الفيديو فجوج صفحات.",
      "ديما ختار الصفحة اللي البلاد ديالها بحال البلاد ديال الوصفة.",
      "شوف الفيديو كامل قبل ما تنشر. إلا فيه غلط، عاودو.",
      "ما تبدلش الأوصاف (prompts) فـ «التفاصيل» حتى يقول ليك الأدمين.",
      "إلا ما بغيتيش تنشر شي فيديو، ضغط «تجاوز» باش ما يبقاش فالخدمة.",
    ],
  };

  return (
    <div className="guide" dir="rtl" lang="ar">
      <div className="row between" style={{ alignItems: "center", gap: 12 }}>
        <h1>📖 {d === "ar" ? "دليل استعمال المنصة" : "كيفاش تخدم بالمنصة"}</h1>
        <div className="seg" style={{ marginTop: 0, minWidth: 220 }}>
          <button className={d === "da" ? "on" : ""} onClick={() => pick("da")}>الدارجة</button>
          <button className={d === "ar" ? "on" : ""} onClick={() => pick("ar")}>العربية</button>
        </div>
      </div>
      <p className="muted">
        {d === "ar"
          ? "من الفيديو الأصلي إلى ريل منشور في فيسبوك، في 6 خطوات. الأزرار مكتوبة كما تظهر لك في المنصة."
          : "من الفيديو الأصلي حتى لريل منشور ففيسبوك، فـ 6 خطوات. البوطونات مكتوبين كيفما كيبانو ليك فالمنصة."}
      </p>
      <section className="panel guide-video">
        <h2>🎬 {d === "ar" ? "فيديو الدليل (دقيقتان)" : "فيديو الدليل (جوج دقايق)"}</h2>
        <GuideVideoPlayer />
      </section>

      <div className="panel quick">
        <h2>⚡ {d === "ar" ? "باختصار" : "بالمختصر"}</h2>
        <div className="flow">
          {[
            ["🎬", d === "ar" ? "ارفع الفيديو" : "رفع الفيديو"],
            ["🟠", d === "ar" ? "اضغط الزر البرتقالي" : "ضغط البوطونة الليمونية"],
            ["🖼️", d === "ar" ? "الصورة" : "الصورة"],
            ["🎥", d === "ar" ? "الفيديو" : "الفيديو"],
            ["🎙️", d === "ar" ? "الصوت" : "الصوت"],
            ["🌐", d === "ar" ? "الموقع" : "الموقع"],
            ["📤", d === "ar" ? "صفحة فيسبوك" : "صفحة فيسبوك"],
          ].map(([i, l], n) => (
            <div key={n} className="flow-step"><span className="fi">{i}</span><span>{l}</span></div>
          ))}
        </div>
      </div>

      <div className="gsteps">
        {steps.map((s, i) => (
          <div key={i} className="panel gstep">
            <div className="gnum">{s.icon}</div>
            <div className="gbody">
              <h2>{s.title[d]}</h2>
              <div className="gtext">{s.body[d]}</div>
              {s.tip && <div className="gtip">💡 {s.tip[d]}</div>}
              {s.warn && <div className="gwarn">⛔ {s.warn[d]}</div>}
            </div>
          </div>
        ))}
      </div>

      <div className="panel grules">
        <h2>✅ {d === "ar" ? "القواعد الذهبية" : "القواعد المهمة"}</h2>
        <ol>{rules[d].map((r, i) => <li key={i}>{r}</li>)}</ol>
      </div>

      <p className="muted small" style={{ textAlign: "center" }}>
        {d === "ar" ? "سؤال؟ تواصل مع المدير." : "عندك سؤال؟ هضر مع الأدمين."} · <a href="/remakes">🎬 {t("Muse remakes")}</a>
      </p>
    </div>
  );
}
