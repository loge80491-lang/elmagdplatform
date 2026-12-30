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

اكتمل تشغيل push رقم #490 وpull_request رقم #491 على commit `6e76cd6af67923d4d19d2b42cc6797894119a0ed` بنتيجة success. نجحت خطوة فحص `admin-disputes.js`، إلى جانب migrations وقواعد عزل schema وصلاحيات DB واختبارات lifecycle والمصادقة والشركاء وoutbox. بعد ذلك أضيف تحسين أمني صغير لإنهاء جلسة أي حساب غير إداري عند رفضه من الواجهة في commit `d8999cf0d63c199252eda523f1b2aaa21c28bf10`؛ تشغيلات التحقق الخاصة بهذا commit كانت لا تزال قيد التنفيذ عند آخر مراجعة، لذلك لا نعمم نجاح #490 على التعديل اللاحق.

## رابط الصفحة في الفرع

`platform/backend/public/shipping-app/admin-disputes.html`

هذه واجهة إدارة مرتبطة بعقد API الحالي، وليست نشرًا أو اعتمادًا تشغيليًا نهائيًا.
