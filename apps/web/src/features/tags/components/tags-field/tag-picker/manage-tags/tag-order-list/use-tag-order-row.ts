import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";

export function useTagOrderRow(id: string) {
	const {
		attributes,
		isDragging,
		listeners,
		setActivatorNodeRef,
		setNodeRef,
		transform,
		transition,
	} = useSortable({ id });
	return {
		handleProps: { ...attributes, ...listeners },
		isDragging,
		setActivatorNodeRef,
		setNodeRef,
		style: { transform: CSS.Translate.toString(transform), transition },
	};
}
