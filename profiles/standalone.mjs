import { briefTopic } from './brief.mjs';

// An instruction can be the subject of a request or one of several
// deliverables. Keep the normal client for these and for missing context.
const outside = [
  /\b(?:(?:last|earlier|previous|prior) (?:time|message|reply|prompt|thread|task|week|chat|request|code|file|one|example|version|conversation|turn|email|discussion|draft|session|doc|note|rules|response|function)|elsewhere|other (?:session|chat|message)|shared|attachment|screenshot|same (?:one|format|way|thing)|as you (?:did|said|know|suggested)|we (?:spoke|made|wrote|agreed|discussed)|you (?:saw|gave|have|know|read|suggested)|what we|old version|the rest of|rest of the|history|yesterday's (?:version|email|chat|example|meeting)|context|just sent|here before)\b/,
  /\b(?:quote|phrase|line says|wording of|this question|example|sample|template|copied|in (?:a|the|our|my) log|transcript|training (?:material|prompt|data)|fictional|hypothetical|appears in|says to|asked me|told me|sent me|meaning|mean by|recording|someone (?:said|sent|asked)|for later|no action|for reference|don't (?:do|act)|undecided|whether|unsure|why|how (?:do|would|should|can)|can i|should i|what does|is it|is this|does this|not (?:yet|now))\b/,
  /\b(?:also|next (?:step|task|request)|then (?:generate|draft|fix|save|provide|summari[sz]e|classify|produce|write|list|give|email|send)|separate|secondly|both (?:a|the)|two (?:tasks|things|parts|versions|different|outputs)|as well|additional|extra (?:task|request)|besides|follow[- ]?up|alternatives?|an explanation|your explanation|reasoning|rationale|steps? to|tests?|assertions?|test cases?|unit testing|show your|justify|walk me|pseudocode)\b/,
  /\b(?:apply (?:the|your|a|this) (?:fix|patch|edit|change)|execute|deploy|push (?:it|to|the)|download|post it|send it|edit|publish|install|open (?:the|my|our|a) (?:file|project|email|link|editor)|look up|check out|read from|search|browse|fetch|update (?:my|our|the)|save|inspect|run (?:the|it|this|my|our|a|npm|node|python|make)|command|in (?:my|our|the) (?:project|editor)|pull (?:request|from (?:the|my) (?:repo|site|database))|npm|test runner|path|url|inbox|database|spreadsheet|on my|source tree)\b|(?:^|\s)(?:[./\\]+|[a-z]:\\)\w+[/\\]|\w+\.(?:js|py|ts|md|jsx|txt|csv|log|json)\b/,
  /\b(?:and|or|but|plus)\s+(?:please\s+)?(?:add|append|send|produce|create|include (?:a|an|one|two)|give|tell|return a|propose|generate|print|show|change|fix|format|provide|say|report|make|turn|convert|draw|design|supply|outline|recommend|suggest|list|craft)\b/,
  /(?:^|\n)\s*(?:["'“‘]|[-*]\s+|\d+[.)]\s+)|["'“‘]\s*(?:please\s+)?(?:fix|write|draft|return|classify|extract|choose|repair|give|produce|label|convert|reply|compose|send|output|respond|create)\b/,
];

export function standaloneTopic(request) {
  const topic = briefTopic(request);
  if (!topic) return null;
  const text = request.toLowerCase().replaceAll('’', "'").trim();
  if (outside.some(re => re.test(text)) || /(?:\b(?:this|that|them|it|these|below|following|above|here)|:)\s*[.!?:]*$/.test(text)) return null;
  return topic;
}
