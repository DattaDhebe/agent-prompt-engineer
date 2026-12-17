'use strict';

if (typeof dispatchRule === 'function' && typeof dispatchReport !== 'undefined') {
  const el = id => document.getElementById('dispatch-' + id);
  const input = el('request');
  const names = { code: 'Code repair', extraction: 'Extraction', classification: 'Classification', writing: 'Writing' };
  const samples = {
    code: 'Fix this JS function so it adds the two numbers. Return only the corrected function.\nfunction total(a,b) { return a - b; }',
    extraction: dispatchTicket.request,
    classification: 'Classify this as billing, technical or sales. Choose only one label. Message: I was billed twice.',
    writing: 'Write a short message in 35 to 50 words thanking our team for planting an oak tree by the river last Monday.',
    missing: 'Return only a JSON object with the name and deadline from our earlier conversation.',
    mixed: 'Fix this JS function so it adds the two numbers. Return only the corrected function. Also draft an email about the bug.\nfunction total(a,b) { return a - b; }',
  };

  function preview() {
    const request = input.value;
    const current = dispatchRule(request);
    el('match').textContent = current ? names[current.topic] + ' · shorter instructions' :
      request.trim() ? 'Keep the original instructions' : 'Enter a request';
    el('hint').textContent = current?.hint ?? '';
    el('note').textContent = current ?
      'The experiment adds this reminder to a shared role. The original request and project rules stay intact.' :
      request.length > 8192 ? 'The selector skips requests over 8,192 characters.' : !request.trim() ? '' :
        request === samples.missing ? 'This task depends on an earlier conversation.' :
          request === samples.mixed ? 'This asks for more than one result.' :
            'The selector could not identify one supported task with enough confidence.';
    el('details').hidden = !current;
    el('evidence').hidden = request !== samples.extraction;
    for (const [name, example] of Object.entries(samples)) {
      el(name).setAttribute('aria-current', String(request === example));
    }
  }

  for (const [name, example] of Object.entries(samples)) {
    el(name).addEventListener('click', () => { input.value = example; preview(); });
  }
  el('clear').addEventListener('click', () => { input.value = ''; preview(); input.focus(); });
  input.addEventListener('input', preview);
  input.value = samples.extraction;
  el('base').textContent = commonReport.role;
  el('answer').textContent = JSON.stringify(dispatchTicket.expected, null, 2);
  const { before, after, attempts } = dispatchReport.results.observed.claude.extraction.selected;
  el('outcome').textContent = 'Claude Code passed ' + before + '/' + attempts + ' times with the original instructions and ' +
    after + '/' + attempts + ' with the shorter ones. This one ticket accounts for all three extra passes.';
  preview();

  const { audit } = dispatchReport;
  for (const [topic, name] of Object.entries(names)) {
    const { hits, eligible, wrong } = audit.fresh[topic];
    const row = newRow(el('counts'), name);
    row.insertCell().textContent = hits + '/' + eligible;
    row.insertCell().textContent = wrong;
    row.insertCell().textContent = audit.selected[topic] + '/8';
  }
  el('coverage').textContent = 'The selector recognized 17 of 64 eligible requests. It left all 64 controls alone. ' +
    'Only four of the 32 agent tasks received shorter instructions. Two Codex rounds were interrupted.';
}
