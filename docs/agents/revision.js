'use strict';

const revisionView = (() => {
  const el = name => document.getElementById('revision-' + name);
  const mode = el('mode');
  const title = el('title').textContent;
  const link = el('link').href;
  const names = { code: 'Code', writing: 'Writing' };
  const labels = { attempts: 'attempts per setup', original: 'standard passes', short: 'short passes' };
  const inputs = {};
  const drafts = {};
  let agent;
  let study;

  function dataset(next) {
    if (study !== next) {
      study = next;
      mode.value = 'results';
      agent = undefined;
    }
    return [study[mode.value], mode.value === 'prior' ? 'Short' : 'Revised'];
  }

  function preview() {
    const counts = {};
    let valid = true;
    for (const topic of Object.keys(names)) {
      const values = {};
      for (const [key, field] of Object.entries(inputs[topic])) {
        const n = field.valueAsNumber;
        values[key] = n;
        const ok = Number.isSafeInteger(n) && n >= (key === 'attempts' ? 12 : 0) &&
          (key === 'attempts' || n <= values.attempts);
        field.setAttribute('aria-invalid', String(!ok));
        valid &&= ok;
      }
      counts[topic] = values;
    }
    el('output').textContent = valid ?
      (revisionRule(counts)?.suffix ?? 'No reminder selected. Both short-role scores held steady or improved and had at least one pass.') :
      'Use whole numbers, at least 12 attempts per task type and no more passes than attempts.';
  }

  function load(counts) {
    if (!inputs.code) {
      for (const [topic, name] of Object.entries(names)) {
        const tr = newRow(el('counts'), name);
        inputs[topic] = {};
        for (const [key, label] of Object.entries(labels)) {
          const field = document.createElement('input');
          field.type = 'number';
          field.min = key === 'attempts' ? '12' : '0';
          field.inputMode = 'numeric';
          field.autocomplete = 'off';
          field.setAttribute('aria-label', name + ' ' + label);
          field.addEventListener('input', () => {
            drafts[agent][topic][key] = field.value;
            preview();
          });
          tr.insertCell().append(field);
          inputs[topic][key] = field;
        }
      }
    }
    drafts[agent] = { code: { ...counts.code }, writing: { ...counts.writing } };
    for (const [topic, row] of Object.entries(inputs)) {
      for (const [key, field] of Object.entries(row)) field.value = counts[topic][key];
    }
    preview();
  }

  function description(reports) {
    if (study === leanReport && mode.value === 'change') {
      const passes = ({ baseline, optimized }) => baseline.first + ' → ' + optimized.first;
      return 'Only the repair reminder changed. First passes on other tasks · Extraction ' +
        passes(reports.extraction) + ' · Classification ' + passes(reports.classification) +
        ' · Writing ' + passes(reports.writing) + '.';
    }
    if (mode.value === 'change') return 'The two short roles differ only by the reminder shown here. This comparison isolates the feedback step.';
    const path = agent === 'codex' ? ' Both shorter setups use a stable path to a fresh, empty Codex home.' : '';
    if (study === leanReport && mode.value === 'results') {
      return 'The main comparison tests the shorter role and the repair reminder together.' + path;
    }
    return (mode.value === 'prior' ? 'This comparison tests the original short role without feedback.' :
      'This is the main comparison. The revised role includes the reminder on every request.') + path;
  }

  function totals(reports) {
    const body = el('totals');
    body.replaceChildren();
    for (const arm of ['baseline', 'optimized']) {
      const row = newRow(body, arm === 'baseline' ? (mode.value === 'change' ? 'Short' : 'Standard') :
        (mode.value === 'prior' ? 'Short' : 'Revised'));
      const runs = Object.values(reports).map(r => r[arm]);
      const sum = key => runs.reduce((n, t) => n + t[key], 0);
      const count = sum('success');
      row.insertCell().textContent = count + '/' + sum('attempts');
      const tokens = sum('input') + sum('cacheRead') + sum('cacheWrite') + sum('output');
      row.insertCell().textContent = Number.isFinite(tokens) ? tokens.toLocaleString('en-US') : 'Unknown';
      // Every workload has the same mean warmup and the same declared volume.
      const spend = sum('variableCost') + runs[0].setup * sum('attempts') / Object.values(reports)[0].uses;
      row.insertCell().textContent = Number.isFinite(spend) ? dollars(count ? spend / count : null) : 'Unknown';
    }
  }

  function show(active, next, reports) {
    el('info').hidden = !active;
    if (!active) return;
    const lean = study === leanReport;
    el('title').textContent = lean ? 'Did one code repair reminder help?' : title;
    el('link').href = lean ? link.replace('/agent/revision', '/agent/lean') : link;
    el('preview').hidden = lean;
    const { suffix, counts } = study.revisions[next];
    if (agent !== next) {
      agent = next;
      if (!lean) load(drafts[agent] ?? counts);
    }
    el('description').textContent = description(reports);
    totals(reports);
    el('addition').textContent = suffix;
    el('base').textContent = commonReport.role;
    const score = t => t.original + ' → ' + t.short + ' of ' + t.attempts;
    el('status').textContent = lean ?
      'The revised role kept only the conditional code repair reminder from the feedback study. ' +
      'Both agents saw it on every task. Short → Revised isolates its effect on all four workloads.' :
      'Earlier scores with standard → short instructions were ' +
      score(counts.code) + ' on code and ' + score(counts.writing) + ' on writing.';
  }

  function annotate(panel, report, details) {
    const first = mode.value === 'change' ? 'Short' : 'Standard';
    panel.querySelector('tbody th').textContent = first;
    panel.querySelector('.repeats thead th:nth-child(2)').textContent = first;
    const note = document.createElement('p');
    note.className = 'guide-note';
    note.textContent = report.interruption ? 'All attempts count. Missing usage prevents a cost comparison.' :
      'Matched attempts · ' + report.gained + ' passes gained, ' + report.lost + ' lost.';
    details.before(note);
  }

  function decision(name, count) {
    if (mode.value !== 'results') return name + ' · Diagnostic comparison. Choose Standard → Revised to see the main result.';
    const counts = study.metering[agent];
    const exits = counts['metered-exit'] + counts['unknown-exit'];
    return name + ' · ' + count + ' of 4 workloads passed at both prices. ' +
      (study.qualifies[agent] ? 'Repeat independently before use.' : 'Keep the standard role.') +
      (exits ? ' Client exits across all three setups · ' + exits + ' total, ' + counts['unknown-exit'] + ' with unknown usage.' : '');
  }

  el('reset').addEventListener('click', () => load(revisionReport.revisions[agent].counts));
  return {
    show, annotate, decision, dataset, diagnostic: () => mode.value !== 'results',
    listen: render => mode.addEventListener('change', render),
  };
})();
