import mammoth from 'mammoth';
import ExcelJS from 'exceljs';
import { parse } from 'csv-parse/browser/esm/sync';
import { stringify } from 'csv-stringify/browser/esm/sync';
import { textToPdf, type LoadDocumentFont } from './text-to-pdf';

type DocumentInput = Buffer | ArrayBuffer;

export function getDocumentMimeType(format: string): string {
  const mimeMap: Record<string, string> = {
    pdf: 'application/pdf',
    docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    csv: 'text/csv',
    txt: 'text/plain',
  };
  return mimeMap[format.toLowerCase()] || 'application/octet-stream';
}

async function csvToXlsx(csvText: string): Promise<ArrayBuffer> {
  const records = parse(csvText, {
    bom: true,
    relax_column_count: true,
    skip_empty_lines: true,
    trim: true,
  }) as string[][];

  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Sheet1');
  for (const row of records) sheet.addRow(row);

  sheet.columns.forEach(column => {
    let maxLength = 10;
    column.eachCell?.({ includeEmpty: false }, cell => {
      maxLength = Math.max(maxLength, Math.min(cell.text.length, 50));
    });
    column.width = maxLength + 2;
  });

  if (sheet.rowCount > 0) {
    const header = sheet.getRow(1);
    header.font = { bold: true };
    header.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2E8F0' } };
  }

  return workbook.xlsx.writeBuffer();
}

function csvCellText(cell: ExcelJS.Cell): string {
  // Read cached formula results directly so numeric zero and Boolean false
  // survive. ExcelJS cell.text displays rich text, links, and error values.
  const value = cell.type === ExcelJS.ValueType.Formula ? cell.result : cell.value;
  if (value instanceof Date) return value.toISOString();
  if (cell.type !== ExcelJS.ValueType.Formula) return cell.text;
  if (value == null) return '';
  return typeof value === 'object' && 'error' in value ? value.error : String(value);
}

async function xlsxToCsv(input: DocumentInput): Promise<Uint8Array> {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(input instanceof ArrayBuffer ? input : Uint8Array.from(input).buffer);
  const sheet = workbook.worksheets[0];
  if (!sheet) throw new Error('No worksheets found in the Excel file.');

  const rows: string[][] = [];
  sheet.eachRow({ includeEmpty: true }, row => {
    rows.push(Array.from({ length: row.cellCount }, (_, column) => csvCellText(row.getCell(column + 1))));
  });
  return new TextEncoder().encode(stringify(rows));
}

export async function convertDocumentContents(
  input: DocumentInput,
  from: string,
  to: string,
  loadFont: LoadDocumentFont,
): Promise<Uint8Array> {
  const key = `${from.toLowerCase()}-to-${to.toLowerCase()}`;

  switch (key) {
    case 'docx-to-pdf':
    case 'docx-to-txt': {
      const docx = input instanceof ArrayBuffer ? { arrayBuffer: input } : { buffer: input };
      const { value: text } = await mammoth.extractRawText(docx);
      return key === 'docx-to-pdf' ? textToPdf(text, loadFont) : new TextEncoder().encode(text);
    }
    case 'csv-to-xlsx':
      return new Uint8Array(await csvToXlsx(new TextDecoder().decode(input)));
    case 'xlsx-to-csv':
      return xlsxToCsv(input);
    case 'txt-to-pdf':
      return textToPdf(new TextDecoder().decode(input), loadFont);
    default:
      throw new Error(`Document conversion from ${from.toUpperCase()} to ${to.toUpperCase()} is not supported.`);
  }
}
