import { describe, expect, it } from 'vitest';
import { buildCsvText, escapeCsvCell } from '../csv';

describe('csv helpers', () => {
  it('leaves plain values untouched', () => {
    expect(escapeCsvCell('LUMEX')).toBe('LUMEX');
    expect(escapeCsvCell(1250)).toBe('1250');
  });

  it('quotes cells containing commas, quotes or newlines', () => {
    expect(escapeCsvCell('Երևան, Կենտրոն')).toBe('"Երևան, Կենտրոն"');
    expect(escapeCsvCell('say "hi"')).toBe('"say ""hi"""');
    expect(escapeCsvCell('line1\nline2')).toBe('"line1\nline2"');
  });

  it('normalises null and undefined to an empty cell', () => {
    expect(escapeCsvCell(null)).toBe('');
    expect(escapeCsvCell(undefined)).toBe('');
  });

  it('prepends a BOM so Excel keeps Armenian/Cyrillic text intact', () => {
    const csv = buildCsvText(['a'], [['b']]);
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    expect(csv.slice(1)).toBe('a\nb');
  });

  it('joins header and rows with newlines and escapes each row', () => {
    const csv = buildCsvText(
      ['id', 'name'],
      [
        [1, 'Cordless drill'],
        [2, 'Հորատիչ, 18V'],
      ],
    );
    expect(csv.slice(1)).toBe('id,name\n1,Cordless drill\n2,"Հորատիչ, 18V"');
  });

  it('handles an empty row set by emitting only the header', () => {
    expect(buildCsvText(['id', 'name'], []).slice(1)).toBe('id,name');
  });

  it('neutralises formula payloads so an export cannot execute on open', () => {
    expect(escapeCsvCell('=1+1')).toBe("'=1+1");
    // Quoting and doubling still apply on top of the text-marker prefix.
    expect(escapeCsvCell('=HYPERLINK("http://evil","x")')).toBe(
      `"'=HYPERLINK(""http://evil"",""x"")"`,
    );
    expect(escapeCsvCell('+37491554433')).toBe("'+37491554433");
    expect(escapeCsvCell('@SUM(A1)')).toBe("'@SUM(A1)");
    expect(escapeCsvCell('=1,2')).toBe(`"'=1,2"`);
    // Real numbers keep their sign; only text needs the text-marker prefix.
    expect(escapeCsvCell(-5)).toBe('-5');
    expect(escapeCsvCell('Լուսավոր')).toBe('Լուսավոր');
  });
});
