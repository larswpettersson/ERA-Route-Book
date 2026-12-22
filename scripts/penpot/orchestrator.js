/**
 * Penpot MCP execute_code — file-aware sync orchestrator.
 * Connect the target Penpot file first.
 * Requires import-payload.js pasted before this file.
 */
(function orchestrate() {
  var file = penpot.currentFile && penpot.currentFile.name;
  var report = { file: file, steps: [] };

  if (typeof importFromJson === "function") {
    report.import = importFromJson();
    report.steps.push("import-from-json");
  } else if (typeof DESIGN_TOKEN_SETS !== "undefined") {
    report.steps.push("paste import-from-json.js after import-payload.js");
  } else {
    return {
      error: "Paste scripts/penpot/generated/import-payload.js then import-from-json.js",
    };
  }

  report.next = "Run validate.js. Deactivate/delete legacy sets (Global, duplicate mode/*). If the file is a shared library: File → Publish.";

  report.pages = penpotUtils.getPages().map(function (p) { return p.name; });
  return report;
})();
