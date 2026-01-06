import { BedrockRuntimeClient, InvokeModelCommand } from '@aws-sdk/client-bedrock-runtime';

const region = process.env.AWS_REGION;
const modelId = process.env.BEDROCK_MODEL_ID;

if (!region) {
  console.warn('⚠️ AWS_REGION is not set (Bedrock calls will fail until set).');
}
if (!modelId) {
  console.warn('⚠️ BEDROCK_MODEL_ID is not set (Bedrock calls will fail until set).');
}

const client = new BedrockRuntimeClient({ region });

export async function bedrockSummarize(userPrompt) {
  if (!region) throw new Error('AWS_REGION is required');
  if (!modelId) throw new Error('BEDROCK_MODEL_ID is required');

  // Determine format based on model ID
  const modelIdLower = modelId.toLowerCase();
  
  // Detect model type
  const isMetaLlama = /meta\.llama|llama/.test(modelIdLower);
  const isOldClaude = /claude-v1/.test(modelIdLower) || /claude-v2/.test(modelIdLower) || 
                      /anthropic\.claude-v1/.test(modelIdLower) || /anthropic\.claude-v2/.test(modelIdLower);
  const isClaude3 = /claude-3/.test(modelIdLower) || /claude-v3/.test(modelIdLower);
  
  // Log for debugging
  console.log(`[Bedrock] Model: ${modelId}, Type: ${isMetaLlama ? 'Meta Llama' : isClaude3 ? 'Claude 3' : isOldClaude ? 'Claude v1/v2' : 'Unknown'}`);
  
  let body;

  if (isMetaLlama) {
    // Meta Llama models use simple prompt format
    body = JSON.stringify({
      prompt: userPrompt,
      max_gen_len: 700,
      temperature: 0.2,
    });
  } else if (isClaude3) {
    // Claude 3 Messages API format
    body = JSON.stringify({
      anthropic_version: "bedrock-2023-05-31",
      max_tokens: 700,
      temperature: 0.2,
      messages: [
        { role: "user", content: [{ type: "text", text: userPrompt }] }
      ]
    });
  } else if (isOldClaude) {
    // Older Claude models (v1, v2) use prompt format
    body = JSON.stringify({
      prompt: `\n\nHuman: ${userPrompt}\n\nAssistant:`,
      max_tokens_to_sample: 700,
      temperature: 0.2,
    });
  } else {
    // Default: try Meta Llama format (simple prompt)
    console.warn(`⚠️ Unknown model type for ${modelId}, trying Meta Llama format`);
    body = JSON.stringify({
      prompt: userPrompt,
      max_gen_len: 700,
      temperature: 0.2,
    });
  }

  const cmd = new InvokeModelCommand({
    modelId,
    contentType: 'application/json',
    accept: 'application/json',
    body
  });

  const resp = await client.send(cmd);
  const json = JSON.parse(new TextDecoder().decode(resp.body));

  // Handle different response formats
  let text;
  if (isMetaLlama) {
    // Meta Llama response: { generation: '...' }
    text = json?.generation;
  } else if (isClaude3) {
    // Claude 3 Messages API response: { content: [{type:'text', text:'...'}], ... }
    text = json?.content?.map(c => c?.text).filter(Boolean).join('\n');
  } else if (isOldClaude) {
    // Older Claude prompt format response: { completion: '...' }
    text = json?.completion;
  } else {
    // Try common response fields
    text = json?.generation || json?.completion || json?.content?.map(c => c?.text).filter(Boolean).join('\n');
  }

  // Fallback if neither format matches
  if (!text) {
    text = JSON.stringify(json).slice(0, 2000);
  }

  return (text || '').trim();
}
