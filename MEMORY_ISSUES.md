# AI Image Analysis - Memory Issues Fix

## Problem
`moondream` model crashes with error: **"model runner has unexpectedly stopped, this may be due to resource limitations"**

This happens when processing images that are too large for the available system memory.

## Solutions

### Solution 1: Use Smaller Images (Recommended)
Resize your images before uploading to max **512x512 pixels** or **200KB**.

**Client-side resize example (JavaScript):**
```javascript
async function resizeImage(file, maxWidth = 512, maxHeight = 512) {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        let width = img.width;
        let height = img.height;

        if (width > height) {
          if (width > maxWidth) {
            height *= maxWidth / width;
            width = maxWidth;
          }
        } else {
          if (height > maxHeight) {
            width *= maxHeight / height;
            height = maxHeight;
          }
        }

        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, width, height);
        
        canvas.toBlob((blob) => resolve(blob), 'image/jpeg', 0.7);
      };
      img.src = e.target.result;
    };
    reader.readAsDataURL(file);
  });
}

// Usage
const resizedBlob = await resizeImage(originalFile);
const formData = new FormData();
formData.append('image', resizedBlob, 'image.jpg');
```

### Solution 2: Switch to LLaVA (Larger Model)
LLaVA uses more RAM but handles images better:

Update your `.env`:
```env
OLLAMA_VISION_MODEL="llava"
```

Then pull the model:
```bash
ollama pull llava
```

**Pros:** Better image understanding, more stable  
**Cons:** Requires ~8GB RAM

### Solution 3: Increase Ollama Memory Limits

**On Linux:**
```bash
# Edit systemd service
sudo systemctl edit ollama

# Add these lines:
[Service]
Environment="OLLAMA_MAX_LOADED_MODELS=1"
Environment="OLLAMA_NUM_PARALLEL=1"

# Restart
sudo systemctl restart ollama
```

**On Docker:**
```yaml
environment:
  - OLLAMA_MAX_LOADED_MODELS=1
  - OLLAMA_NUM_PARALLEL=1
deploy:
  resources:
    limits:
      memory: 8G
```

### Solution 4: Free Up System Memory
```bash
# Close other applications
# Check memory usage
free -h

# Check Ollama process
ps aux | grep ollama
```

## Current Configuration
- **Max image size:** 5MB (enforced by server)
- **Recommended size:** <200KB, 512x512px
- **Model:** moondream (1B params, ~1.7GB)
- **Alternative:** llava (7B params, ~4.7GB)

## Testing
1. Check Ollama health: `curl http://localhost:8080/ollama-health`
2. Check available memory: `free -h`
3. Try with a small test image first (100x100px)
4. Watch server logs for detailed error info

## Debug Logs
The server now shows:
- `📸 Image base64 length` - Size of image being processed
- `⚠️ Image too large` - Warning if image exceeds safe limits
- `💡 Tip: Resize images` - Recommendation for better performance

## Need Help?
- Check [TROUBLESHOOTING.md](./TROUBLESHOOTING.md)
- View Ollama logs: `journalctl -u ollama -f` (Linux)
- Monitor system resources: `htop` or `top`
