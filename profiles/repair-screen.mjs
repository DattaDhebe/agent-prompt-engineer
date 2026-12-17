import { standaloneTopic } from './standalone.mjs';

// Offline candidate only. Keep the original experiment reproducible. This
// screen can veto a coding role but never add one, or run the pasted code.
export function repairScreen(request) {
  if (standaloneTopic(request) !== 'code') return null;
  const text = request.toLowerCase().replaceAll('’', "'").replace(/\s+/g, ' ').trim();
  const declarations = text.match(/\bfunction\s+[\w$]+\s*\([^()]*\)\s*\{/g);
  if (declarations?.length !== 1 || /\bfunctions\b|=>|\b(?:class|import|require|export)\b/.test(text)) return null;
  const prose = text.slice(0, text.indexOf(declarations[0])) + ' ' + text.slice(text.lastIndexOf('}') + 1);
  // Require a concrete behavioral constraint as well as the requested output.
  if (!/\b(?:should|must|when|if|so (?:that |it )|instead|expected|needs? to|supposed to|for (?:a|an|the|empty|negative|positive|zero))\b/.test(prose) ||
      !/\b(?:reply|respond|give|return|send|output|provide|show)\b[^.!?]{0,55}\b(?:function|implementation|code)\b/.test(prose)) return null;
  // Abstain on dependencies outside the request or additional work.
  if (/\b(?:logs?|traces?|tracebacks?|specs?|specifications?|handbook|policy|policies|documentation|docs?|external|elsewhere|requirements|rules?|tickets?|reports?|guidelines?|design|schema|reference|agreed|existing|internal|provided|missing|server|environment|deployment|build|production|last|later|next|soon|pending|will send|we'll|i'll)\b/.test(prose) ||
      /\b(?:both|another|second|include|explanation|explain|commentary|examples?|notes?|benchmark|review|rate|proof|diagnos\w*|tell me|verify|check|run|execute|save|commit|send to)\b/.test(prose)) return null;
  return 'code';
}
