/**
 * What the widget hands to the native client when a part is dragged out of the space report.
 * Dragging only puts data on the browser's drag-and-drop: nothing is sent to the platform and
 * nothing is written. The native client, under the user's own account and action, inserts the
 * part where it is dropped (the user drops it under the target volume shown in the report).
 *
 * The shape follows the platform's drag-and-drop content for objects ("3DXContent").
 * TODO_VERIFY in the platform spike: protocol and version, the item fields, and the environment
 * (envId), service and context ids, which come from the platform at runtime.
 */
import type { Ref } from './space-report';

export const DRAG_MIME = 'text/plain';

export interface DragContext {
  /** Platform tenant id. TODO_VERIFY: from the platform at runtime. */
  readonly envId: string;
  /** Security context of the user. TODO_VERIFY. */
  readonly contextId: string;
  readonly widgetId: string;
}

export const OFFLINE_DRAG_CONTEXT: DragContext = { envId: 'TODO_VERIFY', contextId: 'TODO_VERIFY', widgetId: 'insight-widget' };

export interface DragItem {
  readonly envId: string;
  readonly serviceId: string;
  readonly contextId: string;
  readonly objectId: string;
  readonly objectType: string;
  readonly displayName: string;
  readonly displayType: string;
}

export interface DragContent {
  readonly protocol: '3DXContent';
  readonly version: string;
  readonly source: string;
  readonly widgetId: string;
  readonly data: { readonly items: readonly DragItem[] };
}

/** The drag content for one object (here: the intended catalog part of a logical part). */
export function dragContent(object: Ref, context: DragContext): DragContent {
  return {
    protocol: '3DXContent',
    version: '1.1',
    source: context.widgetId,
    widgetId: context.widgetId,
    data: {
      items: [
        {
          envId: context.envId,
          serviceId: '3DSpace',
          contextId: context.contextId,
          objectId: object.id,
          objectType: object.type,
          displayName: object.title ? `${object.name} ${object.title}` : object.name,
          displayType: object.type,
        },
      ],
    },
  };
}
