# Which assignment survived the restart?

[بالعربية](#بالعربية) · [Source](../scripts/service-check.ts) · [Test results](https://github.com/swonyu/sla-review/actions/workflows/verify.yml)

Eight requests tried to assign June’s review at revision 0. **One succeeded (201), seven conflicted (409).** After restart, the same assignment remained at revision 1. Retrying a rejected edit returned 409 again.

From the repository root, use Node.js 22.24.0 or 26.15.1 with npm.

```sh
npm ci
npm run check:service
```

The check compares the saved decision, note, timestamp and assignment with the [receipt](../tests/server/service-check.test.ts). It stops the test server with `SIGKILL`, restarts it with the same temporary data and checks the review again.

## Example handover

June 2026 · 100 sample tickets · Node.js 26.15.1

- Writer 1 assigned **Reporting** to check cancellation exclusions by **July 1**. One review remained.
- Health and readiness returned 200 before and after restart. All 49 requests returned expected statuses.
- The check timed 32 GraphQL reads before the saves, eight at a time. From local HTTP request to parsed JSON, **p50 was 13.59 ms** and **p95 was 28.52 ms**.

The winner and timings can vary. The ticket export’s SHA-256 stayed the same. [Startup](../src/server/database.ts#L92-L106) adds missing sample tickets, so matching exports alone cannot prove every row survived. The test interrupts one local service after a confirmed save. Power loss and production load were untested.

## If a save times out

1. Keep the tab open. If you see **Couldn’t confirm the save**, choose **Load latest review**. It [reads without resubmitting](../tests/browser/receipt.spec.ts#L130-L195).
2. If the read fails, set `base` below to the running service’s address. `/api/health` checks HTTP. A 503 from [`/api/ready`](../tests/server/readiness.test.ts) means the database check failed or timed out. Wait for 200 and [read again](api.md#read-june).
3. If you started at revision 0, look for revision 1. Compare the decision, note, team, task and due date with your draft. If they match, skip the save. Once a review exists, **View history** shows the latest 20. If unsure, keep the draft and hold off on saving.

```sh
base=http://127.0.0.1:4173
curl -i "$base/api/health" "$base/api/ready"
```

## بالعربية

**أي تكليف بقي بعد إعادة تشغيل الخدمة؟** أرسل الاختبار ثمانية تكليفات لمتابعة تقرير يونيو، كلها على المراجعة رقم 0. **قُبل طلب واحد (201) ورُفضت سبعة لتعارض التعديلات (409).** بقي التكليف نفسه في المراجعة رقم 1 بعد إعادة التشغيل. وعند تكرار أحد الطلبات المرفوضة ظهر الرمز 409 مجددًا.

من مجلد المشروع، شغّل [الاختبار](../scripts/service-check.ts) باستخدام Node.js بالإصدار 22.24.0 أو 26.15.1 مع npm.

```sh
npm ci
npm run check:service
```

يقرأ الاختبار القرار والملاحظة ووقت الحفظ والتكليف ويطابقها مع [رد الخادم](../tests/server/service-check.test.ts). ثم يوقف الخدمة التجريبية باستخدام `SIGKILL` ويعيد تشغيلها على القاعدة المؤقتة نفسها ويتحقق من المراجعة مرة أخرى.

### مثال لتسليم المتابعة

يونيو 2026 · 100 تذكرة تجريبية · Node.js 26.15.1

- حُفظ التعديل الأول من الثمانية وكُلّف **فريق التقارير** بمراجعة استبعاد التذاكر الملغاة بحلول **1 يوليو**. بقيت مراجعة واحدة.
- أعاد فحصا الخادم وقاعدة البيانات الرمز 200 قبل إعادة التشغيل وبعدها. أعاد كل طلب من الطلبات الـ 49 الرمز المتوقع.
- قاس الاختبار زمن 32 استعلامًا عبر GraphQL قبل الحفظ، ثمانية في كل دفعة. من إرسال طلب HTTP محليًا حتى اكتمال تحليل JSON، بلغ الوسيط **13.59 مللي ثانية** وبلغ المئين 95 **28.52 مللي ثانية**.

قد يختلف الطلب المقبول وزمن الاستجابة. بقيت بصمة ملف التذاكر (SHA-256) كما هي. تُضاف التذاكر التجريبية الناقصة عند [بدء التشغيل](../src/server/database.ts#L92-L106)، فلا يكفي تطابق البصمة لإثبات بقاء كل سجل. اقتصر الاختبار على إعادة تشغيل الخدمة المحلية بعد تأكيد الحفظ، ولم يشمل انقطاع الكهرباء أو ضغط الاستخدام الفعلي.

### إذا انتهت المهلة قبل وصول رد الحفظ

1. أبقِ علامة التبويب مفتوحة. إذا ظهرت رسالة **تعذّر تأكيد الحفظ**، اختر **تحميل آخر مراجعة**. يُقرأ التقرير [من دون إعادة إرسال المسودة](../tests/browser/receipt.spec.ts#L130-L195).
2. إذا تعذّرت القراءة، ضع عنوان الخدمة الحالية في `base` أدناه. يؤكد `/api/health` استجابة الخادم. إذا أعاد [`/api/ready`](../tests/server/readiness.test.ts) الرمز 503، فقد فشل فحص قاعدة البيانات أو انتهت مهلته. انتظر حتى يعود الرمز 200 ثم [أعد القراءة](api.md#read-june).
3. إذا بدأت من المراجعة 0، فابحث عن المراجعة 1. طابق القرار والملاحظة والفريق والمهمة وتاريخ الاستحقاق مع مسودتك. إذا تطابقت، فلا تُعد الحفظ. بعد أول مراجعة، يُظهر خيار **عرض السجل** آخر 20 مراجعة فقط. إذا تعذّر التحقق، احتفظ بالمسودة وأجّل الحفظ.

```sh
base=http://127.0.0.1:4173
curl -i "$base/api/health" "$base/api/ready"
```
