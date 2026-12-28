# رحلات المجد — Android APK (Staging / current main)

هذا غلاف Android مستقل باستخدام Capacitor، ويبني واجهة `rides-frontend` من الفرع الذي يجري اختباره (فرع مبني من `main` الحالي).

- اسم التطبيق: رحلات المجد
- Application ID: `com.elmagdeg.rides`
- Firebase project: `elmaged-staging-30153` فقط
- إعداد Firebase العام داخل APK يستبدل بإعداد Staging أثناء التجهيز.
- يوجد حاجز يمنع تشغيل الحزمة على إعداد غير Staging.
- لا توجد مفاتيح Admin أو Service Account أو بيانات توقيع Release في المستودع.

## Build
يتطلب Node.js 22 وJava 21 وAndroid SDK:
```sh
npm install --no-audit --no-fund
npm run android:build
```

الناتج:
`android/app/build/outputs/apk/debug/app-debug.apk`

هذه نسخة QA فقط. نجاح البناء لا يثبت اختبارها على جهاز فعلي، ولا يعني أن خادم الرحلات أو وظائف Cloud Functions متاحة في مشروع Staging. يلزم اختبار التسجيل والدخول والموقع والرحلة على جهازين فعليين قبل أي إصدار إنتاجي.
