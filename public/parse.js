// Reads uploaded files into plain text in the browser. Files never leave the
// device as files: only their extracted text is sent to the model.
// Page, sheet and slide markers ([[Page 4]]) let the verifier say where a
// passage was found.

const MAX_PAGES = 150;

function loadScript(src, globalName) {
  if (window[globalName]) return Promise.resolve(window[globalName]);
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src;
    s.onload = () => (window[globalName] ? resolve(window[globalName]) : reject(new Error(`${globalName} did not load`)));
    s.onerror = () => reject(new Error(`Could not load ${src}`));
    document.head.appendChild(s);
  });
}

let pdfjs = null;
async function readPdf(buf) {
  if (!pdfjs) {
    pdfjs = await import('/vendor/pdf.min.mjs');
    pdfjs.GlobalWorkerOptions.workerSrc = '/vendor/pdf.worker.min.mjs';
  }
  const doc = await pdfjs.getDocument({ data: buf }).promise;
  const n = Math.min(doc.numPages, MAX_PAGES);
  const parts = [];
  for (let p = 1; p <= n; p++) {
    const page = await doc.getPage(p);
    const tc = await page.getTextContent();
    let line = '', lines = [];
    for (const it of tc.items) {
      line += it.str;
      if (it.hasEOL) { lines.push(line); line = ''; } else if (it.str && !it.str.endsWith(' ')) line += ' ';
    }
    if (line.trim()) lines.push(line);
    parts.push(`[[Page ${p}]]\n${lines.map(l => l.replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n')}`);
  }
  const text = parts.join('\n');
  const words = text.replace(/\[\[Page \d+\]\]/g, '').trim();
  if (!words) throw new Error('No text found. It may be a scanned PDF, which this prototype cannot read yet.');
  return { text, meta: `${doc.numPages} page${doc.numPages === 1 ? '' : 's'}${doc.numPages > n ? `, first ${n} read` : ''}` };
}

async function readDocx(buf) {
  const mammoth = await loadScript('/vendor/mammoth.browser.min.js', 'mammoth');
  const { value } = await mammoth.extractRawText({ arrayBuffer: buf });
  const text = value.replace(/\n{3,}/g, '\n\n').trim();
  if (!text) throw new Error('No text found in this Word file.');
  return { text, meta: `${countWords(text).toLocaleString('en-IN')} words` };
}

async function readSheet(buf) {
  const XLSX = await loadScript('/vendor/xlsx.full.min.js', 'XLSX');
  const wb = XLSX.read(buf, { type: 'array' });
  const parts = wb.SheetNames.map(name => {
    const rows = XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, raw: false, blankrows: false, defval: '' });
    const csv = rows.map(r => r.map(c => String(c).trim()).join(' | ').replace(/( \| )+$/, '')).filter(r => r.replace(/[ |]/g, '')).join('\n');
    return `[[Sheet: ${name}]]\n${csv}`;
  });
  return { text: parts.join('\n'), meta: `${wb.SheetNames.length} sheet${wb.SheetNames.length === 1 ? '' : 's'}` };
}

const countWords = t => (t.match(/\S+/g) || []).length;

export const ACCEPT = '.pdf,.docx,.xlsx,.xls,.csv,.txt,.md,.json,.html,.htm,.eml';

export async function readFile(file) {
  const ext = (file.name.split('.').pop() || '').toLowerCase();
  if (file.size > 15 * 1024 * 1024) throw new Error('Files over 15 MB are not supported in this prototype.');
  if (ext === 'pdf') return readPdf(await file.arrayBuffer());
  if (ext === 'docx') return readDocx(await file.arrayBuffer());
  if (ext === 'xlsx' || ext === 'xls') return readSheet(await file.arrayBuffer());
  if (ext === 'doc' || ext === 'ppt' || ext === 'pptx') throw new Error(`.${ext} files are not supported yet. Save it as PDF or .docx.`);
  if (['txt', 'md', 'csv', 'json', 'eml', 'html', 'htm'].includes(ext) || file.type.startsWith('text/')) {
    let text = await file.text();
    if (ext === 'html' || ext === 'htm') {
      const d = new DOMParser().parseFromString(text, 'text/html');
      d.querySelectorAll('script,style').forEach(n => n.remove());
      text = d.body.innerText;
    }
    text = text.trim();
    if (!text) throw new Error('This file is empty.');
    return { text, meta: `${countWords(text).toLocaleString('en-IN')} words` };
  }
  throw new Error('Unsupported file type. Use PDF, Word (.docx), Excel, CSV or text.');
}
