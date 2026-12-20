import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { exportLogsAsIcs, exportScheduleAsIcs, foldIcsLine } from '../../src/utils/calendar';
import { localIso, makeAdjustment, makeLog, makeProtocol } from '../fixtures/factories';

const { downloadFile } = vi.hoisted(() => ({ downloadFile: vi.fn() }));
vi.mock('../../src/utils/storage', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/utils/storage')>()),
  downloadFile,
}));

const utf8 = new TextEncoder();
const physicalLines = (ics: string) => ics.split('\r\n').filter((l) => l !== '');
const unfold = (ics: string) => ics.replace(/\r\n /g, '');

describe('foldIcsLine', () => {
  it('leaves lines of 75 octets or fewer untouched', () => {
    const line = 'X'.repeat(75);
    expect(foldIcsLine(line)).toBe(line);
  });

  it('folds long lines to at most 75 octets with a leading space on continuations', () => {
    const line = `DESCRIPTION:${'a'.repeat(200)}`;
    const parts = foldIcsLine(line).split('\r\n');
    expect(parts.length).toBeGreaterThan(1);
    for (const [i, part] of parts.entries()) {
      expect(utf8.encode(part).length).toBeLessThanOrEqual(75);
      if (i > 0) expect(part.startsWith(' ')).toBe(true);
    }
    expect(unfold(foldIcsLine(line))).toBe(line);
  });

  it('never splits a multi-byte UTF-8 character', () => {
    const line = `SUMMARY:${'é'.repeat(60)}🧪${'ü'.repeat(40)}`;
    const folded = foldIcsLine(line);
    for (const part of folded.split('\r\n')) {
      expect(utf8.encode(part).length).toBeLessThanOrEqual(75);
      expect(part).not.toContain('\uFFFD');
    }
    expect(unfold(folded)).toBe(line);
  });
});

describe('.ics exports', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 16, 12, 0, 0));
    downloadFile.mockReset();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const lastDownload = () => {
    const [content, filename, mimeType] = downloadFile.mock.calls.at(-1)!;
    return { content: content as string, filename: filename as string, mimeType: mimeType as string };
  };

  it('produces an RFC 5545 schedule with CRLF line endings and folded lines', () => {
    const count = exportScheduleAsIcs(
      [makeProtocol({ notes: 'Long note '.repeat(20) })],
      'Jo Smith',
      3
    );
    const { content, filename, mimeType } = lastDownload();

    expect(count).toBe(3);
    expect(filename).toBe('pepilog-jo-smith-schedule-2026-12-16.ics');
    expect(mimeType).toMatch(/^text\/calendar/);
    expect(content.startsWith('BEGIN:VCALENDAR\r\n')).toBe(true);
    expect(content.endsWith('END:VCALENDAR\r\n')).toBe(true);
    expect(content.replace(/\r\n/g, '')).not.toContain('\n');
    for (const line of physicalLines(content)) {
      expect(utf8.encode(line).length).toBeLessThanOrEqual(75);
    }
    expect(unfold(content)).toContain('X-WR-CALNAME:PepiLog Schedule (Jo Smith)');
  });

  it('labels only twice-daily slots with AM/PM and never calls other schedules "Daily"', () => {
    exportScheduleAsIcs(
      [
        makeProtocol({ id: 'eod', frequencyType: 'every_other_day', startDate: '2026-12-16' }),
        makeProtocol({ id: 'bid', frequencyType: 'twice_daily' }),
      ],
      undefined,
      1
    );
    const ics = unfold(lastDownload().content);
    expect(ics).not.toContain('Slot: Daily');
    expect(ics).toContain('Slot: AM');
    expect(ics).toContain('Slot: PM');
    expect(ics).toContain('Schedule: Every Other Day');
  });

  it('exports logs in chronological order and skips invalid timestamps', () => {
    const count = exportLogsAsIcs(
      [
        makeLog('later', { timestamp: '2026-12-15T10:00:00.000Z' }),
        makeLog('broken', { timestamp: 'not-a-date' }),
        makeLog('earlier', { timestamp: '2026-12-14T10:00:00.000Z' }),
      ],
      'Alex'
    );
    const ics = unfold(lastDownload().content);
    expect(count).toBe(2);
    expect(ics.indexOf('pepilog-log-earlier')).toBeLessThan(ics.indexOf('pepilog-log-later'));
    expect(ics).not.toContain('pepilog-log-broken');
    expect(lastDownload().filename).toBe('pepilog-alex-logs-2026-12-16.ics');
  });

  it('escapes commas, semicolons and newlines in text values', () => {
    exportLogsAsIcs([makeLog('l1', { notes: 'a,b;c\nd' })]);
    expect(unfold(lastDownload().content)).toContain('Notes: a\\,b\\;c\\nd');
  });
});

describe('.ics schedule export with skipped and deferred doses', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 16, 6, 0, 0));
    downloadFile.mockReset();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('omits skipped doses and moves deferred doses to their new time, keeping the UID', () => {
    const protocol = makeProtocol({ id: 'p1', frequencyType: 'twice_daily' });
    const count = exportScheduleAsIcs([protocol], undefined, 1, [
      makeAdjustment({ dateKey: '2026-12-16', slotIndex: 0, kind: 'skipped' }),
      makeAdjustment({
        dateKey: '2026-12-16',
        slotIndex: 1,
        kind: 'deferred',
        deferredUntil: localIso('2026-12-16', 22, 30),
      }),
    ]);
    const ics = unfold(downloadFile.mock.calls.at(-1)![0] as string);

    expect(count).toBe(1);
    expect(ics).not.toContain('pepilog-sched-p1-2026-12-16-0@');
    expect(ics).toContain('UID:pepilog-sched-p1-2026-12-16-1@pepilog.local');
    expect(ics).toContain('DTSTART:20261216T223000');
    expect(ics).toContain('Deferred from: 2026-12-16');
  });

  it('includes doses deferred from an earlier day into the exported window', () => {
    const protocol = makeProtocol({ id: 'p1', frequencyType: 'daily', startDate: '2026-12-01' });
    const count = exportScheduleAsIcs([protocol], undefined, 2, [
      makeAdjustment({
        dateKey: '2026-12-15',
        slotIndex: 0,
        kind: 'deferred',
        deferredUntil: localIso('2026-12-16', 19, 0),
      }),
    ]);
    const ics = unfold(downloadFile.mock.calls.at(-1)![0] as string);

    // 1 carried-over dose from Dec 15 + 2 scheduled doses (Dec 16 & Dec 17)
    expect(count).toBe(3);
    expect(ics).toContain('UID:pepilog-sched-p1-2026-12-15-0@pepilog.local');
    expect(ics).toContain('DTSTART:20261216T190000');
    expect(ics).toContain('Deferred from: 2026-12-15');
  });
});

