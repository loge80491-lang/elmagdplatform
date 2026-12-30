# تقرير تحقق بناء Android وصفحة تتبع العميل — 2026-12-30

## النتيجة

تم التحقق من أحدث GitHub Actions على الفرع `work/shipping-rides-parity-20261230`، عند commit:

`76aa2c955578cf0677bf4dfcf98cd3d779e8d80a`

### 1) Shipping API verification

- Run: `52726741232`
- النتيجة: `completed / success`
- Job: `shipping-api`
- نجحت خطوات:
  - Syntax checks
  - Validate Shipping PWA JavaScript syntax
  - تطبيق migrations على قاعدة بيانات disposable
  - تحقق عزل schema والصلاحيات
  - lifecycle invariants
  - authentication and partner workflows
  - durable notification outbox

### 2) Android staging/debug APK

- Run: `52726741275`
- النتيجة: `completed / success`
- Job: `build-debug-apk`
- نجحت خطوات:
  - إعداد Node وJava وAndroid SDK
  - تثبيت Capacitor dependencies
  - `node --check ../public/shipping-app/app.js`
  - `node --check ../public/shipping-app/track.js`
  - `npm run prepare:web`
  - `npx cap add android`
  - `npx cap sync android`
  - `./gradlew --no-daemon assembleDebug`
  - رفع artifact

### 3) Artifact وفحص محتويات APK

- Artifact ID: `18231870193`
- Artifact name: `elmagdeg-shipping-android-staging-debug`
- Artifact size: 3,717,715 bytes
- Artifact digest reported by GitHub: `sha256:809d357563402b0d0c909fcb247c97dd84b410c0d8f48d4e82d8d353d119ebe8`
- APK extracted size: 4,077,685 bytes
- APK SHA-256: `5de32f88eb8b68bf384a12d46fee02e567b1f537951e5e162ff2cfe9799c5f12`

تم فحص محتويات APK وتأكيد وجود:
- `assets/public/track.html`
- `assets/public/track.js`
- `assets/public/app.js` ويحتوي رابط `/shipping-app/track.html?code=`

### 4) توافق API التتبع

فحص مصدر `platform/shipping-api/src/server.js` يؤكد:
- endpoint: `GET /v1/tracking/:trackingCode`
- النمط المقبول: `MG` متبوعًا بـ 24 خانة hex uppercase.
- الاستجابة تحتوي `tracking_code`, `state`, `created_at`, `updated_at`, و `events`.
- الاستجابة لا تعرض بيانات المستلم.
- اختبار التكامل الموجود في `tests/auth.integration.test.cjs` يغطي استجابة التتبع العامة، التحقق من tracking code، وغياب حقل recipient.

## ما لم يتم

- لم يتم نشر صفحة التتبع أو Shipping API على الموقع.
- لم يتم تغيير PWA API base أو Capacitor `server.url`.
- لم يتم تغيير Production أو Firebase أو billing أو secrets.
- لم يتم دمج PR #41، وما زال Draft.
- APK الناتج Debug وليس Release موقّعًا.
- لم يتم إجراء اختبار E2E حي مع API منشورة؛ نجاح اختبارات CI لا يثبت توافر endpoint على الدومين العام.

## بوابة العمل التالية

1. الإبقاء على تكامل المتجر مخفيًا حتى وجود bridge موقّع timestamped ومحمي من replay وidempotent.
2. إكمال تدفقات العميل التي لا تظهر بعد في واجهة PWA، خصوصًا طلب عرض السعر للعميل ومتابعته، ثم نزاعات العميل.
3. اختيار مزود SMS قبل تنفيذ OTP والتحقق من الهاتف واستعادة كلمة المرور؛ لا يتم إنشاء OTP وهمي.
4. إعداد Staging API/DB والتخزين الخاص وعامل outbox تحت إشراف قبل أي اختبار حي أو تبديل عنوان العميل.

هذا التقرير توثيق لنتائج CI وفحص artifact فقط، وليس موافقة نشر أو دمج.
