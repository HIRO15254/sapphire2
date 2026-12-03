import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import {
	useWalletAssets,
	useWalletCategories,
	useWalletSetting,
} from "@/features/assets/hooks/use-wallet-data";
import { activeCurrencies } from "@/features/assets/utils/asset-options";

export function useAssetsPage() {
	const navigate = useNavigate();
	const assetsQuery = useWalletAssets();
	const categoriesQuery = useWalletCategories();
	const settingQuery = useWalletSetting();
	const [isAssetFormOpen, setIsAssetFormOpen] = useState(false);

	const assets = assetsQuery.data ?? [];
	const active = assets.filter((asset) => asset.archivedAt === null);
	const baseAssetId = settingQuery.data?.baseAssetId ?? null;
	const base = assets.find((asset) => asset.id === baseAssetId);

	return {
		archivedCount: assets.length - active.length,
		baseAssetId,
		baseName: base?.name ?? "Not set",
		categoryCount: (categoriesQuery.data ?? []).filter(
			(category) => category.archivedAt === null
		).length,
		currencies: active.filter((asset) => asset.kind === "currency"),
		formCurrencies: activeCurrencies(assets, baseAssetId),
		hasAssets: active.length > 0,
		isAssetFormOpen,
		isError: assetsQuery.isError,
		isLoading: assetsQuery.isPending,
		isRetrying: assetsQuery.isFetching,
		items: active.filter((asset) => asset.kind === "item"),
		onAssetFormOpenChange: setIsAssetFormOpen,
		onNewAsset: () => setIsAssetFormOpen(true),
		onOpenArchived: () => navigate({ to: "/assets/archived" }),
		onOpenSettings: () => navigate({ to: "/settings" }),
		onRetry: () => {
			assetsQuery.refetch();
		},
	};
}
