# Browser runtime dependencies

The published grader serves these dependencies from its own origin.

- `pyodide-0.28.2` contains the required files from the [Pyodide 0.28.2 binary distribution](https://cdn.jsdelivr.net/pyodide/v0.28.2/full/). The upstream version is [Pyodide 0.28.2](https://github.com/pyodide/pyodide/tree/0.28.2). The binary wheels for OpenCV 4.11.0.86, NumPy 2.2.5 and Pillow 11.3.0 include their license metadata. `pyodide-lock.json` records their checksums. The Pyodide and CPython license texts are included alongside the runtime.
- `pdfjs-5.6.205` contains the legacy browser module and its worker plus the CMaps, standard fonts, color profiles and WebAssembly resources from [pdfjs-dist 5.6.205](https://www.npmjs.com/package/pdfjs-dist/v/5.6.205). PDF.js and the included resources retain the accompanying licenses.
