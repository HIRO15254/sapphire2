import { IconArrowsRightLeft } from "@tabler/icons-react";
import {
	EmptyBlock,
	FeedRow,
	ListCard,
} from "@/features/assets/components/wallet-list";
import type { WalletAsset } from "@/features/assets/hooks/use-wallet-data";
import { LoadErrorState } from "@/shared/components/query-state";
import { Spinner } from "@/shared/components/ui/spinner";
import { useRatesTab } from "./use-rates-tab";

interface RatesTabProps {
	asset: WalletAsset;
}

export function RatesTab({ asset }: RatesTabProps) {
	const { isError, isLoading, isRetrying, onRetry, rows } = useRatesTab(asset);

	// biome-ignore lint/suspicious/noUnnecessaryConditions: Query state changes after the initial render.
	if (isLoading) {
		return (
			<div className="text-muted-foreground flex justify-center py-6">
				<Spinner />
			</div>
		);
	}
	if (isError) {
		return (
			<LoadErrorState
				entity="rates"
				isRetrying={isRetrying}
				onRetry={onRetry}
			/>
		);
	}
	if (rows.length === 0) {
		return (
			<EmptyBlock
				icon={<IconArrowsRightLeft aria-hidden />}
				title="No rates yet"
			/>
		);
	}
	return (
		<div className="px-3.5 pt-3.5">
			<ListCard>
				{rows.map((row) => (
					<FeedRow
						icon={<IconArrowsRightLeft aria-hidden />}
						key={row.key}
						meta={row.meta}
						title={row.text}
						titleClassName="font-mono text-[13px]"
					/>
				))}
			</ListCard>
		</div>
	);
}
