import { IconPlus, IconX } from "@tabler/icons-react";
import type { LiveCreateInput } from "@/features/live/utils/start-input";
import { cn } from "@/lib/utils";
import { Button } from "@/shared/components/ui/button";
import { Field, FieldError, FieldLabel } from "@/shared/components/ui/field";
import { IconButton } from "@/shared/components/ui/icon-button";
import { Input } from "@/shared/components/ui/input";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/shared/components/ui/select";
import { Switch } from "@/shared/components/ui/switch";
import { Textarea } from "@/shared/components/ui/textarea";
import {
	ToggleGroup,
	ToggleGroupItem,
} from "@/shared/components/ui/toggle-group";
import { firstError } from "@/shared/lib/form-errors";
import {
	type StartAsset,
	selectStartValues,
	useLiveStartForm,
} from "./use-live-start-form";

type StartForm = ReturnType<typeof useLiveStartForm>;

interface Option {
	label: string;
	value: string;
}

const PAYMENT_LABELS = { buyIns: "Buy-in", fees: "Fee" } as const;

function TextField({
	id,
	label,
	name,
	required,
	start,
}: {
	id: string;
	label: string;
	name: "initialStack" | "startLevel" | "time";
	required?: boolean;
	start: StartForm;
}) {
	const { form, onTextChange } = start;
	return (
		<form.Field name={name}>
			{(field) => (
				<Field
					error={firstError(field.state.meta.errors)}
					htmlFor={id}
					label={label}
					required={required}
				>
					<Input
						id={id}
						inputMode="numeric"
						onBlur={field.handleBlur}
						onChange={onTextChange(field.handleChange)}
						size="xl"
						type="text"
						value={field.state.value}
					/>
				</Field>
			)}
		</form.Field>
	);
}

function SelectField({
	id,
	label,
	onValueChange,
	options,
	value,
}: {
	id: string;
	label: string;
	onValueChange: (value: string) => void;
	options: Option[];
	value: string;
}) {
	return (
		<Field htmlFor={id} label={label}>
			<Select onValueChange={onValueChange} value={value}>
				<SelectTrigger id={id}>
					<SelectValue />
				</SelectTrigger>
				<SelectContent>
					{options.map((option) => (
						<SelectItem key={option.value} value={option.value}>
							{option.label}
						</SelectItem>
					))}
				</SelectContent>
			</Select>
		</Field>
	);
}

function PaymentRows({
	assets,
	field: name,
	required,
	start,
}: {
	assets: readonly StartAsset[];
	field: keyof typeof PAYMENT_LABELS;
	required: boolean;
	start: StartForm;
}) {
	const { form, onAddPayment, onRemovePayment, onTextChange } = start;
	const label = PAYMENT_LABELS[name];
	return (
		<form.Field mode="array" name={name}>
			{(rowsField) => {
				const rows = rowsField.state.value;
				const columns = cn(
					"grid gap-2",
					rows.length > 1
						? "grid-cols-[minmax(0,1fr)_132px_44px_40px]"
						: "grid-cols-[minmax(0,1fr)_132px_44px]"
				);
				return (
					<div className="flex flex-col gap-1.5">
						<div className={cn(columns, "items-end")}>
							<FieldLabel required={required}>{label}</FieldLabel>
							<span />
							<span className="text-muted-foreground text-center text-[length:var(--m-text-footnote)]">
								Virtual
							</span>
						</div>
						{rows.map((row, index) => (
							<div className={cn(columns, "items-start")} key={row.key}>
								<form.Field name={`${name}[${index}].amount`}>
									{(field) => {
										const error = firstError(field.state.meta.errors);
										return (
											<div className="flex min-w-0 flex-col gap-1.5">
												<Input
													aria-invalid={error ? true : undefined}
													aria-label={`${label} amount ${index + 1}`}
													inputMode="decimal"
													onBlur={field.handleBlur}
													onChange={onTextChange(field.handleChange)}
													size="xl"
													type="text"
													value={field.state.value}
												/>
												{error ? <FieldError>{error}</FieldError> : null}
											</div>
										);
									}}
								</form.Field>
								<form.Field name={`${name}[${index}].assetId`}>
									{(field) => (
										<Select
											onValueChange={field.handleChange}
											value={field.state.value}
										>
											<SelectTrigger aria-label={`${label} asset ${index + 1}`}>
												<SelectValue />
											</SelectTrigger>
											<SelectContent>
												{assets.map((asset) => (
													<SelectItem key={asset.id} value={asset.id}>
														{asset.name}
													</SelectItem>
												))}
											</SelectContent>
										</Select>
									)}
								</form.Field>
								<form.Field name={`${name}[${index}].virtual`}>
									{(field) => (
										<div className="flex h-[var(--m-control)] items-center justify-center">
											<Switch
												aria-label={`${label} ${index + 1} is virtual`}
												checked={field.state.value}
												onCheckedChange={field.handleChange}
												size="xl"
											/>
										</div>
									)}
								</form.Field>
								{rows.length > 1 ? (
									<IconButton
										label={`Remove ${label} ${index + 1}`}
										onClick={onRemovePayment(name, index)}
										size="xl"
										type="button"
									>
										<IconX aria-hidden />
									</IconButton>
								) : null}
							</div>
						))}
						<Button
							className="w-full"
							onClick={onAddPayment(name)}
							size="xl"
							type="button"
							variant="outline"
						>
							<IconPlus aria-hidden />
							Add amount
						</Button>
					</div>
				);
			}}
		</form.Field>
	);
}

interface LiveStartFormProps {
	assets: readonly StartAsset[];
	defaultAssetId: string;
	formId: string;
	onSubmit: (input: LiveCreateInput) => Promise<void>;
	roomOptions: Option[];
}

export function LiveStartForm({
	assets,
	defaultAssetId,
	formId,
	onSubmit,
	roomOptions,
}: LiveStartFormProps) {
	const start = useLiveStartForm({ assets, defaultAssetId, onSubmit });
	const {
		form,
		onFormSubmit,
		onKindChange,
		onRingGameChange,
		onRoomChange,
		onTextChange,
		onTournamentChange,
		ringGameOptions,
		tournamentOptions,
	} = start;
	return (
		<form
			className="flex flex-col gap-3.5"
			id={formId}
			noValidate
			onSubmit={onFormSubmit}
		>
			<form.Subscribe selector={selectStartValues}>
				{(values) => (
					<>
						<ToggleGroup
							aria-label="Kind"
							onValueChange={onKindChange}
							type="single"
							value={values.kind}
						>
							<ToggleGroupItem className="flex-1" value="cash">
								Cash game
							</ToggleGroupItem>
							<ToggleGroupItem className="flex-1" value="tournament">
								Tournament
							</ToggleGroupItem>
						</ToggleGroup>
						<SelectField
							id="live-room"
							label="Room"
							onValueChange={onRoomChange}
							options={roomOptions}
							value={values.roomId}
						/>
						{values.kind === "cash" ? (
							<>
								<SelectField
									id="live-ring-game"
									label="Cash game"
									onValueChange={onRingGameChange}
									options={ringGameOptions}
									value={values.ringGameId}
								/>
								<PaymentRows
									assets={assets}
									field="buyIns"
									required
									start={start}
								/>
							</>
						) : (
							<>
								<SelectField
									id="live-tournament"
									label="Tournament"
									onValueChange={onTournamentChange}
									options={tournamentOptions}
									value={values.tournamentId}
								/>
								<PaymentRows
									assets={assets}
									field="buyIns"
									required={false}
									start={start}
								/>
								<PaymentRows
									assets={assets}
									field="fees"
									required={false}
									start={start}
								/>
								<div className="grid grid-cols-2 gap-2">
									<TextField
										id="live-initial-stack"
										label="Starting stack"
										name="initialStack"
										start={start}
									/>
									<TextField
										id="live-start-level"
										label="Start level"
										name="startLevel"
										start={start}
									/>
								</div>
							</>
						)}
					</>
				)}
			</form.Subscribe>
			<TextField
				id="live-start-time"
				label="Start time"
				name="time"
				required
				start={start}
			/>
			<form.Field name="memo">
				{(field) => (
					<Field
						error={firstError(field.state.meta.errors)}
						htmlFor="live-memo"
						label="Memo"
					>
						<Textarea
							id="live-memo"
							onBlur={field.handleBlur}
							onChange={onTextChange(field.handleChange)}
							rows={2}
							value={field.state.value}
						/>
					</Field>
				)}
			</form.Field>
		</form>
	);
}
