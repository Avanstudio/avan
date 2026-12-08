import './vendor/pyodide-0.28.2/pyodide.asm.js';
import { loadPyodide } from './vendor/pyodide-0.28.2/pyodide.mjs';

const runtimeUrl = new URL('./vendor/pyodide-0.28.2/', self.location.href).href;
const sources = ['layout.py', 'layouts.json', 'private_paths.py', 'reader.py', 'browser_scan.py'];
let runtime;

async function loadScanner() {
  const pyodide = await loadPyodide({ indexURL: runtimeUrl });
  const engine = pyodide.loadPackage(['opencv-python', 'pillow']);
  const sourceFiles = Promise.all(sources.map(async name => {
    const response = await fetch(new URL('./engine/' + name, self.location.href));
    if (!response.ok) throw new Error('scanner_file_unavailable');
    return [name, new Uint8Array(await response.arrayBuffer())];
  }));
  const [, files] = await Promise.all([engine, sourceFiles]);
  pyodide.FS.mkdir('/engine');
  for (const [name, content] of files) pyodide.FS.writeFile('/engine/' + name, content);
  pyodide.runPython("import sys\nsys.path.insert(0, '/engine')\nfrom browser_scan import scan_to_files");
  return pyodide;
}

self.onmessage = async ({ data }) => {
  let stage = 'runtime';
  try {
    runtime ??= loadScanner();
    const pyodide = await runtime;
    stage = 'image';
    pyodide.FS.writeFile('/input', new Uint8Array(data));
    try {
      const rows = JSON.parse(pyodide.runPython("from pathlib import Path\nscan_to_files(Path('/input').read_bytes())"));
      const transfers = [];
      for (const [index, row] of rows.entries()) {
        if (!row.hasPreview) continue;
        const path = '/preview-' + index + '.jpg';
        row.preview = pyodide.FS.readFile(path).buffer;
        transfers.push(row.preview);
        pyodide.FS.unlink(path);
      }
      self.postMessage({ rows }, transfers);
    } finally {
      pyodide.FS.unlink('/input');
    }
  } catch (error) {
    console.error(error);
    self.postMessage({ error: 'scan_failed', stage, detail: String(error) });
  }
};
