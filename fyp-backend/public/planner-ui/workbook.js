/* CSV and single-sheet XLSX helpers. XLSX archives are read locally. */
(() => {
  const utf8 = new TextEncoder(), decode = new TextDecoder();
  const xml = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&apos;' }[c]));
  function parseCSV(source) {
    const rows = [];
    let row = [], value = '', quoted = false;
    source = source.replace(/^\uFEFF/, '');
    const delimiter = source.split(/\r?\n/, 1)[0].includes('\t') ? '\t' : ',';
    for (let i = 0; i <= source.length; i++) {
      const ch = source[i];
      if (ch === '"') {
        if (quoted && source[i + 1] === '"') { value += '"'; i++; }
        else quoted = !quoted;
      } else if (!quoted && (ch === delimiter || ch === '\r' || ch === '\n' || ch === undefined)) {
        row.push(value); value = '';
        if (ch !== delimiter) {
          if (row.some(cell => cell.trim())) rows.push(row);
          row = [];
          if (ch === '\r' && source[i + 1] === '\n') i++;
        }
      } else if (ch !== undefined) value += ch;
    }
    if (quoted) throw new Error('CSV has an unfinished quote.');
    return rows;
  }

  async function importFile(file) {
    if (file.size > 2_000_000) throw new Error('Choose a spreadsheet under 2 MB.');
    if (!/\.xlsx$/i.test(file.name)) return parseCSV(await file.text());
    const bytes = new Uint8Array(await file.arrayBuffer());
    const view = new DataView(bytes.buffer);
    let end = bytes.length - 22;
    while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--;
    if (end < 0) throw new Error('This file is not a valid Excel workbook.');
    const count = view.getUint16(end + 10, true);
    let offset = view.getUint32(end + 16, true);
    const entries = new Map();
    for (let i = 0; i < count; i++) {
      if (offset + 46 > bytes.length || view.getUint32(offset, true) !== 0x02014b50) throw new Error('Invalid workbook directory.');
      const nameLength = view.getUint16(offset + 28, true);
      const name = decode.decode(bytes.subarray(offset + 46, offset + 46 + nameLength));
      entries.set(name, { method: view.getUint16(offset + 10, true), packed: view.getUint32(offset + 20, true), size: view.getUint32(offset + 24, true), start: view.getUint32(offset + 42, true) });
      offset += 46 + nameLength + view.getUint16(offset + 30, true) + view.getUint16(offset + 32, true);
    }
    async function entry(name) {
      const item = entries.get(name);
      if (!item) return '';
      if (item.size > 4_000_000 || item.start + 30 > bytes.length) throw new Error('Workbook entry is too large or invalid.');
      const begin = item.start + 30 + view.getUint16(item.start + 26, true) + view.getUint16(item.start + 28, true);
      const data = bytes.subarray(begin, begin + item.packed);
      if (item.method === 0) return decode.decode(data);
      if (item.method !== 8 || typeof DecompressionStream === 'undefined') throw new Error('Export the workbook as CSV on this device.');
      const reader = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
      const chunks = [];
      let total = 0;
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        total += value.length;
        if (total > 4_000_000) { await reader.cancel(); throw new Error('Workbook entry is too large.'); }
        chunks.push(value);
      }
      return new Blob(chunks).text();
    }
    const parse = source => new DOMParser().parseFromString(source, 'application/xml');
    const sheet = await entry('xl/worksheets/sheet1.xml');
    if (!sheet) throw new Error('The first worksheet is missing.');
    const strings = [...parse(await entry('xl/sharedStrings.xml')).getElementsByTagName('si')].map(node =>
      [...node.getElementsByTagName('t')].map(part => part.textContent).join(''));
    return [...parse(sheet).getElementsByTagName('row')].map(row => {
      const result = [];
      for (const cell of row.getElementsByTagName('c')) {
        const letters = cell.getAttribute('r')?.match(/^[A-Z]+/)?.[0] || 'A';
        const index = [...letters].reduce((sum, ch) => sum * 26 + ch.charCodeAt(0) - 64, 0) - 1;
        if (index > 100) continue;
        const value = cell.getElementsByTagName('v')[0]?.textContent ?? '';
        result[index] = cell.getAttribute('t') === 's' ? strings[Number(value)] ?? ''
          : cell.getAttribute('t') === 'inlineStr' ? [...cell.getElementsByTagName('t')].map(part => part.textContent).join('') : value;
      }
      return result;
    });
  }

  function excel(rows) {
    const contentType = 'http://schemas.openxmlformats.org/package/2006/content-types';
    const relations = 'http://schemas.openxmlformats.org/package/2006/relationships';
    const office = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
    const sheetNs = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
    const sheet = rows.map((row, index) => '<row r="' + (index + 1) + '">' + row.map((value, col) =>
      '<c t="inlineStr" r="' + String.fromCharCode(65 + col) + (index + 1) + '"><is><t xml:space="preserve">' + xml(value) + '</t></is></c>').join('') + '</row>').join('');
    const files = {
      '[Content_Types].xml': '<Types xmlns="' + contentType + '"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>',
      '_rels/.rels': '<Relationships xmlns="' + relations + '"><Relationship Id="rId1" Type="' + office + '/officeDocument" Target="xl/workbook.xml"/></Relationships>',
      'xl/workbook.xml': '<workbook xmlns="' + sheetNs + '" xmlns:r="' + office + '"><sheets><sheet name="Guests" sheetId="1" r:id="rId1"/></sheets></workbook>',
      'xl/_rels/workbook.xml.rels': '<Relationships xmlns="' + relations + '"><Relationship Id="rId1" Type="' + office + '/worksheet" Target="worksheets/sheet1.xml"/></Relationships>',
      'xl/worksheets/sheet1.xml': '<worksheet xmlns="' + sheetNs + '"><sheetData>' + sheet + '</sheetData></worksheet>',
    };
    return zip(files);
  }

  function zip(files, type = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet') {
    const payload = [], directory = [];
    let offset = 0, directorySize = 0;
    for (const [name, value] of Object.entries(files)) {
      const data = typeof value === 'string' ? utf8.encode(value) : value, nameBytes = utf8.encode(name), local = new Uint8Array(30), central = new Uint8Array(46);
      let crc = -1;
      for (const byte of data) {
        crc ^= byte;
        for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
      }
      const write = (buffer, values) => {
        const view = new DataView(buffer.buffer);
        for (const [index, value, short] of values) view[short ? 'setUint16' : 'setUint32'](index, value, true);
      };
      write(local, [[0,0x04034b50],[4,20,true],[14,~crc],[18,data.length],[22,data.length],[26,nameBytes.length,true]]);
      write(central, [[0,0x02014b50],[4,20,true],[6,20,true],[16,~crc],[20,data.length],[24,data.length],[28,nameBytes.length,true],[42,offset]]);
      payload.push(local, nameBytes, data);
      directory.push(central, nameBytes);
      offset += local.length + nameBytes.length + data.length;
      directorySize += central.length + nameBytes.length;
    }
    const end = new Uint8Array(22), view = new DataView(end.buffer), count = Object.keys(files).length;
    view.setUint32(0,0x06054b50,true);
    view.setUint16(8,count,true); view.setUint16(10,count,true);
    view.setUint32(12,directorySize,true); view.setUint32(16,offset,true);
    return new Blob([...payload,...directory,end], { type });
  }
  window.plannerWorkbook = { importFile, excel, xml, zip };
})();
