import axios from "axios";
import { env } from "@/common/utils/envConfig";
import { logger } from "@/server";
import type { Track } from "./spotify.service";

export class LastFMService {
  private apiKey = env.LASTFM_API_KEY;

  async searchTracks(query: string): Promise<Track[]> {
    logger.info(`🔍 Last.fm: Searching for "${query}"`);
    try {
      if (!this.apiKey) {
        logger.warn("Last.fm API Key missing");
        return [];
      }

      const response = await axios.get(`https://ws.audioscrobbler.com/2.0/`, {
        params: {
          method: "track.search",
          track: query,
          api_key: this.apiKey,
          format: "json",
          limit: 5,
        },
      });

      return response.data.results.trackmatches.track.map((item: any) => ({
        title: item.name,
        artist: item.artist,
        coverImage: item.image?.[2]?.["#text"] || "",
        previewUrl: null,
        source: "lastfm",
        score: 0,
        listeners: parseInt(item.listeners || "0"),
      }));
    } catch (error) {
      logger.error(`❌ Last.fm Search Error: ${error}`);
      return [];
    }
  }

  async getSimilarTracks(artist: string, track: string): Promise<any[]> {
    logger.info(`🔍 Last.fm: Getting similar tracks for "${artist} - ${track}"`);
     try {
      const response = await axios.get(`https://ws.audioscrobbler.com/2.0/`, {
        params: {
          method: "track.getsimilar",
          artist,
          track,
          api_key: this.apiKey,
          format: "json",
          limit: 3
        },
      });
      return response.data.similartracks?.track || [];
    } catch (error) {
      logger.error(`❌ Last.fm Similar Tracks error: ${error}`);
      return [];
    }
  }
}

export const lastFMService = new LastFMService();
