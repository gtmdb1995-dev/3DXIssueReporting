/**
 * The data model the widget reports on, and where each part lives on the platform.
 *
 * This is the single source of truth for:
 * - the schema the UI shows (concepts, attributes, relationships), and
 * - how each concept, attribute and relationship maps onto the R2026x 3DSpace services
 *   (endpoint keys in config/endpoints.json, response field names, `$fields` values).
 *
 * The platform has no "list types and attributes" service for these objects, so the schema is
 * defined here instead of being loaded. Attribute and state names come from the R2026x
 * Developer Assistance; VERIFY them on our platform in the spike (custom attributes, date format).
 * The platform names still to verify (classification and custom attributes, mass) are not typed
 * here but read from the active platform values (`verifiedAttr`): the defaults in
 * config/platform-values.json, or what the admin entered in the widget settings in 3DDashboard.
 *
 * The engine uses internal attribute names (e.g. `dueDate`) so saved boards and datasets keep
 * working; `field` says which platform response field each one is read from.
 */
import { verifiedField } from './platform-values';
import type { AttributeDef, ConceptDef, DataType, RelationshipDef, SchemaResponse } from './types';

// ===============================================================================================
// This file is organised in modules; each starts with a MODULE banner.
//    1. ENUMERATIONS AND CLASSIFICATIONS
//    2. CONCEPTS
//    3. RELATIONSHIPS
//    4. LOOKUPS
// ===============================================================================================

// ===============================================================================================
// MODULE 1 · ENUMERATIONS AND CLASSIFICATIONS
// What: states, priorities and types as documented for R2026x; our classifications and labels.
// Uses: nothing. Used by: MODULE 2, the synthetic data (offline transport).
// ===============================================================================================

export const ISSUE_STATES = ['Create', 'Assign', 'Active', 'Review', 'Closed'] as const;
export const ISSUE_PRIORITIES = ['Low', 'Medium', 'High'] as const;
export const CA_STATES = ['Prepare', 'In Work', 'In Approval', 'Approved', 'Complete'] as const;
export const CA_SEVERITIES = ['Low', 'Medium', 'High'] as const;
/** Not enumerated in the Engineering service docs; VERIFY on our platform. */
const ITEM_STATES = ['In Work', 'Frozen', 'Released', 'Obsolete'] as const;
/** The platform `type` of an item; VERIFY the real type names on our platform. */
export const ITEM_TYPES = ['Engineering Item', 'Document'] as const;
/** The object types an Issue or Change Action is worked on in context of (our data model). */
const CONTEXT_TYPES = ['DSKSystem', 'Design Space Reference', 'Manufacturing Space Reference'] as const;
/**
 * Known values of the classification attribute Input_MilestoneCCMAttr ("Input Milestone", the
 * milestone review an Issue was raised for), in review order. Only an
 * order hint: any other value the platform returns is shown and can be filtered on as well.
 */
const MILESTONE_REVIEWS = ['PDR', 'CDR'] as const;

/**
 * The classification our Issues use, and its attributes as the platform names them. The platform
 * adds "CCMAttr" to each name; the label shown drops it and reads "_" as a space (`classLabel`).
 * Their values are not known yet, so they are text: whatever the platform returns is shown,
 * grouped and filtered on. The fourth, Input_MilestoneCCMAttr, is the attribute the widget has
 * always called "Milestone Review" (owner, 2026-12-21): it keeps its internal name
 * `milestoneReview`, so saved reports keep working, and is shown as "Input Milestone".
 */
export const INPUT_MILESTONE = 'Input_MilestoneCCMAttr';
export const ISSUE_CLASSIFICATION = 'Engineering Main Issue';
const ISSUE_CLASS_ATTRIBUTES = [
  { name: 'changeCategory', platformName: 'Change_CategoryCCMAttr', dataType: 'string' },
  { name: 'externalInputId', platformName: 'External_Input_IDCCMAttr', dataType: 'string' },
  { name: 'issueNature', platformName: 'Issue_NatureCCMAttr', dataType: 'string' },
] as const;

/**
 * The classification our Change Actions use (owner, 2026-12-21), with the same label rule. Hours
 * are numbers; the other values are not known yet, so they are text.
 */
export const CA_CLASSIFICATION = 'Engineering Sub Issue';
const CA_CLASS_ATTRIBUTES = [
  { name: 'estimatedHours', platformName: 'Estimated_hoursCCMAttr', dataType: 'number' },
  { name: 'notificationCard', platformName: 'Notification_CardCCMAttr', dataType: 'string' },
  { name: 'spentHours', platformName: 'Spent_hoursCCMAttr', dataType: 'number' },
  { name: 'subIssueStatus', platformName: 'Sub_Issue_StatusCCMAttr', dataType: 'string' },
  { name: 'subIssueType', platformName: 'Sub_Issue_TypeCCMAttr', dataType: 'string' },
  { name: 'subcontractor', platformName: 'SubcontractorCCMAttr', dataType: 'string' },
] as const;

/** The display label of a classification attribute: "Change_CategoryCCMAttr" → "Change Category". */
export function classLabel(platformName: string): string {
  return platformName.replace(/CCMAttr$/, '').replace(/_+/g, ' ').trim();
}

// ===============================================================================================
// MODULE 2 · CONCEPTS
// What: Issue, Change Action, Item, Context: attributes, platform fields, endpoints, response shapes.
// Uses: MODULE 1, the active platform values (verifiedField). Used by: MODULE 4, platform-mapping.ts, builders, offline transport.
// ===============================================================================================

/** An attribute and the platform response field it is read from (null: not available live). */
interface MappedAttribute extends AttributeDef {
  readonly field: string | null;
}

/** How the search service of a concept answers. */
type SearchShape =
  /** `{ "<listKey>": [PlatformRef, ...] }`: ids only, every object is read afterwards. */
  | { readonly kind: 'refs'; readonly listKey: string }
  /** `{ totalItems, member: [record, ...] }`: the objects themselves (Engineering service). */
  | { readonly kind: 'members' };

export interface MappedConcept extends ConceptDef {
  readonly attributes: readonly MappedAttribute[];
  /** Keys in config/endpoints.json. */
  readonly searchEndpoint: string;
  readonly readEndpoint: string;
  readonly search: SearchShape;
  /** True when the read service wraps the object in `{ totalItems, member: [object] }`. */
  readonly readWrapped: boolean;
  /** Platform type name, used by the offline transport in references. */
  readonly platformType: string;
}

const attr = (name: string, displayName: string, dataType: DataType, field: string | null, values?: readonly string[]): MappedAttribute =>
  values ? { name, displayName, dataType, field, values } : { name, displayName, dataType, field };

/**
 * An attribute whose platform name is one of the values to verify ("Concept.attribute" in
 * config/platform-values.json). Its field is read from the active values each time, so the
 * widget settings applied at start count.
 */
function verifiedAttr(key: string, displayName: string, dataType: DataType, values?: readonly string[]): MappedAttribute {
  verifiedField(key); // fails at start when the values file lacks the attribute
  const name = key.slice(key.indexOf('.') + 1);
  return {
    name,
    displayName,
    dataType,
    get field() {
      return verifiedField(key);
    },
    ...(values ? { values } : {}),
  };
}

export const CONCEPTS: readonly MappedConcept[] = [
  {
    name: 'Issue',
    displayName: 'Issue',
    searchEndpoint: 'issueSearch',
    readEndpoint: 'issueRead',
    search: { kind: 'refs', listKey: 'issue' },
    readWrapped: false,
    platformType: 'Issue',
    attributes: [
      attr('name', 'Name', 'string', 'name'),
      attr('title', 'Title', 'string', 'title'),
      attr('state', 'Maturity State', 'enum', 'state', ISSUE_STATES),
      attr('priority', 'Priority', 'enum', 'priority', ISSUE_PRIORITIES),
      attr('owner', 'Owner', 'person', 'owner'),
      attr('created', 'Created', 'date', 'Creation Date'),
      attr('dueDate', 'Due Date', 'date', 'Due Completion Date'),
      attr('closedDate', 'Closed Date', 'date', 'Actual End Date'),
      // Classification "Engineering Main Issue", Input_MilestoneCCMAttr (formerly shown as
      // "Milestone Review"); where the read service returns it is not documented: VERIFY.
      verifiedAttr('Issue.milestoneReview', classLabel(INPUT_MILESTONE), 'enum', MILESTONE_REVIEWS),
      // Our switch that puts an Issue on the escalation list (a custom attribute): its real name
      // and where the read service returns it are not known yet: VERIFY in the spike.
      verifiedAttr('Issue.escalated', 'Escalation', 'bool'),
      // The other attributes of "Engineering Main Issue": where the read service returns them: VERIFY.
      ...ISSUE_CLASS_ATTRIBUTES.map((a) => verifiedAttr(`Issue.${a.name}`, classLabel(a.platformName), a.dataType)),
    ],
  },
  {
    name: 'ChangeAction',
    displayName: 'Change Action',
    searchEndpoint: 'changeActionSearch',
    readEndpoint: 'changeActionRead',
    search: { kind: 'refs', listKey: 'changeAction' },
    readWrapped: false,
    platformType: 'Change Action',
    attributes: [
      attr('name', 'Name', 'string', 'name'),
      attr('title', 'Title', 'string', 'title'),
      attr('state', 'Maturity State', 'enum', 'state', CA_STATES),
      attr('severity', 'Severity', 'enum', 'severity', CA_SEVERITIES),
      attr('responsible', 'Responsible', 'person', 'owner'),
      attr('created', 'Created', 'date', 'Creation Date'),
      attr('dueDate', 'Due Date', 'date', 'Due Completion Date'),
      attr('completedDate', 'Completed Date', 'date', 'Actual Completion Date'),
      // Classification "Engineering Sub Issue": where the read service returns these: VERIFY.
      ...CA_CLASS_ATTRIBUTES.map((a) => verifiedAttr(`ChangeAction.${a.name}`, classLabel(a.platformName), a.dataType)),
    ],
  },
  {
    name: 'Item',
    displayName: 'Item',
    searchEndpoint: 'engItemSearch',
    readEndpoint: 'engItemRead',
    search: { kind: 'members' },
    readWrapped: true,
    platformType: 'Engineering Item',
    attributes: [
      attr('name', 'Name', 'string', 'name'),
      attr('title', 'Title', 'string', 'title'),
      attr('revision', 'Revision', 'string', 'revision'),
      attr('itemType', 'Item Type', 'enum', 'type', ITEM_TYPES),
      attr('state', 'Maturity State', 'enum', 'state', ITEM_STATES),
      // Mass is not in the documented default response. The placeholder field keeps the offline
      // demo working and stays empty live; replace it once the spike shows where mass is.
      verifiedAttr('Item.mass', 'Mass (kg)', 'number'),
    ],
  },
  {
    // A system, design space or manufacturing space that Issues and Change Actions belong to.
    // Which service reads these objects is not verified yet: the endpoints are placeholders.
    name: 'Context',
    displayName: 'Context',
    searchEndpoint: 'contextSearch',
    readEndpoint: 'contextRead',
    search: { kind: 'refs', listKey: 'context' },
    readWrapped: false,
    platformType: 'Context',
    attributes: [
      attr('name', 'Name', 'string', 'name'),
      attr('title', 'Title', 'string', 'title'),
      attr('contextType', 'Context Type', 'enum', 'type', CONTEXT_TYPES),
    ],
  },
];

// ===============================================================================================
// MODULE 3 · RELATIONSHIPS
// What: the links between concepts and where the read response holds them.
// Uses: MODULE 2. Used by: MODULE 4, platform-mapping.ts, builders, offline transport.
// ===============================================================================================

/**
 * Where the platform puts the references of a relationship in the read response of its `from`
 * object, once `$fields=<field>` is asked for:
 * - `list`:     `field: [ref, ...]`                      (Issue resolvedBy)
 * - `elements`: `field: [{ elements: [ref, ...] }, ...]` (Issue affectedItems)
 * - `where`:    `field: [{ where: ref }, ...]`           (Change Action proposedChanges, realizedChanges)
 */
type RefShape = 'list' | 'elements' | 'where';

export interface MappedRelationship extends RelationshipDef {
  /** The `$fields` value that makes the read service return this relationship. */
  readonly field: string;
  readonly shape: RefShape;
}

/**
 * Only the "out" direction (from → to) exists on the platform. The engine follows "in"
 * (e.g. Change Action → the Issues it resolves) by reading the `from` objects and indexing them.
 */
export const RELATIONSHIPS: readonly MappedRelationship[] = [
  { name: 'reportedAgainst', displayName: 'Reported Against', from: 'Issue', to: 'Item', field: 'affectedItems', shape: 'elements' },
  { name: 'resolvedBy', displayName: 'Resolved By', from: 'Issue', to: 'ChangeAction', field: 'resolvedBy', shape: 'list' },
  { name: 'affectedItem', displayName: 'Affected Item', from: 'ChangeAction', to: 'Item', field: 'proposedChanges', shape: 'where' },
  { name: 'realizedItem', displayName: 'Realized Item', from: 'ChangeAction', to: 'Item', field: 'realizedChanges', shape: 'where' },
  // The context an Issue or Change Action is worked on in. `contexts` is a documented $fields
  // value of both services; the layout of its references is assumed to be a plain list: VERIFY.
  { name: 'issueContext', displayName: 'Context', from: 'Issue', to: 'Context', field: 'contexts', shape: 'list' },
  { name: 'changeContext', displayName: 'Context', from: 'ChangeAction', to: 'Context', field: 'contexts', shape: 'list' },
];

// ===============================================================================================
// MODULE 4 · LOOKUPS
// What: the schema the UI and engine see, and lookups by name.
// Uses: MODULES 2 and 3. Used by: engine, UI, platform-mapping.ts.
// ===============================================================================================

/** The schema the UI and engine work with (no platform details). */
export const SCHEMA: SchemaResponse = {
  concepts: CONCEPTS.map(({ name, displayName, attributes }) => ({
    name,
    displayName,
    // Without `field`: the UI and engine never see platform field names.
    attributes: attributes.map(({ name: n, displayName: d, dataType, values }) => (values ? { name: n, displayName: d, dataType, values } : { name: n, displayName: d, dataType })),
  })),
  relationships: RELATIONSHIPS.map(({ name, displayName, from, to }) => ({ name, displayName, from, to })),
};

export function conceptOf(name: string): MappedConcept {
  const c = CONCEPTS.find((x) => x.name === name);
  if (!c) throw new Error(`unknown concept "${name}"`);
  return c;
}

export function relationshipOf(name: string): MappedRelationship {
  const r = RELATIONSHIPS.find((x) => x.name === name);
  if (!r) throw new Error(`unknown relationship "${name}"`);
  return r;
}
