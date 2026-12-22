var UserRepository = (function () {
  var SHEET = "Users";

  function listAll() {
    return SpreadsheetRepository.readAllObjects(SHEET);
  }

  function listActive() {
    return listAll().filter(function (u) {
      var a = String(u.Active).toLowerCase();
      return a === "true" || a === "1" || a === "yes";
    });
  }

  function findByEmail(email) {
    if (!email) return null;
    var target = String(email).trim().toLowerCase();
    var all = listAll();
    for (var i = 0; i < all.length; i++) {
      if (String(all[i].Email || "").trim().toLowerCase() === target) {
        return all[i];
      }
    }
    return null;
  }

  function findById(userId) {
    if (!userId) return null;
    var all = listAll();
    for (var i = 0; i < all.length; i++) {
      if (String(all[i].User_ID) === String(userId)) {
        return all[i];
      }
    }
    return null;
  }

  function upsertUser(userObj) {
    return SpreadsheetRepository.upsertRowByKey(SHEET, "User_ID", userObj.User_ID, userObj);
  }

  return {
    listAll: listAll,
    listActive: listActive,
    findByEmail: findByEmail,
    findById: findById,
    upsertUser: upsertUser
  };
})();
