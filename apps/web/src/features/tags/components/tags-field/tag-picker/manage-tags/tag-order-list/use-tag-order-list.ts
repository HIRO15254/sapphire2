import {
	type DragEndEvent,
	KeyboardSensor,
	PointerSensor,
	useSensor,
	useSensors,
} from "@dnd-kit/core";
import { sortableKeyboardCoordinates } from "@dnd-kit/sortable";

export function useTagOrderList(
	onMove: (activeId: string, overId: string) => void
) {
	const sensors = useSensors(
		useSensor(PointerSensor),
		useSensor(KeyboardSensor, {
			coordinateGetter: sortableKeyboardCoordinates,
		})
	);
	return {
		onDragEnd: ({ active, over }: DragEndEvent) => {
			if (over && active.id !== over.id) {
				onMove(String(active.id), String(over.id));
			}
		},
		sensors,
	};
}
