var TaskRepository = (function () {
  var SHEET = "Task_Master";

  function listAll() {
    return SpreadsheetRepository.readAllObjects(SHEET);
  }

  function listActive() {
    return listAll().filter(function (t) {
      var a = String(t.Active).toLowerCase();
      return a === "true" || a === "1" || a === "yes";
    });
  }

  function findById(taskId) {
    var all = listAll();
    for (var i = 0; i < all.length; i++) {
      if (String(all[i].Task_ID) === String(taskId)) {
        return all[i];
      }
    }
    return null;
  }

  function upsertTask(taskObj) {
    return SpreadsheetRepository.upsertRowByKey(SHEET, "Task_ID", taskObj.Task_ID, taskObj);
  }

  return {
    listAll: listAll,
    listActive: listActive,
    findById: findById,
    upsertTask: upsertTask
  };
})();
