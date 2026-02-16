import { logger } from "@/server";
import type { AIAnalysis } from "./ai.service";
import type { Track } from "./spotify.service";

export class RankingService {
	scoreTracks(tracks: Track[], analysis: AIAnalysis): Track[] {
		logger.info(`📊 Ranking Service: Scoring ${tracks.length} tracks...`);
		const energyMap = {
			low: 0.2,
			medium: 0.5,
			high: 0.8,
		};

		const targetEnergy = energyMap[analysis.energy];

		// Deduplicate and count occurrences
		const trackMap = new Map<string, { track: Track; count: number }>();

		for (const track of tracks) {
			const key = `${track.title.toLowerCase() || "unknown"}-${track.artist.toLowerCase() || "unknown"}`;
			if (trackMap.has(key)) {
				const existing = trackMap.get(key)!;
				existing.count += 1;
				// Prefer Spotify for preview urls if it appears in multiple places
				if (track.source === "spotify" || (track.previewUrl && !existing.track.previewUrl)) {
					existing.track = { ...track, ...existing.track, source: track.source, previewUrl: track.previewUrl };
				}
			} else {
				trackMap.set(key, { track, count: 1 });
			}
		}

		const uniqueTracks = Array.from(trackMap.values());
		logger.info(`📊 Ranking Service: Deduped to ${uniqueTracks.length} unique tracks`);

		for (const item of uniqueTracks) {
			const { track, count } = item;
			let score = 50; // Base score

			// 1. Multi-source boost
			score += (count - 1) * 10;

			// 2. Spotify Popularity
			if (track.popularity) {
				score += (track.popularity / 100) * 15;
			}

			// 3. Audio Features Match (Energy)
			if (track.audioFeatures) {
				const energyDiff = Math.abs(track.audioFeatures.energy - targetEnergy);
				score += (1 - energyDiff) * 20;
			}

			// 4. AI Query Weight (if we knew which query produced it)
			// For simplicity, we assume some base relevance if it was found
			score += 5;

			// Normalize
			track.score = Math.min(Math.round(score), 100);
		}

		const sortedTracks = uniqueTracks.map((item) => item.track).sort((a, b) => b.score - a.score);

		if (sortedTracks.length > 0) {
			logger.info(
				`✅ Ranking Service: Top track is "${sortedTracks[0].title}" by ${sortedTracks[0].artist} with score ${sortedTracks[0].score}`,
			);
		}

		return sortedTracks;
	}
}

export const rankingService = new RankingService();
