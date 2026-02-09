#!/usr/bin/env node

/**
 * Simple image resize utility using canvas (no external deps needed)
 * Usage: node resize-image.mjs <input-image> <max-size>
 * Example: node resize-image.mjs photo.jpg 512
 */

import fs from 'fs';
import { createCanvas, loadImage } from 'canvas';

const inputPath = process.argv[2];
const maxSize = parseInt(process.argv[3]) || 512;

if (!inputPath) {
  console.error('Usage: node resize-image.mjs <input-image> [max-size]');
  console.error('Example: node resize-image.mjs photo.jpg 512');
  process.exit(1);
}

async function resizeImage() {
  try {
    console.log(`📸 Loading: ${inputPath}`);
    const image = await loadImage(inputPath);
    
    let width = image.width;
    let height = image.height;
    
    console.log(`📏 Original size: ${width}x${height}`);
    
    // Calculate new dimensions
    if (width > height) {
      if (width > maxSize) {
        height = Math.round((height * maxSize) / width);
        width = maxSize;
      }
    } else {
      if (height > maxSize) {
        width = Math.round((width * maxSize) / height);
        height = maxSize;
      }
    }
    
    console.log(`📐 Resized to: ${width}x${height}`);
    
    const canvas = createCanvas(width, height);
    const ctx = canvas.getContext('2d');
    ctx.drawImage(image, 0, 0, width, height);
    
    const outputPath = inputPath.replace(/\.(jpg|jpeg|png)$/i, '_resized.$1');
    const buffer = canvas.toBuffer('image/jpeg', { quality: 0.8 });
    fs.writeFileSync(outputPath, buffer);
    
    console.log(`✅ Saved to: ${outputPath}`);
    console.log(`💾 New size: ${(buffer.length / 1024).toFixed(2)}KB`);
    
  } catch (error) {
    if (error.code === 'MODULE_NOT_FOUND') {
      console.error('❌ canvas module not installed');
      console.error('💡 Install it with: npm install canvas');
      console.error('');
      console.error('OR use an online tool to resize your images to 512x512:');
      console.error('   • https://www.iloveimg.com/resize-image');
      console.error('   • https://imageresizer.com/');
    } else {
      console.error('❌ Error:', error.message);
    }
    process.exit(1);
  }
}

resizeImage();
