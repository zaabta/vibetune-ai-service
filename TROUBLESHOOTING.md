# AI Music Discovery - Troubleshooting Guide

## Issue: Getting Fallback Results (Same Response Every Time)

If you're always receiving the same fallback response with `"visual_summary": "Default fallback analysis due to AI service unavailability."`, it means Ollama isn't working properly.

### Diagnosis Steps

1. **Check Ollama Health**
   ```bash
   curl http://localhost:8080/ollama-health
   ```
   This will tell you if Ollama is running and if the required models are available.

2. **Verify Ollama is Running**
   ```bash
   ollama list
   ```
   This should show all installed models.

3. **Check Server Logs**
   Look for these log messages in your terminal:
   - `✅ Ollama is running` - Good!
   - `❌ Ollama is not available` - Problem!
   - `Vision model (llava): ✅` - Model is ready
   - `Vision model (llava): ❌` - Model is missing

### Common Solutions

#### Solution 1: Install Required Models
```bash
# Install LLaVA for image analysis (required)
ollama pull llava

# Install LLaMA 3 for query enrichment (optional but recommended)
ollama pull llama3
```

#### Solution 2: Use Lighter Models (if running out of RAM/VRAM)
Edit your `.env` file:
```env
OLLAMA_VISION_MODEL="moondream"
OLLAMA_TEXT_MODEL="llama3.2:1b"
```

Then install the lighter models:
```bash
ollama pull moondream
ollama pull llama3.2:1b
```

#### Solution 3: Start Ollama Service
If Ollama isn't running:
```bash
# Start Ollama server
ollama serve
```

#### Solution 4: Check Ollama Connection
Test if Ollama is accessible:
```bash
curl http://localhost:11434/api/version
```

If this fails, Ollama isn't running or isn't accessible.

#### Solution 5: Increase Resource Limits
If you're seeing "model runner has unexpectedly stopped":
- Close other applications to free up RAM
- Use a smaller model (see Solution 2)
- Check Ollama logs: `journalctl -u ollama -f` (Linux) or check console output

### Testing the Fix

1. After making changes, restart your dev server:
   ```bash
   pnpm run start:dev
   ```

2. Check Ollama health again:
   ```bash
   curl http://localhost:8080/ollama-health
   ```

3. Try the analyze endpoint with a test image.

### Expected Behavior

When working correctly, you should see logs like:
```
🔍 Checking Ollama health...
✅ Ollama is running. Available models: llava:latest, llama3:latest
Vision model (llava): ✅
Text model (llama3): ✅
🤖 Starting image analysis with llava...
🎨 Vision model response received...
✅ Vision analysis successful
```

### Still Having Issues?

1. Check Ollama logs for detailed error messages
2. Verify you have enough RAM (at least 8GB recommended, 16GB+ ideal)
3. Try the moondream model which requires less resources
4. Disable query enrichment by setting `OLLAMA_TEXT_MODEL=""` in `.env`
