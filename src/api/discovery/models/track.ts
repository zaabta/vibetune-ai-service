import { z } from "zod";

/**
 * Standardised provider names understood by VibeTune.
 */
export const MusicProviderNameSchema = z.enum([
	"apple_music",
	"spotify",
	"soundcloud",
	"musicbrainz",
	"lastfm",
	"youtube",
]);

export type MusicProviderName = z.infer<typeof MusicProviderNameSchema>;

/**
 * A reference to a track on a specific provider.
 */
export const ProviderReferenceSchema = z.object({
	provider: MusicProviderNameSchema,
	providerTrackId: z.string(),
	url: z.string().url().nullable().optional(),
});

export type ProviderReference = z.infer<typeof ProviderReferenceSchema>;

/**
 * Provenance information — which search query(s) brought this candidate in.
 */
export const SearchMatchSchema = z.object({
	query: z.string(),
	queryWeight: z.number().min(0).max(1),
	queryIntent: z.string(),
	provider: MusicProviderNameSchema,
	providerRank: z.number().int().min(0),
});

export type SearchMatch = z.infer<typeof SearchMatchSchema>;

/**
 * Ranking signals — all in 0.0–1.0 range.
 */
export const RankingSignalsSchema = z.object({
	semanticSimilarity: z.number().min(0).max(1),
	moodMatch: z.number().min(0).max(1),
	genreMatch: z.number().min(0).max(1),
	energyMatch: z.number().min(0).max(1),
	sceneMatch: z.number().min(0).max(1),
	aestheticMatch: z.number().min(0).max(1),
	popularitySignal: z.number().min(0).max(1),
	freshnessScore: z.number().min(0).max(1),
	multiSourceConfidence: z.number().min(0).max(1),
	userAffinityScore: z.number().min(0).max(1),
});

export type RankingSignals = z.infer<typeof RankingSignalsSchema>;

/**
 * Provider-independent normalized track.
 *
 * This is the canonical representation used throughout VibeTune.
 * Every music provider normalises its results into this shape.
 */
export const NormalizedTrackSchema = z.object({
	canonicalId: z.string(),

	isrc: z.string().nullable().optional(),

	title: z.string(),
	normalizedTitle: z.string(),

	artist: z.string(),
	normalizedArtist: z.string(),

	album: z.string().nullable().optional(),

	artworkUrl: z.string().url().nullable().optional(),
	previewUrl: z.string().nullable().optional(),
	externalUrl: z.string().nullable().optional(),

	genres: z.array(z.string()),

	releaseDate: z.string().nullable().optional(),

	durationMs: z.number().int().nullable().optional(),
	explicit: z.boolean().nullable().optional(),

	providers: z.array(ProviderReferenceSchema),

	providerCount: z.number().int().min(0),

	/** Flat map of provider → ID for quick lookup */
	metadata: z.object({
		appleMusicId: z.string().optional(),
		spotifyId: z.string().optional(),
		soundCloudId: z.string().optional(),
		musicBrainzId: z.string().optional(),
		lastFmUrl: z.string().optional(),
	}),

	/** Provenance: which queries brought this candidate in */
	searchMatches: z.array(SearchMatchSchema),

	/** Ranking signals computed by VibeTune */
	signals: RankingSignalsSchema,

	/** Final composite score 0–100 (user-facing scale) */
	score: z.number().min(0).max(100),
});

export type NormalizedTrack = z.infer<typeof NormalizedTrackSchema>;

/**
 * Helper to create a stable canonicalId from identity data.
 */
export function buildCanonicalId(isrc?: string | null, artist?: string, title?: string): string {
	if (isrc && isrc.trim().length > 0) {
		return `isrc:${isrc.trim().toUpperCase()}`;
	}
	const norm = (s: string) =>
		s
			.toLowerCase()
			.replace(/[^a-z0-9]+/g, "-")
			.replace(/^-|-$/g, "");
	return `track:${norm(artist || "unknown")}:${norm(title || "unknown")}`;
}

/**
 * Normalise a string for comparison deduplication.
 */
export function normalizeName(name: string): string {
	return name
		.toLowerCase()
		.normalize("NFKD")
		.replace(/[\u0300-\u036f]/g, "") // strip combining marks
		.replace(/&/g, " and ") // "Seals & Crofts" ≡ "Seals and Crofts"
		.replace(/[^a-z0-9\s]/g, " ") // punctuation → space
		.replace(/\s+/g, " ")
		.trim();
}

/**
 * Markers that indicate a materially DIFFERENT recording (not the same track).
 * If one candidate has a marker and the other doesn't, they are NOT the same recording.
 */
const DIFFERENT_RECORDING_MARKERS: RegExp[] = [
	/\bremix\b/,
	/\blive\b/,
	/\bacoustic\b/,
	/\bsped up\b/,
	/\bslowed\b/,
	/\bunplugged\b/,
	/\bdemo\b/,
	/\binstrumental\b/,
	/\breprise\b/,
	/\brework\b/,
];

/**
 * Qualifiers that indicate the SAME recording (safe to strip before comparing).
 */
const SAME_RECORDING_QUALIFIERS = [
	/\b(feat|featuring|ft)\b[.\s]*[a-z0-9\s]+/gi,
	/\b\d{0,4}\s*(remaster|remastered)\b/gi, // "2023 Remaster" ≡ original
	/\b(radio edit|single version|extended version|original mix)\b/gi,
	/\s*-\s*(original|mix|edit|version)\b/gi,
];

/**
 * Check whether two title+artist pairs likely represent the same recording.
 *
 * Strategy:
 *   1. If either side carries a "different recording" marker (remix, live,
 *      acoustic, sped up, slowed...) that the other lacks → NOT the same.
 *   2. Strip same-recording qualifiers (feat., remaster, radio edit).
 *   3. Compare normalized title + artist.
 *
 * ISRC should always be preferred over this heuristic when available.
 */
export function isSameRecording(title1: string, artist1: string, title2: string, artist2: string): boolean {
	const t1 = normalizeName(title1);
	const t2 = normalizeName(title2);
	const a1 = normalizeName(artist1);
	const a2 = normalizeName(artist2);

	// Different-recording markers must match on both sides
	for (const marker of DIFFERENT_RECORDING_MARKERS) {
		if (marker.test(t1) !== marker.test(t2)) return false;
	}

	// Strip same-recording qualifiers
	const stripQualifiers = (s: string) => {
		let out = s;
		for (const qualifier of SAME_RECORDING_QUALIFIERS) {
			out = out.replace(qualifier, "");
		}
		// Remove parentheticals that remain after marker check
		out = out.replace(/\s*[([][^()]*?[)\]]/g, "");
		return out.trim();
	};

	const mainT1 = stripQualifiers(t1);
	const mainT2 = stripQualifiers(t2);
	const mainA1 = stripQualifiers(a1);
	const mainA2 = stripQualifiers(a2);

	return mainT1 === mainT2 && mainA1 === mainA2;
}

export const DEFAULT_RANKING_SIGNALS: RankingSignals = {
	semanticSimilarity: 0,
	moodMatch: 0,
	genreMatch: 0,
	energyMatch: 0,
	sceneMatch: 0,
	aestheticMatch: 0,
	popularitySignal: 0.5, // neutral default
	freshnessScore: 0.5,
	multiSourceConfidence: 0,
	userAffinityScore: 0,
};
