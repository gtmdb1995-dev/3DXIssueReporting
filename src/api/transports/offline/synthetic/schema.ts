/**
 * Schema of the synthetic data set. Names, states and relationships are ILLUSTRATIVE:
 * they are aligned with the real names of our 3DEXPERIENCE release in the platform spike.
 */

export type DataType = 'string' | 'number' | 'date' | 'enum' | 'person' | 'bool';
export type AttributeValue = string | number | boolean | null;

export interface AttributeDef {
  readonly name: string;
  readonly displayName: string;
  readonly dataType: DataType;
  /** Allowed values, for dataType "enum". */
  readonly values?: readonly string[];
}

export interface ConceptDef {
  readonly name: string;
  readonly displayName: string;
  readonly attributes: readonly AttributeDef[];
}

export interface RelationshipDef {
  readonly name: string;
  readonly displayName: string;
  readonly from: string;
  readonly to: string;
}

export interface Schema {
  readonly concepts: readonly ConceptDef[];
  readonly relationships: readonly RelationshipDef[];
}

export const ISSUE_STATES = ['Draft', 'Assigned', 'Active', 'Review', 'Closed'] as const;
export const ISSUE_PRIORITIES = ['Low', 'Medium', 'High', 'Urgent'] as const;
export const CA_STATES = ['Draft', 'In Work', 'In Approval', 'Completed', 'Cancelled'] as const;
export const CA_SEVERITIES = ['Low', 'Medium', 'High'] as const;
export const ITEM_STATES = ['In Work', 'Frozen', 'Released', 'Obsolete'] as const;
export const ITEM_TYPES = ['Engineering Item', 'Document'] as const;

/** Fictional people only (CLAUDE.md rule 5). */
export const PEOPLE = Array.from({ length: 12 }, (_, i) => `Demo User ${String(i + 1).padStart(2, '0')}`);

const attr = (name: string, displayName: string, dataType: DataType, values?: readonly string[]): AttributeDef =>
  values ? { name, displayName, dataType, values } : { name, displayName, dataType };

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
      ],
    },
  ],
  relationships: [
    { name: 'reportedAgainst', displayName: 'Reported Against', from: 'Issue', to: 'Item' },
    { name: 'resolvedBy', displayName: 'Resolved By', from: 'Issue', to: 'ChangeAction' },
    { name: 'affectedItem', displayName: 'Affected Item', from: 'ChangeAction', to: 'Item' },
    { name: 'realizedItem', displayName: 'Realized Item', from: 'ChangeAction', to: 'Item' },
  ],
};
