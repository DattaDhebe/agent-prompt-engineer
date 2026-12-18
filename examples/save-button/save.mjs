// Fix the Save button so a double-click sends just one request.
// Let me retry if saving fails. Run "node check.mjs" to verify the fix.

// Each button has its own handler. send(text) returns a promise.
// A save should pass the server's result or error back to the caller.
export function createSaveButton(send) {
  return async function save(text) {
    return send(text);
  };
}
