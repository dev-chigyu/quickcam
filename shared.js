// QuickCam shared logic (settings, mime choice, filename, constraints).
// Loaded by the record page, the settings page, and the Node tests.
(function (global) {
  "use strict";

  var STORAGE_KEY = "quickcam-settings-v1";

  var DEFAULT_SETTINGS = {
    cameraId: "",          // exact deviceId; empty = auto by facing
    cameraLabel: "",
    facing: "environment", // "environment" (back) or "user" (front)
    resolution: "1280x720",
    fps: 30,
    audio: true,
    quality: "standard",   // low | standard | high
    prefix: "quickcam",
    autoClose: false       // close the record window after saving
  };

  var RESOLUTIONS = [
    { value: "640x480", label: "640 × 480 (軽い)" },
    { value: "1280x720", label: "1280 × 720 (おすすめ)" },
    { value: "1920x1080", label: "1920 × 1080 (重い)" },
    { value: "1280x960", label: "1280 × 960 (4:3)" }
  ];

  function mergeSettings(raw) {
    var out = {};
    var key;
    for (key in DEFAULT_SETTINGS) out[key] = DEFAULT_SETTINGS[key];
    if (raw && typeof raw === "object") {
      for (key in DEFAULT_SETTINGS) {
        if (raw[key] !== undefined && raw[key] !== null) out[key] = raw[key];
      }
    }
    if (out.facing !== "user") out.facing = "environment";
    if (["low", "standard", "high"].indexOf(out.quality) < 0) out.quality = "standard";
    out.fps = [15, 24, 30, 60].indexOf(Number(out.fps)) >= 0 ? Number(out.fps) : 30;
    out.audio = !!out.audio;
    out.autoClose = !!out.autoClose;
    out.prefix = String(out.prefix || "quickcam").replace(/[^\w\-]+/g, "_") || "quickcam";
    return out;
  }

  function loadSettings(storage) {
    try {
      var text = (storage || global.localStorage).getItem(STORAGE_KEY);
      return mergeSettings(text ? JSON.parse(text) : null);
    } catch (e) {
      return mergeSettings(null);
    }
  }

  function saveSettings(settings, storage) {
    var clean = mergeSettings(settings);
    (storage || global.localStorage).setItem(STORAGE_KEY, JSON.stringify(clean));
    return clean;
  }

  function parseResolution(value) {
    var m = /^(\d+)x(\d+)$/.exec(String(value || ""));
    if (!m) return { width: 1280, height: 720 };
    return { width: Number(m[1]), height: Number(m[2]) };
  }

  // MP4/H.264 first (hardware encode + wide compatibility), then VP8
  // (lighter than VP9 on low-end Chromebooks), VP9 last.
  var MIME_CANDIDATES = [
    "video/mp4;codecs=h264,aac",
    "video/mp4;codecs=h264",
    "video/mp4",
    "video/webm;codecs=vp8,opus",
    "video/webm;codecs=vp8",
    "video/webm;codecs=vp9,opus",
    "video/webm"
  ];

  function pickMimeType(isSupported, audio) {
    var list = MIME_CANDIDATES.filter(function (mime) {
      if (!audio && /aac|opus/.test(mime)) return false;
      return true;
    });
    for (var i = 0; i < list.length; i++) {
      try {
        if (isSupported(list[i])) return list[i];
      } catch (e) { /* keep trying */ }
    }
    return "";
  }

  function extensionForMime(mime) {
    if (/mp4/.test(mime || "")) return "mp4";
    if (/webm/.test(mime || "")) return "webm";
    return "webm";
  }

  function pad(n) { return (n < 10 ? "0" : "") + n; }

  function makeFilename(prefix, date, mime) {
    var stamp =
      date.getFullYear() + pad(date.getMonth() + 1) + pad(date.getDate()) +
      "_" + pad(date.getHours()) + pad(date.getMinutes()) + pad(date.getSeconds());
    return (prefix || "quickcam") + "_" + stamp + "." + extensionForMime(mime);
  }

  function bitrateFor(settings) {
    var res = parseResolution(settings.resolution);
    var factor = settings.quality === "low" ? 0.05
      : settings.quality === "high" ? 0.2 : 0.1;
    var bps = Math.round(res.width * res.height * settings.fps * factor);
    return Math.min(12000000, Math.max(500000, bps));
  }

  function buildConstraints(settings) {
    var res = parseResolution(settings.resolution);
    var video = {
      width: { ideal: res.width },
      height: { ideal: res.height },
      frameRate: { ideal: settings.fps, max: settings.fps }
    };
    if (settings.cameraId) {
      video.deviceId = { exact: settings.cameraId };
    } else {
      video.facingMode = { ideal: settings.facing };
    }
    return {
      video: video,
      audio: settings.audio
        ? { echoCancellation: false, noiseSuppression: false, autoGainControl: false }
        : false
    };
  }

  function formatDuration(ms) {
    var total = Math.floor(ms / 1000);
    var h = Math.floor(total / 3600);
    var m = Math.floor((total % 3600) / 60);
    var s = total % 60;
    return (h > 0 ? h + ":" + pad(m) : String(m)) + ":" + pad(s);
  }

  function formatBytes(bytes) {
    if (!bytes) return "0 B";
    var units = ["B", "KB", "MB", "GB"];
    var i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
    var value = bytes / Math.pow(1024, i);
    return (i === 0 ? value : value.toFixed(1)) + " " + units[i];
  }

  var api = {
    STORAGE_KEY: STORAGE_KEY,
    DEFAULT_SETTINGS: DEFAULT_SETTINGS,
    RESOLUTIONS: RESOLUTIONS,
    mergeSettings: mergeSettings,
    loadSettings: loadSettings,
    saveSettings: saveSettings,
    parseResolution: parseResolution,
    MIME_CANDIDATES: MIME_CANDIDATES,
    pickMimeType: pickMimeType,
    extensionForMime: extensionForMime,
    makeFilename: makeFilename,
    bitrateFor: bitrateFor,
    buildConstraints: buildConstraints,
    formatDuration: formatDuration,
    formatBytes: formatBytes
  };

  global.QuickCamShared = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
