#!/usr/bin/env node

/**
 * Quick diagnostic script to test Ollama connectivity and model availability
 * Run with: node test-ollama.mjs
 */

import ollama from 'ollama';

async function testOllama() {
  console.log('🧪 Testing Ollama Connection...\n');

  try {
    // Test 1: List models
    console.log('1️⃣ Fetching available models...');
    const models = await ollama.list();
    console.log('✅ Models found:', models.models.map(m => m.name).join(', '));
    console.log('');

    // Test 2: Check specific models
    const visionModel = 'moondream';
    const textModel = 'llama3.2:1b';
    
    const hasVision = models.models.some(m => m.name.startsWith(visionModel));
    const hasText = models.models.some(m => m.name.startsWith(textModel));
    
    console.log(`2️⃣ Checking required models:`);
    console.log(`   Vision (${visionModel}): ${hasVision ? '✅' : '❌'}`);
    console.log(`   Text (${textModel}): ${hasText ? '✅' : '❌'}`);
    console.log('');

    if (!hasVision) {
      console.log('❌ Vision model not found! Run: ollama pull moondream');
      process.exit(1);
    }

    // Test 3: Try a simple vision test with a base64 image (1x1 red pixel)
    console.log('3️⃣ Testing vision model with sample image...');
    const testImage = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==';
    
    const response = await ollama.chat({
      model: visionModel,
      messages: [{
        role: 'user',
        content: 'Describe this image briefly in one sentence.',
        images: [testImage]
      }],
      options: {
        num_predict: 50,
      }
    });

    console.log('✅ Vision model response:', response.message.content);
    console.log('');

    console.log('🎉 All tests passed! Ollama is working correctly.');
    
  } catch (error) {
    console.error('❌ Test failed:', error.message);
    console.error('Error details:', error);
    process.exit(1);
  }
}

testOllama();
