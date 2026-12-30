# مراجعة فجوة جسر المتجر إلى الشحن — 2026-12-30

## النتيجة الجديدة من مراجعة المصدر
المراجعة تمت على commit:
`48db5e3cfc843ac81b6d8d2230b81f57f9e7cbd4`

### ما هو موجود بالفعل
- قاعدة البيانات المعزولة تحتوي جدول `shipping.integration_inbox` في `platform/shipping-api/db/001_shipping_core.sql`.
- المفتاح الأساسي `event_id` يمنع تكرار نفس معرّف الحدث على مستوى قاعدة البيانات.
- الجدول يحفظ `issuer`, `event_type`, `issued_at`, `payload`, `received_at`.
- يوجد `shipping.integration_outbox` مستقل لأحداث الشحن الصادرة، مع retry/dead-letter في migration 007.

### ما هو غير موجود
- لا يوجد في `platform/shipping-api/src/server.js` مسار HTTP لاستقبال أحداث المتجر.
- الخادم يرفض حاليًا كل مسارات `/v1/marketplace/` بـ 404.
- لا يوجد تحقق HMAC لحدث وارد من WordPress.
- لا يوجد timestamp window أو replay validation على مستوى route.
- دالة `readBody` تفك JSON مباشرة ولا توفر raw bytes لمسار توقيع.
- لا يوجد ربط موثق من سجل بيع WordPress/HivePress إلى سجل شحنة في قاعدة Shipping.
- لا يجوز إنشاء شحنة من HivePress listing أو مجرد إعلان؛ يجب إثبات طلب/بيع مكتمل أو جاهز للتسليم من مصدر المعاملة.

## التوصية الفنية قبل التنفيذ
1. إضافة قارئ raw body محدود الحجم لمسار التكامل فقط، مع الاحتفاظ بالـ bytes نفسها المستخدمة في حساب التوقيع.
2. التحقق من headers مخصصة: issuer/key id، event id، timestamp، HMAC-SHA256. التوقيع على timestamp + raw body وفق عقد ثابت، ومقارنة التوقيع بـ timingSafeEqual.
3. رفض timestamp خارج نافذة قصيرة، ورفض issuer غير معروف، ورفض event types غير مسموحة.
4. استخدام transaction واحدة: إدخال event في `shipping.integration_inbox`، والتحقق من حالة الطلب ومصدره، وإنشاء سجل الشحنة أو تسجيل سبب الرفض. تعارض event_id يعالج كـ replay/idempotent duplicate ولا ينشئ شحنة ثانية.
5. عدم قبول أي `customer_id` أو `uid` كهوية موثوقة من payload؛ يظل issuer الموثق هو مصدر الثقة، وتُحفظ بيانات العميل الضرورية كبيانات اتصال/تسليم فقط.
6. إضافة اختبارات للتوقيع الصحيح والخاطئ، timestamp قديم/مستقبلي، raw-body mutation، event replay، payload غير صالح، طلب غير مدفوع، وإعادة المحاولة.
7. يبقى جسر WordPress outbound غير مكتمل إلى أن يتوفر مصدر plugin/bridge الفعلي أو يتم تطويره منفصلًا واختباره. لا يمكن إعلان تكامل End-to-End بمجرد وجود receiver.

## قرار النشر
- لا نشر على Production أو Staging في هذه الخطوة.
- لا تعديل WordPress live ولا تغيير إعدادات أو أسرار.
- لا دمج PR #41.
- لا إظهار طلبات المتجر في لوحة المندوب قبل إتمام عقد المصدر والوجهة واختبار المعاملة كاملة.
- لا Firebase Functions أو فوترة أو استضافة مدفوعة.
