/**
 * CleanCity — Public Waste Collection Monitoring System
 * Phase 1 Frontend Interactivity: Navigation, ScrollSpy, Mobile Collapse & Animations
 */

document.addEventListener("DOMContentLoaded", () => {
  const navbar = document.getElementById("mainNavbar");
  const navCollapseEl = document.getElementById("navbarNav");
  const navLinks = document.querySelectorAll('#navbarNav .nav-link[href^="#"]');
  const sections = document.querySelectorAll("main section[id]");
  const backToTopBtn = document.getElementById("backToTop");
  const currentYearEl = document.getElementById("currentYear");
  const visualLoginBtn = document.getElementById("visualLoginBtn");

  // Update footer year cleanly
  if (currentYearEl) {
    currentYearEl.textContent = String(new Date().getFullYear());
  }

  // Initialize Bootstrap tooltip on visual-only Login button
  if (visualLoginBtn && window.bootstrap?.Tooltip) {
    new window.bootstrap.Tooltip(visualLoginBtn);
  }

  // Close mobile navbar drawer when any navigation link is clicked
  if (navCollapseEl && window.bootstrap?.Collapse) {
    const bsCollapse = window.bootstrap.Collapse.getOrCreateInstance(navCollapseEl, {
      toggle: false
    });

    navLinks.forEach((link) => {
      link.addEventListener("click", () => {
        if (navCollapseEl.classList.contains("show")) {
          bsCollapse.hide();
        }
      });
    });
  }

  // Update active navigation link and scrolled navbar appearance
  const updateScrollState = () => {
    const scrollY = window.scrollY;

    if (navbar) {
      navbar.classList.toggle("scrolled", scrollY > 16);
    }

    if (backToTopBtn) {
      backToTopBtn.classList.toggle("visible", scrollY > 360);
    }

    if (sections.length === 0) {
      return;
    }

    const navHeight = navbar ? navbar.offsetHeight : 76;
    const scrollPosition = scrollY + navHeight + 36;

    let activeId = "home";
    sections.forEach((section) => {
      const top = section.offsetTop;
      const height = section.offsetHeight;
      if (scrollPosition >= top && scrollPosition < top + height) {
        activeId = section.id;
      }
    });

    navLinks.forEach((link) => {
      const targetId = link.getAttribute("href")?.slice(1);
      link.classList.toggle("active", targetId === activeId);
    });
  };

  window.addEventListener("scroll", updateScrollState, { passive: true });
  updateScrollState();

  // Back-to-top smooth scroll action
  if (backToTopBtn) {
    backToTopBtn.addEventListener("click", () => {
      window.scrollTo({ top: 0, behavior: "smooth" });
    });
  }

  // Scroll-triggered reveal animations
  const revealElements = document.querySelectorAll(".reveal");
  const prefersReducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  if (prefersReducedMotion || !("IntersectionObserver" in window)) {
    revealElements.forEach((el) => el.classList.add("is-visible"));
  } else {
    const revealObserver = new IntersectionObserver(
      (entries, observer) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add("is-visible");
            observer.unobserve(entry.target);
          }
        });
      },
      {
        threshold: 0.14,
        rootMargin: "0px 0px -30px 0px"
      }
    );

    revealElements.forEach((el) => revealObserver.observe(el));
  }
});
