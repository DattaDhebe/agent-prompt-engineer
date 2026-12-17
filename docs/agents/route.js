'use strict';

// The primary comparison uses the same 4B model. Only the separate switch
// view accepts a relative price. Always start from the recorded equal rates.
const routeView = (() => {
  const panel = document.getElementById('route-info');
  const selector = document.getElementById('route-mode');
  const slider = document.getElementById('route-price');
  const switching = () => selector.value === 'switchModel';
  const confirming = () => selector.value === 'confirm';
  const firstLink = panel.querySelector('.heading a').href;
  const price = () => Number(slider.value);

  function show(active, agent) {
    panel.hidden = !active;
    if (!active) return;
    panel.querySelector('.heading a').href = confirming() ? firstLink.replace('/agent/route', '/agent/confirm') : firstLink;
    const follow = document.getElementById('route-follow');
    follow.hidden = agent !== 'claude' || switching();
    follow.textContent = (confirming() ? 'The follow-up uses 32 new tasks and the same instructions.' :
      'Choose “Same 4B model · new tasks” to see the follow-up.') +
      (routeReport.qualifies.claude && confirmReport.qualifies.claude ? ' All four workloads passed the cost and accuracy checks in both studies.' :
        ' The shorter role missed at least one required check. Keep the standard role.');
    if (!follow.hidden) {
      const { baseline, optimized } = confirmReport.results.observed.claude.writing;
      follow.textContent += ' Writing passes in the follow-up · ' + baseline.first + ' → ' +
        optimized.first + ' out of ' + baseline.attempts + '.';
    }
    document.getElementById('route-rates').hidden = !switching();
    document.getElementById('route-role').hidden = switching();
    document.getElementById('route-text').textContent = commonReport.role;
    document.getElementById('route-value').textContent = price() + '%';
    document.getElementById('route-description').textContent = switching() ?
      'Compare Qwen2.5 Coder 7B with Qwen3 4B Instruct using the standard instructions. A lower price cannot make up for a drop in first-attempt accuracy.' :
      'Both setups use Qwen3 4B Instruct. The shorter role replaces the standard instructions in a read-only test project. The project guide and user request stay intact.' +
      (agent === 'codex' ? ' Codex also reuses a folder path with a fresh, empty home on each turn. The results include both changes.' : '');
  }

  // Round price ceilings down so the displayed price never overpromises.
  const ceiling = limit => (Math.floor(limit.maxRateMultiplier * 1000) / 10).toFixed(1) + '%';
  function explain(report) {
    if (report.limit.status === 'undefined') return 'At least one setup had zero passes in a repeat. No reliable price ceiling.';
    if (report.limit.status === 'accuracy') return 'First-attempt accuracy dropped in at least one comparison. No price qualifies.';
    const scope = report.limit.limitingRepeat ? 'Repeat ' + report.limit.limitingRepeat : 'The pooled result';
    return scope + ' sets the 30% threshold. To save 30%, pay at most ' + ceiling(report.limit) +
      ' of the 7B rates. For 50% savings, pay at most ' + ceiling(report.stretch) + '.';
  }

  function annotate(panel, report, details) {
    const note = document.createElement('p');
    note.className = 'guide-note';
    const usage = row => [row.input, row.cacheRead, row.output].map(number).join(' / ');
    const original = switching() ? '7B' : 'Standard';
    const next = switching() ? '4B' : 'Shorter';
    panel.querySelector('tbody th').textContent = original;
    panel.querySelector('.repeats thead th:nth-child(2)').textContent = original;
    note.textContent = 'Passes gained ' + report.gained + ', lost ' + report.lost + '.';
    details.before(note);
    const tokens = document.createElement('p');
    tokens.className = 'guide-note';
    tokens.textContent = 'Fresh input / cache reads / output across all attempts, excluding warmup. ' +
      original + ' · ' + usage(report.baseline) + '. ' + next + ' · ' + usage(report.optimized) + '.';
    details.append(tokens);
    if (!switching()) return;
    const reason = explain(report);
    note.textContent += ' ' + reason;
    panel.querySelector('.reason').textContent = 'At ' + price() + '% of the 7B rates, ' +
      (report.clears50 ? 'the switch clears both price thresholds.' : report.clears30 ?
        'the switch clears the 30% threshold only.' : 'the switch clears neither threshold.') +
      ' Each threshold requires stable or higher first-pass accuracy across the pool and every repeat.';
  }

  return {
    show, annotate, switching, confirming,
    selectFollowUp() {
      controls.querySelector('input[value="claude"]').checked = true;
      selector.value = 'confirm';
    },
    dataset(agent) {
      const option = selector.querySelector('[value="confirm"]');
      option.hidden = option.disabled = agent !== 'claude';
      if (option.disabled && confirming()) selector.value = 'results';
      return [confirming() ? confirmReport.results : routeReport[selector.value], switching() ? '4B' : 'Shorter'];
    },
    scaled: report => switchPrice(report, price()),
    listen(render) {
      selector.addEventListener('change', render);
      slider.addEventListener('input', render);
    },
  };
})();
