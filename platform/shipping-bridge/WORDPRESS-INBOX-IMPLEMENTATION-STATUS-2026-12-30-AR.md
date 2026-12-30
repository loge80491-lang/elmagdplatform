# تنفيذ مستقبل أحداث المجد للشحن في WordPress — 2026-12-30

## النتيجة
أضيف مصدر إضافة WordPress مستقلة إلى فرع التطوير:
`platform/shipping-bridge/wordpress-plugin/elmagdeg-shipping-event-inbox/`

الملفات:
- `elmagdeg-shipping-event-inbox.php`: REST receiver على `/wp-json/elmagdeg-shipping/v1/events`.
- `README.md`: متطلبات المفتاح، شكل الحدث، وسياج التثبيت.

أضيف كذلك GitHub Actions workflow:
`.github/workflows/shipping-wordpress-inbox.yml`
ويتحقق من PHP 8.1 syntax وبعض حواجز النطاق والأمان.

## ما ينفذه المصدر
- HMAC-SHA256 على timestamp والنص الخام للطلب دون إعادة تسلسل JSON.
- مقارنة ثابتة الزمن عبر `hash_equals`.
- نافذة توقيت 5 دقائق.
- حد جسم 64 KiB.
- تحقق من Key ID وissuer وschema version وUUID وevent type وissued_at ومرجع الطلب.
- تخزين في جدول Inbox مستقل مع unique event_id.
- تكرار نفس الحدث ومحتواه يرجع 200 duplicate؛ إعادة استخدام event_id بمحتوى مختلف ترجع 409.
- بصمة منع التكرار تستثني issued_at لأن عامل Outbox يولّد issued_at جديدًا عند إعادة المحاولة، لكنها تشمل issuer ونوع الحدث والإصدار والبيانات.
- لا توجد كتابة إلى WooCommerce أو HivePress أو حالة الدفع أو رسوم الشحن.

## ما لم يتم
- الإضافة لم تُثبت أو تُفعّل على الموقع.
- لا يوجد مفتاح أو URL Staging مضبوط.
- لم يُنفذ اختبار PHP runtime أو WordPress REST حقيقي حتى الآن.
- بحث CI عن تشغيل workflow الجديد لم يُظهر run على commit الحالي؛ لذلك لا أسجل نجاح lint بعد.
- لم يُثبت بعد أن كل أسماء أحداث الحالة التي يرسلها العامل تقع ضمن القائمة المسموحة في الإضافة.
- لا دمج PR ولا نشر ولا تغيير Production.

## بوابة العمل التالية
1. مطابقة كل event_type الفعلي الصادر من Outbox مع allowlist.
2. تنفيذ اختبارات PHP/REST فعلية تشمل التوقيع والتكرار والتعارض والوقت والحد الأقصى والحفظ.
3. اختبار الإضافة على WordPress Staging مع مفتاح Staging فقط.
4. بعد ذلك فقط، دراسة ربط سجل الطلب الفعلي في المتجر؛ لا يجوز اعتبار HivePress listing طلب بيع دون إثبات.

## تحديث التحقق — 30 ديسمبر 2026

- تمت مطابقة الحالات المسموحة مع enum حالة الشحنة في `001_shipping_core.sql`: created, assigned, picked_up, in_transit, delivered, failed, returned, cancelled.
- تم توحيد URL fixture في اختبار Outbox مع مسار الإضافة: `/wp-json/elmagdeg-shipping/v1/events`.
- أضيف `test-inbox.php` باختبارات مستقلة باستخدام WordPress test doubles للتحقق من HMAC، نافذة الوقت، event allowlist، التخزين، إعادة المحاولة مع issued_at جديد، تعارض المحتوى، وأحداث حالات الشحن.
- Workflow: `Shipping WordPress Inbox Static QA`, run `52746991479`, commit `5e6b00e893cb78dde955204e9474eb40266ff4b9` — **success**. كل خطوات PHP syntax وbehavior tests وsecurity guards ناجحة.
- هذه اختبارات PHP مع طبقة DB وهمية؛ ليست اختبار WordPress/MySQL حي ولا تثبيتًا على Staging.
- تم إصلاح workflow YAML بعد أول تشغيل فاشل، ثم نجح التشغيل اللاحق. لا نخفي المحاولة الفاشلة السابقة.
- لم يتم تثبيت الإضافة أو ضبط أي سر أو endpoint فعلي، ولم يتم النشر أو تعديل Production أو دمج PR.

## مراجعة إضافية لعقد الأحداث واختبارات الرفض

- فحص المصدر الفعلي أكد أن العامل يرسل مباشرة `shipping.store_order.shipment_created`، ويرسل أحداث `shipping.shipment.<state>` بعد إثرائها بمرجع الطلب فقط عندما يكون shipment مرتبطًا في `shipping.store_order_links`.
- لا توجد حاليًا عملية منتجة لأحداث `shipping.store_order.status.*`؛ أزلتها من قائمة السماح حتى لا نوثق أحداثًا افتراضية غير صادرة عن المصدر.
- أصبحت قائمة الحالة متوافقة مع الحالات الفعلية: `created`, `assigned`, `picked_up`, `in_transit`, `delivered`, `failed`, `returned`, `cancelled`.
- شددت التحقق من `data.storeOrderId` ليكون نصًا غير فارغ وبحد أقصى 128 حرفًا.
- توسعت اختبارات PHP لتغطي body أكبر من 64 KiB، Key ID غير معروف، issued_at قديم داخل envelope، مرجع طلب مفقود، وفشل إدخال قاعدة البيانات (503 قابل لإعادة المحاولة)، بالإضافة إلى الاختبارات السابقة.
- هذه التغييرات أضيفت بعد تشغيل CI الناجح السابق؛ يلزم انتظار تشغيل CI جديد على آخر commit قبل تسجيل نجاحها.

## حزمة الإضافة واختبار CI النهائي

- بعد تصحيح اختبار lifecycle ليتطابق مع أسماء الأحداث التي ينتجها العامل فعلًا، نجح تشغيل `Shipping WordPress Inbox Static QA` على commit `dc533ba682b3695530cf80e5b40a5d724f0b88d9` (run `52747472714`).
- أضيف إلى workflow بناء ZIP تثبيت مستقل ورفعه كـ artifact، دون نشره إلى WordPress.
- تشغيل CI النهائي على commit `39426e47f9a4972d2d2413734a113ccd5d1f26e5`: run `52747552474` — **success**. نجحت خطوات PHP lint، واختبارات السلوك، وبناء ZIP، ورفع artifact، وحواجز الأمان والنطاق.
- Artifact: `elmagdeg-shipping-event-inbox-0.1.0`, ID `18238758521`, الحجم 4,720 bytes، ينتهي في 2027-01-13 12:13:22 UTC.
- حزمة ZIP تضم ملف الإضافة وREADME فقط؛ لا تضم اختبار CI ولا أي أسرار.
- آخر commit موثق في هذا التقرير قبل تحديثه: `39426e47f9a4972d2d2413734a113ccd5d1f26e5`.
- نجاح CI لا يعني أن الإضافة ثُبتت أو اختُبرت داخل WordPress/MySQL حقيقي؛ Staging ما زال غير متاح، ولم يحدث نشر أو تفعيل أو تعديل Production.

## تحديث الحزمة واختبارات التوقيع — 30 ديسمبر 2026

- أضيف اختبار يثبت أن HMAC يُحسب على بايتات جسم الطلب الخام حرفيًا؛ تغيير الجسم بعد التوقيع يؤدي إلى رفض 401.
- أضيف اختبار يرفض `storeOrderId` الرقمي؛ المرجع يجب أن يكون نصًا.
- تم تصحيح بنية ZIP لتحتوي مجلد `elmagdeg-shipping-event-inbox/` في جذر الأرشيف، وهو الشكل المتوقع لحزمة إضافة WordPress.
- Workflow نظيف بخطوات واحدة لكل من lint، behavior tests، بناء ZIP، رفع artifact، security/scope guards.
- CI النهائي على commit `01c491d0c50ad154f0ea9be97f4d3428eec25758`: run `52748279581` — **success** في جميع الخطوات.
- Artifact النهائي: `elmagdeg-shipping-event-inbox-0.1.0`, ID `18238489412`, الحجم 4,728 bytes، وينتهي 2027-01-13 12:17:52 UTC.
- PR 41 ما زال Draft ومفتوحًا وغير مدمج. لم يتم تثبيت الإضافة أو نشرها.
- تصحيح إداري: أُنشئ commit غير مقصود على `main` أثناء تحديث workflow بسبب عدم تحديد الفرع؛ أُنشئ فورًا commit استرجاع يعيد شجرة `main` إلى حالتها السابقة. رأس `main` الحالي هو `e72e95b878eea21694e08637d11e9940d4995cd1`، وشجرة المحتوى مطابقة لما قبل التغيير. جميع أعمال الإضافة الصحيحة محفوظة على فرع العمل وضمن PR 41.
