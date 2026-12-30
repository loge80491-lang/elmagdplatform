# تنفيذ لوحة إدارة نزاعات المجد للشحن

**التاريخ:** 2026-12-30  
**الفرع:** `work/shipping-rides-parity-20261230`  
**النطاق:** واجهة المشرف فقط؛ لا تغيير في قواعد البيانات أو مسارات API.

## ما تم تنفيذه

- إضافة صفحة عربية مستقلة: `platform/backend/public/shipping-app/admin-disputes.html`.
- إضافة منطق الواجهة: `platform/backend/public/shipping-app/admin-disputes.js`.
- دخول عبر `POST /v1/auth/login`، ولا تعرض الواجهة بيانات النزاعات إلا بعد التحقق من أن الدور `shipping_admin` والحالة `approved`.
- استخدام قائمة النزاعات الحالية `GET /v1/admin/disputes?status=...`، مع تبويبات مفتوحة / قيد المراجعة / محلولة / مرفوضة.
- استخدام مسار المراجعة الحالي `POST /v1/admin/disputes/:id/review` مع التحقق من الإجراء وملاحظة المشرف (5–1000 حرف).
- لا تخزين دائم لرمز الجلسة في localStorage أو cookies؛ يبقى في ذاكرة الصفحة ويُرسل في Authorization Bearer.
- عرض النصوص الديناميكية عبر HTML escaping، وإضافة `noindex,nofollow` للصفحة.
- إضافة فحص `node --check admin-disputes.js` إلى workflow الخاص باختبارات الشحن.
- تحديث `CLIENT_MIGRATION_GATE.md` لتوثيق الواجهة وحدود تحققها.

## ما لم يتغير

- لم تتغير API routes أو migrations أو صلاحيات قاعدة البيانات.
- لم يتم نشر الصفحة على الموقع أو Staging؛ الصفحة موجودة في فرع GitHub فقط.
- لم يتم تشغيل Firebase Functions أو تعديل Production أو الفوترة.
- لا يوجد اختبار متصفح E2E متصل بخدمة Staging منشورة.

## التحقق

تم إطلاق GitHub Actions على الفرع بعد الإضافة:
- Shipping isolated API verification — push run `52731103299` (#490).
- Shipping isolated API verification — pull_request run `52731110614` (#491).

عند إعداد هذا التقرير كان التشغيلان قيد التنفيذ؛ لا تُسجل نتيجة نجاح قبل اكتمالهما. يتضمن run #490 خطوة صريحة لفحص صياغة JavaScript للوحة الإدارة، إضافة إلى اختبارات API وقاعدة البيانات المعزولة المعتادة.

## رابط الصفحة في الفرع

`platform/backend/public/shipping-app/admin-disputes.html`

هذه واجهة إدارة مرتبطة بعقد API الحالي، وليست نشرًا أو اعتمادًا تشغيليًا نهائيًا.
