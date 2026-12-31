# رحلات المجد — Android APK (Staging)

هذا مجلد بناء Android لتطبيق رحلات المجد باستخدام Capacitor، ويستخدم واجهة `rides-frontend` الحالية من نفس commit.

- Application ID: `com.elmagdeg.rides.staging`
- Firebase: مشروع رحلات المجد التجريبي فقط (`elmaged-staging-30153`).
- إعدادات الشحن مستقلة عن تطبيق الرحلات؛ لا تُستخدم واجهة الشحن أو قاعدة بياناتها داخل هذا التطبيق.
- لا يحتوي هذا البناء على بيانات توقيع Release أو مفاتيح إدارية.

يُنشأ مشروع Android عبر `npx cap add android` داخل مسار البناء ثم تُزامن الأصول بواسطة `npx cap sync android`.

الناتج: `android/app/build/outputs/apk/debug/app-debug.apk`.

هذه نسخة QA تجريبية منفصلة عن تطبيق الإنتاج؛ يلزم اختبار فعلي على جهاز قبل اعتماد سلوك الدخول والرحلات.
