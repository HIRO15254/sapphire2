import { createContext, useContext, useEffect, useState } from "react";
import {
	LATEST_VERSION,
	UPDATE_NOTES,
} from "@/features/update-notes/constants";
import { useUpdateNotesViewed } from "@/features/update-notes/hooks/use-update-notes-viewed";
import { shouldAutoOpenUpdateNotes } from "@/features/update-notes/utils/should-auto-open-update-notes";

interface SheetState {
	expandedVersions: ReadonlySet<string>;
	isOpen: boolean;
	newVersions: ReadonlySet<string>;
}

interface UpdateNotesSheetContextValue {
	expandedVersions: ReadonlySet<string>;
	isOpen: boolean;
	isViewedListLoaded: boolean;
	newVersions: ReadonlySet<string>;
	open: () => void;
	setIsOpen: (open: boolean) => void;
	toggleRelease: (version: string) => void;
	viewedVersions: ReadonlySet<string>;
}

const CLOSED_SHEET: SheetState = {
	expandedVersions: new Set(),
	isOpen: false,
	newVersions: new Set(),
};

const UpdateNotesSheetContext =
	createContext<UpdateNotesSheetContextValue | null>(null);

function openedSheet(
	expandedVersions: ReadonlySet<string>,
	viewedVersions: ReadonlySet<string>
): SheetState {
	return {
		expandedVersions,
		isOpen: true,
		newVersions: new Set(
			UPDATE_NOTES.map((note) => note.version).filter(
				(version) => !viewedVersions.has(version)
			)
		),
	};
}

export function UpdateNotesProvider({
	children,
}: {
	children: React.ReactNode;
}) {
	const [sheet, setSheet] = useState<SheetState>(CLOSED_SHEET);
	const [hasAutoOpened, setHasAutoOpened] = useState(false);
	const { viewedVersions, isViewedListLoaded, markViewed } =
		useUpdateNotesViewed();

	const openSheet = (expandedVersions: ReadonlySet<string>) =>
		setSheet(openedSheet(expandedVersions, viewedVersions));

	useEffect(() => {
		if (hasAutoOpened || !isViewedListLoaded) {
			return;
		}

		if (
			LATEST_VERSION &&
			shouldAutoOpenUpdateNotes({
				latestVersion: LATEST_VERSION,
				viewedVersions: [...viewedVersions],
			})
		) {
			setSheet(openedSheet(new Set([LATEST_VERSION]), viewedVersions));
			markViewed(LATEST_VERSION);
		}
		setHasAutoOpened(true);
	}, [hasAutoOpened, isViewedListLoaded, markViewed, viewedVersions]);

	const toggleRelease = (version: string) => {
		const expandedVersions = new Set(sheet.expandedVersions);
		if (expandedVersions.has(version)) {
			expandedVersions.delete(version);
		} else {
			expandedVersions.add(version);
			markViewed(version);
		}
		setSheet({ ...sheet, expandedVersions });
	};

	return (
		<UpdateNotesSheetContext.Provider
			value={{
				expandedVersions: sheet.expandedVersions,
				isOpen: sheet.isOpen,
				isViewedListLoaded,
				newVersions: sheet.newVersions,
				open: () => openSheet(new Set()),
				setIsOpen: (open) =>
					open ? openSheet(new Set()) : setSheet({ ...sheet, isOpen: false }),
				toggleRelease,
				viewedVersions,
			}}
		>
			{children}
		</UpdateNotesSheetContext.Provider>
	);
}

export function useUpdateNotesSheet() {
	const ctx = useContext(UpdateNotesSheetContext);
	if (!ctx) {
		throw new Error(
			"useUpdateNotesSheet must be used within UpdateNotesProvider"
		);
	}
	return ctx;
}
