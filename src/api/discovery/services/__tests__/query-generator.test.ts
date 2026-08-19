import { describe, expect, it } from "vitest";
import type { VibeProfile } from "../../models/vibe";
import { QueryGeneratorService } from "../query-generator.service";

function makeVibe(overrides: Partial<VibeProfile> = {}): VibeProfile {
	return {
		visualSummary: "A romantic sunset on the beach",
		scene: ["beach", "sunset"],
		objects: [],
		aesthetic: ["golden", "romantic"],
		emotions: ["romantic", "peaceful"],
		socialContext: "couple",
		timeContext: "dusk",
		weather: "clear",
		genres: ["pop", "indie"],
		mood: "Romantic and nostalgic",
		energy: 0.4,
		warmth: 0.8,
		romance: 0.9,
		nostalgia: 0.7,
		happiness: 0.6,
		sadness: 0.2,
		intensity: 0.3,
		calmness: 0.7,
		cinematic: 0.6,
		confidence: 0.9,
		searchQueries: [{ query: "romantic sunset", weight: 0.9, intent: "hybrid" }],
		visual_summary: "A romantic sunset on the beach",
		energyLegacy: "low",
		...overrides,
	};
}

describe("QueryGeneratorService", () => {
	it("produces 5-10 complementary queries", () => {
		const service = new QueryGeneratorService();
		const queries = service.generate(makeVibe());

		expect(queries.length).toBeGreaterThanOrEqual(5);
		expect(queries.length).toBeLessThanOrEqual(10);
	});

	it("covers multiple intents", () => {
		const service = new QueryGeneratorService();
		const queries = service.generate(makeVibe());

		const intents = new Set(queries.map((q) => q.intent));
		// At least scene + emotion + genre should be present
		expect(intents.has("scene")).toBe(true);
		expect(intents.has("emotion")).toBe(true);
		expect(intents.has("genre")).toBe(true);
	});

	it("assigns weights between 0 and 1", () => {
		const service = new QueryGeneratorService();
		const queries = service.generate(makeVibe());

		for (const q of queries) {
			expect(q.weight).toBeGreaterThanOrEqual(0);
			expect(q.weight).toBeLessThanOrEqual(1);
		}
	});

	it("does not produce near-duplicate queries", () => {
		const service = new QueryGeneratorService();
		const queries = service.generate(makeVibe());

		const normalized = queries.map((q) =>
			q.query
				.toLowerCase()
				.replace(/[^a-z0-9\s]/g, "")
				.replace(/\s+/g, " ")
				.trim(),
		);
		expect(new Set(normalized).size).toBe(normalized.length);
	});

	it("respects the maxQueries cap", () => {
		const service = new QueryGeneratorService();
		const queries = service.generate(makeVibe(), 6);
		expect(queries.length).toBeLessThanOrEqual(6);
	});

	it("fills to at least 5 queries when the AI proposes few", () => {
		const service = new QueryGeneratorService();
		const sparseVibe = makeVibe({
			scene: [],
			aesthetic: [],
			emotions: [],
			activity: null,
			timeContext: null,
			weather: null,
			genres: [],
			mood: "Chill",
			searchQueries: [],
		});

		const queries = service.generate(sparseVibe);
		expect(queries.length).toBeGreaterThanOrEqual(5);
	});
});
