# VibeTune V1 → V2 Migration Guide

This document describes the behavioral changes between the V1 and V2 API and how
existing frontends can migrate with minimal breakage.

## Compatibility Guarantee

The V2 `/analyze` response keeps every key the V1 frontend consumed:

- `analysis.mood` (string) — unchanged
- `analysis.energy` (`"low" | "medium" | "high"`) — unchanged (derived from the
  new numeric 0–1 `energy` dimension)
- `analysis.genres` (string[]) — unchanged
- `analysis.visual_summary` (string) — unchanged
- `tracks[].title`, `tracks[].artist`, `tracks[].coverImage`, `tracks[].previewUrl`,
  `tracks[].source`, `tracks[].score` — unchanged in meaning

## New / Changed Fields

### Response (`POST /analyze`)

| Field | Change |
| --- | --- |
| `requestId` | **New**. UUID for every recommendation. Required for feedback. |
| `analysis.vibe` | **New**. Rich structured vibe: `scene`, `aesthetic`, `emotions`, numeric dimensions (`warmth`, `romance`, `nostalgia`, `happiness`, `sadness`, `intensity`, `calmness`, `cinematic`), `confidence`, `socialContext`. |
| `tracks[].canonicalId` | **New**. Stable identity (`isrc:...` when ISRC exists, else `track:artist:title`). |
| `tracks[].isrc` | **New**. ISRC when the provider exposes it. |
| `tracks[].album` | **New**. Album name (may be `null`). |
| `tracks[].providers` | **New**. Full list of providers carrying this recording. |
| `tracks[].source` | **Semantics changed**. Now the *preferred/default* provider (first in provider priority order: Apple Music → Spotify → SoundCloud → MusicBrainz → Last.fm). Use `providers` for the full list. |
| `track.coverImage` | May now be `null` instead of `""` when no artwork exists. |

### New endpoints

- `POST /feedback` — record user choice (see OpenAPI / Swagger for the schema).

## Behavioral Changes

1. **Apple Music is now the primary provider.** Provider priority affects
   *fallback/preferred metadata selection only* — it does not manipulate relevance.
2. **Spotify is optional.** The system runs with empty `SPOTIFY_CLIENT_ID` /
   `SPOTIFY_CLIENT_SECRET`. Spotify popularity no longer dominates ranking.
3. **Provider failure isolation.** A failing provider never fails `/analyze`.
   In debug mode (`?debug=true` or `NODE_ENV=development`) the response includes
   `_debug.timing` and `_debug.providerDiagnostics`.
4. **Deduplication is stronger.** Same recording from multiple providers merges
   into one canonical candidate (provider references preserved). Different
   recordings (remix vs original, live vs studio, acoustic vs full) are kept separate.
5. **Scores are 0–100** as before, but now derived from provider-independent
   signals with fixed weights (see README "Ranking").
6. **Query provenance** — tracks are no longer boosted by a flat "+5 if found";
   ranking uses which query (and its weight) produced each candidate.

## Migration Steps for Frontends

1. If you display `source`, switch to `providers[0].provider` for the primary and
   `providers` for alternatives (only when you need multi-provider UI).
2. If you use `track.id` — there was no stable ID in V1; use `canonicalId` now.
3. Handle `coverImage: null` and `previewUrl: null`.
4. Store `requestId` from the analyze response; send it with any user selection to
   `POST /feedback` so VibeTune can learn.
5. `analysis.energy` remains low/medium/high; if you want finer granularity use
   `analysis.vibe` dimensions (all 0–1).

## Schema Drift Control

The OpenAPI document (`/swagger.json`) is generated from the same Zod schemas that
validate the API, so implementation and documentation cannot drift.
