import axios from "axios";
import { env } from "@/common/utils/envConfig";

export interface Track {
  title: string;
  artist: string;
  coverImage: string;
  previewUrl: string | null;
  source: "spotify" | "soundcloud" | "musicbrainz" | "lastfm";
  score: number;
  popularity?: number;
  audioFeatures?: {
    energy: number;
    tempo: number;
    valence: number;
  };
}

export class SpotifyService {
  private accessToken: string | null = null;
  private clientId = env.SPOTIFY_CLIENT_ID;
  private clientSecret = env.SPOTIFY_CLIENT_SECRET;

  private async getAccessToken() {
    if (this.accessToken) return this.accessToken;

    const params = new URLSearchParams();
    params.append("grant_type", "client_credentials");

    const response = await axios.post("https://accounts.spotify.com/api/token", params, {
      headers: {
        Authorization: `Basic ${Buffer.from(`${this.clientId}:${this.clientSecret}`).toString("base64")}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
    });

    this.accessToken = response.data.access_token;
    return this.accessToken;
  }

  async searchTracks(query: string): Promise<Track[]> {
    try {
      if (!this.clientId || !this.clientSecret) {
        console.warn("Spotify credentials missing, returning empty results");
        return [];
      }

      const token = await this.getAccessToken();
      const response = await axios.get(`https://api.spotify.com/v1/search`, {
        params: { q: query, type: "track", limit: 5 },
        headers: { Authorization: `Bearer ${token}` },
      });

      const tracks = response.data.tracks.items.map((item: any) => ({
        title: item.name,
        artist: item.artists[0]?.name || "Unknown Artist",
        coverImage: item.album.images[0]?.url || "",
        previewUrl: item.preview_url,
        source: "spotify",
        score: 0,
        popularity: item.popularity,
        id: item.id,
      }));

      // Fetch audio features for these tracks
      for (const track of tracks) {
        if(token)
            track.audioFeatures = await this.getAudioFeatures(track.id, token);
      }

      return tracks;
    } catch (error) {
      console.error("Spotify Search Error:", error);
      return [];
    }
  }

  private async getAudioFeatures(trackId: string, token: string) {
    try {
      const response = await axios.get(`https://api.spotify.com/v1/audio-features/${trackId}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      return {
        energy: response.data.energy,
        tempo: response.data.tempo,
        valence: response.data.valence,
      };
    } catch {
      return undefined;
    }
  }
}

export const spotifyService = new SpotifyService();
