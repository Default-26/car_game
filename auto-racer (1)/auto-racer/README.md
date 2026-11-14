# AUTO RACER — بازی ماشین‌سواری سه‌بعدی با ظاهر PS2 / Auto Modellista

Flask + SQLite (سرور اختیاری) · Three.js · قابل تبدیل به APK اندروید · مولتی‌پلیر روی هات‌اسپات/وای‌فای

## ۱) اجرا روی کامپیوتر
```
pip install -r requirements.txt
python app.py          # http://127.0.0.1:5000
```
از گوشی هم می‌توانی با مرورگر به `http://<IP-کامپیوتر>:5000` بروی (کنترل لمسی خودکار فعال می‌شود).

## ۲) گرفتن APK با GitHub (بدون نصب Android Studio)
1. یک ریپوی جدید در GitHub بساز و کل محتوای همین پوشه را در آن push کن:
   ```
   git init && git add . && git commit -m "auto racer"
   git branch -M main
   git remote add origin https://github.com/<user>/<repo>.git
   git push -u origin main
   ```
2. در ریپو برو به تب **Actions** ← workflow به اسم **Build Android APK** خودکار اجرا می‌شود (یا Run workflow بزن). حدود ۱۰ دقیقه طول می‌کشد.
3. وقتی سبز شد، پایین صفحه‌ی اجرا در بخش **Artifacts** فایل `auto-racer-apk` را دانلود کن، unzip کن و `app-debug.apk` را روی گوشی نصب کن (اجازه‌ی «نصب از منبع ناشناس» را بده).

APK کاملاً آفلاین کار می‌کند (رکوردها و تنظیمات روی خود گوشی ذخیره می‌شوند) و خودش حالت landscape و تمام‌صفحه است.
نسخه‌ی وب هم با workflow دوم (**Deploy web version**) روی GitHub Pages می‌رود (در Settings ← Pages منبع را GitHub Actions بگذار).

## ۳) مولتی‌پلیر
### روش A — گوشی میزبان (بدون کامپیوتر، فقط APK)
1. یک نفر **هات‌اسپات** گوشی‌اش را روشن می‌کند. بقیه به آن وصل می‌شوند.
2. میزبان: منو ← MULTIPLAYER ← **PHONE HOST** ← دکمه‌ی **HOST**. آی‌پی‌اش بالای لابی نوشته می‌شود (معمولاً `192.168.43.1`).
3. بقیه: MULTIPLAYER ← **PHONE HOST** ← آی‌پی میزبان را بزنند ← **JOIN**.
4. هر کس از دکمه‌ی GARAGE ماشین و رنگش را انتخاب می‌کند. میزبان زمان روز را انتخاب و **START** را می‌زند.

### روش B — سرور روی کامپیوتر
کامپیوتر و گوشی‌ها روی یک شبکه باشند. روی کامپیوتر `python app.py` را اجرا کن. در گوشی‌ها **PC SERVER** را انتخاب کن، آی‌پی کامپیوتر را بزن و JOIN کن. نفر اول میزبان لابی می‌شود. (دسترسی به پورت 5000 در فایروال ویندوز باز باشد.)

تا ۸ بازیکن؛ هر بازیکن ماشین خودش را شبیه‌سازی می‌کند و بقیه را با ۲۰ پیام در ثانیه می‌بیند.

## کنترل
| | |
|---|---|
| W / ↑ — S / ↓ | گاز — ترمز/دنده عقب |
| A D / ← → | فرمان |
| Space | هندبرک (دریفت) |
| C · R · P | دوربین · برگشت به جاده · توقف |
| موبایل | دکمه‌های لمسی، یا **Tilt** در Settings (فرمان با کج کردن گوشی؛ اگر برعکس بود INVERT را بزن) |

## امکانات
رندر PS2 (۴۴۸p پیکسلی + ink + گرید رنگ) یا HD · روز/غروب/شب · ذرات و رد لاستیک · HUD مثل Auto Modellista · چرخ‌های متحرک · Stripes · رقیب AI · تایم‌اتک · رکوردها · پروفایل.

## ساختار
```
app.py                 Flask: API، رکوردها، رله‌ی مولتی‌پلیر (/ws)
static/js/             main · game · physics · net · mp · api (آفلاین) · post · toon · fx · world …
tools/build_www.py     نسخه‌ی استاتیک (www/) برای APK و GitHub Pages
tools/setup_android.py بعد از `cap add android`: پلاگین، landscape، مجوزها
android-plugin/        LanHostPlugin.java (سرور رله داخل APK) + MainActivity.java
.github/workflows/     android.yml (APK) · pages.yml (وب)
```
افزودن ماشین/پیست: فایل `.glb` را در `static/models/` بگذار و به `CARS`/`TRACKS` در `app.py` اضافه کن.

## کردیت مدل‌ها
Sketchfab: Fiat Uno 1998، Pink Air GT PS1 low poly، Low-poly pixelated sport car، NFS Shift Mobile Chicago — قبل از انتشار عمومی لایسنس هر کدام را چک کن.
