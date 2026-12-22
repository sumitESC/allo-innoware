var NotificationRepository = (function () {
  var SHEET = "Notification_Outbox";
  var DLQ = "Dead_Letter_Log";

  function listAll() {
    return SpreadsheetRepository.readAllObjects(SHEET);
  }

  function findByEventKey(uniqueEventKey) {
    var all = listAll();
    for (var i = 0; i < all.length; i++) {
      if (String(all[i].Unique_Event_Key) === String(uniqueEventKey)) {
        return all[i];
      }
    }
    return null;
  }

  function findByNotificationId(notificationId) {
    var all = listAll();
    for (var i = 0; i < all.length; i++) {
      if (String(all[i].Notification_ID) === String(notificationId)) {
        return all[i];
      }
    }
    return null;
  }

  function listByCycleId(cycleId) {
    return listAll().filter(function (n) {
      return String(n.Cycle_ID) === String(cycleId);
    });
  }

  function insertNotification(obj) {
    return SpreadsheetRepository.appendObjects(SHEET, [obj]);
  }

  function updateByRow(rowIndex, patchObj) {
    return SpreadsheetRepository.updateRowByIndex(SHEET, rowIndex, patchObj);
  }

  function insertDeadLetter(entry) {
    return SpreadsheetRepository.appendObjects(DLQ, [entry]);
  }

  function listDeadLetters() {
    return SpreadsheetRepository.readAllObjects(DLQ);
  }

  return {
    listAll: listAll,
    findByEventKey: findByEventKey,
    findByNotificationId: findByNotificationId,
    listByCycleId: listByCycleId,
    insertNotification: insertNotification,
    updateByRow: updateByRow,
    insertDeadLetter: insertDeadLetter,
    listDeadLetters: listDeadLetters
  };
})();
