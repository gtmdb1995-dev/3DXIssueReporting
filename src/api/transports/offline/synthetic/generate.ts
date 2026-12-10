/**
 * DEVELOPER NOTE – the synthetic data set
 * Generates every object the offline mode shows: Issues, Change Actions, Items, and the logical /
 * physical space model. Same seed → same data, so tests and screenshots are repeatable. Each
 * part has its own random stream, so adding data never changes the numbers of older reports.
 * All names are made up (CLAUDE.md hard rule 5: no real data in git).
 */
import { Random } from './random';
import {
  CA_SEVERITIES,
  COATINGS,
  DEFECT_CODES,
  ISSUE_PRIORITIES,
  MATERIAL_GRADES,
  PART_KINDS,
  PART_STATES,
  ITEM_TYPES,
  PEOPLE,
  SCHEMA,
  type AttributeValue,
  type Schema,
} from './schema';

export interface DataObject {
  readonly id: string;
  readonly concept: string;
  readonly attributes: Readonly<Record<string, AttributeValue>>;
}

export interface Link {
  readonly from: string;
  readonly relationship: string;
  readonly to: string;
}

export interface DataSet {
  readonly seed: number;
  /** Reference date (YYYY-MM-DD): nothing is created or closed after it. */
  readonly asOf: string;
  readonly schema: Schema;
  readonly objects: readonly DataObject[];
  readonly links: readonly Link[];
}

export interface GenerateOptions {
  readonly seed?: number;
  /** YYYY-MM-DD. */
  readonly asOf: string;
  readonly issues?: number;
  readonly changeActions?: number;
  readonly items?: number;
  /** How far back created dates go, in days. */
  readonly spanDays?: number;
}

const DAY = 86_400_000;
const toDay = (iso: string): number => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) throw new Error(`asOf must be YYYY-MM-DD, got "${iso}"`);
  return Math.floor(Date.parse(`${iso}T00:00:00Z`) / DAY);
};
const toIso = (day: number): string => new Date(day * DAY).toISOString().slice(0, 10);

const PARTS = ['Bracket', 'Frame', 'Housing', 'Cover plate', 'Shaft', 'Flange', 'Panel', 'Stiffener', 'Hinge', 'Pipe spool'];
const DOCS = ['Assembly drawing', 'Weld procedure', 'Test report', 'Installation guide', 'Specification'];
const PROBLEMS = ['Crack found on', 'Dimension out of tolerance on', 'Wrong material for', 'Interference with', 'Corrosion on', 'Missing hole in'];
const CHANGES = ['Update design of', 'Change material of', 'Reinforce', 'Correct drawing of', 'Re-route', 'Replace'];

/** Generates the synthetic Issue / Change Action / Item data set. Pure and deterministic. */
export function generateDataSet(options: GenerateOptions): DataSet {
  const seed = options.seed ?? 1;
  const rng = new Random(seed);
  const today = toDay(options.asOf);
  const span = options.spanDays ?? 540;
  const usedIds = new Set<string>();
  const newId = (): string => {
    let id = rng.hexId();
    while (usedIds.has(id)) id = rng.hexId();
    usedIds.add(id);
    return id;
  };
  /** Created day, weighted towards recent activity. */
  const createdDay = (): number => today - Math.floor(span * Math.pow(rng.next(), 1.3));

  const objects: DataObject[] = [];
  const links: Link[] = [];

  // Items (revision A or B).
  interface ItemRec { id: string; name: string; title: string; revision: string; itemType: string; mass: number | null }
  const baseItems: ItemRec[] = [];
  for (let i = 1; i <= (options.items ?? 200); i++) {
    const itemType = rng.weighted([[ITEM_TYPES[0], 3], [ITEM_TYPES[1], 1]] as const);
    const isPart = itemType === ITEM_TYPES[0];
    const rec: ItemRec = {
      id: newId(),
      name: `${isPart ? 'PRD' : 'DOC'}-${String(i).padStart(5, '0')}`,
      title: `${rng.pick(isPart ? PARTS : DOCS)} ${rng.int(100, 999)}`,
      revision: rng.chance(0.8) ? 'A' : 'B',
      itemType,
      mass: isPart ? Math.round(rng.next() * 500 * 100) / 100 + 0.5 : null,
    };
    baseItems.push(rec);
    objects.push({
      id: rec.id,
      concept: 'Item',
      attributes: {
        name: rec.name,
        title: rec.title,
        revision: rec.revision,
        itemType: rec.itemType,
        state: rng.weighted([['In Work', 2], ['Frozen', 1], ['Released', 6], ['Obsolete', 0.5]] as const),
        mass: rec.mass,
      },
    });
  }

  // Change Actions, in date order, so revisions follow each other in time.
  interface CaRec { id: string; created: number; firstAffected: ItemRec | undefined }
  /**
   * Open work that is past due usually gets a new due date (as in practice); only some stays overdue.
   * Returns the (possibly rescheduled) due day.
   */
  const reschedule = (created: number, due: number, open: boolean, keepOverdue: number): number => {
    if (!open || due >= today || rng.chance(keepOverdue)) return due;
    return Math.max(created + 14, today + rng.int(-10, 45));
  };
  const cas: CaRec[] = [];
  const caCount = options.changeActions ?? 120;
  const caCreated = Array.from({ length: caCount }, createdDay).sort((x, y) => x - y);
  /** Latest revision per item name: a CA affects the latest revision and realizes the next one. */
  const latest = new Map(baseItems.map((item) => [item.name, item]));
  for (let i = 1; i <= caCount; i++) {
    const id = newId();
    const created = caCreated[i - 1] as number;
    const age = today - created;
    const state =
      age > 180
        ? rng.weighted([['Completed', 8], ['Cancelled', 1], ['In Approval', 0.7], ['In Work', 0.7]] as const)
        : age > 45
          ? rng.weighted([['Completed', 3], ['Cancelled', 0.4], ['In Approval', 2], ['In Work', 3], ['Draft', 0.5]] as const)
          : rng.weighted([['Draft', 3], ['In Work', 4], ['In Approval', 1], ['Completed', 0.3]] as const);
    const open = state !== 'Completed' && state !== 'Cancelled';
    const dueDate = reschedule(created, created + rng.int(20, 90), open, 0.35);
    const completed = state === 'Completed' ? Math.min(today, created + rng.int(5, 120)) : null;

    // Every 10th CA has no affected items, so "CAs without affected items" always exists.
    const affected =
      i % 10 === 0
        ? []
        : rng
            .sample(baseItems, rng.weighted([[1, 3], [2, 3], [3, 2], [4, 1], [6, 1]] as const))
            .map((item) => latest.get(item.name) as ItemRec);
    const target = affected[0];
    objects.push({
      id,
      concept: 'ChangeAction',
      attributes: {
        name: `CA-${String(i).padStart(6, '0')}`,
        title: target ? `${rng.pick(CHANGES)} ${target.title}` : `${rng.pick(CHANGES)} ${rng.pick(PARTS).toLowerCase()} layout`,
        state,
        severity: rng.weighted([[CA_SEVERITIES[0], 3], [CA_SEVERITIES[1], 4], [CA_SEVERITIES[2], 2]] as const),
        responsible: rng.pick(PEOPLE),
        created: toIso(created),
        dueDate: toIso(dueDate),
        completedDate: completed === null ? null : toIso(completed),
      },
    });
    for (const item of affected) links.push({ from: id, relationship: 'affectedItem', to: item.id });

    // Realized items: the next revision of each affected item, once the CA is far enough.
    if (state === 'In Approval' || state === 'Completed') {
      for (const item of affected) {
        const realizedId = newId();
        const nextRev = String.fromCharCode(item.revision.charCodeAt(0) + 1);
        const mass = item.mass === null ? null : Math.round(item.mass * (0.9 + rng.next() * 0.2) * 100) / 100;
        latest.set(item.name, { ...item, id: realizedId, revision: nextRev, mass });
        objects.push({
          id: realizedId,
          concept: 'Item',
          attributes: {
            name: item.name,
            title: item.title,
            revision: nextRev,
            itemType: item.itemType,
            state: state === 'Completed' ? 'Released' : 'Frozen',
            mass,
          },
        });
        links.push({ from: id, relationship: 'realizedItem', to: realizedId });
      }
    }
    cas.push({ id, created, firstAffected: affected[0] });
  }

  // Issues, in date order (numbers follow creation).
  const issueCount = options.issues ?? 300;
  const issueCreated = Array.from({ length: issueCount }, createdDay).sort((x, y) => x - y);
  for (let i = 1; i <= issueCount; i++) {
    const id = newId();
    const created = issueCreated[i - 1] as number;
    const age = today - created;
    const state =
      age > 120
        ? rng.weighted([['Closed', 8], ['Review', 0.6], ['Active', 0.8], ['Assigned', 0.3]] as const)
        : age > 21
          ? rng.weighted([['Closed', 3], ['Review', 2], ['Active', 3], ['Assigned', 1.5], ['Draft', 0.5]] as const)
          : rng.weighted([['Draft', 2], ['Assigned', 3], ['Active', 2], ['Review', 0.5], ['Closed', 0.3]] as const);
    const closed = state === 'Closed' ? Math.min(today, created + rng.int(2, 150)) : null;

    // Resolved by a CA created on or after the Issue (within 120 days); only once work has started.
    let resolver: CaRec | undefined;
    if ((state === 'Active' || state === 'Review' || state === 'Closed') && rng.chance(0.7)) {
      const candidates = cas.filter((ca) => ca.created >= created && ca.created <= created + 120);
      if (candidates.length > 0) resolver = rng.pick(candidates);
    }
    // An Issue resolved by a CA is reported against an item that CA changes, so their titles match.
    const sampled = rng.sample(baseItems, rng.chance(0.8) ? 1 : 2);
    const against = resolver?.firstAffected
      ? [resolver.firstAffected, ...sampled.filter((it) => it.name !== resolver?.firstAffected?.name)].slice(0, sampled.length)
      : sampled;
    const first = against[0] as ItemRec;
    const due = reschedule(created, created + rng.int(14, 60), state !== 'Closed', 0.3);

    objects.push({
      id,
      concept: 'Issue',
      attributes: {
        name: `ISS-${String(i).padStart(6, '0')}`,
        title: `${rng.pick(PROBLEMS)} ${first.title}`,
        state,
        priority: rng.weighted([[ISSUE_PRIORITIES[0], 2], [ISSUE_PRIORITIES[1], 4], [ISSUE_PRIORITIES[2], 2], [ISSUE_PRIORITIES[3], 0.6]] as const),
        owner: rng.pick(PEOPLE),
        created: toIso(created),
        dueDate: toIso(due),
        closedDate: closed === null ? null : toIso(closed),
      },
    });
    for (const item of against) links.push({ from: id, relationship: 'reportedAgainst', to: item.id });
    if (resolver) links.push({ from: id, relationship: 'resolvedBy', to: resolver.id });
  }

  const spaces = spaceModel(seed);
  return { seed, asOf: options.asOf, schema: SCHEMA, objects: [...classify(objects, seed), ...spaces.objects], links: [...links, ...spaces.links] };
}

const SPACES = ['Engine Room', 'Pump Room', 'Pipe Duct', 'Switchboard Room', 'Aft Store', 'Deck House', 'Bow Thruster Room'];
const SYSTEMS = ['Cooling Water System', 'Fuel Oil System', 'Bilge System', 'Fire Main System', 'Ventilation System'];
const CATALOG: readonly (readonly [string, (typeof PART_KINDS)[number]])[] = [
  ['Centrifugal pump', 'Equipment'],
  ['Heat exchanger', 'Equipment'],
  ['Filter unit', 'Equipment'],
  ['Pressure transmitter', 'Instrument'],
  ['Temperature sensor', 'Instrument'],
  ['Flow meter', 'Instrument'],
  ['Butterfly valve', 'Valve'],
  ['Check valve', 'Valve'],
  ['3-way control valve', 'Valve'],
  ['Control cabinet', 'Cabinet'],
  ['Junction box', 'Cabinet'],
];

/**
 * The logical ↔ physical space model, with its own random stream (nothing above changes). Every
 * logical part gets one outcome, so each report status occurs: placed in its intended space,
 * placed in another space, implemented but under no volume, a physical part with the same
 * identifier but no implement relation, not placed yet, and no intended space at all.
 */
function spaceModel(seed: number): { objects: DataObject[]; links: Link[] } {
  const rng = new Random(seed * 104_729 + 3);
  const objects: DataObject[] = [];
  const links: Link[] = [];
  const used = new Set<string>();
  const newId = (): string => {
    let id = rng.hexId();
    while (used.has(id)) id = rng.hexId();
    used.add(id);
    return id;
  };
  const add = (concept: string, attributes: Record<string, AttributeValue>): string => {
    const id = newId();
    objects.push({ id, concept, attributes });
    return id;
  };

  const spaces = SPACES.map((title, i) => ({ id: add('DesignSpace', { name: `DSR-${String(i + 1).padStart(3, '0')}`, title }), title }));
  const catalog = CATALOG.flatMap(([title, kind], i) =>
    ['DN50', 'DN100'].map((size, j) => ({ id: add('CatalogPart', { name: `CAT-${String(i * 2 + j + 1).padStart(4, '0')}`, title: `${title} ${size}`, revision: rng.chance(0.7) ? 'A' : 'B' }), kind, title })),
  );

  SYSTEMS.forEach((title, s) => {
    const code = String((s + 1) * 100);
    const system = add('LogicalSystem', { name: `SYS-${code}`, title, systemCode: code });
    // The spaces this system runs through: one Physical Volume each.
    const mine = rng.sample(spaces, rng.int(2, 3));
    const volumes = mine.map((space, v) => {
      const id = add('PhysicalVolume', { name: `VOL-${code}-${String(v + 1).padStart(2, '0')}`, title: `${space.title} Volume (${code})`, systemCode: code });
      links.push({ from: id, relationship: 'volumeSpace', to: space.id });
      return { id, space };
    });
    const parts = rng.int(14, 22);
    for (let n = 1; n <= parts; n++) {
      const cat = rng.pick(catalog);
      const identifier = `${code}A${String(n).padStart(3, '0')}`;
      const state = rng.weighted([[PART_STATES[0], 4], [PART_STATES[1], 1], [PART_STATES[2], 2]] as const);
      const logical = add('LogicalPart', { name: identifier, title: cat.title, kind: cat.kind, state });
      links.push({ from: logical, relationship: 'inSystem', to: system });
      if (rng.chance(0.95)) links.push({ from: logical, relationship: 'intendedPart', to: cat.id });
      const outcome = rng.weighted([['placed', 60], ['wrongSpace', 9], ['noVolume', 3], ['implementMissing', 9], ['notPlaced', 13], ['noIntendedSpace', 6]] as const);
      const home = rng.pick(volumes);
      if (outcome !== 'noIntendedSpace') links.push({ from: logical, relationship: 'spaceAssignment', to: home.space.id });
      const physical = (volume: { id: string } | null, implemented: boolean) => {
        const id = add('PhysicalPart', { name: identifier, title: cat.title, state });
        if (volume) links.push({ from: id, relationship: 'inVolume', to: volume.id });
        if (implemented) links.push({ from: logical, relationship: 'implementRelation', to: id });
      };
      if (outcome === 'placed') physical(home, true);
      else if (outcome === 'wrongSpace') physical(volumes.find((v) => v !== home) ?? home, true);
      else if (outcome === 'noVolume') physical(null, true);
      else if (outcome === 'implementMissing') physical(home, false);
      else if (outcome === 'noIntendedSpace' && rng.chance(0.5)) physical(home, true);
    }
  });
  return { objects, links };
}

const YIELD: Record<string, number> = { S235: 235, S355: 355, S460: 460, 'AISI 316L': 220 };

/**
 * Attaches classifications after everything else, with its own random stream, so the data above
 * (and every count the reports show) stays the same. Some Issues carry "Defect"; most parts carry
 * "Material" (all revisions of a part get the same values); documents never do. The non-indexed
 * description is set on every Issue: it exists, but the widget must never ask for it.
 */
function classify(objects: readonly DataObject[], seed: number): DataObject[] {
  const rng = new Random(seed * 7919 + 17);
  const material = new Map<string, Record<string, AttributeValue>>();
  return objects.map((o) => {
    if (o.concept === 'Issue') {
      return {
        ...o,
        attributes: {
          ...o.attributes,
          description: `Found during inspection: ${String(o.attributes.title)}.`,
          ...(rng.chance(0.7) ? { defectCode: rng.pick(DEFECT_CODES) } : {}),
        },
      };
    }
    if (o.concept === 'Item' && o.attributes.itemType === ITEM_TYPES[0]) {
      const name = String(o.attributes.name);
      let values = material.get(name);
      if (!values) {
        values = {};
        if (rng.chance(0.75)) {
          const grade = rng.pick(MATERIAL_GRADES);
          values = { materialGrade: grade, yieldStrength: YIELD[grade] ?? null, coating: rng.pick(COATINGS) };
        }
        material.set(name, values);
      }
      return { ...o, attributes: { ...o.attributes, ...values } };
    }
    return o;
  });
}

/** The classifications an object carries (those of which it has at least one attribute). */
export function classesOf(obj: DataObject, schema: Schema): string[] {
  const def = schema.concepts.find((c) => c.name === obj.concept);
  const out = new Set<string>();
  for (const a of def?.attributes ?? []) if (a.classification && obj.attributes[a.name] !== undefined) out.add(a.classification);
  return [...out];
}
