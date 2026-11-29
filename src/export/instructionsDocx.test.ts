import { describe, expect, it } from 'vitest';
import { FIXTURE_108, FIXTURE_111 } from '../engine/fixtures';
import { buildInstructionsDocxXml, fmtDateHindi, fmtMonthDayHindi } from './instructionsDocx';

describe('instructionsDocx', () => {
  it('formats dates into Arabic-Indic (Hindi) digits cleanly', () => {
    expect(fmtDateHindi('2023-12-30')).toBe('٢٠٢٣/١٢/٣٠');
    expect(fmtDateHindi('2024-01-07')).toBe('٢٠٢٤/٠١/٠٧');
    expect(fmtMonthDayHindi('2024-05-11')).toBe('٠٥/١١');
  });

  it('produces all four sections with Hindi digits only inside text nodes for Course 108', () => {
    const xml = buildInstructionsDocxXml(FIXTURE_108);

    // Every <w:t> text content must have zero Western ASCII digits (0-9)
    const textNodes = [...xml.matchAll(/<w:t[^>]*>([^<]*)<\/w:t>/g)].map(m => m[1]);
    expect(textNodes.length).toBeGreaterThan(20);
    for (const t of textNodes) {
      expect(t).not.toMatch(/[0-9]/);
    }

    const joined = textNodes.join('\n');
    expect(joined).toContain('أولاً : تنظيم التدريب :');
    expect(joined).toContain('ثانياً : حساب أيام وساعات التدريب القتالى :');
    expect(joined).toContain('ثالثاً : الموضوعات التى بها تدريب ليلى :');
    expect(joined).toContain('رابعاً : المطالب :');
    expect(joined).toContain('ملحوظة :');
    expect(joined).toContain('مع أطيب التمنيات بالنجاح والتوفيق ،،،');

    // Page border and march/security table
    expect(xml).toContain('<w:pgBorders');
    expect(joined).toContain('طابور السير (ساعة)');
    expect(joined).toContain('الأمن الحربى (ساعة)');
    expect(joined).toContain('يناير');
    expect(joined).toContain('يونيه');

    // Exact Course 108 dates & numbers in Hindi digits
    expect(joined).toContain('٢٠٢٤ / ٢٠٢٥');
    expect(joined).toContain('٢٠٢٣/١٢/٣٠');
    expect(joined).toContain('٢٠٢٤/٠٦/٢٨');
    expect(joined).toContain('٢٠٢٤/٠١/١٢');
    expect(joined).toContain('٢٠٢٤/٠٥/١٨');
    expect(joined).toContain('٢٠٢٤/٠٥/٢٤');
    expect(joined).toContain('٢٠٢٤/٠٣/١١');
    expect(joined).toContain('٢٠٢٤/٠٤/٠٩');
    expect(joined).toContain('٠٥/١١');
    expect(joined).toContain('٠٥/١٧');
    expect(joined).toContain('١٦ ، ٢٣');
  });

  it('handles Course 111 (second period) with Hindi digits only', () => {
    const xml = buildInstructionsDocxXml(FIXTURE_111);
    const textNodes = [...xml.matchAll(/<w:t[^>]*>([^<]*)<\/w:t>/g)].map(m => m[1]);
    for (const t of textNodes) {
      expect(t).not.toMatch(/[0-9]/);
    }
    const joined = textNodes.join('\n');
    expect(joined).toContain('الفترة التدريبية الثانية');
    expect(joined).toContain('٢٠٢٥ / ٢٠٢٦');
    expect(joined).toContain('من الأسبوع رقم (٢٧) حتى الأسبوع رقم (٥٢)');
  });
});
