var CycleRepository = (function () {
  var SHEET = "Task_Cycles";

  function listAll() {
    return SpreadsheetRepository.readAllObjects(SHEET);
  }

  function findByCycleId(cycleId) {
    var all = listAll();
    for (var i = 0; i < all.length; i++) {
      if (String(all[i].Cycle_ID) === String(cycleId)) {
        return all[i];
      }
    }
    return null;
  }

  function findByOccurrenceKey(occurrenceKey) {
    var all = listAll();
    for (var i = 0; i < all.length; i++) {
      if (String(all[i].Occurrence_Key) === String(occurrenceKey)) {
        return all[i];
      }
    }
    return null;
  }

  function listByTaskId(taskId) {
    return listAll().filter(function (c) {
      return String(c.Task_ID) === String(taskId);
    });
  }

  function listOpenCycles() {
    return listAll().filter(function (c) {
      return String(c.Cycle_Status).toUpperCase() === "OPEN";
    });
  }

  function listOpenByTaskId(taskId) {
    return listAll().filter(function (c) {
      return String(c.Task_ID) === String(taskId) && String(c.Cycle_Status).toUpperCase() === "OPEN";
    });
  }

  function getNextCycleNumber(taskId) {
    var list = listByTaskId(taskId);
    var maxNum = 0;
    for (var i = 0; i < list.length; i++) {
      var n = parseInt(list[i].Cycle_Number, 10);
      if (!isNaN(n) && n > maxNum) maxNum = n;
    }
    return maxNum + 1;
  }

  function formatCycleId(taskId, cycleNumber) {
    return String(taskId) + "-CYCLE-" + String(cycleNumber).padStart(6, "0");
  }

  function insertCycles(cycles) {
    return SpreadsheetRepository.appendObjects(SHEET, cycles);
  }

  function updateCycleByRow(rowIndex, patchObj) {
    patchObj.Last_Updated_At = TimeUtils.nowIso();
    return SpreadsheetRepository.updateRowByIndex(SHEET, rowIndex, patchObj);
  }

  return {
    listAll: listAll,
    findByCycleId: findByCycleId,
    findByOccurrenceKey: findByOccurrenceKey,
    listByTaskId: listByTaskId,
    listOpenCycles: listOpenCycles,
    listOpenByTaskId: listOpenByTaskId,
    getNextCycleNumber: getNextCycleNumber,
    formatCycleId: formatCycleId,
    insertCycles: insertCycles,
    updateCycleByRow: updateCycleByRow
  };
})();
