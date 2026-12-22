var AccessControl = (function () {
  var ROLES = {
    EMPLOYEE: "EMPLOYEE",
    MANAGER: "MANAGER",
    LEADERSHIP: "LEADERSHIP",
    ADMIN: "ADMIN",
    REVIEWER: "REVIEWER"
  };

  var PERMISSIONS = {
    EMPLOYEE: ["VIEW_OWN_TASKS", "SUBMIT_OWN_TASK", "VIEW_OWN_HISTORY", "ASK_AI_OWN_SCOPE"],
    MANAGER: [
      "VIEW_OWN_TASKS", "SUBMIT_OWN_TASK", "VIEW_OWN_HISTORY",
      "VIEW_TEAM_DASHBOARD", "VIEW_PENDING_REVIEWS", "ACKNOWLEDGE_ISSUE",
      "VIEW_ESCALATION_HISTORY", "ASK_AI_TEAM_SCOPE", "GENERATE_AI_REPORT"
    ],
    LEADERSHIP: [
      "VIEW_TEAM_DASHBOARD", "VIEW_ESCALATION_HISTORY",
      "ASK_AI_ORG_SCOPE", "GENERATE_AI_REPORT"
    ],
    REVIEWER: [
      "VIEW_TEAM_DASHBOARD", "VIEW_ESCALATION_HISTORY", "VIEW_SYSTEM_HEALTH"
    ],
    ADMIN: [
      "VIEW_OWN_TASKS", "SUBMIT_OWN_TASK", "VIEW_OWN_HISTORY",
      "VIEW_TEAM_DASHBOARD", "VIEW_PENDING_REVIEWS", "ACKNOWLEDGE_ISSUE",
      "VIEW_ESCALATION_HISTORY", "VIEW_SYSTEM_HEALTH", "MANAGE_CONFIG",
      "RUN_TESTS", "RUN_SCHEDULER", "RECONCILE_NOTIFICATIONS",
      "MANAGE_BACKUPS", "ASK_AI_ORG_SCOPE", "GENERATE_AI_REPORT", "TEST_AI_PROVIDERS"
    ]
  };

  function getPermissionsForRole(role) {
    return PERMISSIONS[String(role || "").toUpperCase()] || [];
  }

  function hasPermission(user, perm) {
    if (!user || !user.active) return false;
    var perms = getPermissionsForRole(user.role);
    return perms.indexOf(perm) !== -1;
  }

  function requirePermission(user, perm) {
    if (!user || !user.verified) {
      throw new Error("AUTH_REQUIRED: Active Google identity could not be verified. Failing closed.");
    }
    if (!user.active) {
      throw new Error("AUTH_INACTIVE: User account is inactive.");
    }
    if (!hasPermission(user, perm)) {
      throw new Error("FORBIDDEN: Role " + user.role + " lacks permission " + perm + ".");
    }
  }

  function canAccessCycleAsEmployee(user, cycle) {
    if (!user || !cycle) return false;
    if (user.role === ROLES.ADMIN) return true;
    return (
      String(cycle.Assigned_Employee_ID) === String(user.userId) ||
      String(cycle.Assigned_Employee_Email).toLowerCase() === String(user.email).toLowerCase()
    );
  }

  function canManageCycle(user, cycle, task) {
    if (!user || !cycle) return false;
    if (user.role === ROLES.ADMIN || user.role === ROLES.LEADERSHIP) return true;
    if (user.role !== ROLES.MANAGER) return false;
    var mgrEmail = (task && task.Manager_Email ? task.Manager_Email : "").toLowerCase();
    var mgrId = task && task.Manager_ID ? String(task.Manager_ID) : "";
    if (mgrEmail && mgrEmail === String(user.email).toLowerCase()) return true;
    if (mgrId && mgrId === String(user.userId)) return true;
    var emp = UserRepository.findByEmail(cycle.Assigned_Employee_Email);
    if (emp && (String(emp.Manager_ID) === String(user.userId) || String(emp.Manager_Email).toLowerCase() === String(user.email).toLowerCase())) {
      return true;
    }
    return false;
  }

  return {
    ROLES: ROLES,
    getPermissionsForRole: getPermissionsForRole,
    hasPermission: hasPermission,
    requirePermission: requirePermission,
    canAccessCycleAsEmployee: canAccessCycleAsEmployee,
    canManageCycle: canManageCycle
  };
})();
