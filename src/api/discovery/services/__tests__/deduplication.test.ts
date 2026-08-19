import { describe, expect, it } from "vitest";
import { buildCanonicalId, isSameRecording, normalizeName } from "../../models/track";

describe("normalizeName", () => {
	it("lowercases", () => {
		expect(normalizeName("Summer Vibes")).toBe("summer vibes");
	});

	it("removes unicode diacritics", () => {
		expect(normalizeName("Café")).toBe("cafe");
	});

	it("collapses whitespace", () => {
		expect(normalizeName("  The   Beach   Boys  ")).toBe("the beach boys");
	});

	it("removes punctuation", () => {
		expect(normalizeName("Hey, Jude!")).toBe("hey jude");
	});
});

describe("buildCanonicalId", () => {
	it("prefers ISRC when available", () => {
		expect(buildCanonicalId("usum71712345", "Artist", "Title")).toBe("isrc:USUM71712345");
	});

	it("uses title+artist fallback", () => {
		const id = buildCanonicalId(null, "The Beach Boys", "Good Vibrations");
		expect(id).toBe("track:the-beach-boys:good-vibrations");
	});
});

describe("isSameRecording", () => {
	it("matches exact same title and artist", () => {
		expect(isSameRecording("Summer Breeze", "Seals and Crofts", "Summer Breeze", "Seals and Crofts")).toBe(true);
	});

	it("matches case differences", () => {
		expect(isSameRecording("SUMMER BREEZE", "Seals & Crofts", "summer breeze", "seals and crofts")).toBe(true);
	});

	it("matches punctuation differences", () => {
		expect(isSameRecording("Summer Breeze, Pt. 1", "Artist", "Summer Breeze Pt 1", "Artist")).toBe(true);
	});

	it("matches feat. formatting", () => {
		expect(isSameRecording("Ocean Eyes (feat. Billie)", "Artist", "Ocean Eyes featuring Billie", "Artist")).toBe(true);
	});

	it("does NOT merge remix with original", () => {
		// Remix is a materially different recording
		expect(isSameRecording("Song Name", "Artist", "Song Name - Remix", "Artist")).toBe(false);
	});

	it("does NOT merge live with studio", () => {
		expect(isSameRecording("Song Name", "Artist", "Song Name (Live)", "Artist")).toBe(false);
	});

	it("does NOT merge different artists", () => {
		expect(isSameRecording("Song Name", "Artist A", "Song Name", "Artist B")).toBe(false);
	});

	it("matches remaster differences", () => {
		expect(isSameRecording("Song (2023 Remaster)", "Artist", "Song", "Artist")).toBe(true);
	});

	it("matches radio edit", () => {
		expect(isSameRecording("Song", "Artist", "Song (Radio Edit)", "Artist")).toBe(true);
	});
});
