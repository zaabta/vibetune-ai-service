import axios from "axios";
import type { Track } from "./spotify.service";

export class MusicBrainzService {
  async searchTracks(query: string): Promise<Track[]> {
    try {
      const response = await axios.get(`https://musicbrainz.org/ws/2/recording`, {
        params: { query: query, fmt: "json", limit: 5 },
        headers: { "User-Agent": "MusicDiscoveryApp/1.0.0 ( contact@example.com )" },
      });

      return response.data.recordings.map((item: any) => ({
        title: item.title,
        artist: item["artist-credit"]?.[0]?.name || "Unknown Artist",
        coverImage: "", // MusicBrainz doesn't provide images directly in recordings usually
        previewUrl: null,
        source: "musicbrainz",
        score: 0,
        metadata: {
          id: item.id,
          length: item.length,
        },
      }));
    } catch (error) {
      console.error("MusicBrainz Search Error:", error);
      return [];
    }
  }
}

export const musicBrainzService = new MusicBrainzService();
