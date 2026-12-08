/**
 * CleanCity — Phase 4: Municipal Admin Dashboard Script
 * Protected by server-side Flask session authentication.
 * Handles dashboard KPIs, complaint search/filtering, secure modal details/photos,
 * status updates, and administrator logout.
 */

document.addEventListener("DOMContentLoaded", () => {
  const adminDisplayName = document.getElementById("adminDisplayName");
  const adminDisplayUsername = document.getElementById("adminDisplayUsername");
  const adminLogoutBtn = document.getElementById("adminLogoutBtn");
  const refreshReportsBtn = document.getElementById("refreshReportsBtn");
  const dashboardAlert = document.getElementById("dashboardAlert");

  // KPI elements
  const statTotal = document.getElementById("statTotal");
  const statPending = document.getElementById("statPending");
  const statInProgress = document.getElementById("statInProgress");
  const statResolved = document.getElementById("statResolved");

  // Filter elements
  const searchComplaintId = document.getElementById("searchComplaintId");
  const filterWard = document.getElementById("filterWard");
  const filterCategory = document.getElementById("filterCategory");
  const filterStatus = document.getElementById("filterStatus");
  const clearFiltersBtn = document.getElementById("clearFiltersBtn");

  // List containers
  const resultsCountLabel = document.getElementById("resultsCountLabel");
  const complaintsTableBody = document.getElementById("complaintsTableBody");
  const complaintsMobileList = document.getElementById("complaintsMobileList");

  // Modal elements
  const modalEl = document.getElementById("complaintDetailModal");
  const detailModal = modalEl && window.bootstrap?.Modal ? new window.bootstrap.Modal(modalEl) : null;
  const modalFeedbackAlert = document.getElementById("modalFeedbackAlert");
  const modalComplaintId = document.getElementById("modalComplaintId");
  const modalStatusBadge = document.getElementById("modalStatusBadge");
  const modalCitizenName = document.getElementById("modalCitizenName");
  const modalWasteCategory = document.getElementById("modalWasteCategory");
  const modalWard = document.getElementById("modalWard");
  const modalLocality = document.getElementById("modalLocality");
  const modalAddress = document.getElementById("modalAddress");
  const modalGps = document.getElementById("modalGps");
  const modalSubmittedAt = document.getElementById("modalSubmittedAt");
  const modalDescription = document.getElementById("modalDescription");
  const modalPhotoImg = document.getElementById("modalPhotoImg");
  const modalPhotoStatus = document.getElementById("modalPhotoStatus");
  const modalStatusSelect = document.getElementById("modalStatusSelect");
  const saveStatusBtn = document.getElementById("saveStatusBtn");

  let activeComplaintId = "";
  let searchDebounceTimer = null;

  const STATUS_BADGE_MAP = {
    Pending: "status-pill status-pending",
    "In Progress": "status-pill status-progress",
    Resolved: "status-pill status-resolved",
  };

  const escapeHtml = (value) => {
    const div = document.createElement("div");
    div.textContent = value == null ? "" : String(value);
    return div.innerHTML;
  };

  const renderStatusBadge = (status) => {
    const cls = STATUS_BADGE_MAP[status] || "status-pill status-pending";
    return `<span class="${cls}">${escapeHtml(status)}</span>`;
  };

  const showDashboardAlert = (message, type = "danger") => {
    if (!dashboardAlert) return;
    dashboardAlert.className = `alert alert-${type} d-flex align-items-center gap-2 mb-4`;
    dashboardAlert.textContent = message;
  };

  const hideDashboardAlert = () => {
    if (!dashboardAlert) return;
    dashboardAlert.className = "alert d-none align-items-center gap-2 mb-4";
    dashboardAlert.textContent = "";
  };

  const showModalFeedback = (message, type = "success") => {
    modalFeedbackAlert.className = `alert alert-${type} mb-3`;
    modalFeedbackAlert.textContent = message;
  };

  const hideModalFeedback = () => {
    modalFeedbackAlert.className = "alert d-none mb-3";
    modalFeedbackAlert.textContent = "";
  };

  const handleUnauthorized = (response) => {
    if (response.status === 401) {
      window.location.href = "/admin-login.html";
      return true;
    }
    return false;
  };

  const updateStatsCards = (stats) => {
    if (!stats) return;
    statTotal.textContent = String(stats.total ?? 0);
    statPending.textContent = String(stats.pending ?? 0);
    statInProgress.textContent = String(stats.in_progress ?? 0);
    statResolved.textContent = String(stats.resolved ?? 0);
  };

  const formatGps = (lat, lng) => {
    if (lat == null || lng == null) {
      return "Not captured";
    }
    return `${lat}°, ${lng}°`;
  };

  const renderEmptyState = (message) => {
    complaintsTableBody.innerHTML = `
      <tr>
        <td colspan="7" class="text-center py-5 text-secondary">
          <i class="bi bi-inbox fs-3 d-block mb-2 text-success"></i>
          ${escapeHtml(message)}
        </td>
      </tr>
    `;
    complaintsMobileList.innerHTML = `
      <div class="text-center py-4 text-secondary small">
        <i class="bi bi-inbox fs-3 d-block mb-2 text-success"></i>
        ${escapeHtml(message)}
      </div>
    `;
  };

  const renderReports = (reports) => {
    const count = reports.length;
    resultsCountLabel.textContent = `Showing ${count} ${count === 1 ? "complaint" : "complaints"}`;

    if (count === 0) {
      renderEmptyState("No complaints match the current search or filter criteria.");
      return;
    }

    // Desktop table rows
    complaintsTableBody.innerHTML = reports
      .map(
        (item) => `
      <tr>
        <td>
          <span class="fw-bold text-dark-green font-monospace">${escapeHtml(item.complaint_id)}</span>
        </td>
        <td>${escapeHtml(item.citizen_name)}</td>
        <td><span class="category-chip">${escapeHtml(item.waste_category)}</span></td>
        <td>
          <div class="fw-semibold small text-dark-green">${escapeHtml(item.ward)}</div>
          <div class="small text-secondary">${escapeHtml(item.area_locality)}</div>
        </td>
        <td class="small text-secondary">${escapeHtml(item.submitted_at)}</td>
        <td>${renderStatusBadge(item.status)}</td>
        <td class="text-end">
          <button
            type="button"
            class="btn btn-sm btn-outline-success fw-semibold view-complaint-btn"
            data-complaint-id="${escapeHtml(item.complaint_id)}"
          >
            <i class="bi bi-eye me-1"></i>View &amp; Update
          </button>
        </td>
      </tr>
    `
      )
      .join("");

    // Mobile card rows
    complaintsMobileList.innerHTML = reports
      .map(
        (item) => `
      <article class="mobile-complaint-card">
        <div class="d-flex justify-content-between align-items-start gap-2 mb-2">
          <span class="fw-bold text-dark-green font-monospace">${escapeHtml(item.complaint_id)}</span>
          ${renderStatusBadge(item.status)}
        </div>
        <div class="small fw-semibold text-dark mb-1">${escapeHtml(item.citizen_name)} • ${escapeHtml(item.waste_category)}</div>
        <div class="small text-secondary mb-1">${escapeHtml(item.ward)} (${escapeHtml(item.area_locality)})</div>
        <div class="small text-muted mb-3"><i class="bi bi-clock me-1"></i>${escapeHtml(item.submitted_at)}</div>
        <button
          type="button"
          class="btn btn-sm btn-cc-primary w-100 view-complaint-btn"
          data-complaint-id="${escapeHtml(item.complaint_id)}"
        >
          <i class="bi bi-eye me-1"></i>View Details &amp; Photo
        </button>
      </article>
    `
      )
      .join("");
  };

  const loadSession = async () => {
    try {
      const response = await fetch("/api/admin/session", { credentials: "same-origin" });
      if (handleUnauthorized(response)) return false;
      const data = await response.json();
      if (data.admin) {
        adminDisplayName.textContent = data.admin.full_name || "Administrator";
        adminDisplayUsername.textContent = `@${data.admin.username || "admin"}`;
      }
      return true;
    } catch (_err) {
      showDashboardAlert("Unable to verify administrator session with the server.");
      return false;
    }
  };

  const buildFilterQuery = () => {
    const params = new URLSearchParams();
    const search = searchComplaintId.value.trim();
    const ward = filterWard.value;
    const category = filterCategory.value;
    const status = filterStatus.value;

    if (search) params.set("search", search);
    if (ward) params.set("ward", ward);
    if (category) params.set("waste_category", category);
    if (status) params.set("status", status);
    return params.toString();
  };

  const loadReportsAndStats = async () => {
    hideDashboardAlert();
    const queryStr = buildFilterQuery();
    const url = queryStr ? `/api/admin/reports?${queryStr}` : "/api/admin/reports";

    try {
      const response = await fetch(url, { credentials: "same-origin" });
      if (handleUnauthorized(response)) return;

      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        showDashboardAlert(data.error || "Failed to load complaints.");
        return;
      }

      updateStatsCards(data.stats);
      renderReports(data.reports || []);
    } catch (_err) {
      showDashboardAlert("Network error while loading municipal complaints.");
    }
  };

  const openComplaintModal = async (complaintId) => {
    if (!detailModal) return;
    activeComplaintId = complaintId;
    hideModalFeedback();

    modalPhotoImg.classList.add("d-none");
    modalPhotoImg.src = "";
    modalPhotoStatus.textContent = "Loading complaint details and photograph...";
    modalPhotoStatus.classList.remove("d-none");

    detailModal.show();

    try {
      const response = await fetch(`/api/admin/reports/${encodeURIComponent(complaintId)}`, {
        credentials: "same-origin"
      });
      if (handleUnauthorized(response)) return;

      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.report) {
        showModalFeedback(data.error || "Could not load complaint details.", "danger");
        modalPhotoStatus.classList.add("d-none");
        return;
      }

      const report = data.report;
      modalComplaintId.textContent = report.complaint_id;
      modalStatusBadge.innerHTML = renderStatusBadge(report.status);
      modalCitizenName.textContent = report.citizen_name;
      modalWasteCategory.textContent = report.waste_category;
      modalWard.textContent = report.ward;
      modalLocality.textContent = report.area_locality;
      modalAddress.textContent = report.complete_address;
      modalGps.textContent = formatGps(report.latitude, report.longitude);
      modalSubmittedAt.textContent = report.submitted_at;
      modalDescription.textContent = report.problem_description;
      modalStatusSelect.value = report.status;

      // Load protected photograph via authenticated endpoint
      modalPhotoImg.onload = () => {
        modalPhotoStatus.classList.add("d-none");
        modalPhotoImg.classList.remove("d-none");
      };
      modalPhotoImg.onerror = () => {
        modalPhotoImg.classList.add("d-none");
        modalPhotoStatus.textContent = "Photograph unavailable or could not be loaded.";
        modalPhotoStatus.classList.remove("d-none");
      };
      modalPhotoImg.src = `${report.photo_url}?t=${Date.now()}`;
    } catch (_err) {
      showModalFeedback("Network error while loading complaint details.", "danger");
      modalPhotoStatus.classList.add("d-none");
    }
  };

  // Event delegation for View & Update buttons (desktop table + mobile cards)
  document.addEventListener("click", (event) => {
    const btn = event.target.closest(".view-complaint-btn");
    if (!btn) return;
    const complaintId = btn.getAttribute("data-complaint-id");
    if (complaintId) {
      openComplaintModal(complaintId);
    }
  });

  // Update complaint status inside modal
  saveStatusBtn.addEventListener("click", async () => {
    if (!activeComplaintId) return;
    hideModalFeedback();

    const newStatus = modalStatusSelect.value;
    saveStatusBtn.disabled = true;
    saveStatusBtn.innerHTML =
      '<span class="spinner-border spinner-border-sm me-1" role="status" aria-hidden="true"></span><span>Saving...</span>';

    try {
      const response = await fetch(`/api/admin/reports/${encodeURIComponent(activeComplaintId)}/status`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ status: newStatus })
      });

      if (handleUnauthorized(response)) return;

      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        showModalFeedback(data.error || "Could not update complaint status.", "danger");
        return;
      }

      modalStatusBadge.innerHTML = renderStatusBadge(data.report?.status || newStatus);
      updateStatsCards(data.stats);
      showModalFeedback(data.message || "Complaint status updated.", "success");
      await loadReportsAndStats();
    } catch (_err) {
      showModalFeedback("Network error while updating status.", "danger");
    } finally {
      saveStatusBtn.disabled = false;
      saveStatusBtn.innerHTML = '<i class="bi bi-check2-circle"></i><span>Update Status</span>';
    }
  });

  // Search & filter handlers
  searchComplaintId.addEventListener("input", () => {
    window.clearTimeout(searchDebounceTimer);
    searchDebounceTimer = window.setTimeout(loadReportsAndStats, 220);
  });

  [filterWard, filterCategory, filterStatus].forEach((selectEl) => {
    selectEl.addEventListener("change", loadReportsAndStats);
  });

  clearFiltersBtn.addEventListener("click", () => {
    searchComplaintId.value = "";
    filterWard.value = "";
    filterCategory.value = "";
    filterStatus.value = "";
    loadReportsAndStats();
  });

  refreshReportsBtn.addEventListener("click", loadReportsAndStats);

  // Logout handler
  adminLogoutBtn.addEventListener("click", async () => {
    adminLogoutBtn.disabled = true;
    try {
      await fetch("/api/admin/logout", {
        method: "POST",
        credentials: "same-origin"
      });
    } finally {
      window.location.href = "/admin-login.html";
    }
  });

  // Initial load
  loadSession().then((ok) => {
    if (ok) {
      loadReportsAndStats();
    }
  });
});
