# 🎵 VibeTune Backend V2

AI-powered music discovery: upload an image, get a ranked playlist that matches the visual mood.

> **VibeTune is not a music search engine with an image prompt.** It is a recommendation
> intelligence system that learns which song a human is most likely to choose for a specific
> visual moment. Music providers supply candidates — **VibeTune decides what fits.**

## Pipeline

```text
User Image
    ↓
Image Preprocessor (Sharp)
    ↓
Vision Model (Ollama) → VibeProfile
    ↓
Search Query Generator (5–10 complementary queries)
    ↓
CandidateGenerationService
    ├── Apple Music   (primary)
    ├── SoundCloud    (optional)
    ├── MusicBrainz   (always available)
    ├── Last.fm       (optional)
    ├── Spotify       (optional)
    └── YouTube       (adapter-ready, reserved)
    ↓
Raw candidates (100–300)
    ↓
Normalize → Canonicalize → ISRC / identity dedup → provenance aggregation
    ↓
Cheap Pre-Ranker → Top 20–40
    ↓
Vibe Compatibility Scoring (deterministic) → Final Ranker
    ↓
Diversity Re-ranker → Top 5 / Top 10
    ↓
API response (+ requestId)
    ↓
User selection / feedback → training dataset (future Learning-to-Rank)
```

## Architecture

```
src/api/discovery/
    models/
        track.ts        # NormalizedTrack, MusicProviderName, ranking signals
        vibe.ts         # VibeProfile (rich structured vision output)
        candidate.ts    # Pre-ranked / ranked candidate types
        interaction.ts  # RecommendationInteraction + Feedback schemas
    providers/
        music-provider.interface.ts
        apple-music.provider.ts        # Apple Music API v1 catalog search
        apple-music-token.service.ts   # ES256 JWT Developer Token (cached)
        spotify.provider.ts            # optional
        soundcloud.provider.ts         # OAuth2, token refresh
        musicbrainz.provider.ts
        lastfm.provider.ts
        # youtube.provider.ts          # reserved for official YouTube Data API
    services/
        ai.service.ts                  # Vision → VibeProfile
        candidate-generation.service.ts# Orchestration + dedup + provenance
        compatibility-scorer.ts        # Deterministic CompatibilityScorer
        ranking.service.ts             # Pre-rank, deep rank, diversity re-rank
        music-discovery.service.ts     # Thin-pipeline coordinator
        feedback.service.ts            # Interaction store + feedback API logic
    routes/
        analyze.route.ts               # POST /analyze (thin)
        feedback.route.ts              # POST /feedback
        health.route.ts                # GET /ollama-health
```

## Key Design Rules

- **Track model is provider-independent.** No provider owns the domain model.
- **Apple Music = catalog/provider. VibeTune = intelligence.** No provider performs ranking.
- **One provider failing never fails discovery** (`Promise.allSettled`-style isolation).
- **ISRC is the strongest identity**; normalized title+artist is the fallback. Remixes,
  live, acoustic, sped-up/slowed versions are treated as different recordings.
- **All ranking signals are 0.0–1.0**; the 0–100 score is only at the API boundary.
- **Every recommendation gets a `requestId`** and is stored as a `RecommendationInteraction`
  so future Learning-to-Rank models can be trained on real user choices.
- **Spotify is optional** — the system works with `SPOTIFY_CLIENT_ID=` empty.

## Ranking (V2 deterministic — no ML yet)

Weights (centralised in `ranking.service.ts`, must sum to 1.0):

| Signal                    | Weight |
| ------------------------- | ------ |
| semanticSimilarity        | 0.30   |
| moodMatch                 | 0.20   |
| genreMatch                | 0.15   |
| sceneMatch (+aesthetic)   | 0.10   |
| popularitySignal          | 0.10   |
| freshnessScore            | 0.05   |
| multiSourceConfidence     | 0.05   |
| userAffinityScore         | 0.05   |
| energyMatch               | 0.00   |

Final score = `round(Σ signal × weight × 100)`, then a diversity re-ranker
caps same-artist results (max 2 per artist in Top 10) and penalises
over-represented genres.

## API

### POST `/analyze` (multipart/form-data: `image`, optional `debug=true`)

```json
{
  "success": true,
  "message": "Music discovered successfully",
  "responseObject": {
    "requestId": "550e8400-e29b-41d4-a716-446655440000",
    "analysis": {
      "visual_summary": "A couple watching sunset on the beach",
      "mood": "Romantic and nostalgic",
      "energy": "low",
      "genres": ["pop", "indie"],
      "vibe": {
        "scene": ["beach", "sunset"],
        "aesthetic": ["golden hour", "romantic"],
        "emotions": ["peaceful", "nostalgic"],
        "warmth": 0.8,
        "romance": 0.7,
        "nostalgia": 0.6,
        "confidence": 0.85
      }
    },
    "tracks": [
      {
        "canonicalId": "isrc:USUM71712345",
        "isrc": "USUM71712345",
        "title": "Summer Vibes",
        "artist": "Beach Boy",
        "album": "Summer Hits 2024",
        "coverImage": "https://...",
        "previewUrl": "https://...",
        "score": 91,
        "source": "apple_music",
        "providers": [{ "provider": "apple_music", "url": "https://music.apple.com/..." }]
      }
    ]
  }
}
```

Legacy fields (`analysis.mood/energy/genres/visual_summary`, track `title/artist/coverImage/previewUrl/source/score`)
are preserved. New fields (`requestId`, `canonicalId`, `isrc`, `vibe`, `providers`) are additive.

### POST `/feedback`

```json
{ "requestId": "...", "trackId": "isrc:...", "action": "selected" }
```

Supported actions: `selected | previewed | skipped | dismissed | opened_provider | liked | disliked`.

## Apple Music Integration

- **Auth**: ES256 JWT Developer Token generated from `APPLE_MUSIC_TEAM_ID`,
  `APPLE_MUSIC_KEY_ID`, and `APPLE_MUSIC_PRIVATE_KEY` (inline PEM or .p8 path).
  A pre-generated `APPLE_MUSIC_TOKEN` is also supported.
- **Token service**: cached in-memory, refreshed before expiry, never regenerated per search.
- **Search**: `GET /v1/catalog/{storefront}/search?types=songs` with configurable
  storefront (`APPLE_MUSIC_STOREFRONT=us`) and result limits.
- **Normalization**: captures song ID, ISRC, title, artist, album, artwork, preview,
  URL, genres, release date, duration, explicit flag. Never invents Spotify-style
  popularity or audio features that Apple does not provide.
- **Error handling**: 401/403 → token invalidated + graceful failure; 429 → rate-limit
  diagnostic; 5xx/timeout/network → isolated failure. Apple never takes down discovery.

## Environment Variables

See [`.env.template`](./.env.template) for the full documented list. New in V2:

```env
APPLE_MUSIC_ENABLED=true
APPLE_MUSIC_TEAM_ID=
APPLE_MUSIC_KEY_ID=
APPLE_MUSIC_PRIVATE_KEY=
APPLE_MUSIC_TOKEN=
APPLE_MUSIC_STOREFRONT=us
SPOTIFY_ENABLED=true
SOUNDCLOUD_ENABLED=true
MUSICBRAINZ_ENABLED=true
LASTFM_ENABLED=true
```

**Security**: never commit `.env`, `.p8` files, or `.soundcloud_token.json`.
Apple credentials are server-side only and never reach the frontend.

## Testing

```bash
pnpm test      # vitest: unit + API tests with mocked providers
pnpm build     # tsc + tsup
pnpm check     # biome
```

Tests cover: Apple Music token generation & normalization, ISRC/title-artist dedup,
remix/live/feat handling, ranking determinism & bounds, provider-failure isolation,
and `/analyze` + `/feedback` API flows with mocked services.

## Next Phase (when real user data accumulates)

- Train a Learning-to-Rank model (LightGBM LambdaMART / XGBoost / neural pairwise)
  on `RecommendationInteraction` + feedback records.
- Replace the deterministic `CompatibilityScorer` with embedding-based scoring.
- Persist interactions/feedback in a database instead of the in-memory store.
- Implement the official YouTube Data API provider.

---

## Legacy Boilerplate Info

(Original Express-TypeScript template documentation below.)

### 🚀 Getting Started

- Clone the repository
- `pnpm install`
- Copy `.env.template` to `.env` and fill in values
- `pnpm start:dev` for development
- `pnpm build && pnpm start:prod` for production
