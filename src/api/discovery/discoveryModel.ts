import { z } from "zod";
import { extendZodWithOpenApi } from "@asteasolutions/zod-to-openapi";

extendZodWithOpenApi(z);

export const DiscoveryAnalysisSchema = z.object({
  mood: z.string().openapi({ example: "Energetic and vibrant" }),
  energy: z.enum(["low", "medium", "high"]).openapi({ example: "high" }),
  genres: z.array(z.string()).openapi({ example: ["rock", "electronic"] }),
  visual_summary: z.string().openapi({ example: "A bright sunny day at the beach" }),
});

export const TrackSchema = z.object({
  title: z.string().openapi({ example: "Summer Vibes" }),
  artist: z.string().openapi({ example: "Beach Boy" }),
  coverImage: z.string().openapi({ example: "https://example.com/cover.jpg" }),
  previewUrl: z.string().nullable().openapi({ example: "https://example.com/preview.mp3" }),
  source: z.enum(["spotify", "soundcloud", "musicbrainz", "lastfm"]).openapi({ example: "spotify" }),
  score: z.number().openapi({ example: 85 }),
});

export const DiscoveryResponseSchema = z.object({
  analysis: DiscoveryAnalysisSchema,
  tracks: z.array(TrackSchema),
});

export type DiscoveryResponse = z.infer<typeof DiscoveryResponseSchema>;
