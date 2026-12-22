const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");

const REQUIRED_FILES = [
  "appsscript.json",
  ".clasp.json",
  ".gitignore",
  "package.json",
  "backend/Main.gs",
  "backend/api/ApiController.gs",
  "backend/api/EmployeeApi.gs",
  "backend/api/ManagerApi.gs",
  "backend/api/TaskApi.gs",
  "backend/api/AIController.gs",
  "backend/api/AdminApi.gs",
  "backend/api/AssistantApi.gs",
  "backend/services/AuthService.gs",
  "backend/services/AssistantService.gs",
  "backend/services/TelemetryService.gs",
  "backend/services/ConfigService.gs",
  "backend/services/TimeUtils.gs",
  "backend/services/TaskService.gs",
  "backend/services/CycleService.gs",
  "backend/services/SubmissionService.gs",
  "backend/services/ManagerService.gs",
  "backend/services/SlaService.gs",
  "backend/services/EscalationService.gs",
  "backend/services/NotificationService.gs",
  "backend/services/AuditService.gs",
  "backend/services/ReportingService.gs",
  "backend/services/AIIntelligenceService.gs",
  "backend/services/EventService.gs",
  "backend/services/ExceptionService.gs",
  "backend/services/EvidenceService.gs",
  "backend/services/AnalyticsService.gs",
  "backend/repositories/SpreadsheetRepository.gs",
  "backend/repositories/TaskRepository.gs",
  "backend/repositories/UserRepository.gs",
  "backend/repositories/CycleRepository.gs",
  "backend/repositories/NotificationRepository.gs",
  "backend/repositories/AuditRepository.gs",
  "backend/security/AccessControl.gs",
  "backend/security/InputValidator.gs",
  "backend/security/HtmlSanitizer.gs",
  "backend/automation/Scheduler.gs",
  "backend/automation/TriggerManager.gs",
  "backend/automation/RecoveryService.gs",
  "backend/automation/HealthMonitor.gs",
  "backend/testing/MockClock.gs",
  "backend/testing/MockEmailProvider.gs",
  "backend/testing/MockAIProvider.gs",
  "backend/testing/TestHarness.gs",
  "backend/testing/EvaluatorSeed.gs",
  "cloudflare/wrangler.toml",
  "cloudflare/src/index.js",
  "cloudflare/src/auth.js",
  "cloudflare/src/router.js",
  "cloudflare/src/groq.js",
  "cloudflare/src/gemini.js",
  "cloudflare/src/huggingface.js",
  "cloudflare/src/validator.js",
  "cloudflare/src/fallback.js",
  "cloudflare/src/usage.js",
  "frontend/pages/employee.html",
  "frontend/pages/manager.html",
  "frontend/pages/ai-assistant.html",
  "frontend/pages/admin.html",
  "frontend/pages/guide.html",
  "frontend/components/navigation.html",
  "frontend/components/header-bar.html",
  "frontend/components/icons.html",
  "frontend/components/auth-modal.html",
  "frontend/components/chatbot-widget.html",
  "frontend/components/footer.html",
  "frontend/components/task-card.html",
  "frontend/components/status-badge.html",
  "frontend/components/notification-panel.html",
  "frontend/styles/global.css",
  "frontend/styles/employee.css",
  "frontend/styles/manager.css",
  "frontend/styles/dashboard.css",
  "frontend/scripts/app.js",
  "frontend/scripts/assistant-widget.js",
  "frontend/scripts/employee.js",
  "frontend/scripts/manager.js",
  "frontend/scripts/ai-assistant.js",
  "frontend/scripts/admin.js",
  "frontend/scripts/guide.js",
  "frontend/scripts/api-client.js",
  "frontend/scripts/ui-state.js"
];

function walk(dir) {
  if (!fs.existsSync(dir)) return [];
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...walk(p));
    else out.push(p);
  }
  return out;
}

function main() {
  const errors = [];

  for (const rel of REQUIRED_FILES) {
    if (!fs.existsSync(path.join(ROOT, rel))) {
      errors.push(`Missing required file: ${rel}`);
    }
  }

  const secretPatterns = [
    /gsk_[A-Za-z0-9]{20,}/,
    /AIza[0-9A-Za-z\-_]{20,}/,
    /hf_[A-Za-z0-9]{20,}/,
    /eyJhbGciOi[A-Za-z0-9\-_]{20,}/,
    /api\.groq\.com/i,
    /generativelanguage\.googleapis\.com/i
  ];

  for (const folder of ["frontend", "dist/gas"]) {
    for (const file of walk(path.join(ROOT, folder))) {
      if (file.includes("stitch_refs")) continue;
      if (/\.(png|jpg|jpeg|webp)$/i.test(file)) continue;
      const content = fs.readFileSync(file, "utf8");
      for (const pat of secretPatterns) {
        if (pat.test(content)) {
          errors.push(`Forbidden secret/direct-AI reference (${pat}) found in ${path.relative(ROOT, file)}`);
        }
      }
    }
  }

  const exampleEnvPath = path.join(ROOT, ".env.example");
  if (fs.existsSync(exampleEnvPath)) {
    const exContent = fs.readFileSync(exampleEnvPath, "utf8");
    for (const pat of [/gsk_[A-Za-z0-9]{10,}/, /AIza[0-9A-Za-z\-_]{10,}/, /hf_[A-Za-z0-9]{10,}/, /eyJhbGciOi[A-Za-z0-9\-_]{10,}/]) {
      if (pat.test(exContent)) {
        errors.push(`Live credential detected inside .env.example (${pat}); move secrets exclusively to .env.`);
      }
    }
  }

  for (const file of walk(path.join(ROOT, "backend"))) {
    const content = fs.readFileSync(file, "utf8");
    if (/\brequire\s*\(/.test(content) || /\bmodule\.exports\b/.test(content)) {
      errors.push(`Node-only syntax found in Apps Script file: ${path.relative(ROOT, file)}`);
    }
  }

  if (errors.length > 0) {
    console.error("VALIDATION FAILED:\n - " + errors.join("\n - "));
    process.exit(1);
  }

  console.log(`Validation PASSED (${REQUIRED_FILES.length} core files verified, 0 secret leaks, 0 Node-in-GAS issues).`);
}

main();
