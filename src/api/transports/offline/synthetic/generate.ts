import { Random } from './random';
import {
  CA_SEVERITIES,
  ISSUE_PRIORITIES,
  ITEM_TYPES,
  PEOPLE,
  SCHEMA,
  type AttributeValue,
  type Schema,
} from './schema';

// ==============================================================================================
// SYNTHETIC DATA: the built-in, invented data set the widget runs on offline (Issues, Change
// Actions, Engineering Items, contexts). Generated in code from a seed; nothing real (CLAUDE.md
// rule 5).
// This file is organised in modules; each starts with a MODULE banner that says what it does.
//
//    1. DATA SET TYPES
//    2. CALENDAR AND WORD LISTS
//    3. ESCALATIONS
//    4. CONTEXTS AND MILESTONES
//    5. CLASSIFICATIONS (Engineering Main Issue, Engineering Sub Issue)
//    6. THE GENERATOR
// ==============================================================================================

// ==============================================================================================
// MODULE 1 · DATA SET TYPES
// Objects, links and the generated data set; the options (seed, as-of date, counts).
// ==============================================================================================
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

// ==============================================================================================
// MODULE 2 · CALENDAR AND WORD LISTS
// Day arithmetic and the invented names used for parts, documents, problems, changes and
// contexts.
// ==============================================================================================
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

/** The contexts (systems, design spaces, manufacturing spaces) work is done in. */
const CONTEXTS: readonly { name: string; title: string; contextType: string; weight: number }[] = [
  { name: 'DSK-001', title: 'Propulsion system', contextType: 'DSKSystem', weight: 3 },
  { name: 'DSK-002', title: 'Power distribution system', contextType: 'DSKSystem', weight: 2 },
  { name: 'DSK-003', title: 'HVAC system', contextType: 'DSKSystem', weight: 1.5 },
  { name: 'DSR-001', title: 'Hull design space', contextType: 'Design Space Reference', weight: 2.5 },
  { name: 'DSR-002', title: 'Superstructure design space', contextType: 'Design Space Reference', weight: 1.5 },
  { name: 'MSR-001', title: 'Block assembly space', contextType: 'Manufacturing Space Reference', weight: 2 },
  { name: 'MSR-002', title: 'Outfitting space', contextType: 'Manufacturing Space Reference', weight: 1 },
];

/**
 * Adds the contexts, the context of every Change Action and Issue (an Issue resolved by a Change
 * Action shares its context), and the Issues' Input Milestone (shown as such, internal name milestoneReview). Uses its own random sequence, so
 * everything generated before it stays exactly as it was.
 */

// ==============================================================================================
// MODULE 3 · ESCALATIONS
// The Escalation switch on Issues, on its own random stream, so no other generated value
// changes.
// ==============================================================================================
/**
 * The escalation switch on Issues. Its own random stream, so adding it changed no other value.
 * Switched on more often for open Issues that are late or high priority; some closed Issues keep it on.
 */
function addEscalations(seed: number, today: number, objects: DataObject[]): void {
  const rng = new Random(seed * 104729 + 31);
  objects.forEach((o, i) => {
    if (o.concept !== 'Issue') return;
    const a = o.attributes;
    const open = a.state !== 'Closed';
    const late = open && toDay(String(a.dueDate)) < today;
    const chance = open ? 0.05 + (late ? 0.3 : 0) + (a.priority === 'High' ? 0.12 : 0) : 0.06;
    objects[i] = { ...o, attributes: { ...a, escalated: rng.chance(chance) } };
  });
}

// ==============================================================================================
// MODULE 4 · CONTEXTS AND MILESTONES
// Contexts (projects) and their milestones, linked to the objects.
// ==============================================================================================
function addContextsAndMilestones(seed: number, today: number, span: number, usedIds: Set<string>, objects: DataObject[], links: Link[]): void {
  const rng = new Random(seed * 7919 + 17);
  const newId = (): string => {
    let id = rng.hexId();
    while (usedIds.has(id)) id = rng.hexId();
    usedIds.add(id);
    return id;
  };
  const contexts = CONTEXTS.map((c) => ({ id: newId(), weight: c.weight, object: { name: c.name, title: c.title, contextType: c.contextType } }));
  for (const c of contexts) objects.push({ id: c.id, concept: 'Context', attributes: c.object });
  const pickContext = () => rng.weighted(contexts.map((c) => [c.id, c.weight] as const));

  const contextOf = new Map<string, string>();
  for (const o of objects.filter((x) => x.concept === 'ChangeAction')) {
    const ctx = pickContext();
    contextOf.set(o.id, ctx);
    links.push({ from: o.id, relationship: 'changeContext', to: ctx });
  }
  const resolverOf = new Map(links.filter((l) => l.relationship === 'resolvedBy').map((l) => [l.from, l.to]));
  objects.forEach((o, i) => {
    if (o.concept !== 'Issue') return;
    const resolver = resolverOf.get(o.id);
    const ctx = (resolver && contextOf.get(resolver)) || pickContext();
    links.push({ from: o.id, relationship: 'issueContext', to: ctx });
    // Older Issues belong more often to the earlier review (PDR); some have none yet.
    const age = (today - toDay(String(o.attributes.created))) / span;
    const milestoneReview = rng.weighted([['PDR', 1 + 4 * age], ['CDR', 4 - 3 * age], ['', 0.8]] as const);
    objects[i] = { ...o, attributes: { ...o.attributes, milestoneReview: milestoneReview || null } };
  });
}

// ==============================================================================================
// MODULE 5 · CLASSIFICATIONS (Engineering Main Issue, Engineering Sub Issue)
// The classification attributes of src/api/platform-model.ts: Engineering Main Issue on Issues
// (Input Milestone is set in MODULE 4) and Engineering Sub Issue on Change Actions. Own random
// streams, so no other generated value changes. Invented values only (CLAUDE.md rule 5).
// ==============================================================================================
const CHANGE_CATEGORIES = [['Design', 5], ['Manufacturing', 3], ['Supplier', 2], ['Documentation', 1.5]] as const;
const ISSUE_NATURES = [['Defect', 6], ['Improvement', 3], ['Question', 1.5], ['Request', 1]] as const;
const SUB_ISSUE_TYPES = [['Design change', 5], ['Drawing update', 3], ['Test', 2], ['Supplier change', 1.5]] as const;
const SUBCONTRACTORS = ['Demo Supplier A', 'Demo Supplier B', 'Demo Supplier C'] as const;
/** Sub Issue Status follows the Change Action's maturity state. */
const SUB_ISSUE_STATUS: Readonly<Record<string, string>> = { Prepare: 'Open', 'In Work': 'In progress', 'In Approval': 'Waiting', Approved: 'Done', Complete: 'Done' };

/** Engineering Sub Issue on Change Actions: hours spent grow with the maturity state. */
function changeActionClassification(rng: Random, a: Readonly<Record<string, AttributeValue>>): Record<string, AttributeValue> {
  const estimated = rng.int(2, 40) * 4;
  const done = a.state === 'Approved' || a.state === 'Complete';
  const share = a.state === 'Prepare' ? 0 : done ? 0.7 + rng.next() * 0.7 : 0.1 + rng.next() * 0.7;
  return {
    estimatedHours: estimated,
    notificationCard: rng.chance(0.5) ? `NC-${String(rng.int(1000, 99999)).padStart(5, '0')}` : null,
    spentHours: Math.round(estimated * share * 2) / 2,
    subIssueStatus: SUB_ISSUE_STATUS[String(a.state)] ?? 'Open',
    subIssueType: rng.weighted(SUB_ISSUE_TYPES),
    subcontractor: rng.chance(0.4) ? rng.pick(SUBCONTRACTORS) : null,
  };
}

function addClassification(seed: number, objects: DataObject[]): void {
  const rng = new Random(seed * 6151 + 47);
  const caRng = new Random(seed * 3571 + 59);
  objects.forEach((o, i) => {
    if (o.concept === 'ChangeAction') objects[i] = { ...o, attributes: { ...o.attributes, ...changeActionClassification(caRng, o.attributes) } };
    if (o.concept !== 'Issue') return;
    const external = rng.chance(0.35);
    objects[i] = {
      ...o,
      attributes: {
        ...o.attributes,
        changeCategory: rng.weighted(CHANGE_CATEGORIES),
        externalInputId: external ? `EXT-${String(rng.int(1000, 99999)).padStart(5, '0')}` : null,
        issueNature: rng.weighted(ISSUE_NATURES),
      },
    };
  });
}

// ==============================================================================================
// MODULE 6 · THE GENERATOR
// Builds the whole data set from a seed in four steps (marked STEP below). The same seed and
// date always give the same data.
// ==============================================================================================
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

  // STEP 1 · Items (revision A or B).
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

  // STEP 2 · Change Actions, in date order, so revisions follow each other in time.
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
        ? rng.weighted([['Complete', 8], ['Approved', 1], ['In Approval', 0.7], ['In Work', 0.7]] as const)
        : age > 45
          ? rng.weighted([['Complete', 3], ['Approved', 1], ['In Approval', 2], ['In Work', 3], ['Prepare', 0.5]] as const)
          : rng.weighted([['Prepare', 3], ['In Work', 4], ['In Approval', 1], ['Complete', 0.3]] as const);
    const open = state !== 'Complete';
    const dueDate = reschedule(created, created + rng.int(20, 90), open, 0.35);
    const completed = state === 'Complete' ? Math.min(today, created + rng.int(5, 120)) : null;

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
    if (state === 'In Approval' || state === 'Approved' || state === 'Complete') {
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
            state: state === 'Complete' ? 'Released' : 'Frozen',
            mass,
          },
        });
        links.push({ from: id, relationship: 'realizedItem', to: realizedId });
      }
    }
    cas.push({ id, created, firstAffected: affected[0] });
  }

  // STEP 3 · Issues, in date order (numbers follow creation).
  const issueCount = options.issues ?? 300;
  const issueCreated = Array.from({ length: issueCount }, createdDay).sort((x, y) => x - y);
  for (let i = 1; i <= issueCount; i++) {
    const id = newId();
    const created = issueCreated[i - 1] as number;
    const age = today - created;
    const state =
      age > 120
        ? rng.weighted([['Closed', 8], ['Review', 0.6], ['Active', 0.8], ['Assign', 0.3]] as const)
        : age > 21
          ? rng.weighted([['Closed', 3], ['Review', 2], ['Active', 3], ['Assign', 1.5], ['Create', 0.5]] as const)
          : rng.weighted([['Create', 2], ['Assign', 3], ['Active', 2], ['Review', 0.5], ['Closed', 0.3]] as const);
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
        priority: rng.weighted([[ISSUE_PRIORITIES[0], 2], [ISSUE_PRIORITIES[1], 4], [ISSUE_PRIORITIES[2], 2.6]] as const),
        owner: rng.pick(PEOPLE),
        created: toIso(created),
        dueDate: toIso(due),
        closedDate: closed === null ? null : toIso(closed),
      },
    });
    for (const item of against) links.push({ from: id, relationship: 'reportedAgainst', to: item.id });
    if (resolver) links.push({ from: id, relationship: 'resolvedBy', to: resolver.id });
  }

  // STEP 4 · Contexts with their milestones, the Escalation switch and the classification
  // attributes (own random streams).
  addContextsAndMilestones(seed, today, span, usedIds, objects, links);
  addEscalations(seed, today, objects);
  addClassification(seed, objects);
  return { seed, asOf: options.asOf, schema: SCHEMA, objects, links };
}
