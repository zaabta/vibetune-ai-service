import axios from "axios";
import { env } from "@/common/utils/envConfig";
import type { Track } from "./spotify.service";

export class SoundCloudService {
  private clientId = env.SOUNDCLOUD_CLIENT_ID;

  async searchTracks(query: string): Promise<Track[]> {
    try {
      if (!this.clientId) {
        console.warn("SoundCloud Client ID missing");
        return [];
      }

      // Note: This is an example, real SoundCloud API requires specific auth or keys
      const response = await axios.get(`https://api.soundcloud.com/tracks`, {
        params: { q: query, client_id: this.clientId, limit: 5 },
      });

      return response.data.map((item: any) => ({
        title: item.title,
        artist: item.user.username,
        coverImage: item.artwork_url || item.user.avatar_url,
        previewUrl: item.stream_url, // Might need extra steps for actual streaming
        source: "soundcloud",
        score: 0,
      }));
    } catch (error) {
      console.error("SoundCloud Search Error:", error);
      return [];
    }
  }
}

export const soundCloudService = new SoundCloudService();
