#!/usr/bin/env node

/**
 * Test Ollama with actual image analysis
 * Usage: node test-image-analysis.mjs <path-to-image>
 */

import ollama from 'ollama';
import fs from 'fs';
import path from 'path';

const imagePath = process.argv[2];

if (!imagePath) {
  console.error('❌ Please provide an image path');
  console.error('Usage: node test-image-analysis.mjs <path-to-image>');
  process.exit(1);
}

if (!fs.existsSync(imagePath)) {
  console.error(`❌ File not found: ${imagePath}`);
  process.exit(1);
}

async function testImageAnalysis() {
  try {
    console.log('📸 Loading image:', imagePath);
    const imageBuffer = fs.readFileSync(imagePath);
    const imageBase64 = imageBuffer.toString('base64');
    const fileSizeKB = (imageBuffer.length / 1024).toFixed(2);
    
    console.log(`📏 File size: ${fileSizeKB}KB`);
    console.log(`📊 Base64 length: ${imageBase64.length} characters`);
   
    if (imageBuffer.length > 500 * 1024) {
      console.warn('⚠️  WARNING: Image is larger than 500KB, this might cause issues');
    }

    console.log('\n🧪 Testing with llava model...\n');

    const response = await ollama.chat({
      model: 'llava',
      messages: [{
        role: 'user',
        content: `You are a music mood analyzer. Look at this image and return ONLY a JSON object.

{
  "visual_summary": "what you see in one sentence",
  "mood": "emotional feeling",
  "energy": "low or medium or high",
  "genres": ["genre1", "genre2"],
  "search_queries": [
    {"query": "music search term", "weight": 1.0}
  ]
}`,
        images: [imageBase64]
      }],
      options: {
        temperature: 0.3,
        num_predict: 200,
        num_ctx: 2048,
      },
    });

    console.log('✅ Response received!\n');
    console.log('📝 Raw response:');
    console.log(response.message.content);
    console.log('\n');

    // Try to parse JSON
    try {
      const jsonStart = response.message.content.indexOf('{');
      const jsonEnd = response.message.content.lastIndexOf('}') + 1;
      const jsonString = response.message.content.substring(jsonStart, jsonEnd);
      const parsed = JSON.parse(jsonString);
      
      console.log('✅ Parsed JSON:');
      console.log(JSON.stringify(parsed, null, 2));
      console.log('\n🎉 Test successful!');
    } catch (parseError) {
      console.error('❌ Failed to parse JSON:', parseError.message);
    }

  } catch (error) {
    console.error('\n❌ Test failed!');
    console.error('Error:', error.message);
    
    if (error.message.includes('unexpectedly stopped')) {
      console.error('\n💡 SOLUTION:');
      console.error('   • Your image is too large for the available memory');
      console.error('   • Resize the image to 512x512 or smaller');
      console.error('   • Or compress it to under 200KB');
    }
    
    process.exit(1);
  }
}

testImageAnalysis();
