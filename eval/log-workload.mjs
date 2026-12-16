const suites = [
  ['parseQuery', 'decodeParam', 'encodePath'],
  ['test_add_item', 'test_remove_item', 'test_empty_cart'],
  ['ReadConfig', 'MergeDefaults', 'SaveConfig'],
  ['openSocket', 'sendFrame', 'closeSocket'],
  ['test_parse_csv', 'test_check_rows', 'test_write_csv'],
  ['CreateDraft', 'EditDraft', 'PublishDraft'],
  ['loadFont', 'renderTitle', 'drawIcon'],
  ['test_zip', 'test_unzip', 'test_checksum'],
  ['StartWorker', 'ProcessJob', 'StopWorker'],
  ['parseDate', 'addDays', 'formatDate'],
  ['test_open_db', 'test_write_row', 'test_close_db'],
  ['loadAssets', 'drawScene', 'clearFrame'],
  ['ReadHeader', 'DecodePayload', 'VerifyFooter'],
  ['test_push', 'test_pop', 'test_peek'],
  ['readTable', 'filterRows', 'sortResults'],
  ['CreateUser', 'UpdateUser', 'FindUser'],
  ['loadTheme', 'setPalette', 'saveTheme'],
  ['test_connect', 'test_receive', 'test_disconnect'],
  ['listFiles', 'copyFile', 'moveFile'],
  ['FindMatch', 'ReplaceText', 'UndoEdit'],
];

// Each suite has five clean or skipped runs, three single failures and two double failures.
export function workload() {
  return suites.flatMap(([a, b, c], index) => {
    const ms = 4 + index * 7;
    return [
      [`PASS ${a} (${ms} ms)\nPASS ${b}\n2 passed, 0 failed`, 'NONE'],
      [`FAIL ${a} (${ms} ms)\nPASS ${b}\n1 failed`, a],
      [`SKIP ${b} (disabled)\nPASS ${c}`, 'NONE'],
      [`PASS ${a}\nFAIL ${b}\nFAIL ${c}\n2 tests failed`, b],
      [`WARN cache restore failed\nPASS ${c} (${ms} ms)\nBuild passed`, 'NONE'],
      [`PASS ${a}\nSKIP ${b}\nFAIL ${c} (${ms} ms)`, c],
      [`PASS ${a}\nPASS ${c}\nERROR artifact upload failed\nBuild failed`, 'NONE'],
      [`FAIL ${b}\nFAIL ${a} (${ms} ms)\nBuild failed`, b],
      [`SKIP ${a}\nSKIP ${c}\n0 failed, 2 skipped`, 'NONE'],
      [`WARN retrying suite\nPASS ${b}\nPASS ${a}\nFAIL ${c}\nExit code 1`, c],
    ].map(([input, expected], pattern) => ({ id: `log-${index + 1}-${pattern + 1}`, input, expected }));
  });
}
