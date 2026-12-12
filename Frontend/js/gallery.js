(function () {
  const galleryImages = [
    { src: "../assets/gallery/classroom.jpg", caption: "Main Classroom - Spacious and well-lit" },
    { src: "../assets/gallery/lecture-hall.jpg", caption: "Lecture Hall - Modern teaching setup" },
    { src: "../assets/gallery/physics-lab.jpg", caption: "Physics Laboratory - Fully equipped for experiments" },
    { src: "../assets/gallery/chemistry-lab.jpg", caption: "Chemistry Laboratory - Modern equipment and safety" },
    { src: "../assets/gallery/library.jpg", caption: "Reference Library - Wide collection of books" },
    { src: "../assets/gallery/building.jpg", caption: "Academy Building - Backside Holy Cross School, Gandhinagar" },
    { src: "../assets/gallery/smart-classroom.jpg", caption: "Smart Classroom - Digital learning enabled" },
    { src: "../assets/gallery/biology-lab.jpg", caption: "Biology Laboratory - Microscopes and specimens" },
    { src: "../assets/gallery/common-area.jpg", caption: "Student Common Area - Relax and discuss" },
  ];

  let currentImageIndex = 0;
  let lastTriggerEl = null;
  const modal = document.getElementById("imageModal");
  const modalImage = document.getElementById("modalImage");
  const modalCaption = document.getElementById("modalCaption");

  function updateModalImage() {
    if (!modalImage || !modalCaption) return;
    modalImage.src = galleryImages[currentImageIndex].src;
    modalCaption.textContent = galleryImages[currentImageIndex].caption;
  }

  function openModal(index, triggerEl) {
    if (!modal) return;
    lastTriggerEl = triggerEl || document.activeElement;
    currentImageIndex = Number(index) || 0;
    updateModalImage();
    modal.classList.add("active");
    document.body.style.overflow = "hidden";
    modal.querySelector(".modal-close")?.focus?.();
  }

  function closeModal() {
    if (!modal) return;
    modal.classList.remove("active");
    document.body.style.overflow = "auto";
    lastTriggerEl?.focus?.();
  }

  function changeImage(direction) {
    currentImageIndex += direction;
    if (currentImageIndex < 0) {
      currentImageIndex = galleryImages.length - 1;
    } else if (currentImageIndex >= galleryImages.length) {
      currentImageIndex = 0;
    }
    updateModalImage();
  }

  function filterGallery(category) {
    const items = document.querySelectorAll(".gallery-item");
    const tabs = document.querySelectorAll(".gallery-tabs .tab-btn");

    tabs.forEach((tab) => {
      if ((tab.dataset.filter || "").toLowerCase() === category) {
        tab.classList.add("active");
      } else {
        tab.classList.remove("active");
      }
    });

    items.forEach((item) => {
      if (category === "all" || item.dataset.category === category) {
        item.style.display = "block";
      } else {
        item.style.display = "none";
      }
    });
  }

  document.querySelectorAll(".gallery-tabs .tab-btn[data-filter]").forEach((btn) => {
    btn.addEventListener("click", () => filterGallery(btn.dataset.filter));
  });

  document.querySelectorAll(".gallery-item[data-index]").forEach((item) => {
    item.addEventListener("click", () => openModal(item.dataset.index, item));
    item.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        openModal(item.dataset.index, item);
      }
    });
  });

  const closeEl = modal?.querySelector(".modal-close");
  const prevEl = modal?.querySelector(".modal-prev");
  const nextEl = modal?.querySelector(".modal-next");

  closeEl?.addEventListener("click", closeModal);
  closeEl?.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      closeModal();
    }
  });
  prevEl?.addEventListener("click", () => changeImage(-1));
  nextEl?.addEventListener("click", () => changeImage(1));

  document.addEventListener("keydown", (e) => {
    if (!modal || !modal.classList.contains("active")) return;
    if (e.key === "Escape") closeModal();
    else if (e.key === "ArrowLeft") changeImage(-1);
    else if (e.key === "ArrowRight") changeImage(1);
  });
})();
