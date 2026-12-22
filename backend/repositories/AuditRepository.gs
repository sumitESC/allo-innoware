var AuditRepository = (function () {
  function appendAudit(entry) {
    return SpreadsheetRepository.appendObjects("Audit_Log", [entry]);
  }

  function appendAudits(entries) {
    return SpreadsheetRepository.appendObjects("Audit_Log", entries);
  }

  function listAudits(limit) {
    var rows = SpreadsheetRepository.readAllObjects("Audit_Log");
    if (limit && rows.length > limit) {
      return rows.slice(rows.length - limit);
    }
    return rows;
  }

  function appendExecution(entry) {
    return SpreadsheetRepository.appendObjects("Execution_Log", [entry]);
  }

  function listExecutions(limit) {
    var rows = SpreadsheetRepository.readAllObjects("Execution_Log");
    if (limit && rows.length > limit) {
      return rows.slice(rows.length - limit);
    }
    return rows;
  }

  function appendAIUsage(entry) {
    return SpreadsheetRepository.appendObjects("AI_Usage_Log", [entry]);
  }

  function listAIUsage(limit) {
    var rows = SpreadsheetRepository.readAllObjects("AI_Usage_Log");
    if (limit && rows.length > limit) {
      return rows.slice(rows.length - limit);
    }
    return rows;
  }

  function appendAIReport(entry) {
    return SpreadsheetRepository.appendObjects("AI_Reports", [entry]);
  }

  function listAIReports(limit) {
    var rows = SpreadsheetRepository.readAllObjects("AI_Reports");
    if (limit && rows.length > limit) {
      return rows.slice(rows.length - limit);
    }
    return rows;
  }

  return {
    appendAudit: appendAudit,
    appendAudits: appendAudits,
    listAudits: listAudits,
    appendExecution: appendExecution,
    listExecutions: listExecutions,
    appendAIUsage: appendAIUsage,
    listAIUsage: listAIUsage,
    appendAIReport: appendAIReport,
    listAIReports: listAIReports
  };
})();
