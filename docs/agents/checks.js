'use strict';

if (typeof checkRules === 'function' && typeof commonReport !== 'undefined') {
  const get = id => document.getElementById('checks-' + id);
  const input = get('request');
  const names = { code: 'Code repair', classification: 'Classification', writing: 'Writing' };
  const samples = {
    code: 'Please fix the bug in this JavaScript function. It should return zero for an empty array of numbers and otherwise return the largest number. Return only the corrected function.\n\nfunction maxValue(nums) { return Math.max(...nums); }',
    classification: 'Choose one label for this support ticket from payments, bugs or other. Return just the label. I was charged twice.',
    writing: 'Write a short email to our volunteers thanking them for painting the benches. Use two sentences and mention the sunny weather.',
    extraction: 'Extract the name and city as a JSON object with keys name and city. Alex lives in Rome.',
    ambiguous: 'Can you fix the two functions using the log from the previous conversation?',
  };

  function preview() {
    const request = input.value;
    const check = checkRules(request);
    const empty = !request.trim();
    const title = check ? names[check.topic] + ' check' : empty ? 'Enter a request to preview a check' : 'No extra check';
    let note = '';
    if (request.length > 8192) note = 'The selector skips requests longer than 8,192 characters.';
    else if (request === samples.extraction) note = 'One incorrect match in the language test disabled the extraction check.';
    else if (request === samples.ambiguous) note = 'This request depends on a log from an earlier conversation.';
    else if (!check && !empty) note = 'The selector found no clear match for an enabled check.';

    // Announce changes to the selection without repeating it on every keystroke.
    for (const [id, value] of Object.entries({ match: title, hint: check?.hint ?? '', note })) {
      if (get(id).textContent !== value) get(id).textContent = value;
    }
    for (const [id, text] of Object.entries(samples)) {
      get(id).setAttribute('aria-current', String(request === text));
    }
  }

  get('base').textContent = commonReport.role;
  for (const [id, text] of Object.entries(samples)) {
    get(id).addEventListener('click', () => {
      input.value = text;
      preview();
    });
  }
  get('clear').addEventListener('click', () => {
    input.value = '';
    preview();
    input.focus();
  });
  input.addEventListener('input', preview);
  input.value = samples.code;
  preview();
}
