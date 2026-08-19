import { randomUUID } from "node:crypto";
import { logger } from "@/common/utils/logger";
import type { NormalizedTrack } from "../models/track";
import { buildCanonicalId, isSameRecording, normalizeName } from "../models/track";
import type { VibeProfile } from "../models/vibe";
import { appleMusicProvider } from "../providers/apple-music.provider";
import { lastFmProvider } from "../providers/lastfm.provider";
import type { MusicProvider, ProviderSearchResult } from "../providers/music-provider.interface";
import { musicBrainzProvider } from "../providers/musicbrainz.provider";
import { soundCloudProvider } from "../providers/soundcloud.provider";
import { spotifyProvider } from "../providers/spotify.provider";

/**
 * Timing and diagnostic information for a provider search.
 */
export interface ProviderDiagnostic {
	provider: string;
	success: boolean;
	durationMs: number;
	error?: string;
	trackCount: number;
}

/**
 * Candidate generation result with full provenance and diagnostics.
 */
export interface CandidateGenerationResult {
	requestId: string;
	rawCandidateCount: number;
	deduplicatedCount: number;
	candidates: NormalizedTrack[];
	providerDiagnostics: ProviderDiagnostic[];
}

/**
 * Orchestrates music provider searches, deduplication, and candidate pool assembly.
 *
 * Responsibilities:
 *   - Query all available providers in parallel
 *   - Partial failure isolation (one provider failure ≠ total failure)
 *   - Deduplication via ISRC → normalized title/artist
 *   - Query provenance aggregation
 *   - Timing/logging for observability
 */
export class CandidateGenerationService {
	/**
	 * Registered providers. Order matters for priority when merging duplicates.
	 */
	private providers: MusicProvider[] = [];

	constructor(providers?: MusicProvider[]) {
		if (providers) {
			this.providers = providers;
			logger.info(`📋 Candidate Generation: Registered ${this.providers.length} injected providers`);
		} else {
			this.registerProviders();
		}
	}

	/** Expose deduplication for testing */
	deduplicate(candidates: NormalizedTrack[]): NormalizedTrack[] {
		return this.deduplicateCandidates(candidates);
	}

	private registerProviders(): void {
		// Priority order: Apple Music first (best metadata), then Spotify, then others
		this.providers = [appleMusicProvider, spotifyProvider, soundCloudProvider, musicBrainzProvider, lastFmProvider];
		logger.info(`📋 Candidate Generation: Registered ${this.providers.length} providers`);
	}

	/**
	 * Generate candidates from all available providers.
	 */
	async generateCandidates(vibe: VibeProfile, maxCandidates = 300): Promise<CandidateGenerationResult> {
		const requestId = randomUUID();
		const startTime = Date.now();

		logger.info(`📋 Candidate Generation: Starting [${requestId}] with ${vibe.searchQueries.length} queries`);

		// Collect all search queries
		const queries = vibe.searchQueries;

		// Query each provider for each search query, in parallel
		const providerResults = await this.executeProviderSearches(queries, requestId);

		// Collect raw candidates
		const rawCandidates: NormalizedTrack[] = [];
		const diagnostics: ProviderDiagnostic[] = [];

		for (const result of providerResults) {
			rawCandidates.push(...result.tracks);

			// Track diagnostics per provider
			let diag = diagnostics.find((d) => d.provider === result.provider);
			if (!diag) {
				diag = {
					provider: result.provider,
					success: result.success,
					durationMs: 0,
					error: result.error,
					trackCount: 0,
				};
				diagnostics.push(diag);
			}
			diag.trackCount += result.tracks.length;
			diag.durationMs = Math.max(diag.durationMs, result.durationMs);
			// If any call succeeded, mark provider as successful
			if (result.success) diag.success = true;
			if (result.error && !diag.error) diag.error = result.error;
		}

		logger.info(`📋 Raw candidates: ${rawCandidates.length} from ${diagnostics.length} providers`);

		// Deduplicate
		const deduplicated = this.deduplicateCandidates(rawCandidates);

		logger.info(
			`📋 After dedup: ${deduplicated.length} candidates (removed ${rawCandidates.length - deduplicated.length})`,
		);

		// Enforce max candidate pool size
		const candidates = deduplicated.slice(0, maxCandidates);

		const totalMs = Date.now() - startTime;
		logger.info(`📋 Candidate Generation complete: ${candidates.length} candidates in ${totalMs}ms [${requestId}]`);

		return {
			requestId,
			rawCandidateCount: rawCandidates.length,
			deduplicatedCount: deduplicated.length,
			candidates,
			providerDiagnostics: diagnostics,
		};
	}

	/**
	 * Execute all provider searches with full parallelism and failure isolation.
	 */
	private async executeProviderSearches(
		queries: VibeProfile["searchQueries"],
		requestId: string,
	): Promise<ProviderSearchResult[]> {
		const allResults: ProviderSearchResult[] = [];

		// Collect all search tasks
		const tasks: Promise<ProviderSearchResult>[] = [];

		for (const provider of this.providers) {
			if (!provider.isAvailable()) {
				logger.info(`📋 Provider ${provider.name} is not available, skipping`);
				continue;
			}

			for (const sq of queries) {
				tasks.push(
					provider
						.searchTracks({
							query: sq.query,
							limit: 10,
							requestId,
						})
						.then((result) => {
							// Attach query provenance to each track
							result.tracks = result.tracks.map((track, idx) => ({
								...track,
								searchMatches: [
									...track.searchMatches,
									{
										query: sq.query,
										queryWeight: sq.weight,
										queryIntent: sq.intent,
										provider: provider.name,
										providerRank: idx,
									},
								],
							}));
							return result;
						}),
				);
			}
		}

		// Run all with failure isolation — no single failure propagates
		const settled = await Promise.allSettled(tasks);

		for (const result of settled) {
			if (result.status === "fulfilled") {
				allResults.push(result.value);
			} else {
				// This shouldn't happen if providers handle their errors internally,
				// but guard against unexpected rejections
				logger.error(`📋 Unexpected provider rejection: ${result.reason}`);
				allResults.push({
					provider: "apple_music" as any,
					tracks: [],
					success: false,
					error: "unexpected_rejection",
					durationMs: 0,
				});
			}
		}

		return allResults;
	}

	/**
	 * Deduplicate candidates by ISRC (strong) then by normalized title+artist (fallback).
	 * Merges provider references when duplicates are found.
	 */
	private deduplicateCandidates(candidates: NormalizedTrack[]): NormalizedTrack[] {
		const isrcMap = new Map<string, NormalizedTrack>();
		const fallbackMap = new Map<string, NormalizedTrack>();

		for (const track of candidates) {
			let merged = false;

			// Level 1: ISRC exact match
			if (track.isrc && track.isrc.trim().length > 0) {
				const isrc = track.isrc.trim().toUpperCase();
				const existing = isrcMap.get(isrc);
				if (existing) {
					this.mergeTracks(existing, track);
					merged = true;
				} else {
					isrcMap.set(isrc, { ...track });
					merged = true;
				}
				// Still try fallback to catch ISRC + non-ISRC duplicates
			}

			// Level 2: Normalized title + artist fallback
			if (!merged) {
				let found = false;
				for (const [, existing] of fallbackMap) {
					if (isSameRecording(track.title, track.artist, existing.title, existing.artist)) {
						this.mergeTracks(existing, track);
						found = true;
						break;
					}
				}

				if (!found) {
					const key = `${normalizeName(track.artist)}||${normalizeName(track.title)}`;
					fallbackMap.set(key, { ...track });

					// Also add to ISRC map if ISRC is later discovered
					if (track.isrc && track.isrc.trim().length > 0) {
						isrcMap.set(track.isrc.trim().toUpperCase(), track);
					}
				}
			}
		}

		const merged = Array.from(isrcMap.values());
		const fallbacks = Array.from(fallbackMap.values()).filter(
			(f) => !merged.some((m) => m.normalizedArtist === f.normalizedArtist && m.normalizedTitle === f.normalizedTitle),
		);

		const result = [...merged, ...fallbacks];

		// Update canonical IDs and provider counts after merging
		for (const track of result) {
			track.canonicalId = buildCanonicalId(track.isrc, track.artist, track.title);
			track.providerCount = track.providers.length;

			// Update multi-source confidence signal
			track.signals.multiSourceConfidence = Math.min(1, track.providerCount / 3);
		}

		return result;
	}

	/**
	 * Merge source track into target track, preserving provider references.
	 */
	private mergeTracks(target: NormalizedTrack, source: NormalizedTrack): void {
		// Merge provider references (avoid duplicates)
		const existingProviderIds = new Set(target.providers.map((p) => `${p.provider}:${p.providerTrackId}`));

		for (const ref of source.providers) {
			const key = `${ref.provider}:${ref.providerTrackId}`;
			if (!existingProviderIds.has(key)) {
				target.providers.push(ref);
				existingProviderIds.add(key);
			}
		}

		// Merge metadata
		if (source.metadata.appleMusicId && !target.metadata.appleMusicId) {
			target.metadata.appleMusicId = source.metadata.appleMusicId;
		}
		if (source.metadata.spotifyId && !target.metadata.spotifyId) {
			target.metadata.spotifyId = source.metadata.spotifyId;
		}
		if (source.metadata.soundCloudId && !target.metadata.soundCloudId) {
			target.metadata.soundCloudId = source.metadata.soundCloudId;
		}
		if (source.metadata.musicBrainzId && !target.metadata.musicBrainzId) {
			target.metadata.musicBrainzId = source.metadata.musicBrainzId;
		}
		if (source.metadata.lastFmUrl && !target.metadata.lastFmUrl) {
			target.metadata.lastFmUrl = source.metadata.lastFmUrl;
		}

		// Merge search matches (provenance)
		const existingQueries = new Set(target.searchMatches.map((m) => `${m.query}:${m.provider}`));
		for (const match of source.searchMatches) {
			const key = `${match.query}:${match.provider}`;
			if (!existingQueries.has(key)) {
				target.searchMatches.push(match);
				existingQueries.add(key);
			}
		}

		// Prefer non-null artwork
		if (source.artworkUrl && !target.artworkUrl) {
			target.artworkUrl = source.artworkUrl;
		}

		// Prefer non-null preview
		if (source.previewUrl && !target.previewUrl) {
			target.previewUrl = source.previewUrl;
		}

		// Prefer non-null external URL
		if (source.externalUrl && !target.externalUrl) {
			target.externalUrl = source.externalUrl;
		}

		// Prefer non-null ISRC
		if (source.isrc && !target.isrc) {
			target.isrc = source.isrc;
		}

		// Merge genres (deduplicate)
		const existingGenres = new Set(target.genres);
		for (const g of source.genres) {
			if (!existingGenres.has(g)) {
				target.genres.push(g);
				existingGenres.add(g);
			}
		}

		// Pick the best popularity signal
		if (source.signals.popularitySignal > target.signals.popularitySignal) {
			target.signals.popularitySignal = source.signals.popularitySignal;
		}

		// Take the longest duration if available
		if (source.durationMs && target.durationMs) {
			target.durationMs = Math.max(target.durationMs, source.durationMs);
		} else if (source.durationMs) {
			target.durationMs = source.durationMs;
		}

		// Prefer explicit = true if any source marks it explicit
		if (source.explicit === true) {
			target.explicit = true;
		}

		// Update provider count
		target.providerCount = target.providers.length;
	}
}

export const candidateGenerationService = new CandidateGenerationService();
