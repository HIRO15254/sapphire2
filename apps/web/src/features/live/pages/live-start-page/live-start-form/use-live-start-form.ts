import { useForm, useStore } from "@tanstack/react-form";
import { useQuery } from "@tanstack/react-query";
import type { ChangeEvent, FormEvent } from "react";
import { clockTime } from "@/features/live/utils/live-clock";
import type { LiveKind } from "@/features/live/utils/live-entry";
import {
	buildStartInput,
	type LiveCreateInput,
	NONE,
	type PaymentRow,
	type StartValues,
	startFormSchema,
} from "@/features/live/utils/start-input";
import { trpc } from "@/utils/trpc";

export interface StartAsset {
	decimals: number;
	id: string;
	name: string;
}

type PaymentField = "buyIns" | "fees";

export function selectStartValues(state: { values: StartValues }) {
	return state.values;
}

interface UseLiveStartFormOptions {
	assets: readonly StartAsset[];
	defaultAssetId: string;
	onSubmit: (input: LiveCreateInput) => Promise<void>;
}

function paymentRow(assetId: string): PaymentRow {
	return { amount: "", assetId, key: crypto.randomUUID(), virtual: false };
}

export function useLiveStartForm({
	assets,
	defaultAssetId,
	onSubmit,
}: UseLiveStartFormOptions) {
	const form = useForm({
		defaultValues: {
			buyIns: [paymentRow(defaultAssetId)],
			fees: [paymentRow(defaultAssetId)],
			initialStack: "",
			kind: "cash",
			memo: "",
			ringGameId: NONE,
			roomId: NONE,
			startLevel: "",
			time: clockTime(new Date()),
			tournamentId: NONE,
		} as StartValues,
		onSubmit: ({ value }) =>
			onSubmit(buildStartInput(value, assets, new Date())),
		validators: { onSubmit: startFormSchema(assets) },
	});
	const roomId = useStore(form.store, (state) => state.values.roomId);
	const hasRoom = roomId !== NONE;
	const ringGames = useQuery({
		...trpc.ringGame.listByRoom.queryOptions({ roomId }),
		enabled: hasRoom,
	});
	const tournaments = useQuery({
		...trpc.tournament.listByRoom.queryOptions({ roomId }),
		enabled: hasRoom,
	});
	const ringGameOptions = [
		{ label: "No saved game", value: NONE },
		...(hasRoom ? (ringGames.data ?? []) : []).map((game) => ({
			label: game.name,
			value: game.id,
		})),
	];
	const tournamentOptions = [
		{ label: "No saved tournament", value: NONE },
		...(hasRoom ? (tournaments.data ?? []) : []).map((tournament) => ({
			label: tournament.name,
			value: tournament.id,
		})),
	];

	const applyMasterAsset = (assetId: string | null) => {
		if (!(assetId && assets.some((asset) => asset.id === assetId))) {
			return;
		}
		for (const field of ["buyIns", "fees"] as const) {
			if (form.getFieldValue(field).length > 0) {
				form.setFieldValue(`${field}[0].assetId`, assetId);
			}
		}
	};

	return {
		form,
		onAddPayment: (field: PaymentField) => () => {
			const used = new Set(form.getFieldValue(field).map((row) => row.assetId));
			const next =
				assets.find((asset) => !used.has(asset.id))?.id ?? defaultAssetId;
			form.pushFieldValue(field, paymentRow(next));
		},
		onFormSubmit: (event: FormEvent<HTMLFormElement>) => {
			event.preventDefault();
			event.stopPropagation();
			form.handleSubmit();
		},
		onKindChange: (value: string) => {
			if (value === "cash" || value === "tournament") {
				form.setFieldValue("kind", value satisfies LiveKind);
			}
		},
		onRemovePayment: (field: PaymentField, index: number) => () => {
			form.removeFieldValue(field, index);
		},
		onRingGameChange: (value: string) => {
			form.setFieldValue("ringGameId", value);
			applyMasterAsset(
				ringGames.data?.find((game) => game.id === value)?.defaultAssetId ??
					null
			);
		},
		onRoomChange: (value: string) => {
			form.setFieldValue("roomId", value);
			form.setFieldValue("ringGameId", NONE);
			form.setFieldValue("tournamentId", NONE);
		},
		onTextChange:
			(handleChange: (value: string) => void) =>
			(event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
				handleChange(event.target.value);
			},
		onTournamentChange: (value: string) => {
			form.setFieldValue("tournamentId", value);
			const tournament = tournaments.data?.find((item) => item.id === value);
			applyMasterAsset(tournament?.defaultAssetId ?? null);
			const startingStack = tournament?.ruleVersion.startingStack;
			if (startingStack !== null && startingStack !== undefined) {
				form.setFieldValue("initialStack", String(startingStack));
			}
		},
		ringGameOptions,
		tournamentOptions,
	};
}
