/**
 * Minimal PPTX writer (Office Open XML presentation, 16:9). No third-party code, nothing loaded
 * at runtime: text boxes, filled boxes, tables and PNG pictures on blank slides. All text is
 * XML-escaped. Positions and sizes are in points on a 960 × 540 pt slide.
 */
import { xmlEscape } from './xml';
import { zip, type ZipEntry } from './zip';

// ==============================================================================================
// PPTX WRITER: a PowerPoint file from a list of slides, with no library and nothing loaded at
// runtime.
// This file is organised in modules; each starts with a MODULE banner that says what it does.
//
//    1. SLIDE MODEL
//    2. XML PIECES
//    3. FIXED PARTS
//    4. THE PACKAGE
// ==============================================================================================

// ==============================================================================================
// MODULE 1 · SLIDE MODEL
// The shapes a deck is made of (text boxes, tables, pictures) on a 960 × 540 pt slide. Board
// decks are built from these types in board-deck.ts.
// ==============================================================================================
export const SLIDE_W = 960;
export const SLIDE_H = 540;
const EMU = 12700; // per point

export interface Para {
  readonly text: string;
  /** Font size in points (default 14). */
  readonly size?: number;
  readonly bold?: boolean;
  /** Hex colour without '#', e.g. "191919". */
  readonly color?: string;
  readonly align?: 'l' | 'ctr' | 'r';
}

interface Box {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

export interface TextShape extends Box {
  readonly kind: 'text';
  readonly paras: readonly Para[];
  /** Background fill (hex) and border (hex); none when left out. */
  readonly fill?: string;
  readonly line?: string;
  readonly anchor?: 't' | 'ctr' | 'b';
}

export interface TableCell {
  readonly text: string;
  readonly fill?: string;
  readonly bold?: boolean;
  readonly align?: 'l' | 'r';
}

export interface TableShape {
  readonly kind: 'table';
  readonly x: number;
  readonly y: number;
  /** Column widths in points. */
  readonly widths: readonly number[];
  readonly header: readonly string[];
  readonly rows: readonly (readonly TableCell[])[];
  readonly size?: number;
  readonly rowHeight?: number;
}

export interface ImageShape extends Box {
  readonly kind: 'image';
  readonly png: Uint8Array;
  /** Alternative text (accessibility). */
  readonly alt: string;
}

export type Shape = TextShape | TableShape | ImageShape;

export interface Slide {
  readonly shapes: readonly Shape[];
}

export interface Deck {
  /**
   * Used for the file name by callers. Not written into the file: the title property lives in
   * docProps/core.xml, whose Dublin Core namespaces are external URLs the static scan forbids.
   */
  readonly title: string;
  readonly slides: readonly Slide[];
}

// ==============================================================================================
// MODULE 2 · XML PIECES
// Namespaces and the XML of one text run, paragraph, text box, table and picture. All text goes
// through xmlEscape.
// ==============================================================================================

const NS_A = 'http://schemas.openxmlformats.org/drawingml/2006/main';
const NS_R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const NS_P = 'http://schemas.openxmlformats.org/presentationml/2006/main';
const NS = `xmlns:a="${NS_A}" xmlns:r="${NS_R}" xmlns:p="${NS_P}"`;
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const CT = 'application/vnd.openxmlformats-officedocument';
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const TEXT = '191919';

const emu = (pt: number) => Math.round(pt * EMU);
const hex = (c: string | undefined, fallback: string) => (c && /^[0-9a-fA-F]{6}$/.test(c) ? c.toUpperCase() : fallback);
const xfrm = (b: Box, tag = 'a:xfrm') => `<${tag}><a:off x="${emu(b.x)}" y="${emu(b.y)}"/><a:ext cx="${emu(b.w)}" cy="${emu(b.h)}"/></${tag}>`;
const fill = (c: string | undefined) => (c ? `<a:solidFill><a:srgbClr val="${hex(c, 'FFFFFF')}"/></a:solidFill>` : '<a:noFill/>');

function run(text: string, size: number, bold: boolean, color: string): string {
  const rpr = `<a:rPr lang="en-US" sz="${Math.round(size * 100)}"${bold ? ' b="1"' : ''} dirty="0"><a:solidFill><a:srgbClr val="${hex(color, TEXT)}"/></a:solidFill></a:rPr>`;
  return text === '' ? `<a:endParaRPr lang="en-US" sz="${Math.round(size * 100)}" dirty="0"/>` : `<a:r>${rpr}<a:t>${xmlEscape(text)}</a:t></a:r>`;
}

function para(p: Para): string {
  // A line break inside a paragraph text becomes its own paragraph with the same style.
  return p.text
    .split('\n')
    .map((line) => `<a:p><a:pPr algn="${p.align ?? 'l'}"/>${run(line, p.size ?? 14, !!p.bold, p.color ?? TEXT)}</a:p>`)
    .join('');
}

function textShape(s: TextShape, id: number): string {
  return (
    `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="Text ${id}"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr>` +
    `<p:spPr>${xfrm(s)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>${fill(s.fill)}` +
    (s.line ? `<a:ln w="9525"><a:solidFill><a:srgbClr val="${hex(s.line, 'C4C4C4')}"/></a:solidFill></a:ln>` : '<a:ln><a:noFill/></a:ln>') +
    `</p:spPr><p:txBody><a:bodyPr wrap="square" lIns="91440" tIns="45720" rIns="91440" bIns="45720" anchor="${s.anchor ?? 't'}"><a:normAutofit/></a:bodyPr><a:lstStyle/>` +
    (s.paras.length ? s.paras.map(para).join('') : '<a:p><a:endParaRPr lang="en-US" dirty="0"/></a:p>') +
    '</p:txBody></p:sp>'
  );
}

function tableShape(t: TableShape, id: number): string {
  const size = t.size ?? 11;
  const rowH = t.rowHeight ?? 22;
  const cell = (c: TableCell, header: boolean) =>
    `<a:tc><a:txBody><a:bodyPr/><a:lstStyle/><a:p><a:pPr algn="${c.align ?? 'l'}"/>${run(c.text, size, header || !!c.bold, TEXT)}</a:p></a:txBody>` +
    `<a:tcPr marL="54864" marR="54864" marT="27432" marB="27432" anchor="ctr">` +
    `<a:lnB w="6350"><a:solidFill><a:srgbClr val="${header ? '9C9C9C' : 'ECECEC'}"/></a:solidFill></a:lnB>` +
    `${fill(header ? 'F2F2F2' : c.fill ?? 'FFFFFF')}</a:tcPr></a:tc>`;
  const width = t.widths.reduce((s, w) => s + w, 0);
  const rows = [
    `<a:tr h="${emu(rowH)}">${t.header.map((h) => cell({ text: h }, true)).join('')}</a:tr>`,
    ...t.rows.map((r) => `<a:tr h="${emu(rowH)}">${t.widths.map((_, j) => cell(r[j] ?? { text: '' }, false)).join('')}</a:tr>`),
  ];
  return (
    `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="${id}" name="Table ${id}"/><p:cNvGraphicFramePr><a:graphicFrameLocks noGrp="1"/></p:cNvGraphicFramePr><p:nvPr/></p:nvGraphicFramePr>` +
    xfrm({ x: t.x, y: t.y, w: width, h: rowH * (t.rows.length + 1) }, 'p:xfrm') +
    `<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table"><a:tbl><a:tblPr firstRow="1" bandRow="1"/>` +
    `<a:tblGrid>${t.widths.map((w) => `<a:gridCol w="${emu(w)}"/>`).join('')}</a:tblGrid>${rows.join('')}</a:tbl></a:graphicData></a:graphic></p:graphicFrame>`
  );
}

function imageShape(s: ImageShape, id: number, rid: string): string {
  return (
    `<p:pic><p:nvPicPr><p:cNvPr id="${id}" name="Picture ${id}" descr="${xmlEscape(s.alt)}"/><p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr>` +
    `<p:blipFill><a:blip r:embed="${rid}"/><a:stretch><a:fillRect/></a:stretch></p:blipFill>` +
    `<p:spPr>${xfrm(s)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>`
  );
}

// ==============================================================================================
// MODULE 3 · FIXED PARTS
// What every deck shares: relationship lists, the theme (Calibri, accent colours), the slide
// master and the blank layout.
// ==============================================================================================
const GROUP =
  '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>' +
  '<p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>';

const rels = (items: readonly (readonly [string, string, string])[]) =>
  `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
  items.map(([id, type, target]) => `<Relationship Id="${id}" Type="${type}" Target="${target}"/>`).join('') +
  '</Relationships>';

const THEME =
  `${HEAD}<a:theme xmlns:a="${NS_A}" name="Insight"><a:themeElements>` +
  '<a:clrScheme name="Insight"><a:dk1><a:srgbClr val="191919"/></a:dk1><a:lt1><a:srgbClr val="FFFFFF"/></a:lt1>' +
  '<a:dk2><a:srgbClr val="44546A"/></a:dk2><a:lt2><a:srgbClr val="F2F2F2"/></a:lt2>' +
  '<a:accent1><a:srgbClr val="257DE0"/></a:accent1><a:accent2><a:srgbClr val="F47230"/></a:accent2>' +
  '<a:accent3><a:srgbClr val="00B894"/></a:accent3><a:accent4><a:srgbClr val="F2A600"/></a:accent4>' +
  '<a:accent5><a:srgbClr val="6A4CE2"/></a:accent5><a:accent6><a:srgbClr val="EC4647"/></a:accent6>' +
  '<a:hlink><a:srgbClr val="257DE0"/></a:hlink><a:folHlink><a:srgbClr val="6A4CE2"/></a:folHlink></a:clrScheme>' +
  '<a:fontScheme name="Insight"><a:majorFont><a:latin typeface="Calibri"/><a:ea typeface=""/><a:cs typeface=""/></a:majorFont>' +
  '<a:minorFont><a:latin typeface="Calibri"/><a:ea typeface=""/><a:cs typeface=""/></a:minorFont></a:fontScheme>' +
  '<a:fmtScheme name="Insight"><a:fillStyleLst>' +
  '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>'.repeat(3) +
  '</a:fillStyleLst><a:lnStyleLst>' +
  '<a:ln w="6350"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln>'.repeat(3) +
  '</a:lnStyleLst><a:effectStyleLst>' +
  '<a:effectStyle><a:effectLst/></a:effectStyle>'.repeat(3) +
  '</a:effectStyleLst><a:bgFillStyleLst>' +
  '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>'.repeat(3) +
  '</a:bgFillStyleLst></a:fmtScheme></a:themeElements><a:objectDefaults/><a:extraClrSchemeLst/></a:theme>';

const MASTER =
  `${HEAD}<p:sldMaster ${NS}><p:cSld><p:bg><p:bgRef idx="1001"><a:schemeClr val="bg1"/></p:bgRef></p:bg><p:spTree>${GROUP}</p:spTree></p:cSld>` +
  '<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>' +
  '<p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst>' +
  '<p:txStyles><p:titleStyle><a:lvl1pPr><a:defRPr sz="3200"/></a:lvl1pPr></p:titleStyle><p:bodyStyle><a:lvl1pPr><a:defRPr sz="1800"/></a:lvl1pPr></p:bodyStyle>' +
  '<p:otherStyle><a:lvl1pPr><a:defRPr sz="1800"/></a:lvl1pPr></p:otherStyle></p:txStyles></p:sldMaster>';

const LAYOUT =
  `${HEAD}<p:sldLayout ${NS} type="blank" preserve="1"><p:cSld name="Blank"><p:spTree>${GROUP}</p:spTree></p:cSld>` +
  '<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>';

// ==============================================================================================
// MODULE 4 · THE PACKAGE
// pptxParts lists every file of the .pptx (content types, presentation, slides, pictures);
// toPptx zips them. The same input always gives the same bytes.
// ==============================================================================================
/** The files of the presentation (before zipping); exported for tests. */
export function pptxParts(deck: Deck): ZipEntry[] {
  const enc = new TextEncoder();
  const text = (name: string, xml: string): ZipEntry => ({ name, data: enc.encode(xml) });
  const out: ZipEntry[] = [];
  const media: ZipEntry[] = [];
  const n = deck.slides.length;

  deck.slides.forEach((slide, i) => {
    const slideRels: [string, string, string][] = [['rId1', `${REL}/slideLayout`, '../slideLayouts/slideLayout1.xml']];
    const body = slide.shapes
      .map((s, j) => {
        const id = j + 2;
        if (s.kind === 'text') return textShape(s, id);
        if (s.kind === 'table') return tableShape(s, id);
        const file = `image${media.length + 1}.png`;
        media.push({ name: `ppt/media/${file}`, data: s.png });
        const rid = `rId${slideRels.length + 1}`;
        slideRels.push([rid, `${REL}/image`, `../media/${file}`]);
        return imageShape(s, id, rid);
      })
      .join('');
    out.push(text(`ppt/slides/slide${i + 1}.xml`, `${HEAD}<p:sld ${NS}><p:cSld><p:spTree>${GROUP}${body}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>`));
    out.push(text(`ppt/slides/_rels/slide${i + 1}.xml.rels`, rels(slideRels)));
  });

  const slideIds = deck.slides.map((_, i) => `<p:sldId id="${256 + i}" r:id="rId${i + 3}"/>`).join('');
  const presRels: [string, string, string][] = [
    ['rId1', `${REL}/slideMaster`, 'slideMasters/slideMaster1.xml'],
    ['rId2', `${REL}/theme`, 'theme/theme1.xml'],
    ...deck.slides.map((_, i): [string, string, string] => [`rId${i + 3}`, `${REL}/slide`, `slides/slide${i + 1}.xml`]),
    [`rId${n + 3}`, `${REL}/presProps`, 'presProps.xml'],
    [`rId${n + 4}`, `${REL}/viewProps`, 'viewProps.xml'],
    [`rId${n + 5}`, `${REL}/tableStyles`, 'tableStyles.xml'],
  ];
  return [
    text(
      '[Content_Types].xml',
      `${HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
        '<Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/>' +
        `<Override PartName="/ppt/presentation.xml" ContentType="${CT}.presentationml.presentation.main+xml"/>` +
        `<Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="${CT}.presentationml.slideMaster+xml"/>` +
        `<Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="${CT}.presentationml.slideLayout+xml"/>` +
        `<Override PartName="/ppt/theme/theme1.xml" ContentType="${CT}.theme+xml"/>` +
        `<Override PartName="/ppt/presProps.xml" ContentType="${CT}.presentationml.presProps+xml"/>` +
        `<Override PartName="/ppt/viewProps.xml" ContentType="${CT}.presentationml.viewProps+xml"/>` +
        `<Override PartName="/ppt/tableStyles.xml" ContentType="${CT}.presentationml.tableStyles+xml"/>` +
        deck.slides.map((_, i) => `<Override PartName="/ppt/slides/slide${i + 1}.xml" ContentType="${CT}.presentationml.slide+xml"/>`).join('') +
        `<Override PartName="/docProps/app.xml" ContentType="${CT}.extended-properties+xml"/></Types>`,
    ),
    text(
      '_rels/.rels',
      rels([
        ['rId1', `${REL}/officeDocument`, 'ppt/presentation.xml'],
        ['rId2', `${REL}/extended-properties`, 'docProps/app.xml'],
      ]),
    ),
    text(
      'docProps/app.xml',
      `${HEAD}<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>Insight Widget</Application><Slides>${n}</Slides></Properties>`,
    ),
    text(
      'ppt/presentation.xml',
      `${HEAD}<p:presentation ${NS} saveSubsetFonts="1"><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst>` +
        `${n ? `<p:sldIdLst>${slideIds}</p:sldIdLst>` : ''}<p:sldSz cx="${emu(SLIDE_W)}" cy="${emu(SLIDE_H)}"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>`,
    ),
    text('ppt/_rels/presentation.xml.rels', rels(presRels)),
    text('ppt/presProps.xml', `${HEAD}<p:presentationPr ${NS}/>`),
    text('ppt/viewProps.xml', `${HEAD}<p:viewPr ${NS}><p:gridSpacing cx="76200" cy="76200"/></p:viewPr>`),
    text('ppt/tableStyles.xml', `${HEAD}<a:tblStyleLst xmlns:a="${NS_A}" def="{5C22544A-7EE6-4342-B048-85BDC9FD1C3A}"/>`),
    text('ppt/slideMasters/slideMaster1.xml', MASTER),
    text('ppt/slideMasters/_rels/slideMaster1.xml.rels', rels([['rId1', `${REL}/slideLayout`, '../slideLayouts/slideLayout1.xml'], ['rId2', `${REL}/theme`, '../theme/theme1.xml']])),
    text('ppt/slideLayouts/slideLayout1.xml', LAYOUT),
    text('ppt/slideLayouts/_rels/slideLayout1.xml.rels', rels([['rId1', `${REL}/slideMaster`, '../slideMasters/slideMaster1.xml']])),
    text('ppt/theme/theme1.xml', THEME),
    ...out,
    ...media,
  ];
}

export function toPptx(deck: Deck): Uint8Array<ArrayBuffer> {
  return zip(pptxParts(deck));
}
