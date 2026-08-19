import { logger } from "@/common/utils/logger";
import type { InteractionCandidate, RecommendationInteraction } from "../models/interaction";
import type { NormalizedTrack } from "../models/track";
import type { VibeProfile } from "../models/vibe";
import { aiService } from "./ai.service";
import { candidateGenerationService, type ProviderDiagnostic } from "./candidate-generation.service";
import { feedbackStore } from "./feedback.service";
import { queryGeneratorService } from "./query-generator.service";
import { rankingService } from "./ranking.service";

/**
 * Timing breakdown for observability.
 */
export interface PipelineTiming {
	imagePreprocessMs: number;
	visionAnalysisMs: number;
	queryGenerationMs: number;
	providerSearchMs: number;
	dedupMs: number;
	preRankMs: number;
	deepRankMs: number;
	totalMs: number;

	rawCandidateCount: number;
	deduplicatedCount: number;
	preRankedCount: number;
	finalCount: number;
}

/**
 * Public API response shape for the discovery pipeline.
 */
export interface DiscoveryResult {
	requestId: string;

	analysis: {
		mood: string;
		energy: string;
		genres: string[];
		visual_summary: string;
		vibe: {
			scene: string[];
			aesthetic: string[];
			emotions: string[];
			warmth: number;
			romance: number;
			nostalgia: number;
			happiness: number;
			sadness: number;
			intensity: number;
			calmness: number;
			cinematic: number;
			confidence: number;
			socialContext?: string;
		};
	};

	tracks: Array<{
		canonicalId: string;
		isrc: string | null;

		title: string;
		artist: string;
		album: string | null;

		coverImage: string | null;
		previewUrl: string | null;

		score: number;
		source: string;

		providers: Array<{
			provider: string;
			url: string | null;
		}>;
	}>;

	/** Only included in development mode or with debug flag */
	_debug?: {
		timing: PipelineTiming;
		providerDiagnostics: ProviderDiagnostic[];
		totalCandidates: number;
	};
}

/**
 * Core Discovery Service — orchestrates the full V2 pipeline.
 *
 * Pipeline:
 *   Image → AI → VibeProfile → Queries → Providers → Candidates → Dedup → Pre-rank → Deep rank → Diversity → Response
 */
export class MusicDiscoveryService {
	async discover(imageBase64: string, debug = false): Promise<DiscoveryResult> {
		const startTime = Date.now();
		const timings: PipelineTiming = {
			imagePreprocessMs: 0,
			visionAnalysisMs: 0,
			queryGenerationMs: 0,
			providerSearchMs: 0,
			dedupMs: 0,
			preRankMs: 0,
			deepRankMs: 0,
			totalMs: 0,
			rawCandidateCount: 0,
			deduplicatedCount: 0,
			preRankedCount: 0,
			finalCount: 0,
		};

		// 1. AI Vision Analysis → VibeProfile
		const visionStart = Date.now();
		const vibe = await aiService.analyzeImage(imageBase64);
		timings.visionAnalysisMs = Date.now() - visionStart;

		// 1b. Query generation — enrich into 5–10 complementary queries
		const queryStart = Date.now();
		vibe.searchQueries = queryGeneratorService.generate(vibe);
		timings.queryGenerationMs = Date.now() - queryStart;

		logger.info(
			`🎵 VibeProfile received: mood=${vibe.mood} energy=${vibe.energy} genres=${vibe.genres.join(",")} queries=${vibe.searchQueries.length} confidence=${vibe.confidence}`,
		);

		// 2. Candidate Generation (provider search + dedup)
		const providerStart = Date.now();
		const genResult = await candidateGenerationService.generateCandidates(vibe);
		timings.providerSearchMs = Date.now() - providerStart;
		timings.rawCandidateCount = genResult.rawCandidateCount;
		timings.deduplicatedCount = genResult.deduplicatedCount;

		// 3. Pre-ranking (cheap)
		const preRankStart = Date.now();
		const preRanked = await rankingService.preRank(genResult.candidates, vibe, 40);
		timings.preRankMs = Date.now() - preRankStart;
		timings.preRankedCount = preRanked.length;

		// 4. Deep Vibe Ranking
		const deepRankStart = Date.now();
		const deepRanked = await rankingService.deepRank(preRanked, vibe);
		timings.deepRankMs = Date.now() - deepRankStart;

		// 5. Diversity re-ranking
		const finalTracks = rankingService.diversify(deepRanked, 10);
		timings.finalCount = finalTracks.length;

		timings.totalMs = Date.now() - startTime;

		// 6. Build response
		const result = this.buildResponse(
			vibe,
			finalTracks,
			genResult.requestId,
			timings,
			genResult.providerDiagnostics,
			debug,
		);

		// 7. Persist interaction record for feedback/training data
		const interaction = this.buildInteraction(vibe, finalTracks, genResult.requestId);
		feedbackStore.storeInteraction(interaction);

		logger.info(`✅ Discovery complete: ${timings.finalCount} tracks in ${timings.totalMs}ms [${genResult.requestId}]`);

		return result;
	}

	/**
	 * Build the public API response from internal models.
	 * Maintains backward compatibility with existing API consumers.
	 */
	private buildResponse(
		vibe: VibeProfile,
		tracks: NormalizedTrack[],
		requestId: string,
		timings: PipelineTiming,
		providerDiagnostics: ProviderDiagnostic[],
		debug: boolean,
	): DiscoveryResult {
		const response: DiscoveryResult = {
			requestId,
			analysis: {
				mood: vibe.mood,
				energy: vibe.energyLegacy || "medium",
				genres: vibe.genres,
				visual_summary: vibe.visualSummary,
				vibe: {
					scene: vibe.scene,
					aesthetic: vibe.aesthetic,
					emotions: vibe.emotions,
					warmth: Math.round(vibe.warmth * 100) / 100,
					romance: Math.round(vibe.romance * 100) / 100,
					nostalgia: Math.round(vibe.nostalgia * 100) / 100,
					happiness: Math.round(vibe.happiness * 100) / 100,
					sadness: Math.round(vibe.sadness * 100) / 100,
					intensity: Math.round(vibe.intensity * 100) / 100,
					calmness: Math.round(vibe.calmness * 100) / 100,
					cinematic: Math.round(vibe.cinematic * 100) / 100,
					confidence: Math.round(vibe.confidence * 100) / 100,
					socialContext: vibe.socialContext,
				},
			},
			tracks: tracks.map((track) => ({
				canonicalId: track.canonicalId,
				isrc: track.isrc || null,
				title: track.title,
				artist: track.artist,
				album: track.album || null,
				coverImage: track.artworkUrl || null,
				previewUrl: track.previewUrl || null,
				score: track.score,
				source: track.providers[0]?.provider || "unknown",
				providers: track.providers.map((p) => ({
					provider: p.provider,
					url: p.url || null,
				})),
			})),
		};

		// Include debug info in development
		if (debug) {
			response._debug = {
				timing: timings,
				providerDiagnostics,
				totalCandidates: timings.rawCandidateCount,
			};
		}

		return response;
	}

	/**
	 * Build a RecommendationInteraction record for persistence / feedback tracking.
	 */
	buildInteraction(vibe: VibeProfile, tracks: NormalizedTrack[], requestId: string): RecommendationInteraction {
		return {
			requestId,
			userId: null,
			createdAt: new Date().toISOString(),
			vibeProfile: vibe,
			candidates: tracks.map(
				(track, idx): InteractionCandidate => ({
					canonicalTrackId: track.canonicalId,
					rank: idx + 1,
					finalScore: track.score,
					componentScores: track.signals,
					providers: track.providers.map((p) => p.provider),
					wasShown: idx < 10,
				}),
			),
			selectedTrackId: null,
		};
	}
}

export const musicDiscoveryService = new MusicDiscoveryService();
