# Avan Exam Grader

[Open the grader](https://avanstudio.github.io/ashna-exam-grader/) · [باز کردن نسخهٔ فارسی](https://avanstudio.github.io/ashna-exam-grader/?lang=fa)

Print and grade multiple-choice answer sheets in your browser. Avan Exam Grader uses the optical mark recognition engine developed for the Ashna school panel. It is available in English (default), Persian, Arabic, Spanish, French, German, Portuguese, Turkish, Russian, and Simplified Chinese.

## How to use it

1. Print the A5 sheet for up to 90 questions or the A4 sheet for 91–160 questions. Print at actual size (100%) and disable headers and footers.
2. Enter each correct choice in question order, for example `1 2 3 4 1 2`. Use a hyphen for each omitted question. Enable or disable negative marking according to your exam rules.
3. Select PDF, JPG, or PNG files and choose **Read answer sheets**. Keep the four corner marks and QR code visible. Each file can be up to 50 MB. A PDF can have up to 200 pages.
4. Open a row to enter a candidate name or ID, check flagged answers, or correct readings against the scan. Manual entry is also available.
5. Download the ready rows as a CSV. With negative marking enabled, a wrong answer subtracts one-third of a correct answer. A confirmed multiple mark counts as wrong.

**Try a sample sheet** runs a synthetic example. Files and grades are processed in the browser and held for the current page session. Save your results before closing or reloading the page. The first optical scan loads Pyodide and its packages from the grader site. Opening a PDF also loads the site's copy of PDF.js.

## Local development

Serve this directory over HTTP and open [the local app](http://127.0.0.1:8000/).

~~~sh
python -m http.server 8000 --bind 127.0.0.1
~~~

- Run scoring, CSV, and translation checks with `node --test tests/*.test.mjs`.
- For native OMR checks, install `opencv-python-headless numpy Pillow PyMuPDF` and run `python -m unittest discover -s tests -p test_engine.py`.
- Use `python engine/make_symbols.py` to regenerate the two public QR templates. Geometry is defined in `engine/layouts.json`.
- The application uses the [MIT license](LICENSE). The Persian interface uses [Vazir by Saber Rastikerdar](assets/Vazir-LICENSE.txt). [Pyodide](https://github.com/pyodide/pyodide), [OpenCV](https://github.com/opencv/opencv), and [PDF.js](https://github.com/mozilla/pdf.js) retain their licenses.

# سامانه تصحیح آزمون آوان

سامانهٔ آزاد چاپ و تصحیح پاسخ‌برگ آزمون چهارگزینه‌ای با موتور تشخیص علامت آشنا. از منوی زبان «فارسی» را انتخاب کنید. زبان پیش‌فرض انگلیسی است.

۱. برای آزمون‌های حداکثر ۹۰ سؤال، فرم A5 و برای ۹۱ تا ۱۶۰ سؤال، فرم A4 را در اندازهٔ واقعی چاپ کنید.
۲. گزینه‌های صحیح را به‌ترتیب سؤال وارد کنید. برای سؤال حذف‌شده خط تیره بنویسید.
۳. فایل‌های PDF، JPG یا PNG را با چهار نشان گوشه و کد QR کامل بخوانید.
۴. پاسخ‌های علامت‌خورده را در پیش‌نمایش بازبینی کنید و نام یا کد آزمون‌دهنده را بنویسید. ورود دستی هم در دسترس است.
۵. نتیجه‌های آماده را به‌صورت CSV بگیرید. فایل‌ها در مرورگر پردازش می‌شوند و با بستن صفحه داده‌های موقت از بین می‌روند.
