# Avan Exam Grader

Avan Exam Grader is a free, open-source tool for grading paper-based multiple-choice exams in a web browser. It gives teachers and school teams one workflow for printing answer sheets, reading marked choices, reviewing uncertain scans, and exporting grades. The app requires no account. Answer sheets, candidate details, and grades are processed on the user's device.

[Open the grader](https://avanstudio.github.io/avan/) · [Open the Persian interface](https://avanstudio.github.io/avan/?lang=fa) · [Try a synthetic sample](https://avanstudio.github.io/avan/?demo=1)

## Why this project exists

Paper exams are practical in many classrooms, but transferring hundreds of marked choices into a spreadsheet takes time. Avan automates the first pass with optical mark recognition (OMR) and gives the teacher a way to check flagged answers against the scan. Manual entry is available for sheets that the scanner cannot read. The CSV export fits into existing spreadsheet and school reporting workflows.

The OMR engine was developed for the Ashna school panel. Avan makes that engine available as a standalone application that schools can use without an Ashna installation or host on their own static web server. The interface supports ten languages, including Persian and Arabic with right-to-left layouts.

## Quick start

1. **Print a sheet.** Use the [A5 portrait template](https://avanstudio.github.io/avan/?print=90) for exams with up to 90 questions or the [A4 portrait template](https://avanstudio.github.io/avan/?print=160) for 91–160 questions. Select the matching paper size, print at actual size (100%), and turn off browser headers and footers. The print dialog can also save a blank sheet as a PDF.
2. **Enter the answer key.** Enter choices `1`–`4` in question order, for example `1 2 - 4 1 2`. A hyphen omits that question from scoring while preserving its position on the sheet. The key must contain at least one scored question. Latin, Persian, and Arabic-Indic digits are accepted. Negative marking is enabled by default and can be turned off.
3. **Read the completed sheets.** Select one or more PDF, JPEG, or PNG files and choose **Read answer sheets**. The app accepts files up to 50 MiB each and PDFs up to 200 pages. Use a clear scan or a well-lit photo of the full sheet, with the four corner marks and QR code visible. These marks let the scanner align the page and identify its template.
4. **Review and correct.** Open a result to inspect the scan preview when available, add a candidate name or ID, and correct the recorded choices. Uncertain marks, marks beyond the end of the key, and sheets read as entirely blank can require confirmation. Choose **Enter answers manually** to add a result without scanning, or open a failed row to recover it manually. Enter one value per question in key order. Use `1`–`4` for choices, `0` for a blank, and `M` for multiple marks.
5. **Export the grades.** Choose **Download CSV** to save the rows marked ready. Check pending and failed rows before finalizing the batch. The export contains the candidate name or ID, sheet source, correct, wrong and blank counts, the number of scored questions, and the score percentage.

Choose **Try a sample sheet** to see a generated answer sheet go through the scanner without using student data.

## Scoring and review

| Response | How it is scored |
| --- | --- |
| Correct choice | One point |
| Wrong choice or confirmed multiple mark | Zero points with negative marking off, or a deduction of one-third of a point with it on |
| Blank response | Zero points |
| Question omitted with a hyphen in the key | Excluded from the score and all counts |

The percentage is the points earned divided by the number of scored questions, multiplied by 100. For example, four correct answers, three wrong answers and three blanks on a ten-question exam produce **40%** with negative marking off and **30%** with it on. The score can be negative when deductions exceed points earned.

OMR interprets the position and darkness of marks. Faint or erased marks, shadows, skewed photos, and cropped sheets can affect the reading. If a sheet fails, rescan it with all registration marks visible or enter the answers manually. Review the results before using them as official grades.

## Privacy and session data

The hosted app serves static files. On the first scan, the browser loads Pyodide and its scanning packages from the grader site. For PDF input, it also loads the site's bundled PDF.js. The browser reads the selected files and runs recognition and scoring locally. Exam files, candidate details, and grades are processed without uploading them to a grading server.

The answer key, scan previews, and results are kept in the current page session. Download the CSV before refreshing or closing the page. Store the downloaded file according to your school's handling rules for student records.

## Languages

The interface is available in English (default), Persian, Arabic, Spanish, French, German, Portuguese, Turkish, Russian, and Simplified Chinese. Select a language in the app header or open a link such as [the Persian grader](https://avanstudio.github.io/avan/?lang=fa) to start in that language.

## How it works

| Component | Responsibility |
| --- | --- |
| [`app.mjs`](app.mjs) and [`i18n.mjs`](i18n.mjs) | Grading workflow, scan review, localized interface and labels |
| [`sheets.mjs`](sheets.mjs) and [`engine/layouts.json`](engine/layouts.json) | Printable SVG answer sheets and the layout geometry shared with the scanner |
| [`scanner.mjs`](scanner.mjs) and [`scan-worker.js`](scan-worker.js) | File validation, PDF rasterization with PDF.js, and dispatch to the recognition engine in a separate Web Worker |
| [`engine/browser_scan.py`](engine/browser_scan.py) and [`engine/reader.py`](engine/reader.py) | Python and OpenCV recognition engine running in Pyodide, including page alignment, mark detection, and scan previews |
| [`grading.mjs`](grading.mjs) | Answer parsing, scoring, and UTF-8 CSV generation |

## Run locally or host a copy

Clone the repository and serve its root over HTTP. The app uses the runtime and libraries bundled in the repository.

~~~sh
git clone https://github.com/Avanstudio/avan.git
cd avan
python -m http.server 8000 --bind 127.0.0.1
~~~

Open [http://127.0.0.1:8000/](http://127.0.0.1:8000/) in a current browser with JavaScript and WebAssembly enabled. To self-host, serve the repository's static files with the directory structure intact, including `engine/` and `vendor/`. The public demo is hosted on GitHub Pages.

### Tests and development

From the repository root, run the JavaScript tests for key parsing, scoring, CSV export, and language coverage.

~~~sh
node --test tests/*.test.mjs
~~~

The native recognition test uses Python and Node.js. Install the Python dependencies and run the test below. It checks generated examples of both public answer sheet sizes.

~~~sh
python -m pip install opencv-python-headless numpy Pillow PyMuPDF
python -m unittest discover -s tests -p test_engine.py
~~~

If you change the public template identifiers, regenerate the QR template data with `python engine/make_symbols.py`. For changes to sheet geometry, check the print view at 100% scale and test recognition with a synthetic sheet.

## Maintenance and contributions

Avan Studio maintains the project. Open a [GitHub issue](https://github.com/Avanstudio/avan/issues) for a bug report, translation correction, or feature request. For scan problems, include the template size, browser, input format, and steps to reproduce the issue. Use a synthetic or anonymized sample when attaching an answer sheet.

Maintenance priorities include regression tests for scan quality, review of scoring changes, and translation coverage. These are also the planned uses for Codex, particularly generating synthetic test cases, reviewing changes to grading logic, and checking consistency across languages.

## License and credits

Avan Exam Grader is distributed under the [MIT license](LICENSE). The Persian interface uses [Vazir by Saber Rastikerdar](assets/Vazir-LICENSE.txt). [Pyodide](https://github.com/pyodide/pyodide), [OpenCV](https://github.com/opencv/opencv), and [PDF.js](https://github.com/mozilla/pdf.js) retain their respective licenses.
