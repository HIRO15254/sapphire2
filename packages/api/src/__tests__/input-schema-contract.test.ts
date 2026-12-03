import { afterEach, describe, expect, it, vi } from "vitest";
import z from "zod";
import { instantSchema, pastInstantSchema } from "../lib/instant";
import { appRouter } from "../routers/index";

interface Visit {
	key: string | undefined;
	path: string;
	schema: z.ZodType;
}

function unwrap(schema: z.ZodType): z.ZodType {
	if (
		schema instanceof z.ZodOptional ||
		schema instanceof z.ZodNullable ||
		schema instanceof z.ZodDefault ||
		schema instanceof z.ZodReadonly
	) {
		return unwrap(schema.unwrap() as z.ZodType);
	}
	return schema;
}

function children(schema: z.ZodType, path: string): Visit[] {
	if (schema instanceof z.ZodObject) {
		return Object.entries(schema.shape).map(([key, value]) => ({
			key,
			path: `${path}.${key}`,
			schema: value as z.ZodType,
		}));
	}
	if (schema instanceof z.ZodArray) {
		return [
			{
				key: undefined,
				path: `${path}[]`,
				schema: schema.element as z.ZodType,
			},
		];
	}
	if (schema instanceof z.ZodUnion) {
		return schema.options.map((option, index) => ({
			key: undefined,
			path: `${path}|${index}`,
			schema: option as z.ZodType,
		}));
	}
	if (schema instanceof z.ZodRecord) {
		return [
			{
				key: undefined,
				path: `${path}{}`,
				schema: schema.valueType as z.ZodType,
			},
		];
	}
	if (schema instanceof z.ZodPipe) {
		return [{ key: undefined, path, schema: schema.in as z.ZodType }];
	}
	return [];
}

function visitInputs(): Visit[] {
	const visits: Visit[] = [];
	const procedures = appRouter._def.procedures as unknown as Record<
		string,
		{ _def: { inputs: unknown[] } }
	>;
	for (const [name, procedure] of Object.entries(procedures)) {
		const pending: Visit[] = procedure._def.inputs
			.filter((input): input is z.ZodType => input instanceof z.ZodType)
			.map((schema) => ({ key: undefined, path: name, schema }));
		for (let visit = pending.pop(); visit; visit = pending.pop()) {
			const schema = unwrap(visit.schema);
			visits.push({ ...visit, schema });
			pending.push(...children(schema, visit.path));
		}
	}
	return visits;
}

describe("procedure input schemas", () => {
	const visits = visitInputs();

	it("reject unknown keys in every object, nested ones included", () => {
		const loose = visits
			.filter(
				({ schema }) =>
					schema instanceof z.ZodObject &&
					!(schema._zod.def.catchall instanceof z.ZodNever)
			)
			.map(({ path }) => path);
		expect(loose).toEqual([]);
	});

	it("validate every numeric *At field with the shared instant schemas", () => {
		const unshared = visits
			.filter(
				({ key, schema }) =>
					key?.endsWith("At") &&
					schema instanceof z.ZodNumber &&
					schema !== instantSchema &&
					schema !== pastInstantSchema
			)
			.map(({ path }) => path);
		expect(unshared).toEqual([]);
	});
});

describe("instant inputs", () => {
	afterEach(() => {
		vi.useRealTimers();
	});

	it("take Unix seconds up to 9999-12-31 and reject millisecond timestamps", () => {
		expect(instantSchema.safeParse(253_402_300_799).success).toBe(true);
		expect(instantSchema.safeParse(1_762_819_200_000).success).toBe(false);
	});

	it("reject a written time more than 60 seconds after server now", () => {
		vi.useFakeTimers();
		vi.setSystemTime(new Date("2026-12-03T00:00:00.000Z"));
		const now = Date.parse("2026-12-03T00:00:00.000Z") / 1000;
		expect(pastInstantSchema.safeParse(now + 60).success).toBe(true);
		expect(pastInstantSchema.safeParse(now + 61).success).toBe(false);
	});
});
