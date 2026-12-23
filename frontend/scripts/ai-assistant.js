window.AIAssistantView = (function () {
  var _reports = [];

  function init() {
    var cached = AlloApiClient.readCache ? AlloApiClient.readCache("ai_prov") : null;
    if (cached) applyProviderStatus(cached);
    loadRecentReports();
  }

  function applyProviderStatus(d) {
    if (d.user) {
      AlloApp.hydrateTopBar(d.user, { testMode: d.testMode !== false, timezone: d.timezone || "Asia/Kolkata" });
    }
    _reports = d.recentReports || [];
    var list = document.getElementById("recentAIReportsList");
    if (!list) return;
    if (_reports.length === 0) {
      list.innerHTML = '<div class="field-hint">No reports saved yet.</div>';
      return;
    }
    list.innerHTML = _reports.slice(0, 6).map(function (r, idx) {
      return (
        '<button type="button" class="quick-prompt-btn" onclick="AIAssistantView.viewSavedReport(' + idx + ')">' +
        '<div><div style="font-weight:600;font-size:12px;">' + AlloUiState.escapeHtml(r.Report_Type.replace("_", " ")) + "</div>" +
        '<div class="mono" style="font-size:11px;color:var(--text-secondary);">' + AlloUiState.escapeHtml(AlloUiState.formatShortDate(r.Generated_At)) + "</div></div>" +
        '<span class="badge">' + AlloUiState.escapeHtml(r.Provider) + "</span>" +
        "</button>"
      );
    }).join("");
  }

  function loadRecentReports() {
    AlloApiClient.invoke("apiGetAIProviderStatus", {})
      .then(function (res) {
        var d = res.data || {};
        if (AlloApiClient.writeCache) AlloApiClient.writeCache("ai_prov", d);
        applyProviderStatus(d);
      })
      .catch(function () {});
  }

  function viewSavedReport(idx) {
    var r = _reports[idx];
    if (!r) return;
    appendResponseCard({
      provider: r.Provider,
      model: r.Model,
      text: r.AI_Summary,
      structured_data: {
        summary: r.AI_Summary,
        patterns_or_risks: safeParseArray(r.Identified_Risks),
        recommendations: safeParseArray(r.Recommendations),
        referenced_ids: []
      }
    });
  }

  function safeParseArray(val) {
    if (Array.isArray(val)) return val;
    try {
      var parsed = JSON.parse(val || "[]");
      return Array.isArray(parsed) ? parsed : [];
    } catch (_e) {
      return [];
    }
  }

  function appendUserBubble(text) {
    var stream = document.getElementById("aiMessageStream");
    var div = document.createElement("div");
    div.className = "msg-user";
    div.textContent = text;
    stream.appendChild(div);
    stream.scrollTop = stream.scrollHeight;
  }

  function appendResponseCard(resp) {
    var stream = document.getElementById("aiMessageStream");
    var card = document.createElement("div");
    card.className = "msg-assistant";

    var sd = resp.structured_data || {};
    var facts = (sd.observed_facts || []).map(function (f) { return "<li>" + AlloUiState.escapeHtml(f) + "</li>"; }).join("");
    var risks = (sd.patterns_or_risks || []).map(function (r) { return "<li>" + AlloUiState.escapeHtml(r) + "</li>"; }).join("");
    var recs = (sd.recommendations || []).map(function (c) { return "<li>" + AlloUiState.escapeHtml(c) + "</li>"; }).join("");
    var refs = (sd.referenced_ids || []).map(function (id) { return '<span class="badge badge-orange mono">' + AlloUiState.escapeHtml(id) + "</span>"; }).join(" ");

    var usage = resp.usage || {};
    var tokenLabel = usage.total_tokens ? (usage.total_tokens + " tokens") : "";
    var engineMeta = [resp.provider, resp.model, resp.latency_ms ? (resp.latency_ms + " ms") : "", tokenLabel].filter(Boolean).join(" · ");

    card.innerHTML =
      '<h4>Summary</h4><p style="margin:0 0 10px;">' + AlloUiState.escapeHtml(resp.text || sd.summary || "") + "</p>" +
      (facts ? "<h4>Recorded Facts</h4><ul>" + facts + "</ul>" : "") +
      (risks ? "<h4>Observations &amp; Risks</h4><ul>" + risks + "</ul>" : "") +
      (recs ? "<h4>Suggested Next Steps</h4><ul>" + recs + "</ul>" : "") +
      (refs ? '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px;">' + refs + "</div>" : "") +
      (engineMeta ? '<div class="msg-meta"><span>' + AlloUiState.escapeHtml(engineMeta) + "</span><span>Advisory only</span></div>" : "");

    stream.appendChild(card);
    stream.scrollTop = stream.scrollHeight;
  }

  function askQuestion(questionText, btnEl) {
    var q = String(questionText || document.getElementById("aiQuestionInput").value || "").trim();
    if (!q) return;
    document.getElementById("aiQuestionInput").value = "";
    appendUserBubble(q);

    var sendBtn = btnEl || document.getElementById("btnAskAI");
    AlloApiClient.invoke("apiAskManagerAssistant", { question: q }, { buttonEl: sendBtn, loadingText: "Loading..." })
      .then(function (res) {
        appendResponseCard(res.data || {});
      })
      .catch(function (err) {
        AlloUiState.showNotice("Unable to complete request: " + err.message, "error");
      });
  }

  function generateReport(kind, btnEl) {
    var method = kind === "WEEKLY" ? "apiGenerateWeeklyReport" : "apiGenerateDailyReport";
    appendUserBubble(kind === "WEEKLY" ? "Weekly Operations Report" : "Daily Operations Report");
    AlloApiClient.invoke(method, {}, { buttonEl: btnEl, loadingText: "Generating..." })
      .then(function (res) {
        var gw = (res.data && res.data.gatewayResponse) || {};
        appendResponseCard(gw);
        loadRecentReports();
      })
      .catch(function (err) {
        AlloUiState.showNotice("Report generation failed: " + err.message, "error");
      });
  }

  return {
    init: init,
    askQuestion: askQuestion,
    generateReport: generateReport,
    viewSavedReport: viewSavedReport
  };
})();
