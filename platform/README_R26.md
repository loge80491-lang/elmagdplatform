# منصة المجد المستقلة — R26

## بوابات المنصة
- لوحة الإدارة المباشرة: `/admin`
- بوابة العملاء والشركاء: `/portal`
- تتبع الشحنات: `/track`
- فحص صحة API وقاعدة البيانات: `/health`

## تشغيل تجريبي على خادم مستقل
1. انسخ `.env.example` إلى `.env` وأنشئ أسرارًا قوية وفريدة.
2. ثبّت Docker Engine وDocker Compose على الخادم.
3. شغّل `docker compose up --build -d`.
4. تحقق من `docker compose ps` وسجلات خدمة `migrate` و`api`.
5. أنشئ أول مدير عبر `docker compose run --rm -e ADMIN_DISPLAY_NAME -e ADMIN_EMAIL -e ADMIN_PASSWORD api node scripts/provision-admin.js` بعد إدخال القيم السرية بأمان في بيئة التشغيل.
6. اربط Reverse Proxy بشهادة TLS، ولا تعرض PostgreSQL للإنترنت.

## التطوير والاختبار
```bash
cd backend
npm install
npm run check
npm test
```

## حالة الإصدار
R26 يتضمن API وقاعدة بيانات PostgreSQL ومخططات الترحيل ولوحة إدارة مباشرة وبوابة عميل/شريك وصفحة تتبع عامة. تم فحص JavaScript والاختبارات الآلية وملفات الحزمة محليًا. لم يتم نشر الخادم على استضافة فعلية أو تشغيل Docker/PostgreSQL فعليًا في بيئة البناء هذه. لا تستخدم المنصة لمعالجة مدفوعات أو تشغيل تجاري قبل اختبار تكامل PostgreSQL، واختبارات قبول شاملة، وتأمين TLS والنسخ الاحتياطي والمراقبة.
