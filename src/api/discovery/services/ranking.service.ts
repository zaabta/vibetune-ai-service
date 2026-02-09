import type { Track } from "./spotify.service";
import type { AIAnalysis } from "./ai.service";

export class RankingService {
  scoreTracks(tracks: Track[], analysis: AIAnalysis): Track[] {
    const energyMap = {
      low: 0.2,
      medium: 0.5,
      high: 0.8,
    };

    const targetEnergy = energyMap[analysis.energy];

    // Deduplicate and count occurrences
    const trackMap = new Map<string, { track: Track; count: number }>();

    for (const track of tracks) {
      const key = `${track.title.toLowerCase()}-${track.artist.toLowerCase()}`;
      if (trackMap.has(key)) {
        const existing = trackMap.get(key)!;
        existing.count += 1;
        // Prefer Spotify for preview urls if it appears in multiple places
        if (track.source === "spotify") {
          existing.track = { ...track, ...existing.track, source: "spotify", previewUrl: track.previewUrl };
        }
      } else {
        trackMap.set(key, { track, count: 1 });
      }
    }

    const uniqueTracks = Array.from(trackMap.values());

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

    return uniqueTracks
      .map((item) => item.track)
      .sort((a, b) => b.score - a.score);
  }
}

export const rankingService = new RankingService();
