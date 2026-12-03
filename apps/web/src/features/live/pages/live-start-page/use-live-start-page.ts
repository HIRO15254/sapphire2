import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";
import {
	useWalletAssets,
	useWalletSetting,
} from "@/features/assets/hooks/use-wallet-data";
import { useStartLive } from "@/features/live/hooks/use-live-mutations";
import { useActiveLive } from "@/features/live/hooks/use-live-queries";
import { type LiveCreateInput, NONE } from "@/features/live/utils/start-input";
import { trpc } from "@/utils/trpc";

export function useLiveStartPage() {
	const navigate = useNavigate();
	const assetsQuery = useWalletAssets();
	const settingQuery = useWalletSetting();
	const roomsQuery = useQuery(trpc.room.list.queryOptions());
	const { data: active, isFetching: isCheckingActive } = useActiveLive();
	const start = useStartLive();

	useEffect(() => {
		if (active && !isCheckingActive) {
			navigate({
				params: { entryId: active.id },
				replace: true,
				to: "/live/$entryId",
			});
		}
	}, [active, isCheckingActive, navigate]);

	const assets = (assetsQuery.data ?? [])
		.filter((asset) => asset.archivedAt === null)
		.map(({ decimals, id, name }) => ({ decimals, id, name }));
	const baseAssetId = settingQuery.data?.baseAssetId;
	const queries = [assetsQuery, settingQuery, roomsQuery];

	return {
		assets,
		defaultAssetId:
			assets.find((asset) => asset.id === baseAssetId)?.id ??
			assets[0]?.id ??
			"",
		isError: queries.some((query) => query.isError),
		isLoading: queries.some((query) => query.isPending),
		isRetrying: queries.some((query) => query.isFetching),
		isStarting: start.isPending,
		onRetry: () => {
			for (const query of queries) {
				query.refetch();
			}
		},
		onSubmit: async (input: LiveCreateInput) => {
			const entry = await start.mutateAsync(input).catch(() => null);
			if (entry) {
				await navigate({
					params: { entryId: entry.id },
					replace: true,
					to: "/live/$entryId",
				});
			}
		},
		roomOptions: [
			{ label: "No room", value: NONE },
			...(roomsQuery.data ?? []).map((room) => ({
				label: room.name,
				value: room.id,
			})),
		],
	};
}
