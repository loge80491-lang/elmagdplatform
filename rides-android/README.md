# رحلات المجد — Android APK (Staging)

هذا مجلد تغليف Android مستقل لواجهة `rides-frontend` الحالية باستخدام Capacitor.

## نطاق النسخة
- اسم التطبيق: رحلات المجد
- Application ID: `com.elmagdeg.rides`
- نسخة QA فقط ومثبتة على Firebase project `elmaged-staging-30153`.
- سكربت التجهيز يستبدل ملف إعداد Firebase الافتراضي بإعداد Staging، ويضيف حارسًا يمنع اختيار أي بيئة غير Staging.
- لا يتضمن هذا البناء مفاتيح Admin أو Service Account أو بيانات توقيع Release.

## بناء APK تجريبي
يتطلب Node.js 22 وJava 21 وAndroid SDK:
```sh
npm install
npm run android:build
```
الناتج:
`android/app/build/outputs/apk/debug/app-debug.apk`

## حدود الاعتماد
هذا APK تجريبي، وليس إصدار تشغيل نقل فعلي. يجب اختبار تسجيل الدخول والموقع الجغرافي وتدفق العميل والكابتن وتوزيع الدعوات على جهازين حقيقيين. يظل تشغيل موزع الرحلات المحلي شرطًا منفصلًا. لا تستخدم بيانات حقيقية أو مدفوعات في Staging.
