# تنفيذ نزاعات العميل في المجد للشحن — 2026-12-30

## ما أضيف

### API
- `POST /v1/customer/quote-requests/:id/disputes`
- `GET /v1/customer/quote-requests/:id/disputes`
- يتطلب كلا المسارين ترويسة `x-customer-access-token`.
- لا يسمح بفتح نزاع إلا لطلب تسعير فائز أنشأ شحنة، وبعد التحقق من hash رمز الوصول.
- تُحفظ هوية العميل المرجعية من quote request داخل `customer_subject`، دون إنشاء حساب عميل أو ربط النزاع بحساب شركة الشحن.
- يمنع وجود نزاع نشط مكرر للعميل على الشحنة نفسها.
- تُسجل أحداث النزاع والشحنة، وتظهر النزاعات ضمن قائمة الإدارة الحالية مع تعريف الطرف المفتتح كـ customer عند عدم وجود operator account.

### واجهة العميل
- أضيف نموذج الشكوى إلى `quote.html` ويظهر بعد قبول العرض وإنشاء الشحنة.
- يمكن للعميل فتح شكوى ومشاهدة حالتها وملاحظة الإدارة باستخدام رمز الوصول الخاص نفسه.
- لا يُحفظ رمز الوصول تلقائيًا في التخزين المحلي.

### الاختبارات
أضيفت تغطية تكاملية لـ:
- إنشاء نزاع العميل بعد قبول عرض السعر.
- قراءة قائمة النزاعات بالرمز الصحيح.
- رفض فتح نزاع ثانٍ نشط.
- رفض الطلب دون رمز وصول.

## GitHub commits
- API customer dispute routes + admin display: `78e5f92fcd9eea7a6257bf1a72df256b9f719fe9`
- Integration coverage: `83014c9da97d6c3850e43dd29e46d07e244c1106`
- Customer dispute UI: `eb1e1daed085435432effca2247e85331a512d34`, `50747a548dba21a83d8ba9868bb8eef262b36548`, `025ffd3eeec108ab5c86c2163a4e4302f7613849`
- Migration gate update: `fa2575065cdb26a3af50c2228df9313fde299e91`

## Validation results
- GitHub run `52729251898`: completed `success`. All isolated API verification steps passed, including authentication/partner integration tests that now cover customer dispute creation, status lookup, unauthenticated rejection, and duplicate-active-dispute protection; durable outbox also passed.
- GitHub run `52729326201`: completed `success`. This run additionally passed `node --check` for `quote.js`, as well as API syntax, migrations, schema isolation, database privileges, lifecycle, authentication/customer dispute tests, and outbox.
- Android build run `52729252019`: APK build step was still running at the time of this report update; no artifact success is claimed yet.

## Not done
- No deployment to website or live API.
- No Production, Firebase, billing, secrets or project configuration changes.
- No PR merge; PR #41 remains Draft.
- No OTP or password recovery provider integration.
- No separate admin browser interface; admin API queue and review endpoints remain available.
