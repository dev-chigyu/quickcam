// QuickCam settings page. Saves to localStorage (shared with record page).
(function () {
  "use strict";
  var S = window.QuickCamShared;
  var settings = S.loadSettings();

  var els = {};
  ["camera", "cameraNote", "loadCameras", "facing", "resolution", "fps",
   "quality", "audio", "prefix", "prefixExample", "autoClose",
   "preview", "previewBtn", "previewNote", "saved"].forEach(function (id) {
    els[id] = document.getElementById(id);
  });

  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("../sw.js").catch(function () {});
  }

  S.RESOLUTIONS.forEach(function (r) {
    var opt = document.createElement("option");
    opt.value = r.value;
    opt.textContent = r.label;
    els.resolution.appendChild(opt);
  });

  var previewStream = null;

  function reflect() {
    els.facing.value = settings.facing;
    els.resolution.value = settings.resolution;
    els.fps.value = String(settings.fps);
    els.quality.value = settings.quality;
    els.audio.checked = settings.audio;
    els.prefix.value = settings.prefix;
    els.autoClose.checked = settings.autoClose;
    els.prefixExample.textContent =
      S.makeFilename(settings.prefix, new Date(), "video/mp4");
    if (settings.cameraId) {
      ensureCameraOption(settings.cameraId,
        settings.cameraLabel || "保存済みのカメラ");
      els.camera.value = settings.cameraId;
    }
  }

  function ensureCameraOption(id, label) {
    for (var i = 0; i < els.camera.options.length; i++) {
      if (els.camera.options[i].value === id) {
        if (label) els.camera.options[i].textContent = label;
        return;
      }
    }
    var opt = document.createElement("option");
    opt.value = id;
    opt.textContent = label || id;
    els.camera.appendChild(opt);
  }

  function collect() {
    var selected = els.camera.options[els.camera.selectedIndex];
    settings = S.saveSettings({
      cameraId: els.camera.value,
      cameraLabel: els.camera.value && selected ? selected.textContent : "",
      facing: els.facing.value,
      resolution: els.resolution.value,
      fps: Number(els.fps.value),
      quality: els.quality.value,
      audio: els.audio.checked,
      prefix: els.prefix.value,
      autoClose: els.autoClose.checked
    });
    els.prefixExample.textContent =
      S.makeFilename(settings.prefix, new Date(), "video/mp4");
    els.saved.textContent = "保存しました（" +
      new Date().toLocaleTimeString("ja-JP") + "）";
  }

  ["camera", "facing", "resolution", "fps", "quality", "audio",
   "prefix", "autoClose"].forEach(function (id) {
    els[id].addEventListener("change", function () {
      collect();
      if (previewStream) startPreview();
    });
  });
  els.prefix.addEventListener("input", collect);

  async function loadCameras() {
    els.cameraNote.textContent = "取得中…";
    try {
      // A live stream is needed for device labels to appear.
      var tmp = await navigator.mediaDevices.getUserMedia({ video: true });
      tmp.getTracks().forEach(function (t) { t.stop(); });
      var devices = await navigator.mediaDevices.enumerateDevices();
      var cams = devices.filter(function (d) { return d.kind === "videoinput"; });
      els.camera.innerHTML = "";
      var auto = document.createElement("option");
      auto.value = "";
      auto.textContent = "自動（下の向きで選ぶ）";
      els.camera.appendChild(auto);
      cams.forEach(function (cam, i) {
        ensureCameraOption(cam.deviceId, cam.label || ("カメラ " + (i + 1)));
      });
      els.camera.value = settings.cameraId || "";
      els.cameraNote.textContent = cams.length
        ? cams.length + "台のカメラが見つかりました。"
        : "カメラが見つかりませんでした。";
    } catch (err) {
      els.cameraNote.textContent =
        "カメラ一覧を取得できませんでした。許可を確認してください。";
    }
  }
  els.loadCameras.addEventListener("click", loadCameras);

  function stopPreview() {
    if (previewStream) {
      previewStream.getTracks().forEach(function (t) { t.stop(); });
      previewStream = null;
    }
    els.preview.srcObject = null;
    els.preview.style.display = "none";
    els.previewBtn.textContent = "プレビュー開始";
    els.previewNote.textContent = "";
  }

  async function startPreview() {
    stopPreview();
    try {
      var constraints = S.buildConstraints(settings);
      constraints.audio = false;
      previewStream = await navigator.mediaDevices.getUserMedia(constraints);
      els.preview.srcObject = previewStream;
      els.preview.style.display = "block";
      els.previewBtn.textContent = "プレビュー停止";
      var track = previewStream.getVideoTracks()[0];
      var t = track && track.getSettings ? track.getSettings() : {};
      els.previewNote.textContent =
        (track ? track.label : "") +
        (t.width ? " ・ " + t.width + "×" + t.height : "") +
        (t.frameRate ? " ・ " + Math.round(t.frameRate) + "fps" : "");
    } catch (err) {
      els.previewNote.textContent = "プレビューを開始できませんでした。";
    }
  }
  els.previewBtn.addEventListener("click", function () {
    if (previewStream) stopPreview(); else startPreview();
  });
  window.addEventListener("beforeunload", stopPreview);

  reflect();
  // If permission was already granted, labels are available without asking.
  if (navigator.permissions && navigator.permissions.query) {
    navigator.permissions.query({ name: "camera" }).then(function (status) {
      if (status.state === "granted") loadCameras();
    }).catch(function () {});
  }
})();
