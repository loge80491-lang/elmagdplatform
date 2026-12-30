# تدقيق APK التجريبي ومسار تشغيل تطبيق المجد للشحن — 2026-12-30

## النطاق
فحص Artifact GitHub Actions رقم `18196449774` من Workflow run `52645462234`، ومقارنته بإعداد Capacitor وواجهة PWA على الفرع `work/shipping-rides-parity-20261230`. هذا التدقيق لا يغيّر الكود التشغيلي أو إعدادات Production.

## نتيجة تنزيل وفحص الـ Artifact
- تم تنزيل ZIP من GitHub Actions وفكّه بنجاح.
- يحتوي ZIP ملفًا واحدًا فقط: `app-debug.apk`.
- حجم APK: 4,073,744 bytes.
- SHA-256: `7a55219d34014161e1697e82e4d11f11f7dcc13c9659c7d712be4bb30ec10fbc`.
- معرّف التطبيق المحدد في مصدر Capacitor: `com.elmagdeg.shipping`.
- هذا Debug APK وليس إصدارًا موقعًا للنشر النهائي.
- نجاح بناء APK لا يثبت أن صفحة الويب أو API تعمل على الموقع، ولا يغني عن اختبار جهاز فعلي.

## نتائج مطابقة المسارات
1. `prepare-web.mjs` ينسخ `platform/backend/public/shipping-app/` إلى مجلد `www` المحلي.
2. `capacitor.config.ts` يحدد `server.url = https://elmagdeg.com/`؛ هذا يجعل التطبيق يفتح جذر الموقع بدل محتوى `www` المحلي.
3. واجهة PWA نفسها مصممة لمسار `/shipping-app/`؛ ملفات HTML وCSS وJS والـ manifest والـ service worker تستخدم مسارات مطلقة تبدأ بـ `/shipping-app/`.
4. `README.md` يصف واجهة الشحن على `/shipping-app/` ويحذر أن الـ APK غلاف Staging وليس إصدارًا تشغيليًا.
5. لذلك يوجد تعارض فعلي بين عنوان التحميل في Capacitor ومسار واجهة الشحن المقصود. لا يجوز اعتبار الـ APK الحالي تطبيق الشحن العامل أو تحويل عنوانه إلى `/shipping-app/` قبل إثبات أن المسار منشور ويخدم الملفات المطلوبة.
6. طلبات API في الواجهة نسبية إلى نفس الأصل وتستخدم مسارات `/v1/...`. لا يوجد في هذا الفرع ما يثبت أن API منشور على `elmagdeg.com` أو أن المسارات متاحة هناك.

## بوابات تمنع إصدار APK تشغيلي الآن
- إثبات نشر واجهة `/shipping-app/` على بيئة Staging مع جميع أصولها.
- إثبات وجود API الشحن المستقل على بيئة Staging مع قاعدة بيانات منفصلة ونتيجة health/readiness ناجحة.
- تشغيل اختبارات العقد الفعلية بين PWA وAPI لكل تدفقات شركة الشحن والمندوب، وعدم الاكتفاء بوجود endpoints.
- التحقق من تخزين مستندات الشركاء في مجلد دائم خارج جذر الويب العام، وتشغيل outbox worker ومراقبة retry/dead-letter.
- إكمال أو توثيق ما لم ينفذ بعد: تكامل SMS/OTP واستعادة كلمة المرور، مزود Push، ربط طلبات المتجر/السوق بأحداث موقعة ومحميّة من replay، وواجهة إدارة الاعتراضات.
- إجراء قبول على جهاز Android فعلي: تسجيل الدخول، إنشاء الشحنة، الإسناد، تحديث الحالات، رفع المستندات، الإشعارات، التتبع، الأذونات، والاتصال/انقطاع الشبكة.
- بناء APK جديد بعد اجتياز البوابات أعلاه، ثم اختبار نسخة Staging الناتجة قبل أي قرار نشر.

## قرار التدقيق
- Artifact الحالي صالح كملف بناء Debug للتجربة التقنية فقط.
- لا يُعتمد كنسخة تشغيلية ولا يعلن عنه كإصدار مكتمل.
- لم يتم تعديل Capacitor URL أو PWA أو API.
- لم يتم دمج PR 41 أو النشر إلى Production أو تشغيل Firebase Functions أو تغيير الفوترة.
- PR 41 يظل Draft ومفتوحًا للمراجعة.

## المراجع
- Workflow: `.github/workflows/shipping-android-apk.yml`
- Capacitor: `platform/backend/shipping-android/capacitor.config.ts`
- إعداد التحضير: `platform/backend/shipping-android/scripts/prepare-web.mjs`
- واجهة الشحن: `platform/backend/public/shipping-app/`
- بوابة التوافق: `platform/shipping-api/CLIENT_MIGRATION_GATE.md`
