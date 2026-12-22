import {
  AlignmentType, BorderStyle, Document, HeadingLevel, ImageRun, Packer, Paragraph, ShadingType, Table, TableCell, TableLayoutType, TableRow,
  TextRun, WidthType,
} from 'docx';
import type { Destination, Log, PathPoint, PointProperty, RouteResult, TrackEntry } from '../lib/types.ts';
import { displayOf, tipOf } from '../lib/types.ts';
import { formatLocal, localName, mapLimit } from '../lib/util.ts';
import { describeFailures, RINF_SOURCE } from '../lib/routeBook.ts';
import { renderSchematic } from './schematic.ts';

interface Op {
  no: number;
  entry: TrackEntry;
  point: PathPoint;
  country: string;
  props: PointProperty[];
  failed: boolean;
}

const TOPICS: [topic: string, keys: string[]][] = [
  ['Operational point name / type', ['opname', 'optype']],
  ['Running tracks / sidings', ['track', 'siding']],
  ['Platforms', ['platform']],
  ['Switches', ['switch']],
  ['Signals', ['signal']],
  ['Electrification / contact line', ['contactline', 'electrif']],
  ['Speed', ['speed']],
  ['Gradient', ['gradient']],
  ['Tunnels', ['tunnel']],
  ['Level crossings', ['levelcrossing']],
  ['ETCS / GSM-R / train protection', ['etcs', 'gsm', 'protection']],
  ['Loading gauge / axle load', ['gauge', 'axleload', 'loadcapab']],
];

export interface WordExportInput {
  era: { getPointDetails(uri: string, signal?: AbortSignal): Promise<PointProperty[]> };
  from: Destination;
  to: Destination;
  route: RouteResult;
  path: PathPoint[];
  entries: TrackEntry[];
  mapPng: Uint8Array | null;
  log: Log;
  signal?: AbortSignal;
}

/** Builds a Word "route book" draft from ERA RINF data; failed lists the points (No) whose data could not be fetched. */
export async function exportWordRouteBook(input: WordExportInput): Promise<{ blob: Blob; failed: number[] }> {
  const { era, from, to, route, path, entries, mapPng, log, signal } = input;
  let done = 0;
  const ops = await mapLimit(path, 4, async (point, i): Promise<Op> => {
    signal?.throwIfAborted();
    const entry = entries.find((e) => e.uri === point.uri) ?? { uri: point.uri, name: point.name, signature: '', track: '', km: '', line: '' };
    let props: PointProperty[] = [];
    let failed = false;
    try {
      props = await era.getPointDetails(point.uri, signal);
    } catch (e) {
      signal?.throwIfAborted();
      failed = true;
      log(`  details failed for ${point.name}: ${(e as Error).message}`);
    }
    const country = props.find((p) => p.rawProperty.toLowerCase().endsWith('incountry'));
    done++;
    if (done % 10 === 0 || done === path.length) log(`Route book: collected data for ${done}/${path.length} points...`);
    return { no: i + 1, entry, point, country: country ? localName(country.rawValue) : '', props, failed };
  });

  const failed = ops.filter((o) => o.failed).map((o) => o.no);

  const schematic = await renderSchematic(
    ops.map((o) => ({ name: o.entry.name, country: o.country, cumulativeKm: o.point.cumulativeKm })), route.distanceKm);

  const body: (Paragraph | Table)[] = [];
  body.push(para('Route Book (draft)', 'Title'));
  body.push(para(`${displayOf(from)}  \u2192  ${displayOf(to)}`, 'Subtitle'));
  body.push(para(
    'This document is generated from RINF data only. It is a draft that supports, but does not replace, ' +
      'the route book that infrastructure managers must provide under Regulation (EU) 2019/773 (TSI OPE, 4.2.1.2.2 and Appendix D). ' +
      'The route is the shortest registered distance and has not been checked against a specific train.',
    'Note'));
  const problem = describeFailures({ points: failed, sections: false }, ops.length);
  if (problem) body.push(para(`${problem} This does not mean that RINF lacks the data. Export again when ERA can be reached.`, 'Note'));

  body.push(para('1. Route summary', 'Heading1'));
  const countries = [...new Set(ops.map((o) => o.country).filter((c) => c !== ''))];
  body.push(table([3000, 6000], null, [
    ['From', displayOf(from)],
    ['To', displayOf(to)],
    ['Total distance', `${route.distanceKm.toFixed(1)} km (summed section by section)`],
    ['Operational points on route', String(ops.length)],
    ['Countries', countries.length === 0 ? '-' : countries.join(', ')],
    ['Generated', formatLocal(new Date())],
    ['Source', RINF_SOURCE],
  ], { boldFirstCol: true }));

  body.push(para('2. Route overview', 'Heading1'));
  if (mapPng) {
    const size = await imageSize(mapPng);
    body.push(picture(mapPng, size.width, size.height, 'Route map'));
  } else body.push(para('Map image not available.', 'Note'));
  body.push(para('Line diagram (scaled by distance; colours = country)', 'Heading2'));
  body.push(picture(schematic.png, schematic.width, schematic.height, 'Line diagram'));

  body.push(para('3. Operational points and tracks along the route', 'Heading1'));
  body.push(table(
    [600, 900, 3000, 800, 1000, 1100, 2400],
    ['No', 'Signature', 'Operational point', 'Country', 'Leg km', 'Total km', 'Track'],
    ops.map((o) => [String(o.no), o.entry.signature, o.point.name, o.country, o.point.legKm.toFixed(2), o.point.cumulativeKm.toFixed(2), o.entry.track]),
    { numericCols: [0, 4, 5] }));

  if (entries.length === 0) body.push(para('Running tracks could not be fetched.', 'Note'));

  body.push(para('4. Data availability in RINF', 'Heading1'));
  body.push(para('Number of route points where RINF holds data for each topic (indicative checklist, not the verbatim Appendix D2).', 'Note'));
  const cov = TOPICS.map(([topic, keys]) => {
    const n = ops.filter((o) => o.props.some((p) => keys.some((k) =>
      p.rawProperty.toLowerCase().includes(k) || p.property.toLowerCase().includes(k)))).length;
    const share = ops.length === 0 ? 0 : (100 * n) / ops.length;
    return [topic, `${n} / ${ops.length}`, `${share.toFixed(0)} %`,
      n === ops.length ? 'Complete'
        : failed.length > 0 ? `${n === 0 ? '' : 'Partial - '}${failed.length} of ${ops.length} points could not be fetched`
        : n === 0 ? 'Not registered - must come from the infrastructure manager' : 'Partial'];
  });
  body.push(table([3600, 1300, 1000, 3100], ['Topic', 'Points', 'Share', 'Status'], cov, { numericCols: [1, 2] }));

  body.push(para('5. Registered data per operational point', 'Heading1'));
  for (const o of ops) {
    body.push(para(`${o.no}. ${tipOf(o.entry)}  (${o.point.cumulativeKm.toFixed(2)} km)`, 'Heading3'));
    if (o.props.length === 0) {
      body.push(para(o.failed ? 'RINF data could not be fetched.' : 'No data registered in RINF.', 'Note'));
      continue;
    }
    body.push(table([3400, 5600], ['Property', 'Value'], o.props.map((p) => [p.property, p.value])));
  }

  const doc = new Document({
    styles: {
      default: {
        document: { run: { font: 'Calibri', size: 21 } },
        title: style('Calibri Light', 26, true, '1F3864', 0, 4),
        heading1: style('Calibri Light', 16, true, '1F3864', 16, 6),
        heading2: style('Calibri Light', 13, true, '2F5496', 10, 4),
        heading3: style('Calibri', 11, true, '2F5496', 10, 3),
      },
      paragraphStyles: [
        { id: 'Subtitle', name: 'Subtitle', basedOn: 'Normal', next: 'Normal', quickFormat: true, ...style('Calibri', 15, false, '595959', 0, 12) },
        { id: 'Note', name: 'Note', basedOn: 'Normal', next: 'Normal', quickFormat: true, ...style('Calibri', 9, false, '595959', 2, 4, true) },
      ],
    },
    sections: [{
      properties: {
        page: {
          size: { width: 11906, height: 16838 },
          margin: { top: 1000, bottom: 1000, left: 1300, right: 1300, header: 500, footer: 500, gutter: 0 },
        },
      },
      children: body,
    }],
  });
  return { blob: await Packer.toBlob(doc), failed };
}

function style(font: string, pt: number, bold: boolean, color: string, before: number, after: number, italics = false) {
  return {
    run: { font, size: pt * 2, bold, italics, color },
    paragraph: { keepNext: true, spacing: { before: before * 20, after: after * 20 } },
  };
}

const HEADINGS: Record<string, (typeof HeadingLevel)[keyof typeof HeadingLevel]> = {
  Title: HeadingLevel.TITLE,
  Heading1: HeadingLevel.HEADING_1,
  Heading2: HeadingLevel.HEADING_2,
  Heading3: HeadingLevel.HEADING_3,
};

const para = (text: string, styleId: string) =>
  new Paragraph({
    ...(HEADINGS[styleId] ? { heading: HEADINGS[styleId] } : { style: styleId }),
    children: [new TextRun(text)],
  });

const BORDER = { style: BorderStyle.SINGLE, size: 4, color: 'BFBFBF' };

function table(widths: number[], header: string[] | null, rows: string[][], opts: { boldFirstCol?: boolean; numericCols?: number[] } = {}) {
  const numeric = (i: number) => opts.numericCols?.includes(i) ?? false;
  const cell = (text: string, w: number, bold: boolean, fill: string | undefined, right: boolean, color?: string) =>
    new TableCell({
      width: { size: w, type: WidthType.DXA },
      margins: { top: 40, bottom: 40, left: 80, right: 80 },
      shading: fill ? { type: ShadingType.CLEAR, color: 'auto', fill } : undefined,
      children: [new Paragraph({
        alignment: right ? AlignmentType.RIGHT : undefined,
        spacing: { after: 0 },
        children: [new TextRun({ text: text ?? '', bold, color, size: 18 })],
      })],
    });

  const tableRows: TableRow[] = [];
  if (header)
    tableRows.push(new TableRow({
      tableHeader: true,
      children: header.map((h, i) => cell(h, widths[i], true, '1F3864', numeric(i), 'FFFFFF')),
    }));
  rows.forEach((row, r) => {
    tableRows.push(new TableRow({
      cantSplit: true,
      children: widths.map((w, i) => {
        const first = !!opts.boldFirstCol && i === 0;
        return cell(row[i] ?? '', w, first, first ? 'DEEAF6' : r % 2 === 1 ? 'F2F2F2' : undefined, numeric(i));
      }),
    }));
  });

  return new Table({
    width: { size: widths.reduce((a, b) => a + b, 0), type: WidthType.DXA },
    columnWidths: widths,
    layout: TableLayoutType.FIXED,
    borders: { top: BORDER, bottom: BORDER, left: BORDER, right: BORDER, insideHorizontal: BORDER, insideVertical: BORDER },
    rows: tableRows,
  });
}

/** Image scaled to the 6.3" text width (docx sizes are in pixels at 96 dpi). */
function picture(png: Uint8Array, pxW: number, pxH: number, name: string) {
  const width = Math.round(6.3 * 96);
  const height = Math.round((width * pxH) / Math.max(1, pxW));
  return new Paragraph({
    children: [new ImageRun({ type: 'png', data: png, transformation: { width, height }, altText: { name, title: name, description: name } })],
  });
}

async function imageSize(png: Uint8Array): Promise<{ width: number; height: number }> {
  const bmp = await createImageBitmap(new Blob([png as BlobPart], { type: 'image/png' }));
  const size = { width: bmp.width, height: bmp.height };
  bmp.close();
  return size;
}
