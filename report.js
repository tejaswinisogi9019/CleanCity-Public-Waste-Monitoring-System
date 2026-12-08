/**
 * CleanCity — Phase 3: Citizen Waste Reporting Module
 * Handles client-side validation, temporary image preview, optional GPS capture,
 * and live submission to the Python Flask API (/api/reports).
 */

document.addEventListener("DOMContentLoaded", () => {
  const form = document.getElementById("wasteReportForm");
  if (!form) {
    return;
  }

  const MAX_IMAGE_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB
  const ALLOWED_IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

  // Form controls
  const citizenNameInput = document.getElementById("citizenName");
  const wasteCategorySelect = document.getElementById("wasteCategory");
  const wardSelect = document.getElementById("wardSelect");
  const areaLocalityInput = document.getElementById("areaLocality");
  const garbageAddressInput = document.getElementById("garbageAddress");
  const problemDescriptionInput = document.getElementById("problemDescription");
  const descriptionCharCount = document.getElementById("descriptionCharCount");
  const garbagePhotoInput = document.getElementById("garbagePhoto");
  const formErrorSummary = document.getElementById("formErrorSummary");
  const serverErrorBanner = document.getElementById("serverErrorBanner");
  const serverErrorText = document.getElementById("serverErrorText");
  const resetReportBtn = document.getElementById("resetReportBtn");
  const submitReportBtn = document.getElementById("submitReportBtn");

  // Photo preview elements
  const photoDropzone = document.getElementById("photoDropzone");
  const garbagePhotoError = document.getElementById("garbagePhotoError");
  const photoPreviewContainer = document.getElementById("photoPreviewContainer");
  const photoPreviewImg = document.getElementById("photoPreviewImg");
  const photoFileMeta = document.getElementById("photoFileMeta");
  const removePhotoBtn = document.getElementById("removePhotoBtn");

  // GPS capture elements
  const captureGpsBtn = document.getElementById("captureGpsBtn");
  const clearGpsBtn = document.getElementById("clearGpsBtn");
  const gpsStatusMsg = document.getElementById("gpsStatusMsg");
  const gpsLatDisplay = document.getElementById("gpsLatDisplay");
  const gpsLngDisplay = document.getElementById("gpsLngDisplay");
  const gpsAccuracyDisplay = document.getElementById("gpsAccuracyDisplay");

  // Confirmation panel elements
  const reportFormCard = document.getElementById("reportFormCard");
  const demoConfirmationPanel = document.getElementById("demoConfirmationPanel");
  const submitAnotherBtn = document.getElementById("submitAnotherBtn");

  const confirmDemoRef = document.getElementById("confirmDemoRef");
  const confirmStatusBadge = document.getElementById("confirmStatusBadge");
  const confirmCitizenName = document.getElementById("confirmCitizenName");
  const confirmWasteCategory = document.getElementById("confirmWasteCategory");
  const confirmWard = document.getElementById("confirmWard");
  const confirmLocality = document.getElementById("confirmLocality");
  const confirmAddress = document.getElementById("confirmAddress");
  const confirmGps = document.getElementById("confirmGps");
  const confirmTimestamp = document.getElementById("confirmTimestamp");
  const confirmDescription = document.getElementById("confirmDescription");
  const confirmPhotoImg = document.getElementById("confirmPhotoImg");

  // Ephemeral in-memory preview & captured GPS coordinates
  let previewDataUrl = "";
  let capturedGps = null;

  const formatFileSize = (bytes) => {
    if (bytes < 1024) {
      return `${bytes} B`;
    }
    if (bytes < 1024 * 1024) {
      return `${(bytes / 1024).toFixed(1)} KB`;
    }
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  };

  const showServerError = (message) => {
    if (!serverErrorBanner || !serverErrorText) {
      return;
    }
    serverErrorText.textContent = message;
    serverErrorBanner.classList.remove("d-none");
    serverErrorBanner.classList.add("d-flex");
    serverErrorBanner.scrollIntoView({ behavior: "smooth", block: "nearest" });
  };

  const hideServerError = () => {
    if (!serverErrorBanner || !serverErrorText) {
      return;
    }
    serverErrorText.textContent = "";
    serverErrorBanner.classList.add("d-none");
    serverErrorBanner.classList.remove("d-flex");
  };

  const setFieldValidity = (el, errorEl, isValid, message) => {
    if (!el) {
      return;
    }
    el.classList.toggle("is-invalid", !isValid);
    el.classList.toggle("is-valid", isValid);
    if (errorEl && message) {
      errorEl.textContent = message;
    }
  };

  const showPhotoError = (message) => {
    garbagePhotoInput.classList.add("is-invalid");
    garbagePhotoInput.classList.remove("is-valid");
    photoDropzone.classList.add("has-error");
    garbagePhotoError.textContent = message;
    garbagePhotoError.classList.remove("d-none");
  };

  const clearPhotoError = (markValid = false) => {
    garbagePhotoInput.classList.remove("is-invalid");
    garbagePhotoInput.classList.toggle("is-valid", markValid);
    photoDropzone.classList.remove("has-error");
    garbagePhotoError.textContent = "";
    garbagePhotoError.classList.add("d-none");
  };

  const clearPhotoSelection = () => {
    garbagePhotoInput.value = "";
    previewDataUrl = "";
    photoPreviewImg.src = "";
    photoFileMeta.textContent = "";
    photoPreviewContainer.classList.add("d-none");
    clearPhotoError(false);
  };

  const validatePhotoFile = () => {
    const file = garbagePhotoInput.files?.[0];
    if (!file) {
      showPhotoError("Please upload a garbage photograph (JPG, PNG, or WebP) before submitting.");
      return false;
    }
    if (!ALLOWED_IMAGE_TYPES.has(file.type)) {
      showPhotoError("Unsupported file format. Please choose a JPG, PNG, or WebP image.");
      return false;
    }
    if (file.size > MAX_IMAGE_SIZE_BYTES) {
      showPhotoError("Image exceeds the 5 MB limit. Please select a smaller photograph.");
      return false;
    }
    clearPhotoError(true);
    return true;
  };

  const handlePhotoChange = () => {
    hideServerError();
    const file = garbagePhotoInput.files?.[0];
    if (!file) {
      clearPhotoSelection();
      return;
    }

    if (!validatePhotoFile()) {
      previewDataUrl = "";
      photoPreviewImg.src = "";
      photoPreviewContainer.classList.add("d-none");
      return;
    }

    const reader = new FileReader();
    reader.onload = (event) => {
      previewDataUrl = typeof event.target?.result === "string" ? event.target.result : "";
      if (previewDataUrl) {
        photoPreviewImg.src = previewDataUrl;
        photoFileMeta.textContent = `${file.name} (${formatFileSize(file.size)})`;
        photoPreviewContainer.classList.remove("d-none");
      }
    };
    reader.onerror = () => {
      showPhotoError("Could not read the selected image file. Please try another photograph.");
    };
    reader.readAsDataURL(file);
  };

  // Individual field validators
  const validators = [
    {
      el: citizenNameInput,
      errorEl: document.getElementById("citizenNameError"),
      check: () => {
        const val = citizenNameInput.value.trim();
        if (!val) return "Citizen name is required.";
        if (val.length < 2) return "Citizen name must be at least 2 characters.";
        return "";
      }
    },
    {
      el: wasteCategorySelect,
      errorEl: document.getElementById("wasteCategoryError"),
      check: () => (!wasteCategorySelect.value ? "Please select a waste category." : "")
    },
    {
      el: wardSelect,
      errorEl: document.getElementById("wardSelectError"),
      check: () => (!wardSelect.value ? "Please select the municipal ward." : "")
    },
    {
      el: areaLocalityInput,
      errorEl: document.getElementById("areaLocalityError"),
      check: () => {
        const val = areaLocalityInput.value.trim();
        if (!val) return "Area or locality is required.";
        if (val.length < 2) return "Please enter a valid area or locality (at least 2 characters).";
        return "";
      }
    },
    {
      el: garbageAddressInput,
      errorEl: document.getElementById("garbageAddressError"),
      check: () => {
        const val = garbageAddressInput.value.trim();
        if (!val) return "Complete garbage location or address is required.";
        if (val.length < 8) return "Please enter a more detailed street address or landmark (at least 8 characters).";
        return "";
      }
    },
    {
      el: problemDescriptionInput,
      errorEl: document.getElementById("problemDescriptionError"),
      check: () => {
        const val = problemDescriptionInput.value.trim();
        if (!val) return "Problem description is required.";
        if (val.length < 10) return "Please describe the waste issue in at least 10 characters.";
        return "";
      }
    }
  ];

  const validateSingleField = (rule) => {
    const errorMsg = rule.check();
    setFieldValidity(rule.el, rule.errorEl, !errorMsg, errorMsg);
    return !errorMsg;
  };

  validators.forEach((rule) => {
    const eventName = rule.el.tagName === "SELECT" ? "change" : "input";
    rule.el.addEventListener(eventName, () => {
      hideServerError();
      if (rule.el.classList.contains("is-invalid") || rule.el.classList.contains("is-valid")) {
        validateSingleField(rule);
      }
    });
    rule.el.addEventListener("blur", () => validateSingleField(rule));
  });

  if (problemDescriptionInput && descriptionCharCount) {
    problemDescriptionInput.addEventListener("input", () => {
      descriptionCharCount.textContent = `${problemDescriptionInput.value.length} / 500`;
    });
  }

  garbagePhotoInput.addEventListener("change", handlePhotoChange);
  removePhotoBtn.addEventListener("click", clearPhotoSelection);

  // GPS Capture (Optional, browser geolocation with user permission)
  const setGpsUi = (coords) => {
    if (!coords) {
      capturedGps = null;
      gpsLatDisplay.textContent = "—";
      gpsLngDisplay.textContent = "—";
      gpsAccuracyDisplay.textContent = "—";
      clearGpsBtn.classList.add("d-none");
      gpsStatusMsg.className = "small text-secondary mb-2";
      gpsStatusMsg.textContent = "GPS coordinates not captured. You may submit using the manual address above.";
      return;
    }

    capturedGps = {
      latitude: Number(coords.latitude.toFixed(6)),
      longitude: Number(coords.longitude.toFixed(6)),
      accuracy: Math.round(coords.accuracy)
    };
    gpsLatDisplay.textContent = `${capturedGps.latitude}°`;
    gpsLngDisplay.textContent = `${capturedGps.longitude}°`;
    gpsAccuracyDisplay.textContent = `±${capturedGps.accuracy} m`;
    clearGpsBtn.classList.remove("d-none");
    gpsStatusMsg.className = "small text-success fw-semibold mb-2";
    gpsStatusMsg.textContent = "GPS coordinates captured and ready to attach to your report.";
  };

  captureGpsBtn.addEventListener("click", () => {
    if (!("geolocation" in navigator)) {
      gpsStatusMsg.className = "small text-danger mb-2";
      gpsStatusMsg.textContent = "Geolocation is not supported by your browser. Please use the manual address field.";
      return;
    }

    captureGpsBtn.disabled = true;
    captureGpsBtn.innerHTML = '<span class="spinner-border spinner-border-sm me-1" role="status" aria-hidden="true"></span>Locating...';
    gpsStatusMsg.className = "small text-secondary mb-2";
    gpsStatusMsg.textContent = "Requesting browser location permission...";

    navigator.geolocation.getCurrentPosition(
      (position) => {
        setGpsUi(position.coords);
        captureGpsBtn.disabled = false;
        captureGpsBtn.innerHTML = '<i class="bi bi-geo"></i><span>Recapture GPS</span>';
      },
      (error) => {
        captureGpsBtn.disabled = false;
        captureGpsBtn.innerHTML = '<i class="bi bi-geo"></i><span>Capture GPS</span>';
        gpsStatusMsg.className = "small text-danger mb-2";

        switch (error.code) {
          case error.PERMISSION_DENIED:
            gpsStatusMsg.textContent = "Location permission was denied. You can continue by entering the address manually.";
            break;
          case error.POSITION_UNAVAILABLE:
            gpsStatusMsg.textContent = "Unable to determine device location right now. Please enter the address manually.";
            break;
          case error.TIMEOUT:
            gpsStatusMsg.textContent = "Location request timed out. Please try again or enter the address manually.";
            break;
          default:
            gpsStatusMsg.textContent = "Could not capture GPS coordinates. Please use the manual address field.";
        }
      },
      {
        enableHighAccuracy: true,
        timeout: 10000,
        maximumAge: 0
      }
    );
  });

  clearGpsBtn.addEventListener("click", () => {
    setGpsUi(null);
    captureGpsBtn.innerHTML = '<i class="bi bi-geo"></i><span>Capture GPS</span>';
  });

  // Reset form completely
  const resetWholeForm = () => {
    form.reset();
    validators.forEach((rule) => {
      rule.el.classList.remove("is-invalid", "is-valid");
    });
    formErrorSummary.classList.add("d-none");
    formErrorSummary.classList.remove("d-flex");
    hideServerError();
    if (descriptionCharCount) {
      descriptionCharCount.textContent = "0 / 500";
    }
    clearPhotoSelection();
    setGpsUi(null);
    captureGpsBtn.innerHTML = '<i class="bi bi-geo"></i><span>Capture GPS</span>';
  };

  resetReportBtn.addEventListener("click", resetWholeForm);

  const setSubmittingState = (isSubmitting) => {
    if (!submitReportBtn) {
      return;
    }
    submitReportBtn.disabled = isSubmitting;
    resetReportBtn.disabled = isSubmitting;
    if (isSubmitting) {
      submitReportBtn.innerHTML =
        '<span class="spinner-border spinner-border-sm me-1" role="status" aria-hidden="true"></span><span>Submitting Report...</span>';
    } else {
      submitReportBtn.innerHTML = '<i class="bi bi-send-check"></i><span>Submit Garbage Report</span>';
    }
  };

  // Apply server-returned field errors back onto the form inputs
  const applyServerFieldErrors = (fields) => {
    if (!fields || typeof fields !== "object") {
      return;
    }
    validators.forEach((rule) => {
      const serverMsg = fields[rule.el.name] || fields[rule.el.id];
      if (serverMsg) {
        setFieldValidity(rule.el, rule.errorEl, false, serverMsg);
      }
    });
    if (fields.garbagePhoto) {
      showPhotoError(fields.garbagePhoto);
    }
  };

  // Live submission to Flask backend (/api/reports)
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    hideServerError();

    let firstInvalidEl = null;
    let allValid = true;

    validators.forEach((rule) => {
      const valid = validateSingleField(rule);
      if (!valid) {
        allValid = false;
        if (!firstInvalidEl) {
          firstInvalidEl = rule.el;
        }
      }
    });

    const photoValid = validatePhotoFile();
    if (!photoValid) {
      allValid = false;
      if (!firstInvalidEl) {
        firstInvalidEl = garbagePhotoInput;
      }
    }

    if (!allValid) {
      formErrorSummary.classList.remove("d-none");
      formErrorSummary.classList.add("d-flex");
      if (firstInvalidEl) {
        firstInvalidEl.focus({ preventScroll: false });
      }
      return;
    }

    formErrorSummary.classList.add("d-none");
    formErrorSummary.classList.remove("d-flex");

    const formData = new FormData();
    formData.append("citizenName", citizenNameInput.value.trim());
    formData.append("wasteCategory", wasteCategorySelect.value);
    formData.append("wardSelect", wardSelect.value);
    formData.append("areaLocality", areaLocalityInput.value.trim());
    formData.append("garbageAddress", garbageAddressInput.value.trim());
    formData.append("problemDescription", problemDescriptionInput.value.trim());
    formData.append("garbagePhoto", garbagePhotoInput.files[0]);

    if (capturedGps) {
      formData.append("latitude", String(capturedGps.latitude));
      formData.append("longitude", String(capturedGps.longitude));
    }

    setSubmittingState(true);

    try {
      const response = await fetch("/api/reports", {
        method: "POST",
        body: formData
      });

      const payload = await response.json().catch(() => ({}));

      if (!response.ok) {
        applyServerFieldErrors(payload.fields);
        showServerError(payload.error || "The server rejected the report. Please review your details and try again.");
        return;
      }

      // Populate confirmation panel with the real Complaint ID and server metadata
      confirmDemoRef.textContent = payload.complaint_id || "Assigned";
      if (confirmStatusBadge) {
        confirmStatusBadge.textContent = payload.status || "Pending";
      }
      confirmCitizenName.textContent = citizenNameInput.value.trim();
      confirmWasteCategory.textContent = wasteCategorySelect.value;
      confirmWard.textContent = wardSelect.value;
      confirmLocality.textContent = areaLocalityInput.value.trim();
      confirmAddress.textContent = garbageAddressInput.value.trim();
      confirmDescription.textContent = problemDescriptionInput.value.trim();
      confirmTimestamp.textContent = payload.submitted_at || new Date().toLocaleString();
      confirmGps.textContent = capturedGps
        ? `${capturedGps.latitude}°, ${capturedGps.longitude}° (±${capturedGps.accuracy} m)`
        : "Not captured (manual address provided)";
      confirmPhotoImg.src = previewDataUrl;

      reportFormCard.classList.add("d-none");
      demoConfirmationPanel.classList.remove("d-none");
      demoConfirmationPanel.focus();
      demoConfirmationPanel.scrollIntoView({ behavior: "smooth", block: "start" });
    } catch (_networkError) {
      showServerError(
        "Could not reach the CleanCity Flask server. Make sure `python app.py` is running and open this page at http://127.0.0.1:5000/report.html."
      );
    } finally {
      setSubmittingState(false);
    }
  });

  submitAnotherBtn.addEventListener("click", () => {
    resetWholeForm();
    demoConfirmationPanel.classList.add("d-none");
    reportFormCard.classList.remove("d-none");
    reportFormCard.scrollIntoView({ behavior: "smooth", block: "start" });
  });
});
