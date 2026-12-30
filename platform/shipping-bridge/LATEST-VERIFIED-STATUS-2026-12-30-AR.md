# الحالة التنفيذية الموثقة — المجد للشحن — 30 ديسمبر 2026

## مرجع الفحص
- المستودع: `loge80491-lang/elmagdplatform`
- الفرع: `work/shipping-rides-parity-20261230`
- أحدث commit تم فحصه: `e700d8ff7526d8d7390a7eddb6653130c4a9125a`
- PR: [#41](https://github.com/loge80491-lang/elmagdplatform/pull/41) — مفتوح، Draft، غير مدمج.
- لم يحدث نشر أو تغيير Production أو Firebase أو Billing ضمن هذا الفحص.

## نتائج CI على أحدث commit
جميع التدفقات التالية مكتملة بنجاح على commit أعلاه:
- Shipping API verification — run `52748372197` (#572).
- WordPress Inbox Static QA — run `52748372188` (#44).
- R90 preflight — run `52748372194` (#914).
- Android Staging Debug APK — run `52748372324` (#467).

اختبار Shipping API شمل التحقق من توقيع webhook الوارد، نافذة الوقت، منع إعادة الحدث، منع تكرار إنشاء شحنة لنفس طلب المتجر، وإنشاء سجل الشحنة والربط وOutbox في معاملة واحدة. كما نجحت اختبارات مخطط قاعدة البيانات والعزل والصلاحيات ودورة الشحنة والمصادقة والعامل الخلفي.

## ملف Android الأحدث
- Artifact: `18240521346`
- الاسم: `elmagdeg-shipping-android-staging-debug`
- الحجم: 3,728,364 bytes
- SHA-256: `71fc0084ce46cbebeb9c110414f1b9b1b94949a59fa046b64eab8e2c4018e34c`
- الصلاحية: 13 يناير 2027.
- [تشغيل البناء #467](https://github.com/loge80491-lang/elmagdplatform/actions/runs/52748372324)

هذا Debug APK؛ نجاح البناء لا يثبت أن PWA أو API منشوران أو متصلان على Staging.

## ما اكتمل في الكود
1. Shipping API مع PostgreSQL migrations معزولة واختبارات CI.
2. دورة الشحن، الإسناد، التتبع، عروض الأسعار، المستندات الخاصة، الاعتراضات، وصندوق الإشعارات الداخلي.
3. عامل Outbox مع إعادة المحاولة وdead-letter.
4. endpoint وارد للمتجر `POST /v1/integrations/store/events`، بتوقيع HMAC على timestamp والنص الخام، تحقق زمني، ومفتاح متجر مستقل، وربط فريد للطلب بالشحنة.
5. إرسال أحداث الشحن المرتبطة بطلب متجر إلى WordPress عبر HTTPS/HMAC من عامل Outbox، مع اختبارات باستخدام مستقبل وهمي.
6. إضافة WordPress مستقلة لاستقبال أحداث الشحن في Inbox، مع HMAC ومنع replay والتكرار، وحزمة ZIP واختبارات PHP static/behavior.
7. واجهات PWA وصفحات الإدارة/التتبع المضافة في الفرع، مع بناء Android Debug.

## ما لا يزال غير مكتمل تشغيليًا — لا تخلط بينه وبين CI
### أ) مصدر طلب المتجر إلى Shipping API
- API يستقبل حدث `store.order.ready_for_shipping` ويُنشئ الشحنة بأمان.
- لكن لا يوجد حتى الآن مُرسل WordPress حي يلتقط انتقال الطلب التجاري المؤكد ويرسل الحدث إلى API.
- جرد الموقع الحي أظهر HivePress وإضافات جسر مخصصة، ولم يظهر WooCommerce أو نظام Checkout مستقل.
- لم يُسترد مصدر PHP الفعلي للإضافات المخصصة بما يكفي لتحديد hook موثوق لحالة طلب مدفوع/جاهز للشحن. لا يجوز ربط إنشاء الشحنة بمجرد إعلان أو listing.
- لذلك جسر المتجر من WordPress إلى API ليس End-to-End بعد.

### ب) استقبال callbacks في WordPress
- مستقبل WordPress موجود بالفعل في الفرع: `elmagdeg-shipping-event-inbox`.
- لكنه source-only: لم يُثبت أو يُفعّل على Staging أو Production، ولا توجد مفاتيح/URL حقيقية مضبوطة.
- العامل الخارجي يرسل callbacks موقعة، وقد اختُبر ذلك بمستقبل وهمي في CI؛ لم يثبت اتصال حي إلى WordPress.
- تصحيح مهم: لا يصح وصف مستقبل WordPress بأنه غير موجود؛ الموجود هو المستقبل، أما مُرسل حدث طلب المتجر من WordPress إلى Shipping API فهو الجزء الغائب.

### ج) بيئة التشغيل
- لا يوجد دليل موثق على Staging مستقل يعمل لـ Shipping API + PostgreSQL + PWA.
- لم يثبت وجود عنوان HTTPS حي لـ API أو نتيجة health check من بيئة تشغيل.
- يلزم إعداد `DATABASE_URL` مستقل، `SESSION_TOKEN_PEPPER`، `STORE_WEBHOOK_KEYS_JSON`، `STORE_DEFAULT_CARRIER_ID`، `PRIVATE_DOCUMENTS_DIR` دائم خارج web root، وإعداد callback/keyring للـ WordPress.
- يجب تشغيل `npm run worker:outbox` كعملية مستمرة ومراقبتها.
- لا يوجد workflow نشر Shipping API/PWA؛ الموجود CI وبناء APK فقط.

### د) توصيل التطبيق
- إعداد Capacitor ما زال يفتح `https://elmagdeg.com/` وليس مسار PWA `/shipping-app/`.
- لا تغيّر هذا العنوان قبل نشر المسار على Staging وإثبات عمل API عليه.
- OTP/SMS واستعادة كلمة المرور ومزود Push غير مفعّلة في مسار Shipping المعزول.
- يلزم contract/E2E على Staging لكل الأدوار ثم اختبار جهاز فعلي.

## القرار الآمن الحالي
- لا دمج PR #41 قبل إغلاق بوابات مصدر المتجر وStaging واختبارات العقد والتشغيل.
- لا تغيير Capacitor URL أو API base.
- لا تثبيت الإضافة على WordPress الحي ولا تعديل الموقع.
- لا Firebase Functions أو Billing أو Render أو استضافة مدفوعة.
- لا اعتبار APK Debug أو CI نجاحًا لنشر وتشغيل المنصة.

هذا التقرير يميز بين **اكتمال الكود والاختبارات على GitHub** وبين **اكتمال التكامل والتشغيل الفعلي**، حتى لا نعيد أعمالًا ناجحة أو نعلن تشغيلًا لم يتم إثباته.
