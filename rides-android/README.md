# رحلات المجد — Android APK (Staging)

هذا مجلد بناء Android لتطبيق رحلات المجد باستخدام Capacitor، ويستخدم واجهة `rides-frontend` الحالية من نفس commit.

- Application ID: `com.elmagdeg.rides`
- Firebase: Staging فقط (`elmaged-staging-30153`).
- لا يحتوي هذا البناء على بيانات توقيع Release أو مفاتيح إدارية.

يُنشأ مشروع Android عبر `npx cap add android` داخل مسار البناء ثم تُزامن الأصول بواسطة `npx cap sync android`.

الناتج: `android/app/build/outputs/apk/debug/app-debug.apk`.

هذه نسخة QA تجريبية؛ يلزم اختبار فعلي على جهاز قبل اعتماد سلوك الدخول والرحلات.