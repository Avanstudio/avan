# تصحیح آزمون آشنا

[باز کردن سامانه](https://avanstudio.github.io/ashna-exam-grader/)

ابزار فارسی و آزاد برای چاپ و تصحیح پاسخ‌برگ آزمون‌های چهارگزینه‌ای. موتور تشخیص علامت از سامانهٔ آشنا گرفته شده و در مرورگر اجرا می‌شود.

## استفاده

1. برای آزمون‌های حداکثر ۹۰ سؤال، فرم ۹۰ سؤالی A5 را چاپ کنید. برای ۹۱ تا ۱۶۰ سؤال، فرم ۱۶۰ سؤالی A4 را چاپ کنید. چاپ را روی اندازهٔ واقعی ۱۰۰٪ تنظیم کنید و سرصفحه و پاصفحه را خاموش کنید.
2. کلید را به‌ترتیب سؤال‌ها وارد کنید، مانند «۱ ۲ ۳ ۴ ۱ ۲». برای سؤال حذف‌شده «-» بگذارید. نمرهٔ منفی را مطابق آزمون روشن یا خاموش کنید.
3. فایل‌های PDF، JPG یا PNG را انتخاب کنید و «خواندن پاسخ‌برگ‌ها» را بزنید. هر چهار مربع گوشه و کد QR را در تصویر نگه دارید. محدودیت هر فایل ۵۰ مگابایت و هر PDF ۲۰۰ صفحه است.
4. برای ثبت نام یا کد فرد، یا بازبینی گزینه‌های علامت‌خورده، ردیف را باز کنید. «ورود دستی» برای ثبت مستقیم پاسخ‌ها در دسترس است.
5. «دریافت CSV» ردیف‌های آماده را صادر می‌کند. در گزینهٔ نمرهٔ منفی، سهم هر پاسخ غلط منفی یک‌سوم یک پاسخ درست است. پاسخ چندعلامتی تأییدشده غلط محاسبه می‌شود.

«آزمایش با پاسخ‌برگ نمونه» یک برگهٔ ساختگی برای تمرین دارد. صفحه داده‌ها را در حافظهٔ همان مرورگر پردازش می‌کند. پیش از بستن یا بارگیری دوبارهٔ صفحه، CSV را ذخیره کنید. دریافت اولیهٔ موتور اسکن و PDFخوان به اتصال به jsDelivr نیاز دارد.

## اجرای محلی

این پروژه ایستا است. در پوشهٔ مخزن یک وب‌سرور محلی اجرا کنید.

    python -m http.server 8000 --bind 127.0.0.1

سپس [صفحهٔ محلی](http://127.0.0.1:8000/) را باز کنید. ثبت دستی و محاسبهٔ نمره پس از بارگیری صفحه در خود مرورگر انجام می‌شود. اسکن در Web Worker با Pyodide، OpenCV، NumPy و Pillow انجام می‌شود. PDF.js صفحات PDF را برای موتور تشخیص به تصویر تبدیل می‌کند.

## توسعه

- آزمون‌های محاسبه و CSV با دستور `node --test tests/grading.test.mjs` اجرا می‌شوند.
- آزمون موتور با `python -m pip install opencv-python-headless numpy Pillow PyMuPDF` و `python -m unittest discover -s tests -p test_engine.py` اجرا می‌شود.
- هندسهٔ فرم‌ها در `engine/layouts.json` است. برای بازسازی ماتریس QR فرم‌های عمومی `python engine/make_symbols.py` را اجرا کنید.
- کد پروژه با [مجوز MIT](LICENSE) منتشر شده است. وابستگی‌های بیرونی مجوزهای خود را دارند. [Pyodide](https://github.com/pyodide/pyodide) · [OpenCV](https://github.com/opencv/opencv) · [PDF.js](https://github.com/mozilla/pdf.js)

---

# Ashna Exam Grader

A Persian, browser-based tool for printable multiple-choice answer sheets, optical mark recognition, manual review, and CSV export. Use the [public app](https://avanstudio.github.io/ashna-exam-grader/) or serve this repository with a static HTTP server. The first optical scan downloads a pinned Pyodide runtime and packages. Answer sheets and grades are processed locally in the browser.
