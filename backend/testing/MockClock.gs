var MockClock = (function () {
  function freeze(isoOrDate) {
    TimeUtils.setMockNow(isoOrDate);
    return TimeUtils.nowIso();
  }

  function advanceMinutes(minutes) {
    var cur = TimeUtils.now();
    var next = TimeUtils.addMinutes(cur, minutes);
    TimeUtils.setMockNow(next);
    return TimeUtils.nowIso();
  }

  function reset() {
    TimeUtils.clearMockNow();
  }

  return {
    freeze: freeze,
    advanceMinutes: advanceMinutes,
    reset: reset
  };
})();
