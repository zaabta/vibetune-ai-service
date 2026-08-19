import { StatusCodes } from "http-status-codes";
import request from "supertest";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { app } from "@/server";
import { feedbackStore } from "../services/feedback.service";
import { musicDiscoveryService } from "../services/music-discovery.service";

// Mock the AI/discovery pipeline so tests don't require Ollama or external APIs
vi.mock("../services/music-discovery.service", async (importOriginal) => {
	const actual = await importOriginal<typeof import("../services/music-discovery.service")>();
	return {
		...actual,
		musicDiscoveryService: {
			discover: vi.fn(async () => ({
				requestId: "550e8400-e29b-41d4-a716-446655440000",
				analysis: {
					mood: "Energetic and vibrant",
					energy: "high",
					genres: ["rock", "electronic"],
					visual_summary: "A bright sunny day at the beach",
					vibe: {
						scene: ["beach", "sunny"],
						aesthetic: ["vibrant"],
						emotions: ["happy"],
						warmth: 0.8,
						romance: 0.4,
						nostalgia: 0.3,
						happiness: 0.9,
						sadness: 0.0,
						intensity: 0.7,
						calmness: 0.2,
						cinematic: 0.5,
						confidence: 0.85,
						socialContext: "friends",
					},
				},
				tracks: [
					{
						canonicalId: "isrc:USUM71712345",
						isrc: "USUM71712345",
						title: "Summer Vibes",
						artist: "Beach Boy",
						album: "Summer Hits",
						coverImage: "https://example.com/cover.jpg",
						previewUrl: "https://example.com/preview.mp3",
						score: 91,
						source: "apple_music",
						providers: [{ provider: "apple_music", url: "https://music.apple.com/song/1" }],
					},
				],
			})),
		},
	};
});

describe("Analyze API", () => {
	beforeAll(() => {
		feedbackStore.storeInteraction({
			requestId: "550e8400-e29b-41d4-a716-446655440000",
			userId: null,
			createdAt: new Date().toISOString(),
			vibeProfile: {
				visualSummary: "test",
				scene: [],
				objects: [],
				aesthetic: [],
				emotions: [],
				genres: [],
				mood: "test",
				energy: 0.5,
				warmth: 0.5,
				romance: 0.5,
				nostalgia: 0.5,
				happiness: 0.5,
				sadness: 0.5,
				intensity: 0.5,
				calmness: 0.5,
				cinematic: 0.5,
				confidence: 0.5,
				searchQueries: [],
			},
			candidates: [
				{
					canonicalTrackId: "isrc:USUM71712345",
					rank: 1,
					finalScore: 91,
					componentScores: {
						semanticSimilarity: 0.8,
						moodMatch: 0.7,
						genreMatch: 0.6,
						energyMatch: 0.5,
						sceneMatch: 0.4,
						aestheticMatch: 0.3,
						popularitySignal: 0.5,
						freshnessScore: 0.5,
						multiSourceConfidence: 0.5,
						userAffinityScore: 0,
					},
					providers: ["apple_music"],
					wasShown: true,
				},
			],
			selectedTrackId: null,
		});
	});

	it("returns 400 when no image is provided", async () => {
		const response = await request(app).post("/analyze").send({});
		expect(response.status).toBe(StatusCodes.BAD_REQUEST);
		expect(response.body.success).toBe(false);
	});

	it("returns discovery results for a valid base64 image", async () => {
		const tinyJpegBase64 =
			"iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

		const response = await request(app).post("/analyze").field("image", tinyJpegBase64).expect(StatusCodes.OK);

		expect(response.body.success).toBe(true);
		expect(response.body.responseObject.requestId).toBeDefined();
		expect(response.body.responseObject.analysis).toBeDefined();
		expect(response.body.responseObject.analysis.visual_summary).toBeDefined();
		expect(response.body.responseObject.analysis.mood).toBeDefined();
		expect(response.body.responseObject.tracks).toBeInstanceOf(Array);
		expect(response.body.responseObject.tracks[0]).toMatchObject({
			title: "Summer Vibes",
			artist: "Beach Boy",
			score: 91,
			source: "apple_music",
		});
		// New V2 fields present
		expect(response.body.responseObject.tracks[0].canonicalId).toBe("isrc:USUM71712345");
		expect(response.body.responseObject.analysis.vibe.confidence).toBe(0.85);
	});
});

describe("Feedback API", () => {
	it("records valid feedback for a known requestId and track", async () => {
		const response = await request(app).post("/feedback").send({
			requestId: "550e8400-e29b-41d4-a716-446655440000",
			trackId: "isrc:USUM71712345",
			action: "selected",
		});

		expect(response.status).toBe(StatusCodes.OK);
		expect(response.body.success).toBe(true);
		expect(response.body.responseObject.acknowledged).toBe(true);
	});

	it("rejects unknown requestId", async () => {
		const response = await request(app).post("/feedback").send({
			requestId: "00000000-0000-0000-0000-000000000000",
			trackId: "isrc:USUM71712345",
			action: "selected",
		});

		expect(response.status).toBe(StatusCodes.BAD_REQUEST);
		expect(response.body.success).toBe(false);
	});

	it("rejects invalid action", async () => {
		const response = await request(app).post("/feedback").send({
			requestId: "550e8400-e29b-41d4-a716-446655440000",
			trackId: "isrc:USUM71712345",
			action: "invalid_action",
		});

		expect(response.status).toBe(StatusCodes.BAD_REQUEST);
	});

	it("rejects track not in the recommendation", async () => {
		const response = await request(app).post("/feedback").send({
			requestId: "550e8400-e29b-41d4-a716-446655440000",
			trackId: "isrc:NOTINTHERE",
			action: "liked",
		});

		expect(response.status).toBe(StatusCodes.BAD_REQUEST);
	});

	it("supports future-ready actions", async () => {
		for (const action of ["previewed", "skipped", "dismissed", "opened_provider", "liked", "disliked"]) {
			const response = await request(app).post("/feedback").send({
				requestId: "550e8400-e29b-41d4-a716-446655440000",
				trackId: "isrc:USUM71712345",
				action,
			});

			expect(response.status).toBe(StatusCodes.OK);
		}
	});
});
