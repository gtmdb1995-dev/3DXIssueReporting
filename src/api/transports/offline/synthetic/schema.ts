/**
 * Schema of the synthetic data set. Names, states and relationships are ILLUSTRATIVE:
 * they are aligned with the real names of our 3DEXPERIENCE release in the platform spike.
 */

import type { AttributeDef, DataType, SchemaResponse } from '../../../types';

export type { AttributeValue } from '../../../types';
export type Schema = SchemaResponse;

export const ISSUE_STATES = ['Draft', 'Assigned', 'Active', 'Review', 'Closed'] as const;
export const ISSUE_PRIORITIES = ['Low', 'Medium', 'High', 'Urgent'] as const;
export const CA_STATES = ['Draft', 'In Work', 'In Approval', 'Completed', 'Cancelled'] as const;
export const CA_SEVERITIES = ['Low', 'Medium', 'High'] as const;
export const ITEM_STATES = ['In Work', 'Frozen', 'Released', 'Obsolete'] as const;
export const ITEM_TYPES = ['Engineering Item', 'Document'] as const;

/** Fictional people only (CLAUDE.md rule 5). */
export const PEOPLE = Array.from({ length: 12 }, (_, i) => `Demo User ${String(i + 1).padStart(2, '0')}`);

/** An attribute of the type itself, in the search index. */
const attr = (name: string, displayName: string, dataType: DataType, values?: readonly string[]): AttributeDef =>
  values ? { name, displayName, dataType, values, indexed: true } : { name, displayName, dataType, indexed: true };
/** An attribute of the type that is NOT in the search index: the widget never offers it. */
const unindexed = (name: string, displayName: string, dataType: DataType): AttributeDef => ({ name, displayName, dataType, indexed: false });
/** An attribute of a classification (class) attached to some objects; indexed or not. */
const classAttr = (classification: string, indexed: boolean, name: string, displayName: string, dataType: DataType, values?: readonly string[]): AttributeDef => ({
  name,
  displayName,
  dataType,
  ...(values ? { values } : {}),
  indexed,
  classification,
});

export const PART_STATES = ['In Work', 'Frozen', 'Released'] as const;
export const PART_KINDS = ['Equipment', 'Instrument', 'Valve', 'Cabinet'] as const;

export const DEFECT_CODES = ['DIM', 'MAT', 'WLD', 'SUR', 'ASM'] as const;
export const MATERIAL_GRADES = ['S235', 'S355', 'S460', 'AISI 316L'] as const;
export const COATINGS = ['None', 'Galvanized', 'Painted', 'Powder coated'] as const;

export const SCHEMA: Schema = {
  concepts: [
    {
      name: 'Issue',
      displayName: 'Issue',
      attributes: [
        attr('name', 'Name', 'string'),
        attr('title', 'Title', 'string'),
        attr('state', 'Maturity State', 'enum', ISSUE_STATES),
        attr('priority', 'Priority', 'enum', ISSUE_PRIORITIES),
        attr('owner', 'Owner', 'person'),
        attr('created', 'Created', 'date'),
        attr('dueDate', 'Due Date', 'date'),
        attr('closedDate', 'Closed Date', 'date'),
        unindexed('description', 'Description', 'string'),
        classAttr('Defect', false, 'defectCode', 'Defect Code', 'enum', DEFECT_CODES),
      ],
    },
    {
      name: 'ChangeAction',
      displayName: 'Change Action',
      attributes: [
        attr('name', 'Name', 'string'),
        attr('title', 'Title', 'string'),
        attr('state', 'Maturity State', 'enum', CA_STATES),
        attr('severity', 'Severity', 'enum', CA_SEVERITIES),
        attr('responsible', 'Responsible', 'person'),
        attr('created', 'Created', 'date'),
        attr('dueDate', 'Due Date', 'date'),
        attr('completedDate', 'Completed Date', 'date'),
      ],
    },
    {
      name: 'Item',
      displayName: 'Item',
      attributes: [
        attr('name', 'Name', 'string'),
        attr('title', 'Title', 'string'),
        attr('revision', 'Revision', 'string'),
        attr('itemType', 'Item Type', 'enum', ITEM_TYPES),
        attr('state', 'Maturity State', 'enum', ITEM_STATES),
        attr('mass', 'Mass (kg)', 'number'),
        classAttr('Material', true, 'materialGrade', 'Material Grade', 'enum', MATERIAL_GRADES),
        classAttr('Material', false, 'yieldStrength', 'Yield Strength (MPa)', 'number'),
        classAttr('Material', false, 'coating', 'Coating', 'enum', COATINGS),
      ],
    },
    // The logical ↔ physical space model. A logical part (an instance in a logical system) is
    // assigned to a Design Space Reference (its intended space) and to a catalog part (its intended
    // part). In the physical structure, a system has one Physical Volume per space it uses; a
    // physical part sits under a volume (at some level between the part and its system), and the
    // volume points to its Design Space Reference. An implement relation links the logical part
    // to its physical part. Names are illustrative, TODO_VERIFY in the platform spike.
    {
      name: 'LogicalSystem',
      displayName: 'Logical System',
      attributes: [attr('name', 'Name', 'string'), attr('title', 'Title', 'string'), attr('systemCode', 'System Code', 'string')],
    },
    {
      name: 'LogicalPart',
      displayName: 'Logical Part',
      attributes: [
        attr('name', 'Instance Identifier', 'string'),
        attr('title', 'Title', 'string'),
        attr('kind', 'Kind', 'enum', PART_KINDS),
        attr('state', 'Maturity State', 'enum', PART_STATES),
      ],
    },
    {
      name: 'DesignSpace',
      displayName: 'Design Space',
      attributes: [attr('name', 'Name', 'string'), attr('title', 'Title', 'string')],
    },
    {
      name: 'PhysicalVolume',
      displayName: 'Physical Volume',
      attributes: [attr('name', 'Name', 'string'), attr('title', 'Title', 'string'), attr('systemCode', 'System Code', 'string')],
    },
    {
      name: 'PhysicalPart',
      displayName: 'Physical Part',
      attributes: [attr('name', 'Instance Identifier', 'string'), attr('title', 'Title', 'string'), attr('state', 'Maturity State', 'enum', PART_STATES)],
    },
    {
      name: 'CatalogPart',
      displayName: 'Catalog Part',
      attributes: [attr('name', 'Name', 'string'), attr('title', 'Title', 'string'), attr('revision', 'Revision', 'string')],
    },
  ],
  relationships: [
    // Logical ↔ physical space model (illustrative names, TODO_VERIFY in the platform spike).
    { name: 'inSystem', displayName: 'In System', from: 'LogicalPart', to: 'LogicalSystem' },
    { name: 'spaceAssignment', displayName: 'Intended Space', from: 'LogicalPart', to: 'DesignSpace' },
    { name: 'intendedPart', displayName: 'Intended Part', from: 'LogicalPart', to: 'CatalogPart' },
    { name: 'implementRelation', displayName: 'Implemented By', from: 'LogicalPart', to: 'PhysicalPart' },
    { name: 'inVolume', displayName: 'In Volume', from: 'PhysicalPart', to: 'PhysicalVolume' },
    { name: 'volumeSpace', displayName: 'Design Space', from: 'PhysicalVolume', to: 'DesignSpace' },
    { name: 'reportedAgainst', displayName: 'Reported Against', from: 'Issue', to: 'Item' },
    { name: 'resolvedBy', displayName: 'Resolved By', from: 'Issue', to: 'ChangeAction' },
    { name: 'affectedItem', displayName: 'Affected Item', from: 'ChangeAction', to: 'Item' },
    { name: 'realizedItem', displayName: 'Realized Item', from: 'ChangeAction', to: 'Item' },
  ],
};
