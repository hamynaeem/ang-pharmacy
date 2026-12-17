import { describe, expect, it } from 'vitest';
import { strFromU8, unzipSync } from 'fflate';
import { createReportWorkbook } from './report-export';

describe('createReportWorkbook', () => {
  it('creates a valid Excel package with escaped text and numeric cells', async () => {
    const workbook = await createReportWorkbook([{
      reference: 'SALE-1',
      name: 'Medicine & <batch>',
      date: 'Dec 16, 2026',
      quantity: 2,
      amount: 25.5,
      profit: 7.5,
      status: '=HYPERLINK("https://example.test")'
    }], 'Sales report');
    const archive = unzipSync(workbook);
    const sheet = strFromU8(archive['xl/worksheets/sheet1.xml']);
    const workbookXml = strFromU8(archive['xl/workbook.xml']);
    const parsedSheet = new DOMParser().parseFromString(sheet, 'application/xml');

    expect(workbook.length).toBeGreaterThan(0);
    expect(parsedSheet.querySelector('parsererror')).toBeNull();
    expect(sheet).toContain('Medicine &amp; &lt;batch&gt;');
    expect(sheet).toContain('<c r="E2"><v>25.5</v></c>');
    expect(sheet).toContain('=HYPERLINK(&quot;https://example.test&quot;)');
    expect(workbookXml).toContain('name="Sales report"');
  });
});
