import { readFile } from 'node:fs/promises';
import { sheetSvg } from '../sheets.mjs';

globalThis.fetch = async path => new Response(await readFile(path));
process.stdout.write(await sheetSvg(Number(process.argv[2]), JSON.parse(process.argv[3])));
