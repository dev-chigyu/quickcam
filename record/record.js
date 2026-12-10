// QuickCam record page: starts recording as soon as it opens.
// No preview element on purpose, to keep CPU/GPU load low.
(function () {
  "use strict";
  var S = window.QuickCamShared;
  var settings = S.loadSettings();

  var main = document.getElementById("main");
  var statusEl = document.getElementById("status");
  var timeEl = document.getElementById("time");
  var metaEl = document.getElementById("meta");
  var hintEl = document.getElementById("hint");

  var stream = null;
  var recorder = null;
  var state = "starting"; // starting | recording | stopping | done | error
  var startedAt = 0;
  var timer = null;
  var totalBytes = 0;
  var mimeType = "";
  var wakeLock = null;

  // Chunk storage: stream to OPFS when available so long recordings do not
  // pile up in RAM; fall back to an in-memory array.
  var memoryChunks = [];
  var opfs = null; // { handle, writable, name, chain }

  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("../sw.js").catch(function () {});
  }

  function setBadge(on) {
    try {
      if (on && navigator.setAppBadge) navigator.setAppBadge(1);
      if (!on && navigator.clearAppBadge) navigator.clearAppBadge();
    } catch (e) { /* badge is optional */ }
  }

  function requestWakeLock() {
    if (!("wakeLock" in navigator)) return;
    navigator.wakeLock.request("screen").then(function (lock) {
      wakeLock = lock;
    }).catch(function () {});
  }
  document.addEventListener("visibilitychange", function () {
    if (document.visibilityState === "visible" && state === "recording") {
      requestWakeLock();
    }
  });

  async function openChunkStore() {
    memoryChunks = [];
    opfs = null;
    try {
      if (navigator.storage && navigator.storage.getDirectory) {
        var dir = await navigator.storage.getDirectory();
        var name = "recording-" + Date.now() + ".part";
        var handle = await dir.getFileHandle(name, { create: true });
        var writable = await handle.createWritable();
        opfs = { dir: dir, handle: handle, writable: writable, name: name, chain: Promise.resolve() };
      }
    } catch (e) {
      opfs = null;
    }
  }

  function storeChunk(blob) {
    totalBytes += blob.size;
    if (opfs) {
      var writable = opfs.writable;
      opfs.chain = opfs.chain.then(function () { return writable.write(blob); })
        .catch(function () { /* surfaced at stop time via size check */ });
    } else {
      memoryChunks.push(blob);
    }
  }

  async function finishChunkStore() {
    if (opfs) {
      await opfs.chain;
      await opfs.writable.close();
      var file = await opfs.handle.getFile();
      var cleanup = function () {
        opfs.dir.removeEntry(opfs.name).catch(function () {});
      };
      return { blob: file, cleanup: cleanup };
    }
    return { blob: new Blob(memoryChunks, { type: mimeType }), cleanup: function () {} };
  }

  async function getStream() {
    var constraints = S.buildConstraints(settings);
    try {
      return await navigator.mediaDevices.getUserMedia(constraints);
    } catch (err) {
      // Saved camera may be gone (deviceId changed): retry by facing.
      if (settings.cameraId && (err.name === "OverconstrainedError" || err.name === "NotFoundError")) {
        var retry = S.mergeSettings(settings);
        retry.cameraId = "";
        return navigator.mediaDevices.getUserMedia(S.buildConstraints(retry));
      }
      // Mic denied/unavailable: keep the video, drop the audio.
      if (settings.audio && (err.name === "NotAllowedError" || err.name === "NotFoundError")) {
        var noAudio = S.mergeSettings(settings);
        noAudio.audio = false;
        var s = await navigator.mediaDevices.getUserMedia(S.buildConstraints(noAudio));
        metaEl.textContent = "マイクを使えないため、音声なしで録画しています。";
        return s;
      }
      throw err;
    }
  }

  function describeTrack() {
    var track = stream.getVideoTracks()[0];
    if (!track) return "";
    var t = track.getSettings ? track.getSettings() : {};
    var parts = [];
    if (track.label) parts.push(track.label);
    if (t.width && t.height) parts.push(t.width + "×" + t.height);
    if (t.frameRate) parts.push(Math.round(t.frameRate) + "fps");
    parts.push(S.extensionForMime(mimeType).toUpperCase());
    parts.push(stream.getAudioTracks().length ? "音声あり" : "音声なし");
    return parts.join(" ・ ");
  }

  async function start() {
    state = "starting";
    main.className = "record-main";
    statusEl.textContent = "カメラを起動中…";
    hintEl.textContent = "";
    totalBytes = 0;
    try {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        throw new Error("この環境ではカメラを使えません（HTTPSが必要です）。");
      }
      stream = await getStream();
      var hasAudio = stream.getAudioTracks().length > 0;
      mimeType = S.pickMimeType(function (m) {
        return window.MediaRecorder && MediaRecorder.isTypeSupported(m);
      }, hasAudio);

      await openChunkStore();

      var options = { videoBitsPerSecond: S.bitrateFor(settings) };
      if (mimeType) options.mimeType = mimeType;
      if (hasAudio) options.audioBitsPerSecond = 128000;
      recorder = new MediaRecorder(stream, options);
      if (!mimeType) mimeType = recorder.mimeType || "";
      recorder.ondataavailable = function (ev) {
        if (ev.data && ev.data.size > 0) storeChunk(ev.data);
      };
      recorder.onstop = onStopped;
      recorder.onerror = function () {
        showError("録画中にエラーが発生しました。");
      };
      recorder.start(1000);

      state = "recording";
      startedAt = Date.now();
      main.classList.add("recording");
      statusEl.textContent = "録画中";
      metaEl.textContent = describeTrack();
      hintEl.textContent = "画面をタップ（またはスペースキー）で停止して保存";
      setBadge(true);
      requestWakeLock();
      timer = setInterval(function () {
        timeEl.textContent = S.formatDuration(Date.now() - startedAt);
        metaEl.textContent = describeTrack() + " ・ " + S.formatBytes(totalBytes);
      }, 250);
    } catch (err) {
      showError(errorMessage(err));
    }
  }

  function errorMessage(err) {
    if (err && err.name === "NotAllowedError") {
      return "カメラの許可が必要です。アドレスバーのカメラアイコンから許可して、もう一度開いてください。";
    }
    if (err && err.name === "NotFoundError") return "カメラが見つかりませんでした。";
    if (err && err.name === "NotReadableError") {
      return "カメラを他のアプリが使用中かもしれません。閉じてからもう一度試してください。";
    }
    return "録画を開始できませんでした。" + (err && err.message ? "（" + err.message + "）" : "");
  }

  function showError(message) {
    state = "error";
    main.className = "record-main error";
    statusEl.textContent = "エラー";
    hintEl.textContent = message;
    setBadge(false);
  }

  function stop() {
    if (state !== "recording") return;
    state = "stopping";
    statusEl.textContent = "保存中…";
    hintEl.textContent = "";
    clearInterval(timer);
    try { recorder.stop(); } catch (e) { onStopped(); }
  }

  async function onStopped() {
    var duration = Date.now() - startedAt;
    if (stream) stream.getTracks().forEach(function (t) { t.stop(); });
    setBadge(false);
    if (wakeLock) { wakeLock.release().catch(function () {}); wakeLock = null; }
    try {
      var result = await finishChunkStore();
      var filename = S.makeFilename(settings.prefix, new Date(startedAt), mimeType);
      var url = URL.createObjectURL(result.blob);
      var a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(function () {
        URL.revokeObjectURL(url);
        result.cleanup();
      }, 60000);

      state = "done";
      main.className = "record-main done";
      statusEl.textContent = "保存しました";
      timeEl.textContent = S.formatDuration(duration);
      metaEl.textContent = filename + " ・ " + S.formatBytes(result.blob.size);
      hintEl.textContent = "ダウンロードフォルダに保存されています。";
      if (settings.autoClose) {
        setTimeout(function () { window.close(); }, 1200);
      }
    } catch (err) {
      showError("保存に失敗しました。" + (err && err.message ? "（" + err.message + "）" : ""));
    }
  }

  main.addEventListener("click", function (ev) {
    if (ev.target.closest("button")) return;
    if (state === "recording") stop();
  });
  document.getElementById("gear").addEventListener("click", function (ev) {
    ev.stopPropagation();
    if (state === "recording" &&
        !window.confirm("録画中です。設定を開くと録画は保存されずに終わります。開きますか？")) {
      ev.preventDefault();
    }
  });
  document.addEventListener("keydown", function (ev) {
    if (ev.repeat) return;
    if (ev.code === "Space" || ev.code === "Enter") {
      ev.preventDefault();
      if (state === "recording") stop();
    }
  });
  document.getElementById("again").addEventListener("click", function () {
    settings = S.loadSettings();
    timeEl.textContent = "0:00";
    start();
  });
  document.getElementById("toSettings").addEventListener("click", function () {
    location.href = "../settings/";
  });
  window.addEventListener("beforeunload", function (ev) {
    if (state === "recording") {
      ev.preventDefault();
      ev.returnValue = "";
    }
  });

  start();
})();
