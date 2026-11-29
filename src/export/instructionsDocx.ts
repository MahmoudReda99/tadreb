import JSZip from 'jszip';
import type { DateRange, DateStr, Instructions } from '../engine/types';
import { getNightKeys, getSubjectName } from '../engine/types';
import { addDays, monthNames, parseDate } from '../engine/dates';
import { ar } from '../ui/format';
import { CONTENT_TYPES_XML, DOC_RELS_XML, RELS_XML } from './programDocx';

const FONT = 'Simplified Arabic';

const ORD_AR = [
  'الأول',
  'الثانى',
  'الثالث',
  'الرابع',
  'الخامس',
  'السادس',
  'السابع',
  'الثامن',
  'التاسع',
  'العاشر',
  'الحادى عشر',
  'الثانى عشر',
];

const LETTERS_AR = [
  'أ', 'ب', 'ج', 'د', 'هـ', 'و', 'ز', 'ح', 'ط', 'ى', 'ك', 'ل', 'م', 'ن', 'س', 'ع', 'ف', 'ص',
];

const KNOWN_HOLIDAYS: Record<string, string> = {
  '01-07': 'عيد الميلاد المجيد',
  '01-25': 'عيد الشرطة',
  '04-25': 'عيد تحرير سيناء',
  '05-01': 'عيد العمال',
  '06-30': 'ثورة ٣٠ يونيو',
  '07-23': 'ثورة ٢٣ يوليو',
  '10-06': 'عيد القوات المسلحة',
};

const INST_SETTINGS_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:settings xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:evenAndOddHeaders/>
  <w:themeFontLang w:val="ar-EG" w:bidi="ar-EG"/>
</w:settings>`;

const INST_STYLES_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:docDefaults>
    <w:rPrDefault>
      <w:rPr>
        <w:rFonts w:ascii="${FONT}" w:hAnsi="${FONT}" w:cs="${FONT}"/>
        <w:sz w:val="28"/>
        <w:szCs w:val="28"/>
        <w:lang w:val="ar-EG" w:bidi="ar-EG"/>
        <w:rtl/>
      </w:rPr>
    </w:rPrDefault>
    <w:pPrDefault>
      <w:pPr>
        <w:bidi/>
        <w:jc w:val="right"/>
        <w:spacing w:line="260" w:lineRule="auto" w:before="0" w:after="60"/>
      </w:pPr>
    </w:pPrDefault>
  </w:docDefaults>
</w:styles>`;

function esc(s: string): string {
  return s.replace(/[<>&'"]/g, c =>
    c === '<' ? '&lt;' : c === '>' ? '&gt;' : c === '&' ? '&amp;' : c === '\'' ? '&apos;' : '&quot;',
  );
}

/** Format ISO YYYY-MM-DD as Arabic-Indic YYYY/MM/DD (e.g. ٢٠٢٤/٠١/٠٧) */
export function fmtDateHindi(iso: DateStr): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return ar(iso);
  return ar(`${m[1]}/${m[2]}/${m[3]}`);
}

/** Format ISO YYYY-MM-DD as Arabic-Indic MM/DD (e.g. ٠٥/١١) */
export function fmtMonthDayHindi(iso: DateStr): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return ar(iso);
  return ar(`${m[2]}/${m[3]}`);
}

const isIso = (s?: string | null): s is string => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s);

function periodAr(i: Instructions): string {
  const p = i.period ?? (i.firstWeek >= 53 ? 3 : i.firstWeek >= 27 ? 2 : 1);
  return p === 3 ? 'الثالثة' : p === 2 ? 'الثانية' : 'الأولى';
}

function yearsAr(i: Instructions): string {
  if (i.yearLabel?.trim()) return ar(i.yearLabel.trim());
  if (isIso(i.startSaturday)) {
    const d = parseDate(addDays(i.startSaturday, 3));
    const y = d.getUTCFullYear();
    const from = d.getUTCMonth() >= 6 ? y + 1 : y - 1;
    return `${ar(from)} / ${ar(from + 1)}`;
  }
  return '';
}

function unitFromCourseName(courseName: string): string {
  const trimmed = courseName.trim();
  if (!trimmed) return 'الوحدة';
  const parts = trimmed.split(/\s*[—–]\s*/);
  return parts.length > 1 ? parts.slice(1).join(' — ').trim() : trimmed;
}

/** Group sorted week numbers into contiguous [start, end] ranges and format their Sat..Fri dates */
function weekListDatesAr(inst: Instructions, weeks: number[]): string {
  if (!isIso(inst.startSaturday) || weeks.length === 0) return '';
  const sorted = [...new Set(weeks)].sort((a, b) => a - b);
  const runs: [number, number][] = [];
  for (const w of sorted) {
    const last = runs[runs.length - 1];
    if (last && w === last[1] + 1) {
      last[1] = w;
    } else {
      runs.push([w, w]);
    }
  }
  return runs
    .map(([a, b]) => {
      const from = addDays(inst.startSaturday, (a - inst.firstWeek) * 7);
      const to = addDays(inst.startSaturday, (b - inst.firstWeek) * 7 + 6);
      return `من ${fmtDateHindi(from)} حتى ${fmtDateHindi(to)}`;
    })
    .join(' ، و');
}

function holidayLineAr(h: DateStr | DateRange): string {
  if (typeof h === 'string') {
    const mmdd = h.slice(5, 10);
    const known = KNOWN_HOLIDAYS[mmdd];
    return known
      ? `${known} ${fmtDateHindi(h)} .`
      : `أجازة رسمية يوم ${fmtDateHindi(h)} .`;
  }
  if (h.from === h.to) return holidayLineAr(h.from);
  return `أجازة رسمية فى المدة من ${fmtDateHindi(h.from)} حتى ${fmtDateHindi(h.to)} .`;
}

function runXml(
  text: string,
  opts: { bold?: boolean; underline?: boolean; sz?: number; color?: string } = {},
): string {
  const sz = opts.sz ?? 28;
  return `<w:r><w:rPr><w:rFonts w:ascii="${FONT}" w:hAnsi="${FONT}" w:cs="${FONT}"/><w:lang w:val="ar-EG" w:bidi="ar-EG"/><w:rtl/>${
    opts.bold ? '<w:b/><w:bCs/>' : ''
  }${opts.underline ? '<w:u w:val="single"/>' : ''}${
    opts.color ? `<w:color w:val="${opts.color}"/>` : ''
  }<w:sz w:val="${sz}"/><w:szCs w:val="${sz}"/></w:rPr><w:t xml:space="preserve">${esc(ar(text))}</w:t></w:r>`;
}

function pXml(
  runs: string,
  opts: {
    align?: 'right' | 'center' | 'both' | 'left';
    indentRight?: number;
    before?: number;
    after?: number;
    line?: number;
  } = {},
): string {
  const jc = opts.align ?? 'right';
  const ind = opts.indentRight ? `<w:ind w:right="${opts.indentRight}"/>` : '';
  const before = opts.before ?? 0;
  const after = opts.after ?? 60;
  const line = opts.line ?? 260;
  return `<w:p><w:pPr><w:bidi/><w:jc w:val="${jc}"/>${ind}<w:spacing w:before="${before}" w:after="${after}" w:line="${line}" w:lineRule="auto"/></w:pPr>${runs}</w:p>`;
}

function sectionHeadingXml(text: string, before = 160): string {
  return pXml(runXml(text, { bold: true, underline: true, sz: 30 }), { before, after: 80 });
}

function borderlessTableXml(colWidths: number[], rows: string[][], opts: { sz?: number; bold?: boolean } = {}): string {
  const totalW = colWidths.reduce((a, b) => a + b, 0);
  const grid = colWidths.map(w => `<w:gridCol w:w="${w}"/>`).join('');
  const trs = rows
    .map(cells => {
      const tcs = colWidths
        .map((w, ci) => {
          const val = cells[ci] ?? '';
          return `<w:tc><w:tcPr><w:tcW w:w="${w}" w:type="dxa"/><w:tcMar><w:top w:w="30" w:type="dxa"/><w:bottom w:w="30" w:type="dxa"/><w:left w:w="60" w:type="dxa"/><w:right w:w="60" w:type="dxa"/></w:tcMar></w:tcPr>${pXml(
            runXml(val, { bold: opts.bold ?? true, sz: opts.sz ?? 26 }),
            { before: 0, after: 20, line: 240 },
          )}</w:tc>`;
        })
        .join('');
      return `<w:tr>${tcs}</w:tr>`;
    })
    .join('\n');

  return `<w:tbl>
    <w:tblPr>
      <w:tblW w:w="${totalW}" w:type="dxa"/>
      <w:bidiVisual/>
      <w:jc w:val="right"/>
      <w:tblBorders>
        <w:top w:val="none" w:sz="0" w:space="0" w:color="auto"/>
        <w:left w:val="none" w:sz="0" w:space="0" w:color="auto"/>
        <w:bottom w:val="none" w:sz="0" w:space="0" w:color="auto"/>
        <w:right w:val="none" w:sz="0" w:space="0" w:color="auto"/>
        <w:insideH w:val="none" w:sz="0" w:space="0" w:color="auto"/>
        <w:insideV w:val="none" w:sz="0" w:space="0" w:color="auto"/>
      </w:tblBorders>
    </w:tblPr>
    <w:tblGrid>${grid}</w:tblGrid>
    ${trs}
  </w:tbl>`;
}

function borderedTableXml(
  colWidths: number[],
  headerRow: string[],
  dataRows: string[][],
  opts: { sz?: number; headerBg?: string; labelBg?: string } = {},
): string {
  const totalW = colWidths.reduce((a, b) => a + b, 0);
  const grid = colWidths.map(w => `<w:gridCol w:w="${w}"/>`).join('');
  const sz = opts.sz ?? 24;
  const headerBg = opts.headerBg ?? 'E6ECF2';
  const labelBg = opts.labelBg ?? 'F5F7FA';

  const makeRow = (cells: string[], isHeader: boolean) => {
    const tcs = colWidths
      .map((w, ci) => {
        const val = cells[ci] ?? '';
        const bg = isHeader ? headerBg : ci === 0 ? labelBg : undefined;
        const shd = bg ? `<w:shd w:val="clear" w:color="auto" w:fill="${bg}"/>` : '';
        return `<w:tc><w:tcPr><w:tcW w:w="${w}" w:type="dxa"/>${shd}<w:vAlign w:val="center"/><w:tcMar><w:top w:w="45" w:type="dxa"/><w:bottom w:w="45" w:type="dxa"/><w:left w:w="60" w:type="dxa"/><w:right w:w="60" w:type="dxa"/></w:tcMar></w:tcPr>${pXml(
          runXml(val, { bold: true, sz }),
          { align: 'center', before: 0, after: 0, line: 220 },
        )}</w:tc>`;
      })
      .join('');
    return `<w:tr>${isHeader ? '<w:trPr><w:tblHeader/></w:trPr>' : ''}${tcs}</w:tr>`;
  };

  const rowsXml = [makeRow(headerRow, true), ...dataRows.map(r => makeRow(r, false))].join('\n');

  return `<w:tbl>
    <w:tblPr>
      <w:tblW w:w="${totalW}" w:type="dxa"/>
      <w:bidiVisual/>
      <w:jc w:val="center"/>
      <w:tblBorders>
        <w:top w:val="single" w:sz="8" w:space="0" w:color="1B365D"/>
        <w:left w:val="single" w:sz="8" w:space="0" w:color="1B365D"/>
        <w:bottom w:val="single" w:sz="8" w:space="0" w:color="1B365D"/>
        <w:right w:val="single" w:sz="8" w:space="0" w:color="1B365D"/>
        <w:insideH w:val="single" w:sz="4" w:space="0" w:color="64748B"/>
        <w:insideV w:val="single" w:sz="4" w:space="0" w:color="64748B"/>
      </w:tblBorders>
    </w:tblPr>
    <w:tblGrid>${grid}</w:tblGrid>
    ${rowsXml}
  </w:tbl>`;
}

export function buildInstructionsDocxXml(inst: Instructions): string {
  const hasStart = isIso(inst.startSaturday);
  const pAr = periodAr(inst);
  const yAr = yearsAr(inst);
  const unitAr = unitFromCourseName(inst.courseName);
  const lastWeek = inst.firstWeek + inst.totalWeeks - 1;
  const endFri = hasStart ? addDays(inst.startSaturday, inst.totalWeeks * 7 - 1) : '';
  const mNames = monthNames(inst.startSaturday, inst.weeksPerMonth.length);

  const body: string[] = [];

  // ── Intro paragraph ──
  const introText =
    `بصفتك رئيس عمليات ${unitAr} حصلت على المعلومات الآتية من التعليمات التنظيمية عن الفترة التدريبية ${pAr}` +
    (yAr ? ` للعام التدريبى ${yAr}` : '') +
    ' .';
  body.push(pXml(runXml(introText, { bold: true, sz: 28 }), { align: 'both', before: 0, after: 120, line: 280 }));

  // ── أولاً : تنظيم التدريب ──
  body.push(sectionHeadingXml('أولاً : تنظيم التدريب :', 80));

  let itemNo = 1;
  // 1. Period dates & week range
  const periodRangeText = hasStart
    ? `فى المدة من ${fmtDateHindi(inst.startSaturday)} حتى ${fmtDateHindi(endFri)} `
    : '';
  body.push(
    pXml(
      runXml(
        `${itemNo++}- الفترة التدريبية ${pAr} ${periodRangeText}من الأسبوع رقم (${inst.firstWeek}) حتى الأسبوع رقم (${lastWeek}) .`,
        { bold: true, sz: 26 },
      ),
      { indentRight: 300 },
    ),
  );

  // 2. Prep weeks
  if (inst.prepWeeks.length > 0) {
    const prepDates = weekListDatesAr(inst, inst.prepWeeks);
    body.push(
      pXml(
        runXml(
          `${itemNo++}- الفترة التحضيرية فى الأسبوع رقم (${inst.prepWeeks.join(' ، ')})` +
            (prepDates ? ` خلال المدة ${prepDates}` : '') +
            ' .',
          { bold: true, sz: 26 },
        ),
        { indentRight: 300 },
      ),
    );
  }

  // 3. Ops weeks
  if (inst.opsWeeks.length > 0) {
    const opsDates = weekListDatesAr(inst, inst.opsWeeks);
    body.push(
      pXml(
        runXml(
          `${itemNo++}- التدريب على مهام العمليات فى الأسبوع رقم (${inst.opsWeeks.join(' ، ')})` +
            (opsDates ? ` خلال المدة ${opsDates}` : '') +
            ' .',
          { bold: true, sz: 26 },
        ),
        { indentRight: 300 },
      ),
    );
  }

  // 4. Reserve weeks
  if (inst.reserveWeeks.length > 0) {
    const resDates = weekListDatesAr(inst, inst.reserveWeeks);
    body.push(
      pXml(
        runXml(
          `${itemNo++}- أسبوع الإحتياط رقم (${inst.reserveWeeks.join(' ، ')})` +
            (resDates ? ` خلال المدة ${resDates}` : '') +
            ' .',
          { bold: true, sz: 26 },
        ),
        { indentRight: 300 },
      ),
    );
  }

  // 5. Levels
  body.push(
    pXml(
      runXml(
        `${itemNo++}- مستوى الفرد (${inst.levelWeeks.individual}) أسبوع - الطاقم (${inst.levelWeeks.crew}) أسبوع - المركز (${inst.levelWeeks.centre}) أسبوع .`,
        { bold: true, sz: 26 },
      ),
      { indentRight: 300 },
    ),
  );

  // 6. Morning tabour
  body.push(
    pXml(
      runXml(`${itemNo++}- الطابور الأول يومياً لياقة بدنية عدا يوم الخميس تعليم منضم .`, { bold: true, sz: 26 }),
      { indentRight: 300 },
    ),
  );

  // 7. Holidays
  body.push(
    pXml(
      runXml(`${itemNo++}- `, { bold: true, sz: 26 }) +
        runXml('الأجازات الرسمية :', { bold: true, underline: true, sz: 26 }),
      { indentRight: 300 },
    ),
  );
  if (inst.holidays.length === 0) {
    body.push(pXml(runXml('لا توجد أجازات رسمية .', { bold: true, sz: 25 }), { indentRight: 640 }));
  } else {
    inst.holidays.forEach((h, idx) => {
      const letter = LETTERS_AR[idx] ?? `${idx + 1}`;
      body.push(
        pXml(runXml(`${letter}- ${holidayLineAr(h)}`, { bold: true, sz: 25 }), { indentRight: 640, after: 30 }),
      );
    });
  }

  // 8. Ramadan (if set)
  if (inst.ramadan && isIso(inst.ramadan.from) && isIso(inst.ramadan.to)) {
    body.push(
      pXml(
        runXml(`${itemNo++}- `, { bold: true, sz: 26 }) +
          runXml('شهر رمضان', { bold: true, underline: true, sz: 26 }) +
          runXml(` خلال المدة من ${fmtDateHindi(inst.ramadan.from)} حتى ${fmtDateHindi(inst.ramadan.to)} .`, {
            bold: true,
            sz: 26,
          }),
        { indentRight: 300, before: 40 },
      ),
    );
  }

  // 9. March + War Security
  const defaultOrd = ORD_AR[(inst.marchWeekOfMonth || 4) - 1] ?? `رقم (${inst.marchWeekOfMonth})`;
  const exEntries = Object.entries(inst.marchWeekExceptions || {});
  const exText =
    exEntries.length > 0
      ? ' عدا ' +
        exEntries
          .map(([miStr, wk]) => {
            const mi = Number(miStr);
            const mName = mNames[mi] ?? `الشهر ${ORD_AR[mi] ?? mi + 1}`;
            const wOrd = ORD_AR[wk - 1] ?? `رقم (${wk})`;
            return `شهر ${mName} (يتم تخصيص يوم السبت من الأسبوع ${wOrd})`;
          })
          .join(' ، و') +
        ' لصالح (طابور السير + الأمن الحربى)'
      : '';

  body.push(
    pXml(
      runXml(`${itemNo++}- `, { bold: true, sz: 26 }) +
        runXml('(طابور السير + الأمن الحربى)', { bold: true, underline: true, sz: 26 }) +
        runXml(
          ` : تخصيص يوم قصير كامل من الأسبوع ${defaultOrd} من كل شهر (يوم السبت) (٧ ساعات)${exText} كالآتى :`,
          { bold: true, sz: 26 },
        ),
      { indentRight: 300, before: 40 },
    ),
  );

  const monthCount = inst.weeksPerMonth.length;
  const labelColW = 2400;
  const monthColW = Math.floor((9600 - labelColW) / Math.max(1, monthCount));
  const msColWidths = [labelColW, ...Array.from({ length: monthCount }, () => monthColW)];
  const msHeader = [
    'البيان',
    ...Array.from({ length: monthCount }, (_, i) => mNames[i] || `الشهر ${ORD_AR[i] ?? i + 1}`),
  ];
  const marchRow = [
    'طابور السير (ساعة)',
    ...Array.from({ length: monthCount }, (_, i) => String((inst.marchSecurityByMonth[i] ?? [0, 0])[0])),
  ];
  const secRow = [
    'الأمن الحربى (ساعة)',
    ...Array.from({ length: monthCount }, (_, i) => String((inst.marchSecurityByMonth[i] ?? [0, 0])[1])),
  ];
  body.push(borderedTableXml(msColWidths, msHeader, [marchRow, secRow], { sz: 24 }));
  body.push(
    pXml(
      runXml('* ساعات طابور السير تحتسب وتضاف إلى ساعات اللياقة البدنية .', { bold: true, sz: 24 }),
      { indentRight: 300, before: 40, after: 40 },
    ),
  );

  // ── ثانياً : حساب أيام وساعات التدريب القتالى ──
  body.push(sectionHeadingXml('ثانياً : حساب أيام وساعات التدريب القتالى :', 120));
  const maintIsTue = inst.maintenanceDow === 2;
  const shortDaysLabel = maintIsTue ? 'السبت والإثنين' : 'السبت والثلاثاء';
  const maintDayLabel = maintIsTue ? 'الثلاثاء' : 'الإثنين';
  body.push(
    pXml(runXml(`١- يوم (${shortDaysLabel}) يوم قصير (٧) ساعة نهاراً .`, { bold: true, sz: 26 }), {
      indentRight: 300,
    }),
  );
  body.push(
    pXml(
      runXml('٢- يوم (الأحد والأربعاء) يوم طويل (١١) ساعة (٧) ساعة نهاراً + (٤) ساعة ليلاً .', {
        bold: true,
        sz: 26,
      }),
      { indentRight: 300 },
    ),
  );
  body.push(
    pXml(runXml(`٣- يوم ${maintDayLabel} يوم صيانة (١) ساعة .`, { bold: true, sz: 26 }), { indentRight: 300 }),
  );
  body.push(
    pXml(runXml('٤- يوم الخميس يوم شئون أفراد (١) ساعة .', { bold: true, sz: 26 }), { indentRight: 300 }),
  );

  // ── ثالثاً : الموضوعات التى بها تدريب ليلى ──
  body.push(sectionHeadingXml('ثالثاً : الموضوعات التى بها تدريب ليلى :', 140));
  const nightKeys = getNightKeys(inst);
  const nightRows: string[][] = [];
  for (let i = 0; i < nightKeys.length; i += 4) {
    const row: string[] = [];
    for (let j = 0; j < 4; j++) {
      const k = nightKeys[i + j];
      row.push(k ? `${i + j + 1}- ${getSubjectName(k, inst)}` : '');
    }
    nightRows.push(row);
  }
  if (nightRows.length > 0) {
    body.push(borderlessTableXml([2500, 2500, 2500, 2500], nightRows, { sz: 25, bold: true }));
  }

  // ── Page break to Page 2 ──
  body.push('<w:p><w:r><w:br w:type="page"/></w:r></w:p>');

  // ── رابعاً : المطالب ──
  body.push(sectionHeadingXml('رابعاً : المطالب :', 40));

  // 1. Coloring legend
  body.push(
    pXml(
      runXml(
        '١- تلوين الأجندة وحساب إجمالى ساعات التدريب القتالى (نهاراً - ليلاً) (فرد / طاقم / مركز) طبقاً للألوان الآتية :',
        { bold: true, underline: true, sz: 27 },
      ),
      { indentRight: 200, after: 80 },
    ),
  );

  const legendRows: string[][] = [
    ['أ - فترة تحضيرية : أصفر .', 'ح - مهام العمليات : بنفسجى .'],
    ['ب - يوم قصير : أخضر فاتح .', 'ط - معسكر ليلى : أزرق غامق .'],
    ['ج - يوم طويل : أزرق فاتح .', 'ى - إحتياط : أخضر غامق .'],
    ['د - أجازات : أحمر .', 'ك - شئون أفراد : رصاصى .'],
    ['هـ - صيانة : برتقالى .', 'ل - راحة أسبوعية : بنى .'],
    ['و - طابور سير : نبيتى .', 'م - شهر رمضان : لبنى .'],
    ['ز - فرد - طاقم - مركز (تترك للدارس) .', ''],
  ];
  body.push(borderlessTableXml([5000, 5000], legendRows, { sz: 26, bold: true }));

  // 2. Distribution
  body.push(
    pXml(
      runXml('٢- توزيع الساعات (ن / ل) على الموضوعات (نهاراً / ليلاً) ، (فرد / طاقم / مركز) .', {
        bold: true,
        sz: 27,
      }),
      { indentRight: 200, before: 140, after: 80 },
    ),
  );

  // 3. Total linking table
  body.push(
    pXml(
      runXml(
        `٣- عمل جدول لربط الساعات الإجمالى عن الفترة التدريبية ${pAr}` +
          (yAr ? ` من العام التدريبى ${yAr}` : '') +
          ' عن إجمالى الساعات وإجمالى كل شهر .',
        { bold: true, sz: 27 },
      ),
      { indentRight: 200, after: 80 },
    ),
  );

  // 4. Monthly linking table
  const selMonthIdx = Math.min(Math.max(0, inst.selectedMonth || 0), Math.max(0, mNames.length - 1));
  const selMonthName = mNames[selMonthIdx] ?? '';
  let selMonthYear = '';
  if (hasStart) {
    const weeksBefore = inst.weeksPerMonth.slice(0, selMonthIdx).reduce((a, b) => a + b, 0);
    const midDate = addDays(inst.startSaturday, weeksBefore * 7 + 10);
    selMonthYear = String(parseDate(midDate).getUTCFullYear());
  }
  body.push(
    pXml(
      runXml(`٤- عمل جدول ربط الساعات عن شهر ${selMonthName}${selMonthYear ? ` ${selMonthYear}` : ''} .`, {
        bold: true,
        sz: 27,
      }),
      { indentRight: 200, after: 80 },
    ),
  );

  // 5. Weekly extract
  const selWeek =
    inst.selectedWeek >= inst.firstWeek && inst.selectedWeek <= lastWeek ? inst.selectedWeek : inst.firstWeek;
  let selWeekDates = '';
  if (hasStart) {
    const sat = addDays(inst.startSaturday, (selWeek - inst.firstWeek) * 7);
    const fri = addDays(sat, 6);
    selWeekDates = ` من ${fmtMonthDayHindi(sat)} حتى ${fmtMonthDayHindi(fri)}`;
  }
  body.push(
    pXml(
      runXml(`٥- عمل مستخرج الموضوعات والساعات عن الأسبوع رقم (${selWeek})${selWeekDates} .`, {
        bold: true,
        sz: 27,
      }),
      { indentRight: 200, after: 120 },
    ),
  );

  // ── ملحوظة : ──
  if (inst.campWeeks.length > 0) {
    body.push(sectionHeadingXml('ملحوظة :', 100));
    const twoNote = inst.campWeeks.length === 2 ? ' (أسبوع فى فترة الطاقم - أسبوع فى فترة المركز)' : '';
    body.push(
      pXml(
        runXml(
          `- يتم تخطيط عدد (${inst.campWeeks.length}) أسبوع معسكر تدريب ليلى لإستعواض ساعات التدريب الليلى${twoNote} فى الأسبوع رقم `,
          { bold: true, sz: 26 },
        ) +
          runXml(`(${inst.campWeeks.join(' ، ')})`, { bold: true, underline: true, sz: 26 }) +
          runXml(
            ' علماً بأن ساعات التدريب بمعسكر التدريب الليلى [(٢٥ ساعة نهاراً - ٣٠ ساعة ليلاً) بإجمالى (٥٥ ساعة) (٥ أيام × ١١ ساعة)] وأول طابور لياقة بدنية .',
            { bold: true, sz: 26 },
          ),
        { align: 'both', indentRight: 200, after: 180, line: 280 },
      ),
    );
  }

  // ── Closing ──
  body.push(
    pXml(runXml('مع أطيب التمنيات بالنجاح والتوفيق ،،،', { bold: true, sz: 30 }), {
      align: 'center',
      before: 280,
      after: 0,
    }),
  );

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    ${body.join('\n    ')}
    <w:sectPr>
      <w:pgSz w:w="11906" w:h="16838"/>
      <w:pgMar w:top="820" w:right="960" w:bottom="820" w:left="960" w:header="360" w:footer="360" w:gutter="0"/>
      <w:pgBorders w:offsetFrom="page">
        <w:top w:val="double" w:sz="12" w:space="20" w:color="1B365D"/>
        <w:left w:val="double" w:sz="12" w:space="20" w:color="1B365D"/>
        <w:bottom w:val="double" w:sz="12" w:space="20" w:color="1B365D"/>
        <w:right w:val="double" w:sz="12" w:space="20" w:color="1B365D"/>
      </w:pgBorders>
      <w:bidi/>
    </w:sectPr>
  </w:body>
</w:document>`;
}

export async function generateInstructionsDocxBlob(inst: Instructions): Promise<Blob> {
  const zip = new JSZip();
  zip.file('[Content_Types].xml', CONTENT_TYPES_XML);
  zip.file('_rels/.rels', RELS_XML);
  zip.file('word/_rels/document.xml.rels', DOC_RELS_XML);
  zip.file('word/settings.xml', INST_SETTINGS_XML);
  zip.file('word/styles.xml', INST_STYLES_XML);
  zip.file('word/document.xml', buildInstructionsDocxXml(inst));
  return await zip.generateAsync({
    type: 'blob',
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  });
}

export async function downloadInstructionsDocx(inst: Instructions): Promise<void> {
  const blob = await generateInstructionsDocxBlob(inst);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const safeName = (inst.courseName || 'التعليمات_التنظيمية')
    .replace(/[\\/:*?"<>|]+/g, ' ')
    .trim()
    .slice(0, 60);
  a.href = url;
  a.download = `التعليمات_التنظيمية_${safeName}.docx`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
