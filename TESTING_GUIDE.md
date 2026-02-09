# Testing Image Analysis

Your issue: **Image is too large** causing Ollama to crash with "model runner has unexpectedly stopped"

## Quick Fix: Test with Small Image

### Step 1: Create a tiny test image
```bash
# Create a 100x100 red square test image (very small)
node -e "
const fs = require('fs');
const base64 = 'iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAYAAACNMs+9AAAAFUlEQVR42mP8z8BQz0AEYBxVSF+FABJADveWkH6oAAAAAElFTkSuQmCC';
fs.writeFileSync('test-tiny.png', Buffer.from(base64, 'base64'));
console.log('✅ Created test-tiny.png');
"

# Test with this tiny image
node test-image-analysis.mjs test-tiny.png
```

### Step 2: Test with your actual image (if Step 1 works)
```bash
# Make sure your image is small first!
node test-image-analysis.mjs /path/to/your/image.jpg
```

## If It Still Fails

The problem is **your images are too large**. You have 3 options:

### Option 1: Resize Before Uploading (BEST SOLUTION)
Use an online tool or resize locally:
- https://www.iloveimg.com/resize-image (online, easy)
- https://imageresizer.com/ (online, easy)
- Or use Photoshop/GIMP to resize to 512x512

**Target:** 512x512 pixels, under 200KB file size

### Option 2: Increase Ollama Memory
```bash
# Check available RAM
free -h

# If you have > 16GB RAM, restart Ollama with more memory
# (This depends on your Ollama installation)
```

### Option 3: Use API Instead of Local Model
If local models keep failing due to memory constraints, consider using:
- Claude Vision API
- OpenAI GPT-4 Vision
- Google Gemini Vision

## Current Status Check

Run this to see what's happening:
```bash
# 1. Check Ollama health
curl http://localhost:8080/ollama-health

# 2. Check Ollama logs (if on Linux systemd)
journalctl -u ollama -n 50

# 3. Check system memory
free -h

# 4. See what model is configured
cat .env | grep OLLAMA
```

## Expected Output (If Working)

When it works, you should see:
```
🤖 Starting image analysis with llava...
📸 Image base64 length: 15000 characters (or less)
🎨 Vision model response received
📝 Response content preview: {"visual_summary": ...
✅ Vision analysis successful!
🎵 Mood: Happy and Energetic
⚡ Energy: high
🎸 Genres: pop, dance
```

## Current Problem in Your Logs

```
📸 Image base64 length: 79972 characters  ← TOO LARGE!
❌ model runner has unexpectedly stopped  ← OUT OF MEMORY!
```

Your image is **79,972 base64 characters** ≈ **60KB raw image** which is causing the crash.

**Target:** Keep under **50,000 base64 characters** or **~40KB**.

## Quick Test Script

Save this as `test-quick.sh`:
```bash
#!/bin/bash
echo "Testing with tiny image..."
curl -X POST http://localhost:8080/analyze \
  -F "image=@test-tiny.png" \
  | jq .

echo ""
echo "If this worked, your app is fine!"
echo "The issue is your actual images are too large."
```

Make it executable and run:
```bash
chmod +x test-quick.sh
./test-quick.sh
```
