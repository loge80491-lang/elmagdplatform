# تقرير التحقق من بناء Android للشحن — 2026-12-30

## النطاق
تم التحقق من أحدث commit على فرع `work/shipping-rides-parity-20261230`:
`700d18c72b1d2b1906177fc95d5e7e8ddd5727b7`.

هذا تقرير بناء واختبارات CI فقط. لا يمثل نشرًا حيًا أو اعتمادًا تشغيليًا.

## نتائج GitHub Actions
- Shipping isolated API verification: run #495، ID `52731377181` — success.
- Shipping Android APK (Staging): run #413، ID `52731376971` — success.
- Elmagd Platform R90 preflight: run #861، ID `52731377009` — success.

### API job
اكتملت بنجاح خطوات:
- تثبيت الاعتماديات وفحوص الصياغة.
- فحص JavaScript لواجهة PWA وواجهة عروض الأسعار ولوحة النزاعات.
- تطبيق migrations على قاعدة بيانات اختبار مؤقتة.
- التحقق من عزل مخطط Shipping وصلاحيات قاعدة البيانات.
- التحقق من ثوابت دورة الشحنة وتدفقات المصادقة والشركاء.
- التحقق من durable notification outbox.

هذه اختبارات CI على بيئة اختبار، وليست اختبارًا على قاعدة بيانات Staging حية.

### Android artifact
- Artifact ID: `18233350550`.
- الاسم: `elmagdeg-shipping-android-staging-debug`.
- SHA-256 لأرشيف artifact: `7f0a3f43bb8e13180bd781fc607a126c88e1ab4f0831011bd8baeffbbcc67652`.
- APK: `app-debug.apk`.
- applicationId: `com.elmagdeg.shipping`.
- حجم APK: 4,073,744 bytes.
- SHA-256 للـ APK: `69fc84334b01cf1ef20afa3bd7179c92b17b609215436927b7bdaed6024e4199`.
- Debug build فقط؛ ليس signed release.

## بوابة توجيه التطبيق — لم تُغلق
الملف `platform/backend/shipping-android/capacitor.config.ts` في هذا commit يحدد:
`server.url = https://elmagdeg.com/`.

ملف PWA موجود في المصدر تحت `platform/backend/public/shipping-app/` ويحتوي روابط أصول مطلقة تحت `/shipping-app/`. لكن لم يثبت نشر هذا المسار على Staging أو Production، ولم يثبت أن API المعزول منشور خلفه. لذلك لا يجوز تحويل Capacitor إلى `/shipping-app/` أو الادعاء بأن التطبيق يفتح واجهة الشحن قبل إثبات استضافة المسار واختباره. البناء الحالي يفتح جذر الموقع، ولا يعد نسخة تشغيل للشحن.

## بوابات ما قبل أي نسخة تشغيل
1. إثبات نشر PWA على عنوان Staging مع فحص HTTP للأصول والروابط.
2. توفير عنوان API مستقل لـ Staging وقاعدة بيانات معزولة، دون تغيير Production.
3. اختبار تسجيل الدخول، إنشاء الشحنة، التتبع، النزاعات، الإشعارات، وأدوار الشركة والمندوب على بيئة Staging.
4. إعداد تخزين مستندات خاص دائم خارج webroot.
5. تشغيل outbox worker تحت إشراف ومراقبة retries/dead letters.
6. إثبات جسر متجر موقع المجد إلى API الشحن: توقيع HMAC على raw body مع timestamp، منع replay، idempotency، وربط event بالطلب بعد تحقق البيع. لا وصول مشترك لقاعدة البيانات.
7. بعد نجاح البوابات السابقة فقط: تغيير عنوان Capacitor، بناء APK جديد، ثم اختبار جهاز فعلي.

## حدود التغيير
- لم يتم دمج PR #41؛ ما زال Draft/Open.
- لم يتم نشر API أو PWA أو APK.
- لم يتم تغيير WordPress أو Production.
- لم يتم تشغيل Firebase Functions أو تعديل billing/secrets أو إنشاء استضافة مدفوعة.
- لم يتم إظهار لوحة طلبات المتجر للمندوبين لأن جسر إثبات البيع غير مكتمل.
