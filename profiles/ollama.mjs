// The installed Qwen template doesn't render developer messages. This adapter
// is only for a local, first-turn Codex request with no other system channel.
// Never merge user/project content into the trusted application prefix.
export const codexContext = 12288;

export function needsAdapter(runtime) {
  return runtime.ollama === '0.40.22' && runtime.model === 'qwen2.5-coder:7b' &&
    runtime.digest === 'dae161e27b0e90dd1856c8bb3209201fd6736d8eb66298e75ed87571486f4364';
}

export function adaptCodex(packet) {
  const { input } = packet;
  const unsafe = () => { throw new Error('Unrecognized local Codex instruction layout. No inference sent.'); };
  if (!Array.isArray(input) || Object.hasOwn(packet, 'instructions') || Object.hasOwn(packet, 'system') ||
      packet.previous_response_id || packet.truncation && packet.truncation !== 'disabled') unsafe();
  const first = input.findIndex(item => item?.role === 'user');
  if (first < 1 || input.slice(first).some(item => item?.role !== 'user' || item.type !== 'message')) unsafe();
  const texts = [];
  for (const item of input.slice(0, first)) {
    if (item?.type !== 'message' || item.role !== 'developer' || !Array.isArray(item.content) ||
        !item.content.length || Object.keys(item).some(k => !['role', 'type', 'content', 'id'].includes(k))) unsafe();
    for (const part of item.content) {
      if (part?.type !== 'input_text' || typeof part.text !== 'string' || !part.text.trim() ||
          Object.keys(part).some(k => k !== 'type' && k !== 'text')) unsafe();
      texts.push(part.text);
    }
  }
  return { packet: { ...packet, instructions: texts.join('\n\n'), input: input.slice(first) }, parts: texts.length };
}
