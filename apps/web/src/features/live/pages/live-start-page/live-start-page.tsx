import { IconPlayerPlay } from "@tabler/icons-react";
import { PageHeader } from "@/shared/components/page-header";
import { LoadErrorState } from "@/shared/components/query-state";
import { Button } from "@/shared/components/ui/button";
import { Spinner } from "@/shared/components/ui/spinner";
import { LiveStartForm } from "./live-start-form/live-start-form";
import { useLiveStartPage } from "./use-live-start-page";

const FORM_ID = "live-start-form";

export function LiveStartPage() {
	const {
		assets,
		defaultAssetId,
		isError,
		isLoading,
		isRetrying,
		isStarting,
		onRetry,
		onSubmit,
		roomOptions,
	} = useLiveStartPage();

	let body = (
		<div className="text-muted-foreground flex justify-center py-6">
			<Spinner />
		</div>
	);
	if (isError) {
		body = (
			<LoadErrorState entity="form" isRetrying={isRetrying} onRetry={onRetry} />
		);
	} else if (!isLoading) {
		body = (
			<main className="min-h-0 flex-1 overflow-y-auto px-3.5 pt-3.5 pb-6">
				<LiveStartForm
					assets={assets}
					defaultAssetId={defaultAssetId}
					formId={FORM_ID}
					onSubmit={onSubmit}
					roomOptions={roomOptions}
				/>
			</main>
		);
	}

	return (
		<div className="flex h-full flex-col">
			<PageHeader back={{ fallbackTo: "/" }} heading="Start live session" />
			{body}
			{isLoading || isError ? null : (
				<div className="border-border bg-background flex-none border-t px-3.5 pt-2.5 pb-3">
					<Button
						aria-busy={isStarting}
						className="w-full"
						disabled={isStarting}
						form={FORM_ID}
						size="xl"
						type="submit"
					>
						<IconPlayerPlay aria-hidden />
						Start
					</Button>
				</div>
			)}
		</div>
	);
}
