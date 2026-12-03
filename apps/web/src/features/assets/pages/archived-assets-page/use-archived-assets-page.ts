import { useWalletAssets } from "@/features/assets/hooks/use-wallet-data";

export function useArchivedAssetsPage() {
	const assetsQuery = useWalletAssets();
	return {
		archived: (assetsQuery.data ?? []).filter(
			(asset) => asset.archivedAt !== null
		),
		isError: assetsQuery.isError,
		isLoading: assetsQuery.isPending,
		isRetrying: assetsQuery.isFetching,
		onRetry: () => {
			assetsQuery.refetch();
		},
	};
}
