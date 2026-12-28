# رحلات المجد — Android APK (Staging)

تغليف Android مستقل لواجهة الرحلات الحالية باستخدام Capacitor.

- الاسم: رحلات المجد
- Application ID: `com.elmagdeg.rides`
- بيئة الاختبار فقط: Firebase project `elmaged-staging-30153`.
- لا يحتوي على بيانات Admin أو مفاتيح توقيع Release.

## البناء
يتطلب Node.js 22 وJava 21 وAndroid SDK 35:
`npm install && npm run android:build`

الناتج: `android/app/build/outputs/apk/debug/app-debug.apk`.

## الاعتماد
APK تجريبي فقط. يلزم اختبار التثبيت، إنشاء حساب عميل لأول مرة، تسجيل الدخول، الموقع، وتدفق الرحلة بين جهاز العميل والكابتن. نجاح البناء لا يثبت نجاح التشغيل الفعلي. لا تستخدم بيانات حقيقية أو مدفوعات في Staging.
